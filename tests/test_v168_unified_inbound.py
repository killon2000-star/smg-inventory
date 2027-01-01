
# -*- coding: utf-8 -*-
"""v168 입고 파일 통합 등록. 로컬 데모에서만 실행하며 외부 요청은 차단한다."""
import functools, http.server, socketserver, tempfile, threading
from pathlib import Path
from urllib.parse import urlparse
import openpyxl
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

def workbook(path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = '입고'
    ws.append(['No.', '팝업명', '시작일', '종료일', '매장', '구분', '상품명', '바코드', '판매가(VAT포함)', '랜덤여부', '입고예정(DP포함)', '실입고수량', '비고'])
    rows = []
    for i in range(22):
        gift = i >= 20
        plan = [4200, 1500][i - 20] if gift else (400 if i == 18 else 300 if i == 19 else 0)
        rows.append([i + 1, '검증용 협업 상품', '2027-01-01', '2027-01-10', '수원 SMG STORE',
                     '특전' if gift else '판매', f'검증용 협업 상품 {i + 1}', f'0099{i:09d}',
                     0 if gift else 5000, 'N', plan, None, ''])
    # 18종 실입고: 일부 차이 포함, 나머지는 미입고
    # 합계 18종 예정 = 9,600, 미입고 4종 예정 = 6,400
    plans = [550 for _ in range(18)]
    plans[-1] = 9600 - sum(plans[:-1])
    for i in range(18):
        rows[i][10] = plans[i]
        rows[i][11] = plans[i] - ([100, 200, 100, 100][i] if i < 4 else 0)
    for r in rows:
        ws.append(r)
        ws.cell(ws.max_row, 8).number_format = '@'
    ws.append([None, '합계(판매 20종)'])
    wb.save(path)
    return rows

def upload(pg, path):
    with pg.expect_file_chooser() as fc:
        pg.locator('#ibUnifiedGo').click()
    fc.value.set_files(str(path))
    pg.locator('#unifiedInbound').wait_for()

def inbound_view(pg):
    pg.evaluate("()=>{const S=SMGApp.S;S.view='inbound';S.stores=['suwon'];S.ui.ib=null;S.ui.drawer=null;SMGApp.render();}")

def main():
    server = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    try:
        with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
            path = Path(tmp) / 'inbound.xlsx'
            rows = workbook(path)
            codes = [r[7] for r in rows]
            browser = p.webkit.launch()
            ctx = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', locale='ko-KR')
            pg = ctx.new_page()
            def local_only(route):
                u = urlparse(route.request.url)
                if u.scheme in ('data', 'blob') or u.hostname in ('127.0.0.1', 'localhost') or (u.hostname == 'www.gstatic.com' and u.path.startswith('/firebasejs/')) or (u.hostname == 'cdnjs.cloudflare.com' and u.path.startswith('/ajax/libs/xlsx/')):
                    route.continue_()
                else:
                    route.abort()
            pg.route('**/*', local_only)
            def expose(route):
                s = (ROOT / 'app.js').read_text().replace('window.SMGApp = {', 'window.__v168={priceOf};\nwindow.SMGApp = {', 1)
                route.fulfill(status=200, content_type='application/javascript', body=s)
            pg.route('**/app.js*', expose)
            errors = []
            pg.on('pageerror', lambda e: errors.append(str(e)))
            def ready():
                pg.wait_for_function("()=>window.SMGApp&&SMGApp.S&&SMGApp.S.ready&&SMGApp.S.user")
                assert pg.evaluate("SMGApp.S.mode") == 'demo'
            def snapshot():
                return pg.evaluate("""codes=>codes.map(c=>{
                  const S=SMGApp.S,p=S.products.find(p=>p.barcode===c);
                  return p?{barcode:p.barcode,kind:p.kind,price:p.price,effective:__v168.priceOf(p),q:Number((S.stock.suwon||{})[p.id]||0)}:null;
                })""", codes)

            pg.goto(base + '/index.html?demo=1'); ready()
            inbound_view(pg); upload(pg, path)
            assert all(x is None for x in snapshot())
            text = pg.locator('#unifiedInbound').inner_text()
            expected_plan = sum(r[10] for r in rows)
            expected_actual = sum(r[11] or 0 for r in rows)
            for token in ['22종', f'{expected_plan:,}개', '실입고 18종', f'{expected_actual:,}개', '다른 상품 4종', '빈칸인 상품 4종']:
                assert token in text, (token, text)
            assert pg.locator('[data-uniok]').is_enabled()
            pg.locator('[data-uniok]').click()
            pg.wait_for_function("()=>SMGApp.S.inbounds.some(x=>x.status==='received'&&/검증용 협업 상품/.test(x.title))")
            after = snapshot()
            for r, x in zip(rows, after):
                assert x and isinstance(x['barcode'], str) and x['barcode'] == r[7], (r, x)
                assert x['q'] == (r[11] or 0), (r, x)
                if r[5] == '특전':
                    assert x['kind'] == '특전' and x['price'] == 0 and x['effective'] == 0, x
            missing = pg.evaluate("SMGApp.S.inbounds.find(x=>/검증용 협업 상품/.test(x.title)).items.filter(x=>x.notReceived).length")
            assert missing == 4
            pg.reload(); ready()
            assert snapshot() == after
            pg.evaluate("()=>{const S=SMGApp.S;S.stores=['suwon'];S.view='products';S.ui.q='';S.ui.ip='';SMGApp.render();}")
            assert pg.locator('tr[data-pid]').filter(has_text='검증용 협업 상품').count() == 22
            inbound_view(pg); upload(pg, path)
            assert pg.locator('#uniDuplicate').is_visible()
            assert pg.locator('[data-uniok]').is_disabled()
            assert not errors, errors
            print('PASS', len(rows), '상품 · 예정', expected_plan, '· 실입고', expected_actual)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()

if __name__ == '__main__':
    main()
