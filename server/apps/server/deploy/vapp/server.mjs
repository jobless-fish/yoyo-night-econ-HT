// yoyo-vercel-app(Vite 화면 + Vercel 함수)을 EC2에서 돌리는 얇은 어댑터.
// - /api/open/*  → 그 브랜치의 api/open/*.js 핸들러를 Vercel 방식(req.query·req.body·res.status().json())으로 실행
// - /api/*       → vercel.json과 같은 업스트림(jaricall Lambda)으로 프록시
// - 나머지       → dist/client 정적 파일, 없으면 index.html (SPA)
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = process.env.VAPP_ROOT ?? "/app";
const client = join(root, "dist/client");
const port = Number(process.env.PORT ?? "3001");
const vercel = JSON.parse(await readFile(join(root, "vercel.json"), "utf8"));
const upstream = process.env.VAPP_API_UPSTREAM ??
  new URL(vercel.rewrites.find(r => r.source === "/api/:path*").destination.replace("/api/:path*", "")).origin;
const handlers = new Map();
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm", ".traineddata": "application/octet-stream", ".gz": "application/gzip" };

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 6_000_000) throw Object.assign(new Error("too large"), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function vercelResponse(res) {
  res.status = code => { res.statusCode = code; return res; };
  res.json = value => {
    if (!res.headersSent) res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify(value));
    return res;
  };
  res.send = value => { res.end(typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value)); return res; };
  return res;
}

async function openApi(req, res, url) {
  const name = url.pathname.slice("/api/open/".length);
  if (!/^[a-z]+$/.test(name)) return vercelResponse(res).status(404).json({ error: "not_found" });
  if (!handlers.has(name)) {
    try { handlers.set(name, (await import(join(root, "api/open", `${name}.js`))).default); }
    catch { return vercelResponse(res).status(404).json({ error: "not_found" }); }
  }
  const raw = req.method === "GET" || req.method === "HEAD" ? Buffer.alloc(0) : await body(req);
  req.query = Object.fromEntries(url.searchParams);
  const text = raw.toString("utf8");
  try { req.body = req.headers["content-type"]?.includes("json") && text ? JSON.parse(text) : text; } catch { req.body = text; }
  await handlers.get(name)(req, vercelResponse(res));
}

async function proxy(req, res, url) {
  const headers = { ...req.headers };
  for (const h of ["host", "connection", "content-length", "transfer-encoding", "accept-encoding"]) delete headers[h];
  const raw = req.method === "GET" || req.method === "HEAD" ? undefined : await body(req);
  const reply = await fetch(upstream + url.pathname + url.search, { method: req.method, headers, body: raw, redirect: "manual" });
  const out = {};
  reply.headers.forEach((value, key) => { if (!["content-encoding", "content-length", "transfer-encoding", "connection", "set-cookie"].includes(key)) out[key] = value; });
  const cookies = reply.headers.getSetCookie?.() ?? [];
  if (cookies.length) out["set-cookie"] = cookies;
  res.writeHead(reply.status, out);
  res.end(Buffer.from(await reply.arrayBuffer()));
}

async function staticFile(req, res, url) {
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  let file = join(client, path);
  if (!file.startsWith(client)) file = join(client, "index.html");
  try { if ((await stat(file)).isDirectory()) file = join(file, "index.html"); await stat(file); }
  catch { file = join(client, "index.html"); }
  const data = await readFile(file);
  const ext = extname(file);
  res.writeHead(200, { "content-type": types[ext] ?? "application/octet-stream",
    "cache-control": ext === ".html" ? "no-cache" : "public, max-age=3600", "x-content-type-options": "nosniff" });
  res.end(req.method === "HEAD" ? undefined : data);
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://vapp");
  try {
    if (url.pathname === "/health") return vercelResponse(res).json({ status: "ok" });
    if (url.pathname.startsWith("/api/open/")) return await openApi(req, res, url);
    if (url.pathname.startsWith("/api/")) return await proxy(req, res, url);
    if (req.method === "GET" || req.method === "HEAD") return await staticFile(req, res, url);
    vercelResponse(res).status(405).json({ error: "method_not_allowed" });
  } catch (error) {
    console.error("vapp request failed", url.pathname, error?.name ?? "unknown");
    if (!res.headersSent) vercelResponse(res).status(error?.status ?? 502).json({ error: "upstream_failed" });
    else res.end();
  }
}).listen(port, "0.0.0.0", () => console.info(`yoyo-vercel-app on :${port}, api upstream ${upstream}`));
