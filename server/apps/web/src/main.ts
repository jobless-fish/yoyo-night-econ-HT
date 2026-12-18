import jsQR from "jsqr";
import QRCode from "qrcode";
import { stateLabels, type Match, type Offer, type Role, type Snapshot } from "../../../packages/contracts/index.ts";
import { renderOnboarding } from "./onboarding.ts";
import { formatTime, renderDashboard } from "../admin/matching-feed.ts";
import { createSeongsuMap, type StoreMapEntry } from "./seongsu-map.ts";
import { createServerStore, type ServerAction } from "./store/server-store.ts";
import "../ui/tokens.css";
import "./guest-offers.css";
// 요링 챗봇 위젯은 잠시 뺐다 (12/18 주인님 요청). 다시 넣을 땐 아래 두 줄과 이 import를 되살린다:
// import { connectYoringToGuest } from "./yoring/guest-bridge.ts";
import foodIcon from "./assets/cooked-rice.png?inline";

const app = document.querySelector<HTMLElement>("#app")!;
const feedback = document.querySelector<HTMLElement>("#feedback")!;
const labels = { guest: "손님 화면", owner: "사장님 화면", dashboard: "운영 대시보드" };
const paths = { guest: "/guest", owner: "/onboarding", dashboard: "/admin" };
document.querySelector<HTMLAnchorElement>('nav a[href="/owner"]')?.setAttribute("href", paths.owner);
const title = { guest: "오늘 갈 골목 가게", owner: "빈 테이블을 매칭하세요", dashboard: "실시간 매칭 현황" };
const money = new Intl.NumberFormat("ko-KR");

function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, text?: string, className?: string) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label: string, testId?: string, secondary = false) {
  const control = element("button", label, secondary ? "button secondary" : "button");
  control.type = "button";
  if (testId) control.dataset.testid = testId;
  return control;
}

function panel(heading: string) {
  const section = element("section", undefined, "panel");
  section.append(element("h2", heading));
  return section;
}

function locationOfGuest(): Promise<GeolocationCoordinates> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("브라우저에서 위치 인증을 사용할 수 없어요."));
    navigator.geolocation.getCurrentPosition(
      position => resolve(position.coords),
      () => reject(new Error("위치 권한을 허용하고 매장 가까이에서 다시 시도하세요.")),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
    );
  });
}

function renderHome() {
  const hero = element("section", undefined, "hero home-hero");
  hero.append(element("h1", "오늘 밤, 빈자리를 찾아요"), element("p", "근처 매장의 매칭요청을 보고 가고 싶은 곳을 골라보세요."));
  const links = element("div", undefined, "entry-grid");
  for (const role of ["guest", "owner", "dashboard"] as const) {
    const link = element("a", undefined, "entry");
    link.href = paths[role];
    link.append(element("strong", labels[role]), element("span", "→"));
    links.append(link);
  }
  app.replaceChildren(hero, links);
}

function addOffer(container: HTMLElement, offer: Offer, action: (control: HTMLButtonElement) => void) {
  const card = element("article", undefined, "offer card");
  const details = element("div", undefined, "offer-details");
  const thumbnail = element("img", undefined, "offer-thumbnail");
  thumbnail.src = foodIcon;
  thumbnail.alt = "";
  const header = element("div", undefined, "offer-heading");
  header.append(thumbnail, element("h3", offer.store, "offer-store"));
  details.append(
    header,
    element("p", `${offer.partySize}인 자리 · ${offer.table}`, "offer-capacity data-value"),
    element("p", `매칭요청 ${formatTime(offer.expiresAt)}까지`, "offer-meta muted data-value"),
    element("strong", `${offer.benefit.label} · ${money.format(offer.benefit.amountWon)}원`, "bd-gift benefit"),
  );
  const choose = button("이 혜택 고르기", "accept-request");
  choose.addEventListener("click", () => action(choose));
  card.append(details, choose);
  container.append(card);
  return card;
}

function arrivalPanel(match: Match, submit: (input: string, control: HTMLButtonElement) => void) {
  const form = element("form", undefined, "arrival-form");
  const label = element("label", "매장 QR 값");
  label.htmlFor = "venue-qr";
  const qr = element("input");
  qr.id = "venue-qr";
  qr.required = true;
  qr.placeholder = "매장 QR에 표시된 값";
  const controls = element("div", undefined, "actions");
  const scan = button("카메라로 스캔", undefined, true);
  const confirm = button("도착 인증", "scan-arrival-qr");
  confirm.type = "submit";
  controls.append(scan, confirm);
  const video = element("video");
  video.playsInline = true;
  video.muted = true;
  video.hidden = true;
  const canvas = element("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  let stream: MediaStream | undefined;
  let frame = 0;
  function stop() {
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = undefined;
    video.srcObject = null;
    video.hidden = true;
    cancelAnimationFrame(frame);
  }
  scan.addEventListener("click", async () => {
    if (stream) {
      stop();
      return;
    }
    scan.disabled = true;
    try {
      if (!navigator.mediaDevices || !context) throw new Error("카메라를 사용할 수 없어요.");
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (!form.isConnected) { stop(); return; }
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      const read = () => {
        if (!form.isConnected) { stop(); return; }
        if (video.videoWidth && video.videoHeight) {
          canvas.width = Math.min(640, video.videoWidth);
          canvas.height = Math.round(canvas.width * video.videoHeight / video.videoWidth);
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const image = context.getImageData(0, 0, canvas.width, canvas.height);
          const result = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
          if (result?.data) {
            qr.value = result.data;
            stop();
            qr.focus();
            return;
          }
        }
        frame = requestAnimationFrame(read);
      };
      frame = requestAnimationFrame(read);
    } catch {
      stop();
      feedback.textContent = "카메라를 열지 못했어요. 매장 QR 값을 직접 입력할 수 있어요.";
    } finally {
      scan.disabled = false;
    }
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (match.arrivalToken) submit(qr.value.trim(), confirm);
  });
  form.append(label, qr, controls, video);
  return { form, stop };
}

async function run(role: Role) {
  document.title = `${labels[role]} · 요요`;
  const nav = document.querySelector<HTMLAnchorElement>(`nav a[href="${paths[role]}"]`);
  nav?.setAttribute("aria-current", "page");
  const hero = element("section", undefined, `hero ${role}-hero`);
  const connection = element("span", "연결 중", "status-chip live offline");
  connection.setAttribute("role", "status");
  if (role === "owner") hero.append(element("p", labels[role], "hero-label"));
  hero.append(element("h1", title[role]), connection);
  const content = element("div", undefined, "content");
  const layout = role === "guest" ? element("div", undefined, "guest-layout") : undefined;
  const guestControls = layout ? element("div", undefined, "guest-toolbar panel") : undefined;
  const adminFreshness = role === "dashboard" ? element("time", undefined, "dashboard-updated muted data-value") : undefined;
  if (adminFreshness) hero.append(adminFreshness);
  let usableMap = false;
  let showList = false;
  let partyFilter = "";
  let selectedOfferId: string | undefined;
  let redrawGuestControls = () => {};
  const map = role === "owner" ? undefined : createSeongsuMap(role === "guest", ready => {
    usableMap = ready;
    redrawGuestControls();
  });
  if (layout && map && guestControls) {
    guestControls.hidden = true;
    layout.append(guestControls, map.section, content);
    app.append(hero, layout);
  } else {
    if (map) {
      content.classList.add("dashboard-layout");
      content.append(map.section);
    }
    app.append(hero, content);
  }
  const store = await createServerStore(role, online => {
    connection.textContent = online ? "실시간 연결" : "다시 연결 중";
    connection.classList.toggle("offline", !online);
  });
  let stopScanner: (() => void) | undefined;
  const acceptKeys = new Map<string, string>();

  async function act(action: ServerAction | (() => Promise<ServerAction>), control: HTMLButtonElement) {
    const target = control.dataset.testid;
    control.disabled = true;
    feedback.textContent = "";
    try {
      await store.dispatch(typeof action === "function" ? await action() : action);
      feedback.textContent = "처리되었습니다.";
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : "잠시 후 다시 시도해 주세요.";
      if (typeof action !== "function") await store.refresh().catch(() => undefined);
    } finally {
      control.disabled = false;
      if (!control.isConnected && target) {
        content.querySelector<HTMLButtonElement>(`[data-testid="${target}"]`)?.focus();
      }
    }
  }

  function renderGuest(snapshot: Readonly<Snapshot>): StoreMapEntry[] {
    const current = snapshot.matches.find(match => match.state === "held" || match.state === "arrived");
    if (map) map.section.hidden = Boolean(current);
    if (guestControls) guestControls.hidden = Boolean(current);
    redrawGuestControls = () => {};
    if (current) {
      const section = panel(stateLabels[current.state]);
      section.classList.add("guest-status-panel");
      section.append(
        element("p", current.state === "held" ? `${formatTime(current.holdUntil)}까지 도착` : "사장님의 착석 확인을 기다리고 있어요.", current.state === "held" ? "arrival-deadline data-value" : "muted"),
        element("p", `${current.store} · ${current.table}`),
        element("p", `${current.benefit.label} · ${money.format(current.benefit.amountWon)}원`, "benefit"),
      );
      if (current.state === "held" && current.arrivalToken) {
        const token = current.arrivalToken;
        const arrival = arrivalPanel(current, (qr, control) => {
          void act(async () => {
            const { latitude, longitude } = await locationOfGuest();
            return { type: "arrive", id: current.id, input: { qr, token, latitude, longitude } };
          }, control);
        });
        section.append(arrival.form);
        stopScanner = arrival.stop;
      }
      content.append(section);
      return [{ store: current.store, element: section }];
    }
    const latest = snapshot.matches[0];
    if (latest?.state === "seated") {
      const coupon = panel("혜택 쿠폰");
      coupon.classList.add("coupon");
      coupon.dataset.testid = "benefit-coupon";
      coupon.append(element("strong", `${latest.benefit.label} · ${money.format(latest.benefit.amountWon)}원`, "benefit coupon-value data-value"),
        element("p", latest.store), element("p", "매장 직원에게 보여주세요.", "muted"));
      content.append(coupon);
    } else if (latest?.state === "expired") {
      content.append(element("p", "홀드 시간이 끝났어요. 30분 후 다시 요청할 수 있어요.", "panel"));
    }
    if (map && layout) {
      const coupon = content.querySelector<HTMLElement>(".coupon");
      if (coupon) layout.prepend(coupon);
    }
    const offers = panel("주변 매칭요청");
    offers.classList.add("guest-offers");
    const controls = element("div", undefined, "offer-controls");
    const label = element("label", "인원");
    label.htmlFor = "guest-party-size";
    const size = element("select");
    size.id = label.htmlFor;
    const sizes = [...new Set([partyFilter, ...snapshot.offers.map(offer => String(offer.partySize))])]
      .filter(Boolean).sort((a, b) => Number(a) - Number(b));
    for (const value of ["", ...sizes]) {
      const option = element("option", value ? `${value}인` : "전체 인원");
      option.value = value;
      size.append(option);
    }
    size.value = partyFilter;
    const sizeField = element("div", undefined, "offer-size-field");
    sizeField.append(label, size);
    const toggle = button("목록 보기", undefined, true);
    toggle.setAttribute("aria-controls", "guest-offer-cards");
    controls.append(sizeField, toggle);
    const previous = button("이전", undefined, true);
    const next = button("다음", undefined, true);
    const navigation = element("div", undefined, "offer-rail-nav");
    previous.setAttribute("aria-label", "이전 매칭요청");
    next.setAttribute("aria-label", "다음 매칭요청");
    navigation.append(previous, next);
    controls.append(navigation);
    const empty = element("p", "지금 받은 매칭요청이 없어요.", "muted");
    const cards = element("div", undefined, "offer-grid");
    cards.id = "guest-offer-cards";
    const entries = snapshot.offers.map(offer => {
      const card = addOffer(cards, offer, control => {
        const key = acceptKeys.get(offer.id) ?? crypto.randomUUID();
        acceptKeys.set(offer.id, key);
        void act({ type: "accept", id: offer.id, key }, control);
      });
      return {
        offer, store: offer.store, element: card, icon: foodIcon,
        onSelect: () => selectOffer(offer.id, true),
      };
    });

    function filtered() {
      return entries.filter(entry => !partyFilter || String(entry.offer.partySize) === partyFilter);
    }

    function selectOffer(id: string, reveal: boolean) {
      const options = filtered();
      const index = options.findIndex(entry => entry.offer.id === id);
      const selected = options[index];
      if (!selected) return;
      selectedOfferId = id;
      for (const entry of entries) entry.element.classList.toggle("offer-selected", entry === selected);
      map?.highlight(selected.store);
      previous.disabled = index === 0;
      next.disabled = index === options.length - 1;
      if (reveal && cards.classList.contains("offer-rail")) {
        cards.scrollLeft = selected.element.offsetLeft - options[0].element.offsetLeft;
      }
    }

    function chooseAdjacent(direction: -1 | 1) {
      const options = filtered();
      const index = options.findIndex(entry => entry.offer.id === selectedOfferId);
      const target = options[index + direction];
      if (target) selectOffer(target.offer.id, true);
    }

    previous.addEventListener("click", () => chooseAdjacent(-1));
    next.addEventListener("click", () => chooseAdjacent(1));
    cards.addEventListener("scroll", () => {
      if (!cards.classList.contains("offer-rail")) return;
      const options = filtered();
      const origin = options[0]?.element.offsetLeft ?? 0;
      const closest = options.reduce<typeof options[number] | undefined>((best, entry) => {
        const distance = Math.abs(entry.element.offsetLeft - origin - cards.scrollLeft);
        return !best || distance < Math.abs(best.element.offsetLeft - origin - cards.scrollLeft) ? entry : best;
      }, undefined);
      if (closest) selectOffer(closest.offer.id, false);
    });

    redrawGuestControls = () => {
      const options = filtered();
      const selected = options.find(entry => entry.offer.id === selectedOfferId) ?? options[0];
      selectedOfferId = selected?.offer.id;
      const rail = usableMap && !showList && options.length > 1;
      cards.classList.toggle("offer-rail", rail);
      navigation.hidden = !rail;
      toggle.hidden = !usableMap || options.length < 2;
      toggle.textContent = showList ? "가로 카드 보기" : "목록 보기";
      toggle.setAttribute("aria-pressed", String(showList));
      empty.hidden = options.length > 0;
      empty.textContent = partyFilter ? "선택한 인원에 맞는 자리가 없어요." : "지금 받은 매칭요청이 없어요.";
      for (const entry of entries) {
        entry.element.hidden = Boolean(partyFilter && String(entry.offer.partySize) !== partyFilter);
        entry.element.classList.remove("offer-selected");
      }
      if (selected) selectOffer(selected.offer.id, true);
    };

    size.addEventListener("change", () => {
      partyFilter = size.value;
      redrawGuestControls();
      map?.update(filtered());
    });
    toggle.addEventListener("click", () => {
      showList = !showList;
      redrawGuestControls();
      map?.update(filtered());
    });
    guestControls?.replaceChildren(controls);
    offers.append(empty, cards);
    content.append(offers);
    redrawGuestControls();
    return filtered();
  }

  function renderOwner(snapshot: Readonly<Snapshot>) {
    const publish = panel("매칭요청 보내기");
    const form = element("form", undefined, "publish-form");
    const select = element("select");
    select.id = "table";
    for (const table of snapshot.tables) {
      const option = element("option", `${table.label}${table.available ? "" : " · 이용 중"}`);
      option.value = table.id;
      option.disabled = !table.available;
      select.append(option);
    }
    const tableLabel = element("label", "테이블");
    tableLabel.htmlFor = select.id;
    const party = element("input");
    party.id = "party-size";
    party.type = "number";
    party.min = "1";
    party.value = "4";
    party.required = true;
    const partyLabel = element("label", "인원");
    partyLabel.htmlFor = party.id;
    const benefit = element("select");
    benefit.id = "benefit";
    const availableBenefits = snapshot.configuredBenefit ? [["preset", snapshot.configuredBenefit]] :
      [["preset", "시연용 4,000원 금액할인"], ["percentage", "10% 금액할인"]];
    for (const [value, label] of availableBenefits) {
      const option = element("option", label);
      option.value = value;
      benefit.append(option);
    }
    const benefitLabel = element("label", "기준 혜택");
    benefitLabel.htmlFor = benefit.id;
    const submit = button("매칭요청 보내기", "publish-request");
    submit.type = "submit";
    submit.disabled = !snapshot.tables.some(table => table.available);
    function selectCapacity() {
      party.max = String(snapshot.tables.find(table => table.id === select.value)?.capacity ?? 1);
      if (Number(party.value) > Number(party.max)) party.value = party.max;
    }
    selectCapacity();
    select.addEventListener("change", selectCapacity);
    form.addEventListener("submit", event => {
      event.preventDefault();
      void act({ type: "publish", input: {
        tableId: select.value, partySize: Number(party.value),
        benefit: benefit.value === "percentage" ? "percentage" : "preset",
      } }, submit);
    });
    form.append(tableLabel, select, partyLabel, party, benefitLabel, benefit, submit);
    publish.append(form);
    for (const offer of snapshot.offers) publish.append(element("p", `${offer.table} 매칭요청 전송됨 · ${formatTime(offer.expiresAt)}까지`, "muted"));
    const matches = panel("테이블 매칭");
    if (snapshot.matches.length === 0) matches.append(element("p", "아직 수락한 손님이 없어요.", "muted"));
    for (const match of snapshot.matches) {
      const item = element("article", undefined, "feed-item");
      item.append(element("strong", match.table), element("span", stateLabels[match.state], "status-chip"));
      if (match.state === "arrived") {
        const confirm = button("착석 완료", "confirm-seating");
        confirm.addEventListener("click", () => { void act({ type: "seat", id: match.id }, confirm); });
        item.append(confirm);
      }
      matches.append(item);
    }
    if (snapshot.venueQr) {
      const qr = element("details", undefined, "panel qr-panel");
      qr.append(element("summary", "시연 매장 QR"));
      const image = element("img");
      image.alt = "시연 매장 도착 인증 QR";
      image.width = 176;
      image.height = 176;
      const text = element("code", snapshot.venueQr, "muted");
      text.dataset.testid = "venue-qr-value";
      void QRCode.toDataURL(snapshot.venueQr, { width: 176, margin: 2 }).then(url => { image.src = url; }).catch(() => image.remove());
      qr.append(image, text);
      content.append(publish, matches, qr);
    } else {
      content.append(publish, matches);
    }
  }

  function render(snapshot: Readonly<Snapshot>) {
    stopScanner?.();
    stopScanner = undefined;
    if (role === "dashboard") {
      const updatedAt = new Date().toISOString();
      if (adminFreshness) {
        adminFreshness.dateTime = updatedAt;
        adminFreshness.textContent = `마지막 데이터 갱신 ${formatTime(updatedAt)}`;
      }
      map?.update(renderDashboard(content, snapshot.matches));
      return;
    }
    layout?.querySelector(":scope > .coupon")?.remove();
    content.replaceChildren();
    if (role === "guest") { map?.update(renderGuest(snapshot)); }
    if (role === "owner") renderOwner(snapshot);
  }

  // const yoring = role === "guest" ? connectYoringToGuest() : undefined;
  render(await store.getSnapshot());
  store.subscribe(render);
  // Close media and live connection when navigating, including pages stored by the browser back cache.
  window.addEventListener("pagehide", () => { stopScanner?.(); store.close(); }, { once: true });
  window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
}

const route = location.pathname === "/guest" ? "guest" : location.pathname === "/owner" ? "owner" : location.pathname === "/admin" ? "dashboard" : undefined;
if (route || location.pathname === "/onboarding") {
  if (!route) document.querySelector<HTMLAnchorElement>('nav a[href="/onboarding"]')?.setAttribute("aria-current", "page");
  const ready = route ? run(route) : renderOnboarding(app, feedback);
  void ready.catch(() => {
    const retry = button("다시 연결");
    retry.addEventListener("click", () => location.reload());
    app.append(element("p", "시연 화면을 열지 못했어요.", "panel"), retry);
  }).finally(() => { app.setAttribute("aria-busy", "false"); });
} else {
  renderHome();
  app.setAttribute("aria-busy", "false");
}
