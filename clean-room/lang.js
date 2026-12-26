// 언어 계층: 한국어가 원문이고, 영어는 화면에 나오는 글자만 사전(lang_en.js)으로 바꿔 끼운다.
// - DOM 글자(HUD·팁·모달·길잡이)는 MutationObserver 로, 캔버스 글자(현판·이름표·평면도)는 fillText 가로채기로.
// - 언어 선택: ?lang=en|ko|zh → localStorage nb_lang → 브라우저 언어(ko·zh 가 아니면 영어). 중국어는 간체, 없는 문장은 영어로 대체.
import { EN, PAT } from './lang_en.js';

const HANGUL = /[가-힣]/;
const q = new URLSearchParams(location.search).get('lang');
const supported = ['ko','en','zh'];
export function setLang(l) {
  try { localStorage.setItem('nb_lang',l); return true; } catch { return false; }
}
let saved;
if (supported.includes(q)) { saved=q; setLang(q); }
else { try { saved=localStorage.getItem('nb_lang'); } catch {} }

const nav = (navigator.language || 'ko').toLowerCase();
export const LANG = supported.includes(saved) ? saved : (nav.startsWith('ko') ? 'ko' : nav.startsWith('zh') ? 'zh' : 'en');
document.documentElement.lang = LANG === 'zh' ? 'zh-Hans' : LANG;

let D = EN, P = PAT;
if (LANG === 'zh') { const z = await import('./lang_zh.js'); D = { ...EN, ...z.ZH }; P = [...z.ZPAT, ...PAT]; }
const pats = P.map(([re, to]) => [new RegExp(re), to]);
const keys = Object.keys(D).filter((k) => k.length >= 2).sort((a, b) => b.length - a.length);
const cache = new Map();

function exact(s) { return D[s] ?? D[s.trim()]; }

export function tr(s) {
  if (LANG === 'ko' || typeof s !== 'string' || !HANGUL.test(s)) return s;
  if (cache.has(s)) return cache.get(s);
  let out = exact(s);
  if (out == null) {
    for (const [re, to] of pats) {
      const m = s.match(re);
      if (m) { out = to.replace(/\$(\d)/g, (_, i) => tr(m[i] ?? '')); break; }
    }
  }
  if (out == null) { // 모르는 문장: 아는 조각만 바꾸고 나머지는 그대로 (빠진 번역을 눈으로 찾기 쉽게)
    out = s;
    for (const k of keys) if (out.includes(k)) out = out.split(k).join(D[k]);
  }
  if (cache.size < 4000) cache.set(s, out);
  return out;
}

if (LANG !== 'ko') {
  // 캔버스 글자
  const proto = CanvasRenderingContext2D.prototype;
  for (const fn of ['fillText', 'strokeText']) {
    const orig = proto[fn];
    proto[fn] = function (text, ...rest) { return orig.call(this, tr(String(text)), ...rest); };
  }
  // DOM 글자
  const fixNode = (n) => {
    if (n.nodeType === 3) {
      const v = n.nodeValue;
      if (HANGUL.test(v)) { const t = tr(v); if (t !== v) n.nodeValue = t; }
    } else if (n.nodeType === 1) {
      for (const a of ['title', 'placeholder', 'aria-label', 'data-tip']) {
        const v = n.getAttribute && n.getAttribute(a);
        if (v && HANGUL.test(v)) { const t=tr(v); if (t!==v) n.setAttribute(a,t); }
      }
      for (let c = n.firstChild; c; c = c.nextSibling) fixNode(c);
    }
  };
  const start = () => {
    document.title = tr(document.title);
    fixNode(document.body);
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'characterData') fixNode(m.target);
        else if (m.type === 'attributes') fixNode(m.target);
        else for (const n of m.addedNodes) fixNode(n);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label', 'data-tip'] });
  };
  if (document.body) start(); else addEventListener('DOMContentLoaded', start);
}
window.__lang = { LANG, tr };
