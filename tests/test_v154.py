# -*- coding: utf-8 -*-
"""온인터앱 v154: 토스 하루 파일의 올린 파일 표시가 일수·상품 종수. 미리보기만."""
import json, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
FIX = APP / 'tests/fixtures/toss_2026-12-01_3sku.xlsx'
PORT = 8802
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

            lab = page.evaluate("""() => {
              const A = SMGApp;
              return {
                new: A.upBatchSize({ kind: 'pos', menu: '토스포스 파일 올리기', days: 1, rows: 32 }),
                old: A.upBatchSize({ kind: 'pos', menu: '토스포스 파일 올리기', rows: 1 }),
                other: A.upBatchSize({ kind: '실사', rows: 10 }),
              };
            }""")
            rec('표시', '새 토스 기록은 1일 · 32종', lab.get('new')=='1일 · 32종', str(lab))
            rec('표시', '예전 토스 기록(일수만 저장)은 1일로 보임', lab.get('old')=='1일', str(lab))
            rec('표시', '다른 메뉴는 그대로 N행', lab.get('other')=='10행', str(lab))

            # upload fixture twice
            page.evaluate("""() => { SMGApp.S.view = 'sales'; SMGApp.render(); }""")
            page.set_input_files  # placeholder
            # use evaluate with file via context
            result = page.evaluate("""async (buf) => {
              const A = SMGApp, S = A.S;
              const file = new File([new Uint8Array(buf)], '매출리포트-261202014710.zip.xlsx'.replace('.zip',''), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
              // actually name as xlsx
              const f = new File([new Uint8Array(buf)], '매출리포트-261202014710.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
              S.upBatches = [];
              S.moves = (S.moves||[]).filter(m => m.date !== '2026-12-01' || m.by !== '자동(POS)');
              ['뱃지 플래그','랜덤 캔뱃지','진격의 거인 망토담요'].forEach((name,i) => {
                const id = 'T154-' + i;
                if (!S.products.some(p => p.name===name || p.id===id)) S.products.push({ id, name, ip: '진격의 거인', sku: id });
                S.moves.push({ id: 'in154-'+i, date: '2026-11-10', store: 'suwon', type: '입고', pid: id, qty: 20 });
              });
              A.indexProducts();
              S.stock = S.stock || {}; S.stock.suwon = S.stock.suwon || {};
              S.products.filter(p => /^T154-/.test(p.id)).forEach(p => { S.stock.suwon[p.id] = 20; });
              await A.readPos(f, 'suwon');
              const pv = S.ui.posPreview || {};
              const parsed = {
                err: pv.err || '',
                days: (pv.days||[]).map(d => ({ date: d.date, s: d.s, p: d.p, q: d.q, n: (d.L||[]).length, names: (d.L||[]).map(x=>x.name) })),
                lastPos: pv.lastPos, newDays: pv.newDays, deduct: pv.deduct
              };
              if (pv.err) return { parsed, err: pv.err };
              if (S.ui.posPreview) { S.ui.posPreview.negOk = true; S.ui.posPreview.deduct = true; }
              await A.savePos();
              const b1 = (S.upBatches||[])[0];
              const day1 = ((((S.sales.suwon||{})['2026-12']||{}).days)||{})['01'];
              const moves1 = (S.moves||[]).filter(m => m.type==='판매' && m.by==='자동(POS)' && m.date==='2026-12-01');
              // second upload of the same day
              await A.readPos(f, 'suwon');
              if (S.ui.posPreview) { S.ui.posPreview.negOk = true; }
              const pv2 = S.ui.posPreview || {};
              const parsed2 = { newDays: pv2.newDays, deduct: pv2.deduct, lastPos: pv2.lastPos, n: ((pv2.days||[])[0]&&(pv2.days||[])[0].L||[]).length };
              await A.savePos();
              const b2 = (S.upBatches||[])[0];
              const day2 = ((((S.sales.suwon||{})['2026-12']||{}).days)||{})['01'];
              const moves2 = (S.moves||[]).filter(m => m.type==='판매' && m.by==='자동(POS)' && m.date==='2026-12-01');
              return {
                parsed, parsed2,
                b1: b1 && { rows: b1.rows, days: b1.days, file: b1.file, label: A.upBatchSize(b1) },
                b2: b2 && { rows: b2.rows, days: b2.days, label: A.upBatchSize(b2) },
                day1: day1 && { s: day1.s, q: day1.q, p: day1.p, n: Object.keys(day1.pr||{}).length },
                day2: day2 && { s: day2.s, q: day2.q, p: day2.p, n: Object.keys(day2.pr||{}).length },
                moves1: moves1.length, moves2: moves2.length,
                moves1q: moves1.reduce((a,m)=>a+Math.abs(m.qty||0),0),
                moves2q: moves2.reduce((a,m)=>a+Math.abs(m.qty||0),0),
              };
            }""", list(FIX.read_bytes()))

            rec('파싱', '하루 파일이어도 상품 3종을 읽음', (result.get('parsed') or {}).get('days') and result['parsed']['days'][0]['n']==3 and result['parsed']['days'][0]['q']==6, str(result.get('parsed')))
            rec('저장', '올린 파일은 1일 · 3종으로 표시', (result.get('b1') or {}).get('label')=='1일 · 3종' and result['b1'].get('rows')==3 and result['b1'].get('days')==1, str(result.get('b1')))
            rec('저장', '매출은 115,000원·6개·3종으로 저장', (result.get('day1') or {})=={'s':115000,'q':6,'p':3,'n':3}, str(result.get('day1')))
            rec('재업로드', '같은 날을 다시 올려도 매출이 두 배가 되지 않음', (result.get('day2') or {}).get('s')==115000 and result['day2'].get('q')==6, str(result.get('day2')))
            rec('재업로드', '이미 뺀 날짜는 판매 차감이 다시 늘지 않음', result.get('moves2')==result.get('moves1'), {'moves1': result.get('moves1'), 'moves2': result.get('moves2'), 'q1': result.get('moves1q'), 'q2': result.get('moves2q'), 'newDays': (result.get('parsed2') or {}).get('newDays')})

            # UI label on 올린 파일 card after second save
            page.evaluate("() => { SMGApp.S.view='sales'; SMGApp.render(); }")
            page.wait_for_timeout(400)
            vis = page.evaluate("""() => {
              const card = document.getElementById('upBatchCard');
              const t = card ? card.innerText : document.body.innerText;
              return { has: t.includes('1일') && t.includes('3종'), text: (card && card.innerText || '').slice(0, 400) };
            }""")
            rec('화면', '올린 파일 목록에 1일 · 3종이 보임', vis.get('has'), (vis.get('text') or '')[:240])
            browser.close()
    finally:
        proc.kill()
    failed = sum(1 for r in rows if r['status'] != '통과')
    print('---')
    print(f'{len(rows)-failed}/{len(rows)} 통과, 실패 {failed}')
    return 0 if failed==0 else 1

if __name__ == '__main__':
    sys.exit(main())
