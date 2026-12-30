/* Reading Word, Excel, CSV and PDF files in the browser, and writing ZIP files */
'use strict';
const LIMIT = 200 * 1024 * 1024;
async function inflate(bytes, how){ return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(how))).arrayBuffer()); }
async function readZip(buf){ // returns a function: name -> bytes or null
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.length); let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw fail('הקובץ לא תקין או מוגן בסיסמה');
  const files = {}; let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n--; ) { const L = v.getUint16(p + 28, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + L)); files[name] = { how:v.getUint16(p + 10, true), size:v.getUint32(p + 20, true), full:v.getUint32(p + 24, true), at:v.getUint32(p + 42, true) }; p += 46 + L + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
  return async name => { const f = files[name]; if (!f) return null; if (f.full > LIMIT) throw fail('הקובץ גדול מדי'); const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), d = b.subarray(s, s + f.size); return f.how ? inflate(d, 'deflate-raw') : d; };
}
const xml = bytes => new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml'), kids = (n, name) => [...n.getElementsByTagNameNS('*', name)];
function decodeText(buf){ const b = new Uint8Array(buf); if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b); try { return new TextDecoder('utf-8', { fatal:true }).decode(b); } catch { return new TextDecoder('windows-1255').decode(b); } }

/* ---------- Text ---------- */
async function docxText(buf){
  const doc = await (await readZip(buf))('word/document.xml'); if (!doc) throw fail('זה לא קובץ Word תקין'); // text deleted with tracked changes is left out
  return kids(xml(doc), 'p').filter(p => !kids(p, 'p').length).map(p => { let s = ''; const walk = n => { for (const c of n.childNodes) { const k = c.localName; if (k === 't') s += c.textContent; else if (k === 'tab') s += '\t'; else if (k === 'br' || k === 'cr') s += '\n'; else if (k !== 'del' && k !== 'instrText' && k !== 'pPr') walk(c); } }; walk(p); return s; }).join('\n');
}
async function pdfPages(bytes){ // text of each page, with Hebrew lines in reading order
  const pdf = await viewPdf(bytes), out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const lines = []; for (const t of (await (await pdf.getPage(i)).getTextContent()).items) { if (!t.str || !t.str.trim()) continue; const y = t.transform[5], h = Math.abs(t.transform[3]) || 10; let l = lines.find(l => Math.abs(l.y - y) < Math.max(h, l.h) * .45); if (!l) lines.push(l = { y, h, it:[] }); l.it.push({ s:t.str, x:t.transform[4], w:t.width, h }); }
    out.push(lines.sort((a, b) => b.y - a.y).map(l => {
      const heb = s => /[\u0590-\u05ff]/.test(s), all = l.it.map(t => t.s).join(''), rtl = (all.match(/[\u0590-\u05ff]/g) || []).length > (all.match(/[A-Za-z]/g) || []).length; let a = l.it.sort((p, q) => rtl ? q.x - p.x : p.x - q.x);
      if (rtl) { const r = []; let run = []; for (const t of a) { if (/[A-Za-z0-9]/.test(t.s) && !heb(t.s)) run.unshift(t); else { r.push(...run, t); run = []; } } a = [...r, ...run]; }
      let s = ''; a.forEach((t, k) => { const p = a[k - 1]; if (p) { const gap = Math.max(t.x - (p.x + p.w), p.x - (t.x + t.w)); if (gap > t.h * .13 && !/\s$/.test(s) && !/^\s/.test(t.s)) s += ' '; } s += t.s; }); return s.replace(/\s+/g, ' ').trim();
    }).filter(Boolean).join('\n'));
  }
  return out;
}
async function textOf(file){
  const n = file.name.toLowerCase(); if (file.size > 60e6) throw fail('הקובץ גדול מדי');
  if (n.endsWith('.docx')) return docxText(await file.arrayBuffer()); if (n.endsWith('.doc')) throw fail('זה קובץ Word ישן. שמרו אותו כ-docx ונסו שוב.');
  if (n.endsWith('.pdf')) { const t = (await pdfPages(new Uint8Array(await file.arrayBuffer()))).join('\n'); if (t.replace(/\s/g, '').length < 20) throw fail('אין בקובץ טקסט, כנראה הוא סרוק. אפשר להוציא ממנו טקסט בכלי "טקסט מסריקה".'); return t; }
  if (/\.(txt|md|csv)$/.test(n)) return decodeText(await file.arrayBuffer()); throw fail('אפשר Word (docx), PDF או טקסט');
}

/* ---------- Tables ---------- */
function parseCsv(t){
  t = t.replace(/^\ufeff/, ''); const head = t.split(/\r?\n/, 1)[0], sep = ['\t', ';', ','].map(s => [head.split(s).length, s]).sort((a, b) => b[0] - a[0])[0][1], rows = []; let r = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) { const x = t[i]; if (q) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"' && !c) q = true; else if (x === sep) { r.push(c.trim()); c = ''; } else if (x === '\n' || x === '\r') { if (x === '\r' && t[i + 1] === '\n') i++; r.push(c.trim()); rows.push(r); r = []; c = ''; } else c += x; }
  if (c || r.length) { r.push(c.trim()); rows.push(r); } return rows;
}
async function readXlsx(buf){
  const get = await readZip(buf), wbx = await get('xl/workbook.xml'); if (!wbx) throw fail('זה לא קובץ אקסל תקין'); const wb = xml(wbx), rel = {}; kids(xml(await get('xl/_rels/workbook.xml.rels')), 'Relationship').forEach(r => { const t = r.getAttribute('Target'); rel[r.getAttribute('Id')] = t.startsWith('/') ? t.slice(1) : 'xl/' + t; });
  const ss = await get('xl/sharedStrings.xml'), text = n => kids(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join(''), strs = ss ? kids(xml(ss), 'si').map(text) : [], st = await get('xl/styles.xml'), dates = []; const base = kids(wb, 'workbookPr')[0]?.getAttribute('date1904') === '1' ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  if (st) { const s = xml(st), own = {}; kids(s, 'numFmt').forEach(f => { own[f.getAttribute('numFmtId')] = f.getAttribute('formatCode'); }); const xfs = kids(s, 'cellXfs')[0]; if (xfs) kids(xfs, 'xf').forEach((x, i) => { const id = +x.getAttribute('numFmtId'), code = (own[id] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''); dates[i] = id >= 14 && id <= 17 || id === 22 || /[dy]/i.test(code); }); }
  const out = []; for (const s of kids(wb, 'sheet')) {
    const file = await get(rel[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id')]); if (!file) continue; const rows = [];
    for (const r of kids(xml(file), 'row')) { const y = +r.getAttribute('r') - 1 || rows.length, row = rows[y] = []; for (const c of kids(r, 'c')) { const ref = (c.getAttribute('r') || '').replace(/\d/g, ''), x = ref ? [...ref].reduce((a, l) => a * 26 + l.charCodeAt(0) - 64, 0) - 1 : row.length, t = c.getAttribute('t'), v = kids(c, 'v')[0]?.textContent ?? ''; let val = t === 's' ? strs[+v] ?? '' : t === 'inlineStr' ? text(c) : t === 'b' ? (v === '1' ? 'כן' : 'לא') : v; if (!t || t === 'n') if (v !== '') { if (dates[+c.getAttribute('s')]) val = showDay(new Date(base + Math.floor(+v) * 864e5).toISOString().slice(0, 10)); else val = String(+(+v).toPrecision(15)); } row[x] = val.trim(); } }
    out.push({ name:s.getAttribute('name'), rows:Array.from(rows, r => Array.from(r || [], c => c ?? '')) });
  }
  return out;
}
async function readTable(file){ const n = file.name.toLowerCase(); if (/\.xls[xm]$/.test(n)) return readXlsx(await file.arrayBuffer()); if (n.endsWith('.xls')) throw fail('זה קובץ אקסל ישן. שמרו אותו כ-xlsx ונסו שוב.'); if (/\.(csv|txt|tsv)$/.test(n)) return [{ name:file.name, rows:parseCsv(decodeText(await file.arrayBuffer())) }]; throw fail('אפשר אקסל (xlsx) או CSV'); }
// Finds the header row and returns { head, rows }, without empty rows
function shape(rows){ const width = Math.max(0, ...rows.slice(0, 50).map(r => r.filter(Boolean).length)), at = rows.findIndex(r => r.filter(Boolean).length >= Math.max(1, Math.ceil(width * .6))); if (at < 0) throw fail('הטבלה ריקה'); const seen = {}, n = Math.max(...rows.slice(at).map(r => r.length)), head = Array.from({ length:n }, (_, i) => { let h = rows[at][i] || 'עמודה ' + (i + 1); if (seen[h]) h += ` (${++seen[h]})`; else seen[h] = 1; return h; }); return { head, rows:rows.slice(at + 1).filter(r => r.some(Boolean)).map(r => Array.from({ length:n }, (_, i) => r[i] ?? '')) }; }

/* ---------- ZIP writing, without compression ---------- */
const CRC = Uint32Array.from({ length:256 }, (_, n) => { for (let k = 8; k--; ) n = n & 1 ? n >>> 1 ^ 0xedb88320 : n >>> 1; return n >>> 0; });
function makeZip(files){ // [{ name, bytes }]
  const parts = [], dir = []; let at = 0; const enc = new TextEncoder();
  for (const f of files) { const n = enc.encode(f.name); let c = -1; for (const x of f.bytes) c = c >>> 8 ^ CRC[(c ^ x) & 255]; c = (c ^ -1) >>> 0; const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true); h.setUint32(14, c, true); h.setUint32(18, f.bytes.length, true); h.setUint32(22, f.bytes.length, true); h.setUint16(26, n.length, true); parts.push(h, n, f.bytes);
    const d = new DataView(new ArrayBuffer(46)); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 33, true); d.setUint32(16, c, true); d.setUint32(20, f.bytes.length, true); d.setUint32(24, f.bytes.length, true); d.setUint16(28, n.length, true); d.setUint32(42, at, true); dir.push(d, n); at += 30 + n.length + f.bytes.length; }
  const size = dir.reduce((s, x) => s + x.byteLength, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true); return new Blob([...parts, ...dir, e], { type:'application/zip' });
}
