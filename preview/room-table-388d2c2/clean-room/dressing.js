// 살림살이: Blender 로 만든 소품(tools/blender/dressing.py)과 옛집 전깃줄·일력. 청소 규칙에는 끼지 않는다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TEX } from './textures.js';
import { W, H } from './world.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z);
export async function dress(scene) {
  const load = async n => { const g = await new GLTFLoader().loadAsync(`../assets/props/${n}.glb`); let geo; g.scene.traverse(o => { if (o.isMesh) geo = o.geometry; }); return geo; };
  const mesh = (geo, mat, x, y, z, parent = scene) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };
  try {
    const [basket, corn, garlic, ca, cb] = await Promise.all(['d_basket', 'd_corn', 'd_garlic', 'd_cushion_a', 'd_cushion_b'].map(load));
    const plant = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .78, side: THREE.DoubleSide }), bam = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62 });
    const cloth = new THREE.MeshPhysicalMaterial({ vertexColors: true, normalMap: TEX.linen.normal, normalScale: new THREE.Vector2(.7, .7), roughness: .95, sheen: .35, sheenRoughness: .7, sheenColor: new THREE.Color(0x8a7f70) });
    // 벽에 건 소쿠리: 바닥이 방 쪽을 본다. ry = 벽이 보는 방향
    const hang = (geo, mat, x, y, z, ry, s = 1, flat = false) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; scene.add(g); const o = mesh(geo, mat, 0, 0, 0, g); o.scale.setScalar(s); if (flat) { o.rotation.x = -Math.PI / 2; o.position.z = .11 * s; } return g; };
    const E = -Math.PI / 2, Wt = Math.PI / 2, S = Math.PI;
    hang(basket, bam, 9.2, 1.98, 2.52, 0, .8, true); hang(basket, bam, 9.66, 1.93, 2.52, 0, .98, true);
    hang(corn, plant, 7.05, 2.16, 6.35, Wt, 1.05); hang(garlic, plant, 7.04, 2.12, 6.72, Wt, 1.1); hang(corn, plant, 11.95, 2.2, 3.5, E, 1);
    hang(corn, plant, 7.05, 2.2, 8.5, Wt, 1.1); hang(corn, plant, 7.05, 2.14, 8.85, Wt, .95); hang(garlic, plant, 7.04, 2.2, 9.2, Wt, 1.15); hang(basket, bam, 7.04, 1.75, 9.75, Wt, 1.05, true);
    // 방석: 손으로 옮길 수 있다
    const sit = (geo, x, z, ry, s = 1) => { const g = new THREE.Group(); g.position.set(x, .006, z); g.rotation.y = ry; scene.add(g); const o = mesh(geo, cloth, 0, 0, 0, g); o.scale.setScalar(s); const p = { kind: 'cushion', mesh: g }; g.userData.ref = { type: 'prop', o: p }; W.props.push(p); };
    sit(ca, -1.95, .75, .1); sit(cb, -2.6, 1.42, -.06); sit(ca, 3.5, .62, .05); sit(cb, 4.3, -1.02, -.12); sit(ca, 2.62, -.2, .2); sit(cb, 10.3, .48, .08);
  } catch (e) { console.warn('소품 로드 실패', e); }
  // 노출 전선: 흰 사기 애자에 걸친 꼰 전깃줄이 천장 보를 따라 전구로, 벽을 타고 스위치로 간다
  const wire = new THREE.MeshStandardMaterial({ color: 0x2b2622, roughness: .7 }), knob = new THREE.MeshPhysicalMaterial({ color: 0xe9e4d6, roughness: .25, clearcoat: .6 });
  const kg = new THREE.LatheGeometry([[0, 0], [.016, 0], [.018, .006], [.011, .014], [.011, .02], [.018, .028], [.014, .036], [0, .037]].map(p => new THREE.Vector2(...p)), 16);
  const run = pts => { const c = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', .1); for (const s of [0, 1]) { const q = []; const n = Math.ceil(c.getLength() * 40); for (let i = 0; i <= n; i++) { const p = c.getPointAt(i / n), a = i * .8 + s * Math.PI; q.push(p.add(V(Math.cos(a) * .003, Math.sin(a) * .003, Math.sin(a) * .003))); } mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(q), n, .0032, 5), wire, 0, 0, 0).castShadow = false; } };
  for (const r of W.rooms) {
    const y = H - .235, b = r.bulbPos, zN = r.z0 + .12, free = ['south', 'north'].find(s => !(r.openings[s] || []).some(o => Math.abs(o.a0 + o.a1 - 2 * (r.x0 + .55)) / 2 < (o.a1 - o.a0) / 2 + .2)) || 'south';
    const wz = free === 'south' ? r.z1 - .03 : r.z0 + .03, dir = free === 'south' ? -1 : 1, sx = r.x0 + .36;
    run([V(b.x, 2.3, b.z), V(b.x, y, b.z), V((b.x + sx) / 2, y - .012, b.z), V(sx, y, b.z), V(sx, y - .01, (b.z + wz) / 2), V(sx, y, wz + dir * .06), V(sx, y - .12, wz + dir * .015), V(sx, 1.32, wz + dir * .012)]);
    for (const [x, z] of [[b.x - .05, b.z], [(b.x + sx) / 2, b.z], [sx, b.z], [sx, (b.z + wz) / 2]]) { const k = mesh(kg, knob, x, y + .03, z); k.rotation.x = Math.PI; }
    const plate = mesh(new THREE.CylinderGeometry(.036, .04, .014, 28), new THREE.MeshStandardMaterial({ map: TEX.wood.map, color: 0xb08a62, roughness: .7 }), sx, 1.29, wz + dir * .008); plate.rotation.x = Math.PI / 2;
    const cap = mesh(new THREE.CylinderGeometry(.021, .026, .022, 24), knob, sx, 1.29, wz + dir * .026); cap.rotation.x = Math.PI / 2; mesh(new THREE.BoxGeometry(.007, .024, .012), knob, sx, 1.29, wz + dir * .042).rotation.z = .5;
  }
}
