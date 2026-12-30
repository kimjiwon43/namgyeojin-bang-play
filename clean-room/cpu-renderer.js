// WebGL 을 쓸 수 없는 기기에서 장면을 2D 캔버스에 직접 그린다.
// 모양·텍스처를 한 번만 형식화 배열로 바꿔 두고, 삼각형을 가로줄 단위로 칠해 객체 생성 없이 돌아간다.
import * as THREE from 'three';
const NEAR = .08, MAX_TEX = 512;
const clamp = (n, a, b) => n < a ? a : n > b ? b : n;
const pow2 = n => { let p = 1; while (p * 1.5 <= n) p *= 2; return Math.min(MAX_TEX, p); };

export function makeCpuRenderer(canvas, scene, camera) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas unavailable');

  /* ---- 텍스처: 2의 거듭제곱 크기 + 밉맵 ---- */
  function mips(data, lw, lh) {
    const levels = [{ w: lw, h: lh, data }];
    while (lw > 4 && lh > 4) {
      const nw = lw >> 1, nh = lh >> 1, next = new Uint32Array(nw * nh);
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
        const i = y * 2 * lw + x * 2, a = data[i], b = data[i + 1], c = data[i + lw], d = data[i + lw + 1];
        next[y * nw + x] = (((a >>> 2 & 0x3f3f3f3f) + (b >>> 2 & 0x3f3f3f3f) + (c >>> 2 & 0x3f3f3f3f) + (d >>> 2 & 0x3f3f3f3f)) | 0) + 0x01010101;
      }
      levels.push({ w: nw, h: nh, data: next }); data = next; lw = nw; lh = nh;
    }
    return levels;
  }
  const textures = new WeakMap(), pad = document.createElement('canvas'), pg = pad.getContext('2d', { willReadFrequently: true });
  function texture(map) {
    if (!map?.image) return null;
    const had = textures.get(map);
    if (had && had.version === map.version && (had.levels || had.im === map.image)) return had.levels ? had : null;
    const im = map.image, iw = im.width || im.videoWidth, ih = im.height || im.videoHeight;
    if (!iw || !ih) return null;
    const t = { version: map.version, im, levels: null, alpha: false };
    textures.set(map, t);
    try {
      const w = pow2(iw), h = pow2(ih);
      if (pad.width !== w || pad.height !== h) { pad.width = w; pad.height = h; } else pg.clearRect(0, 0, w, h);
      pg.save(); if (map.flipY) { pg.translate(0, h); pg.scale(1, -1); } pg.drawImage(im, 0, 0, w, h); pg.restore();   // 뒤집어 담아 두면 그릴 때 v 를 그대로 쓴다
      const data = new Uint32Array(pg.getImageData(0, 0, w, h).data.buffer);
      for (let i = 0; i < data.length; i++) if (data[i] >>> 24 < 250) { t.alpha = true; break; }
      t.levels = mips(data, w, h);
      return t;
    } catch { t.levels = null; return null; }
  }

  /* ---- 모양 ---- */
  const shapes = new WeakMap(), stamp = a => a ? (a.isInterleavedBufferAttribute ? a.data.version : a.version) : 0;
  function shape(geo) {
    const p = geo.attributes.position, uv = geo.attributes.uv, ind = geo.index, had = shapes.get(geo);
    if (had && had.p === p && had.pv === stamp(p) && had.uvv === stamp(uv) && had.ind === ind && had.iv === stamp(ind)) return had;
    const n = p.count, pos = new Float32Array(n * 3), tex = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i); if (uv) { tex[i * 2] = uv.getX(i); tex[i * 2 + 1] = uv.getY(i); } }
    const col = geo.attributes.color, sh = col ? new Float32Array(n) : null; if (sh) for (let i = 0; i < n; i++) sh[i] = Math.pow((col.getX(i) + col.getY(i) + col.getZ(i)) / 3, .4545); // 꼭짓점 색(그을음)은 밝기로만 쓴다
    const m = ind ? ind.count : n, idx = new Uint32Array(m), nor = new Float32Array(m);
    for (let i = 0; i < m; i++) idx[i] = ind ? ind.getX(i) : i;
    for (let i = 0; i + 2 < m; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ax = pos[b] - pos[a], ay = pos[b + 1] - pos[a + 1], az = pos[b + 2] - pos[a + 2], bx = pos[c] - pos[a], by = pos[c + 1] - pos[a + 1], bz = pos[c + 2] - pos[a + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot(nx, ny, nz) || 1;
      nor[i] = nx / l; nor[i + 1] = ny / l; nor[i + 2] = nz / l;
    }
    const s = { p, pv: stamp(p), uvv: stamp(uv), ind, iv: stamp(ind), n, pos, tex, sh, idx, nor }; shapes.set(geo, s); return s;
  }

  // 촘촘한 모형은 가까운 꼭짓점을 격자 칸으로 묶어 삼각형을 줄인 판을 따로 둔다. 텍스처 조각이 다르면 묶지 않는다
  const LOD = [0, 40, 18];
  function simple(geo, s, level) {
    s.lod ||= []; if (s.lod[level]) return s.lod[level];
    if (!geo.boundingBox) geo.computeBoundingBox();
    const b = geo.boundingBox, cell = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / LOD[level], uvCell = level === 1 ? 24 : 10;
    const { pos, tex, idx, n } = s, seen = new Map(), at = new Uint32Array(n), P2 = [], U2 = [], S2 = [];
    for (let i = 0; i < n; i++) {
      const k = Math.floor((pos[i * 3] - b.min.x) / cell) + ',' + Math.floor((pos[i * 3 + 1] - b.min.y) / cell) + ',' + Math.floor((pos[i * 3 + 2] - b.min.z) / cell) + ',' + Math.floor(tex[i * 2] * uvCell) + ',' + Math.floor(tex[i * 2 + 1] * uvCell);
      let q = seen.get(k); if (q === undefined) { q = P2.length / 3; seen.set(k, q); P2.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); U2.push(tex[i * 2], tex[i * 2 + 1]); if (s.sh) S2.push(s.sh[i]); } at[i] = q;
    }
    const I2 = [], N2 = [], once = new Set();
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const a = at[idx[i]], c = at[idx[i + 1]], d = at[idx[i + 2]]; if (a === c || c === d || a === d) continue;
      const lo = Math.min(a, c, d), hi = Math.max(a, c, d), key = lo + ',' + (a + c + d - lo - hi) + ',' + hi; if (once.has(key)) continue; once.add(key);
      const [ax, ay, az, bx, by, bz] = [P2[c * 3] - P2[a * 3], P2[c * 3 + 1] - P2[a * 3 + 1], P2[c * 3 + 2] - P2[a * 3 + 2], P2[d * 3] - P2[a * 3], P2[d * 3 + 1] - P2[a * 3 + 1], P2[d * 3 + 2] - P2[a * 3 + 2]];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot(nx, ny, nz); if (!l) continue;
      I2.push(a, c, d); N2.push(nx / l, ny / l, nz / l);
    }
    return s.lod[level] = I2.length < idx.length * .85 ? { n: P2.length / 3, pos: Float32Array.from(P2), tex: Float32Array.from(U2), sh: s.sh && Float32Array.from(S2), idx: Uint32Array.from(I2), nor: Float32Array.from(N2) } : s;
  }

  let W = 0, H = 0, image, out, depth, sky;
  function fit() {
    W = canvas.width; H = canvas.height; image = ctx.createImageData(W, H); out = new Uint32Array(image.data.buffer); depth = new Float32Array(W * H); sky = new Uint32Array(W * H);
    for (let y = 0; y < H; y++) { const k = 1 - y / H; sky.fill((255 << 24 | (16 + 10 * k) << 16 | (25 + 15 * k) << 8 | (35 + 20 * k)) >>> 0, y * W, y * W + W); }
  }

  /* ---- 삼각형 하나 ---- */
  // 재질 상태는 물체마다 한 번 정하고 아래 변수로 넘긴다
  let seenHole = 0, T = null, cr = 1, cg = 1, cb = 1, op = 1, blendMode = 0, cut = 0;
  const V = new Float64Array(20), P = new Float64Array(24);   // V: 자른 뒤의 꼭짓점 4개(x,y,1/w,u/w,v/w)
  function put(k, x, y, w, u, v) { const i = k * 5, q = 1 / w; V[i] = (x * q * .5 + .5) * W; V[i + 1] = (.5 - y * q * .5) * H; V[i + 2] = q; V[i + 3] = u * q; V[i + 4] = v * q; }
  // 이 자리에서 한 픽셀이 덮는 텍셀 수로 밉 단계를 고른다
  function mip(L, z, u, v, ux, uy, vx, vy, zx, zy) {
    const du = Math.max(Math.abs(ux - u * zx), Math.abs(uy - u * zy)) * L[0].w, dv = Math.max(Math.abs(vx - v * zx), Math.abs(vy - v * zy)) * L[0].h, r = Math.max(du, dv) * z;
    let k = 0; while (k < L.length - 1 && r > 1.5 * (1 << k)) k++; return L[k];
  }
  function tri(ia, ib, ic, light) {
    const out_ = out, depth_ = depth, tx = T, mode = blendMode, cut_ = cut, op_ = op;
    const a = ia * 5, b = ib * 5, c = ic * 5;
    const ax = V[a], ay = V[a + 1], bx = V[b], by = V[b + 1], cx = V[c], cy = V[c + 1];
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (den < .1 && den > -.1) return;
    const minY = Math.max(0, Math.ceil(Math.min(ay, by, cy) - .5)), maxY = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) - .5));
    if (minY > maxY) return;
    const minX = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - .5)), maxX = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - .5));
    if (minX > maxX) return;
    const id = 1 / den;
    // 무게중심 좌표 = A*x + B*y + C
    const ua = (by - cy) * id, ub = (cx - bx) * id, uc = -(ua * cx + ub * cy), va = (cy - ay) * id, vb = (ax - cx) * id, vc = -(va * cx + vb * cy), qa = -ua - va, qb = -ub - vb, qc = 1 - uc - vc;
    const za = V[a + 2], zb = V[b + 2], zc = V[c + 2], zx = ua * za + va * zb + qa * zc, zy = ub * za + vb * zb + qb * zc, z0 = uc * za + vc * zb + qc * zc;
    const mr = Math.min(1023, cr * light * 256) | 0, mg = Math.min(1023, cg * light * 256) | 0, mb = Math.min(1023, cb * light * 256) | 0;
    let ux = 0, uy = 0, u0 = 0, vx = 0, vy = 0, v0 = 0, wm = 0, hm = 0, data = null, perRow = false;
    if (tx) {
      const Ua = V[a + 3], Ub = V[b + 3], Uc = V[c + 3], Va = V[a + 4], Vb = V[b + 4], Vc = V[c + 4];
      ux = ua * Ua + va * Ub + qa * Uc; uy = ub * Ua + vb * Ub + qb * Uc; u0 = uc * Ua + vc * Ub + qc * Uc;
      vx = ua * Va + va * Vb + qa * Vc; vy = ub * Va + vb * Vb + qb * Vc; v0 = uc * Va + vc * Vb + qc * Vc;
      perRow = den > 1500 || den < -1500;
      if (!perRow) { const z = 3 / (V[a + 2] + V[b + 2] + V[c + 2]), L = mip(tx.levels, z, (Ua + Ub + Uc) * z / 3, (Va + Vb + Vc) * z / 3, ux, uy, vx, vy, zx, zy); data = L.data; wm = L.w - 1; hm = L.h - 1; }
    }
    for (let y = minY; y <= maxY; y++) {
      const fy = y + .5; let lo = minX, hi = maxX, e, k;
      e = ub * fy + uc; if (ua > 0) { k = Math.ceil(-e / ua - .5); if (k > lo) lo = k; } else if (ua < 0) { k = Math.floor(-e / ua - .5); if (k < hi) hi = k; } else if (e < 0) continue;
      e = vb * fy + vc; if (va > 0) { k = Math.ceil(-e / va - .5); if (k > lo) lo = k; } else if (va < 0) { k = Math.floor(-e / va - .5); if (k < hi) hi = k; } else if (e < 0) continue;
      e = qb * fy + qc; if (qa > 0) { k = Math.ceil(-e / qa - .5); if (k > lo) lo = k; } else if (qa < 0) { k = Math.floor(-e / qa - .5); if (k < hi) hi = k; } else if (e < 0) continue;
      if (lo > hi) continue;
      const fx = lo + .5; let i = y * W + lo; const end = y * W + hi;
      let iz = z0 + zx * fx + zy * fy;
      if (!tx) {
        const r = Math.min(255, mr * 255 >> 8), g = Math.min(255, mg * 255 >> 8), b2 = Math.min(255, mb * 255 >> 8);
        if (mode === 4) { for (; i <= end; i++, iz += zx) if (iz > depth_[i]) { view[i] = 0; seenHole++; } }
        else if (!mode) { const px = (255 << 24 | b2 << 16 | g << 8 | r) >>> 0; for (; i <= end; i++, iz += zx) if (iz > depth_[i]) { depth_[i] = iz; out_[i] = px; } }
        else for (; i <= end; i++, iz += zx) if (iz > depth_[i]) mixPixel(i, r, g, b2, op_, iz);
        continue;
      }
      if (perRow) { const mx = (lo + hi) / 2 + .5, z = 1 / Math.max(1e-6, z0 + zx * mx + zy * fy), L = mip(tx.levels, z, (u0 + ux * mx + uy * fy) * z, (v0 + vx * mx + vy * fy) * z, ux, uy, vx, vy, zx, zy); data = L.data; wm = L.w - 1; hm = L.h - 1; }
      const W1 = wm + 1, H1 = hm + 1;
      let uu = u0 + ux * fx + uy * fy, vv = v0 + vx * fx + vy * fy;
      for (; i <= end; i++, iz += zx, uu += ux, vv += vx) {
        if (iz <= depth_[i]) continue;
        const z = 1 / iz, t = data[(Math.floor(vv * z * H1) & hm) * W1 + (Math.floor(uu * z * W1) & wm)];
        let r = (t & 255) * mr >> 8, g = (t >>> 8 & 255) * mg >> 8, b2 = (t >>> 16 & 255) * mb >> 8;
        if (r > 255) r = 255; if (g > 255) g = 255; if (b2 > 255) b2 = 255;
        if (!mode) { if (cut_ && t >>> 24 < cut_) continue; depth_[i] = iz; out_[i] = 255 << 24 | b2 << 16 | g << 8 | r; }
        else mixPixel(i, r, g, b2, op_ * (t >>> 24) / 255, iz);
      }
    }
  }
  function mixPixel(i, r, g, b, a, iz) {
    if (a < .03) return;
    const d = out[i], k = blendMode === 2 ? 1 : 1 - a;
    const R = r * a + (d & 255) * k, G = g * a + (d >>> 8 & 255) * k, B = b * a + (d >>> 16 & 255) * k;
    out[i] = 255 << 24 | (B > 255 ? 255 : B) << 16 | (G > 255 ? 255 : G) << 8 | (R > 255 ? 255 : R);
    if (a > .92 && blendMode === 1) depth[i] = iz;
  }

  /* ---- 얇은 문짝·창짝 ---- */
  // 앞뒤 모습을 한 번만 그림으로 구워 상자 하나에 입힌다. 수천 개 삼각형이 12개가 된다
  const panels = new WeakMap(), AX = [[1, 2], [2, 0], [0, 1]];
  function panel(geo, s, map) {
    if (panels.has(geo)) return panels.get(geo);
    if (!geo.boundingBox) geo.computeBoundingBox();
    const lo = geo.boundingBox.min.toArray(), hi = geo.boundingBox.max.toArray(), d = hi.map((v, i) => v - lo[i]), k = d.indexOf(Math.min(...d)), [ui, vi] = AX[k];
    if (d[k] > Math.min(d[ui], d[vi]) * .2) { panels.set(geo, null); return null; }
    const src = texture(map); if (!src) return null;   // 그림이 아직 안 왔다
    const keep = [W, H, out, depth, T, cr, cg, cb, op, blendMode, cut], sw = 256, sh = 256;
    const sheet = new Uint32Array(sw * 2 * sh), pos = [], tex = [], idx = [], nor = [];
    W = sw; H = sh; cr = cg = cb = op = 1; blendMode = cut = 0; T = src;
    for (const back of [0, 1]) {
      out = new Uint32Array(sw * sh); depth = new Float32Array(sw * sh);
      for (let i = 0; i + 2 < s.idx.length; i += 3) {
        for (let q = 0; q < 3; q++) {
          const p = s.idx[i + q], a = s.pos[p * 3 + ui], b = s.pos[p * 3 + vi], c = (s.pos[p * 3 + k] - lo[k]) / d[k], w = 1 / (1 + .2 * (back ? 1 - c : c));
          put(q, ((a - lo[ui]) / d[ui] * 2 - 1) * w, ((b - lo[vi]) / d[vi] * 2 - 1) * w, w, s.tex[p * 2], s.tex[p * 2 + 1]);
        }
        tri(0, 1, 2, 1);
      }
      for (let y = 0; y < sh; y++) sheet.set(out.subarray((sh - 1 - y) * sw, (sh - y) * sw), y * sw * 2 + back * sw);
    }
    [W, H, out, depth, T, cr, cg, cb, op, blendMode, cut] = keep;
    let holes = 0; for (const c of sheet) if (!c) holes++;
    const face = (axis, side, sheetOf) => {   // 상자 한 면. 옆면은 앞 그림의 가장자리 한 줄을 늘여 쓴다
      const base = pos.length / 3, [p, q] = AX[axis], n = [0, 0, 0]; n[axis] = side ? 1 : -1;
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const v = [0, 0, 0]; v[axis] = side ? hi[axis] : lo[axis]; v[p] = a ? hi[p] : lo[p]; v[q] = b ? hi[q] : lo[q]; pos.push(...v);
        const tu = (v[ui] - lo[ui]) / d[ui], tv = (v[vi] - lo[vi]) / d[vi], m = .006; tex.push((sheetOf + m + (1 - 2 * m) * tu) / 2, m + (1 - 2 * m) * tv);
      }
      for (const t of [[0, 1, 2], [0, 2, 3]]) { idx.push(...(side ? t : [t[0], t[2], t[1]]).map(x => x + base)); nor.push(...n); }
    };
    face(k, 1, 0); face(k, 0, 1); for (const e of [ui, vi]) { face(e, 0, 0); face(e, 1, 0); }
    const made = { n: pos.length / 3, pos: Float32Array.from(pos), tex: Float32Array.from(tex), idx: Uint32Array.from(idx), nor: Float32Array.from(nor), sheet: { levels: mips(sheet, sw * 2, sh), alpha: holes > 0 } };
    panels.set(geo, made); return made;
  }

  /* ---- 물체 하나 ---- */
  let clip = new Float32Array(3 * 4096);
  const mvp = new THREE.Matrix4(), inv = new THREE.Matrix4(), eye = new THREE.Vector3(), le = new THREE.Vector3();
  function draw(o, matrix, bright, instance = -1) {
    let s = shape(o.geometry), sheet = null;
    if (s.idx.length > 1800 && !(Array.isArray(o.material) && o.geometry.groups.length)) {
      // 화면에서 차지하는 높이로 단계를 고른다
      const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); ball.copy(g.boundingSphere).applyMatrix4(matrix);
      const px = ball.radius / Math.max(.3, ball.center.distanceTo(eye) - ball.radius * .5) * H; stat.lod++;
      const flat = panel(g, s, o.material.map);
      if (flat) { s = flat; sheet = flat.sheet; } else if (px < 300) s = simple(g, s, px > 110 ? 1 : 2);
    }
    const { pos, tex, idx, nor, n } = s; stat.tris += idx.length / 3; stat.objects++;
    if (clip.length < n * 3) clip = new Float32Array(n * 3 + 3000);
    const c = clip, e = mvp.multiplyMatrices(vp, matrix).elements, w = matrix.elements;
    const e0 = e[0], e1 = e[1], e3 = e[3], e4 = e[4], e5 = e[5], e7 = e[7], e8 = e[8], e9 = e[9], e11 = e[11], e12 = e[12], e13 = e[13], e15 = e[15];
    for (let i = 0, j = 0; i < n; i++, j += 3) { const x = pos[j], y = pos[j + 1], z = pos[j + 2]; c[j] = e0 * x + e4 * y + e8 * z + e12; c[j + 1] = e1 * x + e5 * y + e9 * z + e13; c[j + 2] = e3 * x + e7 * y + e11 * z + e15; }
    le.copy(eye).applyMatrix4(inv.copy(matrix).invert());
    const flip = matrix.determinant() < 0 ? -1 : 1, ex = le.x, ey = le.y, ez = le.z;
    // 법선의 월드 y (배율이 고르지 않아도 충분히 비슷하다)
    const nyx = w[1] / (Math.hypot(w[0], w[1], w[2]) || 1), nyy = w[5] / (Math.hypot(w[4], w[5], w[6]) || 1), nyz = w[9] / (Math.hypot(w[8], w[9], w[10]) || 1);
    const multi = Array.isArray(o.material), groups = multi && o.geometry.groups.length ? o.geometry.groups : [null];
    for (const gr of groups) {
      const m = multi ? o.material[gr ? gr.materialIndex : 0] : o.material;
      if (!m || m.visible === false || m.isShaderMaterial || m.isLineBasicMaterial || m.colorWrite === false && !masking) continue;
      op = m.transparent ? m.opacity ?? 1 : 1; if (op < .04) continue;
      T = sheet || texture(m.map); let hex = m.color ? m.color.getHex(THREE.SRGBColorSpace) : 0xc7b99f;
      if (instance >= 0 && m.color) { const q = o.instanceColor; tint.copy(m.color); tint.r *= q.getX(instance); tint.g *= q.getY(instance); tint.b *= q.getZ(instance); hex = tint.getHex(THREE.SRGBColorSpace); }
      cr = (hex >> 16) / 255; cg = (hex >> 8 & 255) / 255; cb = (hex & 255) / 255;
      cut = sheet ? 100 : T && T.alpha && m.alphaTest > 0 ? m.alphaTest * 255 : 0;
      blendMode = masking ? 4 : m.blending === THREE.AdditiveBlending ? 2 : (m.transparent || m.blending === THREE.CustomBlending) && (op < .99 || T?.alpha) ? 1 : 0;
      const side = m.side, unlit = !!m.isMeshBasicMaterial, vc = m.vertexColors ? s.sh : null, mp = sheet ? null : m.map;
      const rx = mp ? mp.repeat.x : 1, ry = mp ? mp.repeat.y : 1, ox = mp ? mp.offset.x : 0, oy = mp ? mp.offset.y : 0;
      const range = sheet ? { start: 0, count: Infinity } : o.geometry.drawRange, from = Math.max(gr ? gr.start : 0, range.start), to = Math.min(idx.length, gr ? gr.start + gr.count : idx.length, range.start + range.count);
      for (let j = from; j + 2 < to; j += 3) {
        const ia = idx[j], ib = idx[j + 1], ic = idx[j + 2], a3 = ia * 3, b3 = ib * 3, c3 = ic * 3;
        if (side !== THREE.DoubleSide) { const f = (nor[j] * (ex - pos[a3]) + nor[j + 1] * (ey - pos[a3 + 1]) + nor[j + 2] * (ez - pos[a3 + 2])) * flip; if (side === THREE.FrontSide ? f <= 0 : f >= 0) continue; }
        const ax = c[a3], ay = c[a3 + 1], aw = c[a3 + 2], bx = c[b3], by = c[b3 + 1], bw = c[b3 + 2], cx = c[c3], cy = c[c3 + 1], cw = c[c3 + 2];
        if (aw < NEAR && bw < NEAR && cw < NEAR) continue;
        if (ax < -aw && bx < -bw && cx < -cw || ax > aw && bx > bw && cx > cw || ay < -aw && by < -bw && cy < -cw || ay > aw && by > bw && cy > cw) continue;
        const light = unlit ? 1 : clamp(.72 + .23 * (nor[j] * nyx + nor[j + 1] * nyy + nor[j + 2] * nyz) + .16 / (1 + Math.max(0, (aw + bw + cw) / 3) * .3), .45, 1.18) * bright * (vc ? (vc[ia] + vc[ib] + vc[ic]) / 3 : 1);
        const au = tex[ia * 2] * rx + ox, av = tex[ia * 2 + 1] * ry + oy, bu = tex[ib * 2] * rx + ox, bv = tex[ib * 2 + 1] * ry + oy, cu = tex[ic * 2] * rx + ox, cv = tex[ic * 2 + 1] * ry + oy;
        if (aw >= NEAR && bw >= NEAR && cw >= NEAR) { put(0, ax, ay, aw, au, av); put(1, bx, by, bw, bu, bv); put(2, cx, cy, cw, cu, cv); tri(0, 1, 2, light); continue; }
        // 카메라 바로 앞을 지나는 삼각형은 가까운 면에서 자른다
        P[0] = ax; P[1] = ay; P[2] = aw; P[3] = au; P[4] = av; P[5] = bx; P[6] = by; P[7] = bw; P[8] = bu; P[9] = bv; P[10] = cx; P[11] = cy; P[12] = cw; P[13] = cu; P[14] = cv;
        let k = 0;
        for (let q = 0; q < 3; q++) {
          const s0 = q * 5, s1 = (q + 1) % 3 * 5, w0 = P[s0 + 2], w1 = P[s1 + 2];
          if (w0 >= NEAR) put(k++, P[s0], P[s0 + 1], w0, P[s0 + 3], P[s0 + 4]);
          if (w0 >= NEAR !== w1 >= NEAR) { const f = (NEAR - w0) / (w1 - w0); put(k++, P[s0] + (P[s1] - P[s0]) * f, P[s0 + 1] + (P[s1 + 1] - P[s0 + 1]) * f, NEAR, P[s0 + 3] + (P[s1 + 3] - P[s0 + 3]) * f, P[s0 + 4] + (P[s1 + 4] - P[s0 + 4]) * f); }
        }
        for (let q = 1; q + 1 < k; q++) tri(0, q, q + 1, light);
      }
    }
  }

  const vp = new THREE.Matrix4(), one = new THREE.Matrix4(), frustum = new THREE.Frustum(), ball = new THREE.Sphere(), solid = [], alpha = [], holes = [], views = new Map(), far = new Map(); let dome = null, masking = false, view = null;
  function gather(o) {
    if (!o.visible) return;
    // 창밖 풍경: 창 구멍(가면)과 그 구멍 안에만 보이는 것들은 따로 모은다
    const sm = o.isMesh ? o.material : null;
    if (sm?.uniforms?.cz && sm.uniforms.ch) dome = sm.uniforms;
    if (sm?.stencilWrite && sm.stencilRef > 0) { if (o.layers.test(camera.layers)) { if (sm.colorWrite === false) holes.push(o); else { let v = views.get(sm.stencilRef); if (!v) views.set(sm.stencilRef, v = []); v.push(o); } } return; }
    if (o.isMesh && !o.isReflector && o.geometry?.attributes?.position && o.layers.test(camera.layers) && frustum.intersectsObject(o)) {
      const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
      ball.copy(g.boundingSphere).applyMatrix4(o.matrixWorld); far.set(o, ball.center.distanceTo(eye) - (o.material.transparent ? 0 : ball.radius));
      const list = Array.isArray(o.material) ? o.material.some(m => m?.transparent) : o.material?.transparent; (list ? alpha : solid).push(o);
    }
    for (const ch of o.children) gather(ch);
  }
  // 나뭇잎처럼 수천 번 되풀이되는 작은 모양: 화면 밖은 건너뛰고, 몇 픽셀짜리는 타원으로 바로 칠한다
  const mid = new THREE.Vector3(), tint = new THREE.Color();
  function many(o, bright) {
    const g = o.geometry, m = o.material, e = vp.elements, f = camera.projectionMatrix.elements[5] * H / 2; if (!g.boundingSphere) g.computeBoundingSphere(); if (!g.boundingBox) g.computeBoundingBox();
    const bs = g.boundingSphere, bb = g.boundingBox, hx = (bb.max.x - bb.min.x) / 2, hy = (bb.max.y - bb.min.y) / 2, hz = (bb.max.z - bb.min.z) / 2;
    const plain = !Array.isArray(m) && !m.map && !m.transparent && !m.isShaderMaterial, k = m.isMeshBasicMaterial ? 1 : bright;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, one); one.premultiply(o.matrixWorld);
      const r = bs.radius * one.getMaxScaleOnAxis(); mid.copy(bs.center).applyMatrix4(one);
      const w = e[3] * mid.x + e[7] * mid.y + e[11] * mid.z + e[15]; if (w < -r) continue;
      if (w > NEAR + r) {
        const x = ((e[0] * mid.x + e[4] * mid.y + e[8] * mid.z + e[12]) / w * .5 + .5) * W, y = (.5 - (e[1] * mid.x + e[5] * mid.y + e[9] * mid.z + e[13]) / w * .5) * H, px = r * f / w;
        if (x < -px || x > W + px || y < -px || y > H + px) continue;
        if (plain && px < 14 && g.type === 'SphereGeometry') {
          // 화면 가로·세로로 비친 반지름
          const a = one.elements, c = camera.matrixWorld.elements, s = f / w, span = q => Math.hypot((a[0] * c[q] + a[1] * c[q + 1] + a[2] * c[q + 2]) * hx, (a[4] * c[q] + a[5] * c[q + 1] + a[6] * c[q + 2]) * hy, (a[8] * c[q] + a[9] * c[q + 1] + a[10] * c[q + 2]) * hz) * s;
          tint.copy(m.color); if (o.instanceColor) { const q = o.instanceColor; tint.r *= q.getX(i); tint.g *= q.getY(i); tint.b *= q.getZ(i); }
          const h = tint.getHex(THREE.SRGBColorSpace), R = Math.min(255, (h >> 16) * k), G = Math.min(255, (h >> 8 & 255) * k), B = Math.min(255, (h & 255) * k);
          dot(x, y, Math.max(.5, span(0)), Math.max(.5, span(4)), 1 / w, (255 << 24 | B << 16 | G << 8 | R) >>> 0); continue;
        }
      }
      draw(o, one, bright, o.instanceColor ? i : -1);
    }
  }
  function dot(x, y, rx, ry, iz, color) {
    for (let v = Math.max(0, Math.round(y - ry)), e = Math.min(H, Math.max(Math.round(y - ry) + 1, Math.round(y + ry))); v < e; v++) {
      const d = (v + .5 - y) / ry, h = rx * Math.sqrt(Math.max(.1, 1 - d * d)), a = Math.round(x - h), b = Math.min(W, Math.max(a + 1, Math.round(x + h)));
      for (let i = v * W + Math.max(0, a), z = v * W + b; i < z; i++) if (iz > depth[i]) { depth[i] = iz; out[i] = color; }
    }
  }
  // 마당에서 보이는 새벽 하늘: 화면 줄마다 올려다보는 각도로 색을 정한다
  const zen = new THREE.Color(), dir = new THREE.Vector3(), mixc = new THREE.Color();
  function backdrop() {
    if (!dome) { out.set(sky); return; }
    const { cz, cm, ch } = dome, st = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
    for (let y = 0; y < H; y++) {
      dir.set(0, 1 - 2 * (y + .5) / H, .5).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld).sub(eye).normalize();
      const e = Math.max(0, dir.y); mixc.copy(ch.value).lerp(cm.value, st(0, .38, e)).lerp(zen.copy(cz.value), st(.3, 1, e));
      const h = mixc.getHex(THREE.SRGBColorSpace); out.fill((255 << 24 | (h & 255) << 16 | (h & 0xff00) | h >> 16) >>> 0, y * W, y * W + W);
    }
  }
  const stat = { tris: 0, objects: 0, lod: 0 };
  function render(brightness = 1) {
    stat.tris = stat.objects = stat.lod = 0;
    if (canvas.width !== W || canvas.height !== H) fit();
    scene.updateMatrixWorld(); camera.updateMatrixWorld();
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(vp); eye.setFromMatrixPosition(camera.matrixWorld);
    depth.fill(0); solid.length = alpha.length = holes.length = 0; views.clear(); dome = null; far.clear(); gather(scene); backdrop();
    // 가까운 것부터 그려 가려진 픽셀을 건너뛰고, 비치는 것은 먼 것부터 겹친다
    solid.sort((a, b) => far.get(a) - far.get(b)); alpha.sort((a, b) => a.renderOrder - b.renderOrder || far.get(b) - far.get(a));
    const paint = o => o.isInstancedMesh ? many(o, brightness) : draw(o, o.matrixWorld, brightness);
    solid.forEach(paint);
    for (const h of holes) {
      const list = views.get(h.material.stencilRef); if (!list || !frustum.intersectsObject(h)) continue;
      // 구멍 밖은 깊이를 무한대로 막은 깊이판에 풍경을 그리면 구멍 안에만 나타난다
      if (view?.length !== depth.length) view = new Float32Array(depth.length);
      view.fill(Infinity); seenHole = 0; masking = true; draw(h, h.matrixWorld, 1); masking = false; if (!seenHole) continue;
      const room = depth; depth = view; list.sort((a, b) => a.renderOrder - b.renderOrder).forEach(o => { if (o.isInstancedMesh || frustum.intersectsObject(o)) paint(o); }); depth = room;
      for (let i = 0; i < room.length; i++) if (view[i] !== Infinity && view[i] > 0) room[i] = view[i];
    }
    alpha.forEach(paint);
    ctx.putImageData(image, 0, 0);
  }
  render.stat = stat;
  return render;
}
