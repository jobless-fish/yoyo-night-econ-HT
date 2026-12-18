// 진행률 · 다음 작업 판단에 쓰는 GitHub 신호 — main 커밋, 각 브랜치에서 main보다 앞선 커밋, 열린 병합 투표
import { compare, listBranches, listCommits, listPulls, type CommitInfo } from "./github.ts";

export const VOTE_LABEL = "merge-vote";

export interface BranchSignal {
  name: string;
  commits: CommitInfo[]; // main에 아직 없는 커밋
  vote?: { number: number; url: string };
}

export interface Signals {
  main: CommitInfo[];
  branches: BranchSignal[];
}

export async function gatherSignals(
  repo: string,
  token: string,
  opts: { mainBranch?: string; since?: string; maxBranches?: number } = {},
): Promise<Signals> {
  const mainBranch = opts.mainBranch ?? "main";
  const [branches, open] = await Promise.all([listBranches(repo, token), listPulls(repo, token, 1, "open")]);
  const hasMain = branches.some((b) => b.name === mainBranch);
  const main = hasMain ? await listCommits(repo, token, mainBranch, opts.since) : [];
  const votes = new Map(open.filter((p) => p.labels.includes(VOTE_LABEL)).map((p) => [p.headRef, { number: p.number, url: p.url }]));

  const others = branches.filter((b) => b.name !== mainBranch && !b.name.startsWith("dependabot/")).slice(0, opts.maxBranches ?? 20);
  const out: BranchSignal[] = [];
  for (const b of others) {
    const cmp = hasMain ? await compare(repo, token, mainBranch, b.name) : undefined;
    const commits = cmp ? cmp.commits : await listCommits(repo, token, b.name, opts.since, 1);
    out.push({ name: b.name, commits, vote: votes.get(b.name) });
  }
  return { main, branches: out };
}
