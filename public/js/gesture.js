/* 커넥톡 손동작 인식 (MediaPipe HandLandmarker)
   call  : 손바닥 → 주먹 → 끌어당기기(손이 작아짐) → (컵 도착)
   reveal: 손바닥을 펼치면 쪽지가 보인다
   next  : 주먹 → 손바닥이면 다음 쪽지
   send  : 손바닥 → 주먹(쪽지 닫힘) → 앞으로 뻗기(손이 커짐) → 손바닥을 펼치면 전송
   답장(읽을 때)  : 엄지척=감사합니다 / 합장(두 손)=죄송합니다 / OK 사인=넵
   자주 쓰는 말(쓸 때): 검지만=조용히 해주세요 / 손으로 빙글빙글 원 그리기(세탁기)=빨래 빼주세요
   손이 카메라에서 멀어지면 화면 속 손이 작아지는 것으로 앞뒤 움직임을 알아낸다. */
const Gesture = (() => {
  const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  let lm = null, video = null, stream = null, running = false, cb = {}, mode = 'none', lastVT = -1;
  const S = { trail: [], phase: 'idle', s0: 0, size: 0, since: 0, lost: 0, guard: 0 };
  const OPEN = 1.65, FIST = 1.25;

  async function start(videoEl, callbacks) {
    cb = callbacks || {}; video = videoEl;
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
    video.srcObject = stream; await video.play();
    try {
      const vision = await import(CDN + '/vision_bundle.mjs');
      const files = await vision.FilesetResolver.forVisionTasks(CDN + '/wasm');
      const make = delegate => vision.HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4 });
      try { lm = await make('GPU'); } catch (e) { lm = await make('CPU'); }
    } catch (e) { stop(); throw e; }
    running = true; reset(); loop();
  }
  function stop() {
    running = false; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
    if (video) video.srcObject = null; if (lm && lm.close) try { lm.close(); } catch (e) { } lm = null;
  }
  function reset() { S.trail.length = 0; S.last = ''; S.phase = 'idle'; S.since = 0; S.ph = ''; S.phGuard = performance.now() + 1200; S.guard = performance.now() + 700; }
  const setMode = m => { mode = m; reset(); cb.onProgress && mode !== 'call' && 0; };
  const isOn = () => running;

  function loop() {
    if (!running) return;
    if (video.readyState >= 2 && video.currentTime !== lastVT) {
      lastVT = video.currentTime;
      let res = null; try { res = lm.detectForVideo(video, performance.now()); } catch (e) { cb.onError && cb.onError(e); }
      const hands = res && res.landmarks && res.landmarks.length ? res.landmarks : null;
      try { step(hands ? features(hands) : null); } catch (e) { cb.onError && cb.onError(e); }
    }
    requestAnimationFrame(loop);
  }
  function analyse(p) {
    const vw = video.videoWidth || 640, vh = video.videoHeight || 480, d = (a, b) => Math.hypot((a.x - b.x) * vw, (a.y - b.y) * vh);
    const palmPx = d(p[0], p[9]) || 1, palm = palmPx / vh;
    const open = [8, 12, 16, 20].reduce((s, i) => s + d(p[i], p[0]), 0) / 4 / palmPx;
    const ext = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([t, j]) => d(p[t], p[0]) > d(p[j], p[0]) * 1.12);
    const thumbOut = d(p[4], p[5]) > palmPx * 0.85;
    const thumbUp = thumbOut && !ext.some(Boolean) && (p[0].y - p[4].y) * vh > palmPx * 0.9;
    const index = ext[0] && !ext[1] && !ext[2] && !ext[3];
    const ok = d(p[4], p[8]) < palmPx * 0.35 && ext[1] && ext[2] && ext[3];
    const up = p[9].y < p[0].y;
    const xs = p.map(q => q.x * vw), ys = p.map(q => q.y * vh), bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
    const edge = up && open > 1.4 && bw < bh * 0.5;
    let pose = open > OPEN ? 'open' : open < FIST ? 'fist' : 'hand';
    if (ok) pose = 'ok'; else if (thumbUp) pose = 'thumb'; else if (index) pose = 'index';
    return { palm, palmPx, open, pose, up, edge, cx: (p[0].x + p[9].x) / 2 * vw, cy: (p[0].y + p[9].y) / 2 * vh };
  }
  function features(hands) {
    const a = hands.map(analyse), f = a[0];
    if (a.length === 2) {
      const dist = Math.hypot(a[0].cx - a[1].cx, a[0].cy - a[1].cy), mp = (a[0].palmPx + a[1].palmPx) / 2;
      if (dist < mp * 2.2 && a[0].up && a[1].up && a[0].open > 1.2 && a[1].open > 1.2) return { ...f, pose: 'pray' };
    }
    return f;
  }
  function spinAngle(tr) {
    if (tr.length < 14) return 0;
    const mx = tr.reduce((s, q) => s + q.x, 0) / tr.length, my = tr.reduce((s, q) => s + q.y, 0) / tr.length;
    const R = tr.reduce((s, q) => s + Math.hypot(q.x - mx, q.y - my), 0) / tr.length;
    if (R < tr[tr.length - 1].r * 0.6) return 0;
    let sum = 0;
    for (let i = 1; i < tr.length; i++) {
      let d = Math.atan2(tr[i].y - my, tr[i].x - mx) - Math.atan2(tr[i - 1].y - my, tr[i - 1].x - mx);
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; sum += d;
    }
    return sum;
  }
  const hold = (cond, now, ms) => { if (!cond) { S.since = 0; return false; } if (!S.since) S.since = now; return now - S.since >= ms; };

  function step(f) {
    const now = performance.now();
    if (!f) { S.trail.length = 0; cb.onStatus && cb.onStatus('none'); if (now - S.lost > 500 && S.phase !== 'idle') { S.phase = 'idle'; S.since = 0; cb.onProgress && mode === 'call' && cb.onProgress(0); } return; }
    S.lost = now; S.size = S.size ? S.size * 0.6 + f.palm * 0.4 : f.palm;
    const fist = f.open < FIST, open = f.open > OPEN;
    cb.onStatus && cb.onStatus(f.pose, f.open);
    S.trail.push({ t: now, x: f.cx, y: f.cy, r: f.palmPx }); while (S.trail.length && now - S.trail[0].t > 2000) S.trail.shift();
    if (mode === 'send' && (S.phase === 'idle' || S.phase === 'open') && now > S.phGuard && now > S.guard && Math.abs(spinAngle(S.trail)) > 5.0) {
      S.phGuard = now + 1800; S.trail.length = 0; cb.onPhrase && cb.onPhrase('laundry');
    }
    const ph = { index: 'quiet', thumb: 'thanks', pray: 'sorry', ok: 'ok' }[f.pose] || (mode === 'next' && f.pose === 'open' && f.edge ? 'sorry' : '');
    if (ph && (mode === 'next' || (mode === 'send' && (S.phase === 'idle' || S.phase === 'open')))) {
      if (S.ph !== ph) { S.ph = ph; S.phSince = now; }
      else if (now - S.phSince > 500 && now > (S.phGuard || 0)) { S.phGuard = now + 1800; cb.onPhrase && cb.onPhrase(ph); }
    } else S.ph = '';
    if (now < S.guard) return;
    const P = S.phase;
    if (S.phase !== S.last) { S.last = S.phase; cb.onPhase && cb.onPhase(S.phase); }
    if (mode === 'call') {
      if (P === 'idle') { if (hold(open, now, 250)) { S.phase = 'open'; S.since = 0; } }
      else if (P === 'open') { if (hold(fist, now, 250)) { S.phase = 'pull'; S.s0 = S.size; S.since = 0; } }
      else if (P === 'pull') {
        const p = Math.max(0, Math.min(1, (S.s0 - S.size) / (S.s0 * 0.15)));
        cb.onProgress && cb.onProgress(p);
        if (p >= 1) { S.phase = 'done'; cb.onArrive && cb.onArrive(); }
      }
    } else if (mode === 'reveal') {
      if (hold(open, now, 350)) { S.phase = 'done'; cb.onReveal && cb.onReveal(); }
    } else if (mode === 'next') {
      if (P === 'idle') { if (hold(fist, now, 250)) { S.phase = 'fist'; S.since = 0; } }
      else if (P === 'fist' && hold(open, now, 200)) { S.phase = 'done'; cb.onNext && cb.onNext(); }
    } else if (mode === 'send') {
      if (P === 'idle') { if (hold(open, now, 250)) { S.phase = 'open'; S.since = 0; } }
      else if (P === 'open') { if (hold(fist, now, 200)) { S.phase = 'armed'; S.s0 = S.size; S.since = 0; cb.onGrab && cb.onGrab(); } }
      else if (P === 'armed') { S.s0 = Math.min(S.s0, S.size); cb.onExtend && cb.onExtend(Math.max(0, Math.min(1, (S.size / S.s0 - 1) / 0.25))); if (S.size > S.s0 * 1.08) { S.phase = 'extended'; S.ext = 0; } else if (hold(!fist, now, 700)) { S.phase = 'done'; cb.onThrow && cb.onThrow(); } }
      else if (P === 'extended') { cb.onExtend && cb.onExtend(Math.max(0, Math.min(1, (S.size / S.s0 - 1) / 0.25))); if (!S.ext) S.ext = now; if (open || !fist || now - S.ext > 1200) { S.phase = 'done'; cb.onThrow && cb.onThrow(); } else if (S.size < S.s0 * 1.02) S.phase = 'armed'; }
    }
  }
  return { start, stop, setMode, isOn, _spin: spinAngle };
})();
