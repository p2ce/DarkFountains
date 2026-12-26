// 가설 연구소: GitHub 사이트에서 claude.ai 저장소 대신 Supabase를 쓰게 해 주는 연결 파일
// 사이트 코드는 window.claude.use("db" | "user" | "assets")만 부르므로, 같은 모양의 기능을 Supabase로 만들어 끼워 넣습니다.
// claude.ai 아티팩트 안에서는 이 파일을 넣지 않습니다.
(() => {
  if (window.claude) return;
  const URL_ = "https://dcxdqwkncvilrwbcdbzr.supabase.co";
  const KEY = "sb_publishable_R0iReOmuyPEl_pPeyY3mQw_ekQBApZO"; // 공개용 키라 사이트에 들어가도 괜찮습니다
  const BUCKET = "uploads";
  const sb = window.supabase.createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  const storagePrefix = `${URL_}/storage/v1/object/public/${BUCKET}/`;

  const err = (e) => {
    const m = (e && e.message) || "";
    const x = new Error(m || "저장하지 못했습니다.");
    if (e && (e.code === "42501" || /row-level security|permission/i.test(m))) x.code = "permission_denied";
    else if (/너무 빨리|오늘은 더/.test(m)) { x.code = "rate_limited"; x.userMessage = m; }
    else if (/size|too large|check constraint/i.test(m)) x.code = "too_large";
    return x;
  };
  const lastSeg = (p) => p.slice(p.lastIndexOf("/") + 1);
  const parentOf = (p) => p.slice(0, p.lastIndexOf("/"));
  const snapDoc = (path, row) => ({ id: lastSeg(path), exists: !!row, data: () => (row ? row.data : undefined), ref: { path }, metadata: { hasPendingWrites: false, fromCache: false } });
  const randId = () => { const a = new Uint8Array(15); crypto.getRandomValues(a); return Array.from(a, b => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("").slice(0, 20); };

  // ---------- 실시간: 표 하나를 듣고 경로별로 나눠 줍니다 ----------
  const docSubs = new Map();   // path -> Set(fn)
  const colSubs = new Map();   // parent -> Set({ rows: Map, fn })
  let channel = null;
  function startRealtime() {
    if (channel) return;
    channel = sb.channel("docs-all").on("postgres_changes", { event: "*", schema: "public", table: "docs" }, (ev) => {
      const row = ev.eventType === "DELETE" ? null : ev.new;
      const path = (ev.new && ev.new.path) || (ev.old && ev.old.path); if (!path) return;
      (docSubs.get(path) || []).forEach(fn => fn(snapDoc(path, row)));
      (colSubs.get(parentOf(path)) || []).forEach(sub => { if (row) sub.rows.set(path, row); else sub.rows.delete(path); sub.emit(); });
    }).subscribe((status) => { if (status === "SUBSCRIBED") refetchAll(); });
  }
  // 편지와 신고는 관리자도 표에서 바로 못 읽고, 접속 기록을 남기는 함수를 거쳐 읽습니다
  const ADMIN_READ = new Set(["letters", "chatreports"]);
  const viaAdmin = async (path) => {
    if (!ADMIN_READ.has(path.split("/")[0])) return false;
    const m = meCache || await loadMe(); return !!(m && m.isOwner && path.split("/")[1] !== m.id);
  };
  async function fetchCol(parent) {
    if (await viaAdmin(parent + "/_")) {
      const { data, error } = await sb.rpc("admin_list", { parent_path: parent });
      if (error) throw err(error); return data || [];
    }
    const out = []; let from = 0;
    for (;;) {
      const { data, error } = await sb.from("docs").select("path,data").eq("parent", parent).range(from, from + 999);
      if (error) throw err(error);
      out.push(...data); if (data.length < 1000) return out; from += 1000;
    }
  }
  async function fetchDoc(path) {
    if (await viaAdmin(path)) {
      const { data, error } = await sb.rpc("admin_get", { p: path });
      if (error) throw err(error); return data == null ? null : { path, data };
    }
    const { data, error } = await sb.from("docs").select("path,data").eq("path", path).maybeSingle();
    if (error) throw err(error); return data;
  }
  function refetchAll() {
    colSubs.forEach((subs, parent) => fetchCol(parent).then(rows => subs.forEach(sub => { sub.rows = new Map(rows.map(r => [r.path, r])); sub.emit(); })).catch(() => {}));
    docSubs.forEach((fns, path) => fetchDoc(path).then(r => fns.forEach(fn => fn(snapDoc(path, r)))).catch(() => {}));
  }

  // ---------- 저장소 (claude db와 같은 모양) ----------
  function doc(path) {
    return {
      id: lastSeg(path), path,
      async get() { return snapDoc(path, await fetchDoc(path)); },
      async set(v) {
        if (await viaAdmin(path)) { const { error } = await sb.rpc("admin_set", { p: path, v }); if (error) throw err(error); return; }
        const { error } = await sb.from("docs").upsert({ path, data: v }, { onConflict: "path" }); if (error) throw err(error); },
      async update(v) { const { error } = await sb.rpc("doc_merge", { p: path, patch: v }); if (error) throw err(error); },
      async delete() { const { error } = await sb.from("docs").delete().eq("path", path); if (error) throw err(error); },
      onSnapshot(fn, onErr) {
        startRealtime();
        if (!docSubs.has(path)) docSubs.set(path, new Set()); docSubs.get(path).add(fn);
        fetchDoc(path).then(r => fn(snapDoc(path, r))).catch(e => onErr && onErr(e));
        return () => docSubs.get(path).delete(fn);
      },
    };
  }
  function collection(parent) {
    return {
      path: parent,
      doc: (k) => doc(`${parent}/${k}`),
      async add(v) { const id = randId(); await doc(`${parent}/${id}`).set(v); return { id, path: `${parent}/${id}` }; },
      onSnapshot(fn, onErr) {
        startRealtime();
        const sub = { rows: new Map(), emit: () => fn({ docs: [...sub.rows.values()].map(r => snapDoc(r.path, r)), metadata: { fromCache: false } }) };
        if (!colSubs.has(parent)) colSubs.set(parent, new Set()); colSubs.get(parent).add(sub);
        fetchCol(parent).then(rows => { sub.rows = new Map(rows.map(r => [r.path, r])); sub.emit(); }).catch(e => onErr && onErr(e));
        return () => colSubs.get(parent).delete(sub);
      },
    };
  }
  const db = { doc, collection };

  // ---------- 로그인한 사람 ----------
  let meCache = null;
  async function loadMe() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return null;
    const { data: p } = await sb.from("profiles").select("nickname,is_admin").eq("id", session.user.id).maybeSingle();
    const guest = !!session.user.is_anonymous;
    meCache = { id: session.user.id, name: guest ? "익명 연구원" : (p && p.nickname) || "연구원", avatarUrl: null, isOwner: !guest && !!(p && p.is_admin), email: session.user.email, isGuest: guest };
    // 관리자가 로그인하면 접속 기록을 남깁니다 (탭마다 한 번)
    if (meCache.isOwner && sessionStorage.getItem("adminLogged") !== session.user.id) {
      sb.rpc("admin_log_login").then(({ error }) => { if (!error) sessionStorage.setItem("adminLogged", session.user.id); });
    }
    return meCache;
  }
  const profCache = {};
  const user = {
    async me() { return meCache || (await loadMe()) || { id: null, name: "", isOwner: false }; },
    async id() { const m = meCache || await loadMe(); return m ? m.id : null; },
    async isOwner() { const m = meCache || await loadMe(); return !!(m && m.isOwner); },
    async canEdit() { return this.isOwner(); },
    async can() { const m = meCache || await loadMe(); return !!m; },
    async profiles(ids) {
      const need = [...new Set(ids)].filter(i => i && !(i in profCache) && /^[0-9a-f-]{36}$/.test(i));
      if (need.length) {
        const { data } = await sb.from("profiles").select("id,nickname").in("id", need);
        need.forEach(i => { profCache[i] = { id: i, name: "" }; });
        (data || []).forEach(p => { profCache[p.id] = { id: p.id, name: p.nickname || "" }; });
      }
      const out = {}; ids.forEach(i => { out[i] = profCache[i] || { id: i, name: "" }; }); return out;
    },
  };

  // ---------- 사진 올리기 ----------
  const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
  const assets = {
    async upload(blob) {
      const m = meCache || await loadMe(); if (!m) { const e = new Error("로그인이 필요합니다."); e.code = "not_granted"; throw e; }
      const type = blob.type || "image/png"; if (!EXT[type]) { const e = new Error("사진(png, jpg, webp, gif)만 올릴 수 있습니다."); e.code = "unsupported_type"; throw e; }
      const name = `${m.id}/${Date.now().toString(36)}${randId().slice(0, 8)}.${EXT[type]}`;
      const { error } = await sb.storage.from(BUCKET).upload(name, blob, { contentType: type, upsert: false });
      if (error) throw err(error);
      return { id: name, url: storagePrefix + name, sizeBytes: blob.size, contentType: type };
    },
    async delete(id) { const { error } = await sb.storage.from(BUCKET).remove([id]); if (error) throw err(error); },
  };

  // ---------- 보안 확인 (Cloudflare Turnstile) ----------
  // 사이트 키는 공개해도 되는 값입니다. 비밀 키는 Supabase 대시보드에만 넣습니다.
  const TURNSTILE_SITEKEY = "0x4AAAAAAHBTq6TwVnHhjJy_";
  let tsLoad = null;
  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!tsLoad) tsLoad = new Promise((ok, no) => {
      const sc = document.createElement("script");
      sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; sc.async = true;
      sc.onload = () => ok(window.turnstile); sc.onerror = () => { tsLoad = null; no(new Error("보안 확인을 불러오지 못했습니다.")); };
      document.head.append(sc);
    });
    return tsLoad;
  }

  // ---------- 가입, 로그인, 로그아웃, 탈퇴 (사이트의 로그인 창이 부릅니다) ----------
  const back = () => location.origin + location.pathname;
  window.SUPA = {
    storagePrefix,
    // host 칸에 보안 확인을 띄웁니다. token()은 통과하면 값을, 아니면 ""를 돌려줍니다. 토큰은 한 번만 쓸 수 있어서 쓰고 나면 reset()합니다.
    async captcha(host, hooks) {
      if (!TURNSTILE_SITEKEY) throw new Error("보안 확인이 아직 설정되지 않았습니다.");
      const ts = await loadTurnstile();
      let tok = "";
      const wid = ts.render(host, { sitekey: TURNSTILE_SITEKEY, language: "ko", theme: "auto", appearance: "always",
        callback: (t) => { tok = t; hooks && hooks.onPass && hooks.onPass(); }, "expired-callback": () => { tok = ""; hooks && hooks.onExpire && hooks.onExpire(); }, "error-callback": () => { tok = ""; } });
      return { token: () => tok, reset: () => { tok = ""; ts.reset(wid); } };
    },
    async signInGuest({ captchaToken }) {
      const { error } = await sb.auth.signInAnonymously({ options: { captchaToken } });
      if (error) throw err(error);
    },
    async signUp({ email, password, nickname, captchaToken }) {
      const { error } = await sb.auth.signUp({ email, password, options: { data: { nickname, agree: "yes" }, emailRedirectTo: back(), captchaToken } });
      if (error) throw err(error);
    },
    async signIn({ email, password, captchaToken }) {
      const { error } = await sb.auth.signInWithPassword({ email, password, options: { captchaToken } });
      if (error) throw err(error);
    },
    async signOut() { await sb.auth.signOut(); },
    async resetPassword(email, captchaToken) { const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: back(), captchaToken }); if (error) throw err(error); },
    async setNickname(nickname) {
      const m = meCache || await loadMe(); if (!m) return;
      const { error } = await sb.from("profiles").update({ nickname }).eq("id", m.id); if (error) throw err(error);
      m.name = nickname;
    },
    async deleteAccount() {
      const m = meCache || await loadMe(); if (!m) return;
      // 올린 사진부터 지웁니다
      for (;;) {
        const { data } = await sb.storage.from(BUCKET).list(m.id, { limit: 100 });
        if (!data || !data.length) break;
        await sb.storage.from(BUCKET).remove(data.map(f => `${m.id}/${f.name}`));
        if (data.length < 100) break;
      }
      const { error } = await sb.rpc("delete_my_account"); if (error) throw err(error);
      await sb.auth.signOut();
    },
  };
  // 다른 탭에서 로그인하거나 로그아웃하면 새로 고칩니다
  sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_IN" && !meCache && document.readyState === "complete") location.reload(); if (ev === "SIGNED_OUT" && meCache) location.reload(); });

  window.claude = { use: async (n) => (n === "db" ? db : n === "user" ? user : n === "assets" ? assets : null) };
})();
