import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { api, onboardingApi, openDataApi } from "../../../packages/contracts/index.ts";
import { createMatchingRepository } from "./matching/repository.ts";
import { json, matchingRoutes } from "./matching/routes.ts";
import { createOpenDataProviders } from "./opendata/providers.ts";
import { openDataRoutes } from "./opendata/routes.ts";
import { onboardingRoutes } from "./onboarding/routes.ts";
import { createLegacy, isLegacyPath } from "./legacy/index.ts";
import { createSessionSigner } from "./session/routes.ts";
import { yoringChatPath, yoringRoutes } from "./yoring/routes.ts";

const port = Number(process.env.PORT ?? "3000");
const host = process.env.HOST ?? "127.0.0.1";
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");

const publicOrigin = process.env.PUBLIC_ORIGIN ? new URL(process.env.PUBLIC_ORIGIN).origin : undefined;
const external = !["localhost", "127.0.0.1", "::1"].includes(host);
if (external && (process.env.YOYO_PUBLIC_DEMO !== "1" || !publicOrigin?.startsWith("https://") ||
    !process.env.YOYO_SESSION_KEY || Buffer.byteLength(process.env.YOYO_SESSION_KEY) < 32)) {
  throw new Error("Public demo requires YOYO_PUBLIC_DEMO=1, an HTTPS PUBLIC_ORIGIN, and a strong session key");
}
const key = process.env.YOYO_SESSION_KEY ? Buffer.from(process.env.YOYO_SESSION_KEY) : randomBytes(32);
const signer = createSessionSigner(key, Boolean(publicOrigin?.startsWith("https://")));
const repository = await createMatchingRepository(process.env.DATABASE_URL);
const legacy = await createLegacy(process.env.DATABASE_URL);
const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });

function changed() {
  for (const socket of sockets.clients) {
    if (socket.readyState === WebSocket.OPEN) socket.send("snapshot.changed");
  }
}

const route = matchingRoutes(repository, signer, changed, publicOrigin);
const provider = createOpenDataProviders({
  seoulKey: process.env.SEOUL_OPEN_DATA_KEY,
  seoulBase: process.env.SEOUL_CITYDATA_BASE_URL,
  permitKey: process.env.MOIS_RESTAURANT_API_KEY,
  ntsKey: process.env.NTS_BUSINESS_STATUS_API_KEY,
  allowLiveChecks: !external && !publicOrigin,
});
const openData = openDataRoutes(provider, signer, publicOrigin);
const onboarding = onboardingRoutes(repository, provider, signer, publicOrigin);
const yoring = yoringRoutes({ apiKey: process.env.ANTHROPIC_API_KEY, model: process.env.YORING_MODEL });
const onboardingPaths = new Set<string>(Object.values(onboardingApi));
const openDataPaths = new Set<string>(Object.values(openDataApi));
const webRoot = new URL("../../web/node_modules/.yoyo-dist/", import.meta.url);
const pages = new Set(["/", "/guest", "/owner", "/admin", "/onboarding"]);
const assetTypes: Record<string, string> = {
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
};
const server = createServer(async (request, response) => {
  const path = (request.url ?? "/").split("?")[0];
  if (request.method === "GET" && path === "/health") return json(response, 200, { status: "ok" });
  if (openDataPaths.has(path)) return openData(request, response, path);
  if (onboardingPaths.has(path)) return onboarding(request, response, path);
  // 자리콜(jaricall) API — v.<도메인> 화면이 쓴다. main의 /api 경로와 겹치지 않는다.
  if (isLegacyPath(path)) return legacy.serve(request, response, path);
  if (path === yoringChatPath) return yoring(request, response);
  if (path.startsWith("/api/")) {
    const owner = request.method === "POST" ? signer.read(request) : undefined;
    if (owner?.role === "owner" && (path === api.offers || path.endsWith("/seat"))) {
      const scoped = matchingRoutes({
        ...repository,
        publish: input => repository.publish(input, owner.id),
        seat: id => repository.seat(id, owner.id),
      }, signer, changed, publicOrigin);
      return scoped(request, response, path);
    }
    return route(request, response, path);
  }
  if (request.method === "GET" || request.method === "HEAD") {
    const asset = /^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.exec(path);
    const relative = pages.has(path) ? "index.html" : asset && path.slice(1);
    if (relative) {
      try {
        const file = await readFile(new URL(relative, webRoot));
        response.writeHead(200, {
          "Content-Type": asset ? assetTypes[asset[1]] : "text/html; charset=utf-8",
          "Cache-Control": asset ? "public, max-age=31536000, immutable" : "no-cache",
          "X-Content-Type-Options": "nosniff",
        });
        response.end(request.method === "HEAD" ? undefined : file);
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          console.error("Could not read web build");
          return json(response, 500, { status: "build_unavailable" });
        }
      }
    }
  }
  json(response, 404, { status: "not_found" });
});

server.on("upgrade", (request, socket, head) => {
  const origin = publicOrigin ?? `http://${request.headers.host}`;
  const [path, search] = (request.url ?? "").split("?");
  const role = new URLSearchParams(search).get("role");
  if (path !== api.ws || request.headers.origin !== origin || !signer.read(request, role)) {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    return;
  }
  sockets.handleUpgrade(request, socket, head, ws => {
    sockets.emit("connection", ws, request);
    ws.on("error", () => ws.terminate());
    // Server uses this channel to invalidate snapshots only. Clients have no write operations over WS.
    ws.on("message", () => ws.close(1008, "Read-only connection"));
  });
});

let ticking = false;
const timer = setInterval(async () => {
  if (ticking) return;
  ticking = true;
  try {
    if (await repository.advanceTime()) changed();
  } catch (error) {
    console.error("Matching timer failed", error instanceof Error ? error.name : "unknown");
  } finally {
    ticking = false;
  }
}, 1000);
const live = new WeakSet<WebSocket>();
sockets.on("connection", ws => {
  live.add(ws);
  ws.on("pong", () => live.add(ws));
});
// noServer sockets do not need a separate HTTP listener.
const keepalive = setInterval(() => {
  for (const ws of sockets.clients) {
    if (!live.has(ws)) ws.terminate();
    else {
      live.delete(ws);
      ws.ping();
    }
  }
}, 30_000);

function shutdown() {
  clearInterval(timer);
  clearInterval(keepalive);
  for (const ws of sockets.clients) ws.terminate();
  sockets.close();
  server.close(() => { void repository.close(); void legacy.close(); });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

server.listen(port, host, () => {
  console.info(`요요 시연 서버 listening on ${host}:${port}; web build at ${fileURLToPath(webRoot)}`);
});
