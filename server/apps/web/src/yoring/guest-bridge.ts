// main(apps/web) 손님 화면용 연결: 스냅샷을 받아 요링 표정·말풍선을 바꾸고, 챗 질문에 현재 화면 정보를 붙입니다.
import type { Snapshot } from "../../../../packages/contracts/index.ts";
import { mountYoringChat } from "./yoring-chat.ts";

const money = new Intl.NumberFormat("ko-KR");

export function connectYoringToGuest() {
  let latest: Readonly<Snapshot> | undefined;
  let lastKey = "";
  const chat = mountYoringChat({
    getContext: () => {
      if (!latest) return "";
      const offers = latest.offers.slice(0, 8).map(o =>
        `- ${o.store} ${o.table}, ${o.partySize}명, 혜택 ${o.benefit.label}(${money.format(o.benefit.amountWon)}원), ${o.expiresAt}까지${o.held ? ", 이미 잡힘" : ""}`);
      const match = latest.matches[0];
      return [
        offers.length ? `지금 뜬 빈자리 제안 ${latest.offers.length}개:\n${offers.join("\n")}` : "지금 뜬 빈자리 제안 없음",
        match ? `손님 최근 매칭: ${match.store} ${match.table}, 상태 ${match.state}` : "손님 매칭 없음",
      ].join("\n");
    },
  });

  return function update(snapshot: Readonly<Snapshot>) {
    latest = snapshot;
    const match = snapshot.matches[0];
    const key = match ? `${match.id}:${match.state}` : "";
    if (key === lastKey) return;
    lastKey = key;
    if (!match) return chat.setMood("default");
    if (match.state === "held") chat.say(`${match.store} 자리 잡았어요! 시간 안에 도착해서 QR 찍어 줘요.`, "happy");
    else if (match.state === "arrived") chat.say("도착 확인했어요. 사장님이 착석 확인하면 혜택 확정!", "thinking");
    else if (match.state === "seated") chat.say(`착석 완료! ${match.benefit.label} 혜택 확정됐어요.`, "happy");
    else if (match.state === "expired") chat.say("앗, 시간이 지나서 자리가 풀렸어요. 다른 빈자리 같이 찾아봐요.", "sorry");
  };
}
