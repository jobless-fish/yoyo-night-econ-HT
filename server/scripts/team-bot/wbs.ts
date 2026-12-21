// docs/WBS.md를 읽어 작업 묶음(WP)과 담당 파트를 뽑습니다.
// WBS.md가 바뀌면 진행률 · 다음 작업 판단이 그대로 따라가도록, 따로 목록을 두지 않고 표를 직접 읽습니다.

export const PART_IDS = ["A", "B", "C", "D", "E"] as const;
export type PartId = (typeof PART_IDS)[number];

export interface Part {
  id: PartId;
  name: string; // 프론트 담당
  role: string; // 프론트엔드
}

export interface WorkPackage {
  id: string; // W1-4, W2-P1
  title: string; // 표의 '작업 묶음' 칸 (마크다운 강조 제거)
  owners: PartId[]; // 공동 작업은 2명
  agentMin: number;
  humanMin: number;
  deps: string[];
  doneWhen: string; // 완료 기준
  optional: boolean; // W2-P1처럼 '시간 남으면'
}

export interface Wbs {
  parts: Part[];
  wps: WorkPackage[];
}

const stripMd = (s: string): string => s.replace(/\*\*/g, "").replace(/`/g, "").trim();

/** "20분" → 20, "4시간" → 240, "1.5시간" → 90, "—" → 0 */
export function parseMinutes(cell: string): number {
  const s = cell.replace(/\s/g, "");
  let total = 0;
  const h = s.match(/([\d.]+)시간/);
  const m = s.match(/([\d.]+)분/);
  if (h) total += Math.round(parseFloat(h[1]) * 60);
  if (m) total += Math.round(parseFloat(m[1]));
  return total;
}

/** "W0-3·4" → [W0-3, W0-4], "W0-5·W1-1" → [W0-5, W1-1], "—" → [] */
export function parseDeps(cell: string): string[] {
  const out: string[] = [];
  let prefix = "";
  for (const raw of stripMd(cell).split(/[·,\s]+/)) {
    const tok = raw.trim();
    if (!tok || tok === "—" || tok === "-") continue;
    const full = tok.match(/^W([0-2])-(P?\d+)$/i);
    if (full) {
      prefix = `W${full[1]}-`;
      out.push(`W${full[1]}-${full[2].toUpperCase()}`);
    } else if (/^P?\d+$/i.test(tok) && prefix) {
      out.push(prefix + tok.toUpperCase());
    }
  }
  return out;
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function parseWbs(markdown: string): Wbs {
  const parts: Part[] = [];
  const wps: WorkPackage[] = [];
  const seen = new Set<string>();

  for (const line of markdown.split("\n")) {
    if (!line.startsWith("|")) continue;
    const c = cells(line);

    // 1-1 역할 표: | A **프론트 담당** · 프론트엔드 | ...
    const role = c[0]?.match(/^([A-E])\s+\*\*(.+?)\*\*\s*·\s*(.+)$/);
    if (role && !parts.some((p) => p.id === role[1])) {
      parts.push({ id: role[1] as PartId, name: role[2].trim(), role: stripMd(role[3]) });
      continue;
    }

    // 2-1 작업 묶음 표: | W1-4 | 작업 | B | 45분 | 30분 | W1-1 | 완료 기준 |
    const id = c[0]?.match(/^W([0-2])-(P?\d+)$/i);
    if (id && c.length >= 7) {
      const wpId = `W${id[1]}-${id[2].toUpperCase()}`;
      if (seen.has(wpId)) continue;
      const owners = c[2]
        .split(/[\s·,]+/)
        .map((o) => o.trim())
        .filter((o): o is PartId => (PART_IDS as readonly string[]).includes(o));
      if (owners.length === 0) continue;
      seen.add(wpId);
      const title = stripMd(c[1]);
      wps.push({
        id: wpId,
        title,
        owners,
        agentMin: parseMinutes(c[3]),
        humanMin: parseMinutes(c[4]),
        deps: parseDeps(c[5]),
        doneWhen: stripMd(c[6]),
        optional: /P\d/.test(wpId) || title.startsWith("(시간 남으면)"),
      });
    }
  }
  return { parts, wps };
}

/** WP 한 줄 제목: 첫 쉼표 · 콜론 앞까지 */
export function shortTitle(wp: WorkPackage, max = 22): string {
  const t = wp.title.split(/[:(]/)[0].trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

/**
 * 브랜치 이름 · PR 제목 · 커밋 메시지에서 WP ID를 찾습니다.
 * wp/W1-4-accept, w1-4/accept, [W1-4] 수락, W2_P1 모두 인식. W1-1과 W1-10은 구분합니다.
 */
export function findWpIds(text: string, known?: Set<string>): string[] {
  const out: string[] = [];
  const re = /(?<![a-z0-9])w([0-2])[-_](p?\d{1,2})(?!\d)/gi;
  for (const m of text.matchAll(re)) {
    const id = `W${m[1]}-${m[2].toUpperCase()}`;
    if ((!known || known.has(id)) && !out.includes(id)) out.push(id);
  }
  return out;
}
