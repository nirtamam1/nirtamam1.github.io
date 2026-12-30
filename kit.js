/* Shared parts for all tools. Everything runs in the browser: files are never uploaded. */
'use strict';
const $ = id => document.getElementById(id);
function el(tag, props = {}, ...kids){ const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat().filter(k => k != null && k !== false)); return n; }
const link = (text, onclick, more = {}) => el('button', { type:'button', className:'link', textContent:text, onclick, ...more });
const store = {
  get(k, d){ try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v){ try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch { toast('אין מקום לשמירה בדפדפן'); return false; } }
};
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
const isoDay = (d = new Date()) => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const showDay = s => s ? s.split('-').reverse().join('/') : '';
const money = n => n.toLocaleString('he-IL', { minimumFractionDigits:n % 1 ? 2 : 0, maximumFractionDigits:2 }) + ' ₪';
function intl(v){ let d = (v || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('9720')) d = '972' + d.slice(4); return d.startsWith('0') ? '972' + d.slice(1) : d; }
const waLink = (phone, text) => `https://wa.me/${intl(phone)}?text=${encodeURIComponent(text)}`;
const fileName = s => (s || 'מסמך').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 100) || 'מסמך';
let toastTimer;
function toast(t){
  const box = $('toast') || document.body.appendChild(el('div', { id:'toast' })); box.setAttribute('role', 'status');
  box.textContent = t; box.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => box.hidden = true, 3500);
}
async function busy(btn, label, fn){
  const old = btn.textContent; btn.disabled = true; btn.textContent = label;
  try { return await fn(); } catch (e) { console.error(e); toast(e.shown ? e.message : 'משהו השתבש. נסו שוב.'); } finally { btn.disabled = false; btn.textContent = old; }
}
const fail = msg => Object.assign(Error(msg), { shown:true });

/* Path at the top. For a level between the home page and a tool, add it here: ['עורכי דין', '/law/'] */
const ROOT = [['כל הכלים', '/']];
// Tools explained in help.html get a link to their part of the guide
const HELP = (location.pathname.match(/\/(documents|exhibits|pdf|redact|scan|requests|quote|meeting|projects|clock|deadlines|compare|tables|bulk|ocr|compress|rent|expenses|quicksign|selfsign)(\.html)?$/) || [])[1];
if (!document.body.dataset.guest) document.querySelector('main').prepend(el('nav', { className:'crumbs', ariaLabel:'ניווט' }, ROOT.map(([t, h]) => el('a', { textContent:t, href:h })), el('span', { textContent:document.title }), HELP && el('a', { className:'how', textContent:'איך משתמשים?', href:'/help.html#' + HELP })));

/* ---------- Files ---------- */
function download(data, name, type = 'application/pdf'){
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  el('a', { href:url, download:name }).click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function shareFile(bytes, name){ // phones: opens the share menu. Computers: downloads.
  const file = new File([bytes], name, { type:'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files:[file] })) { try { return await navigator.share({ files:[file] }); } catch (e) { if (e.name === 'AbortError') return; } }
  download(bytes, name); toast('הקובץ ירד. אפשר לצרף אותו להודעה.');
}
function csv(rows, name){
  const safe = v => { v = String(v ?? ''); return '"' + (/^[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""') + '"'; };
  download('\ufeff' + rows.map(r => r.map(safe).join(',')).join('\r\n'), name, 'text/csv');
}
function dropZone(zone, input, take){
  input.onchange = () => { const f = [...input.files]; input.value = ''; if (f.length) take(f); };
  zone.ondragover = e => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = e => { e.preventDefault(); zone.classList.remove('over'); const f = [...e.dataTransfer.files]; if (f.length) take(f); };
}
// Copy of a tool's saved data, for moving to another computer
function backupLinks(key, reload){
  const pick = el('input', { type:'file', accept:'.json', hidden:true, onchange:async () => {
    try { const j = JSON.parse(await pick.files[0].text()); if (j.key !== key) throw 0; if (confirm('להחליף את מה ששמור כאן בתוכן הגיבוי?')) { store.set(key, j.data); reload(); toast('הגיבוי נטען'); } }
    catch { toast('הקובץ לא מתאים לכלי הזה'); } pick.value = '';
  } });
  return el('p', { className:'hint' }, 'הנתונים נשמרים רק בדפדפן הזה. ', link('הורדת גיבוי', () => download(JSON.stringify({ key, data:store.get(key, null) }), key + '-backup.json', 'application/json'), { style:'padding:0' }), ' | ', link('טעינת גיבוי', () => pick.click(), { style:'padding:0' }), pick);
}
// The full signature tool belongs to the site owner. Everyone else gets the simple one, which needs no server
const canSign = (() => { try { return !!localStorage.getItem('signKey'); } catch { return false; } })();
// Hands a text document to the signature tool on the same site
function toSign(d){
  try { localStorage.setItem('signDraft', JSON.stringify({ at:Date.now(), title:'', body:'', name:'', phone:'', email:'', ...d })); } catch {}
  location.href = canSign ? '/auto_sign/' : '/quicksign.html';
}

/* ---------- PDF libraries, loaded only when needed ---------- */
const CDN = 'https://cdn.jsdelivr.net/npm/';
const LIBS = {
  pdfjs:['pdfjs-dist@3.11.174/build/pdf.min.js', 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e'],
  pdflib:['pdf-lib@1.17.1/dist/pdf-lib.min.js', 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI']
};
const loading = {};
function lib(name){
  return loading[name] = loading[name] || new Promise((ok, no) => {
    const [src, integrity] = LIBS[name];
    document.head.append(el('script', { src:CDN + src, integrity, crossOrigin:'anonymous', onload:ok, onerror(){ delete loading[name]; no(fail('טעינת רכיב ה-PDF נכשלה. בדקו את החיבור לאינטרנט.')); } }));
  });
}
async function viewPdf(bytes){
  await lib('pdfjs'); pdfjsLib.GlobalWorkerOptions.workerSrc = CDN + 'pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  try {
    return await pdfjsLib.getDocument({ data:bytes.slice(), isEvalSupported:false, cMapUrl:CDN + 'pdfjs-dist@3.11.174/cmaps/', cMapPacked:true, standardFontDataUrl:CDN + 'pdfjs-dist@3.11.174/standard_fonts/' }).promise;
  } catch (e) { throw fail(e.name === 'PasswordException' ? 'הקובץ מוגן בסיסמה. שמרו עותק בלי סיסמה ונסו שוב.' : 'לא הצלחתי לפתוח את הקובץ. ודאו שזה PDF תקין.'); }
}
async function editPdf(bytes){
  await lib('pdflib');
  try { return await PDFLib.PDFDocument.load(bytes, { updateMetadata:false }); }
  catch { throw fail('הקובץ מוגן או לא תקין. נסו להדפיס אותו ל-PDF ולהעלות שוב.'); }
}
// Turns any picture or PDF the person picked into PDF bytes
async function asPdf(file){
  if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) return new Uint8Array(await file.arrayBuffer());
  let bmp; try { bmp = await createImageBitmap(file); } catch { throw fail(`אי אפשר לפתוח את "${file.name}". אפשר PDF, JPG או PNG.`); }
  const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height)), c = el('canvas', { width:bmp.width * k, height:bmp.height * k }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
  return canvasesToPdf([c], true);
}
const canvasBytes = (c, type = 'image/jpeg', q = .9) => new Promise(r => c.toBlob(async b => r(new Uint8Array(await b.arrayBuffer())), type, q));
// a4: fit each picture on an A4 page. Otherwise size is [width, height] in points per page.
async function canvasesToPdf(list, a4, sizes){
  await lib('pdflib'); const doc = await PDFLib.PDFDocument.create();
  for (let i = 0; i < list.length; i++) {
    const c = list[i], img = await doc.embedJpg(await canvasBytes(c)), land = c.width > c.height;
    const [W, H] = sizes ? sizes[i] : land ? [841.89, 595.28] : [595.28, 841.89], k = sizes ? 0 : Math.min(W / c.width, H / c.height), w = sizes ? W : c.width * k, h = sizes ? H : c.height * k;
    doc.addPage([W, H]).drawImage(img, { x:(W - w) / 2, y:(H - h) / 2, width:w, height:h });
  }
  return doc.save();
}
// Draws a page only while it is near the screen, so long files do not fill a phone's memory
const watcher = new IntersectionObserver(list => list.forEach(async e => {
  const p = e.target.info;
  if (!e.isIntersecting) { if (p.task) p.task.cancel(); p.task = null; p.canvas.width = p.canvas.height = 0; return; }
  if (p.task) return;
  const v = p.page.getViewport({ scale:p.div.clientWidth * Math.min(Math.max(devicePixelRatio || 1, 1.5), 2) / p.vp.width, rotation:p.vp.rotation });
  p.canvas.width = v.width; p.canvas.height = v.height; p.task = p.page.render({ canvasContext:p.canvas.getContext('2d'), viewport:v });
  try { await p.task.promise; } catch (err) { if (err.name !== 'RenderingCancelledException') console.error(err); }
}), { rootMargin:'900px 0px' });
function pageView(page, turn = 0){
  const vp = page.getViewport({ scale:1, rotation:(page.rotate + turn) % 360 }), canvas = el('canvas', { width:0, height:0 }), div = el('div', { className:'page' }, canvas);
  div.style.aspectRatio = vp.width + '/' + vp.height; div.info = { page, vp, canvas, div, task:null }; watcher.observe(div); return div;
}

/* ---------- Drawing on existing pages ---------- */
// Size of a page as people see it, after rotation and cropping
function seen(page){ const b = page.getCropBox(), side = page.getRotation().angle % 180 !== 0; return side ? { w:b.height, h:b.width } : { w:b.width, h:b.height }; }
// Places a picture at x, y from the top left corner as seen, in points
function putImage(page, img, x, y, w, h){
  const L = PDFLib, b = page.getCropBox(), r = ((page.getRotation().angle % 360) + 360) % 360;
  const at = (px, py) => r === 90 ? [b.x + py, b.y + px] : r === 180 ? [b.x + b.width - px, b.y + py] : r === 270 ? [b.x + b.width - py, b.y + b.height - px] : [b.x + px, b.y + b.height - py];
  const o = at(x, y + h), u = at(x + w, y + h), v = at(x, y), name = page.node.newXObject('Kit', img.ref);
  page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(u[0]-o[0], u[1]-o[1], v[0]-o[0], v[1]-o[1], o[0], o[1]), L.drawObject(name), L.popGraphicsState());
}
const FONT = 'Arial, "Noto Sans Hebrew", sans-serif';
const isLtr = s => { const m = s.match(/[A-Za-z\u0590-\u06FF]/); return !!m && /[A-Za-z]/.test(m[0]); };
// Text as a sharp transparent picture, so Hebrew always looks right
function textCanvas(text, size, { color = '#16213a', bold = false, turn = 0, alpha = 1 } = {}){
  const k = 5, c = el('canvas'), x = c.getContext('2d'), font = `${bold ? 'bold ' : ''}${size * k}px ${FONT}`; x.font = font;
  const w = Math.ceil(x.measureText(text).width + size * k * .3), h = Math.ceil(size * k * 1.35), a = turn * Math.PI / 180, s = Math.abs(Math.sin(a)), t = Math.abs(Math.cos(a));
  c.width = Math.ceil(w * t + h * s); c.height = Math.ceil(w * s + h * t);
  x.translate(c.width / 2, c.height / 2); x.rotate(a); x.font = font; x.fillStyle = color; x.globalAlpha = alpha; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = isLtr(text) ? 'ltr' : 'rtl'; x.fillText(text, 0, 0);
  return { c, w:c.width / k, h:c.height / k };
}
async function putText(doc, page, text, size, place, o){ // place: (page size, text size) => [x, y]
  const t = textCanvas(text, size, o), s = seen(page), [x, y] = place(s, t); putImage(page, await doc.embedPng(await canvasBytes(t.c, 'image/png')), x, y, t.w, t.h);
}
async function numberPages(doc, start = 1, from = 0){
  const pages = doc.getPages(); for (let i = from; i < pages.length; i++) await putText(doc, pages[i], String(start + i - from), 11, (s, t) => [(s.w - t.w) / 2, s.h - t.h - 12], { bold:true });
}

/* ---------- New A4 pages with Hebrew text ---------- */
class Paper {
  constructor(){ this.W = 595; this.H = 842; this.M = 56; this.k = 2.8; this.pages = []; this.add(); }
  add(){ const c = el('canvas', { width:Math.round(this.W * this.k), height:Math.round(this.H * this.k) }), x = this.x = c.getContext('2d'); x.scale(this.k, this.k); x.fillStyle = '#fff'; x.fillRect(0, 0, this.W, this.H); this.pages.push(c); this.y = this.M; }
  need(h){ if (this.y + h > this.H - this.M) this.add(); }
  gap(h){ this.y += h; }
  rule(color = '#cdd4e0'){ this.need(8); this.x.fillStyle = color; this.x.fillRect(this.M, this.y + 3, this.W - 2 * this.M, .8); this.y += 8; }
  font(size, bold){ this.x.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`; }
  wrap(text, size, bold, width){
    this.font(size, bold); const rows = [];
    for (const para of String(text).replace(/\r/g, '').replace(/\t/g, '    ').split('\n')) {
      let cur = ''; const ltr = isLtr(para);
      for (let w of para.match(/[^ ]* |[^ ]+$/g) || ['']) {
        if (cur && this.x.measureText((cur + w).trimEnd()).width > width) { rows.push([cur.trimEnd(), ltr]); cur = ''; }
        while (this.x.measureText(w.trimEnd()).width > width) { let n = 1; while (this.x.measureText(w.slice(0, n + 1)).width <= width) n++; rows.push([w.slice(0, n), ltr]); w = w.slice(n); }
        cur += w;
      }
      rows.push([cur.trimEnd(), ltr]);
    }
    return rows;
  }
  put(s, x, y, size, { bold, color = '#16213a', align = 'right', ltr = isLtr(s) } = {}){ this.font(size, bold); const c = this.x; c.fillStyle = color; c.direction = ltr ? 'ltr' : 'rtl'; c.textAlign = align; c.textBaseline = 'alphabetic'; c.fillText(s, x, y); }
  text(text, size = 12, o = {}){
    const lh = size * 1.55;
    for (const [s, ltr] of this.wrap(text, size, o.bold, this.W - 2 * this.M)) { this.need(lh); const side = o.center ? 'center' : ltr ? 'left' : 'right'; this.put(s, side === 'center' ? this.W / 2 : side === 'left' ? this.M : this.W - this.M, this.y + size * 1.1, size, { ...o, align:side, ltr }); this.y += lh; }
  }
  // cols: widths from right to left, adding up to 1. Numbers are aligned to the left edge of their column.
  row(cells, cols, { bold, size = 11, fill } = {}){
    const full = this.W - 2 * this.M, lh = size * 1.5, wrapped = cells.map((c, i) => this.wrap(c, size, bold, cols[i] * full - 10)), h = Math.max(...wrapped.map(w => w.length)) * lh + 6; this.need(h);
    if (fill) { this.x.fillStyle = fill; this.x.fillRect(this.M, this.y, full, h); }
    let x = this.W - this.M;
    wrapped.forEach((rows, i) => { rows.forEach(([s], j) => this.put(s, i ? x - cols[i] * full + 5 : x - 5, this.y + size * 1.15 + 2 + j * lh, size, { bold, align:i ? 'left' : 'right', ltr:i ? false : isLtr(s) })); x -= cols[i] * full; });
    this.y += h; this.x.fillStyle = '#cdd4e0'; this.x.fillRect(this.M, this.y - .8, full, .6);
  }
  pdf(){ return canvasesToPdf(this.pages, false, this.pages.map(() => [595.28, 841.89])); }
}
