// 자리콜(jaricall) Lambda API를 main 서버에서 같은 경로·같은 요청/응답으로 서빙한다.
// 저장소는 DynamoDB 대신 Postgres legacy_items(pk, t, data, ttl). DATABASE_URL이 없으면 PGlite.
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
// @ts-expect-error -- 원본 Lambda 코드(JS)를 그대로 쓴다.
import { demoBotTick, handler, importDemoStores, useStore } from "./jaricall.mjs";

type Item = Record<string, unknown> & { pk: string; t?: string; ttl?: number };
type Run = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

// main의 /api 경로(/api/demo·snapshot·match-requests·offers/*·matches/*·open-data/*·onboarding/*)와 겹치지 않는다.
const legacyPath = /^\/api\/(config|auth\/[a-z]+|stores|congestion|me|me\/unblock|verify\/[a-z]+|calls|calls\/[^/]+(\/[a-z]+)?|store|store\/inbox|store\/photo|store\/posts(\/[^/]+)?|posts|posts\/[^/]+\/accept|demo\/posts|seed|merchant\/photo|admin\/summary|admin\/live)\/?$/;
export const isLegacyPath = (path: string) => legacyPath.test(path);

const conflict = () => Object.assign(new Error("exists"), { name: "ConditionalCheckFailedException" });
const alive = "(ttl IS NULL OR ttl > extract(epoch from now()))";

export async function createLegacy(connectionString?: string) {
  let run: Run;
  let close: () => Promise<void>;
  if (connectionString) {
    const pool = new Pool({ connectionString, max: 5 });
    run = async (sql, params) => (await pool.query(sql, params)).rows;
    close = () => pool.end();
  } else {
    const db = new PGlite();
    run = async (sql, params) => (await db.query<Record<string, unknown>>(sql, params)).rows;
    close = () => db.close();
  }
  for (const statement of (await readFile(new URL("../../../../db/migrations/0004_legacy_items.sql", import.meta.url), "utf8"))
    .replace(/--.*$/gm, "").split(";").map(s => s.trim()).filter(Boolean)) await run(statement);

  const row = (item: Item) => [item.pk, String(item.t ?? ""), JSON.stringify(item), Number.isFinite(item.ttl) ? item.ttl : null];
  useStore({
    get: async (pk: string) => (await run(`SELECT data FROM legacy_items WHERE pk = $1 AND ${alive}`, [pk]))[0]?.data,
    put: async (item: Item, onlyNew?: boolean) => {
      if (onlyNew) {
        // DynamoDB attribute_not_exists(pk)와 같게: 만료된 항목은 없는 것으로 본다.
        const rows = await run(`INSERT INTO legacy_items (pk, t, data, ttl) VALUES ($1, $2, $3::jsonb, $4)
          ON CONFLICT (pk) DO UPDATE SET t = EXCLUDED.t, data = EXCLUDED.data, ttl = EXCLUDED.ttl
          WHERE NOT (legacy_items.ttl IS NULL OR legacy_items.ttl > extract(epoch from now())) RETURNING pk`, row(item));
        if (!rows.length) throw conflict();
      } else {
        await run(`INSERT INTO legacy_items (pk, t, data, ttl) VALUES ($1, $2, $3::jsonb, $4)
          ON CONFLICT (pk) DO UPDATE SET t = EXCLUDED.t, data = EXCLUDED.data, ttl = EXCLUDED.ttl`, row(item));
      }
      return item;
    },
    del: async (pk: string) => { await run("DELETE FROM legacy_items WHERE pk = $1", [pk]); },
    scan: async (t: string) => (await run(`SELECT data FROM legacy_items WHERE t = $1 AND ${alive}`, [t])).map(r => r.data),
    addOffer: async (pk: string, storeId: string, offer: unknown) => {
      const rows = await run(`UPDATE legacy_items SET data = jsonb_set(data, ARRAY['offers', $2::text], $3::jsonb, true)
        WHERE pk = $1 AND data->>'status' = 'open' AND ${alive} RETURNING pk`, [pk, storeId, JSON.stringify(offer)]);
      if (!rows.length) throw conflict();
    },
    // 원자적 교체: data[field]가 아직 expect일 때만 item으로 바꾼다 (매칭요청 홀드).
    swap: async (item: Item, field: string, expect: string) => {
      const rows = await run(`UPDATE legacy_items SET t = $2, data = $3::jsonb, ttl = $4
        WHERE pk = $1 AND data->>$5 = $6 AND ${alive} RETURNING pk`, [...row(item), field, expect]);
      if (!rows.length) throw conflict();
    },
  });

  async function serve(request: IncomingMessage, response: ServerResponse, path: string) {
    const chunks: Buffer[] = [];
    let size = 0;
    // 너무 큰 본문: 응답 후 연결을 닫고 남은 본문은 버린다. 연결을 그대로 두면 프록시가 같은
    // keep-alive 연결로 보낸 다음 요청이 깨진다(502·ECONNRESET).
    const tooLarge = () => {
      response.writeHead(413, { "content-type": "application/json; charset=utf-8", connection: "close" });
      response.end(JSON.stringify({ error: "요청이 너무 커요" }));
      request.resume();
    };
    if (Number(request.headers["content-length"]) > 1_000_000) return tooLarge();
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += (chunk as Buffer).length;
      if (size > 1_000_000) return tooLarge();
      chunks.push(chunk as Buffer);
    }
    const search = new URL(request.url ?? "/", "http://legacy").searchParams;
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(request.headers)) if (typeof value === "string") headers[key] = value;
    const result = await handler({
      requestContext: { http: { method: request.method ?? "GET" } },
      rawPath: path,
      queryStringParameters: search.size ? Object.fromEntries(search) : undefined,
      headers,
      body: chunks.length ? Buffer.concat(chunks).toString("utf8") : undefined,
      isBase64Encoded: false,
    }) as { statusCode: number; headers: Record<string, string>; body: string; isBase64Encoded?: boolean };
    response.writeHead(result.statusCode, { ...result.headers, "x-content-type-options": "nosniff" });
    response.end(result.isBase64Encoded ? Buffer.from(result.body, "base64") : result.body);
  }

  // W2-6: 시연 가게 121곳 + 시연 매칭요청 봇. 배포(compose)에서만 켠다: YOYO_DEMO_STORES=on
  let bot: NodeJS.Timeout | undefined;
  if (process.env.YOYO_DEMO_STORES === "on") {
    try {
      const data = JSON.parse(await readFile(new URL("./demo-stores.json", import.meta.url), "utf8"));
      console.log("demo stores", JSON.stringify(await importDemoStores(data)));
      const tick = () => demoBotTick().catch((e: unknown) => console.error("demo bot failed", e instanceof Error ? e.name : e));
      void tick();
      bot = setInterval(tick, 60_000);
      bot.unref();
    } catch (e) { console.error("demo stores failed", e instanceof Error ? e.message : e); }
  }

  return { serve, close: async () => { if (bot) clearInterval(bot); await close(); } };
}
