// 유튜브 플레이어가 공개하는 영상 정보(제목·채널·설명란)만 읽어서 content.js로 넘긴다
(() => {
  let last = '';
  const send = () => {
    try {
      const p = document.getElementById('movie_player'); const v = p?.getVideoData?.(); if (!v?.video_id) return;
      const d = p.getPlayerResponse?.()?.videoDetails; const ok = d?.videoId === v.video_id;
      const m = JSON.stringify({ videoId: v.video_id, title: (ok && d.title) || v.title || '', channel: (ok && d.author) || v.author || '', description: ok ? (d.shortDescription || '').slice(0, 12000) : '' });
      if (m !== last) { last = m; document.dispatchEvent(new CustomEvent('heungeol-meta', { detail: m })); }
    } catch {}
  };
  document.addEventListener('heungeol-ask-meta', () => { last = ''; send(); });
  document.addEventListener('yt-navigate-finish', send);
  setInterval(send, 1000); send();
})();
