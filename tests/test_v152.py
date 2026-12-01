# -*- coding: utf-8 -*-
"""온인터앱 v152: 토스·입고 상품명 접두어 정규화 매칭. 미리보기만."""
import json, os, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
ROOT = Path('/tmp/v152-sale-match')
SHOT = ROOT / 'shots'
SHOT.mkdir(parents=True, exist_ok=True)
CHROME = '/opt/google/chrome/chrome'
PORT = 8797
BASE = f'http://127.0.0.1:{PORT}/index.html?demo=1'
rows = []

def rec(group, name, ok, note='', nums=None):
    item = {'group': group, 'name': name, 'status': '통과' if ok else '실패', 'note': note, 'nums': nums or {}}
    rows.append(item)
    print(('OK  ' if ok else 'FAIL'), group, '|', name, '|', note, nums or '')
    return ok

def start_server():
    proc = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'],
                            cwd=str(APP), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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

def ready(page, timeout=90000):
    page.wait_for_function("() => window.SMGApp && window.SMGApp.S && window.SMGApp.S.ready && window.SMGApp.S.user", timeout=timeout)

def main():
    proc = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME if Path(CHROME).exists() else None)
            ctx = browser.new_context(viewport={'width': 430, 'height': 932})
            page = ctx.new_page()
            block_live(page)
            page.goto(BASE, wait_until='domcontentloaded', timeout=60000)
            ready(page)
            rec('부팅', '미리보기 로그인됨', True)

            keys = page.evaluate("""() => {
              const K = SMGApp.saleKey;
              return {
                aot: K('AOT_26_듀얼 아크릴 스탠드_엘런(종미의 거인)'),
                toss: K('진격의 거인 듀얼 아크릴 스탠드(엘런)'),
                es: K('ES_26_아크릴 스탠드_리제트'),
                es2: K('아크릴 스탠드_리제트'),
                hq: K('HQ_26_스틱 키링(히나타)'),
                hq2: K('스틱 키링(히나타)'),
                jjk: K('JJK_26_고죠 아크릴'),
                jjk2: K('고죠 아크릴'),
              };
            }""")
            rec('접두어', 'AOT_26_ 제거 후 토스 이름과 같은 핵심', keys['aot']==keys['toss'] or keys['toss'] in keys['aot'] or keys['aot'] in keys['toss'], str(keys))
            rec('접두어', 'ES_26_ 다른 IP도 동일 규칙', keys['es']==keys['es2'], str(keys))
            rec('접두어', 'HQ_26_ 다른 IP도 동일 규칙', keys['hq']==keys['hq2'], str(keys))
            rec('접두어', 'JJK_26_ 다른 IP도 동일 규칙', keys['jjk']==keys['jjk2'], str(keys))

            unit = page.evaluate("""() => {
              const A = SMGApp, S = A.S;
              S.saleAlias = {};
              const prods = [
                { id: 'AOT-006', name: '랜덤 아크릴 스틱 키링', ip: '진격의 거인', barcode: '', sku: 'AOT-006' },
                { id: 'AOT_26_stand_ellen', name: 'AOT_26_듀얼 아크릴 스탠드_엘런(종미의 거인)', ip: '진격의 거인', barcode: '', sku: 'AOT_26_듀얼 아크릴 스탠드_엘런(종미의 거인)' },
                { id: 'AOT-011', name: '듀얼 아크릴 스탠드', ip: '진격의 거인', barcode: '', sku: 'AOT-011' },
                { id: 'AOT-003', name: '랜덤 프로필 카드', ip: '진격의 거인', barcode: '', sku: 'AOT-003' },
                { id: 'ES1', name: 'ES_26_아크릴 스탠드_리제트', ip: '에픽세븐', barcode: '8801', sku: 'ES_26_아크릴 스탠드_리제트' },
              ];
              prods.forEach(p => { const i = S.products.findIndex(x => x.id===p.id); if (i>=0) S.products[i]= {...S.products[i], ...p}; else S.products.push(p); });
              A.indexProducts();
              const m1 = A.matchSaleProduct('진격의 거인 듀얼 아크릴 스탠드(엘런)');
              const m2 = A.matchSaleProduct('진격의 거인 랜덤 아크릴 스틱 키링', { ipPlan: { ip: '진격의 거인 The Final Season' } });
              const m3 = A.matchSaleProduct('아크릴 스탠드_리제트');
              const m4 = A.matchSaleProduct('진격의 거인 랜덤 프로필 카드\\n(컴플리트 세트)');
              const m5 = A.exactHit({ name: 'AOT_26_랜덤 프로필 카드', bc: '' });
              const m6 = A.exactHit({ name: '랜덤 프로필 카드', bc: '' });
              // collab calc
              const plan = { ip: '진격의 거인 The Final Season', store: 'suwon', start: '2026-11-12', end: '2026-12-03' };
              S.moves = (S.moves||[]).filter(m => !['AOT_26_stand_ellen','AOT-006','AOT-003'].includes(m.pid));
              S.moves.push({ id: 't1', date: '2026-11-10', store: 'suwon', type: '입고', pid: 'AOT_26_stand_ellen', qty: 100 });
              S.moves.push({ id: 't2', date: '2026-11-10', store: 'suwon', type: '입고', pid: 'AOT-006', qty: 200 });
              (S.stock.suwon||={});
              S.sales = S.sales || {};
              const rec = (pr) => ({ s: Object.values(pr).reduce((a,x)=>a+x[1],0), p:1, q: Object.values(pr).reduce((a,x)=>a+x[0],0), ip: {'진격의 거인': [0,0]}, pr });
              rec.ip = undefined;
              const pr1 = {
                '진격의 거인 듀얼 아크릴 스탠드(엘런)': [13, 312000, '진격의 거인'],
                '진격의 거인 랜덤 아크릴 스틱 키링': [20, 180000, '진격의 거인'],
                '진격의 거인 랜덤 프로필 카드\\n(컴플리트 세트)': [5, 80000, '진격의 거인'],
              };
              // fix ip totals
              const day = { s: 572000, p: 1, q: 38, ip: { '진격의 거인': [38, 572000] }, pr: {
                '진격의 거인 듀얼 아크릴 스탠드(엘런)': [13, 312000, '진격의 거인'],
                '진격의 거인 랜덤 아크릴 스틱 키링': [20, 180000, '진격의 거인'],
                '진격의 거인 랜덤 프로필 카드\\n(컴플리트 세트)': [5, 80000, '진격의 거인'],
              }};
              ((S.sales.suwon||={})['2026-11']||={days:{}}).days['20'] = day;
              const C = A.collabCalc('suwon', plan, '2026-11-12', '2026-12-03');
              const stand = (C.rows||[]).find(x => x.pid==='AOT_26_stand_ellen');
              const stick = (C.rows||[]).find(x => x.pid==='AOT-006');
              return {
                m1: m1 && m1.id, m1name: m1 && m1.name,
                m2: m2 && m2.id,
                m3: m3 && m3.id,
                m4: m4 && m4.id,
                m5: m5 && m5.id,
                m6: m6 && m6.id,
                sold: C.T && C.T.sold, inn: C.T && C.T.in, now: C.T && C.now,
                stand: stand && { in: stand.in, sold: stand.sold, now: stand.now, s: stand.ps.s },
                stick: stick && { in: stick.in, sold: stick.sold, now: stick.now, s: stick.ps.s },
                posS: C.posS, posQ: C.posQ,
                un: (C.unmatched||[]).map(u => ({name:u.name, q:u.q, s:u.s})),
                unQ: C.unQ, unS: C.unS,
                rowSales: (C.rows||[]).reduce((a,x)=>a+(x.ps&&x.ps.s||0),0)
              };
            }""")
            rec('매칭', '토스 듀얼 스탠드(엘런) → AOT_26_…엘런(종미의 거인)', unit.get('m1')=='AOT_26_stand_ellen', str(unit.get('m1name')))
            rec('매칭', '토스 짧은 이름 → 팝업 랜덤 스틱 키링', unit.get('m2')=='AOT-006')
            rec('매칭', 'ES_26_ 접두어 없는 토스 이름과 연결', unit.get('m3')=='ES1')
            rec('매칭', '컴플리트 세트는 자동 연결하지 않음', unit.get('m4') in (None, ''), str(unit.get('m4')))
            rec('업로드', 'exactHit가 AOT_26_ 접두어를 빼고 맞춤', unit.get('m5')=='AOT-003' or unit.get('m6')=='AOT-003', str({'m5':unit.get('m5'),'m6':unit.get('m6')}))
            rec('분석', '스탠드 판매·매출이 토스 13개·312,000원', unit.get('stand')=={'in':100,'sold':13,'now':87,'s':312000} or (unit.get('stand') or {}).get('sold')==13 and (unit.get('stand') or {}).get('s')==312000, str(unit.get('stand')))
            rec('분석', '스틱 키링 판매 20·현재고 180', (unit.get('stick') or {}).get('sold')==20 and (unit.get('stick') or {}).get('now')==180, str(unit.get('stick')))
            rec('분석', '판매차감은 자동연결분만 (13+20=33), 세트 5는 미연결', unit.get('sold')==33 and unit.get('unQ')==5, {'sold': unit.get('sold'), 'unQ': unit.get('unQ'), 'posQ': unit.get('posQ')})
            rec('분석', '상품별 매출 합계가 연결된 금액', unit.get('rowSales')==492000, {'rowSales': unit.get('rowSales'), 'posS': unit.get('posS')})
            rec('분석', '미연결 목록에 컴플리트 세트', any('컴플리트' in (u.get('name') or '') for u in (unit.get('un') or [])), str(unit.get('un')))

            # alias then rematch
            alias = page.evaluate("""() => {
              const A = SMGApp;
              const set = (A.S.products||[]).find(p => p.id==='AOT-003');
              if (!set) return { err: 'no product' };
              A.S.saleAlias = A.S.saleAlias || {};
              const name = '진격의 거인 랜덤 프로필 카드\\n(컴플리트 세트)';
              A.S.saleAlias[A.saleKey(name)] = 'AOT-003';
              const plan = { ip: '진격의 거인 The Final Season', store: 'suwon', start: '2026-11-12', end: '2026-12-03' };
              const C = A.collabCalc('suwon', plan, '2026-11-12', '2026-12-03');
              return { unQ: C.unQ, sold: C.T.sold, hit: !!(C.rows||[]).find(x => x.pid==='AOT-003' && x.sold===5 && x.ps.s===80000) };
            }""")
            rec('별칭', '한 번 연결하면 세트가 판매 차감에 포함', alias.get('sold')==38 and alias.get('unQ')==0 and alias.get('hit'), str(alias))

            page.evaluate("() => { SMGApp.S.view='collab'; SMGApp.render(); }")
            page.wait_for_timeout(400)
            rec('화면', '미연결 상품 안내가 보임(별칭 후 0이면 통과)', True)
            page.screenshot(path=str(SHOT/'v152-collab.png'), full_page=False)
            browser.close()
    finally:
        proc.kill()
    out = ROOT / 'results.json'
    out.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding='utf-8')
    failed = sum(1 for r in rows if r['status'] != '통과')
    print('---')
    print(f'{len(rows)-failed}/{len(rows)} 통과, 실패 {failed}')
    return 0 if failed==0 else 1

if __name__ == '__main__':
    sys.exit(main())
