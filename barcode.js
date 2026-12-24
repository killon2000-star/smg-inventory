/* 휴대폰 카메라 바코드 찍기 — 앱 설치 없이 브라우저에서 실행.
   기본 인식(BarcodeDetector)을 먼저 쓰고, 없으면 가벼운 읽기 도구를 불러온다.
   숫자 직접 입력과 스캐너 기계 입력은 항상 같이 쓴다. */
(function () {
  'use strict';

  const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'];
  const CDN = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
  const state = {
    open: false, link: false, stream: null, track: null, timer: 0, detector: null,
    lastCode: '', lastAt: 0, torch: false, onCode: null, continuous: false, html5: null
  };

  function $(s, el) { return (el || document).querySelector(s); }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector('script[src="' + src + '"]')) { res(); return; }
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = () => rej(new Error('읽기 도구를 불러오지 못했어요'));
      document.head.appendChild(s);
    });
  }
  function beep(ok) {
    try {
      const ctx = beep.ctx || (beep.ctx = new (window.AudioContext || window.webkitAudioContext)());
      if (ctx.state === 'suspended') ctx.resume().catch(function () {});
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = ok ? 920 : 180;
      o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.07, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (ok ? 0.09 : 0.26));
      o.start(); o.stop(ctx.currentTime + (ok ? 0.1 : 0.28));
    } catch (e) {}
  }
  function flash() {
    let el = document.getElementById('bcFlash');
    if (!el) {
      el = document.createElement('div');
      el.id = 'bcFlash';
      el.className = 'bc-flash';
      document.body.appendChild(el);
    }
    el.classList.add('on');
    setTimeout(() => el.classList.remove('on'), 180);
  }
  function feedback(ok) {
    beep(ok !== false);
    let buzzed = false;
    try { buzzed = !!(navigator.vibrate && navigator.vibrate(ok === false ? [40, 40, 40] : 60)); } catch (e) {}
    if (!buzzed) flash();
  }
  function cleanCode(raw) {
    return String(raw || '').trim().replace(/^'/, '').replace(/\s/g, '');
  }
  function recently(code) {
    const now = Date.now();
    if (code && code === state.lastCode && now - state.lastAt < 1000) return true;
    state.lastCode = code;
    state.lastAt = now;
    return false;
  }
  function emit(code, src) {
    code = cleanCode(code);
    if (!code) return;
    if (recently(code) && src !== 'manual') return;
    feedback(true);
    const keep = !!state.continuous;
    if (!keep) closeScan();
    if (typeof state.onCode === 'function') state.onCode(code, src || 'camera');
  }

  async function startDetector(video) {
    if (!('BarcodeDetector' in window)) return false;
    try {
      const wanted = FORMATS;
      let formats = wanted;
      if (BarcodeDetector.getSupportedFormats) {
        const have = await BarcodeDetector.getSupportedFormats();
        formats = wanted.filter(f => have.indexOf(f) >= 0);
        if (!formats.length) formats = have;
      }
      state.detector = new BarcodeDetector({ formats: formats });
    } catch (e) {
      state.detector = null;
      return false;
    }
    const tick = async () => {
      if (!state.open || !state.detector) return;
      try {
        if (video.readyState >= 2) {
          const hits = await state.detector.detect(video);
          if (hits && hits[0] && hits[0].rawValue) emit(hits[0].rawValue, 'camera');
        }
      } catch (e) {}
      state.timer = requestAnimationFrame(tick);
    };
    state.timer = requestAnimationFrame(tick);
    return true;
  }

  async function startHtml5(hostId) {
    await loadScript(CDN);
    if (!window.Html5Qrcode) throw new Error('읽기 도구가 없어요');
    const qr = new Html5Qrcode(hostId);
    state.html5 = qr;
    const formats = window.Html5QrcodeSupportedFormats ? [
      Html5QrcodeSupportedFormats.QR_CODE,
      Html5QrcodeSupportedFormats.EAN_13,
      Html5QrcodeSupportedFormats.EAN_8,
      Html5QrcodeSupportedFormats.UPC_A,
      Html5QrcodeSupportedFormats.UPC_E,
      Html5QrcodeSupportedFormats.CODE_128
    ] : undefined;
    await qr.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 260, height: 140 }, formatsToSupport: formats },
      txt => emit(txt, 'camera'),
      function () {}
    );
  }

  async function startCamera() {
    const video = $('#bcVideo');
    const fallback = $('#bcHtml5');
    const note = $('#bcCamNote');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      state.stream = stream;
      state.track = stream.getVideoTracks()[0] || null;
      if (video) {
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        video.muted = true;
        await video.play().catch(function () {});
      }
      const usedNative = await startDetector(video);
      if (!usedNative) {
        if (video) video.hidden = true;
        if (fallback) fallback.hidden = false;
        stream.getTracks().forEach(t => t.stop());
        state.stream = null;
        await startHtml5('bcHtml5');
      }
      const cap = state.track && state.track.getCapabilities ? state.track.getCapabilities() : {};
      const torchBtn = $('#bcTorch');
      if (torchBtn) torchBtn.hidden = !(cap && cap.torch);
      if (note) note.textContent = '바코드를 네모 칸 안에 맞춰 주세요';
    } catch (e) {
      if (note) note.textContent = '카메라를 열지 못했어요. 아래 숫자 직접 입력을 써 주세요.';
      const man = $('#bcMan');
      if (man) man.focus();
    }
  }

  async function toggleTorch() {
    if (!state.track) return;
    state.torch = !state.torch;
    try {
      await state.track.applyConstraints({ advanced: [{ torch: state.torch }] });
      const b = $('#bcTorch');
      if (b) b.classList.toggle('on', state.torch);
    } catch (e) {
      state.torch = false;
    }
  }

  function stopCamera() {
    if (state.timer) { cancelAnimationFrame(state.timer); state.timer = 0; }
    state.detector = null;
    if (state.html5) {
      const qr = state.html5;
      state.html5 = null;
      qr.stop().catch(function () {}).then(function () { try { qr.clear(); } catch (e) {} });
    }
    if (state.stream) {
      state.stream.getTracks().forEach(t => t.stop());
      state.stream = null;
    }
    state.track = null;
    state.torch = false;
  }

  function closeScan() {
    stopCamera();
    const ov = document.getElementById('bcScanOv');
    if (ov) ov.remove();
    state.open = false;
  }

  function closeLink() {
    const ov = document.getElementById('bcLinkOv');
    if (ov) ov.remove();
    state.link = false;
  }

  function bindManual(input, go) {
    if (!input) return;
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      go(input.value);
    });
  }

  function openScan(opts) {
    opts = opts || {};
    closeScan();
    closeLink();
    state.open = true;
    state.onCode = opts.onCode;
    state.continuous = !!opts.continuous;
    const ov = document.createElement('div');
    ov.id = 'bcScanOv';
    ov.className = 'bc-ov';
    ov.innerHTML = `<div class="bc-sheet" role="dialog" aria-label="바코드 찍기">
      <div class="bc-hd"><h2>바코드 찍기</h2><button type="button" class="bc-x" data-bcclose="1" aria-label="닫기">×</button></div>
      <div class="bc-stage">
        <video id="bcVideo" playsinline muted></video>
        <div id="bcHtml5" hidden></div>
        <div class="bc-aim" aria-hidden="true"></div>
        <div class="bc-ok">인식 준비 · 소리 켜짐</div>
        <div class="bc-tools">
          <button type="button" id="bcTorch" hidden aria-label="손전등">불</button>
        </div>
        <div class="bc-hint" id="bcCamNote">카메라를 준비하고 있어요</div>
      </div>
      <p class="bc-note">카메라가 없거나 바코드가 찢어졌으면 숫자를 직접 적어 주세요. 스캐너 기계로 찍어도 됩니다.</p>
      <div class="bc-man">
        <input id="bcMan" inputmode="numeric" autocomplete="off" placeholder="바코드 번호 직접 입력" aria-label="바코드 번호 직접 입력">
        <button type="button" id="bcManGo">번호로 찾기</button>
      </div>
    </div>`;
    ov.addEventListener('click', e => { if (e.target === ov) closeScan(); });
    document.body.appendChild(ov);
    ov.querySelector('[data-bcclose]').onclick = closeScan;
    const torch = $('#bcTorch');
    if (torch) torch.onclick = toggleTorch;
    const go = v => { const c = cleanCode(v); if (c) emit(c, 'manual'); };
    $('#bcManGo').onclick = () => go($('#bcMan').value);
    bindManual($('#bcMan'), go);
    startCamera();
  }

  function productRows(list, q) {
    const n = String(q || '').trim().toLowerCase().replace(/\s+/g, '');
    const rows = (list || []).slice().sort((a, b) => {
      const ae = a.barcode ? 1 : 0, be = b.barcode ? 1 : 0;
      if (ae !== be) return ae - be;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
    }).filter(p => {
      if (!n) return true;
      const name = String(p.name || '').toLowerCase().replace(/\s+/g, '');
      const ip = String(p.ip || '').toLowerCase().replace(/\s+/g, '');
      return name.indexOf(n) >= 0 || ip.indexOf(n) >= 0 || String(p.barcode || '').indexOf(n) >= 0;
    });
    return rows.slice(0, 30);
  }

  function openLink(opts) {
    opts = opts || {};
    closeLink();
    state.link = true;
    const code = cleanCode(opts.code);
    const ov = document.createElement('div');
    ov.id = 'bcLinkOv';
    ov.className = 'bc-ov';
    const draw = q => {
      const rows = productRows(opts.products || [], q);
      return `<div class="bc-sheet" role="dialog" aria-label="처음 보는 바코드">
        <div class="bc-hd"><div><h2>처음 보는 바코드입니다<br>— 어떤 상품인가요?</h2><p class="bc-note">상품을 한 번만 골라 연결하면, 다음부터는 바로 알아봐요.</p></div><button type="button" class="bc-x" data-bclater="1" aria-label="닫기">×</button></div>
        <div class="bc-codebox"><div class="k"><span>찍은 바코드 번호</span><span class="bc-badge miss">아직 등록 안 됨</span></div><div class="v">${esc(code)}</div></div>
        <div class="bc-search"><input id="bcLinkQ" type="search" placeholder="상품 이름 검색" value="${esc(q || '')}" aria-label="상품 이름 검색"><button type="button" class="bc-btn ghost" id="bcLinkClear">검색 지우기</button></div>
        <p class="bc-note">찾는 상품 ${rows.length}개 · 바코드가 없는 상품을 먼저 보여 줘요</p>
        <div id="bcLinkList">${rows.map(p => `<div class="bc-hit"><div class="who"><b>${esc(p.name)}</b><div class="meta"><span>${esc(p.ip || '기타')}</span>${p.barcode ? `<span class="bc-badge">${esc(p.barcode)}</span>` : '<span class="bc-badge miss">바코드 없음</span>'}<span>창고 ${p.wh == null ? '-' : p.wh} · 매대 ${p.shelf == null ? '-' : p.shelf}</span></div></div><button type="button" class="bc-linkbtn" data-bclink="${esc(p.id)}">이 상품과 연결</button></div>`).join('') || '<p class="bc-note">찾는 상품이 없어요. 글자를 줄여 보세요.</p>'}</div>
        <p class="bc-note">바코드가 안 읽히거나 찢어졌나요? 숫자를 직접 적어 주세요</p>
        <div class="bc-man"><input id="bcLinkMan" inputmode="numeric" value="${esc(code)}" aria-label="바코드 번호 직접 입력"><button type="button" class="bc-btn" id="bcLinkManGo" style="background:#3A3A40">번호로 찾기</button></div>
        <div class="bc-pair"><button type="button" class="bc-btn ghost" id="bcLinkRescan">다시 찍기</button><button type="button" class="bc-btn ghost" data-bclater="1">나중에 연결하기</button></div>
        <p class="bc-note">연결하지 않아도 막지 않아요. 이름 검색으로 바로 옮기거나 셀 수 있어요.</p>
      </div>`;
    };
    ov.innerHTML = draw('');
    document.body.appendChild(ov);
    const rebind = () => {
      const qEl = $('#bcLinkQ');
      if (qEl) {
        qEl.addEventListener('input', () => {
          const keep = qEl.value;
          ov.innerHTML = draw(keep);
          rebind();
          const n = $('#bcLinkQ');
          if (n) { n.focus(); try { n.setSelectionRange(keep.length, keep.length); } catch (e) {} }
        });
      }
      const clr = $('#bcLinkClear');
      if (clr) clr.onclick = () => { ov.innerHTML = draw(''); rebind(); };
      ov.querySelectorAll('[data-bclink]').forEach(b => {
        b.onclick = () => { closeLink(); if (opts.onLink) opts.onLink(b.getAttribute('data-bclink'), code); };
      });
      ov.querySelectorAll('[data-bclater]').forEach(b => {
        b.onclick = () => { closeLink(); if (opts.onLater) opts.onLater(code); };
      });
      const rs = $('#bcLinkRescan');
      if (rs) rs.onclick = () => { closeLink(); if (opts.onRescan) opts.onRescan(code); };
      const manGo = $('#bcLinkManGo');
      if (manGo) manGo.onclick = () => {
        const c = cleanCode($('#bcLinkMan').value);
        closeLink();
        if (c && opts.onManual) opts.onManual(c);
      };
      bindManual($('#bcLinkMan'), v => {
        const c = cleanCode(v);
        closeLink();
        if (c && opts.onManual) opts.onManual(c);
      });
    };
    rebind();
  }

  let gunBuf = '', gunAt = 0;
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    const tag = t && t.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable);
    const scanField = t && (t.id === 'gunIn' || t.id === 'bcMan' || t.id === 'bcLinkMan' || t.id === 'staffManBc' || t.id === 'hqManBc');
    if (typing && !scanField) return;
    const now = Date.now();
    if (now - gunAt > 80) gunBuf = '';
    gunAt = now;
    if (e.key === 'Enter') {
      const code = cleanCode(gunBuf);
      gunBuf = '';
      if (code.length >= 6 && typeof window.SMGBarcodeOnGun === 'function') {
        e.preventDefault();
        window.SMGBarcodeOnGun(code);
      }
      return;
    }
    if (e.key && e.key.length === 1) gunBuf += e.key;
  }, true);

  window.SMGBarcode = {
    open: openScan,
    close: closeScan,
    openLink: openLink,
    closeLink: closeLink,
    feedback: feedback,
    mock: function (code) { emit(code, 'mock'); },
    clean: cleanCode
  };
})();
