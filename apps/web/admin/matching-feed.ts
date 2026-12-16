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
  const summary = document.createElement("section");
  summary.className = "panel dashboard-summary";
  summary.setAttribute("aria-label", "착석 집계");

  const metric = document.createElement("div");
  metric.className = "dashboard-metric";
  const label = document.createElement("p");
  label.textContent = "최근 착석";
  const count = document.createElement("strong");
  count.className = "data-value";
  count.textContent = `${seated.length}팀`;
  const scope = document.createElement("small");
  scope.className = "muted";
  scope.textContent = "최근 착석 기록 최대 25건 기준";
  metric.append(label, count);
  summary.append(metric, scope);

  const feed = document.createElement("section");
  feed.className = "panel dashboard-feed";
  const heading = document.createElement("h2");
  heading.textContent = "실시간 매칭 피드";
  const list = document.createElement("div");
  list.className = "feed-list";
  feed.append(heading, list);
  if (seated.length === 0) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "아직 실제 매칭이 없어요.";
    list.append(empty);
  }

  const entries: StoreMapEntry[] = [];
  for (const [index, match] of seated.entries()) {
    if (!match.seatedAt) continue;
    const item = document.createElement("article");
    item.className = index === 0 ? "feed-item feed-latest" : "feed-item";
    item.dataset.testid = "dashboard-real-match";
    const badge = document.createElement("span");
    badge.className = "feed-source";
    badge.textContent = "실제 매칭";
    const label = document.createElement("strong");
    label.textContent = `${match.store} · ${match.table}`;
    const time = document.createElement("time");
    time.className = "data-value";
    time.dateTime = match.seatedAt;
    time.textContent = formatTime(match.seatedAt);
    const details = document.createElement("div");
    details.className = "feed-details";
    const state = document.createElement("span");
    state.className = "feed-state";
    state.textContent = "착석 완료";
    details.append(state, label, badge);
    item.append(details, time);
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
