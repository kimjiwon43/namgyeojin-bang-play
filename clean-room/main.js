import {packBits, unpackBits} from './save-bits.js';
import {allRoomsLit} from './progress.js';
import { loadProps } from './props.js';
import { dress } from './dressing.js';
import { watchIcons, drawIcon } from './icons.js';


import * as THREE from 'three';
import { LANG, setLang } from './lang.js';
import { playStoryIntro } from './tea-intro.js?v=1';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';


import { $, params, lerp, clamp, smooth, rr } from './textures.js';
import { buildWorld, W } from './world.js';
import { STORY } from './story.js';
import { stats } from './stats.js?v=5';
import { giInstall, giBuild, giUpdate } from './gi.js';

/* ============ 렌더러 / 후처리 ============ */
import {touchControls} from './touch.js?v=2';
import { LITE, CPU, GFX_KEY, START_LEVEL, lightPool, roomCull } from './lite.js';
const mobile = matchMedia('(any-pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
const pads = mobile ? touchControls(LANG,()=>{if(drag)rotateHeld()}) : null;
let canvas = $('c');
let renderer, cpuRender, gtao, smaa;
try {
  if (CPU) throw new Error('WebGL 을 쓸 수 없어 CPU 로 그립니다');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (error) {
  console.warn('WebGL 초기화 실패', error);
  const replacement = canvas.cloneNode(false);
  canvas.replaceWith(replacement);
  canvas = replacement;
}
if (renderer) {
// 그래픽 장치가 멈추면(메모리 부족 등) 저장한 자리에서 CPU 그리기로 이어 간다
canvas.addEventListener('webglcontextlost', () => { try { if (sessionStorage.getItem('nb_gpu_lost')) return; sessionStorage.setItem('nb_gpu_lost', '1'); } catch { return; } setTimeout(() => location.reload(), 300); });
renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1 : 2));
renderer.shadowMap.enabled = !LITE; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
}
const scene = new THREE.Scene();
// 환경 반사(IBL): 따뜻한 실내 + 차가운 창빛이 칠기·놋·장판에 비치도록 아주 작은 방을 구워 쓴다
if (renderer) { const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(10, 5, 10), new THREE.MeshBasicMaterial({ color: 0x2a2018, side: THREE.BackSide })); room.position.y = 2.5; es.add(room);
  const pan = (w, h, col, p, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })); m.position.set(...p); m.rotation.y = ry; es.add(m); };
  pan(3, 1.6, new THREE.Color(0xffb870).multiplyScalar(6), [0, 4.9, 0], 0); es.children[1].rotation.x = Math.PI / 2;
  pan(2.4, 1.8, new THREE.Color(0x9fb6da).multiplyScalar(3.2), [-4.9, 2, 0], Math.PI / 2); pan(2.4, 1.8, new THREE.Color(0x9fb6da).multiplyScalar(2.4), [4.9, 2, 1], Math.PI / 2);
  scene.environment = pm.fromScene(es, .04).texture; pm.dispose(); scene.environmentIntensity = .05; }
scene.background = new THREE.Color(0x050403);
scene.fog = new THREE.FogExp2(0x050403, .16);
const camera = new THREE.PerspectiveCamera(60, 1, .05, 60);
camera.rotation.order = 'YXZ';
scene.add(camera);
const ambient = new THREE.AmbientLight(0xffe6c0, .02); scene.add(ambient);
const hemi = new THREE.HemisphereLight(0xfff3d6, 0x8a6a44, .015); scene.add(hemi);
let roomLight = 0, bounceRoom;
const torch = new THREE.SpotLight(0xffe6cf, 28, 8, .55, .91, .78); camera.add(torch); scene.add(torch.target);
// 간접광(GI) 흉내: 레퍼런스처럼 '튕겨 나온 빛'이 어둠을 채운다. ① 손전등이 비추는 자리에서 되튀는 빛 ② 창으로 든 빛이 바닥에서 되튀어 벽·천장을 물들이는 빛. G 키로 켜고 끈다
const giTorch = new THREE.PointLight(0xffd6a0, 0, 4.5, 2), giSun = new THREE.PointLight(0xdcc9a8, 0, 6, 2); scene.add(giTorch, giSun);
let giOn = true;
function updateGI(r, dt) {
  const k = giOn ? 1 : 0, ro = ray.ray.origin, rd = ray.ray.direction;
  // 움직이는 반사광이 벽과 가구 속으로 파고들지 않도록 광원 근처에 둔다.
  giTorch.position.copy(ro);
  giTorch.decay = .7;
  giTorch.intensity += (k * torch.intensity * .045 - giTorch.intensity) * (1-Math.exp(-dt*5));
  if (bounceRoom !== r) { giSun.intensity = 0; bounceRoom = r; }
  // 창호를 통과한 새벽빛은 창을 열수록 넓고 차갑게 퍼진다.
  let want = 0;
  if (r.winSide && r.winSpan) {
    const side = r.winSide, alongX = side === 'north' || side === 'south', wallPos = side === 'north' ? r.z0 : side === 'south' ? r.z1 : side === 'west' ? r.x0 : r.x1;
    const inw = side === 'north' || side === 'west' ? 1 : -1, ac = (alongX ? r.x0 : r.z0) + (r.winSpan[0] + r.winSpan[1]) / 2;
    const aperture = smooth(0,1,r.open), through = smooth(0,1,r.winSm);
    const inward = wallPos + inw * (.56 + aperture * .58);
    giSun.position.set(alongX ? ac : inward, 1.22, alongX ? inward : ac);
    giSun.color.setRGB(.71,.77,.85).lerp(dawnSun, aperture * .64);
    giSun.distance = 3.6 + 1.8 * aperture;
    want = k * (.38 + 1.7 * through + 4.2 * aperture) * L.sun;
  }
  giSun.intensity += (want - giSun.intensity) * Math.min(1, dt * 3);
}

let poolLights = LITE && renderer ? lightPool(scene, camera, 5) : null; let cullRooms = null;
let composer, bloom, filmPass;
let cpuScale = 1, cpuMs = 0, cpuHold = 0;
// CPU 로 그릴 때: 한 장 그리는 시간을 보고 해상도를 맞춰 움직임이 끊기지 않게 한다
function cpuDraw(bright) {
  const t0 = performance.now(); cpuRender(bright); cpuMs += (performance.now() - t0 - cpuMs) * .12;
  if (++cpuHold < 25) return;
  // 터치 CPU 모드는 16.7ms 중 입력·합성 시간을 남기고, 충분히 여유가 생긴 뒤에만 복원한다.
  let next = cpuScale;
  if (cpuMs > 30) next = Math.max(.5, cpuScale * .85);
  else if (mobile && started && !introShot && !filmOpen) {
    if (cpuMs > 12 && cpuScale > .82) next = .82;
    else if (cpuMs < 7) next = Math.min(1, cpuScale * 1.1);
    else if (cpuMs < 15 && cpuScale < .82) next = Math.min(.82, cpuScale * 1.1);
  } else if (cpuMs < 15) next = Math.min(1, cpuScale * 1.1);
  if (next !== cpuScale) { cpuScale = next; cpuHold = 0; resize(); }
}
function resize() {
  if (renderer) renderer.setSize(innerWidth, innerHeight, false);
  else {
    const scale = Math.min(1,720/innerWidth,480/innerHeight) * cpuScale;
    canvas.width=Math.max(1,Math.round(innerWidth*scale));
    canvas.height=Math.max(1,Math.round(innerHeight*scale));
  }
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight); }
}
if (!mobile) addEventListener('resize', resize);
else {
  // 캔버스와 패드는 pointer 이벤트로 작동한다. 두 번째 탭의 브라우저 확대만 막는다.
  let lastTap, pending = 0, settle, dpr = devicePixelRatio;
  document.addEventListener('touchend', e => {
    const t = e.changedTouches[0], now = performance.now();
    if (!t || e.touches.length || !e.target.closest?.('#c,#touchPads button:not(:last-child)')) { lastTap = null; return; }
    if (lastTap && now - lastTap.time < 360 && Math.hypot(t.clientX-lastTap.x,t.clientY-lastTap.y)<36 && e.cancelable) e.preventDefault();
    lastTap = {time:now,x:t.clientX,y:t.clientY};
  }, {passive:false});
  function syncView() {
    pending = 0;
    if (!innerWidth || !innerHeight) return;
    if (renderer && dpr !== devicePixelRatio) {
      renderer.setPixelRatio(Math.min(renderer.getPixelRatio() / Math.min(1,dpr), 1, devicePixelRatio));
      dpr = devicePixelRatio;
    }
    resize();
  }
  function schedule() {
    if (!pending) pending = requestAnimationFrame(syncView);
    clearTimeout(settle);
    settle = setTimeout(syncView, 280);
  }
  for (const name of ['resize','orientationchange','pageshow']) addEventListener(name, schedule);
  window.visualViewport?.addEventListener('resize', () => { if (Math.abs(visualViewport.scale-1)<.01) schedule(); });
}
if (renderer) {
composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio(), { type: THREE.HalfFloatType, stencilBuffer: true, depthBuffer: true })); // 창밖 풍경을 창 구멍 안에만 그리기 위한 스텐실
composer.addPass(new RenderPass(scene, camera));
gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
{ const gs = gtao.setSize.bind(gtao); gtao.setSize = (w, h) => gs(Math.max(2, Math.round(w * .6)), Math.max(2, Math.round(h * .6))); gtao.setSize(innerWidth, innerHeight); } // 차폐(AO)는 해상도가 낮아도 티가 거의 안 난다. 60% 해상도로 그려 비용을 줄인다
gtao.updateGtaoMaterial({ radius: .55, distanceExponent: 1.4, thickness: 1.2, scale: 1.75, samples: 12 });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
composer.addPass(gtao);
// 빛기둥·후광·바닥 반사는 AO 깊이 패스에 들어가면 검은 판으로 보이니, AO 계산 동안만 숨긴다
{ const gr = gtao.render.bind(gtao); gtao.render = (...a) => { const hid = []; const steam=scene.userData.vapors; if(steam?.visible){steam.visible=false;hid.push(steam)} for (const r of W.rooms) for (const o of [r.halo, r.shaftG, r.refl, r.outsideG]) if (o && o.visible) { o.visible = false; hid.push(o); } gr(...a); for (const o of hid) o.visible = true; }; }
bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), .22, .55, 1.32); composer.addPass(bloom);
filmPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, grain: { value: .07 }, vig: { value: .9 }, ca: { value: .00045 }, dark: { value: 1 } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float time,grain,vig,ca,dark;varying vec2 vUv;
  float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+time)*43758.5453);}
  void main(){vec2 d=vUv-.5;float r=dot(d,d);vec2 o=d*ca*(1.+r*6.);
    vec3 c=texture2D(tDiffuse,vUv).rgb;
    float lm=dot(c,vec3(.3,.55,.15));c=mix(c,c*vec3(.93,.99,1.1),(1.-smoothstep(0.,.35,lm))*.6);c=mix(c,c*vec3(1.04,1.0,.95),smoothstep(.25,.9,lm)*.55);
    vec3 cc=clamp(c,0.,1.);c+=(cc*cc*(3.-2.*cc)-cc)*.22;
    float Y=dot(c,vec3(.3,.55,.15));if(Y>.9){float t=Y-.9;float Y2=.9+t/(1.+t*1.6);c*=Y2/Y;} // 하이라이트 어깨: 벽에 바짝 붙었을 때 전구 빛이 하얗게 날아가지 않게 눌러 준다
    float v=1.-smoothstep(.12,.95,r*1.9*vig);c*=mix(1.,v,.58);
    float n=h(vUv*vec2(1920.,1080.))-.5;c+=n*grain*(.5+.7*dark)*(1.-clamp(dot(c,vec3(.33)),0.,.9)*.6);
    gl_FragColor=vec4(c,1.);}`,
});
composer.addPass(filmPass); composer.addPass(new OutputPass());
smaa = new SMAAPass(); composer.addPass(smaa); // 모서리 계단 없애기(MSAA 보다 훨씬 가볍다)
} else {
  const { makeCpuRenderer } = await import('./cpu-renderer.js');
  cpuRender = makeCpuRenderer(canvas,scene,camera);
  document.documentElement.classList.add('cpu');
  W.reflOff=true;
  $('setQual').disabled=true;
  $('setQual').replaceChildren(new Option('CPU','auto'));
}
resize();

/* ============ 월드 ============ */
if (renderer) giInstall();
buildWorld(scene);
if (renderer) giBuild(W.rooms);
W.rooms.forEach(r => { r.progSm = 0; r.winSm = 0; r.openTarget = 0; r.moved = 0; });
W.junk.forEach(j => j.mesh.userData.ref = { type: 'junk', o: j });
W.memories.forEach(mm => mm.mesh.userData.ref = { type: 'memory', o: mm });
W.furniture.forEach(f => { if (f.movable) f.group.userData.ref = { type: 'furn', o: f }; });
W.doors.forEach(d => d.panels.forEach(p => p.g.userData.ref = { type: 'door', o: d }));
W.windows.forEach(s => s.group.userData.ref = { type: 'window', o: s });
W.cleanables.forEach(c => c.mesh.userData.keep = true);

loadProps(scene); dress(scene);

/* ============ 조명 설정 ============ */
const LDEF = { exposure: .8, torch: 1, sun: .8, fill: .8, grain: .12, bloom: .6, fog: 1 };
const PRESET = { dark: { exposure: .6, torch: 1.2, sun: .5, fill: .5, grain: .7, bloom: .5, fog: 1.3 }, base: { ...LDEF }, bright: { exposure: 1.15, torch: .9, sun: 1.3, fill: 1.3, grain: .3, bloom: .8, fog: .6 } };
const LCFG = [['exposure', '전체 밝기', .3, 1.8], ['torch', '손전등', 0, 2.5], ['sun', '새벽 창빛(바람)', 0, 2.5], ['fill', '실내 조명·보조광', 0, 2.5], ['bloom', '빛 번짐', 0, 1.5], ['grain', '필름 그레인', 0, 1.5], ['fog', '어둠 안개', 0, 2.5]];
let L = { ...LDEF }; try { Object.assign(L, JSON.parse(localStorage.getItem('nb_light') || '{}')); } catch { /* 저장값 무시 */ }
const lightRows = $('lightRows');
function renderLightUI() {
  lightRows.innerHTML = '';
  for (const [k, label, mn, mx] of LCFG) {
    const row = document.createElement('div'); row.className = 'row2';
    row.innerHTML = `<span>${label}</span><input type="range" min="${mn}" max="${mx}" step="0.05" value="${L[k]}"><output>${(+L[k]).toFixed(2)}</output>`;
    const inp = row.querySelector('input'), out = row.querySelector('output');
    inp.addEventListener('input', () => { L[k] = +inp.value; out.textContent = (+inp.value).toFixed(2); localStorage.setItem('nb_light', JSON.stringify(L)); });
    lightRows.appendChild(row);
  }
}
renderLightUI();
$('gear').addEventListener('click', e => { e.stopPropagation(); $('lightPanel').classList.toggle('show'); });
document.querySelectorAll('.presets button').forEach(b => b.addEventListener('click', () => { L = { ...PRESET[b.dataset.p] }; localStorage.setItem('nb_light', JSON.stringify(L)); renderLightUI(); }));
for (const id of ['gear', 'lightPanel']) $(id).addEventListener('pointerdown', e => e.stopPropagation());

/* ============ 도구 ============ */
const TOOLS = [
  { id: 'hand', name: '손', icon: '🖐️', key: '1', desc: '가구 옮기기 · 물건 치우기 · 문 열기' },
  { id: 'broom', name: '빗자루', icon: '🧹', key: '2', desc: '바닥·넓은 곳' },
  { id: 'rag', name: '걸레', icon: '🧽', key: '3', desc: '나무·가구' },
  { id: 'duster', name: '먼지털이', icon: '🪶', key: '4', desc: '거미줄·창호지' },
  { id: 'glass', name: '유리닦이', icon: '🪟', key: '5', desc: '거울·유리' },
  { id: 'swat', name: '파리채', icon: '🪰', key: '6', desc: '파리·거미·개미 잡기 (바퀴는 빗맞기 쉬움)' },
  { id: 'spray', name: '벌레 스프레이', icon: '🧴', key: '7', desc: '꾹 눌러 뿌리기 — 바퀴벌레에 최고' },
  { id: 'tissue', name: '휴지', icon: '🧻', key: '8', desc: '죽은 벌레를 싸서 버리기' },
  { id: 'pan', name: '쓰레받기', icon: '🥄', key: '9', desc: '빗자루로 모은 먼지 더미를 담기' },
];
const EFF = {
  floor: { broom: 1, rag: .75, duster: .3, glass: .2 }, web: { duster: 1, broom: .8, rag: .15, glass: .1 },
  wood: { rag: 1, duster: .6, glass: .5, broom: .12 }, glass: { glass: 1, rag: .55, duster: .3, broom: .05 },
  paper: { duster: 1, broom: .35, glass: .3, rag: .25 }, cloth: { duster: 1, broom: .7, rag: .4, glass: .1 },
};
const BEST = { floor: 'broom', web: 'duster', wood: 'rag', glass: 'glass', paper: 'duster', cloth: 'duster' };
const BR = { broom: 1.8, rag: 1.3, duster: 1.6, glass: 1.2 };
const toolById = id => TOOLS.find(t => t.id === id);
let tool = 'hand', placingBasin = false;
const cursorEl = $('cursor');
const toolsEl = $('tools');
for (const t of TOOLS) {
  const b = document.createElement('button'); b.className = 'tool'; b.dataset.id = t.id; b.title = t.desc;
  b.innerHTML = `<span class="e">${t.icon}</span>${t.name}<kbd>${t.key}</kbd>`;
  b.addEventListener('pointerdown', e => { e.stopPropagation(); setTool(t.id); }); toolsEl.appendChild(b);
}
const ragMeterEl = (() => { const b = toolsEl.querySelector('[data-id=rag]'); const d = document.createElement('span'); d.className = 'dm'; d.innerHTML = '<i></i>'; b.appendChild(d); return d.firstChild; })();
function setTool(id) {
  if (started && id !== 'hand') tutEvent('tool');
  tool = id; if (id !== 'hand' && placingBasin) { placingBasin = false; updateBasinBtn?.(); }
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('on', b.dataset.id === id));
  cursorEl.querySelector('.ic').textContent = placingBasin ? '🪣' : toolById(id).icon;
  const s = id === 'broom' ? 62 : id === 'duster' ? 54 : 46; cursorEl.style.width = cursorEl.style.height = s + 'px'; cursorEl.style.margin = `-${s / 2}px 0 0 -${s / 2}px`;
}

/* ============ 입력 / 플레이어 ============ */
const ptr = { x: innerWidth / 2, y: innerHeight / 2, ndcX: 0, ndcY: 0, down: false, speed: 0 };
const ray = new THREE.Raycaster();
let tutDist = 0, tutLook = 0, mapOpen = false;
const SET = { vol: 1, sens: 1, q: 'auto' }; try { Object.assign(SET, JSON.parse(localStorage.getItem('nb_settings') || '{}')); } catch {}
const saveSettings = () => { try { localStorage.setItem('nb_settings', JSON.stringify(SET)); } catch {} };
let started = false, ended = false, modalOpen = false, yaw = 0, pitch = 0;
const player = new THREE.Vector3(-3.4, 1.5, 1.7);
if (params.has('yaw')) yaw = +params.get('yaw');
if (params.has('pitch')) pitch = +params.get('pitch');
const keys = {};
const compactTasks = matchMedia('(orientation: landscape) and (max-height: 610px), (orientation: portrait) and (max-width: 760px)');
function toggleTasks(force) {
  if (mobile && compactTasks.matches && force === undefined) {
    const open = document.body.classList.toggle('listOpen');
    $('taskBtn').setAttribute('aria-expanded', String(open));
    if (open) $('tasks').scrollTop = 0;
    return;
  }
  const off = force === undefined ? !$('tasks').classList.contains('off') : !force;
  $('tasks').classList.toggle('off', off); $('taskBtn').classList.toggle('dim', off);
  try { localStorage.setItem('nb_tasks_off', off ? '1' : '0'); } catch (e) {}
}
// 한글 입력 상태에서도 WASD·QE가 먹도록, 글쇠 위치(e.code)를 우선 쓴다
const keyName = e => (/^Key[A-Z]$/.test(e.code || '') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase());
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
addEventListener('keydown', e => {
  if (demoOn) { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') demoSkip(); return; }
  keys[keyName(e)] = true;
  if(started && !modalOpen && !e.repeat && keyName(e)==='v'){
    freeAim=!freeAim;
    if(freeAim)releaseView(); else lockFails=0;
    tip(freeAim?'\uCEE4\uC11C ON':'\uCEE4\uC11C OFF',1200);
  }
  if (started && !e.repeat && (e.key === 'g' || e.key === 'G' || e.key === 'ㅎ')) { giOn = !giOn; caption(giOn ? '간접광 켬 — 빛이 바닥·벽에서 튕겨 번진다 (G)' : '간접광 끔 (G)', 2200); }
  if (drag && !e.repeat && (e.key === 'r' || e.key === 'R' || e.key === 'ㄱ')) rotateHeld();
  if (started && !e.repeat && (e.key === 'l' || e.key === 'L' || e.key === 'ㅣ')) toggleTasks();
  if (started && !e.repeat && (e.key === 'm' || e.key === 'M' || e.key === 'ㅡ')) toggleMap();
  if (started && !e.repeat && !modalOpen && (e.key === 'p' || e.key === 'P' || e.key === 'ㅔ')) photoReq = true; // 사진 모드: HUD 없는 화면을 PNG로 저장
  if (started && !e.repeat && (e.key === 'h' || e.key === 'H' || e.key === 'ㅗ' || e.code === 'KeyH')) tutToggle();
  if (e.key === 'Escape' && mapOpen) toggleMap(false);
  const t = TOOLS.find(x => x.key === e.key); if (t && started) setTool(t.id);
  if (e.key === 'Escape') $('lightPanel').classList.remove('show');
});
addEventListener('keyup', e => { if (e.key === 'Meta') for (const k in keys) keys[k] = false; keys[keyName(e)] = false; });
function setPtr(e) {
  const px = ptr.x, py = ptr.y; ptr.x = e.clientX; ptr.y = e.clientY; ptr.ndcX = e.clientX / innerWidth * 2 - 1; ptr.ndcY = -(e.clientY / innerHeight * 2 - 1);
  ptr.speed = Math.hypot(ptr.x - px, ptr.y - py); cursorEl.style.transform = `translate(${ptr.x}px,${ptr.y}px)`;
}
const inCourt = (x, z) => x > W.court.x0 + .02 && x < W.court.x1 - .02 && z > W.court.z0 + .02 && z < W.court.z1 - .02;
const roomAt = (x, z) => W.rooms.find(r => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)
  || (inCourt(x, z) ? W.court : null)
  || W.rooms.find(r => x >= r.x0 - .35 && x <= r.x1 + .35 && z >= r.z0 - .35 && z <= r.z1 + .35) || W.rooms[0];
const R_PLAYER = .28;
function blocked(x, z) {
  for (const c of W.colliders) { if (c.off) continue; if (x > c.x0 - R_PLAYER && x < c.x1 + R_PLAYER && z > c.z0 - R_PLAYER && z < c.z1 + R_PLAYER) return true; }
  return false;
}
let moved = false, stepTot = 0, bobK = 0;
function movePlayer(dt) {
  moved = false;
  let f = pads?.f || 0, s = pads?.s || 0; if (keys.w) f++; if (keys.s) f--; if (keys.d) s++; if (keys.a) s--;
  if (!f && !s) return; const sp = 2.1 * dt, l = Math.hypot(f, s);
  const dx = (-Math.sin(yaw) * f + Math.cos(yaw) * s) / l * sp, dz = (-Math.cos(yaw) * f - Math.sin(yaw) * s) / l * sp;
  const ox = player.x, oz = player.z;
  if (!blocked(player.x + dx, player.z)) player.x += dx;
  if (!blocked(player.x, player.z + dz)) player.z += dz;
  { const mv = Math.hypot(player.x - ox, player.z - oz); moved = mv > 1e-4; stepTot += mv; }
  stepAcc += Math.abs(dx) + Math.abs(dz); if (stepAcc > .95) { stepAcc = 0; footstep(); }
  tutDist += Math.abs(dx) + Math.abs(dz); if (tutDist > 2.4) tutEvent('move');
}

/* ============ 소리 ============ */
let ac, noiseGain, noiseFilter, windGain, master;
function initAudio() {
  if (ac) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ac = new AC();
  master = ac.createGain(); master.gain.value = .9 * SET.vol; master.connect(ac.destination);
  const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const mk = () => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; return s; };
  const a = mk(); noiseFilter = ac.createBiquadFilter(); noiseFilter.type = 'bandpass'; noiseFilter.frequency.value = 2200; noiseFilter.Q.value = .7;
  noiseGain = ac.createGain(); noiseGain.gain.value = 0; a.connect(noiseFilter).connect(noiseGain).connect(master); a.start();
  const b = mk(); const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; windGain = ac.createGain(); windGain.gain.value = .05; b.connect(lp).connect(windGain).connect(master); b.start(); startBgm();
}
const sndFreq = { floor: 900, wood: 1500, glass: 4200, paper: 3000, web: 5200, cloth: 1200 };
function tone(f, g = .15, dur = 1.6, type = 'sine') { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), e = ac.createGain(); o.type = type; o.frequency.value = f; e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + .02); e.gain.exponentialRampToValueAtTime(.0008, t + dur); o.connect(e).connect(master); o.start(t); o.stop(t + dur + .1); }
const chime = (f = 660) => { tone(f, .18); tone(f * 1.5, .1); tone(f * 2, .06); };
function thump() { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), e = ac.createGain(); o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(40, t + .12); e.gain.setValueAtTime(.4, t); e.gain.exponentialRampToValueAtTime(.001, t + .15); o.connect(e).connect(master); o.start(t); o.stop(t + .2); }
function chirp() { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), e = ac.createGain(); o.type = 'sine'; const f = rr(2400, 3600); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.5, t + .09); o.frequency.exponentialRampToValueAtTime(f * .9, t + .18); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(.07, t + .03); e.gain.exponentialRampToValueAtTime(.0005, t + .22); o.connect(e).connect(master); o.start(t); o.stop(t + .25); }
function scrape(ms = 400) { if (!ac) return; if (ms >= 380 && playSfx('door_slide', .6)) return; noiseFilter.frequency.value = 400; noiseGain.gain.value = .3; setTimeout(() => { noiseGain.gain.value = 0; }, ms); }

/* 합성 효과음 (WebAudio): 발소리 · 풀벌레/새 · 전구 딸깍 · 윙 소리 */
/* 소리 파일: tools/make_sounds.py 가 수식으로 만든다 (외부 음원 없음) */
const SFX = {}; let ambSrc = null, ambGain = null;
async function loadSfx() {
  if (!ac) return; for (const n of ['key_turn', 'gate_creak', 'lock_click', 'ambience', 'step_wood1', 'step_wood2', 'broom', 'rag', 'duster', 'glass_wipe', 'spray', 'furniture_drag', 'door_slide', 'water', 'step_dirt1', 'step_dirt2']) { if (SFX[n]) continue; try { SFX[n] = await ac.decodeAudioData(await (await fetch(`../assets/sfx/${n}.wav`)).arrayBuffer()); } catch { /* 파일이 없으면 합성음으로 대신 */ } }
}
function playSfx(n, vol = .8, delay = 0) { if (!ac || !SFX[n]) return false; const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = SFX[n]; g.gain.value = vol; src.connect(g).connect(master); src.start(ac.currentTime + delay); return true; }
function startAmbience() { if (!ac || !SFX.ambience || ambSrc) return; ambSrc = ac.createBufferSource(); ambGain = ac.createGain(); ambSrc.buffer = SFX.ambience; ambSrc.loop = true; ambGain.gain.value = .0001; ambSrc.connect(ambGain).connect(master); ambSrc.start(); }
// 문지르는 동안만 들리는 반복음. 파일이 아직 없으면 false 를 돌려 합성음이 대신한다
const LOOPS = {}; let dragSndUntil = 0;
const RUB = { floor: 'broom', wood: 'rag', cloth: 'rag', glass: 'glass_wipe', paper: 'duster', web: 'duster' };
function loopVoices(name, vol) {
  if (name && SFX[name] && !LOOPS[name]) { const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = SFX[name]; s.loop = true; g.gain.value = 0; s.connect(g).connect(master); s.start(); LOOPS[name] = g; }
  for (const n in LOOPS) { const g = LOOPS[n].gain; g.value += ((n === name ? vol : 0) - g.value) * .22; }
  return !!(name && LOOPS[name]);
}
/* 배경음악: 파일이 커서 통째로 풀지 않고 흘려 듣는다 */
let bgm = null, bgmGain = null;
function startBgm() {
  if (bgm || !ac) return; bgm = new Audio('../assets/sfx/bgm.m4a'); bgm.loop = true; bgmGain = ac.createGain(); bgmGain.gain.value = 0;
  ac.createMediaElementSource(bgm).connect(bgmGain).connect(master); bgm.play().catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) { bgm?.pause(); ac.suspend(); } else { ac.resume(); bgm?.play().catch(() => {}); } });
addEventListener('pointerup', () => { if (!ac) return; if (ac.state !== 'running') ac.resume(); if (bgm?.paused && !document.hidden) bgm.play().catch(() => {}); });
let stepAcc = 0, stepAlt = 0;
function noiseBurst(dur, f, q, g, type = 'bandpass', f2 = null) {
  if (!ac) return; const t = ac.currentTime, n = Math.floor(ac.sampleRate * dur), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ac.createBufferSource(); src.buffer = b; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur); fl.Q.value = q;
  const e = ac.createGain(); e.gain.value = g; src.connect(fl).connect(e).connect(master); src.start(t);
}
function footstep() {
  if (!ac) return; stepAlt ^= 1; const court = courtK > .5;
  if (playSfx((court ? 'step_dirt' : 'step_wood') + (stepAlt + 1), court ? .5 : .55)) return;
  noiseBurst(.11, court ? 700 : 260 + stepAlt * 40, 1.2, court ? .1 : .16, 'lowpass');
  if (!court) { tone(95 + stepAlt * 12, .1, .09, 'sine'); if (Math.random() < .3) noiseBurst(.05, 1800, 3, .04); }
}
function bulbClick() { if (!ac) return; tone(1400, .08, .03, 'square'); setTimeout(() => tone(900, .06, .05, 'square'), 50); }
function bulbHum() { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), e = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = 100; e.gain.setValueAtTime(.0001, t); e.gain.exponentialRampToValueAtTime(.03, t + .08); e.gain.exponentialRampToValueAtTime(.0001, t + 1.2); o.connect(e).connect(master); o.start(t); o.stop(t + 1.3); }
function poof() { noiseBurst(.25, 1500, .6, .12, 'bandpass', 500); }
function cricket() { if (!ac) return; const t0 = ac.currentTime, f = rr(4300, 5000), n = 3 + Math.floor(Math.random() * 3), vol = .012 + .03 * courtK; for (let i = 0; i < n; i++) { const o = ac.createOscillator(), e = ac.createGain(), t = t0 + i * .085; o.type = 'sine'; o.frequency.value = f; e.gain.setValueAtTime(.0001, t); e.gain.exponentialRampToValueAtTime(vol, t + .01); e.gain.exponentialRampToValueAtTime(.0001, t + .06); o.connect(e).connect(master); o.start(t); o.stop(t + .07); } }
function dawnBird() { if (!ac || courtK < .3) return; const t = ac.currentTime; for (let i = 0; i < 3; i++) { const o = ac.createOscillator(), e = ac.createGain(), tt = t + i * .18, f = rr(2200, 3200); o.frequency.setValueAtTime(f, tt); o.frequency.exponentialRampToValueAtTime(f * 1.35, tt + .1); e.gain.setValueAtTime(.0001, tt); e.gain.exponentialRampToValueAtTime(.05, tt + .02); e.gain.exponentialRampToValueAtTime(.0001, tt + .14); o.connect(e).connect(master); o.start(tt); o.stop(tt + .16); } }
/* 배경음악: 잔잔한 오음음계 퉁김(가야금 느낌)이 드문드문 이어지고, 전구가 켜질수록 음이 많아지고 따뜻해진다 */
const PENTA = [220, 261.63, 293.66, 329.63, 392, 440, 523.25]; let bgmI = 2;
function pluck(f, g, dur) { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), o2 = ac.createOscillator(), e = ac.createGain(), lp = ac.createBiquadFilter(); o.type = 'triangle'; o2.type = 'sine'; o.frequency.value = f; o2.frequency.value = f * 2.003; lp.type = 'lowpass'; lp.frequency.setValueAtTime(2600, t); lp.frequency.exponentialRampToValueAtTime(500, t + dur); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + .012); e.gain.exponentialRampToValueAtTime(.0006, t + dur); o.connect(lp); o2.connect(lp); lp.connect(e).connect(master); o.start(t); o2.start(t); o.stop(t + dur + .1); o2.stop(t + dur + .1); }
function bgmTick() {
  if (!started || !ac || filmOpen || demoOn || document.hidden) return;
  const lit = W.rooms.filter(r => r.lightOn).length, warm = lit / W.rooms.length;
  bgmI = Math.max(0, Math.min(PENTA.length - 1, bgmI + [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)]));
  pluck(PENTA[bgmI], .05 + .03 * warm, 3.2);
  if (Math.random() < .25 + .5 * warm) setTimeout(() => pluck(PENTA[Math.max(0, bgmI - 2)], .035, 3.6), 420 + Math.random() * 500);
  if (Math.random() < .12) pluck(PENTA[0] / 2, .06, 5);
}
(function bgmLoop() { bgmTick(); setTimeout(bgmLoop, 2600 + Math.random() * 2800); })();
setInterval(() => { if (started && ac && !filmOpen) { if (Math.random() < .8) cricket(); if (Math.random() < .12) dawnBird(); } }, 1900);

/* ============ 자막·팁 ============ */
let capT = 0, tipT = 0;
function caption(text, ms = 5200) { const el = $('cap'); el.textContent = text; el.classList.add('show'); clearTimeout(capT); capT = setTimeout(() => el.classList.remove('show'), ms); }
function tip(text, ms = 2200) { const el = $('tip'); if (el.textContent !== text) el.textContent = text; el.classList.add('show'); clearTimeout(tipT); tipT = setTimeout(() => el.classList.remove('show'), ms); }

/* ============ 닦기 ============ */
function pickClean() {
  ray.setFromCamera({ x: ptr.ndcX, y: ptr.ndcY }, camera);
  const hits = ray.intersectObjects(W.cleanables.filter(c => !c.finished && !c.hidden && c.mesh.visible).map(c => c.mesh), false);
  if (!hits.length) return null; const cl = W.cleanables.find(c => c.mesh === hits[0].object); return { cl, uv: hits[0].uv, dist: hits[0].distance, point: hits[0].point };
}
// 이 자리에 아직 닦지 않은 먼지가 남아 있는가 (이미 닦은 바닥을 쓸어도 먼지 더미가 생기지 않게)
function dirtAt(cl, uv) {
  if (cl.finished) return false; const GN = cl.GN, gx = Math.min(GN - 1, Math.max(0, Math.floor(uv.x * GN))), gy = Math.min(GN - 1, Math.max(0, Math.floor((1 - uv.y) * GN))), k = gy * GN + gx;
  return !!cl.active[k] && !cl.cleared[k];
}
// 한 면이 깨끗해졌을 때: 반짝임 · 맑은 소리 · 방이 얼마나 정리됐는지
let surfaceN = 0;
function surfaceDone(cl, p) {
  const r = cl.room, before = r.taskList.filter(t => t.done).length;
  updateTasks(); if (!surfaceN++) stats.log('tutorial', { step: 'first_clean', result: 'done' });
  if (p) for (let k = 0; k < 34; k++) emit(p.x + rr(-.45, .45), Math.max(.05, p.y + rr(-.35, .45)), p.z + rr(-.45, .45), rr(-.1, .1), rr(.08, .34), rr(-.1, .1), rr(.9, 1.9), [1, .84, .5], .6);
  if (r.taskList.filter(t => t.done).length === before) { const f = PENTA[surfaceN % 5 + 2]; tone(f, .12, 1.4); setTimeout(() => tone(f * 1.5, .08, 1.6), 110); }
  const result = `깨끗해졌다 · 이 방 ${Math.round(r.prog * 100)}%`;
  if (TUT[tutIdx]?.ev === 'clean' && !tutLock) tutEvent('clean', result);
  else tip(result, 2200);
  lastGain = performance.now();
}
function erase(cl, uv, eff, at) {
  // 길잡이는 누른 시간과 프레임 수가 아니라 surfaceDone에서만 청소 성공을 인정한다.
  const x = uv.x * cl.c.width, y = (1 - uv.y) * cl.c.height, r = cl.px * cl.brushM * (BR[tool] || 1), ctx = cl.ctx, GN = cl.GN;
  const a = Math.pow(eff, 1.3);
  ctx.globalCompositeOperation = 'destination-out'; ctx.lineCap = ctx.lineJoin = 'round';
  // 화면이 느린 기기에서는 한 프레임에 손이 멀리 간다. 그 사이도 닦은 것으로 이어 준다
  const seg = cl.last && Math.hypot(cl.last.x - x, cl.last.y - y) < r * 40 ? [cl.last.x, cl.last.y, x, y] : [x, y, x, y];
  for (const [wd, al] of [[2.1, .3], [1.6, .55], [1.1, 1]]) { ctx.globalAlpha = al * a; ctx.lineWidth = r * wd; ctx.beginPath(); ctx.moveTo(seg[0], seg[1]); ctx.lineTo(seg[2], seg[3]); ctx.stroke(); }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  const n = Math.max(1, Math.ceil(Math.hypot(seg[2] - seg[0], seg[3] - seg[1]) / (r * .5)));
  for (let i = 0; i <= n; i++) {
    const px = lerp(seg[0], seg[2], i / n), py = lerp(seg[1], seg[3], i / n);
    for (let gy = 0; gy < GN; gy++) for (let gx = 0; gx < GN; gx++) {
      const k = gy * GN + gx; if (cl.cleared[k] || !cl.active[k]) continue;
      if (Math.hypot((gx + .5) * cl.c.width / GN - px, (gy + .5) * cl.c.height / GN - py) < r * 1.05) { cl.prog[k] += eff * .36; if (cl.prog[k] >= 1) { cl.cleared[k] = true; cl.done++; } }
    }
  }
  cl.last = { x, y }; cl.frac = cl.done / cl.total; cl.dirty = true;
  if (cl.frac >= (cl.doneFrac || DONE_FRAC) && !cl.finished) { finishClean(cl); surfaceDone(cl, at); }
  if (noiseFilter) noiseFilter.frequency.value = sndFreq[cl.type] ?? 2400;
}


/* ============ 입자: 먼지 · 스프레이 · 햇살 속 먼지 ============ */
const dotTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.5, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const PN = 700, pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 4), pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN), pMax = new Float32Array(PN), pA = new Float32Array(PN), pRGB = new Float32Array(PN * 3);
const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 4));
const pts = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: .055, map: dotTex, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true }));
pts.frustumCulled = false; scene.add(pts); let pHead = 0;
function emit(x, y, z, vx, vy, vz, life, rgb, a0) { const i = pHead; pHead = (pHead + 1) % PN; pPos.set([x, y, z], i * 3); pVel.set([vx, vy, vz], i * 3); pLife[i] = pMax[i] = life; pA[i] = a0; pRGB.set(rgb, i * 3); }
function puff(p, type, n = 2) {
  // 먼지: 가볍게 떠올라 옆으로 퍼지다 천천히 가라앉는다. 크고 밝은 점이 팡 튀지 않게 낮고 흐리게
  if (type === 'floor') {
    for (let k = 0; k < n + 2; k++) emit(p.x + rr(-.09, .09), Math.max(.02, p.y + rr(-.01, .03)), p.z + rr(-.09, .09), rr(-.28, .28), rr(-.02, .09), rr(-.28, .28), rr(1.3, 2.6), [.63, .59, .51], .3);
    return;
  }
  const c = type === 'web' ? [.85, .85, .82] : type === 'glass' ? [.8, .82, .8] : [.6, .55, .47];
  for (let k = 0; k < n; k++) emit(p.x + rr(-.05, .05), p.y + rr(-.03, .05), p.z + rr(-.05, .05), rr(-.16, .16), rr(.02, .16), rr(-.16, .16), rr(1.1, 2.2), c, .34);
}
function updateParticles(dt) {
  for (let i = 0; i < PN; i++) {
    if (pLife[i] <= 0) { pCol[i * 4 + 3] = 0; continue; }
    pLife[i] -= dt; const u = Math.max(0, pLife[i] / pMax[i]);
    pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
    pVel[i * 3] *= 1 - dt * 1.4; pVel[i * 3 + 1] = pVel[i * 3 + 1] * (1 - dt * 1.4) - dt * .05; pVel[i * 3 + 2] *= 1 - dt * 1.4;
    pCol[i * 4] = pRGB[i * 3]; pCol[i * 4 + 1] = pRGB[i * 3 + 1]; pCol[i * 4 + 2] = pRGB[i * 3 + 2]; pCol[i * 4 + 3] = pA[i] * Math.sin(Math.min(1, u) * Math.PI * .5);
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}
// 햇살 속에 떠다니는 먼지
const MN = 360, mPos = new Float32Array(MN * 3), mSeed = [];
for (let i = 0; i < MN; i++) { const r = W.rooms[i % W.rooms.length]; mPos.set([rr(r.x0 + .3, r.x1 - .3), rr(.3, 2.3), rr(r.z0 + .3, r.z1 - .3)], i * 3); mSeed.push([rr(0, 6.28), rr(.2, .6), r]); }
const mGeo = new THREE.BufferGeometry(); mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
const mMat = new THREE.PointsMaterial({ size: .028, map: dotTex, color: 0xc8d4ea, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
const motes = new THREE.Points(mGeo, mMat); motes.frustumCulled = false; scene.add(motes);
function updateMotes(dt, now) {
  const t = now * .0003;
  for (let i = 0; i < MN; i++) {
    const s = mSeed[i], r = s[2];
    let vx = Math.sin(t * 2 + s[0]) * .02, vz = Math.cos(t * 2 + s[0]) * .02;
    if (r.open > .05) { const w = r.open * .16; if (r.winSide === 'north') vz -= w; else if (r.winSide === 'south') vz += w; else if (r.winSide === 'west') vx -= w; else vx += w; }
    mPos[i * 3] += vx * dt; mPos[i * 3 + 1] += (Math.cos(t * 3 + s[0] * 2) * .015 - .008 * s[1]) * dt * 3; mPos[i * 3 + 2] += vz * dt;
    if (mPos[i * 3 + 1] < .15) mPos[i * 3 + 1] = 2.3;
    mPos[i * 3] = clamp(mPos[i * 3], r.x0 + .2, r.x1 - .2); mPos[i * 3 + 2] = clamp(mPos[i * 3 + 2], r.z0 + .2, r.z1 - .2);
  }
  mGeo.attributes.position.needsUpdate = true;
  const openAny = W.rooms.reduce((s, r) => s + r.open, 0) / W.rooms.length;
  mMat.opacity = clamp(.16 + openAny * .38, 0, .55);
}

/* ============ 벌레 스프레이 · 휴지 ============ */
const nearRay = (b, rad, far = 4) => { const d2 = ray.ray.distanceSqToPoint(b.mesh.position); return d2 < rad * rad && b.mesh.position.distanceTo(ray.ray.origin) < far; };
function killBug(b, how) {
  b.alive = false; b.squash = 0; const m = b.mesh;
  if (how === 'spray' && b.needsDisposal) { b.belly = true; m.rotation.x = Math.PI; }
  else if (b.kind === 'fly') { m.scale.set(1.6, .15, 1.6); m.position.y = .02; }
  else if (b.kind === 'ant') { m.scale.set(1.5, .2, 1.2); }
  else { m.scale.set(1.5, .2, 1.5); m.position.y = Math.max(.012, m.position.y); }
}
function updateSpray(dt) {
  ray.setFromCamera({ x: ptr.ndcX, y: ptr.ndcY }, camera);
  const o = ray.ray.origin, d = ray.ray.direction;
  for (let k = 0; k < 4; k++) emit(o.x + d.x * .6 + rr(-.04, .04), o.y + d.y * .6 - .1 + rr(-.03, .03), o.z + d.z * .6 + rr(-.04, .04), d.x * 3 + rr(-.5, .5), d.y * 3 + rr(-.5, .5) - .2, d.z * 3 + rr(-.5, .5), rr(.35, .7), [.85, .98, .9], .55);
  for (const b of W.bugs) {
    if (!b.alive) continue; const dist = b.mesh.position.distanceTo(o);
    if (dist > 3.4 || ray.ray.distanceSqToPoint(b.mesh.position) > Math.pow(.14 + dist * .07, 2)) continue;
    b.poison = (b.poison || 0) + dt; b.dirT = Math.min(b.dirT || 0, .1);
    if (b.poison > (b.minor ? .35 : .9)) { killBug(b, 'spray'); tone(220, .08, .25, 'sawtooth'); if (!b.minor) tip(`${bugRemaining(b.room)}마리 남았다 — 죽은 벌레는 휴지(8)로 싸서 버리자`, 2800); }
  }
}
const tissues = [];
function tissueUse() {
  ray.setFromCamera({ x: ptr.ndcX, y: ptr.ndcY }, camera);
  const corpse = W.bugs.find(b => !b.alive && b.needsDisposal && !b.disposed && b.mesh.visible && nearRay(b, .25));
  if (corpse) {
    corpse.disposed = true; corpse.mesh.visible = false;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 9, 7), new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 1 })); ball.scale.setScalar(.02); ball.position.copy(corpse.mesh.position); ball.position.y = Math.max(.04, ball.position.y); scene.add(ball);
    tissues.push({ mesh: ball, t: 0 }); noiseFilter && (noiseFilter.frequency.value = 6000); scrape(160); tone(500, .06, .12, 'triangle');
    const n = bugRemaining(corpse.room); tip(n ? `휴지에 싸서 버렸다 · 남은 벌레 ${n}` : '휴지에 싸서 버렸다 · 이 방은 조용하다', 2200);
    return;
  }
  if (W.bugs.some(b => b.alive && b.needsDisposal && nearRay(b, .25))) tip('아직 살아 있다. 스프레이(7)부터 뿌리자', 2000);
  else tip('싸서 버릴 게 없다. 죽은 벌레 위에서 눌러 보자', 1800);
}
function updateTissues(dt) {
  for (let i = tissues.length - 1; i >= 0; i--) {
    const s = tissues[i]; s.t += dt; const m = s.mesh;
    if (s.t < .3) m.scale.setScalar(.02 + s.t * .15);
    else { const u = (s.t - .3) / .6; m.position.lerp(tmpV.set(camera.position.x + Math.sin(yaw) * -.5 + .3, camera.position.y - .7, camera.position.z - Math.cos(yaw) * .5), Math.min(1, dt * 7)); m.scale.setScalar(Math.max(.001, .065 * (1 - u))); if (u >= 1) { scene.remove(m); tissues.splice(i, 1); } }
  }
}
const tmpV = new THREE.Vector3();

/* ============ 손 · 파리채 ============ */
let drag = null;
function floorPoint() { ray.setFromCamera({ x: ptr.ndcX, y: ptr.ndcY }, camera); const o = ray.ray.origin, d = ray.ray.direction; if (d.y > -.01) return null; const t = -o.y / d.y; return new THREE.Vector3(o.x + d.x * t, 0, o.z + d.z * t); }
function furnOfContainer(c) { return W.furniture.find(f => { let o = c.pickRoots[0]; while (o) { if (o === f.group) return true; o = o.parent; } return false; }); }
function handPick() {
  ray.setFromCamera({ x: ptr.ndcX, y: ptr.ndcY }, camera);
  const roots = [...W.junk.filter(j => !j.taken).map(j => j.mesh), ...W.props.map(p => p.mesh), ...W.memories.filter(m => m.revealed && !m.taken).map(m => m.mesh), ...W.furniture.filter(f => f.movable).map(f => f.group), ...W.doors.flatMap(d => d.panels.map(p => p.g)), ...W.windows.map(s => s.group), ...W.containers.flatMap(c => c.pickRoots), ...W.items.filter(i => !i.taken && i.mesh.visible).map(i => i.mesh), ...W.basins.map(b => b.mesh), ...W.sockets.map(s => s.mesh), ...(W.exitGate ? [W.exitGate] : []), ...(W.bulbCrate && W.bulbCrate.revealed && !W.bulbCrate.taken ? [W.bulbCrate.mesh] : [])];
  const hits = ray.intersectObjects(roots, true);
  const isOv = o => W.cleanables.some(cl => cl.mesh === o);
  const refOf = h => { let o = h.object; while (o && !o.userData.ref) o = o.parent; return o && o.userData.ref; };
  for (const pass of [0, 1]) for (const h of hits) {
    if (pass === 0 && isOv(h.object)) continue; const r0 = refOf(h); if (!r0 || h.distance >= 4.2) continue;
    // 가구 안의 물건(보석함·잡동사니·기억 조각)은 가구보다 우선
    if (r0.type === 'furn' || r0.type === 'container') { const hi = hits.find(k => { const q = refOf(k); return q && ((q.type === 'item' && !q.o.taken && q.o.mesh.visible) || q.type === 'prop' || (q.type === 'memory' && q.o.revealed && !q.o.taken) || (q.type === 'junk' && !q.o.taken)) && k.distance < h.distance + 1.2 && k.distance < 4.2; }); if (hi) return { ref: refOf(hi), point: hi.point, dist: hi.distance }; }
    // 가구 앞면의 덧칠 판·장식 판이 문보다 앞에 있어도, 같은 가구의 문·뚜껑이 바로 뒤에 있으면 그쪽(열기)을 우선
    if (r0.type === 'furn') { const hc = hits.find(k => { const q = refOf(k); return q && q.type === 'container' && k.distance < h.distance + .6 && furnOfContainer(q.o) === r0.o; }); if (hc) return { ref: refOf(hc), point: hc.point, dist: hc.distance }; }
    return { ref: r0, point: h.point, dist: h.distance };
  }
  return null;
}
function overlapsOther(f, x, z) {
  for (const c of W.colliders) { if (c === f.col || c.off) continue; if (x + f.hw > c.x0 && x - f.hw < c.x1 && z + f.hd > c.z0 && z - f.hd < c.z1) return true; }
  return false;
}
// 포인터가 가리키는 놓을 자리: 다른 가구의 윗면이면 그 높이, 아니면 바닥
function surfaceAt(excl) {
  ray.setFromCamera({ x: ptr.ndcX, y: ptr.ndcY }, camera);
  const roots = W.furniture.filter(f => f !== excl && !f.wall).map(f => f.group);
  const nv = new THREE.Vector3();
  let best = null, d0 = null;
  for (const h of ray.intersectObjects(roots, true)) {
    if (h.distance > 5.5) break; if (!h.face || (h.object.material && h.object.material.visible === false)) continue;
    if (d0 === null) d0 = h.distance; else if (h.distance > d0 + .4) break;
    nv.copy(h.face.normal).transformDirection(h.object.matrixWorld);
    if (nv.y > .6 && h.point.y > .12 && h.point.y < 1.4 && (!best || h.point.y > best.y)) best = { x: h.point.x, y: h.point.y, z: h.point.z, top: true };
  }
  if (best) return best;
  const p = floorPoint(); return p ? { x: p.x, y: 0, z: p.z, top: false } : null;
}
const HOUSE = { x0: Math.min(...W.rooms.map(r => r.x0)) - .3, x1: Math.max(...W.rooms.map(r => r.x1)) + .3, z0: Math.min(...W.rooms.map(r => r.z0)) - .3, z1: Math.max(...W.rooms.map(r => r.z1)) + .3 };
const pointBlocked = (x, z, r = .12) => W.colliders.some(c => !c.off && x + r > c.x0 && x - r < c.x1 && z + r > c.z0 && z - r < c.z1);
function dragStep() {
  if (!drag) return; if (drag.f) furnMove(); else objMove();
}
function objMove() {
  const o = drag.o, s = surfaceAt(null); if (!s || Math.hypot(s.x - player.x, s.z - player.z) > 5) return;
  const nx = clamp(s.x + drag.ox, HOUSE.x0, HOUSE.x1), nz = clamp(s.z + drag.oz, HOUSE.z0, HOUSE.z1);
  if (!s.top && pointBlocked(nx, nz)) return;
  if (Math.hypot(nx - drag.sx, nz - drag.sz) > .04) drag.moved = true;
  o.mesh.position.set(nx, s.y, nz);
  if (drag.basin) { const r = roomAt(nx, nz); if (r) drag.basin.room = r; }
}
function rotateHeld() {
  if (!drag) return; tutEvent('rotate');
  if (drag.f) {
    const f = drag.f; const nhw = f.hd, nhd = f.hw; const p = f.group.position;
    if (f.group.position.y < .05 && overlapsOther({ col: f.col, hw: nhw, hd: nhd }, p.x, p.z)) { tip('돌릴 자리가 없다', 1200); return; }
    f.group.rotation.y += Math.PI / 2; f.hw = nhw; f.hd = nhd; drag.moved = true;
    f.col.x0 = p.x - f.hw; f.col.x1 = p.x + f.hw; f.col.z0 = p.z - f.hd; f.col.z1 = p.z + f.hd;
    if (f.ao) f.ao.scale.set(f.hd / f.hw || 1, f.hw / f.hd || 1, 1);
  } else { drag.o.mesh.rotation.y += Math.PI / 4; drag.moved = true; }
  scrape(140);
}
function holdFurniture(f,open=null) {
  const {x:sx,z:sz}=f.group.position;
  const dx=sx-player.x,dz=sz-player.z;
  const distance=Math.hypot(dx,dz);
  if(distance>3.4)return;
  drag={f,open,sx,sz,moved:false,distance,angle:Math.atan2(-dx,-dz)-yaw,
        px:player.x,pz:player.z,initialYaw:yaw,mx:ptr.x,my:ptr.y,room:roomAt(sx,sz)};
}
function furnMove() {
  const f=drag.f, pos=f.group.position, gx=pos.x,gz=pos.z,gy=pos.y;
  const mx=lockedView()?0:(ptr.x-drag.mx)/innerHeight;
  const my=lockedView()?0:(ptr.y-drag.my)/innerHeight;
  if(!drag.moved && Math.hypot(mx,my)<.006 && Math.hypot(player.x-drag.px,player.z-drag.pz)<.01 && Math.abs(yaw-drag.initialYaw)<.008)return;
  const room=drag.room;
  if(roomAt(player.x,player.z)!==room || Math.hypot(gx-player.x,gz-player.z)>3.55){
    drag=null;
    return;
  }
  const a=yaw+drag.angle, distance=drag.distance;
  const scale=2*Math.max(1.6,distance)*Math.tan(camera.fov*Math.PI/360);
  const nx=clamp(player.x-Math.sin(a)*distance+scale*(mx*Math.cos(yaw)+my*Math.sin(yaw)),room.x0+f.hw+.04,room.x1-f.hw-.04);
  const nz=clamp(player.z-Math.cos(a)*distance+scale*(my*Math.cos(yaw)-mx*Math.sin(yaw)),room.z0+f.hd+.04,room.z1-f.hd-.04);
  const hitsPlayer=(x,z)=>Math.abs(player.x-x)<f.hw+R_PLAYER && Math.abs(player.z-z)<f.hd+R_PLAYER;
  const riders = [...W.junk.filter(j => !j.taken && j.mesh.position.y > .05 && Math.abs(j.mesh.position.x - gx) < f.hw + .05 && Math.abs(j.mesh.position.z - gz) < f.hd + .05).map(j => j.mesh), ...W.props.filter(p => p.mesh.position.y > .05 && Math.abs(p.mesh.position.x - gx) < f.hw + .05 && Math.abs(p.mesh.position.z - gz) < f.hd + .05).map(p => p.mesh), ...W.items.filter(i => i.detached && !i.taken && i.mesh.position.y > .05 && Math.abs(i.mesh.position.x - gx) < f.hw + .05 && Math.abs(i.mesh.position.z - gz) < f.hd + .05).map(i => i.mesh), ...W.basins.filter(b => b.mesh.position.y > .05 && Math.abs(b.mesh.position.x - gx) < f.hw && Math.abs(b.mesh.position.z - gz) < f.hd).map(b => b.mesh), ...W.furniture.filter(q => q !== f && !q.wall && q.group.position.y > .05 && Math.abs(q.group.position.x - gx) < f.hw + .05 && Math.abs(q.group.position.z - gz) < f.hd + .05).map(q => q.group)];
  // Sweep along both axes. Allow initially flush furniture to slide out of wall trim.
  const free=(x,z)=>!hitsPlayer(x,z) && !W.colliders.some(c=>{
    if(c===f.col||c.off)return false;
    const depth=(u,v)=>Math.max(0,Math.min(u+f.hw-c.x0,c.x1-u+f.hw,v+f.hd-c.z0,c.z1-v+f.hd));
    const next=depth(x,z);
    return next>0 && next>depth(pos.x,pos.z)+1e-7;
  });
  const steps=Math.max(1,Math.ceil(Math.hypot(nx-gx,nz-gz)/.025));
  for(let j=0;j<steps;j++){
    const x=pos.x+(nx-gx)/steps,z=pos.z+(nz-gz)/steps;
    if(free(x,pos.z))pos.x=x;
    if(free(pos.x,z))pos.z=z;
  }
  f.col.off=false;
  const dx = f.group.position.x - gx, dz = f.group.position.z - gz, dy = f.group.position.y - gy;
  if (dx || dz || dy) { riders.forEach(r => r.position.add(new THREE.Vector3(dx, dy, dz))); if (f.ao) { f.ao.position.set(f.group.position.x, .011, f.group.position.z); f.ao.visible = f.group.position.y < .05; } if (SFX.furniture_drag) dragSndUntil = performance.now() + 160; else scrape(120); drag.moved = true; }
  f.col.x0 = f.group.position.x - f.hw; f.col.x1 = f.group.position.x + f.hw; f.col.z0 = f.group.position.z - f.hd; f.col.z1 = f.group.position.z + f.hd;
  if (Math.hypot(f.group.position.x - f.home.x, f.group.position.z - f.home.z) > .55 && !f.moved) { f.moved = true; revealUnder(f); }
}
function revealUnder(f) {
  f.room.moved++;
  if (f.under) { f.under.hidden = false; f.under.mesh.visible = true; }
  for (let i = 0; i < (Math.random() < .4 ? 2 : 1); i++) W.addBug({ kind: 'roach', room: f.room, pos: new THREE.Vector3(f.home.x + rr(-f.hw, f.hw), .012, f.home.z + rr(-f.hd, f.hd)) });
  caption(`${f.name} 밑에서 뭔가 후다닥 지나갔다. 스프레이(7)를 들어 보자.`, 4500); chime(300);
}
function takeJunk(j) { lastGain = performance.now(); j.taken = true; j.t = 0; thump(); tip(`치웠다 ${j.room.junkDone()}/${j.room.junkTotal}`, 1200); }
const bugRemaining = r => W.bugs.filter(b => b.room === r && !b.minor && (b.needsDisposal ? !b.disposed : b.alive)).length;
function swat() {
  ray.setFromCamera({ x: ptr.ndcX, y: ptr.ndcY }, camera); thump();
  let best = null, bd = 1e9;
  for (const b of W.bugs) { if (!b.alive) continue; const d2 = ray.ray.distanceSqToPoint(b.mesh.position); const rad = b.kind === 'fly' ? .14 : .17; if (d2 < rad * rad && d2 < bd && b.mesh.position.distanceTo(ray.ray.origin) < 6) { bd = d2; best = b; } }
  if (best && best.kind === 'roach' && Math.random() < .55) { best.boost = 1.4; best.dirT = 0; tip('빗맞았다! 바퀴는 빨라요. 스프레이(7)가 낫겠다', 2400); return; }
  if (best) { killBug(best, 'swat'); tone(900, .1, .15, 'square'); if (!best.minor) tip(best.needsDisposal ? `${bugRemaining(best.room)}마리 남았다 — 휴지(8)로 치우자` : `${bugRemaining(best.room)}마리 남았다`, 2200); }
}
W.rooms.forEach(r => { r.junkDone = () => W.junk.filter(j => j.room === r && j.taken).length; });


/* ============ 걸레 때 · 세숫대야 · 먼지 더미 · 열리는 가구 · 가방 ============ */
const rag = { dirt: 0 };
const bag = []; let modalKind = 'memory';
let modalAt = 0; // 카드를 연 클릭이 그대로 카드를 닫아 버리지 않게 (최소 300ms)
let bulbsHeld = 0, filmPlayed = false, filmOpen = false, filmTimer = null;
const DONE_FRAC = .8; // 이만큼 닦이면 '다 닦음'. 구석 몇 칸이 안 지워져 끝내 못 끝내는 일이 없게(거울·작은 물건)
const readyItem = it => it.cl.finished || it.cl.frac >= (it.cl.doneFrac || DONE_FRAC);
const cleanOK = id => { const k = W.byId[id]; return k.finished || k.frac >= (k.doneFrac || DONE_FRAC); };
function renderBag() {
  const el = $('bag'); const total = W.memories.length + W.items.length, got = W.memories.filter(x => x.taken).length + W.items.filter(x => x.taken).length;
  el.innerHTML = `<div><b>🎒 가방</b>${bag.map(i => `<span class="bi" title="${i.name}">${i.icon}</span>`).join('')}</div><small>이야기 조각 ${got} / ${total} · 전구 ${bulbsHeld}개</small>`;
}
renderBag();
const basinHit = () => { ray.setFromCamera({ x: ptr.ndcX, y: ptr.ndcY }, camera); const h = ray.intersectObjects(W.basins.map(b => b.mesh), true)[0]; return h && h.distance < 4.5 ? h : null; };
const waterC = new THREE.Color(0x6fa3b8), murkC = new THREE.Color(0x6a5a3e);
function washRag(h) {
  let o = h.object; while (o && !(o.userData.ref && o.userData.ref.type === 'basin')) o = o.parent; const b = o.userData.ref.o;
  if (rag.dirt < .06) { tip('걸레는 아직 깨끗하다', 1400); return; }
  b.murk = Math.min(1, b.murk + rag.dirt * .3); b.water.material.color.copy(waterC).lerp(murkC, b.murk);
  const p = b.mesh.position; for (let k = 0; k < 26; k++) emit(p.x + rr(-.15, .15), .12, p.z + rr(-.15, .15), rr(-.5, .5), rr(.6, 1.5), rr(-.5, .5), rr(.4, .8), [.62, .8, .9], .6);
  rag.dirt = 0; if (ac && !playSfx('water', .7)) { noiseFilter.frequency.value = 1800; noiseGain.gain.value = .35; setTimeout(() => { noiseGain.gain.value = 0; }, 450); } tone(420, .06, .2, 'sine');
  tip(b.murk > .7 ? '걸레를 빨았다. 물이 많이 탁해졌다' : '걸레를 빨았다. 물이 탁해졌다', 2000);
}
function basinClick(b) {
  const now = performance.now();
  if (b._clickTime && now - b._clickTime < 650) removeBasin(b);
  else { b._clickTime = now; tip('끌어서 옮기고, 한 번 더 클릭하면 세숫대야를 치운다', 1600); }
}
function removeBasin(b, quiet) {
  const i = W.basins.indexOf(b); if (i >= 0) W.basins.splice(i, 1);
  if (W.scene) W.scene.remove(b.mesh);
  if (!quiet) tip('세숫대야 치웠다', 1200);
}
function updateBasinBtn() {
  const btn = $('basinBtn'); if (!btn) return;
  btn.classList.toggle('on', placingBasin);
  btn.textContent = placingBasin ? '세숫대야 놓는 중 (취소)' : '세숫대야 놓기';
  if (cursorEl) cursorEl.querySelector('.ic').textContent = placingBasin ? '🪣' : toolById(tool).icon;
}
function placeBasinFromClick() {
  const p = floorPoint(); if (!p) { tip('방 안 바닥을 눌러 세숫대야를 놓자', 1600); return; }
  const room = roomAt(player.x, player.z);
  if (p.x < room.x0 - 1.2 || p.x > room.x1 + 1.2 || p.z < room.z0 - 1.2 || p.z > room.z1 + 1.2) {
    tip('방 안 바닥을 눌러 세숫대야를 놓자', 1800); return;
  }
  const x = clamp(p.x, room.x0 + .32, room.x1 - .32), z = clamp(p.z, room.z0 + .32, room.z1 - .32);
  if (Math.hypot(x - player.x, z - player.z) > 4.5) { tip('방 안 바닥을 눌러 세숫대야를 놓자', 1800); return; }
  const ex = W.basins.find(bb => bb.room === room); if (ex) removeBasin(ex, true);
  const b = W.addBasin(room, x, z);
  placingBasin = false; setTool('hand'); updateBasinBtn();
  if (b) { tip('세숫대야를 놓았다. 걸레(3)로 눌러 빨거나 손(1)으로 두 번 눌러 치우자', 2600); chime(440); }
}
function spawnBasin() {
  const room = roomAt(player.x, player.z);
  const existing = W.basins.find(bb => bb.room === room); if (existing) removeBasin(existing, true);
  const x = clamp(player.x - Math.sin(yaw) * 0.9, room.x0 + 0.35, room.x1 - 0.35);
  const z = clamp(player.z - Math.cos(yaw) * 0.9, room.z0 + 0.35, room.z1 - 0.35);
  const b = W.addBasin(room, x, z);
  if (b) tip('세숫대야 놓았다. 걸레(3)로 눌러 빨자', 1800);
  return b;
}
// 먼지 더미: 바닥에 번진 먼지 자국 + 보슬보슬한 먼지 뭉치 + 먼지 섬유
const dustMoundTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * Math.PI * 2, rad = Math.pow(Math.random(), .7) * 86, px = 128 + Math.cos(a) * rad, py = 128 + Math.sin(a) * rad * .82;
    const r = 14 + Math.random() * 34, g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, `rgba(${150 + Math.random() * 35 | 0},${136 + Math.random() * 30 | 0},${112 + Math.random() * 24 | 0},${.12 + Math.random() * .2})`);
    g.addColorStop(.55, 'rgba(126,115,96,.09)'); g.addColorStop(1, 'rgba(126,115,96,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2);
  }
  for (let i = 0; i < 640; i++) {
    const a = Math.random() * Math.PI * 2, rad = Math.sqrt(Math.random()) * 95, px = 128 + Math.cos(a) * rad, py = 128 + Math.sin(a) * rad * .84;
    x.fillStyle = Math.random() < .45 ? `rgba(60,52,42,${.1 + Math.random() * .32})` : `rgba(236,226,204,${.1 + Math.random() * .28})`;
    const s = .6 + Math.random() * 2.2; x.fillRect(px, py, s, s);
  }
  x.strokeStyle = 'rgba(214,203,180,.45)'; x.lineWidth = 1;
  for (let i = 0; i < 44; i++) { const px = 50 + Math.random() * 156, py = 70 + Math.random() * 116, l = 4 + Math.random() * 15, a = Math.random() * 6.28; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const pileGrainTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#c9bfab'; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2200; i++) {
    const v = Math.random(); x.fillStyle = v < .5 ? `rgba(72,62,48,${.12 + Math.random() * .3})` : `rgba(245,236,216,${.1 + Math.random() * .28})`;
    x.fillRect(Math.random() * 128, Math.random() * 128, .7 + Math.random() * 2.1, .7 + Math.random() * 2.1);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
})();
const pileFiberMat = new THREE.MeshStandardMaterial({ color: 0xd2c8b4, roughness: 1 });
const pileDecalMat = new THREE.MeshBasicMaterial({ map: dustMoundTex, transparent: true, opacity: .9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
// 먼지는 덩어리가 아니라 보송한 가루다: 알파가 부드러운 가루 판을 여러 겹 포개 솜털처럼 쌓는다
const dustPuffTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 60); gr.addColorStop(0, 'rgba(176,166,148,.5)'); gr.addColorStop(.6, 'rgba(176,166,148,.2)'); gr.addColorStop(1, 'rgba(176,166,148,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    const a = Math.random() * 6.283, r = Math.pow(Math.random(), .8) * 58, px = 64 + Math.cos(a) * r, py = 64 + Math.sin(a) * r, f = 1 - r / 62;
    x.fillStyle = Math.random() < .42 ? `rgba(92,84,70,${(.1 + Math.random() * .3) * f})` : `rgba(236,228,210,${(.14 + Math.random() * .36) * f})`;
    const s = .7 + Math.random() * 2.2; x.fillRect(px, py, s, s);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const dustPuffMat = new THREE.MeshStandardMaterial({ map: dustPuffTex, color: 0xd6ccb8, transparent: true, depthWrite: false, roughness: 1 });
function makePileMesh() {
  const g = new THREE.Group();
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(.82, .82), pileDecalMat); decal.rotation.x = -Math.PI / 2; decal.position.y = .003; decal.renderOrder = 1; g.add(decal);
  for (let k = 0; k < 8; k++) {
    const sz = (.46 - k * .03) * rr(.9, 1.15), o = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), dustPuffMat);
    o.rotation.set(-Math.PI / 2 + rr(-.12, .12), 0, rr(0, 6.28)); o.position.set(rr(-.05, .05), .006 + k * .007, rr(-.05, .05)); o.renderOrder = 2 + k; g.add(o);
  }
  for (let k = 0; k < 24; k++) {
    const o = new THREE.Mesh(new THREE.BoxGeometry(.0017, .0017, rr(.02, .058)), pileFiberMat); o.position.set(rr(-.18, .18), .011 + rr(0, .018), rr(-.15, .15)); o.rotation.set(rr(-.18, .18), rr(0, 3.14), rr(-.18, .18)); g.add(o);
  }
  return g;
}
const piles = [];
function depositPile(p, eff) {
  const room = roomAt(p.x, p.z); let s = piles.find(q => !q.taken && q.room === room && Math.hypot(q.x - p.x, q.z - p.z) < .55);
  if (!s) {
    if (piles.filter(q => !q.taken && q.room === room).length >= 10) return;
    const g = makePileMesh(); g.position.set(p.x, 0, p.z); g.visible = false; scene.add(g); s = { x: p.x, z: p.z, amt: 0, mesh: g, room, taken: false, t: 0 }; piles.push(s);
  }
  s.amt = Math.min(1, s.amt + .05 * eff); s.x += (p.x - s.x) * .1; s.z += (p.z - s.z) * .1; s.mesh.position.set(s.x, 0, s.z); s.mesh.scale.setScalar(.55 + s.amt * .72); s.mesh.visible = s.amt > .12;
}
function collectPile(quiet) {
  const fp = floorPoint(); if (!fp) return; const s = piles.filter(q => !q.taken && q.amt > .12).sort((a, b) => Math.hypot(a.x - fp.x, a.z - fp.z) - Math.hypot(b.x - fp.x, b.z - fp.z))[0];
  if (!s || Math.hypot(s.x - fp.x, s.z - fp.z) > .5) { if (!quiet) tip('빗자루(2)로 먼지를 쓸어 모은 뒤, 그 위에서 눌러 보자', 2200); return; }
  poof(); s.taken = true; s.t = 0; for (let k = 0; k < 20; k++) emit(s.x + rr(-.12, .12), .06, s.z + rr(-.12, .12), rr(-.35, .35), rr(.25, .8), rr(-.35, .35), rr(.8, 1.5), [.66, .6, .5], .48);
  scrape(220); tone(300, .06, .15, 'triangle'); const left = piles.filter(q => q.room === s.room && !q.taken && q.amt > .12).length; tip(left ? `쓰레받기에 담았다 · 더미 ${left}개 남음` : '쓰레받기에 담았다', 1800);
}
function updatePiles(dt) { for (const s of piles) { if (!s.taken || !s.mesh.visible) continue; s.t += dt; const k = Math.max(.02, 1 - dt * 9); s.mesh.scale.x *= k; s.mesh.scale.z *= k; s.mesh.scale.y *= Math.max(.3, 1 - dt * 3); if (s.t > .4) s.mesh.visible = false; } }
// 열리는 가구 · 물건
function openContainer(c) {
  c.open = true; c.inner.forEach(id => { const k = W.byId[id]; k.hidden = false; k.mesh.visible = !k.finished; }); c.items.forEach(i => { if (!i.taken) i.mesh.visible = true; });
}
function detachItem(it) {
  if (it.detached) return; it.detached = true; it.cl.detached = true;
  scene.attach(it.mesh); it.mesh.attach(it.cl.mesh);
}
function closeContainer(c) {
  c.open = false; scrape(300); chime(300);
  c.inner.forEach(id => { const k = W.byId[id]; if (k && !k.detached) k.mesh.visible = false; }); c.items.forEach(i => { if (!i.detached) i.mesh.visible = false; });
}
function tryOpenContainer(c) {
  if (c.open) { closeContainer(c); return; }
  if (!c.gate.every(cleanOK)) { tip('겉이 아직 더럽다. 먼지털이(4)로 털고 걸레(3)로 닦자', 2800); return; }
  if (c.needKey && !bag.some(i => i.id === c.needKey)) { tip('잠겨 있다. 맞는 열쇠가 어딘가에 있을 것이다', 2800); return; }
  if (c.needKey) { const k = bag.findIndex(i => i.id === c.needKey); bag.splice(k, 1); renderBag(); tone(900, .1, .2, 'square'); }
  openContainer(c); scrape(500); chime(360); caption(c.openLine, 5000);
}
function takeItem(it) {
  if (it.lid && !it.opened) { it.opened = true; chime(420); caption('뚜껑을 열었다. 안에 비녀와 가락지, 접힌 쪽지가 있다. 한 번 더 눌러 가방에 넣자.', 5000); return; }
  it.taken = true; it.mesh.visible = false; bag.push(it); renderBag(); chime(620);
  const st = STORY.items[it.id]; modalAt = performance.now(); $('mKick').textContent = '가방에 넣었다'; $('mTitle').textContent = `${st.icon} ${st.title}`; $('mBody').innerHTML = st.text.map(t => `<p>${t}</p>`).join('');
  modalKind = 'item'; modalOpen = true; $('modal').classList.add('show');
}

/* ============ 포인터 ============ */
// museum-guard first-person controls. Keep free cursor input for menus and touch.
const lookLimit = 1.22, RUBS = ['broom', 'rag', 'duster', 'glass'];
let freeAim = false, lockFails = 0, edgeLook = 0;   // freeAim 은 V 로 직접 고른 자유 커서
// 마우스 잠금은 Esc 직후나 다른 사이트에 끼운 창에서 거절될 수 있다. 다음 클릭에서 다시 시도하고, 두 번 거절되면 끌어서 둘러보게 둔다.
let lockAsk = 0;
function lockFailed(){ if(!lockAsk)return; lockAsk=0; lockFails++; if(lockFails===1)tip('벽이나 빈 곳을 끌면 둘러볼 수 있어요 · Q / E 로도 돌아요',4200); }
document.addEventListener('pointerlockerror',lockFailed);
function askLock(){
  lockAsk=1;
  try { Promise.resolve(canvas.requestPointerLock()).catch(lockFailed); } catch { lockFailed(); }
}
const lockedView = () => document.pointerLockElement === canvas;
const canLook = () => started && !ended && !modalOpen && !filmOpen && !mapOpen && !demoOn;
function centerAim() {
  setPtr({clientX:innerWidth/2,clientY:innerHeight/2});
  ptr.speed = 0;
}
function turnView(dx,dy) {
  if (!canLook() || window.__noPan) return;
  const scale = .0024 * SET.sens;
  yaw -= dx * scale;
  pitch = clamp(pitch - dy * scale,-lookLimit,lookLimit);
  tutLook += Math.abs(dx * scale);
  ptr.speed = Math.hypot(dx,dy);
  camera.rotation.set(pitch,yaw,0);
  camera.updateMatrixWorld();
  ray.setFromCamera({x:ptr.ndcX,y:ptr.ndcY},camera);
  if (drag) dragStep();
}
function releaseView(){
  if (lockedView()) document.exitPointerLock();
}
document.addEventListener('pointerlockchange',()=>{
  if (lockedView()) { lockAsk=0; lockFails=0; edgeLook=0; centerAim(); return; }
  ptr.down=false;
  drag=null;
  cursorEl.classList.remove('down');
  for(const c of W.cleanables)c.last=null;
});
addEventListener('resize',()=>{if(lockedView())centerAim()});
let lookDrag=null;
function cancelHold(){
  lookDrag=null;
  drag=null;
  ptr.down=false;
  cursorEl.classList.remove('down');
}
addEventListener('blur',()=>{cancelHold();releaseView()});
canvas.addEventListener('pointercancel',cancelHold);
document.addEventListener('mousemove',e=>{
  if(lockedView())turnView(e.movementX,e.movementY);
});
canvas.addEventListener('contextmenu',e=>e.preventDefault());
canvas.addEventListener('pointermove',e=>{
  if(lockedView())return;
  if(lookDrag){if(e.pointerId===lookDrag.id){turnView((e.clientX-lookDrag.x)*2.4,(e.clientY-lookDrag.y)*2.4);lookDrag.x=e.clientX;lookDrag.y=e.clientY;}return;}
  if(e.buttons & 2){turnView(e.movementX,e.movementY);return;}
  setPtr(e);
  { const u=e.clientX/innerWidth; edgeLook = e.pointerType!=='mouse'||!e.isTrusted ? 0 : u<.05 ? -.8 : u>.95 ? .8 : 0; }
  if(drag)dragStep();
});
document.addEventListener('pointerleave',()=>{edgeLook=0});
canvas.addEventListener('pointerleave',()=>{edgeLook=0});
canvas.addEventListener('pointerdown', e => {
  if (!started || modalOpen || ended || filmOpen || e.button !== 0) return;
  if (e.isTrusted && e.pointerType === 'mouse' && canLook() && !lockedView() && !freeAim && lockFails < 2 && canvas.requestPointerLock && !window.__noPan) {
    // The capture click should not move furniture or spend a consumable.
    askLock();
    if (!RUBS.includes(tool)) { lookDrag = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }   // 잠금이 거절돼도 이 끌기부터 바로 시점이 돈다
  }
  if (lockedView()) centerAim(); else setPtr(e);
  initAudio(); ac && ac.resume(); ptr.down = true; cursorEl.classList.add('down'); if (!lockAsk) try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  if (placingBasin) { placeBasinFromClick(); return; }
  if (tool === 'swat') { swat(); return; }
  if (tool === 'tissue') { tissueUse(); return; }
  if (tool === 'pan') { collectPile(false); return; }
  if (tool === 'rag') { const bh = basinHit(); if (bh) { washRag(bh); return; } }
  if (tool !== 'hand') return;
  const h = handPick(); if (!h) { if (!lockedView()) lookDrag = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; } const { ref } = h; if (demoOn && ref.type !== 'furn') return;
  if (ref.type === 'junk') { const p = floorPoint() || h.point; drag = { o: ref.o, ox: ref.o.mesh.position.x - p.x, oz: ref.o.mesh.position.z - p.z, sx: ref.o.mesh.position.x, sz: ref.o.mesh.position.z, moved: false, junk: ref.o }; }
  else if (ref.type === 'memory') takeMemory(ref.o);
  else if (ref.type === 'door') tryOpenDoor(ref.o);
  else if (ref.type === 'container') {
    const fu = furnOfContainer(ref.o);
    if (fu && fu.movable) holdFurniture(fu,ref.o);
    else tryOpenContainer(ref.o);
  }
  else if (ref.type === 'item') { const it = ref.o; detachItem(it); const p = floorPoint() || h.point; drag = { o: it, ox: it.mesh.position.x - p.x, oz: it.mesh.position.z - p.z, sx: it.mesh.position.x, sz: it.mesh.position.z, moved: false, item: it }; }
  else if (ref.type === 'prop') { const p = floorPoint() || h.point; drag = { o: ref.o, ox: ref.o.mesh.position.x - p.x, oz: ref.o.mesh.position.z - p.z, sx: ref.o.mesh.position.x, sz: ref.o.mesh.position.z, moved: false }; }
  else if (ref.type === 'basin') {
    const b = ref.o, p = floorPoint() || h.point; drag = { o: b, basin: b, ox: b.mesh.position.x - p.x, oz: b.mesh.position.z - p.z, sx: b.mesh.position.x, sz: b.mesh.position.z, moved: false };
  }
  else if (ref.type === 'window') tryOpenWindow(ref.o.room);
  else if (ref.type === 'exitGate') openExitPrompt();
  else if (ref.type === 'socket') useSocket(ref.o);
  else if (ref.type === 'bulbCrate') takeBulbCrate();
  else if (ref.type === 'furn') { tutEvent('drag'); holdFurniture(ref.o); }
});
addEventListener('pointerup', e => { if(e.target?.closest?.('#touchPads'))return; if(e.button > 0)return; lookDrag = null; ptr.down = false; if (drag && drag.o && !drag.moved) { if (drag.junk) takeJunk(drag.junk); else if (drag.basin) basinClick(drag.basin); else if (drag.item) { if (readyItem(drag.item)) takeItem(drag.item); else tip('먼저 먼지를 닦아야 가방에 넣을 수 있다 · 끌면 옮길 수 있다', 2000); } } if (drag && drag.open && Math.hypot(drag.f.group.position.x - drag.sx, drag.f.group.position.z - drag.sz) < .03) tryOpenContainer(drag.open); drag = null; cursorEl.classList.remove('down'); W.cleanables.forEach(c => { c.last = null; }); });

/* ============ 방 · 할 일 ============ */
W.rooms.forEach(r => {
  r.taskList = [
    ...r.tasks.map(t => ({ ...t, kind: 'clean', w: t.group === 'window' ? 2 : 1 })),
    { key: 'piles', name: '먼지 더미 쓰레받기로 담기', kind: 'piles', w: .6, line: '쓸어 모은 먼지가 쓰레받기에 담겼다. 몇 해치가 이만큼이다.' },
    ...(W.items.some(i => i.room === r && i.req) ? [{ key: 'items', name: '찾은 물건 닦아 가방에 넣기', kind: 'items', w: 1.2, line: '가방이 조금 묵직해졌다. 이야기가 하나 늘었다.' }] : []),
    ...(W.junk.some(j => j.room === r) ? [{ key: 'junk', name: '잡동사니 치우기 (손)', kind: 'junk', w: .8, line: '쓰레기 자루가 가득 찼다. 바닥이 한결 넓어 보인다.' }] : []),
    ...(W.furniture.some(f => f.room === r && f.movable) ? [{ key: 'move', name: '가구 옮겨 밑 닦기 (손)', kind: 'move', w: .6, line: '가구를 비키니 그 밑에는 몇 해치 먼지가 있었다.' }] : []),
    ...(W.bugs.some(b => b.room === r && !b.minor) ? [{ key: 'bugs', name: '벌레 잡고 휴지로 치우기', kind: 'bugs', w: .8, line: '집이 조용해졌다. 이제 정말 비어 있는 집이다.' }] : []),
    ...(W.bulbCrate && r.id === 'gwang' ? [{ key: 'bulbs', name: '쓸 만한 전구 챙기기 (손)', kind: 'bulbs', w: 1, line: '쓸 만한 전구를 챙겼다. 방마다 천장에 하나씩 달아 불을 켜면 된다.' }] : []),
  ];
  r.taskList.forEach(t => { t.done = false; t.f = 0; });
});
function taskFrac(r, t) {
  if (t.kind === 'clean') { const ids = (r.groups[t.group] || []).map(i => W.byId[i]).filter(c => !c.hidden || c.gate); if (!ids.length) return 1; return ids.reduce((s, c) => s + (c.finished ? 1 : Math.min(1, c.frac / DONE_FRAC)), 0) / ids.length; }
  if (t.kind === 'piles') {
    const fl = (r.groups.floor || []).map(i => W.byId[i]).filter(c => !c.hidden), floorOK = fl.every(c => c.finished || c.frac >= DONE_FRAC);
    const rem = piles.filter(p => p.room === r && !p.taken && p.amt > .12).length, got = piles.filter(p => p.room === r && p.taken).length;
    if (!floorOK) return Math.min(.9, got / (got + rem + 3)); return rem ? got / (got + rem) : 1;
  }
  if (t.kind === 'items') { const its = W.items.filter(i => i.room === r && i.req); return its.length ? its.filter(i => i.taken).length / its.length : 1; }
  if (t.kind === 'junk') return r.junkTotal ? r.junkDone() / r.junkTotal : 1;
  if (t.kind === 'move') return Math.min(1, r.moved / r.moveNeed);
  if (t.kind === 'bulbs') return W.bulbCrate?.taken ? 1 : 0;
  const all = W.bugs.filter(b => b.room === r && !b.minor), dead = all.filter(b => b.needsDisposal ? b.disposed : !b.alive).length;
  if (r.moved < r.moveNeed) return Math.min(.99, dead / (all.length + 2));
  return all.length ? dead / all.length : 1;
}
// 할 일마다 어떤 도구를 쓰면 되는지 그림으로 붙인다
const KIND_TOOL = { piles: '🥄', items: '🧽', junk: '🖐️', move: '🖐️', bugs: '🧴', bulbs: '🖐️' };
const toolIcon = (r, t) => t.kind === 'clean' ? [...new Set((r.groups[t.group] || []).map(i => toolById(BEST[W.byId[i].type]).icon))].slice(0, 2).join('') : KIND_TOOL[t.kind] || '';
let hudRoom = null, hudEls = [];
function renderTasks(r) {
  hudRoom = r; const el = $('tasks'); el.innerHTML = `<div class="rn">${r.name}</div>`; hudEls = [];
  for (const t of r.taskList) { const d = document.createElement('div'); d.className = 't' + (t.done ? ' done' : ''); d.innerHTML = `<span class="d">✓</span><span class="tl">${toolIcon(r, t)}</span><b>${t.name}</b><i></i>`; el.appendChild(d); hudEls.push(d); }
}
function finishClean(cl, silent) { if (cl.finished) return; cl.finished = true; cl.fade = silent ? 0 : 1; if (silent) { cl.mesh.visible = false; cl.mesh.material.opacity = 0; } }
function revealBulbCrate() {
  const c = W.bulbCrate; if (!c || c.revealed) return; c.revealed = true; c.mesh.visible = true;
  caption('곡식 자루를 비키자 낡은 상자가 나왔다. 안에 전구가 한 뭉치 들어 있다. 손(1)으로 챙기자.', 6200); chime(540);
}
function takeBulbCrate() {
  const c = W.bulbCrate; if (!c || c.taken) return; c.taken = true; c.mesh.visible = false; bulbsHeld = 7; renderBag(); chime(620);
  caption('쓸 만한 전구 일곱 개를 챙겼다. 이제 방마다 천장 소켓에 하나씩 달고 불을 켜자.', 6800);
}
function useSocket(so) {
  const r = so.room;
  if (!r.bulbInstalled) {
    if (bulbsHeld <= 0) { tip('전구가 없다. 광에서 전구 상자를 챙기자.', 2600); return; }
    bulbClick(); bulbsHeld--; r.bulbInstalled = true; r.bulbMesh.visible = true; r.lightOn = false; renderBag(); tone(520, .08, .2, 'triangle');
    tip(`${r.name} 천장에 전구를 달았다. 한 번 더 눌러 불을 켜자.`, 2800);
    return;
  }
  r.lightOn = !r.lightOn;
  if (r.lightOn) {
    bulbClick(); bulbHum(); chime(660); tip(`${r.name}의 불이 켜졌다.`, 1800); stats.room(r);
    queueEnding();
  } else { tone(300, .06, .15, 'sine'); tip('불을 껐다.', 1200); }
}
function updateTasks(silent = false) {
  for (const r of W.rooms) {
    if (r.id === 'gwang' && r.moved >= r.moveNeed) revealBulbCrate();
    let s = 0, w = 0;
    for (const t of r.taskList) {
      const f = t.done ? 1 : taskFrac(r, t); t.f = f; s += t.w * f; w += t.w;
      if (!t.done && f >= .999) {
        t.done = true;
        if (t.kind === 'clean') (r.groups[t.group] || []).forEach(i => finishClean(W.byId[i], silent));
        if (!silent) { chime(480 + r.taskList.filter(x => x.done).length * 60); caption(t.line); }
      }
    }
    r.prog = s / w;
    if (!r.complete && r.taskList.every(t => t.done)) { r.complete = true; revealMemory(r, silent); if (!silent) roomDone(r); }
  }
  if (hudRoom) hudRoom.taskList.forEach((t, i) => { const d = hudEls[i]; if (!d) return; d.classList.toggle('done', t.done); d.querySelector('i').textContent = t.done || t.f <= 0 ? '' : ` ${Math.round(Math.min(1, t.f) * 100)}%`; });
}
function roomDone(r) {
  [392, 493.88, 587.33, 783.99].forEach((f, i) => setTimeout(() => tone(f, .13, 2.4), 260 + i * 170));
  const el = $('roomname'); el.innerHTML = `${r.name}<small>정리를 마쳤다</small>`; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 3600);
  for (let k = 0; k < 120; k++) emit(rr(r.x0 + .4, r.x1 - .4), rr(.2, 2.1), rr(r.z0 + .4, r.z1 - .4), rr(-.06, .06), rr(.04, .2), rr(-.06, .06), rr(2, 4.5), [1, .82, .48], .5);
}
// 이 방에서 아직 남은 곳 가운데 가장 가까운 것 — 한참 진전이 없을 때 알려 준다
function nextSpot(r, preferred) {
  const shut = id => W.containers.find(c => c.room === r && !c.open && (c.inner.includes(id) || c.items.some(i => i.id === id)));   // 아직 닫힌 가구 안에 있는 것은 그 가구를 가리킨다
  const list = [], add = (t, p, icon) => list.push({ t, icon, x: p.x, z: p.z, d: Math.hypot(p.x - player.x, p.z - player.z) });
  for (const t of r.taskList) {
    if (t.done) continue;
    if (t.kind === 'clean') { for (const i of r.groups[t.group] || []) { const c = W.byId[i], box = !c.finished && c.hidden && shut(i); if (box) add(t, box.pickRoots[0].getWorldPosition(new THREE.Vector3()), '🖐️'); if (!c.finished && !c.hidden && c.mesh.visible) add(t, c.mesh.getWorldPosition(new THREE.Vector3()), toolById(BEST[c.type]).icon); } }
    else if (t.kind === 'junk') W.junk.filter(j => j.room === r && !j.taken).forEach(j => add(t, j.mesh.position, '🖐️'));
    else if (t.kind === 'piles') piles.filter(p => p.room === r && !p.taken && p.amt > .12).forEach(p => add(t, p, '🥄'));
    else if (t.kind === 'move') W.furniture.filter(f => f.room === r && f.movable && !f.moved).forEach(f => add(t, f.group.position, '🖐️'));
    else if (t.kind === 'bugs') W.bugs.filter(b => b.room === r && !b.minor && !b.disposed && (b.alive || b.needsDisposal)).forEach(b => add(t, b.mesh.position, b.alive ? (b.kind === 'roach' ? '🧴' : '🪰') : '🧻'));
    else if (t.kind === 'items') W.items.filter(i => i.room === r && i.req && !i.taken).forEach(i => { const box = shut(i.id); if (box || i.mesh.visible) add(t, (box ? box.pickRoots[0] : i.mesh).getWorldPosition(new THREE.Vector3()), box || i.cl.finished ? '🖐️' : '🧽'); });
  }
  list.sort((a, b) => a.d - b.d);
  if (!preferred) return list[0];
  const sameTool = list.filter(s => s.icon === preferred);
  return sameTool.find(s => bearingTo(s.x, s.z) === '앞') || sameTool[0] || list[0];
}
const spotBtn = $('spotBtn');
let seeking = false;
function setSeeking(on) {
  seeking = on;
  spotAt = 0; spotText = '';
  spotBtn.setAttribute('aria-pressed', String(on));
  spotBtn.textContent = LANG === 'en' ? (on ? 'Hide hint' : 'Find spots') : LANG === 'zh' ? (on ? '关闭提示' : '找遗漏') : (on ? '힌트 닫기' : '남은 곳');
}
spotBtn.addEventListener('pointerdown', e => e.stopPropagation());
spotBtn.addEventListener('click', e => {
  e.stopPropagation();
  if (started && !modalOpen && !ended && tutIdx < 0) setSeeking(!seeking);
});
function manualSpot(r) {
  if (!spotAt || performance.now() - spotAt > 350) {
    spotAt = performance.now();
    const s = nextSpot(r, toolById(tool)?.icon);
    const tr = x => window.__lang?.tr(x) || x;
    spotText = s ? [s.t.name, bearingTo(s.x,s.z), TOOLS.find(o=>o.icon===s.icon)?.name || s.icon].map(tr).join(' · ')
      : tr('청소 목록');
  }
  return spotText;
}
let lastGain = 0, spotAt = 0, spotText = '';
setSeeking(false);
function spotHint(r) {
  const now = performance.now(); if (now - lastGain < 16000 || r.isCourt) { spotAt = 0; return ''; }
  if (now - spotAt > 500) { spotAt = now; const s = nextSpot(r); spotText = s ? `남은 곳 — ${s.t.name} · ${bearingTo(s.x, s.z)} · ${s.icon}` : ''; }
  return spotText;
}
function revealMemory(r, silent) {
  const m = r.memory; if (!m || m.revealed) return; m.revealed = true; m.mesh.visible = true;
  { m.mesh.updateWorldMatrix(true, false); const p = m.mesh.getWorldPosition(new THREE.Vector3()); const host = W.furniture.find(f => f.movable && Math.abs(p.x - f.group.position.x) < f.hw + .05 && Math.abs(p.z - f.group.position.z) < f.hd + .05 && p.y > .2); if (host && m.mesh.parent !== host.group) { m.mesh.userData.keep = true; host.group.attach(m.mesh); } }
  if (!silent) setTimeout(() => caption(`어디선가 희미한 빛이 난다. ${m.place} 쪽. 손(1)으로 집어 보자.`, 6200), 2500);
}
// 기억 조각이 플레이어 시점에서 어느 쪽인지 (앞·오른쪽·왼쪽·뒤)
function bearingTo(x, z) {
  const dx = x - player.x, dz = z - player.z, l = Math.hypot(dx, dz) || 1;
  const right = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / l;
  const fwd = (-dx * Math.sin(yaw) - dz * Math.cos(yaw)) / l;
  const a = Math.atan2(right, fwd) * 180 / Math.PI;
  if (Math.abs(a) <= 40) return '앞';
  if (a > 140 || a < -140) return '뒤';
  return Math.abs(a) < 75 ? (a > 0 ? '오른쪽 앞' : '왼쪽 앞') : (a > 0 ? '오른쪽 뒤' : '왼쪽 뒤');
}
function takeMemory(m) {
  modalKind = 'memory'; modalAt = performance.now(); if (!memOrder.includes(m.room.id)) memOrder.push(m.room.id); $('mKick').textContent = '기억 조각'; m.taken = true; m.mesh.visible = false; m.light.intensity = 0; renderBag(); const r = m.room; r.memoryTaken = true; chime(520);
  const st = STORY.memory[r.id]; $('mTitle').textContent = `${st.icon} ${st.title}`; $('mBody').innerHTML = st.text.map(t => `<p>${t}</p>`).join('');
  modalOpen = true; $('modal').classList.add('show');
  if (r.door) r.door.locked = false;
  if (r.id === 'bueok' && W.courtDoor && W.courtDoor.locked) { W.courtDoor.locked = false; setTimeout(() => { caption('대청 남쪽 장지문의 빗장이 풀린 것 같다. 문을 열면 마당이 보일 것이다.', 6500); tip('대청 남쪽 문 — 마당으로 나갈 수 있다', 4000); }, 6500); }
  tutEvent('memory');
}
$('modal').addEventListener('click', () => {
  if (!window.__noModalGuard && performance.now() - modalAt < 300) return;
  $('modal').classList.remove('show'); modalOpen = false; const r = roomAt(player.x, player.z); if (modalKind === 'item') { if (bag.length && bag[bag.length - 1].id === 'brass_key') caption('안방 반닫이의 자물쇠. 돌아가서 열어 보자.', 5200); return; }
  if (r.door) caption(STORY.doorOpen[r.id], 6000); else caption('창호를 손(1)으로 열어 새벽 바람을 들이자.', 6000);
});
function tryOpenDoor(d) {
  if (d.open) {   // 열린 문은 다시 닫을 수 있다(문턱 위에 서 있으면 못 닫는다)
    const inWay = d.axis === 'z' ? Math.abs(player.x - d.x) < .5 && Math.abs(player.z - d.z) < 1.0 : Math.abs(player.z - d.z) < .5 && Math.abs(player.x - d.x) < 1.0;
    if (inWay) { tip('문턱 위에서는 닫을 수 없다', 1600); return; }
    d.open = false; d.col.off = false; scrape(420); playSfx('lock_click', .55); return;
  }
  if (d.locked) { tip(d.court ? '이 문은 아직 열리지 않는다. 안채 방들을 더 정리해 보자.' : '아직 이 방에서 할 일이 남았다. 기억 조각을 찾아야 문이 열린다.', 2600); return; }
  d.open = true; d.col.off = true; scrape(500); chime(400); playSfx('lock_click', .7); tutEvent('door');
  if (d.court) setTimeout(() => caption('문턱 너머로 새벽 마당이 보인다. 감나무와 장독대, 우물. 나가 보자.', 6000), 900);
}
function syncCourtPass(r) {
  if (r && r.courtPassCols) r.courtPassCols.forEach(c => { c.off = !!(r.openTarget > 0); });
}
function openExitPrompt() {
  window.__game?.save?.();
  playSfx('gate_creak', .75);
  modalOpen = true;
  $('exitModal').classList.add('show');
}
let wentOut = false;   // 대문으로 나와 시작 화면에 있는 동안: 방은 그대로 살아 있다
$('exitNo')?.addEventListener('click', e => {
  e.stopPropagation();
  $('exitModal').classList.remove('show');
  modalOpen = false;
});
$('exitYes')?.addEventListener('click', e => {
  e.stopPropagation();
  window.__game?.save?.();
  $('exitModal').classList.remove('show');
  modalOpen = false;
  started = false;
  document.body.classList.add('titleMode'); $('start').classList.add('live'); wentOut = true;
  drawStart([roomAt(player.x, player.z).name, `정리한 방 ${W.rooms.filter(r => r.complete).length}/7`, `집의 온기 ${warmPct}%`]);
  $('start').style.display = '';
  requestAnimationFrame(() => { $('start').style.opacity = '1'; });
});
function tryOpenWindow(r) {
  if (r.openTarget) { r.openTarget = 0; syncCourtPass(r); chime(330); scrape(380); return; }
  r.openTarget = 1; syncCourtPass(r); chime(620);
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
  let wx = cx, wz = cz;
  if (r.winSide === 'north') { wx = cx; wz = r.z0 + .25; } else if (r.winSide === 'south') { wx = cx; wz = r.z1 - .25; }
  else if (r.winSide === 'west') { wx = r.x0 + .25; wz = cz; } else { wx = r.x1 - .25; wz = cz; }
  for (let k = 0; k < 90; k++) {
    const ox = r.winSide === 'north' || r.winSide === 'south' ? rr(-1.2, 1.2) : rr(-.15, .15);
    const oz = r.winSide === 'west' || r.winSide === 'east' ? rr(-1.2, 1.2) : rr(-.15, .15);
    const vx = r.winSide === 'west' ? rr(-1.4, -.3) : r.winSide === 'east' ? rr(.3, 1.4) : rr(-.4, .4);
    const vz = r.winSide === 'north' ? rr(-1.4, -.3) : r.winSide === 'south' ? rr(.3, 1.4) : rr(-.4, .4);
    emit(wx + ox, rr(.5, 2.1), wz + oz, vx, rr(-.05, .25), vz, rr(1.2, 2.8), [.74, .72, .66], .42);
  }
  for (let i = 0; i < 3; i++) setTimeout(chirp, 1100 + i * rr(700, 1400));
  caption('창호를 여니 새벽의 찬 바람이 방 안으로 들어와 묵은 먼지를 밀어낸다. 방이 한결 맑아진 기분이다.', 5200);
}
let endQueued = false;
let photoReq = false;
const memOrder = []; // 기억 조각을 주운 방 순서 — 끝 장면이 플레이어가 걸어온 길을 불러온다
function endGame() {
  if (endQueued) return; endQueued = true; stats.ending();
  ended = true;
  const rn = id => (STORY.enter[id] || id).split('.')[0];
  const recall = [];
  if (memOrder.length) recall.push(STORY.ending.recallFirst.replace('{room}', rn(memOrder[0])));
  if (memOrder.length > 1) recall.push(STORY.ending.recallLast.replace('{room}', rn(memOrder[memOrder.length - 1])));
  for (const it of bag) { const s = STORY.items[it.id]; if (s && STORY.ending.recallItem[it.id]) recall.push(STORY.ending.recallItem[it.id]); }
  const lines = [...STORY.ending.lines, ...(bag.length >= 3 && STORY.ending.extra ? STORY.ending.extra : []), ...recall];
  $('endTitle').textContent = STORY.ending.title; $('endBody').innerHTML = lines.map(l => `<p>${l}</p>`).join(''); $('endFoot').textContent = STORY.ending.foot; $('end').classList.add('show');
}
const FILM = [
  { img: '../assets/memory/mem1.jpg', cap: '새벽이면 마당을 가로질러 할머니 방으로 뛰어갔다.' },
  { img: '../assets/memory/mem2.jpg', cap: '할머니는 늘 가장 높은 곳에 전구를 달아 주셨다.' },
  { img: '../assets/memory/mem3.jpg', cap: '여름밤 대청마루에서는 식구들이 둘러앉아 수박을 먹었다.' },
  { img: '../assets/memory/mem4.jpg', cap: '책상 한쪽 전구 아래에서 나는 내일의 숙제를 적었다.' },
  { img: '../assets/memory/mem5.jpg', cap: '그리고 지금, 이 집은 그 기억을 그대로 안고 서 있다.' },
];
let endingTimer;
function queueEnding() {
  clearTimeout(endingTimer);
  const ready = () => allRoomsLit(W.rooms);
  if (ready()) endingTimer = setTimeout(() => {
    if (ready() && !ended) startMemoryFilm();
  }, 1800);
}
function startMemoryFilm() {
  if (filmPlayed || filmOpen) return; filmPlayed = true; ended = true;
  playFilm(FILM, '어린 시절의 기억', 5600, () => setTimeout(() => endGame(), 800));
}
let filmIdx = 0, filmT0 = 0, filmRaf = 0;
let filmEnd = null, filmBarText = '클릭하면 건너뛰기', filmSfx = null;
function playFilm(frameList, titleText, each, onEnd, sfx) {
  filmOpen = true; filmEnd = onEnd; filmSfx = sfx || null;
  const stage = $('filmStage'); stage.innerHTML = ''; $('filmTitle').textContent = titleText;
  const FILM = frameList;
  for (const f of FILM) { const d = document.createElement('div'); d.className = 'frame'; d.style.backgroundImage = `url(${f.img})`; stage.appendChild(d); }
  const frames = [...stage.children], cap = $('filmCap'), title = $('filmTitle');
  $('film').classList.add('show'); title.classList.add('on');
  let idx = 0; const total = FILM.length;
  const show = i => {
    frames.forEach((el, k) => { el.classList.toggle('on', k === i); if (k === i) { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; } });
    cap.textContent = FILM[i].cap; cap.classList.add('on'); filmSfx && filmSfx(i); filmIdx = i; filmT0 = performance.now();
  };
  if (FILM.anim) { frames.forEach(el => { el.style.display = 'none'; }); startFilmCanvas(FILM, each); }
  show(0);
  filmTimer = setInterval(() => {
    idx++; if (idx >= total) { clearInterval(filmTimer); filmTimer = null; endFilm(); return; }
    cap.classList.remove('on'); setTimeout(() => show(idx), 450);
  }, each);
  setTimeout(() => { cap.classList.remove('on'); title.classList.remove('on'); }, each - 900);
}
function endFilm() {
  if (!filmOpen) return; filmOpen = false; if (filmTimer) { clearInterval(filmTimer); filmTimer = null; }
  $('film').classList.remove('show'); $('filmCap').classList.remove('on'); $('filmTitle').classList.remove('on');
  cancelAnimationFrame(filmRaf); const fc = $('filmCanvas'); fc && fc.remove();
  const cb = filmEnd; filmEnd = null; cb && cb();
}
$('film').addEventListener('click', endFilm);
$('end').addEventListener('click', () => location.reload());

/* ============ 벌레 AI ============ */
function updateBugs(dt, now) {
  for (const b of W.bugs) {
    const m = b.mesh, r = b.room;
    if (!b.alive) { b.squash += dt; if (b.belly && m.userData.legs) m.userData.legs.scale.z = 1 + Math.sin(now * .05) * .35 * Math.max(0, 1 - b.squash / 2.5); if (b.squash > (b.minor ? .7 : 3) && !b.needsDisposal) m.visible = false; continue; }
    b.t += dt;
    if (b.kind === 'fly') {
      b.vel.x += rr(-1, 1) * dt * 6; b.vel.y += rr(-1, 1) * dt * 5; b.vel.z += rr(-1, 1) * dt * 6;
      const sp = b.vel.length(); if (sp > 1.4) b.vel.multiplyScalar(1.4 / sp);
      m.position.addScaledVector(b.vel, dt);
      if (m.position.x < r.x0 + .3 || m.position.x > r.x1 - .3) b.vel.x *= -1;
      if (m.position.y < .5 || m.position.y > 2.2) b.vel.y *= -1;
      if (m.position.z < r.z0 + .3 || m.position.z > r.z1 - .3) b.vel.z *= -1;
      m.position.x = clamp(m.position.x, r.x0 + .25, r.x1 - .25); m.position.y = clamp(m.position.y, .45, 2.25); m.position.z = clamp(m.position.z, r.z0 + .25, r.z1 - .25);
      m.rotation.y += dt * 10;
    } else if (b.kind === 'ant') {
      b.u += b.dir * dt * (.05 + Math.abs(Math.sin(b.t * 3 + b.off * 40)) * .05); if (b.u > 1) { b.u = 1; b.dir = -1; } if (b.u < 0) { b.u = 0; b.dir = 1; }
      const dx = b.b[0] - b.a[0], dz = b.b[1] - b.a[1], L2 = Math.hypot(dx, dz) || 1;
      m.position.set(b.a[0] + dx * b.u - dz / L2 * (b.off + Math.sin(b.t * 5 + b.off * 90) * .012), .012, b.a[1] + dz * b.u + dx / L2 * (b.off + Math.sin(b.t * 5 + b.off * 90) * .012));
      b.vel.set(dx * b.dir, 0, dz * b.dir).setLength(.05);
    } else if (b.kind === 'spider' && b.state === 'web') {
      m.position.y = b.pos.y + Math.sin(b.t * 2) * .01; if (b.web.finished) b.state = 'drop';
    } else if (b.kind === 'spider' && b.state === 'drop') {
      m.position.y -= dt * 1.2; if (m.position.y <= .02) { m.position.y = .015; b.state = 'run'; b.vel.set(rr(-1, 1), 0, rr(-1, 1)).setLength(.35); }
    } else if (b.kind !== 'spider' || b.state === 'run') {
      const near = Math.hypot(m.position.x - player.x, m.position.z - player.z) < 1.4;
      b.dirT = (b.dirT || 0) - dt; if (b.boost > 0) b.boost -= dt;
      if (b.dirT <= 0) { const a = rr(0, Math.PI * 2); const s = b.boost > 0 ? 2.6 : b.poison > 0 ? 1.5 : near ? .95 : (Math.random() < .5 ? .35 : 0); b.vel.set(Math.cos(a) * s, 0, Math.sin(a) * s); b.dirT = rr(.4, 1.4); }
      if ((near || b.boost > 0) && b.vel.length() < .5) { const a = Math.atan2(m.position.z - player.z, m.position.x - player.x) + rr(-.5, .5); b.vel.set(Math.cos(a) * .95, 0, Math.sin(a) * .95); }
      const nx = m.position.x + b.vel.x * dt, nz = m.position.z + b.vel.z * dt;
      if (nx > r.x0 + .3 && nx < r.x1 - .3) m.position.x = nx; else b.vel.x *= -1;
      if (nz > r.z0 + .3 && nz < r.z1 - .3) m.position.z = nz; else b.vel.z *= -1;
    }
    if (b.kind !== 'fly' && b.vel.lengthSq() > .001) m.rotation.y = -Math.atan2(b.vel.z, b.vel.x);
    if (m.userData.legs) m.userData.legs.scale.z = 1 + Math.sin(now * .03 + b.t * 40) * .25 * Math.min(1, b.vel.length() * 3);
  }
}
function updateJunk(dt) {
  if (drag) dragStep();
  for (const j of W.junk) {
    if (!j.taken || !j.mesh.visible) continue; j.t += dt;
    j.mesh.position.y += dt * 3 * (1 - j.t * 1.6); j.mesh.scale.setScalar(Math.max(.01, 1 - j.t * 1.8)); if (j.t > .6) j.mesh.visible = false;
  }
}

/* ============ 문 · 창 애니메이션, 조명 ============ */
const smoothAnim = t => t * t * (3 - 2 * t);
const tmpC = new THREE.Color(), darkC = new THREE.Color(0x070b13), dawnC = new THREE.Color(0x26344b);
let pSm = 0, lastRoom = null, mornOverride = null;
const dawnSun = new THREE.Color(0x9fb6da);
function animateWorld(dt, now) {
  for (const d of W.doors) {
    d.amt += ((d.open ? 1 : 0) - d.amt) * Math.min(1, dt * 2.2);
    for (const p of d.panels) { if (d.axis === 'z') p.g.position.z = p.base + p.slide * smoothAnim(d.amt); else p.g.position.x = p.base + p.slide * smoothAnim(d.amt); }
    if (d.post) d.post.visible = d.amt < .08;
  }
  for (const c of W.containers) { c.amt += ((c.open ? 1 : 0) - c.amt) * Math.min(1, dt * 3); c.anim(c.amt); }
  for (const f of W.furniture) if (f.ao && f.movable) f.ao.position.set(f.group.position.x, .011, f.group.position.z);
  for (const it of W.items) if (it.lid) { it.lidAmt += ((it.opened ? 1 : 0) - it.lidAmt) * Math.min(1, dt * 5); it.lid.rotation.x = -it.lidAmt * 1.9; }
  for (const s of W.windows) s.group.position.copy(s.basePos).addScaledVector(s.slideVec, smoothAnim(s.room.open));
  const hereR = roomAt(player.x, player.z);
  const depth=Math.min(player.x-hereR.x0,hereR.x1-player.x,player.z-hereR.z0,hereR.z1-player.z);
  const blend=smooth(.04,1.35,depth);
  W.keyRoom ??= hereR.isCourt ? W.rooms[0] : hereR;
  W.keyAmt ??= 0;
  const target=W.keyRoom===hereR && !hereR.isCourt ? blend : 0;
  W.keyAmt+=clamp(target-W.keyAmt,-dt*2,dt*2);
  if(!W.keyAmt && !hereR.isCourt) W.keyRoom=hereR;
  for (const r of W.rooms) {
    r.open += (r.openTarget - r.open) * Math.min(1, dt * .9);
    if(r.outsideG){
      // The sashes sit on separate tracks in front of the wall. Let their
      // opaque depth clip the full opening, including at oblique angles.
      r.outsideG.visible=r.windowMask.visible=!!r.openTarget || r.open>.0001;
    }
    r.progSm += (r.prog - r.progSm) * Math.min(1, dt * 3);
    if (r.uClean) r.uClean.value = smooth(0, 1, r.progSm); if (r.stainMats) for (const q of r.stainMats) q.opacity = 1 - .9 * smooth(.1, 1, r.progSm);
    if (r.wallMat) { const k = smooth(0, 1, r.progSm); r.wallMat.color.setRGB(lerp(.74, 1.16, k), lerp(.69, 1.1, k), lerp(.62, 1.02, k)); }
    const wins = (r.groups.window || []).map(i => W.byId[i]); const wc = wins.reduce((s, c) => s + (c.finished ? 1 : Math.min(1, c.frac / DONE_FRAC)), 0) / wins.length;
    r.winSm += (wc - r.winSm) * Math.min(1, dt * 3);
    r.lightAmt += ((r.lightOn ? 1 : 0) - r.lightAmt) * Math.min(1, dt * 2.6);
    r.sun.intensity = (.05 + smooth(0, 1, r.winSm) * .24 + smooth(0, 1, r.open) * .68) * L.sun;
    r.sun.color.copy(dawnSun);
    if (r === hereR) { const L2 = W.sunLight; L2.position.copy(r.sun.position); L2.target.position.copy(r.sun.target.position); L2.intensity = r.sun.intensity * blend; L2.color.copy(r.sun.color); }
    r.paperMats[0].emissiveIntensity = (.015 + smooth(0, 1, r.winSm) * .14) * Math.min(1.3, L.sun + .3);
    if(hereR.isCourt) W.sunLight.intensity=0;
    r.keyK = W.keyRoom === r ? (W.keyAmt ?? 0) : 0;
    r.fill.color.copy(r.bulbCol);
    r.fill.position.copy(r.bulbPos);
    r.fill.distance = 8.5;
    r.fill.intensity = r.lightAmt * (6.4*(r.id==='bueok'?1.7:1)-4*r.keyK) * L.fill;
    r.bulbMat.emissiveIntensity = r.lightAmt * 2.6; r.shadeIn.color.setRGB(.035 + r.lightAmt * .80, .033 + r.lightAmt * .58, .028 + r.lightAmt * .30);
    r.bulbMesh.visible = r.bulbInstalled;
    r.halo.visible = r.bulbInstalled; { const hd = r.halo.position.distanceTo(camera.position); r.halo.material.opacity = r.lightAmt * (.5 + .05 * Math.sin(now * .004 + r.cx)) * (.08 + .92 * smooth(1.2, 3.2, hd)); } // 전구 가까이서 올려다볼 때 하얗게 번져 화면을 덮지 않게
    if (r.shaftMats) { const k = (.022 + .095 * smooth(0, 1, r.open)) * (.88 + .12 * Math.sin(now * .0004 + r.cx)) * (1 - .45 * r.lightAmt); r.shaftMats.forEach((m, i) => { m.opacity = k * (i < 3 ? .5 : .22); }); }
    if (r.refl) {
      const u = r.refl.material.uniforms.uStr;
      const strength=!W.reflOff && r===hereR ? blend*(.065+.09*smooth(0,1,r.progSm)+.055*r.lightAmt) : 0;
      u.value=lerp(u.value,strength,1-Math.exp(-dt*6));
      r.refl.visible=u.value>.002;
    }
    if (r.outsideMat) r.outsideMat.color.setScalar(lerp(.5, 1.05, Math.max(r.open, r.complete ? 1 : 0, smooth(0, 1, r.winSm) * .4)));
    if (r.memory && r.memory.revealed && !r.memory.taken) {
      r.memory.light.intensity = 0; r.memory.mesh.children[0].material.emissiveIntensity = .14 + .1 * Math.sin(now * .003);
      r.memory.mesh.rotation.y += dt;
      
    }
  }
}
const courtSky = new THREE.Color(0x2c3650);
let courtK = 0;
function updateLighting(now, dt) {
  if (renderer) giUpdate(W.rooms, W.doors, L.sun, L.fill);
  const r = roomAt(player.x, player.z), p = r.progSm;
  pSm += (p - pSm) * .06;
  courtK += ((r.isCourt ? 1 : 0) - courtK) * .05;
  roomLight = lerp(roomLight,r.lightAmt,1-Math.exp(-dt*3));
  // 닦을수록 방에 온기가 돈다: 전구를 달기 전에도 정리한 만큼 눈에 띄게 밝아진다
  ambient.intensity = (.035 + .13 * pSm + .07 * courtK + .05 * roomLight) * L.fill;
  hemi.intensity = (.05 + .2 * pSm + .17 * courtK + .09 * roomLight) * L.fill;
  scene.environmentIntensity = (.05 + .1 * smooth(0, 1, pSm) + .09 * roomLight + .09 * courtK);
  if(W.keyRoom.bulbPos){
    W.key.position.copy(W.keyRoom.bulbPos);
    W.key.color.copy(W.keyRoom.bulbCol);
  }
  W.key.intensity=W.keyRoom.lightAmt*4*L.fill*W.keyAmt;
  torch.intensity = 18 * (1 - .82 * roomLight) * (1 - .8 * courtK) * L.torch;
  if (ambGain) ambGain.gain.value = .22 + .3 * courtK;
  const courtWinOpen = Math.max(0, ...W.rooms.filter(x => x.id === 'bueok' || x.id === 'darak' || x.id === 'geonneon').map(x => x.open || 0));
  const courtVis = Math.max(courtK, courtWinOpen * .85);
  if (W.courtLight) { W.courtLight.intensity = lerp(38, 46, courtVis); W.courtFar.color.setScalar(lerp(.55, .5, courtVis)); }
  if(renderer) renderer.toneMappingExposure = L.exposure * (1 + .32 * roomLight * (1 - courtK)); // 불을 켜면 눈이 밝은 방에 맞는다
  tmpC.copy(darkC).lerp(dawnC, .55 + .12 * smooth(0, 1, pSm) + .12 * roomLight);
  tmpC.lerp(courtSky, .75 * courtK);
  tmpC.r += W.keyRoom.bulbCol.r * .05 * roomLight * (1 - courtK); tmpC.g += W.keyRoom.bulbCol.g * .03 * roomLight * (1 - courtK); // 켠 방의 공기에 전구색이 번진다
  scene.fog.color.copy(tmpC); scene.background.copy(tmpC);
  scene.fog.density = lerp(lerp(.15, .105, smooth(0, 1, pSm)) * L.fog, .035, courtK);
  $('vig').style.opacity = String(.42 + .18 * (1 - smooth(0, 1, pSm)));
  if(!renderer) return;
  { const k = lerp(.3, 1, courtK); ambient.intensity *= k; hemi.intensity *= k; } // 방 안은 튕긴 빛(gi.js)이 채운다
  filmPass.uniforms.time.value = (now * .001) % 10; filmPass.uniforms.dark.value = .88 - .25 * r.lightAmt;
  filmPass.uniforms.grain.value = .08 * L.grain; filmPass.uniforms.vig.value = lerp(.95, .7, smooth(0, 1, pSm));
  bloom.strength = (.16 + .16 * r.lightAmt) * L.bloom;
  if (windGain) windGain.gain.value = .04 + .1 * (W.rooms.some(x => x.open > .5) ? 1 : 0);
}

/* ============ 메인 루프 ============ */
let last = performance.now(), gTotal = 0, frameN = 0, warmPct = 0;

// 성능 자동 조절: 0 단계는 원본 화질 그대로다. 2초 평균이 느릴 때만 한 단계씩 낮추고, 빠른 기기는 건드리지 않는다.
// 1 바닥 반사 끔 · 2 차폐(AO) 끔 · 3 번짐 끔 + 1배 해상도 · 4 그림자 끔 + 가까운 조명 5개 + 보이는 방만 · 5 0.75배 · 6 0.5배
const PERF = { acc: 0, n: 0, t0: 0, level: 0, from: 0 }, PERF_MAX = 6;
const setRatio = r => { renderer.setPixelRatio(Math.min(renderer.getPixelRatio(), r)); resize(); };
const PERF_STEP = [null,
  () => { W.reflOff = true; }, () => { gtao.enabled = false; }, () => { bloom.enabled = smaa.enabled = false; setRatio(1); },
  () => { renderer.shadowMap.enabled = false; scene.traverse(o => { if (o.isLight) o.castShadow = false; }); poolLights ||= lightPool(scene, camera, 5); },
  () => setRatio(.75), () => setRatio(.5)];
function perfTo(level) { while (PERF.level < Math.min(level, PERF_MAX)) PERF_STEP[++PERF.level](); }
function perfStep(rawDt, now) {
  if (params.has('noperf') || SET.q !== 'auto' || document.hidden || !started || rawDt > 1) { PERF.acc = PERF.n = 0; PERF.t0 = now; return; }
  if (!PERF.from) PERF.from = now;
  if (now - PERF.from < 4000) { PERF.t0 = now; return; }   // 첫 몇 초는 셰이더 준비로 느리므로 재지 않는다
  PERF.acc += rawDt; PERF.n++;
  if (now - PERF.t0 < 2000) return;
  const fps = PERF.n / PERF.acc; PERF.t0 = now; PERF.acc = PERF.n = 0; PERF.fps = fps;
  if (fps >= 27 || PERF.level >= PERF_MAX) return;
  perfTo(PERF.level + (fps < 14 ? 2 : 1)); PERF.t0 = now + 800;
  try { localStorage.setItem(GFX_KEY, PERF.level); } catch {}
}
// 그림자는 전구 하나뿐이고 거의 움직이지 않는다. 불이 켜져 있고 무언가 움직일 때만 매번 다시 그리고, 평소에는 열 장에 한 번만 그린다
let shN = 0, shKey = '';
function shadowTick() {
  const sm = renderer.shadowMap; if (!sm.enabled) return; sm.autoUpdate = false;
  const k = W.key.position.x.toFixed(2) + '|' + W.key.position.z.toFixed(2) + '|' + (W.key.intensity > .01); let mv = !!drag || k !== shKey; shKey = k;
  if (!mv) for (const d of W.doors) if (Math.abs(d.amt - (d.open ? 1 : 0)) > .01) mv = true;
  if (mv || shN++ % 10 === 0) sm.needsUpdate = W.key.intensity > .01 || k !== '' && shN < 4;
}
function frame(now) {
  // 첫 RAF의 타임스탬프는 동기 로딩이 끝난 직후 기록한 last보다 앞설 수 있다.
  const elapsed = Math.max(0, (now - last) / 1000);
  pads?.show(canLook());
  if(renderer) perfStep(elapsed, now);
  const rawDt = Math.min(.3, elapsed), dt = Math.min(.05, rawDt); last = now;
  W.uT.value = now / 1000; for (const f of W.fx) f(now / 1000, dt);
  if (started && !ended && !modalOpen) {
    for (let left = rawDt; left > 1e-4; left -= .05) movePlayer(Math.min(.05, left)); // 느린 화면에서도 걷는 속도는 그대로
    let vx = 0, vy = 0;
    if (keys.arrowleft || keys.q) vx -= 1; if (keys.arrowright || keys.e) vx += 1; if (keys.arrowup) vy += 1; if (keys.arrowdown) vy -= 1;
    if (pads) { vx += pads.lx * 1.5; vy -= pads.ly * 1.6; }   // 폰: 시점 조이스틱
    if (edgeLook && !vx && !drag && !ptr.down && canLook()) vx = edgeLook;   // 마우스를 붙잡지 못한 창: 커서를 화면 끝에 대면 돈다
    tutLook += Math.abs(vx) * 1.4 * dt; if (tutLook > .7) tutEvent('look');
    yaw -= vx * 1.4 * SET.sens * dt; pitch = clamp(pitch + vy * .7 * SET.sens * dt, -lookLimit, lookLimit);
  }
  camera.position.copy(player); camera.rotation.set(pitch, yaw, 0);
  { const d = stepAcc + stepTot; bobK += ((moved ? 1 : 0) - bobK) * Math.min(1, dt * 6); camera.position.y += Math.sin(stepTot * 6.6) * .014 * bobK; camera.rotation.z = Math.sin(stepTot * 3.3) * .004 * bobK; } // 발걸음: 실제로 이동한 거리에 맞춰 카메라가 살짝 흔들린다. 벽에 막히면 멈춘다
  camera.updateMatrixWorld();
  ray.setFromCamera({ x: ptr.ndcX, y: ptr.ndcY }, camera);
  torch.target.position.copy(ray.ray.origin).addScaledVector(ray.ray.direction, 2.5);
  const r = roomAt(player.x, player.z); updateGI(r, dt);
  if (r !== lastRoom) { lastRoom = r; renderTasks(r); if (started && !r.visited) { r.visited = true; showRoom(r); } }
  let hit = null;
  if (started && !modalOpen && !filmOpen) {
    if (placingBasin) { hit = {}; cursorEl.dataset.tip = '눌러서 세숫대야 놓기'; }
    else {
    const overBasin = tool === 'rag' && basinHit();
    if (overBasin) { hit = {}; cursorEl.dataset.tip = rag.dirt > .06 ? '눌러서 걸레 빨기' : '깨끗한 걸레'; }
    else if (['broom', 'rag', 'duster', 'glass'].includes(tool)) {
      hit = pickClean();
      if (hit && hit.dist < 4) {
        const eff = (EFF[hit.cl.type] || {})[tool] ?? .3, best = BEST[hit.cl.type], bt = toolById(best);
        cursorEl.dataset.tip = eff >= .9 ? `잘 닦인다 · ${Math.min(99, Math.round(hit.cl.frac / (hit.cl.doneFrac || DONE_FRAC) * 100))}%` : `${bt.icon} ${bt.name}가 더 잘 맞아요`;
        document.querySelectorAll('.tool').forEach(b => b.classList.toggle('best', b.dataset.id === best && eff < .9));
        if (ptr.down) { const hadDirt = dirtAt(hit.cl, hit.uv); if (hadDirt) lastGain = now; erase(hit.cl, hit.uv, tool === 'rag' ? eff * (1 - .75 * smooth(.25, 1, rag.dirt)) : eff, hit.point); if (tool === 'rag') { rag.dirt = Math.min(1, rag.dirt + .0045); if (rag.dirt > .7) tip('걸레가 새까맣다. 세숫대야를 걸레로 눌러 빨자', 2200); } if (tool === 'broom' && hit.cl.type === 'floor' && hadDirt) depositPile(hit.point, eff * 3); if (Math.random() < .55) puff(hit.point, hit.cl.type, eff > .5 ? 2 : 1); if (eff < .5) tip(`이 도구는 잘 안 닦인다. ${bt.name}(을)를 써 보자.`, 1800); }
      } else { hit = null; cursorEl.dataset.tip = ''; document.querySelectorAll('.tool.best').forEach(b => b.classList.remove('best')); }
    } else if (tool === 'hand') {
      const h = drag ? null : handPick(); hit = h || (drag ? {} : null);
      if (h && h.ref.type === 'socket') {
        const sr = h.ref.o.room;
        cursorEl.dataset.tip = !sr.bulbInstalled ? (bulbsHeld > 0 ? '천장에 전구 달기' : '전구 없음 — 광에서 챙기기') : (sr.lightOn ? '불 끄기' : '불 켜기');
      } else if (h && h.ref.type === 'bulbCrate') cursorEl.dataset.tip = '전구 챙기기';
      else cursorEl.dataset.tip = drag ? '옮기는 중 · R 돌리기 · 가구 위에도 올릴 수 있어요' : h ? ({ junk: '클릭 치우기 · 끌어서 옮기기', prop: '끌어서 옮기기', item: '끌어서 옮기기 · 닦았으면 클릭해 가방에', memory: '집어 보기', door: (h.ref.type === 'door' && h.ref.o.open) ? '문 닫기' : '문 열기', window: (h.ref.type === 'window' && h.ref.o.room && h.ref.o.room.openTarget) ? '창 닫기' : '창 열기 (마당 방향은 열어 나갈 수 있어요)', exitGate: '현관 대문 (열면 저장 후 게임 종료)', furn: '끌어서 옮기기', container: h && h.ref.o && h.ref.o.open ? '눌러 닫기 · 끌어서 옮기기' : (h && h.ref.o && h.ref.o.needKey && !bag.some(i => i.id === h.ref.o.needKey) ? '잠겨 있다 (열쇠 필요) · 끌어서 옮기기' : '눌러 열기 · 끌어서 옮기기'), item: h && h.ref.o && h.ref.o.lid && !h.ref.o.opened ? '뚜껑 열어 보기' : '가방에 넣기', basin: '세숫대야 (두 번 클릭해 치우기)' }[h.ref.type] || '') : '';
      document.querySelectorAll('.tool.best').forEach(b => b.classList.remove('best'));
    } else if (tool === 'spray') { cursorEl.dataset.tip = ptr.down ? '치익—' : '꾹 눌러 뿌리기'; if (ptr.down) updateSpray(dt); hit = ptr.down ? {} : null; }
    else if (tool === 'pan') { const fp = floorPoint(); const near = fp && piles.some(p => !p.taken && p.amt > .12 && Math.hypot(p.x - fp.x, p.z - fp.z) < .5); cursorEl.dataset.tip = near ? '쓸어 담기' : '모은 먼지 위에서 누르기'; hit = near ? {} : null; if (ptr.down && near) collectPile(true); }
    else if (tool === 'tissue') { ray.setFromCamera({ x: ptr.ndcX, y: ptr.ndcY }, camera); const c = W.bugs.some(b => !b.alive && b.needsDisposal && !b.disposed && b.mesh.visible && nearRay(b, .25)); cursorEl.dataset.tip = c ? '싸서 버리기' : ''; hit = c ? {} : null; }
    else cursorEl.dataset.tip = '';
    }
  }
  cursorEl.classList.toggle('hot', !!hit);
  if (ac && noiseGain) {
    const rub = ptr.down && hit?.cl && !['hand', 'swat', 'tissue', 'pan', 'spray'].includes(tool) && started && !modalOpen;
    const name = ptr.down && tool === 'spray' && started && !modalOpen ? 'spray' : rub ? RUB[hit.cl.type] : now < dragSndUntil ? 'furniture_drag' : null;
    const on = loopVoices(name, rub ? clamp(ptr.speed / 30, 0, 1) * .6 : .55);
    if (bgmGain) bgmGain.gain.value += (.13 + .1 * gTotal - bgmGain.gain.value) * .01;
    if (on) noiseGain.gain.value *= .75;
  }
  if (noiseGain && ac && !(LOOPS.spray && tool === 'spray') && !(hit?.cl && LOOPS[RUB[hit.cl.type]])) { const target = (ptr.down && tool === 'spray' && started && !modalOpen) ? (noiseFilter.frequency.value = 5200, .2) : (ptr.down && hit && tool !== 'hand' && tool !== 'swat' && tool !== 'tissue') ? clamp(ptr.speed / 40, 0, 1) * .28 : (drag ? noiseGain.gain.value * .9 : 0); noiseGain.gain.value += (target - noiseGain.gain.value) * .25; }
  ptr.speed *= .8;
  let any = false;
  for (const cl of W.cleanables) {
    if (cl.dirty) { cl.tex.needsUpdate = true; cl.dirty = false; any = true; }
    if (cl.finished && cl.fade > 0) { cl.fade = Math.max(0, cl.fade - dt * 1.6); cl.mesh.material.opacity = cl.fade; if (!cl.fade) cl.mesh.visible = false; }
  }
  if (any || (frameN++ % 20 === 0)) updateTasks();
  if (title) titleStep(dt);
  updateBugs(dt, now); updateJunk(dt); updateParticles(dt); updateMotes(dt, now); updateTissues(dt); updatePiles(dt);
  ragMeterEl.style.width = (rag.dirt * 100) + '%'; ragMeterEl.style.background = rag.dirt > .7 ? '#c0603c' : rag.dirt > .4 ? '#d9a441' : '#8fbf6f'; animateWorld(dt, now); updateLighting(now, dt);
  gTotal += (W.rooms.reduce((s, x) => s + x.prog, 0) / W.rooms.length - gTotal) * Math.min(1, dt * 3);
  if (title) gTotal = 0;
  const pct = Math.round(gTotal * 100); $('pct').textContent = pct + '%'; $('gauge').style.width = pct + '%';
  if (pct !== warmPct) { if (started && pct > warmPct) { const w = $('warm'); w.classList.remove('up'); void w.offsetWidth; w.classList.add('up'); } warmPct = pct; }
  if (mobile && compactTasks.matches) {
    const summary = $('taskSummary'), open = document.body.classList.contains('listOpen');
    const label = r.name + ' · ' + Math.round(r.prog * 100) + '% ' + (open ? '▴' : '▾');
    if (summary.textContent !== label) summary.textContent = label;
  }
  updatePulse(r); if (mapOpen) drawMap();
  if (lockedView() && !canLook()) releaseView();
  introShot?.(camera); if (title && !introShot) titleShot(camera);
  poolLights?.(); if (started && !filmOpen) (cullRooms ||= roomCull(scene, W, player))();
  if(renderer) { shadowTick(); composer.render(); }
  else if(started || introShot || filmOpen) cpuDraw(introShot ? 1 : Math.min(1.3,L.exposure*(.85+.35*(r.lightAmt||0)+.25*(r.open||0)+.22*(r.progSm||0)*(1-(r.lightAmt||0)))));
  if (photoReq) { photoReq = false; try { canvas.toBlob(b => { if (!b) return; const u = URL.createObjectURL(b), el = document.createElement('a'); el.href = u; el.download = `남겨진방_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`; document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); tip('📷 사진을 저장했어요 (다운로드 폴더)', 2600); }, 'image/png'); } catch (err) { console.warn('사진 저장 실패', err); } }
  requestAnimationFrame(frame);
}
function updatePulse(r) {
  const el = $('pulse'); let t = '';
  const unavailable = !started || ended || modalOpen || tutIdx >= 0 || r.complete || r.isCourt;
  if (spotBtn.hidden !== unavailable) spotBtn.hidden = unavailable;
  if (seeking && unavailable) setSeeking(false);
  if (started && !ended && !modalOpen) {
    if (seeking) t = manualSpot(r);
    else if (r.complete && !r.memoryTaken) {
      const m = r.memory;
      t = m ? `기억 조각 — ${m.place} · ${bearingTo(m.mesh.position.x, m.mesh.position.z)} · 손(1)으로 집기` : '기억 조각을 손(1)으로 집어 보세요';
    }
    else if (!r.complete && r.prog < .02 && started && r.door && !r.door.open && (!mobile || performance.now() - lastGain < 9000))
      t = mobile ? (LANG === 'en' ? 'Tap the room name for tasks. Use the hand to open doors.' : LANG === 'zh' ? '轻点房间名查看任务，用手打开门。' : '방 이름을 눌러 청소 목록을 열어요. 문은 손으로 열어요.') : '어느 방부터 닦을지는 마음대로 — 장지문을 손(1)으로 열고 닫을 수 있어요 · 배치도(M)로 집 전체를 보세요';
    else if (!r.complete && spotHint(r)) t = spotText;
    else if (r.id === 'geonneon' && r.memoryTaken && !r.openTarget) t = '창호를 손(1)으로 열어 새벽 바람을 들이세요';
    else if (W.bulbCrate?.revealed && !W.bulbCrate.taken) t = '전구 상자를 손(1)으로 챙기세요';
    else if (bulbsHeld > 0 && W.rooms.some(x => !x.bulbInstalled)) t = '천장 소켓을 눌러 방마다 전구를 달고 불을 켜세요';
    else if (W.rooms.some(x => x.bulbInstalled && !x.lightOn)) t = '천장 소켓을 다시 눌러 아직 어두운 방의 불을 켜세요';
    else if (W.bulbCrate && !W.bulbCrate.taken) t = r.id === 'gwang' ? '무거운 자루와 쌀통을 손(1)으로 옮겨 보세요 — 쓸 만한 전구가 있을지도 몰라요' : r.complete ? '광에서 전구를 찾으면 방마다 불을 켤 수 있어요 · 배치도(M)로 길을 보세요' : '';
    else if (W.rooms.some(x => !x.bulbInstalled)) t = '방마다 천장에 전구를 달아 불을 켜세요';
  }
  el.style.display = t ? 'block' : 'none'; if (t) el.textContent = t;
}
function showRoom(r) {
  const el = $('roomname'); el.innerHTML = r.isCourt ? `${r.name}<small>새벽 마당</small>` : `${r.name}<small>${W.rooms.indexOf(r) + 1} / ${W.rooms.length}</small>`; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 3200);
  setTimeout(() => caption(STORY.enter[r.id], 6500), 900); tutEvent(r.isCourt ? 'court' : 'room');
}

/* ============ 시작 ============ */
$('prologue').innerHTML = STORY.prologue.map(l => `<div>${l}</div>`).join('');
$('hint').innerHTML = '누른 채 문지르기 · 1~9 도구 선택 · WASD 걷기<br>(잘 맞는 도구는 초록으로 깜박여요)';
setTool('hand'); watchIcons();
/* 인트로 애니메이션: 정지 장면에 전진 이동·차체 진동·흐르는 안개·먼지를 실시간으로 얹는다 */
const imgCache = {};
function startFilmCanvas(list, each) {
  const cv = document.createElement('canvas'); cv.id = 'filmCanvas'; cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; $('filmStage').appendChild(cv);
  const g = cv.getContext('2d'); const imgs = list.map(f => { if (!imgCache[f.img]) { const im = new Image(); im.src = f.img; imgCache[f.img] = im; } return imgCache[f.img]; });
  const motes = Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), s: .4 + Math.random() * 1.4, v: .004 + Math.random() * .012 }));
  const mist = Array.from({ length: 6 }, (_, i) => ({ x: Math.random(), y: .35 + Math.random() * .4, r: .35 + Math.random() * .3, v: .012 + Math.random() * .02 }));
  let last = performance.now();
  const drawScene = (i, k, alpha, now) => {
    const im = imgs[i]; if (!im.complete || !im.naturalWidth) return; const W2 = cv.width, H2 = cv.height, c = list[i].anim;
    const zoom = 1 + c.zoom * k, sx = Math.sin(now * .0021 + i) * c.sway, sy = Math.cos(now * .0027 + i * 2) * c.sway;
    const shake = c.shake ? (Math.sin(now * .031) * .6 + Math.sin(now * .017) * .8) * c.shake : 0;
    const cover = Math.max(W2 / im.naturalWidth, H2 / im.naturalHeight), dw = im.naturalWidth * cover, dh = im.naturalHeight * cover, ox = (W2 - dw) / 2, oy = (H2 - dh) / 2;
    g.save(); g.globalAlpha = alpha;
    const fx = ox + dw * c.fx, fy = oy + dh * c.fy;
    g.translate(fx + sx, fy + sy + shake); g.scale(zoom, zoom); g.translate(-fx, -fy); g.drawImage(im, ox, oy, dw, dh); g.restore();
    if (c.dash) { // 대시보드·핸들은 차에 붙어 있으니 풍경만 앞으로 가고 아래는 거의 그대로
      g.save(); g.globalAlpha = alpha; const top = oy + dh * c.dash; const gr = g.createLinearGradient(0, top - 14, 0, top + 14);
      g.beginPath(); g.rect(0, top, W2, H2 - top); g.clip(); g.translate(0, shake * .5); g.drawImage(im, ox, oy, dw, dh); g.restore();
    }
  };
  const loop = now => {
    if (!filmOpen) return; const dt = Math.min(.05, (now - last) / 1000); last = now;
    const W2 = cv.clientWidth, H2 = cv.clientHeight; if (cv.width !== W2) { cv.width = W2; cv.height = H2; }
    const el = now - filmT0, k = Math.min(1, el / (each + 600)), fade = Math.min(1, el / 1100);
    g.fillStyle = '#02040a'; g.fillRect(0, 0, W2, H2);
    if (filmIdx > 0) drawScene(filmIdx - 1, 1, 1, now);
    drawScene(filmIdx, k, fade, now);
    g.globalCompositeOperation = 'screen';
    for (const m of mist) { m.x += m.v * dt; if (m.x > 1.4) m.x = -.4; const gr = g.createRadialGradient(m.x * W2, m.y * H2, 0, m.x * W2, m.y * H2, m.r * W2 * .5); gr.addColorStop(0, 'rgba(190,205,225,.09)'); gr.addColorStop(1, 'rgba(190,205,225,0)'); g.fillStyle = gr; g.fillRect(0, 0, W2, H2); }
    g.globalCompositeOperation = 'source-over';
    for (const d of motes) { d.y -= d.v * dt; d.x += Math.sin(now * .0006 + d.s * 9) * .0004; if (d.y < -.05) { d.y = 1.05; d.x = Math.random(); } g.fillStyle = `rgba(255,240,210,${.1 + .25 * d.s / 1.8})`; g.beginPath(); g.arc(d.x * W2, d.y * H2, d.s, 0, 6.3); g.fill(); }
    filmRaf = requestAnimationFrame(loop);
  };
  filmRaf = requestAnimationFrame(loop);
}

let introShot = null;
/* 시작 화면 배경: 진짜 안방이 먼지 낀 어둠에서 닦이고 불 켜진 방으로 바뀌는 모습을 되풀이해 보여 준다.
   방의 상태는 잠깐 빌려 쓰고 titleEnd() 가 그대로 돌려놓는다. CPU 로 그리는 기기는 표지 그림(cover.jpg)만 쓴다. */
let title = null;
const TITLE_LOOP = 19, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
function titleStart() {
  if (!renderer || started || TOUR || ['autostart', 'stage', 'solve', 'room', 'lights'].some(k => params.has(k))) return;
  const r = W.rooms[0]; title = { r, t: 0, prog: r.prog, bulb: r.bulbInstalled, lit: r.lightOn, over: W.cleanables.filter(c => c.room === r && !c.finished && !c.hidden) };
  $('start').classList.add('live');
}
function titleStep(dt) {
  const { r, over } = title; title.t += dt; const t = title.t % TITLE_LOOP;
  const k = still ? 1 : smooth(3, 6.5, t) * (1 - smooth(17, 18.6, t)), lit = still || (t > 6.8 && t < 17);
  r.bulbInstalled = title.bulb || lit || r.lightAmt > .02; r.lightOn = title.lit || lit; r.prog = Math.max(title.prog, k); r.winSm = Math.max(r.winSm, k * .9);
  for (const c of over) c.mesh.material.opacity = 1 - k;
}
function titleShot(cam) {
  const wide = cam.aspect > 1, u = still ? .5 : .5 - .5 * Math.cos(title.t * .11);
  cam.position.set(-1.15 - .5 * u, 1.42, 1.75 - .35 * u);
  cam.lookAt(wide ? -5.6 + .3 * u : -3.5, wide ? 1.3 : .95, wide ? -1.5 : -2.2);   // 넓은 화면은 왼쪽 글자 칸을 비켜 장롱과 창이 오른쪽에 온다
  ray.ray.origin.copy(cam.position); cam.getWorldDirection(ray.ray.direction); torch.target.position.copy(cam.position).addScaledVector(ray.ray.direction, 2.5); cam.updateMatrixWorld();
}
function titleEnd() {
  document.body.classList.remove('titleMode'); if (!title) return;
  const { r, over } = title; r.bulbInstalled = title.bulb; r.lightOn = title.lit; r.lightAmt = title.lit ? 1 : 0; r.prog = r.progSm = title.prog; r.winSm = 0; gTotal = 0;
  for (const c of over) if (!c.finished) c.mesh.material.opacity = 1;
  title = null;
}
function playIntro(done) {
  initAudio(); ac && ac.resume(); loadSfx();
  filmOpen = true;
  const fov=camera.fov;
  return playStoryIntro({
    scene, audio:{pluck,playSfx},
    setShot(draw){introShot=draw;},
    onDone: skipped => {
      introShot=null;
      camera.fov=fov; camera.updateProjectionMatrix();
      if (done) stats.log('tutorial', { step: 'intro', result: skipped ? 'skip' : 'done' });
      filmOpen = false;
      if (!done) return; // 설정에서 다시 볼 때는 위치 유지
      { const [sx, sz] = blocked(-3.0, 0.5) ? freeSpot(W.rooms[0]) : [-3.0, 0.5]; player.set(sx, 1.5, sz); } yaw = 0; pitch = innerHeight < 560 ? -.24 : -.13; // 가구 위에 서지 않게, 창호지가 길잡이 칸에 가리지 않게
      done && done();
    },
  });
}
const SEEN_TUT = () => { try { return localStorage.getItem('nb_tut') === 'done'; } catch { return false; } };
function enterGame(again) {
  document.body.classList.remove('titleMode'); lastGain = performance.now();
  if (blocked(player.x, player.z)) { const [sx, sz] = freeSpot(roomAt(player.x, player.z) || W.rooms[0]); player.set(sx, 1.5, sz); }
  roomAt(player.x, player.z).visited=true;
  started = true; setTimeout(() => document.body.classList.add('settled'), 24000); loadSfx().then(startAmbience); stats.enter(W.rooms); if (!again) tutAuto(); queueEnding();
  if (TOUR) caption('구경 모드 — 일곱 칸 안채를 모두 걸어 볼 수 있다. 장지문은 이미 열려 있다. 마음껏 걸어 보자.', 6500);
}

/* ============ 시작 전 플레이 시연 ============ */
let demoOn = false, demoStop = false;
const demoEl = document.createElement('div'); demoEl.id = 'demo';
demoEl.innerHTML = '<div class="dtop"><b id="dStep">1 / 5</b><span id="dTitle"></span></div><div id="dCap"></div><button id="dSkip" type="button">건너뛰기 (Esc)</button>';
document.body.appendChild(demoEl);
$('dSkip').addEventListener('click', e => { e.stopPropagation(); demoSkip(); });
function demoSkip() { demoStop = true; }
const dSleep = ms => new Promise(res => { const t0 = performance.now(); (function f() { if (demoStop || performance.now() - t0 >= ms) res(); else requestAnimationFrame(f); })(); });
function dAim(ty, tp, ms) { return new Promise(res => { const y0 = yaw, p0 = pitch, t0 = performance.now(); (function f() { const k = Math.min(1, (performance.now() - t0) / ms), e = k * k * (3 - 2 * k); yaw = y0 + (ty - y0) * e; pitch = p0 + (tp - p0) * e; (k < 1 && !demoStop) ? requestAnimationFrame(f) : res(); })(); }); }
function dScr(v) { const q = v.clone().project(camera); return { x: (q.x * .5 + .5) * innerWidth, y: (-q.y * .5 + .5) * innerHeight }; }
function dPtr(type, x, y) { canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 77, bubbles: true, buttons: type === 'pointerup' ? 0 : 1 })); }
async function dPath(pts, ms, press = true) {
  const per = ms / pts.length; dPtr('pointermove', pts[0].x, pts[0].y); await dSleep(160);
  if (press) dPtr('pointerdown', pts[0].x, pts[0].y);
  for (const q of pts) { if (demoStop) break; dPtr('pointermove', q.x, q.y); await dSleep(per); }
  if (press) window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 77 }));
}
function dSay(n, title, cap) { $('dStep').textContent = `${n} / 5`; $('dTitle').textContent = title; $('dCap').textContent = cap; demoEl.classList.remove('flash'); void demoEl.offsetWidth; demoEl.classList.add('flash'); }
async function runDemo(done) {
  demoOn = true; demoStop = false; started = true; demoEl.classList.add('show');
  const A = W.rooms[0], vanity = W.furniture.find(f => f.id === 'vanity');
  player.set(-3.2, 1.5, 0.6); yaw = 0.25; pitch = 0; setTool('hand');
  dPtr('pointermove', innerWidth / 2, innerHeight * .55); // 화면 가장자리 시선 회전이 시연을 흔들지 않게 포인터를 가운데로
  try {
    dSay(1, '둘러보기', '어두운 집에서 시작합니다. 화면을 클릭하고 마우스를 움직이면 시선이 돌아가고, W A S D 로 걷습니다.');
    await dAim(-0.7, 0.02, 1800); await dAim(.55, -.04, 2200); await dAim(0, .0, 1500);
    keys['w'] = true; await dSleep(1100); keys['w'] = false; await dSleep(400);
    if (demoStop) throw 0;
    dSay(2, '도구 고르기', '아래 도구 칸이나 숫자 키 1~9 로 도구를 고릅니다. 창호지·거미줄은 먼지털이(4), 나무는 걸레(3), 바닥은 빗자루(2).');
    await dSleep(900); setTool('duster'); await dSleep(2400);
    if (demoStop) throw 0;
    dSay(3, '문질러 닦기', '마우스 버튼을 누른 채 문지르면 먼지가 걷힙니다. 다 닦으면 오른쪽 목록에 체크가 들어옵니다.');
    const win = W.byId['anbang_win0'], c = new THREE.Vector3(); win.mesh.getWorldPosition(c);
    await dAim(0, .1, 900);
    const o = dScr(c), pts = []; for (let k = 0; k < 44; k++) pts.push({ x: o.x + Math.sin(k * .55) * 70, y: o.y - 90 + k * 4.6 });
    await dPath(pts, 3600);
    await dSleep(700); if (demoStop) throw 0;
    dSay(4, '손으로 옮기고 치우기', '손(1)으로 가구를 끌어 옮기면 밑에 쌓인 먼지가 드러납니다. 잡동사니는 클릭해 치우고, 장지문은 클릭해 엽니다.');
    setTool('hand'); await dAim(-0.95, .12, 1500);
    const vp = new THREE.Vector3(); vanity.group.getWorldPosition(vp); vp.y += .3; const v0 = dScr(vp);
    await dPath([{ x: v0.x, y: v0.y }, { x: v0.x + 8, y: v0.y + 18 }, { x: v0.x + 22, y: v0.y + 40 }, { x: v0.x + 40, y: v0.y + 62 }, { x: v0.x + 50, y: v0.y + 72 }], 1800);
    await dSleep(1500); if (demoStop) throw 0;
    dSay(5, '전구를 달아 밝히기', '방을 모두 닦으면 이야기 조각이 나타나고, 찾은 전구를 천장 소켓에 달면 방이 환해집니다. 일곱 칸을 밝혀 보세요.');
    await dAim(.2, .62, 1800); await dSleep(3600);
  } catch (e) { if (e !== 0) console.warn(e); }
  demoOn = false; demoEl.classList.remove('show');
  try { localStorage.setItem('nb_demo', 'done'); localStorage.setItem('nb_tut', 'done'); } catch {}
  done();
}
function begin(opts = {}) {
  const isContinue = !!(opts && opts.isContinue);
  if (started || filmOpen || $('start').style.opacity === '0') return; titleEnd();
  if (!isContinue && !SEEN_TUT()) setTool('duster');   // 첫 판은 먼지털이를 쥐고 창호지 앞에서 시작한다
  $('start').style.opacity = '0'; setTimeout(() => { $('start').style.display = 'none'; }, 1200); initAudio(); ac && ac.resume();
  if (TOUR || params.has('nointro')) { enterGame(); return; }
  if (params.has('demo')) { runDemo(() => { location.href = location.pathname + '?autostart=1&nointro'; }); return; }
  if (isContinue) { enterGame(true); return; }
  // 새 게임은 귀향 영상 뒤 안방에서 시작한다.
  let skipIntro=false;
  try { skipIntro=localStorage.getItem('nb_hideTeaIntro')==='1'; } catch {}
  if (skipIntro) {
    const [x,z]=blocked(-3,.5)?freeSpot(W.rooms[0]):[-3,.5];
    player.set(x,1.5,z); yaw=0; pitch=innerHeight<560?-.24:-.13;
    enterGame();
  } else playIntro(enterGame);
}
const previewIntro = params.has('previewIntro');
// 저장이 있을 때는 바탕을 눌러도 아무 일도 없다. '처음부터'는 한 번 더 물어보고 저장을 지운다.
let resumable = false, onFresh = () => {}, askNew = 0;
const goPlay = $('goPlay');
function drawStart(info) {
  resumable = !!info; $('goContinue').style.display = info ? '' : 'none'; $('start').classList.toggle('saved', !!info);
  goPlay.disabled = false; askNew = 0; goPlay.classList.toggle('first', !info); goPlay.textContent = previewIntro ? '인트로 감상' : info ? '처음부터 다시' : (LANG==='ko'?'시작하기':'플레이');
  const el = $('saveInfo'); el.replaceChildren(); el.hidden = !info;
  if (info) for (const s of info) { const x = document.createElement('span'); x.textContent = s; el.append(x); }
  if (document.activeElement === document.body) (info ? $('goContinue') : goPlay).focus({ preventScroll: true });
}
function startNew() {
  if (previewIntro) { if (!filmOpen) { titleEnd(); $('start').style.display = 'none'; playIntro(); } return; }
  if (resumable && !askNew) { askNew = 1; goPlay.textContent = '저장을 지우고 새로 시작할까요?'; goPlay.classList.add('ask'); setTimeout(() => { if (askNew) { askNew = 0; goPlay.textContent = '처음부터 다시'; goPlay.classList.remove('ask'); } }, 5000); return; }
  askNew = 0; goPlay.classList.remove('ask'); if (onFresh() !== false) begin();
}
goPlay.addEventListener('click', e => { e.stopPropagation(); startNew(); });
$('start').addEventListener('click', () => { if (!resumable && !goPlay.disabled) startNew(); });
$('goStage3')?.addEventListener('click', e => e.stopPropagation());
$('goTour')?.addEventListener('click', e => e.stopPropagation());
$('goDemo')?.addEventListener('click', e => e.stopPropagation());
const basinBtn = $('basinBtn');
basinBtn?.addEventListener('click', e => {
  e.stopPropagation(); if (!started) return;
  placingBasin = !placingBasin; if (placingBasin) { setTool('hand'); placingBasin = true; }
  updateBasinBtn();
});
updateBasinBtn();
if (params.has('autostart')) { started = true; document.addEventListener('pointerdown', () => { initAudio(); ac && ac.resume(); loadSfx().then(startAmbience); }, { once: true }); $('start').style.display = 'none'; document.body.classList.remove('titleMode'); setTimeout(tutAuto, 0); }

/* ============ 배치도 (M) ============ */
const mapEl = $('mapov'), mapC = $('mapc'), mapX = mapC.getContext('2d');
function toggleMap(v) {
  const want = v === undefined ? !mapOpen : v;
  if (want && (modalOpen || filmOpen || ended || !started)) return;
  mapOpen = want; modalOpen = want; mapEl.classList.toggle('show', want); if (want) { tutEvent('map'); drawMap(); }
}
const ROOM_ICON = { anbang: '🛏️', geosil: '🏮', sarang: '📚', bueok: '🍚', gwang: '🌾', darak: '🧳', geonneon: '🎹' };
function mapRR(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function drawMap() {
  const S = 40, ox = 6.9, oz = 3.4, X = x => (x + ox) * S, Z = z => (z + oz) * S, c = mapX, now = performance.now() * .001, W0 = mapC.width, H0 = mapC.height;
  c.clearRect(0, 0, W0, H0);
  const bg = c.createRadialGradient(W0 / 2, H0 / 2, 40, W0 / 2, H0 / 2, W0 * .75); bg.addColorStop(0, '#2a1d12'); bg.addColorStop(1, '#120b06'); c.fillStyle = bg; c.fillRect(0, 0, W0, H0);
  // 진행 요약(맨 위): 모으는 재미가 한눈에 보이게
  const nDone = W.rooms.filter(r => r.complete).length, nMem = W.rooms.filter(r => r.memoryTaken).length, nLit = W.rooms.filter(r => r.lightOn).length;
  const FNT = '"Inter","Pretendard","Noto Sans KR","Noto Sans SC","Noto Sans TC",sans-serif';
  c.textAlign = 'center'; c.font = `700 15px ${FNT}`; c.fillStyle = '#f3e7d3';
  c.fillText(`정리한 방 ${nDone}/7   ·   이야기 조각 ${nMem}/7   ·   불 켠 방 ${nLit}/7`, W0 / 2, 22);
  // 마당
  const ct = W.court, openYard = W.courtDoor && W.courtDoor.open;
  mapRR(c, X(ct.x0), Z(ct.z0), (ct.x1 - ct.x0) * S, (ct.z1 - ct.z0) * S, 16); const yg = c.createLinearGradient(0, Z(ct.z0), 0, Z(ct.z1)); yg.addColorStop(0, openYard ? 'rgba(112,140,86,.34)' : 'rgba(70,86,56,.22)'); yg.addColorStop(1, openYard ? 'rgba(86,110,70,.24)' : 'rgba(54,66,44,.16)'); c.fillStyle = yg; c.fill();
  c.strokeStyle = 'rgba(160,190,130,.5)'; c.lineWidth = 2; c.setLineDash([8, 6]); c.stroke(); c.setLineDash([]);
  c.font = `700 15px ${FNT}`; c.fillStyle = 'rgba(190,215,160,.85)'; c.fillText('마당', X(ct.cx), Z(ct.zc) - 2);
  c.font = `12px ${FNT}`; c.fillStyle = 'rgba(190,215,160,.6)'; c.fillText('마당으로 자유롭게 출입 가능 · 서쪽 현관 대문', X(ct.cx), Z(ct.zc) + 18);
  // 방
  W.rooms.forEach((r, i) => {
    const cur = roomAt(player.x, player.z) === r, x = X(r.x0) + 4, y = Z(r.z0) + 4, w = (r.x1 - r.x0) * S - 8, h = (r.z1 - r.z0) * S - 8;
    const seen = r.visited || cur, lit = r.lightOn, full = r.complete && r.memoryTaken;
    c.save(); mapRR(c, x, y, w, h, 12); c.clip();
    const base = c.createLinearGradient(0, y, 0, y + h);
    if (lit) { base.addColorStop(0, '#6b4a1f'); base.addColorStop(1, '#45300f'); } else if (seen) { base.addColorStop(0, '#47321f'); base.addColorStop(1, '#2d2014'); } else { base.addColorStop(0, '#241a12'); base.addColorStop(1, '#17100a'); }
    c.fillStyle = base; c.fillRect(x, y, w, h);
    if (seen && !lit) { const pg = c.createLinearGradient(0, y + h, 0, y + h * (1 - r.prog)); pg.addColorStop(0, full ? 'rgba(160,205,120,.55)' : 'rgba(232,184,84,.5)'); pg.addColorStop(1, full ? 'rgba(160,205,120,.2)' : 'rgba(232,184,84,.16)'); c.fillStyle = pg; c.fillRect(x, y + h * (1 - r.prog), w, h * r.prog); }
    if (lit) { const gl = c.createRadialGradient(x + w / 2, y + h * .4, 4, x + w / 2, y + h * .4, w * .7); gl.addColorStop(0, 'rgba(255,226,140,.65)'); gl.addColorStop(1, 'rgba(255,200,90,0)'); c.fillStyle = gl; c.fillRect(x, y, w, h); }
    c.restore();
    mapRR(c, x, y, w, h, 12); c.lineWidth = cur ? 3.5 : 2; c.strokeStyle = cur ? '#fff1c8' : lit ? '#ffd877' : full ? '#a5d37a' : seen ? 'rgba(243,231,211,.7)' : 'rgba(243,231,211,.25)'; if (cur) { c.shadowColor = '#ffe9b0'; c.shadowBlur = 10 + 5 * Math.sin(now * 4); } c.stroke(); c.shadowBlur = 0;
    const cx = x + w / 2, topY = y + h * .3;
    c.textAlign = 'center'; c.globalAlpha = seen ? 1 : .35; drawIcon(c, ROOM_ICON[r.id] || '🏠', cx, topY + 4, Math.min(34, h * .28), '#f0d9a6'); c.globalAlpha = 1;
    c.fillStyle = seen ? '#fbf2dd' : 'rgba(243,231,211,.5)'; c.font = `700 17px ${FNT}`; c.fillText(`${i + 1}. ${r.name.replace('거실 · ', '')}`, cx, topY + 30);
    c.font = `600 13px ${FNT}`;
    c.fillStyle = lit ? '#ffe9a8' : full ? '#c8ea9f' : seen ? '#f0d9a6' : 'rgba(243,231,211,.45)';
    c.fillText(lit ? '불이 켜졌어요' : r.bulbInstalled ? '전구를 달았어요' : r.complete ? (r.memoryTaken ? '이야기 조각 얻음' : '조각이 나타났어요!') : seen ? `${Math.round(r.prog * 100)}% 정리` : '? 아직 가 보지 않은 방', cx, topY + 50);
    // 수집 표시: 정리 · 조각 · 전구
    const chips = [[r.complete, '🧹'], [r.memoryTaken, '🧩'], [lit, '💡']];
    chips.forEach(([ok, ic], k) => { const bx = cx + (k - 1) * 30, by = y + h - 17; c.beginPath(); c.arc(bx, by, 11, 0, 6.3); c.fillStyle = ok ? 'rgba(255,225,140,.9)' : 'rgba(0,0,0,.35)'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = ok ? '#fff1c8' : 'rgba(243,231,211,.3)'; c.stroke(); c.globalAlpha = ok ? 1 : .4; drawIcon(c, ic, bx, by + 4.500, 14, ok ? '#2a1a0c' : '#f3e7d3'); c.globalAlpha = 1; });
  });
  // 문: 열림(초록) / 닫힘(황토) — 열고 닫을 수 있다
  for (const d of W.doors) {
    c.lineCap = 'round'; c.lineWidth = 7; c.strokeStyle = d.open ? '#9bd36b' : '#d9a24a';
    const hl = .55; c.beginPath(); if (d.axis === 'z') { c.moveTo(X(d.x), Z(d.z - hl)); c.lineTo(X(d.x), Z(d.z + hl)); } else { c.moveTo(X(d.x - hl), Z(d.z)); c.lineTo(X(d.x + hl), Z(d.z)); } c.stroke();
    if (d.open) { c.lineWidth = 3; c.strokeStyle = '#2d2014'; c.beginPath(); if (d.axis === 'z') { c.moveTo(X(d.x), Z(d.z - hl)); c.lineTo(X(d.x), Z(d.z + hl)); } else { c.moveTo(X(d.x - hl), Z(d.z)); c.lineTo(X(d.x + hl), Z(d.z)); } c.stroke(); }
  }
  // 나: 맥박 치는 빛 + 화살표
  const px = X(player.x), pz = Z(player.z), dx = -Math.sin(yaw), dz = -Math.cos(yaw), pr = 16 + 5 * Math.sin(now * 4);
  const pg2 = c.createRadialGradient(px, pz, 2, px, pz, pr); pg2.addColorStop(0, 'rgba(255,241,200,.75)'); pg2.addColorStop(1, 'rgba(255,241,200,0)'); c.fillStyle = pg2; c.beginPath(); c.arc(px, pz, pr, 0, 6.3); c.fill();
  c.save(); c.translate(px, pz); c.rotate(Math.atan2(dx, -dz)); c.fillStyle = '#fff6dc'; c.strokeStyle = '#1a120b'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(0, -12); c.lineTo(8, 10); c.lineTo(0, 5); c.lineTo(-8, 10); c.closePath(); c.fill(); c.stroke(); c.restore();
}
$('taskBtn').addEventListener('click', e => { e.stopPropagation(); toggleTasks(); });
$('taskBtn').addEventListener('pointerdown', e => e.stopPropagation());
try { if (localStorage.getItem('nb_tasks_off') === '1') toggleTasks(false); } catch (e) {}
$('mapBtn').addEventListener('click', e => { e.stopPropagation(); toggleMap(); });
$('mapBtn').addEventListener('pointerdown', e => e.stopPropagation());
mapEl.addEventListener('pointerdown', e => e.stopPropagation());
mapEl.addEventListener('click', () => toggleMap(false));

/* ============ 길잡이(튜토리얼) ============ */
const TUT = [
  { ev: 'clean', t: '창호지부터 닦아 보기', d: '먼지털이를 들고 있어요. 앞에 보이는 창호지에 대고 마우스를 누른 채 이리저리 문질러 보세요.' },
  { ev: 'look', t: '둘러보기', d: '누르지 않고 마우스만 움직이면 고개가 돌아가요. Esc로 커서를 풀어요.' },
  { ev: 'move', t: '걸어 보기', d: 'W 앞 · S 뒤 · A/D 옆걸음. 손전등 불빛이 닿는 곳만 보여요.' },
  { ev: 'tool', t: '도구 바꾸기', d: '더러운 곳마다 맞는 도구가 달라요. 숫자 3으로 걸레를 들고 장롱이나 경대를 닦아 보세요. 맞는 도구는 초록으로 깜박여요.' },
  { ev: 'drag', t: '가구 옮기기', d: '손(1)으로 가구·잡동사니·세숫대야를 끌어 어디든 옮겨요. 끄는 동안 R로 돌리고, 다른 가구 위에도 올릴 수 있어요. 옮기면 밑에 쌓인 먼지가 드러나요.' },
];
if (LITE) {   // 폰·패드에는 글쇠가 없으니 화면 단추 기준으로 안내한다
  TUT[2].d = '왼쪽 ‘이동’ 단추를 누른 채 가고 싶은 쪽으로 밀어요. 손전등 불빛이 닿는 곳만 보여요.';
  TUT[1].d = '오른쪽 ‘시점’ 단추를 누른 채 밀거나, 손 도구로 빈 곳을 끌어 둘러보세요.';
  TUT[0].d = '먼지털이를 들고 있어요. 앞에 보이는 창호지를 손가락으로 이리저리 문질러 보세요.';
  TUT[3].d = '더러운 곳마다 맞는 도구가 달라요. 아래에서 걸레를 골라 장롱이나 경대를 닦아 보세요. 맞는 도구는 초록으로 깜박여요.';
  TUT[4].d = '손 도구로 가구·잡동사니·세숫대야를 끌어 옮겨요. 끄는 동안 ‘회전’을 누르면 돌아가요. 옮기면 밑에 쌓인 먼지가 드러나요.';
  document.querySelector('#title small').textContent = '이동·시점 단추로 걷고 둘러보기 · 도구를 고르고 손가락으로 문지르기';
}
let tutIdx = -1, tutLock = false;
const tutEl = $('tut');
let tutShown = -2;
function tutRender(result = '') {
  const open = tutIdx >= 0; document.body.classList.toggle('tutOn', open);
  if (!open) { tutEl.classList.remove('show'); tutShown = -2; return; }
  const draw = () => {
    const done = tutIdx >= TUT.length, st = TUT[tutIdx], n = TUT.length;
    tutEl.classList.toggle('firstWipe', mobile && st?.ev === 'clean');
    tutEl.classList.add('show');
    tutEl.innerHTML = `<div class="seal">길</div><div class="tb"><h4>${done ? '이제 혼자서도 괜찮아요' : st.t}</h4><p>${done ? '왼쪽 청소 목록을 따라 방을 정리하면 기억 조각이 나타나요. 광에서 전구를 찾아 방마다 달면 집이 깨어납니다.' : st.d}</p><div class="bt"><button id="tutRe">처음부터 (H)</button><div class="nav"><button id="tutPrev"${tutIdx <= 0 ? ' disabled' : ''}>이전</button><span class="cnt">${done ? n : tutIdx + 1}/${n}</span><button id="tutNext"${done ? ' disabled' : ''}>다음</button><button id="tutSkip">${done ? '닫기' : '건너뛰기'}</button><kbd>H</kbd></div></div></div>`;
    if (result && st?.ev === 'look') {
      const badge = document.createElement('span');
      badge.className = 'cleanResult';
      badge.textContent = result;
      const heading = tutEl.querySelector('h4');
      heading.prepend(badge, '  →  ');
      heading.setAttribute('role', 'status');
      tutEl.querySelector('.seal').textContent = '✓';
    }
    $('tutSkip').onclick = e => { e.stopPropagation(); tutStop(); };
    $('tutRe').onclick = e => { e.stopPropagation(); tutStart(); };
    $('tutPrev').onclick = e => { e.stopPropagation(); tutStep(-1); };
    $('tutNext').onclick = e => { e.stopPropagation(); tutStep(1); };
    for (const b of tutEl.querySelectorAll('button')) b.addEventListener('pointerdown', e => e.stopPropagation());
  };
  if (tutShown !== -2 && tutShown !== tutIdx) { tutEl.classList.add('fade'); setTimeout(() => { draw(); tutEl.classList.remove('fade'); }, 150); } else draw();
  tutShown = tutIdx;
}
function tutStep(d) { if (tutIdx < 0 || tutLock) return; const n = Math.max(0, Math.min(TUT.length - 1, tutIdx + d)); if (n === tutIdx) return; tutIdx = n; tutDist = tutLook = 0; tutRender(); }
function tutToggle() { if (tutIdx >= 0) tutStop(); else tutStart(); }
function tutStart() { if (started && tool === 'hand') setTool('duster'); tutIdx = 0; tutDist = tutLook = 0; tutLock = false; tutRender(); }
function tutStop() { stats.guide(tutIdx >= TUT.length ? 'done' : 'skip'); tutIdx = -1; tutRender(); try { localStorage.setItem('nb_tut', 'done'); } catch {} }
function tutEvent(name, result = '') {
  if (tutIdx < 0 || tutIdx >= TUT.length || tutLock || TUT[tutIdx].ev !== name) return;
  tutLock = true; tutEl.classList.add('ok'); chime(740); stats.log('tutorial', { step: name, result: 'done' });
  setTimeout(() => { tutIdx++; tutLock = false; tutEl.classList.remove('ok'); tutDist = tutLook = 0; tutRender(result); if (tutIdx >= TUT.length) setTimeout(() => { if (tutIdx >= TUT.length) tutStop(); }, 9000); }, 900);
}
$('tutBtn').addEventListener('click', e => { e.stopPropagation(); if (started) tutStart(); });
$('tutBtn').addEventListener('pointerdown', e => e.stopPropagation());
function tutAuto() { if (!SEEN_TUT() && !params.has('notut') && !params.has('tour') && !params.has('stage')) tutStart(); }

/* ============ 디버그 · 검증용 ============ */
function forceRoom(r, f) {
  for (const cl of W.cleanables) {
    if (cl.room !== r || cl.hidden) continue; const cw = cl.c.width / cl.GN, ch = cl.c.height / cl.GN;
    for (let gy = 0; gy < cl.GN; gy++) for (let gx = 0; gx < cl.GN; gx++) { const k = gy * cl.GN + gx; if (!cl.active[k] || cl.cleared[k]) continue; if (((gx * 7 + gy * 13 + cl.id.length * 5) % 10) / 10 < f) { cl.ctx.clearRect(gx * cw - 1, gy * ch - 1, cw + 2, ch + 2); cl.cleared[k] = true; cl.done++; } }
    cl.frac = cl.done / cl.total; cl.dirty = true;
  }
}
function freeSpot(r) {
  const cands = [[r.cx, r.zc], [r.cx, r.zc - 1.1], [r.cx, r.zc + 1.1], [r.cx - 1.3, r.zc], [r.cx + 1.3, r.zc], [r.cx - 1.4, r.zc - 1.2], [r.cx + 1.4, r.zc - 1.2], [r.cx - 1.4, r.zc + 1.2], [r.cx + 1.4, r.zc + 1.2]];
  for (const [x, z] of cands) if (x > r.x0 + .45 && x < r.x1 - .45 && z > r.z0 + .45 && z < r.z1 - .45 && !blocked(x, z)) return [x, z];
  return [r.cx, r.zc];
}
window.__game = { composer, renderer, scene, gfx: () => ({ level: PERF.level, cpu: !!cpuRender, lite: LITE, pr: renderer?.getPixelRatio(), shadow: renderer?.shadowMap.enabled, ao: gtao?.enabled, bloom: bloom?.enabled, reflOff: !!W.reflOff, pool: !!poolLights }),
  runDemo, gtao,
  setMorn(v) { mornOverride = v; }, roach(x, z) { return W.addBug({ kind: 'roach', room: roomAt(player.x, player.z), pos: new THREE.Vector3(x, .012, z) }); },
  piles, bag, rag, W, player, camera, THREE, blocked, freeSpot, get tool() { return tool; }, setTool,
  tp(x, z, y = 0) { player.set(x, 1.5, z); yaw = y; },
  look(y, p = 0) { yaw = y; pitch = p; },
  clean(i, f = 1) { forceRoom(W.rooms[i], f); updateTasks(true); },
  solve(i) {
    const r = W.rooms[i]; r.moved = r.moveNeed; W.furniture.filter(f => f.room === r && f.movable).forEach(f => { if (f.under) { f.under.hidden = false; f.under.mesh.visible = true; } });
    W.containers.filter(c => c.room === r && !c.open).forEach(openContainer); piles.filter(p => p.room === r).forEach(p => { p.taken = true; p.mesh.visible = false; });
    forceRoom(r, 1); W.items.filter(it => it.room === r && it.req && !it.taken).forEach(it => { it.taken = true; it.mesh.visible = false; bag.push(it); }); renderBag(); W.junk.filter(j => j.room === r).forEach(j => { j.taken = true; j.mesh.visible = false; });
    if (r.id === 'gwang' && W.bulbCrate) { W.bulbCrate.revealed = true; W.bulbCrate.taken = true; W.bulbCrate.mesh.visible = false; bulbsHeld = 7; renderBag(); }
    W.bugs.filter(b => b.room === r).forEach(b => { b.alive = false; b.disposed = true; b.mesh.visible = false; }); updateTasks(true); updateTasks(true);
  },
  unlock(i) { const d = W.rooms[i].door; if (d) { d.locked = false; d.open = true; d.col.off = true; d.amt = 1; } },
  openWin(i) { W.rooms[i].openTarget = 1; W.rooms[i].open = 1; syncCourtPass(W.rooms[i]); },
  setLights(on) { for (const r of W.rooms) { if (on) { r.bulbInstalled = true; r.bulbMesh.visible = true; r.lightOn = true; r.lightAmt = 1; } else { r.lightOn = false; r.lightAmt = 0; } } },
  useSocket, startMemoryFilm, playIntro, takeBulbCrate, placeBasin: placeBasinFromClick,
  get bulbsHeld() { return bulbsHeld; }, get placingBasin() { return placingBasin; }, get filmOpen() { return filmOpen; },
  get state() { return { started, ended, room: roomAt(player.x, player.z).id }; },
};
// ?stage=3 → 앞 방들의 할 일·기억 조각을 모두 처리하고 3단계부터 시작
function jumpToStage(n) {
  const last = clamp(Math.round(n), 1, W.rooms.length) - 1;
  for (let i = 0; i < last; i++) {
    const r = W.rooms[i];
    window.__game.solve(i);
    const m = r.memory;
    if (m) { m.revealed = true; m.taken = true; m.mesh.visible = false; m.light.intensity = 0; }
    r.memoryTaken = true;
    if (r.door) { r.door.locked = false; r.door.open = true; r.door.col.off = true; r.door.amt = 1; }
  }
  if (last >= 4 && W.courtDoor) W.courtDoor.locked = false;
  const r = W.rooms[last]; const [sx, sz] = freeSpot(r);
  player.set(sx, 1.5, sz);
  renderBag();
  return r;
}
window.__game.piles = piles; __game.perf = PERF; __game.gi = () => ({ giOn, torch: giTorch.intensity, sun: giSun.intensity }); window.__game.furnOf = furnOfContainer; window.__game.drag = () => drag; window.__game.torchDbg = () => ({ i: torch.intensity, near: 1 }); window.__game.surfaceAt = surfaceAt;
window.__game.jumpToStage = jumpToStage;
// 성능 측정 도구: 화면 주사율·창 크기와 무관하게 '한 프레임을 그리는 데 걸리는 시간'(GPU 완료까지)을 잰다
window.__game.cpu = () => cpuRender && { ms: +cpuMs.toFixed(1), scale: +cpuScale.toFixed(2), size: [canvas.width, canvas.height], run: cpuRender };
if(renderer) window.__game.bench = (n = 30) => { const gl = renderer.getContext(); gl.finish(); const t0 = performance.now(); for (let i = 0; i < n; i++) composer.render(); gl.finish(); const ms = (performance.now() - t0) / n; const i = renderer.info; return { ms: +ms.toFixed(2), fps: +(1000 / ms).toFixed(0), calls: i.render.calls, tris: i.render.triangles, tex: i.memory.textures, geo: i.memory.geometries, px: [renderer.domElement.width, renderer.domElement.height] }; };
window.__game.spawnBasin = spawnBasin;
window.__game.removeBasin = removeBasin;
if (params.has('stage')) jumpToStage(+params.get('stage'));
// ?tour → 킬스트 없이 일곱 방을 걸어 다니는 구경 모드. 장지문을 전부 열어 둔다.
const TOUR = params.has('tour');
if (TOUR || params.has('stage')) { /* 마당 문은 구경·단계 점프에서 열어 둔다 */ }
if (TOUR) W.doors.forEach(d => { d.locked = false; d.open = true; d.col.off = true; d.amt = 1; });
if (params.has('room')) { const i = +params.get('room'); const [sx, sz] = freeSpot(W.rooms[i]); player.set(sx, 1.5, sz); }
if (params.has('solve')) for (const s of params.get('solve').split(',')) window.__game.solve(+s);
if (params.has('open')) for (const s of params.get('open').split(',')) { window.__game.unlock(+s); window.__game.openWin(+s); }
if (params.has('lights')) window.__game.setLights(true);

/* ---------- 설정 · 저장 ---------- */
{
  const SAVE_KEY = 'nb_save', G = window.__game;
  const volEl = $('setVol'), sensEl = $('setSens');
  // ----- 그래픽 품질: 자동(느리면 알아서 낮춤) / 낮음 / 보통 / 높음 -----
  const QUAL = { low: { pr: .75, ao: false, bloom: false, refl: false }, mid: { pr: 1, ao: true, bloom: true, refl: false }, high: { pr: Math.min(devicePixelRatio, mobile ? 1 : 2), ao: true, bloom: true, refl: true } };
  function applyQuality() {
    if(!renderer) return;
    const q = QUAL[SET.q]; if (!q) { gtao.enabled = !LITE; bloom.enabled = !LITE; if (LITE) W.reflOff = true; perfTo(LITE ? Math.max(4, START_LEVEL) : START_LEVEL); return; }   // 자동: 원본 화질에서 시작, PERF 가 필요할 때 낮춘다
    renderer.setPixelRatio(q.pr); resize(); gtao.enabled = q.ao; bloom.enabled = q.bloom; W.reflOff = !q.refl;
  }
  const qEl = $('setQual');
  if (!renderer) qEl.disabled=true;
  qEl.value = renderer ? SET.q : 'auto'; qEl.addEventListener('change', () => { SET.q = qEl.value; saveSettings(); try { localStorage.removeItem(GFX_KEY); } catch {} if (PERF.level >= 4 && !LITE) { location.reload(); return; }   // 조명까지 줄인 뒤에는 처음부터 다시 켜야 원본 화질이 온전히 돌아온다
    PERF.level = 0; PERF.from = 0; if (SET.q === 'auto') { renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1 : 2)); resize(); W.reflOff = LITE; } applyQuality(); saveSettings(); });
  applyQuality();
  volEl.value = SET.vol; sensEl.value = SET.sens; $('setVolV').textContent = Math.round(SET.vol * 100); $('setSensV').textContent = SET.sens.toFixed(1);
  volEl.addEventListener('input', () => { SET.vol = +volEl.value; $('setVolV').textContent = Math.round(SET.vol * 100); if (master) master.gain.value = .9 * SET.vol; saveSettings(); });
  sensEl.addEventListener('input', () => { SET.sens = +sensEl.value; $('setSensV').textContent = SET.sens.toFixed(1); saveSettings(); });
  $('setBtn').addEventListener('click', e => { e.stopPropagation(); $('lightPanel').classList.remove('show'); $('setPanel').classList.toggle('show'); });
  for (const id of ['setBtn', 'setPanel']) $(id).addEventListener('pointerdown', e => e.stopPropagation());
  $('setLang').addEventListener('click', () => { const next=LANG === 'ko' ? 'en' : LANG === 'en' ? 'zh' : 'ko'; location.href = location.pathname + '?noplan' + (setLang(next) ? '' : '&lang='+next); });
  $('setFull').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); });
  $('setStory')?.addEventListener('click', () => { $('setPanel').classList.remove('show'); playIntro(); });
  { const b = $('setStats'), draw = () => { b.textContent = stats.metrics.on ? '익명 플레이 통계: 켜짐' : '익명 플레이 통계: 꺼짐'; };
    if (stats.metrics.ready) { draw(); b.addEventListener('click', () => { stats.metrics.choose(!stats.metrics.on); draw(); }); } else { b.hidden = true; $('setPriv').hidden = true; }
    $('setPriv').addEventListener('click', () => window.open('privacy.html', '_blank', 'noopener')); }
  $('setNew').addEventListener('click', () => { if (confirm('저장된 진행을 지우고 처음부터 다시 시작할까요?')) { try { localStorage.removeItem(SAVE_KEY); } catch {} location.href = location.pathname + '?noplan'; } });
  addEventListener('keydown', e => { if (e.key === 'Escape') $('setPanel').classList.remove('show'); });
  $('gear').addEventListener('click', () => $('setPanel').classList.remove('show'));

  // ----- 방 안 진행 (v2): 닦은 칸·치운 잡동사니·옮긴 가구·열린 서랍·잡은 벌레·위치 -----
  const bug0 = W.bugs.length;                       // 로드 직후 있던 벌레 수 (이후 생긴 바퀴는 저장하지 않는다)
  const open = r => !r.complete;                    // 끝난 방은 solve() 로 복원하므로 방 안 상태는 안 저장
  const inRoomState = () => ({
    clean: W.cleanables.map((cl, i) => (cl.room && open(cl.room) && cl.done > 0) ? (cl.finished ? { i, f: 1, d: cl.done } : { i, b: packBits(cl.cleared) }) : null).filter(Boolean),
    junk: W.junk.map((j, i) => (j.taken && j.room && open(j.room)) ? i : -1).filter(i => i >= 0),
    furn: W.furniture.map((f, i) => (f.movable && f.moved && open(f.room)) ? { i, x: +f.group.position.x.toFixed(3), z: +f.group.position.z.toFixed(3), y: +f.group.rotation.y.toFixed(3), hw: f.hw, hd: f.hd } : null).filter(Boolean),
    cont: W.containers.map((c, i) => (c.open && open(c.room)) ? i : -1).filter(i => i >= 0),
    bugs: W.bugs.slice(0, bug0).map((b, i) => (!b.alive && open(b.room)) ? i : -1).filter(i => i >= 0),
    pos: [+player.x.toFixed(2), +player.z.toFixed(2), +yaw.toFixed(2)],
  });
  const snapshot = () => ({
    v: 2, t: Date.now(), bulbsHeld, memOrder: [...memOrder], bag: bag.map(i => i.id),
    court: W.courtDoor ? { open: !!W.courtDoor.open, locked: !!W.courtDoor.locked } : null,
    room: roomAt(player.x, player.z).id, warm: warmPct,
    rooms: W.rooms.map(r => ({ id: r.id, complete: !!r.complete, mem: !!r.memoryTaken, bulb: !!r.bulbInstalled, lit: !!r.lightOn, door: r.door ? !!r.door.open : false, win: r.openTarget || 0 })),
    inroom: inRoomState(),
  });
  function applyInRoom(s) {
    const q = s.inroom; if (!q) return;
    for (const e of q.clean || []) {
      const cl = W.cleanables[e.i]; if (!cl) continue;
      if (e.f) { finishClean(cl, true); cl.done = e.d; cl.frac = cl.total ? e.d / cl.total : 1; continue; }
      const cleared = unpackBits(e.b, cl.GN * cl.GN), cw = cl.c.width / cl.GN, ch = cl.c.height / cl.GN;
      cl.ctx.globalCompositeOperation = 'destination-out'; cl.ctx.fillStyle = '#000'; cl.ctx.globalAlpha = 1;
      let n = 0;
      cleared.forEach((v, k) => { if (!v) return; cl.cleared[k] = true; cl.prog[k] = 1; n++; const gx = k % cl.GN, gy = (k / cl.GN) | 0; cl.ctx.fillRect(gx * cw - 1, gy * ch - 1, cw + 2, ch + 2); });
      cl.ctx.globalCompositeOperation = 'source-over';
      cl.done = n; cl.frac = cl.total ? n / cl.total : 1; cl.dirty = true;
      if (cl.autoFinish && cl.frac >= (cl.doneFrac || DONE_FRAC)) finishClean(cl, true);
    }
    for (const i of q.junk || []) { const j = W.junk[i]; if (j) { j.taken = true; j.t = 1; j.mesh.visible = false; } }
    for (const e of q.furn || []) {
      const f = W.furniture[e.i]; if (!f) continue;
      const dx = e.x - f.group.position.x, dz = e.z - f.group.position.z;
      f.group.position.x = e.x; f.group.position.z = e.z; f.group.rotation.y = e.y; f.hw = e.hw; f.hd = e.hd;
      if (f.col) Object.assign(f.col, { x0: e.x - f.hw, x1: e.x + f.hw, z0: e.z - f.hd, z1: e.z + f.hd });
      if (f.ao) f.ao.position.set(e.x, .011, e.z);
      f.moved = true; f.room.moved++; if (f.under) { f.under.hidden = false; f.under.mesh.visible = true; }
      // 이어하기 전에 생성된 찻잔·그릇만 상과 함께 이동. 늦게 로드되면 put에서 복원된 위치를 사용한다.
      for (const p of W.props) if (p.tableId === f.id) {
        p.mesh.position.x += dx;
        p.mesh.position.z += dz;
      }
    }
    for (const i of q.cont || []) { const c = W.containers[i]; if (c && !c.open) openContainer(c); }
    for (const i of q.bugs || []) { const b = W.bugs[i]; if (b) { b.alive = false; b.disposed = true; b.mesh.visible = false; } }
    if (q.pos) { player.x = q.pos[0]; player.z = q.pos[1]; player.y = 1.5; yaw = q.pos[2]; }
  }
  const writeSave = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(snapshot())); } catch {} };
  const readSave = () => { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); return s && Array.isArray(s.rooms) && s.rooms.length === W.rooms.length && W.rooms.every(r => s.rooms.some(q => q?.id === r.id)) && (s.v === 1 || s.v === 2) ? s : null; } catch { return null; } };
  function applySave(s) {
    W.rooms.forEach((r, i) => {
      const q = s.rooms.find(x => x.id === r.id); if (!q) return;
      if (q.complete) { G.solve(i); r.complete = true; const m = r.memory; if (m && q.mem) { m.revealed = true; m.taken = true; m.mesh.visible = false; m.light.intensity = 0; r.memoryTaken = true; } }
      if (q.door && r.door) { r.door.locked = false; r.door.open = true; r.door.col.off = true; r.door.amt = 1; }
      if (q.win) { r.openTarget = 1; r.open = 1; syncCourtPass(r); }
      if (q.bulb) { r.bulbInstalled = true; r.bulbMesh.visible = true; }
      if (q.lit) { r.lightOn = true; r.lightAmt = 1; }
    });
    if (W.courtDoor && s.court) { W.courtDoor.locked = s.court.locked; if (s.court.open) { W.courtDoor.open = true; W.courtDoor.col.off = true; W.courtDoor.amt = 1; } }
    bulbsHeld = s.bulbsHeld || 0;
    for (const id of s.bag || []) if (!bag.some(i => i.id === id)) { const it = W.items.find(x => x.id === id); if (it) { it.taken = true; it.mesh.visible = false; bag.push(it); } }
    memOrder.length = 0; memOrder.push(...(s.memOrder || []));
    const r0 = W.rooms.find(r => r.id === s.room); if (r0) { const [sx, sz] = freeSpot(r0); player.set(sx, 1.5, sz); }
    applyInRoom(s);
    renderBag(); updateTasks(true);
  }
  const saved = previewIntro ? null : readSave();
  $('goContinue').addEventListener('click', e => {
    e.stopPropagation(); if (started || filmOpen || $('start').style.opacity === '0') return;
    if (wentOut) { wentOut = false; document.body.classList.remove('titleMode'); $('start').style.opacity = '0'; setTimeout(() => { $('start').style.display = 'none'; }, 700); started = true; return; }
    if (saved) { titleEnd(); applySave(saved); begin({ isContinue: true }); }
  });
  onFresh = () => { try { localStorage.removeItem(SAVE_KEY); } catch {} if (wentOut) { location.href = location.pathname + '?noplan'; return false; } };
  drawStart(saved && [(W.rooms.find(r => r.id === saved.room) || W.court).name, `정리한 방 ${saved.rooms.filter(r => r.complete).length}/7`, ...(saved.warm ? [`집의 온기 ${saved.warm}%`] : [])]);
  if (params.has('continue') && saved) applySave(saved);
  const testRun = previewIntro || ['autostart', 'stage', 'solve', 'tour', 'room', 'lights'].some(k => params.has(k)) && !params.has('continue');
  if (!testRun) window.addEventListener('pagehide', () => { if (started && !ended) writeSave(); });
  if (!testRun) { setInterval(() => { if (started && !ended && !modalOpen) writeSave(); }, 4000); document.addEventListener('visibilitychange', () => { if (document.hidden && started && !ended) writeSave(); }); }
  titleStart();
  G.save = writeSave; G.load = () => { const s = readSave(); if (s) applySave(s); return !!s; }; G.snapshot = snapshot;
}
// 첫 화면 전에 모든 재질을 한꺼번에 컴파일해 둔다. 그리면서 하나씩 하면 그때마다 화면이 멈춘다(그동안 표지 그림이나 오프닝 영상이 보인다)
const go = () => { last = performance.now(); PERF.from = 0; requestAnimationFrame(frame); };
if (renderer) {
  renderer.debug.checkShaderErrors = params.has('shaderlog');
  renderer.setRenderTarget(composer.renderTarget1);
  const ready = renderer.compileAsync(scene, camera).catch(() => {}); renderer.setRenderTarget(null);
  Promise.race([ready, new Promise(r => setTimeout(r, 25000))]).then(go);
} else go();
