import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEX, rng, mkCanvas, toTex } from './textures.js';

const titles = '삼국유사 춘향전 소학 동의보감 논어 천자문 시경 가계부 편지첩 옛노래 조선사 일기 국어사전 한국지리 명심보감 심청전 규합총서 택리지 가정요리 주역 수상록 한글독본 산림경제 구운몽'.split(' ');
const cloth = [0x66342b,0x374555,0x7c5232,0x424e39,0x423033,0x3d3530];
let atlas;
function bindings(){
  const [c,x]=mkCanvas(1024,1536), rand=rng(904);
  titles.forEach((title,i)=>{
    x.save(); x.translate(i%8*128,Math.floor(i/8)*512);
    x.fillStyle=new T.Color(cloth[i%6]).getStyle(); x.fillRect(0,0,128,512);
    const g=x.createLinearGradient(0,0,128,0);
    g.addColorStop(0,'rgba(0,0,0,.55)'); g.addColorStop(.32,'rgba(255,232,180,.12)'); g.addColorStop(1,'rgba(0,0,0,.5)');
    x.fillStyle=g;x.fillRect(0,0,128,512);
    x.fillStyle='#c7a469';
    for(const y of [27,36,434,470])x.fillRect(0,y,128,3);
    if(i%3===0){x.fillStyle='#dbc9a1';x.fillRect(32,60,64,310);x.fillStyle='#372619';}
    x.font='bold 46px Batang, serif';x.textAlign='center';
    [...title].forEach((ch,j)=>x.fillText(ch,64,116+j*56));
    for(let j=0;j<2400;j++){
      x.fillStyle=j%2?'rgba(245,217,166,.19)':'rgba(0,0,0,.18)';
      x.fillRect(rand()*128,rand()*512,1+rand()*4,1+rand()*2);
    }
    x.restore();
  });
  return toTex(c);
}

export function buildLibrary(f,bookTex=null){
  const [w,h,d]=f.size, rand=rng(({s_shelf:183,d_shelf:698,shelf:431})[f.id]||713);
  const timber=[], leaves=[], spines=[];
  function board(batch,a,b,c,x,y,z,color,roll=0){
    const geo=new T.BoxGeometry(a,b,c), uv=geo.attributes.uv;
    const shade=new T.Color(color), rgb=[];
    const offset=rand();
    for(let i=0;i<uv.count;i++){
      rgb.push(shade.r,shade.g,shade.b);
      if(batch===timber)uv.setXY(i,uv.getX(i)*Math.max(.1,a)+offset,uv.getY(i)*Math.max(.045,b));
    }
    geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
    geo.rotateZ(roll);geo.translate(x,y,z);batch.push(geo);
  }
  const oak=0xac8366, trim=0xc59971, recess=0x543b30;
  board(timber,w-.04,h-.08,.023,0,h/2,-d/2+.012,recess);
  for(const s of [-1,1]){
    board(timber,.042,h-.06,d-.012,s*(w/2-.024),h/2,0,oak);
    board(timber,.018,h-.06,.01,s*(w/2-.024),h/2,d/2-.005,trim);
  }
  const step=(h-.13)/5;
  let index=Math.floor(rand()*24);
  for(let row=0;row<=5;row++){
    const y=.09+row*step;
    board(timber,w-.02,.03,d-.018,0,y-.015,0,oak);
    board(timber,w,.012,.012,0,y-.012,d/2-.006,trim);
    if(row===5)break;
    const stacked=row===1||row===3;
    const end=w/2-.055-(stacked ? .29 : 0);
    let left=-w/2+.055;
    function volume(x,y,z,t,b,roll){
      const id=index++%24;
      board(leaves,t-.007,b-.008,.175,x,y,z-.0875,0xbca681,roll);
      for(const s of [-1,1]){
        const dx=s*(t-.003)/2;
        board(leaves,.003,b,.18,x+dx*Math.cos(roll),y+dx*Math.sin(roll),z-.09,cloth[id%6],roll);
      }
      const geo=new T.CylinderGeometry(1,1,b,10,1,true,-Math.PI/2,Math.PI);
      geo.scale(t/2,1,.009);geo.rotateZ(roll);geo.translate(x,y,z);
      const uv=geo.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setXY(i,(id%8+.02+uv.getX(i)*.96)/8,(2-Math.floor(id/8)+.01+uv.getY(i)*.98)/3);
      spines.push(geo);
    }
    while(left+.054<end){
      const t=.032+rand()*.022,b=.197+rand()*.088;
      volume(left+t/2,y+b/2,.122+rand()*.042,t,b,0);
      left+=t+.002;
    }
    if(stacked){
      let base=y;
      for(let n=0;n<4;n++){
        const t=.029+rand()*.015;
        volume(end+.148+rand()*.018,base+t/2,.151-rand()*.025,t,.255-.013*n,-Math.PI/2);
        base+=t;
      }
    }
  }
  board(timber,w,.059,d,0,.03,0,oak);
  board(timber,w,.039,d,0,h-.02,0,trim);
  atlas??=bindings();
  // One draw call per material regardless of the number of volumes.
  for(const [batch,params] of [
    [timber,{map:TEX.wood.map,normalMap:TEX.wood.normal,roughnessMap:TEX.wood.rough,vertexColors:true,roughness:.85}],
    [leaves,{vertexColors:true,roughness:.96}],
    [spines,{map:atlas,roughness:.79}]
  ]){
    const mesh=new T.Mesh(mergeGeometries(batch),new T.MeshStandardMaterial(params));
    mesh.castShadow=mesh.receiveShadow=true;
    f.group.add(mesh);
  }
}
