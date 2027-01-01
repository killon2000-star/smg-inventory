/* SMG 재고관리 — Firebase 연결 (실제 앱에서만 불러옵니다) */
window.SMG_FIREBASE = function (S, X) {
  'use strict';
  const sigId = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return 'm' + h.toString(36) + '_' + s.length; };
  const fb = window.firebase;
  fb.initializeApp(window.SMG_CONFIG);
  const auth = fb.auth(), db = fb.firestore();
  // 한 번 받은 자료는 기기에 저장 → 새로고침 때 저장본을 먼저 보여주고 바뀐 것만 받아옴
  try { db.enablePersistence({ synchronizeTabs: true }).then(() => { RC.persist = 'on'; }, e => { RC.persist = 'OFF:' + ((e && e.code) || e); }); } catch (e) { RC.persist = 'OFF:throw'; }
  let rq = 0; const R = () => { if (rq) return; rq = requestAnimationFrame(() => { rq = 0; X.render(); }); };   // 자료가 한꺼번에 올 때 화면은 한 번만 다시 그림
  const inc = n => fb.firestore.FieldValue.increment(n);
  const ts = () => fb.firestore.FieldValue.serverTimestamp();
  const key = id => encodeURIComponent(String(id)).replace(/\./g, '%2E');   // 문서 이름에 쓸 수 없는 글자 바꾸기
  const unsub = [];

  /* ── 읽기 카운터 (진단용): 이 기기가 서버에서 받은 문서 수를 날짜별로 센다. 저장본(cache)에서 온 것은 세지 않는다. ──
     구글의 하루 한도는 '태평양 시간 자정'(한국 17:00)에 새로 시작하므로 그 기준 날짜로 모은다. 한도는 모든 기기·도구가 함께 쓴다. */
  const ptDay = () => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date()); } catch (e) { return new Date().toISOString().slice(0, 10); } };
  const RC = { day: ptDay(), total: 0, by: {}, listeners: 0, opens: 0, persist: 'pending', sinceOpen: 0, openAt: Date.now() };
  try { const o = JSON.parse(localStorage.getItem('smg-reads') || 'null'); if (o && o.day === RC.day) { RC.total = o.total || 0; RC.by = o.by || {}; RC.opens = o.opens || 0; } } catch (e) { }
  RC.opens++;
  let rcT = 0; const rcSave = () => { if (rcT) return; rcT = setTimeout(() => { rcT = 0; try { localStorage.setItem('smg-reads', JSON.stringify({ day: RC.day, total: RC.total, by: RC.by, opens: RC.opens })); } catch (e) { } }, 1500); };
  const rcAdd = (name, n) => { if (!n) return; if (ptDay() !== RC.day) { RC.day = ptDay(); RC.total = 0; RC.by = {}; RC.opens = 1; } RC.total += n; RC.sinceOpen += n; RC.by[name] = (RC.by[name] || 0) + n; rcSave(); };
  const ls = (name, ref) => ({ onSnapshot: (cb, err, opt) => { RC.listeners++; const u = ref.onSnapshot(opt || {}, s => { if (!(s.metadata && s.metadata.fromCache)) rcAdd(name, s.docChanges ? s.docChanges().filter(c => c.type !== 'removed').length : (s.exists ? 1 : 0)); cb(s); }, err); return () => { RC.listeners--; u(); }; } });
  const cg = (name, p) => p.then(r => { if (!(r.metadata && r.metadata.fromCache)) rcAdd(name + '(get)', r.docs ? r.size : 1); return r; });
  const stopAll = () => { loadedFor = null; while (unsub.length) { try { unsub.pop()(); } catch (e) { } } };
  let first = true;
  let loadedFor = null;   // loadAll 을 한 번만 (직원 계정은 확인 중에 같은 알림이 두 번 와서 구독이 두 벌 걸리던 것을 막음)
  const staffId = email => String(email || '').trim();
  const floorDoc = (s, email) => ({ name: s.name, email, company: 'SMG STORE_수원', position: s.position, places: ['SMG STORE_수원'], status: 'active', owner: false, limited: false, perms: { stores: ['suwon'], move: true, count: s.position === '매니저', sales: false, approve: false }, createdAt: ts(), approvedAt: ts() });
  const denied = err => { if (err && (err.code === 'permission-denied' || err.code === 'unauthenticated')) { if (X.lockOut) X.lockOut('서버에서 접근이 거부되었습니다. 재고를 볼 수 없습니다.'); } };

  function msg(html) { document.getElementById('app').innerHTML = `<div style="padding:16px"><div class="login"><div class="brand"><img src="logo-w.png" alt="SMG STORE"><b style="font-size:18px">SMG 재고관리</b></div>${html}</div></div>`; }

  async function signIn() {
    const p = new fb.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
    try { await auth.signInWithPopup(p); }
    catch (e) { if (/popup/i.test(e.code || '')) await auth.signInWithRedirect(p); else alert('로그인하지 못했습니다: ' + (e.message || e)); }
  }
  function signOut() { stopAll(); return auth.signOut(); }

  /* 로그인 상태가 바뀔 때 */
  function watchAuth() {
    auth.onAuthStateChanged(async u => {
      stopAll();
      if (!u) { S.user = null; S.ui.authUser = null; S.ui.applied = false; X.render(); return; }
      const ref = db.collection('users').doc(u.uid);
      const owner = u.email === X.OWNER_EMAIL;
      const watchStaff = email => {
        if (!email || owner) return;
        unsub.push(ls('staff', db.collection('staff').doc(staffId(email))).onSnapshot(ss => {
          if (!ss.exists) return;
          const st = ss.data() || {};
          if (st.status === 'revoked') { if (X.lockOut) X.lockOut('접근이 해지되었습니다. 재고를 볼 수 없습니다.'); }
        }, denied));
      };
      // 내 계정 상태를 계속 지켜봄 → 퇴사·해지·정지되면 바로 로그아웃
      unsub.push(ref.onSnapshot(async snap => {
        if (!snap.exists && snap.metadata.fromCache) return;   // 저장본에 없으면 서버 답을 기다림
        if (!snap.exists && owner) { ref.set({ name: 'Anthony', email: u.email, company: '온인터내셔널', position: '대표', places: ['본사'], status: 'active', owner: true, perms: { stores: X.STORES.map(s => s.id), move: true, count: true, sales: true, approve: true }, createdAt: ts(), approvedAt: ts() }).catch(() => { }); return; }
        if (!snap.exists) {
          let staffSnap = null;
          try { staffSnap = await db.collection('staff').doc(staffId(u.email)).get(); } catch (e) { denied(e); return; }
          const s = staffSnap && staffSnap.exists ? staffSnap.data() : null;
          if (!s || s.status !== 'active' || String(s.email || '').toLowerCase() !== String(u.email || '').toLowerCase()) {
            S.user = null; S.ui.applied = false;
            S.ui.authUser = { uid: u.uid, email: u.email, blocked: s && s.status === 'revoked' ? 'revoked' : 'unlisted' };
            X.render(); return;
          }
          try { await ref.set(floorDoc(s, u.email)); } catch (e) { denied(e); S.user = null; S.ui.authUser = { uid: u.uid, email: u.email, blocked: 'unlisted' }; X.render(); return; }
          return;
        }
        const d = { uid: u.uid, ...snap.data() };
        if (d.status === 'pending') { S.user = null; S.ui.applied = true; X.render(); return; }
        if (d.status !== 'active') {
          const why = d.status === 'resigned' ? '퇴사 처리된 계정입니다.' : d.status === 'revoked' ? '접근이 해지되었습니다. 재고를 볼 수 없습니다.' : '일시 정지된 계정입니다. 관리자에게 문의해 주세요.';
          if (d.status === 'revoked' && X.lockOut) { X.lockOut(why); return; }
          stopAll(); await auth.signOut();
          msg(`<div class="card"><h2>🔺 사용할 수 없는 계정입니다</h2><p style="margin:0">${why}</p></div>`);
          return;
        }
        const floor = d.position === '매니저' || d.position === '사원';
        if (floor) {
          let staffSnap = null;
          try { staffSnap = await db.collection('staff').doc(staffId(d.email || u.email)).get(); } catch (e) { denied(e); return; }
          const s = staffSnap && staffSnap.exists ? staffSnap.data() : null;
          if (!s || s.status !== 'active') { if (X.lockOut) X.lockOut(s && s.status === 'revoked' ? '접근이 해지되었습니다. 재고를 볼 수 없습니다.' : '등록되지 않은 계정입니다.'); return; }
        }
        const wasNull = !S.user; S.user = d;
        if (wasNull && loadedFor !== u.uid) { loadedFor = u.uid; X.setUser(d); watchStaff(d.email || u.email); await loadAll(); }
        X.render();
      }, denied));
    });
  }


  /* 이동 기록(moves): 기록은 한 번 쓰면 고치지 않는(추가만 하는) 장부라서,
     이 기기에 저장된 옛 기록은 그대로 쓰고 '최근 것만' 서버에서 받는다.
     한 번에 1,500건씩만 받아서, 첫 화면을 먼저 띄운 뒤 오래된 기록은 뒤에서 이어 받는다.
     전체 목록을 실시간으로 통째로 구독하지 않는다(오래 쉬었다 켜면 전부 다시 과금되지 않게).
     이어 받기가 늦거나 실패해도 화면은 그대로 두고, 경고만 보여 준다. */
  const MV_PAGE = 1500, MV_OVERLAP_MS = 36 * 3600 * 1000;
  function watchMoves(st) {
    const base = db.collection('stores').doc(st).collection('moves');
    const mk = 'smg-mv:' + st;
    const all = new Map();
    const putMove = (id, data) => {
      const m = Object.assign({}, data || {});
      if (m.id == null) m.id = id;
      all.set(id, m);
    };
    const setMoves = () => {
      const seen = new Set();
      const docs = [];
      [...all.values()].sort((a, b) => ((a.at || '') > (b.at || '') ? 1 : (a.at || '') < (b.at || '') ? -1 : 0)).forEach(m => {
        if (m && m.id) { if (seen.has(m.id)) return; seen.add(m.id); }
        docs.push(m);
      });
      // 저장 직후 아직 목록에 안 들어온 기록은 남겨 두고, 같은 번호는 한 번만 둔다.
      const pending = (S.moves || []).filter(m => m && m.store === st && m.id && !seen.has(m.id));
      S.moves = S.moves.filter(m => m.store !== st).concat(docs, pending);
      R();
    };
    const maxAtOf = () => [...all.values()].reduce((a, m) => ((m.at || '') > a ? (m.at || '') : a), '');
    const readMark = () => { try { return JSON.parse(localStorage.getItem('smg-nodelta') ? 'null' : (localStorage.getItem(mk) || 'null')); } catch (e) { return null; } };
    const saveMark = extra => {
      try {
        const prev = readMark() || {};
        const complete = extra && extra.complete != null ? !!extra.complete : !!prev.complete;
        localStorage.setItem(mk, JSON.stringify({ t: (extra && extra.t) || prev.t || Date.now(), n: all.size, at: maxAtOf(), uid: S.user && S.user.uid, complete: complete }));
      } catch (e) { }
    };
    const warn = msg => {
      try {
        S.ui = S.ui || {};
        S.ui.mvWarn = msg;
        if (X.toast) X.toast(msg);
        else S.ui.toast = msg;
      } catch (e) { }
      R();
    };
    let cur = () => { }, dead = false;
    const attachDelta = () => {
      try { cur(); } catch (e) { }
      const top = maxAtOf();
      const since = top ? new Date((Date.parse(top) || Date.now()) - MV_OVERLAP_MS).toISOString() : '1970-01-01T00:00:00.000Z';
      cur = ls('moves+:' + st, base.where('at', '>', since).orderBy('at')).onSnapshot(r => {
        let ch = 0;
        r.docChanges().forEach(c => { ch++; if (c.type === 'removed') all.delete(c.doc.id); else putMove(c.doc.id, c.doc.data()); });
        if (ch) setMoves();
        if (!r.metadata.hasPendingWrites) {
          const prev = readMark() || {};
          saveMark({ complete: !!prev.complete, t: prev.t || Date.now() });
        }
      }, () => { warn('입출고 최근 기록을 새로 받지 못했습니다. 이미 받은 기록은 그대로입니다.'); });
    };

    async function pageGet(source, cursor) {
      let q = base.orderBy('at', 'desc').limit(MV_PAGE);
      if (cursor) q = q.startAfter(cursor);
      const req = source ? q.get({ source: source }) : q.get();
      const snap = source === 'cache' ? await req : await cg('moves:' + st, req);
      return snap;
    }

    async function loadFromCache() {
      let cursor = null, first = true, last = null;
      for (;;) {
        if (dead) return last;
        let snap;
        try { snap = await pageGet('cache', cursor); }
        catch (e) { break; }
        if (!snap || snap.empty) break;
        snap.docs.forEach(d => putMove(d.id, d.data()));
        last = snap.docs[snap.docs.length - 1];
        cursor = last;
        if (first) { setMoves(); first = false; }
        if (snap.size < MV_PAGE) break;
        await new Promise(r => setTimeout(r, 0));
      }
      if (all.size) setMoves();
      return last;
    }

    async function firstServerPage() {
      const snap = await pageGet(null, null);
      if (!snap || snap.empty) return null;
      snap.docs.forEach(d => putMove(d.id, d.data()));
      setMoves();
      return snap.docs[snap.docs.length - 1];
    }

    async function backfill(cursor) {
      for (;;) {
        if (dead) return;
        const snap = await pageGet(null, cursor);
        if (!snap || snap.empty) return;
        snap.docs.forEach(d => putMove(d.id, d.data()));
        cursor = snap.docs[snap.docs.length - 1];
        setMoves();
        if (snap.size < MV_PAGE) return;
        await new Promise(r => setTimeout(r, 50));
      }
    }

    (async () => {
      try {
        let cursor = await loadFromCache();
        if (dead) return;
        if (!all.size) cursor = await firstServerPage();
        if (dead) return;
        attachDelta();
        const mark = readMark();
        const complete = mark && mark.complete && mark.uid === (S.user && S.user.uid) && all.size >= Math.max(1, mark.n || 0) * 0.98;
        if (complete) return;
        if (String(RC.persist || '').indexOf('OFF') === 0) {
          warn('이 기기에서는 입출고 기록을 저장하지 못해 최근 기록만 보여 줍니다.');
          return;
        }
        await backfill(cursor);
        if (!dead) saveMark({ complete: true, t: Date.now() });
      } catch (e) {
        if (dead) return;
        warn('입출고 옛 기록을 모두 불러오지 못했습니다. 최근 기록은 그대로 볼 수 있습니다.');
        try { attachDelta(); } catch (e2) { }
      }
    })();

    return () => { dead = true; try { cur(); } catch (e) { } };
  }

  /* 상품(products): 저장할 때 updatedAt을 남기고, 다시 열 때는 그 시각 이후 바뀐 것만 받는다.
     삭제는 쿼리에 잡히지 않으므로, 쓰거나 규칙을 바꾸지 않고 하루 한 번만 서버에서 전체를 대조한다.
     그 한 번에 지워진 상품과, 예전 앱(v156)이 updatedAt 없이 고친 상품도 따라잡는다.
     저장본에 updatedAt이 없는 상품이 있으면 이번 열기에서는 전체를 다시 받아 빠지지 않게 한다. */
  const PR_PAGE = 1500, PR_MARK = 'smg-pr', PR_FULL_DEFAULT = 24 * 60 * 60 * 1000;
  const prodMap = new Map();
  const prFullMs = () => { try { const raw = localStorage.getItem('smg-pr-full-ms'); if (raw != null && raw !== '') { const v = +raw; if (isFinite(v) && v >= 0) return v; } } catch (e) { } return PR_FULL_DEFAULT; };
  const prAtMs = v => {
    if (!v) return 0;
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6);
    if (typeof v === 'number') return v;
    const n = Date.parse(v);
    return isFinite(n) ? n : 0;
  };
  const prNorm = (data, id) => {
    const p = Object.assign({}, data);
    if (p.id == null) p.id = id;
    if (p.updatedAt && typeof p.updatedAt.toDate === 'function') p.updatedAt = p.updatedAt.toISOString();
    return p;
  };
  const prPublish = () => { S.products = Array.from(prodMap.values()); X.indexProducts(); R(); };
  const prReadMark = () => { try { return JSON.parse(localStorage.getItem(PR_MARK) || 'null'); } catch (e) { return null; } };
  const prSaveMark = extra => {
    try {
      const prev = prReadMark() || {};
      let maxAt = prev.at || '';
      prodMap.forEach(p => { if (p && p.updatedAt && String(p.updatedAt) > maxAt) maxAt = String(p.updatedAt); });
      localStorage.setItem(PR_MARK, JSON.stringify({
        t: (extra && extra.t) || prev.t || Date.now(),
        n: prodMap.size,
        at: maxAt,
        uid: S.user && S.user.uid,
        complete: extra && extra.complete != null ? !!extra.complete : !!prev.complete,
        lastFull: extra && extra.lastFull != null ? extra.lastFull : (prev.lastFull || 0)
      }));
    } catch (e) { }
  };
  const prWarn = msg => {
    try { if (X.toast) X.toast(msg); else { S.ui = S.ui || {}; S.ui.toast = msg; } } catch (e) { }
  };

  function watchProducts() {
    const col = db.collection('products');
    let cur = () => { }, dead = false;

    async function pageGet(source, cursor) {
      let q = col.orderBy(fb.firestore.FieldPath.documentId()).limit(PR_PAGE);
      if (cursor) q = q.startAfter(cursor);
      const req = source ? q.get({ source: source }) : q.get();
      return source === 'cache' ? await req : await cg('products', req);
    }

    async function loadFromCache() {
      try {
        const snap = await col.get({ source: 'cache' });
        snap.docs.forEach(d => prodMap.set(d.id, prNorm(d.data(), d.id)));
        if (prodMap.size) prPublish();
      } catch (e) { }
    }

    async function loadPages(source) {
      if (source === 'cache') { await loadFromCache(); return; }
      let cursor = null, first = true;
      for (;;) {
        if (dead) return;
        const snap = await pageGet(null, cursor);
        if (first) { prodMap.clear(); first = false; }
        if (!snap || snap.empty) break;
        snap.docs.forEach(d => prodMap.set(d.id, prNorm(d.data(), d.id)));
        cursor = snap.docs[snap.docs.length - 1];
        prPublish();
        if (snap.size < PR_PAGE) break;
        await new Promise(r => setTimeout(r, 0));
      }
      prPublish();
    }

    const attachDelta = () => {
      try { cur(); } catch (e) { }
      const mark = prReadMark() || {};
      let maxAt = mark.at || '';
      prodMap.forEach(p => { if (p && p.updatedAt && String(p.updatedAt) > maxAt) maxAt = String(p.updatedAt); });
      // 전체 대조 직후에는 겹치는 구간을 두지 않는다. 백필로 updatedAt이 비슷한 상품이 전부 다시 과금되지 않게.
      const since = maxAt || '1970-01-01T00:00:00.000Z';
      cur = ls('products+', col.where('updatedAt', '>', since).orderBy('updatedAt')).onSnapshot(r => {
        let ch = 0;
        r.docChanges().forEach(c => {
          ch++;
          if (c.type === 'removed') prodMap.delete(c.doc.id);
          else prodMap.set(c.doc.id, prNorm(c.doc.data(), c.doc.id));
        });
        if (ch) { prPublish(); if (!r.metadata.hasPendingWrites) prSaveMark({}); }
      }, () => { prWarn('상품 목록을 새로 받지 못했습니다. 이미 받은 목록은 그대로입니다.'); });
    };

    (async () => {
      try {
        await loadPages('cache');
        if (dead) return;
        const mark = prReadMark();
        let missingAt = false;
        prodMap.forEach(p => { if (!p || !p.updatedAt) missingAt = true; });
        const needFull = !prodMap.size
          || missingAt
          || !(mark && mark.complete && mark.uid === (S.user && S.user.uid))
          || !mark.lastFull
          || (Date.now() - mark.lastFull) > prFullMs();
        if (needFull) {
          if (String(RC.persist || '').indexOf('OFF') === 0 && prodMap.size) {
            prWarn('이 기기에서는 상품 목록을 저장하지 못해, 열 때마다 전체를 다시 받습니다.');
          }
          await loadPages(null);
          if (dead) return;
          prSaveMark({ complete: true, t: Date.now(), lastFull: Date.now() });
        }
        if (dead) return;
        attachDelta();
      } catch (e) {
        if (dead) return;
        if (prodMap.size) {
          prWarn('상품 목록을 서버에서 모두 받지 못했습니다. 이미 받은 목록은 그대로입니다.');
          try { attachDelta(); } catch (e2) { }
        } else denied(e);
      }
    })();

    return () => { dead = true; try { cur(); } catch (e) { } };
  }

  /* 자료 불러오기 + 실시간 반영 */
  async function loadAll() {
    const mine = S.user.owner ? X.STORES.map(s => s.id) : S.user.perms.stores;
    const cfgRef = db.collection('config').doc('app');
    const cfg = await cfgRef.get({ source: 'cache' }).catch(() => null) || await cg('config/app', cfgRef.get()).catch(() => null);   // 저장본이 있으면 기다리지 않음
    if (cfg && cfg.exists && cfg.data().stores) cfg.data().stores.forEach(s => { if (!X.STORES.find(x => x.id === s.id)) X.STORES.push(s); });   // 코드 목록 + 관리 화면에서 추가한 매장
    unsub.push(ls('config/notice', db.collection('config').doc('notice')).onSnapshot(d => { S.notice = d.exists ? d.data() : null; R(); }, () => { }));
    unsub.push(ls('config/app', db.collection('config').doc('app')).onSnapshot(d => { const x = d.exists ? d.data() : {}; if (x.ipPlan) { S.ipPlan = x.ipPlan; S.ipPlanAt = x.ipPlanAt || ''; } R(); }, () => { }));
    cg('importMaps', db.collection('importMaps').get({ source: 'cache' }).then(c => (c.size ? c : db.collection('importMaps').get()))).then(q => { q.docs.forEach(d => { const x = d.data(); if (x.sig) S.maps[x.sig] = x; }); }).catch(() => { });
    unsub.push(watchProducts());
    if (!S.user.limited) unsub.push(ls('popupProducts', db.collection('popupProducts')).onSnapshot(q => { S.popLive = q.docs.map(d => ({ id: d.id, ...d.data() })); R(); }, () => { }));
    for (const st of mine) {
      unsub.push(ls('stores:' + st, db.collection('stores').doc(st)).onSnapshot(d => { const x = d.exists ? d.data() : {}; S.stock[st] = x.q || {}; (S.sharedStockBase ||= {})[st] = x.countBase || ''; if (st === 'suwon') S.cab = x.cab || {}; R(); }, denied));
      if (!S.user.limited) {
        unsub.push(watchMoves(st));
        unsub.push(ls('transfers(to)', db.collection('transfers').where('to', '==', st)).onSnapshot(q => mergeTransfers(q), () => { }));
        unsub.push(ls('transfers(from)', db.collection('transfers').where('from', '==', st)).onSnapshot(q => mergeTransfers(q), () => { }));
      }
      if (S.user.perms.sales || S.user.owner) {
        unsub.push(ls('sales:' + st, db.collection('stores').doc(st).collection('sales')).onSnapshot(q => { S.sales[st] = {}; q.docs.forEach(d => S.sales[st][d.id] = d.data()); R(); }, () => { }));
      }
    }
    if (!S.user.limited) for (const st of mine) unsub.push(ls('inbounds', db.collection('inbounds').where('store', '==', st)).onSnapshot(q => { S.inbounds = S.inbounds.filter(x => x.store !== st).concat(q.docs.map(d => d.data())); R(); }, () => { }));
    if (!S.user.limited) for (const st of mine) unsub.push(ls('inboundSchedules:' + st, db.collection('inboundSchedules').doc(st)).onSnapshot(d => {
      S.ibSchedules = S.ibSchedules || {};
      // 저장본에만 '없음'이면 서버 답을 기다린다. 예전 빈 캐시로 지금 일정을 지워 보이지 않게 하지 않는다.
      if (!d.exists && d.metadata && d.metadata.fromCache) return;
      if (d.exists) S.ibSchedules[st] = d.data();
      else delete S.ibSchedules[st];
      if (S.ui) S.ui.ibSchedLoadErr = '';
      R();
    }, err => { if (S.ui) S.ui.ibSchedLoadErr = '입고 일정을 불러오지 못했습니다. 화면을 새로고침해 주세요.'; R(); }));
    if (!S.user.limited) unsub.push(ls('places', db.collection('places')).onSnapshot(q => { S.places = q.docs.map(d => d.data()); R(); }, () => { }));
    if (!S.user.limited) unsub.push(ls('warehouse/main', db.collection('warehouse').doc('main')).onSnapshot(d => { S.warehouse = (d.exists && d.data().q) || {}; }, () => { }));
    if (S.user.perms.sales || S.user.perms.approve || S.user.owner) {
      S.zipPw = S.zipPw || {}; cg('config/zip', db.collection('config').doc('zip').get()).then(z => { S.zipPw = (z && z.exists && z.data().pw) || {}; }).catch(() => { });
    }
    if (S.user.perms.approve || S.user.owner) {
      unsub.push(ls('users', db.collection('users')).onSnapshot(q => { S.users = q.docs.map(d => ({ uid: d.id, ...d.data() })); R(); }, denied));
      unsub.push(ls('staff', db.collection('staff')).onSnapshot(q => { S.staff = q.docs.map(d => ({ id: d.id, ...d.data() })); R(); }, denied));
      unsub.push(ls('uplogs', db.collection('uplogs')).onSnapshot(q => { S.uplog = q.docs.map(d => d.data()).sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))); R(); }, denied));
    }
    else S.users = [S.user];
    if (S.user.owner) unsub.push(ls('settle', db.collection('settle')).onSnapshot(q => { S.settle = q.docs.filter(d => d.id !== '_rules').flatMap(d => d.data().rows || []); const r = q.docs.find(d => d.id === '_rules'); S.settleRules = r ? r.data() : null; R(); }, () => { }));
    if (S.user.owner || (S.user.perms && S.user.perms.approve)) unsub.push(ls('popups', db.collection('popups')).onSnapshot(q => { S.popups = q.docs.map(d => ({ id: d.id, ...d.data() })); R(); }, () => { }));
    if (S.user.owner) unsub.push(ls('schedules', db.collection('schedules')).onSnapshot(q => { S.schedules = q.docs.map(d => ({ id: d.id, ...d.data() })); R(); }, () => { }));
  }
  function mergeTransfers(q) {
    const m = new Map(S.transfers.map(t => [t.id, t])); q.docs.forEach(d => m.set(d.id, { id: d.id, ...d.data() }));
    S.transfers = [...m.values()]; R();
  }

  /* 저장 */
  const backend = {
    async saveMoves(list) {
      for (let i = 0; i < list.length; i += 150) {
        const chunk = list.slice(i, i + 150);
        const fresh = [];
        for (const m of chunk) {
          // 같은 기록 번호가 이미 있으면 재고를 다시 빼지 않는다 (저장을 두 번 눌러도 한 번만).
          let exists = false;
          try {
            const snap = await db.collection('stores').doc(m.store).collection('moves').doc(m.id).get();
            exists = !!(snap && snap.exists);
          } catch (e) { exists = false; }
          if (!exists) fresh.push(m);
        }
        if (!fresh.length) continue;
        const b = db.batch();
        for (const m of fresh) {
          b.set(db.collection('stores').doc(m.store).collection('moves').doc(m.id), { ...m, uid: S.user.uid });
          const patch = {};
          if (m.qty) patch.q = { [m.pid]: inc(m.qty) };
          if (m.cab) patch.cab = { [m.pid]: inc(m.cab) };
          if (m.qty || m.cab) b.set(db.collection('stores').doc(m.store), patch, { merge: true });
          if (m.type === '창고 보관' || m.type === '창고에서 가져옴') b.set(db.collection('warehouse').doc('main'), { q: { [m.pid]: inc(-m.qty) } }, { merge: true });
          if (m.place) b.set(db.collection('places').doc(m.place), { q: { [m.pid]: inc(-m.qty) } }, { merge: true });
          if (m.type === '매장 이동' && !m.place) {
            const to = (m.memo.match(/→ ([^·]+)/) || [])[1]; const toId = (X.STORES.find(s => s.name === (to || '').trim()) || {}).id;
            if (toId) b.set(db.collection('transfers').doc(m.id), { pid: m.pid, qty: -m.qty, from: m.store, to: toId, date: m.date, by: m.by, status: 'sent', at: m.at });
          }
          if (m.type === '매장 이동(받음)' && m.tid) b.update(db.collection('transfers').doc(m.tid), { status: 'received', recvDate: m.date, recvBy: m.by, recvQty: m.qty });
        }
        await b.commit();
      }
      return true;
    },
    async getPosMoves(st, dates) {
      const unique = [...new Set(dates || [])];
      const base = db.collection('stores').doc(st).collection('moves');
      const out = [];
      for (let i = 0; i < unique.length; i += 10) {
        const chunk = unique.slice(i, i + 10);
        const req = chunk.length === 1 ? base.where('date', '==', chunk[0]) : base.where('date', 'in', chunk);
        const snap = await req.get({ source: 'server' });
        RC.total += snap.size;
        for (const d of snap.docs) {
          const m = { ...d.data(), id: d.id, store: st };
          if ((m.type === '판매' && m.by === '자동(POS)') || m.memo === 'POS 판매') out.push(m);
        }
      }
      return out;
    },
    async savePosDay(st, date, list) {
      if (!list.length) return [];
      const storeRef = db.collection('stores').doc(st);
      const base = storeRef.collection('moves');
      const anchor = base.doc('posday_' + encodeURIComponent(st) + '_' + date);
      if (list[0].id !== anchor.id) throw new Error('재고 차감 기록 번호가 맞지 않습니다.');
      // 이전 버전 및 다른 기기에서 저장한 차감 기록을 서버에서 확인
      const previous = await backend.getPosMoves(st, [date]);
      if (previous.length) {
        const have = new Set((S.moves || []).map(m => m && m.id));
        S.moves.push(...previous.filter(m => !have.has(m.id)));
        return [];
      }
      if (list.length > 499) throw new Error('하루 차감 상품이 너무 많습니다.');
      return db.runTransaction(async tx => {
        const existing = await tx.get(anchor);
        if (existing.exists) return [];
        // 미리보기 후 다른 기기에서 실사했어도 이전 날짜 판매를 다시 빼지 않는다.
        const currentStore = await tx.get(storeRef);
        const baseDay = currentStore.exists ? (currentStore.data().countBase || '') : '';
        if (baseDay) {
          const shared = (S.sharedStockBase ||= {});
          if (!shared[st] || baseDay > shared[st]) shared[st] = baseDay;
        }
        if (baseDay && date < baseDay) return [];
        const q = {}, cab = {};
        let hasCab = false;
        for (const m of list) {
          tx.set(base.doc(m.id), { ...m, uid: S.user.uid });
          if (m.qty) q[m.pid] = (q[m.pid] || 0) + m.qty;
          if (m.cab) { cab[m.pid] = (cab[m.pid] || 0) + m.cab; hasCab = true; }
        }
        const patch = {};
        if (Object.keys(q).length) patch.q = Object.fromEntries(Object.entries(q).map(([pid, n]) => [pid, inc(n)]));
        if (hasCab) patch.cab = Object.fromEntries(Object.entries(cab).map(([pid, n]) => [pid, inc(n)]));
        if (Object.keys(patch).length) tx.set(storeRef, patch, { merge: true });
        return list;
      });
    },
    async getStockBase(st) {
      const snap = await cg('stores:' + st, db.collection('stores').doc(st).get({ source: 'server' }));
      const date = snap.exists ? (snap.data().countBase || '') : '';
      (S.sharedStockBase ||= {})[st] = date;
      return date;
    },
    async saveStockBase(st, date) {
      const prev = (S.sharedStockBase || {})[st] || '';
      if (prev && prev > date) date = prev;
      await db.collection('stores').doc(st).set({ countBase: date }, { merge: true });
      (S.sharedStockBase ||= {})[st] = date;
    },
    async saveLoss(rec) {
      await db.collection('stores').doc(rec.store).collection('losses').doc(rec.id).set(rec);
    },
    async loadLosses(st) {
      const snap = await cg('losses:' + st, db.collection('stores').doc(st).collection('losses').get());
      return snap.docs.map(d => d.data());
    },
    async saveSalesDay(st, date, rec) {
      await db.collection('stores').doc(st).collection('sales').doc(date.slice(0, 7)).set({ days: { [date.slice(8)]: rec } }, { merge: true });
      return true;
    },
    async deleteSalesDay(st, date) {
      await db.collection('stores').doc(st).collection('sales').doc(date.slice(0, 7)).set({ days: { [date.slice(8)]: fb.firestore.FieldValue.delete() } }, { merge: true });
      return true;
    },
    async saveMachMonth(st, ym, id, rec) {
      // 기계 매출은 같은 달 매출 문서 안 mach 칸에 (보안 규칙 변경 없이 매출 권한으로 저장)
      await db.collection('stores').doc(st).collection('sales').doc(ym).set({ mach: { [id]: rec } }, { merge: true });
      return true;
    },
    async saveUser(u) {
      const { uid, ...d } = u; delete d.sample; delete d.previewOnly;
      if (d.email) { const q = await db.collection('users').where('email', '==', d.email).limit(5).get(); if (!q.empty && !uid) { await q.docs[0].ref.set({ status: d.status, position: d.position, perms: d.perms, owner: false, updatedAt: ts(), updatedBy: S.user.name }, { merge: true }); return true; } }
      if (!uid || String(uid).startsWith('preview-')) { if (d.email) { const q = await db.collection('users').where('email', '==', d.email).limit(1).get(); if (!q.empty) await q.docs[0].ref.set({ status: d.status, position: d.position, perms: d.perms, owner: false, updatedAt: ts(), updatedBy: S.user.name }, { merge: true }); } return true; }
      await db.collection('users').doc(uid).set({ ...d, updatedAt: ts(), updatedBy: S.user.name }, { merge: true });
      return true;
    },
    async saveStaff(row) {
      const email = String(row.email || '').trim();
      await db.collection('staff').doc(email).set({ ...row, email }, { merge: true });
      if (row.status === 'revoked' || row.status === 'active') {
        const q = await db.collection('users').where('email', '==', email).get();
        for (const d of q.docs) {
          const patch = { status: row.status, updatedAt: ts(), updatedBy: S.user.name };
          if (row.status === 'active') { patch.position = row.position; patch.perms = row.perms || { stores: ['suwon'], move: true, count: row.position === '매니저', sales: false, approve: false }; patch.owner = false; }
          await d.ref.set(patch, { merge: true });
        }
      }
      return true;
    },
    async deleteStaff(email) { await db.collection('staff').doc(String(email || '').trim()).delete(); return true; },
    async saveUplog(row) { await db.collection('uplogs').doc(row.id).set(row); return true; },
    async saveInbound(ib) { await db.collection('inbounds').doc(ib.id).set(JSON.parse(JSON.stringify(ib))); },
    async refreshInboundSchedule(st) {
      const id = st || 'suwon';
      const snap = await db.collection('inboundSchedules').doc(id).get({ source: 'server' }).catch(() => db.collection('inboundSchedules').doc(id).get());
      S.ibSchedules = S.ibSchedules || {};
      if (snap && snap.exists) S.ibSchedules[id] = snap.data();
      else delete S.ibSchedules[id];
      return !!(snap && snap.exists);
    },
    async saveInboundSchedule(doc, opt) {
      const payload = JSON.parse(JSON.stringify(doc || {}));
      const id = payload.store;
      if (!id) throw new Error('매장이 없어 일정을 저장하지 않았습니다.');
      const ref = db.collection('inboundSchedules').doc(id);
      let prev = null;
      try {
        const cur = await ref.get({ source: 'server' });
        if (cur && cur.exists) prev = cur.data();
      } catch (e) {
        try { const cur = await ref.get(); if (cur && cur.exists) prev = cur.data(); } catch (e2) {}
      }
      const prevN = ((prev && prev.rows) || []).length;
      const nextN = (payload.rows || []).length;
      if (prevN > 0 && nextN === 0 && !(opt && opt.allowEmpty)) {
        throw new Error('빈 일정으로 덮어쓰지 않았습니다. 지금 일정은 그대로입니다.');
      }
      if (prevN > 0 && (nextN === 0 || (opt && opt.recordHistory))) {
        const hist = Array.isArray(payload.history) ? payload.history.slice() : (Array.isArray(prev.history) ? prev.history.slice() : []);
        hist.unshift({ at: new Date().toISOString(), by: (S.user && S.user.name) || '', why: (opt && opt.why) || (nextN === 0 ? '비우기' : '저장'), file: (prev && prev.file) || '', rows: prevN, snapshot: { rows: prev.rows, title: prev.title, dock: prev.dock, notice: prev.notice, file: prev.file, batches: prev.batches } });
        payload.history = hist.slice(0, 8);
      }
      await ref.set(payload);
    },
    async deleteInboundSchedule(id) {
      const ref = db.collection('inboundSchedules').doc(id);
      let prev = null;
      try { const cur = await ref.get({ source: 'server' }); if (cur && cur.exists) prev = cur.data(); } catch (e) {}
      const prevN = ((prev && prev.rows) || []).length;
      if (prevN > 0) throw new Error('등록된 입고 일정을 통째로 지우지 않습니다. ‘이 파일 등록 취소’로 되돌리거나, 필요하면 기록을 남긴 뒤 비울 수 있습니다.');
      await ref.delete();
    },
    async deleteInbound(id) { await db.collection('inbounds').doc(id).delete(); },
    async deleteProduct(id) { await db.collection('products').doc(key(id)).delete(); prodMap.delete(key(id)); prPublish(); },
    async saveSettleRules(r) { await db.collection('settle').doc('_rules').set(r); },
    async savePopup(p) { await db.collection('popups').doc(p.id).set(p); },
    async deletePopup(id) { await db.collection('popups').doc(id).delete(); },
    // 같은 출처(공식 X 또는 내부 예정)만 지우고 다시 넣는다. 다른 출처는 그대로 둔다.
    async replaceSchedules(source, list) {
      if (!S.user || !S.user.owner) throw new Error('대표 계정만 일정을 저장할 수 있습니다');
      const col = db.collection('schedules');
      const prev = await col.where('source', '==', source).get();
      const keep = new Set(list.map(x => x.id));
      const ops = [];
      prev.docs.forEach(d => { if (!keep.has(d.id)) ops.push({ del: d.ref }); });
      list.forEach(row => ops.push({ set: col.doc(row.id), row }));
      for (let i = 0; i < ops.length; i += 400) {
        const b = db.batch();
        for (const op of ops.slice(i, i + 400)) { if (op.del) b.delete(op.del); else b.set(op.set, op.row); }
        await b.commit();
      }
      return true;
    },
    async savePlace(p) { await db.collection('places').doc(p.id).set(p); },
    async saveMe(upd) { await db.collection('users').doc(S.user.uid).update({ ...upd, updatedAt: ts(), updatedBy: upd.name }); return true; },
    async saveStoreOrder(order) { await db.collection('users').doc(S.user.uid).update({ storeOrder: order }); },
    async deleteUser(uid) { await db.collection('users').doc(uid).delete(); },
    async saveNotice(n) { await db.collection('config').doc('notice').set(n); },
    async saveIpPlan(list, at) { await db.collection('config').doc('app').set({ ipPlan: list, ipPlanAt: at }, { merge: true }); },
    // 파일 양식(머리글 모양) 기억: importMaps/{서명 해시}
    async saveImportMap(sig, m) { await db.collection('importMaps').doc(sigId(sig)).set({ sig, ...m }); },
    async saveZip(pw) { await db.collection('config').doc('zip').set({ pw }, { merge: true }); },
    async saveProduct(p) { const row = Object.assign({}, p, { updatedAt: new Date().toISOString() }); await db.collection('products').doc(key(p.id)).set(row, { merge: true }); prodMap.set(key(p.id), prNorm(row, p.id)); prPublish(); },
    async savePopupProduct(p) { const { id, ...d } = JSON.parse(JSON.stringify(p)); await db.collection('popupProducts').doc(id).set(d); return true; },
    async apply(f) {
      const u = auth.currentUser;
      await db.collection('users').doc(u.uid).set({ name: f.name, email: u.email, company: f.company, companyOther: f.other || '', places: f.places, position: f.position, phone: f.phone || '', memo: f.memo || '', status: 'pending', perms: null, createdAt: ts() });
    },
    /* 대표 전용: 매출·정산 자료만 다시 넣기 (한 달씩, 이미 올린 날짜는 그대로 둠) */
    async reseedSales(data, progress) {
      if (!S.user.owner) throw new Error('대표 계정만 할 수 있습니다');
      const ok = [], fail = []; const jobs = [];
      for (const [st, months] of Object.entries(data.sales || {})) for (const [ym, v] of Object.entries(months)) jobs.push(['sales', st + ' ' + ym, db.doc(`stores/${st}/sales/${ym}`), v, true]);
      const byM = {}; for (const r of (data.settle || [])) (byM[r.month] ||= []).push(r);
      for (const [m, rows] of Object.entries(byM)) jobs.push(['settle', '정산 ' + m, db.doc('settle/' + m), { rows }, false]);
      if (data.settleRules) jobs.push(['rules', '정산 요율', db.doc('settle/_rules'), data.settleRules, false]);
      let i = 0;
      for (const [kind, label, ref, v, merge] of jobs) {
        try { await ref.set(v, merge ? { merge: true } : {}); ok.push(label); }
        catch (e) { fail.push(label + ' — ' + (e.code || '') + ' ' + (e.message || e)); }
        progress && progress(++i, jobs.length);
      }
      return { ok, fail };
    },
    /* 대표 전용: 처음 한 번 수원 자료 넣기 */
    async seed(data, progress) {
      if (!S.user.owner) throw new Error('대표 계정만 할 수 있습니다');
      const jobs = [];
      jobs.push(['config/app', { stores: X.STORES.map(s => ({ id: s.id, name: s.name })) }]);
      for (const p of data.products) jobs.push(['products/' + key(p.id), Object.assign({}, p, { updatedAt: p.updatedAt || new Date().toISOString() })]);
      for (const [st, q] of Object.entries(data.stock)) jobs.push(['stores/' + st, { q, name: (X.STORES.find(s => s.id === st) || {}).name || st }]);
      for (const m of data.moves) jobs.push([`stores/${m.store}/moves/${m.id}`, m]);
      for (const [st, months] of Object.entries(data.sales)) for (const [ym, v] of Object.entries(months)) jobs.push([`stores/${st}/sales/${ym}`, v]);
      const byM = {}; for (const r of data.settle) (byM[r.month] ||= []).push(r);
      for (const [m, rows] of Object.entries(byM)) jobs.push(['settle/' + m, { rows }]);
      jobs.push(['config/zip', { pw: { suwon: '0000' } }]);
      for (let i = 0; i < jobs.length; i += 300) {
        const b = db.batch(); for (const [path, d] of jobs.slice(i, i + 300)) b.set(db.doc(path), d, path === 'config/app' ? { merge: true } : undefined);
        await b.commit(); progress && progress(Math.min(i + 300, jobs.length), jobs.length);
      }
      return jobs.length;
    },
  };

  return {
    backend, signIn, signOut, readStats: () => ({ day: RC.day, total: RC.total, by: { ...RC.by }, listeners: RC.listeners, opens: RC.opens, persist: RC.persist, sinceOpen: RC.sinceOpen }),
    async start() {
      S.users = []; S.transfers = []; S.moves = []; S.products = []; S.stock = {}; S.sales = {}; S.settle = []; S.popups = []; S.schedules = [];
      await auth.getRedirectResult().catch(() => { });
      watchAuth();
    },
  };
};
