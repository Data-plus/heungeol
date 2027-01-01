// 재생 상태를 앱에 알리고, 요청이 오면 이 영상의 소리만 몇 초 떼어 보낸다 (게임 소리는 섞이지 않음)
(() => {
  let port = null, meta = null, video = null, started = false, capturing = false, dead = false;
  const player = () => document.getElementById('movie_player');
  const isAd = () => !!player()?.classList.contains('ad-showing');

  document.addEventListener('heungeol-meta', (e) => { try { meta = JSON.parse(e.detail); push(); } catch {} });
  document.dispatchEvent(new CustomEvent('heungeol-ask-meta'));

  function connect() {
    if (port || dead) return;
    try {
      port = chrome.runtime.connect({ name: 'yt' });
      port.onMessage.addListener(onMsg);
      port.onDisconnect.addListener(() => { void chrome.runtime?.lastError; port = null; });
    } catch { dead = true; } // 확장이 새로고침되면 이 탭은 F5 전까지 쉰다
  }
  function post(m) { connect(); try { port?.postMessage(m); } catch { port = null; } }

  const EV = ['play', 'playing', 'pause', 'seeked', 'ratechange', 'waiting', 'ended'];
  function hook() {
    const v = player()?.querySelector('video') || document.querySelector('video.html5-main-video, video');
    if (v && v !== video) { video = v; for (const e of EV) v.addEventListener(e, push); }
  }
  function push() {
    if (dead) return; hook(); if (!video) return;
    if (!video.paused) started = true;
    if (!started) return;
    const urlId = new URLSearchParams(location.search).get('v');
    const m = meta || { videoId: urlId, title: document.title.replace(/^\(\d+\)\s*/, '').replace(/ - YouTube( Music)?$/, ''), channel: '', description: '' };
    if (!m.videoId) return;
    post({ type: 'state', s: { ...m, t: video.currentTime, ts: Date.now(), duration: Number.isFinite(video.duration) ? video.duration : 0,
      rate: video.playbackRate, paused: video.paused || video.ended, buffering: !video.paused && video.readyState < 3, ad: isAd() } });
  }
  setInterval(push, 1000);
  addEventListener('pagehide', () => post({ type: 'gone' }));

  async function onMsg(m) {
    if (m.type !== 'capture') return;
    let out = null;
    try { out = await capture(m.sec); } catch (e) { out = { error: String(e?.message || e) }; }
    post({ type: 'audio', id: m.id, ...out });
  }
  async function capture(sec) {
    hook(); if (!video || video.paused || isAd() || capturing) return { error: 'not-playing' };
    capturing = true; let jumped = false; const onSeek = () => (jumped = true);
    const videoId = meta?.videoId || new URLSearchParams(location.search).get('v');
    video.addEventListener('seeking', onSeek); video.addEventListener('pause', onSeek);
    try {
      const tracks = video.captureStream().getAudioTracks(); if (!tracks.length) return { error: 'no-audio' };
      const rec = new MediaRecorder(new MediaStream([tracks[0]]), { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 128000 });
      const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const t = video.currentTime, w = performance.now(), rate = video.playbackRate;
      rec.start(); await new Promise((r) => setTimeout(r, sec * 1000 + 150));
      const done = new Promise((r) => (rec.onstop = r)); rec.stop(); await done;
      tracks.forEach((x) => x.stop());
      if (jumped || isAd()) return { error: 'interrupted' };
      const raw = await new Blob(chunks).arrayBuffer();
      const buf = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(raw);
      const ch = buf.getChannelData(0), pcm = new Int16Array(ch.length);
      const c2 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch;
      for (let i = 0; i < ch.length; i++) pcm[i] = Math.max(-1, Math.min(1, (ch[i] + c2[i]) / 2)) * 32767;
      // 끝나는 순간을 기준으로 역산하면 녹음 시작 지연이 시각에 섞이지 않는다
      return { videoId, t, sec: buf.duration, elapsed: (performance.now() - w) / 1000, rate, pcm: b64(new Uint8Array(pcm.buffer)) };
    } finally { capturing = false; video.removeEventListener('seeking', onSeek); video.removeEventListener('pause', onSeek); }
  }
  function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); }
})();
