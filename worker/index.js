/*
 * Bay State Foods & Liquors on Cloudflare: serves the site and a small API for the owner portal.
 *
 *   GET  /api/catalog        the catalog and site settings, for every visitor
 *   PUT  /api/catalog        save the catalog (owner only)
 *   PUT  /api/settings       change site settings, e.g. { showPrices: true } (owner only)
 *   POST /api/photos         upload a product photo (owner only), returns its /photos/... address
 *   GET  /photos/<key>       a saved product photo
 *   GET  /api/me             is this browser signed in as the owner?
 *   POST /api/login          sign in with the owner password (secret OWNER_PASSWORD)
 *   POST /api/logout         sign out
 *
 * Data lives in a Cloudflare D1 database (binding DB). Tables are created on first use.
 * Everything else (index.html, css, js, images) is served as static files.
 */
const COOKIE = "baystate_owner";
const SESSION_DAYS = 30;
const MAX_CATALOG = 2_000_000; // bytes of JSON
const MAX_PHOTO = 1_500_000;   // bytes per photo (D1 rows are capped at 2 MB)
const PHOTO_TYPES = { "image/jpeg": 1, "image/png": 1, "image/webp": 1 };

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const fail = (status, error) => json({ error }, status);

const enc = new TextEncoder();
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hmacKey = secret => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
const hmac = async (secret, msg) => crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(msg));
const sameBytes = (a, b) => a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);

/* the session is "<expiry>.<signature>", signed with a key made from the password, so changing the password signs everyone out */
const sessionSecret = env => "baystate-session:" + env.OWNER_PASSWORD;
const makeSession = async env => {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  return exp + "." + b64url(await hmac(sessionSecret(env), "owner:" + exp));
};
const isOwner = async (req, env) => {
  if (!env.OWNER_PASSWORD) return false;
  const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]+)"));
  if (!m) return false;
  const [exp, sig] = m[1].split(".");
  if (!exp || !sig || !(Number(exp) > Date.now())) return false;
  const want = b64url(await hmac(sessionSecret(env), "owner:" + exp));
  return sameBytes(enc.encode(want), enc.encode(sig));
};
const cookie = (req, value, maxAge) => {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
};

let tablesReady = false;
const ready = async env => {
  if (tablesReady) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS catalog (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS photos (key TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL)")
  ]);
  tablesReady = true;
};

/* a saved catalog must be a list of products with an id and a name; photos must be uploaded first, not inlined */
const checkItems = items => {
  if (!Array.isArray(items)) return "items must be a list";
  for (const it of items) {
    if (!it || typeof it !== "object" || typeof it.id !== "string" || typeof it.name !== "string") return "every product needs an id and a name";
    if (typeof it.photo === "string" && it.photo.startsWith("data:")) return "upload photos before saving";
  }
  return "";
};

/* writes must come from the site itself: a custom header that other sites can't send without permission */
const fromSite = req => req.headers.get("x-store") === "1";

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname, method = req.method;

    if (path.startsWith("/photos/")) {
      if (method !== "GET" && method !== "HEAD") return fail(405, "method not allowed");
      await ready(env);
      const row = await env.DB.prepare("SELECT type, data FROM photos WHERE key = ?").bind(path.slice(8)).first();
      if (!row) return new Response("Not found", { status: 404 });
      return new Response(new Uint8Array(row.data), { headers: { "content-type": row.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
    }

    if (!path.startsWith("/api/")) return env.ASSETS.fetch(req);
    if (!env.DB) return fail(500, "The DB database binding is missing. See SETUP-CLOUDFLARE.md.");
    await ready(env);

    if (path === "/api/catalog" && method === "GET") {
      const [cat, set] = await env.DB.batch([
        env.DB.prepare("SELECT data, version FROM catalog WHERE id = 1"),
        env.DB.prepare("SELECT key, value FROM settings")
      ]);
      const row = cat.results[0], saved = Object.fromEntries(set.results.map(r => [r.key, JSON.parse(r.value)]));
      const settings = { showPrices: saved.showPrices === true };
      return json(row ? { items: JSON.parse(row.data), version: row.version, settings } : { items: null, version: 0, settings });
    }

    if (path === "/api/me" && method === "GET") return json({ owner: await isOwner(req, env), ready: !!env.OWNER_PASSWORD });

    if (path === "/api/login" && method === "POST") {
      if (!fromSite(req)) return fail(403, "forbidden");
      if (!env.OWNER_PASSWORD) return fail(503, "No owner password is set yet. See SETUP-CLOUDFLARE.md.");
      let password = "";
      try { password = String((await req.json()).password || ""); } catch (e) {}
      const ok = sameBytes(await hmac("baystate-login", password), await hmac("baystate-login", env.OWNER_PASSWORD));
      if (!ok) {
        await new Promise(r => setTimeout(r, 1000)); // slows down guessing
        return fail(401, "That password isn't right.");
      }
      return json({ owner: true }, 200, { "set-cookie": cookie(req, await makeSession(env), SESSION_DAYS * 86400) });
    }

    if (path === "/api/logout" && method === "POST") {
      if (!fromSite(req)) return fail(403, "forbidden");
      return json({ owner: false }, 200, { "set-cookie": cookie(req, "", 0) });
    }

    /* everything below is for the signed-in owner only */
    if (!fromSite(req)) return fail(403, "forbidden");
    if (!(await isOwner(req, env))) return fail(401, "Please sign in again.");

    if (path === "/api/catalog" && method === "PUT") {
      const text = await req.text();
      if (text.length > MAX_CATALOG) return fail(413, "The catalog is too large.");
      let body;
      try { body = JSON.parse(text); } catch (e) { return fail(400, "bad JSON"); }
      const bad = checkItems(body && body.items);
      if (bad) return fail(400, bad);
      /* only saves on top of the version this page loaded; otherwise someone saved from another device, and their changes stay */
      const v = Number(body.version), now = new Date().toISOString(), data = JSON.stringify(body.items);
      if (!Number.isInteger(v) || v < 0) return fail(400, "bad version");
      const res = v === 0
        ? await env.DB.prepare("INSERT INTO catalog (id, data, version, updated_at) VALUES (1, ?, 1, ?) ON CONFLICT(id) DO NOTHING").bind(data, now).run()
        : await env.DB.prepare("UPDATE catalog SET data = ?, version = version + 1, updated_at = ? WHERE id = 1 AND version = ?").bind(data, now, v).run();
      if (!res.meta.changes) return fail(409, "The catalog was changed somewhere else. Reload to get the latest.");
      const next = v + 1;
      return json({ version: next });
    }

    if (path === "/api/settings" && method === "PUT") {
      let body;
      try { body = await req.json(); } catch (e) { return fail(400, "bad JSON"); }
      if (!body || typeof body.showPrices !== "boolean") return fail(400, "showPrices must be true or false");
      await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('showPrices', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(JSON.stringify(body.showPrices)).run();
      return json({ settings: { showPrices: body.showPrices } });
    }

    if (path === "/api/photos" && method === "POST") {
      const type = (req.headers.get("content-type") || "").split(";")[0].trim();
      if (!PHOTO_TYPES[type]) return fail(415, "Use a JPG, PNG or WebP photo.");
      const data = await req.arrayBuffer();
      if (!data.byteLength) return fail(400, "The photo is empty.");
      if (data.byteLength > MAX_PHOTO) return fail(413, "That photo is too large.");
      const key = crypto.randomUUID() + "." + type.split("/")[1].replace("jpeg", "jpg");
      await env.DB.prepare("INSERT INTO photos (key, type, data, created_at) VALUES (?, ?, ?, ?)").bind(key, type, data, new Date().toISOString()).run();
      return json({ url: "/photos/" + key }, 201);
    }

    return fail(404, "not found");
  }
};
