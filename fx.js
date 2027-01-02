// 가설 페이지의 블랙홀을 돌리면 일어나는 일
//  반시계 방향: 검은 연기가 올라와 사이트가 검은 면과 흰 선만 남습니다. 숨은 빨간 영혼을 찾으면 풀립니다.
//  시계 방향: 화면이 유리처럼 깨지고, 15초 뒤 새로 고쳐집니다.
(() => {
  "use strict";
  const root = document.documentElement;
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const el = (n, c) => { const e = document.createElement(n); if (c) e.className = c; return e; };
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const ease = (p) => p * p * (3 - 2 * p);
  let busy = false;

  function animate(ms, step, done) {
    const t0 = performance.now();
    const tick = (now) => { const t = Math.min(ms, Math.max(0, now - t0)); step(t); if (t < ms) requestAnimationFrame(tick); else done && done(); };
    requestAnimationFrame(tick);
  }
  // 게임처럼 도트가 보이게 작은 화면에 그려서 키웁니다
  function screen(px) {
    const c = el("canvas", "fx-cv"); c.width = Math.ceil(innerWidth / px); c.height = Math.ceil(innerHeight / px);
    document.body.append(c); return [c, c.getContext("2d"), c.width, c.height];
  }

  // ---------- 블랙홀 돌리기 ----------
  function paintStars(cv) {
    const x = cv.getContext("2d"); x.clearRect(0, 0, cv.width, cv.height); x.lineCap = "round";
    cv.stars.forEach(s => {
      x.globalAlpha = s.a; const v = Math.hypot(s.vx, s.vy);
      if (v < .6) { x.fillStyle = s.c; x.fillRect(Math.round(s.x), Math.round(s.y), s.z, s.z); }
      else { x.strokeStyle = s.c; x.lineWidth = s.z * .8; x.beginPath(); x.moveTo(s.x, s.y); x.lineTo(s.x - s.vx * 2.6, s.y - s.vy * 2.6); x.stroke(); }
    });
  }
  function spin(disc, { ccw, cw, stir }) {
    const cv = disc.querySelector("canvas"); let prev = null, sum = 0, fired = false, last = null, run = false;
    // 마우스가 지나간 만큼 가까운 별부터 쓸려 가고, 물처럼 천천히 멈춥니다
    const push = (e, d) => {
      const b = disc.getBoundingClientRect(), k = cv.width / b.width, px = (e.clientX - b.left) * k, py = (e.clientY - b.top) * k, c = cv.width / 2;
      const mx = last ? px - last[0] : 0, my = last ? py - last[1] : 0; last = [px, py];
      cv.stars.forEach(s => { const g = Math.exp(-((s.x - px) ** 2 + (s.y - py) ** 2) / (2 * 62 * 62)) * .3; s.vx += mx * g - (s.y - c) * d * .018; s.vy += my * g + (s.x - c) * d * .018; });
      stir && stir(e.clientX, e.clientY, d);
      if (run) return; run = true;
      let was = performance.now();
      const flow = (now) => {
        if (!disc.isConnected) return; let any = false;
        for (let n = Math.max(1, Math.min(8, Math.round((now - was) / 16.7))); n--;) cv.stars.forEach(s => {
          s.x += s.vx; s.y += s.vy; s.vx *= .94; s.vy *= .94; if (Math.hypot(s.vx, s.vy) > .05) any = true;
          const r = Math.hypot(s.x - c, s.y - c), lim = c * .93; if (r > lim) { s.x = c + (s.x - c) / r * lim; s.y = c + (s.y - c) / r * lim; const nx = (s.x - c) / lim, ny = (s.y - c) / lim, out = s.vx * nx + s.vy * ny; if (out > 0) { s.vx -= out * nx * 1.3; s.vy -= out * ny * 1.3; } }
        });
        was = now; paintStars(cv); if (any) requestAnimationFrame(flow); else run = false;
      };
      requestAnimationFrame(flow);
    };
    const angle = (e) => { const b = disc.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2; return Math.hypot(x, y) < 10 ? null : Math.atan2(y, x); };
    disc.addEventListener("pointerdown", (e) => { if (e.target.closest("button") || busy) return; e.preventDefault(); try { disc.setPointerCapture(e.pointerId); } catch {} prev = angle(e); last = null; sum = 0; push(e, 0); disc.classList.add("held"); });
    disc.addEventListener("pointermove", (e) => {
      if (!disc.classList.contains("held") || fired) return;
      const a = angle(e); if (a == null) return; if (prev == null) { prev = a; return; }
      let d = a - prev; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      prev = a; sum += d; push(e, d);
      if (Math.abs(sum) >= 2 * Math.PI) { fired = true; disc.classList.remove("held"); (sum > 0 ? cw : ccw)(); }
    });
    const end = () => { disc.classList.remove("held"); prev = null; stir && stir(0, 0, null); };
    // 손가락으로 돌리는 동안 페이지가 따라 움직이지 않게 합니다
    const hold = (e) => { if (e.cancelable && !e.target.closest("button")) e.preventDefault(); };
    ["touchstart", "touchmove"].forEach(n => disc.addEventListener(n, hold, { passive: false }));
    disc.addEventListener("pointerup", end); disc.addEventListener("pointercancel", end);
  }

  // ---------- 반시계 방향: 검은 연기 ----------
  const isDark = () => root.dataset.dark === "1";
  const HOMES = ["view-about", "view-make", "view-youtube", "view-account", "view-privacy"];
  function darken(on) {
    if (on) { put("dtl.dark", "1"); put("dtl.soulAt", HOMES[Math.floor(Math.random() * HOMES.length)]); root.dataset.dark = "1"; }
    else { put("dtl.dark", null); put("dtl.soulAt", null); delete root.dataset.dark; }
    dress();
  }
  function fountain() {
    if (busy || isDark()) return; busy = true;
    if (calm()) { darken(true); busy = false; return; }
    const [c, x, W, H] = screen(3), n = Math.ceil(W / 9) + 2, rnd = (a, b) => a + Math.random() * (b - a);
    const puffs = (layer) => Array.from({ length: n }, (_, i) => ({ x: (i - .5) * 9 + rnd(-3, 3), r: rnd(8, 17), dy: rnd(-5, 9) + layer * 12, w: rnd(1.6, 3.6), p: rnd(0, 6.28) }));
    const top = [...puffs(0), ...puffs(1)], bot = [...puffs(0), ...puffs(1)];
    const pops = Array.from({ length: Math.round(W / 7) }, () => ({ x: rnd(0, W), r: rnd(3, 11), t: rnd(0, 1), v: rnd(.5, 1), s: rnd(-8, 8) }));
    const bump = (u, t, k) => Math.sin(u * 9 + t * 1.7 + k) * .035 + Math.sin(u * 23 - t * 2.3 + k) * .02 + Math.max(0, Math.sin(u * 5.3 + k * 2)) * .09;
    const UP = 3600, HOLD = 500, OUT = 2600; let turned = false;
    animate(UP + HOLD + OUT, (t) => {
      const s = t / 1000; x.clearRect(0, 0, W, H);
      const a = clamp(t / UP), lv = H * 1.16 - (H * 1.42) * (a * a * .45 + a * .55);
      const b = clamp((t - UP - HOLD) / OUT), lo = H * 1.3 - H * 1.65 * (b * b * .4 + b * .6);
      if (t >= UP + HOLD * .5 && !turned) { turned = true; darken(true); }
      const yTop = (q) => lv - bump(q / W, s, 0) * H * clamp(a * 3), yBot = (q) => lo - bump(q / W, s, 4) * H * .7;
      const list = [];
      top.forEach(p => list.push([p.x + Math.sin(s * 1.3 + p.p) * 3, yTop(p.x) + p.dy + 10, p.r + Math.sin(s * p.w * 2 + p.p) * 2.6]));
      if (b > 0) bot.forEach(p => list.push([p.x + Math.sin(s * 1.3 + p.p) * 3, yBot(p.x) - p.dy - 10, p.r + Math.sin(s * p.w * 2 + p.p) * 2.6]));
      // 먼저 튀어 오르는 거품
      if (a < 1) pops.forEach(p => { const k = (s * p.v + p.t) % 1; list.push([p.x + p.s * k, yTop(p.x) + 8 - k * 42, p.r * (k < .75 ? .4 + k * .8 : (1 - k) * 4)]); });
      const disk = (g, col) => { x.fillStyle = col; x.beginPath(); list.forEach(([cx, cy, r]) => { const R = r + g; if (R > .5) { x.moveTo(cx + R, cy); x.arc(cx, cy, R, 0, 6.2832); } }); x.fill(); };
      disk(1, "#fff"); disk(0, "#000");
      for (let i = 0; i < W; i += 3) { const y0 = yTop(i) + 12, y1 = b > 0 ? yBot(i) - 12 : H; if (y1 > y0) x.fillRect(i, y0, 3, y1 - y0); }
    }, () => { c.remove(); busy = false; });
  }

  // 흰 선 그림 거름망, 흑백 막, 숨은 영혼
  const HEART = [[2, 0, 2], [12, 0, 2], [1, 1, 4], [11, 1, 4], [0, 2, 7], [9, 2, 7], [0, 3, 16], [0, 4, 16], [0, 5, 16], [0, 6, 16], [1, 7, 14], [1, 8, 14], [2, 9, 12], [3, 10, 10], [4, 11, 8], [5, 12, 6], [6, 13, 4], [7, 14, 2]];
  function heart() {
    const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", "0 0 16 15"); s.setAttribute("shape-rendering", "crispEdges"); s.setAttribute("aria-hidden", "true");
    HEART.forEach(([x, y, w]) => { const r = document.createElementNS(NS, "rect"); r.setAttribute("x", x); r.setAttribute("y", y); r.setAttribute("width", w); r.setAttribute("height", 1); s.append(r); }); return s;
  }
  function dress() {
    document.querySelectorAll(".fx-mono, .power-soul, #fxLine").forEach(e => e.remove());
    if (!isDark()) return;
    const box = el("div"); box.id = "fxLine";
    box.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="fxEdge" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".34 .5 .16 0 0 .34 .5 .16 0 0 .34 .5 .16 0 0 0 0 0 1 0" result="g"/><feConvolveMatrix in="g" order="3" kernelMatrix="1 1 1 1 -8 1 1 1 1" preserveAlpha="true" edgeMode="duplicate" result="a"/><feConvolveMatrix in="g" order="3" kernelMatrix="-1 -1 -1 -1 8 -1 -1 -1 -1" preserveAlpha="true" edgeMode="duplicate" result="b"/><feComposite in="a" in2="b" operator="arithmetic" k2="1.6" k3="1.6" k4="-.25"/><feComponentTransfer><feFuncA type="linear" slope="6"/></feComponentTransfer></filter></svg>';
    document.body.append(box, el("div", "fx-mono"));
    const home = document.getElementById(read("dtl.soulAt")) || document.getElementById(HOMES[1]); if (!home) return;
    const b = el("button", "power-soul"); b.type = "button"; b.setAttribute("aria-label", "빨간 영혼"); b.append(heart());
    b.onclick = () => seal(b); home.append(b);
  }

  // ---------- 빨간 영혼: YOUR POWER와 하얀 빛 ----------
  function seal(btn) {
    if (busy) return; busy = true;
    const au = new Audio("audio/your-power.mp3"); au.volume = .8; au.play().catch(() => {});
    const r = btn.getBoundingClientRect(), soul = el("div", "fx-soul"); soul.append(heart());
    const [c, x, W, H] = screen(3); document.body.append(soul); btn.style.visibility = "hidden";
    const sx = r.left + r.width / 2, sy = r.top + r.height / 2, cx = innerWidth / 2, cy = innerHeight * .42, still = calm();
    const half = Math.min(W * .3, 62), foot = H * .74; let cleared = false;
    const side = (y, s, k) => half + Math.sin(y * .045 + s * 1.9 + k) * 5 + Math.sin(y * .09 - s * 1.2 + k * 2) * 2.5;
    const wall = (s, k, grow) => { x.beginPath(); for (let y = -4; y <= foot; y += 2) x.lineTo(W / 2 - side(y, s, k) - grow, y); x.quadraticCurveTo(W / 2, foot + 15, W / 2 + side(foot, s, k) + grow, foot); for (let y = foot; y >= -4; y -= 2) x.lineTo(W / 2 + side(y, s, k) + grow, y); };
    animate(17000, (t) => {
      const s = t / 1000, mv = ease(clamp(t / 1900));
      const size = r.width + (44 - r.width) * mv, beat = 1 + .07 * Math.max(0, Math.sin(s * 5)) * mv;
      soul.style.width = size + "px"; soul.style.transform = `translate(${sx + (cx - sx) * mv}px, ${sy + (cy - sy) * mv}px) translate(-50%, -50%) scale(${beat})`;
      x.globalAlpha = 1; x.clearRect(0, 0, W, H);
      if (!cleared) {
        x.globalAlpha = clamp(t / 1200); x.fillStyle = "#000"; x.fillRect(0, 0, W, H);
        const show = clamp((t - 1700) / 1600), glow = Math.round(ease(clamp((t - 6200) / 5000)) * 12) / 12;
        if (show > 0) {
          x.lineWidth = 1.5; x.lineJoin = "round";
          if (glow) { x.globalAlpha = glow; wall(s, 0, 0); x.fillStyle = "#fff"; x.fill(); }
          x.strokeStyle = "#fff"; [0, 1, 2].forEach(i => { const w = still ? 0 : (s * .5 + i / 3) % 1; x.globalAlpha = show * (i ? (1 - w) * .8 : 1); wall(still ? 0 : s, 0, i ? w * 12 : 0); x.stroke(); });
        }
        // 영혼이 크게 한 번 울립니다
        const pu = clamp((t - 11300) / 900); soul.style.setProperty("--burst", pu > 0 && pu < 1 ? 1 + pu * 2.6 : 1); soul.style.setProperty("--burst-o", pu > 0 && pu < 1 ? (1 - pu) * .7 : 0);
        // 빛이 가운데에서 세로 띠로 번집니다
        const sp = clamp((t - 12000) / 1300);
        if (sp > 0) { const reach = (W * .5 + 70) * ease(sp); x.fillStyle = "#fff"; for (let i = 6; i >= 0; i--) { const w = reach - i * 10; if (w > 0) { x.globalAlpha = 1 - i / 7; x.fillRect(Math.round(W / 2 - w - 10), 0, Math.round(w * 2 + 20), H); } } }
        if (t >= 13600) { cleared = true; darken(false); }
      }
      if (cleared) { const out = clamp((t - 14900) / 2100); c.style.opacity = 1 - Math.round(out * 14) / 14; x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); soul.style.opacity = 1 - clamp((t - 13800) / 1000); }
    }, () => { c.remove(); soul.remove(); busy = false; });
  }

  // ---------- 시계 방향: 유리처럼 깨지기 ----------
  let ac = null;
  function glass(kind) {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume && ac.resume();
      const t = ac.currentTime + .01, out = ac.createGain(); out.gain.value = .5; out.connect(ac.destination);
      const noise = (at, len, hp, vol, pow) => { const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * len), ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, pow); const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = "highpass"; f.frequency.value = hp; g.gain.value = vol; s.connect(f).connect(g).connect(out); s.start(at); };
      const ping = (at, hz, len, vol) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = "triangle"; o.frequency.value = hz; g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(.0001, at + len); o.connect(g).connect(out); o.start(at); o.stop(at + len); };
      if (kind === "crack") { noise(t, .09, 900, 1, 2); noise(t + .02, .3, 2600, .7, 4); [1900, 3100, 4700].forEach(h => ping(t, h, .12, .18)); for (let i = 0; i < 6; i++) noise(t + .05 + Math.random() * .25, .03, 3500, .5, 2); }
      else { noise(t, .25, 500, .9, 2); noise(t, 1.1, 3000, .6, 3); for (let i = 0; i < 46; i++) { const at = t + Math.pow(Math.random(), 1.6) * 1.5; ping(at, 2200 + Math.random() * 6200, .08 + Math.random() * .3, .03 + Math.random() * .1); } }
    } catch {}
  }
  function shards(cx, cy) {
    const W = innerWidth, H = innerHeight, far = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * 1.25, K = W < 700 ? 9 : 12, rings = [0, .17, .46, 1];
    const jit = (v) => (Math.random() - .5) * v, a0 = Math.random() * 6.28, step = 6.2832 / K;
    const pts = Array.from({ length: K }, (_, i) => { const a = a0 + i * step + jit(step * .55); return rings.map((q, j) => j === 0 ? [cx, cy] : (() => { const aa = a + (j < 3 ? jit(step * .35) : 0), R = far * (j < 3 ? q * (1 + jit(.45)) : 1.35); return [cx + Math.cos(aa) * R, cy + Math.sin(aa) * R]; })()); });
    const out = [];
    for (let i = 0; i < K; i++) { const p = pts[i], q = pts[(i + 1) % K]; for (let j = 0; j < 3; j++) { const poly = j ? [p[j], p[j + 1], q[j + 1], q[j]] : [p[0], p[1], q[1]]; if (poly.some(([x, y]) => x > -40 && x < W + 40 && y > -40 && y < H + 40) || j === 2) out.push(poly); } }
    return out;
  }
  function shatter(x, y, before) {
    if (busy) return; busy = true;
    const fall = calm() ? 400 : 1900, wait = 1300, black = 15000;
    put("dtl.void", JSON.stringify({ until: Date.now() + wait + fall + black }));
    before && before();
    glass("crack");
    // 지금 보이는 화면을 조각 수만큼 베껴 둡니다
    const layer = el("div", "fx-glass"), parts = ["mainBg", "view-theory", "siteFoot", "siteHdr"].map(i => document.getElementById(i)).concat(document.querySelector(".rift")).filter(n => n && !n.hidden);
    const copy = (n) => {
      const b = n.getBoundingClientRect(), k = n.cloneNode(true), hole = n.classList.contains("rift");
      const a = n.querySelectorAll("canvas, textarea, select"), c = k.querySelectorAll("canvas, textarea, select");
      a.forEach((o, i) => { if (o.tagName === "CANVAS") { try { c[i].getContext("2d").drawImage(o, 0, 0); } catch {} } else c[i].value = o.value; });
      k.style.cssText += `;position:absolute!important;margin:0!important;filter:none;left:${b.left}px;top:${b.top}px;` + (hole ? "" : `width:${b.width}px;height:${b.height}px;max-width:none!important;box-sizing:border-box;`);
      return k;
    };
    const base = el("div", "fx-page"); parts.forEach(n => base.append(copy(n)));
    const polys = shards(x, y), NS = "http://www.w3.org/2000/svg", pieces = polys.map((poly, i) => {
      const d = el("div", "fx-shard"), pg = i ? base.cloneNode(true) : base;
      if (i) { const a = base.querySelectorAll("canvas, textarea"), c = pg.querySelectorAll("canvas, textarea"); a.forEach((o, j) => { if (o.tagName === "CANVAS") { try { c[j].getContext("2d").drawImage(o, 0, 0); } catch {} } else c[j].value = o.value; }); }
      d.style.clipPath = `polygon(${poly.map(p => p.map(v => v.toFixed(1) + "px").join(" ")).join(",")})`;
      const m = poly.reduce((s, p) => [s[0] + clamp(p[0], 0, innerWidth) / poly.length, s[1] + clamp(p[1], 0, innerHeight) / poly.length], [0, 0]);
      d.style.transformOrigin = m.map(v => v + "px").join(" "); d.append(pg); layer.append(d);
      return { d, m, far: Math.hypot(m[0] - x, m[1] - y) };
    });
    const svg = document.createElementNS(NS, "svg"); svg.setAttribute("class", "fx-crack");
    const line = (p, w, o) => { const l = document.createElementNS(NS, "polyline"); l.setAttribute("points", p.map(v => v.map(n => n.toFixed(1)).join(",")).join(" ")); l.setAttribute("stroke-width", w); l.setAttribute("opacity", o); svg.append(l); };
    // 곧은 선 대신 조금씩 꺾인 금
    polys.forEach(poly => { const c = poly.concat([poly[0]]); line(c, 2.2, .95); for (let i = 0; i < 2; i++) { const a = poly[Math.floor(Math.random() * poly.length)], L = 40 + Math.random() * 150; let p = a.slice(), th = Math.random() * 6.28; const q = [p.slice()]; for (let j = 0; j < 4; j++) { th += (Math.random() - .5) * 1.1; p = [p[0] + Math.cos(th) * L / 4, p[1] + Math.sin(th) * L / 4]; q.push(p); } line(q, .9, .7); } });
    layer.append(svg); document.body.append(layer); root.classList.add("fx-broken");
    if (!calm()) layer.animate([{ transform: "translate(0,0)" }, { transform: "translate(-7px,4px)" }, { transform: "translate(6px,-4px)" }, { transform: "translate(-3px,2px)" }, { transform: "translate(0,0)" }], { duration: 260 });
    setTimeout(() => {
      glass("break"); svg.remove();
      pieces.forEach(({ d, m, far }) => {
        const dx = (m[0] - x) * .5 + (Math.random() - .5) * 90, rot = (Math.random() - .5) * 130, rx = (Math.random() - .5) * 240, late = Math.min(450, far * .45);
        if (calm()) d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fall, fill: "forwards" });
        else d.animate([{ transform: "none", easing: "ease-out" }, { transform: `translate(${dx * .25}px, -14px) rotate(${rot * .12}deg)`, offset: .16, easing: "cubic-bezier(.5,0,.9,.6)" }, { transform: `translate(${dx}px, ${innerHeight * 1.35}px) rotate(${rot}deg) rotateX(${rx}deg)` }], { duration: fall - late, delay: late, fill: "both" });
      });
      setTimeout(() => { root.dataset.void = "1"; layer.remove(); root.classList.remove("fx-broken"); window.__voidWait && window.__voidWait(black); busy = false; }, fall);
    }, wait);
  }

  window.RiftFX = { paintStars, spin, fountain, shatter };
  if (document.body) dress(); else addEventListener("DOMContentLoaded", dress);
})();
