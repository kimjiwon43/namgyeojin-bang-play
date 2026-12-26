// 시작 인트로: 한지 위에 먹선으로 집 평면도가 그려지고, 선이 종이접기처럼 솟아올라 집이 되며, 그 안으로 들어가 플레이가 시작된다.
// (평면도 → 입체 → 한 번에 들어가기. 클릭하면 건너뛴다.) 방 목록은 world.js 의 W.rooms 를 그대로 쓰므로 집 구조가 바뀌어도 따라간다.
const COURT = { name: '마당', x0: -6, x1: 7, z0: 2.5, z1: 7.5 };
const ease = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

export function playPlanIntro(rooms, { onEnter, onDone } = {}) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;inset:0;z-index:60;background:#e9dfc8;transition:opacity 1.1s ease;cursor:pointer';
  const cv = document.createElement('canvas'); cv.style.cssText = 'width:100%;height:100%;display:block'; el.appendChild(cv);
  const skip = document.createElement('div'); skip.textContent = '건너뛰기';
  skip.style.cssText = 'position:absolute;right:20px;bottom:20px;padding:15px 24px;border:1.5px solid #6b5b43;border-radius:999px;background:rgba(255,250,236,.85);font:700 15px/1 var(--font-ui);color:#3b2e1c';
  el.appendChild(skip); document.body.appendChild(el);
  const ctx = cv.getContext('2d');
  const rects = [...rooms.map(r => ({ name: r.name.split(' ')[0], x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 })), COURT];
  const minX = Math.min(...rects.map(r => r.x0)), maxX = Math.max(...rects.map(r => r.x1));
  const minZ = Math.min(...rects.map(r => r.z0)), maxZ = Math.max(...rects.map(r => r.z1));
  const midX = (minX + maxX) / 2, midZ = (minZ + maxZ) / 2;
  // 종이 결(한 번만 그려 둔다)
  const paper = document.createElement('canvas'); let pw = 0, ph = 0;
  const T_DRAW = 1300, T_RISE = 1200, T_DIVE = 1100, TOTAL = T_DRAW + T_RISE + T_DIVE;
  let t0 = performance.now(), raf = 0, entered = false, finished = false;

  function fit() {
    const dpr = Math.min(2, devicePixelRatio || 1); pw = cv.width = innerWidth * dpr; ph = cv.height = innerHeight * dpr;
    paper.width = pw; paper.height = ph; const p = paper.getContext('2d');
    p.fillStyle = '#e9dfc8'; p.fillRect(0, 0, pw, ph);
    for (let i = 0; i < 2600; i++) { p.strokeStyle = `rgba(120,100,70,${Math.random() * .07})`; p.lineWidth = Math.random() * 1.2 + .3; const x = Math.random() * pw, y = Math.random() * ph, a = Math.random() * 6.28, l = 6 + Math.random() * 26; p.beginPath(); p.moveTo(x, y); p.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); p.stroke(); }
    const g = p.createRadialGradient(pw / 2, ph / 2, ph * .3, pw / 2, ph / 2, ph * .85); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(90,70,40,.32)'); p.fillStyle = g; p.fillRect(0, 0, pw, ph);
  }
  fit(); addEventListener('resize', fit);

  // k=0 평면(위에서 본 그림) → k=1 등각 입체
  function proj(x, z, y, k, s) {
    const dx = x - midX, dz = z - midZ;
    const fx = dx * s, fy = dz * s, ix = (dx - dz) * .866 * s * .8, iy = (dx + dz) * .5 * s * .8;
    return [pw / 2 + fx + (ix - fx) * k, ph * .52 + fy + (iy - fy) * k - y * s * .75 * k];
  }
  function poly(pts, fill, stroke, lw, a = 1) {
    ctx.globalAlpha = a; ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); } ctx.globalAlpha = 1;
  }

  function frame(now) {
    const el0 = now - t0; if (finished) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, pw, ph); ctx.drawImage(paper, 0, 0);
    const dpr = pw / innerWidth, s = Math.min(pw / (maxX - minX + 3), ph / (maxZ - minZ + 3)) * (.95 + 0 * dpr);
    const draw = clamp(el0 / T_DRAW), rise = ease(clamp((el0 - T_DRAW) / T_RISE)), dive = ease(clamp((el0 - T_DRAW - T_RISE) / T_DIVE));
    const k = rise, H = 2.4 * rise;
    ctx.save();
    // 들어가기: 화면 한가운데로 확대하며 종이가 걷힌다
    const zoom = 1 + dive * 1.8; ctx.translate(pw / 2, ph / 2); ctx.scale(zoom, zoom); ctx.translate(-pw / 2, -ph / 2);
    const order = rects.map((r, i) => ({ r, d: (r.x0 + r.x1) / 2 + (r.z0 + r.z1) / 2, i })).sort((a, b) => a.d - b.d);
    // 바닥 먹 번짐 + 바닥선 그리기(앞쪽 방부터 순서대로 선이 이어진다)
    order.forEach(({ r, i }) => {
      const prog = clamp(draw * (rects.length + 1) - i * .75);
      const c = [proj(r.x0, r.z0, 0, k, s), proj(r.x1, r.z0, 0, k, s), proj(r.x1, r.z1, 0, k, s), proj(r.x0, r.z1, 0, k, s)];
      const isCourt = r === COURT;
      poly(c, isCourt ? 'rgba(160,140,100,.22)' : 'rgba(70,52,34,.10)', null, 0, clamp(prog * 2));
      ctx.strokeStyle = '#2a2016'; ctx.lineWidth = 2.2 * dpr * .8; ctx.lineCap = 'round'; ctx.globalAlpha = .92;
      const per = c.map((p, j) => [p, c[(j + 1) % 4]]); const total = per.length * prog;
      per.forEach(([a, b], j) => { const f = clamp(total - j); if (f <= 0) return; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f); ctx.stroke(); });
      ctx.globalAlpha = 1;
    });
    // 선이 솟아 벽이 된다
    if (rise > 0) order.forEach(({ r }) => {
      const wall = r === COURT ? H * .35 : H;
      const f = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
      for (let j = 0; j < 4; j++) {
        const a = f[j], b = f[(j + 1) % 4], pa = proj(a[0], a[1], 0, k, s), pb = proj(b[0], b[1], 0, k, s), qa = proj(a[0], a[1], wall, k, s), qb = proj(b[0], b[1], wall, k, s);
        const front = j >= 2; // 보는 쪽 벽은 낮게(속이 보이도록)
        const h2 = front ? .42 : 1; const ya = [pa[0], pa[1] + (qa[1] - pa[1]) * h2], yb = [pb[0], pb[1] + (qb[1] - pb[1]) * h2];
        poly([pa, pb, [yb[0], yb[1]], [ya[0], ya[1]]], front ? 'rgba(244,236,214,.75)' : 'rgba(224,210,176,.82)', '#2a2016', 1.6 * dpr * .8, clamp(rise * 1.6));
      }
    });
    // 방 이름: 붓글씨처럼 번지며 나타남
    ctx.font = `600 ${Math.round(17 * dpr)}px "Inter","Pretendard","Noto Sans KR","Noto Sans SC","Noto Sans TC",sans-serif`; ctx.textAlign = 'center'; ctx.fillStyle = '#2a2016';
    rects.forEach((r, i) => { const a = clamp(draw * 1.4 - .35 - i * .03) * (1 - dive); if (a <= 0) return; const p = proj((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, 0, k, s); ctx.globalAlpha = a * .85; ctx.fillText(r.name, p[0], p[1] + 6 * dpr - (k * 22 * dpr)); }); ctx.globalAlpha = 1;
    ctx.restore();
    // 제목
    const ta = clamp((el0 - 150) / 500) * (1 - clamp((el0 - T_DRAW - T_RISE) / 900));
    if (ta > 0) { ctx.globalAlpha = ta; ctx.fillStyle = '#2a2016'; ctx.textAlign = 'center'; ctx.font = `700 ${Math.round(46 * dpr)}px "Inter","Pretendard","Noto Sans KR","Noto Sans SC","Noto Sans TC",sans-serif`; ctx.fillText('남겨진 방', pw / 2, ph * .13); ctx.font = `${Math.round(13 * dpr)}px "Inter","Pretendard","Noto Sans KR","Noto Sans SC","Noto Sans TC",sans-serif`; ctx.fillStyle = '#6b5b43'; ctx.fillText('한국 옛집 기억 정리', pw / 2, ph * .13 + 26 * dpr); ctx.globalAlpha = 1; }
    // 끝 무렵: 게임이 뒤에서 켜지고 종이가 걷힌다
    if (dive > .25 && !entered) { entered = true; onEnter && onEnter(); }
    el.style.opacity = String(1 - clamp((dive - .35) / .65));
    if (el0 >= TOTAL) return finish();
    raf = requestAnimationFrame(frame);
  }
  function finish() {
    if (finished) return; finished = true; cancelAnimationFrame(raf); removeEventListener('resize', fit);
    if (!entered) { entered = true; onEnter && onEnter(); }
    removeEventListener('keydown', key, true); el.style.pointerEvents = 'none';
    el.style.opacity = '0'; setTimeout(() => el.remove(), 1200); onDone && onDone();
  }
  el.addEventListener('click', e => { e.stopPropagation(); finish(); });
  const key = e => { if (['Escape', 'Space', 'Enter'].includes(e.code) && !e.repeat) { e.preventDefault(); e.stopPropagation(); finish(); } };
  addEventListener('keydown', key, true);
  raf = requestAnimationFrame(frame);
  return finish;
}
