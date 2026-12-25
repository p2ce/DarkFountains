// 델타룬 게임 파일(data.win)을 이 브라우저 안에서만 읽어서 지도를 만듭니다.
// 게임 파일은 어디에도 올라가지 않고, 사이트에는 "어느 방을 어디에 놓는지"(조립 설명서)만 들어 있습니다.
(function () {
  "use strict";

  // ---------------- bzip2 풀기 ----------------
  function bunzip2(src) {
    let pos = 0, bitBuf = 0, bitCnt = 0;
    const bits = (n) => {
      while (bitCnt < n) { if (pos >= src.length) throw new Error("bz2: 데이터가 예기치 않게 종료되었습니다"); bitBuf = ((bitBuf << 8) | src[pos++]) >>> 0; bitCnt += 8; }
      bitCnt -= n; const v = (bitBuf >>> bitCnt) & ((1 << n) - 1); bitBuf &= (1 << bitCnt) - 1; return v;
    };
    if (src[0] !== 0x42 || src[1] !== 0x5a || src[2] !== 0x68) throw new Error("bz2 형식이 아닙니다");
    const level = src[3] - 0x30; pos = 4;
    const maxBlock = level * 100000;
    const out = []; let outLen = 0;
    const tt = new Uint32Array(maxBlock);
    for (;;) {
      const m1 = bits(24), m2 = bits(24);
      if (m1 === 0x177245 && m2 === 0x385090) break;           // 끝
      if (m1 !== 0x314159 || m2 !== 0x265359) throw new Error("bz2 블록이 손상되었습니다");
      bits(32); // CRC
      if (bits(1)) throw new Error("bz2 무작위 블록은 지원하지 않습니다");
      const origPtr = bits(24);
      // 쓰인 바이트 표
      const used = bits(16), seqToUnseq = [];
      for (let i = 0; i < 16; i++) if (used & (0x8000 >> i)) { const u = bits(16); for (let j = 0; j < 16; j++) if (u & (0x8000 >> j)) seqToUnseq.push(i * 16 + j); }
      const alphaSize = seqToUnseq.length + 2;
      const nGroups = bits(3), nSel = bits(15);
      const mtfSel = [0, 1, 2, 3, 4, 5].slice(0, nGroups), selectors = new Uint8Array(nSel);
      for (let i = 0; i < nSel; i++) { let j = 0; while (bits(1)) j++; const v = mtfSel[j]; mtfSel.splice(j, 1); mtfSel.unshift(v); selectors[i] = v; }
      // 허프만 표
      const tables = [];
      for (let g = 0; g < nGroups; g++) {
        const len = new Uint8Array(alphaSize); let c = bits(5);
        for (let s = 0; s < alphaSize; s++) { for (;;) { if (!bits(1)) break; c += bits(1) ? -1 : 1; } len[s] = c; }
        let minL = 32, maxL = 0; for (const l of len) { if (l < minL) minL = l; if (l > maxL) maxL = l; }
        // 정규 허프만: 길이마다 limit, base, perm
        const perm = [], limit = new Int32Array(maxL + 2), base = new Int32Array(maxL + 2);
        for (let l = minL; l <= maxL; l++) for (let s = 0; s < alphaSize; s++) if (len[s] === l) perm.push(s);
        let code = 0, idx = 0;
        for (let l = minL; l <= maxL; l++) {
          let cnt = 0; for (let s = 0; s < alphaSize; s++) if (len[s] === l) cnt++;
          base[l] = idx - code; code += cnt; idx += cnt; limit[l] = code - 1; code <<= 1;
        }
        tables.push({ minL, maxL, perm, limit, base });
      }
      // 심볼 읽기 + MTF/RLE2 풀기
      const mtf = new Uint8Array(256); for (let i = 0; i < 256; i++) mtf[i] = i;
      const byteCount = new Uint32Array(256);
      let n = 0, run = 0, runBit = 1, gi = -1, left = 0, T = null;
      const EOB = alphaSize - 1;
      const flushRun = () => {
        if (!run) return; const b = seqToUnseq[mtf[0]]; byteCount[b] += run;
        if (n + run > maxBlock) throw new Error("bz2 블록의 크기가 허용 범위를 초과합니다");
        for (let k = 0; k < run; k++) tt[n++] = b; run = 0; runBit = 1;
      };
      for (;;) {
        if (left === 0) { gi++; T = tables[selectors[gi]]; left = 50; }
        left--;
        let l = T.minL, v = bits(l);
        while (l <= T.maxL && v > T.limit[l]) { l++; v = (v << 1) | bits(1); }
        const sym = T.perm[v + T.base[l]];
        if (sym === 0 || sym === 1) { run += sym === 0 ? runBit : 2 * runBit; runBit <<= 1; continue; }
        flushRun();
        if (sym === EOB) break;
        const p = sym - 1, val = mtf[p];
        mtf.copyWithin(1, 0, p); mtf[0] = val;
        const b = seqToUnseq[val]; byteCount[b]++; tt[n++] = b;
      }
      // BWT 되돌리기
      const cftab = new Uint32Array(256); let sum = 0;
      for (let i = 0; i < 256; i++) { cftab[i] = sum; sum += byteCount[i]; }
      for (let i = 0; i < n; i++) { const b = tt[i] & 255; tt[cftab[b]++] |= (i << 8); }
      let blk = new Uint8Array(n * 2 + 1024), bl = 0;
      const room = (k) => { if (bl + k > blk.length) { const nb = new Uint8Array(Math.max(blk.length * 2, bl + k)); nb.set(blk); blk = nb; } };
      let p = tt[origPtr] >>> 8, last = -1, cnt = 0;
      for (let i = 0; i < n; i++) {
        const t = tt[p]; const b = t & 255; p = t >>> 8;
        if (cnt === 4) {                                      // 같은 바이트 4개 뒤에는 반복 횟수
          room(b); for (let k = 0; k < b; k++) blk[bl++] = last;
          cnt = 0; last = -1; continue;
        }
        if (b === last) cnt++; else { cnt = 1; last = b; }
        room(1); blk[bl++] = b;
      }
      out.push(blk.subarray(0, bl)); outLen += bl;
    }
    const res = new Uint8Array(outLen); let o = 0; for (const c of out) { res.set(c, o); o += c.length; }
    return res;
  }

  // ---------------- 게임메이커식 QOI 풀기 ----------------
  const sx = (v, b) => (v & (1 << (b - 1))) ? v - (1 << b) : v;
  function qoiDecode(d) {
    if (d[0] !== 0x66 || d[1] !== 0x69 || d[2] !== 0x6f || d[3] !== 0x71) throw new Error("QOI 형식이 아닙니다");
    const w = d[4] | (d[5] << 8), h = d[6] | (d[7] << 8), length = (d[8] | (d[9] << 8) | (d[10] << 16) | (d[11] << 24)) >>> 0;
    let pos = 12; const end = 12 + length;
    const out = new Uint8ClampedArray(w * h * 4), idx = new Uint8Array(256);
    let r = 0, g = 0, b = 0, a = 255, run = 0;
    for (let px = 0, o = 0; px < w * h; px++, o += 4) {
      if (run > 0) run--;
      else if (pos < end) {
        const b1 = d[pos++];
        if ((b1 & 0xc0) === 0x00) { const ip = (b1 & 0x3f) << 2; r = idx[ip]; g = idx[ip + 1]; b = idx[ip + 2]; a = idx[ip + 3]; }
        else if ((b1 & 0xe0) === 0x40) run = b1 & 0x1f;
        else if ((b1 & 0xe0) === 0x60) { run = (((b1 & 0x1f) << 8) | d[pos++]) + 32; }
        else if ((b1 & 0xc0) === 0x80) { r = (r + sx((b1 >> 4) & 3, 2)) & 255; g = (g + sx((b1 >> 2) & 3, 2)) & 255; b = (b + sx(b1 & 3, 2)) & 255; }
        else if ((b1 & 0xe0) === 0xc0) { const b2 = d[pos++]; r = (r + sx(b1 & 0x1f, 5)) & 255; g = (g + sx(b2 >> 4, 4)) & 255; b = (b + sx(b2 & 15, 4)) & 255; }
        else if ((b1 & 0xf0) === 0xe0) {
          const m = (b1 << 16) | (d[pos] << 8) | d[pos + 1]; pos += 2;
          r = (r + sx((m >> 15) & 31, 5)) & 255; g = (g + sx((m >> 10) & 31, 5)) & 255; b = (b + sx((m >> 5) & 31, 5)) & 255; a = (a + sx(m & 31, 5)) & 255;
        } else {
          if (b1 & 8) r = d[pos++]; if (b1 & 4) g = d[pos++]; if (b1 & 2) b = d[pos++]; if (b1 & 1) a = d[pos++];
        }
        const ip = ((r ^ g ^ b ^ a) & 63) << 2; idx[ip] = r; idx[ip + 1] = g; idx[ip + 2] = b; idx[ip + 3] = a;
      }
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a;
    }
    return { w, h, data: out };
  }

  const mkCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };

  // ---------------- data.win 읽기 ----------------
  class Wad {
    constructor(buf) {
      this.b = new Uint8Array(buf); this.v = new DataView(buf);
      if (this.str4(0) !== "FORM") throw new Error("게임메이커 데이터 파일(data.win) 형식이 아닙니다");
      this.off = {}; let p = 8;
      while (p + 8 <= this.b.length) { const n = this.str4(p), l = this.u(p + 4); this.off[n] = [p + 8, l]; p += 8 + l; }
      this.tex = new Map(); this.tpagCache = new Map(); this.dec = new TextDecoder();
    }
    str4(o) { return String.fromCharCode(this.b[o], this.b[o + 1], this.b[o + 2], this.b[o + 3]); }
    u(o) { return this.v.getUint32(o, true); } i(o) { return this.v.getInt32(o, true); } f(o) { return this.v.getFloat32(o, true); } h(o) { return this.v.getUint16(o, true); }
    s(p) { if (!p) return null; const L = this.u(p - 4); return this.dec.decode(this.b.subarray(p, p + L)); }
    plist(o) { const n = this.u(o), r = new Array(n); for (let k = 0; k < n; k++) r[k] = this.u(o + 4 + 4 * k); return r; }
    list(name) { return this.plist(this.off[name][0]); }
    async texture(i) {
      if (this.tex.has(i)) return this.tex.get(i);
      const e = this.list("TXTR")[i], dl = this.u(e + 8), dofs = this.u(e + 24), raw = this.b.subarray(dofs, dofs + dl);
      let c;
      if (raw[0] === 0x89 && raw[1] === 0x50) {
        const bmp = await createImageBitmap(new Blob([raw], { type: "image/png" }));
        c = mkCanvas(bmp.width, bmp.height); c.getContext("2d").drawImage(bmp, 0, 0);
      } else {
        const magic = this.str4(dofs);
        const q = magic === "2zoq" ? qoiDecode(bunzip2(raw.subarray(12))) : magic === "fioq" ? qoiDecode(raw) : null;
        if (!q) throw new Error("지원하지 않는 이미지 형식입니다");
        c = mkCanvas(q.w, q.h); c.getContext("2d").putImageData(new ImageData(q.data, q.w, q.h), 0, 0);
      }
      this.tex.set(i, c); return c;
    }
    tpag(p) {
      if (this.tpagCache.has(p)) return this.tpagCache.get(p);
      const H = (k) => this.h(p + 2 * k);
      const it = { sx: H(0), sy: H(1), sw: H(2), sh: H(3), tx: H(4), ty: H(5), tw: H(6), th: H(7), bw: H(8), bh: H(9), tex: H(10) };
      this.tpagCache.set(p, it); return it;
    }
    async tpagImage(p) {
      const it = this.tpag(p), tex = await this.texture(it.tex);
      const c = mkCanvas(it.bw, it.bh), x = c.getContext("2d"); x.imageSmoothingEnabled = false;
      x.drawImage(tex, it.sx, it.sy, it.sw, it.sh, it.tx, it.ty, it.tw, it.th);
      return c;
    }
  }

  // ---------------- 방 읽기 + 그리기 ----------------
  const HIDE_SPRITES = new Set(["spr_npc_puzzlepiece", "spr_placeholder", "spr_event", "spr_heart", "spr_krisd", "spr_interactable"]);
  const HIDE_OBJ_PREFIX = ["obj_mainchara", "obj_npc_", "obj_marker"];
  const HIDE_OBJ_WORDS = ["camera", "_cam_", "clamp", "marker", "trigger", "collision", "debug", "spawner", "zone"];
  const HIDE_LAYER_WORDS = ["debug", "collision", "camera", "marker", "trigger", "areareferences"];
  class Game {
    constructor(buf) {
      const w = this.w = new Wad(buf);
      this.sprPtr = w.list("SPRT"); this.sprName = this.sprPtr.map(p => w.s(w.u(p)));
      this.objPtr = w.list("OBJT"); this.objName = this.objPtr.map(p => w.s(w.u(p)));
      this.bgPtr = w.list("BGND");
      this.roomPtr = w.list("ROOM"); this.roomName = this.roomPtr.map(p => w.s(w.u(p)));
      this.sprInfo = new Map(); this.frames = new Map();
    }
    sprite(i) {
      if (this.sprInfo.has(i)) return this.sprInfo.get(i);
      const w = this.w, p = this.sprPtr[i];
      if (p === undefined) { const none = { name: null, ox: 0, oy: 0, frames: [] }; this.sprInfo.set(i, none); return none; }  // 빈 칸(-1)
      const info = { name: this.sprName[i], ox: w.i(p + 48), oy: w.i(p + 52), frames: [] };
      let q = p + 56;
      if (w.i(q) === -1) { const ver = w.u(q + 4), typ = w.u(q + 8); q += 20; if (ver >= 2) q += 4; if (ver >= 3) q += 4; if (typ === 0) info.frames = w.plist(q); }
      else info.frames = w.plist(q);
      this.sprInfo.set(i, info); return info;
    }
    async frame(si, fi) {
      const info = this.sprite(si); if (!info.frames.length) return null;
      fi = ((Math.floor(fi || 0) % info.frames.length) + info.frames.length) % info.frames.length;
      const key = si + ":" + fi;
      if (!this.frames.has(key)) this.frames.set(key, await this.w.tpagImage(info.frames[fi]));
      return this.frames.get(key);
    }
    obj(oi) { const w = this.w, p = this.objPtr[oi]; return { name: this.objName[oi], sprite: w.i(p + 4), visible: w.u(p + 8) }; }
    tileset(i) { const w = this.w, p = this.bgPtr[i], q = p + 20; return { tex: w.u(p + 16), tw: w.u(q + 4), th: w.u(q + 8), bx: w.u(q + 12), by: w.u(q + 16), cols: w.u(q + 20) }; }
    room(name) {
      const w = this.w, ri = this.roomName.indexOf(name); if (ri < 0) return null;
      const p = this.roomPtr[ri];
      const R = { name, w: w.u(p + 8), h: w.u(p + 12), bgcolor: w.u(p + 24), drawbg: w.u(p + 28), insts: new Map(), layers: [] };
      for (const ip of w.plist(w.u(p + 48))) R.insts.set(w.u(ip + 12), { x: w.i(ip), y: w.i(ip + 4), obj: w.i(ip + 8), sx: w.f(ip + 20), sy: w.f(ip + 24), frame: w.i(ip + 32), color: w.u(ip + 36), rot: w.f(ip + 40) });
      for (const L of w.plist(w.u(p + 88))) {
        const typ = w.u(L + 8), q = L + 48 + 12 * w.u(L + 44);
        const lay = { name: w.s(w.u(L)), type: typ, depth: w.i(L + 12), xo: w.f(L + 16), yo: w.f(L + 20), visible: w.u(L + 32) };
        if (typ === 1) Object.assign(lay, { bvis: w.u(q), sprite: w.i(q + 8), tileh: w.u(q + 12), tilev: w.u(q + 16), stretch: w.u(q + 20), color: w.u(q + 24), frame: w.f(q + 28) });
        else if (typ === 2) { const n = w.u(q); lay.ids = []; for (let k = 0; k < n; k++) lay.ids.push(w.u(q + 4 + 4 * k)); }
        else if (typ === 3) {
          lay.tiles = w.plist(w.u(q)).map(t => ({ x: w.i(t), y: w.i(t + 4), spr: w.i(t + 8), srcx: w.i(t + 12), srcy: w.i(t + 16), w: w.i(t + 20), h: w.i(t + 24), depth: w.i(t + 28), sx: w.f(t + 36), sy: w.f(t + 40), color: w.u(t + 44) }));
          lay.sprites = w.plist(w.u(q + 4)).map(s => ({ spr: w.i(s + 4), x: w.i(s + 8), y: w.i(s + 12), sx: w.f(s + 16), sy: w.f(s + 20), color: w.u(s + 24), frame: w.f(s + 36), rot: w.f(s + 40) }));
        } else if (typ === 4) {
          const nx = w.u(q + 4), ny = w.u(q + 8); lay.tileset = w.i(q); lay.nx = nx; lay.ny = ny; lay.data = new Uint32Array(nx * ny);
          for (let k = 0; k < nx * ny; k++) lay.data[k] = w.u(q + 12 + 4 * k);
        }
        R.layers.push(lay);
      }
      return R;
    }
    hidden(ob) {
      if (!ob.visible || ob.sprite < 0) return true;
      if (HIDE_SPRITES.has(this.sprName[ob.sprite])) return true;
      if (this.sprName[ob.sprite].startsWith("spr_debug")) return true;
      const ln = ob.name.toLowerCase(); if (HIDE_OBJ_WORDS.some(k => ln.includes(k))) return true;
      return HIDE_OBJ_PREFIX.some(p => ob.name.startsWith(p)) && this.sprName[ob.sprite] !== "spr_npc_sign";   // 표지판은 보입니다
    }
    async render(R, hideLayers, draws) {
      const can = mkCanvas(R.w, R.h), x = can.getContext("2d"); x.imageSmoothingEnabled = false;
      const bc = R.bgcolor; x.fillStyle = R.drawbg ? `rgb(${bc & 255},${(bc >> 8) & 255},${(bc >> 16) & 255})` : "#000"; x.fillRect(0, 0, R.w, R.h);
      const layers = [...R.layers].sort((a, b) => b.depth - a.depth);
      // 오브젝트 코드가 숫자로 그리는 배경(조립 설명서에 이름과 자리만 있습니다): 배경 레이어들 바로 위에
      let drawn = false;
      const putDraws = async () => {
        drawn = true;
        for (const d of draws || []) {
          const si = this.sprName.indexOf(d.spr); if (si < 0) continue;
          const fr = await this.frame(si, 0); if (fr) place(x, fr, d.x, d.y, d.sx, d.sy, 0, 0, 0);
        }
      };
      for (const L of layers) {
        if (!L.visible) continue;
        if (L.type !== 1 && !drawn) await putDraws();
        const lnm = (L.name || "").toLowerCase();
        if ((hideLayers && hideLayers.includes(L.name)) || HIDE_LAYER_WORDS.some(k => lnm.includes(k))) continue;
        if (L.type === 1) {
          if (!L.bvis) continue;
          if (L.sprite < 0) { const a = (L.color >>> 24) & 255; if (a) { x.fillStyle = `rgba(${L.color & 255},${(L.color >> 8) & 255},${(L.color >> 16) & 255},${a / 255})`; x.fillRect(0, 0, R.w, R.h); } continue; }
          const fr = tint(await this.frame(L.sprite, L.frame), L.color); if (!fr) continue;
          if (L.stretch) { x.drawImage(fr, 0, 0, R.w, R.h); continue; }
          const xs = L.tileh ? range(((L.xo % fr.width) + fr.width) % fr.width - fr.width, R.w, fr.width) : [L.xo | 0];
          const ys = L.tilev ? range(((L.yo % fr.height) + fr.height) % fr.height - fr.height, R.h, fr.height) : [L.yo | 0];
          for (const yy of ys) for (const xx of xs) x.drawImage(fr, xx, yy);
        } else if (L.type === 3) {
          for (const t of [...L.tiles].sort((a, b) => b.depth - a.depth)) {
            const fr = await this.frame(t.spr, 0); if (!fr) continue;
            const pc = mkCanvas(t.w, t.h); pc.getContext("2d").drawImage(fr, t.srcx, t.srcy, t.w, t.h, 0, 0, t.w, t.h);
            place(x, tint(pc, t.color), t.x, t.y, t.sx, t.sy, 0, 0, 0);
          }
          for (const s of L.sprites) { const info = this.sprite(s.spr), fr = await this.frame(s.spr, s.frame); if (fr) place(x, tint(fr, s.color), s.x, s.y, s.sx, s.sy, info.ox, info.oy, s.rot); }
        } else if (L.type === 4) {
          if (L.tileset < 0) continue;
          const ts = this.tileset(L.tileset), img = await this.w.tpagImage(ts.tex);
          for (let k = 0; k < L.data.length; k++) {
            const v = L.data[k], tid = v & 0x7FFFF; if (tid === 0 || v === 0xFFFFFFFF) continue;
            const px = (tid % ts.cols) * (ts.tw + 2 * ts.bx) + ts.bx, py = Math.floor(tid / ts.cols) * (ts.th + 2 * ts.by) + ts.by;
            const dx = (L.xo | 0) + (k % L.nx) * ts.tw, dy = (L.yo | 0) + Math.floor(k / L.nx) * ts.th;
            if (v & 0x70000000) {
              x.save(); x.translate(dx + ts.tw / 2, dy + ts.th / 2);
              if (v & 0x40000000) x.rotate(Math.PI / 2);
              x.scale(v & 0x10000000 ? -1 : 1, v & 0x20000000 ? -1 : 1);
              x.drawImage(img, px, py, ts.tw, ts.th, -ts.tw / 2, -ts.th / 2, ts.tw, ts.th); x.restore();
            } else x.drawImage(img, px, py, ts.tw, ts.th, dx, dy, ts.tw, ts.th);
          }
        } else if (L.type === 2) {
          for (const id of L.ids) {
            const ins = R.insts.get(id); if (!ins || ins.obj < 0) continue;
            const ob = this.obj(ins.obj); if (this.hidden(ob)) continue;
            const info = this.sprite(ob.sprite), fr = await this.frame(ob.sprite, Math.max(0, ins.frame));
            if (fr) place(x, tint(fr, ins.color), ins.x, ins.y, ins.sx, ins.sy, info.ox, info.oy, ins.rot);
          }
        }
      }
      if (!drawn) await putDraws();
      return can;
    }
  }
  const range = (a, b, s) => { const r = []; for (let v = a; v < b; v += s) r.push(v); return r; };
  function tint(c, color) {
    if (!c) return c; const rgb = color & 0xFFFFFF; if (rgb === 0xFFFFFF) return c;
    const t = mkCanvas(c.width, c.height), x = t.getContext("2d");
    x.drawImage(c, 0, 0); x.globalCompositeOperation = "multiply"; x.fillStyle = `rgb(${rgb & 255},${(rgb >> 8) & 255},${(rgb >> 16) & 255})`; x.fillRect(0, 0, t.width, t.height);
    x.globalCompositeOperation = "destination-in"; x.drawImage(c, 0, 0); return t;
  }
  function place(x, im, px, py, sxv, syv, ox, oy, rot) {
    if (!im) return;
    x.save(); x.translate(Math.round(px), Math.round(py));
    if (rot && Math.abs(rot) > 0.01) x.rotate(-rot * Math.PI / 180);   // 게임메이커는 반시계
    x.scale(sxv, syv); x.drawImage(im, -ox, -oy); x.restore();
  }

  // 조립 설명서대로 지도 만들기 (방 바깥 검은 여백은 투명하게)
  async function assemble(game, recipe, onProgress) {
    const map = mkCanvas(recipe.size[0], recipe.size[1]), mx = map.getContext("2d");
    let k = 0;
    for (const it of recipe.rooms) {
      const R = game.room(it.room); k++;
      if (onProgress) onProgress(k, recipe.rooms.length, it.room);
      if (!R) continue;
      const rc = await game.render(R);
      const [cx, cy, w, h] = it.crop;
      const piece = rc.getContext("2d").getImageData(cx, cy, w, h), d = piece.data;
      for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) <= 8) d[i + 3] = 0;
      const pc = mkCanvas(w, h); pc.getContext("2d").putImageData(piece, 0, 0);
      mx.drawImage(pc, it.x + cx, it.y + cy);
      await new Promise(r => setTimeout(r, 0));
    }
    return map;
  }

  // 방마다 따로 그린 조각들: 큰 지도도 한 장짜리 거대한 그림을 만들지 않습니다
  async function pieces(game, recipe, onProgress) {
    const out = [];
    for (const it of recipe.rooms) {
      const R = game.room(it.room);
      if (onProgress) onProgress(it.room);
      if (!R) continue;
      const rc = await game.render(R, recipe.hide, it.draws);
      const [cx, cy, w, h] = it.crop;
      const piece = rc.getContext("2d").getImageData(cx, cy, w, h), d = piece.data;
      for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) <= 8) d[i + 3] = 0;
      const pc = mkCanvas(w, h); pc.getContext("2d").putImageData(piece, 0, 0);
      out.push({ x: it.x + cx, y: it.y + cy, img: pc });
      await new Promise(r => setTimeout(r, 0));
    }
    return out;
  }

  window.DRMap = { bunzip2, qoiDecode, Wad, Game, assemble, pieces };
})();
