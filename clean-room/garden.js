import * as T from 'three';

// Local metres from the window. Branches grow in from the sides.
export function garden(group, id, stencil, fx) {
  let seed = id.charCodeAt(0)*713;
  const rand = () => (seed = seed*16807%2147483647)/2147483647;
  const V = T.Vector3;
  const transform = new T.Object3D();
  const materials = [];
  function batch(geometry, count, map=null) {
    const material = stencil(new T.MeshBasicMaterial({map, side:T.DoubleSide, fog:false, toneMapped:false, vertexColors:true}));
    materials.push(material);
    const n=geometry.attributes.normal, rgb=[];
    for(let i=0;i<n.count;i++){
      const sun = Math.max(0,n.getY(i)*.74+n.getX(i)*.55-n.getZ(i)*.35);
      rgb.push(.42+sun,.43+sun*.85,.5+sun*.62);
    }
    geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
    const mesh = new T.InstancedMesh(geometry,material,count);
    mesh.count=0;
    mesh.frustumCulled=false;
    mesh.renderOrder=4;
    group.add(mesh);
    return (p,size,color,q) => {
      const i=mesh.count++;
      transform.position.copy(p);
      transform.scale.set(...size);
      transform.quaternion.copy(q || new T.Quaternion());
      transform.updateMatrix();
      mesh.setMatrixAt(i,transform.matrix);
      mesh.setColorAt(i,new T.Color(color).multiplyScalar(.68+rand()*.42));
    };
  }
  const rod=batch(new T.CylinderGeometry(.78,1,1,9),900);
  const up=new V(0,1,0);
  function line(a,b,r,c,draw=rod){
    draw(a.clone().lerp(b,.5),[r,a.distanceTo(b),r],c,new T.Quaternion().setFromUnitVectors(up,b.clone().sub(a).normalize()));
  }
  const z = id==='geosil'?5.6:3.85;
  // One dry branch with irregular forks, curled leaves and fruit.
  const leafGeo=new T.SphereGeometry(1,7,5);
  const attr=leafGeo.attributes.position;
  for(let i=0;i<attr.count;i++)attr.setY(i,attr.getY(i)+attr.getX(i)**2*2);
  leafGeo.computeVertexNormals();
  const leaf=batch(leafGeo,2800);
  const fruit=batch(new T.SphereGeometry(1,14,10),60);
  const bamboo=id==='sarang', sign=id==='gwang'?-1:1;
  const palette=bamboo?[0x58673e,0xa7a35e,0x394837]:[0xd99a36,0x9a401c,0x8e6826,0xb8521f,0x756436];
  for(let j=0;j<12;j++){
    const side=j%3===0?-sign:sign;
    const base=new V(side*(5.4+rand()*1.4),-7,1.8+rand()*1.55);
    const fork=new V(side*(2.2+rand()*1.8),2.45+rand()*1.8,base.z+.16);
    const elbow = new V(side*(5.6+rand()),.25+rand()*1.65,base.z);
    line(base,elbow,.075,0x34271e);
    const bend=elbow.clone().lerp(fork,.56);
    bend.y+=rand()*.7;
    line(elbow,bend,.062,0x3f3027);
    line(bend,fork,.04,bamboo?0x465337:0x433026);
    for(let h=0;h<6;h++){
      const end=fork.clone().add(new V(-side*(.3+rand()*1.95),rand()*1.6-.55,rand()-.5));
      line(fork,end,.016,0x53382a);
      for(let k=0;k<5;k++){
        const node=end.clone().lerp(fork,rand()*.7);
        const tip=node.clone().add(new V(rand()-.5,rand()*.65-.38,rand()-.5));
        line(node,tip,.006,0x563522);
        for(let l=0;l<7;l++){
          const p=node.clone().lerp(tip,rand());
          const q=new T.Quaternion().setFromEuler(new T.Euler(rand()*3,rand()*4,rand()*3));
          leaf(p,[.055+rand()*.082,.006,bamboo?.012:.046],palette[Math.floor(rand()*palette.length)],q);
        }
        if(!bamboo && rand()<.055){
          fruit(tip,[.072,.065,.072],0xed6719);
        }
      }
    }
  }
  const foliage=group.children.slice(-2);
  fx.push(t=>{for(const mesh of foliage)mesh.position.x=.009*Math.sin(1.25*t+z)+.003*Math.sin(t*3.4)});
  return materials;
}
