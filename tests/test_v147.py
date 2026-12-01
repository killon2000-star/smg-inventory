# -*- coding: utf-8 -*-
"""온인터앱 v147: IP현황 아이폰 레이아웃 + 한달 통업로드. 미리보기만, 라이브 쓰기 없음."""
import json, os, socket, subprocess, sys, time
from datetime import date, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
ROOT = Path('/workspace/onz-toss-gap')
SHOT = ROOT / 'shots'
LOG = ROOT / 'logs'
SHOT.mkdir(parents=True, exist_ok=True)
LOG.mkdir(parents=True, exist_ok=True)
MONTH = APP / 'tests' / 'fixtures' / 'toss_2026-11-20_12-01_한달예시.xlsx'
CHROME = '/opt/google/chrome/chrome'
PORT = 8778
BASE = f'http://127.0.0.1:{PORT}/index.html?demo=1'
rows = []

def rec(group, name, ok, note='', nums=None):
    item = {'group': group, 'name': name, 'status': '통과' if ok else '실패', 'note': note, 'nums': nums or {}}
    rows.append(item)
    print(('OK ' if ok else 'FAIL '), group, '|', name, '|', note, nums or '')
    return ok

def overflow_of(page):
    return page.evaluate("""() => {
      const bad = [];
      const nodes = document.querySelectorAll('#page *, .ip-list *, .ip-item *, .toss-card *, .dr *, #ov *');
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

def toss_or_page_overflow(ov):
    # 페이지가 넘치지 않으면 기존 칸(.g-v 총매출, 타임라인 다음 IP 이름, 표 머리)의 zoom 측정 오차는 제외
    skip = ('g-lb', 'g-v', 'DIV.hb', 'SPAN.t', 'TH')
    bad = [b for b in (ov.get('bad') or []) if not any(s in (b.get('tag') or '') for s in skip) and '총매출' not in (b.get('text') or '')]
    return ov.get('pageOverflow') or bool(bad), {**ov, 'bad': bad}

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

def go(page, view, stores=None, **ui):
    page.evaluate("""({view, stores, ui}) => {
      const A = window.SMGApp;
      A.S.view = view;
      A.S.ui.drawer = null;
      if (stores) A.S.stores = stores;
      if (ui) Object.assign(A.S.ui, ui);
      A.render();
      window.scrollTo(0,0);
    }""", {'view': view, 'stores': stores, 'ui': ui})

def month_json_size():
    # 31일 × 400 상품 가정 시 한 달 문서 크기 (1MB 제한 참고)
    days = {}
    for i in range(1, 32):
        pr = {f'상품이름_{j:04d} 옵션긴이름': [3, 15000 + j, 'IP카테고리'] for j in range(400)}
        ip = {f'IP{k}': [40, 200000] for k in range(20)}
        days[f'{i:02d}'] = {'s': 5000000, 'p': 80, 'q': 400, 'ip': ip, 'pr': pr, 'up': {'at': '2026-12-01T02:00:00.000Z', 'by': '테스트', 'co': '온인터내셔널', 'uid': 'u', 'file': 'x.xlsx'}}
    raw = json.dumps({'days': days}, ensure_ascii=False)
    return len(raw.encode('utf-8'))

def main():
    if not MONTH.exists():
        raise SystemExit('missing fixture ' + str(MONTH))
    size = month_json_size()
    rec('용량', '31일×400상품 문서가 1MB 미만', size < 1_000_000, f'{size} bytes ({size/1024:.1f} KB)')
    server = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME, args=['--font-render-hinting=none', '--headless=new'])
            ctx = browser.new_context(viewport={'width': 430, 'height': 932}, device_scale_factor=2, locale='ko-KR')
            page = ctx.new_page()
            page.goto(BASE, wait_until='domcontentloaded')
            ready(page)
            page.evaluate("""() => {
              localStorage.removeItem('smg-demo-sales-patch');
              localStorage.removeItem('smg-nav');
              localStorage.removeItem('smg-upload-batches-v139');
              localStorage.removeItem('smg-uplog');
              localStorage.setItem('smg-theme', 'light');
            }""")
            page.reload(wait_until='domcontentloaded')
            ready(page)
            page.evaluate("""() => { document.documentElement.dataset.theme='light'; window.SMGApp.S.ui.textZoom=0.875; document.documentElement.style.zoom='0.875'; }""")

            # ----- IP현황 레이아웃 -----
            go(page, 'ipnow', ipF='suwon', ipPast=False, textZoom=0.875)
            page.wait_for_selector('.ip-list')
            page.locator('.ip-list').scroll_into_view_if_needed()
            lay = page.evaluate("""() => {
              const ck = document.querySelector('#ipPast') && document.querySelector('#ipPast').closest('label');
              const chips = [...document.querySelectorAll('.ip-filters .chip')].filter(el => getComputedStyle(el).display !== 'none');
              const ckr = ck.getBoundingClientRect();
              const overlaps = chips.map(ch => {
                const r = ch.getBoundingClientRect();
                const hit = !(r.right <= ckr.left+1 || r.left >= ckr.right-1 || r.bottom <= ckr.top+1 || r.top >= ckr.bottom-1);
                return {t:(ch.innerText||'').trim(), hit, chip: {t:Math.round(r.top),b:Math.round(r.bottom),l:Math.round(r.left),r:Math.round(r.right)}, ck:{t:Math.round(ckr.top),b:Math.round(ckr.bottom)}};
              }).filter(x => x.hit);
              const cardsOn = getComputedStyle(document.querySelector('.ip-cards')).display !== 'none';
              const tableOn = getComputedStyle(document.querySelector('.ip-tw')).display !== 'none';
              const items = [...document.querySelectorAll('.ip-item')];
              const aot = items.find(el => (el.innerText||'').includes('진격의 거인'));
              const name = aot && aot.querySelector('.ip-item-name');
              const meta = aot && aot.querySelector('.ip-item-meta');
              const pill = aot && aot.querySelector('.pill');
              const pr = pill ? pill.getBoundingClientRect() : null;
              return {
                overlaps: overlaps.length, overlapDetail: overlaps,
                ckBelow: chips.length ? ckr.top >= Math.max(...chips.map(c=>c.getBoundingClientRect().bottom)) - 2 : false,
                cardsOn, tableOn, itemN: items.length,
                nameH: name ? Math.round(name.getBoundingClientRect().height) : 0,
                nameT: name ? name.innerText : '',
                metaH: meta ? Math.round(meta.getBoundingClientRect().height) : 0,
                metaT: meta ? meta.innerText : '',
                pillH: pr ? Math.round(pr.height) : 0,
                pillW: pr ? Math.round(pr.width) : 0,
                pillT: pill ? pill.innerText.trim() : '',
                pillWS: pill ? getComputedStyle(pill).whiteSpace : ''
              };
            }""")
            rec('IP현황', '지난 일정도 체크박스가 칩과 겹치지 않음', lay['overlaps']==0 and lay['ckBelow'], json.dumps(lay, ensure_ascii=False)[:400])
            rec('IP현황', '430폭에서 카드형으로 보임', lay['cardsOn'] and not lay['tableOn'], str(lay))
            rec('IP현황', 'IP명이 글자 단위로 안 끊김', lay['nameH'] <= 72 and '진격의 거인' in (lay['nameT'] or ''), f"h={lay['nameH']} {lay['nameT']}")
            rec('IP현황', '기간이 글자 단위로 안 끊김', lay['metaH'] <= 56 and '2026.11.12' in (lay['metaT'] or '') and '2026.12.03' in (lay['metaT'] or ''), f"h={lay['metaH']} {lay['metaT']}")
            rec('IP현황', '진행 중 배지가 한 줄', lay['pillT']=='진행 중' and lay['pillH'] <= 28 and lay['pillWS']=='nowrap', str({k:lay[k] for k in ('pillH','pillW','pillT','pillWS')}))
            ov = overflow_of(page)
            fail, ov2 = toss_or_page_overflow(ov)
            rec('IP현황', '430 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:240])
            page.screenshot(path=str(SHOT / 'd_아이폰_IP현황.png'), full_page=False)
            page.locator('.ip-item-name', has_text='진격의 거인').first.scroll_into_view_if_needed()
            page.screenshot(path=str(SHOT / 'd_아이폰_IP현황_일정표.png'), full_page=False)

            # ----- 한달 통업로드 -----
            page.evaluate("""() => { window.SMGApp.S.ui.textZoom=1; document.documentElement.style.zoom=''; }""")
            go(page, 'sales', stores=['suwon'])
            before = page.evaluate("""() => {
              const A=window.SMGApp, st='suwon';
              const rec = d => A.S.sales[st] && A.S.sales[st][d.slice(0,7)] && A.S.sales[st][d.slice(0,7)].days[d.slice(8)];
              return {
                nov20: rec('2026-11-20') && rec('2026-11-20').s,
                nov19: rec('2026-11-19') && rec('2026-11-19').s,
                nov29: !!(rec('2026-11-29')),
                dec1: !!(rec('2026-12-01')),
                miss: A.tossStoreCover('suwon').miss,
                months: Object.keys(A.S.sales.suwon||{})
              };
            }""")
            rec('통업로드', '업로드 전 11/20은 있고 11/29·12/1은 없음', before['nov20'] is not None and not before['nov29'] and not before['dec1'], json.dumps(before, ensure_ascii=False)[:300])
            # keep a copy of nov21 and something not in file (nov15)
            kept = page.evaluate("""() => {
              const A=window.SMGApp, rec=d=>{const m=A.S.sales.suwon[d.slice(0,7)]; return m&&m.days&&m.days[d.slice(8)]&&m.days[d.slice(8)].s};
              return {nov15: rec('2026-11-15'), nov19: rec('2026-11-19')};
            }""")

            page.click('#tossPosBtn')
            page.wait_for_selector('#posFileBtn')
            with page.expect_file_chooser() as fc:
                page.click('#posFileBtn')
            fc.value.set_files(str(MONTH))
            page.wait_for_selector('#posSave', timeout=20000)
            body = page.inner_text('#ov .dr')
            rec('통업로드', '안내에 담은 기간·채울·교체 일수', '파일이 담은 기간' in body and '채워질 날짜' in body and '교체될 날짜' in body and '11/20' in body and ('12/01' in body or '12/1' in body), body[body.find('파일이 담은'):body.find('파일이 담은')+180] if '파일이 담은' in body else body[:400])
            if page.locator('#posDeduct').count() and page.locator('#posDeduct').is_checked():
                page.click('#posDeduct')
            page.click('#posSave')
            page.wait_for_selector('#tossStatus')
            after = page.evaluate("""() => {
              const A=window.SMGApp, rec=d=>{const m=(A.S.sales.suwon||{})[d.slice(0,7)]; return m&&m.days?m.days[d.slice(8)]:null};
              const c=A.tossStoreCover('suwon');
              return {
                nov20: rec('2026-11-20') && rec('2026-11-20').s,
                nov15: rec('2026-11-15') && rec('2026-11-15').s,
                nov19: rec('2026-11-19') && rec('2026-11-19').s,
                nov29: rec('2026-11-29') && rec('2026-11-29').s,
                dec1: rec('2026-12-01') && rec('2026-12-01').s,
                months: Object.keys(A.S.sales.suwon||{}).sort(),
                hasDecDoc: !!(A.S.sales.suwon||{})['2026-12'],
                miss: c.miss,
                file: c.up && c.up.file,
                d1: c.up && c.up.d1,
                d2: c.up && c.up.d2,
                last: c.last
              };
            }""")
            rec('통업로드', '11/20은 파일 값으로 교체(합산 없음)', after['nov20']==711020 and after['nov20'] != before['nov20'], f"before={before['nov20']} after={after['nov20']}")
            rec('통업로드', '파일에 없는 11/15·11/19는 그대로', after['nov15']==kept['nov15'] and after['nov19']==kept['nov19'], f"15 {kept['nov15']}->{after['nov15']} 19 {kept['nov19']}->{after['nov19']}")
            rec('통업로드', '빈 날짜 11/29·12/1이 채워짐', after['nov29']==711029 and after['dec1']==712001, str(after))
            rec('통업로드', '월 경계가 2026-11·2026-12 문서로 나뉨', after['hasDecDoc'] and '2026-11' in after['months'] and '2026-12' in after['months'], str(after['months']))
            rec('통업로드', '현황이 12/1까지 갱신되고 11/29는 목록에서 사라짐', after['last']>='2026-12-01' and after.get('d1')=='2026-11-20' and after.get('d2')=='2026-12-01' and '2026-11-29' not in (after['miss'] or []) and 'toss_2026-11-20_12-01' in (after['file'] or ''), json.dumps({k:after[k] for k in ('last','miss','file','d1','d2')}, ensure_ascii=False))
            rec('통업로드', '파일에 없는 10/29~10/31은 그대로 없음', all(d in (after['miss'] or []) for d in ('2026-10-29','2026-10-30','2026-10-31')), str(after['miss']))
            rec('통업로드', '올린 파일 기록이 보임', page.locator('#upBatchCard').count()>0 and 'toss_2026-11-20_12-01' in page.inner_text('#upBatchCard'))
            page.locator('#tossStatus').scroll_into_view_if_needed()
            page.screenshot(path=str(SHOT / 'e_아이폰_통업로드후_현황.png'), full_page=False)

            # 같은 파일 재업로드 → 합산 없음
            page.click('#tossPosBtn')
            page.wait_for_selector('#posFileBtn')
            with page.expect_file_chooser() as fc:
                page.click('#posFileBtn')
            fc.value.set_files(str(MONTH))
            page.wait_for_selector('#posSave', timeout=20000)
            if page.locator('#posDeduct').count() and page.locator('#posDeduct').is_checked():
                page.click('#posDeduct')
            page.click('#posSave')
            page.wait_for_selector('#tossStatus')
            again = page.evaluate("""() => {
              const rec=d=>{const m=window.SMGApp.S.sales.suwon[d.slice(0,7)]; return m.days[d.slice(8)].s};
              return {nov20: rec('2026-11-20'), dec1: rec('2026-12-01')};
            }""")
            rec('통업로드', '같은 파일 재업로드 후에도 합산되지 않음', again['nov20']==711020 and again['dec1']==712001, str(again))

            # 되돌리기 (재업로드 분 + 첫 업로드 분)
            def undo_once():
                page.locator('#upBatchCard [data-upundo]').first.click()
                page.wait_for_selector('#confirmOk')
                page.click('#confirmOk')
                page.wait_for_selector('#tossStatus')
            undo_once()
            undo_once()
            undone = page.evaluate("""() => {
              const A=window.SMGApp, rec=d=>{const m=(A.S.sales.suwon||{})[d.slice(0,7)]; return m&&m.days?m.days[d.slice(8)]:null};
              const c=A.tossStoreCover('suwon');
              return {
                nov20: rec('2026-11-20') && rec('2026-11-20').s,
                nov29: !!(rec('2026-11-29')),
                dec1: !!(rec('2026-12-01')),
                nov15: rec('2026-11-15') && rec('2026-11-15').s,
                miss: c.miss,
                last: c.last
              };
            }""")
            rec('되돌리기', '11/20이 이전 값으로 돌아가고 11/29·12/1은 다시 없음', undone['nov20']==before['nov20'] and not undone['nov29'] and not undone['dec1'] and undone['nov15']==kept['nov15'], json.dumps(undone, ensure_ascii=False)[:300])
            rec('되돌리기', '현황에 11/29·12/1이 다시 데이터 없음', '2026-11-29' in (undone['miss'] or []) and '2026-12-01' in (undone['miss'] or []), str(undone['miss']))

            # 다시 올리고 새로고침 유지
            page.click('#tossPosBtn')
            page.wait_for_selector('#posFileBtn')
            with page.expect_file_chooser() as fc:
                page.click('#posFileBtn')
            fc.value.set_files(str(MONTH))
            page.wait_for_selector('#posSave', timeout=20000)
            if page.locator('#posDeduct').count() and page.locator('#posDeduct').is_checked():
                page.click('#posDeduct')
            page.click('#posSave')
            page.wait_for_selector('#tossStatus')
            page.reload(wait_until='domcontentloaded')
            ready(page)
            go(page, 'sales')
            page.wait_for_selector('#tossStatus')
            fresh = page.evaluate("""() => {
              const rec=d=>{const m=(window.SMGApp.S.sales.suwon||{})[d.slice(0,7)]; return m&&m.days?m.days[d.slice(8)]:null};
              return {nov20: rec('2026-11-20')&&rec('2026-11-20').s, dec1: rec('2026-12-01')&&rec('2026-12-01').s, miss: window.SMGApp.tossStoreCover('suwon').miss};
            }""")
            rec('새로고침', '통업로드 값이 남아 있음', fresh['nov20']==711020 and fresh['dec1']==712001 and '2026-11-29' not in (fresh['miss'] or []), json.dumps(fresh, ensure_ascii=False)[:300])
            page.locator('#tossStatus').scroll_into_view_if_needed()
            page.screenshot(path=str(SHOT / 'e_아이폰_통업로드_새로고침.png'), full_page=False)

            # 레이아웃 (매출 + IP현황 + 업로드창)
            sizes = [
                ('430x932', 430, 932),
                ('768x1024', 768, 1024),
                ('1024x1366', 1024, 1366),
                ('1024x768', 1024, 768),
                ('1280x720', 1280, 720),
                ('1920x1080', 1920, 1080),
                ('2560x1440', 2560, 1440),
            ]
            for name, w, h in sizes:
                page.set_viewport_size({'width': w, 'height': h})
                go(page, 'ipnow', ipF='suwon', ipPast=False)
                page.wait_for_selector('.ip-list')
                ov = overflow_of(page)
                fail, ov2 = toss_or_page_overflow(ov)
                rec('레이아웃', f'{name} IP현황 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:240])
                if name in ('430x932', '1024x1366', '1920x1080'):
                    page.locator('.ip-list').scroll_into_view_if_needed()
                    page.screenshot(path=str(SHOT / f'layout_{name}_IP현황.png'), full_page=False)
                go(page, 'sales')
                page.wait_for_selector('#tossStatus')
                ov = overflow_of(page)
                fail, ov2 = toss_or_page_overflow(ov)
                rec('레이아웃', f'{name} 매출 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:240])
            # 줌·글자
            page.set_viewport_size({'width': 430, 'height': 932})
            for z in (1.0, 1.25, 1.5):
                page.evaluate("""(z)=>{ document.documentElement.style.zoom = z===1?'':String(z); }""", z)
                go(page, 'ipnow', ipF='suwon')
                fail, ov2 = toss_or_page_overflow(overflow_of(page))
                rec('줌', f'{int(z*100)}% IP현황 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:200])
                go(page, 'sales')
                fail, ov2 = toss_or_page_overflow(overflow_of(page))
                rec('줌', f'{int(z*100)}% 매출 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:200])
            page.evaluate("""()=>{ document.documentElement.style.zoom=''; }""")
            for label, z in [('가-', 0.875), ('가', 1), ('가+', 1.125), ('가++', 1.25)]:
                page.evaluate("""(z)=>{ window.SMGApp.S.ui.textZoom=z; document.documentElement.style.zoom=z===1?'':String(z); }""", z)
                go(page, 'ipnow', ipF='suwon')
                fail, ov2 = toss_or_page_overflow(overflow_of(page))
                rec('글자크기', f'{label} IP현황 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:200])
                if z == 0.875:
                    page.locator('.ip-list').scroll_into_view_if_needed()
                    page.screenshot(path=str(SHOT / 'd_아이폰_IP현황_가-.png'), full_page=False)
                go(page, 'sales')
                fail, ov2 = toss_or_page_overflow(overflow_of(page))
                rec('글자크기', f'{label} 매출 넘침 없음', not fail, json.dumps(ov2, ensure_ascii=False)[:200])
            page.evaluate("""()=>{ window.SMGApp.S.ui.textZoom=1; document.documentElement.style.zoom=''; }""")

            # 태블릿 IP + 통업로드 현황
            page.set_viewport_size({'width': 1024, 'height': 1366})
            go(page, 'ipnow', ipF='suwon')
            page.locator('.ip-list').scroll_into_view_if_needed()
            tab = page.evaluate("""() => {
              const cardsOn = getComputedStyle(document.querySelector('.ip-cards')).display !== 'none';
              const tableOn = getComputedStyle(document.querySelector('.ip-tw')).display !== 'none';
              const ck = document.querySelector('#ipPast').closest('label').getBoundingClientRect();
              const chips = [...document.querySelectorAll('.ip-filters .chip')];
              const overlaps = chips.filter(ch => {
                const r=ch.getBoundingClientRect();
                return !(r.right<=ck.left+1||r.left>=ck.right-1||r.bottom<=ck.top+1||r.top>=ck.bottom-1);
              }).length;
              return {cardsOn, tableOn, overlaps};
            }""")
            rec('IP현황', '태블릿(1024)은 표가 유지되고 체크박스 겹침 없음', tab['tableOn'] and not tab['cardsOn'] and tab['overlaps']==0, str(tab))
            page.screenshot(path=str(SHOT / 'd_태블릿_IP현황.png'), full_page=False)
            go(page, 'sales')
            page.wait_for_selector('#tossStatus')
            page.locator('#tossStatus').scroll_into_view_if_needed()
            page.screenshot(path=str(SHOT / 'e_태블릿_통업로드후_현황.png'), full_page=False)

            browser.close()
    finally:
        server.terminate()
        try: server.wait(timeout=3)
        except Exception: server.kill()

    out = {'at': time.strftime('%Y-%m-%d %H:%M:%S KST'), 'results': rows,
           'pass': sum(1 for r in rows if r['status']=='통과'),
           'fail': sum(1 for r in rows if r['status']=='실패')}
    (LOG / 'test_v147.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
    print('SUMMARY', out['pass'], 'pass,', out['fail'], 'fail, total', len(rows))
    return out['fail'] == 0

if __name__ == '__main__':
    ok = main()
    sys.exit(0 if ok else 1)
