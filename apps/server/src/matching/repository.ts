import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import type { Match, Offer, Publish, Snapshot, Table } from "../../../../packages/contracts/index.ts";
import { demoVenue } from "../arrival/routes.ts";
import type { Session } from "../session/routes.ts";

type Query = <Row extends Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<Row[]>;
type Database = {
  query: Query;
  transact<T>(operation: (query: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

async function openDatabase(connectionString?: string): Promise<Database> {
  if (connectionString) {
    const pool = new Pool({ connectionString });
    return {
      query: async (sql, params) => (await pool.query(sql, params)).rows,
      async transact(operation) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await operation(async (sql, params) => (await client.query(sql, params)).rows);
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  }

  const db = new PGlite();
  for (const file of ["migrations/0001_initial.sql", "migrations/0002_matching_flow.sql", "seed.sql"]) {
    await db.exec(await readFile(new URL(`../../../../db/${file}`, import.meta.url), "utf8"));
  }
  await db.exec(`INSERT INTO store_tables (store_id, label, capacity)
    SELECT id, fixture.label, 4 FROM stores
    CROSS JOIN (VALUES ('테라스 4인'), ('창가 4인'), ('홀 4인')) AS fixture(label)
    WHERE slug = 'demo' ON CONFLICT (store_id, label) DO NOTHING`);
  return {
    query: async <Row extends Record<string, unknown>>(sql: string, params?: unknown[]) =>
      (await db.query<Row>(sql, params)).rows,
    transact: operation => db.transaction(tx => operation(
      async <Row extends Record<string, unknown>>(sql: string, params?: unknown[]) => (await tx.query<Row>(sql, params)).rows,
    )),
    close: () => db.close(),
  };
}

export class MatchError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const unavailable = () => new MatchError(409, "SEAT_TAKEN", "이미 자리 확보 중이거나 매칭요청이 끝났어요.");
const missingMatch = () => new MatchError(404, "MATCH_NOT_FOUND", "매칭을 찾을 수 없어요.");

type OfferRow = Omit<Offer, "benefit"> & { benefitLabel: string; benefitWon: number };
type MatchRow = Omit<Match, "benefit" | "arrivalToken"> & { benefitLabel: string; benefitWon: number };

function offerView({ benefitLabel, benefitWon, expiresAt, ...row }: OfferRow): Offer {
  return { ...row, expiresAt: new Date(expiresAt).toISOString(), benefit: { label: benefitLabel, amountWon: benefitWon } };
}

function matchView({ benefitLabel, benefitWon, holdUntil, seatedAt, ...row }: MatchRow): Match {
  return {
    ...row,
    holdUntil: new Date(holdUntil).toISOString(),
    seatedAt: seatedAt && new Date(seatedAt).toISOString(),
    benefit: { label: benefitLabel, amountWon: benefitWon },
  };
}

const matchSelect = `SELECT m.id::text AS id, s.name AS store, t.label AS "table",
  m.state, m.hold_until AS "holdUntil", m.seated_at AS "seatedAt",
  r.benefit_label AS "benefitLabel", r.benefit_won AS "benefitWon"
  FROM matches m JOIN match_requests r ON r.id = m.request_id
  JOIN store_tables t ON t.id = m.table_id JOIN stores s ON s.id = t.store_id`;

export async function createMatchingRepository(connectionString?: string) {
  const db = await openDatabase(connectionString);
  await db.query("SELECT id FROM demo_devices LIMIT 0");

  async function advanceTime() {
    const changed = await db.query(`UPDATE matches SET
      state = CASE WHEN state = 'held' THEN 'expired' ELSE 'seated' END,
      released_at = CASE WHEN state = 'held' THEN hold_until ELSE released_at END,
      seated_at = CASE WHEN state = 'arrived' THEN arrived_at + interval '10 minutes' ELSE seated_at END
      WHERE device_id IS NOT NULL AND (
        (state = 'held' AND hold_until <= now()) OR
        (state = 'arrived' AND arrived_at + interval '10 minutes' <= now())
      ) RETURNING id`);
    // An offer that simply expires also needs a list refresh.
    const expired = await db.query(`UPDATE match_requests SET withdrawn_at = expires_at
      WHERE party_size IS NOT NULL AND expires_at <= now() AND withdrawn_at IS NULL RETURNING id`);
    return changed.length + expired.length > 0;
  }

  return {
    close: () => db.close(),
    advanceTime,
    async snapshot(session: Session): Promise<Snapshot> {
      const offers = session.role === "dashboard" ? [] : (await db.query<OfferRow>(`SELECT
        r.id::text AS id, t.id::text AS "tableId", s.name AS store, t.label AS "table",
        r.party_size AS "partySize", r.benefit_won AS "benefitWon",
        r.benefit_label AS "benefitLabel", r.expires_at AS "expiresAt",
        EXISTS (SELECT 1 FROM matches m WHERE m.table_id = t.id AND m.released_at IS NULL) AS held
        FROM match_requests r JOIN store_tables t ON t.id = r.table_id JOIN stores s ON s.id = t.store_id
        WHERE s.slug = 'demo' AND r.party_size IS NOT NULL AND r.withdrawn_at IS NULL
          AND r.expires_at > now() AND ($1 OR NOT EXISTS (
            SELECT 1 FROM matches m WHERE m.table_id = t.id AND m.released_at IS NULL
          )) ORDER BY r.created_at DESC`, [session.role === "owner"])).map(offerView);
      const matches = (await db.query<MatchRow>(`${matchSelect} WHERE s.slug = 'demo'
        AND m.device_id IS NOT NULL
        AND ($1::text <> 'guest' OR m.device_id = $2::uuid)
        AND ($1::text <> 'dashboard' OR m.state = 'seated')
        ORDER BY m.id DESC LIMIT 25`, [session.role, session.id])).map(matchView);
      const tables = session.role === "owner" ? await db.query<Table>(`SELECT t.id::text AS id, t.label,
        t.capacity, NOT EXISTS (SELECT 1 FROM matches m WHERE m.table_id = t.id AND m.released_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM match_requests r WHERE r.table_id = t.id
            AND r.withdrawn_at IS NULL AND r.expires_at > now()) AS available
        FROM store_tables t JOIN stores s ON s.id = t.store_id WHERE s.slug = 'demo' ORDER BY t.id`) : [];
      return { role: session.role, offers, tables, matches, ...(session.role === "owner" ? { venueQr: demoVenue.qr } : {}) };
    },
    async publish(input: Publish) {
      return db.transact(async query => {
        const [table] = await query<{
          id: string; capacity: number; average: number; lateAverage: number; hour: number;
          preset: number | null; presetLabel: string | null;
        }>(`SELECT t.id::text AS id, t.capacity, s.average_spend_won AS average,
          s.late_average_spend_won AS "lateAverage",
          EXTRACT(hour FROM now() AT TIME ZONE 'Asia/Seoul')::int AS hour,
          b.amount_won AS preset, b.label AS "presetLabel"
          FROM store_tables t JOIN stores s ON s.id = t.store_id
          LEFT JOIN LATERAL (
            SELECT amount_won, label FROM benefit_presets WHERE store_id = s.id AND label = '시연용 금액할인'
          ) b ON true WHERE t.id = $1 AND s.slug = 'demo' FOR UPDATE OF t`, [input.tableId]);
        if (!table || input.partySize > table.capacity) {
          throw new MatchError(400, "INVALID_TABLE", "테이블에 맞는 인원을 선택하세요.");
        }
        const [busy] = await query(`SELECT 1 FROM match_requests WHERE table_id = $1
          AND withdrawn_at IS NULL AND expires_at > now()
          UNION ALL SELECT 1 FROM matches WHERE table_id = $1 AND released_at IS NULL LIMIT 1`, [input.tableId]);
        if (busy) throw unavailable();
        const expected = input.partySize * (table.hour >= 22 || table.hour < 6 ? table.lateAverage : table.average);
        const min = Math.max(3000, Math.ceil(expected * 0.05));
        const max = Math.min(20000, Math.floor(expected * 0.10));
        const amount = input.benefit === "percentage" ? Math.floor(expected * 0.10) : table.preset;
        if (amount === null || amount < min || amount > max) {
          throw new MatchError(422, "BENEFIT_OUT_OF_RANGE", "선택한 혜택이 이 인원의 기준 범위를 벗어났어요.");
        }
        const benefitLabel = input.benefit === "percentage" ? "10% 금액할인" : table.presetLabel;
        const [offer] = await query<{ id: string }>(`INSERT INTO match_requests
          (table_id, party_size, benefit_label, benefit_won, expires_at)
          VALUES ($1, $2, $3, $4, now() + interval '15 minutes') RETURNING id::text AS id`,
        [input.tableId, input.partySize, benefitLabel, amount]);
        return offer.id;
      });
    },
    async accept(session: Session, requestId: string, idempotencyKey: string) {
      return db.transact(async query => {
        await query("INSERT INTO demo_devices (id) VALUES ($1) ON CONFLICT DO NOTHING", [session.id]);
        await query("SELECT id FROM demo_devices WHERE id = $1 FOR UPDATE", [session.id]);
        const [prior] = await query<{ id: string; requestId: string }>(`SELECT id::text AS id,
          request_id::text AS "requestId" FROM matches WHERE device_id = $1 AND idempotency_key = $2`,
        [session.id, idempotencyKey]);
        if (prior) {
          if (prior.requestId !== requestId) throw new MatchError(409, "IDEMPOTENCY_KEY_REUSED", "새 요청으로 다시 시도하세요.");
          return prior.id;
        }
        const [limits] = await query<{ active: boolean; daily: number; cooldown: boolean }>(`SELECT
          COALESCE(bool_or(state IN ('held', 'arrived')), false) AS active,
          count(*) FILTER (WHERE (accepted_at AT TIME ZONE 'Asia/Seoul')::date =
            (now() AT TIME ZONE 'Asia/Seoul')::date)::int AS daily,
          COALESCE(bool_or(state = 'expired' AND released_at > now() - interval '30 minutes'), false) AS cooldown
          FROM matches WHERE device_id = $1`, [session.id]);
        if (limits.active || limits.daily >= 5 || limits.cooldown) {
          throw new MatchError(409, "DEVICE_LIMIT", "진행 중인 매칭 또는 기기 이용 제한을 확인하세요.");
        }
        const [offer] = await query<{ tableId: string }>(`SELECT t.id::text AS "tableId"
          FROM match_requests r JOIN store_tables t ON t.id = r.table_id JOIN stores s ON s.id = t.store_id
          WHERE r.id = $1 AND s.slug = 'demo' AND r.party_size IS NOT NULL FOR UPDATE OF t`, [requestId]);
        if (!offer) throw unavailable();
        const [match] = await query<{ id: string }>(`INSERT INTO matches
          (request_id, table_id, device_id, idempotency_key, hold_until)
          SELECT r.id, r.table_id, $2::uuid, $3::uuid, now() + $4::integer * interval '1 minute'
          FROM match_requests r WHERE r.id = $1 AND r.withdrawn_at IS NULL AND r.expires_at > now()
          AND NOT EXISTS (SELECT 1 FROM matches WHERE table_id = $5 AND released_at IS NULL)
          RETURNING id::text AS id`, [requestId, session.id, idempotencyKey, Math.min(demoVenue.walkMinutes + 5, 15), offer.tableId]);
        if (!match) throw unavailable();
        await query("UPDATE match_requests SET withdrawn_at = now() WHERE id = $1", [requestId]);
        return match.id;
      });
    },
    async arrive(session: Session, id: string) {
      const [match] = await db.query(`UPDATE matches SET state = 'arrived', arrived_at = now()
        WHERE id = $1 AND device_id = $2 AND state = 'held' AND hold_until > now() RETURNING id`, [id, session.id]);
      if (!match) throw new MatchError(409, "ARRIVAL_NOT_AVAILABLE", "도착 인증이 끝났거나 홀드가 만료됐어요.");
    },
    async seat(id: string) {
      const [match] = await db.query<{ state: string }>(`UPDATE matches m SET state = 'seated',
        seated_at = COALESCE(m.seated_at, now())
        FROM store_tables t JOIN stores s ON s.id = t.store_id
        WHERE m.id = $1 AND m.table_id = t.id AND s.slug = 'demo'
          AND m.device_id IS NOT NULL AND m.state IN ('arrived', 'seated') RETURNING m.state`, [id]);
      if (!match) throw missingMatch();
    },
  };
}
