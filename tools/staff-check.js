/* 수원 직원 화면 레이아웃·클릭 검증. 연습 모드만 열고 Firebase 에는 접속하지 않습니다. */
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
    const rel = url === '/' ? 'staff.html' : url.replace(/^\/+/, '');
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

async function boot(page, url) {
  const hits = [];
  page.on('request', req => hits.push(req.url()));
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.SMGStaff && window.SMGStaff.ready);
  await page.evaluate(() => window.SMGStaff.ready);
  await page.waitForTimeout(80);
  return { hits, errors };
}

async function audit(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const W = doc.clientWidth;
    const offenders = [];
    document.querySelectorAll('button, .badge, .ipchip, .iptile, .stat, .tab, .n, h2, .store, .suwon-badge, td, th, .dirbtn').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      if (r.right > W + 1.5 || r.left < -1.5) offenders.push('가로넘침 ' + (el.innerText || el.className || el.tagName).replace(/\s+/g, ' ').slice(0, 40) + ' @' + Math.round(r.right));
      const st = getComputedStyle(el);
      if (st.textOverflow === 'ellipsis' || ((st.overflowX === 'hidden' || st.overflowX === 'clip') && el.scrollWidth > el.clientWidth + 2 && st.whiteSpace === 'nowrap')) {
        offenders.push('잘림 ' + (el.innerText || '').replace(/\s+/g, ' ').slice(0, 40));
      }
      if (el.tagName === 'BUTTON' && r.height + 0.5 < 44) offenders.push('작은버튼 ' + (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').slice(0, 24) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    });
    document.querySelectorAll('img.logo').forEach(img => {
      const r = img.getBoundingClientRect();
      if (r.width < 2 || !img.naturalWidth) return;
      const want = img.naturalWidth / img.naturalHeight;
      const got = r.width / r.height;
      if (Math.abs(got - want) > 0.03) offenders.push('로고잘림 비율 ' + got.toFixed(3) + '/' + want.toFixed(3));
      if (img.clientWidth + 1 < img.naturalWidth && img.clientHeight + 1 < img.naturalHeight && Math.abs(img.clientWidth / img.clientHeight - want) > 0.03) offenders.push('로고박스');
    });
    return { sw: doc.scrollWidth, W, offenders: offenders.slice(0, 8) };
  });
}

async function shot(page, name) {
  const file = path.join(OUT, name + '.png');
  await page.screenshot({ path: file });
  console.log('SHOT', file);
}

async function main() {
  const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  ok(appJs.includes("const APP_VERSION = '2026-12-16 10:38'"), '온인터앱 v160 버전 문자열 유지');
  ok(appJs.includes('주술회전'), '온인터앱 본문 유지');
  ok(sw.includes("const SW_VERSION = 'v160'"), 'sw.js v160 유지');

  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });

  const layout = await browser.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1 });
  const live = await boot(layout, base + '/staff.html?local=1#stock');
  ok(!live.hits.some(u => /firebase|googleapis|gstatic|firestore/i.test(u)), '연습 화면이 Firebase 에 접속하지 않음 ' + live.hits.filter(u => /firebase|googleapis|gstatic/i.test(u)).join(' '));
  ok(!live.errors.length, '콘솔 오류 없음 ' + live.errors.join(' | '));
  ok(await layout.locator('#app .suwon-badge').innerText() === '수원', '헤더에 수원 배지');
  ok((await layout.locator('#app .brand img').getAttribute('src')) === 'logo.png', '밝은 배경용 SMG STORE 로고');
  ok((await layout.locator('#app .brand').innerText()).trim() === '수원', '로고 옆에는 수원 배지만');
  ok((await layout.title()).includes('수원'), '페이지 제목에 수원');

  const views = [[430, 932], [768, 1024], [1024, 768], [1280, 720], [1366, 768], [1440, 900], [1536, 864], [1920, 1080], [2560, 1440]];
  const tabs = ['stock', 'move', 'in'];
  for (const [w, h] of views) {
    for (const zoom of [1, 1.25, 1.5]) {
      await layout.setViewportSize({ width: Math.max(280, Math.round(w / zoom)), height: Math.max(520, Math.round(h / zoom)) });
      for (const font of [0, 1, 2, 3, 4]) {
        for (const tab of tabs) {
          await layout.evaluate(({ font, tab }) => { window.SMGStaff.setZoom(font); window.SMGStaff.setTab(tab); }, { font, tab });
          await layout.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
          const a = await audit(layout);
          ok(a.sw <= a.W + 1 && !a.offenders.length, `레이아웃 ${w}x${h} 확대 ${zoom} 글자 ${font + 1} ${tab} sw ${a.sw}/${a.W} ${a.offenders.join('; ')}`);
        }
      }
    }
  }

  async function frame(page, w, h, tab) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(tab => { window.SMGStaff.setZoom(1); window.SMGStaff.setTab(tab); window.scrollTo(0, 0); }, tab);
    await page.waitForTimeout(40);
  }
  await frame(layout, 430, 932, 'stock');
  await shot(layout, 'staff-stock-iphone430');
  await frame(layout, 1440, 900, 'stock');
  await shot(layout, 'staff-stock-desktop1440');
  await frame(layout, 430, 932, 'move');
  await layout.locator('.card-p', { hasText: '컬러 소프트 키링' }).click();
  await layout.evaluate(() => { window.SMGStaff.state.qty = '5'; window.SMGStaff.render(); });
  await layout.locator('#mPanel').scrollIntoViewIfNeeded();
  await shot(layout, 'staff-move-iphone430');
  await frame(layout, 1440, 900, 'move');
  await layout.locator('.card-p', { hasText: '컬러 소프트 키링' }).click();
  await layout.evaluate(() => { window.SMGStaff.state.qty = '5'; window.SMGStaff.render(); window.scrollTo(0, 0); });
  await shot(layout, 'staff-move-desktop1440');
  await frame(layout, 430, 932, 'in');
  await shot(layout, 'staff-in-iphone430');
  await frame(layout, 1440, 900, 'in');
  await shot(layout, 'staff-in-desktop1440');
  await frame(layout, 1366, 768, 'stock');
  const laptopAlign = await layout.evaluate(() => {
    const mid = r => r.top + r.height / 2;
    const input = document.getElementById('sQ').getBoundingClientRect();
    const clear = document.getElementById('sClear').getBoundingClientRect();
    const logo = document.querySelector('#app .brand .logo').getBoundingClientRect();
    const badge = document.querySelector('#app .suwon-badge').getBoundingClientRect();
    const fsz = document.querySelector('#fsz button').getBoundingClientRect();
    const heads = [...document.querySelectorAll('.listhead span')].slice(2, 5).map(el => el.getBoundingClientRect());
    const nums = [...document.querySelectorAll('.row .n')].slice(0, 3).map(el => el.getBoundingClientRect());
    const edit = document.querySelector('.editbtn').getBoundingClientRect();
    const cols = heads.map((h, i) => Math.abs(h.left - nums[i].left) < 4 && Math.abs(h.right - nums[i].right) < 4);
    return {
      search: Math.abs(input.height - clear.height) < 2 && Math.abs(mid(input) - mid(clear)) < 2 && clear.height <= 52,
      oneLine: document.getElementById('sClear').scrollHeight <= document.getElementById('sClear').clientHeight + 1,
      header: Math.abs(mid(logo) - mid(badge)) < 2 && Math.abs(mid(logo) - mid(fsz)) < 2 && Math.abs(logo.height - 44) < 1.5 && Math.abs(badge.height - 44) < 1.5 && Math.abs(fsz.height - 44) < 1.5,
      cols: cols.every(Boolean),
      editLine: Math.abs(mid(edit) - mid(nums[0])) < 8
    };
  });
  ok(laptopAlign.search && laptopAlign.oneLine, '노트북 검색창과 검색 지우기 높이가 같음');
  ok(laptopAlign.header, '노트북 로고·수원 배지·글자 버튼 높이와 세로 중앙이 같음');
  ok(laptopAlign.cols, '노트북 창고·매대·합계 머리글과 수량 칸이 같은 열');
  ok(laptopAlign.editLine, '노트북 고치기 버튼이 행과 같은 줄');
  await shot(layout, 'staff-stock-laptop1366');
  await frame(layout, 1366, 768, 'in');
  await shot(layout, 'staff-in-laptop1366');
  await frame(layout, 1366, 768, 'move');
  await layout.locator('.card-p', { hasText: '컬러 소프트 키링' }).click();
  await layout.evaluate(() => { window.SMGStaff.state.qty = '5'; window.SMGStaff.render(); window.scrollTo(0, 0); });
  await shot(layout, 'staff-move-laptop1366');
  await layout.screenshot({ path: path.join(OUT, 'staff-move-laptop1366-full.png'), fullPage: true });
  console.log('SHOT', path.join(OUT, 'staff-move-laptop1366-full.png'));
  await layout.locator('#moveExcelCard').scrollIntoViewIfNeeded();
  await layout.locator('#moveExcelCard').screenshot({ path: path.join(OUT, 'staff-move-excel-laptop1366.png') });
  console.log('SHOT', path.join(OUT, 'staff-move-excel-laptop1366.png'));
  await layout.mouse.move(0, 0);
  const pairW = await layout.evaluate(() => {
    const bg = id => getComputedStyle(document.getElementById(id)).backgroundColor;
    const fg = id => getComputedStyle(document.getElementById(id)).color;
    const flat = s => String(s || '').replace(/\s+/g, ' ');
    const zone = document.getElementById('moveZone');
    const groups = [...zone.querySelectorAll('.dirgroup')].map(g => g.dataset.dir);
    const go = document.getElementById('doMove');
    return {
      groups: groups.join(','),
      wParent: document.getElementById('upW2s').parentElement === document.getElementById('pullSample').parentElement,
      sParent: document.getElementById('upS2w').parentElement === document.getElementById('backSample').parentElement,
      wBefore: !!(document.getElementById('upW2s').parentElement.compareDocumentPosition(document.getElementById('upS2w').parentElement) & Node.DOCUMENT_POSITION_FOLLOWING),
      upDiff: bg('upW2s') !== bg('upS2w'),
      subDiff: bg('pullSample') !== bg('backSample'),
      wSubNotFill: bg('pullSample') !== bg('upW2s') && fg('pullSample') !== fg('upW2s'),
      sSubNotFill: bg('backSample') !== bg('upS2w') && fg('backSample') !== fg('upS2w'),
      goMatch: bg('doMove') === bg('upW2s'),
      goText: flat(go.innerText),
      zone: zone.dataset.kind,
      hint: flat(document.getElementById('moveDropHint').innerText),
      dirOn: document.querySelector('[data-dir="w2s"].dirbtn').classList.contains('on') && !document.querySelector('[data-dir="s2w"].dirbtn').classList.contains('on')
    };
  });
  ok(pairW.groups === 'w2s,s2w' && pairW.wParent && pairW.sParent && pairW.wBefore, '엑셀 올리기와 양식이 방향별로 붙어 있음');
  ok(pairW.upDiff && pairW.subDiff && pairW.wSubNotFill && pairW.sSubNotFill, '반대 방향은 다른 색, 양식은 같은 계열의 연한 버튼');
  ok(pairW.goMatch && pairW.goText.includes('창고 → 매대') && pairW.zone === 'w2s' && pairW.hint.includes('창고 → 매대') && pairW.dirOn, '직접 옮기기·드롭존이 창고 → 매대 색과 같음');
  await layout.click('[data-dir="s2w"]');
  await layout.locator('#mPanel').screenshot({ path: path.join(OUT, 'staff-move-direct-s2w-laptop1366.png') });
  console.log('SHOT', path.join(OUT, 'staff-move-direct-s2w-laptop1366.png'));
  await layout.locator('#moveExcelCard').scrollIntoViewIfNeeded();
  await layout.locator('#moveExcelCard').screenshot({ path: path.join(OUT, 'staff-move-excel-s2w-laptop1366.png') });
  console.log('SHOT', path.join(OUT, 'staff-move-excel-s2w-laptop1366.png'));
  await layout.mouse.move(0, 0);
  const pairS = await layout.evaluate(() => {
    const bg = id => getComputedStyle(document.getElementById(id)).backgroundColor;
    const zone = document.getElementById('moveZone');
    return {
      goMatch: bg('doMove') === bg('upS2w'),
      goNotW: bg('doMove') !== bg('upW2s'),
      goText: document.getElementById('doMove').innerText,
      zone: zone.dataset.kind,
      hint: document.getElementById('moveDropHint').innerText,
      border: getComputedStyle(zone).borderTopColor,
      upBorder: getComputedStyle(document.getElementById('upS2w')).borderTopColor
    };
  });
  ok(pairS.goMatch && pairS.goNotW && pairS.goText.includes('매대 → 창고') && pairS.zone === 's2w' && pairS.hint.includes('매대 → 창고'), '매대 → 창고를 고르면 실행 버튼과 드롭존이 파랑');
  ok(pairS.border === pairS.upBorder, '드롭존 테두리 색이 매대 → 창고 버튼과 같음');
  const [backDl] = await Promise.all([
    layout.waitForEvent('download'),
    layout.click('#backSample')
  ]);
  ok(backDl.suggestedFilename() === '샘플_매대되돌리기양식.xlsx', '매대→창고 양식 파일 이름');
  ok(await layout.evaluate(() => document.getElementById('moveZone').dataset.kind) === 's2w', '매대→창고 양식을 받으면 드롭 방향도 매대 → 창고');
  const [pullBack] = await Promise.all([
    layout.waitForEvent('download'),
    layout.click('#pullSample')
  ]);
  ok(pullBack.suggestedFilename() === '샘플_매대양식.xlsx', '창고→매대 양식 파일 이름');
  ok(await layout.evaluate(() => {
    const bg = id => getComputedStyle(document.getElementById(id)).backgroundColor;
    return document.getElementById('moveZone').dataset.kind === 'w2s' && bg('doMove') === bg('upW2s');
  }), '창고→매대 양식을 받으면 방향이 청록으로 돌아옴');
  await frame(layout, 430, 932, 'move');
  await layout.locator('.card-p', { hasText: '컬러 소프트 키링' }).click();
  await layout.evaluate(() => { window.SMGStaff.state.qty = '5'; window.SMGStaff.render(); });
  await layout.screenshot({ path: path.join(OUT, 'staff-move-iphone430-full.png'), fullPage: true });
  console.log('SHOT', path.join(OUT, 'staff-move-iphone430-full.png'));
  await layout.locator('#moveExcelCard').scrollIntoViewIfNeeded();
  await layout.locator('#moveExcelCard').screenshot({ path: path.join(OUT, 'staff-move-excel-iphone430.png') });
  console.log('SHOT', path.join(OUT, 'staff-move-excel-iphone430.png'));
  await frame(layout, 1366, 768, 'in');
  await layout.screenshot({ path: path.join(OUT, 'staff-in-laptop1366-full.png'), fullPage: true });
  await layout.locator('#upBtn').locator('xpath=ancestor::div[contains(@class,"card")]').screenshot({ path: path.join(OUT, 'staff-in-excel-laptop1366.png') });
  console.log('SHOT', path.join(OUT, 'staff-in-excel-laptop1366.png'));
  await frame(layout, 1366, 768, 'stock');
  await layout.locator('#upOn').locator('xpath=ancestor::div[contains(@class,"card")]').screenshot({ path: path.join(OUT, 'staff-stock-excel-laptop1366.png') });
  console.log('SHOT', path.join(OUT, 'staff-stock-excel-laptop1366.png'));
  await layout.screenshot({ path: path.join(OUT, 'staff-stock-laptop1366-full.png'), fullPage: true });

  const login = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const loginNet = await boot(login, base + '/staff.html?login=1');
  ok(!loginNet.hits.some(u => /firebase|googleapis|gstatic|firestore/i.test(u)), '로그인 화면도 Firebase 에 접속하지 않음');
  ok(await login.locator('#login .suwon-badge').isVisible(), '로그인 화면에 수원');
  ok(await login.locator('#login img').getAttribute('src') === 'logo.png', '로그인 화면에 밝은 배경용 SMG STORE 로고');
  ok((await login.locator('#login .brand').innerText()).trim() === '수원', '로그인 로고 옆에는 수원 배지만');
  for (const [w, h] of [[430, 932], [768, 1024], [1024, 768], [1440, 900]]) {
    for (const zoom of [1, 1.25, 1.5]) {
      await login.setViewportSize({ width: Math.max(280, Math.round(w / zoom)), height: Math.max(520, Math.round(h / zoom)) });
      for (const font of [0, 1, 2, 3, 4]) {
        await login.evaluate(font => window.SMGStaff.setZoom(font), font);
        const a = await audit(login);
        ok(a.sw <= a.W + 1 && !a.offenders.length, `로그인 로고 ${w}x${h} 확대 ${zoom} 글자 ${font + 1} sw ${a.sw}/${a.W} ${a.offenders.join('; ')}`);
      }
    }
  }
  await login.evaluate(() => window.SMGStaff.setZoom(1));
  await login.setViewportSize({ width: 1440, height: 900 });
  await shot(login, 'staff-login-desktop1440');
  await login.setViewportSize({ width: 1366, height: 768 });
  await shot(login, 'staff-login-laptop1366');
  const loginColors = await login.evaluate(() => {
    const pri = getComputedStyle(document.getElementById('loginBtn'));
    const quiet = getComputedStyle(document.getElementById('practiceBtn'));
    return { priBg: pri.backgroundColor, quietBg: quiet.backgroundColor, priBd: pri.borderTopColor, quietBd: quiet.borderTopColor };
  });
  ok(loginColors.priBg !== loginColors.quietBg && loginColors.priBd !== loginColors.quietBd, '로그인과 연습 화면 버튼 색이 다름');
  await login.hover('#practiceBtn');
  await shot(login, 'staff-login-practice-hover-laptop1366');
  await login.setViewportSize({ width: 430, height: 932 });
  await shot(login, 'staff-login-iphone430');
  await login.close();

  const page = await browser.newPage({ viewport: { width: 430, height: 932 } });
  const flowNet = await boot(page, base + '/staff.html?local=1#stock');
  ok(!flowNet.errors.length, '동작 화면 오류 없음 ' + flowNet.errors.join(' | '));

  const before = await page.evaluate(() => {
    const wh = +document.getElementById('statWh').innerText.replace(/[^\d-]/g, '');
    const shelf = +document.getElementById('statShelf').innerText.replace(/[^\d-]/g, '');
    const total = +document.getElementById('statTotal').innerText.replace(/[^\d-]/g, '');
    return { wh, shelf, total, sum: wh + shelf === total };
  });
  ok(before.sum && before.total > 0, '매장 실재고 = 창고 + 매대 (' + before.wh + '+' + before.shelf + '=' + before.total + ')');

  await page.locator('#sIp .ipchip', { hasText: '주술회전' }).click();
  const jjkN = await page.evaluate(() => window.SMGStaff.products().filter(p => p.ip === '주술회전').length);
  ok((await page.locator('#sCount').innerText()).includes(String(jjkN) + '개'), '주술회전 필터 ' + jjkN + '개');
  await page.locator('#sIp .ipchip', { hasText: '전체' }).click();
  await page.fill('#sQ', '스트');
  await page.waitForTimeout(30);
  ok((await page.locator('#rows').innerText()).includes('스트랩'), '한 글자씩 바로 검색');
  await page.fill('#sQ', '스트랩키');
  ok((await page.locator('#rows').innerText()).includes('이니셜 스트랩 키링'), '띄어쓰기 없이 긴 이름 일부 검색');
  ok(!(await page.locator('#rows').innerText()).includes('엽서 세트') || (await page.locator('#rows .row').count()) < 5, '검색이 목록을 줄임');
  await page.click('#sClear');
  ok((await page.locator('#sQ').inputValue()) === '', '검색 지우기');

  await page.locator('.row .nm', { hasText: '컬러 소프트 키링' }).click();
  await page.waitForFunction(() => location.hash === '#move');
  const start = await page.evaluate(() => {
    const p = window.SMGStaff.products().find(x => x.name === '컬러 소프트 키링');
    return Object.assign({ id: p.id }, window.SMGStaff.bins(p.id));
  });
  ok(start.wh === 18 && start.shelf === 5, '컬러 소프트 키링 창고 18 매대 5');
  await page.click('#doMove');
  let now = await page.evaluate(id => window.SMGStaff.bins(id), start.id);
  ok(now.wh === 17 && now.shelf === 6 && now.total === start.total, '창고 → 매대 1개, 합계 유지');
  await page.locator('#mLog').getByRole('button', { name: '되돌리기' }).click();
  now = await page.evaluate(id => window.SMGStaff.bins(id), start.id);
  ok(now.wh === 18 && now.shelf === 5, '옮기기 되돌리기');

  await page.click('[data-dir="s2w"]');
  await page.click('#doMove');
  now = await page.evaluate(id => window.SMGStaff.bins(id), start.id);
  ok(now.wh === 19 && now.shelf === 4 && now.total === 23, '매대 → 창고 1개');
  await page.locator('#mLog').getByRole('button', { name: '되돌리기' }).click();

  await page.click('[data-dir="w2s"]');
  for (let i = 0; i < 2; i++) await page.click('[data-add="10"]');
  await page.click('[data-add="5"]');
  await page.click('[data-pm="-1"]');
  ok((await page.locator('#qIn').inputValue()) === '25', '수량 25');
  ok((await page.locator('#mPanel .warnbox').innerText()).includes('18개뿐'), '재고보다 많아도 경고만');
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; });
  await page.setViewportSize({ width: 430, height: 932 });
  await page.locator('#mPanel .warnbox').scrollIntoViewIfNeeded();
  await shot(page, 'staff-move-warn-iphone430');
  await page.setViewportSize({ width: 1440, height: 900 });
  await shot(page, 'staff-move-warn-desktop1440');
  await page.click('#doMove');
  now = await page.evaluate(id => window.SMGStaff.bins(id), start.id);
  ok(now.wh === -7 && now.shelf === 30 && now.total === 23, '부족한 수량도 막지 않고 창고 -7');
  await page.locator('#mLog').getByRole('button', { name: '되돌리기' }).click();
  now = await page.evaluate(id => window.SMGStaff.bins(id), start.id);
  ok(now.wh === 18 && now.shelf === 5, '과다 이동도 되돌리기');

  await page.evaluate(() => window.SMGStaff.setTab('stock'));
  await page.fill('#sQ', '듀얼 아크릴');
  await page.locator('.editbtn').first().click();
  await page.fill('#eName', '듀얼 아크릴 스탠드 수원');
  await page.locator('#eOpts input').first().fill('수원엘런');
  await page.fill('#eWh', '-2');
  await page.click('[data-save]');
  ok((await page.locator('#rows').innerText()).includes('듀얼 아크릴 스탠드 수원'), '이름 바꾸기');
  ok((await page.locator('#eOpts').count()) === 0, '고치기 창 닫힘');
  const renamed = await page.evaluate(() => {
    const p = window.SMGStaff.products().find(x => x.id === 'aot12');
    return { name: p.name, opt: (p.options[0] || {}).name, bins: window.SMGStaff.bins('aot12') };
  });
  ok(renamed.name === '듀얼 아크릴 스탠드 수원' && renamed.opt === '수원엘런' && renamed.bins.wh === -2, '옵션 이름과 마이너스 창고 저장');

  await page.fill('#sQ', '멀티 클리너');
  await page.locator('.editbtn').first().click();
  await page.click('[data-del]');
  ok((await page.locator('#rows').innerText()).includes('찾는 상품이 없어요'), '상품 지우기');
  await page.evaluate(() => window.SMGStaff.setTab('move'));
  await page.locator('#mLog').getByRole('button', { name: '되돌리기' }).first().click();
  const restored = await page.evaluate(() => window.SMGStaff.products().some(p => p.name === '멀티 클리너'));
  ok(restored, '지운 상품 되돌리기');

  await page.evaluate(() => window.SMGStaff.setTab('in'));
  const whBeforeIn = await page.evaluate(() => +document.getElementById('statWh').innerText.replace(/[^\d-]/g, ''));
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#inSample')
  ]);
  const samplePath = path.join(OUT, 'sample-in.xlsx');
  await download.saveAs(samplePath);
  ok(download.suggestedFilename() === '샘플_실입고양식.xlsx', '실입고 샘플 파일 이름');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.click('#upBtn')
  ]);
  await chooser.setFiles(samplePath);
  await page.waitForSelector('#inResult .okbox');
  const whAfterIn = await page.evaluate(() => +document.getElementById('statWh').innerText.replace(/[^\d-]/g, ''));
  ok(whAfterIn === whBeforeIn + 3, '샘플 실입고를 다시 올리면 창고 +3 (' + whBeforeIn + '→' + whAfterIn + ')');
  await page.locator('#inHist').getByRole('button', { name: '이 파일 통째로 취소' }).click();
  const whUndone = await page.evaluate(() => +document.getElementById('statWh').innerText.replace(/[^\d-]/g, ''));
  ok(whUndone === whBeforeIn, '입고 파일 통째로 취소');
  await page.locator('#inHist').getByRole('button', { name: '다시 적용하기' }).click();
  const whRedo = await page.evaluate(() => +document.getElementById('statWh').innerText.replace(/[^\d-]/g, ''));
  ok(whRedo === whBeforeIn + 3, '입고 파일 다시 적용');

  const weird = await page.evaluate(async () => {
    const rows = [
      ['비고', '상품이름', '기타', '받은수량', '코드'],
      ['박스 파손', '없는신상품', '메모', 4, '8805550000007'],
      ['', '컬러 소프트 키링', '', '', ''],
      ['', '컬러 소프트 키링', '', 0, '']
    ];
    const bytes = await SMGStaff.xlsx.write([{ name: '메모', rows }]);
    return Array.from(bytes);
  });
  const weirdPath = path.join(OUT, 'weird.xlsx');
  fs.writeFileSync(weirdPath, Buffer.from(weird));
  const whWeirdBefore = await page.evaluate(() => +document.getElementById('statWh').innerText.replace(/[^\d-]/g, ''));
  const [chooser2] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.click('#upBtn')
  ]);
  await chooser2.setFiles(weirdPath);
  await page.waitForSelector('#inResult .warnbox');
  const warnText = await page.locator('#inResult .warnbox').innerText();
  ok(warnText.includes('못 찾았어요') && warnText.includes('비어'), '없는 바코드·빈 수량도 막지 않고 경고');
  const created = await page.evaluate(() => window.SMGStaff.products().some(p => p.barcode === '8805550000007'));
  ok(created, '없는 바코드는 새 상품으로 등록');
  const whWeird = await page.evaluate(() => +document.getElementById('statWh').innerText.replace(/[^\d-]/g, ''));
  ok(whWeird === whWeirdBefore + 4, '새 상품 수량만 창고에 반영');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; });
  await page.locator('#inHist').scrollIntoViewIfNeeded();
  await page.locator('#inHist').screenshot({ path: path.join(OUT, 'staff-in-hist-laptop1366.png') });
  console.log('SHOT', path.join(OUT, 'staff-in-hist-laptop1366.png'));
  await page.locator('#inHist').getByRole('button', { name: '열 다시 고르기' }).first().click();
  ok(await page.locator('#inHist .btn.pickon').count() >= 3, '지금 읽는 바코드·이름·수량 열이 연한 색으로 보여요');
  const picked = await page.evaluate(() => [...document.querySelectorAll('#inHist .btn.pickon')].map(b => b.innerText));
  ok(picked.includes('코드') && picked.includes('상품이름') && picked.includes('받은수량'), '고른 열이 코드·상품이름·받은수량');
  await page.locator('#inHist .pick').screenshot({ path: path.join(OUT, 'staff-in-cols-laptop1366.png') });
  console.log('SHOT', path.join(OUT, 'staff-in-cols-laptop1366.png'));
  await page.locator('#inHist').getByRole('button', { name: '열 다시 고르기' }).first().click();
  await page.locator('#inHist').getByRole('button', { name: /문제 줄만 지우기/ }).click();
  const afterProblems = await page.evaluate(() => ({
    has: window.SMGStaff.products().some(p => p.barcode === '8805550000007'),
    wh: +document.getElementById('statWh').innerText.replace(/[^\d-]/g, '')
  }));
  ok(!afterProblems.has && afterProblems.wh === whWeirdBefore, '문제 줄만 지우면 새 상품과 수량이 되돌아감');

  await page.fill('#manBc', '');
  await page.fill('#manName', '직접 올린 키링');
  await page.fill('#manQty', '');
  await page.fill('#manMemo', '빈 수량');
  await page.click('#manGo');
  ok((await page.locator('#inResult').innerText()).includes('비어'), '직접 입력의 빈 수량도 저장');
  ok(await page.evaluate(() => window.SMGStaff.products().some(p => p.name === '직접 올린 키링')), '직접 입력으로 상품 등록');

  await page.evaluate(() => window.SMGStaff.setTab('move'));
  const [pullDl] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#pullSample')
  ]);
  ok(pullDl.suggestedFilename() === '샘플_매대양식.xlsx', '매대 양식 이름');
  const pullPath = path.join(OUT, 'sample-pull.xlsx');
  await pullDl.saveAs(pullPath);
  await page.evaluate(() => window.SMGStaff.setTab('move'));
  const shelfBefore = await page.evaluate(() => +document.getElementById('statShelf').innerText.replace(/[^\d-]/g, ''));
  const [chooser3] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.click('#upW2s')
  ]);
  await chooser3.setFiles(pullPath);
  await page.waitForSelector('#moveResult .okbox, #moveResult .warnbox');
  const shelfAfter = await page.evaluate(() => +document.getElementById('statShelf').innerText.replace(/[^\d-]/g, ''));
  ok(shelfAfter === shelfBefore + 2, '매대 양식을 다시 올리면 매대 +2');
  const totalSame = await page.evaluate(() => {
    const wh = +document.getElementById('statWh').innerText.replace(/[^\d-]/g, '');
    const shelf = +document.getElementById('statShelf').innerText.replace(/[^\d-]/g, '');
    const total = +document.getElementById('statTotal').innerText.replace(/[^\d-]/g, '');
    return wh + shelf === total;
  });
  ok(totalSame, '엑셀로 옮겨도 실재고 합계는 창고+매대');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; });
  await page.locator('#moveHist').scrollIntoViewIfNeeded();
  await page.locator('#moveHist').screenshot({ path: path.join(OUT, 'staff-move-hist-laptop1366.png') });
  console.log('SHOT', path.join(OUT, 'staff-move-hist-laptop1366.png'));
  const moveBadge = await page.evaluate(() => {
    const b = document.querySelector('#moveHist .b-w2s');
    const undo = document.querySelector('#moveHist .btn.warn');
    if (!b || !undo) return null;
    const bb = getComputedStyle(b), ub = getComputedStyle(undo);
    return { text: b.innerText, bColor: bb.color, uColor: ub.color, diff: bb.color !== ub.color && bb.backgroundColor !== ub.backgroundColor };
  });
  ok(!!moveBadge && moveBadge.text.includes('창고 → 매대') && moveBadge.diff, '옮긴 기록에 방향 색이 있고 되돌리기는 그 색과 다름');

  const keyBefore = await page.evaluate(() => localStorage.getItem('smg-staff-practice-v1'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(() => window.SMGStaff.ready);
  const keyAfter = await page.evaluate(() => localStorage.getItem('smg-staff-practice-v1'));
  const still = await page.evaluate(() => window.SMGStaff.products().some(p => p.name === '듀얼 아크릴 스탠드 수원' && (p.options[0] || {}).name === '수원엘런'));
  ok(!!keyBefore && keyBefore === keyAfter && still, '새로고침 후에도 이름·옵션·기록이 남음');
  ok(!flowNet.hits.some(u => /firebase|googleapis|gstatic|firestore/i.test(u)), '동작 중에도 Firebase 접속 없음');

  await browser.close();
  server.close();
  if (fails.length) {
    console.error('FAILED', fails.length);
    fails.forEach(f => console.error(' -', f));
    process.exit(1);
  }
  console.log('ALL PASSED');
}

main().catch(err => { console.error(err); process.exit(1); });
