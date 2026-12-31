// 오프닝: 귀향 영상(assets/intro/train.mp4)만 전체 화면으로 재생한다.
// 클릭 화면에서 이어지므로 소리와 함께 재생되고, 막히면 소리를 끄고 재생한다. Esc·건너뛰기로 넘긴다.
const URL_ = '../assets/intro/train.mp4';
const SUBS = [
  [0.2, 1.1, '할머니가 돌아가신 지 석 달.'],
  [2.2, 3.95, '집을 팔기 전, 마지막으로 그 집에 내려간다.'],
];
export function playStoryIntro({ onDone }) {
  const tr = s => window.__lang?.tr(s) || s;
  const root = document.createElement('div');
  root.id = 'storyIntro';
  root.style.cssText = 'position:fixed;inset:0;z-index:99999;overflow:hidden;background:#000;color:#fff6e6';
  const style = document.createElement('style');
  style.textContent = 'body > :not(#c):not(#storyIntro){visibility:hidden!important}';
  const video = document.createElement('video');
  video.src = URL_; video.playsInline = true; video.preload = 'auto';
  video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
  const caption = document.createElement('div');
  caption.style.cssText = 'position:absolute;left:0;right:0;bottom:11%;text-align:center;padding:0 9vw;font:clamp(17px,1.7vw,28px)/1.7 "Batang",serif;word-break:keep-all;text-shadow:0 2px 8px #000,0 0 6px #000';
  const skip = document.createElement('button');
  skip.type = 'button'; skip.textContent = tr(matchMedia('(pointer: coarse)').matches ? '건너뛰기' : '건너뛰기 (Esc)') + '  ▶▶';
  skip.style.cssText = 'position:absolute;bottom:max(20px,3%);right:max(20px,3%);min-height:52px;padding:0 24px;border:1.5px solid #e3b34e;border-radius:999px;color:#fff1d2;background:rgba(20,12,6,.86);font:700 16px/1 var(--font-ui);letter-spacing:.02em;cursor:pointer';
  root.append(style, video, caption, skip);
  document.body.append(root);
  let done = false;
  function finish(skipped = false) {
    if (done) return;
    done = true;
    removeEventListener('keydown', onKey, true);
    video.pause(); video.removeAttribute('src'); video.load();
    root.remove();
    onDone?.(skipped);
  }
  // 영상이 도는 동안에는 게임 쪽 단축키가 먹지 않게 여기서 받는다
  const onKey = e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); finish(true); } };
  addEventListener('keydown', onKey, true);
  skip.addEventListener('click', e => { e.stopPropagation(); finish(true); });
  root.addEventListener('click', e => e.stopPropagation());
  video.addEventListener('timeupdate', () => {
    const hit = SUBS.find(([a, b]) => video.currentTime >= a && video.currentTime <= b);
    caption.textContent = hit ? tr(hit[2]) : '';
  });
  video.addEventListener('ended', () => finish());
  video.addEventListener('error', () => { if (!done) finish(); });
  video.play().catch(() => { video.muted = true; video.play().catch(() => finish()); });
  return finish;
}
