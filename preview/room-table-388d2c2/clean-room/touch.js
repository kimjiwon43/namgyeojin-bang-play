// 이동·시점 버튼은 조이스틱처럼 동작한다: 누른 자리에서 손가락을 민 만큼 계속 걷고, 계속 돈다.
export function touchControls(lang, rotate) {
  const motion = {f:0,s:0,lx:0,ly:0};
  const REACH=44, axis=v=>{const m=Math.abs(v);return m<6?0:Math.sign(v)*Math.min(1,(m-6)/(REACH-6))};
  const labels = {ko:['이동','시점','회전'],en:['Move','Look','Rotate'],zh:['移动','视角','旋转']}[lang] || ['Move','Look','Rotate'];
  const panel = document.createElement('div');
  panel.id='touchPads';
  panel.hidden=true;
  document.body.append(panel);
  const resets=[];
  labels.forEach((label,i)=>{
    const pad=document.createElement('button');
    pad.textContent=label;
    panel.append(pad);
    const knob=document.createElement('i');
    if(i<2)pad.append(knob);
    let id=null,x,y;
    function reset(){
      id=null;
      knob.style.transform='';
      if(i===0) motion.f=motion.s=0;
      if(i===1) motion.lx=motion.ly=0;
    }
    resets.push(reset);
    pad.onpointerdown=e=>{
      if(id!==null)return;
      e.preventDefault();
      try{pad.setPointerCapture(e.pointerId)}catch{}
      id=e.pointerId;
      x=e.clientX; y=e.clientY;
      if(i===2)rotate();
    };
    pad.onpointermove=e=>{
      if(e.pointerId!==id)return;
      const dx=e.clientX-x,dy=e.clientY-y;
      const far=Math.hypot(dx,dy),k=far>REACH?REACH/far:1;
      if(i<2)knob.style.transform=`translate(${dx*k}px,${dy*k}px)`;
      if(i===0){
        const active=far>7;
        motion.f=active?-dy:0;
        motion.s=active?dx:0;
      }else if(i===1){
        motion.lx=axis(dx);
        motion.ly=axis(dy);
      }
    };
    pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{
      if(e.pointerId===id)reset();
    };
  });
  const clear=()=>resets.forEach(fn=>fn());
  addEventListener('blur',clear);
  document.addEventListener('visibilitychange',clear);
  motion.show=visible=>{
    if(panel.hidden===visible){panel.hidden=!visible;clear();}
  };
  return motion;
}
