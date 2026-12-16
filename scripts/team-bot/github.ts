// GitHub REST API — Actions의 GITHUB_TOKEN으로 PR · 브랜치 · 커밋을 읽고, 병합 심사에서는 PR을 만들고 병합합니다.

const API = (process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/$/, "");

export class GitHubError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function headers(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "yoyo-team-bot",
  };
}

export async function gh<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    method,
    headers: { ...headers(token), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new GitHubError(res.status, `GitHub ${res.status} ${method} ${path}: ${(await res.text()).slice(0, 300)}`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

async function getPaged<T>(token: string, path: string, maxPages: number): Promise<T[]> {
  const out: T[] = [];
  let url: string | null = `${API}${path}${path.includes("?") ? "&" : "?"}per_page=100`;
  for (let page = 0; url && page < maxPages; page++) {
    const res: Response = await fetch(url, { headers: headers(token) });
    if (!res.ok) throw new GitHubError(res.status, `GitHub ${res.status} ${path}: ${(await res.text()).slice(0, 300)}`);
    out.push(...((await res.json()) as T[]));
    const next: RegExpMatchArray | null | undefined = res.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/);
    url = next ? next[1] : null;
  }
  return out;
}

// ── 읽기 ────────────────────────────────────────────────────────────

export interface PullInfo {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  state: "open" | "closed";
  mergedAt: string | null;
  headRef: string;
  headSha: string;
  body: string;
  labels: string[];
  updatedAt: string;
}

interface RawPull {
  number: number;
  title: string;
  html_url: string;
  draft?: boolean;
  state: "open" | "closed";
  merged_at: string | null;
  head: { ref: string; sha: string };
  body: string | null;
  labels?: { name: string }[];
  updated_at: string;
  mergeable?: boolean | null;
}

const toPull = (p: RawPull): PullInfo => ({
  number: p.number,
  title: p.title,
  url: p.html_url,
  draft: Boolean(p.draft),
  state: p.state,
  mergedAt: p.merged_at,
  headRef: p.head.ref,
  headSha: p.head.sha,
  body: p.body ?? "",
  labels: (p.labels ?? []).map((l) => l.name),
  updatedAt: p.updated_at,
});

/** 최근에 바뀐 PR부터 최대 maxPages×100개 */
export async function listPulls(repo: string, token: string, maxPages = 3, state: "all" | "open" = "all"): Promise<PullInfo[]> {
  const raw = await getPaged<RawPull>(token, `/repos/${repo}/pulls?state=${state}&sort=updated&direction=desc`, maxPages);
  return raw.map(toPull);
}

export async function getPull(repo: string, token: string, n: number): Promise<PullInfo & { mergeable: boolean | null }> {
  const p = await gh<RawPull>(token, "GET", `/repos/${repo}/pulls/${n}`);
  return { ...toPull(p), mergeable: p.mergeable ?? null };
}

export async function listBranches(repo: string, token: string, maxPages = 3): Promise<{ name: string; sha: string }[]> {
  const raw = await getPaged<{ name: string; commit: { sha: string } }>(token, `/repos/${repo}/branches`, maxPages);
  return raw.map((b) => ({ name: b.name, sha: b.commit.sha }));
}

export interface CommitInfo {
  sha: string;
  message: string;
  author: string;
}

/** 브랜치의 커밋 메시지 (since 이후, 최대 maxPages×100개) */
export async function listCommits(repo: string, token: string, ref: string, since?: string, maxPages = 3): Promise<CommitInfo[]> {
  const q = `sha=${encodeURIComponent(ref)}${since ? `&since=${encodeURIComponent(since)}` : ""}`;
  const raw = await getPaged<{ sha: string; commit: { message: string; author?: { name?: string } } }>(
    token,
    `/repos/${repo}/commits?${q}`,
    maxPages,
  );
  return raw.map((c) => ({ sha: c.sha, message: c.commit.message, author: c.commit.author?.name ?? "" }));
}

export interface Comparison {
  aheadBy: number;
  behindBy: number;
  commits: CommitInfo[];
  files: { filename: string; status: string; additions: number; deletions: number; patch?: string }[];
}

/** base...head 비교. 브랜치가 없으면 undefined */
export async function compare(repo: string, token: string, base: string, head: string): Promise<Comparison | undefined> {
  try {
    const c = await gh<{
      ahead_by: number;
      behind_by: number;
      commits: { sha: string; commit: { message: string; author?: { name?: string } } }[];
      files?: { filename: string; status: string; additions: number; deletions: number; patch?: string }[];
    }>(token, "GET", `/repos/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`);
    return {
      aheadBy: c.ahead_by,
      behindBy: c.behind_by,
      commits: c.commits.map((x) => ({ sha: x.sha, message: x.commit.message, author: x.commit.author?.name ?? "" })),
      files: c.files ?? [],
    };
  } catch (e) {
    if (e instanceof GitHubError && e.status === 404) return undefined;
    throw e;
  }
}

/** 우리 봇 잡을 뺀 CI 상태: success · failure · pending · none */
export async function ciState(repo: string, token: string, sha: string, ignoreNames: string[]): Promise<{ state: "success" | "failure" | "pending" | "none"; detail: string }> {
  const runs = await gh<{ check_runs: { name: string; status: string; conclusion: string | null }[] }>(
    token,
    "GET",
    `/repos/${repo}/commits/${sha}/check-runs?per_page=100`,
  );
  const status = await gh<{ statuses: { context: string; state: string }[] }>(token, "GET", `/repos/${repo}/commits/${sha}/status`);
  const checks = runs.check_runs.filter((r) => !ignoreNames.includes(r.name));
  const failed = [
    ...checks.filter((r) => r.status === "completed" && !["success", "neutral", "skipped"].includes(r.conclusion ?? "")).map((r) => r.name),
    ...status.statuses.filter((s) => s.state === "failure" || s.state === "error").map((s) => s.context),
  ];
  const pending = [...checks.filter((r) => r.status !== "completed").map((r) => r.name), ...status.statuses.filter((s) => s.state === "pending").map((s) => s.context)];
  if (failed.length) return { state: "failure", detail: failed.join(", ") };
  if (pending.length) return { state: "pending", detail: pending.join(", ") };
  if (checks.length === 0 && status.statuses.length === 0) return { state: "none", detail: "CI 없음" };
  return { state: "success", detail: `${checks.length + status.statuses.length}개 통과` };
}

// ── 쓰기 (병합 심사) ─────────────────────────────────────────────────

export async function createPull(repo: string, token: string, p: { title: string; head: string; base: string; body: string }): Promise<PullInfo> {
  return toPull(await gh<RawPull>(token, "POST", `/repos/${repo}/pulls`, { ...p, maintainer_can_modify: false }));
}

export async function updatePull(repo: string, token: string, n: number, p: { title?: string; body?: string }): Promise<void> {
  await gh(token, "PATCH", `/repos/${repo}/pulls/${n}`, p);
}

export async function comment(repo: string, token: string, n: number, body: string): Promise<void> {
  await gh(token, "POST", `/repos/${repo}/issues/${n}/comments`, { body });
}

export async function addLabel(repo: string, token: string, n: number, label: string): Promise<void> {
  await gh(token, "POST", `/repos/${repo}/issues/${n}/labels`, { labels: [label] });
}

export async function removeLabel(repo: string, token: string, n: number, label: string): Promise<void> {
  await gh(token, "DELETE", `/repos/${repo}/issues/${n}/labels/${encodeURIComponent(label)}`).catch((e) => {
    if (!(e instanceof GitHubError && e.status === 404)) throw e;
  });
}

/** sha가 투표한 커밋과 같을 때만 병합 (그사이 새 커밋이 들어오면 GitHub가 거절) */
export async function mergePull(repo: string, token: string, n: number, sha: string, title: string, message: string): Promise<{ sha: string }> {
  return gh(token, "PUT", `/repos/${repo}/pulls/${n}/merge`, { sha, merge_method: "merge", commit_title: title, commit_message: message });
}

/** 다른 워크플로를 수동 실행 (GITHUB_TOKEN으로도 workflow_dispatch는 새 실행을 만듭니다) */
export async function dispatchWorkflow(repo: string, token: string, file: string, ref: string): Promise<void> {
  await gh(token, "POST", `/repos/${repo}/actions/workflows/${encodeURIComponent(file)}/dispatches`, { ref });
}
