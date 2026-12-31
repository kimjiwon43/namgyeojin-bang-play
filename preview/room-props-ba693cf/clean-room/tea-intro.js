import { teaSet } from './tea-set.js';
const captions = {
  ko: ['막차를 타고 오는 날에도, 상에는 늘 찻잔이 두 개였다.', '“할머니, 먼저 주무시라니까.”', '“너 혼자 마시면 심심하잖아.”', '할머니가 떠난 지 석 달. 오늘은 내가 두 잔을 꺼냈다.', '“할머니, 나 왔어.”'],
  en: ['Even when I took the last bus, two cups waited for me.', '“Grandma, you didn’t have to stay up.”', '“But who’d keep you company?”', 'Three months after she died, I set out two cups myself.', '“Grandma, I’m home.”'],
  zh: ['哪怕我坐末班车回家，桌上也总摆着两只茶杯。','“奶奶，不是让您先睡吗？”','“你一个人喝茶，多寂寞呀。”','奶奶走了三个月。今天，是我拿出了两只茶杯。','“奶奶，我回来啦。”'],
};
const cuts = [0, 5.4, 9.1, 13.1, 19.2, 24.5];
export function playStoryIntro({ scene, audio, setShot, onDone }) {
  const root = document.createElement('div');
  root.id = 'storyIntro';
  root.style.cssText = 'position:fixed;inset:0;z-index:99999;overflow:hidden;background:linear-gradient(#100b07aa,transparent 27%,transparent 65%,#100b07cc);color:#fff6e6';
  const style = document.createElement('style');
  style.textContent = 'body > :not(#c):not(#storyIntro){visibility:hidden!important}';
  const caption = document.createElement('div');
  const lines = captions[window.__lang?.LANG] || captions.ko;
  caption.style.cssText = 'position:absolute;inset:0;display:grid;align-content:end;text-align:center;padding:0 9vw 16vh;background:linear-gradient(transparent 35%,rgba(15,10,5,.87));font:clamp(17px,1.7vw,28px)/1.7 "Batang",serif;word-break:keep-all;text-wrap:balance;text-shadow:0 2px 6px #120d09';
  const skip = document.createElement('button');
  skip.type = 'button';
  skip.textContent = window.__lang?.tr('건너뛰기 (Esc)') || '건너뛰기 (Esc)';
  skip.style.cssText = 'position:absolute;bottom:3%;right:3%;min-height:44px;padding:0 18px;border:none;color:#eee3ce;background:transparent;letter-spacing:.06em;text-shadow:0 1px 5px #000;cursor:pointer';
  const pref=document.createElement('label');
  pref.style.cssText='position:absolute;bottom:3%;left:3%;display:flex;align-items:center;min-height:44px;gap:6px;padding:0 9px;font-size:14px;background:#170f0aaa;border-radius:10px;cursor:pointer';
  const box=document.createElement('input');
  box.type='checkbox'; box.style.cssText='width:18px;height:18px;accent-color:#e2b97e';
  try { box.checked=localStorage.getItem('nb_hideTeaIntro')==='1'; } catch {}
  box.onchange=()=>{try{localStorage.setItem('nb_hideTeaIntro',box.checked?'1':'0')}catch{}};
  pref.append(box,({en:'Don’t show again',zh:'下次不再显示'})[window.__lang?.LANG] || '다음부터 보지 않기');
  pref.onclick=e=>e.stopPropagation();
  skip.style.background='#170f0acc'; skip.style.borderRadius='10px';
  root.append(style, caption, pref, skip);
  document.body.append(root);
  const shade = document.createElement('div');
  shade.style.cssText = 'position:absolute;inset:0;background:#080605;pointer-events:none';
  root.prepend(shade);
  const set = teaSet(scene);
  const at = new URLSearchParams(location.search).get('introAt');
  let start, last = -1;
  const ramp = v => Math.min(1, Math.max(0, v));
  setShot(cam => {
    start ??= performance.now();
    const t = at === null ? (performance.now() - start)/1000 : Math.max(0,Number(at)||0);
    if (t >= cuts.at(-1)) { finish(false); return; }
    set.update(t);
    const i = cuts.findIndex(end => end > t) - 1;
    const elapsed = t - cuts[i], left = cuts[i+1] - t;
    const u = elapsed / (elapsed + left);
    const k = u*u*(3-2*u);
    if (last !== i) {
      last = i;
      caption.textContent = lines[i];
      set.memory(i < 3);
      if (i === 0) audio.pluck(196,.043,4.8);
      if (i === 1) audio.pluck(293.66,.034,3.6);
      if (i === 2) audio.pluck(246.94,.032,3.9);
      if (i === 4) audio.playSfx('key_turn',.26);
    }
    // Keep the lens still through the reply and the cut to the empty cup.
    const fadeIn = [1.1,.36,0,0,.65][i];
    const fadeOut = [.36,0,0,.62,0][i];
    shade.style.opacity = 1-Math.min(fadeIn ? ramp(elapsed/fadeIn) : 1, fadeOut ? ramp(left/fadeOut) : 1);
    caption.style.opacity = ramp((elapsed-(i===3?1.1:.32))/.55)*ramp((left-.25)/.55);
    const fov = i === 4 ? 54+18*k : 39;
    cam.fov = Math.max(fov,2*Math.atan(Math.tan(fov*Math.PI/360)*1.23/cam.aspect)*180/Math.PI);
    cam.updateProjectionMatrix();
    if (i === 0) {
      cam.position.set(.21-.26*k,100.51-.14*k,.68-.14*k);
      cam.lookAt(0,100,.04);
    } else if (i <= 2) {
      const v = ramp((t-cuts[1])/(cuts[3]-cuts[1]));
      const slide = v*v*(3-2*v);
      cam.position.set(.18-.07*slide,100.22,.31-.042*slide);
      cam.lookAt(.135,100.047,.035);
    } else if (i === 3) {
      const v = ramp((elapsed-.68)/4.9);
      const pull = v*v*(3-2*v);
      cam.position.set(.11-.155*pull,100.22+.37*pull,.268+.047*pull);
      cam.lookAt(.135-.155*pull,100.047-.047*pull,.035+.065*pull);
    } else {
      cam.position.set(-2.85-.15*k,1.46+.04*k,1.55-1.05*k);
      cam.lookAt(-3,1.5,-2.5);
    }
  });
  function finish(skipped=true) {
    if (!root.isConnected) return;
    set.dispose();
    window.removeEventListener('keydown', key, true);

    root.remove();
    onDone?.(skipped);
  }
  function key(e) {
    if (e.code==='Space' && e.target===box) return;
    if (!['Escape', 'Space'].includes(e.code)) return;
    e.preventDefault();
    e.stopPropagation();
    finish();
  }
  window.addEventListener('keydown', key, true);
  root.onclick = () => finish();



  return finish;
}
