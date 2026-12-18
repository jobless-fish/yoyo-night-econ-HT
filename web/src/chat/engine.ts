// 홈 챗봇의 대화 엔진 자리. 요링(팀원이 만드는 실제 채팅 챗봇)은 이 파일의 yoring 만 바꿔 끼우면 홈 챗봇 칸에 들어간다.
//  - yoring 이 null 이면: 기본 질문 버튼만 보인다 (지금 상태).
//  - yoring 을 넣으면: 아래에 입력칸이 생기고, 손님이 직접 쓴 글은 yoring.ask 로 간다.
//    기본 질문 버튼(서울시 앱 4개 안내)은 그대로 남고, 그 답은 아래 STARTERS 의 확인된 문장을 쓴다.
// 화면 쪽(NightChat.tsx)이 맡는 것: 말풍선 · 입력 중 표시 · 열고 닫는 애니메이션 · 시간 초과(ASK_TIMEOUT_MS) · 오류 말풍선.

export type ChatApp = { name: string; ios: string; aos: string };
/** 봇 말풍선 하나. href: 서울시 안내 링크, app: 'OO 앱 열기' 버튼 */
export type ChatReply = { text: string; href?: string; app?: ChatApp };
export type ChatMsg = ChatReply & { me: boolean };

export type ChatEngine = {
  /** 열린 챗봇 위쪽 제목 (예: '요링') */
  title: string;
  /** 입력칸 안내 글 */
  placeholder?: string;
  /** 손님이 쓴 글에 답한다. 여러 말풍선이면 배열로. 실패하면 throw (화면이 오류 말풍선을 띄운다). signal 로 시간 초과 시 취소된다. */
  ask: (text: string, history: ChatMsg[], signal: AbortSignal) => Promise<ChatReply | ChatReply[]>;
};

/** ▼ 요링을 여기에 넣는다. 예: export const yoring: ChatEngine = { title: '요링', placeholder: '밤에 궁금한 걸 물어보세요', ask: async (text, history, signal) => { ... } }; */
export const yoring: ChatEngine | null = null;

export const ASK_TIMEOUT_MS = 15000;

const playSearch = (q: string) => `https://play.google.com/store/search?q=${encodeURIComponent(q)}&c=apps`;
// 앱 링크: iOS 는 App Store 앱 번호, Android 는 서울페이+만 확인된 패키지 이름이고 나머지는 Play 스토어 검색으로 연결
export const APP_PAY: ChatApp = { name: '서울페이+', ios: 'https://apps.apple.com/kr/app/id6479675842', aos: 'https://play.google.com/store/apps/details?id=com.bizplay.seoul.pay' };
export const APP_SAFE: ChatApp = { name: '안심이', ios: 'https://apps.apple.com/kr/app/id1204100862', aos: playSearch('서울시 안심이') };
export const APP_HEALTH: ChatApp = { name: '손목닥터9988', ios: 'https://apps.apple.com/kr/app/id6456750933', aos: playSearch('손목닥터9988') };
export const APP_ON: ChatApp = { name: '서울온', ios: 'https://apps.apple.com/kr/app/id1543117655', aos: playSearch('서울온') };
export const appLink = (a: ChatApp) => (/iPhone|iPad|iPod/.test(navigator.userAgent) ? a.ios : a.aos);

/** 기본 질문: 주제마다 하나. 버튼을 누르면 바로 묻고 답한다. 답은 서울시 공식 안내 기준 (지어낸 정보 없음). */
export const STARTERS: { key: string; label: string; q: string; reply: ChatReply }[] = [
  { key: 'pay', label: '달빛상품권', q: '달빛상품권이 뭐예요?',
    reply: { text: '서울 달빛야장 6곳과 그 동네 서울사랑상품권 가맹점에서 쓰는 10% 할인 상품권이에요. 오후 5시부터 밤 12시까지 결제되고, 서울페이+ 앱에서 사요.', href: 'https://mediahub.seoul.go.kr/archives/2019784', app: APP_PAY } },
  { key: 'safe', label: '안심귀가', q: '혼자 귀가할 때 도움받을 수 있나요?',
    reply: { text: '안심귀가스카우트 대원이 집까지 함께 걸어 줘요. 안심이 앱에서 24시간 무료로 신청할 수 있어요. 위급할 땐 바로 112에 전화하세요.', href: 'https://news.seoul.go.kr/welfare/archives/517373', app: APP_SAFE } },
  { key: 'pharmacy', label: '심야약국', q: '밤에 문 연 약국은요?',
    reply: { text: '공공심야약국 39곳이 밤 10시부터 새벽 1시까지 열어요. 손목닥터9988 앱 배너나 스마트서울맵에서 위치를 볼 수 있어요. 가기 전에 전화로 확인해 주세요.', href: 'https://mediahub.seoul.go.kr/archives/2016938', app: APP_HEALTH } },
  { key: 'facility', label: '공공시설', q: '밤에 운동할 곳 있나요?',
    reply: { text: '서울 체육시설 269곳이 시설에 따라 최대 밤 12시까지 열어요. 도서관·문화·체육시설은 서울온 앱에서 이용할 수 있어요.', href: 'https://mediahub.seoul.go.kr/archives/2019126', app: APP_ON } },
];
