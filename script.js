/* 동네책방 매거진 · 종이 넘김 + 편집 모드
   외부 라이브러리 없음. 편집 모드: 주소 끝에 ?edit 또는 #edit */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let editMode = /[?&]edit\b/.test(location.search) || location.hash === '#edit';

  const mag = $('#mag'), book = $('#book');
  const prevBtn = $('#prevBtn'), nextBtn = $('#nextBtn'), pageNo = $('#pageNo');
  let pages = [], cur = 0, busy = false, deskOn = false, hinted = false;
  /* 양면 펼침: 넓은 가로 화면에서는 왼쪽·오른쪽 두 장이 한 번에 보임
     펼침 k = 왼쪽 2k-1, 오른쪽 2k (표지는 오른쪽에 혼자) */
  const spreadMQ = matchMedia('(min-width: 760px) and (min-aspect-ratio: 1/1)');
  let spread = false, sp = 0;
  const spreadOf = i => (i + 1) >> 1;
  const lastSpread = () => pages.length >> 1;
  const vis = k => ({ L: pages[2 * k - 1] || null, R: pages[2 * k] || null });
  const repOf = k => (pages[2 * k] ? 2 * k : 2 * k - 1);

  /* ---------- 종이 효과용 층: 아래 장 그림자, 접힌 뒷면 ---------- */
  const shade = document.createElement('div'); shade.id = 'shade';
  const flapWrap = document.createElement('div'); flapWrap.id = 'flapWrap';
  flapWrap.innerHTML = '<div id="flap"><div class="ghost"></div><div class="flap-fx"></div></div>';
  book.append(shade, flapWrap);
  const flap = $('#flap'), ghost = $('.ghost', flap), flapFx = $('.flap-fx', flap);

  /* ---------- 기하 계산 ----------
     모서리 C를 손가락 위치 P로 옮기면, 접히는 선은 C와 P의 수직이등분선.
     선의 C 쪽(d ≥ 0)이 접혀서 선을 기준으로 뒤집힌 자리에 뒷면으로 보인다. */
  let W = 0, H = 0;
  const measure = () => { const r = book.getBoundingClientRect(); W = r.width; H = r.height; };
  const dot = (a, b) => a.x * b.x + a.y * b.y;

  function clipHalf(poly, M, v, keepPos) {
    const out = [], f = p => ((p.x - M.x) * v.x + (p.y - M.y) * v.y) * (keepPos ? 1 : -1);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
    }
    return out;
  }
  const poly = pts => pts.length < 3 ? 'polygon(0 0,0 0,0 0)' : `polygon(${pts.map(p => `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px`).join(',')})`;

  // 종이는 늘어나지 않으니, 모서리는 제본선에서 W 이상 멀어질 수 없다
  function constrain(P, cy) {
    const S = { x: 0, y: cy };
    let dx = P.x - S.x, dy = P.y - S.y, d = Math.hypot(dx, dy);
    if (d > W) { P = { x: S.x + dx / d * W, y: S.y + dy / d * W }; }
    if (cy === H && P.y > H) P.y = H;
    if (cy === 0 && P.y < 0) P.y = 0;
    return P;
  }

  // 선형 그라데이션을 방향 v, 접는 선 기준 px 위치로 만들기
  function grad(v, M, stops) {
    const L = Math.abs(W * v.x) + Math.abs(H * v.y);
    const pf = (M.x - W / 2) * v.x + (M.y - H / 2) * v.y + L / 2;
    const ang = Math.atan2(v.x, -v.y);
    return `linear-gradient(${ang.toFixed(4)}rad, ${stops.map(([c, o]) => `${c} ${(pf + o).toFixed(1)}px`).join(', ')})`;
  }

  let turn = null; // { fold, under, cy, dir, P }

  function draw(P) {
    const { fold, cy, C, o, ou } = turn;
    P = constrain(P, cy); turn.P = P;
    let vx = C.x - P.x, vy = C.y - P.y;
    const len = Math.hypot(vx, vy);
    if (len < 0.5) { if (fold) fold.style.clipPath = ''; flapWrap.style.display = 'none'; shade.style.display = 'none'; return; }
    const v = { x: vx / len, y: vy / len }, M = { x: (C.x + P.x) / 2, y: (C.y + P.y) / 2 };
    const rect = [{ x: o, y: 0 }, { x: o + W, y: 0 }, { x: o + W, y: H }, { x: o, y: H }];
    const loc = pts => pts.map(p => ({ x: p.x - o, y: p.y }));
    // 1) 앞면: 접는 선의 제본 쪽만 남김
    if (fold) fold.style.clipPath = poly(loc(clipHalf(rect, M, v, false)));
    // 2) 접힌 뒷면: 접히는 부분을 잘라서 접는 선에 대해 대칭 이동
    flap.style.clipPath = poly(loc(clipHalf(rect, M, v, true)));
    const a = 1 - 2 * v.x * v.x, b = -2 * v.x * v.y, d = 1 - 2 * v.y * v.y;
    const tx = M.x - (a * M.x + b * M.y), ty = M.y - (b * M.x + d * M.y);
    flapWrap.style.transform = `matrix(${a},${b},${b},${d},${a * o + tx - o},${b * o + ty})`;
    flapWrap.style.display = 'block';
    const wf = len / 2, prog = Math.min(1, Math.max(0, Math.abs(P.x - C.x) / (2 * W)));
    // 뒷면: 접힌 곳 가까이는 둥글게 휘어 빛을 받고, 끝으로 갈수록 살짝 어두움
    flapFx.style.background = grad(v, { x: M.x - o, y: M.y }, [
      ['rgba(0,0,0,.16)', 0], ['rgba(255,255,255,.55)', wf * .07], ['rgba(255,255,255,.12)', wf * .32],
      ['rgba(0,0,0,0)', wf * .6], ['rgba(0,0,0,.10)', wf]
    ]);
    // 3) 드러나는 아래 장: 접힌 종이가 드리운 그림자
    const s = Math.min(W * .22, 18 + wf * .45);
    shade.style.background = grad(v, { x: M.x - ou, y: M.y }, [
      ['rgba(0,0,0,0)', -1], ['rgba(20,12,4,.42)', 0], ['rgba(20,12,4,.12)', s * .45], ['rgba(20,12,4,0)', s]
    ]) + `, linear-gradient(rgba(20,12,4,${(.18 * (1 - prog)).toFixed(3)}), rgba(20,12,4,${(.18 * (1 - prog)).toFixed(3)}))`;
    shade.style.display = turn.under ? 'block' : 'none';
  }

  function cleanClone(el) {
    const g = el.cloneNode(true);
    g.removeAttribute('id'); $$('[id]', g).forEach(x => x.removeAttribute('id'));
    g.classList.remove('top', 'under', 'left', 'right'); g.style.cssText = 'visibility:visible;clip-path:none;left:0;right:0';
    g.setAttribute('aria-hidden', 'true'); g.inert = true;
    return g;
  }
  function beginTurn(dir, target, cy) {
    measure();
    let fold, under, back = null, C, o = 0, ou = 0, stay = null;
    if (!spread) {
      fold = dir > 0 ? pages[cur] : pages[target];
      under = dir > 0 ? pages[target] : pages[cur];
      C = { x: W, y: cy };
    } else {
      const a = vis(sp), b = vis(target);
      if (dir > 0) { fold = a.R; back = b.L; under = b.R; stay = a.L; C = { x: W, y: cy }; }
      else { fold = a.L; back = b.R; under = b.L; stay = a.R; C = { x: -W, y: cy }; o = ou = -W; }
    }
    pages.forEach(p => p.classList.remove('top', 'under'));
    if (fold) fold.classList.add('top');
    if (stay) stay.classList.add('top');
    if (under) under.classList.add('under', 'seen');
    if (spread) {
      // 양면: 넘어가는 종이의 뒷면 = 다음 펼침의 반대쪽 장 (좌우 반전해 두면 대칭 이동 뒤 바로 보임)
      ghost.classList.add('solid');
      ghost.replaceChildren(...(back ? [cleanClone(back)] : []));
    } else {
      // 한 장: 뒷면에 앞면 글씨가 거꾸로 비쳐 보이게 (대칭 이동이 알아서 뒤집어 줌)
      ghost.classList.remove('solid');
      const g = cleanClone(fold);
      ghost.replaceChildren(g);
      const gp = $('.pg', g), fp = $('.pg', fold);
      if (gp && fp) gp.scrollTop = fp.scrollTop;
    }
    flapWrap.style.left = o + 'px'; shade.style.left = ou + 'px';
    const startX = dir > 0 ? W : -W;
    turn = { fold, under, cy, dir, target, C, o, ou, startX, endX: -startX, P: { x: startX, y: cy } };
    draw(turn.P);
  }

  function endTurn(done) {
    const t = turn; turn = null;
    if (t.fold) t.fold.style.clipPath = '';
    flapWrap.style.display = 'none'; shade.style.display = 'none'; ghost.replaceChildren();
    flapWrap.style.left = ''; shade.style.left = '';
    if (done) { if (spread) { sp = t.target; cur = repOf(sp); } else cur = t.target; }
    show();
  }

  const easeInOut = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  function animateTo(endX, ms, done) {
    const P0 = { ...turn.P }, cy = turn.cy, lift = (cy === H ? -1 : 1) * H * .16;
    const dist = Math.abs(endX - P0.x) / (2 * W);
    const start = performance.now();
    busy = true;
    (function frame(now) {
      if (!turn) { busy = false; return; }
      const t = Math.min(1, (now - start) / ms), e = easeInOut(t);
      const x = P0.x + (endX - P0.x) * e;
      const y = P0.y + (cy - P0.y) * e + lift * Math.sin(Math.PI * e) * dist;
      draw({ x, y });
      if (t < 1) requestAnimationFrame(frame);
      else { busy = false; endTurn(done); }
    })(start);
  }

  /* ---------- 페이지 상태 ---------- */
  function show() {
    const on = new Set();
    if (spread) { const v = vis(sp); if (v.L) on.add(v.L); if (v.R) on.add(v.R); book.classList.toggle('has-left', !!v.L); book.classList.toggle('has-right', !!v.R); }
    else on.add(pages[cur]);
    pages.forEach((p, i) => {
      const o = on.has(p);
      p.classList.toggle('top', o); p.classList.remove('under');
      p.classList.toggle('left', spread && i % 2 === 1);
      p.classList.toggle('right', spread && i % 2 === 0);
      p.toggleAttribute('inert', !o);
      if (o) { p.removeAttribute('aria-hidden'); p.classList.add('seen'); } else p.setAttribute('aria-hidden', 'true');
    });
    const first = spread ? sp === 0 : cur === 0, last = spread ? sp >= lastSpread() : cur === pages.length - 1;
    prevBtn.disabled = first; nextBtn.disabled = last && (editMode || !$('#deskScene'));
    pageNo.textContent = `${cur + 1} / ${pages.length}`;
    // 마지막 장에 처음 오면 책이 살짝 밀렸다 돌아와, 한 번 더 넘길 수 있다는 걸 알려 줌
    if (last && !hinted && !deskOn && !reduce && !editMode && $('#deskScene')) {
      hinted = true;
      setTimeout(() => { if (!deskOn && !busy && !turn && !ptr) mag.animate([{ transform: 'none' }, { transform: 'translateX(-26px) rotate(-1.2deg)' }, { transform: 'none' }], { duration: 1000, easing: 'ease-in-out', composite: 'add' }); }, 1400);
    }
    if (!editMode && pages[cur] && pages[cur].id) history.replaceState(null, '', '#' + pages[cur].id);
  }

  // 한 장(또는 한 펼침) 앞뒤로
  function step(dir) {
    if (deskOn) { if (dir < 0) closeDesk(false); return; }
    if (dir > 0 && !editMode && (spread ? sp >= lastSpread() : cur >= pages.length - 1)) { openDesk(); return; }
    if (spread) goSpread(sp + dir); else go(cur + dir);
  }
  function goSpread(k) {
    k = Math.max(0, Math.min(lastSpread(), k));
    if (busy || turn || k === sp) return;
    if (reduce) { sp = k; cur = repOf(k); show(); return; }
    const dir = k > sp ? 1 : -1;
    measure();
    beginTurn(dir, k, H);
    animateTo(turn.endX, 760, true);
  }
  function go(target) {
    if (deskOn) { closeDesk(target === 0); return; }
    target = Math.max(0, Math.min(pages.length - 1, target));
    if (spread) return goSpread(spreadOf(target));
    if (busy || turn || target === cur) return;
    if (reduce) { cur = target; show(); return; }
    const dir = target > cur ? 1 : -1;
    measure();
    beginTurn(dir, target, H);
    animateTo(dir > 0 ? -W : W, 760, true);
  }
  function setMode() {
    const want = spreadMQ.matches && !editMode;
    if (want === spread || turn || busy) { if (want !== spread) setTimeout(setMode, 300); return; }
    spread = want;
    document.documentElement.classList.toggle('spread', spread);
    if (spread) { sp = spreadOf(cur); cur = repOf(sp); }
    show();
    if (typeof fitPages === 'function') setTimeout(fitPages, 0);
  }
  spreadMQ.addEventListener('change', setMode);

  /* ---------- 손가락·마우스로 넘기기 ---------- */
  let ptr = null, swiped = false;
  book.addEventListener('pointerdown', e => {
    if (busy || turn || (editMode) || e.button > 0) return;
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;
    measure();
    const r = book.getBoundingClientRect();
    ptr = { id: e.pointerId, x0: e.clientX, y0: e.clientY, ly: e.clientY - r.top, t: performance.now(), on: false, vx: 0, lx: e.clientX, lt: performance.now() };
  });
  book.addEventListener('pointermove', e => {
    if (!ptr || e.pointerId !== ptr.id) return;
    const dx = e.clientX - ptr.x0, dy = e.clientY - ptr.y0;
    const now = performance.now();
    ptr.vx = (e.clientX - ptr.lx) / Math.max(1, now - ptr.lt); ptr.lx = e.clientX; ptr.lt = now;
    if (!ptr.on) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) { if (Math.abs(dy) > 14) ptr = null; return; }
      const dir = dx < 0 ? 1 : -1, target = (spread ? sp : cur) + dir;
      if (target > (spread ? lastSpread() : pages.length - 1) && !editMode) { ptr = null; swiped = true; openDesk(); return; } // 마지막 장에서 한 번 더 넘기면 책상으로
      if (target < 0 || target > (spread ? lastSpread() : pages.length - 1)) { ptr = null; return; }
      ptr.on = true; ptr.dir = dir; swiped = true;
      try { book.setPointerCapture(e.pointerId); } catch (_) {}
      if (reduce) return;
      beginTurn(dir, target, ptr.ly < H / 2 ? 0 : H);
    }
    if (reduce || !turn) return;
    const k = 1.6, base = ptr.dir > 0 ? W : -W;
    const x = base + dx * k;
    const prog = Math.min(1, Math.max(0, (W - x) / (2 * W)));
    const lift = (turn.cy === H ? -1 : 1) * H * .12 * Math.sin(Math.PI * prog);
    draw({ x, y: turn.cy + dy * .9 + lift });
    e.preventDefault();
  });
  function release(e) {
    if (!ptr || e.pointerId !== ptr.id) return;
    const p = ptr; ptr = null;
    if (!p.on) return;
    const dx = e.clientX - p.x0, flick = Math.abs(p.vx) > .45;
    if (reduce) { if (Math.abs(dx) > 40 || flick) { if (spread) { sp += p.dir; cur = repOf(sp); } else cur += p.dir; show(); } return; }
    if (!turn) return;
    const x = turn.P.x;
    const done = p.dir > 0 ? (x < W * .25 || (flick && p.vx < 0)) : (x > -W * .25 || (flick && p.vx > 0));
    const endX = (p.dir > 0) === done ? -W : W;
    animateTo(endX, 240 + 320 * Math.abs(endX - x) / (2 * W), done);
  }
  book.addEventListener('pointerup', release);
  book.addEventListener('pointercancel', e => { if (ptr && ptr.on && turn) release(e); ptr = null; });
  // 넘기다 손을 뗀 자리의 버튼이 눌리지 않게
  book.addEventListener('click', e => { if (swiped) { e.preventDefault(); e.stopPropagation(); } swiped = false; }, true);
  book.addEventListener('pointerdown', () => { swiped = false; }, true);
  book.addEventListener('dragstart', e => e.preventDefault());

  /* ---------- 버튼·키보드·목차 ---------- */
  prevBtn.addEventListener('click', () => step(-1));
  nextBtn.addEventListener('click', () => step(1));
  /* ---------- 책상: 마지막 장 다음에 책을 덮고 시점을 옮김 ---------- */
  const scene = $('#deskScene'), flyer = $('#flyer'), deskMag = $('#deskMag');
  const EASE = 'cubic-bezier(.45,.05,.2,1)';
  // 책이 놓인 자리에서 책상 위 덮인 책 자리까지의 변환 (45도로 내려다보면 세로가 0.707배)
  function flyMetrics() {
    const rs = $$('.page.top', book).map(p => p.getBoundingClientRect()), r = rs[rs.length - 1];
    flyer.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    const m = deskMag.getBoundingClientRect(), u = parseFloat(getComputedStyle($('.desk-in', scene)).getPropertyValue('--px')) || m.width / 2.3;
    const unit = m.width / +deskMag.dataset.w;
    const cx = m.left + m.width / 2 - deskMag.dataset.ox * unit, cy = m.top + m.height / 2 - deskMag.dataset.oy * unit - .092 * unit;
    return `translate(${cx - r.left - r.width / 2}px, ${cy - r.top - r.height / 2}px) scale(1, .7071) rotate(-6deg) scale(${2 * unit / r.width})`;
  }
  const REST = 'translate(0px, 0px) scale(1, 1) rotate(0deg) scale(1)';
  function paintBack() { const f = $('.fly-back', flyer); f.replaceChildren(cleanClone($$('.page.top', book).pop())); }
  async function openDesk() {
    if (!scene || deskOn || busy || turn || editMode) return;
    busy = true; deskOn = true; openIndex(false);
    scene.hidden = false; const inner = $('.desk-in', scene);
    if (!reduce) {
      const end = flyMetrics(); paintBack(); flyer.hidden = false; mag.classList.add('away'); deskMag.style.opacity = 0;
      const turnEl = $('.fly-turn', flyer);
      scene.animate([{ opacity: 0 }, { opacity: 0, offset: .36 }, { opacity: 1, offset: .75 }, { opacity: 1 }], { duration: 1900 });
      inner.animate([{ transform: 'scale(1.5)' }, { transform: 'scale(1.5)', offset: .34, easing: EASE }, { transform: 'scale(1)' }], { duration: 1900 });
      // 1) 덮인 책을 뒤집어 앞표지가 보이게  2) 책상 위 자리로 내려놓기
      turnEl.animate([{ transform: 'perspective(1800px) rotateY(-180deg)' }, { transform: 'perspective(1800px) rotateY(-90deg) scale(1.06)', offset: .5 }, { transform: 'perspective(1800px) rotateY(0deg)' }], { duration: 850, easing: 'ease-in-out', fill: 'both' });
      const a = flyer.animate([{ transform: REST }, { transform: end }], { duration: 1150, delay: 750, easing: EASE, fill: 'both' });
      await a.finished.catch(() => {});
      deskMag.style.opacity = ''; await deskMag.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 }).finished.catch(() => {});
      await flyer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'both' }).finished.catch(() => {});
      flyer.hidden = true; flyer.getAnimations({ subtree: true }).forEach(x => x.cancel());
    } else mag.classList.add('away');
    busy = false; history.replaceState(null, '', '#desk');
  }
  // toCover: 덮인 책을 눌러 처음부터 / 아니면 마지막 장으로 돌아가기
  async function closeDesk(toCover) {
    if (!deskOn || busy) return;
    busy = true; $$('.dk', scene).forEach(d => d.classList.remove('lift'));
    if (toCover) { cur = 0; sp = 0; } else { cur = pages.length - 1; if (spread) { sp = lastSpread(); cur = repOf(sp); } }
    show();
    if (!reduce) {
      mag.style.transition = 'none';
      const end = flyMetrics(); if (!toCover) paintBack();
      flyer.hidden = false; deskMag.style.opacity = 0;
      const turnEl = $('.fly-turn', flyer);
      turnEl.animate(toCover ? [{ transform: 'none' }, { transform: 'none' }] : [{ transform: 'perspective(1800px) rotateY(0deg)' }, { transform: 'perspective(1800px) rotateY(-180deg)' }], { duration: 700, delay: toCover ? 0 : 500, easing: 'ease-in-out', fill: 'both' });
      scene.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 750, fill: 'forwards' });
      $('.desk-in', scene).animate([{ transform: 'scale(1)' }, { transform: 'scale(1.4)' }], { duration: 900, easing: EASE });
      const a = flyer.animate([{ transform: end }, { transform: REST }], { duration: toCover ? 950 : 1200, easing: EASE, fill: 'both' });
      await a.finished.catch(() => {});
      mag.classList.remove('away'); flyer.hidden = true; scene.hidden = true; deskMag.style.opacity = ''; mag.style.transition = '';
      [flyer, scene].forEach(el => el.getAnimations({ subtree: true }).forEach(x => x.cancel()));
    } else { mag.classList.remove('away'); scene.hidden = true; }
    deskOn = false; busy = false; show();
  }
  if (scene) {
    let sx = null, moved = false;
    scene.addEventListener('pointerdown', e => { sx = e.clientX; moved = false; });
    scene.addEventListener('pointerup', e => { if (sx !== null && e.clientX - sx > 60) { moved = true; closeDesk(false); } sx = null; });
    scene.addEventListener('dragstart', e => e.preventDefault());
    scene.addEventListener('click', e => {
      const d = e.target.closest('.dk');
      if (moved || busy) { e.preventDefault(); return; }
      // 손가락으로는 첫 번에 떠오르며 이름이 보이고, 한 번 더 누르면 이동
      if (e.pointerType === 'touch' && !(d && d.classList.contains('lift'))) {
        e.preventDefault(); $$('.dk', scene).forEach(x => x.classList.toggle('lift', x === d)); return;
      }
      if (d === deskMag) closeDesk(true);
    });
  }

  /* ---------- 가름끈 목차 ---------- */
  const ribbon = $('#ribbon'), indexCard = $('#indexCard');
  function openIndex(open) {
    if (!ribbon || !indexCard) return;
    indexCard.hidden = !open; ribbon.setAttribute('aria-expanded', String(open));
    if (open) {
      const id = pages[cur] && pages[cur].id;
      // 지금 보고 있는 장이 속한 목차 항목 표시
      let mark = null;
      $$('[data-to]', indexCard).forEach(b => { const i = pages.findIndex(p => p.id === b.dataset.to); if (i >= 0 && i <= cur) mark = b; b.classList.remove('here'); });
      if (mark) mark.classList.add('here');
      markTo(mark, true);
    } else markTo(null);
  }
  /* 목차: 커서·손가락이 지나가는 항목이 살짝 튀어나오고 형광펜이 따라감 */
  const toc = $('#toc'), icMark = document.createElement('span');
  icMark.className = 'ic-mark'; icMark.setAttribute('aria-hidden', 'true');
  if (indexCard) indexCard.append(icMark);
  function markTo(b, instant) {
    $$('#toc button.lift').forEach(x => { if (x !== b) x.classList.remove('lift'); });
    if (!b) { icMark.style.opacity = '0'; return; }
    const n = $('.toc-name', b) || b;
    icMark.style.transition = instant ? 'none' : '';
    icMark.style.left = b.offsetLeft + n.offsetLeft + 'px';
    icMark.style.top = b.offsetTop + n.offsetTop + n.offsetHeight * .52 + 'px';
    icMark.style.width = n.offsetWidth + 'px';
    icMark.style.height = n.offsetHeight * .4 + 'px';
    icMark.style.opacity = '1';
    if (instant) { void icMark.offsetWidth; icMark.style.transition = ''; }
  }
  const tocAt = e => { const el = document.elementFromPoint(e.clientX, e.clientY); return el && el.closest('#toc button'); };
  const hoverToc = b => { if (!b) return; b.classList.add('lift'); markTo(b); };
  const restToc = () => { $$('#toc button.lift').forEach(x => x.classList.remove('lift')); markTo($('#toc button.here')); };
  let tocDown = null, tocTouch = false;
  if (toc) {
    toc.addEventListener('pointerdown', e => {
      tocDown = tocAt(e);
      if (e.pointerType !== 'mouse') { try { e.target.releasePointerCapture(e.pointerId); } catch (_) {} hoverToc(tocDown); }
    });
    toc.addEventListener('pointermove', e => hoverToc(tocAt(e)));
    toc.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') restToc(); });
    toc.addEventListener('pointerup', e => {
      if (e.pointerType === 'mouse') return;
      const b = tocAt(e); tocDown = null;
      tocTouch = true; setTimeout(() => { tocTouch = false; }, 450);
      if (!b) return restToc();
      const i = pages.findIndex(p => p.id === b.dataset.to);
      openIndex(false); if (i >= 0) go(i);
    });
    toc.addEventListener('pointercancel', () => { tocDown = null; restToc(); });
    toc.addEventListener('click', e => { if (tocTouch) { e.preventDefault(); e.stopPropagation(); tocTouch = false; } }, true);
    toc.addEventListener('focusin', e => hoverToc(e.target.closest('button')));
  }
  if (ribbon) ribbon.addEventListener('click', () => openIndex(indexCard.hidden));
  document.addEventListener('pointerdown', e => { if (indexCard && !indexCard.hidden && !e.target.closest('#indexCard, #ribbon')) openIndex(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && deskOn) closeDesk(false); if (e.key === 'Escape' && indexCard && !indexCard.hidden) openIndex(false); });
  if (ribbon && !reduce && !editMode) setTimeout(() => ribbon.classList.add('nudge'), 3200);

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-to]');
    if (b && b.dataset.to === 'desk') { openIndex(false); openDesk(); return; }
    if (b) { const i = pages.findIndex(p => p.id === b.dataset.to); openIndex(false); if (i >= 0) { e.preventDefault(); go(i); } return; }
    const cb = e.target.closest('.cn-btn');
    if (cb) { stepCards(cb.closest('.cn'), +cb.dataset.cn); return; }
    const term = e.target.closest('.term');
    if (term) {
      const open = term.getAttribute('aria-expanded') !== 'true';
      // 한 번에 하나만 펼쳐서 페이지 밖으로 넘치지 않게
      $$('.term', term.parentElement).forEach(t => t.setAttribute('aria-expanded', 'false'));
      term.setAttribute('aria-expanded', String(open));
    }
  });
  document.addEventListener('keydown', e => {
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (editMode && $('.ed-sel')) return;
    if (['ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); step(1); }
    if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); step(-1); }
    if (e.key === 'Home') go(0);
    if (e.key === 'End') go(pages.length - 1);
  });

  /* ---------- 카드뉴스: 쌓인 카드를 위로 밀어 넘기기 ---------- */
  function layoutCards(cn, drag = 0) {
    const cards = $$('.cn-card', cn), n = cards.length;
    let i = Math.max(0, Math.min(n - 1, +cn.dataset.i || 0)); cn.dataset.i = i;
    cards.forEach((c, k) => {
      const d = k - i, rot = [0, 2.5, -2, 1.5][Math.min(3, Math.abs(d))] * (k % 2 ? -1 : 1);
      let tf, op = 1;
      if (d < 0) { tf = `translateY(-125%) rotate(-9deg)`; op = 0; if (d === -1 && drag > 0) { tf = `translateY(calc(-125% + ${drag * 1.25}px)) rotate(${-9 + Math.min(9, drag / 20)}deg)`; op = Math.min(1, drag / 120); } }
      else if (d === 0) tf = `translateY(${Math.min(0, drag)}px) rotate(${Math.min(0, drag) / 40}deg)`;
      else if (d < 4) tf = `translate(${d * 5}px, ${d * 7}px) rotate(${rot}deg)`;
      else { tf = `translate(15px, 21px)`; op = 0; }
      c.style.transform = tf; c.style.opacity = op; c.style.zIndex = (d === -1 && drag > 0) ? 3 * n : n - Math.abs(d) + (d < 0 ? 0 : n);
      c.style.transition = drag ? 'none' : '';
      c.setAttribute('aria-hidden', d === 0 ? 'false' : 'true');
    });
    const cnt = $('.cn-count', cn); if (cnt) cnt.textContent = `${i + 1} / ${n}`;
    const [up, down] = $$('.cn-btn', cn); if (up) up.disabled = i === 0; if (down) down.disabled = i === n - 1;
  }
  function stepCards(cn, d) { cn.dataset.i = (+cn.dataset.i || 0) + d; layoutCards(cn); }
  let cdrag = null;
  book.addEventListener('pointerdown', e => {
    const st = e.target.closest('.cn-stack'); if (!st || editMode || e.button > 0) return;
    cdrag = { id: e.pointerId, cn: st.closest('.cn'), x0: e.clientX, y0: e.clientY, on: false, t: performance.now() };
  });
  book.addEventListener('pointermove', e => {
    if (!cdrag || e.pointerId !== cdrag.id) return;
    const dx = e.clientX - cdrag.x0, dy = e.clientY - cdrag.y0;
    if (!cdrag.on) {
      if (Math.abs(dy) < 8) return;
      if (Math.abs(dx) > Math.abs(dy)) { cdrag = null; return; }
      cdrag.on = true;
    }
    const i = +cdrag.cn.dataset.i || 0, n = $$('.cn-card', cdrag.cn).length;
    let d = dy; if ((i === n - 1 && d < 0) || (i === 0 && d > 0)) d /= 4;
    layoutCards(cdrag.cn, reduce ? 0 : d);
  });
  function cardsUp(e) {
    if (!cdrag || e.pointerId !== cdrag.id) return;
    const c = cdrag; cdrag = null; if (!c.on) return;
    const dy = e.clientY - c.y0, v = dy / Math.max(1, performance.now() - c.t);
    const i = +c.cn.dataset.i || 0, n = $$('.cn-card', c.cn).length;
    if ((dy < -50 || v < -.5) && i < n - 1) stepCards(c.cn, 1);
    else if ((dy > 50 || v > .5) && i > 0) stepCards(c.cn, -1);
    else layoutCards(c.cn);
  }
  book.addEventListener('pointerup', cardsUp);
  book.addEventListener('pointercancel', cardsUp);
  book.addEventListener('wheel', e => {
    const cn = e.target.closest('.cn'); if (!cn || Math.abs(e.deltaY) < 4) return;
    e.preventDefault();
    const now = performance.now(); if (now - (cn._w || 0) < 450) return; cn._w = now;
    stepCards(cn, e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  book.addEventListener('keydown', e => {
    const cn = e.target.closest?.('.cn'); if (!cn) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); stepCards(cn, 1); }
    if (e.key === 'ArrowUp') { e.preventDefault(); stepCards(cn, -1); }
  });

  /* ---------- 방명록 ----------
     data-endpoint 가 비어 있으면 이 기기(브라우저)에만 저장,
     구글 Apps Script 웹 앱 주소를 넣으면 모두가 같은 방명록을 봄 */
  const LOCAL_KEY = 'dongne-guestbook';
  const gbLocal = () => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); } catch (_) { return []; } };
  function gbRender(list, rows) {
    list.replaceChildren();
    if (!rows.length) { const li = document.createElement('li'); li.className = 'gb-empty'; li.textContent = '첫 글을 남겨 주세요.'; list.append(li); return; }
    rows.forEach(r => {
      const li = document.createElement('li'), b = document.createElement('b');
      b.textContent = (r.name || '익명') + ':'; li.append(b, document.createTextNode(r.msg || ''));
      list.append(li);
    });
  }
  async function gbLoad() {
    const gb = $('#gb'), list = $('#gbList'), note = $('#gbNote'); if (!gb || !list) return;
    const url = (gb.dataset.endpoint || '').trim();
    if (!url) { gbRender(list, gbLocal()); note.textContent = '아직 공유 방명록이 연결되지 않아 이 기기에만 저장돼요.'; return; }
    note.textContent = '불러오는 중…';
    try {
      const r = await fetch(url, { cache: 'no-store' }); const rows = await r.json();
      gbRender(list, Array.isArray(rows) ? rows : []); note.textContent = '';
    } catch (_) { note.textContent = '방명록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.'; }
  }
  document.addEventListener('submit', async e => {
    const f = e.target.closest('#gbForm'); if (!f) return;
    e.preventDefault(); if (editMode) return;
    const name = f.name.value.trim().slice(0, 20) || '익명', msg = f.msg.value.trim().slice(0, 200);
    if (!msg) return;
    const gb = $('#gb'), note = $('#gbNote'), btn = $('button', f), url = (gb.dataset.endpoint || '').trim();
    btn.disabled = true;
    if (!url) {
      const rows = gbLocal(); rows.unshift({ name, msg });
      try { localStorage.setItem(LOCAL_KEY, JSON.stringify(rows.slice(0, 100))); } catch (_) {}
      gbRender($('#gbList'), rows); f.msg.value = ''; btn.disabled = false; return;
    }
    note.textContent = '남기는 중…';
    try {
      await fetch(url, { method: 'POST', body: JSON.stringify({ name, msg }) });
      f.msg.value = ''; await gbLoad(); note.textContent = '남겼어요. 고마워요!';
    } catch (_) { note.textContent = '남기지 못했어요. 잠시 뒤 다시 해 주세요.'; }
    btn.disabled = false;
  });

  /* ---------- 체험: 낙타 · 사자 · 어린아이 테스트 ---------- */
  document.addEventListener('click', e => {
    const q = e.target.closest('#quiz'); if (!q || editMode) return;
    const steps = $$('.qz-step', q), res = $('.qz-res', q);
    const opt = e.target.closest('.qz-opt'), ans = e.target.closest('.qz-ans'), again = e.target.closest('.qz-again');
    if (opt) {
      const st = opt.closest('.qz-step'), i = steps.indexOf(st);
      q._a = (q._a || []).slice(0, i); q._a[i] = opt.dataset.v;
      st.classList.remove('on');
      if (steps[i + 1]) steps[i + 1].classList.add('on');
      else {
        const n = { camel: 0, lion: 0, child: 0 }; q._a.forEach(v => n[v]++);
        const top = Math.max(n.camel, n.lion, n.child);
        // 동점이면 마지막 질문(요즘의 나)에 고른 쪽
        const pick = n[q._a[q._a.length - 1]] === top ? q._a[q._a.length - 1] : Object.keys(n).find(k => n[k] === top);
        $$('.qz-r', q).forEach(r => r.classList.toggle('on', r.dataset.r === pick));
        res.classList.add('on');
      }
    }
    if (ans) {
      $$('.qz-say', q).forEach(s => s.classList.toggle('on', s.dataset.say === ans.dataset.a));
      $$('.qz-ans', q).forEach(b => b.classList.toggle('picked', b === ans));
    }
    if (again) {
      q._a = []; res.classList.remove('on');
      $$('.qz-r, .qz-say', q).forEach(x => x.classList.remove('on'));
      $$('.qz-ans', q).forEach(b => b.classList.remove('picked'));
      steps.forEach((s, i) => s.classList.toggle('on', i === 0));
    }
  });

  /* ---------- 쪽번호·목차 번호 채우기 ---------- */
  /* ---------- 한 장에 다 들어가게 맞추기 ---------- */
  function fitPages() {
    pages.forEach(p => {
      if (p.classList.contains('cover')) return;
      const pg = $('.pg', p); if (!pg) return;
      p.classList.add('fitting');
      let f = 1; pg.style.setProperty('--fit', '1');
      while (pg.scrollHeight > pg.clientHeight + 1 && f > 0.58) { f -= 0.02; pg.style.setProperty('--fit', f.toFixed(2)); }
      pg.scrollTop = 0;
      p.classList.remove('fitting');
    });
  }
  let fitTimer = null;
  addEventListener('resize', () => { clearTimeout(fitTimer); fitTimer = setTimeout(fitPages, 150); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitPages());
  addEventListener('load', () => fitPages());

  function refresh() {
    pages = [...book.children].filter(e => e.classList.contains('page'));
    if (cur >= pages.length) cur = pages.length - 1;
    if (spread) { sp = Math.min(sp, lastSpread()); cur = repOf(sp); }
    pages.forEach((p, i) => { const f = $('.folio', p); if (f) f.textContent = String(i + 1); });
    $$('#toc [data-to]').forEach(b => {
      const i = pages.findIndex(p => p.id === b.dataset.to), n = $('.toc-pg', b);
      if (n) n.textContent = i >= 0 ? String(i + 1) : '';
    });
    if (!shade.isConnected) book.append(shade, flapWrap);
    $$('.cn', book).forEach(cn => layoutCards(cn));
    fitPages();
    show();
  }
  pages = [...book.children].filter(e => e.classList.contains('page'));
  const startAt = location.hash ? pages.findIndex(p => '#' + p.id === location.hash) : -1;
  cur = startAt > 0 ? startAt : 0;
  spread = spreadMQ.matches && !editMode;
  document.documentElement.classList.toggle('spread', spread);
  if (spread) { sp = spreadOf(cur); cur = repOf(sp); }
  refresh();
  gbLoad();
  window.__book = { get pages() { return pages; }, refresh, go, get cur() { return cur; } };

  // 처음 열면 표지 모서리를 살짝 들어 "넘길 수 있다"는 걸 보여 줌
  if (!reduce && !editMode && cur === 0 && pages.length > 1) {
    setTimeout(() => {
      if (busy || turn || ptr) return;
      measure();
      beginTurn(1, spread ? sp + 1 : cur + 1, H);
      busy = true;
      const t0 = performance.now();
      (function frame(now) {
        if (!turn) { busy = false; return; }
        const t = Math.min(1, (now - t0) / 1300), s = Math.sin(Math.PI * t);
        draw({ x: W - W * .34 * s, y: H - H * .07 * s });
        if (t < 1) requestAnimationFrame(frame); else { busy = false; endTurn(false); }
      })(t0);
    }, 900);
  }

  /* =====================================================================
     편집 모드 (?edit 또는 #edit 일 때만 켜짐)
     클릭: 선택 · 두 번 클릭: 글자 고치기 · 선택한 것 끌기: 위치 이동
     오른쪽 패널: 글자/상자/배치/구조/이미지 · 아무것도 선택 안 하면 페이지 전체 설정
     바뀐 모양은 <style id="custom-style"> 한 곳에 모여 저장됩니다.
     ===================================================================== */
  function startEditor() {
    const root = document.documentElement, bookEl = $('#book'), B = window.__book;
    root.classList.add('editing');
    const PAL = { '글자': 'var(--ink)', '보조 글자': 'var(--muted)', '남색 (표지)': 'var(--navy)', '황토 (포인트)': 'var(--accent)', '형광펜': 'var(--marker)', '종이색': 'var(--paper)', '흰색': '#ffffff' };
    const FONTS = { '그대로': '', '고딕': 'var(--sans)', '명조': 'var(--serif)', '타자체': 'ui-monospace,monospace' };
    const DEF_VARS = { '--paper': '#faf7f0', '--ink': '#1e1b18', '--muted': '#6e665c', '--navy': '#13324b', '--accent': '#b8742a', '--marker': '#ffe48a', '--wood1': '#c6c4c0', '--wood2': '#a3a09b' };

    // 저장된 편집값 불러오기 (이전에 저장한 파일을 다시 편집할 때)
    let styleTag = $('#custom-style');
    if (!styleTag) { styleTag = document.createElement('style'); styleTag.id = 'custom-style'; document.head.appendChild(styleTag); }
    let state = { vars: {}, texture: true, base: 0, els: {} };
    try { const s = JSON.parse(styleTag.dataset.state || 'null'); if (s) state = s; } catch (_) {}
    let nextId = Math.max(0, ...$$('[data-e]').map(el => +el.dataset.e)) + 1;

    let sel = null, editingText = null, dirty = false;
    const undo = [], redo = [];

    /* ---------- 화면 구성: 아래 도구 막대 + 오른쪽 패널 ---------- */
    const bar = document.createElement('div');
    bar.id = 'editbar'; bar.className = 'ed-ui';
    bar.innerHTML = `<strong>편집 모드</strong>
      <button class="btn ed-quiet" data-act="undo" title="Ctrl+Z">↶ 실행 취소</button>
      <button class="btn ed-quiet" data-act="redo" title="Ctrl+Shift+Z">↷ 다시</button>
      <span class="ed-status" id="edStatus" role="status">클릭해서 선택, 두 번 클릭해서 글자 고치기</span>
      <button class="btn" data-act="save">HTML 저장</button>
      <button class="btn" data-act="copy">코드 복사</button>
      <button class="btn ed-quiet" data-act="exit">편집 끝내기</button>`;
    const panel = document.createElement('aside');
    panel.id = 'inspector'; panel.className = 'ed-ui';
    panel.setAttribute('aria-label', '속성 패널');
    document.body.append(bar, panel);
    const status = msg => { $('#edStatus').textContent = msg; };

    /* ---------- 스타일 만들기 ---------- */
    const px = v => (v === '' || v == null) ? null : v + 'px';
    function cssFor(p) {
      const base = [], wide = [];
      if (p.fontSize) base.push(`font-size:min(${p.fontSize}px, ${Math.max(6, p.fontSize / 4.2).toFixed(1)}vw)`);
      if (p.fontWeight) base.push(`font-weight:${p.fontWeight}`);
      if (p.fontFamily) base.push(`font-family:${p.fontFamily}`);
      if (p.color) base.push(`color:${p.color}`, `-webkit-text-fill-color:${p.color}`);
      if (p.textAlign) base.push(`text-align:${p.textAlign}`);
      if (p.lineHeight) base.push(`line-height:${p.lineHeight}`);
      if (p.bg) base.push(`background:${p.bg}`);
      if (p.border) base.push(`border:${p.border}`);
      if (p.radius != null) base.push(`border-radius:${px(p.radius)}`);
      if (p.padding != null) base.push(`padding:${px(p.padding)}`);
      if (p.mt != null) base.push(`margin-top:${px(p.mt)}`);
      if (p.mb != null) base.push(`margin-bottom:${px(p.mb)}`);
      if (p.maxW) base.push(`max-width:${px(p.maxW)}`);
      if (p.hidden) base.push('display:none');
      if (p.x || p.y) wide.push(`translate:${p.x || 0}px ${p.y || 0}px`);
      if (p.cols) wide.push(`grid-template-columns:repeat(${p.cols},minmax(0,1fr))`);
      if (p.gap != null) wide.push(`gap:${px(p.gap)}`);
      return { base: base.map(d => d + ' !important').join(';'), wide: wide.map(d => d + ' !important').join(';') };
    }
    function render() {
      let out = ':root{' + Object.entries(state.vars).map(([k, v]) => `${k}:${v}`).join(';') + (state.texture ? '' : ';--noise:none') + '}\n';
      if (state.base) out += `.page{font-size:${state.base}px}\n`;
      let wide = '';
      for (const [id, p] of Object.entries(state.els)) {
        const c = cssFor(p);
        if (c.base) out += `[data-e="${id}"]{${c.base}}\n`;
        if (c.wide) wide += `[data-e="${id}"]{${c.wide}}\n`;
      }
      if (wide) out += `@media (min-width:1024px){\n${wide}}\n`;
      styleTag.textContent = out;
      styleTag.dataset.state = JSON.stringify(state);
    }
    function idOf(el) { if (!el.dataset.e) el.dataset.e = nextId++; return el.dataset.e; }
    function props(el) { const id = idOf(el); return state.els[id] || (state.els[id] = {}); }
    function setProp(el, key, val) {
      const p = props(el);
      if (val === '' || val == null || val === false) delete p[key]; else p[key] = val;
      render(); changed();
    }

    /* ---------- 실행 취소 ---------- */
    const bookHTML = () => { const c = bookEl.cloneNode(true); c.querySelectorAll('#shade, #flapWrap').forEach(x => x.remove()); c.querySelectorAll('.ed-sel, .ed-hover').forEach(x => x.classList.remove('ed-sel', 'ed-hover')); return c.innerHTML; };
    const regions = () => ({ book: bookHTML(), state: JSON.stringify(state), nextId });
    let last = regions();
    let snapTimer = null;
    function changed() {
      dirty = true;
      clearTimeout(snapTimer);
      snapTimer = setTimeout(commit, 400);
    }
    function commit() {
      const now = regions();
      if (JSON.stringify(now) === JSON.stringify(last)) return;
      undo.push(last); if (undo.length > 60) undo.shift();
      redo.length = 0; last = now;
    }
    function restore(r) {
      select(null);
      bookEl.innerHTML = r.book; B.refresh();
      state = JSON.parse(r.state); nextId = r.nextId; render(); last = r; dirty = true;
    }
    function doUndo() { commit(); if (!undo.length) return status('되돌릴 것이 없어요.'); redo.push(last); restore(undo.pop()); status('되돌렸어요.'); }
    function doRedo() { if (!redo.length) return status('다시 할 것이 없어요.'); undo.push(last); restore(redo.pop()); status('다시 적용했어요.'); }

    /* ---------- 선택 ---------- */
    const isUI = el => el.closest('.ed-ui');
    const selectable = el => el && el.nodeType === 1 && !isUI(el) && !el.closest('[data-nav]') && !el.matches('#book, #shade, #flapWrap') && !el.closest('#flapWrap') && !!el.closest('#book .page.top');
    function select(el) {
      if (editingText) stopText();
      $$('.ed-sel').forEach(x => x.classList.remove('ed-sel'));
      sel = el && selectable(el) ? el : null;
      if (sel) sel.classList.add('ed-sel');
      drawPanel();
    }
    function label(el) {
      const map = { ARTICLE: '페이지', H1: '제목', H2: '제목', H3: '소제목', P: '글', LI: '항목', IMG: '이미지', FIGURE: '그림', FIGCAPTION: '그림 설명', SECTION: '섹션', BUTTON: '카드/버튼', A: '링크', DL: '정보 표', BLOCKQUOTE: '인용구', SPAN: '글자 조각', STRONG: '굵은 글', OL: '목록', UL: '목록', NAV: '목차', HR: '구분선' };
      if (el.classList.contains('page')) return '페이지';
      if (el.classList.contains('pg')) return '페이지 안';
      if (el.classList.contains('term')) return '용어 칸';
      if (el.classList.contains('cn-card')) return '카드뉴스 카드';
      if (el.classList.contains('notice')) return '경고장';
      if (el.classList.contains('photo')) return '사진';
      if (el.classList.contains('print')) return '카드뉴스 사진';
      if (el.classList.contains('polaroid')) return '사진';
      if (el.classList.contains('rubber')) return '도장';
      if (el.classList.contains('masthead')) return '제호';
      if (el.classList.contains('img-slot')) return '이미지 칸';
      if (el.classList.contains('stamp')) return '도장';
      return map[el.tagName] || '상자';
    }

    document.addEventListener('mouseover', e => {
      $$('.ed-hover').forEach(x => x.classList.remove('ed-hover'));
      const t = e.target;
      if (selectable(t) && t !== sel) t.classList.add('ed-hover');
    });
    // 사이트의 원래 클릭 동작(링크, 카드 뒤집기 등)은 막고 선택만
    document.addEventListener('click', e => {
      if (isUI(e.target) || e.target.closest('[data-nav]')) return;
      if (editingText && editingText.contains(e.target)) return;
      e.preventDefault(); e.stopPropagation();
      if (moved) { moved = false; return; }
      select(selectable(e.target) ? e.target : null);
    }, true);
    document.addEventListener('dblclick', e => {
      if (isUI(e.target) || !selectable(e.target)) return;
      e.preventDefault(); e.stopPropagation();
      startText(e.target);
    }, true);

    /* ---------- 글자 고치기 ---------- */
    function startText(el) {
      if (el.tagName === 'IMG' || el.classList.contains('img-slot')) return;
      select(el);
      editingText = el;
      el.contentEditable = 'plaintext-only';
      if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
      el.focus();
      status('글자를 고치는 중 · 끝나면 Esc 또는 바깥 클릭');
    }
    function stopText() {
      const el = editingText; if (!el) return;
      editingText = null;
      el.removeAttribute('contenteditable');
      if (el.classList.contains('ph-text') && !/^\s*\[.*\]\s*$/.test(el.textContent)) el.classList.remove('ph-text');
      changed(); status('고쳤어요.');
    }
    document.addEventListener('focusout', e => { if (editingText && e.target === editingText) stopText(); });
    document.addEventListener('keydown', e => { if (editingText && e.key === 'Enter' && !e.shiftKey && editingText.tagName !== 'P') { e.preventDefault(); editingText.blur(); } }, true);

    /* ---------- 끌어서 위치 옮기기 (넓은 화면 전용) ---------- */
    let drag = null, moved = false;
    document.addEventListener('pointerdown', e => {
      if (!sel || editingText || isUI(e.target) || !sel.contains(e.target) || e.button !== 0) return;
      const p = props(sel);
      drag = { x: e.clientX, y: e.clientY, ox: p.x || 0, oy: p.y || 0 };
    }, true);
    document.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = Math.round(e.clientX - drag.x), dy = Math.round(e.clientY - drag.y);
      if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      moved = true;
      const p = props(sel); p.x = drag.ox + dx; p.y = drag.oy + dy; render();
      if (innerWidth < 1024) status('위치 이동은 1024px 이상 넓은 화면에서만 보여요.');
    });
    document.addEventListener('pointerup', () => { if (drag && moved) { changed(); drawPanel(); } drag = null; setTimeout(() => { moved = false; }, 0); });
    // 드래그 중 글자 선택·기본 드래그 막기
    document.addEventListener('dragstart', e => { if (!isUI(e.target)) e.preventDefault(); });

    /* ---------- 키보드 ---------- */
    document.addEventListener('keydown', e => {
      const typing = editingText || e.target.closest?.('input, select, textarea');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && sel && !typing) { e.preventDefault(); act('dup'); return; }
      if (e.key === 'Escape') { if (editingText) editingText.blur(); else select(null); return; }
      if (typing || !sel) return;
      if (e.key === 'Delete') { e.preventDefault(); act('del'); return; }
      if (e.key === 'Enter') { e.preventDefault(); startText(sel); return; }
      const step = e.shiftKey ? 10 : 1;
      const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (mv) { e.preventDefault(); const p = props(sel); p.x = (p.x || 0) + mv[0]; p.y = (p.y || 0) + mv[1]; render(); changed(); drawPanel(); }
    });

    /* ---------- 구조 바꾸기 ---------- */
    function renumber() {
      $$('.glossary', bookEl).forEach(g => $$('.t-no', g).forEach((n, i) => { if (/^\d+$/.test(n.textContent.trim())) n.textContent = String(i + 1); }));
      $$('.cn', bookEl).forEach(cn => $$('.cn-card', cn).forEach((c, i) => { const t = $('.cn-text', c); if (t && /^\[카드 \d+ 내용\]$/.test(t.textContent.trim())) t.textContent = `[카드 ${i + 1} 내용]`; }));
      const cards = $$('.page-card', bookEl);
      cards.forEach((p, i) => { const c = $('.card-no', p); if (c) c.textContent = c.textContent.replace(/\d+\s*\/\s*\d+\s*$/, `${i + 1} / ${cards.length}`); });
      B.refresh();
    }
    const NEW = {
      text: () => Object.assign(document.createElement('p'), { textContent: '새 글. 두 번 클릭해서 고치세요.' }),
      head: () => Object.assign(document.createElement('h3'), { textContent: '새 제목' }),
      line: () => { const hr = document.createElement('hr'); hr.className = 'ed-line'; return hr; },
      image: () => {
        const f = document.createElement('figure');
        f.innerHTML = `<div class="img-slot empty"><img src="assets/new-image.jpg" alt="" onerror="this.parentNode.classList.add('empty')"><span class="img-path">이미지를 선택한 뒤 오른쪽에서 파일 고르기</span></div><figcaption>그림 설명</figcaption>`;
        return f;
      }
    };
    function act(a) {
      if (a === 'undo') return doUndo();
      if (a === 'redo') return doRedo();
      if (a === 'save') return save();
      if (a === 'copy') return copy();
      if (a === 'exit') return exit();
      if (a === 'parent' && sel) { let p = sel.parentElement; while (p && !selectable(p)) p = p.parentElement; return select(p); }
      if (a === 'deselect') return select(null);
      if (!sel) return;
      clearTimeout(snapTimer); commit(); // 앞서 고친 것과 따로 되돌릴 수 있게
      if (a === 'dup') {
        const c = sel.cloneNode(true);
        c.classList.remove('ed-sel'); c.removeAttribute('id'); $$('[id]', c).forEach(x => x.removeAttribute('id'));
        [c, ...$$('[data-e]', c)].forEach(x => { if (x.dataset.e) { const old = state.els[x.dataset.e]; x.dataset.e = nextId++; if (old) state.els[x.dataset.e] = JSON.parse(JSON.stringify(old)); } });
        sel.after(c); render(); renumber(); select(c.classList.contains('page') ? null : c); changed(); status(c.classList.contains('page') ? '페이지를 복제했어요. → 버튼으로 넘겨 보세요.' : '복제했어요.');
      } else if (a === 'del') {
        const next = sel.nextElementSibling || sel.previousElementSibling || sel.parentElement;
        if (sel.classList.contains('page') && $$('.page', bookEl).length < 2) return status('마지막 한 장은 지울 수 없어요.');
        sel.remove(); renumber(); select(selectable(next) ? next : null); changed(); status('지웠어요. 실수였다면 실행 취소.');
      } else if (a === 'up' || a === 'down') {
        const sib = a === 'up' ? sel.previousElementSibling : sel.nextElementSibling;
        if (!sib || isUI(sib)) return status('더 옮길 수 없어요.');
        a === 'up' ? sib.before(sel) : sib.after(sel);
        renumber(); changed(); sel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else if (NEW[a]) {
        const el = NEW[a](); sel.after(el); select(el); changed(); status('추가했어요. 두 번 클릭해서 고치세요.');
      } else if (a === 'reset') {
        delete state.els[sel.dataset.e]; render(); changed(); drawPanel();
      } else if (a === 'hide') {
        setProp(sel, 'hidden', !props(sel).hidden); drawPanel();
      }
    }
    bar.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act); });

    /* ---------- 오른쪽 패널 ---------- */
    const sw = (key, cur) => Object.entries(PAL).map(([n, v]) => `<button class="ed-sw${cur === v ? ' on' : ''}" data-set="${key}" data-val="${v}" title="${n}" style="background:${v}"></button>`).join('')
      + `<button class="ed-sw none${!cur ? ' on' : ''}" data-set="${key}" data-val="" title="원래대로">×</button>`
      + `<input type="color" data-set="${key}" title="직접 고르기" value="${/^#/.test(cur || '') ? cur : '#9e2b25'}">`;
    const num = (key, val, ph, step = 1) => `<input type="number" data-set="${key}" value="${val ?? ''}" placeholder="${ph}" step="${step}">`;

    function drawPanel() {
      if (!sel) {
        const v = k => state.vars[k] || DEF_VARS[k];
        panel.innerHTML = `<h3>잡지 전체</h3>
          <p class="ed-tip">요소를 클릭하면 그 요소를 고칠 수 있어요.</p>
          <label>종이색<input type="color" data-var="--paper" value="${v('--paper')}"></label>
          <label>글자색<input type="color" data-var="--ink" value="${v('--ink')}"></label>
          <label>보조 글자색<input type="color" data-var="--muted" value="${v('--muted')}"></label>
          <label>표지·제목 색 (남색)<input type="color" data-var="--navy" value="${v('--navy')}"></label>
          <label>포인트 색 (번호·작은 제목)<input type="color" data-var="--accent" value="${v('--accent')}"></label>
          <label>형광펜 색<input type="color" data-var="--marker" value="${v('--marker')}"></label>
          <label>배경색 (가운데)<input type="color" data-var="--wood1" value="${v('--wood1')}"></label>
          <label>배경색 (가장자리)<input type="color" data-var="--wood2" value="${v('--wood2')}"></label>
          <label class="ed-check"><input type="checkbox" data-page="texture"${state.texture ? ' checked' : ''}> 종이 질감</label>
          <label>기본 글자 크기 (px)<input type="number" data-page="base" value="${state.base || ''}" placeholder="자동"></label>
          <button class="ed-btn" data-page="resetvars">색 원래대로</button>
          <h3>도움말</h3>
          <ul class="ed-help"><li>잡지 아래 ‹ › 버튼으로 페이지 이동 (편집 중에는 손으로 넘기기 꺼짐)</li><li>클릭: 선택</li><li>두 번 클릭 또는 Enter: 글자 고치기</li><li>선택한 것 끌기 / 방향키: 위치 이동 (Shift = 10px)</li><li>Ctrl+D 복제 · Delete 삭제</li><li>Ctrl+Z 실행 취소</li><li>페이지 전체를 복제·삭제하려면 ‘바깥 상자 선택’을 눌러 ‘페이지’까지 올라가세요</li></ul>`;
        return;
      }
      const p = props(sel);
      const cs = getComputedStyle(sel);
      const crumbs = [];
      for (let x = sel; x && selectable(x); x = x.parentElement) crumbs.unshift(x);
      const isGrid = cs.display === 'grid' || cs.display === 'flex';
      const isImg = sel.tagName === 'IMG' || sel.classList.contains('img-slot') || sel.tagName === 'FIGURE';
      panel.innerHTML = `<div class="ed-crumbs">${crumbs.slice(-4).map((c, i, a) => `<button data-crumb="${crumbs.length - a.length + i}"${c === sel ? ' class="on"' : ''}>${label(c)}</button>`).join('<span>›</span>')}</div>
        <div class="ed-row"><button class="ed-btn" data-a="parent">↖ 바깥 상자 선택</button><button class="ed-btn" data-a="deselect">선택 해제</button></div>
        <h3>글자</h3>
        <div class="ed-grid2">
          <label>크기 (px)${num('fontSize', p.fontSize, Math.round(parseFloat(cs.fontSize)))}</label>
          <label>굵기<select data-set="fontWeight">${['', '400', '600', '700', '900'].map(w => `<option value="${w}"${(p.fontWeight || '') === w ? ' selected' : ''}>${w || '그대로'}</option>`).join('')}</select></label>
          <label>글꼴<select data-set="fontFamily">${Object.entries(FONTS).map(([n, v]) => `<option value="${v}"${(p.fontFamily || '') === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
          <label>줄 간격${num('lineHeight', p.lineHeight, (parseFloat(cs.lineHeight) / parseFloat(cs.fontSize) || 1.7).toFixed(2), 0.05)}</label>
        </div>
        <label>글자색</label><div class="ed-sws">${sw('color', p.color)}</div>
        <div class="ed-row ed-align">${['left', 'center', 'right'].map(a => `<button class="ed-btn${p.textAlign === a ? ' on' : ''}" data-set="textAlign" data-val="${p.textAlign === a ? '' : a}">${{ left: '왼쪽', center: '가운데', right: '오른쪽' }[a]}</button>`).join('')}</div>
        <h3>상자</h3>
        <label>바탕색</label><div class="ed-sws">${sw('bg', p.bg)}</div>
        <div class="ed-grid2">
          <label>테두리<select data-set="border">${[['', '그대로'], ['none', '없음'], ['1px solid var(--line)', '얇은 선'], ['1px solid var(--ink)', '검은 선'], ['3px double var(--ink)', '이중선'], ['2px solid var(--accent)', '강조색 선']].map(([v, n]) => `<option value="${v}"${(p.border || '') === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
          <label>모서리 (px)${num('radius', p.radius, '0')}</label>
          <label>안쪽 여백${num('padding', p.padding, Math.round(parseFloat(cs.paddingTop)))}</label>
          <label>최대 너비${num('maxW', p.maxW, '없음')}</label>
          <label>위 간격${num('mt', p.mt, Math.round(parseFloat(cs.marginTop)))}</label>
          <label>아래 간격${num('mb', p.mb, Math.round(parseFloat(cs.marginBottom)))}</label>
        </div>
        <h3>배치 <small>넓은 화면에만 적용</small></h3>
        <div class="ed-grid2">
          <label>가로 위치 X${num('x', p.x, '0')}</label>
          <label>세로 위치 Y${num('y', p.y, '0')}</label>
          ${isGrid ? `<label>한 줄 칸 수${num('cols', p.cols, '그대로')}</label><label>칸 사이 간격${num('gap', p.gap, Math.round(parseFloat(cs.columnGap) || 0))}</label>` : ''}
        </div>
        ${isImg ? `<h3>이미지</h3><label class="ed-file">파일 고르기<input type="file" accept="image/*" data-img></label><p class="ed-tip">저장한 뒤 같은 파일을 GitHub의 assets 폴더에 올려야 사이트에 보여요.</p>` : ''}
        <h3>구조</h3>
        <div class="ed-row"><button class="ed-btn" data-a="up">↑ 앞으로</button><button class="ed-btn" data-a="down">↓ 뒤로</button><button class="ed-btn" data-a="dup">복제</button><button class="ed-btn ed-danger" data-a="del">삭제</button></div>
        <p class="ed-sub">아래에 추가</p>
        <div class="ed-row"><button class="ed-btn" data-a="text">+ 글</button><button class="ed-btn" data-a="head">+ 제목</button><button class="ed-btn" data-a="line">+ 구분선</button><button class="ed-btn" data-a="image">+ 이미지</button></div>
        <div class="ed-row"><button class="ed-btn" data-a="hide">${p.hidden ? '다시 보이기' : '숨기기'}</button><button class="ed-btn" data-a="reset">이 요소 꾸밈 지우기</button></div>`;
      panel._crumbs = crumbs;
    }

    panel.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.crumb != null) return select(panel._crumbs[+b.dataset.crumb]);
      if (b.dataset.a) return act(b.dataset.a);
      if (b.dataset.set && sel) { setProp(sel, b.dataset.set, b.dataset.val); drawPanel(); }
      if (b.dataset.page === 'resetvars') { state.vars = {}; render(); changed(); drawPanel(); }
    });
    panel.addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.var) { state.vars[t.dataset.var] = t.value; render(); changed(); return; }
      if (t.dataset.page === 'texture') { state.texture = t.checked; render(); changed(); return; }
      if (t.dataset.page === 'base') { state.base = +t.value || 0; render(); changed(); return; }
      if (!sel || !t.dataset.set) return;
      const v = t.type === 'number' ? (t.value === '' ? '' : +t.value) : t.value;
      setProp(sel, t.dataset.set, v);
      if (t.tagName === 'SELECT' || t.type === 'color') drawPanel();
    });
    panel.addEventListener('change', e => {
      const t = e.target;
      if (t.matches('[data-img]') && t.files[0] && sel) {
        const f = t.files[0];
        const img = sel.tagName === 'IMG' ? sel : $('img', sel);
        if (!img) return;
        img.dataset.edSrc = 'assets/' + f.name;
        img.src = URL.createObjectURL(f);
        img.closest('.img-slot')?.classList.remove('empty');
        changed();
        status(`이미지를 바꿨어요. 저장 후 assets 폴더에 ‘${f.name}’ 파일을 꼭 올리세요.`);
      }
    });

    /* ---------- 저장 ---------- */
    function cleanHTML() {
      commit();
      const doc = root.cloneNode(true);
      const q = s => [...doc.querySelectorAll(s)];
      doc.classList.remove('editing', 'locked');
      if (!doc.className) doc.removeAttribute('class');
      q('.ed-ui').forEach(el => el.remove());
      q('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
      q('img[data-ed-src]').forEach(el => { el.setAttribute('src', el.dataset.edSrc); el.removeAttribute('data-ed-src'); });
      q('#shade, #flapWrap').forEach(el => el.remove());
      ['top', 'under', 'seen', 'empty', 'ed-sel', 'ed-hover'].forEach(c => q('.' + c).forEach(el => el.classList.remove(c)));
      q('.page').forEach(el => { el.style.removeProperty('clip-path'); el.removeAttribute('aria-hidden'); el.removeAttribute('inert'); el.classList.remove('left', 'right'); });
      q('#book').forEach(el => el.classList.remove('has-left', 'has-right'));
      doc.documentElement.classList.remove('spread');
      q('#book, #mag').forEach(el => el.removeAttribute('style'));
      q('.term').forEach(el => el.setAttribute('aria-expanded', 'false'));
      q('.cn').forEach(el => el.removeAttribute('data-i'));
      q('.cn-card').forEach(el => { el.removeAttribute('style'); el.removeAttribute('aria-hidden'); });
      q('.cn-btn').forEach(el => el.removeAttribute('disabled'));
      q('.cn-count').forEach(el => { el.textContent = `1 / ${el.closest('.cn').querySelectorAll('.cn-card').length}`; });
      q('#gbList, #gbNote').forEach(el => { el.textContent = ''; });
      q('.qz-res, .qz-r, .qz-say, .qz-step').forEach(el => el.classList.remove('on'));
      q('.qz-ans.picked').forEach(el => el.classList.remove('picked'));
      q('#quiz').forEach(el => { const s = el.querySelector('.qz-step'); if (s) s.classList.add('on'); });
      q('#gbForm button').forEach(el => el.removeAttribute('disabled'));
      q('#prevBtn, #nextBtn').forEach(el => el.removeAttribute('disabled'));
      q('#indexCard, #deskScene, #flyer').forEach(el => el.setAttribute('hidden', ''));
      q('.fly-back').forEach(el => el.replaceChildren());
      q('#ribbon').forEach(el => { el.setAttribute('aria-expanded', 'false'); el.classList.remove('nudge'); });
      q('#indexCard .here').forEach(el => el.classList.remove('here'));
      doc.querySelector('#pageNo').textContent = `1 / ${q('.page').length}`;
      q('[class=""]').forEach(el => el.removeAttribute('class'));
      q('.pg').forEach(el => el.style.removeProperty('--fit'));
      q('.fitting').forEach(el => el.classList.remove('fitting'));
      q('[style]').forEach(el => { if (!el.getAttribute('style').trim()) el.removeAttribute('style'); });
      return '<!DOCTYPE html>\n' + doc.outerHTML + '\n';
    }
    function save() {
      const blob = new Blob([cleanHTML()], { type: 'text/html' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'index.html'; a.className = 'ed-ui';
      bar.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      dirty = false;
      status('index.html을 내려받았어요. 받기가 안 되면 ‘코드 복사’를 쓰세요.');
    }
    async function copy() {
      const html = cleanHTML();
      try { await navigator.clipboard.writeText(html); dirty = false; status('코드를 복사했어요. GitHub의 index.html 내용을 모두 지우고 붙여 넣으세요.'); }
      catch (_) {
        let box = $('#edCode');
        if (!box) { box = document.createElement('textarea'); box.id = 'edCode'; box.readOnly = true; bar.appendChild(box); }
        box.value = html; box.focus(); box.select();
        status('자동 복사가 막혀서 코드를 선택해 뒀어요. Ctrl+C(⌘+C)로 복사하세요.');
      }
    }
    let exitArmed = false;
    function exit() {
      if (dirty && !exitArmed) { exitArmed = true; return status('저장하지 않은 변경이 있어요. 한 번 더 누르면 편집을 끝냅니다.'); }
      location.href = location.pathname;
    }
    addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

    render();
    drawPanel();
  }


  // 편집 모드 시작: 주소에 ?edit / #edit, 또는 열린 상태에서 #edit 붙이기
  function enterEdit() {
    if (document.documentElement.classList.contains('editing')) return;
    editMode = true;
    if (deskOn) { deskOn = false; mag.classList.remove('away'); scene.hidden = true; }
    setMode();
    startEditor();
  }
  if (editMode) enterEdit();
  addEventListener('hashchange', () => { if (location.hash === '#edit') enterEdit(); });
})();
