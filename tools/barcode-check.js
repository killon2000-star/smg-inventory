/* 휴대폰 바코드 찍기 · 작업자 기록 · 미등록 연결 검증. Firebase 에는 접속하지 않습니다. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.OUT || '/opt/cursor/artifacts';
fs.mkdirSync(OUT, { recursive: true });

const fails = [];
function ok(cond, msg) {
  if (cond) console.log('OK', msg);
  else { console.error('FAIL', msg); fails.push(msg); }
}

function serve() {
  const types = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json',
    '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
  };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const rel = url === '/' ? 'index.html' : url.replace(/^\/+/, '');
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('missing'); return; }
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function audit(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const W = doc.clientWidth;
    const offenders = [];
    document.querySelectorAll('button, .badge, .tab, h2, h3, td, th, .scanbar .btn, .cntstat, .bc-linkbtn, .movepair .btn').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      if (el.closest('.tw')) {
        if (r.right > W + 2 && !el.closest('.tw')) offenders.push('가로넘침 ' + (el.innerText || '').replace(/\s+/g, ' ').slice(0, 40));
        return;
      }
      if (r.right > W + 2 || r.left < -2) offenders.push('가로넘침 ' + (el.innerText || el.className || el.tagName).replace(/\s+/g, ' ').slice(0, 40));
      const st = getComputedStyle(el);
      if (st.textOverflow === 'ellipsis' || ((st.overflowX === 'hidden' || st.overflowX === 'clip') && el.scrollWidth > el.clientWidth + 2 && st.whiteSpace === 'nowrap')) {
        offenders.push('잘림 ' + (el.innerText || '').replace(/\s+/g, ' ').slice(0, 40));
      }
    });
    return { sw: doc.scrollWidth, W, offenders: offenders.slice(0, 10) };
  });
}

async function contrastIssues(page) {
  return page.evaluate(() => {
    function lum(c) {
      const m = String(c).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return 1;
      const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(+m[1]) + 0.7152 * f(+m[2]) + 0.0722 * f(+m[3]);
    }
    const bad = [];
    document.querySelectorAll('button, .btn, h2, h3, .cntstat .l, .cntstat .v, td, th, .pendpill, .lead, .hint, .src').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return;
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden' || st.display === 'none') return;
      const fg = lum(st.color);
      let bgEl = el, bg = st.backgroundColor;
      while (bgEl && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
        bgEl = bgEl.parentElement;
        bg = bgEl ? getComputedStyle(bgEl).backgroundColor : 'rgb(255,255,255)';
      }
      const L1 = Math.max(fg, lum(bg)), L2 = Math.min(fg, lum(bg));
      const ratio = (L1 + 0.05) / (L2 + 0.05);
      if (ratio < 2.4) bad.push((el.innerText || el.className).replace(/\s+/g, ' ').slice(0, 30) + ' ' + ratio.toFixed(2));
    });
    return bad.slice(0, 8);
  });
}

(async () => {
  const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  ok(appJs.includes("v163"), '온인터앱 v163 버전');
  ok(sw.includes("const SW_VERSION = 'v163'"), 'sw.js v163');
  ok(html.includes('app.js?v=163') && html.includes('barcode.js?v=163'), 'index 캐시 v163');
  ok(!appJs.includes("없던 상품이라 새로 등록했습니다"), '이름 없음 자동 생성 제거');

  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });

  // ── 직원 화면 ──
  const staff = await browser.newPage({ viewport: { width: 430, height: 932 } });
  const staffErr = [];
  staff.on('pageerror', e => staffErr.push(String(e)));
  staff.on('console', m => { if (m.type() === 'error') staffErr.push(m.text()); });
  await staff.goto(base + '/staff.html?local=1#move', { waitUntil: 'domcontentloaded' });
  await staff.waitForFunction(() => window.SMGStaff && window.SMGStaff.ready);
  await staff.evaluate(() => { localStorage.removeItem('smg-staff-practice-v1'); });
  await staff.reload({ waitUntil: 'domcontentloaded' });
  await staff.waitForFunction(() => window.SMGStaff && window.SMGStaff.ready);
  await staff.evaluate(() => window.SMGStaff.ready);
  ok(await staff.locator('#scanOpen').isVisible(), '직원 화면 바코드 찍기 버튼');
  ok(await staff.locator('#scanManBtn').isVisible(), '직원 화면 숫자 직접 입력 버튼');

  const sugar = await staff.evaluate(() => window.SMGStaff.products().find(p => p.barcode === '8809660527269'));
  ok(!!sugar, '연습 상품 슈가 바코드');
  await staff.evaluate(() => window.SMGStaff.setTab('move'));
  await staff.click('#scanManBtn');
  await staff.fill('#staffManBc', '8809660527269');
  await staff.click('#staffManGo');
  await staff.waitForSelector('#scanHit');
  ok((await staff.locator('#scanHit').innerText()).includes(sugar.name), '직접 입력으로 상품 카드');
  const before = await staff.evaluate(id => window.SMGStaff.bins(id), sugar.id);
  await staff.evaluate(() => { window.SMGStaff.state.scanQty = '5'; window.SMGStaff.render(); });
  await staff.click('[data-smove="w2s"]');
  const after = await staff.evaluate(id => window.SMGStaff.bins(id), sugar.id);
  ok(after.shelf === before.shelf + 5 && after.wh === before.wh - 5, '창고에서 매대로 5개 이동');
  const logs = await staff.evaluate(() => window.SMGStaff.moveLog());
  ok(logs[0] && logs[0].by && logs[0].q === 5, '이동 기록에 작업자 이름');
  ok((await staff.locator('#mLog').innerText()).includes(logs[0].by), '방금 옮긴 기록에 작업자 표시');

  await staff.evaluate(() => window.SMGStaff.setTab('in'));
  await staff.evaluate(() => window.SMGStaff.scanCode('8809660527269'));
  await staff.evaluate(() => window.SMGStaff.scanCode('8809660527269'));
  const inQty = await staff.evaluate(() => (window.SMGStaff.state.inScan[0] || {}).qty);
  ok(inQty === 2, '입고 연속 스캔 수량 누적');
  const whIn0 = await staff.evaluate(id => window.SMGStaff.bins(id).wh, sugar.id);
  await staff.click('#inScanGo');
  const whIn1 = await staff.evaluate(id => window.SMGStaff.bins(id).wh, sugar.id);
  ok(whIn1 === whIn0 + 2, '입고 스캔 수량을 창고에 반영');

  await staff.evaluate(() => window.SMGStaff.scanCode('8801234509876'));
  await staff.waitForSelector('#bcLinkOv');
  ok((await staff.locator('#bcLinkOv').innerText()).includes('처음 보는 바코드입니다'), '미등록 바코드 연결 창');
  const firstEmpty = await staff.evaluate(() => {
    const rows = [...document.querySelectorAll('#bcLinkList .bc-hit')];
    return rows[0] ? rows[0].innerText : '';
  });
  ok(firstEmpty.includes('바코드 없음'), '바코드 없는 상품을 먼저 보여 줌');
  await staff.fill('#bcLinkQ', '브로마이드');
  await staff.waitForTimeout(50);
  await staff.locator('[data-bclink]').first().click();
  const linked = await staff.evaluate(() => window.SMGStaff.products().find(p => p.name === '브로마이드 컬렉션'));
  ok(linked && linked.barcode === '8801234509876', '연결 즉시 바코드 저장');
  ok(linked && linked.barcodeMeta && linked.barcodeMeta.status === 'pending' && linked.barcodeMeta.linkedBy, '관리자 확인 전 상태와 작업자');
  await staff.evaluate(() => window.SMGStaff.scanCode('8801234509876'));
  ok(await staff.evaluate(() => window.SMGStaff.products().some(p => p.barcode === '8801234509876')), '연결 뒤 바로 다시 인식');
  await staff.evaluate(() => { window.SMGStaff.state.manOpen = false; window.SMGStaff.render(); });

  const staffViews = [[430, 932], [768, 1024], [1366, 768], [1920, 1080]];
  for (const [w, h] of staffViews) {
    await staff.setViewportSize({ width: w, height: h });
    for (const font of [0, 1, 2, 3, 4]) {
      for (const tab of ['stock', 'move', 'in']) {
        await staff.evaluate(({ font, tab }) => { window.SMGStaff.setZoom(font); window.SMGStaff.setTab(tab); }, { font, tab });
        const a = await audit(staff);
        ok(a.sw <= a.W + 2 && !a.offenders.length, `직원 레이아웃 ${w}x${h} 글자 ${font + 1} ${tab} ${a.offenders.join('; ')}`);
      }
    }
  }
  await staff.setViewportSize({ width: 430, height: 932 });
  await staff.evaluate(() => { window.SMGStaff.setZoom(1); window.SMGStaff.setTab('move'); window.SMGStaff.scanCode('8809660527269'); });
  await staff.screenshot({ path: path.join(OUT, 'staff-scan-iphone430.png') });
  ok(!staffErr.length, '직원 화면 콘솔 오류 0건 ' + staffErr.join(' | '));
  await staff.close();

  // ── 본사 화면 ──
  const hq = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const hqErr = [];
  hq.on('pageerror', e => hqErr.push(String(e)));
  hq.on('console', m => { if (m.type() === 'error') hqErr.push(m.text()); });
  await hq.goto(base + '/index.html?demo=1', { waitUntil: 'domcontentloaded' });
  await hq.waitForFunction(() => window.SMGApp && SMGApp.S && SMGApp.S.ready);
  await hq.evaluate(() => { SMGApp.S.view = 'products'; SMGApp.S.ui.shelfAll = true; SMGApp.render(); });
  ok(await hq.locator('#pqScan').isVisible(), '상품 검색 옆 카메라 버튼');
  await hq.evaluate(() => SMGApp.handleHqScan('8809660527269', 'manual'));
  await hq.waitForTimeout(80);
  ok((await hq.locator('body').innerText()).includes('슈가슈가룬 에클 아크릴 챰'), '본사 상품 조회로 바코드 상품 열기');

  await hq.evaluate(() => { SMGApp.S.ui.drawer = null; SMGApp.S.view = 'entry'; SMGApp.S.ui.entry = null; SMGApp.render(); });
  await hq.evaluate(() => SMGApp.handleHqScan('8809660527269', 'manual'));
  await hq.evaluate(() => SMGApp.handleHqScan('8809660527269', 'manual'));
  const entryQty = await hq.evaluate(() => ((SMGApp.S.ui.entry || {}).lines || [])[0]);
  ok(entryQty && entryQty.qty === 2, '입출고 등록 스캔 수량 +1 누적');

  await hq.evaluate(() => { SMGApp.S.view = 'count'; SMGApp.S.ui.cntPrev = null; SMGApp.S.ui.scanLog = []; SMGApp.render(); });
  ok((await hq.locator('body').innerText()).includes('바코드 연속 스캔'), '실사 연속 스캔 패널');
  await hq.evaluate(() => SMGApp.handleHqScan('8809660527269', 'manual'));
  await hq.evaluate(() => SMGApp.handleHqScan('8809660527269', 'manual'));
  const cnt = await hq.evaluate(() => (SMGApp.S.ui.cntPrev.matched[0] || {}).qty);
  ok(cnt === 2, '실사 연속 스캔 +1');
  const logTxt = await hq.locator('.cntlog').innerText();
  ok(logTxt.includes('작업자') && logTxt.includes('Anthony'), '실사 스캔 기록에 작업자');
  ok(/\d{2}:\d{2}:\d{2}/.test(logTxt), '실사 스캔 기록에 시각');

  await hq.evaluate(() => SMGApp.handleHqScan('8801234509876', 'manual'));
  await hq.waitForSelector('#bcLinkOv');
  await hq.fill('#bcLinkQ', '엽서 세트');
  await hq.waitForTimeout(40);
  const linkBtns = hq.locator('#bcLinkOv [data-bclink]');
  ok(await linkBtns.count() > 0, '본사 미등록 연결 후보');
  await linkBtns.first().click();
  await hq.waitForTimeout(80);
  const hqLinked = await hq.evaluate(() => SMGApp.S.products.find(p => p.barcode === '8801234509876'));
  ok(hqLinked && hqLinked.barcodeMeta && hqLinked.barcodeMeta.status === 'pending', '본사 연결 즉시 저장 + 확인 전');
  await hq.evaluate(() => { SMGApp.S.view = 'products'; SMGApp.S.ui.shelfAll = true; SMGApp.S.ui.drawer = null; SMGApp.render(); });
  ok((await hq.locator('body').innerText()).includes('바코드 연결 확인 전'), '상품 화면에 확인 전 목록');
  await hq.locator('[data-bcok]').first().click();
  const confirmed = await hq.evaluate(() => (SMGApp.S.products.find(p => p.barcode === '8801234509876') || {}).barcodeMeta);
  ok(confirmed && confirmed.status === 'confirmed', '관리자 확인 완료');

  await hq.evaluate(() => SMGApp.handleHqScan('8809999900001', 'manual'));
  await hq.waitForSelector('#bcLinkOv');
  await hq.fill('#bcLinkQ', '틴케이스');
  await hq.waitForTimeout(40);
  await hq.locator('#bcLinkOv [data-bclink]').first().click();
  await hq.evaluate(() => { SMGApp.S.view = 'admin'; SMGApp.S.ui.adminTab = 'products'; SMGApp.S.ui.drawer = null; SMGApp.render(); });
  ok((await hq.locator('body').innerText()).includes('바코드 연결 확인 전'), '관리 화면에 확인 전 목록');
  await hq.locator('[data-bcundo]').first().click();
  const undone = await hq.evaluate(() => SMGApp.S.products.find(p => (p.barcodeMeta || {}).status === 'reverted' || p.name === '틴케이스'));
  ok(undone && (!undone.barcode || undone.barcode !== '8809999900001'), '관리자 연결 해제');

  await hq.evaluate(() => { SMGApp.S.view = 'records'; SMGApp.render(); });
  const rec = await hq.locator('body').innerText();
  ok(rec.includes('유명훈') || rec.includes('Anthony') || rec.includes('예시'), '기록 화면에 작업자');

  const hqViews = [[430, 932], [768, 1024], [1366, 768], [1920, 1080]];
  for (const theme of ['light', 'dark']) {
    await hq.evaluate(t => { document.documentElement.dataset.theme = t; try { localStorage.setItem('smg-theme', t); } catch (e) {} }, theme);
    for (const [w, h] of hqViews) {
      await hq.setViewportSize({ width: w, height: h });
      for (const z of [0.875, 1, 1.125, 1.25, 1.4]) {
        await hq.evaluate(z => { document.documentElement.style.zoom = z === 1 ? '' : String(z); }, z);
        for (const view of ['products', 'entry', 'count', 'inbound']) {
          await hq.evaluate(v => { SMGApp.S.view = v; SMGApp.S.ui.drawer = null; if (v === 'products') SMGApp.S.ui.shelfAll = true; SMGApp.render(); window.scrollTo(0, 0); }, view);
          const a = await audit(hq);
          ok(a.sw <= a.W + 8 && !a.offenders.length, `본사 ${theme} ${w}x${h} 글자 ${z} ${view} sw ${a.sw}/${a.W} ${a.offenders.join('; ')}`);
          const bad = await contrastIssues(hq);
          ok(!bad.length, `본사 ${theme} 대비 ${view} ${bad.join('; ')}`);
        }
      }
    }
  }
  await hq.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.style.zoom = ''; SMGApp.S.view = 'count'; SMGApp.render(); });
  await hq.setViewportSize({ width: 1366, height: 768 });
  await hq.screenshot({ path: path.join(OUT, 'hq-count-laptop1366.png') });
  await hq.evaluate(() => { document.documentElement.dataset.theme = 'dark'; SMGApp.render(); });
  await hq.screenshot({ path: path.join(OUT, 'hq-count-dark-laptop1366.png') });
  ok(!hqErr.filter(x => !/favicon|demo-data|Failed to load resource/.test(x)).length, '본사 화면 콘솔 오류 0건 ' + hqErr.join(' | '));

  await browser.close();
  server.close();
  if (fails.length) {
    console.error('\n실패 ' + fails.length + '건');
    process.exit(1);
  }
  console.log('\n모두 통과');
})().catch(err => { console.error(err); process.exit(1); });
