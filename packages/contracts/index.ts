// W0-2 review candidate for the demo flow.
export const roles = ["guest", "owner", "dashboard"] as const;
export type Role = typeof roles[number];
export type MatchState = "held" | "arrived" | "seated" | "expired";
export type Benefit = { label: string; amountWon: number };

export type Offer = {
  id: string;
  tableId: string;
  store: string;
  table: string;
  partySize: number;
  benefit: Benefit;
  expiresAt: string;
  held: boolean;
};

export type Match = {
  id: string;
  store: string;
  table: string;
  state: MatchState;
  benefit: Benefit;
  holdUntil: string;
  arrivalToken?: string;
  seatedAt: string | null;
};

export type Table = { id: string; label: string; capacity: number; available: boolean };
export type Snapshot = {
  role: Role;
  offers: Offer[];
  matches: Match[];
  tables: Table[];
  venueQr?: string;
};

export const api = {
  session: "/api/demo/session",
  snapshot: "/api/snapshot",
  offers: "/api/match-requests",
  accept: (id: string) => `/api/offers/${id}/accept`,
  arrive: (id: string) => `/api/matches/${id}/arrive`,
  seat: (id: string) => `/api/matches/${id}/seat`,
  ws: "/ws",
} as const;

export type Publish = { tableId: string; partySize: number; benefit: "preset" | "percentage" };
export type Arrival = { token: string; qr: string; latitude: number; longitude: number };

export const stateLabels: Record<MatchState, string> = {
  held: "자리 확보",
  arrived: "도착 확인",
  seated: "착석 완료",
  expired: "홀드 만료",
};
