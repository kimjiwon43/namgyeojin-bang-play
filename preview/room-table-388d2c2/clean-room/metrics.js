// 모든 게임이 쓰는 익명 플레이 지표. 쓰는 법과 표준 기록은 studio/metrics/README.md.
// 웹은 구글 애널리틱스(gtag), 안드로이드 앱은 파이어베이스 SDK(native)로 보낸다.
// 측정 ID(key)가 비어 있으면 아무것도 불러오지도 보내지도 않는다. 일반 <script>와 번들러(import './metrics.js') 양쪽에서 동작한다.
globalThis.createMetrics=config=>{
 'use strict';
 const {game,key='',version='',native,test=false}=config;
 if(!/^[a-z0-9-]+$/.test(game||''))throw Error('metrics: game id');
 if(key&&!/^G-[A-Z0-9]+$/.test(key))throw Error('metrics: key is the G-... measurement id');
 const box=game+'.metrics',lang=config.lang||(()=>document.documentElement.lang||navigator.language),muted=config.muted||(()=>false);
 const host=location.hostname,local=/^(localhost|127\.|\[::1\]|$)/.test(host);
 const edition=config.edition||(native?'android':/itch\.(io|zone)$/.test(host)?'itch':'web');
 const ready=(!!key||!!native)&&(!local||!!native||test)&&!/[?&]qa\b/.test(location.search);
 // 유럽 시간대와 추적 거부 브라우저는 이용자가 켤 때만 보낸다.
 const shy=()=>{try{return navigator.globalPrivacyControl===true||navigator.doNotTrack==='1'||/^(Europe\/|Atlantic\/(Reyk|Can|Mad|Azo|Far))/.test(Intl.DateTimeFormat().resolvedOptions().timeZone)}catch{return true}};
 let data={},seen=Date.now(),run=null,loaded=false;
 if(ready){try{data=JSON.parse(localStorage.getItem(box))||{}}catch{}delete data.queue}
 const keep=()=>{try{localStorage.setItem(box,JSON.stringify(data))}catch{}};
 const on=()=>ready&&(data.on??!shy());
 function gtag(){globalThis.dataLayer.push(arguments)}
 // itch.io처럼 다른 사이트 안에서 열리면 구글 스크립트가 쿠키를 저장하지 못해 아무것도 보내지 않는다.
 // 그 사이트 안에서만 쓰이는 분할 쿠키로 저장하게 한다. 게임 자신의 창에만 영향을 준다.
 function framed(){
   try{if(top===self||top.document)return}catch{}
   if(location.protocol!=='https:')return;
   const own=Object.getOwnPropertyDescriptor(Document.prototype,'cookie');
   Object.defineProperty(document,'cookie',{configurable:true,get:()=>own.get.call(document),
     set:v=>own.set.call(document,String(v).replace(/;\s*(samesite=[^;]*|secure|partitioned|domain=[^;]*)/gi,'')+'; SameSite=None; Secure; Partitioned')})
 }
 function load(){
   if(loaded)return;loaded=true;
   framed();globalThis.dataLayer??=[];
   gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'granted'});
   gtag('js',new Date());
   // 주소의 뒷부분(?…)은 보내지 않는다.
   gtag('config',key,{client_id:data.id,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.origin+location.pathname,page_referrer:'',cookie_flags:location.protocol==='https:'?'SameSite=None;Secure':''});
   const s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+key;document.head.append(s)
 }
 // 단계 번호는 이름표라서 글자로, 예/아니요도 글자로 보낸다. 글자는 100자까지만 받는다.
 const label=/^(level|trail|ledge|board|day)$/;
 const clean=props=>Object.fromEntries(Object.entries(props).filter(([,v])=>v!=null).map(([k,v])=>[k,typeof v==='boolean'?(v?'yes':'no'):typeof v==='number'&&!label.test(k)?v:String(v).slice(0,100)]));
 function log(event,props={}){
   try{
     if(!on()||muted())return;
     const now=Date.now();data.id??=Math.floor(Math.random()*2147483647)+'.'+Math.floor(now/1000);data.first??=now;keep();
     const all=clean({...props,game,edition,version,lang:lang(),day:Math.floor((now-data.first)/864e5)});
     if(native)native.log(event,JSON.stringify(all));else{load();gtag('event',event,{...all,send_to:key})}
   }catch{} // 지표 때문에 게임이 멈추면 안 된다
 }
 // gtag는 이 값이 참이면 보내지 않는다. 앱에는 native.allow로 알린다.
 const allow=yes=>{if(native)try{native.allow(yes)}catch{}else globalThis['ga-disable-'+key]=!yes};
 function choose(yes){
   data.on=yes;if(!yes){delete data.id;delete data.first;
     for(const c of document.cookie.split(/; */))if(c.startsWith('_ga'))for(const d of ['',...host.split('.').map((_,i,h)=>'; domain='+h.slice(i).join('.'))])document.cookie=c.split('=')[0]+'=; max-age=0; path=/'+d}
   keep();allow(yes);if(yes){if(loaded){data.id=Math.floor(Math.random()*2147483647)+'.'+Math.floor(Date.now()/1000);keep();gtag('config',key,{client_id:data.id,update:true,send_page_view:false})}log('app_open',{again:true})}
 }
 // 한 판: start(단계) → end('win' | 'lose' | 'quit', {why, score}). 시간은 스스로 잰다.
 function start(level,props={}){run={level,at:Date.now()};log('run_start',{level,...props})}
 function end(result,props={}){if(!run)return;const r=run;run=null;log('run_end',{level:r.level,result,secs:Math.round((Date.now()-r.at)/1000),...props})}
 const fresh=!data.first;
 if(ready){
   allow(on());
   document.addEventListener('visibilitychange',()=>{
     if(!document.hidden){seen=Date.now();return}
     log('play_time',{secs:Math.round((Date.now()-seen)/1000)})
   });
   // 창을 그냥 닫아도 하던 판의 끝을 남긴다. 되살아날 수 있는 화면(persisted)은 계속하는 것으로 본다.
   addEventListener('pagehide',e=>{if(!e.persisted)end('quit',{why:'close'})});
   if(config.open!==false)log('app_open',{fresh})
 }
 return {log,start,end,choose,fresh,get ready(){return ready},get on(){return on()}};
};
