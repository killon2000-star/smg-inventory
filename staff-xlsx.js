/* 직원 화면용 작은 엑셀 읽고 쓰기. 외부 라이브러리 없이 xlsx(압축·무압축, 공유 문자열)를 다룹니다. */
(function (root) {
  'use strict';

  function concat(parts) {
    const list = parts.map(p => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
    let len = 0;
    for (const p of list) len += p.length;
    const out = new Uint8Array(len);
    let o = 0;
    for (const p of list) { out.set(p, o); o += p.length; }
    return out;
  }
  function u16(n) { return [n & 255, (n >> 8) & 255]; }
  function u32(n) { return [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]; }
  function crc32(u8) {
    let c = ~0;
    for (let i = 0; i < u8.length; i++) {
      c ^= u8[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
    }
    return ~c >>> 0;
  }
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function zipStore(files) {
    const names = Object.keys(files);
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const name of names) {
      const data = files[name];
      const nb = enc.encode(name);
      const crc = crc32(data);
      const local = concat([
        u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length), u16(nb.length), u16(0),
        nb, data
      ]);
      const central = concat([
        u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length),
        u16(nb.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset),
        nb
      ]);
      locals.push(local);
      centrals.push(central);
      offset += local.length;
    }
    const centralBlob = concat(centrals);
    const eocd = concat([
      u32(0x06054b50), u16(0), u16(0), u16(names.length), u16(names.length),
      u32(centralBlob.length), u32(offset), u16(0)
    ]);
    return concat([...locals, centralBlob, eocd]);
  }

  async function inflateRaw(u8) {
    if (typeof DecompressionStream !== 'function') throw new Error('이 브라우저에서는 압축 엑셀을 열 수 없어요.');
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([u8]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unzip(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    const start = Math.max(0, u8.length - 22 - 65536);
    for (let i = u8.length - 22; i >= start; i--) {
      if (u8[i] === 0x50 && u8[i + 1] === 0x4b && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('엑셀 파일을 열지 못했어요.');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let n = 0; n < count; n++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
      const ln = dv.getUint16(localOff + 26, true);
      const le = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + ln + le;
      const comp = u8.subarray(dataStart, dataStart + compSize);
      let data = comp;
      if (method === 8) data = await inflateRaw(comp);
      else if (method !== 0) throw new Error('지원하지 않는 엑셀 압축이에요.');
      files[name.replace(/\\/g, '/')] = data;
      p += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  function xmlEsc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  }
  function xmlDec(s) {
    return String(s ?? '').replace(/&(lt|gt|quot|apos|amp|#x[0-9a-fA-F]+|#[0-9]+);/g, (all, k) => {
      const named = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
      if (Object.prototype.hasOwnProperty.call(named, k)) return named[k];
      const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return n > 0 && n <= 0x10FFFF && !(n >= 0xD800 && n <= 0xDFFF) ? String.fromCodePoint(n) : all;
    });
  }
  function colName(i) {
    let n = i + 1, s = '';
    while (n) { n--; s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); }
    return s;
  }
  function colIdx(ref) {
    const letters = String(ref || '').replace(/[0-9]/g, '');
    let n = 0;
    for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return Math.max(0, n - 1);
  }
  function sheetXml(rows) {
    const body = (rows || []).map((row, r) => {
      const cells = (row || []).map((val, c) => {
        if (val == null || val === '') return '';
        const ref = colName(c) + (r + 1);
        if (typeof val === 'number' && isFinite(val)) return `<c r="${ref}"><v>${val}</v></c>`;
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(val)}</t></is></c>`;
      }).join('');
      return `<row r="${r + 1}">${cells}</row>`;
    }).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
  }

  async function write(sheets) {
    const list = (sheets && sheets.length ? sheets : [{ name: 'Sheet1', rows: [] }]).slice(0, 20);
    const files = {};
    const overrides = [];
    const wbRels = [];
    const wbSheets = [];
    list.forEach((sh, i) => {
      const n = i + 1;
      const path = `xl/worksheets/sheet${n}.xml`;
      files[path] = enc.encode(sheetXml(sh.rows || []));
      overrides.push(`<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
      wbRels.push(`<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`);
      const name = xmlEsc(String(sh.name || ('Sheet' + n)).slice(0, 31));
      wbSheets.push(`<sheet name="${name}" sheetId="${n}" r:id="rId${n}"/>`);
    });
    files['[Content_Types].xml'] = enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      overrides.join('') + `</Types>`
    );
    files['_rels/.rels'] = enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`
    );
    files['xl/workbook.xml'] = enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${wbSheets.join('')}</sheets></workbook>`
    );
    files['xl/_rels/workbook.xml.rels'] = enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels.join('')}</Relationships>`
    );
    return zipStore(files);
  }

  function attrsOf(tag) {
    const o = {};
    const re = /([\w:]+)="([^"]*)"/g;
    let m;
    while ((m = re.exec(tag))) o[m[1]] = m[2];
    return o;
  }
  function textOf(inner) {
    const re = /<(?:[\w]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?t>/g;
    let m, s = '';
    while ((m = re.exec(inner))) s += xmlDec(m[1]);
    return s;
  }
  function parseShared(xml) {
    const out = [];
    const re = /<(?:[\w]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?si>/g;
    let m;
    while ((m = re.exec(xml))) out.push(textOf(m[1]));
    return out;
  }
  function parseSheet(xml, shared) {
    const rows = [];
    const re = /<(?:[\w]+:)?row\b([^>]*)>([\s\S]*?)<\/(?:[\w]+:)?row>/g;
    let rm;
    while ((rm = re.exec(xml))) {
      const r = [];
      const cellRe = /<(?:[\w]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w]+:)?c>)/g;
      let cm;
      while ((cm = cellRe.exec(rm[2]))) {
        const at = attrsOf(cm[1]);
        const inner = cm[2] || '';
        const idx = colIdx(at.r || '');
        const t = at.t || '';
        let v = '';
        if (t === 's') {
          const n = +((inner.match(/<(?:[\w]+:)?v[^>]*>([\s\S]*?)<\/(?:[\w]+:)?v>/) || [])[1] || 0);
          v = shared[n] || '';
        } else if (t === 'inlineStr') v = textOf(inner);
        else {
          v = xmlDec(((inner.match(/<(?:[\w]+:)?v[^>]*>([\s\S]*?)<\/(?:[\w]+:)?v>/) || [])[1] || '').trim());
          if (/e/i.test(v) && isFinite(+v)) {
            const num = Number(v);
            if (Math.abs(num) >= 1e8 && Math.abs(num) < 1e16) v = String(Math.round(num));
          }
        }
        while (r.length <= idx) r.push('');
        r[idx] = v;
      }
      rows.push(r);
    }
    return rows;
  }
  function parseWorkbookSheets(xml) {
    const out = [];
    const re = /<(?:[\w]+:)?sheet\b([^>]*)\/?>/g;
    let m;
    while ((m = re.exec(xml))) {
      const at = attrsOf(m[1]);
      const id = at['r:id'] || at.id || '';
      out.push({ name: xmlDec(at.name || ''), id });
    }
    return out;
  }
  function parseRels(xml) {
    const map = {};
    const re = /<(?:[\w]+:)?Relationship\b([^>]*)\/?>/g;
    let m;
    while ((m = re.exec(xml))) {
      const at = attrsOf(m[1]);
      if (at.Id && at.Target) map[at.Id] = at.Target;
    }
    return map;
  }
  function joinPath(target) {
    const raw = String(target || '').replace(/\\/g, '/');
    if (raw.charAt(0) === '/') return raw.slice(1);
    const parts = ('xl/' + raw).split('/');
    const out = [];
    for (const p of parts) {
      if (p === '..') out.pop();
      else if (p && p !== '.') out.push(p);
    }
    return out.join('/');
  }

  async function read(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf instanceof ArrayBuffer ? buf : await buf.arrayBuffer());
    if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) {
      return { sheets: [{ name: 'CSV', rows: parseCsv(dec.decode(u8)) }] };
    }
    if (!(u8[0] === 0x50 && u8[1] === 0x4b)) {
      const text = dec.decode(u8);
      if (/[,\t]/.test(text) && !text.includes('<worksheet')) return { sheets: [{ name: 'CSV', rows: parseCsv(text) }] };
      throw new Error('xlsx 또는 csv 파일로 올려 주세요.');
    }
    const files = await unzip(u8);
    const wbXml = dec.decode(files['xl/workbook.xml'] || new Uint8Array());
    const relXml = dec.decode(files['xl/_rels/workbook.xml.rels'] || new Uint8Array());
    const sharedXml = files['xl/sharedStrings.xml'] ? dec.decode(files['xl/sharedStrings.xml']) : '';
    const shared = sharedXml ? parseShared(sharedXml) : [];
    const rels = parseRels(relXml);
    let metas = parseWorkbookSheets(wbXml);
    if (!metas.length) {
      metas = Object.keys(files).filter(n => /worksheets\/sheet\d+\.xml$/.test(n)).map((n, i) => ({ name: 'Sheet' + (i + 1), path: n }));
    }
    const sheets = [];
    for (const meta of metas) {
      const path = meta.path || joinPath(rels[meta.id] || '');
      const xml = files[path] ? dec.decode(files[path]) : '';
      sheets.push({ name: meta.name || 'Sheet', rows: xml ? parseSheet(xml, shared) : [] });
    }
    return { sheets };
  }

  function parseCsv(text) {
    const s = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], cur = '', q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"' && cur === '') q = true;
      else if (c === ',' || c === '\t') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    if (cur.length || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  const api = { read, write, parseCsv };
  root.SMGXlsx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
