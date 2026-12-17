import {
  amountInBenefitRange, api, benefitRange, maxCertificateBytes, onboardingApi, onboardingBenefitLabels,
  onboardingSeatLabels, type OnboardingBenefitKind, type OnboardingStatus, type PermitQuery,
  type StoreRegistration,
} from "../../../packages/contracts/index.ts";

async function request<T>(path: string, body?: unknown): Promise<T> {
  const headers = { "X-Yoyo-Role": "owner", ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? "잠시 후 다시 시도해 주세요.");
  return result as T;
}

function el<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, content?: string, cls?: string) {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (cls) node.className = cls;
  return node;
}

function control(label: string, action?: () => void, secondary = false) {
  const node = el("button", label, secondary ? "button secondary" : "button");
  node.type = action ? "button" : "submit";
  if (action) node.addEventListener("click", action);
  return node;
}

function labelFor(label: string, input: HTMLInputElement | HTMLSelectElement) {
  const node = el("label", label);
  node.htmlFor = input.id;
  return node;
}

function field(id: string, value: string, type: "text" | "number" | "file" = "text") {
  const node = el("input");
  node.id = id;
  node.type = type;
  if (type !== "file") {
    node.value = value;
    node.required = true;
  }
  return node;
}

function options(id: string, values: [string, string][], selected: string) {
  const node = el("select");
  node.id = id;
  for (const [value, label] of values) {
    const option = el("option", label);
    option.value = value;
    node.append(option);
  }
  node.value = selected;
  return node;
}

function asBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1]));
    reader.addEventListener("error", () => reject(new Error("첨부 파일을 읽지 못했어요.")));
    reader.readAsDataURL(file);
  });
}

const won = new Intl.NumberFormat("ko-KR");
const setupQuestions = [
  { field: "capacity", label: "테이블에 최대 몇 명이 앉나요?", min: 1, max: 30 },
  { field: "seat", label: "어떤 자리인가요?" },
  { field: "averageSpendWon", label: "평소 1인 평균 결제액은 얼마인가요?", min: 1000, max: 1_000_000 },
  { field: "lateAverageSpendWon", label: "22시 이후 1인 평균 결제액은 얼마인가요?", min: 1000, max: 1_000_000 },
] as const;

export async function renderOnboarding(app: HTMLElement, feedback: HTMLElement) {
  let status: OnboardingStatus;
  let verified: "live" | "demo" | undefined;
  let certificate: File | undefined;
  let details: PermitQuery & { businessNumber: string } = { name: "", roadAddress: "", businessNumber: "" };
  const settings: Omit<StoreRegistration, keyof typeof details | "certificate"> = {
    capacity: 4, seat: "테이블", averageSpendWon: 20_000, lateAverageSpendWon: 18_000, benefitKind: "percentage", benefitWon: null,
  };
  let step = 0;
  const hero = el("section", undefined, "hero");
  hero.append(el("p", "사장님 화면", "hero-label"), el("h1", "가게 등록"));
  const panel = el("section", undefined, "panel onboarding-panel");
  app.replaceChildren(hero, panel);

  async function attempt(button: HTMLButtonElement, run: () => Promise<void>) {
    button.disabled = true;
    panel.setAttribute("aria-busy", "true");
    feedback.textContent = "";
    try {
      await run();
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : "잠시 후 다시 시도해 주세요.";
    } finally {
      button.disabled = false;
      panel.setAttribute("aria-busy", "false");
    }
  }

  function sectionTitle(label: string) {
    const heading = el("h2", label);
    heading.tabIndex = -1;
    panel.replaceChildren(heading);
    return heading;
  }

  function ownerEntry(label: string, useDemo: boolean) {
    const button = control(label, () => {
      void attempt(button, async () => {
        await request(onboardingApi.selectDemo, { useDemo });
        location.assign("/owner");
      });
    }, useDemo);
    return button;
  }

  function identity(focus = true) {
    const heading = sectionTitle("사업장 확인");
    const form = el("form", undefined, "onboarding-form");
    const name = field("business-name", details.name);
    const address = field("business-address", details.roadAddress);
    address.placeholder = "서울특별시 성동구 도로명 건물번호";
    const number = field("business-number", details.businessNumber);
    number.inputMode = "numeric";
    const upload = field("business-certificate", "", "file");
    upload.accept = "image/jpeg,image/png,image/webp,application/pdf";
    upload.setAttribute("aria-describedby", "certificate-hint");
    const hint = el("p", "등록증을 촬영하거나 첨부한 뒤 번호를 입력하세요. 파일은 최대 2MB이며 저장하지 않습니다.", "muted");
    hint.id = "certificate-hint";
    const filename = el("p", certificate?.name, "muted file-summary");
    upload.addEventListener("change", () => {
      certificate = upload.files?.[0];
      filename.textContent = certificate?.name ?? "";
    });

    const actions = el("div", undefined, "actions");
    const verify = control(verified ? "다시 확인" : "영업 상태 확인");
    const fill = control("시연 정보 입력", () => {
      name.value = "요요 시연 매장";
      address.value = "서울특별시 성동구 시연길 1";
      number.value = "123-45-67890";
      form.dispatchEvent(new Event("input"));
    }, true);
    const advance = control("이 가게로 등록", () => {
      if (!verified) return;
      step = 0;
      settingsStep();
    });
    advance.hidden = !verified;
    const verification = el("p", verified === "demo" ? "영업 중 · 시연 값" : verified === "live" ? "영업 중 · 실제 조회" : undefined, "status-chip");
    verification.hidden = !verified;
    form.addEventListener("input", () => {
      if (!verified) return;
      verified = undefined;
      verify.textContent = "영업 상태 확인";
      verification.hidden = true;
      advance.hidden = true;
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      void attempt(verify, async () => {
        details = { name: name.value.trim(), roadAddress: address.value.trim(), businessNumber: number.value.trim() };
        if (!certificate && details.businessNumber.replace(/-/g, "") !== "1234567890") {
          throw new Error("사업자등록증을 먼저 첨부하세요.");
        }
        if (certificate && certificate.size > maxCertificateBytes) throw new Error("등록증 파일은 최대 2MB입니다.");
        const result = await request<{ source: "demo" | "live" }>(onboardingApi.verify, details);
        verified = result.source;
        verification.textContent = verified === "demo" ? "영업 중 · 시연 값" : "영업 중 · 실제 조회";
        verification.hidden = false;
        advance.hidden = false;
        verify.textContent = "다시 확인";
        advance.focus();
      });
    });

    actions.append(verify, fill, advance);
    form.append(labelFor("사업자등록증 촬영 또는 첨부", upload), upload, hint, filename,
      labelFor("사업자등록번호", number), number, labelFor("매장명", name), name,
      labelFor("도로명 주소", address), address, verification, actions);
    panel.append(form, ownerEntry("시연용 원클릭 로그인", true));
    if (focus) heading.focus();
  }

  function settingsStep() {
    const question = setupQuestions[step];
    const heading = sectionTitle(`매장 설정 ${step + 1}/${setupQuestions.length}`);
    const form = el("form", undefined, "onboarding-form");
    const input = question.field === "seat"
      ? options(question.field, onboardingSeatLabels.map(label => [label, label]), settings.seat)
      : field(question.field, String(settings[question.field]), "number");
    if (input instanceof HTMLInputElement && question.field !== "seat") {
      input.min = String(question.min);
      input.max = String(question.max);
      input.inputMode = "numeric";
    }
    const back = control("이전", () => {
      if (step === 0) identity();
      else { step--; settingsStep(); }
    }, true);
    const next = control("계속");
    const actions = el("div", undefined, "actions");
    actions.append(back, next);
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      if (question.field === "seat") settings.seat = input.value as StoreRegistration["seat"];
      else settings[question.field] = Number(input.value);
      step++;
      if (step < setupQuestions.length) settingsStep();
      else benefitStep();
    });
    const prompt = el("p", question.field === "averageSpendWon" || question.field === "lateAverageSpendWon"
      ? "혜택 기준 범위 계산에만 사용합니다." : undefined, "muted");
    form.append(labelFor(question.label, input), input);
    if (prompt.textContent) form.append(prompt);
    form.append(actions);
    panel.append(form);
    heading.focus();
  }

  function benefitStep() {
    const heading = sectionTitle("기준 혜택 설정");
    const form = el("form", undefined, "onboarding-form");
    const choice = options("onboarding-benefit", Object.entries(onboardingBenefitLabels), settings.benefitKind);
    const amount = field("onboarding-amount", settings.benefitWon?.toString() ?? "", "number");
    amount.inputMode = "numeric";
    const amountLabel = labelFor("혜택 금액(원) 직접 입력", amount);
    const range = el("p", undefined, "muted");
    const rule = el("p", undefined, "onboarding-error");
    rule.setAttribute("role", "status");
    const save = control("설정 저장");
    const ranges = [
      benefitRange(settings.capacity, settings.averageSpendWon),
      benefitRange(settings.capacity, settings.lateAverageSpendWon),
    ];
    const min = Math.max(...ranges.map(value => value.min));
    const max = Math.min(...ranges.map(value => value.max));
    function update() {
      const isPercentage = choice.value === "percentage";
      amount.hidden = amountLabel.hidden = isPercentage;
      amount.required = !isPercentage;
      const rangeText = ({ min, max }: { min: number; max: number }) => min > max
        ? "설정 가능한 혜택 없음"
        : `${won.format(min)}~${won.format(max)}원`;
      range.textContent = `${settings.capacity}명 기준 · 평상시 ${rangeText(ranges[0])} · 22시 이후 ${rangeText(ranges[1])}`;
      const valid = isPercentage ? ranges.every(value => value.min <= value.max) : amountInBenefitRange(Number(amount.value), { min, max });
      rule.textContent = valid ? "" : min > max && !isPercentage
        ? "평상시와 심야에 공통으로 적용할 금액이 없어요. 10% 할인을 선택하거나 결제액을 조정하세요."
        : "인원과 평균 결제액에 맞는 기준 범위를 확인하세요.";
      save.disabled = !valid;
    }
    choice.addEventListener("change", update);
    amount.addEventListener("input", update);
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (save.disabled || !verified) return;
      void attempt(save, async () => {
        const benefitKind = choice.value as OnboardingBenefitKind;
        settings.benefitKind = benefitKind;
        settings.benefitWon = benefitKind === "percentage" ? null : Number(amount.value);
        const input: StoreRegistration = { ...details, ...settings, certificate: certificate ? await asBase64(certificate) : null };
        const result = await request<{ source: "demo" | "live" }>(onboardingApi.register, input);
        certificate = undefined;
        const done = sectionTitle("설정이 완료됐어요!");
        panel.append(el("p", result.source === "demo" ? "시연 값으로 매장 설정을 저장했어요." : "확인한 사업장 설정을 저장했어요."),
          ownerEntry("매칭요청 보내기", false));
        done.focus();
      }).then(() => { if (save.isConnected) update(); });
    });
    const actions = el("div", undefined, "actions");
    actions.append(control("이전", () => { step = setupQuestions.length - 1; settingsStep(); }, true), save);
    form.append(labelFor("혜택 종류", choice), choice, range, amountLabel, amount, rule, actions);
    panel.append(form);
    update();
    heading.focus();
  }

  await request(api.session, { role: "owner" });
  status = await request<OnboardingStatus>(onboardingApi.status);
  if (status.registered) {
    sectionTitle("등록한 매장이 있어요");
    panel.append(el("p", status.source === "demo" ? "시연 값으로 저장한 매장입니다." : "확인한 사업장으로 이어서 진행하세요."),
      ownerEntry("등록한 매장 열기", false), ownerEntry("시연용 원클릭 로그인", true));
  } else {
    identity(false);
  }
}
