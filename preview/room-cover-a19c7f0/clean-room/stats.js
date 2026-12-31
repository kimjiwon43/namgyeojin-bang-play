import './metrics.js?v=1';
// 익명 플레이 지표. 방 하나를 한 판으로 세고, 단계(level)는 몇 번째로 밝히는 방인지다.
// 스토브와 원스토어 안에서는 스토어에 신고한 수집 항목을 바꾸기 전까지 보내지 않는다.
const q = new URLSearchParams(location.search);
const store = /onestore\.html$/.test(location.pathname) ? 'onestore'
  : [document.referrer, ...(location.ancestorOrigins || [])].some(u => /onstove\.com/.test(u)) ? 'stove' : '';
const STORES_OPEN = [];
const test = ['autostart', 'stage', 'solve', 'tour', 'room', 'lights', 'previewIntro', 'demo', 'continue'].some(k => q.has(k));
const metrics = createMetrics({ game: 'namgyeojin-bang', key: !store || STORES_OPEN.includes(store) ? 'G-YJ2WB3Q6NX' : '', version: '1', edition: store || undefined, muted: () => test });
let rooms = null, tut = false;
const lit = () => rooms.filter(r => r.bulbInstalled && r.lightOn).length;
const next = () => { if (lit() < rooms.length) metrics.start(lit() + 1); };
export const stats = {
  metrics,
  enter(list) { if (rooms) return; rooms = list; for (const r of rooms) if (r.lightOn) r.counted = true; next(); },
  room(r) { if (!rooms || r.counted) return; r.counted = true; metrics.end('win', { room: r.id }); next(); },
  guide(result) { if (tut) return; tut = true; metrics.log('tutorial', { step: 'guide', result }); },
  ending() { metrics.log('ending'); },
  log(event, props) { metrics.log(event, props); },
  // 광고가 있는 곳(원스토어 앱)에서만 부르고, 결과를 남긴다
  async ad(place) { if (!window.__storeAd) return; const ok = await window.__storeAd(); if (ok) metrics.log('ad', { kind: 'interstitial', result: 'shown', place }); }
};
