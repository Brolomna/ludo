/* Visual effects: confetti cannon + particle bursts. */
window.FX = (() => {
  const canvas = document.getElementById('confetti');
  const ctx = canvas.getContext('2d');
  let parts = [];
  let raf = null;
  const palette = ['#e94b4b', '#2fb36b', '#f6c026', '#3b82f6', '#ffd166', '#ffffff', '#c084fc'];

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener('resize', resize);
  resize();

  function spawn(x, y, n, spread, power, colors) {
    for (let i = 0; i < n; i++) {
      const a = (-90 + (Math.random() - 0.5) * spread) * Math.PI / 180;
      const v = power * (0.6 + Math.random() * 0.6);
      parts.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        w: 6 + Math.random() * 7, h: 4 + Math.random() * 6,
        r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
        c: colors[Math.floor(Math.random() * colors.length)],
        life: 0, max: 220 + Math.random() * 120, shape: Math.random() < 0.3 ? 'circle' : 'rect',
      });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function tick() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life < p.max && p.y < innerHeight + 40);
    for (const p of parts) {
      p.life++;
      p.vy += 0.25;
      p.vx *= 0.99;
      p.vy *= 0.99;
      p.x += p.vx + Math.sin(p.life / 10) * 0.6;
      p.y += p.vy;
      p.r += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      if (p.shape === 'circle') { ctx.beginPath(); ctx.arc(0, 0, p.w / 2.4, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.fillRect(-p.w / 2, -p.h / 2 * Math.abs(Math.cos(p.life / 8)), p.w, p.h * Math.abs(Math.cos(p.life / 8)) + 1); }
      ctx.restore();
    }
    raf = parts.length ? requestAnimationFrame(tick) : null;
    if (!raf) ctx.clearRect(0, 0, innerWidth, innerHeight);
  }

  return {
    celebrate(color) {
      const colors = color ? [color, color, '#ffd166', '#ffffff', ...palette] : palette;
      const w = innerWidth, h = innerHeight;
      spawn(w * 0.1, h * 0.95, 90, 50, 22, colors);
      spawn(w * 0.9, h * 0.95, 90, 50, 22, colors);
      setTimeout(() => spawn(w * 0.5, h * 0.9, 120, 80, 24, colors), 350);
      setTimeout(() => { spawn(w * 0.25, h * 0.95, 60, 40, 20, colors); spawn(w * 0.75, h * 0.95, 60, 40, 20, colors); }, 900);
    },
    sprinkle(x, y, color) { spawn(x, y, 30, 160, 9, [color, '#ffd166', '#ffffff']); },
    /** DOM particle burst inside an element at (x%, y%) */
    burst(layer, xPct, yPct, color, n = 14) {
      for (let i = 0; i < n; i++) {
        const d = document.createElement('i');
        d.className = 'burst';
        const a = Math.random() * Math.PI * 2;
        const dist = 30 + Math.random() * 50;
        d.style.left = xPct + '%';
        d.style.top = yPct + '%';
        d.style.background = i % 3 === 0 ? '#ffd166' : color;
        d.style.setProperty('--dx', Math.cos(a) * dist + 'px');
        d.style.setProperty('--dy', Math.sin(a) * dist + 'px');
        layer.appendChild(d);
        setTimeout(() => d.remove(), 750);
      }
    },
  };
})();
