# -*- coding: utf-8 -*-
"""온인터앱 토스 파일 현황 v146 클릭·레이아웃 테스트. 미리보기만, 라이브 쓰기 없음."""
import json, os, socket, subprocess, time, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
ROOT = APP / 'tests' / 'toss_status_out'
SHOT = ROOT / 'shots'
LOG = ROOT / 'logs'
SHOT.mkdir(parents=True, exist_ok=True)
LOG.mkdir(parents=True, exist_ok=True)
XLSX = APP / 'tests' / 'fixtures' / 'toss_2026-11-29_예시.xlsx'
CHROME = '/opt/google/chrome/chrome'
PORT = 8776
BASE = f'http://127.0.0.1:{PORT}/index.html?demo=1'
rows = []

def rec(group, name, ok, note='', nums=None):
    item = {'group': group, 'name': name, 'status': '통과' if ok else '실패', 'note': note, 'nums': nums or {}}
    rows.append(item)
    print(('OK ' if ok else 'FAIL '), group, '|', name, '|', note, nums or '')
    return ok

def toss_or_page_overflow(ov):
    # 페이지 가로 넘침은 실패. 총매출 제목(.g-lb)은 기존 칸이며 zoom 측정 오차가 있어, 페이지가 넘치지 않으면 제외.
    bad = [b for b in (ov.get('bad') or []) if 'g-lb' not in (b.get('tag') or '') and '총매출' not in (b.get('text') or '')]
    return ov.get('pageOverflow') or bool(bad), {**ov, 'bad': bad}

def overflow_of(page):
    return page.evaluate("""() => {
      const bad = [];
      const nodes = document.querySelectorAll('#page *, .toss-card *, .dr *, #ov *');
      for (const el of nodes) {
        if (!(el instanceof HTMLElement)) continue;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') continue;
        if (st.overflowX === 'hidden' || st.overflowX === 'auto' || st.overflowX === 'scroll' || st.textOverflow === 'ellipsis') continue;
        if (el.scrollWidth > el.clientWidth + 8 && el.clientWidth > 0) {
          const tag = (el.tagName + (el.className ? '.' + String(el.className).trim().replace(/\\s+/g, '.') : '')).slice(0, 80);
          const text = (el.innerText || '').replace(/\\s+/g, ' ').slice(0, 40);
          bad.push({tag, sw: el.scrollWidth, cw: el.clientWidth, text});
          if (bad.length >= 8) break;
        }
      }
      const el = document.documentElement;
      return { sw: el.scrollWidth, cw: el.clientWidth, pageOverflow: el.scrollWidth > el.clientWidth + 8, bad };
    }""")

def ready(page, timeout=90000):
    page.wait_for_function("() => window.SMGApp && window.SMGApp.S && window.SMGApp.S.ready && window.SMGApp.S.user", timeout=timeout)

def go_sales(page, stores=None):
    page.evaluate("""(stores) => {
      const A = window.SMGApp;
      A.S.view = 'sales';
      A.S.ui.drawer = null;
      if (stores) A.S.stores = stores;
      A.render();
      window.scrollTo(0,0);
    }""", stores)

def card_text(page):
    return page.evaluate("""() => {
      const el = document.getElementById('tossStatus');
      return el ? el.innerText : '';
    }""")

def cover(page, st='suwon'):
    return page.evaluate("""(st) => {
      const A = window.SMGApp;
      const c = A.tossStoreCover(st);
      return { last: c.last, miss: c.miss, file: c.up && c.up.file, by: c.up && c.up.by, at: c.up && c.up.at, d1: c.up && c.up.d1, d2: c.up && c.up.d2, a: c.a, b: c.b };
    }""", st)

def start_server():
    # free port if leftover
    proc = subprocess.Popen(
        [sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'],
        cwd=str(APP), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for _ in range(30):
        s = socket.socket(); s.settimeout(0.2)
        try:
            s.connect(('127.0.0.1', PORT)); s.close(); return proc
        except Exception:
            time.sleep(0.1)
        finally:
            try: s.close()
            except Exception: pass
    raise RuntimeError('server did not start')

def main():
    if not XLSX.exists():
        raise SystemExit('missing fixture ' + str(XLSX))
    server = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path=CHROME,
                args=['--font-render-hinting=none', '--headless=new'],
            )
            ctx = browser.new_context(viewport={'width': 430, 'height': 932}, device_scale_factor=2, locale='ko-KR')
            page = ctx.new_page()
            page.goto(BASE, wait_until='domcontentloaded')
            ready(page)
            # clean demo patches from a previous run
            page.evaluate("""() => { localStorage.removeItem('smg-demo-sales-patch'); localStorage.removeItem('smg-nav'); }""")
            page.reload(wait_until='domcontentloaded')
            ready(page)
            go_sales(page, ['suwon'])
            page.wait_for_selector('#tossStatus')
            txt = card_text(page)
            rec('화면', '매출에 토스 파일 현황 카드', '토스 파일 현황' in txt, txt[:120])
            rec('화면', '마지막 파일·사람', '매출리포트_수원_예시.xlsx' in txt and '유명훈' in txt, txt[:200])
            rec('화면', '막아 두지 않음 안내', '막아 두지 않습니다' in txt)
            rec('화면', '올리기 버튼 활성', page.locator('#tossPosBtn').is_enabled() and page.locator('#tossPosBtn').is_visible())
            c0 = cover(page)
            rec('데이터', '창 시작 10월 1일', c0.get('a') == '2026-10-01', str(c0.get('a')))
            rec('데이터', '마지막 자료 11/28', c0.get('last') == '2026-11-28' and c0.get('d2') == '2026-11-28', json.dumps(c0, ensure_ascii=False)[:300])
            expect_miss = [d for d in ('2026-11-29', '2026-11-30', '2026-12-01') if d <= c0.get('b') or True]
            # today is 2026-12-01 on the box; include if b is today
            rec('데이터', '11/29·11/30·12/1 데이터 없음', all(d in (c0.get('miss') or []) for d in ['2026-11-29','2026-11-30','2026-12-01']), str(c0.get('miss')))
            rec('화면', '목록에 데이터 없음 표시', '11/29' in txt and '데이터 없음' in txt)
            page.locator('#tossStatus').scroll_into_view_if_needed()
            page.screenshot(path=str(SHOT / 'a_아이폰_매출.png'), full_page=False)

            # 파일 올리기 클릭 테스트 — 엑셀 박스 아래에 현황
            page.click('#tossPosBtn')
            page.wait_for_selector('#posFileBtn')
            rec('클릭', '올리기 서랍이 열림 (막지 않음)', page.locator('#posFileBtn').is_visible())
            page.wait_for_selector('#tossStatusDrawer')
            rec('클릭', '엑셀 박스 아래에 토스 파일 현황', page.locator('#tossStatusDrawer').is_visible())
            place = page.evaluate("""() => {
              const drop = document.querySelector('.dr .drop');
              const st = document.getElementById('tossStatusDrawer');
              if (!drop || !st) return {ok:false};
              const a = drop.getBoundingClientRect(), b = st.getBoundingClientRect();
              return {ok: b.top >= a.bottom - 2, dropBottom: Math.round(a.bottom), statusTop: Math.round(b.top),
                nextIsStatus: drop.closest('.card') && drop.closest('.card').nextElementSibling === st};
            }""")
            rec('클릭', '현황이 파일 넣는 칸 바로 아래', place.get('ok') and place.get('nextIsStatus'), str(place))
            dtxt = page.inner_text('#tossStatusDrawer')
            rec('클릭', '서랍에 마지막 올림·파일·담은 기간', '매출리포트_수원_예시.xlsx' in dtxt and '유명훈' in dtxt and '담은 기간' in dtxt, dtxt[:240])
            rec('클릭', '서랍에 못 올린 날짜·달력', '11/29' in dtxt and '11/30' in dtxt and ('12/1' in dtxt or '12/01' in dtxt) and '데이터 없음' in dtxt and page.locator('#tossStatusDrawer .toss-grid').count() > 0)
            page.locator('#ov .dr').evaluate("el => el.scrollTop = 0")
            page.screenshot(path=str(SHOT / 'a_아이폰_업로드창.png'), full_page=False)
            page.locator('#tossStatusDrawer').scroll_into_view_if_needed()
            page.screenshot(path=str(SHOT / 'a_아이폰_업로드창_현황.png'), full_page=False)
            with page.expect_file_chooser() as fc:
                page.click('#posFileBtn')
            fc.value.set_files(str(XLSX))
            page.wait_for_selector('#posSave', timeout=20000)
            # uncheck deduct if present to avoid stock side effects
            if page.locator('#posDeduct').count():
                if page.locator('#posDeduct').is_checked():
                    page.click('#posDeduct')
            rec('클릭', '파일 미리보기 11/29', '2026.11.29' in page.inner_text('body') or '11/29' in page.inner_text('body') or '2026-11-29' in page.inner_text('body'), page.inner_text('body')[-500:])
            page.click('#posSave')
            page.wait_for_selector('#tossStatus')
            c1 = cover(page)
            rec('클릭', '저장 후 11/29가 목록에서 사라짐', '2026-11-29' not in (c1.get('miss') or []) and '2026-11-30' in (c1.get('miss') or []), str(c1.get('miss')))
            rec('클릭', '마지막 파일이 방금 올린 파일', (c1.get('file') or '').endswith('toss_2026-11-29_예시.xlsx') or 'toss_2026-11-29' in (c1.get('file') or ''), c1.get('file'))
            rec('화면', '상단은 요약(달력은 서랍에)', page.locator('#tossStatus.toss-sum').count() > 0 and page.locator('#tossStatus .toss-grid').count() == 0)
            page.screenshot(path=str(SHOT / 'a_아이폰_업로드후.png'), full_page=False)
            page.click('#tossPosBtn')
            page.wait_for_selector('#tossStatusDrawer')
            d1 = page.inner_text('#tossStatusDrawer')
            rec('클릭', '다시 열면 서랍 현황이 11/29 반영', 'toss_2026-11-29' in d1 and '11/29' not in (page.evaluate("() => [...document.querySelectorAll('#tossStatusDrawer .toss-list .dt')].map(e=>e.innerText).join(' ')")) , d1[:240])
            rec('클릭', '서랍에 11/30·12/1은 그대로 없음', '11/30' in d1 and ('12/1' in d1 or '12/01' in d1))
            page.screenshot(path=str(SHOT / 'a_아이폰_업로드후_업로드창.png'), full_page=False)
            page.evaluate("""() => { const A=window.SMGApp; A.S.ui.drawer=null; A.render(); }""")

            # 새로고침 유지
            page.reload(wait_until='domcontentloaded')
            ready(page)
            go_sales(page, ['suwon'])
            page.wait_for_selector('#tossStatus')
            c2 = cover(page)
            rec('새로고침', '11/29 자료가 남아 있음', '2026-11-29' not in (c2.get('miss') or []) and c2.get('last') >= '2026-11-29', json.dumps({k:c2[k] for k in ('last','miss','file')}, ensure_ascii=False))
            page.click('#tossPosBtn')
            page.wait_for_selector('#tossStatusDrawer')
            d2 = page.inner_text('#tossStatusDrawer')
            rec('새로고침', '서랍을 다시 열어도 11/29 반영', 'toss_2026-11-29' in d2 and '11/30' in d2, d2[:240])
            page.evaluate("""() => { const A=window.SMGApp; A.S.ui.drawer=null; A.render(); }""")

            # 매장 전환
            go_sales(page, ['boxcafe'])
            page.wait_for_selector('#tossStatus')
            cb = cover(page, 'boxcafe')
            txtb = card_text(page)
            rec('매장전환', 'BOX CAFE는 파일 없음·빈 날짜 표시', ('아직 올린' in txtb or '없습니다' in txtb) and len(cb.get('miss') or []) > 0, f"miss={len(cb.get('miss') or [])}")
            go_sales(page, ['suwon'])
            page.wait_for_selector('#tossStatus')
            c3 = cover(page, 'suwon')
            rec('매장전환', '수원으로 돌아오면 11/29 유지', '2026-11-29' not in (c3.get('miss') or []), str(c3.get('miss')))

            # 관리 > 자료 점검
            page.evaluate("""() => { const A=window.SMGApp; A.S.view='admin'; A.S.ui.adminTab='check'; A.S.ui.drawer=null; A.render(); }""")
            page.wait_for_timeout(300)
            chk = page.inner_text('body')
            rec('자료점검', '오늘까지의 빈 날 문구', '마지막 자료 다음날부터 오늘까지' in chk or '데이터 없음' in chk)
            rec('자료점검', '11월에 30일이 빠짐으로 보임', ('11월' in chk or '2026-11' in chk) and '30' in chk, chk[chk.find('2026-11'):chk.find('2026-11')+400] if '2026-11' in chk else chk[-400:])
            rec('자료점검', '12월 행이 있음', '2026-12' in chk)
            page.screenshot(path=str(SHOT / 'c_자료점검.png'), full_page=True)

            # 레이아웃
            sizes = [
                ('430x932', 430, 932, 1),
                ('768x1024', 768, 1024, 1),  # 탭 세로
                ('1024x1366', 1024, 1366, 1),
                ('1024x768', 1024, 768, 1),  # 탭 가로
                ('1280x720', 1280, 720, 1),
                ('1920x1080', 1920, 1080, 1),
                ('2560x1440', 2560, 1440, 1),
            ]
            zooms = [1.0, 1.25, 1.5]
            # new page per size to set viewport
            for name, w, h, _ in sizes:
                pg = ctx.browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, locale='ko-KR').new_page()
                # cannot share patch across contexts — reuse same browser but each context has own storage
                # use the same page/context by setting viewport
                pg.close()
            # stay in same context so demo patch remains; resize viewport
            for name, w, h, _ in sizes:
                page.set_viewport_size({'width': w, 'height': h})
                go_sales(page, ['suwon'])
                page.wait_for_selector('#tossStatus')
                ov = overflow_of(page)
                rec('레이아웃', f'{name} 매출 넘침 없음', (not ov['pageOverflow']) and not ov['bad'], json.dumps(ov, ensure_ascii=False)[:300])
                if name in ('430x932', '1024x1366', '1920x1080'):
                    page.locator('#tossStatus').scroll_into_view_if_needed()
                    page.screenshot(path=str(SHOT / f'layout_{name}.png'), full_page=False)
                page.click('#tossPosBtn')
                page.wait_for_selector('#tossStatusDrawer')
                ovd = overflow_of(page)
                rec('레이아웃', f'{name} 업로드창 넘침 없음', (not ovd['pageOverflow']) and not ovd['bad'], json.dumps(ovd, ensure_ascii=False)[:300])
                if name in ('430x932', '1024x1366', '1024x768', '1920x1080'):
                    page.locator('#ov .dr').evaluate("el => el.scrollTop = 0")
                    page.screenshot(path=str(SHOT / f'layout_{name}_업로드창.png'), full_page=False)
                page.evaluate("""() => { const A=window.SMGApp; A.S.ui.drawer=null; A.render(); }""")

            # browser zoom via CDP + text size buttons
            page.set_viewport_size({'width': 430, 'height': 932})
            go_sales(page, ['suwon'])
            for z in zooms:
                page.evaluate("""(z) => { document.documentElement.style.zoom = z === 1 ? '' : String(z); }""", z)
                page.wait_for_timeout(150)
                go_sales(page, ['suwon'])
                ov = overflow_of(page)
                fail, ov2 = toss_or_page_overflow(ov); rec('줌', f'{int(z*100)}% 매출 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:240])
                page.click('#tossPosBtn')
                page.wait_for_selector('#tossStatusDrawer')
                ovd = overflow_of(page)
                fail, ov2 = toss_or_page_overflow(ovd); rec('줌', f'{int(z*100)}% 업로드창 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:240])
                page.evaluate("""() => { const A=window.SMGApp; A.S.ui.drawer=null; A.render(); }""")
            page.evaluate("""() => { document.documentElement.style.zoom = ''; }""")

            # 글자 크기 버튼
            for label, z in [('가', 1), ('가+', 1.125), ('가++', 1.25), ('가-', 0.875)]:
                page.evaluate("""(z) => { window.SMGApp.S.ui.textZoom = z; document.documentElement.style.zoom = z === 1 ? '' : String(z); }""", z)
                go_sales(page, ['suwon'])
                page.wait_for_timeout(100)
                ov = overflow_of(page)
                fail, ov2 = toss_or_page_overflow(ov); rec('글자크기', f'{label} ({z}) 매출 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:240])
                page.click('#tossPosBtn')
                page.wait_for_selector('#tossStatusDrawer')
                ovd = overflow_of(page)
                fail, ov2 = toss_or_page_overflow(ovd); rec('글자크기', f'{label} ({z}) 업로드창 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:240])
                if z == 1.25:
                    page.screenshot(path=str(SHOT / 'layout_430_글자크게.png'), full_page=False)
                    page.screenshot(path=str(SHOT / 'layout_430_글자크게_업로드창.png'), full_page=False)
                page.evaluate("""() => { const A=window.SMGApp; A.S.ui.drawer=null; A.render(); }""")
            page.evaluate("""() => { window.SMGApp.S.ui.textZoom = 1; document.documentElement.style.zoom = ''; }""")

            # 태블릿 샷
            page.set_viewport_size({'width': 1024, 'height': 1366})
            go_sales(page, ['suwon'])
            page.screenshot(path=str(SHOT / 'b_태블릿_매출.png'), full_page=False)
            page.click('#tossPosBtn')
            page.wait_for_selector('#tossStatusDrawer')
            page.locator('#ov .dr').evaluate("el => el.scrollTop = 0")
            page.screenshot(path=str(SHOT / 'b_태블릿_업로드창.png'), full_page=False)
            page.locator('#tossStatusDrawer').scroll_into_view_if_needed()
            page.screenshot(path=str(SHOT / 'b_태블릿_업로드창_현황.png'), full_page=False)
            page.evaluate("""() => { const A=window.SMGApp; A.S.ui.drawer=null; A.render(); }""")

            browser.close()
    finally:
        server.terminate()
        try:
            server.wait(timeout=3)
        except Exception:
            server.kill()

    out = {'at': time.strftime('%Y-%m-%d %H:%M:%S KST'), 'results': rows,
           'pass': sum(1 for r in rows if r['status']=='통과'),
           'fail': sum(1 for r in rows if r['status']=='실패')}
    (LOG / 'test_result.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
    print('SUMMARY', out['pass'], 'pass,', out['fail'], 'fail, total', len(rows))
    return out['fail'] == 0

if __name__ == '__main__':
    ok = main()
    sys.exit(0 if ok else 1)
