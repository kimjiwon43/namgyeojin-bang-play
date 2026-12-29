// 튕긴 빛(간접광): 방마다 여섯 면을 작은 조각으로 나눠 빛이 몇 번 튕기는지 계산하고(래디오시티),
// 결과를 방 안의 격자에 담아 모든 재질이 읽는다. 벽·천장·바닥뿐 아니라 옮기는 가구에도 똑같이 걸린다.
// 전구에서 온 빛과 창에서 온 빛을 따로 담아, 불을 켜거나 창을 여는 만큼만 섞는다.
import * as THREE from 'three';
const NX = 12, NY = 8, NZ = 12, MAX = 7, IN = .12, H = 2.6;
export const gi = { amt: new Float32Array(MAX * 2), ready: false };
const box = new Float32Array(MAX * 4);
const PARS = /* glsl */`
#if defined( STANDARD ) && defined( GI_ON )
uniform highp sampler3D giTex; uniform vec4 giBox[${MAX}]; uniform vec2 giAmt[${MAX}];
vec3 giPart(vec3 t, float slab, vec3 n){
  vec3 s = vec3(${NX}.,${NY * 4}.,${NZ * MAX}.);
  vec4 a = textureLod(giTex, (t + vec3(0., slab*${NY}., 0.)) / s, 0.), b = textureLod(giTex, (t + vec3(0., (slab+1.)*${NY}., 0.)) / s, 0.);
  return a.rgb * max(.25 + .5 * dot(b.xyz, n), .03);
}
// 어느 방 안인지(없으면 -1). 반복문에서는 번호만 찾고 텍스처는 밖에서 한 번 읽는다: 안에서 읽으면 드라이버가 전부 펼쳐 첫 실행이 10초 넘게 멈춘다
int giRoom(vec3 q){ int k = -1; if (q.y < ${H.toFixed(2)} + .1) for (int i = 0; i < ${MAX}; i++) { vec4 b = giBox[i]; if (q.x > b.x && q.x < b.z && q.z > b.y && q.z < b.w) k = i; } return k; }
vec3 giLight(int k, vec3 q, vec3 n){
  if (k < 0) return vec3(0.);
  vec4 b = giBox[k]; vec2 m = giAmt[k];
  vec3 f = clamp((q - vec3(b.x, 0., b.y) - ${IN}) / (vec3(b.z - b.x, ${H.toFixed(2)}, b.w - b.y) - ${2 * IN}), 0., 1.);
  vec3 t = .5 + f * vec3(${NX - 1}., ${NY - 1}., ${NZ - 1}.); t.z += float(k) * ${NZ}.;
  return giPart(t, 0., n) * m.x + giPart(t, 2., n) * m.y;
}
#endif
`;
export function giInstall() { // 재질이 처음 그려지기 전에 불러야 한다
  const C = THREE.ShaderChunk;
  C.lights_pars_begin += PARS;
  const mark = 'vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );';
  if (!C.lights_fragment_begin.includes(mark)) { console.warn('간접광: three 셰이더 구조가 달라 끕니다'); return; }
  C.lights_fragment_begin = '#define GI_USED\n' + C.lights_fragment_begin.replace(mark, mark + `
	#if defined( STANDARD ) && defined( GI_ON )
		irradiance += giLight( giK, giQ, giN );
	#endif`);
  // 마당 등은 그림자가 없어 지붕을 뚫고 방 안까지 비춘다. decay 1.37 로 표시해 두고 방 안쪽 면에서는 뺀다
  const pl = 'getPointLightInfo( pointLight, geometryPosition, directLight );', st = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';
  C.lights_fragment_begin = C.lights_fragment_begin.replace(st, `#if defined( STANDARD ) && defined( GI_ON )
	mat3 giV = mat3( viewMatrix ); vec3 giN = normalize( geometryNormal * giV ), giQ = cameraPosition - vViewPosition * giV + giN * .06; int giK = giRoom( giQ ); bool giIn = giK >= 0;
	#else
	bool giIn = false;
	#endif
	` + st).replace(pl, pl + ' if ( giIn && abs( pointLight.decay - 1.37 ) < .002 ) directLight.color = vec3( 0. );');
  C.common = '#define GI_ON\n' + C.common;
  for (const k of ['standard', 'physical']) Object.assign(THREE.ShaderLib[k].uniforms, { giTex: { value: tex }, giBox: { value: box }, giAmt: { value: gi.amt } });
}
const data = new Uint16Array(NX * NY * 4 * NZ * MAX * 4), tex = new THREE.Data3DTexture(data, NX, NY * 4, NZ * MAX);
tex.format = THREE.RGBAFormat; tex.type = THREE.HalfFloatType; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.unpackAlignment = 1;

const ALB = { wall: [.56, .44, .31], wpaper: [.55, .50, .34], wplank: [.27, .20, .14], clay: [.52, .43, .31], jang: [.52, .38, .19], maru: [.21, .12, .075], earth: [.26, .20, .15], ceil: [.13, .10, .075] };
export function giBuild(rooms) {
  const half = THREE.DataUtils.toHalfFloat;
  rooms.slice(0, MAX).forEach((r, ri) => {
    const W = r.x1 - r.x0, D = r.z1 - r.z0; box.set([r.x0, r.z0, r.x1, r.z1], ri * 4);
    const wa = ALB[{ bueok: 'clay', sarang: 'wpaper', geonneon: 'wpaper', gwang: 'wplank', darak: 'wplank' }[r.id] || 'wall'], fa = ALB[{ geosil: 'maru', bueok: 'earth', gwang: 'earth' }[r.id] || 'jang'];
    // 조각: 위치, 안쪽을 보는 방향, 넓이, 반사색
    const P = [];
    const face = (o, u, v, n, lu, lv, alb, side) => { const a = Math.round(lu / .42), b = Math.round(lv / .42), A = lu * lv / a / b;
      for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) { const s = (i + .5) / a * lu, t = (j + .5) / b * lv; P.push({ x: o[0] + u[0] * s + v[0] * t, y: o[1] + u[1] * s + v[1] * t, z: o[2] + u[2] * s + v[2] * t, n, A, alb, side }); } };
    face([0, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], W, D, fa, 'floor'); face([0, H, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], W, D, ALB.ceil, 'ceil');
    face([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], W, H, wa, 'north'); face([0, 0, D], [1, 0, 0], [0, 1, 0], [0, 0, -1], W, H, wa, 'south');
    face([0, 0, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0], D, H, wa, 'west'); face([W, 0, 0], [0, 0, 1], [0, 1, 0], [-1, 0, 0], D, H, wa, 'east');
    const N = P.length, F = new Float32Array(N * N);
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) { const a = P[i], b = P[j], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d2 = dx * dx + dy * dy + dz * dz;
      const ci = dx * a.n[0] + dy * a.n[1] + dz * a.n[2], cj = -(dx * b.n[0] + dy * b.n[1] + dz * b.n[2]); if (ci <= 0 || cj <= 0) continue;
      const g = ci * cj / d2 / (Math.PI * d2 + (a.A + b.A) * .5); F[i * N + j] = g * b.A; F[j * N + i] = g * a.A; }
    const bounce = B0 => { // 튕긴 뒤 각 조각이 내보내는 빛
      let cur = B0; const sum = Float32Array.from(B0);
      for (let k = 0; k < 4; k++) { const nx = new Float32Array(N * 3);
        for (let i = 0; i < N; i++) { let r0 = 0, g0 = 0, b0 = 0; for (let j = 0; j < N; j++) { const f = F[i * N + j]; if (!f) continue; r0 += f * cur[j * 3]; g0 += f * cur[j * 3 + 1]; b0 += f * cur[j * 3 + 2]; } const a = P[i].alb; nx[i * 3] = r0 * a[0]; nx[i * 3 + 1] = g0 * a[1]; nx[i * 3 + 2] = b0 * a[2]; }
        for (let q = 0; q < sum.length; q++) sum[q] += nx[q]; cur = nx; }
      return sum; };
    // ① 전구: 갓이 있어 위로는 조금만 간다
    const L = [r.bulbPos.x - r.x0, r.bulbPos.y - .06, r.bulbPos.z - r.z0], c = r.bulbCol, E1 = new Float32Array(N * 3);
    P.forEach((p, i) => { const dx = L[0] - p.x, dy = L[1] - p.y, dz = L[2] - p.z, d = Math.hypot(dx, dy, dz), co = (dx * p.n[0] + dy * p.n[1] + dz * p.n[2]) / d; if (co <= 0) return; const e = 7 * co / (d * d + .05) * (dy < 0 ? .22 : 1); E1[i * 3] = e * c.r * p.alb[0]; E1[i * 3 + 1] = e * c.g * p.alb[1]; E1[i * 3 + 2] = e * c.b * p.alb[2]; });
    // ② 창: 새벽 하늘이 창 크기만큼 빛난다
    const E2 = new Float32Array(N * 3), al = r.winSide === 'north' || r.winSide === 'south';
    if (r.winSide && r.winSpan) P.forEach((p, i) => { if (p.side !== r.winSide) return; const s = al ? p.x : p.z; if (s < r.winSpan[0] - .1 || s > r.winSpan[1] + .1 || p.y < r.winY[0] - .1 || p.y > r.winY[1] + .1) return; E2[i * 3] = 3.3; E2[i * 3 + 1] = 4.0; E2[i * 3 + 2] = 5.2; });
    [bounce(E1), bounce(E2)].forEach((B, si) => {
      for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
        const px = IN + (W - 2 * IN) * x / (NX - 1), py = IN + (H - 2 * IN) * y / (NY - 1), pz = IN + (D - 2 * IN) * z / (NZ - 1);
        let r0 = 0, g0 = 0, b0 = 0, vx = 0, vy = 0, vz = 0, lum = 0;
        for (let i = 0; i < N; i++) { const p = P[i], dx = p.x - px, dy = p.y - py, dz = p.z - pz, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2), co = -(dx * p.n[0] + dy * p.n[1] + dz * p.n[2]) / d; if (co <= 0) continue;
          const w = p.A * co / (d2 + p.A * .35) / Math.PI, R = B[i * 3] * w, G = B[i * 3 + 1] * w, Bl = B[i * 3 + 2] * w, l = R * .3 + G * .59 + Bl * .11; r0 += R; g0 += G; b0 += Bl; lum += l; vx += l * dx / d; vy += l * dy / d; vz += l * dz / d; }
        const at = (y2, v) => { const k = ((ri * NZ + z) * NY * 4 + y2) * NX + x; for (let q = 0; q < 4; q++) data[k * 4 + q] = half(v[q]); };
        lum = lum || 1; at(si * 2 * NY + y, [r0, g0, b0, 1]); at((si * 2 + 1) * NY + y, [vx / lum, vy / lum, vz / lum, 1]);
      }
    });
  });
  tex.needsUpdate = true; gi.ready = true;
}
// 매 프레임: 방마다 전구 빛과 창빛의 양. 열린 문으로는 옆방 빛이 조금 넘어온다
export function giUpdate(rooms, doors, sun, fill) {
  for (let i = 0; i < Math.min(MAX, rooms.length); i++) { const r = rooms[i]; const open = r.open * r.open * (3 - 2 * r.open);
    gi.amt[i * 2] = r.lightAmt * fill * 1.7; gi.amt[i * 2 + 1] = (.05 + .13 * (r.winSm || 0) + .62 * open) * sun; }
}
