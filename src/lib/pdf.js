// PDF semplice, scritto a mano: pagine A4 con testo, linee e immagini JPEG (il logo). Usa Helvetica e
// Helvetica-Bold, i caratteri standard che ogni lettore PDF ha già (non serve incorporarli),
// con la codifica WinAnsi: lettere accentate italiane e dell'Europa occidentale, virgolette
// «» e ’, trattini. Basta per il diario delle salite, funziona senza rete e senza librerie,
// e il file si crea subito (sul telefono il menu «Condividi» si può aprire solo subito
// dopo il tocco). Il file è tutto in ASCII: i caratteri oltre il 126 sono codici ottali e le
// immagini sono scritte in esadecimale.

// Larghezze dei caratteri WinAnsi 32–255 in millesimi del corpo (file AFM di Adobe)
const HELVETICA = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,500,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
const HELVETICA_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,556,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];

// Unicode → WinAnsi: da 160 a 255 è come Latin-1; da 128 a 159 sono questi
const WIN_ANSI = {
  0x20ac: 128, 0x201a: 130, 0x0192: 131, 0x201e: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x02c6: 136,
  0x2030: 137, 0x0160: 138, 0x2039: 139, 0x0152: 140, 0x017d: 142, 0x2018: 145, 0x2019: 146, 0x201c: 147,
  0x201d: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x02dc: 152, 0x2122: 153, 0x0161: 154, 0x203a: 155,
  0x0153: 156, 0x017e: 158, 0x0178: 159,
};
// Lettere e segni che WinAnsi non ha e che non sono «lettera + accento»
const SIMILAR = {
  'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ı': 'i', 'ħ': 'h', 'Ħ': 'H',
  '‐': '-', '‑': '-', '‒': '–', '−': '-', '′': '’', '″': '”', '\u2009': ' ', '\u202f': ' ',
};

const winAnsiCode = ch => {
  const cp = ch.codePointAt(0);
  if ((cp >= 32 && cp <= 126) || (cp >= 160 && cp <= 255)) return cp;
  return WIN_ANSI[cp] ?? null;
};

/** Testo → codici WinAnsi. Accenti stranieri tolti (č → c), emoji tolti, il resto «?» */
export function toWinAnsi(text) {
  const out = [];
  for (const ch of String(text ?? '').normalize('NFC')) {
    let code = winAnsiCode(ch) ?? (SIMILAR[ch] ? winAnsiCode(SIMILAR[ch]) : null);
    if (code !== null) { out.push(code); continue; }
    if (/\s/u.test(ch)) { out.push(32); continue; }
    const base = [...ch.normalize('NFD').replace(/\p{M}/gu, '')];
    if (base.length && base.join('') !== ch && base.every(c => winAnsiCode(c) !== null)) { base.forEach(c => out.push(winAnsiCode(c))); continue; }
    if (/[\p{Extended_Pictographic}\p{M}\p{Cf}\p{Cc}\u{FE00}-\u{FE0F}\u{1F3FB}-\u{1F3FF}]/u.test(ch)) continue;
    out.push(63);
  }
  return out;
}

/** Larghezza di un testo in punti */
export function textWidth(text, size, bold = false) {
  const table = bold ? HELVETICA_BOLD : HELVETICA;
  let w = 0;
  for (const c of toWinAnsi(text)) w += table[c - 32] || 0;
  return (w * size) / 1000;
}

/** Testo diviso in righe larghe al massimo maxWidth; le parole troppo lunghe si spezzano */
export function wrapText(text, maxWidth, size, bold = false) {
  const fits = s => textWidth(s, size, bold) <= maxWidth;
  const lines = [];
  let line = '';
  // Si va a capo solo agli spazi normali: «135\u00a0m» resta insieme
  for (const word of String(text ?? '').split(/[ \t\n\r]+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (fits(candidate)) { line = candidate; continue; }
    if (line) lines.push(line);
    let rest = [...word];
    while (rest.length > 1 && !fits(rest.join(''))) {
      let n = rest.length - 1;
      while (n > 1 && !fits(rest.slice(0, n).join(''))) n--;
      lines.push(rest.slice(0, n).join(''));
      rest = rest.slice(n);
    }
    line = rest.join('');
  }
  if (line) lines.push(line);
  return lines;
}

/** Testo che sta in maxWidth, accorciato con «…» se serve */
export function fitText(text, maxWidth, size, bold = false) {
  const s = String(text ?? '');
  if (textWidth(s, size, bold) <= maxWidth) return s;
  const chars = [...s];
  while (chars.length && textWidth(`${chars.join('').trimEnd()}…`, size, bold) > maxWidth) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

// --- Scrittura del file ------------------------------------------------------------
const num = v => String(Math.round(v * 100) / 100);

function pdfString(text) {
  let s = '(';
  for (const c of toWinAnsi(text)) {
    if (c === 40 || c === 41 || c === 92) s += `\\${String.fromCharCode(c)}`;
    else if (c > 126) s += `\\${c.toString(8).padStart(3, '0')}`;
    else s += String.fromCharCode(c);
  }
  return `${s})`;
}

// Testi delle informazioni del documento (titolo, autore): UTF-16, scritti in esadecimale
function infoString(text) {
  let hex = 'FEFF';
  const s = String(text);
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

function pdfDate(d) {
  const p = n => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const zone = `${off >= 0 ? '+' : '-'}${p(Math.floor(Math.abs(off) / 60))}'${p(Math.abs(off) % 60)}'`;
  return `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${zone}`;
}

/** Colore «#c2410c» → «0.76 0.25 0.05» */
function rgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex)) || [0, '00', '00', '00'];
  return [m[1], m[2], m[3]].map(h => num(parseInt(h, 16) / 255)).join(' ');
}

// Byte → esadecimale, a righe di 64 byte (il filtro ASCIIHexDecode ignora gli a capo)
function hexLines(bytes) {
  const lines = [];
  for (let i = 0; i < bytes.length; i += 64) {
    let line = '';
    for (const b of bytes.subarray(i, i + 64)) line += b.toString(16).padStart(2, '0');
    lines.push(line);
  }
  return lines.join('\n');
}

export const A4 = { width: 595.28, height: 841.89 };

/** Documento PDF: le coordinate si misurano in punti dall'angolo in alto a sinistra */
export class PdfDocument {
  constructor({ width = A4.width, height = A4.height } = {}) {
    this.width = width;
    this.height = height;
    this.pages = [];
    this.page = null;
    this.images = new Map();
  }

  addPage() {
    this.page = [];
    this.pages.push(this.page);
    return this.pages.length;
  }

  /** Testo con la linea di base a y; align «right» allinea a destra in x + width */
  text(str, x, y, { size = 10, bold = false, color = '#000000', align = 'left', width = 0 } = {}) {
    if (!String(str ?? '').length) return;
    const tx = align === 'right' ? x + width - textWidth(str, size, bold) : x;
    this.page.push(`BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${rgb(color)} rg ${num(tx)} ${num(this.height - y)} Td ${pdfString(str)} Tj ET`);
  }

  line(x1, y1, x2, y2, { width = 1, color = '#000000' } = {}) {
    this.page.push(`${num(width)} w ${rgb(color)} RG ${num(x1)} ${num(this.height - y1)} m ${num(x2)} ${num(this.height - y2)} l S`);
  }

  rect(x, y, w, h, { color = '#000000' } = {}) {
    this.page.push(`${rgb(color)} rg ${num(x)} ${num(this.height - y - h)} ${num(w)} ${num(h)} re f`);
  }

  /** Immagine JPEG a colori (il logo): img = { width, height, jpeg: i byte del file }, nel riquadro x, y, w, h */
  image(img, x, y, w, h) {
    if (!this.images.has(img)) this.images.set(img, `Im${this.images.size + 1}`);
    this.page.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this.height - y - h)} cm /${this.images.get(img)} Do Q`);
  }

  /** Il file, come byte */
  toBytes({ title = '', author = '', subject = '', creator = '', date = new Date() } = {}) {
    const objects = [];
    const add = body => objects.push(body);
    const catalog = add('');
    const pagesRef = add('');
    const regular = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    // Immagini: il JPEG scritto in esadecimale, così anche il file con il logo resta in ASCII
    const images = [...this.images].map(([img, name]) => {
      const data = `${hexLines(img.jpeg)}>`;
      const ref = add(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB `
        + `/BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${data.length} >>\nstream\n${data}\nendstream`);
      return `/${name} ${ref} 0 R`;
    });
    const xobjects = images.length ? ` /XObject << ${images.join(' ')} >>` : '';
    const kids = (this.pages.length ? this.pages : [[]]).map(ops => {
      const content = ops.join('\n');
      const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      return add(`<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${num(this.width)} ${num(this.height)}] `
        + `/Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >>${xobjects} >> /Contents ${stream} 0 R >>`);
    });
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesRef} 0 R >>`;
    objects[pagesRef - 1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    const meta = [['Title', title], ['Author', author], ['Subject', subject], ['Creator', creator]]
      .filter(([, v]) => v).map(([k, v]) => `/${k} ${infoString(v)}`);
    const info = add(`<< ${[...meta, `/CreationDate (${pdfDate(date)})`].join(' ')} >>`);

    let out = '%PDF-1.4\n';
    const offsets = objects.map((body, i) => {
      const at = out.length;
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
      return at;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    out += offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i);
    return bytes;
  }
}
