/* 수원 SMG STORE 직원용 재고 화면.
   온인터앱과 같은 장부: 매장 실재고 = 창고 + 매대.
   수원 stock 은 stores/suwon.q (합계), 매대는 stores/suwon.cab.
   옮기기는 qty 0 · cab ±수량(유형 매대), 입고는 창고에 qty +수량(유형 입고).
   연습 화면(?local=1, localhost)은 이 기기에만 저장하고 Firebase 에 연결하지 않는다.
   실서비스 로그인은 있는 계정만 읽으며, 직원 계정을 새로 만들지 않는다. */
(function () {
  'use strict';

  const ZOOMS = [0.95, 1, 1.1, 1.25, 1.4];
  const KEY = 'smg-staff-practice-v1';
  const ZOOM_KEY = 'smg-staff-zoom';
  const IP_ORDER = ['주술회전', '진격의 거인', '슈가슈가룬'];
  const IP_STYLE = {
    '주술회전': { k: 'jjk', s: '주술' },
    '진격의 거인': { k: 'aot', s: '진격' },
    '슈가슈가룬': { k: 'sugar', s: '슈가' }
  };
  const POP_IP = { 'jjk-samyeol': '주술회전', 'aot-final': '진격의 거인', 'sugar-rune': '슈가슈가룬' };
  const SEED = {
    jj6: [0, 0], jj7: [24, 6], jj8: [0, 3], jj9: [12, 2], jj10: [15, 1],
    jj11: [30, 8], jj12: [40, 10], jj13: [22, 6], jj14: [20, 4], jj15: [18, 5],
    jj16: [9, 0], jj17: [36, 9], jj18: [16, 4], jj19: [8, 2], jj20: [6, 1],
    jj21: [14, 3], jj22: [10, 2], jj23: [7, 1], jj27: [50, 12]
  };
  const ROLES = [
    { role: 'bc', re: /바코드|barcode|ean|jan|upc|gtin|^코드$|상품코드|품목코드/ },
    { role: 'name', re: /상품명|상품이름|제품명|품명|품목명|^이름$|^name$|^상품$/ },
    { role: 'opt', re: /옵션/ },
    { role: 'memo', re: /비고|메모|remark|^note$/ },
    { role: 'in', re: /실입고/ },
    { role: 'pull', re: /꺼낼/ },
    { role: 'back', re: /되돌/ },
    { role: 'on', re: /실재고|현재고|실사/ },
    { role: 'wh', re: /^창고$|창고수량|창고재고/ },
    { role: 'shelf', re: /매대|하부장/ },
    { role: 'qty', re: /수량|개수|갯수|^qty$|^ea$|받은/ },
    { role: 'ip', re: /^ip$|작품|브랜드|^팝업명$/ }
  ];

  const $ = (s, el) => (el || document).querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = s => String(s ?? '').toLowerCase().replace(/\s+/g, '');
  const normHead = s => fold(s).replace(/[()（）\[\]_:./-]/g, '');
  const nid = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const isBc = s => /^\d{8,14}$/.test(String(s || '').trim());
  function nowKstIso(base) {
    const t = new Date((base ? new Date(base).getTime() : Date.now()) + 9 * 3600 * 1000);
    return t.toISOString();
  }
  function today() { return nowKstIso().slice(0, 10); }
  function fmtWhen(iso) {
    const t = nowKstIso(iso || Date.now());
    return `${t.slice(0, 4)}.${t.slice(5, 7)}.${t.slice(8, 10)} ${t.slice(11, 16)}`;
  }
  function shortWhen(iso) {
    const t = nowKstIso(iso || Date.now());
    return `${t.slice(5, 7)}/${t.slice(8, 10)} ${t.slice(11, 16)}`;
  }
  function clockWhen(iso) {
    const t = nowKstIso(iso || Date.now());
    return t.slice(11, 19);
  }
  function stampWhen(iso) {
    const t = nowKstIso(iso || Date.now());
    return `${t.slice(5, 7)}.${t.slice(8, 10)} ${t.slice(11, 19)}`;
  }
  function guessIp(s) {
    s = String(s || '');
    if (/주술/.test(s)) return '주술회전';
    if (/진격|aot/i.test(s)) return '진격의 거인';
    if (/슈가/.test(s)) return '슈가슈가룬';
    return '';
  }
  function ean13(n) {
    const base = ('880' + String(n).padStart(9, '0')).slice(0, 12);
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += (+base[i]) * (i % 2 ? 3 : 1);
    return base + String((10 - (sum % 10)) % 10);
  }
  function barcodeFromMemo(memo) {
    const m = String(memo || '').match(/바코드\s*[:：]?\s*(\d{8,14})/);
    return m ? m[1] : '';
  }
  function isLocalHost() {
    return location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.protocol === 'file:';
  }
  function flag(name) { return new RegExp('[?&]' + name + '=1(?:&|$)').test(location.search); }
  function practiceLocked() { return flag('local') || isLocalHost(); }

  const state = {
    tab: 'stock', zoom: 1, live: false, me: null, dir: 'w2s', qty: '1', sel: null,
    sIp: '', mIp: '', pick: null, cols: {}, scanPid: null, scanQty: '1', scanBc: '',
    manOpen: false, inScan: []
  };

  let staffGoodsTab = 'collab';
  function staffIsCollab(p) {
    if (p && (p.goods === 'collab' || p.goods === 'regular')) return p.goods === 'collab';
    const ip = String((p && p.ip) || '');
    return Object.values(POP_IP).some(x => ip.includes(x));
  }
  function staffGoodsOk(p) { return staffGoodsTab === 'collab' ? staffIsCollab(p) : !staffIsCollab(p); }
  let base = [];
  let extra = [];
  let deleted = [];
  let overrides = {};
  let whMap = {};
  let shelfMap = {};
  let uploads = [];
  let moveLog = [];
  let scanLog = [];
  let liveProducts = [];
  let catById = {};
  let catByBc = {};
  let catByName = {};
  let byId = {};
  let byBc = {};
  let readyResolve = function () {};
  const ready = new Promise(r => { readyResolve = r; });

  function who() { return (state.me && state.me.name) || '사원(연습)'; }
  function wh(pid) { const n = whMap[pid]; return n == null || n === '' || isNaN(+n) ? 0 : +n; }
  function shelf(pid) { const n = shelfMap[pid]; return n == null || n === '' || isNaN(+n) ? 0 : +n; }
  function bins(pid) { const w = wh(pid), s = shelf(pid); return { wh: w, shelf: s, total: w + s }; }
  function addBins(pid, dWh, dCab) {
    whMap[pid] = wh(pid) + (+dWh || 0);
    shelfMap[pid] = shelf(pid) + (+dCab || 0);
  }
  function sourceList() { return state.live ? liveProducts : base.concat(extra); }
  function decorate(p) {
    const cat = catById[p.id] || (p.barcode && catByBc[String(p.barcode)]) || catByName[fold(p.name)] || null;
    const out = Object.assign({}, p, { options: (p.options || []).map(o => ({ name: o.name || '' })) });
    if (cat) {
      if (!out.img) out.img = cat.img || '';
      if (!out.ip) out.ip = cat.ip || '';
      if (!out.barcode && cat.barcode) out.barcode = cat.barcode;
      if (!out.options.length && cat.options) out.options = cat.options.map(o => ({ name: o.name || '' }));
    }
    return out;
  }
  function applyOverride(p) {
    const o = overrides[p.id];
    if (!o) return p;
    const next = Object.assign({}, p);
    if (o.name) next.name = o.name;
    if (o.barcode != null) next.barcode = o.barcode;
    if (o.barcodeMeta) next.barcodeMeta = o.barcodeMeta;
    if (o.options) next.options = o.options.map(x => ({ name: x.name || '' }));
    if (o.opt != null) next.opt = o.opt;
    return next;
  }
  function allProducts() {
    const dead = new Set(deleted);
    return sourceList().filter(p => p && !dead.has(p.id)).map(p => applyOverride(decorate(p)));
  }
  function reindex() {
    byId = {}; byBc = {};
    for (const p of allProducts()) {
      byId[p.id] = p;
      if (p.barcode) byBc[String(p.barcode)] = p;
    }
  }
  function ipsInUse() {
    const set = [];
    for (const p of allProducts()) if (p.ip && set.indexOf(p.ip) < 0) set.push(p.ip);
    set.sort((a, b) => {
      const ia = IP_ORDER.indexOf(a), ib = IP_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'ko');
    });
    return set;
  }
  function ipMeta(name) {
    return IP_STYLE[name] || { k: 'etc', s: String(name || '기타').slice(0, 2) };
  }

  function persist() {
    try { localStorage.setItem(ZOOM_KEY, String(state.zoom)); } catch (e) {}
    const blob = { v: 1, wh: whMap, shelf: shelfMap, extra, deleted, overrides, uploads, moveLog, scanLog, inScan: state.inScan, zoom: state.zoom };
    try {
      if (state.live && state.me) localStorage.setItem('smg-staff-live-hist-' + state.me.uid, JSON.stringify({ uploads, moveLog, scanLog, deleted, overrides }));
      else if (!state.live) localStorage.setItem(KEY, JSON.stringify(blob));
    } catch (e) {}
  }
  function restorePractice() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || !saved.wh) { seedBins(); persist(); return; }
    whMap = saved.wh || {};
    shelfMap = saved.shelf || {};
    extra = saved.extra || [];
    deleted = saved.deleted || [];
    overrides = saved.overrides || {};
    uploads = saved.uploads || [];
    moveLog = saved.moveLog || [];
    scanLog = saved.scanLog || [];
    state.inScan = saved.inScan || [];
  }
  function seedBins() {
    whMap = {}; shelfMap = {};
    base.forEach((p, i) => {
      const pair = SEED[p.id] || [(i * 3) % 11, i % 4];
      whMap[p.id] = pair[0];
      shelfMap[p.id] = pair[1];
    });
  }

  function buildCatalog(data) {
    const pops = (data.popups || []).slice().sort((a, b) => {
      const ia = IP_ORDER.indexOf(POP_IP[a.id] || guessIp(a.name));
      const ib = IP_ORDER.indexOf(POP_IP[b.id] || guessIp(b.name));
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    const list = [];
    let n = 0;
    for (const pop of pops) {
      const ip = POP_IP[pop.id] || guessIp(pop.name) || '기타';
      for (const item of pop.items || []) {
        n++;
        const bc = barcodeFromMemo(item.memo) || '';
        list.push({
          id: item.id,
          name: item.name || '이름 없음',
          barcode: bc,
          ip,
          img: item.image || '',
          options: (item.options || []).map(o => ({ name: o.name || '' })),
          opt: (item.options && item.options[0] && item.options[0].name) || '',
          memo: '',
          price: item.price == null ? null : item.price,
          kind: item.kind || '판매'
        });
      }
    }
    return list;
  }
  function indexCatalog() {
    catById = {}; catByBc = {}; catByName = {};
    for (const p of base) {
      catById[p.id] = p;
      if (p.barcode) catByBc[String(p.barcode)] = p;
      const k = fold(p.name);
      if (k && !catByName[k]) catByName[k] = p;
    }
  }

  function headerRoles(row) {
    const map = {};
    (row || []).forEach((cell, i) => {
      const h = normHead(cell);
      if (!h) return;
      if (/^(dp|dp수량)$/.test(h)) return;
      if (/^(실제입고|실제입고수량|실제입고한수량|도착|도착수량|입고완료수량|받은수량|수령수량|actualqty|receivedqty)$/.test(h) || /^(실입고|실제입고)dp포함$/.test(h)) {
        if (map.in == null) map.in = i; return;
      }
      if (/^(총|전체)?(입고예정|예정입고)(수량|수|개수|dp포함|dp)*$/.test(h)
          || /^(예정|예정수량|수량|입고|입고수량)?(dp포함)$/.test(h)
          || /^dp포함(수량|입고수량|입고예정)?$/.test(h)
          || /^(예정|예정dp|예정수량dp|예정수량dp포함)$/.test(h)) {
        if (/상품명|바코드/.test(h)) return;
        if (map.qty == null) map.qty = i;
        return;
      }
      for (const r of ROLES) {
        if (r.re.test(h) && map[r.role] == null) { map[r.role] = i; break; }
      }
    });
    return map;
  }
  function findHeader(rows) {
    let best = null, score = 1;
    (rows || []).slice(0, 25).forEach((row, i) => {
      const map = headerRoles(row);
      const n = Object.keys(map).length;
      if (n > score) { score = n; best = { i, map, labels: (row || []).map(c => String(c ?? '').trim()) }; }
    });
    return best;
  }
  function guessMap(body) {
    const width = body.reduce((m, r) => Math.max(m, (r || []).length), 0);
    const cols = [];
    for (let c = 0; c < width; c++) {
      const vals = body.map(r => String((r || [])[c] ?? '').trim()).filter(Boolean);
      if (!vals.length) continue;
      const numish = vals.filter(v => /^-?\d+([.,]\d+)?(개|ea)?$/i.test(v.replace(/\s/g, ''))).length / vals.length;
      const bcish = vals.filter(isBc).length / vals.length;
      const nameish = vals.filter(v => /[가-힣A-Za-z]{2,}/.test(v) && !isBc(v)).length / vals.length;
      cols.push({ c, numish, bcish, nameish });
    }
    const map = {};
    const bc = cols.filter(c => c.bcish >= 0.45).sort((a, b) => b.bcish - a.bcish)[0];
    if (bc) map.bc = bc.c;
    const name = cols.filter(c => c.c !== map.bc && c.nameish >= 0.4).sort((a, b) => b.nameish - a.nameish)[0];
    if (name) map.name = name.c;
    const qty = cols.filter(c => c.c !== map.bc && c.c !== map.name && c.numish >= 0.5).sort((a, b) => b.numish - a.numish)[0];
    if (qty) map.qty = qty.c;
    return map;
  }
  function qtyIndex(map, mode) {
    if (mode === 'in') return map.in != null ? map.in : (map.qty != null ? map.qty : (map.on != null ? map.on : -1));
    if (mode === 'w2s') return map.pull != null ? map.pull : (map.qty != null ? map.qty : -1);
    if (mode === 's2w') return map.back != null ? map.back : (map.qty != null ? map.qty : -1);
    if (mode === 'onhand') return map.on != null ? map.on : (map.qty != null ? map.qty : (map.in != null ? map.in : -1));
    return map.qty != null ? map.qty : -1;
  }
  function parseQty(v) {
    const s = String(v ?? '').trim().replace(/,/g, '').replace(/\s/g, '');
    if (!s) return { n: 0, blank: true };
    const m = s.match(/-?\d+(\.\d+)?/);
    if (!m) return { n: 0, bad: true };
    return { n: Math.round(+m[0]) };
  }
  function cell(row, i) { return i == null || i < 0 ? '' : String((row || [])[i] ?? '').trim(); }
  function parseTable(rows, mode, pick) {
    const list = rows || [];
    const header = findHeader(list);
    const map = Object.assign({}, header ? header.map : guessMap(list.filter(r => (r || []).some(c => String(c || '').trim()))));
    let inferredQty = false;
    if (header && !(pick && pick.qty != null) && (map.bc != null || map.name != null) && qtyIndex(map, mode) < 0 && !(mode === 'onhand' && map.wh != null && map.shelf != null)) {
      const used = new Set(Object.values(map));
      const body = list.slice(header.i + 1).filter(r => (r || []).some(c => String(c ?? '').trim()) && !(r || []).some(c => /^(합계|총계|소계|total)$/i.test(String(c ?? '').trim())));
      const width = body.reduce((m, r) => Math.max(m, (r || []).length), header.labels.length);
      const cs = [];
      for (let c = 0; c < width; c++) {

        if (used.has(c)) continue;
        const h = normHead(header.labels[c] || '');
        if (/^(no|번호|순번|dp|dp수량)$/.test(h) || /바코드|코드|상품명|날짜|시작|종료|판매가|가격|단가|금액|제한|비고|메모|전화|주소|담당|차이|재고/.test(h)) continue;
        const vs = body.map(r => cell(r, c)).filter(Boolean);
        const nums = vs.map(v => v.replace(/,/g, '').replace(/개$/, ''));
        if (!vs.length || nums.filter(v => /^\d+(\.\d+)?$/.test(v) && Number(v) < 1000000).length / vs.length < .7) continue;
        const ns = nums.map(Number);
        if (ns.length >= 3 && ns[0] <= 1 && ns.every((v, k) => k === 0 || v === ns[k - 1] + 1)) continue;
        cs.push(c);
      }
      if (cs.length) {
        map.qty = cs.length >= 2 && mode === 'in' ? cs[1] : cs[0];
        inferredQty = true;
      }
    }
    if (pick) {
      if (pick.bc != null) map.bc = pick.bc;
      if (pick.name != null) map.name = pick.name;
      if (pick.qty != null) { map.qty = pick.qty; map.in = map.pull = map.back = map.on = null; }
    }
    const qCol = qtyIndex(map, mode);
    const useBins = mode === 'onhand' && map.wh != null && map.shelf != null && !(pick && pick.qty != null);
    const items = [];
    const readWarns = [];
    if (inferredQty) readWarns.push('열 이름이 달라 들어 있는 숫자를 보고 ' + (header.labels[map.qty] || (map.qty + 1) + '번째 열') + ' 열을 수량으로 읽었어요. 확인해 주세요.');
    list.forEach((row, i) => {
      if (header && i === header.i) return;
      if (!(row || []).some(c => String(c || '').trim())) return;
      if (header && headerRoles(row).bc != null && headerRoles(row).name != null && i <= header.i) return;
      const bc = cell(row, map.bc).replace(/^'/, '').replace(/\s/g, '');
      let name = cell(row, map.name);
      const opt = cell(row, map.opt);
      const memo = cell(row, map.memo);
      const ip = cell(row, map.ip) || guessIp(name);
      if ((row || []).some(c => /^(합계|총계|소계|총합|total)(\s*\(.*\)|\s*)/i.test(String(c ?? '').trim()) && /^(합계|총계|소계|총합|total)(\s*\([^)]*\))?\s*$/i.test(String(c ?? '').trim()))) return;
      const q = useBins ? { n: 0 } : parseQty(cell(row, qCol));
      let whN = null, shN = null;
      if (useBins) {
        const w = parseQty(cell(row, map.wh));
        const s = parseQty(cell(row, map.shelf));
        whN = w.blank && w.n === 0 && cell(row, map.wh) === '' ? null : w.n;
        shN = s.blank && cell(row, map.shelf) === '' ? null : s.n;
        if (cell(row, map.wh) === '') whN = null;
        if (cell(row, map.shelf) === '') shN = null;
      }
      if (!bc && !name && !memo && q.blank && whN == null && shN == null) return;
      items.push({
        line: i + 1,
        bc: isBc(bc) ? bc : (bc || ''),
        name, opt, memo, ip,
        qty: useBins ? ((whN || 0) + (shN || 0)) : q.n,
        blank: useBins ? (whN == null && shN == null) : !!q.blank,
        bad: !!q.bad,
        bins: useBins && (whN != null || shN != null),
        wh: whN == null ? 0 : whN,
        shelf: shN == null ? 0 : shN
      });
    });
    if (!items.length) readWarns.push('표에서 데이터 줄을 찾지 못했어요.');
    if (!header) readWarns.push('머리글이 없어 칸을 짐작해서 읽었어요.');
    return { items, readWarns, labels: header ? header.labels : ((list[0] || []).map(c => String(c ?? '').trim())), headerMap: map };
  }
  function pickSheet(sheets, mode) {
    let best = (sheets && sheets[0]) || { name: '', rows: [] };
    let score = -1;
    (sheets || []).forEach(sh => {
      let s = 0;
      (sh.rows || []).slice(0, 25).forEach(row => {
        const map = headerRoles(row);
        let n = Object.keys(map).length;
        if (mode === 'in' && map.in != null) n += 3;
        if (mode === 'onhand' && (map.on != null || (map.wh != null && map.shelf != null))) n += 3;
        if (mode === 'w2s' && map.pull != null) n += 3;
        if (mode === 's2w' && map.back != null) n += 3;
        if (n > s) s = n;
      });
      if (!s) s = (sh.rows || []).filter(r => (r || []).some(c => String(c || '').trim())).length ? 1 : 0;
      if (s > score) { score = s; best = sh; }
    });
    return best;
  }

  function findMatch(item) {
    const warns = [];
    if (item.bc && byBc[item.bc]) return { p: byBc[item.bc], warns, create: false };
    let hits = [];
    if (item.name) {
      const n = fold(item.name);
      hits = allProducts().filter(x => fold(x.name) === n);
      if (item.ip) {
        const narrow = hits.filter(x => x.ip === item.ip || fold(x.ip) === fold(item.ip));
        if (narrow.length) hits = narrow;
      }
      if (!hits.length && n.length >= 2) hits = allProducts().filter(x => fold(x.name).includes(n) || n.includes(fold(x.name)));
    }
    if (item.bc) {
      hits = hits.filter(x => !x.barcode && fold(x.name) === fold(item.name));
    }
    if (hits.length === 1) {
      if (!item.bc) warns.push('바코드가 없어 상품 이름으로 찾았어요');
      return { p: hits[0], warns, create: false };
    }
    if (hits.length > 1) {
      warns.push('같은 이름이 여러 개라 첫 상품으로 올렸어요');
      return { p: hits[0], warns, create: false };
    }
    return { p: null, warns, create: true };
  }
  function createProduct(item) {
    const prod = {
      id: item.bc || nid(),
      barcode: item.bc || '',
      name: item.name || '이름 없음',
      ip: item.ip || guessIp(item.name) || '기타',
      img: '',
      options: item.opt ? [{ name: item.opt }] : [],
      opt: item.opt || '',
      memo: item.memo || '',
      price: null,
      kind: '판매',
      created: true
    };
    extra.push(prod);
    reindex();
    return byId[prod.id] || prod;
  }
  function effectOf(item, mode) {
    if (item.blank || item.bad || (mode !== 'onhand' && Number(item.qty) <= 0)) {
      return { line: item.line, pid: '', name: item.name || item.bc || '이름 없음', qty: 0, dWh: 0, dCab: 0, created: false,
        warn: item.blank ? '수량이 비어 있어 재고를 바꾸지 않았어요' : item.bad ? '수량을 숫자로 읽지 못해 재고를 바꾸지 않았어요' : Number(item.qty) < 0 ? '마이너스 수량은 반영하지 않았어요' : '수량이 0이라 재고를 바꾸지 않았어요', reverted: true, skipped: true, snap: null };
    }
    const match = findMatch(item);
    let created = false;
    let p = match.p;
    const warns = match.warns.slice();
    if (!p) {
      p = createProduct(item);
      created = true;
      warns.push('바코드를 재고에서 못 찾았어요. 새 상품으로 올렸어요');
    }
    const oldW = wh(p.id), oldS = shelf(p.id);
    let newW = oldW, newS = oldS;
    const qty = item.bad || item.blank ? 0 : item.qty;
    if (item.bins) { newW = item.wh; newS = item.shelf; }
    else if (mode === 'onhand') { newS = oldS; newW = qty - oldS; }
    else if (mode === 'in') newW = oldW + qty;
    else if (mode === 'w2s') { newW = oldW - qty; newS = oldS + qty; }
    else if (mode === 's2w') { newW = oldW + qty; newS = oldS - qty; }
    if (item.blank) warns.push(mode === 'onhand' ? '수량이 비어 있어 0으로 맞췄어요' : '수량이 비어 있어 0으로 올렸어요');
    else if (item.bad) warns.push('수량을 숫자로 읽지 못했어요. 0으로 올렸어요');
    else if (qty === 0 && !item.bins) warns.push('수량이 0이에요');
    if (qty < 0) warns.push('수량이 마이너스예요. 그대로 반영했어요');
    if (mode === 'w2s' && qty > oldW) warns.push('창고에는 ' + oldW + '개뿐이에요. 그대로 옮겼어요');
    if (mode === 's2w' && qty > oldS) warns.push('매대에는 ' + oldS + '개뿐이에요. 그대로 옮겼어요');
    if ((mode === 'onhand' || item.bins) && newW < 0) warns.push('창고가 마이너스로 보여요. 그대로 반영했어요');
    if (item.bins && newS < 0) warns.push('매대가 마이너스로 보여요. 그대로 반영했어요');
    const dWh = newW - oldW, dCab = newS - oldS;
    addBins(p.id, dWh, dCab);
    return {
      line: item.line, pid: p.id, name: p.name, qty, dWh, dCab, created,
      warn: warns.join(' · '), reverted: false,
      snap: created ? Object.assign({}, extra[extra.length - 1]) : null
    };
  }
  function applyItems(up, items) {
    up.rows = [];
    const moves = [];
    const saves = [];
    for (const item of items) {
      const row = effectOf(item, up.mode);
      up.rows.push(row);
      const mv = moveFromDelta(row.pid, row.dWh, row.dCab, up.file, up.mode);
      if (mv) moves.push(mv);
      if (row.created) {
        const p = extra[extra.length - 1];
        if (p && p.id === row.pid) saves.push(p);
      }
    }
    return { moves, saves };
  }
  function moveFromDelta(pid, dWh, dCab, file, mode) {
    const qty = (+dWh || 0) + (+dCab || 0);
    const cab = +dCab || 0;
    if (!qty && !cab) return null;
    let type = '실사 조정';
    if (mode === 'in' || (qty && !cab)) type = qty > 0 && !cab ? '입고' : '실사 조정';
    if (mode === 'w2s' || mode === 's2w' || (!qty && cab)) type = '매대';
    let memo = '직원 화면';
    if (mode === 'in') memo = '입고 · 창고';
    else if (mode === 'w2s') memo = '창고 → 매대';
    else if (mode === 's2w') memo = '매대 → 창고';
    else if (mode === 'onhand') memo = '실재고 맞춤';
    return {
      id: nid(), date: today(), store: 'suwon', type, pid, qty, cab,
      memo, by: who(), co: (state.me && state.me.company) || 'SMG STORE_수원',
      at: new Date().toISOString(), file: file || ''
    };
  }
  function undoRow(row) {
    if (!row || row.reverted) return null;
    addBins(row.pid, -row.dWh, -row.dCab);
    if (row.created) {
      extra = extra.filter(p => p.id !== row.pid);
      deleted = deleted.filter(id => id !== row.pid);
    }
    row.reverted = true;
    const mv = moveFromDelta(row.pid, -row.dWh, -row.dCab, '되돌리기', '');
    return mv;
  }
  function redoRow(row) {
    if (!row || !row.reverted) return null;
    if (row.created && row.snap && !extra.some(p => p.id === row.pid) && !base.some(p => p.id === row.pid)) extra.push(row.snap);
    deleted = deleted.filter(id => id !== row.pid);
    addBins(row.pid, row.dWh, row.dCab);
    row.reverted = false;
    return moveFromDelta(row.pid, row.dWh, row.dCab, '다시 적용', '');
  }

  function hl(name, q) {
    const raw = String(name || '');
    const query = String(q || '').trim();
    if (!query) return esc(raw);
    const direct = raw.toLowerCase().indexOf(query.toLowerCase());
    if (direct >= 0) return esc(raw.slice(0, direct)) + '<mark>' + esc(raw.slice(direct, direct + query.length)) + '</mark>' + esc(raw.slice(direct + query.length));
    const cq = fold(query);
    if (!cq) return esc(raw);
    let compact = '', map = [];
    for (let i = 0; i < raw.length; i++) {
      if (/\s/.test(raw[i])) continue;
      map.push(i);
      compact += raw[i].toLowerCase();
    }
    const j = compact.indexOf(cq);
    if (j < 0) return esc(raw);
    const a = map[j], b = map[j + cq.length - 1] + 1;
    return esc(raw.slice(0, a)) + '<mark>' + esc(raw.slice(a, b)) + '</mark>' + esc(raw.slice(b));
  }
  function hit(p, q) {
    const n = fold(q);
    if (!n) return true;
    if (fold(p.name).includes(n)) return true;
    if (fold(p.ip).includes(n)) return true;
    if (String(p.barcode || '').includes(String(q).replace(/\s/g, ''))) return true;
    return (p.options || []).some(o => fold(o.name).includes(n));
  }
  function ph(p, cls) {
    const ch = esc((p.name || '?').slice(0, 1));
    if (p.img) return `<img class="${cls || 'im'}" src="${esc(p.img)}" alt="">`;
    return `<span class="ph ${cls || 'im'}">${ch}</span>`;
  }
  function badges(p) {
    const b = bins(p.id);
    let h = '';
    if (b.total <= 0) h += '<span class="badge b-bad">재고 없음</span>';
    else {
      if (b.shelf <= 0) h += '<span class="badge b-warn">매대가 비었어요</span>';
      if (b.wh < 0 || b.shelf < 0) h += '<span class="badge b-bad">수량 확인</span>';
    }
    return h;
  }
  function nbox(kind, label, value) {
    const cls = (value < 0 ? ' neg' : (value === 0 ? ' zero' : ''));
    return `<div class="n ${kind}${cls}"><span class="l fit">${label}</span><span class="v num fit">${value}</span></div>`;
  }
  function chipRow(scope, cur) {
    const ips = ipsInUse();
    const all = allProducts();
    const btn = (k, name) => {
      const n = all.filter(p => !k || p.ip === k).length;
      const on = cur === k ? ' on' : '';
      return `<button type="button" class="ipchip${on}" data-scope="${scope}" data-ip="${esc(k)}">${esc(name)} <small class="num">${n}</small></button>`;
    };
    return btn('', '전체') + ips.map(ip => btn(ip, ip)).join('');
  }
  function tileRow() {
    const ips = ipsInUse();
    const btn = (k, name) => {
      const meta = k ? ipMeta(name) : { k: 'all', s: '전체' };
      const on = state.mIp === k ? ' on' : '';
      return `<button type="button" class="iptile${on}" data-scope="move" data-ip="${esc(k)}"><span class="lg ${meta.k} fit">${esc(meta.s)}</span><span class="t fit">${esc(name)}</span></button>`;
    };
    return btn('', '전체') + ips.map(ip => btn(ip, ip)).join('');
  }

  function renderStock() {
    const q = ($('#sQ') && $('#sQ').value) || '';
    const list = allProducts().filter(p => staffGoodsOk(p) && (!state.sIp || p.ip === state.sIp) && hit(p, q));
    let W = 0, S = 0;
    allProducts().forEach(p => { const b = bins(p.id); W += b.wh; S += b.shelf; });
    $('#stats').innerHTML =
      `<div class="stat w"><span class="l fit">창고 합계</span><span class="v num fit" id="statWh">${W}<span class="u">개</span></span></div>` +
      `<div class="stat s"><span class="l fit">매대 합계</span><span class="v num fit" id="statShelf">${S}<span class="u">개</span></span></div>` +
      `<div class="stat t"><span class="l fit">매장 실재고</span><span class="v num fit" id="statTotal">${W + S}<span class="u">개</span></span></div>`;
    $('#sIp').innerHTML = chipRow('stock', state.sIp);
    const total = allProducts().length;
    $('#sCount').textContent = (q || state.sIp) ? ('찾은 상품 ' + list.length + '개 (전체 ' + total + '개 중)') : ('상품 ' + total + '개');
    $('#rows').innerHTML = list.length ? list.map(p => {
      const b = bins(p.id);
      const pend = p.barcodeMeta && p.barcodeMeta.status === 'pending' ? '<span class="pend">관리자 확인 전</span>' : '';
      return `<div class="row" data-open="${esc(p.id)}" role="button" tabindex="0">${ph(p)}<div class="nm"><b>${hl(p.name, q)}</b><div class="meta"><span class="badge b-gray">${esc(p.ip || '기타')}</span>${pend}${badges(p)}</div></div><div class="nums">${nbox('w', '창고', b.wh)}${nbox('s', '매대', b.shelf)}${nbox('t', '합계', b.total)}</div><button type="button" class="btn editbtn" data-edit="${esc(p.id)}">고치기</button></div>`;
    }).join('') : '<div class="empty">찾는 상품이 없어요. 글자를 줄이거나 검색 지우기를 눌러 보세요.</div>';
    const latest = uploads.filter(u => u.mode === 'onhand')[0];
    $('#onResult').innerHTML = state.editLoss ? '<div class="okbox staff-loss"><b>' + esc(state.editLoss) + '</b></div>' : latest ? resultHtml(latest) : '';
    $('#stockHist').innerHTML = histHtml(uploads.filter(u => u.mode === 'onhand'));
  }
  function renderMove() {
    const q = ($('#mQ') && $('#mQ').value) || '';
    $('#mIp').innerHTML = tileRow();
    const list = allProducts().filter(p => (!state.mIp || p.ip === state.mIp) && hit(p, q));
    const where = state.mIp ? state.mIp + ' 안에서 ' : '';
    $('#mCount').innerHTML = q
      ? ('<b>\'' + esc(q) + '\'</b> ' + where + '찾은 상품 <b>' + list.length + '개</b>')
      : (where + '상품 <b>' + list.length + '개</b> · 하나를 눌러 고르세요');
    $('#mCards').innerHTML = list.length ? list.map(p => {
      const b = bins(p.id);
      const sel = state.sel === p.id;
      return `<button type="button" class="card-p${sel ? ' sel' : ''}" data-pick="${esc(p.id)}">${sel ? '<span class="badge b-ok chk">선택됨</span>' : ''}${ph(p, 'im')}<b>${hl(p.name, q)}</b><span class="mini num"><span class="w">창고 ${b.wh}</span><span class="s">매대 ${b.shelf}</span></span></button>`;
    }).join('') : '<div class="empty" style="grid-column:1/-1">찾는 상품이 없어요. 글자를 줄여 보세요.</div>';
    renderPanel(false);
    renderLog();
    const latest = uploads.filter(u => u.mode === 'w2s' || u.mode === 's2w')[0];
    $('#moveResult').innerHTML = latest ? resultHtml(latest) : '';
    $('#moveHist').innerHTML = histHtml(uploads.filter(u => u.mode === 'w2s' || u.mode === 's2w'));
  }
  function renderPanel(keep) {
    const el = $('#mPanel');
    const prev = keep && document.activeElement && document.activeElement.id === 'qIn';
    const pos = prev ? document.activeElement.selectionStart : 0;
    const p = state.sel && byId[state.sel];
    if (!p) {
      el.innerHTML = '<h3><span class="stepno">2</span>옮길 수량 넣기</h3><div class="nosel">왼쪽(위)에서 상품을 먼저 골라 주세요.</div>';
      return;
    }
    const b = bins(p.id);
    const fromKey = state.dir === 'w2s' ? 'wh' : 'shelf';
    const fromName = state.dir === 'w2s' ? '창고' : '매대';
    const q = Math.max(0, parseInt(state.qty, 10) || 0);
    const raw = String(state.qty ?? '');
    const nfW = state.dir === 'w2s' ? b.wh - q : b.wh + q;
    const nfS = state.dir === 'w2s' ? b.shelf + q : b.shelf - q;
    let warn = '';
    if (q > b[fromKey]) warn = `<div class="warnbox"><b>${fromName}에는 ${b[fromKey]}개뿐이에요.</b> 그래도 옮길 수 있어요. 옮기면 ${fromName}가 <b>${state.dir === 'w2s' ? nfW : nfS}개</b>로 보여요. 수량을 다시 확인해 주세요.</div>`;
    else if (!q) warn = '<div class="warnbox"><b>수량이 0이에요.</b> 옮길 수량을 넣어 주세요.</div>';
    el.innerHTML = `<h3><span class="stepno">2</span>옮길 수량 넣기</h3>
      <div class="selhead">${ph(p)}<div class="who"><b>${esc(p.name)}</b><span class="badge b-gray">${esc(p.ip || '기타')}</span></div></div>
      <div class="nowrow">${nbox('w', '창고', b.wh)}${nbox('s', '매대', b.shelf)}${nbox('t', '합계', b.total)}</div>
      <div class="dir"><button type="button" class="dirbtn${state.dir === 'w2s' ? ' on' : ''}" data-dir="w2s">창고 → 매대</button><button type="button" class="dirbtn${state.dir === 's2w' ? ' on' : ''}" data-dir="s2w">매대 → 창고</button></div>
      <div class="stepper"><button type="button" class="pm" data-pm="-1" aria-label="하나 줄이기">−</button><input id="qIn" class="num" inputmode="numeric" value="${esc(raw)}" aria-label="옮길 수량"><button type="button" class="pm" data-pm="1" aria-label="하나 늘리기">+</button></div>
      <div class="quick"><button type="button" class="btn sm" data-add="1">+1</button><button type="button" class="btn sm" data-add="5">+5</button><button type="button" class="btn sm" data-add="10">+10</button><button type="button" class="btn sm" data-all="1">${fromName} 전부</button></div>
      ${warn}
      <div class="after"><div class="ln"><span>창고</span><span class="num"><b>${b.wh}</b> → <b>${nfW}</b></span></div><div class="ln"><span>매대</span><span class="num"><b>${b.shelf}</b> → <b>${nfS}</b></span></div><div class="ln tot"><span>합계</span><span class="num"><b>${b.total}</b> <small>변함없음</small></span></div></div>
      <div class="pair"><button type="button" class="btn pri" id="doMove" data-move="1">옮기기</button><button type="button" class="btn" data-unsel="1">선택 풀기</button><button type="button" class="btn" data-edit="${esc(p.id)}">이름 고치기</button></div>`;
    const input = $('#qIn');
    if (input) input.addEventListener('input', onQty);
    if (prev && input) { input.focus(); try { input.setSelectionRange(pos, pos); } catch (e) {} }
  }
  function onQty(e) {
    state.qty = String(e.target.value || '').replace(/[^0-9]/g, '');
    renderPanel(true);
    scheduleFit();
  }
  function renderLog() {
    const rows = moveLog.slice(0, 5).map(l => {
      const p = byId[l.pid];
      const name = (p && p.name) || l.name || '상품';
      let how = '수량을 고침';
      if (l.dir === 'w2s') how = '창고 → 매대';
      else if (l.dir === 's2w') how = '매대 → 창고';
      else if (l.dir === 'del') how = '상품을 지움';
      const chip = l.dir === 'w2s' ? '<span class="dirchip w2s">창고 → 매대</span>' : (l.dir === 's2w' ? '<span class="dirchip s2w">매대 → 창고</span>' : '');
      return `<div class="logrow"><div class="t"><span class="when num">${clockWhen(l.at)}</span> <b>${esc(name)}</b> ${chip}<br><span class="num">${esc(l.by || who())} · ${how}${l.q ? ' · ' + l.q + '개' : ''} · ${stampWhen(l.at)}</span></div><button type="button" class="btn sm warn" data-undo="${esc(l.id)}">되돌리기</button></div>`;
    }).join('');
    $('#mLog').innerHTML = '<h3>방금 옮긴 기록</h3>' + (rows || '<p class="hint">아직 옮긴 기록이 없어요.</p>');
  }
  function renderIn() {
    const spec = sampleSpec('in');
    const head = spec.rows[0].map((h, i) => `<th${i === 2 ? ' class="r"' : ''}>${esc(h)}</th>`).join('');
    const body = spec.rows.slice(1).map(r => `<tr><td class="num">${esc(r[0])}</td><td>${esc(r[1])}</td><td class="r num">${esc(r[2])}</td><td>${esc(r[3] || '')}</td></tr>`).join('');
    if ($('#inExample')) $('#inExample').innerHTML = `<div class="tblwrap"><table class="tp"><colgroup><col class="c-bc"><col class="c-nm"><col class="c-q"><col class="c-memo"></colgroup><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
    const latest = uploads.filter(u => u.mode === 'in')[0];
    $('#inResult').innerHTML = latest ? resultHtml(latest) : '';
    $('#inHist').innerHTML = histHtml(uploads.filter(u => u.mode === 'in'));
    renderInScan();
  }
  function renderInScan() {
    const box = $('#inScanCard');
    if (!box) return;
    const rows = state.inScan || [];
    box.innerHTML = `<h3>바코드로 입고 수량 세기</h3>
      <p class="hint">같은 상품을 찍을 때마다 수량이 1개씩 늘어요. 목록을 확인한 뒤 한 번에 창고에 올려요. 작업자 ${esc(who())}</p>
      <div class="inscan">${rows.length ? rows.map((r, i) => `<div class="ln"><div><b>${esc(r.name)}</b><div class="hint num">${esc(r.bc)} · ${esc(r.by)} · ${clockWhen(r.at)}</div></div><div class="num"><b>${r.qty}</b>개 <button type="button" class="btn sm" data-inminus="${i}">−1</button></div></div>`).join('') : '<p class="hint">아직 찍은 입고가 없어요. 위에서 바코드를 찍어 주세요.</p>'}</div>
      ${rows.length ? `<div class="pair" style="margin-top:.7rem"><button type="button" class="btn pri" id="inScanGo">창고에 한꺼번에 올리기</button><button type="button" class="btn" id="inScanClear">목록 비우기</button></div>` : ''}`;
  }
  function resultHtml(u) {
    if (u.status === 'failed') return '<div class="warnbox"><b>저장하지 못했어요</b><br>' + esc(u.file || '파일') + ' · 연결을 확인한 뒤 현재 재고를 다시 확인해 주세요.</div>';
    if (u.note && !u.rows.length) return `<div class="warnbox"><b>확인해 보세요</b><br>· ${esc(u.note)}</div>`;
    const active = u.rows.filter(r => !r.reverted);
    let dWh = 0, moved = 0;
    active.forEach(r => { dWh += r.dWh || 0; moved += Math.abs(r.qty || 0); });
    const problems = u.rows.filter(r => r.warn);
    let line = '저장했어요. ' + (u.file || '') + ' · ' + u.rows.length + '줄 읽음';
    if (u.sheet) line += ' · 시트 ' + u.sheet;
    if (u.mode === 'in') line += ' · 창고 ' + (dWh > 0 ? '+' : '') + dWh + '개';
    else if (u.mode === 'w2s' || u.mode === 's2w') line += ' · ' + moved + '개';
    else line += ' · 실재고를 맞췄어요';
    if (u.status === 'undone') line = '취소했어요. ' + (u.file || '') + ' · 수량을 되돌렸어요';
    const box = u.status === 'undone' ? `<div class="warnbox">${esc(line)}</div>` : `<div class="okbox"><b>${u.status === 'undone' ? '취소했어요.' : '저장했어요.'}</b> ${esc(line.replace(/^저장했어요\.\s*/, ''))}</div>`;
    const extra = (u.readWarns || []).concat(problems.map(r => r.line + '번째 줄: ' + r.warn));
    const warn = extra.length ? `<div class="warnbox"><b>확인해 보세요 (${extra.length}건)</b> — 막지 않고 그대로 저장했어요.<br>${extra.map(t => '· ' + esc(t)).join('<br>')}</div>` : '';
    const counted = u.mode === 'onhand' && u.status !== 'undone' ? u.rows.filter(r => !r.skipped && !r.reverted && r.pid) : [];
    const loss = counted.length ? '<div class="okbox staff-loss"><b>' + esc(staffLossText(counted)) + '</b></div>' : '';
    return box + loss + warn;
  }
  function staffLossText(rows) {
    const losses = new Map();
    rows.forEach(r => losses.set(r.pid, (losses.get(r.pid) || 0) + Number(r.dWh || 0) + Number(r.dCab || 0)));
    let kinds = 0, qty = 0, amount = 0, unknown = 0;
    losses.forEach((d, pid) => {
      if (d >= 0) return;
      const p = byId[pid];
      kinds++; qty -= d;
      if (p && (p.gift || p.kind === '특전')) return;
      if (p && p.price != null && p.price !== '') amount += -d * Number(p.price || 0);
      else unknown++;
    });
    const me = state.me;
    const money = !!me && !me.limited && (me.owner || (me.perms && me.perms.sales && !['매니저', '사원'].includes(me.position)));
    if (!money) return '이번 실사 로스 ' + kinds.toLocaleString('ko-KR') + '종 ' + qty.toLocaleString('ko-KR') + '개';
    return '이번 실사 로스 ' + kinds.toLocaleString('ko-KR') + '종 ' + Math.round(amount).toLocaleString('ko-KR') + '원' + (unknown ? ' · 판매가 없는 상품 ' + unknown + '종 제외' : '');
  }
  function histHtml(list) {
    if (!list.length) return '<div class="empty">아직 올린 파일이 없어요.</div>';
    return list.slice(0, 30).map(u => {
      if (u.status === 'failed') return '<div class="hrow"><div class="top1"><span class="fn">' + esc(u.file || '파일') + '</span><span class="badge b-gray">저장 실패</span></div></div>';
      const undone = u.status === 'undone';
      const problems = u.rows.filter(r => r.warn && !r.reverted);
      const dWh = u.rows.filter(r => !r.reverted).reduce((a, r) => a + (r.dWh || 0), 0);
      let bit = u.rows.length + '줄';
      if (u.mode === 'in') bit += ' · 창고 ' + (dWh > 0 ? '+' : '') + dWh + '개';
      if (undone) bit += ' · 취소해서 되돌렸어요';
      else if (!problems.length) bit += ' · 경고 없음';
      else bit += ' · 경고 ' + problems.length + '건';
      const badge = undone ? '<span class="badge b-gray">취소됨</span>' : '<span class="badge b-ok">저장됨</span>';
      let actions = '';
      if (!undone) {
        actions = '<div class="pair"><button type="button" class="btn sm warn" data-uundo="' + esc(u.id) + '">이 파일 통째로 취소</button>';
        if (problems.length) actions += '<button type="button" class="btn sm" data-uwarn="' + esc(u.id) + '">문제 줄만 지우기 (' + problems.length + '건)</button>';
        if (u.grid && u.grid.length) actions += '<button type="button" class="btn sm" data-upick="' + esc(u.id) + '">열 다시 고르기</button>';
        actions += '</div>';
      } else actions = '<div class="pair"><button type="button" class="btn sm" data-uredo="' + esc(u.id) + '">다시 적용하기</button></div>';
      const pick = state.pick === u.id ? pickerHtml(u) : '';
      return `<div class="hrow${undone ? ' undone' : ''}"><div class="top1"><span class="fn">${esc(u.file || '파일')}</span>${badge}</div><div class="info num"><span class="nw">${fmtWhen(u.at)}</span> · <span class="nw">${esc(u.by || who())}</span> · <span class="nw">${bit}</span></div>${actions}${pick}</div>`;
    }).join('');
  }
  function pickerHtml(u) {
    const labels = (u.labels && u.labels.length ? u.labels : (u.grid[0] || [])).map((c, i) => ({ i, t: String(c || '').trim() || ('칸 ' + (i + 1)) }));
    const cur = state.cols[u.id] || {};
    const group = (role, title) => `<div class="field"><span>${title}</span><div class="cols">${labels.map(c => `<button type="button" class="btn sm${cur[role] === c.i ? ' pri' : ''}" data-ccol="${esc(u.id)}|${role}|${c.i}">${esc(c.t)}</button>`).join('')}</div></div>`;
    return `<div class="pick">${group('bc', '바코드 칸')}${group('name', '상품 이름 칸')}${group('qty', '수량 칸')}<div class="pair"><button type="button" class="btn pri sm" data-reread="${esc(u.id)}">이 열로 다시 읽기</button></div></div>`;
  }
  function findByBarcode(code) {
    const c = String(code || '').trim();
    if (!c) return null;
    return byBc[c] || allProducts().find(p => String(p.barcode || '') === c || String(p.id) === c) || null;
  }
  function linkCandidates() {
    return allProducts().map(p => {
      const b = bins(p.id);
      return { id: p.id, name: p.name, ip: p.ip, barcode: p.barcode || '', wh: b.wh, shelf: b.shelf };
    });
  }
  async function saveLinkedProduct(p) {
    reindex();
    persist();
    if (state.live) {
      try { await pushLive([], [p], []); }
      catch (e) { toast('바코드를 저장하지 못했어요. 다시 연결해 주세요.'); }
    }
    render();
  }
  function linkBarcode(pid, code) {
    const p = byId[pid] || allProducts().find(x => x.id === pid);
    if (!p) { toast('상품을 찾지 못했어요'); return; }
    const prev = p.barcode || '';
    if (prev && prev !== code) {
      toast('이 상품에는 이미 다른 바코드가 있어요. 그래도 새 번호로 바꿨어요.');
    }
    const other = findByBarcode(code);
    if (other && other.id !== pid) {
      toast(other.name + '에 이미 연결된 번호예요. 경고만 남기고 이 상품으로 옮겼어요.');
      overrides[other.id] = Object.assign({}, overrides[other.id] || {}, { barcode: '', barcodeMeta: { status: 'pending', linkedBy: who(), linkedAt: new Date().toISOString(), prevBarcode: other.barcode || '' } });
    }
    overrides[pid] = Object.assign({}, overrides[pid] || {}, {
      barcode: code,
      barcodeMeta: { status: 'pending', linkedBy: who(), linkedAt: new Date().toISOString(), prevBarcode: prev }
    });
    scanLog.unshift({ at: new Date().toISOString(), by: who(), code, name: p.name, kind: '연결' });
    const saved = Object.assign({}, p, { barcode: code, barcodeMeta: overrides[pid].barcodeMeta });
    saveLinkedProduct(saved).then(() => {
      toast(p.name + '에 연결했어요. 관리자 확인 전이에요.');
      handleScan(code, 'link');
    });
  }
  function openUnmatched(code) {
    if (!window.SMGBarcode) return;
    SMGBarcode.openLink({
      code,
      products: linkCandidates(),
      onLink: (pid, bc) => linkBarcode(pid, bc),
      onLater: () => toast('나중에 연결해도 돼요. 이름 검색으로 옮기거나 셀 수 있어요.'),
      onRescan: () => openStaffScan(),
      onManual: c => handleScan(c, 'manual')
    });
  }
  function noteScan(code, p, kind) {
    scanLog.unshift({ at: new Date().toISOString(), by: who(), code, name: (p && p.name) || '', kind: kind || '스캔', pid: p && p.id });
    scanLog = scanLog.slice(0, 80);
  }
  function handleScan(code, src) {
    code = String(code || '').trim();
    if (!code) return;
    reindex();
    const p = findByBarcode(code);
    state.scanBc = code;
    if (!p) {
      noteScan(code, null, '미등록');
      persist();
      openUnmatched(code);
      return;
    }
    noteScan(code, p, src || '스캔');
    state.manOpen = false;
    if (state.tab === 'in') {
      const hit = (state.inScan || []).find(x => x.pid === p.id);
      if (hit) { hit.qty += 1; hit.at = new Date().toISOString(); hit.by = who(); }
      else state.inScan.unshift({ pid: p.id, name: p.name, bc: p.barcode || code, qty: 1, at: new Date().toISOString(), by: who() });
      persist();
      render();
      toast(p.name + ' 입고 ' + ((state.inScan.find(x => x.pid === p.id) || {}).qty || 1) + '개');
      return;
    }
    if (state.tab === 'stock') {
      const q = $('#sQ');
      if (q) q.value = p.barcode || p.name;
      state.scanPid = p.id;
      persist();
      render();
      const row = document.querySelector('[data-open="' + p.id + '"]');
      if (row) row.scrollIntoView({ block: 'center' });
      toast(p.name + '을 찾았어요');
      return;
    }
    state.tab = 'move';
    state.sel = p.id;
    state.scanPid = p.id;
    state.scanQty = state.scanQty || '1';
    persist();
    render();
  }
  function openStaffScan() {
    if (!window.SMGBarcode) { toast('바코드 찍기를 불러오지 못했어요'); return; }
    SMGBarcode.open({
      continuous: state.tab === 'in',
      onCode: code => handleScan(code, 'camera')
    });
  }
  function renderScanHit() {
    const wrap = $('#scanWrap');
    if (!wrap) return;
    const man = state.manOpen ? `<div class="card"><h3>숫자 직접 입력</h3><div class="manpop"><input id="staffManBc" inputmode="numeric" value="${esc(state.scanBc || '')}" placeholder="바코드 번호" aria-label="바코드 번호 직접 입력"><button type="button" class="btn pri" id="staffManGo">번호로 찾기</button></div></div>` : '';
    const p = state.scanPid && byId[state.scanPid];
    if (!p || state.tab !== 'move') {
      wrap.hidden = !man;
      wrap.innerHTML = man;
      return;
    }
    wrap.hidden = false;
    const b = bins(p.id);
    const q = Math.max(0, parseInt(state.scanQty, 10) || 0);
    const pend = p.barcodeMeta && p.barcodeMeta.status === 'pending' ? '<span class="pend">관리자 확인 전</span>' : '';
    wrap.innerHTML = man + `<div class="scanhit" id="scanHit">
      <div class="okln"><span class="badge b-ok">바코드를 찾았어요</span><span class="badge b-ok num">바코드 번호 ${esc(p.barcode || state.scanBc)}</span></div>
      <h3>${esc(p.name)}</h3>
      <div class="meta"><span class="badge b-gray">${esc(p.ip || '기타')}</span>${pend}<span class="hint">수원 매장 현재 수량 · ${esc(who())}</span></div>
      <div class="nowrow">${nbox('w', '창고', b.wh)}${nbox('s', '매대', b.shelf)}${nbox('t', '합계', b.total)}</div>
      <div class="okln"><b>옮길 수량</b><span class="hint">버튼을 눌러 수량을 정해요</span></div>
      <div class="qtyrow">
        <button type="button" data-sq="-1" aria-label="하나 줄이기">− 1</button>
        <input id="scanQty" class="num" inputmode="numeric" value="${esc(String(state.scanQty))}" aria-label="옮길 수량">
        <button type="button" data-sq="1">+ 1</button>
        <button type="button" data-sq="5">+ 5</button>
        <button type="button" data-sq="10">+ 10</button>
      </div>
      <div class="movepair">
        <button type="button" class="btn w2s" data-smove="w2s">창고 → 매대 옮기기</button>
        <button type="button" class="btn s2w" data-smove="s2w">매대 → 창고 옮기기</button>
      </div>
      <div class="previewln"><span>창고 → 매대 ${q}개 옮기면</span><span class="num">창고 ${b.wh} → ${b.wh - q} · 매대 ${b.shelf} → ${b.shelf + q}</span></div>
      ${(q > b.wh) ? `<div class="warnbox">창고에는 ${b.wh}개뿐이에요. 그래도 옮길 수 있어요.</div>` : ''}
    </div>`;
    const inp = $('#scanQty');
    if (inp) inp.addEventListener('input', e => { state.scanQty = String(e.target.value || '').replace(/[^0-9]/g, ''); renderScanHit(); scheduleFit(); });
  }
  function staffMove(dir) {
    const p = (state.scanPid && byId[state.scanPid]) || (state.sel && byId[state.sel]);
    if (!p) { toast('상품을 먼저 찍어 주세요'); return; }
    state.sel = p.id;
    state.dir = dir;
    state.qty = String(Math.max(0, parseInt(state.scanQty, 10) || 0));
    doMove();
  }
  async function applyInScan() {
    const rows = state.inScan || [];
    if (!rows.length) { toast('찍은 입고가 없어요'); return; }
    const items = rows.map((r, i) => ({ line: i + 1, bc: r.bc, name: r.name, qty: r.qty, blank: r.qty == null || r.qty === '', bad: false }));
    const up = { id: nid(), file: '바코드 입고', at: new Date().toISOString(), by: who(), mode: 'in', status: 'saved', rows: [], grid: null, labels: [], sheet: '', readWarns: [], note: '' };
    if (!await staffPreview(up, { items, readWarns: [], headerMap: {} }, false)) return;
    const applied = applyItems(up, items);
    uploads.unshift(up);
    state.inScan = [];
    finish(applied.moves, applied.saves, []);
    toast('창고에 올렸어요. 작업자 ' + who());
  }

  function render() {
    reindex();
    paintTabs();
    renderStock();
    renderMove();
    renderIn();
    renderScanHit();
    const foot = $('#foot');
    if (foot) foot.textContent = state.live
      ? '수원 SMG STORE 직원용 재고 화면이에요. 지금 수원 매장 재고와 연결되어 있어요.'
      : '수원 SMG STORE 직원용 재고 화면이에요. 연습 화면의 수량은 이 기기에만 저장되고, 실제 매장 재고는 바뀌지 않아요.';
    scheduleFit();
  }
  function paintTabs() {
    document.querySelectorAll('.tab').forEach(b => {
      const on = b.dataset.tab === state.tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + state.tab));
  }
  function setTab(t) {
    if (['in', 'move', 'stock'].indexOf(t) < 0) t = 'stock';
    state.tab = t;
    const url = location.pathname + location.search + '#' + t;
    if (location.hash !== '#' + t) history.replaceState(null, '', url);
    render();
  }
  function paintZoom() {
    document.documentElement.style.setProperty('--zoom', String(ZOOMS[state.zoom] || 1));
    document.querySelectorAll('#fsz button').forEach((b, i) => {
      b.classList.toggle('on', i === state.zoom);
      b.style.fontSize = (0.7 + i * 0.12) + 'rem';
    });
  }
  function setZoom(i) {
    state.zoom = Math.max(0, Math.min(ZOOMS.length - 1, i));
    paintZoom();
    persist();
    scheduleFit();
  }

  function toast(m) {
    const t = $('#toast');
    t.hidden = false;
    t.textContent = m;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.hidden = true; }, 2400);
  }

  function sampleSpec(mode) {
    const ps = allProducts().filter(p => p.barcode && p.name);
    const a = ps[0] || { barcode: '8800000000016', name: '샘플 상품', id: '' };
    const b = ps[1] || a;
    if (mode === 'w2s') return { file: '샘플_매대양식.xlsx', sheet: '매대', rows: [['바코드', '상품명', '꺼낼 수량', '비고'], [a.barcode, a.name, 1, '예시입니다. 지우고 적어 주세요'], [b.barcode, b.name, 1, '']] };
    if (mode === 's2w') return { file: '샘플_매대되돌리기양식.xlsx', sheet: '매대', rows: [['바코드', '상품명', '되돌릴 수량', '비고'], [a.barcode, a.name, 1, '예시입니다. 지우고 적어 주세요'], [b.barcode, b.name, 1, '']] };
    if (mode === 'onhand') return { file: '샘플_실재고양식.xlsx', sheet: '실재고', rows: [['바코드', '상품명', '실재고', '비고'], [a.barcode, a.name, bins(a.id).total, '예시입니다. 지우고 적어 주세요'], [b.barcode, b.name, bins(b.id).total, '']] };
    return { file: '샘플_실입고양식.xlsx', sheet: '실입고', rows: [['바코드', '상품명', '실입고 수량', '비고'], [a.barcode, a.name, 1, '예시입니다. 지우고 적어 주세요'], [b.barcode, b.name, 2, '']] };
  }
  async function downloadSample(mode) {
    const spec = sampleSpec(mode);
    const bytes = await SMGXlsx.write([{ name: spec.sheet, rows: spec.rows }]);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = spec.file;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2500);
    toast(spec.file + '을 받았어요. 예시 줄을 지우고 적어도 되고, 그대로 다시 올려도 돼요.');
  }

  let staffPopupDocs = [];
  let sharedCountBase = '';
  function staffNorm(s) {
    return String(s ?? '').normalize('NFKC').replace(/\u3000/g, ' ').toLowerCase()
      .replace(/^에바30주년팝업_/, '').replace(/aot[\s_\-]*26[\s_\-]*/g, '').replace(/[\s\[\]()（）!_\-.,~·&]/g, '');
  }
  function staffCanShareCount() {
    const me = state.me;
    if (!me || me.limited) return false;
    const pm = me.perms || {};
    if (me.owner || me.email === 'killon2000@gmail.com') return true;
    return (pm.stores || []).includes('suwon') && !!(pm.count || (['매니저', '사원'].includes(me.position) && pm.move));
  }
  function staffLossScope(p) {
    let found = null;
    if (p && p.goods !== 'regular') {
      const name = staffNorm(p.name);
      const matches = staffPopupDocs.filter(d =>
        (d.items || []).some(it => staffNorm(it.name) === name || (p.barcode && barcodeFromMemo(it.memo) === String(p.barcode))) ||
        (POP_IP[d.id] && String(p.ip || '').includes(POP_IP[d.id]))
      );
      const t = today();
      found = matches.find(d => (!d.start || d.start <= t) && (!d.end || d.end >= t)) || matches[matches.length - 1] || null;
    }
    if (found) return { kind: 'collab', key: 'pop:' + found.id, name: String(found.name || '').replace(/\s*(The Final Season\s*)?팝업스토어\s*$/, ''), doc: found };
    return { kind: 'regular', key: 'regular', name: '상설', doc: null };
  }
  function snapshotStaffCount(rows) {
    const map = new Map();
    for (const r of rows || []) {
      if (!r || r.skipped || r.reverted || !r.pid) continue;
      const d = Number(r.dWh || 0) + Number(r.dCab || 0);
      const p = byId[r.pid] || {};
      if (!map.has(r.pid)) map.set(r.pid, { pid: r.pid, name: p.name || r.name || r.pid, bc: p.barcode || '', delta: 0, counted: bins(r.pid).total });
      map.get(r.pid).delta += d;
    }
    return [...map.values()].map(x => ({ pid: x.pid, name: x.name, bc: x.bc, book: x.counted - x.delta, counted: x.counted, delta: x.delta }));
  }
  function staffUploadRemaining(up) {
    const old = up.sharedCount;
    if (!old) return [];
    const deltas = new Map();
    for (const r of up.rows || []) {
      if (!r || r.skipped || !r.pid) continue;
      const x = deltas.get(r.pid) || { all: 0, active: 0, n: 0 };
      const d = Number(r.dWh || 0) + Number(r.dCab || 0);
      x.all += d;
      if (!r.reverted) { x.active += d; x.n++; }
      deltas.set(r.pid, x);
    }
    return (old.rows || []).filter(r => deltas.has(r.pid) && deltas.get(r.pid).n).map(r => {
      const d = deltas.get(r.pid);
      if (d.active === d.all) return Object.assign({}, r);
      return Object.assign({}, r, { counted: r.book + d.active, delta: d.active });
    });
  }
  function makeStaffCount(rows, type, finalCount, previous, updateBase) {
    if (!state.live) return null;
    const revert = previous && previous.lossIds ? previous.lossIds.slice() : [];
    if (!staffCanShareCount()) {
      if ((rows && rows.length) || revert.length) setTimeout(() => toast('실사 기준일과 로스 기록을 공유할 권한이 없습니다. 관리자에게 확인해 주세요.'), 0);
      return null;
    }
    const t = today();
    const date = sharedCountBase && sharedCountBase > t ? sharedCountBase : t;
    const uid = firebase.auth().currentUser.uid;
    const groups = new Map();
    for (const x of rows || []) {
      const p = byId[x.pid] || { id: x.pid, name: x.name, barcode: x.bc };
      const sc = staffLossScope(p);
      if (!groups.has(sc.key)) groups.set(sc.key, { sc, rows: [] });
      const cat = catById[x.pid] || (p.barcode && catByBc[String(p.barcode)]) || catByName[fold(p.name)] || {};
      const gift = !!(p.gift || p.kind === '특전');
      const price = gift ? 0 : Number(p.price || cat.price || 0);
      const diff = Number(x.counted) - Number(x.book);
      const loss = diff < 0 ? -diff : 0;
      let cost = gift ? 0 : null;
      if (!gift && p.cost != null && p.cost !== '') cost = Number(p.cost) * loss;
      else if (!gift && p.costRate != null) cost = price * loss * Number(p.costRate) / 100;
      groups.get(sc.key).rows.push({ pid: x.pid, name: String(x.name || p.name || x.pid), bc: String(x.bc || ''), book: Number(x.book), counted: Number(x.counted), loss, excess: diff > 0 ? diff : 0, price, lossAmt: price * loss, costAmt: cost, gift });
    }
    const batch = 'staff_' + nid();
    const at = new Date().toISOString();
    const dow = new Date(t + 'T00:00:00+09:00').getDay();
    const losses = [...groups.values()].map(({ sc, rows: rr }) => ({
      id: 'L' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10),
      store: 'suwon', scope: sc.key, scopeName: sc.name, kind: sc.kind,
      date: t, at, by: who(), type, from: sharedCountBase || '첫 입고',
      regularDay: sc.kind === 'collab' && [1, 3, 5].includes(dow),
      rows: rr, counted: rr.length,
      scopeTotal: allProducts().filter(p => staffLossScope(p).key === sc.key).length,
      lossQty: rr.reduce((a, r) => a + r.loss, 0), excessQty: rr.reduce((a, r) => a + r.excess, 0),
      lossAmt: rr.reduce((a, r) => a + r.lossAmt, 0),
      costAmt: rr.some(r => r.costAmt != null) ? rr.reduce((a, r) => a + Number(r.costAmt || 0), 0) : null,
      unlinked: { n: 0, q: 0 }, final: sc.kind === 'collab' && !!finalCount, batch, source: 'staff', uid
    }));
    return { base: updateBase && losses.length ? date : '', losses, revert };
  }
  function staffCountMeta(count, rows, finalCount) {
    return { lossIds: count.losses.map(x => x.id), rows, finalCount: !!finalCount };
  }
  function changeStaffUploadCount(up, updateBase, redo) {
    if (!state.live) return null;
    reindex();
    let rows, finalCount = !!up.finalCount;
    if (redo) {
      if (!up.sharedCount) return null;
      rows = snapshotStaffCount(up.rows);
      finalCount = !!up.sharedCount.finalCount;
    } else {
      if (!up.sharedCount) return null;
      rows = staffUploadRemaining(up);
      finalCount = !!up.sharedCount.finalCount;
    }
    const count = makeStaffCount(rows, '실재고 입력', finalCount, up.sharedCount, updateBase);
    if (count) {
      const originals = redo ? rows : up.sharedCount.rows;
      up.sharedCount = staffCountMeta(count, originals, finalCount);
    }
    return count;
  }

  async function pushLive(moves, saves, dels, count) {
    if (!state.live || !window.firebase) return;
    const db = firebase.firestore();
    const inc = firebase.firestore.FieldValue.increment;
    const FieldPath = firebase.firestore.FieldPath;
    const store = db.collection('stores').doc('suwon');
    const q = {}, c = {};
    (moves || []).forEach(m => {
      if (m.qty) q[m.pid] = (q[m.pid] || 0) + m.qty;
      if (m.cab) c[m.pid] = (c[m.pid] || 0) + m.cab;
    });
    let batch = db.batch(), n = 0;
    const commit = async () => { if (!n) return; await batch.commit(); batch = db.batch(); n = 0; };
    for (const m of moves || []) {
      const copy = Object.assign({ uid: firebase.auth().currentUser.uid }, m);
      batch.set(store.collection('moves').doc(m.id), copy);
      n++;
      if (n >= 350) await commit();
    }
    const args = [];
    Object.keys(q).forEach(pid => { if (q[pid]) args.push(new FieldPath('q', pid), inc(q[pid])); });
    Object.keys(c).forEach(pid => { if (c[pid]) args.push(new FieldPath('cab', pid), inc(c[pid])); });
    if (count && count.base) args.push(new FieldPath('countBase'), count.base);
    if (args.length) {
      await commit();
      if (count && count.base && args.length === 2) batch.set(store, { countBase: count.base }, { merge: true });
      else batch.update.apply(batch, [store].concat(args));
      n++;
    }
    if (count) {
      for (const id of count.revert || []) {
        batch.update(store.collection('losses').doc(id), { status: 'reverted' });
        n++;
      }
      for (const rec of count.losses || []) {
        batch.set(store.collection('losses').doc(rec.id), rec);
        n++;
      }
    }
    for (const p of saves || []) {
      const row = {
        id: p.id, name: p.name || '', barcode: p.barcode || '', sku: p.sku || '',
        ip: p.ip || '', opt: p.opt || '', options: p.options || [], memo: p.memo || '',
        kind: p.kind || '판매', price: p.price == null ? null : p.price,
        updatedAt: new Date().toISOString(),
        barcodeMeta: p.barcodeMeta || null
      };
      batch.set(db.collection('products').doc(encodeId(p.id)), row, { merge: true });
      n++;
      if (n >= 350) await commit();
    }
    for (const id of dels || []) {
      batch.delete(db.collection('products').doc(encodeId(id)));
      n++;
      if (n >= 350) await commit();
    }
    await commit();
  }
  function encodeId(id) { return encodeURIComponent(String(id)).replace(/\./g, '%2E'); }

  async function finish(moves, saves, dels, count) {
    reindex();
    try {
      await pushLive(moves, saves, dels, count);
      if (state.live && count && count.base && count.base > sharedCountBase) sharedCountBase = count.base;
    }
    catch (e) {
      (moves || []).forEach(m => {
        const cab = +m.cab || 0;
        const dWh = (+m.qty || 0) - cab;
        addBins(m.pid, -dWh, -cab);
      });
      toast('실제 매장 재고에 저장하지 못했어요. 화면 수량은 방금 것으로 되돌렸어요.');
      persist();
      render();
      return false;
    }
    persist();
    render();
    return true;
  }

  let staffPreviewOpen = false;
  const staffModeText = {
    in: ['창고 재고에 더합니다', '입고 · 재고에 더하기'],
    onhand: ['실재고를 이 수량으로 바꿉니다', '실재고 · 이 수량으로 바꾸기'],
    w2s: ['창고에서 빼고 매대에 더합니다', '매대로 옮기기'],
    s2w: ['매대에서 빼고 창고에 더합니다', '창고로 되돌리기']
  };
  function staffDialog(o) {
    return new Promise(resolve => {
      if (!document.getElementById('staffGuardCss')) {
        const st = document.createElement('style');
        st.id = 'staffGuardCss';
        st.textContent = '#staffGuard{position:fixed;inset:0;z-index:10000;background:rgba(10,12,16,.52);display:flex;align-items:center;justify-content:center;padding:.6rem;box-sizing:border-box;--sg-bg:#fff;--sg-sub:#f5f5f6;--sg-ink:#171719;--sg-line:#d8d8dd;--sg-muted:#5c5c65}' +
          ':root[data-theme=dark] #staffGuard{--sg-bg:#1c1c20;--sg-sub:#28282e;--sg-ink:#f4f4f5;--sg-line:#4a4a53;--sg-muted:#c0c0c8}' +
          '#staffGuard .sgp{background:var(--sg-bg);color:var(--sg-ink);width:100%;max-width:44rem;max-height:94dvh;display:flex;flex-direction:column;border-radius:14px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.25)}' +
          '#staffGuard h2{font-size:1.15rem;margin:0;padding:1rem;border-bottom:1px solid var(--sg-line)}' +
          '#staffGuard .sgb{padding:1rem;overflow:auto;font-size:.9rem;line-height:1.5;word-break:keep-all;overflow-wrap:anywhere}' +
          '#staffGuard .sgn{padding:.8rem 1rem;margin:0 0 .75rem;border-radius:9px;background:var(--sg-sub);border:1px solid var(--sg-line)}' +
          '#staffGuard .sgn ul{margin:.3rem 0 0;padding-left:1.2rem}#staffGuard p{margin:.35rem 0}' +
          '#staffGuard label{display:flex;flex-direction:column;gap:.4rem;margin:.75rem 0;font-weight:600}' +
          '#staffGuard select{width:100%;min-height:2.8rem;border:1px solid var(--sg-line);border-radius:8px;padding:.4rem;background:var(--sg-bg);color:var(--sg-ink);font:inherit}' +
          '#staffGuard .sgr{display:grid;grid-template-columns:minmax(0,1fr) 3.8em 3.8em;gap:.5rem;align-items:center;padding:.65rem .25rem;border-bottom:1px solid var(--sg-line)}' +
          '#staffGuard .sgr b{text-align:center;font-variant-numeric:tabular-nums}#staffGuard .sgh{background:var(--sg-sub);font-weight:700}#staffGuard .sgh span:not(:first-child){text-align:center}' +
          '#staffGuard small{display:block;color:var(--sg-muted);font-size:.78rem}' +
          '#staffGuard .check{flex-direction:row;align-items:center;gap:.6rem;min-height:2.8rem}#staffGuard .check input{width:1.2rem;height:1.2rem;flex:none}' +
          '#staffGuard .sgf{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.6rem;padding:.8rem 1rem;border-top:1px solid var(--sg-line)}' +
          '#staffGuard .sgf.one{grid-template-columns:1fr}#staffGuard button{width:100%;min-height:3rem;height:auto;border:1px solid #3571a5;border-radius:8px;background:var(--sg-bg);color:var(--sg-ink);font:inherit;font-weight:700;padding:.5rem;white-space:normal;display:flex;align-items:center;justify-content:center;text-align:center;cursor:pointer}' +
          '#staffGuard button.go{background:#19776a;border-color:#19776a;color:#fff}#staffGuard button:disabled{opacity:.45;cursor:not-allowed}';
        document.head.appendChild(st);
      }
      const root = document.createElement('div');
      root.id = 'staffGuard';
      root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
      const prev = document.activeElement;
      document.body.appendChild(root);
      let dupOk = false, colOk = !o.ambiguous;
      const close = v => {
        root.remove(); document.removeEventListener('keydown', key, true);
        if (prev && prev.isConnected) try { prev.focus({ preventScroll: true }); } catch (e) {}
        resolve(v);
      };
      const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); } };
      document.addEventListener('keydown', key, true);
      function draw() {
        const d = o.compute ? o.compute() : o;
        const rows = d.rows || [];
        root.innerHTML = '<div class="sgp"><h2>' + esc(d.title || '재고 변경 확인') + '</h2><div class="sgb">' +
          (d.file ? '<p>' + esc(d.file) + '</p>' : '') +
          '<div class="sgn"><b>' + esc(d.block ? '반영하지 않았습니다' : d.effect || '') + '</b>' + (d.block ? '<p>' + esc(d.block) + '</p>' : d.desc ? '<p>' + esc(d.desc) + '</p>' : '') + '</div>' +
          (d.columns ? '<label>수량으로 읽은 열<select data-staffcol>' + d.columns.map(c => '<option value="' + c.i + '"' + (c.i === d.col ? ' selected' : '') + '>' + esc(c.label) + '</option>').join('') + '</select></label>' : '') +
          (o.ambiguous && !d.block ? '<label class="check"><input type="checkbox" data-staffcheck="col"' + (colOk ? ' checked' : '') + '><span>선택한 수량 열이 맞습니다.</span></label>' : '') +
          (d.duplicate && !d.block ? '<div class="sgn" id="staffDuplicate"><b>이미 반영한 파일입니다</b><p>같은 파일을 다시 반영하면 재고가 한 번 더 바뀔 수 있습니다.</p><label class="check"><input type="checkbox" data-staffcheck="dup"' + (dupOk ? ' checked' : '') + '><span>중복을 확인했습니다. 한 번 더 반영합니다.</span></label></div>' : '') +
          (o.finalChoice && !d.block ? '<label class="check"><input type="checkbox" style="margin-top:.4rem;flex-shrink:0" id="staffFinalCount" data-stafffinal' + (o.finalChoice.checked ? ' checked' : '') + '><span style="word-break:keep-all">팝업 종료 실사로 확정<small style="display:block">평소 실사는 체크하지 않아도 됩니다.</small></span></label>' : '') +
          ((d.warns || []).length ? '<div class="sgn"><b>확인이 필요한 내용</b><ul>' + d.warns.map(w => '<li>' + esc(w) + '</li>').join('') + '</ul></div>' : '') +
          (rows.length ? '<div class="sgr sgh"><span>상품</span><span>현재</span><span>반영 후</span></div>' + rows.slice(0, 200).map(r => '<div class="sgr"><span>' + esc(r.name) + (r.sub ? '<small>' + esc(r.sub) + '</small>' : '') + '</span><b>' + esc(r.before) + '</b><b>' + esc(r.after) + '</b></div>').join('') : '') +
          (rows.length > 200 ? '<p>앞의 200줄만 표시합니다. 전체 ' + rows.length + '줄이 반영됩니다.</p>' : '') +
          '</div><div class="sgf' + (d.block ? ' one' : '') + '"><button type="button" data-staffcancel>' + (d.block ? '돌아가기' : '취소') + '</button>' +
          (d.block ? '' : '<button type="button" class="go" data-staffok' + ((d.duplicate && !dupOk) || !colOk ? ' disabled' : '') + '>' + esc(d.ok || '확인 후 반영') + '</button>') + '</div>';
        fitDialogButtons();
      }
      function fitDialogButtons() {
        root.querySelectorAll('.sgf button').forEach(btn => {
          const text = btn.textContent || '';
          const cs = getComputedStyle(btn);
          const avail = btn.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          const base = parseFloat(cs.fontSize);
          const cv = document.createElement('canvas').getContext('2d');
          const width = size => {
            cv.font = cs.fontWeight + ' ' + size + 'px ' + cs.fontFamily;
            return cv.measureText(text).width;
          };
          if (avail <= 0 || width(base) <= avail) return;
          let size = base;
          while (size > base * 0.85 && width(size) > avail) size -= 0.5;
          if (width(size) <= avail) {
            btn.style.fontSize = (size / parseFloat(getComputedStyle(document.documentElement).fontSize)) + 'rem';
            return;
          }
          const at = text.indexOf(' · ');
          if (at >= 0) {
            // 문구는 그대로 두고 작업 종류와 동작을 두 줄로 나눈다.
            btn.setAttribute('aria-label', text);
            btn.innerHTML = '<span><span style="display:block">' + esc(text.slice(0, at)) + '</span><span style="display:block">' + esc(text.slice(at + 3)) + '</span></span>';
            btn.style.lineHeight = '1.25';
          } else {
            btn.style.wordBreak = 'keep-all';
          }
        });
      }
      root.addEventListener('click', e => {
        e.stopPropagation();
        if (e.target.closest('[data-staffcancel]')) close(false);
        else if (e.target.closest('[data-staffok]') && !e.target.closest('[data-staffok]').disabled) close(true);
      });
      root.addEventListener('change', e => {
        if (e.target.matches('[data-stafffinal]') && o.finalChoice) { o.finalChoice.checked = e.target.checked; return; }
        if (e.target.matches('[data-staffcol]') && o.onColumn) { o.onColumn(Number(e.target.value)); dupOk = false; colOk = !o.ambiguous; draw(); }
        if (e.target.matches('[data-staffcheck]')) {
          if (e.target.dataset.staffcheck === 'dup') dupOk = e.target.checked; else colOk = e.target.checked;
          const d = o.compute ? o.compute() : o;
          const ok = root.querySelector('[data-staffok]');
          if (ok) ok.disabled = !!d.block || !!(d.duplicate && !dupOk) || !colOk;
        }
      });
      draw();
      const first = root.querySelector('[data-staffcancel]'); if (first) first.focus({ preventScroll: true });
    });
  }
  function staffSig(items) {
    const text = JSON.stringify((items || []).map(x => [String(x.bc || x.name || ''), Number(x.qty) || 0, !!x.blank]));
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function staffSkipped(item, mode) {
    return !!item.blank || !!item.bad || (mode !== 'onhand' && Number(item.qty) <= 0);
  }
  function staffData(up, parsed, recheck) {
    const mode = up.mode, items = parsed.items || [];
    const valid = items.filter(x => !staffSkipped(x, mode));
    const blank = items.filter(x => x.blank || x.bad).length;
    const neg = items.filter(x => !x.blank && !x.bad && Number(x.qty) < 0).length;
    const zero = items.filter(x => !x.blank && !x.bad && Number(x.qty) === 0).length;
    const warns = (parsed.readWarns || []).slice();
    if (blank) warns.push('수량이 비었거나 숫자가 아닌 ' + blank + '줄은 반영하지 않습니다.');
    if (neg) warns.push('마이너스 수량 ' + neg + '줄: ' + (mode === 'onhand' ? '마이너스 수량으로 바꿉니다.' : '반영하지 않습니다.'));
    if (zero) warns.push('수량 0인 ' + zero + '줄: ' + (mode === 'onhand' ? '재고를 0개로 바꿉니다.' : '재고를 바꾸지 않습니다.'));
    const balances = new Map();
    let short = 0;
    const rows = items.map(x => {
      const m = findMatch(x), p = m.p;
      const k = p ? 'p:' + p.id : 'n:' + (x.bc || x.name);
      let b = balances.get(k);
      if (!b) { b = p ? { w: wh(p.id), s: shelf(p.id) } : { w: 0, s: 0 }; balances.set(k, b); }
      const before = { ...b }, q = Number(x.qty) || 0;
      if (!staffSkipped(x, mode)) {
        if (x.bins) { b.w = x.wh; b.s = x.shelf; }
        else if (mode === 'onhand') b.w = q - b.s;
        else if (mode === 'in') b.w += q;
        else if (mode === 'w2s') { b.w -= q; b.s += q; }
        else if (mode === 's2w') { b.w += q; b.s -= q; }
      }
      if (b.w < 0 || b.s < 0) short++;
      const moving = mode === 'w2s' || mode === 's2w';
      return { name: x.name || (p && p.name) || x.bc || '이름 없음',
        sub: [p ? '' : '새 상품', staffSkipped(x, mode) ? '반영 안 함' : (mode === 'onhand' ? '입력 ' : '수량 ') + q.toLocaleString('ko-KR') + '개', moving ? '매대 ' + before.s + ' → ' + b.s : ''].filter(Boolean).join(' · '),
        before: (moving ? before.w : before.w + before.s).toLocaleString('ko-KR'),
        after: (moving ? b.w : b.w + b.s).toLocaleString('ko-KR') };
    });
    if (short) warns.push('창고나 매대 수량이 마이너스가 되는 ' + short + '줄이 있습니다.');
    const total = valid.reduce((a, x) => a + Number(x.qty || 0), 0);
    let block = '';
    if (!items.length) block = '파일에서 상품을 찾지 못했습니다. 상품과 수량이 있는 파일을 올려 주세요.';
    else if (!valid.length || (mode !== 'onhand' && !(total > 0))) block = mode === 'in' ? '실입고 수량이 없습니다. 실입고 파일을 올리거나 수량을 적어 주세요' : '반영할 수량이 없습니다. 수량 열을 확인해 주세요.';
    else if (mode === 'onhand' && up.file !== '직접 입력' && valid.every(x => x.bins ? !Number(x.wh || 0) && !Number(x.shelf || 0) : !Number(x.qty || 0))) block = '실재고 수량이 모두 0이거나 비어 있어 재고를 바꾸지 않았습니다. 수량 열을 확인해 주세요.';
    else if (up.planOnly) block = '입고 예정 수량만 있는 파일입니다. 실제 들어온 수량이 적힌 열을 고르거나 실입고 파일을 올려 주세요.';
    const map = parsed.headerMap || {};
    const q = qtyIndex(map, mode);
    let columns = null;
    if (up.grid && up.file !== '직접 입력') {
      const h = findHeader(up.grid);
      const width = up.grid.slice(0, 80).reduce((n, r) => Math.max(n, (r || []).length), 0);
      columns = [{ i: -1, label: '수량 열을 골라 주세요' }];
      for (let c = 0; c < width; c++) {
        const label = String((parsed.labels || [])[c] || '');
        if (c === map.bc || c === map.name) continue;
        if (/전화|주소|담당|개인정보/.test(label)) continue;
        const vals = up.grid.slice(h ? h.i + 1 : 0, (h ? h.i + 1 : 0) + 80).map(r => cell(r, c)).filter(Boolean);
        if (c === q || (vals.length && vals.filter(v => /^-?[\d,]+(\.\d+)?개?$/.test(v)).length / vals.length >= .5 && !/바코드|판매가|가격/.test(label)))
          columns.push({ i: c, label: (c + 1) + '번째 열' + (label ? ' · ' + label : '') });
      }
    }
    const sig = staffSig(items);
    const isFile = !['직접 입력', '바코드 입고'].includes(up.file);
    const duplicate = isFile && !recheck && uploads.some(u => u.status !== 'undone' && u.mode === mode && (u.file === up.file || (u.sig && u.sig === sig)));
    up.sig = sig;
    const moving = mode === 'w2s' || mode === 's2w';
    const text = staffModeText[mode] || ['재고를 바꿉니다', '확인 후 반영'];
    return { title: recheck ? '다시 읽기 확인' : '재고 변경 확인', file: up.file, block, effect: text[0], ok: text[1],
      desc: '전체 ' + items.length + '줄 · 반영 ' + valid.length + '줄 · ' + (mode === 'onhand' ? '입력 수량 ' : '합계 ') + total.toLocaleString('ko-KR') + '개' + (moving ? ' · 아래 현재/반영 후는 창고 수량입니다.' : ''),
      rows, warns, duplicate, columns, col: q };
  }
  async function staffPreview(up, initial, recheck) {
    if (staffPreviewOpen) return null;
    staffPreviewOpen = true;
    let parsed = initial, pick = null;
    const h = up.grid ? findHeader(up.grid) : null;
    const markPlan = () => {
      const q = qtyIndex(parsed.headerMap || {}, up.mode);
      const label = h && q >= 0 ? normHead(h.labels[q]) : '';
      up.planOnly = up.mode === 'in' && /예정/.test(label) && !up.selectedActual;
    };
    markPlan();
    try {
      const relevant = up.mode === 'onhand' ? (initial.items || []).map(x => findMatch(x).p).filter(Boolean).map(p => staffLossScope(p)).filter(x => x.kind === 'collab') : [];
      const finalChoice = relevant.length ? { checked: up.finalCount != null ? !!up.finalCount : relevant.every(x => x.doc && x.doc.end && today() >= x.doc.end) } : null;
      const ok = await staffDialog({
        finalChoice,
        ambiguous: (parsed.readWarns || []).some(w => /열 이름이 달라|머리글이 없어/.test(w)),
        compute: () => staffData(up, parsed, recheck),
        onColumn: c => {
          pick = Object.assign({}, up.id && state.cols && state.cols[up.id] || {}, { qty: c });
          if (c < 0) { parsed = { ...initial, items: (initial.items || []).map(x => ({ ...x, qty: 0, blank: true })), readWarns: [] }; parsed.headerMap = Object.assign({}, initial.headerMap, { qty: null, in: null, on: null, pull: null, back: null }); }
          else parsed = parseTable(up.grid, up.mode, pick);
          up.selectedActual = c >= 0;
          markPlan();
        }
      });
      if (ok && finalChoice) up.finalCount = !!finalChoice.checked;
      return ok ? parsed : null;
    } finally { staffPreviewOpen = false; }
  }

  async function handleFile(file, mode) {
    if (!file) return;
    const up = {
      id: nid(), file: file.name, at: new Date().toISOString(), by: who(), mode,
      status: 'saved', rows: [], grid: null, labels: [], sheet: '', readWarns: [], note: ''
    };
    try {
      const book = await SMGXlsx.read(file);
      const sh = pickSheet(book.sheets, mode);
      up.sheet = sh.name || '';
      up.grid = sh.rows || [];
      const parsed = parseTable(up.grid, mode, null);
      const chosen = await staffPreview(up, parsed, false);
      if (!chosen) return;
      up.labels = chosen.labels || [];
      up.readWarns = chosen.readWarns || [];
      const applied = applyItems(up, chosen.items);
      if (mode === 'onhand') state.editLoss = '';
      uploads.unshift(up);
      let count = null;
      if (mode === 'onhand' && state.live) {
        reindex();
        const rows = snapshotStaffCount(up.rows);
        count = makeStaffCount(rows, '실재고 입력', up.finalCount, null, true);
        if (count) up.sharedCount = staffCountMeta(count, rows, up.finalCount);
      }
      const saved = await finish(applied.moves, applied.saves, [], count);
      if (saved === false) {
        up.status = 'failed';
        delete up.sharedCount;
        persist();
        render();
      }
      toast(saved === false ? '저장하지 못했어요. 다시 확인해 주세요.' : '저장했어요.');
    } catch (e) {
      up.note = (e && e.message) || '파일을 열지 못했어요. xlsx 또는 csv로 올려 주세요.';
      uploads.unshift(up);
      persist();
      render();
      toast(up.note);
    }
  }
  async function manualIn() {
    const bc = $('#manBc').value.trim();
    const name = $('#manName').value.trim();
    const qtyRaw = $('#manQty').value.trim();
    const memo = $('#manMemo').value.trim();
    if (!bc && !name && !qtyRaw && !memo) { toast('바코드나 상품 이름을 적어 주세요'); return; }
    const grid = [['바코드', '상품명', '실입고 수량', '비고'], [bc, name, qtyRaw, memo]];
    const up = { id: nid(), file: '직접 입력', at: new Date().toISOString(), by: who(), mode: 'in', status: 'saved', rows: [], grid, labels: grid[0], sheet: '직접', readWarns: [], note: '' };
    const parsed = parseTable(grid, 'in', null);
    const chosen = await staffPreview(up, parsed, false);
    if (!chosen) return;
    up.readWarns = chosen.readWarns || [];
    const applied = applyItems(up, chosen.items);
    uploads.unshift(up);
    if ($('#manBc')) $('#manBc').value = '';
    if ($('#manName')) $('#manName').value = '';
    if ($('#manQty')) $('#manQty').value = '';
    if ($('#manMemo')) $('#manMemo').value = '';
    finish(applied.moves, applied.saves, []);
    toast('창고에 올렸어요.');
  }
  async function doMove() {
    const p = state.sel && byId[state.sel];
    if (!p) { toast('상품을 먼저 골라 주세요'); return; }
    const q = parseInt(state.qty, 10) || 0;
    const dir = state.dir;
    const w0 = wh(p.id), s0 = shelf(p.id);
    const available = dir === 'w2s' ? w0 : s0;
    if (staffPreviewOpen) return;
    staffPreviewOpen = true;
    let accepted = false;
    try {
      accepted = await staffDialog({
        title: '매대 이동 확인',
        block: q <= 0 ? '옮길 수량을 1개 이상 적어 주세요.' : '',
        effect: dir === 'w2s' ? '창고에서 ' + q + '개를 빼고 매대에 ' + q + '개를 더합니다.' : '매대에서 ' + q + '개를 빼고 창고에 ' + q + '개를 더합니다.',
        ok: dir === 'w2s' ? '매대로 옮기기' : '창고로 되돌리기',
        warns: q > available ? ['옮길 곳에 ' + available + '개만 있습니다. 그대로 옮기면 마이너스가 됩니다.'] : [],
        rows: [
          { name: p.name, sub: '창고', before: w0, after: dir === 'w2s' ? w0 - q : w0 + q },
          { name: p.name, sub: '매대', before: s0, after: dir === 'w2s' ? s0 + q : s0 - q }
        ]
      });
    } finally { staffPreviewOpen = false; }
    if (!accepted) return;
    const dWh = dir === 'w2s' ? -q : q;
    const dCab = dir === 'w2s' ? q : -q;
    const from = dir === 'w2s' ? wh(p.id) : shelf(p.id);
    addBins(p.id, dWh, dCab);
    moveLog.unshift({ id: nid(), pid: p.id, dir: dir, q, dWh, dCab, at: new Date().toISOString(), name: p.name, by: who() });
    const mv = moveFromDelta(p.id, dWh, dCab, '직접 옮기기', dir);
    const fromName = dir === 'w2s' ? '창고' : '매대';
    const toName = dir === 'w2s' ? '매대' : '창고';
    finish(mv ? [mv] : [], [], []);
    toast(q > from ? (p.name + '을 옮겼어요. ' + fromName + ' 수량을 다시 확인해 주세요.') : (p.name + ' ' + fromName + ' → ' + toName + ' ' + q + '개 옮겼어요'));
  }
  async function undoLog(id) {
    const i = moveLog.findIndex(x => x.id === id);
    if (i < 0) return;
    const l = moveLog[i];
    const ok = await staffDialog({ title: '변경 되돌리기', effect: '이 작업으로 바뀐 수량만 되돌립니다', ok: '변경 되돌리기',
      rows: [{ name: l.name || '상품', sub: '창고', before: wh(l.pid), after: wh(l.pid) - l.dWh }, { name: l.name || '상품', sub: '매대', before: shelf(l.pid), after: shelf(l.pid) - l.dCab }] });
    if (!ok || !moveLog.includes(l)) return;
    return undoLogApply(id);
  }
  function undoLogApply(id) {
    const i = moveLog.findIndex(x => x.id === id);
    if (i < 0) return;
    const l = moveLog[i];
    addBins(l.pid, -l.dWh, -l.dCab);
    const saves = [];
    const dels = [];
    if (l.dir === 'del') {
      deleted = deleted.filter(x => x !== l.pid);
      if (l.snap && !base.some(p => p.id === l.pid) && !extra.some(p => p.id === l.pid)) extra.push(l.snap);
      if (l.snap) saves.push(l.snap);
    }
    moveLog.splice(i, 1);
    const mv = moveFromDelta(l.pid, -l.dWh, -l.dCab, '되돌리기', l.dir);
    const count = state.live && l.sharedCount ? makeStaffCount([], '실재고 입력', false, l.sharedCount, false) : null;
    finish(mv ? [mv] : [], saves, dels, count);
    toast('되돌렸어요');
  }
  function openEditor(pid) {
    const p = byId[pid];
    if (!p) return;
    closeSheet();
    const b = bins(pid);
    const opts = (p.options || []).map((o, i) => `<label class="optrow"><span class="badge b-gray">옵션</span><input data-opt="${i}" value="${esc(o.name || '')}" aria-label="옵션 이름 ${i + 1}"></label>`).join('');
    const bg = document.createElement('div');
    bg.className = 'sheetbg';
    bg.innerHTML = `<div class="sheet" role="dialog" aria-label="상품 고치기"><h2>상품 고치기</h2><p class="hint">${esc(p.ip || '수원')} · 비어 있어도 저장되고, 수량 경고는 막지 않아요.</p>
      <div class="formgrid">
        <label class="field full">상품 이름<input id="eName" value="${esc(p.name)}" aria-label="상품 이름"></label>
        <label class="field">바코드<input id="eBc" class="num" value="${esc(p.barcode || '')}" aria-label="바코드"></label>
        <label class="field">옵션 이름 묶음<input id="eOpt" value="${esc(p.opt || '')}" aria-label="옵션 이름"></label>
        <label class="field">창고 수량<input id="eWh" class="num" inputmode="numeric" value="${b.wh}" aria-label="창고 수량"></label>
        <label class="field">매대 수량<input id="eSh" class="num" inputmode="numeric" value="${b.shelf}" aria-label="매대 수량"></label>
      </div>
      <div id="eOpts">${opts}</div>
      <div id="eWarn"></div>
      <div class="pair" style="margin-top:.8rem"><button type="button" class="btn pri" data-save="${esc(pid)}">저장하기</button><button type="button" class="btn warn" data-del="${esc(pid)}">지우기</button><button type="button" class="btn" data-close="1">닫기</button></div>
    </div>`;
    bg.addEventListener('click', e => { if (e.target === bg) closeSheet(); });
    document.body.appendChild(bg);
    const warn = () => {
      const w = parseInt($('#eWh').value, 10);
      const s = parseInt($('#eSh').value, 10);
      const bits = [];
      if (isNaN(w) || isNaN(s) || $('#eWh').value.trim() === '' || $('#eSh').value.trim() === '') bits.push('수량이 비어 있으면 0으로 저장해요.');
      if (w < 0 || s < 0) bits.push('마이너스 수량도 그대로 저장해요.');
      $('#eWarn').innerHTML = bits.length ? `<div class="warnbox">${bits.map(esc).join('<br>')}</div>` : '';
    };
    $('#eWh').addEventListener('input', warn);
    $('#eSh').addEventListener('input', warn);
    warn();
  }
  function closeSheet() {
    const bg = document.querySelector('.sheetbg');
    if (bg) bg.remove();
  }
  function readEdit(pid) {
    const prev = byId[pid];
    if (!prev) return;
    const name = $('#eName').value.trim();
    const bc = $('#eBc').value.trim();
    const opt = $('#eOpt').value.trim();
    const options = [...document.querySelectorAll('#eOpts input')].map(i => ({ name: i.value.trim() }));
    if (opt && !options.length) options.push({ name: opt });
    const wRaw = $('#eWh').value.trim();
    const sRaw = $('#eSh').value.trim();
    const w = wRaw === '' || isNaN(parseInt(wRaw, 10)) ? wh(pid) : parseInt(wRaw, 10);
    const s = sRaw === '' || isNaN(parseInt(sRaw, 10)) ? shelf(pid) : parseInt(sRaw, 10);
    const notes = [];
    if (!name) notes.push('이름이 비어 있어 원래 이름을 유지했어요');
    if (wRaw === '' || sRaw === '') notes.push('빈 수량이나 숫자가 아닌 칸은 기존 재고를 유지해요');
    if (w < 0 || s < 0) notes.push('마이너스 수량도 저장합니다');
    if (w === 0 && s === 0 && (wh(pid) !== 0 || shelf(pid) !== 0)) {
      toast('창고와 매대를 모두 0개로 바꿀 수는 없습니다. 수량을 확인해 주세요.'); return;
    }
    if ((w !== wh(pid) || s !== shelf(pid)) && !state.editConfirmed) {
      const w0 = wh(pid), s0 = shelf(pid);
      staffDialog({ title: '실재고 수정 확인', effect: '실재고를 이 수량으로 바꿉니다', ok: '이 수량으로 바꾸기', warns: notes,
        rows: [{ name: name || prev.name, sub: '창고', before: w0, after: w }, { name: name || prev.name, sub: '매대', before: s0, after: s }] }).then(ok => {
          if (!ok) return;
          if (wh(pid) !== w0 || shelf(pid) !== s0) { toast('확인하는 동안 재고가 바뀌었습니다. 다시 확인해 주세요.'); return; }
          if (!$('#eName')) return;
          state.editConfirmed = true;
          try { readEdit(pid); } finally { state.editConfirmed = false; }
        });
      return;
    }
    overrides[pid] = Object.assign({}, overrides[pid] || {}, {
      name: name || prev.name,
      barcode: bc || prev.barcode,
      opt,
      options
    });
    const dWh = w - wh(pid), dCab = s - shelf(pid);
    addBins(pid, dWh, dCab);
    moveLog.unshift({ id: nid(), pid, dir: 'edit', q: 0, dWh, dCab, at: new Date().toISOString(), name: name || prev.name });
    reindex();
    const saved = byId[pid];
    const mv = moveFromDelta(pid, dWh, dCab, '직접 수정', 'edit');
    closeSheet();
    const lossText = mv ? staffLossText([{ pid, dWh, dCab }]) : '';
    state.editLoss = '';
    let count = null;
    if (state.live && (dWh !== 0 || dCab !== 0)) {
      const rows = snapshotStaffCount([{ pid, name: saved ? saved.name : prev.name, dWh, dCab }]);
      count = makeStaffCount(rows, '실재고 입력', false, null, true);
      if (count) moveLog[0].sharedCount = staffCountMeta(count, rows, false);
    }
    Promise.resolve(finish(mv ? [mv] : [], saved ? [saved] : [], [], count)).then(ok => {
      if (ok === false) { state.editLoss = ''; render(); return; }
      state.editLoss = lossText;
      render();
      toast((notes.length ? notes.join(' · ') : '저장했어요') + (lossText ? ' · ' + lossText : ''));
    });
  }
  async function removeProduct(pid) {
    const target = byId[pid];
    if (!target) return;
    const w0 = wh(pid), s0 = shelf(pid);
    const ok = await staffDialog({ title: '상품 삭제 확인', effect: '상품을 지우고 재고를 0개로 바꿉니다', ok: '상품 삭제',
      rows: [{ name: target.name, sub: '창고와 매대 합계', before: w0 + s0, after: 0 }] });
    if (!ok) return;
    removeProductApply(pid);
  }
  function removeProductApply(pid) {
    const p = byId[pid];
    if (!p) return;
    const w = wh(pid), s = shelf(pid);
    addBins(pid, -w, -s);
    deleted.push(pid);
    const snap = Object.assign({}, p, { options: (p.options || []).map(o => ({ name: o.name })) });
    moveLog.unshift({ id: nid(), pid, dir: 'del', q: 0, dWh: -w, dCab: -s, at: new Date().toISOString(), name: p.name, snap });
    const mv = moveFromDelta(pid, -w, -s, '상품 삭제', 'edit');
    closeSheet();
    finish(mv ? [mv] : [], [], [pid]);
    toast('지웠어요. 방금 옮긴 기록에서 되돌릴 수 있어요.');
  }
  function undoUpload(id) {
    const up = uploads.find(u => u.id === id);
    if (!up || up.status === 'undone') return;
    const moves = [];
    for (let i = up.rows.length - 1; i >= 0; i--) {
      const mv = undoRow(up.rows[i]);
      if (mv) moves.push(mv);
    }
    up.status = 'undone';
    reindex();
    finish(moves, [], up.rows.filter(r => r.created).map(r => r.pid), up.mode === 'onhand' ? changeStaffUploadCount(up, false, false) : null);
    toast('이 파일을 취소하고 수량을 되돌렸어요');
  }
  function redoUpload(id) {
    const up = uploads.find(u => u.id === id);
    if (!up) return;
    const moves = [], saves = [];
    if (up.status === 'failed') return;
    up.rows.forEach(r => {
      const mv = redoRow(r);
      if (mv) moves.push(mv);
      if (r.created && r.snap) saves.push(r.snap);
    });
    up.status = 'saved';
    reindex();
    finish(moves, saves, [], up.mode === 'onhand' ? changeStaffUploadCount(up, true, true) : null);
    toast('다시 적용했어요');
  }
  function undoWarns(id) {
    const up = uploads.find(u => u.id === id);
    if (!up) return;
    const moves = [], dels = [];
    for (let i = up.rows.length - 1; i >= 0; i--) {
      const r = up.rows[i];
      if (!r.warn || r.reverted) continue;
      const mv = undoRow(r);
      if (mv) moves.push(mv);
      if (r.created) dels.push(r.pid);
    }
    if (up.rows.length && up.rows.every(r => r.reverted)) up.status = 'undone';
    reindex();
    finish(moves, [], dels, up.mode === 'onhand' ? changeStaffUploadCount(up, false, false) : null);
    toast('문제 줄만 지웠어요');
  }
  async function staffUploadAction(fn, id, effect) {
    const up = uploads.find(u => u.id === id);
    if (!up) return;
    const redo = fn === 'redoUpload';
    const list = (up.rows || []).filter(r => !r.skipped && r.pid && (redo ? r.reverted : !r.reverted) && (fn !== 'undoWarns' || r.warn));
    const bal = new Map();
    const rows = list.map(r => {
      const before = bal.has(r.pid) ? bal.get(r.pid) : wh(r.pid) + shelf(r.pid);
      const after = before + (redo ? 1 : -1) * ((+r.dWh || 0) + (+r.dCab || 0));
      bal.set(r.pid, after);
      return { name: r.name, before, after, sub: (+r.dCab || 0) ? '매대 변화 ' + ((redo ? 1 : -1) * (+r.dCab || 0)) + '개' : '' };
    });
    const ok = await staffDialog({ title: redo ? '다시 반영하기' : '올린 파일 되돌리기', file: up.file, effect, ok: redo ? '다시 반영하기' : '되돌리기', rows,
      block: list.length ? '' : '되돌리거나 다시 반영할 줄이 없습니다.' });
    if (!ok) return;
    if (fn === 'undoUpload') undoUpload(id);
    else if (fn === 'redoUpload') redoUpload(id);
    else if (fn === 'undoWarns') undoWarns(id);
  }
  async function reread(id) {
    const up = uploads.find(u => u.id === id);
    if (!up || !up.grid) { toast('이 파일의 표가 없어요. 파일을 다시 올려 주세요'); return; }
    const preview = parseTable(up.grid, up.mode, state.cols[id] || null);
    up.selectedActual = !!(state.cols[id] && state.cols[id].qty != null);
    const chosen = await staffPreview(up, preview, true);
    if (!chosen) return;
    const moves = [], dels = [];
    for (let i = up.rows.length - 1; i >= 0; i--) {
      const mv = undoRow(up.rows[i]);
      if (mv) moves.push(mv);
      if (up.rows[i].created) dels.push(up.rows[i].pid);
    }
    reindex();
    const parsed = chosen;
    up.rows = [];
    up.readWarns = parsed.readWarns || [];
    up.status = 'saved';
    const applied = applyItems(up, parsed.items);
    let count = null;
    if (state.live && up.mode === 'onhand') {
      reindex();
      const rows = snapshotStaffCount(up.rows);
      count = makeStaffCount(rows, '실재고 입력', up.finalCount, up.sharedCount, true);
      if (count) up.sharedCount = staffCountMeta(count, rows, up.finalCount);
    }
    finish(moves.concat(applied.moves), applied.saves, dels, count);
    toast('고른 열로 다시 읽었어요');
  }

  function scheduleFit() {
    requestAnimationFrame(() => { fit(); requestAnimationFrame(fit); });
  }
  function fit() {
    const roots = [document.querySelector('.top'), document.querySelector('.view.on')].filter(Boolean);
    roots.forEach(root => {
      root.querySelectorAll('.fit').forEach(el => {
        if (!el.getClientRects().length || el.clientWidth < 8) return;
        el.style.fontSize = '';
        el.style.whiteSpace = '';
        let fs = parseFloat(getComputedStyle(el).fontSize);
        const min = 11;
        let n = 0;
        while (el.scrollWidth > el.clientWidth + 1 && fs - 0.5 >= min && n++ < 40) {
          fs -= 0.5;
          el.style.fontSize = fs + 'px';
        }
        if (el.scrollWidth > el.clientWidth + 1 && !el.classList.contains('num') && !el.closest('.n, .stat, .tab, .ipchip, .dirbtn')) el.style.whiteSpace = 'normal';
      });
    });
    const tabs=[...document.querySelectorAll('#tabs .tab')];
    if(tabs.length&&tabs.every(b=>b.getClientRects().length)){
      const parts={in:['입고 ','올리기'],move:['창고↔매대 ','옮기기'],stock:['재고 ','보기']};
      const three={in:['입고 ','올리기'],move:['창고↔','매대 ','옮기기'],stock:['재고 ','보기']};
      const labels=tabs.map(b=>b.querySelector('span'));
      labels.forEach(l=>{
        const b=l.closest('.tab'),p=parts[b.dataset.tab];
        if(p&&!l.querySelector('.tab-part')){
          l.textContent='';
          const one=document.createElement('span'),two=document.createElement('span');
          one.className=two.className='tab-part';
          one.textContent=p[0];two.textContent=p[1];
          l.append(one,two);
          l.style.width='100%';
        }
        l.style.fontSize='';
      });
      const ctx=fit.ctx||(fit.ctx=document.createElement('canvas').getContext('2d'));
      const cs=getComputedStyle(labels[0]);
      const base=parseFloat(cs.fontSize);
      const measure=(text,size,l)=>{const s=getComputedStyle(l);ctx.font=s.fontWeight+' '+size+'px '+s.fontFamily;return ctx.measureText(text.trim()).width;};
      const nav=document.getElementById('tabs');
      const narrow=matchMedia('(max-width:699px)').matches;
      const setParts=(map)=>{
        tabs.forEach((b,i)=>{
          const p=map[b.dataset.tab];if(!p)return;
          const l=labels[i];
          if([...l.children].map(x=>x.textContent).join('|')===p.join('|'))return;
          l.replaceChildren(...p.map(t=>{const x=document.createElement('span');x.className='tab-part';x.textContent=t;return x;}));
        });
      };
      nav.classList.remove('tabs-split','tabs-three');
      setParts(parts);
      const fits=()=>tabs.every((b,i)=>{
        const l=labels[i];
        const chunks=nav.classList.contains('tabs-split')||nav.classList.contains('tabs-three')
          ? [...l.querySelectorAll('.tab-part')].map(x=>x.textContent) : [l.textContent];
        return chunks.every(t=>measure(t,base,l)<=l.clientWidth-2);
      });
      if(narrow&&!fits()){
        nav.classList.add('tabs-split');
        if(!fits()){
          nav.classList.remove('tabs-split');
          nav.classList.add('tabs-three');
          setParts(three);
        }
      }
    }
    const scanButtons = [...document.querySelectorAll('#scanBar .btn')];
    if (scanButtons.length && scanButtons.every(b => b.getClientRects().length)) {
      const bar=document.getElementById('scanBar');
      bar.classList.remove('scan-stacked','scan-wrapped');
      scanButtons.forEach(b => { b.style.fontSize = ''; });
      const ctx = fit.ctx || (fit.ctx = document.createElement('canvas').getContext('2d'));
      const fits=()=>scanButtons.every(b=>{
        const cs=getComputedStyle(b);
        ctx.font=cs.fontWeight+' '+cs.fontSize+' '+cs.fontFamily;
        const avail=b.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);
        const parts=bar.classList.contains('scan-wrapped')
          ? [...b.querySelectorAll('.scan-part')].map(x=>x.textContent.trim()) : [b.textContent.trim()];
        return parts.every(t=>ctx.measureText(t).width<=avail-2);
      });
      // 글자를 줄이지 않고, 들어가지 않으면 두 줄 글자로, 그래도 좁으면 세로로 배치
      if(!fits()){
        bar.classList.add('scan-wrapped');
        if(!fits()){
          bar.classList.remove('scan-wrapped');
          bar.classList.add('scan-stacked');
        }
      }
    }
    const view = document.querySelector('.view.on');
    if (!view) return;
    view.querySelectorAll('table.tp').forEach(tbl => {
      const cells = [...tbl.querySelectorAll('th,td')];
      tbl.style.fontSize = '';
      cells.forEach(c => { c.style.whiteSpace = 'nowrap'; });
      let fs = parseFloat(getComputedStyle(tbl).fontSize);
      const min = 11;
      let n = 0;
      const over = () => cells.some(c => c.scrollWidth > c.clientWidth + 1);
      while (over() && fs - 0.5 >= min && n++ < 30) { fs -= 0.5; tbl.style.fontSize = fs + 'px'; }
      if (over()) cells.forEach(c => { if (c.tagName !== 'TH' && !c.classList.contains('num')) c.style.whiteSpace = 'normal'; });
    });
    view.querySelectorAll('.search input').forEach(inp => {
      inp.style.fontSize = '';
      const cs = getComputedStyle(inp);
      let fs = parseFloat(cs.fontSize);
      const min = 12;
      const ctx = fit.ctx || (fit.ctx = document.createElement('canvas').getContext('2d'));
      const avail = inp.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const need = () => { ctx.font = cs.fontWeight + ' ' + fs + 'px ' + cs.fontFamily; return ctx.measureText(inp.placeholder || '').width; };
      let n = 0;
      while (need() > avail - 8 && fs - 0.5 >= min && n++ < 30) { fs -= 0.5; inp.style.fontSize = fs + 'px'; }
    });
  }

  let pendingKind = 'in';
  function onClick(e) {
    if (e.target.closest('[data-edit]')) { openEditor(e.target.closest('[data-edit]').dataset.edit); return; }
    const t = e.target.closest('button') || e.target.closest('[data-open]');
    if (!t) return;
    if (t.dataset.z != null) { setZoom(+t.dataset.z); return; }
    if (t.dataset.goodstab) { staffGoodsTab = t.dataset.goodstab; document.querySelectorAll('[data-goodstab]').forEach(b => { const on = b.dataset.goodstab === staffGoodsTab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); }); render(); return; }
    if (t.dataset.tab) { setTab(t.dataset.tab); return; }
    if (t.dataset.scope) {
      const ip = t.dataset.ip || '';
      if (t.dataset.scope === 'stock') state.sIp = ip;
      else state.mIp = ip;
      render();
      return;
    }
    if (t.dataset.open) { state.sel = t.dataset.open; state.qty = '1'; setTab('move'); return; }
    if (t.dataset.pick) { state.sel = t.dataset.pick; state.qty = '1'; render(); return; }
    if (t.dataset.edit) { openEditor(t.dataset.edit); return; }
    if (t.dataset.dir) { state.dir = t.dataset.dir; const zone = $('#moveZone'); if (zone) zone.dataset.kind = state.dir; render(); return; }
    if (t.dataset.pm) { state.qty = String(Math.max(0, (parseInt(state.qty, 10) || 0) + (+t.dataset.pm))); render(); return; }
    if (t.dataset.add) { state.qty = String((parseInt(state.qty, 10) || 0) + (+t.dataset.add)); render(); return; }
    if (t.dataset.all) {
      const p = state.sel && byId[state.sel];
      state.qty = String(Math.max(0, p ? (state.dir === 'w2s' ? wh(p.id) : shelf(p.id)) : 0));
      render();
      return;
    }
    if (t.dataset.move) { doMove(); return; }
    if (t.dataset.unsel) { state.sel = null; render(); return; }
    if (t.dataset.undo) { undoLog(t.dataset.undo); return; }
    if (t.dataset.save) { readEdit(t.dataset.save); return; }
    if (t.dataset.del) { removeProduct(t.dataset.del); return; }
    if (t.dataset.close) { closeSheet(); return; }
    if (t.dataset.uundo) { staffUploadAction('undoUpload', t.dataset.uundo, '이 파일로 바뀐 수량을 되돌립니다'); return; }
    if (t.dataset.uredo) { staffUploadAction('redoUpload', t.dataset.uredo, '되돌린 수량을 다시 반영합니다'); return; }
    if (t.dataset.uwarn) { staffUploadAction('undoWarns', t.dataset.uwarn, '문제가 있는 줄의 재고 변화를 되돌립니다'); return; }
    if (t.dataset.upick) { state.pick = state.pick === t.dataset.upick ? null : t.dataset.upick; render(); return; }
    if (t.dataset.ccol) {
      const bits = t.dataset.ccol.split('|');
      state.cols[bits[0]] = Object.assign({}, state.cols[bits[0]] || {}, { [bits[1]]: +bits[2] });
      render();
      return;
    }
    if (t.dataset.reread) { reread(t.dataset.reread); return; }
    const files = { upBtn: 'in', upW2s: 'w2s', upS2w: 's2w', upOn: 'onhand' };
    if (files[t.id]) {
      pendingKind = files[t.id];
      const zone = $('#moveZone');
      if (zone && (pendingKind === 'w2s' || pendingKind === 's2w')) zone.dataset.kind = pendingKind;
      $('#filePick').click();
      return;
    }
    const samples = { inSample: 'in', pullSample: 'w2s', backSample: 's2w', onhandSample: 'onhand' };
    if (samples[t.id]) { downloadSample(samples[t.id]); return; }
    if (t.id === 'manGo') manualIn();
    if (t.id === 'inManualGo') { const m = document.getElementById('manBc'); if (m) { m.scrollIntoView({ block: 'center', behavior: 'smooth' }); m.focus({ preventScroll: true }); } return; }
    if (t.id === 'scanOpen') { openStaffScan(); return; }
    if (t.id === 'scanManBtn') { state.manOpen = !state.manOpen; render(); const inp = $('#staffManBc'); if (inp) inp.focus(); return; }
    if (t.id === 'staffManGo') { handleScan(($('#staffManBc') && $('#staffManBc').value) || '', 'manual'); return; }
    if (t.dataset.sq) { state.scanQty = String(Math.max(0, (parseInt(state.scanQty, 10) || 0) + (+t.dataset.sq))); render(); return; }
    if (t.dataset.smove) { staffMove(t.dataset.smove); return; }
    if (t.id === 'inScanGo') { applyInScan(); return; }
    if (t.id === 'inScanClear') { state.inScan = []; persist(); render(); return; }
    if (t.dataset.inminus != null) {
      const row = state.inScan[+t.dataset.inminus];
      if (row) { row.qty = Math.max(0, row.qty - 1); if (!row.qty) state.inScan.splice(+t.dataset.inminus, 1); persist(); render(); }
      return;
    }
  }

  function showApp() {
    $('#login').hidden = true;
    $('#app').hidden = false;
  }
  function showLogin(msg) {
    $('#login').hidden = false;
    $('#app').hidden = true;
    if (msg) $('#loginMsg').textContent = msg;
  }

  async function startLive() {
    if (practiceLocked()) {
      toast('연습 화면에서는 실제 매장 재고에 연결하지 않아요.');
      showApp();
      return;
    }
    $('#loginMsg').textContent = '구글 계정을 확인하고 있어요…';
    try {
      await loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
      await loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js');
      await loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js');
      await loadScript('config.js');
      if (!firebase.apps.length) firebase.initializeApp(window.SMG_CONFIG);
      const auth = firebase.auth();
      const db = firebase.firestore();
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await auth.signInWithPopup(provider);
      const u = auth.currentUser;
      if (!u) throw new Error('로그인하지 못했어요.');
      const userSnap = await db.collection('users').doc(u.uid).get();
      if (!userSnap.exists || (userSnap.data() || {}).status !== 'active') {
        await auth.signOut();
        showLogin('등록된 계정이 아니에요. 계정을 새로 만들지 않았어요. 관리자에게 요청해 주세요.');
        return;
      }
      const me = Object.assign({ uid: u.uid, email: u.email }, userSnap.data());
      if (me.position === '매니저' || me.position === '사원') {
        const st = await db.collection('staff').doc(u.email).get();
        if (!st.exists || (st.data() || {}).status !== 'active') {
          await auth.signOut();
          showLogin('수원 매장 직원 명단에 없는 계정이에요. 명단은 바꾸지 않았어요.');
          return;
        }
      }
      const stores = (me.perms && me.perms.stores) || [];
      if (!me.owner && stores.indexOf('suwon') < 0) {
        await auth.signOut();
        showLogin('수원 매장 재고를 볼 수 있는 계정이 아니에요.');
        return;
      }
      state.live = true;
      state.me = me;
      extra = []; deleted = []; overrides = {}; uploads = []; moveLog = [];
      whMap = {}; shelfMap = {};
      try {
        const hist = JSON.parse(localStorage.getItem('smg-staff-live-hist-' + u.uid) || 'null');
        if (hist) { uploads = hist.uploads || []; moveLog = hist.moveLog || []; scanLog = hist.scanLog || []; deleted = hist.deleted || []; overrides = hist.overrides || {}; }
      } catch (e) {}
      showApp();
      db.collection('products').onSnapshot(snap => {
        liveProducts = snap.docs.map(d => {
          const x = d.data() || {};
          const id = x.id || decodeURIComponent(String(d.id).replace(/%2E/gi, '.'));
          return {
            id, name: x.name || id, barcode: x.barcode || '', ip: x.ip || guessIp(x.name),
            img: x.img || '', opt: x.opt || '',
            options: Array.isArray(x.options) ? x.options.map(o => ({ name: (o && o.name) || '' })) : (x.opt ? [{ name: x.opt }] : []),
            memo: x.memo || '', price: x.price == null ? null : x.price, kind: x.kind || '', gift: !!x.gift,
            goods: x.goods || '',
            barcodeMeta: x.barcodeMeta || null
          };
        });
        render();
      }, () => toast('상품 목록을 가져오지 못했어요.'));
      db.collection('stores').doc('suwon').onSnapshot(d => {
        const x = d.exists ? d.data() : {};
        sharedCountBase = x.countBase || sharedCountBase || '';
        const q = x.q || {}, cab = x.cab || {};
        const ids = new Set(Object.keys(q).concat(Object.keys(cab)));
        whMap = {}; shelfMap = {};
        ids.forEach(pid => {
          const total = +q[pid] || 0;
          const s = +cab[pid] || 0;
          shelfMap[pid] = s;
          whMap[pid] = total - s;
        });
        render();
      }, () => toast('수원 재고를 가져오지 못했어요.'));
    } catch (e) {
      showLogin('로그인하지 못했어요. 연습 화면에서 먼저 살펴볼 수 있어요.');
    }
  }
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector('script[src="' + src + '"]')) { res(); return; }
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = () => rej(new Error('연결하지 못했어요'));
      document.head.appendChild(s);
    });
  }

  function bind() {
    document.body.addEventListener('click', onClick);
    $('#sQ').addEventListener('input', () => render());
    $('#mQ').addEventListener('input', () => render());
    $('#sClear').addEventListener('click', () => { $('#sQ').value = ''; render(); });
    $('#mClear').addEventListener('click', () => { $('#mQ').value = ''; render(); });
    $('#filePick').addEventListener('change', () => {
      const f = $('#filePick').files && $('#filePick').files[0];
      $('#filePick').value = '';
      if (f) handleFile(f, pendingKind);
    });
    document.querySelectorAll('.xlzone').forEach(z => {
      z.addEventListener('dragover', e => { e.preventDefault(); z.classList.add('over'); });
      z.addEventListener('dragleave', () => z.classList.remove('over'));
      z.addEventListener('drop', e => {
        e.preventDefault();
        z.classList.remove('over');
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) handleFile(f, z.dataset.kind || 'in');
      });
    });
    window.SMGBarcodeOnGun = code => handleScan(code, 'gun');
    $('#loginBtn').addEventListener('click', startLive);
    $('#practiceBtn').addEventListener('click', () => { showApp(); render(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target && e.target.id === 'staffManBc') {
        e.preventDefault();
        handleScan(e.target.value, 'manual');
      }
      if (e.key === 'Escape') { closeSheet(); if (window.SMGBarcode) { SMGBarcode.close(); SMGBarcode.closeLink(); } }
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('row')) {
        e.preventDefault();
        state.sel = e.target.dataset.open;
        state.qty = '1';
        setTab('move');
      }
    });
    window.addEventListener('resize', scheduleFit);
  }

  async function boot() {
    try {
      const z = +localStorage.getItem(ZOOM_KEY);
      if (z >= 0 && z < ZOOMS.length) state.zoom = z;
    } catch (e) {}
    const hash = location.hash.replace('#', '');
    if (['in', 'move', 'stock'].indexOf(hash) >= 0) state.tab = hash;
    bind();
    paintZoom();
    if (flag('login') || !practiceLocked()) showLogin('');
    else showApp();
    try {
      const res = await fetch('data/popup-products.json');
      const data = await res.json();
      staffPopupDocs = data.popups || [];
      base = buildCatalog(data);
    } catch (e) {
      base = [];
    }
    indexCatalog();
    if (!state.live) restorePractice();
    reindex();
    render();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleFit);
    readyResolve();
  }

  window.SMGStaff = {
    ready,
    state,
    products: allProducts,
    bins,
    setTab,
    setZoom,
    parseTable,
    render,
    xlsx: window.SMGXlsx,
    practiceLocked,
    scanCode: handleScan,
    who,
    scanLog: () => scanLog.slice(),
    moveLog: () => moveLog.slice()
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
