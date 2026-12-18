// 요링 챗봇 위젯 (프레임워크 없음). Vite 앱 어디서든 mountYoringChat() 한 줄로 붙습니다.
// React 앱은 YoringChat.tsx 래퍼를 쓰세요.
import defaultImg from "./img/default.png?inline";
import happyImg from "./img/happy.png?inline";
import sorryImg from "./img/sorry.png?inline";
import thinkingImg from "./img/thinking.png?inline";
import css from "./yoring-chat.css?inline";

export type YoringMood = "default" | "thinking" | "happy" | "sorry";
type Turn = { role: "user" | "assistant"; text: string };

export const yoringImages: Record<YoringMood, string> = {
  default: defaultImg, thinking: thinkingImg, happy: happyImg, sorry: sorryImg,
};

export type YoringChatOptions = {
  /** 붙일 위치. 기본 document.body */
  target?: HTMLElement;
  /** 챗 API 주소. 기본 "/api/yoring/chat" (같은 origin) */
  endpoint?: string;
  /** 첫 인사 */
  greeting?: string;
  /** 빠른 질문 버튼 */
  suggestions?: string[];
  /** 요청마다 서버에 같이 보낼 현재 화면 정보(가게 목록, 매칭 상태 등). 문자열 2000자까지 */
  getContext?: () => string;
  /** 처음부터 열어 둘지 */
  open?: boolean;
};

export type YoringChatController = {
  open(): void;
  close(): void;
  toggle(): void;
  /** 앱 이벤트를 요링 말풍선으로 보여 줌. 예: say("매칭 성공! 3분 거리예요", "happy") */
  say(text: string, mood?: YoringMood): void;
  /** 런처·헤더 표정만 바꿈. 예: 90초 대기 중 setMood("thinking") */
  setMood(mood: YoringMood): void;
  destroy(): void;
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function face(mood: YoringMood, className: string) {
  const img = el("img", className);
  img.src = yoringImages[mood];
  img.alt = "";
  img.draggable = false;
  return img;
}

export function mountYoringChat(options: YoringChatOptions = {}): YoringChatController {
  if (!document.getElementById("yoring-chat-style")) {
    const style = el("style");
    style.id = "yoring-chat-style";
    style.textContent = css;
    document.head.append(style);
  }
  const endpoint = options.endpoint ?? "/api/yoring/chat";
  const turns: Turn[] = [];
  let busy = false;

  const root = el("div", "yoring");
  const launcher = el("button", "yoring-launcher");
  launcher.type = "button";
  launcher.setAttribute("aria-label", "요링에게 물어보기");
  const launcherFace = face("default", "yoring-launcher-face");
  const badge = el("span", "yoring-badge");
  launcher.append(launcherFace, badge);

  const panel = el("section", "yoring-panel");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "요링 챗봇");
  const header = el("header", "yoring-header");
  const headerFace = face("default", "yoring-header-face");
  const titles = el("div", "yoring-titles");
  titles.append(el("strong", undefined, "요링"), el("span", undefined, "요요 골목 길잡이"));
  const closeBtn = el("button", "yoring-close", "×");
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "닫기");
  header.append(headerFace, titles, closeBtn);

  const log = el("div", "yoring-log");
  log.setAttribute("role", "log");
  log.setAttribute("aria-live", "polite");
  const chips = el("div", "yoring-chips");
  const form = el("form", "yoring-form");
  const input = el("input", "yoring-input");
  input.placeholder = "요링에게 물어보기";
  input.maxLength = 500;
  input.enterKeyHint = "send";
  const sendBtn = el("button", "yoring-send", "보내기");
  sendBtn.type = "submit";
  form.append(input, sendBtn);
  panel.append(header, log, chips, form);
  root.append(panel, launcher);
  (options.target ?? document.body).append(root);

  function setMood(mood: YoringMood) {
    launcherFace.src = yoringImages[mood];
    headerFace.src = yoringImages[mood];
  }

  function bubble(role: Turn["role"], text: string, mood: YoringMood = "default") {
    const row = el("div", `yoring-row yoring-${role}`);
    if (role === "assistant") row.append(face(mood, "yoring-avatar"));
    row.append(el("p", "yoring-bubble", text));
    log.append(row);
    log.scrollTop = log.scrollHeight;
    return row;
  }

  function say(text: string, mood: YoringMood = "default") {
    turns.push({ role: "assistant", text });
    bubble("assistant", text, mood);
    setMood(mood);
    if (!root.classList.contains("is-open")) root.classList.add("has-unread");
  }

  async function ask(text: string) {
    text = text.trim();
    if (!text || busy) return;
    busy = true;
    sendBtn.disabled = true;
    chips.hidden = true;
    input.value = "";
    turns.push({ role: "user", text });
    bubble("user", text);
    setMood("thinking");
    const typing = bubble("assistant", "", "thinking");
    typing.classList.add("is-typing");
    typing.querySelector(".yoring-bubble")!.innerHTML = "<i></i><i></i><i></i>";
    let reply = "앗, 지금은 연결이 잘 안 돼요. 잠깐 뒤에 다시 물어봐 줘요.";
    let mood: YoringMood = "sorry";
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: turns.slice(-12), context: options.getContext?.() ?? "" }),
      });
      const data = (await res.json()) as { reply?: string; mood?: YoringMood };
      if (data.reply) { reply = data.reply; mood = data.mood ?? "default"; }
    } catch { /* 위 기본 답 사용 */ }
    typing.remove();
    say(reply, mood);
    busy = false;
    sendBtn.disabled = false;
    input.focus();
  }

  const suggestions = options.suggestions ?? ["요요 어떻게 써?", "가입해야 돼?", "얼마나 기다려?", "도착 인증은 어떻게 해?"];
  for (const s of suggestions) {
    const chip = el("button", "yoring-chip", s);
    chip.type = "button";
    chip.addEventListener("click", () => void ask(s));
    chips.append(chip);
  }

  const open = () => {
    root.classList.add("is-open");
    root.classList.remove("has-unread");
    launcher.setAttribute("aria-expanded", "true");
    setTimeout(() => input.focus(), 50);
  };
  const close = () => {
    root.classList.remove("is-open");
    launcher.setAttribute("aria-expanded", "false");
  };
  const toggle = () => (root.classList.contains("is-open") ? close() : open());

  launcher.addEventListener("click", toggle);
  closeBtn.addEventListener("click", close);
  form.addEventListener("submit", event => { event.preventDefault(); void ask(input.value); });
  const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  say(options.greeting ?? "안녕하세요, 요링이에요! 오늘 밤 갈 골목 가게, 같이 찾아볼까요?", "happy");
  root.classList.remove("has-unread");
  setMood("default");
  if (options.open) open();

  return {
    open, close, toggle, say, setMood,
    destroy() { document.removeEventListener("keydown", onKey); root.remove(); },
  };
}
