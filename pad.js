/* Drawing a signature with a finger or a mouse */
'use strict';
class Pad {
  constructor(canvas, onchange){
    this.c = canvas; this.s = []; this.on = onchange || (() => {}); let live = null; canvas.style.touchAction = 'none';
    const at = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    canvas.onpointerdown = e => { if (live) return; e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch {} live = { id:e.pointerId, p:[at(e)] }; this.s.push(live.p); this.draw(); };
    canvas.onpointermove = e => { if (live && live.id === e.pointerId) { live.p.push(at(e)); this.draw(); } };
    canvas.onpointerup = canvas.onpointercancel = e => { if (live && live.id === e.pointerId) { live = null; this.on(); } };
    window.addEventListener('resize', () => this.draw());
  }
  paint(x, k){
    x.lineWidth = 2.6 * k; x.lineCap = x.lineJoin = 'round'; x.strokeStyle = x.fillStyle = '#14307f';
    for (const s of this.s) { x.beginPath(); if (s.length === 1) { x.arc(s[0][0] * k, s[0][1] * k, 1.6 * k, 0, 7); x.fill(); continue; } x.moveTo(s[0][0] * k, s[0][1] * k); for (let i = 1; i < s.length - 1; i++) x.quadraticCurveTo(s[i][0] * k, s[i][1] * k, (s[i][0] + s[i + 1][0]) / 2 * k, (s[i][1] + s[i + 1][1]) / 2 * k); const l = s[s.length - 1]; x.lineTo(l[0] * k, l[1] * k); x.stroke(); }
  }
  draw(){ const r = this.c.getBoundingClientRect(), d = devicePixelRatio || 1; if (!r.width) return; this.c.width = r.width * d; this.c.height = r.height * d; this.paint(this.c.getContext('2d'), d); }
  clear(){ this.s = []; this.draw(); this.on(); }
  get empty(){ return this.s.reduce((t, s) => { for (let i = 1; i < s.length; i++) t += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]); return t; }, 0) < 40; }
  image(){ const p = this.s.flat(), xs = p.map(a => a[0]), ys = p.map(a => a[1]), m = 5, k = 4, x0 = Math.min(...xs) - m, y0 = Math.min(...ys) - m, c = el('canvas', { width:(Math.max(...xs) - x0 + m) * k, height:(Math.max(...ys) - y0 + m) * k }), x = c.getContext('2d'); x.translate(-x0 * k, -y0 * k); this.paint(x, k); return c; }
}
