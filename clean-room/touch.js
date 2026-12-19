export function touchControls(lang, turn, rotate) {
  const motion = {f:0,s:0};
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
    let id=null,x,y;
    function reset(){
      id=null;
      if(i===0) motion.f=motion.s=0;
    }
    resets.push(reset);
    pad.onpointerdown=e=>{
      if(id!==null)return;
      e.preventDefault();
      pad.setPointerCapture(e.pointerId);
      id=e.pointerId;
      x=e.clientX; y=e.clientY;
      if(i===2)rotate();
    };
    pad.onpointermove=e=>{
      if(e.pointerId!==id)return;
      const dx=e.clientX-x,dy=e.clientY-y;
      if(i===0){
        const active=Math.hypot(dx,dy)>7;
        motion.f=active?-dy:0;
        motion.s=active?dx:0;
      }else if(i===1){
        turn(dx*2,dy*2);
        x=e.clientX;y=e.clientY;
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
