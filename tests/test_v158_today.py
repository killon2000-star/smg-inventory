# -*- coding: utf-8 -*-
"""온인터앱 v158: 오늘은 아직 마감 전 → 데이터 없는 날짜에서 빼고, 오늘 하루만 골랐으면 마지막 매출 날짜 기준. 미리보기만."""
import json, os, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = Path(os.environ.get('APP_DIR') or Path(__file__).resolve().parents[1])
LABEL = os.environ.get('LABEL', 'after')
OUT = Path('/workspace/v158-today'); SHOT = OUT / 'shots'; SHOT.mkdir(parents=True, exist_ok=True)
CHROME = '/opt/google/chrome/chrome'
PORT = int(os.environ.get('PORT', '8812'))
BASE = f'http://127.0.0.1:{PORT}/index.html?demo=1'
NOW = '2026-12-09T05:04:00+09:00'
rows = []
# 시계를 2026-12-09 05:04(한국)로 고정 (타이머는 그대로 두어 앱 시작이 멈추지 않게)
FAKE = '''(() => { const fixed = Date.parse('%s'); const Real = Date; const off = fixed - Real.now();
  class D extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); } static now() { return Real.now() + off; } }
  window.Date = D; })();''' % NOW

def rec(group, name, ok, note=''):
    rows.append({'group': group, 'name': name, 'status': '통과' if ok else '실패', 'note': note})
    print(('OK  ' if ok else 'FAIL'), group, '|', name, '|', note)
    return ok

def start_server():
    proc = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=str(APP), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        s = socket.socket(); s.settimeout(0.2)
        try:
            s.connect(('127.0.0.1', PORT)); s.close(); return proc
        except Exception:
            time.sleep(0.1)
    raise RuntimeError('server')

def block_live(page):
    page.route('**/*', lambda route: route.abort() if any(x in route.request.url for x in [
        'firestore.googleapis.com', 'firebaseinstallations.googleapis.com', 'identitytoolkit.googleapis.com',
        'securetoken.googleapis.com', 'firebaseio.com']) else route.continue_())

SETUP = """(opt) => {
  const A = SMGApp, S = A.S;
  const su = S.sales.suwon ||= {};
  const src = (((su['2026-10'] || {}).days) || {})['28'] || { s: 887600, p: 41, q: 73 };
  const up = { at: '2026-12-08T20:03:00.000Z', by: '유명훈', co: '온인터내셔널', file: '매출리포트-261209050100.zip' };
  const dec = su['2026-12'] = { days: {} };
  for (let i = 1; i <= 8; i++) dec.days[String(i).padStart(2, '0')] = { s: src.s || 887600, p: src.p || 41, q: src.q || 73, ip: src.ip || {}, pr: src.pr || {}, up };
  if (opt.todayData) dec.days['09'] = { s: 100000, p: 5, q: 8, ip: {}, pr: {}, up };
  for (const st of Object.keys(S.sales)) if (st !== 'suwon') { /* 다른 매장은 그대로 */ }
  S.stores = ['suwon'];
  S.ui.salesPeriod = { preset: 'today' };
  S.ui.drawer = null;
  S.view = 'sales';
  A.render();
  window.scrollTo(0, 0);
}"""

READ = """() => {
  const txt = el => el ? el.innerText.replace(/\\s+/g, ' ').trim() : '';
  const toss = document.getElementById('tossStatus');
  const grand = document.querySelector('.card.grand');
  const tiles = [...document.querySelectorAll('.tiles .tile')].map(txt).join(' || ');
  const note = document.getElementById('salesBasisNote');
  const cal = [...document.querySelectorAll('.toss-cell.today')].map(c => c.className + ' :: ' + txt(c));
  return { toss: txt(toss), grand: txt(grand), tiles, note: txt(note), cal, body: document.body.innerText.replace(/\\s+/g, ' ') };
}"""

def overflow(page):
    return page.evaluate("""() => { const el = document.documentElement; return { sw: el.scrollWidth, cw: el.clientWidth, over: el.scrollWidth > el.clientWidth + 2 }; }""")

DEVICES = [('iPhone430', 430, 932), ('TabPortrait', 800, 1280), ('TabLandscape', 1280, 800), ('PC1366', 1366, 768), ('PC1920', 1920, 1080)]

def main():
    proc = start_server()
    result = {}
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME if Path(CHROME).exists() else None)
            for name, w, h in DEVICES:
                ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if w < 500 else 1, timezone_id='Asia/Seoul', locale='ko-KR')
                page = ctx.new_page(); block_live(page)
                page.add_init_script(FAKE)
                page.goto(BASE, wait_until='domcontentloaded', timeout=60000)
                page.wait_for_function("() => window.SMGApp && window.SMGApp.S && window.SMGApp.S.ready && window.SMGApp.S.user", timeout=90000)
                page.evaluate(SETUP, {'todayData': False})
                page.wait_for_timeout(500)
                r = page.evaluate(READ)
                ov = overflow(page)
                if name == 'iPhone430':
                    page.screenshot(path=str(SHOT / f'{LABEL}_sales_iPhone430.png'), full_page=True)
                    for sel, nm in [('#tossStatus', 'toss'), ('.card.grand', 'grand')]:
                        try:
                            el = page.locator(sel).first
                            if el.count(): el.screenshot(path=str(SHOT / f'{LABEL}_{nm}_iPhone430.png'), timeout=8000)
                        except Exception as e:
                            print('shot skip', nm, str(e)[:80])
                result[name] = {'toss': r['toss'][:600], 'grand': r['grand'][:300], 'note': r['note'], 'cal': r['cal'], 'over': ov}
                miss_today = ('12/09 (수) · 오늘' in r['toss']) or ('데이터 없는 날짜 1일' in r['toss'])
                rec(name, '토스 현황: 오늘(12/09)을 데이터 없는 날짜로 세지 않음', not miss_today, r['toss'][:260])
                rec(name, '총매출: ▼100% 없음', '100.0%' not in r['grand'] or '▼' not in r['grand'], r['grand'][:220])
                rec(name, '총매출: 12/08(화) 기준 표시', '12/08(화) 기준' in r['grand'], r['grand'][:220])
                rec(name, '가로 넘침 없음', not ov['over'], str(ov))
                if name == 'iPhone430':
                    # 오늘 자료가 있는 경우
                    page.evaluate(SETUP, {'todayData': True}); page.wait_for_timeout(400)
                    r2 = page.evaluate(READ)
                    page.screenshot(path=str(SHOT / f'{LABEL}_sales_todaydata_iPhone430.png'), full_page=True)
                    result['todayData'] = {'grand': r2['grand'][:300], 'note': r2['note'], 'toss': r2['toss'][:400]}
                    rec('오늘자료', '오늘 자료 있으면 오늘 (집계 중) 표시, 기준 이동 없음', '집계 중' in (r2['grand'] + r2['note'] + r2['toss']) and '12/08(화) 기준' not in r2['grand'], (r2['grand'] + ' | ' + r2['note'])[:300])
                    # 이번달 기간: 비교 기간도 어제까지
                    page.evaluate(SETUP, {'todayData': False})
                    page.evaluate("() => { SMGApp.S.ui.salesPeriod = { preset: 'thisMonth' }; SMGApp.render(); }"); page.wait_for_timeout(300)
                    r3 = page.evaluate(READ)
                    result['thisMonth'] = {'grand': r3['grand'][:300], 'note': r3['note']}
                    rec('이번달', '이번달 기간: 비교를 어제까지로 맞춤 안내', '12/08(화)까지' in r3['note'], r3['note'][:200] + ' | ' + r3['grand'][:160])
                    # 대표 자료 점검
                    chk = page.evaluate("""() => { SMGApp.S.view = 'admin'; SMGApp.S.ui.adminTab = 'check'; SMGApp.render(); return document.body.innerText.replace(/\\s+/g, ' '); }""")
                    page.wait_for_timeout(300)
                    chk = page.evaluate("() => document.body.innerText.replace(/\\s+/g, ' ')")
                    i = chk.find('매출 자료 점검')
                    seg = chk[i:i + 900] if i >= 0 else ''
                    result['check'] = seg
                    import re
                    m = re.search(r'2026-12.{0,160}', seg)
                    rec('자료점검', '대표 자료 점검 12월 줄에 9일(오늘) 없음', bool(m) and not re.search(r'(^|[ ,])0?9일', m.group(0).split('(데이터 없음)')[0] if '(데이터 없음)' in m.group(0) else ''), (m.group(0) if m else seg[:200]))
                    # 월말 마감 (이번 달)
                    page.evaluate("() => { SMGApp.S.view = 'mclose'; SMGApp.S.ui.closeYm = '2026-12'; SMGApp.render(); }"); page.wait_for_timeout(300)
                    mc = page.evaluate("() => document.body.innerText.replace(/\\s+/g, ' ')")
                    result['mclose'] = [x for x in re.findall(r'.{0,60}(?:자료 없음|집계 중|어제까지).{0,40}', mc)][:12]
                    rec('월말마감', '이번 달 월말 마감: 오늘 줄은 집계 중', '오늘 (집계 중)' in mc, ' / '.join(result['mclose'])[:400])
                ctx.close()
            browser.close()
    finally:
        proc.kill()
    (OUT / f'result_{LABEL}.json').write_text(json.dumps(result, ensure_ascii=False, indent=1))
    failed = sum(1 for r in rows if r['status'] != '통과')
    print('---'); print(f'{len(rows)-failed}/{len(rows)} 통과, 실패 {failed}')
    return 0 if failed == 0 else 1

if __name__ == '__main__':
    sys.exit(main())
