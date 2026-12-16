import type { StoreMapEntry } from "../src/seongsu-map.ts";
import type { Match } from "../../../packages/contracts/index.ts";

export function formatTime(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul",
  }).format(new Date(value));
}

export function renderDashboard(container: HTMLElement, matches: Match[]): StoreMapEntry[] {
  const seated = matches.filter(match => match.state === "seated" && match.seatedAt !== null)
    .toSorted((a, b) => (b.seatedAt ?? "").localeCompare(a.seatedAt ?? ""));
  const summary = document.createElement("div");
  summary.className = "dashboard-summary";
  const metric = document.createElement("section");
  metric.className = "panel dashboard-metric";
  metric.setAttribute("aria-label", "착석 집계");
  const label = document.createElement("p");
  label.textContent = "최근 착석 완료";
  const count = document.createElement("strong");
  count.textContent = `${seated.length}팀`;
  metric.append(label, count);
  summary.append(metric);
  const latest = seated[0]?.seatedAt;
  if (latest) {
    const recent = document.createElement("section");
    recent.className = "panel dashboard-metric dashboard-metric-secondary";
    const recentLabel = document.createElement("p");
    recentLabel.textContent = "마지막 착석";
    const recentTime = document.createElement("time");
    recentTime.dateTime = latest;
    recentTime.textContent = formatTime(latest);
    recent.append(recentLabel, recentTime);
    summary.append(recent);
  }

  const feed = document.createElement("section");
  feed.className = "panel dashboard-feed";
  const heading = document.createElement("h2");
  heading.textContent = "실시간 매칭 피드";
  const row = document.createElement("div");
  row.className = "row feed-heading";
  const total = document.createElement("span");
  total.className = "tabsum";
  total.textContent = `${seated.length}건`;
  row.append(heading, total);
  const list = document.createElement("div");
  list.className = "feed-list";
  feed.append(row, list);
  if (seated.length === 0) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "아직 실제 매칭이 없어요.";
    list.append(empty);
  }

  const entries: StoreMapEntry[] = [];
  for (const match of seated) {
    if (!match.seatedAt) continue;
    const item = document.createElement("article");
    item.className = "fr real feed-item";
    item.dataset.testid = "dashboard-real-match";
    const mark = document.createElement("span");
    mark.className = "feed-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "석";
    const badge = document.createElement("span");
    badge.className = "status-chip";
    badge.textContent = "실제 매칭";
    const label = document.createElement("strong");
    label.textContent = `${match.store} · ${match.table}`;
    const time = document.createElement("time");
    time.dateTime = match.seatedAt;
    time.textContent = formatTime(match.seatedAt);
    const details = document.createElement("div");
    details.className = "feed-details";
    const state = document.createElement("span");
    state.className = "feed-state";
    state.textContent = "착석 완료";
    details.append(badge, state, label);
    item.append(mark, details, time);
    list.append(item);
    entries.push({ store: match.store, element: item });
  }
  const previousSummary = container.querySelector(":scope > .dashboard-summary");
  if (previousSummary) previousSummary.replaceWith(summary);
  else container.prepend(summary);

  const previousFeed = container.querySelector(":scope > .dashboard-feed");
  if (previousFeed) previousFeed.replaceWith(feed);
  else container.append(feed);
  return entries;
}
