import type { Match } from "../../../packages/contracts/index.ts";

export function formatTime(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul",
  }).format(new Date(value));
}

export function renderDashboard(container: HTMLElement, matches: Match[]) {
  const metric = document.createElement("section");
  metric.className = "panel dashboard-metric";
  metric.setAttribute("aria-label", "착석 집계");
  const label = document.createElement("p");
  label.textContent = "최근 착석 완료";
  const count = document.createElement("strong");
  count.textContent = String(matches.length);
  metric.append(label, count);

  const feed = document.createElement("section");
  feed.className = "panel dashboard-feed";
  const heading = document.createElement("h2");
  heading.textContent = "실시간 매칭 피드";
  feed.append(heading);
  if (matches.length === 0) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "아직 실제 매칭이 없어요.";
    feed.append(empty);
  }

  for (const match of matches) {
    if (!match.seatedAt) continue;
    const item = document.createElement("article");
    item.className = "feed-item";
    item.dataset.testid = "dashboard-real-match";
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
    details.append(badge, label);
    item.append(details, time);
    feed.append(item);
  }
  const grid = document.createElement("div");
  grid.className = "dashboard-grid";
  grid.append(metric, feed);
  container.append(grid);
}
