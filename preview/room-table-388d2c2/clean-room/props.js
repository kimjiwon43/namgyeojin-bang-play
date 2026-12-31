import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { W } from './world.js';
import { buildLibrary } from './library.js';
import { surfaceDust } from './surface-dust.js';
export async function loadProps(scene) {

  let manifest; try { const r = await fetch('../assets/props/manifest.json'); if (!r.ok) return; manifest = await r.json(); } catch { return; }
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  // VARCO 모델 재질이 metalness 1 로 나오는 경우가 있어, 환경 반사가 생기면 종이·나무가 하얗게 타 버린다. 금속 지도가 없는 것은 비금속으로 둔다
  { const la = loader.loadAsync.bind(loader); loader.loadAsync = async (...q) => { const g = await la(...q); g.scene.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (m && m.isMeshStandardMaterial && !m.metalnessMap && m.metalness > .5) m.metalness = .08; }); return g; }; }
  // 창호: VARCO 실사 격자창 모델로 교체 (먼지 오버레이·열고 닫기 로직은 그대로 둔다)
  try {
    const gs = await loader.loadAsync('../assets/props/sash_lattice.glb'), base = gs.scene;
    const bb = new THREE.Box3().setFromObject(base), bs = bb.getSize(new THREE.Vector3()), bc = bb.getCenter(new THREE.Vector3());
    const roomMat = new Map();
    for (const w of W.windows) {
      const par = w.cl.mesh.geometry.parameters, py = w.cl.mesh.position.y, inst = base.clone(true);
      let pm = roomMat.get(w.room);
      inst.traverse(o => {
        if (!o.isMesh) return; o.castShadow = o.receiveShadow = true;
        if (!pm) { pm = o.material.clone(); pm.metalness = 0; pm.metalnessMap = null; pm.roughnessMap = null; pm.roughness = .9; pm.emissive = new THREE.Color(0xb9b3a4); pm.emissiveMap = pm.map; pm.emissiveIntensity = .04; roomMat.set(w.room, pm); w.room.paperMats = [pm]; }
        o.material = pm;
      });
      inst.position.set(-bc.x, -bc.y, -bc.z);
      const pivot = new THREE.Group(); pivot.add(inst); pivot.scale.set(par.width / bs.x, par.height / bs.y, .55); pivot.position.set(0, py, 0);
      for (const ch of [...w.group.children]) if (ch !== w.cl.mesh) ch.visible = false;
      w.group.add(pivot); w.cl.mesh.position.z = bs.z * .5 * .55 + .004;
    }
  } catch (err) { console.warn('창호 모델 로드 실패, 기본 창호 유지', err); }
  // 장지문: VARCO 실사 모델로 교체 (두 짝, 열고 닫기 로직은 그대로)
  try {
    const gd = await loader.loadAsync('../assets/props/shoji_door.glb'), base = gd.scene;
    const bb = new THREE.Box3().setFromObject(base), bs = bb.getSize(new THREE.Vector3()), bc = bb.getCenter(new THREE.Vector3());
    base.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.material.side = THREE.DoubleSide; o.material.emissive = new THREE.Color(0xb9b3a4); o.material.emissiveMap = o.material.map; o.material.emissiveIntensity = .03; } });
    for (const d of W.doors) for (const pn of d.panels) {
      const inst = base.clone(true); inst.position.set(-bc.x, -bc.y, -bc.z);
      const sc = new THREE.Group(); sc.add(inst); sc.scale.set(.9 / bs.x, 2.1 / bs.y, .06 / bs.z);
      const pivot = new THREE.Group(); pivot.add(sc); pivot.position.y = 1.05; if (d.axis === 'z') pivot.rotation.y = Math.PI / 2;
      for (const ch of [...pn.g.children]) if (!ch.userData.ref) ch.visible = false;
      pn.g.add(pivot);
    }
  } catch (err) { console.warn('장지문 모델 로드 실패, 기본 문 유지', err); }
  await Promise.all(W.furniture.map(async f => {
    if (f.kind==='bookshelf') {
      for(const ch of [...f.group.children]) if(!ch.userData.keep) f.group.remove(ch);
      buildLibrary(f);
      surfaceDust(f,f.group,W.cleanables);
      return;
    }
    const info = manifest[f.glb]; if (!info) return;
    try {
      const gltf = await loader.loadAsync(`../assets/props/${info.file}`);
      const obj = gltf.scene; const box = new THREE.Box3().setFromObject(obj); const sz = box.getSize(new THREE.Vector3());
      obj.scale.setScalar(Math.min(f.size[0] / sz.x, f.size[1] / sz.y, f.size[2] / sz.z));
      const b2 = new THREE.Box3().setFromObject(obj); const c = b2.getCenter(new THREE.Vector3());
      obj.position.set(-c.x, -b2.min.y, -c.z);
      obj.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      for (const ch of [...f.group.children]) if (!ch.userData.keep) f.group.remove(ch);
      f.group.add(obj);
      surfaceDust(f,obj,W.cleanables);
    } catch (e) { console.warn('GLB 실패', f.glb, e); }
  }));
  // 상 위의 찻잔·주전자·사발: 가구와 따로 움직이는 작은 물건
  { const rc = new THREE.Raycaster(), topY = (x, z, f) => { rc.set(new THREE.Vector3(x, 2.2, z), new THREE.Vector3(0, -1, 0)); const h = rc.intersectObject(f.group, true).find(q => !(q.object.material && q.object.material.visible === false)); return h ? h.point.y : f.size[1]; };
    const put = (fid, kind, dx, dz) => { const f = W.furniture.find(q => q.id === fid); if (!f) return; const x = f.group.position.x + dx, z = f.group.position.z + dz; const p = W.addProp(kind, x, z, Math.random() * 6); p.tableId = fid; f.group.updateWorldMatrix(true, true); p.mesh.position.y = topY(x, z, f); };
    put('soban', 'cup', -.12, -.1); put('soban', 'cup', -.05, .17);
    put('table', 'cup', .0, .15); put('table', 'cup', .08, -.14); put('table', 'bowl', .3, .0);
    // 부엌: 아궁이 위 긴 시렁 선반 그릇·주전자, 부뚜막 옆 장작 더미, 소쿠리·바가지
    { const sy = [1.36, 1.92]; const pr = (k, x, y, z, r = Math.random() * 6) => { const p = W.addProp(k, x, z, r); p.mesh.position.y = y; return p; };
      for (let i = 0; i < 3; i++) pr('bowl', 7.42, sy[0] + i * .055, 2.66);
      for (let i = 0; i < 2; i++) pr('bowl', 7.74, sy[0] + i * .055, 2.66);
      pr('bowl', 8.06, sy[0], 2.66); pr('bowl', 8.34, sy[0], 2.66);
      pr('cup', 8.64, sy[0], 2.66); pr('cup', 8.86, sy[0], 2.66);
      pr('teapot', 9.22, sy[0], 2.66, .4); pr('gourd', 9.62, sy[0], 2.66);
      for (let i = 0; i < 3; i++) pr('bowl', 7.52, sy[1] + i * .055, 2.66);
      pr('bowl', 7.92, sy[1], 2.66); pr('cup', 8.32, sy[1], 2.66); pr('cup', 8.56, sy[1], 2.66);
      W.addProp('firewood', 7.45, 3.85, 1.57).mesh.position.y = 0; }
    W.addProp('basket', 10.6, 6.3, 0).mesh.position.y = 0; W.addProp('gourd', 10.9, 6.0, 0).mesh.position.y = 0;
    // 현관: 댓돌 위 고무신과 신발장 위 신발
    if (W.entrance) { const e = W.entrance; W.addProp('shoe', e.x - .4, e.z + .02, .25).mesh.position.y = .2; W.addProp('shoe', e.x + .15, e.z - .05, -.2).mesh.position.y = .2; W.addProp('shoe', e.x + .1, e.z + .38, .1).mesh.position.y = .1; }
    put('s_soban', 'cup', 0, 0); put('b_table', 'bowl', -.1, .05); put('b_table', 'cup', .15, -.1); }
  // 마당 기와 담장 (VARCO 3D)
  try {
    const gltf = await loader.loadAsync('../assets/props/court_wall.glb'); const base = gltf.scene;
    const bx = new THREE.Box3().setFromObject(base), sz = bx.getSize(new THREE.Vector3());
    for (const seg of W.courtWalls) {
      const n = Math.max(1, Math.round(seg.len / 2.6)), L = seg.len / n;
      for (let i = 0; i < n; i++) {
        const obj = base.clone(true); obj.scale.set(L / sz.x, 1.85 / sz.y, .42 / sz.z);
        const b2 = new THREE.Box3().setFromObject(obj), c = b2.getCenter(new THREE.Vector3());
        obj.position.set(-c.x, -b2.min.y, -c.z);
        const holder = new THREE.Group(); holder.add(obj); holder.rotation.y = seg.face;
        const along = (i - (n - 1) / 2) * L, horiz = Math.abs(Math.sin(seg.face)) > .5;
        holder.position.set(seg.x + (horiz ? 0 : along), 0, seg.z + (horiz ? along : 0));
        obj.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
        scene.add(holder);
      }
    }
  } catch (e) { W.courtWallFallback?.(); }
  // 마당 살림 (VARCO 3D): 평상·장독대·지게 (감나무·우물·절구 제거)
  await Promise.all([
    { f: 'pyeongsang.glb', x: 4.6, z: 6.0, s: [1.21, 1.15, 1.7], ry: Math.PI / 2 },
    { f: 'jangdok_cluster.glb', x: -4.55, y: .16, z: 6.5, s: [1.8, 1.8, 1.8], ry: 0 },
    { f: 'jige.glb', x: 5.95, z: 6.2, s: [1.3, 1.3, 1.3], ry: -Math.PI / 2, rz: .1 },
  ].map(async sp => {
    try {
      const o = (await loader.loadAsync('../assets/props/' + sp.f)).scene;
      o.traverse(q => { if (q.isMesh) q.castShadow = q.receiveShadow = true; });
      o.scale.set(...sp.s); o.rotation.z = sp.rz || 0;
      const h = new THREE.Group(); h.add(o); h.position.set(sp.x, sp.y || 0, sp.z); h.rotation.y = sp.ry; scene.add(h);
    } catch (e) { console.warn('마당 GLB 실패', sp.f, e); }
  }));

}
