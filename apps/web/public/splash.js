(() => {
  const duration = 1000;
  const sourceDuration = 2100;
  const CRIMSON = '#ab1d33';
  const ANGLE = -31.7 * Math.PI / 180;
  const root = document.getElementById('splash');
  if (!root) return;

  const navigation = performance.getEntriesByType('navigation')[0];
  let skip = (navigation?.type === 'reload' && !document.wasDiscarded) ||
    navigation?.type === 'back_forward';

  try {
    // AppUpdate sets this before its guarded reload.
    const skipKey = 'archers-legion-skip-splash';
    if (sessionStorage.getItem(skipKey) === 'true') {
      skip = true;
      sessionStorage.removeItem(skipKey);
    }
  } catch {
    // Navigation type still covers ordinary reloads when storage is blocked.
  }

  if (skip || document.visibilityState === 'hidden') {
    root.remove();
    return;
  }

  let frame;
  let failsafe;
  const finish = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    window.clearTimeout(failsafe);
    root.remove();
  };

  root.hidden = false;
  failsafe = window.setTimeout(finish, 1200);

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    window.setTimeout(finish, 150);
    return;
  }

  const screen = root.querySelector('#sp-screen');
  const logo = root.querySelector('#sp-logo');
  const arrow = root.querySelector('#sp-arrow');
  const canvas = root.querySelector('#sp-fx');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    window.setTimeout(finish, 150);
    return;
  }
  let W, H, cx, cy, unit, D, L;

  function measure() {
    W = root.clientWidth;
    H = root.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1_500_000 / Math.max(1, W * H)));
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = logo.getBoundingClientRect();
    unit = r.width / 512;                       // px per SVG unit
    cx = r.left + 256 * unit; cy = r.top + 232 * unit;   // point on the arrow line
    const s = Math.abs(Math.sin(ANGLE)), c = Math.cos(ANGLE);
    D = Math.max(cx, W - cx) * s + Math.max(cy, H - cy) * c;  // farthest corner, across the line
    L = Math.max(cx, W - cx) * c + Math.max(cy, H - cy) * s;  // farthest corner, along the line
  }

  const clamp = v => Math.max(0, Math.min(1, v));
  const phase = (t, a, b) => clamp((t - a) / (b - a));
  const easeIn = p => p * p * p;
  const easeInOut = p => p < .5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;

  // fixed particle set, so every run looks the same
  const rnd = i => { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); };
  const parts = Array.from({ length: 32 }, (_, i) => ({
    born: 1050 + rnd(i) * 550, back: rnd(i + 50) * 90, side: (rnd(i + 100) - .5) * 120,
    size: 1 + rnd(i + 150) * 2.5, line: i % 4 === 0
  }));

  // tapered needle from tail x0 to tip x1, in line coordinates
  function needle(x0, x1, y, w, color) {
    ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(x0, y); ctx.lineTo(x1, y - w / 2); ctx.lineTo(x1, y + w / 2); ctx.fill();
  }

  function render(t) {                       // Use the original animation timeline.
    // 1. arrow pulls out of the icon
    const pull = phase(t, 0, 950) * 230;
    arrow.style.transform = `translate(${pull * Math.cos(ANGLE)}px,${pull * Math.sin(ANGLE)}px)`;
    arrow.style.opacity = 1 - phase(t, 900, 1000);

    // 2. crimson band widens, then splits open to reveal the app
    const S = Math.min(Math.min(W, H) * .3, 190);
    const band = S * easeInOut(phase(t, 850, 1350));
    const hole = D * easeInOut(phase(t, 1320, 2080));
    cutHole(hole);

    ctx.clearRect(0, 0, W, H);
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(ANGLE);
    const far = L + 50;
    if (band > 0) {
      ctx.fillStyle = CRIMSON;
      ctx.fillRect(-far, hole, 2 * far, band);
      ctx.fillRect(-far, -hole - band, 2 * far, band);
      if (hole === 0) ctx.fillRect(-far, -1, 2 * far, 2);   // hide the seam
    }

    // 3. flying arrow and speed lines
    const tip = 125 * unit + (far + 200) * easeIn(phase(t, 900, 1850)) + 90 * unit * phase(t, 900, 1100);
    const alpha = phase(t, 760, 920) * (1 - phase(t, 1750, 1950));
    if (alpha > 0) {
      ctx.globalAlpha = alpha;
      ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
      const tail = tip - far * 1.5 * phase(t, 780, 1100);
      needle(tail, tip - 10, 0, 13 * unit + 3, '#fff');
      if (t > 900) {
        const h = 34 * unit + 6;
        ctx.fillStyle = '#fff'; ctx.beginPath();
        ctx.moveTo(tip + h * .8, 0); ctx.lineTo(tip - h, -h * .65);
        ctx.lineTo(tip - h * .55, 0); ctx.lineTo(tip - h, h * .65); ctx.fill();
      }
      ctx.shadowColor = 'transparent';
      [[-26, .5], [22, .75], [44, .35]].forEach(([y, len], i) =>
        needle(tip - far * len, tip - 40 - i * 30, y * unit * 2, 3, '#fff'));
    }
    ctx.globalAlpha = 1;

    // 4. particles
    for (const p of parts) {
      const age = (t - p.born) / 400;
      if (age <= 0 || age >= 1) continue;
      const born = 125 * unit + (far + 200) * easeIn(phase(p.born, 900, 1850));
      const x = born - p.back * (.4 + age), y = p.side * (.25 + age * .75);
      ctx.globalAlpha = 1 - age;
      ctx.fillStyle = '#fff';
      ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = 3;
      if (p.line) ctx.fillRect(x, y, 16 * (1 - age) + 4, 1.5);
      else { ctx.beginPath(); ctx.arc(x, y, p.size, 0, 7); ctx.fill(); }
    }
    ctx.restore();
  }

  // cut a diagonal slot out of the splash screen so the app shows through
  function cutHole(h) {
    if (h <= 0) { screen.style.clipPath = ''; return; }
    const c = Math.cos(ANGLE), s = Math.sin(ANGLE), far = L + D;
    const pt = (x, y) => `${cx + x * c - y * s}px ${cy + x * s + y * c}px`;
    screen.style.clipPath = `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,` +
      `${pt(-far, -h)},${pt(far, -h)},${pt(far, h)},${pt(-far, h)},${pt(-far, -h)})`;
  }

  measure();
  const started = performance.now();
  function tick(now) {
    const elapsed = Math.max(0, now - started);
    if (elapsed >= duration || document.visibilityState === 'hidden') {
      finish();
      return;
    }
    render(elapsed / duration * sourceDuration);
    frame = requestAnimationFrame(tick);
  }

  frame = requestAnimationFrame(tick);
})();
