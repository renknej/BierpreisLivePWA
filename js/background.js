/**
 * Animated beer background for BierpreisLive (PWA): golden liquid gradient,
 * rising carbonation bubbles and a creamy foam head with drips.
 * Port of BeerBackgroundView (iOS) / BeerBackground.kt (Android).
 */

const BUBBLE_COUNT = 48;

function createBubbleSeeds() {
  const seeds = [];
  for (let index = 0; index < BUBBLE_COUNT; index += 1) {
    const s = index + 1;
    const hash = (factor) => {
      const v = Math.sin(s * factor) * 43758.5453;
      return v - Math.floor(v);
    };
    seeds.push({
      xRatio: 0.04 + hash(12.9898) * 0.92,
      radius: 2.0 + hash(78.233) * 6.5,
      speed: 0.07 + hash(39.346) * 0.14,
      offset: hash(93.989),
      opacity: 0.18 + hash(51.123) * 0.36,
      wobbleFreq: 1.1 + hash(21.456) * 2.0,
      wobbleAmp: 2.0 + hash(67.891) * 5.0,
      phase: hash(17.321) * Math.PI * 2
    });
  }
  return seeds;
}

function drawFoamLayer(ctx, width, height, phase, amplitude, drips, topColor, bottomColor, gradientHeight) {
  const bottomBase = height - amplitude * 1.5;
  const gradient = ctx.createLinearGradient(0, 0, 0, gradientHeight);
  gradient.addColorStop(0, topColor);
  gradient.addColorStop(1, bottomColor);

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, 0);
  ctx.lineTo(width, bottomBase);
  const steps = 60;
  for (let step = steps; step >= 0; step -= 1) {
    const t = step / steps;
    const x = t * width;
    const primary = Math.sin(t * Math.PI * drips + phase) * amplitude;
    const secondary = Math.cos(t * Math.PI * (drips * 2 + 1) - phase * 0.6) * (amplitude * 0.45);
    ctx.lineTo(x, bottomBase + primary + secondary);
  }
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
}

/**
 * Starts the animated background on the given canvas element and keeps it
 * sized to the viewport. Honors prefers-reduced-motion.
 * @param {HTMLCanvasElement} canvas
 */
export function initBeerBackground(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const seeds = createBubbleSeeds();
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let width = 0;
  let height = 0;
  let rafId = null;
  let startTime = null;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (motionQuery.matches) draw(0);
  }

  function draw(elapsed) {
    if (width <= 0 || height <= 0) return;
    const w = width;
    const h = height;

    // 1. Golden beer liquid gradient
    const liquid = ctx.createLinearGradient(0, 0, 0, h);
    liquid.addColorStop(0, "rgb(252, 204, 46)");
    liquid.addColorStop(0.5, "rgb(237, 153, 13)");
    liquid.addColorStop(1, "rgb(184, 92, 5)");
    ctx.fillStyle = liquid;
    ctx.fillRect(0, 0, w, h);

    // Subtle glass highlight streak on the left
    const highlight = ctx.createLinearGradient(0, 0, w * 0.3, 0);
    highlight.addColorStop(0, "rgba(255, 255, 255, 0.16)");
    highlight.addColorStop(0.33, "rgba(255, 255, 255, 0.04)");
    highlight.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = highlight;
    ctx.fillRect(0, 0, w, h);

    const foamHeight = Math.min(220, Math.max(150, h * 0.22));

    // 2. Rising carbonation bubbles
    for (const bubble of seeds) {
      const progress = ((elapsed * bubble.speed) + bubble.offset) % 1;
      const y = h - progress * (h - foamHeight * 0.65);
      const radius = bubble.radius;
      const sway = Math.sin(elapsed * bubble.wobbleFreq + bubble.phase) * bubble.wobbleAmp;
      const x = bubble.xRatio * w + sway;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${bubble.opacity})`;
      ctx.fill();
      if (radius >= 4) {
        ctx.beginPath();
        ctx.arc(x - radius * 0.45, y - radius * 0.45, radius * 0.32, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.85, bubble.opacity + 0.3)})`;
        ctx.fill();
      }
    }

    // 3. Creamy beer foam collar at the top
    const dripCount = Math.max(4, Math.min(10, Math.floor(w / 140)));

    // Warm creamy shadow edge
    drawFoamLayer(
      ctx,
      w,
      foamHeight + 14,
      elapsed * 0.7,
      10,
      dripCount,
      "rgb(245, 230, 194)",
      "rgb(240, 219, 179)",
      foamHeight + 14
    );

    // Main bright white beer foam
    drawFoamLayer(
      ctx,
      w,
      foamHeight,
      elapsed * 0.9 + 1.2,
      8,
      dripCount + 1,
      "rgb(255, 254, 250)",
      "rgb(252, 247, 235)",
      foamHeight
    );

    // Soft foam texture bubbles near the bottom of the foam head
    for (let i = 0; i < 24; i += 1) {
      const seed = i;
      const x = (Math.sin(seed * 12.9898) * 0.5 + 0.5) * w;
      const y = foamHeight * (0.62 + (Math.cos(seed * 78.233) * 0.5 + 0.5) * 0.3);
      const r = 3 + ((seed * 7) % 6);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(240, 222, 186, 0.45)";
      ctx.fill();
    }
  }

  function frame(timestamp) {
    if (startTime == null) startTime = timestamp;
    draw((timestamp - startTime) / 1000);
    rafId = window.requestAnimationFrame(frame);
  }

  function start() {
    resize();
    if (motionQuery.matches) {
      if (rafId != null) window.cancelAnimationFrame(rafId);
      rafId = null;
      draw(0);
    } else if (rafId == null) {
      rafId = window.requestAnimationFrame(frame);
    }
  }

  resize();
  start();
  window.addEventListener("resize", resize);
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(resize).observe(canvas);
  }
  motionQuery.addEventListener?.("change", start);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (rafId != null) window.cancelAnimationFrame(rafId);
      rafId = null;
    } else {
      start();
    }
  });
}
