# -*- coding: utf-8 -*-
"""온인터앱 v153: 토스 카테고리(IP) + 입고 상품 안에서 이름 매칭. 미리보기만."""
import json, os, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
ROOT = Path('/tmp/v153-sale-ip')
SHOT = ROOT / 'shots'
SHOT.mkdir(parents=True, exist_ok=True)
CHROME = '/opt/google/chrome/chrome'
PORT = 8799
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

            unit = page.evaluate("""() => {
              const A = SMGApp, S = A.S;
              S.saleAlias = {};
              const prods = [
                { id: 'AOT-014', name: '뱃지 플래그', ip: '진격의 거인', sku: 'AOT-014' },
                { id: 'AOT-015', name: '랜덤 캔뱃지', ip: '진격의 거인', sku: 'AOT-015' },
                { id: 'AOT_26_랜덤 캔뱃지', name: 'AOT_26_랜덤 캔뱃지', ip: 'AOT_26', sku: 'AOT_26_랜덤 캔뱃지', kind: '상설' },
                { id: 'AOT-003', name: '랜덤 프로필 카드', ip: '진격의 거인', sku: 'AOT-003' },
                { id: 'AOT_26_stand_ellen', name: 'AOT_26_듀얼 아크릴 스탠드_엘런(종미의 거인)', ip: '진격의 거인', sku: 'AOT_26_듀얼 아크릴 스탠드_엘런(종미의 거인)' },
              ];
              prods.forEach(p => { const i = S.products.findIndex(x => x.id===p.id); if (i>=0) S.products[i]= {...S.products[i], ...p}; else S.products.push(p); });
              A.indexProducts();
              const plan = { ip: '진격의 거인 The Final Season', store: 'suwon', start: '2026-11-12', end: '2026-12-03' };
              const both = new Set(['AOT-015','AOT_26_랜덤 캔뱃지']);
              const onlyPop = new Set(['AOT-015','AOT-014','AOT_26_stand_ellen']);
              const onlyPerm = new Set(['AOT_26_랜덤 캔뱃지','AOT-014']);
              const mFlag = A.matchSaleProduct('뱃지 플래그', { tossIp: '진격의 거인', ipPlan: plan, inPids: onlyPop });
              const mBoth = A.matchSaleProduct('랜덤 캔뱃지', { tossIp: '진격의 거인', ipPlan: plan, inPids: both });
              const mPop = A.matchSaleProduct('랜덤 캔뱃지', { tossIp: '진격의 거인', ipPlan: plan, inPids: onlyPop });
              const mPerm = A.matchSaleProduct('랜덤 캔뱃지', { tossIp: '진격의 거인', ipPlan: plan, inPids: onlyPerm });
              const mStand = A.matchSaleProduct('진격의 거인 듀얼 아크릴 스탠드(엘런)', { tossIp: '진격의 거인', ipPlan: plan, inPids: onlyPop });
              const setInfo = A.saleMatchInfo('진격의 거인 랜덤 프로필 카드\\n(컴플리트 세트)', { tossIp: '진격의 거인', ipPlan: plan, inPids: onlyPop });
              // analysis
              S.moves = (S.moves||[]).filter(m => !['AOT-014','AOT-015','AOT_26_랜덤 캔뱃지','AOT-003','AOT_26_stand_ellen'].includes(m.pid));
              S.moves.push({ id: 'i1', date: '2026-11-10', store: 'suwon', type: '입고', pid: 'AOT-014', qty: 200 });
              S.moves.push({ id: 'i2', date: '2026-11-10', store: 'suwon', type: '입고', pid: 'AOT-015', qty: 800 });
              S.moves.push({ id: 'i3', date: '2026-11-10', store: 'suwon', type: '입고', pid: 'AOT_26_랜덤 캔뱃지', qty: 100 });
              S.moves.push({ id: 'i4', date: '2026-11-10', store: 'suwon', type: '입고', pid: 'AOT_26_stand_ellen', qty: 100 });
              S.stock = S.stock || {}; S.stock.suwon = S.stock.suwon || {};
              const day = { s: 1602000, p: 1, q: 311, ip: { '진격의 거인': [311, 1602000] }, pr: {
                '뱃지 플래그': [89, 2136000, '진격의 거인'],
                '랜덤 캔뱃지': [221, 1326000, '진격의 거인'],
                '진격의 거인 듀얼 아크릴 스탠드(엘런)': [13, 312000, '진격의 거인'],
                '진격의 거인 랜덤 프로필 카드\\n(컴플리트 세트)': [50, 800000, '진격의 거인'],
              }};
              // fix totals later; values in pr used for sold
              ((S.sales.suwon||={})['2026-11']||={days:{}}).days['20'] = day;
              const C = A.collabCalc('suwon', plan, '2026-11-12', '2026-12-03');
              const flag = (C.rows||[]).find(x => x.pid==='AOT-014');
              const badge = (C.rows||[]).find(x => x.pid==='AOT-015');
              const setRow = (C.unmatched||[]).find(u => /컴플리트/.test(u.name||''));
              return {
                mFlag: mFlag && mFlag.id,
                mBoth: mBoth && mBoth.id,
                mPop: mPop && mPop.id,
                mPerm: mPerm && mPerm.id,
                mStand: mStand && mStand.id,
                setHit: setInfo.hit && setInfo.hit.id,
                setReason: setInfo.reason,
                sold: C.T && C.T.sold,
                unQ: C.unQ, unS: C.unS,
                flagSold: flag && flag.sold, flagS: flag && flag.ps.s,
                badgeSold: badge && badge.sold, badgeS: badge && badge.ps.s, badgeNow: badge && badge.now,
                setUn: setRow && { q: setRow.q, s: setRow.s, reason: setRow.reason },
                rowSales: (C.rows||[]).reduce((a,x)=>a+(x.ps&&x.ps.s||0),0)
              };
            }""")
            rec('카테고리', '이름에 IP가 없는 뱃지 플래그도 토스 카테고리로 연결', unit.get('mFlag')=='AOT-014', str(unit.get('mFlag')))
            rec('카테고리', '랜덤 캔뱃지: 팝업·상설 모두 입고면 토스 짧은 이름을 팝업에 연결', unit.get('mBoth')=='AOT-015', str(unit.get('mBoth')))
            rec('입고', '랜덤 캔뱃지: 팝업만 입고면 팝업에 연결', unit.get('mPop')=='AOT-015')
            rec('입고', '랜덤 캔뱃지: 상설만 입고면 상설에 연결', unit.get('mPerm')=='AOT_26_랜덤 캔뱃지', str(unit.get('mPerm')))
            rec('이름', 'AOT_26_ 접두어 상품은 그대로 연결', unit.get('mStand')=='AOT_26_stand_ellen')
            rec('미연결', '컴플리트 세트는 자동 연결하지 않고 입고 없음', unit.get('setHit') in (None, '') and unit.get('setReason')=='입고 없음', str({'hit':unit.get('setHit'),'reason':unit.get('setReason')}))
            rec('분석', '뱃지 플래그 판매 89·2,136,000원', unit.get('flagSold')==89 and unit.get('flagS')==2136000, str({'q':unit.get('flagSold'),'s':unit.get('flagS')}))
            rec('분석', '랜덤 캔뱃지 판매 221이 팝업으로 차감', unit.get('badgeSold')==221 and unit.get('badgeNow')==800-221, str({'sold':unit.get('badgeSold'),'now':unit.get('badgeNow')}))
            rec('분석', '자동 연결 판매는 89+221+13=323, 세트 50은 미연결', unit.get('sold')==323 and unit.get('unQ')==50, {'sold':unit.get('sold'),'unQ':unit.get('unQ')})
            rec('분석', '미연결 세트에 입고 없음 표시', (unit.get('setUn') or {}).get('reason')=='입고 없음' and (unit.get('setUn') or {}).get('q')==50, str(unit.get('setUn')))

            page.evaluate("() => { SMGApp.S.view='collab'; SMGApp.render(); }")
            page.wait_for_timeout(500)
            vis = page.evaluate("""() => {
              const t = document.body.innerText;
              return { hasUn: t.includes('미연결'), hasNone: t.includes('입고 없음'), hasSet: t.includes('컴플리트') };
            }""")
            rec('화면', '미연결 목록에 입고 없음이 보임', vis.get('hasNone') and vis.get('hasSet'), str(vis))
            page.screenshot(path=str(SHOT/'v153-collab.png'), full_page=False)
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
