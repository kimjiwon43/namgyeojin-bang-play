import * as THREE from 'three';
export function makeCpuRenderer(canvas,scene,camera) {
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx) throw new Error('Canvas unavailable');
  const textures=new WeakMap();
  function texture(map){
    if(!map?.image)return null;
    if(textures.get(map)?.version===map.version)return textures.get(map);
    const im=map.image, iw=im.width||im.videoWidth, ih=im.height||im.videoHeight;
    if(!iw||!ih)return null;
    try{
      const c=document.createElement('canvas'), w=c.width=Math.min(512,iw),h=c.height=Math.min(512,ih);
      const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(im,0,0,w,h);
      const t={w,h,version:map.version,data:g.getImageData(0,0,w,h).data};textures.set(map,t);return t;
    }catch{return null}
  }
  const vp=new THREE.Matrix4(), mat4=new THREE.Matrix4(), imat=new THREE.Matrix4(), frustum=new THREE.Frustum();

  function material(m){
    if(!m||m.visible===false||m.isShaderMaterial||m.isLineBasicMaterial)return null;
    
    const hex=m.color?.getHex(THREE.SRGBColorSpace)??0xc7b99f;
    const info={r:(hex>>16)&255,g:(hex>>8)&255,b:hex&255,map:m.map,opacity:m.opacity??1,transparent:!!m.transparent,side:m.side,unlit:!!m.isMeshBasicMaterial};
    return info;
  }
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  function render(brightness=1){
    const w=canvas.width,h=canvas.height;
    camera.updateMatrixWorld();scene.updateMatrixWorld(true);
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(vp);
    const image=ctx.createImageData(w,h),out=image.data,depth=new Float32Array(w*h);
    for(let y0=0;y0<h;y0++)for(let x0=0;x0<w;x0++){
      const j=(y0*w+x0)*4, k=1-y0/h;out[j]=35+20*k;out[j+1]=25+15*k;out[j+2]=16+10*k;out[j+3]=255;
    }
    const solid=[],alpha=[];
    scene.traverseVisible(o=>{
      if(!o.isMesh||!o.geometry?.attributes?.position||o.isReflector||!frustum.intersectsObject(o))return;
      const ms=Array.isArray(o.material)?o.material:[o.material];
      const trans=ms.some(m=>m?.transparent);
      (trans?alpha:solid).push(o);
    });
    const clip=(a,b)=>{
      const t=(.08-a[3])/(b[3]-a[3]);return a.map((v,i)=>v+(b[i]-v)*t);
    };
    function tri(a,b,c,m,t,light){
      const pts=[a,b,c].map(v=>[(v[0]/v[3]*.5+.5)*w,(.5-v[1]/v[3]*.5)*h,1/v[3],v[4]/v[3],v[5]/v[3]]);
      const [A,B,C]=pts;
      const den=(B[1]-C[1])*(A[0]-C[0])+(C[0]-B[0])*(A[1]-C[1]);
      if(Math.abs(den)<.15)return;
      if(m.side===THREE.FrontSide&&den>0 || m.side===THREE.BackSide&&den<0)return;
      const minX=clamp(Math.floor(Math.min(A[0],B[0],C[0])),0,w-1),maxX=clamp(Math.ceil(Math.max(A[0],B[0],C[0])),0,w-1);
      const minY=clamp(Math.floor(Math.min(A[1],B[1],C[1])),0,h-1),maxY=clamp(Math.ceil(Math.max(A[1],B[1],C[1])),0,h-1);
      for(let yy=minY;yy<=maxY;yy++)for(let xx=minX;xx<=maxX;xx++){
        const u=((B[1]-C[1])*(xx+.5-C[0])+(C[0]-B[0])*(yy+.5-C[1]))/den;
        const v=((C[1]-A[1])*(xx+.5-C[0])+(A[0]-C[0])*(yy+.5-C[1]))/den, q=1-u-v;
        if(u<0||v<0||q<0)continue;
        const iz=u*A[2]+v*B[2]+q*C[2], idx=yy*w+xx;
        if(iz<=depth[idx])continue;
        let rr=255,gg=255,bb=255,aa=m.opacity;
        if(t){
          const tu=(u*A[3]+v*B[3]+q*C[3])/iz, tv=(u*A[4]+v*B[4]+q*C[4])/iz;
          const map=m.map, uu=tu*map.repeat.x+map.offset.x, vv=tv*map.repeat.y+map.offset.y;
          const tx=((Math.floor(uu*t.w)%t.w)+t.w)%t.w, ty0=((Math.floor(vv*t.h)%t.h)+t.h)%t.h;
          const ty=map.flipY?t.h-1-ty0:ty0, ti=(ty*t.w+tx)*4;
          rr=t.data[ti];gg=t.data[ti+1];bb=t.data[ti+2];aa*=t.data[ti+3]/255;
        }
        if(aa<.08)continue;
        const j=idx*4, k=m.unlit?1:light*brightness;
        const r=clamp(rr*m.r/255*k,0,255),g=clamp(gg*m.g/255*k,0,255),b=clamp(bb*m.b/255*k,0,255);
        out[j]=r*aa+out[j]*(1-aa);out[j+1]=g*aa+out[j+1]*(1-aa);out[j+2]=b*aa+out[j+2]*(1-aa);
        if(aa>.92)depth[idx]=iz;
      }
    }
    function drawObject(o,matrix){
      const geo=o.geometry, p=geo.attributes.position, uv=geo.attributes.uv, ind=geo.index;
      const transform=mat4.multiplyMatrices(vp,matrix).elements;
      const world=matrix.elements;
      const verts=new Array(p.count);
      for(let i=0;i<p.count;i++){
        const a=p.getX(i),b=p.getY(i),c=p.getZ(i);
        verts[i]=[transform[0]*a+transform[4]*b+transform[8]*c+transform[12],
          transform[1]*a+transform[5]*b+transform[9]*c+transform[13],
          transform[2]*a+transform[6]*b+transform[10]*c+transform[14],
          transform[3]*a+transform[7]*b+transform[11]*c+transform[15],uv?uv.getX(i):0,uv?uv.getY(i):0];
      }
      const groups=geo.groups.length?geo.groups:[{start:0,count:ind?ind.count:p.count,materialIndex:0}];
      for(const group of groups){
        const raw=Array.isArray(o.material)?o.material[group.materialIndex]:o.material, m=material(raw);
        if(!m||m.opacity<.04)continue;
        const t=texture(m.map),end=Math.min(group.start+group.count,ind?ind.count:p.count);
        for(let j=group.start;j+2<end;j+=3){
          const ia=ind?ind.getX(j):j,ib=ind?ind.getX(j+1):j+1,ic=ind?ind.getX(j+2):j+2;
          const a=verts[ia],b=verts[ib],c=verts[ic];
          if(a[3]<.08&&b[3]<.08&&c[3]<.08)continue;
          if([0,1].some(k=>(a[k]<-a[3]&&b[k]<-b[3]&&c[k]<-c[3])||(a[k]>a[3]&&b[k]>b[3]&&c[k]>c[3])))continue;
          const ax=p.getX(ib)-p.getX(ia),ay=p.getY(ib)-p.getY(ia),az=p.getZ(ib)-p.getZ(ia);
          const bx=p.getX(ic)-p.getX(ia),by=p.getY(ic)-p.getY(ia),bz=p.getZ(ic)-p.getZ(ia);
          const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;
          const normalY=world[1]*nx+world[5]*ny+world[9]*nz;
          const normalLen=Math.hypot(world[0]*nx+world[4]*ny+world[8]*nz,normalY,world[2]*nx+world[6]*ny+world[10]*nz)||1;
          const light=clamp(.72+.23*normalY/normalLen+.16/(1+Math.max(0,(a[3]+b[3]+c[3])/3)*.3),.45,1.18);
          if(a[3]>=.08&&b[3]>=.08&&c[3]>=.08)tri(a,b,c,m,t,light);
          else{
            const poly=[a,b,c],cut=[];
            for(let k=0;k<3;k++){const v=poly[k],n=poly[(k+1)%3];if(v[3]>=.08)cut.push(v);if((v[3]>=.08)!==(n[3]>=.08))cut.push(clip(v,n))}
            for(let k=1;k+1<cut.length;k++)tri(cut[0],cut[k],cut[k+1],m,t,light);
          }
        }
      }
    }
    alpha.sort((a,b)=>b.matrixWorld.elements[14]-a.matrixWorld.elements[14]);
    for(const o of [...solid,...alpha]){
      if(o.isInstancedMesh){for(let i=0;i<o.count;i++){o.getMatrixAt(i,imat);drawObject(o,new THREE.Matrix4().multiplyMatrices(o.matrixWorld,imat))}}
      else drawObject(o,o.matrixWorld);
    }
    ctx.putImageData(image,0,0);
  }
  return render;
}
