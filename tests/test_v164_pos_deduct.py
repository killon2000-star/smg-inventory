# -*- coding: utf-8 -*-
"""온인터앱 v164: 토스 저장 한 번에 판매 차감이 기록·재고에 한 번만 반영되는지 확인. 미리보기만."""
import socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
FIX = APP / 'tests/fixtures/toss_2026-12-01_3sku.xlsx'
PORT = 8814
CHROME = '/opt/google/chrome/chrome'
rows = []


def rec(group, name, ok, note='', nums=None):
    rows.append({'group': group, 'name': name, 'status': '통과' if ok else '실패', 'note': note, 'nums': nums or {}})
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


SETUP = """async (buf) => {
  const A = SMGApp, S = A.S;
  const f = new File([new Uint8Array(buf)], '매출리포트-261202014710.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  S.upBatches = [];
  S.moves = (S.moves || []).filter(m => !(m.store === 'suwon' && m.type === '판매' && m.by === '자동(POS)' && m.date === '2026-12-01'));
  ['뱃지 플래그', '랜덤 캔뱃지', '진격의 거인 망토담요'].forEach((name, i) => {
    const id = 'T164-' + i;
    if (!S.products.some(p => p.name === name || p.id === id)) S.products.push({ id, name, ip: '진격의 거인', sku: id });
  });
  A.indexProducts();
  S.stock = S.stock || {}; S.stock.suwon = S.stock.suwon || {};
  S.products.filter(p => /^T164-/.test(p.id)).forEach(p => { S.stock.suwon[p.id] = 20; });
  await A.readPos(f, 'suwon');
  const pv = S.ui.posPreview || {};
  if (S.ui.posPreview) { S.ui.posPreview.negOk = true; S.ui.posPreview.deduct = true; }
  const use = {};
  for (const m of (pv.match || []).filter(x => !pv.lastPos || x.date > pv.lastPos)) use[m.pid] = (use[m.pid] || 0) + m.q;
  const pids = Object.keys(use);
  pids.forEach(id => { S.stock.suwon[id] = 20; });
  return {
    err: pv.err || '',
    matchN: pv.matchN, matchQ: pv.matchQ, newDays: pv.newDays, deduct: pv.deduct, lastPos: pv.lastPos,
    pids, use,
    stock0: Object.fromEntries(pids.map(id => [id, (S.stock.suwon || {})[id] || 0])),
  };
}"""

SNAP = """(pids) => {
  const S = SMGApp.S;
  const moves = (S.moves || []).filter(m => m.type === '판매' && m.by === '자동(POS)' && m.date === '2026-12-01');
  const ids = moves.map(m => m.id);
  return {
    n: moves.length,
    uniq: new Set(ids).size,
    q: moves.reduce((a, m) => a + Math.abs(m.qty || 0), 0),
    stock: (pids || []).map(id => (S.stock.suwon || {})[id]),
    preview: !!S.ui.posPreview,
  };
}"""


def main():
    proc = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME if Path(CHROME).exists() else None)
            page = browser.new_context(viewport={'width': 430, 'height': 932}).new_page()
            block_live(page)
            page.goto(f'http://127.0.0.1:{PORT}/index.html?demo=1', wait_until='domcontentloaded', timeout=60000)
            page.wait_for_function("() => window.SMGApp && window.SMGApp.S && window.SMGApp.S.ready && window.SMGApp.S.user", timeout=90000)
            rec('부팅', '미리보기 로그인됨', True)
            rec('버전', '앱이 v164', page.evaluate("() => (document.querySelector('script[src*=\"app.js\"]') || {}).src || ''").find('v=164') >= 0)

            setup = page.evaluate(SETUP, list(FIX.read_bytes()))
            rec('미리보기', '하루 파일 3종을 읽고 차감 대상이 됨',
                not setup.get('err') and setup.get('matchN') == 3 and setup.get('matchQ') == 6 and setup.get('deduct') is True,
                str(setup))

            writes = page.evaluate("""async () => {
              const A = SMGApp, DB = A.DB;
              const sales = [], moves = [];
              const origS = DB.saveSalesDay.bind(DB), origM = DB.saveMoves.bind(DB);
              DB.saveSalesDay = async (st, date, rec) => { sales.push(st + '|' + date); return origS(st, date, rec); };
              DB.saveMoves = async (list) => { moves.push((list || []).map(m => m.id)); return origM(list); };
              try { await A.savePos(); }
              finally { DB.saveSalesDay = origS; DB.saveMoves = origM; }
              return { sales, moves, salesN: sales.length, moveCalls: moves.length, moveN: (moves[0] || []).length, moveUniq: new Set(moves[0] || []).size };
            }""")
            once = page.evaluate(SNAP, setup.get('pids'))
            expect_stock = [setup['stock0'][pid] - setup['use'][pid] for pid in setup.get('pids') or []]
            rec('저장', '한 번 저장하면 매출 저장은 날짜마다 한 번', writes.get('salesN') == 1 and writes.get('sales') == ['suwon|2026-12-01'], str(writes))
            rec('저장', '한 번 저장하면 판매 차감 저장은 한 번·상품별 한 건',
                writes.get('moveCalls') == 1 and writes.get('moveN') == 3 and writes.get('moveUniq') == 3, str(writes))
            rec('저장', '한 번 저장하면 판매 기록 3건·6개', once.get('n') == 3 and once.get('uniq') == 3 and once.get('q') == 6, str(once))
            rec('저장', '재고는 미리보기 수량만큼만 빠짐', once.get('stock') == expect_stock,
                str({'before': setup.get('stock0'), 'after': once.get('stock'), 'expect': expect_stock}))
            page.evaluate("() => { SMGApp.S.view = 'records'; SMGApp.S.ui.recType = '판매'; SMGApp.render(); }")
            recs = page.evaluate("""() => {
              const rows = [...document.querySelectorAll('#page table tbody tr')];
              const text = document.getElementById('page') ? document.getElementById('page').innerText : '';
              return { n: rows.length, text: text.slice(0, 500) };
            }""")
            rec('화면', '저장 직후 기록 화면에 판매 3건만 보임', recs.get('n') == 3, str(recs))

            # 저장 버튼을 거의 동시에 두 번 눌러도 기록이 늘지 않아야 함
            setup2 = page.evaluate(SETUP, list(FIX.read_bytes()))
            page.evaluate("""async () => {
              const a = SMGApp.savePos();
              const b = SMGApp.savePos();
              await Promise.all([a, b]);
            }""")
            twice = page.evaluate(SNAP, setup2.get('pids'))
            expect2 = [setup2['stock0'][pid] - setup2['use'][pid] for pid in setup2.get('pids') or []]
            rec('두 번 저장', '동시에 저장해도 판매 기록은 3건', twice.get('n') == 3 and twice.get('uniq') == 3 and twice.get('q') == 6, str(twice))
            rec('두 번 저장', '동시에 저장해도 재고가 두 번 빠지지 않음', twice.get('stock') == expect2,
                str({'before': setup2.get('stock0'), 'after': twice.get('stock'), 'expect': expect2}))

            # 실제 앱처럼 저장 중에 서버 알림이 기록·재고를 먼저 반영한 경우를 흉내
            setup3 = page.evaluate(SETUP, list(FIX.read_bytes()))
            live = page.evaluate("""async (pids) => {
              const A = SMGApp, S = A.S;
              const orig = A.DB.saveMoves.bind(A.DB);
              S.mode = 'live';
              A.DB.saveMoves = async (list) => {
                await orig(list);
                for (const m of list) {
                  if (!(S.moves || []).some(x => x.id === m.id)) S.moves.push(m);
                  A.applyStock(m);
                }
                return true;
              };
              try { await A.savePos(); }
              finally { A.DB.saveMoves = orig; S.mode = 'demo'; }
              const moves = (S.moves || []).filter(m => m.type === '판매' && m.by === '자동(POS)' && m.date === '2026-12-01');
              return {
                n: moves.length,
                uniq: new Set(moves.map(m => m.id)).size,
                q: moves.reduce((a, m) => a + Math.abs(m.qty || 0), 0),
                stock: (pids || []).map(id => (S.stock.suwon || {})[id]),
              };
            }""", setup3.get('pids'))
            expect3 = [setup3['stock0'][pid] - setup3['use'][pid] for pid in setup3.get('pids') or []]
            rec('저장 직후 화면', '서버 알림이 먼저 와도 기록은 3건', live.get('n') == 3 and live.get('uniq') == 3 and live.get('q') == 6, str(live))
            rec('저장 직후 화면', '서버 알림이 먼저 와도 재고가 두 번 빠지지 않음', live.get('stock') == expect3,
                str({'before': setup3.get('stock0'), 'after': live.get('stock'), 'expect': expect3}))

            browser.close()
    finally:
        proc.kill()
    failed = sum(1 for r in rows if r['status'] != '통과')
    print('---')
    print(f'{len(rows)-failed}/{len(rows)} 통과, 실패 {failed}')
    return 0 if failed == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
