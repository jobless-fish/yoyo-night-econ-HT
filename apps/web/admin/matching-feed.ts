import type { StoreMapEntry } from "../src/seongsu-map.ts";
import { stateLabels, type Match } from "../../../packages/contracts/index.ts";
import { recentDummyFeed } from "../../../tools/dummy/generator.ts";
import "./dashboard.css";

/** 더미 생성기(W2-5)가 만든 피드 한 줄. 실제 매칭과 섞지 않고 항상 '더미'로 표시한다. */
export type DummyFeedEvent = { id: string; at: string; store: string; text: string };

const PIN_MS = 6000;

export function formatTime(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul",
  }).format(new Date(value));
}

const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");

function el<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 실제 매칭 기록만으로 계산되는 지표. 0건 접속 · 혼잡 알림 응답은 C의 집계(W2-7)가 연결되기 전까지 '측정 중'. */
export function realMetrics(matches: readonly Match[]) {
  const accepted = matches.length;
  const arrived = matches.filter(m => m.state === "arrived" || m.state === "seated").length;
  const seated = matches.filter(m => m.state === "seated").length;
  const expired = matches.filter(m => m.state === "expired").length;
  const byStore = new Map<string, number>();
  for (const m of matches) if (m.state === "seated") byStore.set(m.store, (byStore.get(m.store) ?? 0) + 1);
  const top = Math.max(0, ...byStore.values());
  return { accepted, arrived, seated, expired, top };
}

type Kpi = { label: string; value: string; note: string; status: "ok" | "off" | "pending" };

function kpiCard({ label, value, note, status }: Kpi) {
  const card = el("div", "dash-kpi");
  const statusText = status === "pending" ? "측정 중" : status === "ok" ? "목표 안" : "목표 밖";
  card.append(el("span", "dash-kpi-label", label), el("strong", "dash-kpi-value data-value", value));
  const foot = el("span", "dash-kpi-foot");
  foot.append(el("span", undefined, note), el("b", `dash-kpi-status ${status}`, statusText));
  card.append(foot);
  return card;
}

function eventTime(match: Match) {
  return match.seatedAt ?? match.holdUntil;
}

export function renderDashboard(container: HTMLElement, matches: Match[], dummy: readonly DummyFeedEvent[] = recentDummyFeed(new Date())): StoreMapEntry[] {
  const now = Date.now();
  const m = realMetrics(matches);

  // KPI 줄
  const summary = el("section", "panel dashboard-summary");
  summary.setAttribute("aria-label", "오늘 지표");
  const hero = el("div", "dash-hero");
  hero.append(el("span", "dash-hero-label", "실제 매칭으로 앉은 팀"));
  const count = el("strong", "data-value", `${m.seated}팀`);
  hero.append(count, el("small", undefined, `수락 ${m.accepted} · 도착 ${m.arrived} · 홀드 만료 ${m.expired}`));
  summary.append(
    hero,
    kpiCard({ label: "요청 → 착석 전환", value: pct(m.seated, m.accepted), note: "목표 40% 이상", status: m.accepted ? (m.seated / m.accepted >= 0.4 ? "ok" : "off") : "pending" }),
    kpiCard({ label: "노쇼율", value: pct(m.expired, m.accepted), note: "목표 10% 이하", status: m.accepted ? (m.expired / m.accepted <= 0.1 ? "ok" : "off") : "pending" }),
    kpiCard({ label: "쏠림 · 상위 1곳", value: pct(m.top, m.seated), note: "목표 25% 이하", status: m.seated >= 4 ? (m.top / m.seated <= 0.25 ? "ok" : "off") : "pending" }),
    kpiCard({ label: "매칭요청 0건 접속", value: "—", note: "지표 집계 연결 전", status: "pending" }),
    kpiCard({ label: "혼잡 알림 응답", value: "—", note: "실증 후 기준선", status: "pending" }),
  );

  // 흐름 블록
  const flow = el("section", "panel dashboard-flow");
  flow.setAttribute("aria-label", "오늘 흐름");
  const flowHead = el("div", "dash-row");
  flowHead.append(el("h2", undefined, "오늘 흐름"), el("span", "muted", `수락 → 착석 ${pct(m.seated, m.accepted)}`));
  const steps = el("div", "dash-steps");
  const stepData: [string, number, number | null][] = [["수락", m.accepted, null], ["도착 인증", m.arrived, m.accepted], ["착석", m.seated, m.arrived]];
  stepData.forEach(([label, value, prev], index) => {
    const step = el("div", `dash-step step-${index}`);
    if (prev !== null) step.append(el("small", undefined, pct(value, prev)));
    step.append(el("b", "data-value", String(value)), el("span", undefined, label));
    steps.append(step);
  });
  flow.append(flowHead, steps);

  // 피드: 실제(강조) 먼저, 최근 6초 안의 착석은 맨 위 고정, 그 아래 더미
  const feed = el("section", "panel dashboard-feed");
  const feedHead = el("div", "dash-row");
  const counts = el("span", "dash-counts");
  counts.append(el("span", "dash-count real", `실제 ${matches.length}`), el("span", "dash-count", `더미 ${dummy.length}`));
  feedHead.append(el("h2", undefined, "실시간 매칭 피드"), counts);
  const list = el("div", "feed-list");
  list.setAttribute("aria-live", "polite");
  feed.append(feedHead, list);

  const real = matches.toSorted((a, b) => eventTime(b).localeCompare(eventTime(a)));
  const entries: StoreMapEntry[] = [];
  for (const match of real) {
    const seated = match.state === "seated" && match.seatedAt !== null;
    const pinned = seated && now - new Date(match.seatedAt!).getTime() < PIN_MS;
    const item = el("article", `feed-item feed-real${pinned ? " feed-pinned feed-latest" : ""}`);
    item.dataset.testid = seated ? "dashboard-real-match" : "dashboard-real-progress";
    const details = el("div", "feed-details");
    details.append(el("span", "feed-state", stateLabels[match.state]), el("strong", undefined, `${match.store} · ${match.table}`), el("span", "feed-source", "실제 매칭"));
    const time = el("time", "data-value", formatTime(eventTime(match)));
    time.dateTime = eventTime(match);
    item.append(details, time);
    if (pinned) list.prepend(item); else list.append(item);
    entries.push({ store: match.store, element: item });
  }
  for (const event of dummy.slice(0, 30)) {
    const item = el("article", "feed-item feed-dummy");
    item.dataset.testid = "dashboard-dummy-event";
    const details = el("div", "feed-details");
    details.append(el("span", undefined, event.text), el("span", "feed-source", "더미"));
    const time = el("time", "data-value", formatTime(event.at));
    time.dateTime = event.at;
    item.append(details, time);
    list.append(item);
  }
  if (real.length === 0 && dummy.length === 0) list.append(el("p", "muted", "아직 실제 매칭이 없어요."));
  else if (real.length === 0) list.prepend(el("p", "muted feed-empty-real", "아직 실제 매칭이 없어요. 아래는 시연용 더미예요."));

  // 데이터 출처 (SR-F-31)
  const sources = el("footer", "dashboard-sources");
  sources.setAttribute("aria-label", "데이터 출처");
  sources.append(el("b", undefined, "데이터 출처"));
  for (const [name, period] of [
    ["실제 매칭 · 요요 서버", "실시간"],
    ["실시간 도시데이터(혼잡도) · 서울 열린데이터광장", "실시간"],
    ["일반음식점 인허가 · 서울 열린데이터광장", "조회 시점"],
    ["더미매장 · 트래픽 · 요요 더미 생성기", "시연용 더미"],
  ] as const) {
    const item = el("span", undefined, `${name} `);
    item.append(el("em", undefined, period));
    sources.append(item);
  }

  for (const [selector, node] of [
    [":scope > .dashboard-summary", summary],
    [":scope > .dashboard-flow", flow],
    [":scope > .dashboard-feed", feed],
    [":scope > .dashboard-sources", sources],
  ] as const) {
    const previous = container.querySelector(selector);
    if (previous) previous.replaceWith(node);
    else if (selector.includes("summary")) container.prepend(node);
    else container.append(node);
  }
  return entries;
}
