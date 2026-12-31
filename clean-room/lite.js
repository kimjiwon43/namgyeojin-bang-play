// 폰·패드용 가벼운 모드: 그림은 작은 판을 받고, 조명은 가까운 몇 개만 계산한다. ?full 로 끄고 ?touch 로 켠다.
import * as THREE from 'three';
const q = new URLSearchParams(location.search);
export const LITE = !q.has('full') && (q.has('touch') || matchMedia('(pointer: coarse)').matches);
// WebGL 을 쓸 수 없으면(또는 ?cpu) cpu-renderer.js 가 그린다. 이때도 작은 모델·그림을 받는다.
// 그래픽카드 없이 WebGL 을 흉내만 내는 기기(SwiftShader 등)도 CPU 로 그리는 편이 훨씬 빠르다. 이 창에서 그래픽 장치가 멈춘 적이 있을 때도 같다.
const recall = (box, k) => { try { return box().getItem(k); } catch { return null; } };
export const CPU = q.has('cpu') || (!q.has('full') && recall(() => sessionStorage, 'nb_gpu_lost') === '1') || (() => { try {
  const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return true;
  const ex = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(ex ? ex.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return !q.has('full') && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
} catch { return true; } })();
// 자동 화질 단계: 0 은 원본 화질. 지난번에 많이 낮춰야 했던 PC 는 한 단계 위에서 다시 시작하고 가벼운 그림을 받는다.
export const GFX_KEY = 'nb_gfx_level';
export const START_LEVEL = q.has('full') || CPU ? 0 : Math.max(0, (+recall(() => localStorage, GFX_KEY) || 0) - 1);
// PC 3단계는 작은 배경 텍스처를 유지하되 GLB는 원본을 쓴다. 이 단계에서는
// '높음'으로 전환해도 월드를 다시 로드하지 않으므로 경량 모델이 그대로 남기 때문이다.
export const assetUrl = u => {
  if (!LITE && !CPU && (START_LEVEL < 3 || (START_LEVEL === 3 && /\.glb(?:[?#]|$)/i.test(u)))) return u;
  return u.replace('assets/props/', 'assets/props-m/').replace('./tex/', './tex-m/');
};
THREE.DefaultLoadingManager.setURLModifier(assetUrl);
// 원래 조명은 게임 규칙이 값을 정하는 용도로만 두고, 실제 계산은 밝고 가까운 것만 옮겨 담은 조명 count 개가 한다
export function lightPool(scene, camera, count) {
  const src = [], at = new THREE.Vector3(), eye = new THREE.Vector3();
  const pool = Array.from({ length: count }, () => { const l = new THREE.PointLight(0xffffff, 0); l.userData.pool = true; scene.add(l); return l; });
  const collect = () => { src.length = 0; scene.traverse(o => { if (o.isPointLight && !o.userData.pool) { o.visible = false; o.castShadow = false; src.push(o); } }); };
  let n = 0;
  return () => {
    if (n++ % 120 === 0) collect();
    camera.getWorldPosition(eye);
    const top = src.filter(l => l.intensity > .001).map(l => { l.getWorldPosition(at); return { l, s: l.intensity / (1 + at.distanceToSquared(eye)) }; }).sort((a, b) => b.s - a.s);
    pool.forEach((p, i) => { const t = top[i]; if (!t) { p.intensity = 0; return; } t.l.getWorldPosition(p.position); p.color.copy(t.l.color); p.intensity = t.l.intensity; p.distance = t.l.distance; p.decay = t.l.decay; });
  };
}

// 벽 너머 방은 그리지 않는다. 지금 방에서 열린 문·창으로 이어진 방만 남긴다.
// visible 은 게임 규칙이 쓰므로 건드리지 않고 카메라가 보는 층(layer)만 바꾼다. 층 1은 카메라가 보지 않는다.
export function roomCull(scene, W, player) {
  const at = (x, z) => W.rooms.find(r => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) || (x > W.court.x0 && x < W.court.x1 && z > W.court.z0 && z < W.court.z1 ? W.court : null);
  const box = new THREE.Box3(), c = new THREE.Vector3(), size = new THREE.Vector3(), info = new WeakMap(), now = new WeakMap();
  const links = W.doors.map(d => { const k = d.axis === 'z' ? [.6, 0] : [0, .6]; return { d, a: at(d.x - k[0], d.z - k[1]), b: at(d.x + k[0], d.z + k[1]) }; });
  // 문·창·벽처럼 두 방에 걸친 것과 큰 것은 늘 그린다
  const keep = new Set(); W.doors.forEach(d => { d.panels.forEach(p => keep.add(p.g)); if (d.post) keep.add(d.post); }); W.windows.forEach(w => keep.add(w.group));
  const probe = o => { box.setFromObject(o); if (box.isEmpty()) return null; box.getCenter(c); box.getSize(size); return { dx: c.x - o.position.x, dz: c.z - o.position.z, big: Math.max(size.x, size.z) > 3.4 }; };
  let frame = 0, last = '';
  return () => {
    const here = at(player.x, player.z); if (!here) return;
    const seen = new Set([here]);
    for (let hop = 0; hop < 3; hop++) for (const { d, a, b } of links) if (d.open || d.amt > .01) { if (seen.has(a) && b) seen.add(b); else if (seen.has(b) && a) seen.add(a); }
    const wide = here === W.court || W.rooms.some(r => seen.has(r) && (r.openTarget || r.open > .01));   // 창이 열리면 마당 쪽이 함께 보인다
    if (wide) { seen.add(W.court); W.rooms.forEach(r => { if (r.openTarget || r.open > .01) seen.add(r); }); }
    const key = [...seen].map(r => r.id).sort().join();
    if (key === last && ++frame % 45) return; last = key;
    for (const o of scene.children) {
      if (o.isLight || o.isCamera || o.isPoints || o.isSprite || keep.has(o)) continue;
      let i = info.get(o); if (!i || (i.wait && --i.wait === 0)) { const p = probe(o); i = p || { none: true }; i.wait = 6; info.set(o, i); }
      const px = o.position.x + i.dx, pz = o.position.z + i.dz, r = i.none || i.big ? null : at(px, pz);
      const want = !r || seen.has(r) || [...seen].some(q => px > q.x0 - .4 && px < q.x1 + .4 && pz > q.z0 - .4 && pz < q.z1 + .4) ? 0 : 1; // 문틀·벽 두께처럼 경계에 걸친 것은 남긴다
      if (now.get(o) !== want || i.wait === 6) { now.set(o, want); o.traverse(q => { if (!q.isLight) q.layers.set(want); }); }
    }
  };
}
