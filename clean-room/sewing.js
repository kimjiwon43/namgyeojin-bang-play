import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Cast-iron treadle machine. Coordinates are in metres from the table surface.
export function sewingMachine(parent, y) {
  const stand = new T.Group();
  stand.position.y=y;
  parent.add(stand);
  const batches=new Map();
  const finish=(color,metalness,roughness)=>new T.MeshStandardMaterial({color,metalness,roughness});
  const enamel=finish(0x232625,.27,.29), brass=finish(0xcb8c40,.48,.36);
  const steel=finish(0xb6b5ac,.66,.31), thread=finish(0x9d3827,.04,.85);
  const pi=Math.PI;
  const part=(geo,mat,x,y,z,rx=0,ry=0,rz=0)=>{
    geo.rotateX(rx);geo.rotateY(ry);geo.rotateZ(rz);geo.translate(x,y,z);
    if(!batches.has(mat))batches.set(mat,[]);
    batches.get(mat).push(geo.index?geo.toNonIndexed():geo);
  };
  const pin=(x,y,z,r,h,m=steel,rz=0)=>part(new T.CylinderGeometry(r,r,h,24),m,x,y,z,0,0,rz);
  const ring=(x,y,z,r,s,m,axis=0)=>part(new T.TorusGeometry(r,s,8,48),m,x,y,z,0,axis);
  const curve=(pts,r,m)=>part(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p=>new T.Vector3(...p))),20,r,9),m,0,0,0);
  const slab=(x,y,z,w,h,d,m,r)=>{
    const a=w/2-r,b=d/2-r,shape=new T.Shape();
    shape.moveTo(-a,-b-r);shape.lineTo(a,-b-r);shape.quadraticCurveTo(a+r,-b-r,a+r,-b);
    shape.lineTo(a+r,b);shape.quadraticCurveTo(a+r,b+r,a,b+r);
    shape.lineTo(-a,b+r);shape.quadraticCurveTo(-a-r,b+r,-a-r,b);
    shape.lineTo(-a-r,-b);shape.quadraticCurveTo(-a-r,-b-r,-a,-b-r);
    part(new T.ExtrudeGeometry(shape,{depth:h,bevelSize:.0015,bevelThickness:.0015,bevelSegments:3}),m,x,y,z,-pi/2);
  };
  slab(0,0,0,.454,.017,.19,enamel,.023);
  slab(0,.017,0,.427,.001,.166,brass,.019);
  slab(0,.018,0,.418,.002,.157,enamel,.017);
  slab(-.137,.021,0,.089,.002,.117,steel,.008);
  const profile=[[.067,.02],[.068,.033],[.055,.046],[.046,.068],[.039,.13],[.044,.179],[.038,.207],[.024,.222],[0,.225]];
  part(new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),48),enamel,.115,0,0);
  curve([[.11,.112,0],[.101,.166,0],[.065,.19,0],[-.025,.193,0],[-.139,.185,0]],.033,enamel);
  pin(-.138,.161,0,.041,.119,enamel);
  for(const h of [.105,.111,.206,.218])pin(-.138,h,0,.042,.003,brass);
  for(const h of [.034,.041])pin(.115,h,0,.065,.0025,brass);
  pin(-.152,.069,0,.005,.083);
  pin(-.134,.065,.005,.001,.083);
  slab(-.151,.026,.002,.014,.002,.03,steel,.003);
  pin(.174,.19,0,.019,.106,steel,pi/2);
  for(const [x,r,s,m] of [[.207,.089,.009,enamel],[.213,.089,.003,brass],[.207,.022,.004,steel]])ring(x,.19,0,r,s,m,pi/2);
  for(let i=0;i<6;i++){
    const a=i*pi/3;
    part(new T.CylinderGeometry(.003,.006,.069,10),enamel,.207,.19+.052*Math.cos(a),.052*Math.sin(a),a);
  }
  pin(.053,.25,0,.002,.076);
  pin(.053,.251,0,.016,.043,thread);
  for(const h of [.229,.274])pin(.053,h,0,.019,.004,brass);
  curve([[.052,.269,.015],[-.093,.247,.018],[-.14,.194,.045],[-.135,.108,.043],[-.134,.028,.005]],.0008,thread);
  for(let i=0;i<2;i++)curve([[-.11,.18+i*.01,.034],[-.03,.19+i*.01,.034],[.065,.184+i*.01,.034],[.106,.16+i*.01,.042]],.0013,brass);
  for(let i=0;i<8;i++){
    const a=i*pi/4;
    ring(.112+.012*Math.cos(a),.109+.012*Math.sin(a),.044,.006,.0013,brass);
  }
  // Foot pedal and tie bars.
  for(const z of [-.18,.18])pin(0,-.602,z,.011,.78,enamel,pi/2);
  for(let i=-6;i<=6;i++)part(new T.BoxGeometry(.014,.012,.19),enamel,i*.024,-.607,.02,.2);
  for(const [mat,pieces] of batches){
    const m=new T.Mesh(mergeGeometries(pieces),mat);
    m.castShadow=m.receiveShadow=true;
    stand.add(m);
    pieces.forEach(g=>g.dispose());
  }
}
