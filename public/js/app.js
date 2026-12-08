/* 커넥톡 메인: 종이컵 한 개로 모든 기능을 다루는 화면
   상태: far(멀리 있는 컵) → near(당겨온 컵) → reading(쪽지 읽기) / writing(쪽지 쓰기) → sending(던지기) → far */
(() => {
  const $ = s => document.querySelector(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t);
  const stage = $('#stage'), ropeC = $('#rope'), rctx = ropeC.getContext('2d'), cupEl = $('#cup'), hubEl = $('#hub'), hubCups = [...document.querySelectorAll('.hubCup')];
  const paper = $('#paper'), body = $('#paperBody'), dotsEl = $('#dots'), hintEl = $('#hint'), toastEl = $('#toast');
  let W = 0, H = 0, dpr = 1, cupW = 0, cupH = 0, hubW = 0, hubH = 0, K = { x: 0, y: 0 };

  const st = {
    mode: 'far', t: 0, v: 0, target: 0, manual: false, throwY: 0, slack: 0.3,
    shake: 0, sendT: -1, popT: 1, list: [], idx: 0,
    draft: { text: '', urgent: false, voice: null, mode: 'text' }, rec: null, recBusy: false, time: 0,
  };
  const counts = () => Store.counts();
  const PHRASES = [
    { id: 'thanks', t: '감사합니다', s: '감사', e: '👍', k: 'r' }, { id: 'sorry', t: '죄송합니다', s: '죄송', e: '🙏', k: 'r' }, { id: 'ok', t: '넵', s: '넵', e: '👌', k: 'r' },
    { id: 'quiet', t: '조용히 해주세요', s: '조용히', e: '☝️', k: 'w' }, { id: 'laundry', t: '빨래 빼주세요', s: '빨래', e: '🌀', k: 'w' }];
  st.flipUntil = 0; st.motion = false; st.sess = { n: 0, read: 0 };

  function layout() {
    W = stage.clientWidth; H = stage.clientHeight; dpr = Math.min(devicePixelRatio || 1, 2);
    ropeC.width = W * dpr; ropeC.height = H * dpr;
    cupW = clamp(Math.min(W * 0.75, H * 0.38), 190, 320); cupH = cupW * 260 / 300;
    hubW = cupW * 0.42; hubH = hubW * 260 / 300;
    hubCups.forEach(c => { c.setAttribute('viewBox', '0 0 300 260'); c.style.width = hubW + 'px'; c.style.height = hubH + 'px'; c.style.transform = `translate(${W / 2 - hubW / 2}px,${H * 0.035}px) scaleY(-1)`; });
    K = { x: W / 2, y: H * 0.035 + hubH * 0.877 };
    cupEl.style.width = cupW + 'px'; cupEl.style.height = cupH + 'px';
    paper.style.top = Math.max(14, H * 0.115) + 'px';
    initRope();
  }
  const pose = t => ({ cx: W / 2, cy: lerp(H * 0.4, H * 0.665, ease(t)), s: lerp(0.4, 1, ease(t)) });
  const anchorOf = p => ({ x: p.cx, y: p.cy + (32 - 130) / 260 * cupH * p.s });
  const hubAnchors = () => [{ x: W / 2, y: H * 0.035 + hubH * 0.877 }];

  const FACE = `<svg viewBox="0 0 120 100">
    <g class="ear"><path class="f" d="M46 88 C34 86 28 72 30 58 C26 36 42 14 62 18 C82 22 84 46 68 58 C60 64 64 78 56 86 C54 87 50 88 46 88 Z"/><path d="M44 56 C40 40 56 30 64 38 C72 46 62 54 58 60"/>
      <path class="w w3" d="M100 32 Q112 50 100 68"/><path class="w w2" d="M92 38 Q102 50 92 62"/><path class="w w1" d="M86 43 Q92 50 86 57"/></g>
    <g class="mouth"><path class="f" d="M12 50 C24 34 38 38 46 43 C54 38 68 34 80 50 C68 70 24 70 12 50 Z"/><path d="M12 50 C32 57 60 57 80 50"/>
      <path class="w w1" d="M90 40 Q98 50 90 60"/><path class="w w2" d="M99 34 Q110 50 99 66"/><path class="w w3" d="M108 28 Q122 50 108 72"/></g></svg>`;
  const faceMe = $('#faceMe'), faceHub = $('#faceHub'); faceMe.innerHTML = faceHub.innerHTML = FACE;
  function roles() {
    const m = st.mode, c = counts(); let me, active = true;
    if (m === 'writing' || m === 'sending') me = 'mouth'; else if (m === 'reading' || m === 'near') me = 'ear'; else { me = 'ear'; active = c.unread > 0; }
    if (performance.now() < st.flipUntil) me = me === 'ear' ? 'mouth' : 'ear';
    return { me, hub: me === 'ear' ? 'mouth' : 'ear', active };
  }
  function renderFaces(p) {
    const r = roles(), hidden = st.mode === 'sending';
    st.role = r;
    [[faceMe, r.me], [faceHub, r.hub]].forEach(([el, role]) => {
      if (el._role !== role) { el._role = role; el.classList.remove('ear', 'mouth', 'swap'); el.classList.add(role); void el.offsetWidth; el.classList.add('swap'); }
      el.classList.toggle('idle', !r.active); el.style.opacity = hidden ? 0 : '';
    });
    const sz = lerp(46, 76, clamp(p.s, 0, 1)), x = Math.min(p.cx + cupW * p.s * 0.34, W - sz * 1.2 - 6), y = p.cy - cupH * p.s * 0.3;
    faceMe.style.width = sz * 1.2 + 'px'; faceMe.style.transform = `translate(${x}px,${y}px)`;
    const hs = 64; faceHub.style.width = hs * 1.2 + 'px'; faceHub.style.transform = `translate(${W / 2 + hubW * 0.56}px,${H * 0.035 + hubH * 0.1}px)`;
  }

  const N = 24; let rope = [];
  function initRope() {
    const p = pose(st.t), a = anchorOf(p); rope = [];
    for (let i = 0; i < N; i++) { const f = i / (N - 1); rope.push({ x: lerp(K.x, a.x, f), y: lerp(K.y, a.y, f), px: lerp(K.x, a.x, f), py: lerp(K.y, a.y, f) }); }
  }
  function stepRope(dt, a) {
    const dist = Math.hypot(a.x - K.x, a.y - K.y), seg = dist * (1 + st.slack) / (N - 1);
    const sub = 2, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let i = 1; i < N - 1; i++) { const r = rope[i], vx = (r.x - r.px) * 0.985, vy = (r.y - r.py) * 0.985; r.px = r.x; r.py = r.y; r.x += vx; r.y += vy + 1500 * h * h; }
      rope[0].x = K.x; rope[0].y = K.y; rope[N - 1].x = a.x; rope[N - 1].y = a.y;
      for (let it = 0; it < 14; it++) {
        for (let i = 0; i < N - 1; i++) {
          const A = rope[i], B = rope[i + 1], dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy) || 1e-6, diff = (d - seg) / d;
          if (d > seg || st.slack > 0.05) {
            const wa = i === 0 ? 0 : 0.5, wb = i === N - 2 ? 0 : 0.5, tot = (wa + wb) || 1;
            A.x += dx * diff * wa / tot * (i === 0 ? 0 : 1); A.y += dy * diff * wa / tot * (i === 0 ? 0 : 1);
            B.x -= dx * diff * wb / tot * (i === N - 2 ? 0 : 1); B.y -= dy * diff * wb / tot * (i === N - 2 ? 0 : 1);
          }
        }
        rope[0].x = K.x; rope[0].y = K.y; rope[N - 1].x = a.x; rope[N - 1].y = a.y;
      }
    }
  }
  function drawRope(a) {
    const c = rctx; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    c.strokeStyle = '#1b1a19'; c.lineCap = 'round'; c.lineJoin = 'round';
    const taut = st.slack < 0.06, urgent = counts().urgent > 0;
    const pts = rope.map((r, i) => {
      const f = Math.sin(Math.PI * i / (N - 1));
      const vib = taut ? Math.sin(st.time * (urgent ? 70 : 28) + i * 1.3) * (urgent ? 3.2 : 1.3) * f : 0;
      return { x: r.x + vib, y: r.y };
    });
    const path = off => { c.beginPath(); c.moveTo(pts[0].x + off, pts[0].y); for (let i = 1; i < N - 1; i++) { const m = { x: (pts[i].x + pts[i + 1].x) / 2 + off, y: (pts[i].y + pts[i + 1].y) / 2 }; c.quadraticCurveTo(pts[i].x + off, pts[i].y, m.x, m.y); } c.lineTo(pts[N - 1].x + off, pts[N - 1].y); c.stroke(); };
    c.lineWidth = 2.6; path(0); c.lineWidth = 1; c.globalAlpha = .45; path(1.6); c.globalAlpha = 1;
    const r = st.role; if (r && r.active) {
      c.fillStyle = '#1b1a19';
      for (let k = 0; k < 3; k++) {
        const s = (((st.time * 0.55 + k / 3) % 1) + 1) % 1, u = (r.me === 'mouth' ? 1 - s : s) * (N - 1), i = Math.min(N - 2, Math.floor(u)), f = u - i;
        if (!pts[i] || !pts[i + 1]) continue;
        const x = lerp(pts[i].x, pts[i + 1].x, f), y = lerp(pts[i].y, pts[i + 1].y, f);
        c.globalAlpha = Math.sin(Math.PI * s) * .9; c.beginPath(); c.arc(x, y, 4.2, 0, 7); c.fill();
      }
      c.globalAlpha = 1;
    }
  }

  function updateCup(dt) {
    if (st.mode === 'sending') return;
    if (!st.manual) st.target = (st.mode === 'far') ? 0 : 1;
    const k = 120, d = 17;
    st.v += (k * (st.target - st.t) - d * st.v) * dt; st.t = clamp(st.t + st.v * dt, -0.05, 1.04);
  }
  function renderCup() {
    let p = pose(st.t), rot = 0, ox = 0, oy = st.throwY, alpha = 1;
    const c = counts();
    if (st.mode === 'sending') {
      const f = ease(clamp(st.sendT, 0, 1)), near = st.sendFrom || pose(1);
      p = { cx: lerp(near.cx, W / 2, f), cy: lerp(near.cy, H * 0.035 + hubH * 0.5, f), s: lerp(near.s, 0.1, f) }; rot = f * 12; oy = 0; ox = 0;
    } else {
      if (c.urgent > 0 && st.mode !== 'writing' && st.mode !== 'reading') { rot = Math.sin(st.time * 55) * 2.6; ox = Math.sin(st.time * 47) * 2.2; }
      else if (c.unread > 0 && st.mode === 'far') rot = Math.sin(st.time * 4) * 1.4;
      else if (st.mode === 'far') rot = Math.sin(st.time * 1.6) * 0.8;
      if (st.popT < 1) alpha = st.popT;
    }
    cupEl.style.opacity = alpha;
    cupEl.style.transform = `translate(${p.cx - cupW / 2 + ox}px,${p.cy - cupH / 2 + oy}px) rotate(${rot}deg) scale(${p.s})`;
    return { a: anchorOf({ cx: p.cx + ox, cy: p.cy + oy, s: p.s }), p };
  }
  let last = performance.now();
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, 0.033); last = now; st.time += dt;
    if (st.popT < 1) st.popT = Math.min(1, st.popT + dt * 2.5);
    if (st.mode === 'sending') { st.sendT += dt / 0.85; if (st.sendT >= 1) finishSend(); }
    updateCup(dt);
    const { a, p } = renderCup(); renderFaces(p);
    const target = (counts().unread > 0 || st.mode === 'sending') ? 0.0 : 0.3;
    st.slack += (target - st.slack) * Math.min(1, dt * 3.5);
    stepRope(dt, a); drawRope(a);
    requestAnimationFrame(frame);
  }

  let toastTimer = 0;
  function toast(t, ms = 1900) { toastEl.textContent = t; toastEl.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('on'), ms); }
  let guideOn = true; try { guideOn = localStorage.getItem('connectalk.guide') !== 'off'; } catch (e) { }
  function hint() {
    const c = counts(), m = st.mode, g = Gesture.isOn(), sh = st.motion ? '\n폰을 흔들어도 돼요' : '';
    const t = m === 'far' ? (g ? '손바닥 → 주먹\n끌어당겨요' : (c.unread ? `쪽지 ${c.unread}개 도착\n컵을 당겨요` : '컵을 끌어당겨요')) + sh
      : m === 'near' ? (g ? '손바닥을 펴요' : (c.unread ? `쪽지 ${c.unread}개\n컵을 눌러 꺼내요` : '컵을 눌러\n쪽지를 써요'))
      : m === 'reading' ? (g ? '주먹 → 손바닥 : 다음\n손 모양으로 답장해요' : '쪽지를 눌러\n다음으로')
      : m === 'writing' ? (g ? (st.closed ? '앞으로 뻗고\n손바닥을 펴면 전송' : '손바닥 → 주먹\n쪽지 닫기') : (st.closed ? '컵을 눌러 쪽지 열기\n위로 던지면 전송' : '꾹 누르면 녹음\n위로 던지면 전송')) : '';
    hintEl.textContent = guideOn ? t : '';
  }
  const guideBtn = $('#guideBtn'), paintGuide = () => { guideBtn.classList.toggle('on', guideOn); guideBtn.textContent = guideOn ? '안내 켬' : '안내 끔'; }; paintGuide();
  guideBtn.onclick = e => { e.stopPropagation(); guideOn = !guideOn; paintGuide(); try { localStorage.setItem('connectalk.guide', guideOn ? 'on' : 'off'); } catch (e) { } hint(); };
  const gMode = m => ({ far: 'call', near: 'reveal', reading: 'next', writing: 'send' }[m] || 'none');
  function setMode(m) {
    st.mode = m; st.closed = false; st.manual = false; hint();
    if (Gesture.isOn()) Gesture.setMode(gMode(m));
  }

  function renderDots() {
    const s = st.sess; dotsEl.textContent = st.mode === 'writing' ? '새 쪽지' : `${s.read} / ${Math.max(s.n, s.read)}`;
  }
  function showPaper(cls) { paper.hidden = false; paper.className = cls || ''; void paper.offsetWidth; }
  function timeAgo(ts) { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? '방금' : m < 60 ? m + '분 전' : m < 1440 ? Math.floor(m / 60) + '시간 전' : Math.floor(m / 1440) + '일 전'; }

  function openReading() {
    st.list = Store.sorted(); st.sess = { n: counts().unread, read: 0 };
    const first = st.list.findIndex(m => !Store.isRead(m));
    if (first < 0) return openWriting();
    openMessage(first, true);
  }
  function openMessage(i, fromCup) {
    Voice.stop(); st.idx = i; setMode('reading');
    const m = st.list[i]; if (!m) return openWriting();
    const wasUnread = !Store.isRead(m); Store.markRead(m.id); if (wasUnread) st.sess.read++;
    showPaper((fromCup ? 'pop ' : 'flip ') + (m.urgent ? 'urgent' : ''));
    if (m.kind === 'voice') {
      body.innerHTML = `<div class="voice"><button class="play" aria-label="듣기"></button><div class="wave">${'<i></i>'.repeat(18)}</div></div><div class="msgMeta">${timeAgo(m.ts)}</div>`;
      const btn = body.querySelector('.play'), box = body.querySelector('.voice'), bars = [...body.querySelectorAll('.wave i')];
      bars.forEach((b, k) => { b.style.height = (22 + Math.abs(Math.sin(k * 1.7 + 1)) * 60) + '%'; });
      btn.onclick = e => { e.stopPropagation(); if (btn.classList.contains('on')) { Voice.stop(); btn.classList.remove('on'); box.classList.remove('playing'); return; } btn.classList.add('on'); box.classList.add('playing'); Voice.play(m.audio, () => { btn.classList.remove('on'); box.classList.remove('playing'); }); };
    } else body.innerHTML = `${m.reply ? '<div class="replyTag">답장</div>' + (m.ref ? '<div class="replyRef"></div>' : '') : ''}<div class="msgText"></div><div class="msgMeta">${timeAgo(m.ts)}</div>`, body.querySelector('.msgText').textContent = m.text;
    const rr = body.querySelector('.replyRef'); if (rr) rr.textContent = '내 쪽지 “' + m.ref + '”';
    if (!m.reply) { const box = document.createElement('div'); box.className = 'replies'; box.id = 'replies'; body.appendChild(box); renderReplies(m); }
    renderDots();
    paper.onclick = e => { if (e.target.closest('button')) return; const next = st.list.findIndex((x, k) => k > st.idx && !Store.isRead(x)); next >= 0 ? openMessage(next) : openWriting(); };
  }

  function renderReplies(m) {
    const box = $('#replies'); if (!box) return; const done = Store.repliedWith(m); box.innerHTML = '';
    PHRASES.filter(p => p.k === 'r').forEach(ph => {
      const b = document.createElement('button'); b.className = 'chip rep' + (done === ph.t ? ' on' : '') + (done && done !== ph.t ? ' off' : '');
      b.innerHTML = `<span class="e">${ph.e}</span> ${ph.s}`; b.setAttribute('aria-label', ph.t);
      b.onclick = e => { e.stopPropagation(); doReply(m, ph); }; box.appendChild(b);
    });
  }
  function doReply(m, ph) {
    if (!m || m.reply || st.mode !== 'reading') return;
    if (Store.repliedWith(m)) return toast('이미 답장했어요', 1400);
    if (!Store.reply(m.id, ph.t)) return;
    st.flipUntil = performance.now() + 2000; renderReplies(m); toast('“' + ph.t + '” 답장을 보냈어요', 2000); buzz();
  }
  function fillPhrase(ph) {
    const d = st.draft; d.mode = 'text'; d.text = ph.t; const ta = $('#msgText'); if (ta) ta.value = ph.t; renderVoiceSlot(); toast('“' + ph.t + '” 적었어요', 1500);
  }
  const buzz = () => { try { navigator.vibrate && navigator.vibrate(35); } catch (e) { } };

  function openWriting() {
    Voice.stop(); st.list = Store.sorted(); setMode('writing');
    showPaper('pop'); paper.onclick = null;
    const d = st.draft;
    body.innerHTML = `<textarea id="msgText" maxlength="120" placeholder="여기에 적어요" rows="4"></textarea><div id="voiceSlot"></div>
      <div class="replies" id="quick"></div>
      <div class="tools"><button class="chip" id="mText">글</button><button class="chip" id="mVoice">음성</button><span class="grow"></span><button class="chip ${d.urgent ? 'on' : ''}" id="urgentBtn">긴급</button></div><div class="msgMeta" id="count"></div>`;
    const ta = $('#msgText'); ta.value = d.text;
    ta.oninput = () => { d.text = ta.value; updateCount(); };
    ta.onkeydown = e => e.stopPropagation();
    $('#mText').onclick = () => { d.mode = 'text'; renderVoiceSlot(); };
    $('#mVoice').onclick = () => { d.mode = 'voice'; renderVoiceSlot(); };
    $('#urgentBtn').onclick = e => { e.stopPropagation(); toggleUrgent(); };
    PHRASES.filter(p => p.k === 'w').forEach(ph => { const b = document.createElement('button'); b.className = 'chip rep'; b.innerHTML = `<span class="e">${ph.e}</span> ${ph.s}`; b.setAttribute('aria-label', ph.t); b.onclick = e => { e.stopPropagation(); fillPhrase(ph); }; $('#quick').appendChild(b); });
    paper.classList.toggle('urgent', d.urgent);
    renderVoiceSlot(); renderDots();
  }
  function toggleUrgent() {
    const d = st.draft; d.urgent = !d.urgent; const b = $('#urgentBtn'); if (b) b.classList.toggle('on', d.urgent); paper.classList.toggle('urgent', d.urgent);
    toast(d.urgent ? '긴급으로 보내요' : '긴급을 풀었어요', 1300); buzz();
  }
  function updateCount() { const el = $('#count'); if (el) el.textContent = st.draft.mode === 'voice' ? '' : (st.draft.text.length + ' / 120'); }
  function renderVoiceSlot() {
    const slot = $('#voiceSlot'), ta = $('#msgText'), d = st.draft; if (!slot) return;
    $('#mText').classList.toggle('on', d.mode !== 'voice'); $('#mVoice').classList.toggle('on', d.mode === 'voice'); updateCount();
    if (d.mode !== 'voice') { slot.innerHTML = ''; ta.hidden = false; return; }
    ta.hidden = true;
    if (!d.voice) {
      slot.innerHTML = '<button class="recBtn" id="recBtn">꾹 눌러서 말해요</button>';
      const rb = $('#recBtn');
      rb.onpointerdown = e => { e.preventDefault(); rb.setPointerCapture(e.pointerId); rb.classList.add('on'); rb.textContent = '듣고 있어요…'; startRec(); };
      const up = () => { rb.classList.remove('on'); rb.textContent = '꾹 눌러서 말해요'; stopRec(); };
      rb.onpointerup = up; rb.onpointercancel = up;
      return;
    }
    slot.innerHTML = `<div class="voice"><button class="play" aria-label="들어 보기"></button><div class="wave">${'<i></i>'.repeat(18)}</div><button class="x" aria-label="지우기">×</button></div>`;
    const btn = slot.querySelector('.play'), box = slot.querySelector('.voice');
    slot.querySelectorAll('.wave i').forEach((b, k) => { b.style.height = (22 + Math.abs(Math.sin(k * 1.3 + 2)) * 60) + '%'; });
    btn.onclick = () => { if (btn.classList.contains('on')) { Voice.stop(); btn.classList.remove('on'); box.classList.remove('playing'); return; } btn.classList.add('on'); box.classList.add('playing'); Voice.play(d.voice.audio, () => { btn.classList.remove('on'); box.classList.remove('playing'); }); };
    slot.querySelector('.x').onclick = () => { Voice.stop(); d.voice = null; renderVoiceSlot(); };
  }

  async function startRec() {
    if (st.rec || st.recBusy || st.draft.voice) return; st.recBusy = true;
    try {
      st.rec = await Voice.record(); cupEl.classList.add('rec');
      st.recTimer = setTimeout(stopRec, 10000);
    } catch (e) { toast(location.protocol === 'file:' || !window.isSecureContext ? '마이크는 https나 localhost에서만 써요' : '마이크를 켤 수 없어요'); }
    st.recBusy = false;
  }
  async function stopRec() {
    clearTimeout(st.recTimer); const r = st.rec; if (!r) return; st.rec = null; cupEl.classList.remove('rec');
    const out = await r.stop(); if (!out) return toast('너무 짧아요. 꾹 누른 채로 말해요');
    st.draft.voice = out; st.draft.mode = 'voice'; if (st.mode === 'writing') renderVoiceSlot();
  }

  function reopenPaper() { st.closed = false; paper.hidden = false; paper.className = 'pop'; paper.classList.toggle('urgent', st.draft.urgent); hint(); }
  function trySend() {
    const d = st.draft;
    const useV = d.mode === 'voice', ok = useV ? d.voice : d.text.trim();
    if (!ok) { toast('아직 적은 말이 없어요', 2600); st.v = -3; return false; }
    if (st.mode !== 'writing') return false;
    Store.send({ kind: useV ? 'voice' : 'text', text: useV ? '' : d.text.trim(), audio: useV ? d.voice.audio : null, urgent: d.urgent });
    st.draft = { text: '', urgent: false, voice: null, mode: 'text' };
    st.sendFrom = pose(st.t); st.manual = false; paper.hidden = true; Voice.stop(); st.throwY = 0; st.mode = 'sending'; st.sendT = 0; hint();
    if (Gesture.isOn()) Gesture.setMode('none');
    return true;
  }
  function finishSend() {
    st.mode = 'far'; st.t = 0; st.v = 0; st.popT = 0; st.sendT = -1; st.target = 0;
    hubEl.classList.remove('wiggle'); void hubEl.offsetWidth; hubEl.classList.add('wiggle');
    stamp(); setMode('far'); initRope();
  }

  function stamp() { const s = $('#sent'); s.classList.remove('on'); void s.offsetWidth; s.classList.add('on'); }

  let drag = null;
  cupEl.addEventListener('pointerdown', e => {
    e.preventDefault(); cupEl.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, t0: performance.now(), moved: false, startT: st.t, holdTimer: 0 };
    if (st.mode === 'writing' && !st.closed) drag.holdTimer = setTimeout(() => { if (drag && !drag.moved) { drag.rec = true; startRec(); } }, 320);
  });
  cupEl.addEventListener('pointermove', e => {
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 10) drag.moved = true;
    if (st.mode === 'far') { st.manual = true; st.target = clamp(drag.startT + dy / (H * 0.3), 0, 1); }
    else if (st.mode === 'writing' && drag.moved && !drag.rec) { clearTimeout(drag.holdTimer); st.throwY = Math.min(0, dy * 0.8); }
  });
  const endDrag = e => {
    if (!drag) return; const d = drag; drag = null; clearTimeout(d.holdTimer);
    const dy = e.clientY - d.y, dt = performance.now() - d.t0, tap = !d.moved && dt < 400;
    if (st.mode === 'far') { st.manual = false; if (tap || st.target > 0.55) { callCup(); } else st.target = 0; }
    else if (st.mode === 'near' && tap) openReading();
    else if (st.mode === 'writing') {
      if (d.rec) { stopRec(); return; }
      if (tap && st.closed) { reopenPaper(); return; }
      if (dy < -70 || (dy < -30 && dt < 220)) { if (!trySend()) st.throwY = 0; } else { st.throwY = 0; }
    }
  };
  cupEl.addEventListener('pointerup', endDrag); cupEl.addEventListener('pointercancel', endDrag);
  cupEl.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (st.mode === 'far') callCup(); else if (st.mode === 'near') openReading(); else if (st.mode === 'writing') trySend(); } });
  function callCup() { st.manual = false; setMode('near'); }

  function resetScene() {
    Voice.stop(); if (st.rec) { st.rec.cancel(); st.rec = null; cupEl.classList.remove('rec'); }
    paper.hidden = true; st.draft = { text: '', urgent: false, voice: null, mode: 'text' }; st.t = 0; st.v = 0; st.target = 0; st.throwY = 0; st.sendT = -1; setMode('far'); initRope();
  }
  document.addEventListener('keydown', e => { if (!/TEXTAREA|INPUT/.test(e.target.tagName) && e.key.toLowerCase() === 'h') onShake(); });

  function onShake() {
    buzz(); const m = st.mode;
    if (m === 'far') callCup(); else if (m === 'near') openReading();
    else if (m === 'reading') { const n = st.list.findIndex((x, k) => k > st.idx && !Store.isRead(x)); n >= 0 ? openMessage(n) : openWriting(); }
    else if (m === 'writing') toggleUrgent();
  }
  let lastA = null, shakes = [], shakeGuard = 0;
  function onMotion(e) {
    const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
    if (!st.motion) { st.motion = true; hint(); }
    const mag = Math.hypot(a.x, a.y, a.z), now = performance.now();
    if (lastA !== null && Math.abs(mag - lastA) > 12) { shakes = shakes.filter(t => now - t < 900); shakes.push(now); if (shakes.length >= 3 && now > shakeGuard) { shakeGuard = now + 1500; shakes = []; onShake(); } }
    lastA = mag;
  }
  addEventListener('devicemotion', onMotion);
  document.addEventListener('pointerdown', () => {
    if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) DeviceMotionEvent.requestPermission().catch(() => { });
  }, { once: true });

  async function startGesture() {
    try {
      $('#camBox').hidden = false; document.body.classList.add('cam');
      await Gesture.start($('#cam'), {
        onProgress: p => { if (st.mode === 'far') { st.manual = p > 0; st.target = p; if (p > 0) $('#camPhase').textContent = '당기는 중 ' + Math.round(p * 100) + '%'; } },
        onArrive: () => { if (st.mode === 'far') callCup(); },
        onReveal: () => { if (st.mode === 'near') openReading(); },
        onNext: () => { if (st.mode === 'reading') { const n = st.list.findIndex((x, k) => k > st.idx && !Store.isRead(x)); n >= 0 ? openMessage(n) : openWriting(); } },
        onPhase: p => { const L = { idle: '', open: '① 손바닥', fist: '② 주먹', pull: '② 주먹 → 당겨요', armed: '② 주먹 → 뻗어요', extended: '③ 뻗음 → 손바닥!', done: '✓' }; $('#camPhase').textContent = L[p] || ''; },
        onGrab: () => { if (st.mode === 'writing' && !st.closed) { st.closed = true; Voice.stop(); if (st.rec) stopRec(); paper.hidden = true; hint(); } },
        onThrow: () => { if (st.mode === 'writing' && !trySend()) { reopenPaper(); Gesture.setMode('send'); } },
        onExtend: p => { if (st.mode === 'writing' && st.closed) { st.manual = true; st.target = 1 - p * 0.75; } },
        onPhrase: id => { const ph = PHRASES.find(p => p.id === id); if (!ph) return; if (st.mode === 'reading' && ph.k === 'r') doReply(st.list[st.idx], ph); else if (st.mode === 'writing' && !st.closed && ph.k === 'w') fillPhrase(ph); },
        onError: e => { $('#camPhase').textContent = '오류: ' + e.message; },
        onStatus: (s, v) => { $('#camState').textContent = ({ fist: '✊ 주먹', open: '🖐 손바닥', index: '☝️ 조용히', thumb: '👍 감사', ok: '👌 넵', pray: '🙏 죄송', none: '손이 안 보여요' }[s] || '손') + (v ? ' ' + v.toFixed(2) : ''); },
      });
      Gesture.setMode(gMode(st.mode)); hint();
    } catch (err) { $('#camBox').hidden = true; document.body.classList.remove('cam'); hint(); const n = err && err.name, why = n === 'NotAllowedError' || n === 'SecurityError' ? '카메라 권한이 막혀 있어요' : n === 'NotFoundError' || n === 'OverconstrainedError' ? '카메라를 찾을 수 없어요' : n === 'NotReadableError' ? '다른 앱이 카메라를 쓰고 있어요' : !navigator.mediaDevices ? 'https 주소에서만 카메라를 쓸 수 있어요' : '손 인식 파일을 못 불러왔어요 (인터넷 확인)';
      toast(why + (n ? ' (' + n + ')' : '') + '\n화면을 한 번 터치하면 다시 시도해요', 5000); console.warn('camera/gesture', err);
      if (!st.retried) { st.retried = true; document.addEventListener('pointerdown', () => startGesture(), { once: true }); } }
  }

  const whoEl = $('#who'), meBtn = $('#meBtn');
  const paintMe = () => { const u = Store.USERS.find(x => x.id === Store.me()); meBtn.textContent = u ? u.name : '누구?'; };
  whoEl.querySelector('div').innerHTML = Store.USERS.map(u => `<button class="chip" data-id="${u.id}">${u.name}</button>`).join('');
  whoEl.onclick = e => {
    const b = e.target.closest('button'); if (b) { Store.setMe(b.dataset.id); resetScene(); } else if (!Store.me()) return;
    whoEl.hidden = true; paintMe();
  };
  meBtn.onclick = e => { e.stopPropagation(); whoEl.hidden = false; };
  Store.onChange(added => { hint(); if (added && (st.mode === 'far' || st.mode === 'near')) { toast('쪽지가 도착했어요'); buzz(); } });
  whoEl.hidden = !!Store.me(); paintMe();
  addEventListener('resize', layout); layout(); hint();
  Store.start();
  requestAnimationFrame(frame);
  startGesture();
})();
