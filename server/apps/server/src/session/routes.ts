import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { roles, type Role } from "../../../../packages/contracts/index.ts";

type Payload = { kind: "session" | "arrival"; id: string; sub?: string; role?: Role; expires: number };
export type Session = { role: Role; id: string };

const COOKIE = "yoyo_demo_session";
const COOKIE_SECONDS = 12 * 60 * 60;

export function createSessionSigner(key: Buffer, secure: boolean) {
  function sign(payload: Payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const mac = createHmac("sha256", key).update(body).digest("base64url");
    return `${body}.${mac}`;
  }

  function verify(token: string): Payload | undefined {
    const [body, mac, extra] = token.split(".");
    if (!body || !mac || extra !== undefined) return;
    const expected = createHmac("sha256", key).update(body).digest();
    const supplied = Buffer.from(mac, "base64url");
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return;
    try {
      const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as Payload;
      if (payload.expires > Date.now()) return payload;
    } catch {
      return;
    }
  }

  function read(request: IncomingMessage, role: unknown = request.headers["x-yoyo-role"]): Session | undefined {
    if (typeof role !== "string" || !roles.includes(role as Role)) return;
    const name = `${COOKIE}_${role}=`;
    const cookie = request.headers.cookie?.split(";").map(value => value.trim())
      .find(value => value.startsWith(name));
    const payload = cookie && verify(cookie.slice(name.length));
    if (payload && payload.kind === "session" && payload.role && payload.role === role) {
      return { id: payload.id, role: payload.role };
    }
  }

  return {
    read,
    start(request: IncomingMessage, role: Role) {
      const previous = read(request, role);
      const id = previous?.id ?? randomUUID();
      const token = sign({ kind: "session", id, role, expires: Date.now() + COOKIE_SECONDS * 1000 });
      return `${COOKIE}_${role}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${COOKIE_SECONDS}${secure ? "; Secure" : ""}`;
    },
    arrivalToken(session: Session, id: string, holdUntil: string) {
      return sign({ kind: "arrival", id, sub: session.id, expires: Date.parse(holdUntil) });
    },
    verifyArrival(session: Session, matchId: string, token: string) {
      const payload = verify(token);
      return payload?.kind === "arrival" && payload.id === matchId && payload.sub === session.id;
    },
  };
}
