import * as T from 'three';

// A tabletop set above the playable house, in metres.
export function teaSet(scene) {
  const set = new T.Group();
  set.position.y = 100;
  scene.add(set);
  const loader = new T.TextureLoader();
  function surface(name, color) {
    const map = loader.load('./tex/' + name + '_albedo.jpg');
    map.colorSpace = T.SRGBColorSpace;
    return new T.MeshStandardMaterial({ map, color, roughness:.56 });
  }
  function mesh(geometry, material, x,y,z) {
    const m = new T.Mesh(geometry,material);
    m.position.set(x,y,z);
    set.add(m);
    return m;
  }
  const disk = (r,h,m,x,y,z) => mesh(new T.CylinderGeometry(r,r,h,96),m,x,y,z);
  const wood = surface('wood',0xaa6340);
  const rim = new T.MeshStandardMaterial({color:0x462219,roughness:.37});
  mesh(new T.BoxGeometry(4,.06,4),surface('maru',0x725342),0,-.31,0);
  disk(.39,.035,wood,0,-.018,0);
  for(const y of [-.028,.004]) mesh(new T.TorusGeometry(.384,.007,12,96),rim,0,y,0).rotation.x=Math.PI/2;
  for(const x of [-.22,.22]) for(const z of [-.18,.18]) disk(.027,.25,rim,x,-.155,z);
  const canvas = document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d'), gradient=ctx.createRadialGradient(64,64,0,64,64,64);
  gradient.addColorStop(0,'#000'); gradient.addColorStop(.45,'#000b'); gradient.addColorStop(1,'#0000');
  ctx.fillStyle=gradient; ctx.fillRect(0,0,128,128);
  const shadow=new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false});
  function contact(x,y,z,w,h) {
    mesh(new T.PlaneGeometry(w,h),shadow,x,y,z).rotation.x=-Math.PI/2;
  }
  contact(0,-.279,0,1.22,1);
  const tea = new T.MeshStandardMaterial({color:0x71320b,roughness:.14});
  const band = new T.MeshStandardMaterial({color:0x543d29,roughness:.32});
  const drinks=[];
  const steam=[];
  const vapors=new T.Group();
  scene.userData.vapors=vapors;
  set.add(vapors);
  const vapor=new T.CanvasTexture(canvas);
  // White alpha falloff using the same radial profile as contact shadows.
  const smoke=canvas.cloneNode();
  const paint=smoke.getContext('2d');
  paint.drawImage(canvas,0,0);
  paint.globalCompositeOperation='source-in';
  paint.fillStyle='white';
  paint.fillRect(0,0,128,128);
  vapor.image=smoke;
  for(const [x,z,color] of [[-.15,-.065,0x89b7a4],[.146,.033,0xffedc8]]) {
    const glaze = new T.MeshStandardMaterial({color,roughness:.22,side:T.DoubleSide});
    const turn = pts => mesh(new T.LatheGeometry(pts.map(([r,y])=>new T.Vector2(r/1000,y/1000)),96),glaze,x,0,z);
    contact(x+.014,.0001,z+.013,.24,.222);
    turn([[0,1],[45,1],[76,9],[81,14],[79,16],[52,8],[0,5]]);
    const cup=turn([[0,6],[29,6],[29,13],[36,15],[44,23],[49,37],[53,76],[55,80],[52,81],[50,77],[46,38],[38,24],[26,19],[0,19]]);
    // Small plum blossoms under the glaze. Texture coordinates follow the lathed profile.
    const porcelain=document.createElement('canvas');
    porcelain.width=1536; porcelain.height=288;
    const brush=porcelain.getContext('2d');
    brush.fillStyle='#fffdf3'; brush.fillRect(0,0,1536,288);
    for(let j=0;j<6;j++){
      brush.save(); brush.translate(j*256+32,169);
      brush.strokeStyle='#4a5149'; brush.lineWidth=3;
      brush.beginPath();brush.moveTo(0,0);brush.quadraticCurveTo(64,-46,146,-43);
      brush.moveTo(65,-30);brush.lineTo(82,-55);brush.stroke();
      for(const [a,b,r] of [[45,-23,8],[84,-54,10],[104,-36,7],[143,-43,12]]){
        for(let petal=0;petal<5;petal++){
          const theta=petal*2*Math.PI/5;
          brush.fillStyle=j%2?'#a14834':'#3e6177';
          brush.beginPath();brush.arc(a+Math.cos(theta)*r,b+Math.sin(theta)*r,r*.72,0,Math.PI*2);brush.fill();
        }
        brush.fillStyle='#c68b43';brush.beginPath();brush.arc(a,b,3,0,Math.PI*2);brush.fill();
      }
      brush.restore();
    }
    // Sample the exterior by height instead of unevenly spaced profile rings.
    const {position,uv}=cup.geometry.attributes;
    for(let i=0;i<uv.count;i++){
      uv.setY(i,uv.getY(i)>.5 ? .96 : position.getY(i)/.081);
    }
    cup.material=glaze.clone();
    cup.material.map=new T.CanvasTexture(porcelain);
    cup.material.map.colorSpace=T.SRGBColorSpace;
    cup.material.map.anisotropy=8;
    for(const [r,y] of [[.054,.081],[.052,.068],[.0515,.064]]) mesh(new T.TorusGeometry(r,.001,8,96),band,x,y,z).rotation.x=Math.PI/2;
    contact(x+.003,.009,z+.002,.112,.105);
    mesh(new T.TorusGeometry(.078,.0008,8,96),band,x,.015,z).rotation.x=Math.PI/2;
    for(let j=0;j<22;j++){
      const wisp=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({blending:T.AdditiveBlending,map:vapor,color:0xfff2db,transparent:true,depthWrite:false}));
      steam.push({wisp,x,z,phase:j/22});
      vapors.add(wisp);
    }
    drinks.push(disk(.048,.002,tea,x,.061,z));
  }
  const print=loader.load('../assets/memory/varco-family.png');
  print.colorSpace=T.SRGBColorSpace;
  print.anisotropy=8;
  const paper=mesh(new T.BoxGeometry(.152,.001,.121),new T.MeshStandardMaterial({color:0xecdcb9}),.177,.001,.168);
  paper.rotation.y=.16;
  const picture=mesh(new T.PlaneGeometry(.142,.1065),new T.MeshBasicMaterial({map:print,color:0xf1d9be}),.177,.00165,.165);
  picture.rotation.set(-Math.PI/2,.16,0,'YXZ');
  contact(.179,.0002,.168,.207,.16);
  const note = mesh(new T.BoxGeometry(.205,.002,.12),surface('hanji',0xffdfaa),-.039,.001,.156);
  note.material.emissive.setHex(0x382919);  note.rotation.y=-.21;
  const letter=document.createElement('canvas');
  letter.width=768; letter.height=420;
  const ink=letter.getContext('2d');
  ink.fillStyle='#090501';
  ink.font='bold italic 44px Batang, serif';
  ink.fillText('보리차는 찬장에 있다',82,93);
  ink.fillText('할미가',522,347);
  // Bake the contact shadows into the ink layer so transparent planes never swap order.
  ink.save();
  ink.translate(letter.width/2,letter.height/2);
  ink.scale(letter.width/.205,letter.height/.12);
  ink.rotate(note.rotation.y);
  ink.translate(-note.position.x+.001,-note.position.z+.001);
  ink.filter='blur(6px)';
  ink.strokeStyle='rgba(37,16,4,.65)';
  ink.lineWidth=.008;
  ink.beginPath();
  ink.arc(-.086,.15,.018,0,Math.PI*2);
  ink.moveTo(-.068,.15); ink.lineTo(.01,.15);
  for(const x of [-.005,.006]) { ink.moveTo(x,.15); ink.lineTo(x,.167); }
  ink.stroke();
  ink.restore();
  const writing=mesh(new T.PlaneGeometry(.205,.12),new T.MeshBasicMaterial({map:new T.CanvasTexture(letter),transparent:true,depthWrite:false}),note.position.x,.00215,note.position.z);
  writing.rotation.order='YXZ';
  writing.rotation.set(-Math.PI/2,-.21,0);
  const brass=new T.MeshStandardMaterial({color:0xf7b95d,metalness:.62,roughness:.34});
  const key = (geo,x,z)=>mesh(geo,brass,x,.006,z);
  key(new T.TorusGeometry(.018,.004,12,48),-.086,.15).rotation.x=Math.PI/2;
  key(new T.CylinderGeometry(.0035,.0035,.079,24),-.03,.15).rotation.z=Math.PI/2;
  for(const x of [-.005,.006])key(new T.BoxGeometry(.006,.007,.016),x,.159);
  const light = new T.PointLight(0xffc483,1.4,2);
  light.position.set(-.38,.52,-.29); set.add(light);
  const fill = new T.PointLight(0x99bcff,.38,2);
  fill.position.set(.38,.38,.32); set.add(fill);
  return {
    update(t) {
      for(const {wisp,x,z,phase} of steam){
        const u=(t*.46+phase)%1;
        wisp.visible=t<13.1; wisp.rotation.x=-.57;
        wisp.material.opacity=.047*Math.sin(u*Math.PI)*(1-u);
        wisp.scale.set(.018+u*.046,.036+u*.055,1);
        wisp.position.set(x+.013*Math.sin(9*u-2*t+20*x)+.018*u*u,.064+.142*u,z+.009*Math.cos(t+7*u));
      }
    },
    memory(warm) {
      light.color.set(warm?0xffc483:0x97bdff);
      light.intensity=warm?1.65:1.12;
      for(const m of drinks)m.visible=warm;
    },
    dispose() {
      delete scene.userData.vapors; scene.remove(set);
      set.traverse(m=>{m.geometry?.dispose();m.material?.map?.dispose();m.material?.dispose()});
    }
  };
}
