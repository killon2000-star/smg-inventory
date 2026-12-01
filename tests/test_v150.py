# -*- coding: utf-8 -*-
"""온인터앱 v150: 콜라보 분석 카테고리 연결. 미리보기만, 라이브 쓰기 없음."""
import json, os, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
ROOT = Path('/tmp/v150-collab-cat')
SHOT = ROOT / 'shots'
LOG = ROOT / 'logs'
SHOT.mkdir(parents=True, exist_ok=True)
LOG.mkdir(parents=True, exist_ok=True)
CHROME = '/opt/google/chrome/chrome'
PORT = 8794
BASE = f'http://127.0.0.1:{PORT}/index.html?demo=1'
rows = []

def rec(group, name, ok, note='', nums=None):
    item = {'group': group, 'name': name, 'status': '통과' if ok else '실패', 'note': note, 'nums': nums or {}}
    rows.append(item)
    print(('OK ' if ok else 'FAIL '), group, '|', name, '|', note, nums or '')
    return ok

def shot(page, name):
    p = SHOT / name
    page.screenshot(path=str(p), full_page=False)
    return str(p)

def start_server():
    proc = subprocess.Popen(
        [sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'],
        cwd=str(APP), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for _ in range(40):
        s = socket.socket(); s.settimeout(0.2)
        try:
            s.connect(('127.0.0.1', PORT)); s.close(); return proc
        except Exception:
            time.sleep(0.1)
        finally:
            try: s.close()
            except Exception: pass
    raise RuntimeError('server did not start')

def block_live(page):
    page.route('**/*', lambda route: route.abort() if any(s in route.request.url for s in [
        'firestore.googleapis.com', 'firebaseinstallations.googleapis.com',
        'identitytoolkit.googleapis.com', 'securetoken.googleapis.com',
        'www.googleapis.com/identitytoolkit', 'firebaseio.com',
    ]) else route.continue_())

def overflow_of(page):
    return page.evaluate("""() => {
      const el = document.documentElement;
      return { sw: el.scrollWidth, cw: el.clientWidth, pageOverflow: el.scrollWidth > el.clientWidth + 8 };
    }""")

def ready(page, timeout=90000):
    page.wait_for_function("() => window.SMGApp && window.SMGApp.S && window.SMGApp.S.ready && window.SMGApp.S.user", timeout=timeout)

def main():
    proc = start_server()
    failed = 0
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME if Path(CHROME).exists() else None)
            ctx = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
            page = ctx.new_page()
            block_live(page)
            page.goto(BASE, wait_until='domcontentloaded', timeout=60000)
            ready(page)
            rec('부팅', '미리보기 로그인됨', True, page.evaluate('() => SMGApp.S.mode'))

            unit = page.evaluate("""() => {
              const A = SMGApp;
              const aot = { ip: '진격의 거인 The Final Season', store: 'suwon', start: '2026-11-12', end: '2026-12-03' };
              const hq = { ip: '하이큐!! 쉬는시간', store: 'suwon', start: '2026-09-24', end: '2026-10-13' };
              const eva = { ip: '에반게리온 Light & Shadow', store: 'suwon', start: '2026-10-15', end: '2026-11-24' };
              const jjk = { ip: '주술회전 2 (MAPPA)', store: 'suwon', start: '2026-12-05', end: '2026-12-27' };
              const savedMp = { ip: '진격의 거인 The Final Season', cats: ['MP-진격의 거인'], store: 'suwon', start: '2026-11-12', end: '2026-12-03' };
              return {
                aotPlain: A.catMatch(aot, '진격의 거인'),
                aotMp: A.catMatch(aot, 'MP-진격의 거인'),
                aotNo: A.catMatch(aot, '에반게리온'),
                hqOk: A.catMatch(hq, '하이큐 쉬는시간'),
                hq10: A.catMatch(hq, '하이큐 10주년'),
                hqTcg: A.catMatch(hq, '하이큐 TCG'),
                evaOk: A.catMatch(eva, '에반게리온'),
                jjkShort: A.catMatch(jjk, '주술회전'),
                jjkMp: A.catMatch(jjk, 'MP-주술회전2'),
                savedMpToPlain: A.catMatch(savedMp, '진격의 거인'),
                label: A.catsLabel(aot),
                sw: (self.registration && self.registration.active) ? null : null
              };
            }""")
            rec('매칭', '진격의 거인 = 토스 실제 카테고리', unit['aotPlain'])
            rec('매칭', 'MP-진격의 거인 별칭도 허용', unit['aotMp'])
            rec('매칭', '에반게리온과는 섞지 않음', not unit['aotNo'])
            rec('매칭', '하이큐 쉬는시간은 그대로 맞음', unit['hqOk'])
            rec('매칭', '하이큐 10주년과 구분', not unit['hq10'])
            rec('매칭', '하이큐 TCG와 구분', not unit['hqTcg'])
            rec('매칭', '에반게리온 그대로 맞음', unit['evaOk'])
            rec('매칭', '주술회전 짧은 이름·MP 별칭', unit['jjkShort'] and unit['jjkMp'])
            rec('매칭', '예전에 MP로 저장해도 진격의 거인과 연결', unit['savedMpToPlain'])
            rec('매칭', '화면 라벨은 진격의 거인', unit['label'] == ['진격의 거인'], str(unit['label']))

            calc = page.evaluate("""() => {
              const A = SMGApp, S = A.S;
              const pid = 'AOT-TEST-1';
              S.products = (S.products || []).filter(p => p.id !== pid).concat([{ id: pid, name: '테스트 뱃지', ip: '진격의 거인', kind: '팝업', barcode: pid }]);
              A.indexProducts();
              S.moves = (S.moves || []).filter(m => m.pid !== pid);
              S.moves.push({ id: 'm-in', store: 'suwon', type: '입고', pid, qty: 100, date: '2026-11-10', memo: '테스트 입고' });
              S.moves.push({ id: 'm-sold', store: 'suwon', type: '판매', pid, qty: -20, date: '2026-11-16', memo: 'POS 판매', by: '자동(POS)' });
              S.stock = S.stock || {}; S.stock.suwon = S.stock.suwon || {}; S.stock.suwon[pid] = 80;
              const days = {};
              days['16'] = { s: 54000, p: 9, q: 9, ip: { '진격의 거인': [9, 54000], '에반게리온': [1, 10000] }, pr: { '랜덤 캔뱃지': [9, 54000, '진격의 거인'] } };
              (S.sales ||= {}).suwon = S.sales.suwon || {};
              S.sales.suwon['2026-11'] = S.sales.suwon['2026-11'] || { days: {} };
              Object.assign(S.sales.suwon['2026-11'].days, days);
              const plan = A.ipPlan().find(x => x.store === 'suwon' && x.ip === '진격의 거인 The Final Season');
              const R = A.collabCalc('suwon', plan, '2026-11-12', '2026-12-03');
              const oldStyle = { ip: plan.ip, cats: ['MP-진격의 거인'], store: 'suwon', start: plan.start, end: plan.end };
              const R2 = A.collabCalc('suwon', oldStyle, '2026-11-12', '2026-12-03');
              return {
                posS: R.posS, posQ: R.posQ, inn: R.T.in, sold: R.T.sold, now: R.T.now,
                posS2: R2.posS, inn2: R2.T.in,
                planId: plan && plan.id
              };
            }""")
            rec('집계', '토스 카테고리 진격의 거인 매출이 잡힘', calc['posS'] == 54000 and calc['posQ'] == 9, '', calc)
            rec('집계', '상품 IP 진격의 거인 입고·판매가 잡힘', calc['inn'] >= 100 and calc['sold'] >= 20, '', {'in': calc['inn'], 'sold': calc['sold']})
            rec('집계', '설정이 MP-여도 같은 매출·입고가 잡힘', calc['posS2'] == 54000 and calc['inn2'] == calc['inn'])

            page.evaluate("""(id) => {
              const A = SMGApp, S = A.S;
              S.view = 'collab';
              S.ui.cb = { store: 'suwon', id, a: '2026-11-12', b: '2026-12-03' };
              S.ui.drawer = null;
              A.render();
              window.scrollTo(0,0);
            }""", calc['planId'])
            page.wait_for_timeout(400)
            page.wait_for_selector('#cbTot, #cbPlan', timeout=10000)
            vis = page.evaluate("""() => {
              const h = document.querySelector('#cbTot h2');
              const card = document.querySelector('#cbTot');
              const hint = document.querySelector('#cbCatHint');
              return {
                title: h ? h.innerText : '',
                in: card && card.dataset.in,
                sold: card && card.dataset.sold,
                text: (document.querySelector('#page') || document.body).innerText
              };
            }""")
            rec('화면', '헤더에 진격의 거인 카테고리', '진격의 거인' in vis['title'] and 'MP-진격의 거인' not in vis['title'], vis['title'][:80])
            rec('화면', '입고·판매 차감이 0이 아님', int(vis['in'] or 0) >= 100 and int(vis['sold'] or 0) >= 20, '', {'in': vis['in'], 'sold': vis['sold']})
            rec('화면', '매출 숫자가 보임', '54,000' in vis['text'] or '54000' in vis['text'].replace(',', ''))
            shot(page, 'v150-iphone-collab.png')

            # 클릭: 콜라보 선택 유지, 기간 그대로
            page.select_option('#cbPlan', calc['planId'])
            page.wait_for_timeout(200)
            rec('클릭', '콜라보 다시 골라도 집계 유지', int(page.locator('#cbTot').get_attribute('data-in') or 0) >= 100)

            ov = overflow_of(page)
            rec('레이아웃', '아이폰 콜라보 분석 가로 넘침 없음', not ov['pageOverflow'], '', ov)

            # 기기 몇 대
            for name, w, h, mob in [('iphone', 390, 844, True), ('galaxytab', 768, 1024, True), ('laptop', 1366, 768, False), ('monitor', 1920, 1080, False)]:
                c2 = browser.new_context(viewport={'width': w, 'height': h}, is_mobile=mob, has_touch=mob)
                p2 = c2.new_page(); block_live(p2)
                p2.goto(BASE, wait_until='domcontentloaded', timeout=60000)
                ready(p2)
                p2.evaluate("""() => { SMGApp.S.view='collab'; SMGApp.S.ui.drawer=null; SMGApp.render(); }""")
                p2.wait_for_timeout(350)
                o = overflow_of(p2)
                rec('레이아웃', f'{name} 가로 넘침 없음', not o['pageOverflow'], '', o)
                shot(p2, f'v150-{name}-collab.png')
                c2.close()

            # 확대
            c3 = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
            p3 = c3.new_page(); block_live(p3)
            p3.add_init_script("localStorage.setItem('smg-text-zoom','150')")
            p3.goto(BASE, wait_until='domcontentloaded', timeout=60000)
            ready(p3)
            p3.evaluate("""() => { SMGApp.S.view='collab'; SMGApp.S.ui.drawer=null; SMGApp.render(); }""")
            p3.wait_for_timeout(350)
            o = overflow_of(p3)
            rec('레이아웃', '아이폰 확대 가로 넘침 없음', not o['pageOverflow'], '', o)
            c3.close()
            browser.close()
    finally:
        proc.terminate()
    failed = sum(1 for r in rows if r['status'] != '통과')
    (LOG / 'v150.json').write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding='utf-8')
    print('RESULT', '통과', len(rows) - failed, '/', len(rows), '실패', failed)
    sys.exit(1 if failed else 0)

if __name__ == '__main__':
    main()
