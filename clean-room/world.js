import {sewingMachine} from './sewing.js';
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { TEX, rr, mkCanvas, toTex, mkDust, mkWeb, jagaeTex, photoTex, mirrorTex, gardenTex, quiltTex, newsTex, bookSpinesTex, lerp, fileTex } from './textures.js';

export const H = 2.6, Z0 = -2.5, Z1 = 2.5;
const DS = THREE.DoubleSide;

/** 월드 상태(렌더러·입력과 무관한 데이터). main.js 가 읽어서 쓴다. */
export const W = {
  scene: null, rooms: [], cleanables: [], byId: {}, furniture: [], junk: [], props: [], memories: [], colliders: [],
  bugs: [], doors: [], windows: [], sockets: [], mats: {}, bulbCrate: null,
};

// 대가족이 살던 한옥. ㄷ자에서 두 번 꺾이는 동선: 안방→대청→사랑방→(남쪽)부엌→광→(서쪽)손님방→건넌방
// winSide = 창이 있는 벽, win = 창 구멍(벽 시작점 기준 오프셋), winY = 창 높이, winN = 창짝 수
const ROOM_DEFS = [
  { id: 'anbang', name: '안방', x0: -6, x1: 0, z0: -2.5, origX0: -6, winSide: 'north', win: [1.6, 3.6], winY: [.35, 2.15], winN: 2 },
  { id: 'geosil', name: '거실 · 대청마루', x0: 0, x1: 7, z0: -2.5, origX0: 0, winSide: 'north', win: [1.5, 5.5], winY: [.15, 2.25], winN: 4 },
  { id: 'sarang', name: '사랑방', x0: 7, x1: 12, z0: -2.5, origX0: 7, winSide: 'north', win: [1.5, 3.3], winY: [.35, 2.15], winN: 2 },
  { id: 'bueok', name: '부엌', x0: 7, x1: 12, z0: 2.5, origX0: 12, winSide: 'west', win: [1.4, 3.2], winY: [.5, 2.0], winN: 2 },
  { id: 'gwang', name: '광', x0: 7, x1: 10.5, z0: 7.5, origX0: 17, winSide: 'south', win: [1.1, 2.5], winY: [.6, 1.9], winN: 2 },
  { id: 'darak', name: '손님방', x0: 2.5, x1: 7, z0: 7.5, origX0: 20.5, winSide: 'north', win: [1.2, 2.8], winY: [.6, 1.9], winN: 2 },
  { id: 'geonneon', name: '건넌방', x0: -2.5, x1: 2.5, z0: 7.5, origX0: 25, winSide: 'north', win: [1.4, 3.4], winY: [.35, 2.15], winN: 2 },
];
export const DOOR_Z = 0.3;
export const COURT_DOOR = { x: 4.1, z: 2.5 }; // 대청 남쪽 문 → 마당
const COURT_FACING = new Set(['bueok', 'darak', 'geonneon']); // 창이 중정(마당)을 향하는 방
const DOOR_LINKS = [
  { a: 'anbang', b: 'geosil', axis: 'z', pos: 0, at: -1.1 },
  { a: 'geosil', b: 'sarang', axis: 'z', pos: 7, at: 1.2 },
  { a: 'sarang', b: 'bueok', axis: 'x', pos: 2.5, at: 10.85 },
  { a: 'bueok', b: 'gwang', axis: 'x', pos: 7.5, at: 9.0 },
  { a: 'gwang', b: 'darak', axis: 'z', pos: 7, at: 10.0 },
  { a: 'darak', b: 'geonneon', axis: 'z', pos: 2.5, at: 10.6 },
];

/* ---------- 재질 ---------- */
const cache = new Map();
function M(color, { rough = .8, metal = 0, map = null, emissive = 0 } = {}) {
  const k = `${color}|${rough}|${metal}|${map ? map.uuid : ''}|${emissive}`;
  if (!cache.has(k)) cache.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, map, emissive }));
  return cache.get(k);
}

W.uT = { value: 0 }; W.fx = [];
function mistTex() { const [c, x] = mkCanvas(512, 128); for (let i = 0; i < 18; i++) { const r = rr(26, 56), px = rr(0, 512), py = rr(r, 128 - r); for (const dx of [-512, 0, 512]) { const g = x.createRadialGradient(px + dx, py, 0, px + dx, py, r); g.addColorStop(0, 'rgba(255,255,255,.30)'); g.addColorStop(.6, 'rgba(255,255,255,.1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(px + dx - r, py - r, r * 2, r * 2); } } const t = toTex(c); t.wrapS = THREE.RepeatWrapping; return t; }
// 창밖 풍경: Blender 로 지은 시골 마을(tools/blender/outside.py)을 창 자리·눈높이에서 층별로 렌더링한 것.
// 층마다 실제 거리만큼 떨어진 곡면에 입혀서, 걸으면 담·이웃집·먼 산이 저마다 다르게 어긋나 보인다.
const BLEND = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor }; // 불투명 목록에서 섞는다: 방 안의 먼지·빛줄기보다 먼저 그려야 한다
const OUT_VIEW = { anbang: 1, geosil: 1, sarang: 1, gwang: 1 };
const outsideDepth = fetch('./tex/outside/depth.json').then(q => q.json());
function outsideLayer(id, name, mat, order, G) {
  mat.map = fileTex(`./tex/outside/${id}_${name}.webp`); mat.map.wrapS = mat.map.wrapT = THREE.ClampToEdgeWrapping;
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat); mesh.renderOrder = order; mesh.frustumCulled = false; G.add(mesh);
  outsideDepth.then(all => {
    const { w, h, lon, eye, layers } = all[id], { lat0, lat1, d: D } = layers[name], pos = [], uv = [], idx = [], rad = Math.PI / 180;
    const yaw = id === 'gwang' ? Math.PI : 0, near = name === 'near';
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const u = i / (w - 1), v = j / (h - 1), a = (-lon + 2 * lon * u) * rad + yaw, e = (lat1 + (lat0 - lat1) * v) * rad;
      const d = Math.min(D[j * w + i], near ? 40 : 48); // 카메라가 그리는 거리(60m) 안으로. 이보다 멀면 걸어도 차이가 보이지 않는다
      pos.push(eye[0] + Math.sin(a) * Math.cos(e) * d, eye[1] + Math.sin(e) * d, eye[2] - Math.cos(a) * Math.cos(e) * d); uv.push(u, 1 - v);
      if (i < w - 1 && j < h - 1) { const k = j * w + i; idx.push(k, k + w, k + 1, k + 1, k + w, k + w + 1); }
    }
    const g = mesh.geometry; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere(); // 빈 모양일 때 잰 크기가 남아 있지 않게 다시 잰다
  });
}
function panorama(r, def) {
  const side = def.winSide, alongX = side === 'north' || side === 'south', view = OUT_VIEW[def.id] ? def.id : 'anbang';
  // 스텐실: 이 방의 열린 창 구멍 안에만 창밖 풍경(파노라마 + 3D 근경·중경)이 보인다
  const sid = (W.stencilN = (W.stencilN || 0) + 1);
  const applyStencil = (m, ro = 2) => {
    m.stencilWrite = true; m.stencilRef = sid; m.stencilFunc = THREE.EqualStencilFunc;
    m.stencilFail = m.stencilZFail = m.stencilZPass = THREE.KeepStencilOp;
    return m;
  };
  const qa = (alongX ? r.x0 : r.z0) + (def.win[0] + def.win[1]) / 2, qw = def.win[1] - def.win[0], qh = def.winY[1] - def.winY[0];
  const wallQ = side === 'north' ? r.z0 : side === 'south' ? r.z1 : side === 'west' ? r.x0 : r.x1;
  const fwd = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }[side], rgt = { north: [1, 0], south: [-1, 0], west: [0, -1], east: [0, 1] }[side];
  const outEps = .012;
  const hole = new THREE.Mesh(
    new THREE.PlaneGeometry(qw, qh),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: true, stencilWrite: true, stencilRef: sid, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp, side: DS })
  );
  hole.position.set(
    (alongX ? qa : wallQ) + fwd[0] * outEps,
    (def.winY[0] + def.winY[1]) / 2,
    (alongX ? wallQ : qa) + fwd[1] * outEps
  );
  hole.rotation.y = { north: 0, south: Math.PI, west: Math.PI / 2, east: -Math.PI / 2 }[side];
  hole.renderOrder = 1;
  W.scene.add(hole);

  const cx = alongX ? qa : wallQ, cz = alongX ? wallQ : qa;
  const G = new THREE.Group();
  G.position.set(cx, 0, cz);
  G.rotation.y = Math.atan2(fwd[0], fwd[1]); // 로컬 +Z = 창 바깥 정면, +X = 창 왼쪽(외부 기준)
  W.scene.add(G);
  r.outsideG = G; r.windowMask = hole; G.visible = hole.visible = false;

  // 1) 풍경 세 층. 먼 층은 깊이를 무시하고 깔고, 나머지는 그 위에 차례로 겹친다(창 구멍 안에만 그린다)
  const LG = new THREE.Group(); G.add(LG); G.updateMatrixWorld(); LG.applyMatrix4(G.matrixWorld.clone().invert()); // 렌더링 좌표가 집 좌표와 같다
  const layerMats = ['far', 'mid', 'near'].map((name, k) => {
    const m = applyStencil(new THREE.MeshBasicMaterial({ fog: false, toneMapped: false, side: DS, ...(k ? BLEND : {}), depthFunc: THREE.AlwaysDepth, depthWrite: k === 0 }));
    outsideLayer(view, name, m, 2 + k * .1, LG); return m;
  });

  // 창 바로 밑, 렌더링이 비는 틈은 같은 흙색 바닥으로 메운다
  const dirtMat = applyStencil(new THREE.MeshBasicMaterial({ fog: false, toneMapped: false, side: DS, depthFunc: THREE.AlwaysDepth, depthWrite: false })), dirt = new THREE.Color(0x4f4a4e);
  { const o = new THREE.Mesh(new THREE.PlaneGeometry(qw + 12, 5), dirtMat); o.rotation.x = -Math.PI / 2; o.position.set(0, -.05, 2.5); o.renderOrder = 2.06; o.frustumCulled = false; G.add(o); }
  { const g = new THREE.PlaneGeometry(qw + 12, 1.3, 1, 3), c = []; for (let i = 0; i < g.attributes.position.count; i++) c.push(1, 1, 1, g.attributes.position.getY(i) < -.4 ? 0 : 1); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 4));
    r.dirtEdge = applyStencil(new THREE.MeshBasicMaterial({ fog: false, toneMapped: false, side: DS, ...BLEND, vertexColors: true, depthFunc: THREE.AlwaysDepth, depthWrite: false }));
    const o = new THREE.Mesh(g, r.dirtEdge); o.rotation.x = -Math.PI / 2; o.position.set(0, -.03, .65); o.renderOrder = 2.3; o.frustumCulled = false; G.add(o); }

  // 2) 근경 건축 프레임: 실제 나무 질감(m.dark)의 한옥 처마·서까래·외부 창틀만 배치하고,
  // 이질적인 저폴리 도형(구·원뿔 등)은 일절 놓지 않아 실사 새벽 파노라마가 자연스럽게 어우러지게 한다
  const eaveWood = new THREE.MeshBasicMaterial({ map: TEX.wood.map, color: new THREE.Color(.95, .90, .88), fog: false, toneMapped: false, side: DS });
  const eaveTile = new THREE.MeshBasicMaterial({ map: TEX.wood.map, color: new THREE.Color(.58, .56, .56), fog: false, toneMapped: false, side: DS });
  applyStencil(eaveWood); applyStencil(eaveTile);
  const addP = (geo, m, x, y, z, rot = [0, 0, 0]) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z); o.rotation.set(...rot);
    o.renderOrder = 5; o.frustumCulled = false;
    G.add(o);
    return o;
  };
  addP(new THREE.BoxGeometry(qw + 2.8, .10, .95), eaveTile, 0, def.winY[1] + .34, .44, [.22, 0, 0]);
  addP(new THREE.BoxGeometry(qw + 2.6, .07, .85), eaveWood, 0, def.winY[1] + .25, .38, [.22, 0, 0]);
  const rafN = Math.max(6, Math.round((qw + 2.2) / .42));
  for (let i = 0; i <= rafN; i++) {
    const rx = -(qw + 2.2) / 2 + i * (qw + 2.2) / rafN;
    addP(new THREE.CylinderGeometry(.045, .045, .92, 10), eaveWood, rx, def.winY[1] + .19, .38, [Math.PI / 2 + .22, 0, 0]);
  }

  // 부드럽게 흐르는 새벽 안개 띠만 아주 옅게 얹어 실사 배경에 생동감을 더한다
  const mistMat = new THREE.MeshBasicMaterial({ map: mistTex(), color: 0xd0ddf0, ...BLEND, opacity: .16, depthWrite: false, fog: false, toneMapped: false, side: DS });
  applyStencil(mistMat); mistMat.depthTest = false;
  const mistPlane = addP(new THREE.PlaneGeometry(90, 7), mistMat, 0, 1.6, 30); mistPlane.renderOrder = 2.05; // 마을 뒤, 산 앞으로 흐르는 안개
  W.fx.push(t => { mistPlane.position.x = Math.sin(t * .055 + sid) * 2.6; });

  r.outsideMat = { color: { setScalar: v => { layerMats.forEach(m => m.color.setScalar(v * 1.45)); dirtMat.color.copy(dirt).multiplyScalar(v * 1.45); r.dirtEdge.color.copy(dirtMat.color); } } };
}
// 창밖 3D 풍경: 방마다 다른 소품(감나무·다랑논·대숲·채소밭)을 이 게임의 푸른 새벽 팔레트로 직접 세운다.
const FLOORREFL = {
  name: 'FloorRefl',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, tMask: { value: null }, uRep: { value: new THREE.Vector2(1, 1) }, uStr: { value: .5 } },
  vertexShader: `uniform mat4 textureMatrix;varying vec4 vUv;varying vec2 vM;varying vec3 vW;
    void main(){vUv=textureMatrix*vec4(position,1.);vM=uv;vW=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse,tMask;uniform vec2 uRep;uniform float uStr;varying vec4 vUv;varying vec2 vM;varying vec3 vW;
    void main(){vec4 b=texture2DProj(tDiffuse,vUv);float gloss=1.-texture2D(tMask,vM*uRep).r;
      float f=pow(1.-clamp(normalize(cameraPosition-vW).y,0.,1.),2.)*.75+.25;
      gl_FragColor=vec4(b.rgb*uStr*gloss*gloss*f*2.2,1.);}`,
};
// 창으로 드는 푸른 새벽 빛기둥(창살 무늬가 비친다)
function stripeTex(cols, fadeAlong) {
  const [c, x] = mkCanvas(256, 256);
  for (let i = 0; i < 256; i++) { const u = i / 255; const v = fadeAlong ? Math.pow(1 - u, 1.6) : 1; x.fillStyle = `rgba(255,255,255,${v})`; x.fillRect(i, 0, 1, 256); }
  if (!fadeAlong) { x.globalCompositeOperation = 'destination-out'; const w = 256 / cols; for (let k = 0; k <= cols; k++) { x.fillStyle = 'rgba(0,0,0,.78)'; x.fillRect(k * w - 7, 0, 14, 256); } x.fillStyle = 'rgba(0,0,0,.5)'; x.fillRect(0, 118, 256, 12); x.globalCompositeOperation = 'source-over'; }
  const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, 'rgba(0,0,0,0)'); x.globalCompositeOperation = 'destination-in';
  const gg = x.createLinearGradient(0, 0, 256, 0); gg.addColorStop(0, 'rgba(255,255,255,0)'); gg.addColorStop(.12, 'rgba(255,255,255,1)'); gg.addColorStop(.88, 'rgba(255,255,255,1)'); gg.addColorStop(1, 'rgba(255,255,255,0)');
  if (!fadeAlong) { x.fillStyle = gg; x.fillRect(0, 0, 256, 256); }
  x.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/* ---------- 접지 그림자 (레퍼런스의 'contact shadow' 베이크를 흉내): 가구 밑과 벽·바닥 모서리를 부드럽게 어둡게 ---------- */
let _blobTex = null, _edgeTex = null;
function blobTex() {
  if (_blobTex) return _blobTex;
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 6, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,.85)'); g.addColorStop(.55, 'rgba(0,0,0,.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); _blobTex = new THREE.CanvasTexture(c); _blobTex.colorSpace = THREE.SRGBColorSpace; return _blobTex;
}
function edgeTex() {
  if (_edgeTex) return _edgeTex;
  const c = document.createElement('canvas'); c.width = 8; c.height = 64; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, 'rgba(0,0,0,.34)'); g.addColorStop(.18, 'rgba(0,0,0,.2)'); g.addColorStop(.45, 'rgba(0,0,0,.075)'); g.addColorStop(.75, 'rgba(0,0,0,.02)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 8, 64); _edgeTex = new THREE.CanvasTexture(c); _edgeTex.colorSpace = THREE.SRGBColorSpace; return _edgeTex;
}
const aoMat = map => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3 });
function groundAO(r, scene) {
  // 방 바닥 전체를 덮는 단일 매끄러운 AO 텍스처 (네 변 스트립을 겹치지 않아 모서리 사각형 겹침·경계선 제거)
  const W_ = r.x1 - r.x0, D_ = r.z1 - r.z0;
  const cw = 128, ch = 128, c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const x = c.getContext('2d'), img = x.createImageData(cw, ch), d = img.data;
  const fadeW = .55 / W_, fadeD = .55 / D_;
  for (let py = 0; py < ch; py++) {
    const v = (py + .5) / ch, dv = Math.min(v, 1 - v) / fadeD;
    for (let px = 0; px < cw; px++) {
      const u = (px + .5) / cw, du = Math.min(u, 1 - u) / fadeW;
      const t = Math.min(1, Math.min(du, dv));
      const a = Math.pow(1 - t, 2.2) * .28;
      const i = (py * cw + px) * 4;
      d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; d[i + 3] = Math.round(a * 255);
    }
  }
  x.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W_, D_), aoMat(tex));
  m.position.set(r.cx, .004, r.zc); m.rotation.x = -Math.PI / 2; m.renderOrder = 1;
  scene.add(m);
}
function shafts(r, def) {
  const side = def.winSide, alongX = side === 'north' || side === 'south';
  const wallPos = side === 'north' ? r.z0 : side === 'south' ? r.z1 : side === 'west' ? r.x0 : r.x1;
  const ac = (alongX ? r.x0 : r.z0) + (def.win[0] + def.win[1]) / 2, qw = def.win[1] - def.win[0], y0 = def.winY[0], y1 = def.winY[1], ym = (y0 + y1) / 2;
  const t = alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  const n = { north: new THREE.Vector3(0, 0, 1), south: new THREE.Vector3(0, 0, -1), west: new THREE.Vector3(1, 0, 0), east: new THREE.Vector3(-1, 0, 0) }[side];
  const slope = .55, smax = (ym + .1) / slope, P0 = new THREE.Vector3(alongX ? ac : wallPos, ym, alongX ? wallPos : ac);
  const along = (s, off, h) => P0.clone().addScaledVector(n, s).addScaledVector(t, off).setY(ym - slope * s + h);
  const mats = [], G = new THREE.Group(); G.renderOrder = 3;
  const tA = stripeTex(5, false), tB = stripeTex(1, true);
  const quad = (a, b, c, d, map) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a.toArray(), ...b.toArray(), ...c.toArray(), ...d.toArray()], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2)); g.setIndex([0, 2, 1, 1, 2, 3]);
    const m = new THREE.MeshBasicMaterial({ map, color: 0xc9cdd6, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, toneMapped: false });
    // 카메라에 가까운 부분은 옅게: 가까이서 보면 빛 면이 가구 위에 뜬 투명 막처럼 보이기 때문
    m.onBeforeCompile = sh => {
      sh.uniforms.uP0 = { value: P0 }; sh.uniforms.uN = { value: n };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vNear; varying float vS; uniform vec3 uP0; uniform vec3 uN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvNear = -(modelViewMatrix * vec4(position,1.)).z; vS = dot(position - uP0, uN);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vNear; varying float vS;').replace('#include <opaque_fragment>', 'diffuseColor.a *= smoothstep(.9, 2.8, vNear) * smoothstep(.05, 1.1, vS);\n#include <opaque_fragment>');
    };
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 3; G.add(o); mats.push(m); return o;
  };
  // 비스듬한 면(창살 줄무늬가 길게 번진다): 창 가로 폭 × 빛이 가는 길이
  for (const k of [-.07, 0, .07]) {
    const a = along(0, -qw / 2, 0).addScaledVector(new THREE.Vector3(0, 1, 0), k), b = along(0, qw / 2, 0).addScaledVector(new THREE.Vector3(0, 1, 0), k);
    const c = along(smax, -qw / 2 * 1.25, 0).addScaledVector(new THREE.Vector3(0, 1, 0), k), d = along(smax, qw / 2 * 1.25, 0).addScaledVector(new THREE.Vector3(0, 1, 0), k);
    const o = quad(a, b, c, d, tA); o.userData.k = 1;
  }
  // 세로 면: 빛 기둥의 옆면(길이 방향으로 옅어진다)
  for (const f of [-.36, -.12, .12, .36]) {
    const h = (y1 - y0) / 2, off = f * qw;
    const o = quad(along(0, off, h), along(smax, off * 1.2, h), along(0, off, -h), along(smax, off * 1.2, -h), tB); o.userData.k = .45;
  }
  W.scene.add(G); r.shaftMats = mats; r.shaftG = G;
}
const RTEX = { bueok: { wall: 'clay', floor: 'kplaster' }, sarang: { wall: 'wpaper' }, geonneon: { wall: 'wpaper' }, gwang: { wall: 'wplank', floor: 'fearth' }, darak: { wall: 'wplank' } }; // 방별 전용 벽·바닥 질감
export function buildWorld(scene) {
  W.scene = scene;
  // 그림자를 만드는 '주 전구': 플레이어가 있는 방의 전구 자리로 옮겨 다닌다(그림자 지도가 많으면 텍스처 유닛이 모자라서 하나만 둔다)
  W.sunLight = new THREE.SpotLight(0x9fb6da, 0, 0, .62, .5, 0); scene.add(W.sunLight, W.sunLight.target);
  W.key = new THREE.PointLight(0xffc98a, 0, 8.5, 1.5); W.key.castShadow = true; W.key.shadow.mapSize.set(1024, 1024); W.key.shadow.bias = -.0015; W.key.shadow.normalBias = .03; W.key.shadow.radius = 3; W.key.shadow.camera.near = .12; scene.add(W.key);
  const m = W.mats;
  m.wall = new THREE.MeshStandardMaterial({ map: TEX.wall.map, normalMap: TEX.wall.normal, normalScale: new THREE.Vector2(1.25, 1.25), roughnessMap: TEX.wall.rough, roughness: 1, shadowSide: DS });
  m.ceil = new THREE.MeshStandardMaterial({ map: TEX.ceil.map, normalMap: TEX.ceil.normal, normalScale: new THREE.Vector2(1.4, 1.4), roughnessMap: TEX.ceil.rough, color: 0xc8b8a4, roughness: 1, shadowSide: DS });
  m.dark = new THREE.MeshPhysicalMaterial({ map: TEX.beam.map, normalMap: TEX.beam.normal, normalScale: new THREE.Vector2(1.5, 1.5), roughnessMap: TEX.beam.rough, color: 0xd8cabb, roughness: 1, clearcoat: .18, clearcoatRoughness: .55 });
  m.mid = new THREE.MeshPhysicalMaterial({ map: TEX.wood.map, normalMap: TEX.wood.normal, normalScale: new THREE.Vector2(1.3, 1.3), roughnessMap: TEX.wood.rough, color: 0xffe0b8, roughness: 1, clearcoat: .12, clearcoatRoughness: .6 });
  m.black = M(0x1a1a1c, { rough: .4 });
  m.brass = M(0xc9a23c, { rough: .35, metal: .8 });
  m.porcelain = M(0xe8e4d6, { rough: .3 });
  // 황토 흙벽: 짚 섞은 누런 흙을 바른 질감 (부엌 벽·부뚜막)
  { const [c, x] = mkCanvas(512, 512); x.fillStyle = '#b9a383'; x.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 46; i++) { const px = rr(0, 512), py = rr(0, 512), r = rr(40, 130), gr = x.createRadialGradient(px, py, 0, px, py, r), dk = i % 2; gr.addColorStop(0, dk ? 'rgba(130,92,48,.20)' : 'rgba(236,206,150,.20)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(px - r, py - r, r * 2, r * 2); }
    for (let i = 0; i < 700; i++) { const px = rr(0, 512), py = rr(0, 512), a = rr(0, 6.28), l = rr(4, 11); x.strokeStyle = `rgba(${i % 3 ? '112,78,38' : '226,196,140'},${rr(.18, .4)})`; x.lineWidth = 1; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); }
    for (let i = 0; i < 3500; i++) { x.fillStyle = `rgba(${i % 2 ? '90,62,30' : '240,215,165'},${rr(.05, .16)})`; x.fillRect(rr(0, 512), rr(0, 512), 1.5, 1.5); }
    for (let i = 0; i < 5; i++) { let px = rr(0, 512), py = rr(0, 512); x.strokeStyle = 'rgba(70,48,24,.28)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 9; k++) { px += rr(-14, 14); py += rr(6, 22); x.lineTo(px, py); } x.stroke(); }
    const t = toTex(c, null); t.wrapS = t.wrapT = THREE.RepeatWrapping; TEX.clay = { map: t, normal: TEX.wall.normal, rough: TEX.wall.rough }; }
  const clayMap = TEX.clay.map.clone(); clayMap.repeat.set(2.2, 1); clayMap.wrapS = clayMap.wrapT = THREE.RepeatWrapping; clayMap.needsUpdate = true;
  m.clay = new THREE.MeshStandardMaterial({ map: clayMap, normalMap: TEX.wall.normal, normalScale: new THREE.Vector2(.9, .9), color: 0xddd0b8, roughness: 1 });
  m.clayTop = new THREE.MeshStandardMaterial({ map: clayMap, color: 0xf0dcb4, roughness: .8 });
  m.iron = new THREE.MeshStandardMaterial({ color: 0x1a1918, roughness: .42, metalness: .8, side: DS });
  // 부엌 전용 회반죽/흙다짐 실사 텍스처 (아궁이 부뚜막과 바닥 재질을 완벽하게 통일)
  { const kp = fileTex('./tex/kitchen_plaster.jpg'); kp.wrapS = kp.wrapT = THREE.RepeatWrapping; kp.anisotropy = 8;
    TEX.kplaster = { map: kp, normal: TEX.wall.normal, rough: TEX.wall.rough }; }

  const add = o => { scene.add(o); return o; };
  const plane = (w, h, mat, pos, rot, { uvScale = 0, cast = false, parent = scene } = {}) => {
    const g = new THREE.PlaneGeometry(w, h);
    if (uvScale) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / uvScale, uv.getY(i) * h / uvScale); }
    const o = new THREE.Mesh(g, mat); o.position.set(...pos); o.rotation.set(...rot); o.castShadow = cast; o.receiveShadow = true; parent.add(o); return o;
  };
  const box = (w, h, d, mat, x, y, z, { cast = true, parent = scene } = {}) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); o.position.set(x, y + h / 2, z); o.castShadow = cast; o.receiveShadow = true; parent.add(o); return o;
  };
  const collider = (x0, x1, z0, z1, tag) => { const c = { x0, x1, z0, z1, tag }; W.colliders.push(c); return c; };

  /* ---------- 벽 (방별 내부 벽면 + 구멍, 모든 방향 지원) ---------- */
  let curWall = m.wall; // 방마다 벽 재질을 따로 둔다: 다 닦을수록 벽이 밝고 깔끔해진다
  function wallRun(axis, fixed, a0, a1, openings = [], faceSide = 1, courtPassOut = null) {
    const pcs = []; let cur = a0;
    for (const o of [...openings].sort((p, q) => p.a0 - q.a0)) {
      if (o.a0 > cur) pcs.push({ a0: cur, a1: o.a0, y0: 0, y1: H, solid: true });
      if (o.y0 > 0) pcs.push({ a0: o.a0, a1: o.a1, y0: 0, y1: o.y0, solid: true, underOpen: true });
      if (o.y1 < H) pcs.push({ a0: o.a0, a1: o.a1, y0: o.y1, y1: H, solid: false });
      cur = o.a1;
    }
    if (cur < a1) pcs.push({ a0: cur, a1, y0: 0, y1: H, solid: true });
    for (const p of pcs) {
      const w = p.a1 - p.a0, h = p.y1 - p.y0, ca = (p.a0 + p.a1) / 2, cy = (p.y0 + p.y1) / 2;
      const off = faceSide * .002;
      const pos = axis === 'x' ? [ca, cy, fixed + off] : [fixed + off, cy, ca];
      const rot = axis === 'x' ? [0, faceSide > 0 ? 0 : Math.PI, 0] : [0, faceSide > 0 ? Math.PI / 2 : -Math.PI / 2, 0];
      plane(w, h, curWall, pos, rot, { uvScale: 2.4, cast: true });
      if (p.solid) {
        const col = axis === 'x' ? collider(p.a0, p.a1, fixed - .14, fixed + .14, 'wall') : collider(fixed - .14, fixed + .14, p.a0, p.a1, 'wall');
        if (p.underOpen && courtPassOut) courtPassOut.push(col);
      }
      // 한옥 뼈대: 굽도리(벽 아래 널) · 인방(벽 위 가로 보)
      const bo = faceSide * .028, bo2 = faceSide * .04;
      if (p.solid && p.y0 === 0) axis === 'x' ? box(w, .15, .04, m.dark, ca, 0, fixed + bo, { cast: false }) : box(.04, .15, w, m.dark, fixed + bo, 0, ca, { cast: false });
      if (p.y1 === H) axis === 'x' ? box(w, .17, .06, m.dark, ca, H - .17, fixed + bo2, { cast: false }) : box(.06, .17, w, m.dark, fixed + bo2, H - .17, ca, { cast: false });
    }
    // 방 모서리 기둥
    for (const e of [a0, a1]) { const k = e === a0 ? .08 : -.08; axis === 'x' ? box(.15, H, .15, m.dark, e + k, 0, fixed + faceSide * .075) : box(.15, H, .15, m.dark, fixed + faceSide * .075, 0, e + k); }
  }

  /* ---------- 방 ---------- */
  for (const def of ROOM_DEFS) {
    const ox = def.x0 - def.origX0, oz = def.z0 - Z0;
    const r = Object.assign({}, def, {
      w: def.x1 - def.x0, d: 5, cx: (def.x0 + def.x1) / 2, z1: def.z0 + 5, zc: def.z0 + 2.5, ox, oz,
      groups: {}, tasks: [], windows: [], paperMats: [], openings: { north: [], south: [], west: [], east: [] },
      junkTotal: 0, flyTotal: 0, moveNeed: 2, memory: null, memoryTaken: false, door: null, doorLocked: true,
      prog: 0, win: 0, open: 0, visited: false, complete: false, done: false,
      bulbInstalled: false, lightOn: false, lightAmt: 0,
    });
    r.winSpan = def.win; W.rooms.push(r); groundAO(r, scene);
    const RT = RTEX[def.id] || {};
    const fm = def.id === 'geosil'
      ? new THREE.MeshPhysicalMaterial({ map: TEX.maru.map, normalMap: TEX.maru.normal, normalScale: new THREE.Vector2(1.4, 1.4), roughnessMap: TEX.maru.rough, color: 0xe6d2b4, roughness: 1, clearcoat: .45, clearcoatRoughness: .35, shadowSide: DS })
      : new THREE.MeshPhysicalMaterial({ map: TEX.floor.map, normalMap: TEX.floor.normal, normalScale: new THREE.Vector2(1.0, 1.0), roughnessMap: TEX.floor.rough, roughness: 1, clearcoat: .5, clearcoatRoughness: .4, shadowSide: DS });
    if (RT.floor) { const T = TEX[RT.floor]; fm.map = T.map; fm.normalMap = T.normal; fm.roughnessMap = T.rough; fm.color.set(RT.floor === 'kplaster' ? 0xc2bab0 : 0xffffff); if (RT.floor === 'kplaster') { fm.clearcoat = 0; fm.roughness = .96; } }
    // 바닥 무늬를 방마다 새로 시작하면 방 경계·벽 끝에서 결이 끊겨 층이 나뉜 것처럼 보인다 → 집 전체 월드 좌표 기준으로 이어 준다
    const worldUV = g => { const uv = g.attributes.uv, ps = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (r.cx + ps.getX(i)) / 2.4, (r.zc - ps.getY(i)) / 2.4); };
    { const fl = plane(r.w, r.d, fm, [r.cx, 0, r.zc], [-Math.PI / 2, 0, 0], { uvScale: 0 }); worldUV(fl.geometry); }
    { const rf = new Reflector(new THREE.PlaneGeometry(r.w, r.d), { textureWidth: 640, textureHeight: 640, clipBias: .003, shader: FLOORREFL, multisample: 0 });
      worldUV(rf.geometry); rf.rotation.x = -Math.PI / 2; rf.position.set(r.cx, .003, r.zc); rf.renderOrder = 1; rf.visible = false;
      const mt = rf.material; mt.transparent = true; mt.blending = THREE.AdditiveBlending; mt.depthWrite = false; mt.uniforms.tMask.value = TEX.floor.rough; mt.uniforms.uRep.value.set(1, 1); rf.userData.noRef = true;
      const ob = rf.onBeforeRender; rf.onBeforeRender = function (rd, sc, cam) { const a = rd.shadowMap.autoUpdate; rd.shadowMap.autoUpdate = false; ob.call(this, rd, sc, cam); rd.shadowMap.autoUpdate = a; };
      scene.add(rf); r.refl = rf; }
    plane(r.w, r.d, m.ceil, [r.cx, H, r.zc], [Math.PI / 2, 0, 0], { uvScale: 2.4, cast: true });
    for (let bx = def.x0 + 1.5; bx < def.x1 - .5; bx += 2.2) box(.2, .2, r.d, m.dark, bx, H - .2, r.zc);
    for (let rz = r.z0 + .25; rz < r.z1 - .1; rz += .36) box(r.w, .07, .09, m.dark, r.cx, H - .09, rz, { cast: false }); // 서까래(드러난 천장 목재)
    // 조명: 새벽에는 창으로 스며드는 푸른 기운만 아주 약하게 둔다. 방 전구는 따로 단다.
    // 방마다 스포트라이트를 두면 조명 수가 늘어 모든 재질의 셰이더가 느려진다. 값만 들고 있다가 플레이어가 있는 방 것을 공용 조명 하나에 복사한다
    r.sun = { position: new THREE.Vector3(), target: { position: new THREE.Vector3() }, intensity: 0, color: new THREE.Color(0x9fb6da) };
    if (def.winSide === 'north') { r.sun.position.set(r.cx, 5, r.z0 - 7); r.sun.target.position.set(r.cx, 0, r.zc); }
    else if (def.winSide === 'south') { r.sun.position.set(r.cx, 5, r.z1 + 7); r.sun.target.position.set(r.cx, 0, r.zc); }
    else if (def.winSide === 'west') { r.sun.position.set(r.x0 - 7, 5, r.zc); r.sun.target.position.set(r.x0 + 1, 0, r.zc); }
    else { r.sun.position.set(r.x1 + 7, 5, r.zc); r.sun.target.position.set(r.x1 - 1, 0, r.zc); }
    r.fill = new THREE.PointLight(0xffc98a, 0, 8.5, 1.5); r.fill.position.set(r.cx, 2.05, r.zc + .2); scene.add(r.fill);
    r.bulbPos = new THREE.Vector3(r.cx, 2.05, r.zc + .2);
    r.bulbCol = new THREE.Color({ bueok: 0xffcf9c, gwang: 0xffdcae, sarang: 0xffe2bd, geosil: 0xffdcae, anbang: 0xffd8a8, darak: 0xffd4a4, geonneon: 0xffdbb0 }[def.id] || 0xffd9ac); // 방마다 색온도가 조금씩 다르다
    r.bulbMat = new THREE.MeshStandardMaterial({ color: 0xddd2b8, emissive: 0xffc27a, emissiveIntensity: 0 });
    // 백열전구: 서양배 모양 유리. 위에는 법랑 갓을 씌운다
    const bulb = new THREE.Mesh(new THREE.LatheGeometry([[.001, -.062], [.018, -.060], [.034, -.050], [.043, -.032], [.045, -.014], [.040, .006], [.028, .028], [.019, .046], [.017, .062]].map(q => new THREE.Vector2(...q)), 24), r.bulbMat); bulb.position.set(r.cx, 1.985, r.zc + .2);
    { const prof = [[.022, .115], [.030, .112], [.040, .085], [.075, .062], [.135, .036], [.172, .012], [.178, .004]].map(q => new THREE.Vector2(...q)), geo = new THREE.LatheGeometry(prof, 40);
      r.shadeIn = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.FrontSide }); // 전등이 갓 안에 있어 조명 계산을 받으면 하얗게 탄다
      const shade = new THREE.Group(); shade.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x2c3f36, roughness: .32, metalness: .1, side: THREE.BackSide })), new THREE.Mesh(geo, r.shadeIn));
      shade.position.set(r.cx, 2.0, r.zc + .2); scene.add(shade); r.shade = shade; } scene.add(bulb); bulb.visible = false;
    r.bulbMesh = bulb;
    { const [hc, hx] = mkCanvas(128, 128), gr = hx.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,214,150,1)'); gr.addColorStop(.25, 'rgba(255,190,110,.45)'); gr.addColorStop(1, 'rgba(255,170,90,0)'); hx.fillStyle = gr; hx.fillRect(0, 0, 128, 128);
      const hs = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(hc), blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, fog: false })); hs.scale.set(.8, .8, 1); hs.position.set(r.cx, 2.02, r.zc + .2); scene.add(hs); r.halo = hs; }
    box(.015, .45, .015, m.dark, r.cx, 2.12, r.zc + .2, { cast: false });
    // 천장 소켓(전구를 다는 자리)
    { const sg = new THREE.Group(); sg.position.set(r.cx, 2.0, r.zc + .2);
      const sock = new THREE.Mesh(new THREE.CylinderGeometry(.035, .028, .07, 12), m.dark); sock.position.y = .05; sg.add(sock);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(.28, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); sg.add(hit);
      scene.add(sg); const so = { room: r, mesh: sg, hit }; sg.userData.ref = { type: 'socket', o: so }; r.socket = so; W.sockets.push(so);
    }
    if (COURT_FACING.has(def.id)) { /* 마당이 창밖 풍경 */ }
    else panorama(r, def);
    // 창 앞을 세로 줄무늬 커튼처럼 가르던 shafts 와 점박이 낙엽 Points 는 실사 창밖 화질을 해치므로 제거
  }
  const R = id => W.rooms.find(r => r.id === id);

  /* ---------- 사람이 살던 흔적: 물 얼룩·곰팡이·벽 긁힘·바닥 흙발자국 (방마다 시드가 달라 모양이 다르다) ---------- */
  /* ---------- 중정(마당): 방들이 ㅁ자로 둘러싼 한가운데. 걸어 들어가진 않지만 창으로 보인다 ---------- */
  { const cm = (c, r2 = 1, map = null) => new THREE.MeshStandardMaterial({ color: c, roughness: r2, map });
    const dawnL = new THREE.PointLight(0xe8dcc8, 44, 20, 1.37); dawnL.position.set(0, 4.2, 5); scene.add(dawnL); W.courtLight = dawnL;
    // 다져진 마당흙: 실사 흙·자갈 바닥 텍스처
    const earthTex = fileTex('./tex/court_earth.jpg'); earthTex.wrapS = earthTex.wrapT = THREE.RepeatWrapping; earthTex.repeat.set(4.5, 2.0); earthTex.anisotropy = 8;
    const earth = new THREE.MeshStandardMaterial({ map: earthTex, normalMap: TEX.fearth.normal, normalScale: new THREE.Vector2(.7, .7), color: 0xbcb09e, roughness: .95 });
    plane(13, 5, earth, [.5, -.01, 5], [-Math.PI / 2, 0, 0]);
    // 디딤돌 길: 자연석 질감(TEX.fstone)의 둥근 돌
    const stoneM = new THREE.MeshStandardMaterial({ map: TEX.fstone.map, normalMap: TEX.fstone.normal, normalScale: new THREE.Vector2(.9, .9), color: 0x76736c, roughness: .95 });
    for (let i = 0; i < 12; i++) { const t = .03 + i * .085, a = 1 - t, px = a * a * -5.1 + 2 * a * t * 1.0 + t * t * 4.1, pz = a * a * 5.1 + 2 * a * t * 6.2 + t * t * 3.75; const st = new THREE.Mesh(new THREE.CylinderGeometry(.3 + (i % 3) * .05, .34 + (i % 2) * .05, .07, 9), stoneM); st.scale.z = .72; st.rotation.y = i * 1.7; st.position.set(px, .03, pz); st.receiveShadow = true; scene.add(st); }
    // 담장(서쪽·남서쪽)과 기와 얹음 — 서쪽 대문(z=4.0..6.0) 구간은 비워 기와가 대문을 뚫지 않게 한다
    W.courtWalls = [{ x: -6, z: 3.22, len: 1.5, face: Math.PI / 2 }, { x: -6, z: 6.78, len: 1.5, face: Math.PI / 2 }, { x: -4.175, z: 7.5, len: 3.65, face: Math.PI }];
    const wallM = cm(0x9c9486, 1, TEX.wall.map);
    W.courtWallFallback = () => { for (const [w, d, x, z] of [[.3, 1.5, -6, 3.22], [.3, 1.5, -6, 6.78], [3.5, .3, -4.25, 7.5]]) { box(w, 1.9, d, wallM, x, 0, z); box(w + .25, .14, d + .25, cm(0x2c2f33, .6), x, 1.9, z); } };
    // 처마: 방 쪽 지붕이 마당으로 내민 기와
    const tile = new THREE.MeshStandardMaterial({ map: TEX.fstone.map, normalMap: TEX.fstone.normal, normalScale: new THREE.Vector2(.7, .7), color: 0x22262e, roughness: .82 }), beam = m.dark;
    for (const [w, d, x, z] of [[6, .95, -3, 2.98], [7, .95, 3.5, 2.98], [5, .95, 0, 7.02], [4.5, .95, 4.75, 7.02], [.95, 5, 6.52, 5]]) { box(w, .16, d, tile, x, H + .02, z, { cast: false }); box(w, .1, d, beam, x, H - .08, z, { cast: false }); }
    // 한국 전통 한옥 툇마루(우물마루): 실사 소나무 우물마루 판 + 앞 귀틀 보 + 마루 기둥(동자주) + 주춧돌
    const maruBaseT = fileTex('./tex/ph/court_maru.jpg'); maruBaseT.wrapS = maruBaseT.wrapT = THREE.RepeatWrapping; maruBaseT.anisotropy = 8;
    const maruFootStone = new THREE.MeshStandardMaterial({ map: TEX.fstone.map, normalMap: TEX.fstone.normal, color: 0x7c7870, roughness: .95 });
    const maruFrame = new THREE.MeshStandardMaterial({ map: TEX.wood.map, normalMap: TEX.wood.normal, color: 0x7a5c3e, roughness: .78 });
    const maruUnder = new THREE.MeshStandardMaterial({ color: 0x16120e, roughness: 1 });
    for (const [w, d, x, z, alongX] of [[13, .9, .5, 2.95, true], [4.6, .9, 0, 7.05, true], [4.5, .9, 4.75, 7.05, true], [.9, 4.1, 6.55, 5, false]]) {
      const mt = maruBaseT.clone(); mt.needsUpdate = true;
      mt.repeat.set(Math.max(1, (alongX ? w : d) / 2.5), Math.max(.36, (alongX ? d : w) / 2.5));
      if (!alongX) { mt.center.set(.5, .5); mt.rotation = Math.PI / 2; }
      const maruMat = new THREE.MeshStandardMaterial({ map: mt, normalMap: TEX.maru.normal, normalScale: new THREE.Vector2(.55, .55), color: 0xd2c8ba, roughness: .78 });
      // 마루 상판 + 앞쪽 귀틀(두꺼운 가로 나무 테두리) — 마루 밑은 기둥·주춧돌만 남겨 시원하게 비운다
      box(w, .07, d, maruMat, x, .42, z);
      box(w + .02, .085, d + .02, maruFrame, x, .34, z, { cast: false });
      // 마루 기둥(동자주) + 돌 주춧돌
      const span = alongX ? w : d, nPosts = Math.max(2, Math.round(span / 1.8) + 1);
      for (let i = 0; i < nPosts; i++) {
        const off = -span / 2 + .22 + i * (span - .44) / Math.max(1, nPosts - 1);
        const px = alongX ? x + off : x + (x > 3 ? -.36 : .36);
        const pz = alongX ? z + (z < 5 ? .36 : -.36) : z + off;
        box(.11, .28, .11, maruFrame, px, .07, pz);
        box(.18, .08, .18, maruFootStone, px, 0, pz, { cast: false });
      }
    }
    // ===== 마당의 살림: 장독대·텃밭·빨랫줄·멍석·평상·절구·지게·댓돌 =====
    const lg = (pts, seg = 24) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
    const rock = new THREE.MeshStandardMaterial({ map: TEX.fstone.map, normalMap: TEX.fstone.normal, normalScale: new THREE.Vector2(1.0, 1.0), color: 0x87837a, roughness: .95 });
    const woodC = new THREE.MeshStandardMaterial({ map: TEX.wood.map, normalMap: TEX.wood.normal, normalScale: new THREE.Vector2(1.0, 1.0), color: 0x6e543a, roughness: .88 });
    // 댓돌: 마루 앞에 놓은 납작한 돌 (대청 문 앞)
    box(1.5, .2, .5, rock, COURT_DOOR.x, 0, 3.68); box(.9, .1, .35, rock, COURT_DOOR.x, 0, 4.05);
    // 장독대: 돌로 쌓은 낮은 단 위의 항아리들 (큰 독은 뒤, 작은 독은 앞)
    { box(2.5, .16, 1.7, rock, -4.55, 0, 6.5); } // 항아리는 VARCO 3D(jangdok_cluster.glb)를 main.js 에서 올린다
    // 빨랫줄: 나무 기둥 + 실사 광목/무명 천 주름 3D 빨래 + 나무 집게 + 바람 흔들림
    { const pa = [-3.1, 3.95], pb = [-.3, 3.95];
      for (const [x, z] of [pa, pb]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(.038, .048, 2.25, 10), woodC); pole.position.set(x, 1.125, z); pole.castShadow = true; pole.receiveShadow = true; scene.add(pole); }
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(pa[0], 2.04, pa[1]), new THREE.Vector3((pa[0] + pb[0]) / 2, 1.91, pa[1]), new THREE.Vector3(pb[0], 2.04, pb[1])]);
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, .007, 6), new THREE.MeshStandardMaterial({ color: 0xa89d88, roughness: 1 })));
      const linTex = fileTex('./tex/laundry_linen.jpg'); linTex.anisotropy = 8;
      const pinM = woodC;
      const cloths = [];
      [[.32, 0xcac3b4, .46, .74, .0], [.96, 0x9aa4a8, .42, .64, 1.4], [1.58, 0xd4cbb8, .54, .82, 2.7], [2.22, 0xb6aa96, .42, .58, 4.1]].forEach(([u, col, cw, ch, ph], i) => {
        const t = u / 2.8, pt = curve.getPoint(t);
        const g = new THREE.PlaneGeometry(cw, ch, 14, 14);
        const pos = g.attributes.position, baseZ = new Float32Array(pos.count);
        for (let k = 0; k < pos.count; k++) {
          const x = pos.getX(k), y = pos.getY(k), v = (.5 - y / ch); // 0=윗변(빨랫줄), 1=아랫변
          // 윗변은 줄에 자연스럽게 걸치고 아래로 갈수록 부드러운 천 주름·곡선 실루엣
          const pinch = 1 - .07 * Math.sin(v * Math.PI);
          pos.setX(k, x * pinch);
          const fold = (Math.sin(x * 19 + i * 2.1) * .022 + Math.cos(x * 33 - i) * .01) * (.25 + .75 * v) + Math.sin(v * Math.PI) * .018;
          pos.setZ(k, fold); baseZ[k] = fold;
        }
        g.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({ map: linTex, normalMap: TEX.linen.normal, normalScale: new THREE.Vector2(.9, .9), color: col, roughness: .94, side: DS });
        const grp = new THREE.Group(); grp.position.set(pt.x, pt.y, pt.z); grp.rotation.y = (i % 2 ? .08 : -.07);
        const cl = new THREE.Mesh(g, mat); cl.position.set(0, -ch / 2, 0); cl.castShadow = true; cl.receiveShadow = true; grp.add(cl);
        // 줄 위 나무 빨래집게 2개
        for (const px of [-cw * .34, cw * .34]) {
          const pin = new THREE.Mesh(new THREE.BoxGeometry(.016, .062, .024), pinM);
          pin.position.set(px, .012, 0); grp.add(pin);
        }
        scene.add(grp);
        cloths.push({ grp, g, baseZ, ch, ph });
      });
      W.fx.push(t => {
        for (const c of cloths) {
          c.grp.rotation.x = .03 + Math.sin(t * 1.15 + c.ph) * .045 + Math.sin(t * .47 + c.ph) * .025;
        }
      });
    }
    // 담 너머 먼 풍경: 창밖과 같은 마을을 마당 한가운데서 360° 로 렌더링한 하늘과 산
    const far = new THREE.MeshBasicMaterial({ map: fileTex('./tex/outside/sky.webp'), fog: false, toneMapped: false, depthWrite: false, side: DS });
    far.map.wrapT = THREE.ClampToEdgeWrapping;
    far.stencilWrite = true;
    far.stencilFunc = THREE.EqualStencilFunc;
    far.stencilRef = 0;
    W.courtFar = far;
    { const pos = [], uv = [], idx = [], nu = 96, nv = 32, lat0 = -12, rad = Math.PI / 180;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const u = i / nu, v = j / nv, a = (u * 360 - 180) * rad, e = (lat0 + (90 - lat0) * v) * rad;
        pos.push(Math.sin(a) * Math.cos(e) * 48, Math.sin(e) * 48, -Math.cos(a) * Math.cos(e) * 48); uv.push(u, v);
        if (i < nu && j < nv) { const k = j * (nu + 1) + i; idx.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map(q => -q / 48), 3)); // 없으면 차폐(AO) 계산이 하늘을 까맣게 만든다
      const dome = new THREE.Mesh(g, far); dome.position.set(.5, 1.5, 5); dome.renderOrder = -3; dome.frustumCulled = false; scene.add(dome);
      // 지평선 아래는 어두운 들판 — 허공으로 보이지 않게
      const land = new THREE.Mesh(new THREE.CircleGeometry(45, 48), new THREE.MeshBasicMaterial({ color: 0x1b2230, fog: false, toneMapped: false })); land.rotation.x = -Math.PI / 2; land.position.set(.5, -.4, 5); land.renderOrder = -2; scene.add(land);
      // 방 지붕: 처마 위로 기와 지붕이 뒤로 올라가 하늘과 맞닿게 (마당에서 보이는 면만)
      const roofM = new THREE.MeshStandardMaterial({ map: TEX.fstone.map, normalMap: TEX.fstone.normal, normalScale: new THREE.Vector2(.7, .7), color: 0x6d737c, roughness: .72, side: DS });
      // 기왓골: 둥근 수키와와 오목한 암키와가 줄지어 겹친 면. t=0 용마루 → 1 처마 끝
      const tiles = (w, L, dir) => {
        const per = .25, nu = Math.round(w / per) * 8 + 1, nc = Math.round(L / .3), pos = [], uv = [], idx = []; let row = 0;
        for (let c = 0; c < nc; c++) for (const e of [0, 1]) {
          const t = (c + e) / nc;
          for (let i = 0; i < nu; i++) { const x = (i / (nu - 1) - .5) * w, q = Math.cos(x / per * Math.PI * 2); const y = (q > .1 ? .055 * Math.sqrt((q - .1) / .9) : -.022 * Math.sqrt((.1 - q) / 1.1)) + (e ? .028 : 0) + .03; pos.push(x, .07 + y, dir * (.5 - t) * L); uv.push(x / 1.6, t * L / 1.6); }
          if (row) for (let i = 0; i < nu - 1; i++) { const k = (row - 1) * nu + i; dir < 0 ? idx.push(k, k + nu, k + 1, k + 1, k + nu, k + nu + 1) : idx.push(k, k + 1, k + nu, k + 1, k + nu + 1, k + nu); }
          row++;
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
        const N = g.attributes.normal; if (N.getY(5) < 0) for (let i = 0; i < N.count; i++) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i)); return g;
      };
      const roofRise = 1.5, roofRun = 2.5, ang = Math.atan2(roofRise, roofRun), L = Math.hypot(roofRise, roofRun) + .1;
      const roofs = [ // [폭, 중심(마당 방향 축과 직각), 처마 끝 좌표, 방향]
        { axis: 'z', w: 6, c: -3, tip: 3.45, dir: -1 }, { axis: 'z', w: 7, c: 3.5, tip: 3.45, dir: -1 },
        { axis: 'z', w: 5, c: 0, tip: 6.55, dir: 1 }, { axis: 'z', w: 4.5, c: 4.75, tip: 6.55, dir: 1 }, { axis: 'x', w: 5, c: 5, tip: 6.05, dir: 1 }];
      for (const r of roofs) {
        const mid = r.tip + r.dir * roofRun / 2, y = H + .1 + roofRise / 2;
        const slab = new THREE.Mesh(r.axis === 'z' ? new THREE.BoxGeometry(r.w, .14, L) : new THREE.BoxGeometry(L, .14, r.w), roofM);
        if (r.axis === 'z') { slab.position.set(r.c, y, mid); slab.rotation.x = -r.dir * ang; } else { slab.position.set(mid, y, r.c); slab.rotation.z = r.dir * ang; }
        { const tg = tiles(r.w, L + .12, r.dir), tm = new THREE.Mesh(tg, roofM); if (r.axis === 'x') tg.rotateY(Math.PI / 2); slab.add(tm); }
        scene.add(slab);
        const rd = r.tip + r.dir * roofRun, cap = r.axis === 'z' ? new THREE.Mesh(new THREE.BoxGeometry(r.w + .1, .2, .3), roofM) : new THREE.Mesh(new THREE.BoxGeometry(.3, .2, r.w + .1), roofM);
        if (r.axis === 'z') cap.position.set(r.c, H + .1 + roofRise + .08, rd); else cap.position.set(rd, H + .1 + roofRise + .08, r.c);
        scene.add(cap);
      }

    }
    const outer = cm(0x8a8274, 1, TEX.wall.map);
    // 마당을 향하는 외벽: 부엌·손님방·건넌방 창문 구멍을 실제로 뚫어 안팎으로 시야가 자연스럽게 통하게 한다
    const outerRun = (axis, fixed, a0, a1, ry, holes = []) => {
      const pcs = []; let cur = a0;
      for (const o of [...holes].sort((p, q) => p.a0 - q.a0)) {
        if (o.a0 > cur) pcs.push({ a0: cur, a1: o.a0, y0: 0, y1: H });
        if (o.y0 > 0) pcs.push({ a0: o.a0, a1: o.a1, y0: 0, y1: o.y0 });
        if (o.y1 < H) pcs.push({ a0: o.a0, a1: o.a1, y0: o.y1, y1: H });
        cur = o.a1;
      }
      if (cur < a1) pcs.push({ a0: cur, a1, y0: 0, y1: H });
      for (const p of pcs) {
        const w = p.a1 - p.a0, h = p.y1 - p.y0, ca = (p.a0 + p.a1) / 2, cy = (p.y0 + p.y1) / 2;
        const pos = axis === 'x' ? [ca, cy, fixed] : [fixed, cy, ca];
        plane(w, h, outer, pos, [0, ry, 0], { uvScale: 2.4 });
      }
    };
    // 마당 북쪽(안방·대청 남벽: 대청 문 구멍 제외), 남쪽(건넌방·손님방 북벽: 창문 구멍 뚫기), 동쪽(부엌 서벽: 창문 구멍 뚫기)
    outerRun('x', 2.5 + .004, -6, 7, 0, [{ a0: COURT_DOOR.x - .9, a1: COURT_DOOR.x + .9, y0: 0, y1: 2.1 }]);
    const geonDef = ROOM_DEFS.find(d => d.id === 'geonneon'), darDef = ROOM_DEFS.find(d => d.id === 'darak'), bueDef = ROOM_DEFS.find(d => d.id === 'bueok');
    outerRun('x', 7.5 - .004, -2.5, 7, Math.PI, [
      { a0: geonDef.x0 + geonDef.win[0], a1: geonDef.x0 + geonDef.win[1], y0: geonDef.winY[0], y1: geonDef.winY[1] },
      { a0: darDef.x0 + darDef.win[0], a1: darDef.x0 + darDef.win[1], y0: darDef.winY[0], y1: darDef.winY[1] },
    ]);
    outerRun('z', 7 - .004, 2.5, 7.5, -Math.PI / 2, [
      { a0: bueDef.z0 + bueDef.win[0], a1: bueDef.z0 + bueDef.win[1], y0: bueDef.winY[0], y1: bueDef.winY[1] },
    ]);
  }

  // 창·문 구멍을 각 방 벽에 등록하고, 방마다 네 벽을 만든다.
  for (const def of ROOM_DEFS) {
    const r = R(def.id); const s = def.winSide;
    const origin = (s === 'north' || s === 'south') ? def.x0 : def.z0;
    r.openings[s].push({ a0: origin + def.win[0], a1: origin + def.win[1], y0: def.winY[0], y1: def.winY[1] });
  }
  R('geosil').openings.south.push({ a0: COURT_DOOR.x - .9, a1: COURT_DOOR.x + .9, y0: 0, y1: 2.1 });
  for (const l of DOOR_LINKS) {
    const a = R(l.a), b = R(l.b), opening = { a0: l.at - .9, a1: l.at + .9, y0: 0, y1: 2.1 };
    if (l.axis === 'z') {
      if (Math.abs(l.pos - a.x1) < .01) a.openings.east.push({ ...opening }); else if (Math.abs(l.pos - a.x0) < .01) a.openings.west.push({ ...opening });
      if (Math.abs(l.pos - b.x1) < .01) b.openings.east.push({ ...opening }); else if (Math.abs(l.pos - b.x0) < .01) b.openings.west.push({ ...opening });
    } else {
      if (Math.abs(l.pos - a.z1) < .01) a.openings.south.push({ ...opening }); else if (Math.abs(l.pos - a.z0) < .01) a.openings.north.push({ ...opening });
      if (Math.abs(l.pos - b.z1) < .01) b.openings.south.push({ ...opening }); else if (Math.abs(l.pos - b.z0) < .01) b.openings.north.push({ ...opening });
    }
  }
  for (const r of W.rooms) {
    curWall = r.wallMat = m.wall.clone();
    { const RT = RTEX[r.id] || {}; if (RT.wall) { const T = TEX[RT.wall]; curWall.map = T.map; curWall.normalMap = T.normal; curWall.roughnessMap = T.rough; } }
    // 타일링 티 줄이기(레퍼런스: '구조를 바탕으로 낡은 흔적'): 월드 좌표 노이즈로 큰 얼룩을 섞고, 천장·모서리에서 흘러내린 빗물 자국(세로 줄무늬)을 더한다
    r.uClean = { value: 0 };
    curWall.onBeforeCompile = sh => {
      sh.uniforms.uClean = r.uClean;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP; uniform float uClean;
float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}`).replace('#include <map_fragment>', `#include <map_fragment>
{ float u=vWP.x+vWP.z; float blot=n2(vec2(u*.55,vWP.y*.55))*.6+n2(vec2(u*1.7,vWP.y*1.3))*.4;
  float streak=n2(vec2(u*9.,vWP.y*.7)); streak=smoothstep(.55,.95,streak)*smoothstep(.2,2.5,vWP.y)*.3;
  float edge=smoothstep(1.6,2.6,vWP.y)*.12;
  diffuseColor.rgb*=mix(1.,mix(.78,1.12,blot)*(1.-streak)*(1.-edge),1.-.72*uClean);
  vec3 g=vec3(dot(diffuseColor.rgb,vec3(.3,.59,.11))); diffuseColor.rgb=mix(diffuseColor.rgb,mix(g*vec3(1.06,1.,.88),diffuseColor.rgb,.62)*1.12,uClean); }`);
    };
    r.courtPassCols = [];
    const cf = COURT_FACING.has(r.id);
    wallRun('x', r.z0, r.x0, r.x1, r.openings.north, 1, cf && r.winSide === 'north' ? r.courtPassCols : null);
    wallRun('x', r.z1, r.x0, r.x1, r.openings.south, -1, cf && r.winSide === 'south' ? r.courtPassCols : null);
    wallRun('z', r.x0, r.z0, r.z1, r.openings.west, 1, cf && r.winSide === 'west' ? r.courtPassCols : null);
    wallRun('z', r.x1, r.z0, r.z1, r.openings.east, -1, cf && r.winSide === 'east' ? r.courtPassCols : null);
  }

  { const mkStain = (seed, kind) => {
      const [c, x] = mkCanvas(256, 256); let sd = seed; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      const col = kind === 'mold' ? '52,58,40' : kind === 'scuff' ? '30,20,12' : '92,66,34';
      const n = kind === 'scuff' ? 5 : 14;
      for (let i = 0; i < n; i++) { const px = 128 + (rnd() - .5) * 110, py = (kind === 'water' ? 70 : 128) + (rnd() - .5) * (kind === 'water' ? 90 : 110), r = 24 + rnd() * 52 * (kind === 'scuff' ? .3 : 1); const g = x.createRadialGradient(px, py, r * .15, px, py, r); g.addColorStop(0, `rgba(${col},${kind === 'scuff' ? .5 : .3})`); g.addColorStop(.75, `rgba(${col},${kind === 'scuff' ? .2 : .12})`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.save(); x.translate(px, py); x.scale(1, kind === 'scuff' ? .18 : kind === 'water' ? 1.5 : 1); x.translate(-px, -py); x.beginPath(); x.arc(px, py, r, 0, 6.3); x.fill(); x.restore(); }
      return toTex(c); };
    let sdr = 11; const rr2 = () => (sdr = (sdr * 16807) % 2147483647) / 2147483647;
    const stainMat = (seed, kind) => new THREE.MeshStandardMaterial({ map: mkStain(seed, kind), roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: true });
    const mats0 = [0, 1, 2, 3].map(i => stainMat(101 + i * 17, ['water', 'mold', 'water', 'mold'][i]));
    const scuffs0 = [0, 1].map(i => stainMat(301 + i * 13, 'scuff'));
    for (const r of W.rooms) {
      const mats = mats0.map(q => q.clone()), scuffs = scuffs0.map(q => q.clone()); r.stainMats = [...mats, ...scuffs]; // 방마다 따로: 닦을수록 옅어진다
      for (let i = 0; i < 4; i++) {
        const wm = mats[Math.floor(rr2() * 4)], w = 1.0 + rr2() * 1.2, h = w * (wm === mats[0] || wm === mats[2] ? 1.3 : 1);
        const north = rr2() < .5, along = r.x0 + .6 + rr2() * (r.x1 - r.x0 - 1.2), alongZ = r.z0 + .6 + rr2() * 3.8;
        const yy = (wm === mats[1] || wm === mats[3]) ? .5 + rr2() * .4 : H - h * .5 - .02;
        // 창·문 구멍 위에는 얼룩을 붙이지 않는다(창밖 풍경을 회색 네모로 가리던 버그)
        const side = north ? 'north' : 'west', c0 = north ? along : alongZ, win = r.winSide === side ? [(north ? r.x0 : r.z0) + r.win[0], (north ? r.x0 : r.z0) + r.win[1]] : null;
        if ((win && c0 + w / 2 > win[0] - .15 && c0 - w / 2 < win[1] + .15) || (r.openings[side] || []).some(o => c0 + w / 2 > o.a0 - .1 && c0 - w / 2 < o.a1 + .1)) continue;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wm);
        if (north) { m.position.set(along, yy, r.z0 + .014); } else { m.position.set(r.x0 + .014, yy, alongZ); m.rotation.y = Math.PI / 2; }
        scene.add(m);
      }
      for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, .8), scuffs[i % 2]); m.rotation.x = -Math.PI / 2; m.rotation.z = rr2() * 3; m.position.set(r.x0 + .8 + rr2() * (r.x1 - r.x0 - 1.6), .006, r.z0 + .8 + rr2() * 3.4); scene.add(m); }
    }
  }

  /* ---------- 먼지 오버레이 (닦기 대상) ---------- */
  function addClean({ id, room, group, w, h, parent = scene, pos, rot = [0, 0, 0], type = 'dust', brush = .13, circle = false, tone, sc = 220, web = null, hidden = false, soft = false }) {
    const cw = Math.max(64, Math.round(w * sc)), ch = Math.max(64, Math.round(h * sc));
    const [c] = web || mkDust(cw, ch, { circle, tone, glass: type === 'glass' });
    if (!web) { const fx = c.getContext('2d'), fw = c.width, fh = c.height, e = Math.min(fw, fh) * .09; fx.globalCompositeOperation = 'destination-in';
      if (soft) { fx.save(); fx.translate(fw / 2, fh / 2); fx.scale(fw / 2, fh / 2); const rg = fx.createRadialGradient(0, 0, 0, 0, 0, 1); rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(.5, 'rgba(0,0,0,.85)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); fx.fillStyle = rg; fx.fillRect(-1, -1, 2, 2); fx.restore(); } else
      if (!(type === 'floor' && !soft)) for (const [x0, y0, x1, y1] of [[0, 0, e, 0], [fw, 0, fw - e, 0], [0, 0, 0, e], [0, fh, 0, fh - e]]) { // 방 바닥 먼지는 벽까지 이어져야 가장자리에 띠가 안 생긴다
        const gr = fx.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)'); fx.fillStyle = gr; fx.fillRect(0, 0, fw, fh); }
      fx.globalCompositeOperation = 'source-over'; }
    const tex = toTex(c);
    // 먼지 덮개는 밑 물체보다 밝아지면 안 된다: 반사·환경광을 끄고 색을 눌러 두어, 전구 가까이서 하얗게 타는 투명 막이 되지 않게 한다
    const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, color: 0x8c8780 });
    mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, vec3(.42));\n#include <opaque_fragment>'); };
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(...pos); mesh.rotation.set(...rot); mesh.receiveShadow = true; mesh.renderOrder = 2; mesh.visible = !hidden; parent.add(mesh);
    const ctx = c.getContext('2d'), GN = 14;
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    const active = [];
    for (let gy = 0; gy < GN; gy++) for (let gx = 0; gx < GN; gx++) {
      let s = 0, n = 0; const cwid = c.width / GN, chei = c.height / GN;
      for (let ty = .25; ty < 1; ty += .5) for (let tx = .25; tx < 1; tx += .5) { s += data[(Math.floor((gy + ty) * chei) * c.width + Math.floor((gx + tx) * cwid)) * 4 + 3]; n++; }
      active.push(s / n / 255 > .06);
    }
    const total = active.filter(Boolean).length;
    const cl = { id, room, group, type, mesh, c, ctx, tex, px: c.width / w, brushPx: brush * c.width / w, brushM: brush, GN, active, prog: new Float32Array(GN * GN), cleared: new Array(GN * GN).fill(false), total, done: 0, frac: 0, finished: false, fade: 0, dirty: false, last: null, hidden };
    W.cleanables.push(cl); W.byId[id] = cl;
    if (room && group) (room.groups[group] ||= []).push(id);
    return cl;
  }
  W.addClean = addClean;

  /* ---------- 창호 ---------- */
  function mkSash(room, sw, y0, y1, i, parentCleanId) {
    const hh = y1 - y0, g = new THREE.Group(); g.position.set(0, 0, 0);
    const paperMat = room.paperMats[0];
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(sw, hh), paperMat); paper.position.set(0, y0 + hh / 2, -.03); paper.receiveShadow = true; g.add(paper);
    const bar = (w, h, d, x, y) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m.dark); o.position.set(x, y, 0); o.castShadow = true; o.receiveShadow = true; g.add(o); };
    bar(.05, hh, .05, -sw / 2 + .025, y0 + hh / 2); bar(.05, hh, .05, sw / 2 - .025, y0 + hh / 2); bar(sw, .05, .05, 0, y0 + .025); bar(sw, .05, .05, 0, y1 - .025);
    const nv = Math.round(sw / .09);
    for (let k = 1; k < nv; k++) bar(.02, hh - .1, .025, -sw / 2 + k * sw / nv, y0 + hh / 2);
    for (const f of [.28, .5, .74]) bar(sw - .04, .03, .03, 0, y0 + hh * f);
    return { g, hh };
  }
  function makeWindow(room, def) {
    const side = def.winSide, runOrigin = (side === 'north' || side === 'south') ? room.x0 : room.z0;
    const a0 = runOrigin + def.win[0], a1 = runOrigin + def.win[1], y0 = def.winY[0], y1 = def.winY[1], n = def.winN;
    const alongX = side === 'north' || side === 'south';
    const wallPos = side === 'north' ? room.z0 : side === 'south' ? room.z1 : side === 'west' ? room.x0 : room.x1;
    const inward = side === 'north' ? 1 : side === 'south' ? -1 : side === 'west' ? 1 : -1;
    const rot = side === 'north' ? 0 : side === 'south' ? Math.PI : side === 'west' ? Math.PI / 2 : -Math.PI / 2;
    const fw = a1 - a0, sw = fw / n;
    room.paperMats = [new THREE.MeshStandardMaterial({ map: TEX.hanji.map, normalMap: TEX.hanji.normal, color: 0xf0e6cf, emissive: 0xb9b3a4, emissiveMap: TEX.hanji.map, emissiveIntensity: .04, roughness: 1 })];
    // 문틀
    if (alongX) {
      const zo = wallPos + inward * .02;
      box(.07, y1 - y0 + .08, .1, m.dark, a0 - .02, y0 - .04, zo); box(.07, y1 - y0 + .08, .1, m.dark, a1 + .02, y0 - .04, zo);
      box(fw + .1, .07, .1, m.dark, (a0 + a1) / 2, y1, zo); box(fw + .1, Math.min(y0,.19), .095, m.mid, (a0 + a1) / 2, Math.max(0,y0 - .19), zo);
    } else {
      const xo = wallPos + inward * .02;
      box(.1, y1 - y0 + .08, .07, m.dark, xo, y0 - .04, a0 - .02); box(.1, y1 - y0 + .08, .07, m.dark, xo, y0 - .04, a1 + .02);
      box(.1, .07, fw + .1, m.dark, xo, y1, (a0 + a1) / 2); box(.095, .19, fw + .1, m.mid, xo, y0 - .19, (a0 + a1) / 2);
    }
    for (let i = 0; i < n; i++) {
      const { g, hh } = mkSash(room, sw, y0, y1, i);
      g.rotation.y = rot;
      const off = .08 + (i % 2) * .045;
      if (alongX) g.position.set(a0 + sw * (i + .5), 0, wallPos + inward * off);
      else g.position.set(wallPos + inward * off, 0, a0 + sw * (i + .5));
      scene.add(g);
      const cl = addClean({ id: `${room.id}_win${i}`, room, group: 'window', w: sw, h: hh, parent: g, pos: [0, y0 + hh / 2, -.012], type: 'paper', brush: .13, tone: '150,125,85', sc: 200 });
      const basePos = g.position.clone();
      // 열면 좌우 대칭(미닫이/분합문)으로 창짝이 양쪽 벽 위로 깔끔하게 밀려 창 구멍이 완전히 열린다
      const half = n / 2;
      const stack = i < half ? -(i + 1) * sw * .92 : (n - i) * sw * .92;
      const slideVec = alongX ? new THREE.Vector3(stack, 0, 0) : new THREE.Vector3(0, 0, stack);
      const s = { group: g, basePos, slideVec, cl, room };
      room.windows.push(s); W.windows.push(s);
    }
  }
  for (const def of ROOM_DEFS) makeWindow(R(def.id), def);

  /* ---------- 장지문 (가로 벽·세로 벽 모두 지원) ---------- */
  const shojiMat = new THREE.MeshStandardMaterial({ map: TEX.hanji.map, normalMap: TEX.hanji.normal, color: 0xcfc2a2, roughness: 1, side: DS });
  function makeShoji(x, z, axis, roomA) {
    const panels = [];
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group();
      if (axis === 'z') g.position.set(x + (i ? .05 : -.05), 0, z + (i ? .45 : -.45));
      else g.position.set(x + (i ? .45 : -.45), 0, z + (i ? .05 : -.05));
      scene.add(g);
      const pw = .9, ph = 2.1;
      const pp = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), shojiMat); pp.position.y = ph / 2; pp.castShadow = true; pp.receiveShadow = true; g.add(pp);
      if (axis === 'z') {
        pp.rotation.y = Math.PI / 2;
        for (const [sy, py] of [[.06, .03], [.06, ph - .03]]) { const o = new THREE.Mesh(new THREE.BoxGeometry(.05, sy, pw), m.dark); o.position.set(0, py, 0); g.add(o); }
        for (const pz of [-pw / 2 + .025, pw / 2 - .025, 0]) { const o = new THREE.Mesh(new THREE.BoxGeometry(.05, ph, .04), m.dark); o.position.set(0, ph / 2, pz); o.castShadow = true; g.add(o); }
        for (const f of [.33, .66]) { const o = new THREE.Mesh(new THREE.BoxGeometry(.04, .035, pw), m.dark); o.position.set(0, ph * f, 0); g.add(o); }
      } else {
        for (const [sy, py] of [[.06, .03], [.06, ph - .03]]) { const o = new THREE.Mesh(new THREE.BoxGeometry(pw, sy, .05), m.dark); o.position.set(0, py, 0); g.add(o); }
        for (const px of [-pw / 2 + .025, pw / 2 - .025, 0]) { const o = new THREE.Mesh(new THREE.BoxGeometry(.04, ph, .05), m.dark); o.position.set(px, ph / 2, 0); o.castShadow = true; g.add(o); }
        for (const f of [.33, .66]) { const o = new THREE.Mesh(new THREE.BoxGeometry(pw, .035, .04), m.dark); o.position.set(0, ph * f, 0); g.add(o); }
      }
      panels.push({ g, axis, base: axis === 'z' ? g.position.z : g.position.x, slide: i ? .9 : -.9 });
    }
    // 문틀: 양옆 문설주, 위 인방, 아래 문지방(목재) — 문짝이 미끄러져 지나가는 자리
    if (axis === 'z') {
      for (const sd of [-1, 1]) box(.17, 2.2, .11, m.dark, x, 0, z + sd * .96, { cast: false });
      box(.17, .17, 2.1, m.dark, x, 2.1, z, { cast: false }); box(.15, .07, 1.9, m.dark, x, 0, z, { cast: false });
    } else {
      for (const sd of [-1, 1]) box(.11, 2.2, .17, m.dark, x + sd * .96, 0, z, { cast: false });
      box(2.1, .17, .17, m.dark, x, 2.1, z, { cast: false }); box(1.9, .07, .15, m.dark, x, 0, z, { cast: false });
    }
    const col = axis === 'z' ? collider(x - .2, x + .2, z - .9, z + .9, 'door') : collider(x - .9, x + .9, z - .2, z + .2, 'door');
    const door = { x, z, axis, roomA, panels, col, open: false, amt: 0, locked: false };   // 처음부터 어느 문이든 열고 닫을 수 있다
    // 문 가운데 설주 — 두 짝이 맞닿는 선. 이게 없으면 정확히 그 선을 겨냥했을 때 클릭이 빗나간다.
    const post = new THREE.Mesh(axis === 'z' ? new THREE.BoxGeometry(.06, 2.1, .07) : new THREE.BoxGeometry(.07, 2.1, .06), m.dark);
    post.position.set(x, 1.05, z); post.castShadow = true; post.userData.ref = { type: 'door', o: door }; scene.add(post); door.post = post;
    W.doors.push(door); roomA.door = door; return door;
  }
  for (const l of DOOR_LINKS) { if (l.axis === 'z') makeShoji(l.pos, l.at, l.axis, R(l.a)); else makeShoji(l.at, l.pos, l.axis, R(l.a)); }
  { const g0 = R('geosil'), prev = g0.door; W.courtDoor = makeShoji(COURT_DOOR.x, COURT_DOOR.z, 'x', g0); W.courtDoor.court = true; W.courtDoor.locked = false; g0.door = prev; }
  // 마당: 방이 아닌 구역. 대문(x=-5.88, z=5)까지 통로가 탁 트여 자유롭게 걸어갈 수 있다.
  W.court = { id: 'madang', name: '마당', x0: -6, x1: 7, z0: 2.5, z1: 7.5, cx: .5, zc: 5, w: 13, d: 5, taskList: [], groups: {}, door: null, prog: 1, progSm: .55, lightAmt: 0, complete: true, memoryTaken: true, visited: false, openTarget: 0, open: 0, isCourt: true };
  for (const [x0, x1, z0, z1] of [[-6.15, -5.92, 2.5, 7.65], [-6.15, -2.35, 7.35, 7.65], [-5.75, -3.55, 5.85, 7.25], [3.75, 5.45, 5.5, 6.5], [-3.15, -3.05, 3.9, 4.0], [-.35, -.25, 3.9, 4.0], [5.8, 6.1, 5.9, 6.5]]) collider(x0, x1, z0, z1, 'court');

  /* ---------- 현관 대문: 마당 서쪽 담에 낸 대문 (클릭하면 저장 후 종료 확인) ---------- */
  { const wood = m.dark, stone = new THREE.MeshStandardMaterial({ color: 0x8b877d, roughness: .95, map: TEX.fstone.map, normalMap: TEX.fstone.normal }), tileM = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: .8, map: TEX.fstone.map }), iron = new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: .5, metalness: .7 });
    const gx = -5.88, gz = 5;
    const gateGroup = new THREE.Group(); scene.add(gateGroup);
    W.exitGate = gateGroup;
    gateGroup.userData.ref = { type: 'exitGate', o: gateGroup };
    for (const sd of [-1, 1]) { box(.24, 2.55, .24, wood, gx, 0, gz + sd * .98, { parent: gateGroup }); for (let i = 0; i < 6; i++) { const st = new THREE.Mesh(new THREE.SphereGeometry(.025, 8, 6), iron); st.position.set(gx + .09, .35 + i * .32, gz + sd * (.2 + (i % 2) * .5)); gateGroup.add(st); } }
    box(.05, 2.1, 1.9, wood, gx - .04, 0, gz, { parent: gateGroup }); // 문짝 뒤 막판: 문 사이 틈으로 바깥 하늘빛이 새지 않게
    box(.26, .22, 2.4, wood, gx, 2.15, gz, { parent: gateGroup }); box(.18, .14, 2.2, wood, gx, 1.95, gz, { parent: gateGroup });
    for (const sd of [-1, 1]) { box(.07, 2.05, .88, wood, gx + .02, 0, gz + sd * .46, { parent: gateGroup }); box(.05, .06, .88, iron, gx + .06, 1.0, gz + sd * .46, { parent: gateGroup }); box(.05, 2.0, .035, wood, gx + .07, .05, gz + sd * .04, { parent: gateGroup }); }
    // 기와 지붕(맞배): 마당 쪽으로 처마가 나온다
    for (const sd of [-1, 1]) { const rf = new THREE.Mesh(new THREE.BoxGeometry(1.1, .09, 1.5), tileM); rf.position.set(gx + .1, 2.5, gz + sd * .62); rf.rotation.x = sd * .28; rf.castShadow = true; gateGroup.add(rf); }
    box(1.1, .1, .2, tileM, gx + .1, 2.72, gz, { parent: gateGroup });
    // 댓돌 두 단
    box(.8, .12, 2.1, stone, gx + .55, 0, gz); box(.5, .12, 1.4, stone, gx + .95, 0, gz);
    W.entrance = { x: COURT_DOOR.x, z: 3.68 };
  }

  /* ---------- 거미줄 ---------- */
  function addWeb(room, id, pos, rotY, flip, spider) {
    const wp = [pos[0] + room.ox, pos[1], pos[2] + room.oz];
    const cl = addClean({ id, room, group: 'webs', w: 1.1, h: 1.1, pos: wp, rot: [0, rotY, 0], type: 'web', brush: .16, web: mkWeb(flip) });
    if (spider) addBug({ kind: 'spider', room, web: cl, pos: new THREE.Vector3(wp[0], wp[1] - .15, wp[2]) });
    return cl;
  }

  /* ---------- 벌레 ---------- */
  const bugMat = M(0x1a1410, { rough: .5 });
  function makeBugMesh(kind) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), kind === 'roach' ? M(0x4a2814, { rough: .3 }) : bugMat);
    const s = { roach: [.045, .016, .02], fly: [.014, .012, .02], spider: [.03, .022, .03], ant: [.016, .01, .01] }[kind]; body.scale.set(...s); body.castShadow = true; g.add(body);
    if (kind !== 'fly' && kind !== 'ant') {
      const legs = new THREE.Group();
      for (let k = 0; k < 6; k++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(.0015, .0015, kind === 'spider' ? .09 : .05, 3), bugMat); l.rotation.z = Math.PI / 2; l.position.set((k % 3 - 1) * .02, 0, (k < 3 ? -1 : 1) * .02); l.rotation.y = (k < 3 ? -1 : 1) * .6; legs.add(l); }
      g.add(legs); g.userData.legs = legs;
    }
    return g;
  }
  function addBug(o) {
    const mesh = makeBugMesh(o.kind); mesh.position.copy(o.pos); scene.add(mesh);
    const b = Object.assign({ mesh, alive: true, hp: 1, state: 'idle', t: Math.random() * 10, vel: new THREE.Vector3(), squash: 0 }, o);
    if (o.kind === 'spider') b.state = 'web';
    b.needsDisposal = o.kind === 'roach' || o.kind === 'spider'; b.minor = o.kind === 'ant';
    W.bugs.push(b); if (o.room) { o.room.bugTotal = (o.room.bugTotal || 0) + 1; }
    return b;
  }
  W.addBug = addBug;
  function addAnts(room, a, b, n) {
    const ax = a[0] + room.ox, az = a[1] + room.oz, bx = b[0] + room.ox, bz = b[1] + room.oz;
    for (let i = 0; i < n; i++) {
      const bug = addBug({ kind: 'ant', room, pos: new THREE.Vector3(ax, .012, az) });
      Object.assign(bug, { a: [ax, az], b: [bx, bz], u: Math.random(), dir: i % 2 ? 1 : -1, off: rr(-.04, .04), state: 'trail' }); room.bugTotal--;
    }
  }
  W.addAnts = addAnts;

  /* ---------- 잡동사니 ---------- */
  const pearlTex = (() => { let t; return () => { if (t) return t; const c = document.createElement('canvas'); c.width = 512; c.height = 320; const x = c.getContext('2d'); x.fillStyle = '#15110d'; x.fillRect(0, 0, 512, 320);
    const chip = (px, py, rx, ry, rot, hue) => { x.save(); x.translate(px, py); x.rotate(rot); const gr = x.createLinearGradient(-rx, -ry, rx, ry); gr.addColorStop(0, `hsla(${hue},45%,86%,.95)`); gr.addColorStop(.5, `hsla(${hue + 50},50%,78%,.95)`); gr.addColorStop(1, `hsla(${hue + 110},40%,84%,.95)`); x.fillStyle = gr; x.beginPath(); x.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); x.fill(); x.restore(); };
    // 모란 한 송이와 잎, 덩굴
    for (let k = 0; k < 3; k++) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + k * .4, r = 14 + k * 20; chip(256 + Math.cos(a) * r, 160 + Math.sin(a) * r * .8, 16 - k * 3, 8 - k, a, 20 + k * 25); }
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { chip(256 + s * (80 + i * 26), 160 + Math.sin(i * .9) * 34 * s, 22, 7, s * (.5 + i * .1), 130); chip(256 + s * (90 + i * 26), 160 + 40 - Math.cos(i) * 12, 9, 5, 0, 190); }
    x.strokeStyle = '#d4af5f'; x.lineWidth = 4; x.strokeRect(10, 10, 492, 300); x.strokeStyle = 'rgba(212,175,95,.55)'; x.lineWidth = 1.5; x.strokeRect(20, 20, 472, 280);
    t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }; })();
  const cardTex = (() => { let t; return () => { if (t) return t; const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#b08d5c'; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(${90 + Math.random() * 40},${60 + Math.random() * 30},30,${.05 + Math.random() * .08})`; x.fillRect(0, Math.random() * 256, 256, 1 + Math.random() * 2); } for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(255,235,200,${Math.random() * .06})`; x.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); } t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }; })();
  const labelTex = (() => { let t; return () => { if (t) return t; const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#d9cfb4'; x.fillRect(0, 0, 128, 64); x.fillStyle = '#7a3a2a'; x.fillRect(0, 8, 128, 4); x.fillRect(0, 52, 128, 4); x.fillStyle = '#3a3126'; x.font = 'bold 22px serif'; x.textAlign = 'center'; x.fillText('간 장', 64, 40); t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }; })();
  const latheG = (pts, seg = 28) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  function addJunk(room, kind, x, z, ry = 0, prop = false) {
    const g = new THREE.Group(); g.position.set(x + room.ox, 0, z + room.oz); g.rotation.y = ry; scene.add(g);
    const add = (geo, mat, px = 0, py = 0, pz = 0, rx = 0, ryy = 0, rz = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.rotation.set(rx, ryy, rz); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
    if (kind === 'news') {
      // 접어 포갠 신문 더미 + 삼끈 (조명 아래 하얗게 타지 않도록 누런 옛 신문지 톤)
      for (let i = 0; i < 7; i++) add(new THREE.BoxGeometry(.34 - i * .004, .014, .24), M(0xb4aa94, { map: newsTex(), rough: 1 }), (Math.random() - .5) * .018, .008 + i * .0145, (Math.random() - .5) * .018, 0, (Math.random() - .5) * .07, 0);
      const tw = M(0x7a5c32, { rough: 1 }); add(new THREE.BoxGeometry(.012, .112, .252), tw, -.07, .056, 0); add(new THREE.BoxGeometry(.012, .112, .252), tw, .07, .056, 0);
      add(new THREE.BoxGeometry(.36, .004, .012), tw, 0, .108, 0);
    } else if (kind === 'bottle') {
      const glass = new THREE.MeshPhysicalMaterial({ color: 0x2c6a48, roughness: .06, metalness: 0, transparent: true, opacity: .8, clearcoat: 1, clearcoatRoughness: .05, envMapIntensity: 1.6, side: THREE.DoubleSide });
      add(latheG([[0, 0], [.04, 0], [.046, .012], [.047, .14], [.04, .17], [.022, .2], [.018, .26], [.02, .275], [.018, .28], [0, .28]], 24), glass);
      add(new THREE.CylinderGeometry(.0475, .0475, .075, 24, 1, true), M(0xc8bfa6, { map: labelTex(), rough: .9 }), 0, .09, 0);
      add(new THREE.CylinderGeometry(.021, .021, .012, 14), M(0x8a2a1e, { rough: .5, metal: .3 }), 0, .281, 0);
    } else if (kind === 'box') {
      const cm = M(0xb8a68a, { map: cardTex(), rough: 1 });
      add(new THREE.BoxGeometry(.42, .24, .32), cm, 0, .12, 0);
      // 덜 닫힌 뚜껑 날개
      add(new THREE.BoxGeometry(.2, .01, .32), cm, -.115, .252, 0, 0, 0, .34); add(new THREE.BoxGeometry(.2, .01, .32), cm, .115, .252, 0, 0, 0, -.2);
      add(new THREE.BoxGeometry(.06, .003, .322), M(0xa89872, { rough: .6 }), 0, .243, 0).scale.set(1, 1, 1);
      add(new THREE.BoxGeometry(.1, .035, .005), M(0x2a2018, { rough: 1 }), 0, .17, .162);
    } else if (kind === 'shoe') {
      // 전통 고무신 한 켤레 (조명 아래 하얗게 타지 않는 자연스러운 빛바랜 고무 톤)
      const rub = new THREE.MeshStandardMaterial({ color: 0xa69f8f, normalMap: TEX.wall.normal, normalScale: new THREE.Vector2(.15, .15), roughness: .78 });
      const sole = new THREE.MeshStandardMaterial({ color: 0x3b352d, roughness: .88 });
      const inside = new THREE.MeshStandardMaterial({ color: 0x26211c, roughness: .95 });
      for (const s of [-1, 1]) {
        const sh = new THREE.Group(); sh.position.set(s * .082, 0, 0); sh.rotation.y = s * .07; g.add(sh);
        const a = (geo, mat, px, py, pz, sx, sy, sz, rx = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.scale.set(sx, sy, sz); o.rotation.x = rx; o.castShadow = true; o.receiveShadow = true; sh.add(o); return o; };
        a(new THREE.CylinderGeometry(1, .95, 1, 20), sole, 0, .009, 0, .048, .016, .122);
        a(new THREE.SphereGeometry(1, 22, 12, 0, Math.PI * 2, 0, Math.PI * .52), rub, 0, .014, .005, .048, .052, .125);
        a(new THREE.SphereGeometry(1, 16, 10), inside, 0, .052, -.022, .034, .018, .068); // 발 들어가는 어두운 안쪽
      }
    } else if (kind === 'gamasot') {
      // 무쇠 가마솥과 나무 뚜껑
      const iron = new THREE.MeshStandardMaterial({ color: 0x1b1a19, roughness: .45, metalness: .75 });
      add(latheG([[0, .03], [.12, .0], [.22, .05], [.3, .17], [.33, .3], [.35, .34], [.37, .345], [.37, .335], [.34, .325], [.31, .3], [.28, .17], [.2, .08], [0, .05]], 36), iron);
      add(new THREE.CylinderGeometry(.33, .33, .035, 32), M(0x8a6a44, { rough: .8 }), 0, .345, 0); add(new THREE.CylinderGeometry(.035, .035, .05, 12), M(0x3a2a1c, { rough: .7 }), 0, .385, 0);
    } else if (kind === 'firewood') {
      // 실사 참나무 껍질 질감의 장작 더미 (크기와 각도를 자연스럽게 변주)
      const barkT = fileTex('./tex/firewood_bark.jpg'); barkT.wrapS = barkT.wrapT = THREE.RepeatWrapping; barkT.repeat.set(1.4, 1);
      const wd = new THREE.MeshStandardMaterial({ map: barkT, normalMap: TEX.wood.normal, normalScale: new THREE.Vector2(1.1, 1.1), color: 0xbba894, roughness: .95 });
      const ed = new THREE.MeshStandardMaterial({ map: TEX.wood.map, color: 0x9c7c56, roughness: .88 });
      const logs = [
        [-.16, .055, -.02, .058, .54, .06], [0, .06, .02, .062, .58, -.05], [.16, .055, -.01, .054, .52, .08],
        [-.09, .155, .01, .052, .55, -.07], [.08, .16, -.02, .056, .51, .09],
        [-.01, .245, .0, .048, .53, -.04],
      ];
      for (const [lx, ly, lz, r, len, ry] of logs) {
        const lg = add(new THREE.CylinderGeometry(r * .92, r * 1.06, len, 11), [wd, ed, ed], lx, ly, lz, 0, 0, Math.PI / 2);
        lg.rotation.y = ry;
      }
    } else if (kind === 'gourd') {
      // 바가지 (자연스러운 표주박 질감)
      const gm = new THREE.MeshStandardMaterial({ map: TEX.wood.map, normalMap: TEX.wall.normal, normalScale: new THREE.Vector2(.3, .3), color: 0xcab486, roughness: .68 });
      add(new THREE.SphereGeometry(.13, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), gm, 0, 0, 0);
    } else if (kind === 'basket') {
      // 소쿠리 (대나무 엮음 질감)
      const wv = new THREE.MeshStandardMaterial({ map: TEX.wood.map, normalMap: TEX.wall.normal, normalScale: new THREE.Vector2(.5, .5), color: 0x967649, roughness: .92 });
      add(latheG([[0, 0], [.14, 0], [.2, .04], [.26, .14], [.265, .16], [.25, .16], [.19, .06], [0, .03]], 24), wv);
      add(new THREE.TorusGeometry(.26, .012, 6, 28), wv, 0, .16, 0, Math.PI / 2, 0, 0);
    } else if (kind === 'cup') {
      // 청자 찻잔
      add(latheG([[0, .004], [.02, .004], [.024, 0], [.03, 0], [.032, .008], [.043, .045], [.04, .052], [.035, .048], [.027, .014], [0, .012]], 24), M(0xa9c3b2, { rough: .18 }));
    } else if (kind === 'teapot') {
      // 백자 찻주전자
      const tp = M(0xc4c3b8, { rough: .32 });
      add(latheG([[0, 0], [.05, 0], [.08, .03], [.085, .065], [.06, .1], [.03, .108], [0, .108]], 28), tp);
      add(new THREE.CylinderGeometry(.028, .035, .014, 20), tp, 0, .115, 0); add(new THREE.SphereGeometry(.011, 10, 8), tp, 0, .128, 0);
      add(new THREE.CylinderGeometry(.01, .018, .075, 10), tp, .1, .07, 0, 0, 0, -.9);
      add(new THREE.TorusGeometry(.042, .008, 8, 18, Math.PI * 1.15), tp, -.095, .066, 0, 0, 0, Math.PI * .42);
    } else {
      // 사발 (백자)
      const por = M(0xc6c5ba, { rough: .32 });
      add(latheG([[0, .006], [.03, .006], [.034, 0], [.05, 0], [.052, .012], [.085, .045], [.095, .085], [.092, .088], [.082, .05], [.05, .022], [0, .022]], 28), por);
      add(new THREE.TorusGeometry(.094, .0035, 6, 28), M(0x4a6a88, { rough: .3 }), 0, .086, 0, Math.PI / 2, 0, 0);
    }
    if (prop) { const p = { kind, mesh: g, room }; g.userData.ref = { type: 'prop', o: p }; W.props.push(p); return p; }
    const j = { id: `${room.id}_j${W.junk.length}`, kind, room, mesh: g, taken: false, t: 0 };
    W.junk.push(j); room.junkTotal++; return j;
  }

  /* ---------- 기억 조각 ---------- */
  function addMemory(room, x, y, z, icon, place) {
    const g = new THREE.Group(); g.position.set(x + room.ox, y, z + room.oz);
    const paper = new THREE.Mesh(new THREE.BoxGeometry(.2, .014, .14), new THREE.MeshStandardMaterial({ color: 0xf6ecd4, emissive: 0xffc870, emissiveIntensity: .18 }));
    paper.rotation.set(.2, .5, 0); g.add(paper);
    const l = { intensity: 0 }; // 기억 조각의 조명은 쓰지 않는다(항상 0). 실제 조명으로 두면 모든 재질 셰이더가 일곱 개 빛을 헛돌며 계산해 느려진다
    // 위로 뻗는 빛기둥 — 멀리서도 어느 벽인지 보이게
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(.045, .15, 1.7, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: .085, blending: THREE.AdditiveBlending, depthWrite: false, side: DS, toneMapped: false }));
    beam.position.y = .85; beam.visible = false; // 빛기둥·조명은 쓰지 않는다 (종이만 은은하게)
    const hitArea = new THREE.Mesh(new THREE.SphereGeometry(.24, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); g.add(hitArea);
    g.visible = false; scene.add(g);
    const mem = { room, mesh: g, light: l, beam, icon, place: place || '', taken: false, revealed: false }; room.memory = mem; W.memories.push(mem); return mem;
  }

  /* ---------- 가구 ---------- */
  const B = (g, w, h, d, mat, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); o.position.set(x, y + h / 2, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
  const lathe = (pts, mat, scaleXZ = 1, scaleY = 1) => { const o = new THREE.Mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0] * scaleXZ, p[1] * scaleY)), 28), mat); o.castShadow = true; o.receiveShadow = true; return o; };
  const jarPts = [[0, 0], [.1, 0], [.13, .02], [.21, .13], [.26, .28], [.245, .42], [.19, .54], [.15, .6], [.16, .63], [.15, .65], [0, .65]];
  const cyl = (g, rt, rb, h, mat, x, y, z) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 16), mat); o.position.set(x, y + h / 2, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
  const fabric = M(0x6b5646, { rough: .95 });
  const PROC = {
    jagae(g, w, h, d) {
      B(g, w, h - .1, d, m.dark, 0, .05, 0); B(g, w + .06, .08, d + .06, m.mid, 0, h - .08, 0); B(g, w - .04, .06, d - .04, m.mid, 0, 0, 0);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(w - .1, h - .22), new THREE.MeshStandardMaterial({ map: jagaeTex(), roughness: .35, metalness: .15 })); f.position.set(0, h / 2, d / 2 + .002); f.receiveShadow = true; g.add(f);
    },
    gyeongdae(g, w, h, d) {
      B(g, w, .62, d, m.mid, 0, 0, 0); B(g, w + .04, .04, d + .04, m.dark, 0, .62, 0);
      B(g, w * .82, h - .66, .06, m.dark, 0, .66, -d / 2 + .07);
      const mir = new THREE.Mesh(new THREE.PlaneGeometry(w * .66, h - .78), new THREE.MeshStandardMaterial({ map: mirrorTex(), roughness: .12, metalness: .2, emissive: 0x203530, emissiveIntensity: .15 })); mir.position.set(0, .66 + (h - .66) / 2, -d / 2 + .105); g.add(mir);
      B(g, w * .6, .1, .02, m.brass, 0, .4, d / 2 + .005);
    },
    soban(g, w, h) {
      cyl(g, w / 2, w / 2, .04, m.mid, 0, h - .04, 0);
      for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + .4; cyl(g, .025, .02, h - .04, m.dark, Math.cos(a) * w * .33, 0, Math.sin(a) * w * .33); }
      cyl(g, .045, .03, .05, m.porcelain, .12, h, .06); cyl(g, .045, .03, .05, m.porcelain, -.1, h, -.12);
      const k = lathe([[0, 0], [.07, 0], [.1, .05], [.1, .1], [.06, .14], [.03, .16], [0, .16]], M(0x6b4a2c, { rough: .5, metal: .3 })); k.position.set(0, h, 0); g.add(k);
    },
    wallshelf(g, w, h, d) {
      for (const y of [0, h - .04]) B(g, w, .035, d, m.mid, 0, y, 0);
      for (const sx of [-1, 1]) B(g, .04, h, d * .7, m.dark, sx * (w / 2 - .03), 0, -d * .1);
    },
    moon_jar(g, w, h) { const j = lathe(jarPts, M(0xf0ead8, { rough: .28 }), w / .52, h / .65); g.add(j); },
    onggi(g, w, h) { const j = lathe(jarPts, M(0x7a4a2a, { rough: .75 }), w / .52, h / .65); g.add(j); },
    bandaji(g, w, h, d) {
      const wood = M(0x5a3220, { rough: .62 });
      const ft = new THREE.TextureLoader().load('../assets/props/bandaji_front.jpg'); ft.colorSpace = THREE.SRGBColorSpace; ft.anisotropy = 8;
      B(g, w, h, d, wood, 0, 0, 0);
      B(g, w * .86, h * .66, .02, [wood, wood, wood, wood, new THREE.MeshStandardMaterial({ map: ft, roughness: .55, metalness: .15 }), wood], 0, h * .16, d / 2 + .008);
      B(g, .02, .02, .02, m.brass, 0, h * .46, d / 2 + .022); B(g, w + .04, .03, d + .04, m.dark, 0, h, 0); },
    bedding(g, w, h, d) { for (let i = 0; i < 3; i++) B(g, w, h / 3 - .01, d, new THREE.MeshStandardMaterial({ map: quiltTex(['#a3324b', '#2f5f7a', '#b88a3a'][i]), roughness: .85 }), (i - 1) * .02, i * h / 3, 0); },
    lamp(g, w, h) { cyl(g, w / 2, w / 2.4, .03, m.brass, 0, 0, 0); cyl(g, .012, .012, h * .7, m.brass, 0, .03, 0); cyl(g, w / 2.2, w / 3, h * .2, m.brass, 0, h * .75, 0); },
    sofa(g, w, h, d) { B(g, w, .4, d, fabric, 0, .06, 0); B(g, w, h - .4, .22, fabric, 0, .4, -d / 2 + .11); for (const s of [-1, 1]) B(g, .2, .22, d, fabric, s * (w / 2 - .1), .46, 0); for (const s of [-1, 1]) B(g, .05, .06, .05, m.dark, s * (w / 2 - .1), 0, 0); },
    crt_tv(g, w, h, d) { B(g, w, .5, d, m.mid, 0, 0, 0); B(g, w * .86, h - .5, d * .88, M(0x2a2622, { rough: .5 }), 0, .5, 0); const s = new THREE.Mesh(new THREE.PlaneGeometry(w * .62, (h - .5) * .72), M(0x1a2220, { rough: .1 })); s.position.set(-.04, .5 + (h - .5) / 2, d * .44 + .003); g.add(s); },
    wall_clock(g, w, h, d) { const f = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, d, 24), m.dark); f.rotation.x = Math.PI / 2; f.position.set(0, h - w / 2, 0); f.castShadow = true; g.add(f); const face = new THREE.Mesh(new THREE.CircleGeometry(w / 2 - .03, 24), M(0xe6dcc0)); face.position.set(0, h - w / 2, d / 2 + .002); g.add(face); B(g, w * .5, h - w - .02, d * .8, m.dark, 0, 0, 0); B(g, .02, w * .36, .01, m.black, 0, h - w / 2, d / 2 + .006); const p = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, .01, 14), m.brass); p.rotation.x = Math.PI / 2; p.position.set(0, .12, d / 2); g.add(p); },
    fan(g, w, h) { cyl(g, w * .4, w * .45, .04, m.black, 0, 0, 0); cyl(g, .02, .02, h * .62, m.black, 0, .04, 0); const hd = new THREE.Mesh(new THREE.CylinderGeometry(w * .36, w * .36, .12, 20), M(0x6a7a6a, { rough: .4, metal: .3 })); hd.rotation.x = Math.PI / 2; hd.position.set(0, h * .78, 0); hd.castShadow = true; g.add(hd); const ring = new THREE.Mesh(new THREE.TorusGeometry(w * .36, .008, 6, 24), m.black); ring.position.set(0, h * .78, .07); g.add(ring); },
    sewing(g, w, h, d) { B(g, w, .04, d, m.dark, 0, h - .2, 0); for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(g, .04, h - .2, .04, m.black, sx * (w / 2 - .05), 0, sz * (d / 2 - .05)); sewingMachine(g, h - .16); },
    desk(g, w, h, d) { B(g, w, .05, d, m.mid, 0, h - .05, 0); for (const s of [-1, 1]) B(g, .05, h - .05, d - .06, m.dark, s * (w / 2 - .03), 0, 0); B(g, w * .4, .22, d - .1, m.dark, w * .2, h - .3, 0); B(g, w, h - .1, .02, m.dark, 0, 0, -d / 2 + .02); },
    chair(g, w, h, d) { B(g, w, .04, d, m.mid, 0, h * .5, 0); B(g, w, h * .5, .04, m.dark, 0, h * .5, -d / 2 + .02); for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(g, .03, h * .5, .03, m.dark, sx * (w / 2 - .03), 0, sz * (d / 2 - .03)); },
    bookshelf(g, w, h, d) {
      for (const s of [-1, 1]) B(g, .04, h, d, m.dark, s * (w / 2 - .02), 0, 0); B(g, w, h, .02, m.dark, 0, 0, -d / 2 + .01);
      for (let i = 0; i < 5; i++) { B(g, w, .03, d, m.dark, 0, i * (h - .03) / 4, 0); let x = -w / 2 + .06; while (x < w / 2 - .1 && i < 4) { const bw = rr(.025, .06), bh = rr(.18, .3); B(g, bw, bh, d * .7, M([0x5a2a2a, 0x2a3a4a, 0x4a4a2a, 0x3a2a3a, 0x6a5a3a][Math.floor(rr(0, 5))], { rough: .9 }), x + bw / 2, i * (h - .03) / 4 + .03, 0); x += bw + .004; } }
    },
    organ(g, w, h, d) { B(g, w, h * .55, d, m.dark, 0, 0, 0); B(g, w, .05, d * .6, M(0xe9e2d2, { rough: .5 }), 0, h * .55, d * .2); B(g, w, h * .4, .1, m.dark, 0, h * .6, -d / 2 + .06); for (const s of [-1, 1]) B(g, .05, h * .4, d * .6, m.dark, s * (w / 2 - .03), h * .55, 0); },
    low_table(g, w, h, d) { B(g, w, .06, d, m.mid, 0, h - .06, 0); for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(g, .06, h - .06, .06, m.dark, sx * (w / 2 - .08), 0, sz * (d / 2 - .08)); },
    hearth(g, w, h, d) {
      // 전통 한국 한옥 부뚜막(참고 실사 기준): 바닥과 통일된 회백·황토 회반죽 단 + 매립 무쇠 가마솥 3구 + 네모 아궁이와 장작
      const plasterM = new THREE.MeshStandardMaterial({ map: TEX.kplaster.map, normalMap: TEX.wall.normal, normalScale: new THREE.Vector2(.85, .85), color: 0xc8c0b0, roughness: .96 });
      const plasterTop = new THREE.MeshStandardMaterial({ map: TEX.kplaster.map, normalMap: TEX.wall.normal, normalScale: new THREE.Vector2(.55, .55), color: 0xd4ccbc, roughness: .92 });
      const blk = new THREE.MeshStandardMaterial({ color: 0x0b0a09, roughness: 1 });
      const castIron = new THREE.MeshStandardMaterial({ color: 0x242527, normalMap: TEX.fstone.normal, normalScale: new THREE.Vector2(.35, .35), roughness: .52, metalness: .68, side: DS });
      const barkT = fileTex('./tex/firewood_bark.jpg');
      const logBark = new THREE.MeshStandardMaterial({ map: barkT, color: 0x8e7256, roughness: .95 });
      const logEnd = new THREE.MeshStandardMaterial({ map: TEX.wood.map, color: 0xb09068, roughness: .88 });
      // 부드러운 그을음 그라데이션
      const [sc, sx2] = mkCanvas(128, 128);
      const sg = sx2.createRadialGradient(64, 100, 6, 64, 78, 56);
      sg.addColorStop(0, 'rgba(18,15,12,.58)'); sg.addColorStop(.55, 'rgba(28,23,18,.24)'); sg.addColorStop(1, 'rgba(28,23,18,0)');
      sx2.fillStyle = sg; sx2.fillRect(0, 0, 128, 128);
      const sootMat = new THREE.MeshBasicMaterial({ map: toTex(sc), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });

      // 단단한 회반죽 일체형 부뚜막 본체 (바닥과 자연스럽게 이어짐)
      B(g, w, h - .06, d, plasterM, 0, 0, 0);
      B(g, w + .03, .06, d + .03, plasterTop, 0, h - .06, 0);
      // 왼쪽 낮은 회반죽 옆 턱 (물솥/도마 놓는 전통 부엌 구조)
      B(g, .36, .18, d + .06, plasterM, -w / 2 - .16, 0, .02);
      // 3개의 네모 아궁이 입구 + 깊은 잔불 + 그 안에 꽂힌 참나무 장작 2토막씩
      const emberTex = fileTex('./tex/agungi_ember.jpg');
      const emberM = new THREE.MeshStandardMaterial({ map: emberTex, emissive: 0xff5a18, emissiveMap: emberTex, emissiveIntensity: .55, roughness: 1 });
      W.fx.push(t => { emberM.emissiveIntensity = .48 + .15 * Math.sin(t * 2.1); });
      for (const x of [-w * .31, 0, w * .31]) {
        B(g, .34, .28, .08, blk, x, .0, d / 2 - .03);
        const eb = new THREE.Mesh(new THREE.PlaneGeometry(.30, .18), emberM);
        eb.position.set(x, .11, d / 2 + .011); g.add(eb);
        const soot = new THREE.Mesh(new THREE.PlaneGeometry(.58, .38), sootMat);
        soot.position.set(x, .36, d / 2 + .004); g.add(soot);
        for (const [lx, rotY] of [[-.07, .08], [.06, -.1]]) {
          const lg = new THREE.Mesh(new THREE.CylinderGeometry(.034, .04, .38, 9), [logBark, logEnd, logEnd]);
          lg.rotation.set(Math.PI / 2, 0, rotY);
          lg.position.set(x + lx, .052, d / 2 - .03);
          lg.castShadow = true; lg.receiveShadow = true; g.add(lg);
        }
      }
      // 매립 무쇠 가마솥 3구 (소·중·대, 부뚜막 상판에 낮게 안착된 뚜껑)
      const lgG = (pts, seg = 32) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
      const pot = (x, r) => {
        const p = new THREE.Group(); p.position.set(x, h, .02); g.add(p);
        const rim = new THREE.Mesh(lgG([[r * .9, 0], [r * 1.15, .02], [r * 1.18, .055], [r * .98, .07], [r * .92, .05]]), castIron);
        rim.castShadow = true; rim.receiveShadow = true; p.add(rim);
        const lid = new THREE.Mesh(lgG([[0, r * .52], [r * .2, r * .50], [r * .55, r * .40], [r * .92, r * .22], [r * 1.0, .06], [0, .06]]), castIron);
        lid.castShadow = true; lid.receiveShadow = true; p.add(lid);
        const knob = new THREE.Mesh(new THREE.CylinderGeometry(.024, .034, .045, 12), castIron);
        knob.position.y = r * .53; p.add(knob);
      };
      pot(-w * .31, .25); pot(0, .33); pot(w * .31, .36);
      // 부뚜막 상판 위 나무 도마 & 무쇠 국자 & 옆에 세운 부지깽이
      B(g, .34, .026, .22, m.mid, -w * .45 + .04, h, .24);
      const poker = new THREE.Mesh(new THREE.CylinderGeometry(.009, .011, .76, 6), castIron);
      poker.position.set(w / 2 + .06, .35, d / 2 - .08); poker.rotation.set(.18, 0, -.12); g.add(poker);
    },
    crates(g, w, h, d) {
      const cols = [0x8a6a44, 0x7a5c3a, 0x9a7a52]; let y = 0;
      for (let i = 0; i < 3; i++) { const bw = w * (i % 2 ? .58 : .72), bh = .26; B(g, bw, bh, d * .8, M(cols[i], { rough: 1 }), (i % 2 ? -.1 : .08) * w, y, 0); y += bh; }
    },
    sack(g, w, h, d) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 12), M(0xbfae86, { rough: 1 })); s.scale.set(w * .42, h * .5, d * .42); s.position.y = h * .5; s.castShadow = true; g.add(s);
      const t = new THREE.Mesh(new THREE.CylinderGeometry(.05, .07, .12, 10), M(0xa89870, { rough: 1 })); t.position.y = h * .95; g.add(t);
    },
  };

  function addFurniture(room, s) {
    const wx = s.x + room.ox, wz = s.z + room.oz;
    const g = new THREE.Group(); g.position.set(wx, s.y || 0, wz); g.rotation.y = s.ry || 0; scene.add(g);
    const [w, h, d] = s.size; PROC[s.kind](g, w, h, d);
    const swap = Math.abs(Math.sin(s.ry || 0)) > .5; const hw = (swap ? d : w) / 2, hd = (swap ? w : d) / 2;
    const f = { id: s.id, name: s.name, room, group: g, size: s.size, kind: s.kind, movable: !!s.movable, moved: false, home: { x: wx, z: wz }, wall: !!s.wall, hw, hd, col: null, under: null, glb: s.glb || s.kind };
    if (!s.wall) f.col = collider(wx - hw, wx + hw, wz - hd, wz + hd, f);
    if (!s.wall && !s.y) { const ao = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + .5, hd * 2 + .5), aoMat(blobTex())); ao.rotation.x = -Math.PI / 2; ao.position.set(wx, .011, wz); ao.renderOrder = 2; scene.add(ao); f.ao = ao; }
    if (s.movable) f.under = addClean({ id: `${s.id}_under`, room, group: 'floor', w: hw * 2 + .4, h: hd * 2 + .4, pos: [wx, .007, wz], rot: [-Math.PI / 2, 0, 0], type: 'floor', brush: .16, tone: '95,82,64', sc: 150, hidden: true, soft: true });
    const top = y => ({ w: w * .98, h: d * .98, pos: [0, y + .006, 0], rot: [-Math.PI / 2, 0, 0] });
    for (const o of s.overlays || []) {
      let P;
      if (o.kind === 'front') P = { w: w * .96, h: (o.h ?? h) * .94, pos: [0, (o.h ?? h) / 2, d / 2 + .006], rot: [0, 0, 0] };
      else if (o.kind === 'top') P = top(o.y ?? h);
      else P = { w: o.w, h: o.h, pos: o.pos, rot: o.rot || [0, 0, 0] };
      if (o.kind === 'top' && s.kind === 'bedding') { P = { w: w * .74, h: d * .74, pos: [0, h - .035, 0], rot: [-Math.PI / 2, 0, 0] }; } // 이불은 윗면이 울퉁불퉁해 평평한 판이 뜨면 투명 막처럼 보인다. 안쪽으로 줄이고 살짝 눌러 둔다
      addClean({ id: o.id, room, group: o.group, parent: g, type: o.type || 'wood', brush: o.brush || .11, circle: !!o.circle, tone: o.tone, sc: o.sc || 200, ...P });
    }
    W.furniture.push(f); return f;
  }

  /* ================= 방 구성 ================= */
  const A = R('anbang'), G = R('geosil'), SB = R('sarang'), BK = R('bueok'), GW = R('gwang'), DR = R('darak'), K = R('geonneon');
  const PI = Math.PI;
  const addFlies = (room, n) => { for (let i = 0; i < n; i++) addBug({ kind: 'fly', room, pos: new THREE.Vector3(rr(room.origX0 + .5, room.origX0 + room.w - .5) + room.ox, rr(.8, 2), rr(Z0 + .5, Z1 - .5) + room.oz) }); };
  // --- 안방
  addFurniture(A, { id: 'wardrobe', name: '자개장', kind: 'jagae', size: [1.3, 1.75, .55], x: -5.68, z: -.7, ry: PI / 2, movable: true, glb: 'jagae_wardrobe', overlays: [{ kind: 'front', id: 'wardrobe', group: 'wardrobe', type: 'wood', brush: .14 }] });
  addFurniture(A, { id: 'vanity', name: '경대', kind: 'gyeongdae', size: [.65, .66, .32], x: -1.1, z: -2.25, ry: 0, movable: true, glb: 'gyeongdae', overlays: [
    { kind: 'custom', id: 'mirror', group: 'mirror', type: 'glass', w: .3, h: .28, pos: [0, .5, -.06], tone: '120,125,115', brush: .07, sc: 260 },
    { kind: 'top', id: 'vanityTop', group: 'mirror', type: 'wood', y: .34, brush: .09 }] });
  addFurniture(A, { id: 'soban', name: '소반', kind: 'soban', size: [.71, .46, .71], x: -2.6, z: .7, movable: true, glb: 'soban', overlays: [{ kind: 'top', id: 'sobanTop', group: 'soban', type: 'wood', circle: true, y: .31, brush: .09 }] });
  addFurniture(A, { id: 'bandaji', name: '반닫이', kind: 'bandaji', size: [.95, .6, .5], x: -4.6, z: 2.2, ry: PI, movable: true, glb: 'bandaji', overlays: [{ kind: 'top', id: 'bandajiTop', group: 'soban', type: 'wood', brush: .1 }] });
  addFurniture(A, { id: 'bedding', name: '이불', kind: 'bedding', size: [.68, .57, .6], x: -2.2, z: 2.1, ry: PI, movable: true, glb: 'bedding_stack', overlays: [{ kind: 'top', id: 'beddingTop', group: 'soban', type: 'cloth', brush: .12 }] });
  addFurniture(A, { id: 'jar', name: '달항아리', kind: 'moon_jar', size: [.5, .5, .5], x: -1.0, z: 2.0, movable: true, glb: 'moon_jar' });
  addFurniture(A, { id: 'lamp', name: '호롱', kind: 'lamp', size: [.16, .38, .16], x: -4.8, y: .6, z: 2.2, wall: true, glb: 'oil_lamp' });
  addClean({ id: 'photo', room: A, group: 'photo', w: .72, h: .54, pos: [-3.3, 1.5, 2.447], rot: [0, PI, 0], type: 'glass', brush: .07, tone: '120,125,115', sc: 260 });
  { // 액자: 뒤판 → 사진 → 유리 → (먼지) 순으로 앞쪽으로 겹치고, 테두리는 네 조각이라 사진이 가려지지 않는다
    const back = box(.84, .66, .01, m.dark, -3.3, 1.17, 2.495, { cast: false });
    for (const [bw, bh, bx, by] of [[.84, .06, -3.3, 1.17], [.84, .06, -3.3, 1.77], [.06, .54, -3.69, 1.23], [.06, .54, -2.91, 1.23]]) box(bw, bh, .06, m.dark, bx, by, 2.47, { cast: false });
    const ph = new THREE.Mesh(new THREE.PlaneGeometry(.72, .54), new THREE.MeshBasicMaterial({ map: fileTex('../assets/memory/varco-family.png'), toneMapped:false, color:0xe2d7c4 })); ph.position.set(-3.3, 1.5, 2.48); ph.rotation.y = PI; scene.add(ph);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(.72, .54), new THREE.MeshBasicMaterial({ color: 0xb6c9dd, transparent:true, opacity:.035, depthWrite:false })); gl.position.set(-3.3, 1.5, 2.457); gl.rotation.y = PI; gl.renderOrder = 1; scene.add(gl); }  addWeb(A, 'a_web1', [-5.45, 2.05, Z0 + .01], 0, false, true); addWeb(A, 'a_web2', [-.55, 2.05, Z0 + .01], 0, true, false);
  addWeb(A, 'a_web3', [-5.99, 2.05, -1.95], PI / 2, true, false); addWeb(A, 'a_web4', [-.55, 2.05, Z1 - .01], PI, false, true);
  addClean({ id: 'a_floor', room: A, group: 'floor', w: A.w, h: A.d, pos: [A.cx, .004, A.zc], rot: [-PI / 2, 0, 0], type: 'floor', brush: .2, sc: 120 });
  [['news', -1.3, 1.3], ['bottle', -4.4, -1.3], ['box', -5.2, 1.6], ['bowl', -3.6, -1.9]].forEach(([k, x, z]) => addJunk(A, k, x, z, rr(0, 3)));
  addFlies(A, 3);
  addAnts(A, [-4.2, 1.1], [-5.7, 2.35], 9);
  addMemory(A, -1.1, .42, -2.12, '📜', '경대 서랍 위');

  // --- 거실(대청마루)
  addFurniture(G, { id: 'sofa', name: '소파', kind: 'sofa', size: [1.45, .8, .97], x: 1.95, z: 1.98, ry: PI, movable: true, glb: 'old_sofa', overlays: [{ kind: 'top', id: 'sofaTop', group: 'sofa', type: 'cloth', y: .42, brush: .14 }] });
  addFurniture(G, { id: 'tv', name: '브라운관 TV', kind: 'crt_tv', size: [.62, .5, .49], x: 5.6, z: 2.1, ry: PI, movable: true, glb: 'crt_tv', overlays: [{ kind: 'custom', id: 'tvScreen', group: 'tv', type: 'glass', w: .33, h: .26, pos: [-.1, .27, .25], tone: '120,125,115', brush: .08, sc: 260 }] });
  addFurniture(G, { id: 'sewing', name: '재봉틀', kind: 'sewing', size: [.9, .9, .5], x: 1.0, z: -2.2, ry: 0, movable: true, glb: 'sewing_machine', overlays: [{ kind: 'top', id: 'sewingTop', group: 'sewing', type: 'wood', y: .74, brush: .09 }] });
  addFurniture(G, { id: 'onggi', name: '장독', kind: 'onggi', size: [.58, .62, .57], x: 6.5, z: -2.1, movable: true, glb: 'onggi_jar' });
  addFurniture(G, { id: 'clock', name: '벽시계', kind: 'wall_clock', size: [.41, .85, .26], x: 1.2, y: 1.1, z: 2.36, ry: PI, wall: true, glb: 'wall_clock', overlays: [{ kind: 'custom', id: 'clockGlass', group: 'tv', type: 'glass', w: .27, h: .27, pos: [0, .58, .14], tone: '120,125,115', brush: .06, sc: 300 }] });
  addFurniture(G, { id: 'fan', name: '선풍기', kind: 'fan', size: [.55, 1.15, .45], x: 6.4, z: 1.95, movable: true, glb: 'electric_fan' });
  addFurniture(G, { id: 'table', name: '상', kind: 'low_table', size: [1.2, .36, .88], x: 3.6, z: -.2, movable: true, glb: 'low_table', overlays: [{ kind: 'top', id: 'tableTop', group: 'sofa', type: 'wood', brush: .1 }] });
  addWeb(G, 'g_web1', [.55, 2.05, Z0 + .01], 0, false, true); addWeb(G, 'g_web2', [6.45, 2.05, Z0 + .01], 0, true, false);
  addWeb(G, 'g_web3', [.01 + .0, 2.05, 1.95], PI / 2, false, false); addWeb(G, 'g_web4', [6.45, 2.05, Z1 - .01], PI, false, true);
  addClean({ id: 'g_floor', room: G, group: 'floor', w: G.w, h: G.d, pos: [G.cx, .004, G.zc], rot: [-PI / 2, 0, 0], type: 'floor', brush: .2, sc: 120 });
  [['news', 2.0, 1.3], ['bottle', 5.8, -1.4], ['box', 6.2, .4], ['bowl', 4.5, 1.4], ['box', 0.6, 1.5]].forEach(([k, x, z]) => addJunk(G, k, x, z, rr(0, 3)));
  addFlies(G, 4);
  addAnts(G, [2.2, 2.3], [4.6, .9], 10);
  addMemory(G, 1.48, 1.62, 2.33, '🖼️', '남쪽 벽 시계 옆');

  // --- 사랑방 (할아버지의 서재 · 손님방)
  addFurniture(SB, { id: 's_desk', name: '서안', kind: 'desk', size: [1.15, .92, .58], x: 8.0, z: -1.9, ry: 0, movable: true, glb: 'sarang_desk', overlays: [{ kind: 'top', id: 's_deskTop', group: 'desk', type: 'wood', y: .5, brush: .1 }] });
  addFurniture(SB, { id: 's_shelf', name: '책장', kind: 'bookshelf', size: [.92, 1.8, .39], x: 11.65, z: -1.6, ry: -PI / 2, movable: true, glb: 'bookshelf', overlays: [{ kind: 'front', id: 's_shelfFront', group: 'shelf', type: 'wood', brush: .12 }] });
  addFurniture(SB, { id: 's_bandaji', name: '문갑', kind: 'bandaji', size: [.95, .6, .5], x: 9.3, z: 2.2, ry: PI, movable: true, glb: 'bandaji_static', overlays: [{ kind: 'top', id: 's_bandajiTop', group: 'soban', type: 'wood', brush: .1 }] });
  addFurniture(SB, { id: 's_soban', name: '소반', kind: 'low_table', size: [.95, .28, .7], x: 10.3, z: -.3, movable: true, glb: 'low_table', overlays: [{ kind: 'top', id: 's_sobanTop', group: 'soban', type: 'wood', brush: .1 }] });
  addWeb(SB, 's_web1', [7.55, 2.05, Z0 + .01], 0, false, true); addWeb(SB, 's_web2', [11.95, 2.05, Z0 + .01], 0, true, false);
  addWeb(SB, 's_web3', [7.01, 2.05, 1.95], PI / 2, false, false); addWeb(SB, 's_web4', [11.95, 2.05, Z1 - .01], PI, false, true);
  addClean({ id: 's_floor', room: SB, group: 'floor', w: SB.w, h: SB.d, pos: [SB.cx, .004, SB.zc], rot: [-PI / 2, 0, 0], type: 'floor', brush: .2, sc: 120 });
  [['news', 8.9, 1.1], ['bottle', 11.2, 1.3], ['box', 7.6, -1.2], ['bowl', 9.2, -.4]].forEach(([k, x, z]) => addJunk(SB, k, x, z, rr(0, 3)));
  addFlies(SB, 3);
  addAnts(SB, [8.4, .4], [10.6, 1.9], 8);
  addMemory(SB, 8.25, .58, -1.85, '🖋️', '사랑방 서안 위');

  // --- 부엌 (한국 옛날 아궁이 주방: 회반죽 일체형 부뚜막 + 매립 가마솥 3구 + 긴 시렁 선반)
  addFurniture(BK, { id: 'b_hearth', name: '부뚜막', kind: 'hearth', size: [2.85, .66, .98], x: 13.5, z: -2.0, ry: 0, glb: 'hearth_proc', overlays: [{ kind: 'front', id: 'b_hearthFront', group: 'hearth', type: 'wood', h: .55, brush: .14 }] });
  addFurniture(BK, { id: 'b_cabinet', name: '찬장', kind: 'bandaji', size: [1.0, 1.1, .6], x: 16.5, z: -.6, ry: -PI / 2, movable: true, glb: 'kitchen_cabinet', overlays: [{ kind: 'top', id: 'b_cabinetTop', group: 'shelf', type: 'wood', brush: .1 }] });
  addFurniture(BK, { id: 'b_jar1', name: '물독', kind: 'onggi', size: [.58, .62, .57], x: 16.2, z: 2.1, movable: true, glb: 'onggi_jar' });
  addFurniture(BK, { id: 'b_jar2', name: '장독', kind: 'onggi', size: [.48, .51, .47], x: 15.5, z: 2.2, movable: true, glb: 'onggi_jar' });
  addFurniture(BK, { id: 'b_table', name: '밥상', kind: 'low_table', size: [.9, .27, .66], x: 14.8, z: .5, movable: true, glb: 'low_table', overlays: [{ kind: 'top', id: 'b_tableTop', group: 'soban', type: 'wood', brush: .1 }] });
  addFurniture(BK, { id: 'b_sack', name: '쌀자루', kind: 'sack', size: [.62, .7, .48], x: 12.7, z: 1.9, movable: true, glb: 'rice_sack' });
  { // 전통 부엌 시렁(긴 나무 선반) + 왼쪽 벽 채반 2개 (참고 사진 구도)
    const wd = m.dark, weave = new THREE.MeshStandardMaterial({ map: TEX.wood.map, normalMap: TEX.wall.normal, normalScale: new THREE.Vector2(.8, .8), color: 0x7c6444, roughness: .95 });
    const sx = 8.5, sz = 2.64;
    // 아궁이 위 긴 주 선반 (y=1.32) + 상단 보조 선반 (y=1.88)
    box(2.75, .04, .28, wd, sx, 1.32, sz);
    for (const bx of [-1.18, 0, 1.18]) box(.04, .2, .24, wd, sx + bx, 1.12, sz - .02);
    box(1.9, .04, .26, wd, 8.2, 1.88, sz);
    for (const bx of [-.8, .8]) box(.04, .18, .22, wd, 8.2 + bx, 1.70, sz - .02);
  }
  addWeb(BK, 'b_web1', [12.55, 2.05, Z0 + .01], 0, false, true); addWeb(BK, 'b_web2', [16.95, 2.05, Z0 + .01], 0, true, false);
  addWeb(BK, 'b_web3', [12.01, 2.05, 1.95], PI / 2, false, false); addWeb(BK, 'b_web4', [16.95, 2.05, Z1 - .01], PI, false, true);
  addClean({ id: 'b_floor', room: BK, group: 'floor', w: BK.w, h: BK.d, pos: [BK.cx, .004, BK.zc], rot: [-PI / 2, 0, 0], type: 'floor', brush: .2, sc: 120 });
  [['news', 13.9, 1.4], ['bottle', 16.0, 1.1], ['box', 12.4, -.5], ['bowl', 14.1, -1.4]].forEach(([k, x, z]) => addJunk(BK, k, x, z, rr(0, 3)));
  addFlies(BK, 4);
  addAnts(BK, [13.4, 1.6], [15.8, .4], 9);
  addMemory(BK, 13.2, 1.0, -1.94, '🍚', '아궁이 솥 위');

  // --- 광 (곳간)
  addFurniture(GW, { id: 'n_chest', name: '쌀통', kind: 'bandaji', size: [.95, .53, .66], x: 20.05, z: 0.6, ry: -PI / 2, movable: true, glb: 'rice_chest', overlays: [{ kind: 'top', id: 'n_chestTop', group: 'soban', type: 'wood', brush: .1 }] });
  addFurniture(GW, { id: 'n_crate', name: '상자', kind: 'crates', size: [1.0, 1.0, .67], x: 17.6, z: 1.8, movable: true, glb: 'old_crates' });
  addFurniture(GW, { id: 'n_sack1', name: '곡식 자루', kind: 'sack', size: [.57, .65, .44], x: 18.6, z: 1.5, movable: true, glb: 'rice_sack' });
  addFurniture(GW, { id: 'n_sack2', name: '곡식 자루', kind: 'sack', size: [.48, .55, .37], x: 19.4, z: 0.9, movable: true, glb: 'rice_sack' });
  addFurniture(GW, { id: 'n_jar', name: '장독', kind: 'onggi', size: [.56, .6, .55], x: 19.7, z: 1.9, movable: true, glb: 'onggi_jar' });
  addWeb(GW, 'n_web1', [17.55, 2.05, Z0 + .01], 0, false, true); addWeb(GW, 'n_web2', [20.0, 2.05, Z0 + .01], 0, true, false);
  addWeb(GW, 'n_web3', [17.01, 2.05, 1.95], PI / 2, false, false); addWeb(GW, 'n_web4', [20.0, 2.05, Z1 - .01], PI, false, true);
  addClean({ id: 'n_floor', room: GW, group: 'floor', w: GW.w, h: GW.d, pos: [GW.cx, .004, GW.zc], rot: [-PI / 2, 0, 0], type: 'floor', brush: .2, sc: 120 });
  [['news', 18.2, .2], ['bottle', 19.9, -.2], ['box', 18.0, 1.0]].forEach(([k, x, z]) => addJunk(GW, k, x, z, rr(0, 3)));
  addFlies(GW, 2);
  addAnts(GW, [18.3, -1.4], [19.4, .4], 7);
  addMemory(GW, 20.05, .6, .6, '🍶', '쌀통 뚜껑 아래');

  // --- 손님방 (오래된 상자들)
  addFurniture(DR, { id: 'd_crate1', name: '상자 더미', kind: 'crates', size: [1.0, 1.0, .67], x: 21.4, z: -1.9, movable: true, glb: 'old_crates' });
  addFurniture(DR, { id: 'd_crate2', name: '상자', kind: 'crates', size: [.85, .86, .57], x: 22.5, z: -1.9, movable: true, glb: 'old_crates' });
  addFurniture(DR, { id: 'd_shelf', name: '책장', kind: 'bookshelf', size: [.92, 1.8, .39], x: 24.05, z: -2.18, ry: 0, movable: true, glb: 'bookshelf', overlays: [{ kind: 'front', id: 'd_shelfFront', group: 'shelf', type: 'wood', brush: .12 }] });
  addWeb(DR, 'd_web1', [21.05, 2.05, Z0 + .01], 0, false, true); addWeb(DR, 'd_web2', [24.45, 2.05, Z0 + .01], 0, true, false);
  addWeb(DR, 'd_web3', [20.51, 2.05, 1.95], PI / 2, false, false); addWeb(DR, 'd_web4', [24.45, 2.05, Z1 - .01], PI, false, true);
  addClean({ id: 'd_floor', room: DR, group: 'floor', w: DR.w, h: DR.d, pos: [DR.cx, .004, DR.zc], rot: [-PI / 2, 0, 0], type: 'floor', brush: .2, sc: 120 });
  [['news', 23.2, .8], ['bottle', 24.0, -.8], ['box', 21.2, .6]].forEach(([k, x, z]) => addJunk(DR, k, x, z, rr(0, 3)));
  addFlies(DR, 3);
  addAnts(DR, [22.2, 1.4], [23.8, .2], 7);
  addMemory(DR, 21.4, 1.06, -1.9, '📷', '상자 더미 위');

  // --- 건넌방 (나의 방)
  addFurniture(K, { id: 'desk', name: '책상', kind: 'desk', size: [.6, .85, .82], x: 29.2, z: -1.0, ry: -PI / 2, movable: true, glb: 'study_desk', overlays: [{ kind: 'top', id: 'deskTop', group: 'desk', type: 'wood', y: .62, brush: .1 }] });
  addFurniture(K, { id: 'chair', name: '의자', kind: 'chair', size: [.44, .8, .5], x: 28.4, z: -1.0, ry: PI / 2, movable: true, glb: 'study_chair' });
  addFurniture(K, { id: 'shelf', name: '책장', kind: 'bookshelf', size: [.92, 1.8, .39], x: 26.6, z: 2.28, ry: PI, movable: true, glb: 'bookshelf', overlays: [{ kind: 'front', id: 'shelfFront', group: 'shelf', type: 'wood', brush: .12 }] });
  addFurniture(K, { id: 'organ', name: '풍금', kind: 'organ', size: [1.15, 1.17, .54], x: 29.0, z: 2.15, ry: PI, movable: true, glb: 'pump_organ', overlays: [{ kind: 'top', id: 'organTop', group: 'shelf', type: 'wood', y: 1.17, brush: .1 }] });
  addWeb(K, 'k_web1', [25.55, 2.05, Z0 + .01], 0, false, true); addWeb(K, 'k_web2', [29.95, 2.05, Z0 + .01], 0, true, false);
  addWeb(K, 'k_web3', [25.01, 2.05, 1.95], PI / 2, false, false); addWeb(K, 'k_web4', [29.95, 2.05, Z1 - .01], PI, false, true);
  addClean({ id: 'k_floor', room: K, group: 'floor', w: K.w, h: K.d, pos: [K.cx, .004, K.zc], rot: [-PI / 2, 0, 0], type: 'floor', brush: .2, sc: 120 });
  [['news', 26.2, 0.4], ['bottle', 28.4, 1.2], ['box', 26.0, -1.6], ['bowl', 28.2, -1.8]].forEach(([k, x, z]) => addJunk(K, k, x, z, rr(0, 3)));
  addFlies(K, 3);
  addAnts(K, [26.6, -2.3], [28.4, -.9], 9);
  addMemory(K, 29.1, .7, -1.0, '✉️', '책상 위');


  /* ---------- 열리는 가구 · 물건 · 세숫대야 ---------- */
  W.containers = []; W.items = []; W.basins = [];
  const furnById = id => W.furniture.find(f => f.id === id);
  const inMat = M(0x4a3626, { rough: .9 });
  const hitSphere = (g, r, y = 0) => { const h = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); h.position.y = y; g.add(h); return h; };
  function mkItem({ id, name, icon, room, parent, pos, build, req, hit = .2, dust }) {
    const g = new THREE.Group(); g.position.set(...pos); build(g); hitSphere(g, hit, hit * .6); parent.add(g); g.visible = false;
    const cl = addClean({ id: `${id}_dust`, room, parent, hidden: true, brush: .15, sc: 260, ...dust }); // 작은 물건 위 먼지는 브러시를 크게(옆에서 얇게 보여 닦기 어렵다)
    cl.gate = true; cl.autoFinish = true; cl.doneFrac = .6; // 뚜껑·그릇 가장자리 가려진 칸 때문에 끝내 못 닦는 일이 없게
    const it = { id, name, icon, room, mesh: g, cl, req: !!req, taken: false, lid: g.userData.lid || null, opened: false, lidAmt: 0 };
    g.userData.ref = { type: 'item', o: it }; W.items.push(it); return it;
  }
  function mkContainer({ id, name, room, gate, pickRoots, anim, needKey, openLine, inner, items }) {
    const c = { id, name, room, gate, pickRoots, anim, needKey, openLine, inner, items, open: false, amt: 0 };
    pickRoots.forEach(p => { p.userData.ref = { type: 'container', o: c }; });
    inner.forEach(i => { const k = W.byId[i]; k.hidden = true; k.mesh.visible = false; k.gate = true; k.autoFinish = true; });
    W.containers.push(c); return c;
  }
  // 1) 안방 자개장: 겉(먼지털이 → 걸레) → 문 열기 → 속 거미줄(먼지털이) → 속 닦기(걸레) → 보석함 닦아 가방에 (id 는 옛 이름 honey_jar 유지)
  {
    const fw = furnById('wardrobe'), g = fw.group, [w, h, d] = fw.size;
    g.children.find(c => c.geometry && c.geometry.type === 'PlaneGeometry').visible = false;
    g.remove(g.children[0]);
    // 속은 한지를 바른 밝은 안감 + 나무 선반으로: 겉(검은 칠·자개)과 같은 집안 가구답게, 열었을 때 허술해 보이지 않게
    const lin = new THREE.MeshStandardMaterial({ map: TEX.hanji.map, color: 0xb3a288, roughness: .92 }), coat = new THREE.MeshPhysicalMaterial({ color: 0x1b1512, roughness: .4, clearcoat: .6, clearcoatRoughness: .25 }), shelfM = new THREE.MeshStandardMaterial({ map: TEX.wood.map, normalMap: TEX.wood.normal, color: 0x8a5d3a, roughness: .6 });
    B(g, w - .08, h - .2, .04, lin, 0, .1, -d / 2 + .02);
    for (const s of [-1, 1]) { B(g, .04, h - .1, d, lin, s * (w / 2 - .02), .05, 0); B(g, .012, h - .1, d + .004, coat, s * (w / 2 + .004), .05, 0); }
    B(g, w, .04, d, shelfM, 0, h - .09, 0); B(g, w - .08, .03, d - .08, shelfM, 0, .06, 0); B(g, w - .08, .035, d - .12, shelfM, 0, .95, 0);
    const wd = (w - .1) / 2, hd = h - .22;
    const tl = new THREE.TextureLoader(); const doorTex = n => { const t = tl.load(`../assets/props/jagae_door_${n}.jpg`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    const doorTexs = { '-1': doorTex('l'), '1': doorTex('r') };
    const lacquer = M(0x16130f, { rough: .35 }), inner = new THREE.MeshStandardMaterial({ map: TEX.wood.map, normalMap: TEX.wood.normal, color: 0xb59a80, roughness: .82 }); // 문 안쪽은 칠하지 않은 나무
    const mkDoor = side => {
      const p = new THREE.Group(); p.position.set(side * (w / 2 - .05), h / 2, d / 2 - .015);
      const mats = [lacquer, lacquer, lacquer, lacquer, new THREE.MeshStandardMaterial({ map: doorTexs[side], roughness: .38, metalness: .1 }), inner];
      const door = new THREE.Mesh(new THREE.BoxGeometry(wd, hd, .03), mats); door.position.x = -side * wd / 2; door.castShadow = true; p.add(door);
      g.add(p); return p;
    };
    const pL = mkDoor(-1), pR = mkDoor(1);
    // 문을 열면 장롱 속이 어둠에 묻혀 물건이 안 보이므로, 문 연 만큼 속을 비추는 약한 불빛(그림자 없음)
    W.mats.wardLamp = .8; const wl = new THREE.PointLight(0xffe4c4, 0, 2.2, 2); wl.position.set(0, 1.4, .12); g.add(wl);
    const wl2 = new THREE.PointLight(0xffe4c4, 0, 1.6, 2); wl2.position.set(0, .5, .16); g.add(wl2);
    addClean({ id: 'wardrobe_dust', room: A, group: 'wardrobe', parent: g, w: w * .96, h: h * .94, pos: [0, h / 2, d / 2 + .013], type: 'cloth', brush: .15, tone: '112,105,94', sc: 200 }).autoFinish = true;
    addClean({ id: 'wd_web', room: A, group: 'wardrobe_in', parent: g, w: .7, h: .55, pos: [-.28, 1.36, d / 2 - .12], type: 'web', brush: .16, web: mkWeb(false), hidden: true });
    addClean({ id: 'wd_back', room: A, group: 'wardrobe_in', parent: g, w: w - .12, h: h - .34, pos: [0, .93, -d / 2 + .05], type: 'wood', brush: .13, tone: '95,82,64', sc: 150, hidden: true });
    const jar = mkItem({ id: 'honey_jar', name: '할머니의 보석함', icon: '💎', room: A, parent: g, pos: [0, .975, -.02], req: true, hit: .24,
      build: gg => {
        const lac = new THREE.MeshPhysicalMaterial({ color: 0x17120e, roughness: .28, clearcoat: 1, clearcoatRoughness: .12, envMapIntensity: 1.2 }), pearl = new THREE.MeshPhysicalMaterial({ map: pearlTex(), roughness: .25, metalness: .1, clearcoat: .6 }), br = new THREE.MeshStandardMaterial({ color: 0xc09a4a, roughness: .3, metalness: .9 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(.34, .16, .22), lac); body.position.y = .08; gg.add(body);
// 뚜껑은 뒤쪽 모서리를 축으로 열린다(손으로 한 번 눌러 열고, 한 번 더 눌러 꺼낸다)
        const lidP = new THREE.Group(); lidP.position.set(0, .16, -.115); gg.add(lidP); gg.userData.lid = lidP;
        const lid = new THREE.Mesh(new THREE.BoxGeometry(.35, .07, .23), lac); lid.position.set(0, .035, .115); lidP.add(lid);
        const inlay = new THREE.Mesh(new THREE.BoxGeometry(.31, .006, .195), pearl); inlay.position.set(0, .0725, .115); lidP.add(inlay);
        // 뚜껑 둘레 놋 테두리·모서리 장식, 뒤쪽 경첩, 아랫단 굽
        for (const [bw, bd, bx, bz] of [[.335, .008, 0, .018], [.335, .008, 0, .212], [.008, .205, -.1675, .115], [.008, .205, .1675, .115]]) { const e = new THREE.Mesh(new THREE.BoxGeometry(bw, .012, bd), br); e.position.set(bx, .074, bz); lidP.add(e); }
        for (const hx of [-.09, .09]) { const hg = new THREE.Mesh(new THREE.CylinderGeometry(.009, .009, .05, 10), br); hg.rotation.z = Math.PI / 2; hg.position.set(hx, 0, -.002); lidP.add(hg); }
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const ft = new THREE.Mesh(new THREE.SphereGeometry(.014, 10, 8), br); ft.position.set(sx * .15, .0, sz * .095); gg.add(ft); }
        const base = new THREE.Mesh(new THREE.BoxGeometry(.355, .012, .235), br); base.position.y = .006; gg.add(base);
        const cush = new THREE.Mesh(new THREE.BoxGeometry(.3, .02, .18), M(0x7a1f2e, { rough: .9 })); cush.position.y = .158; gg.add(cush);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(.022, .006, 8, 16), br); ring.rotation.x = Math.PI / 2; ring.position.set(-.07, .178, .02); gg.add(ring);
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(.005, .005, .16, 6), br); pin.rotation.z = Math.PI / 2; pin.position.set(.05, .176, -.03); gg.add(pin);
        const note = new THREE.Mesh(new THREE.BoxGeometry(.07, .004, .05), M(0xe8dcc0, { rough: 1 })); note.position.set(.07, .172, .05); note.rotation.y = .4; gg.add(note);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const c = new THREE.Mesh(new THREE.BoxGeometry(.03, .17, .03), br); c.position.set(sx * .165, .085, sz * .105); gg.add(c); }
        const lock = new THREE.Mesh(new THREE.CylinderGeometry(.026, .026, .008, 20), br); lock.rotation.x = Math.PI / 2; lock.position.set(0, .138, .1135); gg.add(lock);
        const kh = new THREE.Mesh(new THREE.BoxGeometry(.006, .018, .004), lac); kh.position.set(0, .136, .119); gg.add(kh);
        gg.children.forEach(o => { o.castShadow = true; });
      },
      dust: { group: 'wardrobe_in', w: .33, h: .21, pos: [0, .975 + .27, 0], rot: [-Math.PI / 2 + .5, 0, 0], type: 'wood', tone: '150,140,120' } });
    mkContainer({ id: 'wardrobe', name: '자개장', room: A, gate: ['wardrobe_dust', 'wardrobe'], pickRoots: [pL, pR], inner: ['wd_web', 'wd_back', jar.cl.id], items: [jar],
      openLine: '장롱 문이 삐걱 열렸다. 안쪽은 아직 거미줄과 묵은 먼지로 덮여 있다.',
      anim: a => { pL.rotation.y = -a * 1.9; pR.rotation.y = a * 1.9; wl.intensity = a * W.mats.wardLamp * (.6 + .4 * (A.lightAmt || 0)); wl2.intensity = a * .9 * (.6 + .4 * (A.lightAmt || 0)); } });
  }
  // 2) 안방 반닫이: 자물쇠 — 대청 재봉틀 서랍의 놋 열쇠가 있어야 열린다
  {
    const fb = furnById('bandaji'), g = fb.group, [w, h, d] = fb.size;
    const lidMesh = g.children[3]; g.remove(lidMesh);
    const piv = new THREE.Group(); piv.position.set(0, h, -d / 2 - .02); g.add(piv); lidMesh.position.set(0, .015, d / 2 + .02); piv.add(lidMesh);
    for (const s of [-1, 1]) { B(g, w, .07, .03, inMat, 0, h, s * (d / 2 - .015)); B(g, .03, .07, d, inMat, s * (w / 2 - .015), h, 0); }
    const bundle = mkItem({ id: 'honseo', name: '혼서지 꾸러미', icon: '📜', room: A, parent: g, pos: [0, h + .02, 0], req: false, hit: .2,
      build: gg => { B(gg, .34, .06, .22, M(0xe8dcc0, { rough: .95 }), 0, 0, 0); B(gg, .03, .065, .225, M(0xa33a3a, { rough: .8 }), 0, 0, 0); },
      dust: { group: 'bandaji_in', w: .4, h: .3, pos: [0, h + .1, 0], rot: [-Math.PI / 2, 0, 0], type: 'cloth', tone: '160,150,135' } });
    mkContainer({ id: 'bandaji', name: '반닫이', room: A, gate: ['bandajiTop'], pickRoots: [piv], inner: [bundle.cl.id], items: [bundle], needKey: 'brass_key',
      openLine: '철컥, 자물쇠가 풀렸다. 반닫이 뚜껑을 들어 올렸다.', anim: a => { piv.rotation.x = -a * 1.7; } });
  }
  // 3) 대청 재봉틀 서랍: 놋 열쇠
  {
    const fs = furnById('sewing'), g = fs.group, [w, h, d] = fs.size;
    const dr = new THREE.Group(); dr.position.set(0, h - .34, 0); g.add(dr);
    B(dr, .52, .1, .04, m.mid, 0, 0, d / 2 - .03); B(dr, .48, .02, .36, inMat, 0, 0, 0);
    for (const s of [-1, 1]) B(dr, .02, .08, .36, inMat, s * .25, 0, 0); B(dr, .48, .08, .02, inMat, 0, 0, -.18);
    const kn = new THREE.Mesh(new THREE.SphereGeometry(.018, 8, 6), m.brass); kn.position.set(0, .05, d / 2 - .005); dr.add(kn);
    const key = mkItem({ id: 'brass_key', name: '놋 열쇠', icon: '🗝️', room: G, parent: dr, pos: [0, .01, 0], req: true, hit: .14,
      build: gg => {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(.026, .006, 6, 14), m.brass); ring.rotation.x = Math.PI / 2; ring.position.set(-.06, .006, 0); gg.add(ring);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(.005, .005, .11, 6), m.brass); stem.rotation.z = Math.PI / 2; stem.position.set(.01, .006, 0); gg.add(stem);
        for (const x of [.045, .06]) { const t = new THREE.Mesh(new THREE.BoxGeometry(.008, .008, .028), m.brass); t.position.set(x, .006, .012); gg.add(t); }
      },
      dust: { group: 'sewing_in', w: .235, h: .115, pos: [-.012, .0225, 0], rot: [-Math.PI / 2, 0, 0], type: 'cloth', tone: '160,150,135', soft: true, brush: .05, sc: 460 } });
    mkContainer({ id: 'sewing', name: '재봉틀 서랍', room: G, gate: ['sewingTop'], pickRoots: [dr], inner: [key.cl.id], items: [key],
      openLine: '서랍이 드르륵 열렸다. 실패와 단추 틈에서 뭔가 반짝인다.', anim: a => { dr.position.z = a * .3; } });
  }
  // 4) 세숫대야 (걸레 빨기)
  function addBasin(room, x, z) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    // 놋대야: 말린 가장자리와 굽이 있는 두께 있는 그릇
    const brass = new THREE.MeshStandardMaterial({ color: 0xb8893f, roughness: .34, metalness: .85, side: THREE.DoubleSide, envMapIntensity: 1.3 });
    const prof = [[0, .004], [.15, .004], [.165, 0], [.185, 0], [.19, .01], [.232, .095], [.262, .15], [.27, .158], [.272, .165], [.266, .17], [.258, .166], [.25, .158], [.246, .15], [.21, .08], [.17, .03], [.14, .024], [0, .024]];
    const bowl = new THREE.Mesh(latheG(prof, 40), brass); bowl.castShadow = true; bowl.receiveShadow = true; g.add(bowl);
    const water = new THREE.Mesh(new THREE.CircleGeometry(.23, 36), new THREE.MeshStandardMaterial({ color: 0x6fa3b8, roughness: .05, metalness: .15, transparent: true, opacity: .92 })); water.rotation.x = -Math.PI / 2; water.position.y = .1; g.add(water);
    const ring = new THREE.Mesh(new THREE.RingGeometry(.1, .104, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .16 })); ring.rotation.x = -Math.PI / 2; ring.position.y = .101; g.add(ring);
    hitSphere(g, .3, .1); scene.add(g);
    const b = { room, mesh: g, water, murk: 0, _clickTime: 0 }; g.userData.ref = { type: 'basin', o: b }; W.basins.push(b); return b;
  }
  W.addBasin = addBasin;
  W.addProp = (kind, wx, wz, ry = 0) => addJunk({ ox: 0, oz: 0, id: 'p', junkTotal: 0 }, kind, wx, wz, ry, true);
  W.removeBasin = b => { const i = W.basins.indexOf(b); if (i >= 0) W.basins.splice(i, 1); if (W.scene) W.scene.remove(b.mesh); };

  // 5) 광 전구 상자 — 곡식 자루를 옮기면 드러난다. 방마다 하나씩 달 전구 일곱 개.
  {
    const r = R('gwang');
    const g = new THREE.Group(); g.position.set(8.7, 0, 10.3); scene.add(g);
    const wood = M(0x6a4a2c, { rough: .85 }), straw = M(0xb8a274, { rough: 1 });
    B(g, .58, .06, .42, wood, 0, 0, 0);
    for (const sx of [-1, 1]) B(g, .04, .17, .44, wood, sx * .27, .02, 0);
    for (const sz of [-1, 1]) B(g, .58, .17, .04, wood, 0, .02, sz * .2);
    B(g, .5, .025, .34, straw, 0, .055, 0);
    const glass = new THREE.MeshStandardMaterial({ color: 0xfff1cf, emissive: 0xffc777, emissiveIntensity: .55, roughness: .18, metalness: .05, transparent: true, opacity: .92 });
    const base = new THREE.MeshStandardMaterial({ color: 0xc9a23c, roughness: .35, metalness: .7 });
    const spots = [[-.17, -.07], [0, -.09], [.17, -.06], [-.11, .07], [.1, .08], [-.02, 0], [.06, -.01]];
    for (const [bx, bz] of spots) {
      const bm = new THREE.Mesh(new THREE.SphereGeometry(.055, 12, 10), glass); bm.scale.set(.88, 1.15, .88); bm.position.set(bx, .135 + Math.abs(bx) * .03, bz); bm.castShadow = true; g.add(bm);
      const bs = new THREE.Mesh(new THREE.CylinderGeometry(.035, .04, .055, 12), base); bs.position.set(bx, .09, bz); g.add(bs);
    }
    const hit = new THREE.Mesh(new THREE.SphereGeometry(.4, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = .16; g.add(hit);
    g.visible = false;
    W.bulbCrate = { room: r, mesh: g, revealed: false, taken: false };
    g.userData.ref = { type: 'bulbCrate', o: W.bulbCrate };
  }

  // 방별 할 일 (이름·한 줄 대사). 대상은 group 으로 묶여 있다.
  A.tasks = [
    { key: 'webs', name: '거미줄 걷어내기', group: 'webs', line: '높은 곳부터. 할머니는 빗자루 끝에 수건을 감아 이 자리를 먼저 털곤 했다.' },
    { key: 'floor', name: '장판 쓸고 닦기', group: 'floor', line: '먼지가 걷히자 온돌 장판의 누런 빛깔이 돌아왔다. 겨울마다 아랫목이던 자리.' },
    { key: 'wardrobe', name: '자개장 겉 닦기 (털이→걸레)', group: 'wardrobe', line: '모란이 하나둘 빛을 받는다. 혼수로 들여왔다던 장롱. 이제 문을 열어 볼 수 있겠다.' },
    { key: 'wardrobeIn', name: '자개장 열어 속 닦기', group: 'wardrobe_in', line: '장롱 속이 말끔해졌다. 선반 위 보석함이 보인다.' },
    { key: 'mirror', name: '경대 닦기', group: 'mirror', line: '거울 속에 오랜만에 사람 얼굴이 비쳤다.' },
    { key: 'soban', name: '소반·반닫이·이불 닦기', group: 'soban', line: '차 한 잔 올려 두던 작은 상. 찻잔은 아직 그 자리다.' },
    { key: 'photo', name: '액자 닦기', group: 'photo', line: '할머니가 전구를 갈던 밤이다. 나는 발판을 꼭 붙잡고 있었지.' },
    { key: 'window', name: '창호지 닦기', group: 'window', line: '창호지 너머로 새벽의 푸른 기운이 스민다. 문살 그림자가 바닥에 눕는다.' },
  ];
  G.tasks = [
    { key: 'webs', name: '거미줄 걷어내기', group: 'webs', line: '대청 서까래에도 거미줄이 한 겹 내려앉았다.' },
    { key: 'floor', name: '마루 닦기', group: 'floor', line: '걸레가 지나간 자리에 마루 결이 살아났다. 맨발로 걷던 소리가 들리는 것 같다.' },
    { key: 'sofa', name: '소파·상 닦기', group: 'sofa', line: '체크무늬 소파. 할아버지가 늘 신문을 펴 놓던 자리.' },
    { key: 'tv', name: 'TV·시계 유리 닦기', group: 'tv', line: '꺼진 브라운관에 내 얼굴이 비친다. 시계는 여전히 3시 20분.' },
    { key: 'sewing', name: '재봉틀 닦기', group: 'sewing', line: '발판 달린 재봉틀. 우리 옷은 전부 여기서 나왔다. 서랍이 있다.' },
    { key: 'sewingIn', name: '재봉틀 서랍 열어 닦기', group: 'sewing_in', line: '서랍 속이 깨끗해졌다.' },
    { key: 'window', name: '분합문 창호지 닦기', group: 'window', line: '네 짝 문이 바람을 기다린다.' },
  ];
  SB.tasks = [
    { key: 'webs', name: '거미줄 걷어내기', group: 'webs', line: '사랑방 천장에도 거미줄이 앉았다. 손님이 오면 안 되던 방인데.' },
    { key: 'floor', name: '마루 닦기', group: 'floor', line: '마루를 다 닦으니 먹빛이 도는 결이 살아났다.' },
    { key: 'desk', name: '서안 닦기', group: 'desk', line: '할아버지가 붓을 놓던 자리. 잉크 자국은 지워지지 않는다.' },
    { key: 'shelf', name: '책장 닦기', group: 'shelf', line: '한문 책이며 편지 묶음이며. 손이 닿지 않은 책이 많다.' },
    { key: 'soban', name: '문갑·소반 닦기', group: 'soban', line: '문갑 서랍은 비었다. 누가 다 정리해 두었다.' },
    { key: 'window', name: '창호지 닦기', group: 'window', line: '창호지가 밝아졌다. 사랑방은 늘 마당을 먼저 보았다.' },
  ];
  BK.tasks = [
    { key: 'webs', name: '거미줄 걷어내기', group: 'webs', line: '아궁이 위에도 거미가 줄을 쳐 두고 나갔다.' },
    { key: 'floor', name: '부엌 바닥 닦기', group: 'floor', line: '재가 눌어붙은 바닥을 닦자 본래의 흙빛이 돌아왔다.' },
    { key: 'hearth', name: '아궁이·솥 닦기', group: 'hearth', line: '솥 뚜껑을 닦자 1960년대의 검은 윤이 났다. 이 솥으로 대여섯 식구 밥을 지었다.' },
    { key: 'shelf', name: '찬장 닦기', group: 'shelf', line: '찬장 문을 열자 마른 콩과 말린 무청 냄새가 한 번에 올라왔다.' },
    { key: 'soban', name: '상 닦기', group: 'soban', line: '밥상 위에 남은 자국은 사라지지 않는다. 누가 앉았던 자리다.' },
    { key: 'window', name: '창호지 닦기', group: 'window', line: '부엌 창은 늘 증기로 뿌옜다.' },
  ];
  GW.tasks = [
    { key: 'webs', name: '거미줄 걷어내기', group: 'webs', line: '곳간에도 거미가 살았다. 누구 하나의 거미줄이 아니다.' },
    { key: 'floor', name: '곳간 훑기', group: 'floor', line: '쓸고 보니 바닥에 곡식 알갱이가 반짝인다.' },
    { key: 'soban', name: '쌀통 닦기', group: 'soban', line: '뚜껑을 덮은 지 오래다. 그래도 한 자루는 비워 두었다.' },
    { key: 'window', name: '창호지 닦기', group: 'window', line: '작은 창 하나. 곡식이 상하지 않게 바람을 통하는 구멍이다.' },
  ];
  DR.tasks = [
    { key: 'webs', name: '거미줄 걷어내기', group: 'webs', line: '오래 열지 않던 방이라 거미줄이 두 겹이다.' },
    { key: 'floor', name: '장판 닦기', group: 'floor', line: '장판이 여기서 꺾였다. 누군가 여기에 뭘 창기렀던 모양이다.' },
    { key: 'shelf', name: '상자·책장 닦기', group: 'shelf', line: '상자마다 이름이 있다. 이름마다 사는 곳이 다르다.' },
    { key: 'window', name: '창호지 닦기', group: 'window', line: '손님이 와서 묵던 방의 창. 먼 산이 바로 보인다.' },
  ];
  K.tasks = [
    { key: 'webs', name: '거미줄 걷어내기', group: 'webs', line: '구석마다 오래 비워 둔 티가 났다.' },
    { key: 'floor', name: '장판 쓸고 닦기', group: 'floor', line: '내가 엎드려 숙제하던 자리의 장판은 그 모양 그대로였다.' },
    { key: 'desk', name: '책상 닦기', group: 'desk', line: '책상 모서리에 내가 파 놓은 이름이 그대로 있다.' },
    { key: 'shelf', name: '책장·풍금 닦기', group: 'shelf', line: '풍금 건반 하나가 눌린 채 굳어 있다. 할머니가 박자를 세던 소리가 났다.' },
    { key: 'window', name: '창호지 닦기', group: 'window', line: '이 창으로 감나무가 보였다.' },
  ];
  return W;
}
