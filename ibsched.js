/* 입고 일정: 팝업 입고예정 안의 날짜별 일정. 엑셀 업로드·바텀시트·오늘/내일 자동 팝업만. 푸시 알림 없음. */
(function () {
  'use strict';
  // app.js의 S는 스크립트 스코프라 다른 파일에서 바로 쓰지 못한다.
  const S = new Proxy({}, {
    get(_t, k) { return window.SMGApp.S[k]; },
    set(_t, k, v) { window.SMGApp.S[k] = v; return true; },
    has(_t, k) { return k in window.SMGApp.S; }
  });

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const needX = () => window.XLSX ? Promise.resolve() : new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload = ok; s.onerror = () => no(new Error('엑셀 도구를 불러오지 못했습니다'));
    document.head.appendChild(s);
  });
  const getDB = () => (window.SMGApp && window.SMGApp.DB) || null;

  const A = () => window.SMGApp;
  const head = (...a) => A().head(...a);
  const excelZone = (...a) => A().excelZone(...a);
  const toast = (...a) => A().toast(...a);
  const confirmDrawer = (...a) => A().confirmDrawer(...a);
  const pickFile = (...a) => A().pickFile(...a);
  const recordUpBatch = (...a) => A().recordUpBatch(...a);
  const loadUpBatches = (...a) => A().loadUpBatches(...a);
  const persistUpBatches = (...a) => A().persistUpBatches(...a);
  const revertUpBatch = (...a) => A().revertUpBatch(...a);
  const fmtWhen = (...a) => A().fmtWhen(...a);
  const render = (...a) => A().render(...a);

  const MENU = '입고 일정';
  const KIND = 'ibsched';
  const POP_KEY = 'smg-ibsched-pop';
  const DEMO_KEY = 'smg-ibsched-demo';
  const WEEKDAY = '월화수목금토일';
  const QTY_RE = /^\s*([0-9,]+)\s*(ea|개|EA)?\s*$/i;

  const HEAD = {
    date: ['입고예정일', '입고 예정일', '예정일', '입고일', '예정일자'],
    method: ['입고방식', '입고 방식', '배송방식', '배송 방식'],
    time: ['입고시간', '입고 시간', '시간', '도착시간'],
    vendor: ['매입거래처', '매입 거래처', '거래처', '매입처', '공급처', '업체'],
    kind: ['상품종류', '상품 종류', '종류', '구분'],
    ip: ['ip', 'IP', '작품', '팝업명'],
    barcode: ['바코드', 'barcode'],
    name: ['상품명(한글)', '상품명 (한글)', '상품명', '품명', '제품명'],
    qty: ['입고수량', '입고 수량', '예정수량', '수량'],
    recvDate: ['입고일', '실입고일'],
    recvQty: ['실입고수량', '실입고'],
    note: ['비고', '메모'],
    receiver: ['수령담당자', '수령 담당자', '담당자', '수령인']
  };

  function ibsStore() {
    return (S.stores && S.stores[0]) || 'suwon';
  }
  function ibsToday() {
    if (S.ui && S.ui.ibSchedToday) return S.ui.ibSchedToday;
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
    return f.format(new Date());
  }
  function ibsAddDay(ymd, n) {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return dt.toISOString().slice(0, 10);
  }
  function ibsDow(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    return WEEKDAY[(new Date(y, m - 1, d).getDay() + 6) % 7];
  }
  function ibsMd(ymd) {
    const p = ymd.split('-');
    return String(Number(p[1])).padStart(2, '0') + '/' + String(Number(p[2])).padStart(2, '0');
  }
  function ibsTitle(ymd) {
    const p = ymd.split('-');
    return String(Number(p[1])).padStart(2, '0') + '월 ' + String(Number(p[2])).padStart(2, '0') + '일';
  }
  function ibsEmpty(store) {
    return { store: store || ibsStore(), title: '', dock: '', notice: '일정 변동 가능', rows: [], batches: [], updatedAt: '', updatedBy: '', file: '' };
  }
  function ibsRowDate(r) {
    if (!r) return '';
    const d = asDate(r.dateRaw, r.dateText || '');
    return d || r.date || '';
  }
  function ibsFixDocDates(doc) {
    if (!doc || !Array.isArray(doc.rows)) return doc;
    doc.rows.forEach(r => { const d = ibsRowDate(r); if (d) r.date = d; });
    return doc;
  }
  function ibsDoc(store) {
    const st = store || ibsStore();
    S.ibSchedules = S.ibSchedules || {};
    if (!S.ibSchedules[st]) S.ibSchedules[st] = ibsEmpty(st);
    return ibsFixDocDates(S.ibSchedules[st]);
  }
  function ibsLoadDemo() {
    if (S.mode !== 'demo') return;
    try {
      const d = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null');
      if (d && typeof d === 'object') S.ibSchedules = Object.assign(S.ibSchedules || {}, d);
    } catch (e) { }
  }
  function ibsPersistDemo() {
    if (S.mode !== 'demo') return;
    try { localStorage.setItem(DEMO_KEY, JSON.stringify(S.ibSchedules || {})); } catch (e) { }
  }
  async function ibsSave(doc, opt) {
    const st = doc.store || ibsStore();
    doc.store = st;
    doc.updatedAt = new Date().toISOString();
    doc.updatedBy = (S.user || {}).name || '';
    const _db = getDB();
    if (_db && _db.saveInboundSchedule) {
      try { await _db.saveInboundSchedule(JSON.parse(JSON.stringify(doc)), opt); }
      catch (e) { toast('일정 저장에 실패했습니다: ' + (e.message || e)); throw e; }
    }
    S.ibSchedules = S.ibSchedules || {};
    S.ibSchedules[st] = doc;
    ibsPersistDemo();
  }
  async function ibsRefreshFromServer() {
    const st = ibsStore();
    const _db = getDB();
    if (!_db || !_db.refreshInboundSchedule || (S.mode === 'demo')) return false;
    try {
      const ok = await _db.refreshInboundSchedule(st);
      return !!ok;
    } catch (e) { return false; }
  }

  function nz(s) { return String(s ?? '').replace(/[\s\n\r\t()（）\[\]{}:·.\-_/]/g, '').toLowerCase(); }
  function headMatch(label, keys) {
    const n = nz(label);
    if (!n) return 0;
    let best = 0;
    for (const k of keys) {
      const kn = nz(k);
      if (!kn) continue;
      if (n === kn) return 100;
      if (n.includes(kn) || kn.includes(n)) best = Math.max(best, kn.length);
    }
    return best;
  }
  function parseQty(v) {
    if (v == null || String(v).trim() === '') return null;
    if (typeof v === 'number' && isFinite(v)) return Math.round(v);
    const s = String(v).replace(/\u00a0/g, ' ').trim();
    const m = QTY_RE.match ? null : QTY_RE.exec(s);
    const m2 = /^\s*([0-9,]+)\s*(ea|개|EA)?\s*$/i.exec(s);
    if (m2) return parseInt(m2[1].replace(/,/g, ''), 10);
    const d = s.replace(/,/g, '').match(/-?\d+/);
    return d ? parseInt(d[0], 10) : null;
  }
  function parseNoteNum(raw) {
    raw = String(raw).trim();
    if (/^\d{1,3}\.\d{3}$/.test(raw) && raw.indexOf(',') < 0) return parseInt(raw.replace(/\./g, ''), 10);
    const digits = raw.replace(/[,.]/g, '');
    return /^\d+$/.test(digits) ? parseInt(digits, 10) : null;
  }
  function parseNote(note) {
    const out = {};
    if (!note) return out;
    const text = String(note);
    const pairs = [['sale', /판매수량\s*[:：]\s*([0-9.,]+)/], ['gift', /증정수량\s*[:：]\s*([0-9.,]+)/], ['dp', /DP\s*수량\s*[:：]\s*([0-9.,]+)/i]];
    for (const [k, pat] of pairs) {
      const m = text.match(pat);
      if (m) { const n = parseNoteNum(m[1]); if (n != null) out[k] = n; }
    }
    return out;
  }
  function ymd(y, m, d) {
    if (!y || !m || !d) return '';
    return String(y) + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  // 엑셀 1900 날짜 체계(1900-02-29 버그 포함). 25569 = 1970-01-01. 타임존·Date 객체 없이 달력 날짜만 만든다.
  function excelSerialToYmd(serial) {
    const n = Math.floor(Number(serial) + 1e-8);
    if (!isFinite(n) || n < 1 || n > 80000) return '';
    const dt = new Date(0);
    dt.setUTCFullYear(1970, 0, 1 + (n - 25569));
    return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  function parseDateString(s) {
    s = String(s == null ? '' : s).trim();
    if (!s) return '';
    let m = s.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/) || s.match(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})/);
    if (m) return ymd(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[./-](\d{1,2})$/);
    if (m) {
      const y = Number((ibsToday() || '2026-01-01').slice(0, 4));
      return ymd(y, +m[1], +m[2]);
    }
    return '';
  }
  // 엑셀 달력 날짜는 일련번호나 '2026/11/26' 같은 표시 문자열로만 읽는다.
  // Date.getDate()/toISOString()은 아이폰 사파리에서 자정 직전으로 떨어져 하루가 당겨질 수 있다.
  function asDate(v, formatted) {
    const fromText = parseDateString(formatted);
    if (fromText) return fromText;
    if (!v && v !== 0) return '';
    if (typeof v === 'number' && isFinite(v)) {
      if (v > 20000 && v < 80000) return excelSerialToYmd(v);
      return '';
    }
    if (typeof v === 'string') return parseDateString(v);
    return '';
  }
  function asTime(v, formatted) {
    const fw = String(formatted == null ? '' : formatted).trim();
    if (fw) {
      const fm = fw.match(/(\d{1,2})\s*[:시]\s*(\d{2})/);
      if (fm) return String(+fm[1]).padStart(2, '0') + ':' + fm[2];
    }
    if (v == null || String(v).trim() === '') return '';
    if (typeof v === 'number' && v >= 0 && v < 1.5) {
      const mins = Math.round(v * 24 * 60);
      return String(Math.floor(mins / 60) % 24).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
    }
    const s = String(v).trim();
    const m = s.match(/(\d{1,2})\s*[:시]\s*(\d{1,2})/);
    if (m) return String(+m[1]).padStart(2, '0') + ':' + String(+m[2]).padStart(2, '0');
    const m2 = s.match(/^(\d{1,2})\s*시$/);
    if (m2) return String(+m2[1]).padStart(2, '0') + ':00';
    return s;
  }
  function cellStr(v) { return v == null ? '' : String(v).replace(/\u00a0/g, ' ').trim(); }

  function ibsSheetRows(ws) {
    if (!ws) return [];
    if (typeof XLSX !== 'undefined' && XLSX.utils && XLSX.utils.sheet_to_json) {
      return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    }
    return [];
  }
  function ibsChooseSheet(wb) {
    const names = wb.SheetNames || [];
    let best = names[0], score = -1, warns = [];
    for (const name of names) {
      let s = 0;
      const n = nz(name);
      if (/물류일정|입고일정|물류/.test(n)) s += 200;
      if (/입고/.test(n)) s += 40;
      const rows = ibsSheetRows(wb.Sheets[name]);
      const head = ibsFindHeader(rows);
      if (head) s += 50 + (head.hits || 0);
      if (s > score) { score = s; best = name; }
    }
    if (best && !/물류|입고/.test(nz(best))) warns.push('‘' + best + '’ 탭을 읽었습니다. 물류 일정 탭이 아니면 확인해 주세요.');
    return { name: best, warns };
  }
  function ibsFindHeader(rows) {
    let best = null, bestScore = 0;
    const max = Math.min(rows.length, 30);
    for (let r = 0; r < max; r++) {
      const row = rows[r] || [];
      const map = {};
      let hits = 0;
      for (let c = 0; c < row.length; c++) {
        const lab = cellStr(row[c]).replace(/\n/g, '');
        if (!lab) continue;
        let kind = '', sc = 0;
        for (const [k, keys] of Object.entries(HEAD)) {
          const v = headMatch(lab, keys);
          if (v > sc) { sc = v; kind = k; }
        }
        const shared = window.SMGApp || {};
        if (shared.isPlanQtyAlias && shared.isPlanQtyAlias(lab)) { kind = 'qty'; sc = 110; }
        else if (shared.isActualQtyAlias && shared.isActualQtyAlias(lab)) { kind = 'recvQty'; sc = 110; }
        else if (/^(dp|dp수량)$/.test(nz(lab))) { kind = ''; sc = 0; }
        // 입고일 vs 입고예정일: prefer more specific
        if (kind === 'recvDate' && headMatch(lab, HEAD.date) >= headMatch(lab, HEAD.recvDate) && /예정/.test(lab)) kind = 'date';
        if (kind && sc >= 2 && (map[kind] == null || sc > (map['_' + kind] || 0))) {
          if (map[kind] == null) hits++;
          map[kind] = c;
          map['_' + kind] = sc;
        }
      }
      const score = hits + (map.date != null ? 5 : 0) + (map.qty != null ? 3 : 0) + (map.name != null ? 3 : 0) + (map.vendor != null ? 2 : 0);
      if (score > bestScore && hits >= 3) { bestScore = score; best = { row: r, map, hits }; }
    }
    return best;
  }
  function ibsScanMeta(rows) {
    let dock = '', notice = '', title = '';
    const maxR = Math.min(rows.length, 40);
    const maxC = 20;
    for (let r = 0; r < maxR; r++) {
      const row = rows[r] || [];
      for (let c = 0; c < Math.min(row.length, maxC); c++) {
        const t = cellStr(row[c]);
        if (!t) continue;
        if (!notice && /일정\s*변동/.test(t)) notice = '일정 변동 가능';
        if (/하역장/.test(t)) {
          const rest = t.replace(/^.*하역장\s*[:：]?\s*/, '').trim();
          dock = rest || cellStr(row[c + 1]);
        }
        if (!dock && /지하\s*\d+\s*층/.test(t) && /수원|덕영/.test(t)) dock = t.replace(/^주소지\s*[:：]\s*/, '');
      }
    }
    return { dock, notice, title };
  }
  function ibsParseSheet(rows, sheetName, ws) {
    const warns = [];
    const header = ibsFindHeader(rows);
    if (!header) return { rows: [], warns: ['머리글을 찾지 못했습니다. 열 이름이 달라도 일정·거래처·상품명·수량이 있으면 읽습니다.'], meta: ibsScanMeta(rows), sheetName };
    const map = { ...header.map };
    const shared = window.SMGApp || {};
    if (shared.qtyCandidateColumns && (map.qty == null || map.recvQty == null) && (map.name != null || map.barcode != null)) {
      const hs = (rows[header.row] || []).map(cellStr);
      const used = new Set(Object.keys(map).filter(k => !k.startsWith('_')).map(k => map[k]));
      const cs = shared.qtyCandidateColumns(hs, rows, header.row + 1, null).filter(c => !used.has(c.c) && shared.unknownQtyColumn(hs[c.c] || ''));
      if (map.qty == null && map.recvQty == null) {
        if (cs.length >= 2) [map.qty, map.recvQty] = shared.orderInferredPair(cs[0], cs[1], rows, header.row + 1);
        else if (cs.length === 1) map.qty = cs[0].c;
      } else if (map.qty == null && cs.length) map.qty = cs[0].c;
      else if (map.recvQty == null && cs.length) map.recvQty = cs[0].c;
      if (cs.length && map._inferred == null) warns.push('열 이름이 애매한 숫자 열을 수량으로 읽었습니다. 수량을 확인해 주세요.');
    }
    const meta = ibsScanMeta(rows);
    const out = [];
    for (let r = header.row + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (!row.some(v => v != null && String(v).trim() !== '')) continue;
      if (row.some(v => /^(합계|총계|소계|총합)(\([^)]*\))?$|^total$/i.test(String(v ?? '').replace(/\s/g, '')))) continue;
      const name = cellStr(row[map.name]);
      const dateCell = map.date != null ? ibsCell(ws, r, map.date, rows) : { v: '', w: '' };
      const date = map.date != null ? asDate(dateCell.v, dateCell.w) : '';
      const qtyRaw = map.qty != null ? row[map.qty] : null;
      const qty = parseQty(qtyRaw);
      const method = map.method != null ? cellStr(row[map.method]) : '';
      const vendor = map.vendor != null ? cellStr(row[map.vendor]) : '';
      // 날짜·거래처·상품명·수량이 없는 잔여 행(시간 칸의 '데코 스티커' 등)은 건너뛴다
      if (!date && !vendor && qty == null && !name) {
        warns.push((r + 1) + '행은 날짜·상품이 없어 건너뛰었습니다.');
        continue;
      }
      const note = map.note != null ? cellStr(row[map.note]) : '';
      const parsed = parseNote(note);
      const kind = map.kind != null ? cellStr(row[map.kind]) : '';
      const rec = {
        no: out.length + 1,
        srcLine: r + 1,
        date,
        method,
        time: map.time != null ? asTime((ibsCell(ws, r, map.time, rows).v), ibsCell(ws, r, map.time, rows).w) : '',
        vendor,
        kind,
        ip: map.ip != null ? cellStr(row[map.ip]) : '',
        barcode: map.barcode != null ? String(row[map.barcode] == null ? '' : row[map.barcode]).replace(/\.0$/, '') : '',
        name,
        displayName: String(name || '').replace(/^JK_26_/, ''),
        qty,
        recvDate: map.recvDate != null ? asDate(ibsCell(ws, r, map.recvDate, rows).v, ibsCell(ws, r, map.recvDate, rows).w) : '',
        dateRaw: map.date != null && typeof dateCell.v === 'number' ? dateCell.v : '',
        dateText: dateCell.w || '',
        recvQty: map.recvQty != null ? parseQty(row[map.recvQty]) : null,
        sale: parsed.sale,
        dp: parsed.dp,
        gift: parsed.gift,
        receiver: map.receiver != null ? cellStr(row[map.receiver]) : '',
        note,
        warn: ''
      };
      const w = [];
      if (!date) w.push('입고 예정일이 없습니다');
      const isGift = /특전/.test(kind) || /특전/.test(name) || rec.gift != null;
      if (qty == null && !isGift) w.push('입고 수량이 없습니다');
      if ((qty != null && qty < 0) || (rec.recvQty != null && rec.recvQty < 0)) w.push('마이너스 수량이 있습니다');
      if (rec.sale != null && rec.dp != null && qty != null && rec.sale + rec.dp !== qty) w.push('판매+DP(' + (rec.sale + rec.dp) + ')와 입고 수량(' + qty + ')이 다릅니다');
      if (!name) w.push('상품명이 없습니다');
      if (w.length) rec.warn = w.join(' · ');
      out.push(rec);
    }
    if (!meta.title) {
      const ip = out.map(r => r.ip).find(Boolean);
      if (ip) meta.title = ip.replace(/팝업$/, '').trim() + ( /입고 일정/.test(ip) ? '' : ' 입고 일정');
    }
    return { rows: out, warns, meta, sheetName };
  }
  function ibsCell(ws, r, c, rows) {
    const raw = rows && rows[r] ? rows[r][c] : null;
    let w = '';
    if (ws && typeof XLSX !== 'undefined' && XLSX.utils) {
      const cell = ws[XLSX.utils.encode_cell({ r: r, c: c })];
      if (cell && cell.w != null) w = cell.w;
    }
    return { v: raw, w: w };
  }
  async function ibsReadFile(file) {
    await needX();
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: false, cellText: true });
    const pick = ibsChooseSheet(wb);
    const ws = wb.Sheets[pick.name];
    const rows = ibsSheetRows(ws);
    const parsed = ibsParseSheet(rows, pick.name, ws);
    const h = ibsFindHeader(rows);
    if (h) {
      const hs = (rows[h.row] || []).map(cellStr);
      const width = rows.reduce((n, r) => Math.max(n, (r || []).length), hs.length);
      const cols = [];
      for (let c = 0; c < width; c++) {
        const label = hs[c] || '';
        if (c === h.map.name || c === h.map.barcode || /전화|주소|담당|수령담당|판매가|가격|금액/.test(label)) continue;
        const vals = rows.slice(h.row + 1, h.row + 101).map(r => cellStr((r || [])[c])).filter(Boolean);
        if (c === h.map.qty || c === h.map.recvQty || (vals.length && vals.filter(v => /^-?[\d,]+(\.\d+)?개?$/.test(v)).length / vals.length >= .6)) cols.push({ i: c, label: (c + 1) + '번째 열' + (label ? ' · ' + label : '') });
      }
      parsed.qtyCol = h.map.qty == null ? -1 : h.map.qty;
      parsed.recvCol = h.map.recvQty == null ? -1 : h.map.recvQty;
      parsed.columns = cols;
      Object.defineProperty(parsed, '_rows', { value: rows, enumerable: false });
    }
    parsed.warns = (pick.warns || []).concat(parsed.warns || []);
    parsed.file = file.name || '';
    parsed.sheetName = pick.name;
    return parsed;
  }

  function ibsGroups(rows) {
    const groups = [];
    for (const row of rows) {
      const key = [ibsGoods(row), row.vendor, row.method, row.time].join('\0');
      if (groups.length && groups[groups.length - 1].key === key) groups[groups.length - 1].rows.push(row);
      else groups.push({ key, vendor: row.vendor, method: row.method, time: row.time, goods: ibsGoods(row), rows: [row] });
    }
    for (const g of groups) {
      g.qtySum = g.rows.reduce((s, r) => s + (r.qty || 0), 0);
      g.giftSum = g.rows.reduce((s, r) => s + (r.gift || 0), 0);
      const recvs = [...new Set(g.rows.map(r => r.receiver).filter(Boolean))];
      g.receiver = recvs.length === 1 ? recvs[0] : '';
      g.isGift = g.giftSum > 0 && g.qtySum === 0;
    }
    return groups;
  }
  function ibsByDate(rows) {
    const map = {};
    const order = [];
    for (const r of rows || []) {
      const d = r.date || '미정';
      if (!map[d]) { map[d] = []; order.push(d); }
      map[d].push(r);
    }
    return { map, order };
  }
  function ibsQtyOf(rows) { return (rows || []).reduce((s, r) => s + (r.qty || 0), 0); }
  function ibsGoods(r) {
    const g = r && r.goods;
    return (g === 'collab' || g === 'regular') ? g : '';
  }
  function ibsGoodsLabel(g) { return g === 'collab' ? '콜라보' : g === 'regular' ? '상설' : '구분 없음'; }
  function ibsGoodsWord(g) { return g === 'collab' ? '콜라보 상품' : g === 'regular' ? '상설 상품' : '구분 없음'; }
  function ibsGoodsClass(g) { return g === 'collab' ? 'col' : g === 'regular' ? 'reg' : 'none'; }
  function ibsGoodsBadge(g) { return '<span class="ibs-badge ' + ibsGoodsClass(g) + '">' + esc(ibsGoodsLabel(g)) + '</span>'; }
  function ibsKindSwitch(selected) {
    return '<div class="ibs-kind-row">'
      + '<button type="button" class="ibs-kind-btn col' + (selected === 'collab' ? ' on' : '') + '" data-ibs-goods="collab">콜라보 상품</button>'
      + '<button type="button" class="ibs-kind-btn reg' + (selected === 'regular' ? ' on' : '') + '" data-ibs-goods="regular">상설 상품</button>'
      + '</div>';
  }
  function ibsRowsOfGoods(rows, g) { return (rows || []).filter(r => ibsGoods(r) === g); }
  function ibsGoodsSet(rows) {
    const s = { collab: 0, regular: 0, none: 0, collabQty: 0, regularQty: 0, noneQty: 0 };
    (rows || []).forEach(r => {
      const k = ibsGoods(r) || 'none';
      s[k] += 1;
      s[k + 'Qty'] += (r.qty || 0);
    });
    return s;
  }
  function ibsDayGoods(rows) {
    const hasC = (rows || []).some(r => ibsGoods(r) === 'collab');
    const hasR = (rows || []).some(r => ibsGoods(r) === 'regular');
    const hasN = (rows || []).some(r => !ibsGoods(r));
    return { hasC, hasR, hasN };
  }
  function ibsIdent(r) {
    const bc = String((r && r.barcode) || '').trim();
    if (bc) return 'b:' + bc;
    return 'n:' + nz((r && r.name) || '') + '|' + nz((r && r.vendor) || '');
  }
  function ibsRowKey(r) {
    return (ibsRowDate(r) || (r && r.date) || '미정') + '\t' + ibsIdent(r);
  }
  function ibsNumOrNull(v) {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function ibsRowChanged(a, b) {
    if (ibsNumOrNull(a.qty) !== ibsNumOrNull(b.qty)) return true;
    if (ibsNumOrNull(a.gift) !== ibsNumOrNull(b.gift)) return true;
    if (String(a.method || '') !== String(b.method || '')) return true;
    if (String(a.time || '') !== String(b.time || '')) return true;
    return false;
  }
  function ibsLabelOf(r) { return (r && (r.displayName || r.name)) || ''; }
  function ibsDiff(oldRows, newRows) {
    const oldM = new Map(), newM = new Map();
    (oldRows || []).forEach(r => oldM.set(ibsRowKey(r), r));
    (newRows || []).forEach(r => newM.set(ibsRowKey(r), r));
    const added = [], deleted = [], changed = [];
    newM.forEach((nr, k) => {
      if (!oldM.has(k)) added.push(nr);
      else if (ibsRowChanged(oldM.get(k), nr)) changed.push({ before: oldM.get(k), after: nr });
    });
    oldM.forEach((or, k) => { if (!newM.has(k)) deleted.push(or); });
    const byDate = {};
    const push = (ymd, item) => { (byDate[ymd] || (byDate[ymd] = [])).push(item); };
    added.forEach(r => push(ibsRowDate(r) || r.date || '미정', { kind: 'add', name: ibsLabelOf(r), qty: r.qty, row: r }));
    changed.forEach(c => push(ibsRowDate(c.after) || c.after.date || '미정', { kind: 'chg', name: ibsLabelOf(c.after), qty: c.after.qty, fromQty: c.before.qty, toQty: c.after.qty, before: c.before, after: c.after }));
    deleted.forEach(r => push(ibsRowDate(r) || r.date || '미정', { kind: 'del', name: ibsLabelOf(r), qty: r.qty, row: r }));
    const days = Object.keys(byDate).sort((a, b) => {
      if (a === '미정') return 1; if (b === '미정') return -1; return a < b ? -1 : a > b ? 1 : 0;
    }).map(d => ({ date: d, items: byDate[d] }));
    const doneMissing = deleted.filter(r => r.recvQty != null || r.recvDate);
    const warns = [];
    if (doneMissing.length) warns.push('이미 입고 완료된 일정 ' + doneMissing.length + '건도 새 파일에 없으면 목록에서 빠집니다. 막지는 않습니다.');
    if (!added.length && !changed.length && !deleted.length) warns.push('내용은 같습니다. 그래도 이 파일로 바꾸면 파일 기록만 새로 남습니다.');
    return { added: added.length, changed: changed.length, deleted: deleted.length, days, addedRows: added, changedRows: changed, deletedRows: deleted, doneMissing, warns };
  }
  function ibsClearPrev() {
    if (!S.ui) return;
    S.ui.ibSchedPrev = null;
    S.ui.ibSchedConfirm = false;
    S.ui.ibSchedDiff = null;
    S.ui.ibSchedAlsoIb = false;
  }

  function ibsDayDone(rows) { return rows.length > 0 && rows.every(r => r.recvQty != null || r.recvDate); }
  function fmtN(n) { return (n == null || n === '') ? '' : Number(n).toLocaleString('ko-KR'); }
  function badgeClass(g) { return g.isGift ? 'gift' : (g.method === '화물' ? 'cargo' : 'parcel'); }
  function badgeLabel(g) {
    if (g.isGift) return g.method === '택배' ? '특전 택배' : ('특전 ' + (g.method || ''));
    return g.time ? (g.method + ' ' + g.time) : (g.method || '');
  }

  function ibsOpen() {
    ibsLoadDemo();
    S.view = 'ibsched';
    S.ui.ibSchedDay = null;
    S.ui.ibSchedPrev = null;
    render();
  }

  async function ibsOnFile(file) {
    try {
      const parsed = await ibsReadFile(file);
      const st = ibsStore();
      const doc = ibsDoc(st);
      const prevSame = (doc.batches || []).filter(b => b.file === parsed.file && b.status !== 'reverted');
      if (prevSame.length) parsed.warns = ['같은 이름의 파일을 이미 올렸습니다. 막지는 않습니다. 같은 구분의 지금 일정이 이 파일로 바뀌고, 다른 구분은 그대로입니다.'].concat(parsed.warns || []);
      // 파일마다 새로 판단합니다. 앞 파일에서 고른 구분을 다음 파일에 그대로 쓰지 않습니다.
      let goods = '';
      if (!goods) {
        const text = [parsed.file, parsed.sheetName, (parsed.meta || {}).title].join(' ');
        goods = /상설/.test(text) ? 'regular' : /콜라보|팝업/.test(text) || (parsed.rows || []).some(r => r.ip) ? 'collab' : 'regular';
        parsed.warns.push((goods === 'collab' ? '콜라보' : '상설') + ' 상품으로 골랐습니다. 위에서 바꿀 수 있습니다.');
      }
      parsed.goods = goods;
      Object.defineProperty(parsed, '_source', { value: { rows: parsed._rows }, writable: true, enumerable: false });
      const all = parsed.rows || [];
      const sig = JSON.stringify(all.map(r => [r.barcode, r.name, r.date, r.qty, r.recvQty]));
      parsed.sig = ibsSignature(sig);
      const same = (doc.batches || []).some(b => b.status !== 'reverted' && b.sig && b.sig === parsed.sig);
      if (same && !prevSame.length) parsed.warns.unshift('같은 내용의 일정이 이미 등록되어 있습니다. 저장하면 같은 구분의 일정을 이 파일로 바꿉니다.');
      S.ui.ibSchedPrev = parsed;
      S.ui.ibSchedDay = null;
      S.ui.ibSchedAlsoIb = false;
      const oldSame = parsed.goods ? ibsRowsOfGoods(doc.rows || [], parsed.goods) : [];
      S.ui.ibSchedDiff = ibsDiff(oldSame, parsed.rows || []);
      S.ui.ibSchedConfirm = true;
      render();
    } catch (e) {
      toast('파일을 읽지 못했습니다: ' + (e.message || e));
    }
  }

  function ibsPickGoods(g) {
    if (g !== 'collab' && g !== 'regular') g = '';
    S.ui.ibSchedGoods = g;
    const prev = S.ui.ibSchedPrev;
    if (prev) {
      prev.goods = g;
      const doc = ibsDoc();
      const oldSame = g ? ibsRowsOfGoods(doc.rows || [], g) : [];
      S.ui.ibSchedDiff = ibsDiff(oldSame, prev.rows || []);
      S.ui.ibSchedConfirm = true;
    }
    render();
  }
  async function ibsAssignGoods(fromGoods, toGoods, upId) {
    if (toGoods !== 'collab' && toGoods !== 'regular') return;
    const doc = ibsDoc();
    let n = 0;
    doc.rows = (doc.rows || []).map(r => {
      const hit = upId ? r.upId === upId : ibsGoods(r) === fromGoods;
      if (!hit) return r;
      n += 1;
      return Object.assign({}, r, { goods: toGoods });
    });
    if (upId) {
      const b = (doc.batches || []).find(x => x.id === upId);
      if (b) b.goods = toGoods;
    }
    await ibsSave(doc);
    toast(n ? (n + '품목을 ' + ibsGoodsWord(toGoods) + '으로 바꿨습니다. 일정은 그대로입니다.') : '바꿀 항목이 없습니다.');
    render();
  }
  async function ibsAlsoInbound(prev, goods, upId) {
    if (goods !== 'collab') return;
    const items = [];
    const seen = new Map();
    (prev.rows || []).forEach(r => {
      const plan = r.qty != null ? r.qty : 0;
      const key = String(r.barcode || '') + '\t' + String(r.name || '') + '\t' + String(r.ip || '');
      const prevI = seen.get(key);
      if (prevI) { prevI.plan += plan || 0; if (r.recvQty != null) prevI.actual = (prevI.actual || 0) + Number(r.recvQty); return; }
      const it = { key: 'c:' + key, pid: '', idCode: '', name: r.displayName || r.name || '', opt: '', bc: r.barcode || '', code: r.barcode || '', plan: plan || 0, actual: r.recvQty == null ? null : Number(r.recvQty), note: r.note || '', ip: r.ip || '', ...(/특전/.test(r.kind || '') ? { goodsKind: '특전', price: 0 } : {}) };
      seen.set(key, it);
      items.push(it);
    });
    if (!items.length) { toast('입고 예정으로 넣을 줄을 찾지 못했습니다. 일정은 그대로 있습니다.'); return; }
    const first = (prev.rows || []).map(r => r.date).filter(d => d && d !== '미정').sort()[0] || (typeof ibsToday === 'function' ? ibsToday() : '');
    const ib = {
      id: 'IB-' + String(first || '').replace(/-/g, '').slice(2) + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(),
      store: ibsStore(),
      date: first || '',
      kind: 'collab',
      goods: 'collab',
      title: ((prev.meta && prev.meta.title) || prev.file || '콜라보').replace(/\.(xlsx|xls|csv).*$/i, ''),
      status: 'planned',
      items,
      extra: [],
      by: (S.user || {}).name || '',
      src: prev.file || '',
      readLine: '입고 일정에서 함께 넣음',
      warns: [],
      at: new Date().toISOString(),
      fromSched: upId || ''
    };
    S.inbounds = S.inbounds || [];
    if (!S.inbounds.some(x => x.id === ib.id)) S.inbounds.push(ib);
    const _db = getDB();
    if (_db && _db.saveInbound) {
      try { await _db.saveInbound(JSON.parse(JSON.stringify(ib))); }
      catch (e) { toast('입고 예정 저장에 실패했습니다: ' + (e.message || e) + ' 일정은 그대로 있습니다.'); }
    }
    toast('입고 예정에도 ' + items.length + '종을 넣었습니다.');
  }
  function ibsSignature(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function ibsBlockReason(prev) {
    const rows = (prev && prev.rows) || [];
    if (!rows.length) return '올릴 입고 일정이 없습니다. 파일이 비어 있거나 상품을 읽지 못했습니다.';
    if (!rows.some(r => Number(r.qty) > 0 || Number(r.recvQty) > 0)) return '입고 수량이 모두 비어 있거나 0입니다. 수량 열을 확인하거나 다른 파일을 올려 주세요.';
    return '';
  }
  function ibsColumnHtml(prev) {
    if (!prev.columns) return '';
    const sel = (key, label, value) => '<div class="ibmap-field"><label for="ibs-' + key + '">' + label + '</label><select class="inp" id="ibs-' + key + '" data-ibs-column="' + key + '"><option value="-1"' + (value < 0 ? ' selected' : '') + '>사용 안 함</option>' +
      prev.columns.map(c => '<option value="' + c.i + '"' + (c.i === value ? ' selected' : '') + '>' + esc(c.label) + '</option>').join('') + '</select></div>';
    const rows = prev.rows || [];
    const block = ibsBlockReason(prev);
    return '<section class="ibmap sg-inline"><div class="ibmap-grid">' + sel('qty','예정으로 읽은 열',prev.qtyCol) + sel('recvQty','실입고로 읽은 열',prev.recvCol) + '</div><p class="ibmap-help" style="margin:.6em 0 0">예정 ' + fmtN(rows.reduce((a,r)=>a+Number(r.qty||0),0)) + '개 · 실입고 ' + fmtN(rows.reduce((a,r)=>a+Number(r.recvQty||0),0)) + '개. 일정을 저장해도 매장 재고는 바뀌지 않습니다.</p></section>' +
      (block ? '<div class="ibnotice check"><p>' + esc(block) + '</p></div>' : '');
  }
  document.addEventListener('change', e => {
    const t = e.target;
    if (!t || !t.matches || !t.matches('[data-ibs-column]')) return;
    const prev = S.ui.ibSchedPrev;
    const rows = prev && prev._source && prev._source.rows;
    if (!rows) return;
    const key = t.dataset.ibsColumn === 'qty' ? 'qtyCol' : 'recvCol';
    const other = key === 'qtyCol' ? 'recvCol' : 'qtyCol';
    const v = Number(t.value);
    if (v >= 0 && prev[other] === v) prev[other] = prev[key];
    prev[key] = v;
    for (const r of prev.rows || []) {
      const src = rows[r.srcLine - 1] || [];
      r.qty = prev.qtyCol >= 0 ? parseQty(src[prev.qtyCol]) : null;
      r.recvQty = prev.recvCol >= 0 ? parseQty(src[prev.recvCol]) : null;
      const w = String(r.warn || '').split(' · ').filter(x => x && x !== '입고 수량이 없습니다' && x !== '마이너스 수량이 있습니다');
      if (r.qty == null && !/특전/.test(r.kind || '')) w.push('입고 수량이 없습니다');
      if ((r.qty != null && r.qty < 0) || (r.recvQty != null && r.recvQty < 0)) w.push('마이너스 수량이 있습니다');
      r.warn = w.join(' · ');
    }
    prev.sig = ibsSignature(JSON.stringify((prev.rows || []).map(r => [r.barcode, r.name, r.date, r.qty, r.recvQty])));
    const doc = ibsDoc();
    S.ui.ibSchedDiff = ibsDiff(prev.goods ? ibsRowsOfGoods(doc.rows || [], prev.goods) : [], prev.rows || []);
    render();
  });

  let ibsApplying = false;
  async function ibsApplyPrev() {
    if (ibsApplying) return;
    ibsApplying = true;
    try { await ibsApplyPrevRaw(); } finally { ibsApplying = false; }
  }
  async function ibsApplyPrevRaw() {
    const prev = S.ui.ibSchedPrev;
    if (!prev) return;
    const block = ibsBlockReason(prev);
    if (block) { toast(block); return; }
    const goods = (prev.goods || (S.ui && S.ui.ibSchedGoods) || '');
    if (goods !== 'collab' && goods !== 'regular') {
      toast('콜라보·상설 중 어떤 건지 골라 주세요. 막지는 않습니다. 고르면 그대로 올립니다.');
      S.ui.ibSchedConfirm = true;
      render();
      return;
    }
    const st = ibsStore();
    const doc = ibsDoc(st);
    const before = { rows: (doc.rows || []).slice(), title: doc.title, dock: doc.dock, notice: doc.notice, file: doc.file };
    const title = (prev.meta && prev.meta.title) || prev.file.replace(/\.(xlsx|xls|csv).*$/i, '') || '입고 일정';
    const dock = (prev.meta && prev.meta.dock) || doc.dock || '';
    const notice = (prev.meta && prev.meta.notice) || doc.notice || '일정 변동 가능';
    const warns = (prev.rows || []).filter(r => r.warn).map(r => ({ line: r.srcLine, warn: r.warn, name: r.name }));
    const batchId = 'UB' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const incoming = (prev.rows || []).map(r => Object.assign({}, r, { goods, upId: batchId, srcFile: prev.file || '' }));
    const nextRows = (doc.rows || []).filter(r => ibsGoods(r) !== goods).concat(incoming);
    const batch = {
      id: batchId,
      at: new Date().toISOString(),
      by: (S.user || {}).name || '',
      menu: MENU,
      kind: KIND,
      goods,
      file: prev.file || '',
      sig: prev.sig || '',
      rows: incoming.length,
      warns,
      effects: [{ type: 'ibsched', store: st, goods, before, after: { rows: nextRows, title, dock, notice, file: prev.file }, warn: warns.length > 0, key: 'goods:' + goods }],
      status: 'applied'
    };
    doc.rows = nextRows;
    doc.title = title;
    doc.dock = dock;
    doc.notice = notice;
    doc.file = prev.file || '';
    doc.batches = [batch].concat(doc.batches || []).slice(0, 40);
    await ibsSave(doc);
    if (typeof recordUpBatch === 'function') {
      const row = recordUpBatch({ menu: MENU, kind: KIND, file: prev.file, rows: batch.rows, warns: warns.map(w => w.warn), effects: batch.effects, goods });
      if (row && row.id) batch.id = row.id;
      incoming.forEach(r => { r.upId = batch.id; });
      doc.batches[0].id = batch.id;
      await ibsSave(doc);
    }
    const also = !!(S.ui && S.ui.ibSchedAlsoIb);
    ibsClearPrev();
    if (also) await ibsAlsoInbound(prev, goods, batch.id);
    toast(incoming.length + '품목을 ' + ibsGoodsWord(goods) + ' 일정에 넣었습니다' + (warns.length ? ' · 경고 ' + warns.length : '') + '. 다른 구분은 그대로입니다.');
    render();
  }

  async function ibsRevert(id, onlyWarns) {
    const st = ibsStore();
    const doc = ibsDoc(st);
    const b = (doc.batches || []).find(x => x.id === id);
    if (!b || b.status === 'reverted') {
      if (typeof revertUpBatch === 'function') await revertUpBatch(id, onlyWarns ? 'warns' : null);
      return;
    }
    const eff = (b.effects || []).find(e => e.type === 'ibsched' && !e.reverted);
    if (onlyWarns) {
      const keys = new Set((b.warns || []).map(w => w.line));
      doc.rows = (doc.rows || []).filter(r => !(keys.has(r.srcLine) && (!r.upId || r.upId === b.id)));
      b.warns = [];
      if (eff) eff.revertedWarns = true;
    } else if (eff && eff.before) {
      const goods = b.goods || eff.goods || '';
      if (goods) {
        doc.rows = (doc.rows || []).filter(r => r.upId !== b.id);
        const still = doc.rows.some(r => ibsGoods(r) === goods);
        if (!still) doc.rows = doc.rows.concat((eff.before.rows || []).filter(r => ibsGoods(r) === goods));
      } else {
        doc.rows = eff.before.rows || [];
        doc.title = eff.before.title || doc.title;
        doc.dock = eff.before.dock || doc.dock;
        doc.notice = eff.before.notice || doc.notice;
        doc.file = eff.before.file || '';
      }
      b.status = 'reverted';
      eff.reverted = true;
    }
    const empty = !(doc.rows || []).length;
    try {
      await ibsSave(doc, { allowEmpty: empty && !onlyWarns, recordHistory: !onlyWarns, why: onlyWarns ? '문제 행 삭제' : '이 파일 등록 취소' });
    } catch (e) { return; }
    if (typeof logUp === 'function' && !onlyWarns) {
      try { logUp({ button: MENU, file: (b && b.file) || '', action: '등록 취소', note: empty ? '일정이 비었습니다. 이전 일정은 기록에 남겼습니다.' : ((doc.rows || []).length + '행으로 되돌림') }); } catch (e) {}
    }
    if (typeof loadUpBatches === 'function') {
      loadUpBatches();
      const u = (S.upBatches || []).find(x => x.id === id);
      if (u) {
        if (onlyWarns) {
          (u.effects || []).forEach(e => { if (e.warn) e.reverted = true; });
        } else {
          u.status = 'reverted';
          (u.effects || []).forEach(e => { e.reverted = true; });
        }
        if (typeof persistUpBatches === 'function') persistUpBatches();
      }
    }
    toast(onlyWarns ? '문제 행을 지웠습니다.' : (empty ? '이 파일 등록을 취소했습니다. 이전 일정은 기록에 남겼습니다.' : '이 파일 등록을 취소했습니다.'));
    render();
  }

  function ibsApplyReverse(e) {
    if (!e || e.type !== 'ibsched' || e.reverted) return false;
    const st = e.store || ibsStore();
    const doc = ibsDoc(st);
    if (e.before) {
      const goods = e.goods || '';
      if (goods) {
        const ids = new Set(((e.after && e.after.rows) || []).map(r => r.upId).filter(Boolean));
        const keep = (doc.rows || []).filter(r => ibsGoods(r) !== goods || (r.upId && !ids.has(r.upId)));
        const still = keep.some(r => ibsGoods(r) === goods);
        doc.rows = still ? keep : keep.concat((e.before.rows || []).filter(r => ibsGoods(r) === goods));
      } else {
        doc.rows = e.before.rows || [];
        doc.title = e.before.title || doc.title;
        doc.dock = e.before.dock || doc.dock;
        doc.notice = e.before.notice || doc.notice;
        doc.file = e.before.file || '';
      }
    }
    const b = (doc.batches || []).find(x => (x.effects || []).indexOf(e) >= 0);
    if (b) b.status = 'reverted';
    e.reverted = true;
    const empty = !(doc.rows || []).length;
    ibsSave(doc, { allowEmpty: empty, recordHistory: true, why: '등록 취소' });
    return true;
  }

  function ibsCalRange(dates) {
    const today = ibsToday();
    const all = dates.concat([today]).filter(d => d && d !== '미정').sort();
    const first = all[0] || today;
    const last = all[all.length - 1] || today;
    const fp = first.split('-').map(Number);
    const lp = last.split('-').map(Number);
    const fdt = new Date(fp[0], fp[1] - 1, fp[2]);
    const ldt = new Date(lp[0], lp[1] - 1, lp[2]);
    const start = new Date(fdt);
    start.setDate(fdt.getDate() - ((fdt.getDay() + 6) % 7));
    const end = new Date(ldt);
    end.setDate(ldt.getDate() + (7 - ((ldt.getDay() + 6) % 7) - 1));
    const days = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      days.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'));
    }
    return days;
  }

  function ibsEventFor(ymd) {
    const doc = ibsDoc();
    const rows = (doc.rows || []).filter(r => r.date === ymd);
    if (!rows.length) return null;
    const groups = ibsGroups(rows);
    const chips = groups.map(g => badgeLabel(g) + ' ' + (g.vendor || '')).filter(Boolean);
    return { date: ymd, items: rows.length, qty: ibsQtyOf(rows), groups, chips, rows };
  }
  function ibsNextInbound(afterYmd) {
    const doc = ibsDoc();
    const { order } = ibsByDate(doc.rows || []);
    const next = order.filter(d => d && d !== '미정' && d > afterYmd).sort()[0];
    return next ? ibsEventFor(next) : null;
  }
  function ibsTodayOrEmpty() {
    const today = ibsToday();
    const t = ibsEventFor(today);
    if (t) return { when: '오늘', ev: t, empty: false };
    const next = ibsNextInbound(today);
    return { when: '오늘 입고 없음', ev: next, empty: true, nextDate: next ? next.date : '' };
  }
  function ibsTodayTomorrow() {
    // 하위 호환: 오늘 일정이 있으면 오늘, 없으면 빈 날 안내(다음 입고일 포함)
    return ibsTodayOrEmpty();
  }
  function ibsPopKey() { return POP_KEY + '-' + ibsStore() + '-' + ibsToday(); }
  function ibsShouldAuto() {
    if (S.ui.ibSchedAutoOff) return false;
    if (S.ui.ibSchedDay) return false;
    if (S.ui.ibSchedPrev) return false;
    try { if (localStorage.getItem(ibsPopKey())) return false; } catch (e) { }
    const info = ibsTodayOrEmpty();
    if (!ibsDoc().rows || !ibsDoc().rows.length) return false;
    return info;
  }
  function ibsDismissAuto() {
    try { localStorage.setItem(ibsPopKey(), '1'); } catch (e) { }
    S.ui.ibSchedAutoOff = true;
    const w = document.getElementById('ibsAutoWrap');
    if (w) w.remove();
    render();
  }

  function ibsBatchCard() {
    const doc = ibsDoc();
    const list = doc.batches || [];
    if (!list.length) return '';
    return `<div class="card upbatch" id="upBatchCard"><h2>올린 파일</h2><p class="src">파일 이름·시간·행수가 남습니다. 문제 행만 지울 수도 있고, 그 파일로 들어온 값을 통째로 되돌릴 수도 있습니다.</p>${list.slice(0, 30).map(u => {
      const nWarn = (u.warns || []).length;
      const done = u.status === 'reverted';
      const gBadge = ibsGoodsBadge(u.goods || '');
      const chg = done ? '' : (u.goods === 'collab'
        ? `<button type="button" class="btn" data-ibs-chggoods="${esc(u.id)}" data-to="regular">상설로 바꾸기</button>`
        : u.goods === 'regular'
          ? `<button type="button" class="btn" data-ibs-chggoods="${esc(u.id)}" data-to="collab">콜라보로 바꾸기</button>`
          : `<button type="button" class="btn" data-ibs-chggoods="${esc(u.id)}" data-to="collab">콜라보로 바꾸기</button><button type="button" class="btn" data-ibs-chggoods="${esc(u.id)}" data-to="regular">상설로 바꾸기</button>`);
      return `<div class="uprow${done ? ' muted' : ''}"><b>${esc(u.file || '직접 입력')}</b> ${gBadge}<div class="code">${esc(typeof fmtWhen === 'function' ? fmtWhen(u.at) : (u.at || '').slice(0, 16).replace('T', ' '))}${u.by ? ' · ' + esc(u.by) : ''} · ${u.rows}행${nWarn ? ' · 경고 ' + nWarn : ''}${done ? ' · 취소됨' : ''}</div>${done ? '' : `<div class="row" style="margin-top:8px;flex-wrap:wrap;gap:8px">${chg}<button type="button" class="btn" data-ibs-rows="${esc(u.id)}">문제 행만 삭제</button><button type="button" class="btn danger" data-ibs-undo="${esc(u.id)}">이 파일 등록 취소</button></div>`}</div>`;
    }).join('')}</div>`;
  }

  function ibsView() {
    ibsLoadDemo();
    const doc = ibsDoc();
    if ((doc.rows || []).length) { S.ui.ibSchedRefreshing = false; }
    else if (S.mode === 'live' && !S.ui.ibSchedRefreshing) {
      S.ui.ibSchedRefreshing = true;
      (async () => {
        for (let i = 0; i < 3; i++) {
          const ok = await ibsRefreshFromServer();
          const rows = (((S.ibSchedules || {})[ibsStore()] || {}).rows || []).length;
          if (ok && rows) { S.ui.ibSchedRefreshing = false; if (S.ui) S.ui.ibSchedLoadErr = ''; render(); return; }
          await new Promise(r => setTimeout(r, 400 * (i + 1)));
        }
        S.ui.ibSchedRefreshing = false;
      })();
    }
    const rows = doc.rows || [];
    const { map, order } = ibsByDate(rows);
    const items = rows.length;
    const qty = ibsQtyOf(rows);
    const title = doc.title || '입고 일정';
    const prev = S.ui.ibSchedPrev;
    const days = ibsCalRange(order);
    const today = ibsToday();

    const cal = days.map(d => {
      const rs = map[d] || [];
      const cls = ['ibs-cell'];
      const dg = ibsDayGoods(rs);
      if (!rs.length) { /* empty day */ }
      else if (ibsDayDone(rs)) cls.push('done');
      else cls.push('has');
      if (dg.hasC && dg.hasR) cls.push('has-both');
      else if (dg.hasC) cls.push('has-col');
      else if (dg.hasR) cls.push('has-reg');
      else if (dg.hasN && rs.length) cls.push('has-none');
      if (d === today) cls.push('today');
      const q = `<div class="q">${rs.length ? fmtN(ibsQtyOf(rs)) : ''}</div>`;
      const dots = `<div class="ibs-dots">${rs.length ? `${dg.hasC ? '<i class="col"></i>' : ''}${dg.hasR ? '<i class="reg"></i>' : ''}${(!dg.hasC && !dg.hasR && dg.hasN) ? '<i class="none"></i>' : ''}` : ''}</div>`;
      const dim = Number(d.slice(8, 10));
      return `<button type="button" class="${cls.join(' ')}" data-ibs-day="${esc(d)}"><div class="d">${dim}</div>${q}${dots}</button>`;
    }).join('');

    const cards = order.map(d => {
      const rs = map[d];
      const n = rs.length, q = ibsQtyOf(rs), done = ibsDayDone(rs);
      const groups = ibsGroups(rs);
      const dg = ibsDayGoods(rs);
      const gBadges = (dg.hasC ? ibsGoodsBadge('collab') : '') + (dg.hasR ? ibsGoodsBadge('regular') : '') + (dg.hasN ? ibsGoodsBadge('') : '');
      const chips = gBadges + groups.map(g => `<span class="ibs-chipg"><span class="ibs-badge ${badgeClass(g)}">${esc(badgeLabel(g))}</span><span class="pill">${esc(g.vendor || '')}</span></span>`).join('');
      const gifts = rs.filter(r => r.gift != null);
      const giftNote = gifts.length ? `<span class="pill gift">증정 ${fmtN(gifts.reduce((s, r) => s + (r.gift || 0), 0))}</span><span class="pill dp">DP ${fmtN(gifts.reduce((s, r) => s + (r.dp || 0), 0))}</span>` : '';
      let flag = '';
      if (done) flag = '<span class="ibs-flag ok">입고 완료</span>';
      else if (d === ibsAddDay(today, 1)) flag = '<span class="ibs-flag tm">내일</span>';
      else if (d === today) flag = '<span class="ibs-flag tm">오늘</span>';
      return `<button type="button" class="ibs-day${done ? ' done' : ''}" data-ibs-day="${esc(d)}">
        <div class="ibs-day-top"><div class="ibs-dd">${esc(d === '미정' ? '미정' : ibsMd(d))}</div><div class="ibs-dow">${d === '미정' ? '' : '(' + ibsDow(d) + ')'}</div>${flag}<div class="ibs-nums"><div class="ibs-qty">${fmtN(q)}</div><div class="ibs-items">${fmtN(n)}품목</div></div></div>
        <div class="ibs-meta">${chips}${giftNote}</div>
      </button>`;
    }).join('');

    const prevBox = (prev && !S.ui.ibSchedConfirm) ? `<div class="card" id="ibsPrev">
      <h2>파일 미리보기</h2>
      <p class="src">${esc(prev.file || '')}${prev.sheetName ? ' · ‘' + esc(prev.sheetName) + '’ 탭' : ''} · ${fmtN((prev.rows || []).length)}품목 · 입고 수량 ${fmtN(ibsQtyOf(prev.rows || []))}</p>
      ${(prev.warns || []).length ? `<div class="note warn">🔸 ${(prev.warns || []).map(w => esc(w)).join('<br>')}</div>` : ''}
      <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:8px">
        <button type="button" class="btn pri" id="ibsApply">이 파일로 일정 넣기</button>
        <button type="button" class="btn" id="ibsPrevCancel">취소</button>
      </div>
    </div>` : '';

    const auto = !S.ui.ibSchedConfirm && ibsShouldAuto();
    const autoHtml = auto ? ibsAutoHtml(auto) : '';
    const sheetHtml = S.ui.ibSchedDay ? ibsSheetHtml(S.ui.ibSchedDay) : '';
    const confHtml = (S.ui.ibSchedConfirm && prev) ? ibsConfHtml(prev, S.ui.ibSchedDiff) : '';

    const monthLabel = (() => {
      const ms = [...new Set(days.map(d => Number(d.slice(5, 7))))];
      return ms.map(m => String(m).padStart(2, '0') + '월').join(' ~ ');
    })();

    const gs = ibsGoodsSet(rows);
    const gSel = (S.ui && S.ui.ibSchedGoods) || '';
    const heroSub = `<div class="ibs-hero-sub">${ibsGoodsBadge('collab')} <span class="ibs-hnum">${fmtN(gs.collab)}</span> · ${fmtN(gs.collabQty)}`
      + ` &nbsp; ${ibsGoodsBadge('regular')} <span class="ibs-hnum">${fmtN(gs.regular)}</span> · ${fmtN(gs.regularQty)}`
      + (gs.none ? ` &nbsp; ${ibsGoodsBadge('')} <span class="ibs-hnum">${fmtN(gs.none)}</span>` : '') + `</div>`;
    const kindBox = `<div class="ibs-kind card" id="ibsKind"><p class="src">엑셀을 올리기 전에 콜라보 상품인지 상설 상품인지 골라 주세요. 고르지 않아도 막지는 않습니다.</p>${ibsKindSwitch(gSel)}</div>`;
    return `${head('입고 일정', esc(title.replace(/입고 일정$/, '').trim() || title) + ' · 팝업 입고 예정')}
    <div class="ibs-page">
      <div class="ibs-hero">
        <div class="ibs-stat"><div class="num">${fmtN(items)}</div><div class="lbl">품목</div></div>
        <div class="ibs-stat"><div class="num">${fmtN(qty)}</div><div class="lbl">입고 수량</div></div>
      </div>
      ${heroSub}
      <div class="ibs-notice">일정 변동 가능</div>
      ${doc.dock ? `<div class="ibs-dock"><span class="lab">하역장</span>${esc(doc.dock)}</div>` : ''}
      ${kindBox}
      ${excelZone('ibSchedFile', 'ibsched')}
      ${prevBox}
      ${ibsBatchCard()}
      <div class="ibs-cal card">
        <div class="ibs-cal-top"><h2>${esc(monthLabel)}</h2><div class="ibs-legend"><span><i class="col"></i>콜라보</span><span><i class="reg"></i>상설</span>${gs.none ? '<span><i class="none"></i>구분 없음</span>' : ''}<span><i class="idle"></i>일정 없음</span><span><i class="today"></i>오늘</span></div></div>
        <div class="ibs-week"><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span class="sat">토</span><span class="sun">일</span></div>
        <div class="ibs-grid">${cal}</div>
      </div>
      <div class="ibs-list">${(S.ui && S.ui.ibSchedLoadErr) ? '<div class="note warn">🔸 ' + esc(S.ui.ibSchedLoadErr) + '</div>' : ''}${cards || '<p class="src">엑셀을 올리면 날짜별 일정이 여기에 보입니다. 물류 일정 탭이 있으면 자동으로 찾습니다.</p>'}</div>
      ${items ? `<div class="ibs-total"><div class="ibs-tl">합계</div><div class="ibs-tright"><div class="ibs-tn">${fmtN(qty)}</div><div class="ibs-ts">${fmtN(items)}품목 · 특전 수량 제외</div></div></div>` : ''}
    </div>
    ${sheetHtml}
    ${confHtml}
    ${autoHtml}`;
  }

  function ibsConfHtml(prev, diff) {
    const goods = prev.goods || (S.ui && S.ui.ibSchedGoods) || '';
    const picked = goods === 'collab' || goods === 'regular';
    const d = diff || ibsDiff([], prev.rows || []);
    const MAX = 16;
    let shown = 0, hidden = 0;
    const kindLab = { add: '추가', chg: '변경', del: '삭제' };
    const daysHtml = d.days.map(day => {
      const items = [];
      day.items.forEach(it => {
        if (shown >= MAX) { hidden++; return; }
        shown++;
        let qty = '';
        if (it.kind === 'chg' && ibsNumOrNull(it.fromQty) !== ibsNumOrNull(it.toQty)) {
          qty = `<span class="from">${fmtN(it.fromQty)}</span>→ ${fmtN(it.toQty)}`;
        } else if (it.qty != null) qty = fmtN(it.qty);
        items.push(`<div class="ibs-drow"><span class="ibs-dtag ${it.kind}">${kindLab[it.kind]}</span><div class="ibs-dname">${esc(it.name)}</div><div class="ibs-dqty">${qty}</div></div>`);
      });
      if (!items.length) return '';
      const dow = day.date === '미정' ? '' : ' <span class="dow">(' + esc(ibsDow(day.date)) + ')</span>';
      const label = day.date === '미정' ? '미정' : esc(ibsMd(day.date));
      return `<div class="ibs-dday"><div class="ibs-ddate">${label}${dow}</div>${items.join('')}</div>`;
    }).join('');
    const more = hidden ? `<div class="ibs-dmore">외 ${fmtN(hidden)}건</div>` : '';
    const rawWarns = (prev.warns || []).concat(d.warns || []);
    const skip = [], rest = [];
    rawWarns.forEach(w => { if (/행은 날짜·상품이 없어 건너뛰었습니다/.test(w)) skip.push(w); else rest.push(w); });
    if (skip.length) rest.push('날짜·상품이 없는 빈 행 ' + skip.length + '건은 건너뛰었습니다. 막지는 않습니다.');
    const base = picked
      ? '<b>같은 구분의 기존 일정은 이 파일로 바뀝니다. 다른 구분은 그대로 둡니다.</b> 막지는 않습니다. 바꾼 뒤에는 ‘이 파일 등록 취소’로 이전 일정으로 되돌릴 수 있습니다.'
      : '콜라보·상설 중 어떤 건지 골라 주세요. 막지는 않습니다. 고르면 그대로 올립니다.';
    const note = `<div class="ibs-cnote">${base}${rest.length ? '<br>' + rest.map(w => esc(w)).join('<br>') : ''}</div>`;
    const lead = picked
      ? `${esc(ibsGoodsWord(goods))}으로 올릴까요? 같은 구분의 지금 일정이 이 파일로 바뀌고, 다른 구분은 그대로입니다.`
      : '콜라보 상품인지 상설 상품인지 먼저 골라 주세요.';
    const also = goods === 'collab'
      ? `<label class="ibs-also"><input type="checkbox" id="ibsAlsoIb"${(S.ui && S.ui.ibSchedAlsoIb) ? ' checked' : ''}> 입고 예정에도 같이 넣을까요?</label>`
      : '';
    const applyLab = (!picked) ? '이 파일로 일정 넣기' : ((d.deleted || d.changed) ? '새 파일로 바꾸기' : '이 파일로 일정 넣기');
    return `<div class="ibs-scrim" data-ibs-confclose="1"></div>
    <div class="ibs-conf" id="ibsConf" role="dialog" aria-modal="true" aria-labelledby="ibsConfTitle">
      <div class="ibs-handle"><i></i></div>
      <div class="ibs-cbody">
        <div class="ibs-ckicker">입고 일정</div>
        <h1 class="ibs-ctitle" id="ibsConfTitle">일정을 변경할까요?</h1>
        <div class="ibs-cfile">${esc(prev.file || '')}${prev.sheetName ? ' · ‘' + esc(prev.sheetName) + '’ 탭' : ''} · ${fmtN((prev.rows || []).length)}품목</div>
        ${ibsKindSwitch(goods)}
        <p class="ibs-clead">${lead}</p>
        ${ibsColumnHtml(prev)}
        <div class="ibs-cstats">
          <div class="ibs-cstat add"><div class="n">${fmtN(d.added)}</div><div class="l">추가</div></div>
          <div class="ibs-cstat chg"><div class="n">${fmtN(d.changed)}</div><div class="l">변경</div></div>
          <div class="ibs-cstat del"><div class="n">${fmtN(d.deleted)}</div><div class="l">삭제</div></div>
        </div>
        <div class="ibs-dlist">${daysHtml || '<div class="ibs-dday"><div class="ibs-ddate">바뀌는 항목 없음</div></div>'}${more}</div>
        ${also}
        ${note}
      </div>
      <div class="ibs-cfoot">
        <button type="button" class="btn" id="ibsConfCancel">취소</button>
        <button type="button" class="btn pri" id="ibsConfApply" ${ibsBlockReason(prev) ? 'disabled' : ''}>${applyLab}</button>
      </div>
    </div>`;
  }

  function ibsSheetHtml(ymd) {
    const doc = ibsDoc();
    const { map, order } = ibsByDate(doc.rows || []);
    const rows = map[ymd] || [];
    const n = rows.length, q = ibsQtyOf(rows);
    const gs = ibsGoodsSet(rows);
    const gPills = (gs.collab ? ibsGoodsBadge('collab') + `<span class="src">${fmtN(gs.collab)} · ${fmtN(gs.collabQty)}</span>` : '')
      + (gs.regular ? ibsGoodsBadge('regular') + `<span class="src">${fmtN(gs.regular)} · ${fmtN(gs.regularQty)}</span>` : '')
      + (gs.none ? ibsGoodsBadge('') + `<span class="src">${fmtN(gs.none)}</span>` : '');
    let navOrder = order.filter(d => d && d !== '미정').slice();
    if (ymd && ymd !== '미정' && !navOrder.includes(ymd)) navOrder = navOrder.concat([ymd]).sort();
    const i = navOrder.indexOf(ymd);
    const prev = i > 0 ? navOrder[i - 1] : '';
    const next = i >= 0 && i < navOrder.length - 1 ? navOrder[i + 1] : '';
    const nextIn = (!rows.length && ymd && ymd !== '미정') ? ibsNextInbound(ymd) : null;
    const emptyNote = !rows.length && ymd && ymd !== '미정' ? (
      `<div class="ibs-empty"><div class="ibs-empty-title">${ymd === ibsToday() ? '오늘 입고 없음' : '이 날 입고 없음'}</div>` +
      (nextIn ? `<p class="src">다음 입고는 ${esc(ibsTitle(nextIn.date))} (${esc(ibsDow(nextIn.date))}) · ${fmtN(nextIn.items)}품목 ${fmtN(nextIn.qty)}개</p><button type="button" class="btn pri" data-ibs-day="${esc(nextIn.date)}">다음 입고 보기</button>` : '<p class="src">예정된 다음 입고가 없습니다.</p>') +
      `</div>`
    ) : '';
    const vendorBlock = (g) => {
      const methodBadge = g.isGift
        ? `<span class="ibs-badge gift">${esc(badgeLabel(g))}</span>`
        : `<span class="ibs-badge ${badgeClass(g)}">${esc(g.method || '')}</span>${g.time ? `<span class="ibs-badge ${badgeClass(g)}">${esc(g.time)}</span>` : ''}`;
      const vsum = g.qtySum ? `<div class="ibs-vsum">${fmtN(g.qtySum)}</div>` : (g.giftSum ? `<div class="ibs-vsum gift">증정 ${fmtN(g.giftSum)}</div>` : '');
      const recv = g.receiver ? `<span class="ibs-recv">수령 ${esc(g.receiver)}</span>` : '';
      const items = g.rows.map(r => {
        const pills = [];
        if (r.gift != null) pills.push(`<span class="pill gift">증정 ${fmtN(r.gift)}</span>`);
        if (r.sale != null) pills.push(`<span class="pill sale">판매 ${fmtN(r.sale)}</span>`);
        if (r.dp != null) pills.push(`<span class="pill dp">DP ${fmtN(r.dp)}</span>`);
        const qty = r.qty != null ? `<div class="ibs-pqty">${fmtN(r.qty)}</div>` : (r.gift != null ? `<div class="ibs-pqty gift">증정</div>` : '');
        return `<div class="ibs-item"><div class="r1"><div class="pname">${esc(r.displayName || r.name || '')}</div>${qty}</div>${pills.length ? `<div class="r2">${pills.join('')}</div>` : ''}</div>`;
      }).join('');
      return `<section class="ibs-vcard"><div class="ibs-vhead">${methodBadge}<div class="ibs-vname">${esc(g.vendor || '')}</div>${recv}${vsum}</div>${items}</section>`;
    };
    const vendors = ['collab', 'regular', ''].map(code => {
      const part = rows.filter(r => ibsGoods(r) === code);
      if (!part.length) return '';
      const head = `<div class="ibs-gsec">${ibsGoodsBadge(code)}<span class="src">${fmtN(part.length)}품목 · ${fmtN(ibsQtyOf(part))}</span></div>`;
      return head + ibsGroups(part).map(vendorBlock).join('');
    }).join('');
    const dow = ymd === '미정' ? '' : '(' + ibsDow(ymd) + ')';
    return `<div class="ibs-scrim" data-ibs-close="1"></div>
    <div class="ibs-sheet" id="ibsSheet">
      <div class="ibs-handle"><i></i></div>
      <div class="ibs-sbody">
        <div class="ibs-kicker">${esc(doc.title || '입고 일정')}</div>
        <div class="ibs-sdate"><h1>${esc(ymd === '미정' ? '미정' : ibsTitle(ymd))}</h1><span class="dow">${esc(dow)}</span></div>
        ${rows.length ? `<div class="ibs-shero">
          <div class="ibs-stat dark"><div class="num">${fmtN(n)}</div><div class="lbl">품목</div></div>
          <div class="ibs-stat dark"><div class="num">${fmtN(q)}</div><div class="lbl">입고 수량</div></div>
        </div><div class="ibs-aline" style="justify-content:flex-start;margin-top:8px">${gPills}</div>` : emptyNote}
        <div class="ibs-notice">일정 변동 가능</div>
        <div class="ibs-swipe">${prev ? `<button type="button" data-ibs-day="${esc(prev)}">← ${esc(ibsMd(prev))} (${esc(ibsDow(prev))})</button>` : '<span></span>'}<span>아래로 닫기</span>${next ? `<button type="button" data-ibs-day="${esc(next)}">${esc(ibsMd(next))} (${esc(ibsDow(next))}) →</button>` : '<span></span>'}</div>
        ${doc.dock && rows.some(r => r.method === '화물') ? `<div class="ibs-dock"><span class="lab">하역장</span>${esc(doc.dock)}</div>` : ''}
        ${vendors}
      </div>
    </div>`;
  }

  function ibsAutoHtml(info) {
    if (!info) return '';
    if (info.empty) {
      const ev = info.ev;
      const nextBlock = ev ? `
        <p class="ibs-next-lab">다음 입고</p>
        <h1>${esc(ibsTitle(ev.date))} (${esc(ibsDow(ev.date))})</h1>
        <div class="ibs-shero">
          <div class="ibs-stat dark"><div class="num">${fmtN(ev.items)}</div><div class="lbl">품목</div></div>
          <div class="ibs-stat dark"><div class="num">${fmtN(ev.qty)}</div><div class="lbl">입고 수량</div></div>
        </div>
        <div class="ibs-aline">${(ev.groups || []).map(g => `<span class="ibs-badge ${badgeClass(g)}">${esc(badgeLabel(g))}</span><span class="pill">${esc(g.vendor || '')}</span>`).join('')}</div>` : '<p class="src">예정된 다음 입고가 없습니다.</p>';
      return `<div class="ibs-scrim" data-ibs-autoclose="1"></div>
      <div class="ibs-auto" id="ibsAuto">
        <div class="kicker">오늘 입고 없음</div>
        ${nextBlock}
        <p class="src">오늘은 이 창을 닫으면 다시 보이지 않습니다.</p>
        <button type="button" class="btn pri" id="ibsAutoOk">확인</button>
      </div>`;
    }
    const ev = info.ev;
    if (!ev) return '';
    const chips = (ev.groups || []).map(g => `<span class="ibs-badge ${badgeClass(g)}">${esc(badgeLabel(g))}</span><span class="pill">${esc(g.vendor || '')}</span>`).join('');
    return `<div class="ibs-scrim" data-ibs-autoclose="1"></div>
    <div class="ibs-auto" id="ibsAuto">
      <div class="kicker">${esc(info.when)} 입고</div>
      <h1>${esc(ibsTitle(ev.date))} (${esc(ibsDow(ev.date))})</h1>
      <div class="ibs-shero">
        <div class="ibs-stat dark"><div class="num">${fmtN(ev.items)}</div><div class="lbl">품목</div></div>
        <div class="ibs-stat dark"><div class="num">${fmtN(ev.qty)}</div><div class="lbl">입고 수량</div></div>
      </div>
      <div class="ibs-aline">${chips}</div>
      <p class="src">오늘은 이 창을 닫으면 다시 보이지 않습니다.</p>
      <button type="button" class="btn pri" id="ibsAutoOk">확인</button>
    </div>`;
  }

  function ibsBindSheetSwipe() {
    const el = document.getElementById('ibsSheet');
    if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    let x0 = 0, y0 = 0, dx = 0, dy = 0, on = false;
    el.addEventListener('touchstart', e => {
      const t = e.changedTouches[0]; x0 = t.clientX; y0 = t.clientY; dx = 0; dy = 0; on = true;
    }, { passive: true });
    el.addEventListener('touchmove', e => {
      if (!on) return;
      const t = e.changedTouches[0]; dx = t.clientX - x0; dy = t.clientY - y0;
    }, { passive: true });
    el.addEventListener('touchend', () => {
      if (!on) return; on = false;
      if (Math.abs(dy) > 70 && dy > Math.abs(dx)) { S.ui.ibSchedDay = null; render(); return; }
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
        const doc = ibsDoc();
        const { order } = ibsByDate(doc.rows || []);
        const i = order.indexOf(S.ui.ibSchedDay);
        if (dx < 0 && i >= 0 && i < order.length - 1) S.ui.ibSchedDay = order[i + 1];
        else if (dx > 0 && i > 0) S.ui.ibSchedDay = order[i - 1];
        render();
      }
    });
  }

  function ibsAfterRender() {
    const also = document.getElementById('ibsAlsoIb');
    if (also && !also.dataset.bound) {
      also.dataset.bound = '1';
      also.addEventListener('change', () => { S.ui.ibSchedAlsoIb = !!also.checked; });
    }
    ibsBindSheetSwipe();
    if (S.view === 'ibsched') {
      const w = document.getElementById('ibsAutoWrap');
      if (w) w.remove();
      return;
    }
    if (document.getElementById('ibsAuto')) return;
    const ev = ibsShouldAuto();
    if (!ev) return;
    const wrap = document.createElement('div');
    wrap.id = 'ibsAutoWrap';
    wrap.innerHTML = ibsAutoHtml(ev);
    document.body.appendChild(wrap);
  }

  function ibsOnClick(ev) {
    const t = ev.target && ev.target.closest ? ev.target.closest('button, label, input, [data-ibs-day], [data-ibs-close], [data-ibs-autoclose], [data-ibs-undo], [data-ibs-rows], [data-ibs-confclose], [data-ibs-goods], [data-ibs-chggoods]') : null;
    if (!t) {
      if (ev.target && ev.target.id === 'ibSchedFile') {
        if (typeof pickFile === 'function') pickFile('.xlsx,.xls,.csv', f => ibsOnFile(f));
        ev.preventDefault(); ev.stopPropagation();
        return true;
      }
      return false;
    }
    if (t.id === 'ibSchedFile') {
      if (typeof pickFile === 'function') pickFile('.xlsx,.xls,.csv', f => ibsOnFile(f));
      return true;
    }
    if (t.id === 'ibsGo' || t.getAttribute('data-nav') === 'ibsched') { ibsOpen(); return true; }
    if (t.id === 'ibsApply') { ibsApplyPrev(); return true; }
    if (t.id === 'ibsPrevCancel') { ibsClearPrev(); render(); return true; }
    if (t.id === 'ibsConfApply') { ibsApplyPrev(); return true; }
    if (t.id === 'ibsConfCancel' || t.getAttribute('data-ibs-confclose')) { ibsClearPrev(); render(); return true; }
    if (t.id === 'ibsAutoOk' || t.getAttribute('data-ibs-autoclose')) { ibsDismissAuto(); return true; }
    if (t.getAttribute('data-ibs-close')) { S.ui.ibSchedDay = null; render(); return true; }
    const day = t.getAttribute('data-ibs-day');
    if (day) { S.ui.ibSchedDay = day; S.ui.ibSchedAutoOff = true; render(); return true; }
    const pick = t.getAttribute('data-ibs-goods') || (t.closest && t.closest('[data-ibs-goods]') && t.closest('[data-ibs-goods]').getAttribute('data-ibs-goods'));
    if (pick) { ibsPickGoods(pick); return true; }
    const chg = t.getAttribute('data-ibs-chggoods') || (t.closest && t.closest('[data-ibs-chggoods]') && t.closest('[data-ibs-chggoods]').getAttribute('data-ibs-chggoods'));
    if (chg) {
      const to = t.getAttribute('data-to') || (t.closest('[data-ibs-chggoods]') && t.closest('[data-ibs-chggoods]').getAttribute('data-to'));
      ibsAssignGoods('', to, chg);
      return true;
    }
    const undo = t.getAttribute('data-ibs-undo');
    if (undo) {
      if (typeof confirmDrawer === 'function') confirmDrawer('이 파일 등록 취소', '<p style="margin:0">이 파일로 넣은 일정을 되돌립니다.</p>', '등록 취소', () => ibsRevert(undo), true);
      else ibsRevert(undo);
      return true;
    }
    const rows = t.getAttribute('data-ibs-rows');
    if (rows) { ibsRevert(rows, true); return true; }
    if (t.id === 'ibSchedFile') {
      if (typeof pickFile === 'function') pickFile('.xlsx,.xls,.csv', f => ibsOnFile(f));
      return true;
    }
    return false;
  }

  window.ibsView = ibsView;
  window.ibsOpen = ibsOpen;
  window.ibsOnFile = ibsOnFile;
  window.ibsAfterRender = ibsAfterRender;
  window.ibsOnClick = ibsOnClick;
  window.ibsApplyReverse = ibsApplyReverse;
  window.ibsLoadDemo = ibsLoadDemo;
  window.ibsToday = ibsToday;
  window.ibsDoc = ibsDoc;
  window.ibsDiff = ibsDiff;
  window.ibsAsDate = asDate;
  window.ibsExcelSerialToYmd = excelSerialToYmd;
  window.ibsTodayOrEmpty = ibsTodayOrEmpty;
  window.ibsNextInbound = ibsNextInbound;
  window.ibsGoods = ibsGoods;
  window.ibsGoodsLabel = ibsGoodsLabel;
  window.ibsRowsOfGoods = ibsRowsOfGoods;
  window.ibsPickGoods = ibsPickGoods;
  window.ibsAssignGoods = ibsAssignGoods;
  window.ibsApplyPrev = ibsApplyPrev;
  window.ibsRefreshFromServer = ibsRefreshFromServer;

  document.addEventListener('click', function (ev) {
    if (ibsOnClick(ev)) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);
})();
