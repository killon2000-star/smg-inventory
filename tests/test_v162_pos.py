# -*- coding: utf-8 -*-
"""온인터앱 v162: 토스포스 기존·신규 매출리포트 엑셀을 모두 읽는지 확인. 미리보기만."""
import socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
OLD = APP / 'tests/fixtures/toss_old_format.xlsx'
NEW = APP / 'tests/fixtures/toss_new_format.xlsx'
LEGACY = APP / 'tests/fixtures/toss_2026-12-01_3sku.xlsx'
PORT = 8812
CHROME = '/opt/google/chrome/chrome'
rows = []

EXPECT = {
    'days': [
        {'date': '2026-12-20', 's': 35000, 'p': 2, 'q': 3, 'n': 2, 'ok': True,
         'names': ['테스트 뱃지', '테스트 키링'], 'si': 35000},
        {'date': '2026-12-21', 's': 18000, 'p': 1, 'q': 2, 'n': 2, 'ok': True,
         'names': ['테스트 뱃지', '테스트 키링'], 'si': 18000},
    ],
    'matchN': 2,
    'matchQ': 5,
}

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

PARSE_JS = """async ({ buf, name }) => {
  const A = SMGApp, S = A.S;
  const f = new File([new Uint8Array(buf)], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  ['테스트 뱃지', '테스트 키링', '뱃지 플래그', '랜덤 캔뱃지', '진격의 거인 망토담요'].forEach((nm, i) => {
    const id = 'T162-' + i;
    if (!S.products.some(p => p.name === nm || p.id === id)) S.products.push({ id, name: nm, ip: '진격의 거인', sku: id });
  });
  A.indexProducts();
  S.stock = S.stock || {}; S.stock.suwon = S.stock.suwon || {};
  S.products.filter(p => /^T162-/.test(p.id)).forEach(p => { S.stock.suwon[p.id] = 50; });
  S.moves = (S.moves || []).filter(m => !(m.store === 'suwon' && m.type === '판매' && m.by === '자동(POS)'));
  await A.readPos(f, 'suwon');
  const pv = S.ui.posPreview || {};
  return {
    err: pv.err || '',
    days: (pv.days || []).map(d => ({
      date: d.date, s: d.s, p: d.p, q: d.q, n: (d.L || []).length, ok: !!d.ok, si: d.si,
      names: (d.L || []).map(x => x.name), ips: (d.L || []).map(x => x.ip),
      items: (d.L || []).map(x => ({ name: x.name, ip: x.ip, q: x.q, s: x.s })),
    })),
    matchN: pv.matchN, matchQ: pv.matchQ, deduct: pv.deduct, newDays: pv.newDays,
    unmatched: (pv.unmatched || []).map(u => u.name),
    match: (pv.match || []).map(m => ({ date: m.date, pid: m.pid, q: m.q })),
  };
}"""

def days_ok(got, expect_days):
    if not got or len(got) != len(expect_days):
        return False
    for g, e in zip(got, expect_days):
        if g.get('date') != e['date'] or g.get('s') != e['s'] or g.get('p') != e['p']:
            return False
        if g.get('q') != e['q'] or g.get('n') != e['n'] or g.get('ok') is not True:
            return False
        if g.get('si') != e['si'] or g.get('names') != e['names']:
            return False
    return True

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

            old = page.evaluate(PARSE_JS, {'buf': list(OLD.read_bytes()), 'name': '매출리포트_기존양식.xlsx'})
            rec('기존', '시트 상품 주문 합계 · 결제건수 4번째 열을 읽음',
                not old.get('err') and days_ok(old.get('days'), EXPECT['days']), str(old))
            rec('기존', '결제 합계와 상품 합계가 날짜마다 일치',
                all(d.get('ok') for d in (old.get('days') or [])), str(old.get('days')))
            rec('기존', '재고 차감 대상 2종 5개',
                old.get('matchN') == 2 and old.get('matchQ') == 5 and not old.get('unmatched'),
                str({k: old.get(k) for k in ('matchN', 'matchQ', 'unmatched', 'newDays', 'deduct')}))

            new = page.evaluate(PARSE_JS, {'buf': list(NEW.read_bytes()), 'name': '매출리포트_261220-261223_219741.xlsx'})
            rec('신규', '시트 일자별 상품 주문 합계 · 결제건수 5번째 열을 읽음',
                not new.get('err') and days_ok(new.get('days'), EXPECT['days']), str(new))
            rec('신규', '기간별 상품 주문 합계 시트를 쓰지 않음',
                all('잘못된 기간합계' not in (d.get('names') or []) for d in (new.get('days') or [])),
                str(new.get('days')))
            rec('신규', '결제 합계와 상품 합계가 날짜마다 일치',
                all(d.get('ok') for d in (new.get('days') or [])), str(new.get('days')))
            rec('신규', '재고 차감 대상 2종 5개',
                new.get('matchN') == 2 and new.get('matchQ') == 5 and not new.get('unmatched'),
                str({k: new.get(k) for k in ('matchN', 'matchQ', 'unmatched', 'newDays', 'deduct')}))
            rec('호환', '기존 양식과 신규 양식의 날짜·매출·건수·상품이 같음',
                old.get('days') == new.get('days') and old.get('matchQ') == new.get('matchQ'),
                str({'old': old.get('days'), 'new': new.get('days')}))

            legacy = page.evaluate(PARSE_JS, {'buf': list(LEGACY.read_bytes()), 'name': 'toss_2026-12-01_3sku.xlsx'})
            d0 = ((legacy.get('days') or [{}])[0])
            rec('기존픽스처', '예전 테스트 파일(날짜·매출·건수 헤더)도 그대로 읽음',
                not legacy.get('err') and d0.get('date') == '2026-12-01' and d0.get('s') == 115000
                and d0.get('p') == 3 and d0.get('n') == 3 and d0.get('q') == 6 and d0.get('ok') is True,
                str(legacy))
            browser.close()
    finally:
        proc.kill()
    failed = sum(1 for r in rows if r['status'] != '통과')
    print('---')
    print(f'{len(rows)-failed}/{len(rows)} 통과, 실패 {failed}')
    return 0 if failed == 0 else 1

if __name__ == '__main__':
    sys.exit(main())
