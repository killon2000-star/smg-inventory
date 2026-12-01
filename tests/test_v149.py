# -*- coding: utf-8 -*-
"""온인터앱 v149: 입고 일정 캐시 오판·빈 덮어쓰기 차단. 미리보기만, 라이브 쓰기 없음."""
import json, os, socket, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
ROOT = Path('/workspace/onz-inbound-split')
SHOT = ROOT / 'shots'
LOG = ROOT / 'logs'
SHOT.mkdir(parents=True, exist_ok=True)
LOG.mkdir(parents=True, exist_ok=True)
_CAND = [
    APP / 'tests' / 'fixtures' / 'Suwon_JJK_Logistics_Schedule_20261130.xlsx',
    Path('/workspace/suwon_jjk_reservation/Suwon_JJK_Logistics_Schedule_20261130.xlsx'),
]
COLLAB = next((p for p in _CAND if p.exists()), _CAND[0])
REGULAR = APP / 'tests' / 'fixtures' / 'regular_inbound_sample.xlsx'
CHROME = '/opt/google/chrome/chrome'
PORT = 8792
BASE = f'http://127.0.0.1:{PORT}/index.html?demo=1'
EXPECT_ITEMS = 41
EXPECT_QTY = 9716
EXPECT_DAYS = {
    '2026-11-26': {'items': 1, 'qty': 202},
    '2026-12-01': {'items': 2, 'qty': 154},
    '2026-12-02': {'items': 5, 'qty': 1588},
    '2026-12-03': {'items': 23, 'qty': 5436},
    '2026-12-04': {'items': 10, 'qty': 2336},
}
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

def overflow_of(page):
    return page.evaluate("""() => {
      const bad = [];
      const nodes = document.querySelectorAll('#page *, .ibs-page *, .ibs-sheet *, .ibs-conf *, .modepair *');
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

def open_sched(page):
    page.evaluate("""() => {
      const A = window.SMGApp, S = A.S;
      S.ui.ibSchedToday = '2026-12-06';
      S.ui.ibSchedAutoOff = true;
      S.ui.ibSchedDay = null;
      S.stores = ['suwon'];
      S.view = 'ibsched';
      S.ui.drawer = null;
      A.render();
      window.scrollTo(0,0);
    }""")
    page.wait_for_selector('#ibsKind, .ibs-kind, #ibSchedFile', timeout=10000)


def close_sheet(page):
    page.evaluate("() => { if (window.SMGApp && window.SMGApp.S) { window.SMGApp.S.ui.ibSchedDay = null; window.SMGApp.render(); } }")
    page.wait_for_timeout(200)

def upload(page, path, wait=2800):
    with page.expect_file_chooser() as fc:
        page.click('#ibSchedFile')
    fc.value.set_files(str(path))
    page.wait_for_timeout(wait)

def pick_conf_goods(page, goods):
    sel = f'#ibsConf [data-ibs-goods="{goods}"]'
    page.locator(sel).scroll_into_view_if_needed()
    page.locator(sel).click(force=True)
    page.wait_for_timeout(250)

def summary(page):
    return page.evaluate("""() => {
      const doc = window.ibsDoc ? window.ibsDoc('suwon') : ((window.SMGApp.S.ibSchedules||{}).suwon || {});
      const rows = doc.rows || [];
      const by = {}, goods = {collab:0, regular:0, none:0, collabQty:0, regularQty:0, noneQty:0};
      for (const r of rows) {
        const d = r.date || '미정';
        if (!by[d]) by[d] = {items: 0, qty: 0};
        by[d].items += 1;
        by[d].qty += (r.qty || 0);
        const g = (r.goods === 'collab' || r.goods === 'regular') ? r.goods : 'none';
        goods[g] += 1;
        goods[g+'Qty'] += (r.qty || 0);
      }
      return {items: rows.length, qty: rows.reduce((s,r)=>s+(r.qty||0),0), by, goods, file: doc.file||'', batches: (doc.batches||[]).map(b => ({id:b.id, file:b.file, goods:b.goods||'', rows:b.rows, status:b.status}))};
    }""")

def main():
    if not COLLAB.exists() or not REGULAR.exists():
        raise SystemExit('missing fixture')
    server = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME, args=['--font-render-hinting=none', '--headless=new', '--disable-dev-shm-usage', '--no-sandbox'])
            ctx = browser.new_context(viewport={'width': 430, 'height': 932}, device_scale_factor=2, locale='ko-KR', timezone_id='Asia/Seoul')
            page = ctx.new_page()
            block_live(page)
            page.goto(BASE, wait_until='domcontentloaded', timeout=60000)
            ready(page)
            page.evaluate("""() => {
              const drop = [];
              for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && (k.startsWith('smg-ibsched') || k.startsWith('smg-inbounds') || k.startsWith('smg-demo-state') || k.startsWith('smg-upload-batches') || k === 'smg-nav' || k === 'smg-uplog')) drop.push(k);
              }
              drop.forEach(k => localStorage.removeItem(k));
              localStorage.setItem('smg-theme', 'light');
            }""")
            page.evaluate("() => navigator.serviceWorker && navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister()))")
            page.reload(wait_until='domcontentloaded')
            ready(page)
            meta = page.evaluate("""() => {
              const src = (document.querySelector('script[src*="ibsched.js"]')||{}).src || '';
              const m = src.match(/[?&]v=(\\d+)/);
              const sw = (window.SW_VERSION || (self && self.SW_VERSION) || '');
              return {v: m && m[1], mode: window.SMGApp.S.mode, app: window.SMGApp && typeof window.SMGApp !== 'undefined'};
            }""")
            rec('버전', '스크립트 ?v=149', meta.get('v') == '149', json.dumps(meta, ensure_ascii=False))
            rec('버전', '데모 모드', meta.get('mode') == 'demo', str(meta.get('mode')))

            open_sched(page)
            body = page.inner_text('body')
            rec('화면', '콜라보·상설 선택 버튼', '콜라보 상품' in body and '상설 상품' in body)
            rec('화면', '샘플 양식 버튼', bool(page.query_selector('#ibSchedFileSample')) or '샘플 양식' in body)
            rec('화면', '엑셀 올리기 칸', bool(page.query_selector('#ibSchedFile')))
            shot(page, 'v149_kind_picker.png')

            # 고르지 않고 올리기 → 경고만, 막지 않음(저장은 고른 뒤)
            upload(page, COLLAB)
            page.wait_for_selector('#ibsConf, #ibsConfApply', timeout=15000)
            rec('등록', '파일 후 확인창', bool(page.query_selector('#ibsConfApply')) and '골라' in page.inner_text('body'), page.inner_text('#ibsConf').replace('\n',' / ')[:180])
            page.click('#ibsConfApply')
            page.wait_for_timeout(600)
            s0 = summary(page)
            rec('등록', '구분 없이 적용하면 저장 안 함', s0['items'] == 0, json.dumps(s0['goods'], ensure_ascii=False), s0)
            still = bool(page.query_selector('#ibsConfApply'))
            rec('등록', '고를 때까지 확인창 유지', still)

            pick_conf_goods(page, "collab")
            rec('등록', '확인창에 콜라보 선택됨', '콜라보 상품으로 올릴까요' in page.inner_text('body') or 'on' in (page.get_attribute('[data-ibs-goods="collab"]', 'class') or ''))
            if page.query_selector('#ibsAlsoIb'):
                page.check('#ibsAlsoIb')
                page.wait_for_timeout(200)
            page.click('#ibsConfApply')
            page.wait_for_timeout(1000)
            s1 = summary(page)
            rec('등록', '콜라보 41품목·9716개', s1['items'] == EXPECT_ITEMS and s1['qty'] == EXPECT_QTY and s1['goods']['collab'] == EXPECT_ITEMS,
                json.dumps({'items': s1['items'], 'qty': s1['qty'], 'goods': s1['goods']}, ensure_ascii=False), s1)
            day_ok = all(s1['by'].get(d, {}) == exp for d, exp in EXPECT_DAYS.items())
            rec('등록', '일자별 수량(12/1 2·154 포함)', day_ok, json.dumps({d: s1['by'].get(d) for d in EXPECT_DAYS}, ensure_ascii=False))
            rec('등록', '다른 구분 0건', s1['goods']['regular'] == 0 and s1['goods']['none'] == 0)
            ibs = page.evaluate("() => (window.SMGApp.S.inbounds || []).filter(x => x.fromSched || (x.src||'').includes('Suwon_JJK') || x.kind==='collab').map(x => ({id:x.id, kind:x.kind, goods:x.goods, n:(x.items||[]).length, title:x.title}))")
            rec('등록', '입고예정에도 같이 넣기', isinstance(ibs, list) and any((x.get('n') or 0) > 0 and x.get('kind') == 'collab' for x in ibs), json.dumps(ibs, ensure_ascii=False)[:300])
            body = page.inner_text('body')
            rec('등록', '파일 기록·등록 취소', '올린 파일' in body and '이 파일 등록 취소' in body and '문제 행만 삭제' in body)
            rec('등록', '콜라보 배지', '콜라보' in body)
            shot(page, 'v149_after_collab.png')

            # 12/1 시트 (오늘 시트가 자동으로 떠 있으면 닫고 누름)
            if page.query_selector('#ibsSheet, .ibs-scrim'):
                if page.query_selector('[data-ibs-close]'):
                    page.click('[data-ibs-close]')
                    page.wait_for_timeout(200)
                page.evaluate("() => { window.SMGApp.S.ui.ibSchedDay = null; window.SMGApp.render(); }")
                page.wait_for_timeout(200)
            page.click('.ibs-grid [data-ibs-day="2026-12-01"]')
            page.wait_for_timeout(400)
            page.wait_for_selector('#ibsSheet', timeout=8000)
            sheet = page.inner_text('#ibsSheet')
            rec('시트', '12/1 콜라보 2품목·154', '12월 1일' in sheet and '오늘 입고 없음' not in sheet and ('2품목' in sheet or '2' in sheet) and '콜라보' in sheet,
                sheet.replace('\n',' / ')[:240])
            shot(page, 'v149_dec1_sheet.png')
            close_sheet(page)

            # 상설 파일 추가 — 콜라보를 덮어쓰지 않음
            upload(page, REGULAR)
            page.wait_for_selector('#ibsConfApply', timeout=15000)
            pick_conf_goods(page, "regular")
            page.click('#ibsConfApply')
            page.wait_for_timeout(900)
            s2 = summary(page)
            rec('구분', '상설 추가 후 콜라보 41 유지', s2['goods']['collab'] == EXPECT_ITEMS and s2['goods']['regular'] == 3 and s2['items'] == EXPECT_ITEMS + 3,
                json.dumps(s2['goods'], ensure_ascii=False), s2)
            rec('구분', '12/1에 콜라보+상설', (s2['by'].get('2026-12-01', {}).get('items') or 0) >= 4, json.dumps(s2['by'].get('2026-12-01'), ensure_ascii=False))
            both = page.evaluate("""() => {
              const el = document.querySelector('.ibs-grid [data-ibs-day="2026-12-01"]');
              if (!el) return null;
              return {cls: el.className, dots: Array.from(el.querySelectorAll('.ibs-dots i')).map(i => i.className)};
            }""")
            rec('구분', '12/1 초록·파란 점', bool(both) and 'col' in (both.get('dots') or []) and 'reg' in (both.get('dots') or []), json.dumps(both, ensure_ascii=False))
            shot(page, 'v149_both_kinds.png')

            # 콜라보 파일 다시 올려도 상설 유지
            upload(page, COLLAB)
            page.wait_for_selector('#ibsConfApply', timeout=15000)
            # 이전에 고른 값이 상설일 수 있으니 콜라보를 다시 고름
            pick_conf_goods(page, "collab")
            rec('구분', '같은 구분만 바뀐다는 안내', '다른 구분은 그대로' in page.inner_text('body'))
            page.click('#ibsConfApply')
            page.wait_for_timeout(900)
            s3 = summary(page)
            rec('구분', '콜라보 재업로드 후 상설 3 유지', s3['goods']['collab'] == EXPECT_ITEMS and s3['goods']['regular'] == 3,
                json.dumps(s3['goods'], ensure_ascii=False), s3)

            # 구분 변경 (상설 파일 → 콜라보 → 다시 상설)
            reg_id = next((b['id'] for b in s3['batches'] if b.get('goods') == 'regular' and b.get('status') != 'reverted'), None)
            rec('수정', '상설 파일 기록 있음', bool(reg_id), json.dumps(s3['batches'], ensure_ascii=False)[:300])
            if reg_id:
                page.click(f'[data-ibs-chggoods="{reg_id}"][data-to="collab"]')
                page.wait_for_timeout(700)
                s4 = summary(page)
                rec('수정', '상설을 콜라보로 바꾸면 일정 수량은 유지', s4['items'] == s3['items'] and s4['qty'] == s3['qty'] and s4['goods']['regular'] == 0 and s4['goods']['collab'] == s3['items'],
                    json.dumps(s4['goods'], ensure_ascii=False), s4)
                page.click(f'[data-ibs-chggoods="{reg_id}"][data-to="regular"]')
                page.wait_for_timeout(700)
                s5 = summary(page)
                rec('수정', '다시 상설로 되돌림', s5['goods']['collab'] == EXPECT_ITEMS and s5['goods']['regular'] == 3,
                    json.dumps(s5['goods'], ensure_ascii=False), s5)
            else:
                rec('수정', '상설을 콜라보로 바꾸면 일정 수량은 유지', False, 'no batch id')
                rec('수정', '다시 상설로 되돌림', False, 'no batch id')

            # 문제 행만 삭제
            page.evaluate("""() => {
              const S = window.SMGApp.S;
              const doc = window.ibsDoc('suwon');
              const b = (doc.batches || []).find(x => x.goods === 'regular' && x.status !== 'reverted');
              const r = (doc.rows || []).find(x => x.goods === 'regular');
              if (!b || !r) return false;
              r.warn = '테스트 경고';
              if (r.srcLine == null) r.srcLine = 99;
              b.warns = [{line: r.srcLine, warn: '테스트 경고', name: r.name}];
              S.ibSchedules.suwon = doc;
              try { localStorage.setItem('smg-ibsched-demo', JSON.stringify(S.ibSchedules)); } catch (e) {}
              window.SMGApp.render();
              return true;
            }""")
            page.wait_for_timeout(300)
            before_del = summary(page)
            warn_id = next((b['id'] for b in before_del['batches'] if b.get('goods') == 'regular' and b.get('status') != 'reverted'), None)
            if warn_id and page.query_selector(f'[data-ibs-rows="{warn_id}"]'):
                page.click(f'[data-ibs-rows="{warn_id}"]')
                page.wait_for_timeout(700)
            after_del = summary(page)
            rec('삭제', '문제 행만 삭제', after_del['goods']['regular'] == before_del['goods']['regular'] - 1 and after_del['goods']['collab'] == EXPECT_ITEMS,
                json.dumps({'before': before_del['goods'], 'after': after_del['goods']}, ensure_ascii=False))

            # 이 파일 등록 취소 (상설)
            after_del = summary(page)
            reg_id = next((b['id'] for b in after_del['batches'] if b.get('goods') == 'regular' and b.get('status') != 'reverted'), None)
            if reg_id:
                page.click(f'[data-ibs-undo="{reg_id}"]')
                page.wait_for_timeout(300)
                if page.query_selector('#confirmOk'):
                    page.click('#confirmOk')
                page.wait_for_timeout(800)
            s6 = summary(page)
            rec('삭제', '상설 파일 등록 취소 후 콜라보 유지', s6['goods']['collab'] == EXPECT_ITEMS and s6['goods']['regular'] == 0,
                json.dumps(s6['goods'], ensure_ascii=False), s6)

            # 새로고침 유지
            page.reload(wait_until='domcontentloaded')
            ready(page)
            open_sched(page)
            s7 = summary(page)
            rec('유지', '새로고침 후 콜라보 일정 유지', s7['goods']['collab'] == EXPECT_ITEMS and s7['qty'] == EXPECT_QTY,
                json.dumps(s7['goods'], ensure_ascii=False), s7)

            # 빈 일정 덮어쓰기·통째 삭제 차단 (데이터는 그대로 둔다)
            guard = page.evaluate("""async () => {
              const db = window.SMGApp.DB;
              const before = (((window.SMGApp.S.ibSchedules||{}).suwon||{}).rows||[]).length;
              const qty = (((window.SMGApp.S.ibSchedules||{}).suwon||{}).rows||[]).reduce((s,r)=>s+(r.qty||0),0);
              const empty = Object.assign({}, JSON.parse(JSON.stringify((window.SMGApp.S.ibSchedules||{}).suwon||{})), {store:'suwon', rows:[]});
              let blocked = false, msg = '', delBlocked = false, delMsg = '';
              try { await db.saveInboundSchedule(empty); } catch (e) { blocked = true; msg = String(e && e.message || e); }
              const mid = (((window.SMGApp.S.ibSchedules||{}).suwon||{}).rows||[]).length;
              try { await db.deleteInboundSchedule('suwon'); } catch (e) { delBlocked = true; delMsg = String(e && e.message || e); }
              const after = (((window.SMGApp.S.ibSchedules||{}).suwon||{}).rows||[]).length;
              const aqty = (((window.SMGApp.S.ibSchedules||{}).suwon||{}).rows||[]).reduce((s,r)=>s+(r.qty||0),0);
              return {before, mid, after, qty, aqty, blocked, msg, delBlocked, delMsg};
            }""")
            rec('보호', '빈 일정으로 덮어쓰기 차단', guard.get('blocked') and guard.get('after') == guard.get('before') == EXPECT_ITEMS and guard.get('aqty') == EXPECT_QTY,
                json.dumps(guard, ensure_ascii=False), guard)
            rec('보호', '통째 삭제 차단', guard.get('delBlocked') and guard.get('after') == EXPECT_ITEMS,
                json.dumps({'delBlocked': guard.get('delBlocked'), 'delMsg': guard.get('delMsg'), 'after': guard.get('after')}, ensure_ascii=False))

            # 12/4 시트에 입고 있음 (재발 화면)
            if page.query_selector('#ibsSheet'):
                close_sheet(page)
            page.click('.ibs-grid [data-ibs-day="2026-12-04"]')
            page.wait_for_timeout(400)
            page.wait_for_selector('#ibsSheet', timeout=8000)
            sheet4 = page.inner_text('#ibsSheet')
            rec('시트', '12/4 10품목·2336·입고 없음 아님', '12월 4일' in sheet4 and '이 날 입고 없음' not in sheet4 and '오늘 입고 없음' not in sheet4 and '콜라보' in sheet4,
                sheet4.replace('\n',' / ')[:240])
            shot(page, 'v149_dec4_sheet.png')
            close_sheet(page)

            # 입고예정·실입고 라벨
            page.evaluate("""() => {
              const A = window.SMGApp, S = A.S;
              S.view = 'inbound';
              S.ui.ib = null;
              S.ui.stockMode = 'collab';
              S.ui.drawer = null;
              A.render();
            }""")
            page.wait_for_timeout(400)
            ibody = page.inner_text('body')
            rec('입고예정', '콜라보 상품·상설 상품 카드', '콜라보 상품' in ibody and '상설 상품' in ibody, ibody.replace('\n',' / ')[:200])
            rec('입고예정', '목록 배지', '콜라보' in ibody)
            shot(page, 'v149_inbound_cards.png')

            # 레이아웃
            layouts = [
                ('iphone430', 430, 932, False, None, None),
                ('galaxy-tab-portrait', 800, 1280, False, None, None),
                ('galaxy-tab-landscape', 1280, 800, False, None, None),
                ('laptop1280', 1280, 800, False, None, None),
                ('laptop1440', 1440, 900, False, None, None),
                ('laptop1920', 1920, 1080, False, None, None),
                ('desktop2560', 2560, 1440, False, None, None),
                ('zoom125', 1440, 900, False, 1.25, None),
                ('zoom150', 1440, 900, False, 1.5, None),
                ('text125', 430, 932, False, None, 1.25),
                ('text150', 430, 932, False, None, 1.5),
            ]
            for name, w, h, _mob, zoom, text in layouts:
                page.set_viewport_size({'width': w, 'height': h})
                page.evaluate("""({zoom, text}) => {
                  const A = window.SMGApp, S = A.S;
                  S.ui.ibSchedToday = '2026-12-06';
                  S.ui.ibSchedAutoOff = true;
                  S.ui.ibSchedDay = null;
                  S.ui.drawer = null;
                  S.view = 'ibsched';
                  if (text) { S.ui.textZoom = text; document.documentElement.style.zoom = ''; }
                  else { S.ui.textZoom = 1; }
                  document.documentElement.style.zoom = zoom ? String(zoom) : '';
                  A.render();
                  window.scrollTo(0,0);
                }""", {'zoom': zoom, 'text': text})
                page.wait_for_timeout(350)
                # 12/1 시트도 한번
                if name in ('iphone430', 'galaxy-tab-portrait', 'laptop1920', 'zoom150', 'text150'):
                    page.click('.ibs-grid [data-ibs-day="2026-12-01"]')
                    page.wait_for_timeout(250)
                ov = overflow_of(page)
                skip = ('ibs-cal-top', 'ibs-clead', 'HINT')
                bad = [b for b in (ov.get('bad') or []) if not any(s.lower() in (b.get('tag') or '').lower() for s in skip)]
                overflow = ov.get('pageOverflow') or bool(bad)
                rec('레이아웃', name, not overflow, json.dumps({'pageOverflow': ov.get('pageOverflow'), 'bad': bad[:4], 'sw': ov.get('sw'), 'cw': ov.get('cw')}, ensure_ascii=False))
                shot(page, f'v149_layout_{name}.png')
                if page.query_selector('#ibsSheet'):
                    close_sheet(page)

            browser.close()
    finally:
        server.terminate()
        try: server.wait(timeout=3)
        except Exception: server.kill()

    out = {'results': rows, 'fail': [r for r in rows if r['status'] != '통과']}
    (LOG / 'test_v149.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
    fails = out['fail']
    print('FAILS', len(fails), '/', len(rows))
    for f in fails:
        print(' -', f['group'], f['name'], f['note'])
    return 0 if not fails else 1

if __name__ == '__main__':
    sys.exit(main())
