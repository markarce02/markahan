// What is drawn over the camera: four corner windows, and green boxes that glide with the black squares.
const NAMES = ['tl', 'tr', 'bl', 'br'], gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Returns aim(found), to be called after each check. In between, the boxes keep moving on every screen refresh.
// G is the shape of the sheet being scanned, so the windows sit where its corners will be.
export function makeAim(ov, alive, G) {
  let size = null, shown = null, goal = null, last = 0, clean = false, gone = 0;
  function draw() {
    const k = 960 / Math.max(size.w, size.h), w = Math.round(size.w * k), h = Math.round(size.h * k), x = ov.getContext('2d'); if (ov.width !== w || ov.height !== h) { ov.width = w; ov.height = h; } else x.clearRect(0, 0, w, h);
    const pw = Math.min(w * 0.9, h * 0.88 * G.w / G.h), mm = pw / G.w, l = (w - pw) / 2, t = (h - G.h * mm) / 2, s = Math.min(pw * 0.24, G.h * mm * 0.5); // where the page would sit if held straight
    x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, 0, w, h);
    for (const n of NAMES) {
      const cx = l + G.markers[n][0] * mm, cy = t + G.markers[n][1] * mm, x0 = Math.max(0, cx - s / 2), y0 = Math.max(0, cy - s / 2), ww = Math.min(w, cx + s / 2) - x0, hh = Math.min(h, cy + s / 2) - y0;
      x.clearRect(x0, y0, ww, hh); x.lineWidth = 2; x.strokeStyle = 'rgba(255,255,255,.8)'; x.strokeRect(x0, y0, ww, hh);
    }
    if (!shown) return; const r = G.M * mm * 0.75;
    x.lineWidth = 5; x.strokeStyle = '#1fe03a'; for (const p of shown) x.strokeRect(p[0] * k - r, p[1] * k - r, 2 * r, 2 * r);
  }
  function step(now) {
    if (!alive()) return; requestAnimationFrame(step); const dt = Math.min(100, now - last); last = now; if (!size) return;
    if (goal && gone && now - gone > 250) { goal = shown = null; clean = false; }
    if (goal) {
      const ahead = Math.min(160, Math.max(0, now - goal.at)), pull = 1 - Math.exp(-dt / 40); // guesses where the paper is now from how fast it was going
      shown = shown.map((s, i) => [0, 1].map((a) => s[a] + (goal.p[i][a] + goal.v[i][a] * ahead - s[a]) * pull)); draw();
    } else if (!clean) { draw(); clean = true; }
  }
  requestAnimationFrame(step);
  return (f, at = performance.now()) => { // at: when the picture was taken
    if (!size || size.w !== f.w || size.h !== f.h) { size = { w: f.w, h: f.h }; clean = false; } if (!f.points) { gone ||= performance.now(); return; } gone = 0;
    let p = NAMES.map((n) => f.points[n]); const short = Math.min(f.w, f.h);
    if (goal) { const left = [...p]; p = goal.p.map((g) => { left.sort((a, b) => gap(a, g) - gap(b, g)); return left.shift(); }); } // a page read upside down keeps its boxes in place
    if (!goal || p.some((q, i) => gap(q, goal.p[i]) > short * 0.3)) { shown = p; goal = { p, v: p.map(() => [0, 0]), at }; return; }
    const dt = Math.max(16, at - goal.at), still = short * 0.00002; // tiny shakes are not movement
    const v = p.map((q, i) => { const s = [0, 1].map((a) => (q[a] - goal.p[i][a]) / dt); return Math.hypot(...s) < still ? [0, 0] : s.map((z, a) => z * 0.7 + goal.v[i][a] * 0.3); });
    goal = { p, v, at };
  };
}
