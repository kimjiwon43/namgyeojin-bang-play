import * as THREE from 'three';
import { assetUrl } from './lite.js';
/* ============ 유틸 ============ */
export function rng(seed){let s=seed>>>0;return()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296;};}
export const R=rng(20261214);
export const rr=(a,b)=>a+(b-a)*R();
export const lerp=(a,b,t)=>a+(b-a)*t;
export const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
export const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
export const $=id=>document.getElementById(id);
export const params=new URLSearchParams(location.search);

export function mkCanvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return[c,c.getContext('2d')];}
export function toTex(c,rep){const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
  if(rep){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rep[0],rep[1]);}return t;}
export function blobs(x,w,h,n,rgb,aMin,aMax,rMin,rMax){
  for(let i=0;i<n;i++){const px=rr(0,w),py=rr(0,h),r=rr(rMin,rMax),a=rr(aMin,aMax);
    const g=x.createRadialGradient(px,py,0,px,py,r);g.addColorStop(0,`rgba(${rgb},${a})`);g.addColorStop(1,`rgba(${rgb},0)`);
    x.fillStyle=g;x.fillRect(px-r,py-r,r*2,r*2);}}

/* ============ 절차 텍스처 ============ */
export function floorTex(){const[c,x]=mkCanvas(1024,1024);
  x.fillStyle='#c4a05e';x.fillRect(0,0,1024,1024);
  for(let i=0;i<500;i++){x.fillStyle=`rgba(${R()<.5?'90,60,20':'255,235,180'},${rr(.015,.05)})`;x.fillRect(rr(0,1024),rr(0,1024),rr(40,300),rr(1,3));}
  for(let i=1;i<4;i++){x.fillStyle='rgba(80,55,20,.28)';x.fillRect(i*256-1,0,2,1024);x.fillStyle='rgba(255,240,200,.14)';x.fillRect(i*256+1,0,1,1024);}
  blobs(x,1024,1024,40,'120,80,30',.06,.16,40,150);
  blobs(x,1024,1024,14,'60,40,15',.1,.22,25,70);
  return toTex(c);}
export function wallTex(){const[c,x]=mkCanvas(512,512);
  x.fillStyle='#d9ccae';x.fillRect(0,0,512,512);
  for(let i=0;i<64;i++){x.fillStyle=`rgba(120,100,60,${rr(.02,.07)})`;x.fillRect(i*8,0,rr(1,4),512);}
  for(let i=0;i<3000;i++){x.fillStyle=`rgba(90,70,40,${rr(.02,.06)})`;x.fillRect(rr(0,512),rr(0,512),1.5,1.5);}
  blobs(x,512,512,18,'130,95,45',.08,.22,40,120);
  blobs(x,512,512,10,'40,48,36',.05,.16,30,90);
  return toTex(c,null);}
export function woodCanvas(base,w=512,h=512,dark='40,22,10',light='255,220,170'){const[c,x]=mkCanvas(w,h);
  x.fillStyle=base;x.fillRect(0,0,w,h);
  for(let i=0;i<260;i++){const y=rr(0,h),len=rr(80,w),x0=rr(-40,w-40);x.strokeStyle=`rgba(${R()<.6?dark:light},${rr(.04,.2)})`;x.lineWidth=rr(.6,2.2);
    x.beginPath();x.moveTo(x0,y);x.bezierCurveTo(x0+len*.3,y+rr(-5,5),x0+len*.7,y+rr(-5,5),x0+len,y+rr(-3,3));x.stroke();}
  return[c,x];}
export function woodTex(base,rep){const[c]=woodCanvas(base);return toTex(c,rep);}
export function quiltTex(base){const[c,x]=mkCanvas(512,320);
  x.fillStyle=base;x.fillRect(0,0,512,320);
  for(let gy=0;gy<4;gy++)for(let gx=0;gx<6;gx++){const cx=gx*90+30+(gy%2)*45,cy=gy*84+34;
    x.strokeStyle='rgba(235,200,120,.85)';x.lineWidth=2;
    for(let k=0;k<8;k++){const a=k/8*Math.PI*2;x.beginPath();x.ellipse(cx+Math.cos(a)*10,cy+Math.sin(a)*10,9,5,a,0,7);x.stroke();}
    x.fillStyle='rgba(240,205,120,.9)';x.beginPath();x.arc(cx,cy,3.2,0,7);x.fill();}
  x.strokeStyle='rgba(235,200,120,.7)';x.lineWidth=6;x.strokeRect(6,6,500,308);
  blobs(x,512,320,14,'20,10,5',.06,.16,30,80);
  // Woven threads and recessed hand stitching around the binding.
  x.fillStyle='rgba(235,200,120,.09)';
  for(let i=0;i<512;i+=3)x.fillRect(i,0,1,320);
  x.fillStyle='rgba(20,10,5,.13)';
  for(let i=0;i<320;i+=2)x.fillRect(0,i,512,1);
  x.lineWidth=1;
  x.setLineDash([4,3]);
  x.strokeStyle='rgba(20,10,5,.55)';
  x.strokeRect(12.5,12.5,487,295);
  x.strokeStyle='rgba(235,200,120,.68)';
  x.strokeRect(12.5,13.5,487,295);
  return toTex(c);}
export function jagaeTex(){ // 자개장 정면
  const[c,x]=woodCanvas('#4a2114',1024,1024,'15,6,3','210,150,100');
  const door=(x0)=>{x.fillStyle='rgba(8,4,3,.55)';x.fillRect(x0,60,452,904);
    x.strokeStyle='#caa24a';x.lineWidth=5;x.strokeRect(x0+14,74,424,876);x.strokeStyle='rgba(202,162,74,.55)';x.lineWidth=2;x.strokeRect(x0+28,88,396,848);
    // 덩굴
    x.strokeStyle='#5fd0c0';x.lineWidth=3;x.beginPath();x.moveTo(x0+60,900);x.bezierCurveTo(x0+120,700,x0+330,760,x0+260,560);x.bezierCurveTo(x0+190,380,x0+370,330,x0+330,150);x.stroke();
    const flower=(fx,fy,r,hue)=>{for(let k=0;k<7;k++){const a=k/7*Math.PI*2;const g=x.createRadialGradient(fx+Math.cos(a)*r*.6,fy+Math.sin(a)*r*.6,1,fx+Math.cos(a)*r*.6,fy+Math.sin(a)*r*.6,r*.7);
        g.addColorStop(0,`hsla(${hue},80%,88%,.95)`);g.addColorStop(1,`hsla(${hue+60},70%,60%,.85)`);x.fillStyle=g;x.beginPath();x.ellipse(fx+Math.cos(a)*r*.6,fy+Math.sin(a)*r*.6,r*.62,r*.4,a,0,7);x.fill();}
      x.fillStyle='#f5d06a';x.beginPath();x.arc(fx,fy,r*.22,0,7);x.fill();};
    flower(x0+120,760,52,320);flower(x0+300,610,60,170);flower(x0+190,430,46,300);flower(x0+340,260,54,190);flower(x0+110,300,38,200);
    for(let i=0;i<7;i++){x.fillStyle='rgba(120,230,210,.9)';x.beginPath();x.ellipse(x0+rr(80,380),rr(120,880),14,6,rr(0,3),0,7);x.fill();}
  };
  door(40);door(532);
  // 경첩, 자물쇠
  x.fillStyle='#d6b25a';for(const yy of[170,512,860]){x.fillRect(486,yy-30,52,60);}
  x.fillStyle='#9a7a2c';x.beginPath();x.arc(512,512,26,0,7);x.fill();x.fillStyle='#e6c870';x.beginPath();x.arc(512,512,16,0,7);x.fill();
  return toTex(c);}
export function photoTex(){const[c,x]=mkCanvas(400,540);
  const g=x.createLinearGradient(0,0,0,540);g.addColorStop(0,'#d8c7a5');g.addColorStop(1,'#b59f78');x.fillStyle=g;x.fillRect(0,0,400,540);
  const person=(px,py,s,tone)=>{x.fillStyle=tone;x.beginPath();x.ellipse(px,py+s*1.25,s*.95,s*1.3,0,Math.PI,0);x.fill();x.fillRect(px-s*.95,py+s*1.25,s*1.9,s*2.2);
    x.beginPath();x.arc(px,py,s*.55,0,7);x.fill();};
  person(135,250,48,'#3c2b1e');person(265,262,44,'#4a3626');person(200,330,28,'#5a4632');person(200,205,0,'#000');
  x.fillStyle='rgba(60,40,25,.9)';x.beginPath();x.arc(200,330,17,0,7);x.fill();
  blobs(x,400,540,40,'70,50,30',.05,.18,20,90);
  const v=x.createRadialGradient(200,270,80,200,270,330);v.addColorStop(0,'rgba(0,0,0,0)');v.addColorStop(1,'rgba(40,25,10,.55)');x.fillStyle=v;x.fillRect(0,0,400,540);
  return toTex(c);}
export function mirrorTex(){const[c,x]=mkCanvas(256,400);
  const g=x.createLinearGradient(0,0,256,400);g.addColorStop(0,'#cfe0dc');g.addColorStop(.5,'#8fa9a6');g.addColorStop(1,'#d5e5e1');x.fillStyle=g;x.fillRect(0,0,256,400);
  x.fillStyle='rgba(255,255,255,.28)';x.beginPath();x.moveTo(0,40);x.lineTo(90,0);x.lineTo(170,0);x.lineTo(0,150);x.fill();
  x.fillStyle='rgba(30,40,40,.25)';x.fillRect(60,120,100,280);
  return toTex(c);}
// 창 밖 마당 — 어스름한 새벽녘 (해 뜨기 전, 푸른 기운이 남은 하늘)
export function gardenTex(){const[c,x]=mkCanvas(1024,512);
  const g=x.createLinearGradient(0,0,0,512);g.addColorStop(0,'#141b2c');g.addColorStop(.42,'#2f3850');g.addColorStop(.72,'#5d5b6b');g.addColorStop(1,'#8a7370');x.fillStyle=g;x.fillRect(0,0,1024,512);
  // 아직 남은 별 몇 개
  x.fillStyle='rgba(226,232,255,.55)';for(let i=0;i<26;i++){x.beginPath();x.arc(rr(20,1000),rr(8,150),rr(.6,1.5),0,7);x.fill();}
  // 먼 산 능선 두 겹
  x.fillStyle='#3b4258';x.beginPath();x.moveTo(0,300);x.bezierCurveTo(210,235,400,285,600,250);x.bezierCurveTo(790,220,900,270,1024,240);x.lineTo(1024,512);x.lineTo(0,512);x.fill();
  x.fillStyle='#2c3346';x.beginPath();x.moveTo(0,352);x.bezierCurveTo(250,300,470,336,660,312);x.bezierCurveTo(830,292,930,322,1024,306);x.lineTo(1024,512);x.lineTo(0,512);x.fill();
  // 마당 (해 뜨기 전이라 풀빛이 죽어 있다)
  x.fillStyle='#333b34';x.fillRect(0,400,1024,112);
  x.fillStyle='#3b4438';x.beginPath();x.moveTo(0,384);x.bezierCurveTo(260,368,520,392,760,376);x.bezierCurveTo(900,366,980,378,1024,372);x.lineTo(1024,404);x.lineTo(0,404);x.fill();
  // 감나무 실루엣
  x.fillStyle='#20242a';x.fillRect(630,180,14,230);x.beginPath();x.moveTo(637,260);x.lineTo(560,200);x.lineTo(566,196);x.lineTo(640,246);x.fill();
  for(let i=0;i<70;i++){x.fillStyle=R()<.6?'#5a4030':'#2b342c';x.beginPath();x.arc(rr(540,740),rr(110,260),rr(7,14),0,7);x.fill();}
  // 담장
  x.fillStyle='#484540';for(let i=0;i<14;i++)x.fillRect(i*76,405,70,40);
  // 지평선 안개
  x.fillStyle='rgba(150,150,168,.16)';x.beginPath();x.ellipse(512,392,620,34,0,0,7);x.fill();
  x.fillStyle='rgba(190,186,200,.1)';for(let i=0;i<4;i++){x.beginPath();x.ellipse(rr(60,960),rr(330,378),rr(70,130),rr(12,22),0,0,7);x.fill();}
  return toTex(c);}
// Separate seed keeps the room layout and cleaning mask unchanged.
let grainTile;
function dustGrain(x,w,h,glass){
  if(!grainTile){
    const [tile,ctx]=mkCanvas(256,256), pixels=ctx.createImageData(256,256);
    const noise=rng(721);
    for(let i=0;i<pixels.data.length;i+=4){
      const v=128+(noise()+noise()-1)*127;
      pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=v;
      pixels.data[i+3]=255;
    }
    ctx.putImageData(pixels,0,0);
    grainTile=tile;
  }
  x.save();
  x.globalCompositeOperation='source-atop';
  x.fillStyle=x.createPattern(grainTile,'repeat');
  for(const scale of [1,4,17]){
    x.setTransform(scale,0,0,scale,0,0);
    x.globalAlpha=(glass ? .09 : .21)/Math.sqrt(scale);
    x.fillRect(0,0,w/scale,h/scale);
  }
  x.restore();
}
export function mkDust(w,h,{circle=false,tone='128,114,94',alpha=.84,glass=false}={}){
  const[c,x]=mkCanvas(w,h);
  if(circle){x.save();x.beginPath();x.arc(w/2,h/2,w/2*.985,0,7);x.clip();}
  if(glass){
    // 유리·거울: 손때와 뿌연 얼룩. 속이 비쳐 보이는 얇은 막이라, 닦기 전엔 뿌옇고 닦으면 맑아진다
    x.fillStyle='rgba(176,172,160,.34)';x.fillRect(0,0,w,h);
    x.lineCap='round';
    for(let i=0;i<46;i++){x.strokeStyle=`rgba(${i%3?'210,205,190':'70,62,50'},${rr(.07,.2)})`;x.lineWidth=rr(2,Math.max(4,w*.06));const px=rr(0,w),py=rr(0,h),a=rr(-.5,.5)+(i%2?0:1.4);x.beginPath();x.moveTo(px,py);x.lineTo(px+Math.cos(a)*rr(w*.15,w*.6),py+Math.sin(a)*rr(h*.1,h*.5));x.stroke();}
    blobs(x,w,h,Math.round(w*h/1800),'60,52,40',.1,.32,6,26);
    for(let i=0;i<w*h/260;i++){x.fillStyle=`rgba(50,42,32,${rr(.18,.5)})`;x.fillRect(rr(0,w),rr(0,h),rr(1,2.4),rr(1,2.4));}
  }else{
    x.fillStyle=`rgba(${tone},${alpha})`;x.fillRect(0,0,w,h);
    blobs(x,w,h,Math.round(w*h/2500),'175,160,135',.1,.3,12,55);
    blobs(x,w,h,Math.round(w*h/5000),'55,46,34',.12,.4,10,40);
    // 군데군데 얇게 벗겨진 자리를 내서, 바닥·나무 결이 비치는 한 겹의 때로 보이게(네모난 막처럼 보이지 않게)
    if(Math.min(w,h)>=120){x.globalCompositeOperation='destination-out';const n=Math.round(w*h/9000)+3;
      for(let i=0;i<n;i++){const px=rr(0,w),py=rr(0,h),r=rr(Math.min(w,h)*.12,Math.min(w,h)*.34),g=x.createRadialGradient(px,py,0,px,py,r);g.addColorStop(0,'rgba(0,0,0,.62)');g.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=g;x.fillRect(px-r,py-r,r*2,r*2);}
      x.globalCompositeOperation='source-over';}
    for(let i=0;i<w*h/180;i++){x.fillStyle=`rgba(40,32,22,${rr(.1,.4)})`;x.fillRect(rr(0,w),rr(0,h),rr(1,2.6),rr(1,2.6));}
  }
  dustGrain(x,w,h,glass);
  if(circle)x.restore();
  return[c,x];}
export function mkWeb(flip){const[c,x]=mkCanvas(330,330);
  x.save();if(flip){x.translate(330,0);x.scale(-1,1);}
  x.fillStyle='rgba(205,198,185,.16)';x.beginPath();x.moveTo(0,0);x.lineTo(320,0);x.lineTo(0,320);x.fill();
  const spokes=7,L=330;
  x.strokeStyle='rgba(238,232,220,.78)';x.lineWidth=1.4;
  const pt=(k,r)=>{const a=k/(spokes-1)*Math.PI/2;return[Math.cos(a)*r,Math.sin(a)*r];};
  for(let k=0;k<spokes;k++){const[px,py]=pt(k,L);x.beginPath();x.moveTo(0,0);x.lineTo(px,py);x.stroke();}
  for(let ring=1;ring<=8;ring++){const r=ring*38;for(let k=0;k<spokes-1;k++){const a=pt(k,r),b=pt(k+1,r),m=pt(k+.5,r*.86);
    x.beginPath();x.moveTo(a[0],a[1]);x.quadraticCurveTo(m[0],m[1],b[0],b[1]);x.stroke();}}
  blobs(x,330,330,18,'150,140,125',.2,.5,6,18);
  x.restore();return[c,x];}

/* Flow로 만든 질감 + 소벨 노멀맵 */
export const loader=new THREE.TextureLoader();
export function fileTex(url,{rep=[1,1],srgb=true}={}){const t=loader.load(url);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rep[0],rep[1]);t.anisotropy=16;if(srgb)t.colorSpace=THREE.SRGBColorSpace;return t;}
export const TEX={};
// 알베도 밝기에서 거칠기 지도를 만든다: 밝은 곳(닳고 윤이 난 곳)은 매끈하게, 어두운 홈·때는 거칠게
function roughFrom(url,lo,hi){const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,512,512);
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=16;
  const im=new Image();im.onload=()=>{x.drawImage(im,0,0,512,512);const d=x.getImageData(0,0,512,512),a=d.data;
    for(let i=0;i<a.length;i+=4){const l=(a[i]*.3+a[i+1]*.55+a[i+2]*.15)/255,r=Math.min(1,Math.max(0,hi-(hi-lo)*Math.pow(l,.8)));const v=Math.round(r*255);a[i]=a[i+1]=a[i+2]=v;a[i+3]=255;}
    x.putImageData(d,0,0);t.needsUpdate=true;};im.src=assetUrl(url);return t;}
const ROUGH={floor:[.28,.82],wall:[.78,1],hanji:[.85,1],wood:[.36,.9],maru:[.18,.7],ceil:[.7,1],wsoot:[.7,1],wpaper:[.85,1],wplank:[.75,1],fearth:[.85,1],fstone:[.45,.9]};
for(const n of['floor','wall','hanji','wood','maru','ceil','wsoot','wpaper','wplank','fearth','fstone']){
  const d=['floor','wall','wood'].includes(n)?'./tex/ph':'./tex', a=n==='maru'?'./tex/ph':d; // ph: 실사 사진 질감을 섞어 만든 것 (tools/web-tex.py)
  TEX[n]={map:fileTex(`${a}/${n}_albedo.jpg`),normal:fileTex(`${d}/${n}_normal.jpg`,{srgb:false}),rough:n==='wall'||n==='wood'?fileTex(`${d}/${n}_rough.jpg`,{srgb:false}):roughFrom(`${d}/${n}_albedo.jpg`,...ROUGH[n])};}
TEX.beam={map:fileTex('./tex/ph/beam_albedo.jpg'),normal:fileTex('./tex/ph/beam_normal.jpg',{srgb:false}),rough:fileTex('./tex/ph/beam_rough.jpg',{srgb:false})};
TEX.linen={normal:fileTex('./tex/ph/linen_normal.jpg',{srgb:false,rep:[3,3]})};


export function newsTex(){const[c,x]=mkCanvas(512,360);x.fillStyle='#d9d0b4';x.fillRect(0,0,512,360);
  x.fillStyle='rgba(30,25,20,.88)';x.font='bold 38px Batang, "Noto Serif KR", serif';x.textAlign='center';x.fillText('고향신문',256,48);
  x.fillRect(30,58,452,2); x.fillRect(250,68,2,270);
  x.fillStyle='rgba(30,25,20,.9)';x.font='bold 21px Batang, "Noto Serif KR", serif';x.textAlign='left';x.fillText('새벽 마을에 봄이 오다',36,90);
  x.font='12px Batang, "Noto Serif KR", serif';const cols=['이른 새벽 마당에 감나무 그림자가 길게 누웠다.','마을 사람들은 아직 불이 꺼진 집을 지나며','오래된 이야기를 하나씩 꺼내 들었다.','창호지 너머로 푸른 하늘이 밝아 오고','아궁이에 불을 지피던 손길이 그리워진다.','봄비가 내린 뒤 골목마다 흙내음이 났다.'];
  for(let i=0;i<6;i++)x.fillText(cols[i],36,118+i*20);
  for(let i=0;i<8;i++)x.fillText(cols[(i+2)%6],268,76+i*20);
  x.fillStyle='rgba(40,34,26,.35)';for(let i=0;i<14;i++)x.fillRect(34,232+i*8,rr(120,200),2);
  blobs(x,512,360,12,'110,80,40',.1,.3,30,90);return toTex(c);}
export function bookSpinesTex(){
  const[c,x]=mkCanvas(640,1280);const seed=R;let s=77123;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
  x.fillStyle='#2a1a10';x.fillRect(0,0,640,1280);
  for(let i=0;i<260;i++){x.fillStyle=`rgba(${rnd()<.5?'10,6,3':'92,58,30'},${.04+rnd()*.1})`;x.fillRect(rnd()*640,rnd()*1280,2+rnd()*180,1+rnd()*2);}
  const titles=['심청전','춘향전','홍길동전','구운몽','토끼전','박씨전','장화홍련전','임진록','삼국유사','조선왕조실록','훈민정음','논어','맹자','대학','중용','시경','서경','주역','예기','소학','명심보감','동의보감','택리지','산림경제','규합총서','천자문','가계부','일기','편지첩','옛노래'];let ti=0;
  const cols=['#3b2a4a','#5a2a2a','#2a3d4a','#4a4326','#6a4a2a','#2c4a3a','#7a5a32','#4a3020','#5b4636','#28384a','#604030','#3e4a2f'];
  for(let row=0;row<4;row++){const baseY=38+row*310, shelfY=baseY+252;let bx=24;
    while(bx<610){const bw=26+rnd()*36, bh=150+rnd()*82, by=shelfY-bh, col=cols[Math.floor(rnd()*cols.length)];
      x.fillStyle=col;x.fillRect(bx,by,bw,bh);x.fillStyle='rgba(0,0,0,.28)';x.fillRect(bx,by,bw,5);x.fillRect(bx+bw-4,by,4,bh);
      x.fillStyle='rgba(235,205,150,.55)';x.fillRect(bx+3,by+8,bw-6,2);x.fillRect(bx+3,by+bh-14,bw-6,2);
      const t=titles[ti++%titles.length];x.fillStyle='rgba(244,230,195,.92)';x.font=`bold ${Math.min(20,bw-8)}px Batang, "Noto Serif KR", serif`;x.textAlign='center';
      const chars=[...t], step=Math.min(24,bh/chars.length-2); for(let k=0;k<chars.length;k++)x.fillText(chars[k],bx+bw/2,by+26+k*step);
      bx+=bw+3+(rnd()<.18?10:0);
    }
    x.fillStyle='#4a2e1a';x.fillRect(0,shelfY,640,16);x.fillStyle='rgba(0,0,0,.45)';x.fillRect(0,shelfY+16,640,6);
  }
  x.fillStyle='rgba(10,6,3,.45)';x.fillRect(0,0,640,14);x.fillRect(0,1266,640,14);
  return toTex(c);}
export function rugTex(){const[c,x]=mkCanvas(256,256);x.fillStyle='#6a4a3a';x.fillRect(0,0,256,256);
  for(let i=0;i<256;i+=32){x.fillStyle='rgba(180,140,90,.35)';x.fillRect(i,0,16,256);x.fillRect(0,i,256,16);}
  blobs(x,256,256,12,'30,20,10',.1,.3,20,60);return toTex(c);}
