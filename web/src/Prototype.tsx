import { POST_MIN, benefitIssue, benefitRange, refParty, fitsParty, isAlcohol, seatCap, splitPlan, recommendScore, fairOrder } from './rules';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type InputHTMLAttributes } from 'react';

// 폰 모양 틀 없이 실제 웹앱으로 띄운다. 입력칸은 폰의 진짜 키보드를 쓰므로 일반 input 으로 둔다.
// 짧은 애니메이션 (LottieFiles 무료, Lottie Simple License · 색은 강조색으로 바꿈). 움직임 줄이기 설정이면 마지막 장면만 보여 준다.
// 원본 그림이 캔버스 가운데에 작게 그려진 것은 키워서 보여 준다
const ANIM_ZOOM = { check: 3.2, bell: 1.15, dots: 1.5, error: 1.1, star: 2.8 } as const;
function Anim({ name, size = 56, loop = false }: { name: 'check'|'bell'|'dots'|'error'|'star'; size?: number; loop?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let dead = false; let anim: { destroy(): void } | null = null;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    import('lottie-web/build/player/lottie_light').then(({ default: lottie }) => {
      if (dead || !ref.current) return;
      const a = lottie.loadAnimation({ container: ref.current, renderer: 'svg', loop: loop && !still, autoplay: !still, path: `/lottie/${name}.json` });
      if (still) a.addEventListener('DOMLoaded', () => a.goToAndStop(a.totalFrames - 1, true));
      anim = a;
    }).catch(() => {});
    return () => { dead = true; anim?.destroy(); };
  }, [name, loop]);
  return <div ref={ref} className="anim" style={{ width: size, height: size, ['--z' as string]: ANIM_ZOOM[name] }} aria-hidden="true" />;
}

const KeyboardInput = (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />;
const useKeyboard = () => ({ hide: () => { (document.activeElement as HTMLElement | null)?.blur?.(); } });
const useKeyboardInsets = () => ({ bottomInset: 0 });
import { STORE_NAMES } from './storeNames'
import { LANGS, getLang, setLang, type Lang } from './i18n';
import { NightChat } from './chat/NightChat'; // 홈 챗봇 칸 (요링 이식 자리)
import { ArrowRightIcon, ChevronLeftIcon, Cross2Icon, HomeIcon, PersonIcon, BookmarkIcon, ChevronDownIcon, ChevronRightIcon, SewingPinIcon, CameraIcon, BellIcon, CheckIcon, InfoCircledIcon, StarIcon, StarFilledIcon, MoonIcon, MagnifyingGlassIcon, SparklesIcon, PaperPlaneIcon, InboxInIcon } from './icons/uicons'; // UI 아이콘: Uicons by Flaticon (직접 그리지 않음 · scripts/uicons.mjs)
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'; // 프리텐다드(OFL) 앱 안에 포함, 외부 CDN 없음
import './prototype.css';
import { scanBiz } from './bizOcr';
import { sendIdentityCode, confirmIdentityCode } from './identity';
import { api as liveApi, liveDown, subscribeLive, liveToken, setLiveToken, LiveError, toServerCat, toServerStoreCat, localTime, type LiveCall, type LiveOffer, type LiveInboxCall, type LiveStore, type LiveUser } from './live';

/* ───────── 타입 ───────── */
type Page = 'welcome'|'login'|'home'|'near'|'waiting'|'fallback'|'travel'|'verify'|'done'|'history'|'my'|'propose'|'inbox'|'merchant'|'insights'|'biz'|'findStore'|'setup'|'spots';
type Main = '식당 · 카페'|'식당'|'카페'|'주점';
type Kind = Exclude<Main,'식당 · 카페'>;
type MenuItem = { name:string; price:number };
type Store = { id:string; avg?:number; nightAvg?:number; name:string; kind:Kind; sub:string; walk:number; seats:string[]; benefits:string[]; tag:string; lat:number; lng:number; menu:MenuItem[]; max:number; tagId:string; alleyLevel?:0|1|2|3; open?:boolean; live?:boolean };
type Post = { id:string; storeId:string; seat:string; benefits:string[]; note:string; at:number; until:number; taken:boolean; demo?:boolean; srvId?:string };
// 서버 매칭요청 (GET /api/posts 한 줄)
type SrvPost = { id:string; storeId:string; name:string; cat:string; cuisine?:string; menus?:MenuItem[]; seat:string; cap:number; benefits:string[]; note:string; walk?:number; lat:number; lng:number; until:number; example?:boolean; photo?:string|null; avg?:number; nightAvg?:number; max?:number };
const DEVICE_ID = (()=>{ try { let d=localStorage.getItem('yoyo_device'); if(!d){d=Math.random().toString(36).slice(2,12);localStorage.setItem('yoyo_device',d)} return d } catch { return 'web' } })();
type Offer = { id:string; callId:string; storeId:string; seat:string; benefit:string; at:number; auto:boolean };
type Call = { id:string; count:number; mins:number; main:Main; subs:string[]; sentAt:number; deadline:number; widened:boolean; demo:boolean; excluded?:string[]; from?:string; srv?:boolean };
type Match = { callId:string; offer:Offer; storeId:string; selectedAt:number; arriveBy:number; code:string; count:number; demo:boolean; token?:string; srv?:boolean };
type Visit = { id:string; got?:'yes'|'no'; storeId:string; name:string; at:number; benefit:string; count:number; seated:'wait'|'owner'|'auto'|'disputed'; srvCallId?:string };

/* ───────── 규칙 (기획서 v3) ───────── */
const OFFER_SEC = 90;          // 제안 마감
const GRACE_MIN = 5;           // 도보 + 여유 5분
const MAX_TIMER_MIN = 15;      // 노쇼 방지 타이머 최대 15분
const MAX_DAILY_CALLS = 5;
// 시연: 사장님이 직접 올린 매칭요청(시연 사장님 계정 = 더미매장 01)은 손님 목록 맨 위에 고정
const PINNED_STORES = new Set(['live_st29eff4d238eac91e']);
const pinOwner = <T extends {storeId:string}>(ps:T[]):T[] => [...ps.filter(p=>PINNED_STORES.has(p.storeId)),...ps.filter(p=>!PINNED_STORES.has(p.storeId))];
// 설정 '지금 쓰는 기기' 이름 (예: Safari · iOS)
// 언어 고르기 (손님 웹): 버튼을 누르면 언어 창이 뜬다
function LangPicker({compact}:{compact?:boolean}){
 const [l,setL]=useState<Lang>(getLang()); const [open,setOpen]=useState(false);
 useEffect(()=>{const f=()=>setL(getLang());window.addEventListener('yoyo-lang',f);return()=>window.removeEventListener('yoyo-lang',f)},[]);
 useEffect(()=>{if(!open)return;const k=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false)};window.addEventListener('keydown',k);return()=>window.removeEventListener('keydown',k)},[open]);
 const cur=LANGS.find(x=>x.id===l)!;
 return <div className={'lang-pick'+(compact?' compact':'')} data-no-i18n>
  <button type="button" className="lang-btn" aria-haspopup="dialog" onClick={()=>setOpen(true)}><span aria-hidden="true">🌐</span>{cur.label}<span className="lang-caret" aria-hidden="true">▾</span></button>
  {open&&<div className="lang-dim" onClick={()=>setOpen(false)}>
   <div className="lang-sheet" role="dialog" aria-modal="true" aria-label="언어 선택 · Language" onClick={e=>e.stopPropagation()}>
    <div className="lang-hd"><b>언어 선택 · Language</b><button type="button" className="lang-x" aria-label="닫기 Close" onClick={()=>setOpen(false)}>×</button></div>
    <ul role="radiogroup">{LANGS.map(x=><li key={x.id}><button type="button" role="radio" aria-checked={l===x.id} className={l===x.id?'on':''} onClick={()=>{setLang(x.id);setL(x.id);setOpen(false)}}><span><b>{x.label}</b><small>{x.sub}</small></span>{l===x.id&&<span className="lang-ck" aria-hidden="true">✓</span>}</button></li>)}</ul>
   </div></div>}
 </div>;
}
const DEVICE_LABEL = (()=>{ try { const u=navigator.userAgent;
 const os=/iPhone|iPad|iPod/.test(u)?'iOS':/Android/.test(u)?'Android':/Mac OS X/.test(u)?'macOS':/Windows/.test(u)?'Windows':'웹';
 const br=/SamsungBrowser/.test(u)?'삼성 인터넷':/KAKAOTALK/.test(u)?'카카오톡':/NAVER/.test(u)?'네이버':/Edg\//.test(u)?'Edge':/CriOS|Chrome/.test(u)?'Chrome':/FxiOS|Firefox/.test(u)?'Firefox':/Safari/.test(u)?'Safari':'브라우저';
 return `${br} · ${os}` } catch { return '이 기기' } })();     // 이용자 하루 최대 5회 (동시 1건)
const CONGESTION_TTL_MIN = 40; // 서울시 실시간 도시데이터는 원래 25~30분 늦게 나온다. 관측 시각이 40분을 넘으면(데이터 끊김) 혼잡 알림을 멈춘다. 2026-12-16 사용자 결정
const FREE_CANCEL_SEC = 60;    // 선택 후 1분 안 취소는 하루 1회 무료
const BLOCK_MIN = 30;          // 시간 초과·유료 취소 시 새 요청 제한
const SEAT_AUTO_MIN = 10;      // 사장님 무응답 시 착석 자동 확정
const LIST_PREVIEW = 5;          // 마이 목록에서 처음에 보여 줄 줄 수
const PRIORITY_MIN = 30;       // 혼잡 알림 때 빈자리를 등록하면 30분간 우선 노출 (같은 매장 30분 1회)
const OWNER_IDLE_MIN = 30;     // '지금 받을 수 있음'은 30분간 사장님 응답이 없으면 자동으로 꺼진다
const HOTSPOT = { name:'성수카페거리', lat:37.5440, lng:127.0560 };
const MY_DONG = { code:'11200690', name:'성수2가3동' }; // 시연 매장(골목식탁 성수) 행정동 · 생활인구·추정매출 기준
type AreaInfo = { area:string; level:number|null; label:string; observedAt:number; forecast:{at:number;level:number|null;label:string}[]; commerce:{level:number|null;label:string;at:number;byKind:{big:string;mid:string;label:string;stores:number|null}[]}|null; events:{name:string;period:string;place:string;free:boolean;url?:string;spot:string}[] };
type Insight = { dongName:string; people:{from:string;to:string;byHour:(number|null)[]}|null; sales:{quarter:string;kinds:{name:string;total:number;evening:number|null;night:number|null}[]}|null };
const dateDot = (s:string) => `${+s.slice(4,6)}.${+s.slice(6,8)}`; // 서울시 실시간 도시데이터 주요 장소
const HOTSPOT_M = 800;         // 명소 주변(도보 10분 안)
const WIDEN_MIN = 5;           // 0건이면 넓힐 시간 (10분 → 15분)
const MIN_MINS = 3, MAX_MINS = 30;
// 혜택 크기 정렬 점수 (③ 혜택 크기)
const benefitScore = (b: string): number => {
  if (b.includes(' + ')) return b.split(' + ').reduce((t, x) => t + benefitScore(x), 0);
  const pct = b.match(/(\d+)\s*%/);
  if (pct) return +pct[1] * 2;
  const amt = b.match(/(\d[\d,]*)\s*원/);
  if (amt) return Math.round(+amt[1].replace(/,/g, '') / 500);
  if (/(서비스|업그레이드|증정)/.test(b)) return 18;
  return 10;
};

// 업종별 세부 메뉴. 안 고르면 그 업종 전체에서 제안을 받는다.
const SUBS: Record<Kind, string[]> = {
  식당: ['한식','중식','일식','양식','고기·구이','치킨','해산물','분식','아시안'],
  카페: ['커피','디저트','브런치','심야 카페'],
  주점: ['포차','이자카야','호프','바&펍'],
};

// 첫 실행 안내 (기기마다 한 번). 웹앱이라 iOS 앱 추적 팝업은 없고, 추적하지 않는다는 안내만 보여 준다.
// 홈 배너: 광고 대신 서울시 야간 행사 안내 (이미지 출처: 서울특별시)
const BANNERS = [
  { src:'/banners/sky-observatory.png', alt:'서울시청 하늘전망대 야간 개방, 12월 11일부터 내년 2월 9일까지', href:'https://blog.naver.com/haechiseoul/224483440988' },
  { src:'/banners/seoul-light-gwanghwamun.png', alt:'2026 서울라이트 광화문, 2026년 12월 11일부터 2027년 1월 10일까지', href:'https://seoullightgwanghwamun.com/' },
  { src:'/banners/winter-festival.png', alt:'2026 서울윈터페스타, 2026년 12월부터 2027년 1월까지', href:'https://winterfestival.co.kr/' },
  { src:'/banners/seoul-light-ddp.webp', alt:'서울라이트 DDP K-Iconic Light, 동대문디자인플라자, 2026년 12월 17일부터 12월 31일까지', href:'https://korean.visitseoul.net/events/SeoulLightDDP2026Winter/KOP4vpsb4' },
];
// 홈 '주변 많이 찾는 명소'. 첫 줄(성수카페거리)은 실시간 도시데이터, 나머지 붐빔 정도는 예시 값.
// night: 밤에 갈 수 있는 곳(달 표시). 서울시 야경명소 정보(OA-22579, /api/open/nightspot)에서 이름이 같거나 250m 안에 있는 곳의 운영시간을 쓰고,
//  못 받아 오면 아래 손으로 넣은 예시 값을 쓴다.
// 홈 '야간정책 소식': 서울시 공식 기사(내 손안에 서울)로 연결
const POLICY=[
 {tag:'교통',title:'심야버스 이용법',href:'https://mediahub.seoul.go.kr/archives/1247888'},
 {tag:'문화',title:'금요일 밤 문화시설',href:'https://mediahub.seoul.go.kr/archives/2010938'},
 {tag:'안전',title:'안심귀가스카우트',href:'https://mediahub.seoul.go.kr/archives/2005663'},
 {tag:'상권',title:'서울 달빛야장',href:'https://mediahub.seoul.go.kr/archives/2019785'},
] as const;
// 홈 맨 아래 챗봇 칸은 ./chat/NightChat.tsx (요링은 ./chat/engine.ts 의 yoring 에 넣는다)
const SPOTS: { name:string; kind:string; lat:number; lng:number; r:number; level:number; night?:string }[] = [
  { name:'성수카페거리', kind:'골목 상권', lat:37.5440, lng:127.0560, r:700, level:3 },
  { name:'서울숲공원', kind:'공원', lat:37.5444, lng:127.0374, r:900, level:2, night:'24시간 개방' },
  { name:'뚝섬한강공원', kind:'공원', lat:37.5296, lng:127.0700, r:1200, level:0, night:'24시간 개방' },
  { name:'성수동 수제화거리', kind:'골목 상권', lat:37.5446, lng:127.0567, r:600, level:2 },
  { name:'언더스탠드에비뉴', kind:'복합문화공간', lat:37.5455, lng:127.0425, r:600, level:1 },
  { name:'KT&G 상상플래닛', kind:'복합문화공간', lat:37.5447, lng:127.0602, r:500, level:1 },
  { name:'커먼그라운드', kind:'복합문화공간', lat:37.5410, lng:127.0656, r:600, level:2 },
  { name:'건대 맛의거리', kind:'골목 상권', lat:37.5405, lng:127.0695, r:700, level:3 },
  { name:'응봉산', kind:'전망 명소', lat:37.5510, lng:127.0310, r:800, level:0, night:'야경 명소' },
  { name:'왕십리역 상권', kind:'골목 상권', lat:37.5612, lng:127.0371, r:800, level:2 },
];
// 명소 네모칸 사진: Wikimedia Commons 사진을 200px로 줄여 public/spots 에 둠 (출처 public/spots/CREDITS.txt)
const SPOT_PHOTO:Record<string,string>={"성수카페거리": "/spots/c31838cd666.jpg", "서울숲공원": "/spots/c03d0199e2c.jpg", "뚝섬한강공원": "/spots/c1b1e4c556d.jpg", "성수동 수제화거리": "/spots/c18a020ecf1.jpg", "언더스탠드에비뉴": "/spots/c398f316d6f.jpg", "KT&G 상상플래닛": "/spots/c19d612ea1b.jpg", "커먼그라운드": "/spots/cd7f163e769.jpg", "건대 맛의거리": "/spots/c323626857a.jpg", "응봉산": "/spots/c884e785cae.jpg", "왕십리역 상권": "/spots/c3827b61dd5.jpg"};
// 하단 바 아이콘: iPhone 손님 앱(SF Symbols house.fill · paperplane.fill · mappin.and.ellipse · person.fill)과 같은 모양
const TAB_ICON={
 home:<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M11.1 2.6a1.4 1.4 0 0 1 1.8 0l8.3 7.1c.5.4.2 1.2-.4 1.2H19v8.6c0 .8-.6 1.5-1.4 1.5h-3.4v-5.4c0-.6-.4-1-1-1h-2.4c-.6 0-1 .4-1 1V21H6.4c-.8 0-1.4-.7-1.4-1.5v-8.6H3.2c-.6 0-.9-.8-.4-1.2z"/></svg>,
 propose:<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.4 2.6c.5.5.6 1.1.4 1.7l-6.6 16.6c-.4 1-1.8 1.1-2.3.1l-2.6-5.6-5.6-2.6c-1-.5-.9-1.9.1-2.3L20 3c.5-.2 1-.1 1.4.3zM10.9 13.1l2.3 4.9 5-12.6-7.3 7.7z"/></svg>,
 near:<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="6.6" r="4.6" fill="currentColor"/><path fill="currentColor" d="M11.1 11h1.8v7.6h-1.8z"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M8.6 15.6C5.4 16.1 3.4 17.1 3.4 18.3c0 1.7 3.9 3 8.6 3s8.6-1.3 8.6-3c0-1.2-2-2.2-5.2-2.7"/></svg>,
 my:<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M10.3 2.2a1 1 0 0 1 1-.7h1.4a1 1 0 0 1 1 .7l.5 2a7.6 7.6 0 0 1 1.8 1l2-.6a1 1 0 0 1 1.1.5l.7 1.2a1 1 0 0 1-.2 1.2l-1.5 1.5a7.7 7.7 0 0 1 0 2.1l1.5 1.5a1 1 0 0 1 .2 1.2l-.7 1.2a1 1 0 0 1-1.1.5l-2-.6a7.6 7.6 0 0 1-1.8 1l-.5 2a1 1 0 0 1-1 .7h-1.4a1 1 0 0 1-1-.7l-.5-2a7.6 7.6 0 0 1-1.8-1l-2 .6a1 1 0 0 1-1.1-.5l-.7-1.2a1 1 0 0 1 .2-1.2l1.5-1.5a7.7 7.7 0 0 1 0-2.1L3.4 8.5a1 1 0 0 1-.2-1.2l.7-1.2A1 1 0 0 1 5 5.6l2 .6a7.6 7.6 0 0 1 1.8-1zM12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z"/></svg>,
};
const ONBOARD_KEY='yoyo_onboarded_v1';
const onboardSeen=()=>{ try { return localStorage.getItem(ONBOARD_KEY)==='1' || /[?&](skipintro\b|arrive=|store=)/.test(location.search) } catch { return true } };
function Onboarding({ onDone, onLocate }: { onDone:()=>void; onLocate:()=>void }) {
  const [pop,setPop]=useState(false),[agree,setAgree]=useState(false);
  const finish=()=>{ try{localStorage.setItem(ONBOARD_KEY,'1')}catch{} onDone() };
  return <div className="perm-page" role="dialog" aria-modal="true" aria-label="요요 앱 접근 권한 안내">
    <div className="pp-body">
      <LangPicker compact/>
      <h1>요요 앱<br/>접근 권한 안내</h1>
      <p className="pp-lead">필요한 권한을 확인해 주세요.<br/>선택 권한은 허용하지 않아도 요요를 쓸 수 있어요.<br/>일부 기능은 쓰는 순간에 한 번 더 물어봐요.</p>
      <section><h3><BellIcon width={22} height={22}/>알림 권한 <small>(선택)</small></h3><ul><li>자리가 잡혔을 때, 남은 시간 알림</li><li>사장님이 보낸 콜 제안 도착</li></ul></section>
      <section><h3><SewingPinIcon width={22} height={22}/>위치 권한, 위치기반서비스 이용약관 <small>(선택)</small></h3><ul><li>내 주변 빈자리 가게 찾기</li><li>가게까지 걸어서 걸리는 시간 계산</li><li>도착 인증 때 가게 근처인지 확인</li></ul></section>
      <section><h3><CameraIcon width={22} height={22}/>카메라 · 사진 <small>(선택)</small></h3><ul><li>가게에 도착해서 QR 찍기</li></ul></section>
    </div>
    <div className="pp-foot"><button className="primary" onClick={()=>setPop(true)}>확인</button></div>
    {pop&&<div className="pp-dim"><div className="pp-pop" role="dialog" aria-label="위치 권한 설정 및 이용 동의">
      <h2>위치 권한 설정 및 이용 동의</h2>
      <div className="pp-row"><div><strong>위치 서비스</strong><span>휴대폰의 위치 서비스가 켜져 있어야 해요</span></div><b>켜기</b></div>
      <div className="pp-row"><div><strong>위치 접근 허용</strong><span>휴대폰 설정에서 언제든 바꿀 수 있어요</span></div><b>허용</b></div>
      <div className="pp-terms"><strong>위치기반서비스 이용약관 동의</strong><p>내 주변 빈자리를 보여 드리려면 약관 동의가 필요해요. 위치는 주변 가게를 찾을 때만 쓰고 저장하지 않아요.</p></div>
      <button className={'pp-agree'+(agree?' on':'')} aria-pressed={agree} onClick={()=>setAgree(!agree)}><CheckIcon/> 동의</button>
      <p className="pp-warn">위치를 쓰지 않으려면 [닫기]를 눌러 주세요. 성수역 근처를 보여 드려요.</p>
      <div className="pp-two"><button onClick={finish}>닫기</button><button disabled={!agree} onClick={()=>{onLocate();finish()}}>확인</button></div>
    </div></div>}
  </div>;
}
// 앱을 켤 때 잠깐 보이는 시작 화면 (앱 아이콘과 같은 모양)
// 인트로 스플래시: 로고 애니메이션(약 6.6초)을 탭마다 한 번 재생하고, 끝 0.7초 동안 서서히 사라진다. 누르면 바로 넘김.
const SPLASH_MS = 6600, SPLASH_FADE_MS = 700, SPLASH_KEY = 'yoyo:splash-seen';
function splashSkipped() {
  try {
    if (navigator.webdriver) return true;                                   // 자동화 테스트가 덮개에 막히지 않게
    if (/[?&](skipintro|nosplash)\b/.test(location.search)) return true;
    if (location.pathname === '/admin') return true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    return !!sessionStorage.getItem(SPLASH_KEY);
  } catch { return false }
}
function Splash({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false), [ready, setReady] = useState(false);
  const leave = useCallback(() => { setLeaving(true); try { sessionStorage.setItem(SPLASH_KEY, '1') } catch {} }, []);   // 끝까지 보거나 눌러 넘겼을 때만 '봤음' 표시 (중간에 새로고침되면 다시 재생)
  useEffect(() => { const t = setTimeout(() => { if (!ready) onDone() }, 4000); return () => clearTimeout(t) }, [ready, onDone]);   // 이미지를 못 받으면 건너뜀
  useEffect(() => { if (!ready) return; const t = setTimeout(leave, SPLASH_MS - SPLASH_FADE_MS); return () => clearTimeout(t) }, [ready, leave]);
  useEffect(() => { if (!leaving) return; const t = setTimeout(onDone, SPLASH_FADE_MS + 50); return () => clearTimeout(t) }, [leaving, onDone]);
  return <div className={'yoyo-splash' + (leaving ? ' leaving' : '')} aria-hidden="true" onClick={leave}>
    <img src="/splash/intro.webp" alt="" decoding="async" onLoad={() => setReady(true)} onError={onDone}/>
  </div>;
}
// 손님 홈의 세부 종류 줄. 식당은 큰 4갈래로 묶어 보여 준다(가게 데이터의 sub 값은 그대로).
const HOME_SUBS: Record<Kind, string[]> = { 식당: ['한식','중식','양식','일식'], 카페: SUBS.카페, 주점: SUBS.주점 };
const HOME_GROUP: Record<string, string[]> = { 한식: ['한식','고기·구이','분식','해산물'], 양식: ['양식','치킨'], 일식: ['일식'], 중식: ['중식'] };
const homeGroup = (x:string) => HOME_GROUP[x] ?? [x];
// 팀원(형준) 서버의 가게 → 이 앱의 가게 모양으로 바꾼다. 서버 업종: 식당/카페 · 포차/이자카야 · 호프 · 와인바
type ServerStore = { id:string; name:string; cat:string; cuisine?:string; menus?:MenuItem[]; lat:number; lng:number; max:number; open?:boolean; example?:boolean; walk?:number };
function fromServer(x: ServerStore): Store {
  const c = x.cuisine ?? '';
  const kind: Kind = x.cat === '식당/카페' ? (c === '카페' || c === '디저트' ? '카페' : '식당') : '주점';
  let sub = c === '카페' ? '커피' : c;
  if (sub === '와인바' || sub === '칵테일바') sub = '바&펍';
  if (kind === '주점' && !['포차','이자카야','호프','바&펍'].includes(sub))
    sub = x.cat === '포차/이자카야' ? '포차' : x.cat === '와인바' ? '바&펍' : '호프';
  if (kind === '식당' && !['한식','중식','일식','양식','고기·구이','치킨','해산물','분식','아시안'].includes(sub)) sub = '한식';
  return { id:`live_${x.id}`, tagId:'', name:STORE_NAMES[x.id] ?? x.name, kind, sub, walk:x.walk ?? 10, seats:[], benefits:[], tag:x.example ? '예시 매장' : '', lat:x.lat, lng:x.lng, menu:x.menus ?? [], max:x.max, open:x.open !== false, live:true };
}

// 카테고리 아이콘: 어느 기기에서나 같게 보이도록 그림 파일을 쓴다.
// 출처: Microsoft Fluent Emoji 3D (MIT License) — public/icons/
const CAT_ICON: Record<string,string> = {
  식당:'fork_and_knife_with_plate', 카페:'hot_beverage', 주점:'clinking_glasses',
  한식:'cooked_rice', 중식:'dumpling', 일식:'sushi', 양식:'spaghetti', '고기·구이':'cut_of_meat', 치킨:'poultry_leg', 해산물:'shrimp', 분식:'oden', 아시안:'steaming_bowl',
  커피:'hot_beverage', 디저트:'shortcake', 브런치:'pancakes', '심야 카페':'crescent_moon',
  포차:'red_paper_lantern', 이자카야:'sake', 호프:'beer_mug', '바&펍':'cocktail_glass',
};
// 사장님 가게 프로필 사진: 가운데를 정사각형으로 잘라 160px JPEG로 줄인다 (폰 안에 저장, 서버 칸이 생기면 옮긴다)
const PHOTO_KEY = 'yoyo_store_photos';
function shrinkPhoto(file: File): Promise<string> {
  return new Promise((ok, fail) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const n = Math.min(img.width, img.height), c = document.createElement('canvas'); c.width = c.height = 160;
      c.getContext('2d')!.drawImage(img, (img.width - n) / 2, (img.height - n) / 2, n, n, 0, 0, 160, 160); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', .82)); };
    img.onerror = () => { URL.revokeObjectURL(url); fail(new Error('사진을 읽지 못했어요')); };
    img.src = url;
  });
}
function CatIcon({ name, size }: { name:string; size:number }) {
  const file = CAT_ICON[name] ?? CAT_ICON['식당'];
  return <img className="cat-img" src={`/icons/${file}_3d.png`} width={size} height={size} alt="" loading="lazy" decoding="async" />;
}
// 주점은 손님 성인 인증이 있어야 요청을 보낼 수 있다.
const needsAdult = (m: Main) => m === '주점';
// 주류 무료 제공은 혜택으로 만들 수 없다 (국민건강증진법). 할인은 가능.

const ORIGIN = { name:'성수역', lat:37.5446, lng:127.0557 };
// 체험용 예시 매장 (좌표는 성수역 근처 예시 위치). s1 은 사장님 모드에서 내 매장으로 쓴다.
const STORES: Store[] = [
  {id:'s1',tagId:'tg_s1_7f3a',name:'골목식탁 성수',kind:'식당',sub:'한식',walk:4,seats:['4인 테이블','6인 테이블'],avg:40000,nightAvg:30000,benefits:['계란말이 서비스 12,000원','맥주 피처 서비스 12,000원','전체 10% 할인'],tag:'조용한 분위기',lat:37.5462,lng:127.0571,menu:[{name:'김치찌개',price:9000},{name:'제육볶음',price:11000}],max:6,alleyLevel:1},
  {id:'s2',tagId:'tg_s2_2c91',name:'성수 숯불집',kind:'식당',sub:'고기·구이',walk:6,seats:['6인 테이블'],benefits:['된장찌개 서비스'],tag:'단체석 있어요',lat:37.5431,lng:127.0582,menu:[{name:'목살',price:16000},{name:'삼겹살',price:15000}],max:8,alleyLevel:1},
  {id:'s3',tagId:'tg_s3_b84e',name:'바다 한상',kind:'식당',sub:'해산물',walk:8,seats:['4인 테이블'],benefits:['첫 주문 10% 할인'],tag:'제철 해산물',lat:37.5470,lng:127.0526,menu:[{name:'모둠회',price:42000}],max:4,alleyLevel:2},
  {id:'s4',tagId:'tg_s4_5d10',name:'온기 키친',kind:'식당',sub:'양식',walk:9,seats:['4인 테이블'],benefits:['사이드 메뉴 서비스'],tag:'따뜻한 분위기',lat:37.5418,lng:127.0540,menu:[{name:'라구 파스타',price:17000}],max:6,alleyLevel:2},
  {id:'s5',tagId:'tg_s5_e6a2',name:'카페 모퉁이',kind:'카페',sub:'디저트',walk:7,seats:['6인 테이블'],benefits:['디저트 10% 할인'],tag:'대화하기 좋아요',lat:37.5452,lng:127.0598,menu:[{name:'바스크 치즈케이크',price:7500}],max:6,alleyLevel:1},
  {id:'s6',tagId:'tg_s6_91fc',name:'늦은 오후',kind:'카페',sub:'심야 카페',walk:5,seats:['4인 테이블'],benefits:['창가 자리로 업그레이드'],tag:'새벽 2시까지',lat:37.5440,lng:127.0531,menu:[],max:4,alleyLevel:2},
  {id:'s7',tagId:'tg_s7_0b7d',name:'포차 이층',kind:'주점',sub:'포차',walk:5,seats:['6인 테이블'],benefits:['안주 하나 서비스'],tag:'2층 단체석',lat:37.5457,lng:127.0545,menu:[{name:'오뎅탕',price:18000},{name:'계란말이',price:12000}],max:8,alleyLevel:1},
  {id:'s8',tagId:'tg_s8_c3e5',name:'이자카야 소담',kind:'주점',sub:'이자카야',walk:7,seats:['5인 다다미석'],benefits:['첫 주문 10% 할인'],tag:'조용한 룸',lat:37.5425,lng:127.0565,menu:[{name:'모둠 꼬치',price:22000}],max:5,alleyLevel:1},
  {id:'s9',tagId:'tg_s9_48aa',name:'성수 브루하우스',kind:'주점',sub:'호프',walk:9,seats:['8인 테이블'],benefits:['감자튀김 서비스'],tag:'넓은 홀',lat:37.5476,lng:127.0590,menu:[{name:'반반 치킨',price:21000}],max:10,alleyLevel:2},
  // 시연용 가짜 가게 (실제 가게와 겹치지 않는 이름). 모든 세부 카테고리에 1곳 이상, 성수역 도보 10분 안.
  {id:'s10',tagId:'tg_s10_3a71',name:'성수 홍반점',kind:'식당',sub:'중식',walk:2,seats:['6인 원형 테이블','4인 테이블'],benefits:['군만두 서비스','전체 10% 할인'],tag:'단체 원형 테이블',lat:37.5452,lng:127.0549,menu:[{name:'짜장면',price:8000},{name:'탕수육',price:22000}],max:8,alleyLevel:1},
  {id:'s11',tagId:'tg_s11_8c02',name:'스시 하루',kind:'식당',sub:'일식',walk:3,seats:['4인 테이블'],benefits:['미니 우동 서비스'],tag:'바 좌석과 테이블',lat:37.5438,lng:127.0572,menu:[{name:'모둠 초밥',price:19000},{name:'연어 덮밥',price:14000}],max:4,alleyLevel:2},
  {id:'s12',tagId:'tg_s12_d415',name:'골목 떡볶이',kind:'식당',sub:'분식',walk:3,seats:['6인 테이블'],benefits:['튀김 3개 서비스'],tag:'늦게까지 해요',lat:37.5460,lng:127.0540,menu:[{name:'떡볶이',price:5000},{name:'모둠 튀김',price:7000}],max:6,alleyLevel:1},
  {id:'s13',tagId:'tg_s13_51be',name:'쌀국수 성수',kind:'식당',sub:'아시안',walk:4,seats:['4인 테이블'],benefits:['전체 10% 할인'],tag:'담백한 국물',lat:37.5429,lng:127.0548,menu:[{name:'양지 쌀국수',price:11000},{name:'짜조',price:8000}],max:4,alleyLevel:2},
  {id:'s14',tagId:'tg_s14_77c9',name:'로스터리 골목',kind:'카페',sub:'커피',walk:3,seats:['6인 대형 테이블'],benefits:['음료 사이즈 업','디저트 10% 할인'],tag:'대형 테이블',lat:37.5455,lng:127.0575,menu:[{name:'아메리카노',price:4500},{name:'라떼',price:5500}],max:6,alleyLevel:1},
  {id:'s15',tagId:'tg_s15_e0a4',name:'아침의 성수',kind:'카페',sub:'브런치',walk:4,seats:['6인 테이블'],benefits:['브런치 10% 할인'],tag:'채광 좋은 창가',lat:37.5434,lng:127.0538,menu:[{name:'에그 베네딕트',price:15000},{name:'팬케이크',price:13000}],max:6,alleyLevel:2},
  {id:'s16',tagId:'tg_s16_2f68',name:'와인 서재',kind:'주점',sub:'바&펍',walk:3,seats:['6인 테이블'],benefits:['치즈 플레이트 10% 할인'],tag:'책장 있는 조용한 바',lat:37.5466,lng:127.0560,menu:[{name:'치즈 플레이트',price:18000},{name:'감바스',price:19000}],max:6,alleyLevel:1},
  {id:'s17',tagId:'tg_s17_9b13',name:'바 모서리',kind:'주점',sub:'바&펍',walk:5,seats:['4인 소파석'],benefits:['나초 서비스'],tag:'소파 좌석',lat:37.5422,lng:127.0570,menu:[{name:'나초',price:12000},{name:'트러플 감자튀김',price:13000}],max:4,alleyLevel:2},
  {id:'s18',tagId:'tg_s18_46d0',name:'할매 국밥',kind:'식당',sub:'한식',walk:3,seats:['8인 좌식'],benefits:['공깃밥 서비스','수육 10% 할인'],tag:'좌식 단체석',lat:37.5449,lng:127.0530,menu:[{name:'돼지국밥',price:10000},{name:'수육',price:25000}],max:8,alleyLevel:2},
  {id:'s19',tagId:'tg_s19_a5f2',name:'연탄 골목',kind:'식당',sub:'고기·구이',walk:5,seats:['10인 단체석','6인 테이블'],benefits:['볶음밥 서비스'],tag:'연탄불 단체석',lat:37.5463,lng:127.0585,menu:[{name:'연탄 갈비',price:17000},{name:'껍데기',price:12000}],max:10,alleyLevel:1},
  {id:'s20',tagId:'tg_s20_6e3c',name:'성수 실내포차',kind:'주점',sub:'포차',walk:5,seats:['8인 테이블'],benefits:['계란말이 서비스'],tag:'비 와도 실내',lat:37.5435,lng:127.0590,menu:[{name:'닭볶음탕',price:25000},{name:'계란말이',price:12000}],max:8,alleyLevel:2},
  {id:'s21',tagId:'tg_s21_c7d9',name:'골목 치킨집',kind:'식당',sub:'치킨',walk:3,seats:['6인 테이블','4인 테이블'],benefits:['감자튀김 서비스','두 마리째 10% 할인'],tag:'바삭한 옛날 통닭',lat:37.5445,lng:127.0582,menu:[{name:'후라이드 치킨',price:19000},{name:'양념 치킨',price:21000}],max:6,alleyLevel:1},
];
STORES.forEach(s=>{const n=STORE_NAMES['local:'+s.id];if(n)s.name=n});
const MY_STORE = 's1';
// 심사 제출용 데이터 출처 · 수집 시점 (화면 '데이터 출처'에서 보여 줌)
const SOURCES = [
 { name:'서울시 실시간 도시데이터 (OA-21285)', use:'명소 혼잡도, 인구 예측, 실시간 상권, 근처 문화행사 → 손님 빈 골목 안내, 사장님 혼잡 알림', when:'화면을 열 때 실시간 호출 (서울시 관측 후 약 25~30분 늦게 공개, 관측 시각 40분 초과 시 알림 중지)' },
 { name:'서울시 일반음식점 인허가 정보 (OA-23056)', use:'사장님 가입 때 매장이 영업 중인지 확인', when:'가입할 때 실시간 조회' },
 { name:'서울시 행정동 생활인구 (OA-14991)', use:'상권 리포트의 시간대별 사람 많은 시간', when:'조회 시점의 최신 공개 7일치 (서울시 공개가 몇 달 늦음, 화면에 기간 표기)' },
 { name:'서울시 상권분석서비스 추정매출 행정동 (OA-22175)', use:'상권 리포트의 업종별 저녁·밤 매출 비중', when:'조회 시점의 최신 공개 분기 (화면에 분기 표기)' },
 { name:'국세청 사업자등록 진위확인 (공공데이터포털 15081808)', use:'사장님 가입 때 사업자등록번호 · 대표자 · 개업일 확인', when:'가입할 때 실시간 조회' },
];
// 실제 사장님 등록이 필요한 데이터(가게·빈 테이블·제안)는 시연용 가짜 데이터로 보여 준다.

/* ───────── 도우미 ───────── */
const mmss = (ms:number) => { const s = Math.max(0, Math.ceil(ms/1000)); return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; };
const hhmm = (t:number) => new Date(t).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'});
const won = (n:number) => n.toLocaleString('ko-KR') + '원';
const uid = () => Math.random().toString(36).slice(2,10);
const code4 = () => String(Math.floor(1000 + Math.random()*9000));
const today = () => new Date().toDateString();
const kindOk = (main:Main, k:Kind) => main === '식당 · 카페' ? k !== '주점' : k === main;
const iga = (w:string) => { const c = w.charCodeAt(w.length-1) - 0xac00; return w + (c >= 0 && c <= 11171 && c % 28 ? '이' : '가'); };
const ro = (w:string) => { const c = w.charCodeAt(w.length-1) - 0xac00; const j = c >= 0 && c <= 11171 ? c % 28 : 0; return w + (j === 0 || j === 8 ? '로' : '으로'); };

// 요청 위치: 현재 위치 또는 서울 주요 지역
type Area = { name:string; lat:number; lng:number };
// 위치 선택지는 지하철역 이름으로 보여 주고, 걸어서 N분은 그 역 좌표에서 잰다 (서울시 역사마스터 정보 좌표, 여러 노선이면 대표 노선)
const AREAS: Area[] = [
  {name:'성수역',lat:37.544581,lng:127.055961},{name:'뚝섬역',lat:37.547184,lng:127.047367},{name:'서울숲역',lat:37.543617,lng:127.044707},
  {name:'동대문역사문화공원역',lat:37.565613,lng:127.009054},{name:'홍대입구역',lat:37.55679,lng:126.923708},{name:'강남역',lat:37.49799,lng:127.027912},
  {name:'을지로입구역',lat:37.566014,lng:126.982618},{name:'건대입구역',lat:37.540373,lng:127.069191},{name:'잠실역',lat:37.513262,lng:127.100159},
  {name:'이태원역',lat:37.534488,lng:126.994302},{name:'여의도역',lat:37.521747,lng:126.924357},{name:'종로3가역',lat:37.570406,lng:126.991847},
  {name:'신촌역',lat:37.555131,lng:126.936926},
];
// 예전 이름으로 저장된 위치는 같은 역으로 옮긴다
const OLD_AREA: Record<string,string> = {'뚝섬':'뚝섬역','서울숲':'서울숲역','DDP·동대문':'동대문역사문화공원역','홍대':'홍대입구역','강남':'강남역','을지로':'을지로입구역','건대':'건대입구역','잠실':'잠실역','이태원':'이태원역','여의도':'여의도역','종로':'종로3가역','신촌':'신촌역'};
// 도보 추정: 분당 80m, 골목을 돌아가는 몫 1.25배 (티맵 키가 없을 때 쓰는 값)
const WALK_M_PER_MIN = 80, DETOUR = 1.25;
const NEAR_SEONGSU_M = 3000, LOC_ACCURACY_M = 1500;   // EC2 시연판: 이 밖이면 성수역 기준
const estWalk = (from:Area, s:{lat:number;lng:number}) => Math.max(1, Math.round(distanceM(from,s)*DETOUR/WALK_M_PER_MIN));

// 도보 시간: VITE_TMAP_KEY 가 있으면 티맵 보행자 경로로 실제 분을 받고, 없으면 거리로 추정한다.
async function walkMinutes(s: Store, from: Area): Promise<number> {
  const key = import.meta.env.VITE_TMAP_KEY as string | undefined;
  if (!key) return estWalk(from, s);
  try {
    const res = await fetch('https://apis.openapi.sk.com/tmap/routes/pedestrian?version=1', {
      method:'POST', headers:{ appKey:key, 'Content-Type':'application/json' },
      body: JSON.stringify({ startX:from.lng, startY:from.lat, endX:s.lng, endY:s.lat, startName:from.name, endName:s.name }),
    });
    const sec = (await res.json())?.features?.[0]?.properties?.totalTime;
    return typeof sec === 'number' ? Math.max(1, Math.round(sec/60)) : estWalk(from, s);
  } catch { return estWalk(from, s); }
}

// 홈 실제 지도. VITE_KAKAO_MAP_KEY 가 있으면 카카오 지도, 없거나 카카오가 6초 안에 안 뜨면 오픈스트리트맵으로 바꾼다.
// 오픈스트리트맵 그림도 못 불러오면 onFail 로 안내 문구와 카드 목록만 보여 준다.
type Pin = { id:string; name:string; icon:string; lat:number; lng:number; photo?:string };
type MapProps = { area:Area; mins:number; pins:Pin[]; picked:string; onPick:(id:string)=>void; onFail:()=>void; cover?:number };  // cover: 아래 시트가 가리는 높이(px)
const KAKAO_KEY = import.meta.env.VITE_KAKAO_MAP_KEY as string | undefined;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Kakao = any;
let kakaoReady: Promise<Kakao> | null = null;
function loadKakao(): Promise<Kakao> {
  if (kakaoReady) return kakaoReady;
  kakaoReady = new Promise<Kakao>((ok, no) => {
    const w = window as unknown as { kakao?: Kakao };
    if (w.kakao?.maps?.LatLng) { ok(w.kakao); return; }
    const t = setTimeout(() => no(new Error('kakao timeout')), 6000);
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(KAKAO_KEY ?? '')}&autoload=false`;
    s.async = true;
    s.onerror = () => { clearTimeout(t); no(new Error('kakao load')); };
    s.onload = () => {
      const k = w.kakao;
      if (!k?.maps?.load) { clearTimeout(t); no(new Error('kakao sdk')); return; }
      k.maps.load(() => { clearTimeout(t); ok(k); });
    };
    document.head.appendChild(s);
  });
  kakaoReady.catch(() => {});
  return kakaoReady;
}
function HomeMap(props: MapProps) {
  const [osm, setOsm] = useState(!KAKAO_KEY);
  return osm ? <OsmMap {...props}/> : <KakaoMap {...props} onFallback={() => setOsm(true)}/>;
}
function KakaoMap({ area, mins, pins, picked, onPick, onFallback, cover=0 }: MapProps & { onFallback:()=>void }) {
  const box=useRef<HTMLDivElement>(null), map=useRef<Kakao>(null), base=useRef<Kakao[]>([]);
  const pinObjs=useRef<Record<string,{ov:Kakao;el:HTMLElement}>>({});
  const [k,setK]=useState<Kakao>(null);
  const pickRef=useRef(onPick); pickRef.current=onPick;
  const fbRef=useRef(onFallback); fbRef.current=onFallback;
  const moved=useRef(false);   // 손님이 직접 움직인 지도는 다시 맞추지 않는다
  // padding 순서: 위, 오른쪽, 아래, 왼쪽 (위쪽 조건 버튼에 가리지 않게)
  const fit=(kk:Kakao,m:Kakao,pts:[number,number][],pad:[number,number,number,number])=>{
    const b=new kk.maps.LatLngBounds(); pts.forEach(([la,ln])=>b.extend(new kk.maps.LatLng(la,ln))); m.setBounds(b,...pad);
  };
  useEffect(()=>{
    let alive=true, t=0;
    loadKakao().then(kk=>{
      if(!alive||!box.current)return;
      try{
        const m=new kk.maps.Map(box.current,{center:new kk.maps.LatLng(area.lat,area.lng),level:4});
        kk.maps.event.addListener(m,'dragstart',()=>{moved.current=true});
        map.current=m; setK(()=>kk);
        t=window.setTimeout(()=>m.relayout(),150);
      }catch{ fbRef.current(); }
    }).catch(()=>{ if(alive) fbRef.current(); });
    return ()=>{alive=false; clearTimeout(t)};
  },[]);
  useEffect(()=>{
    const m=map.current; if(!m||!k)return;
    base.current.forEach(o=>o.setMap(null));
    const r=mins*WALK_M_PER_MIN/DETOUR;   // 직선 반경(m)
    const circle=new k.maps.Circle({center:new k.maps.LatLng(area.lat,area.lng),radius:r,strokeWeight:2.5,strokeColor:'#2f6fde',strokeOpacity:1,strokeStyle:'dash',fillColor:'#2f6fde',fillOpacity:.12});
    circle.setMap(m);
    const tag=(text:string,cls:string,lat:number,lng:number)=>{
      const el=document.createElement('div'); el.className=cls; if(cls==='map-me-pin')el.appendChild(document.createElement('i')); const s=document.createElement('span'); s.textContent=text; el.appendChild(s);
      const o=new k.maps.CustomOverlay({position:new k.maps.LatLng(lat,lng),content:el,xAnchor:0,yAnchor:0,zIndex:1}); o.setMap(m); return o;
    };
    base.current=[circle,tag(area.name,'map-me-pin',area.lat,area.lng),tag(`도보 ${mins}분 이내`,'map-walk-tag',area.lat-r/111320,area.lng)];
    moved.current=false;
    if(!pins.length){
      const dLat=r/111320, dLng=r/(111320*Math.cos(area.lat*Math.PI/180));
      fit(k,m,[[area.lat-dLat,area.lng-dLng],[area.lat+dLat,area.lng+dLng]],[104,8,cover+14,8]);
    }
  },[k,area.lat,area.lng,area.name,mins]);
  // 핀은 목록이 실제로 바뀔 때만 다시 그린다
  const pinKey=pins.map(p=>`${p.id}:${p.icon}:${p.lat}:${p.lng}:${p.photo?.length??0}`).join('|');
  useEffect(()=>{
    const m=map.current; if(!m||!k)return;
    Object.values(pinObjs.current).forEach(p=>p.ov.setMap(null)); pinObjs.current={};
    pins.forEach(p=>{
      const el=document.createElement('div'); el.className='food-pin'; el.style.width='40px'; el.style.height='50px';
      el.setAttribute('role','button'); el.tabIndex=0; el.title=p.name; el.setAttribute('aria-label',p.name);
      const sp=document.createElement('b'), img=document.createElement('img');
      img.src=p.photo??`/icons/${CAT_ICON[p.icon]??CAT_ICON['식당']}_3d.png`; img.alt=''; sp.className=p.photo?'pin photo':'pin'; sp.appendChild(img); el.appendChild(sp);
      const go=()=>pickRef.current(p.id);
      el.addEventListener('click',go);
      el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}});
      const ov=new k.maps.CustomOverlay({position:new k.maps.LatLng(p.lat,p.lng),content:el,clickable:true,zIndex:2,xAnchor:.5,yAnchor:.96});   // 핀 끝이 가게 좌표
      ov.setMap(m); pinObjs.current[p.id]={ov,el};
    });
    if(pins.length&&!moved.current){
      fit(k,m,[[area.lat,area.lng],...pins.map(p=>[p.lat,p.lng] as [number,number])],[158,24,cover+28,24]);
      if(m.getLevel()<3)m.setLevel(3);
    }
  },[k,pinKey,area.lat,area.lng,mins,cover]);
  useEffect(()=>{
    for(const [id,{ov,el}] of Object.entries(pinObjs.current)){ el.classList.toggle('on',id===picked); ov.setZIndex(id===picked?10:2); }
    const hit=pinObjs.current[picked], m=map.current;
    if(hit&&m&&!m.getBounds().contain(hit.ov.getPosition()))m.panTo(hit.ov.getPosition());
  },[k,picked,pinKey]);
  return <div ref={box} className="live-map-box"/>;
}

function OsmMap({ area, mins, pins, picked, onPick, onFail, cover=0 }: MapProps) {
  const box=useRef<HTMLDivElement>(null), map=useRef<L.Map|null>(null), layer=useRef<L.LayerGroup|null>(null), pinLayer=useRef<L.LayerGroup|null>(null);
  const failRef=useRef(onFail); failRef.current=onFail;
  const pickRef=useRef(onPick); pickRef.current=onPick;
  const markers=useRef<Record<string,L.Marker>>({});
  const moved=useRef(false);   // 손님이 직접 움직인 지도는 다시 맞추지 않는다
  useEffect(()=>{
    if(!box.current)return;
    const m=L.map(box.current,{zoomControl:false,attributionControl:false}).setView([area.lat,area.lng],15);
    // 오픈스트리트맵 이용 조건상 출처(© OpenStreetMap) 표시는 남겨야 한다. Leaflet 로고는 뺀다.
    L.control.attribution({prefix:false,position:'bottomleft'}).addTo(m);
    let loaded=0, errors=0;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'})
      .on('tileload',()=>{loaded++}).on('tileerror',()=>{errors++; if(errors>=4&&!loaded) failRef.current()}).addTo(m);
    layer.current=L.layerGroup().addTo(m); pinLayer.current=L.layerGroup().addTo(m); map.current=m;
    m.on('dragstart',()=>{moved.current=true});
    const t=setTimeout(()=>m.invalidateSize(),150);
    return ()=>{clearTimeout(t);m.remove();map.current=null};
  },[]);
  useEffect(()=>{
    const m=map.current, g=layer.current; if(!m||!g)return;
    g.clearLayers();
    const r=mins*WALK_M_PER_MIN/DETOUR;   // 직선 반경(m)
    const circle=L.circle([area.lat,area.lng],{radius:r,color:'#2f6fde',weight:2.5,dashArray:'6 6',fillColor:'#2f6fde',fillOpacity:.12}).addTo(g);
    const tag=(html:string,cls:string)=>L.divIcon({className:cls,html,iconSize:[0,0]});
    L.marker([area.lat,area.lng],{icon:tag(`<i></i><span>${area.name.replace(/[<>&]/g,'')}</span>`,'map-me-pin'),interactive:false,zIndexOffset:-500}).addTo(g);
    L.marker([area.lat-r/111320,area.lng],{icon:tag(`<span>도보 ${mins}분 이내</span>`,'map-walk-tag'),interactive:false}).addTo(g);
    moved.current=false;
    if(!pins.length)m.fitBounds(circle.getBounds(),{paddingTopLeft:[8,104],paddingBottomRight:[8,cover+14],animate:false});   // 위쪽 조건 버튼에 가리지 않게
  },[area.lat,area.lng,area.name,mins]);
  // 핀은 목록이 실제로 바뀔 때만 다시 그린다 (0.5초마다 다시 그리면 지도를 움직일 수 없다)
  const pinKey=pins.map(p=>`${p.id}:${p.icon}:${p.lat}:${p.lng}:${p.photo?.length??0}`).join('|');
  useEffect(()=>{
    const g=pinLayer.current; if(!g)return;
    g.clearLayers(); markers.current={};
    pins.forEach(p=>{
      const pin=L.marker([p.lat,p.lng],{title:p.name,icon:L.divIcon({className:'food-pin',html:`<b class="pin${p.photo?' photo':''}"><img src="${p.photo||`/icons/${CAT_ICON[p.icon]??CAT_ICON['식당']}_3d.png`}" alt=""></b>`,iconSize:[40,50],iconAnchor:[20,48]})});
      pin.on('click',()=>pickRef.current(p.id)).addTo(g); markers.current[p.id]=pin;
    });
    if(pins.length&&!moved.current)map.current?.fitBounds(L.latLngBounds([[area.lat,area.lng],...pins.map(p=>[p.lat,p.lng] as [number,number])]),{paddingTopLeft:[24,158],paddingBottomRight:[24,cover+28],maxZoom:17,animate:false});
  },[pinKey,area.lat,area.lng,mins,cover]);
  useEffect(()=>{
    for(const [id,pin] of Object.entries(markers.current)){
      pin.getElement()?.classList.toggle('on',id===picked); pin.setZIndexOffset(id===picked?1000:0);
    }
    const hit=markers.current[picked]; if(hit)map.current?.panInside(hit.getLatLng(),{paddingTopLeft:[24,158],paddingBottomRight:[24,cover+28]});
  },[picked,pinKey]);
  return <div ref={box} className="live-map-box"/>;
}

// 길 안내: 현재 요요 화면을 덮어쓰지 않고 새 창(새 탭)으로 지도 링크를 열어, 뒤로가기 시 앱이 나가지지 않게 한다.
function openRoute(app:'kakao'|'naver', s:Store) {
  const web = app === 'kakao'
    ? `https://map.kakao.com/link/to/${encodeURIComponent(s.name)},${s.lat},${s.lng}`
    : `https://map.naver.com/p/directions/-/${s.lng},${s.lat},${encodeURIComponent(s.name)}/-/walk`;
  const win = window.open(web, '_blank', 'noopener,noreferrer');
  if (!win) {
    const a = document.createElement('a');
    a.href = web;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

// 사장님 화면 요청 알림음
function beep() {
  try {
    const ctx = new AudioContext(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.25);
  } catch { /* 소리를 못 내는 환경 */ }
}

/* ───────── 가게 QR (기획서: 주소에는 /t/<tagId> 만 담고, 주소만으로는 인증되지 않는다) ───────── */
const tagUrl = (tagId:string) => `${location.origin}/t/${tagId}`;
// 사장님 화면 도착 QR: https://…/?arrive=1234 (휴대폰 카메라로 찍어도 앱이 열린다)
const arriveCodeFrom = (text:string) => text.match(/[?&]arrive=(\d{4})\b/)?.[1] ?? text.match(/^YOYO-ARRIVE:(\d{4})$/)?.[1] ?? null;
// 가게 고정 QR: https://…/?store=tg_xxx (휴대폰 카메라로 찍어도 앱이 열린다) 또는 …/t/tg_xxx
const storeTagFrom = (text:string) => text.match(/[?&]store=([\w-]+)/)?.[1] ?? text.match(/\/t\/([\w-]+)/)?.[1] ?? null;
const tagFrom = (text:string) => text.match(/\/t\/([\w-]+)/)?.[1] ?? null;
const distanceM = (a:{lat:number;lng:number}, b:{lat:number;lng:number}) => {
  const R=6371000, toR=(d:number)=>d*Math.PI/180, dLat=toR(b.lat-a.lat), dLng=toR(b.lng-a.lng);
  const h=Math.sin(dLat/2)**2+Math.cos(toR(a.lat))*Math.cos(toR(b.lat))*Math.sin(dLng/2)**2;
  return Math.round(2*R*Math.asin(Math.sqrt(h)));
};
const GEOFENCE_M = 50;

/* ───────── 사업자 확인 · 가게 찾기 ───────── */
// 사업자등록번호 검증번호 계산 (국세청 규칙). 실제 서비스에서는 국세청 진위확인 API로 한 번 더 확인한다.
const bizValid = (n:string) => {
  if (!/^\d{10}$/.test(n)) return false;
  const w=[1,3,7,1,3,7,1,3,5]; let s=0;
  for (let i=0;i<9;i++) s+=+n[i]*w[i];
  s+=Math.floor(+n[8]*5/10);
  return (10-s%10)%10 === +n[9];
};
const bizFormat = (d:string) => d.length<=3?d:d.length<=5?`${d.slice(0,3)}-${d.slice(3)}`:`${d.slice(0,3)}-${d.slice(3,5)}-${d.slice(5,10)}`;
// 가게 검색 예시 (실제 서비스: 카카오 로컬 키워드 검색 + 서울시 음식점 인허가 정보로 업종 판단)
type Place = { name:string; addr:string; kind:Kind; sub:string; lat:number; lng:number; permit:string };
type Permit = { name:string; addr:string; state:string; open:boolean; kind:string; since:string };
// 인허가 업태 → 앱 업종
const permitKind = (k:string):{kind:Kind;sub:string} =>
  /호프|통닭/.test(k)?{kind:'주점',sub:'호프'}:/정종|대포|소주|감성주점/.test(k)?{kind:'주점',sub:'포차'}:/라이브|바|경양식/.test(k)&&/바/.test(k)?{kind:'주점',sub:'바&펍'}:
  /까페|카페|커피/.test(k)?{kind:'카페',sub:'커피'}:/중국/.test(k)?{kind:'식당',sub:'중식'}:/일식/.test(k)?{kind:'식당',sub:'일식'}:/경양식|양식/.test(k)?{kind:'식당',sub:'양식'}:
  /분식|김밥/.test(k)?{kind:'식당',sub:'분식'}:/횟집|해산물|복어/.test(k)?{kind:'식당',sub:'해산물'}:/외국/.test(k)?{kind:'식당',sub:'아시안'}:/식육|구이/.test(k)?{kind:'식당',sub:'고기·구이'}:{kind:'식당',sub:'한식'};
const PLACES: Place[] = [
  {name:'골목식탁 성수',addr:'서울 성동구 성수동2가 (예시)',kind:'식당',sub:'한식',lat:37.5462,lng:127.0571,permit:'일반음식점 · 한식'},
  {name:'골목포차 성수',addr:'서울 성동구 성수동1가 (예시)',kind:'주점',sub:'포차',lat:37.5449,lng:127.0552,permit:'일반음식점 · 정종/대포집/소주방'},
  {name:'성수 골목카페',addr:'서울 성동구 성수동2가 (예시)',kind:'카페',sub:'디저트',lat:37.5458,lng:127.0583,permit:'휴게음식점 · 까페'},
  {name:'성수 호프하우스',addr:'서울 성동구 성수동2가 (예시)',kind:'주점',sub:'호프',lat:37.5437,lng:127.0569,permit:'일반음식점 · 호프/통닭'},
];

function QrImage({ text, size = 180 }: { text:string; size?:number }) {
  const [src,setSrc]=useState('');
  useEffect(()=>{ QRCode.toDataURL(text,{width:size*2,margin:1}).then(setSrc).catch(()=>setSrc('')) },[text,size]);
  return src?<img className="qr-img" src={src} width={size} height={size} alt={`가게 QR: ${text}`}/>:null;
}

// 앱 안에서 카메라로 QR 읽기 (아이폰 사파리도 되도록 jsQR 사용)
function QrScanner({ onResult, onError }: { onResult:(text:string)=>void; onError:(msg:string)=>void }) {
  const video=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    let stream:MediaStream|null=null, raf=0, done=false;
    const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d',{willReadFrequently:true});
    const tick=()=>{
      const v=video.current;
      if(!done&&v&&ctx&&v.readyState>=2&&v.videoWidth){
        canvas.width=v.videoWidth; canvas.height=v.videoHeight; ctx.drawImage(v,0,0);
        const hit=jsQR(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
        if(hit?.data){done=true;onResult(hit.data);return}
      }
      raf=requestAnimationFrame(tick);
    };
    navigator.mediaDevices?.getUserMedia({video:{facingMode:'environment'}})
      .then(s=>{stream=s;if(video.current){video.current.srcObject=s;video.current.play().catch(()=>{})}raf=requestAnimationFrame(tick)})
      .catch(()=>onError('카메라를 열지 못했어요. 카메라 권한을 확인해 주세요.'));
    if(!navigator.mediaDevices) onError('이 브라우저에서는 카메라를 쓸 수 없어요.');
    return ()=>{done=true;cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop())};
  },[]);
  return <div className="qr-scan"><video ref={video} muted playsInline aria-label="QR 카메라 화면"/><span className="qr-frame" aria-hidden="true"/></div>;
}

function printQr(name:string, url:string) {
  QRCode.toDataURL(url,{width:600,margin:2}).then(src=>{
    const w=window.open('','_blank'); if(!w)return;
    // 매장 이름은 사장님이 입력한 값이라 textContent 로만 넣는다.
    const d=w.document; d.title=`${name} 요요 QR`;
    const body=d.body; body.style.cssText='font-family:sans-serif;text-align:center;padding:40px';
    const add=(tag:string,text?:string)=>{const el=d.createElement(tag);if(text!==undefined)el.textContent=text;body.appendChild(el);return el};
    add('h2',name); add('p','요요로 오셨나요? 도착하면 이 QR을 찍어 주세요');
    const img=add('img') as HTMLImageElement; img.width=300; img.height=300; img.src=src;
    const cap=add('p',url); cap.style.cssText='color:#666;font-size:12px';
    img.onload=()=>w.print();
  });
}

/* ───────── 브라우저 상태 저장 (새로고침·기본 카메라 QR 진입 시 유지) ───────── */
// 행사 안내 QR 입구: 주소는 /e/<id>. 시연용 행사 1개 (실제 행사와 제휴 전).
const EVENTS: Record<string, { name:string; lat:number; lng:number }> = {
  demo: { name:'성수 야간행사(시연용)', lat:37.5441, lng:127.0562 },
};
const STORAGE_KEY = 'yoyo_state_v1';
const OLD_STORAGE_KEY = 'jaricall_state_v1'; // 자리콜 시절 저장분: 처음 열 때 한 번 옮겨 온다
type Role = 'guest'|'owner';
type SavedState = {
  page?: Page;
  role?: Role;
  user?: { email:string; nick:string; role:Role } | null;
  storeReady?: boolean;
  biz?: { no:string; rep:string; at:number; demo?:boolean } | null;
  adult?: number | null;
  blockedUntil?: number;
  freeDay?: string;
  area?: Area;
  count?: number;
  mins?: number;
  main?: Main;
  subs?: string[];
  stores?: Store[];
  call?: Call | null;
  manual?: Offer[];
  match?: Match | null;
  visits?: Visit[];
  tablesOn?: boolean;
  tables?: number;
  ownerAuto?: boolean;
  dailyCalls?: { day:string; used:number };
  congestionAt?: number;
  priorityUntil?: number;
  alertAt?: number;
  ownerSeenAt?: number;
  holdFails?: Record<string, number>;
  callFrom?: string;
};

function loadSaved(): SavedState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(OLD_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedState) : null;
  } catch {
    return null;
  }
}

function initialPageFrom(saved: SavedState | null): Page {
  if (!saved) return 'home';
  if (!saved.user) return saved.match && !saved.match.demo ? 'travel' : 'home';
  const p = saved.page as Page | 'cats' | undefined;   // 'cats' = 예전 첫 화면
  if (!p || p === 'cats' || p === 'welcome' || p === 'login') return saved.user.role === 'owner' && saved.storeReady ? 'merchant' : 'home';
  if ((p === 'waiting' || p === 'fallback') && !saved.call) return 'home';
  if ((p === 'travel' || p === 'verify') && !saved.match) return 'home';
  if (p === 'done' && !(saved.visits && saved.visits.length)) return 'home';
  if (p === 'setup') return saved.storeReady ? 'merchant' : 'biz';
  return p;
}

export default function Prototype(){
 /* ───────── 상태 ───────── */
 const savedRef = useRef<SavedState | null | undefined>(undefined);
 if (savedRef.current === undefined) savedRef.current = loadSaved();
 const saved = savedRef.current;

 const [page,setPage]=useState<Page>(()=>initialPageFrom(saved)),[modal,setModal]=useState(''),[info,setInfo]=useState('');
 // 로그인 전 역할 고르기: 일반(손님) / 사장님. 시연용이라 계정은 이 브라우저에 저장된다.
 const [role,setRole]=useState<Role>(saved?.role ?? 'guest'),[authMode,setAuthMode]=useState<'login'|'signup'>('login');
 const [authBusy,setAuthBusy]=useState(false);
 const [email,setEmail]=useState(saved?.user?.email ?? ''),[pw,setPw]=useState(''),[nick,setNick]=useState(saved?.user?.nick ?? ''),[agree,setAgree]=useState(false),[authErr,setAuthErr]=useState('');
 const [user,setUser]=useState<{email:string;nick:string;role:Role}|null>(saved?.user ?? null);
 const [storeReady,setStoreReady]=useState(saved?.storeReady ?? false);
 // 로그인은 필요한 순간에만 묻는다: 어디서 왔는지, 로그인 뒤 요청을 이어서 보낼지 기억한다.
 const [loginFrom,setLoginFrom]=useState<Page>('home'),[loginReason,setLoginReason]=useState(''),[pendingSend,setPendingSend]=useState(false);
 // 사업자 확인 (가입한 사장님은 꼭 거친다)
 const [bizNo,setBizNo]=useState(''),[bizRep,setBizRep]=useState(''),[bizOpen,setBizOpen]=useState(''),[bizErr,setBizErr]=useState(''),[bizChecking,setBizChecking]=useState(false);
 const [biz,setBiz]=useState<{no:string;rep:string;at:number;demo?:boolean}|null>(saved?.biz ?? null);
 // 사업자등록증 사진으로 자동 입력 + 국세청 진위확인 결과
 const [bizScan,setBizScan]=useState<{busy:boolean;pct:number;msg:string}>({busy:false,pct:0,msg:''});
 const [bizFail,setBizFail]=useState(false),[bizName,setBizName]=useState('');
 // 대표자 휴대폰 본인인증 (지금은 시연용, src/identity.ts 에서 실제 인증으로 바꾼다)
 const [idPhone,setIdPhone]=useState(''),[idCode,setIdCode]=useState(''),[idSent,setIdSent]=useState(''),[idErr,setIdErr]=useState('');
 const [idOk,setIdOk]=useState<{name:string;phone:string;demo:boolean}|null>(null);
 const resetId=()=>{setIdOk(null);setIdSent('');setIdCode('');setIdErr('')};
 const bizFile=useRef<HTMLInputElement>(null);
 const onBizPhoto=async(f:File|undefined)=>{
  if(!f)return;
  setBizErr('');setBizFail(false);setBizScan({busy:true,pct:0,msg:''});
  try{
   const r=await scanBiz(f,pct=>setBizScan(v=>({...v,pct})));
   if(r.no)setBizNo(r.no.slice(0,10)); if(r.rep){setBizRep(r.rep);setNick(r.rep);resetId()} if(r.name)setBizName(r.name.slice(0,30)); setBiz(null); if(r.open)setBizOpen(r.open);
   const got=[r.name&&'상호',r.no&&'등록번호',r.rep&&'대표자',r.open&&'개업일'].filter(Boolean);
   setBizScan({busy:false,pct:1,msg:got.length?`사진에서 ${got.join('·')}${(((got[got.length-1] as string).charCodeAt((got[got.length-1] as string).length-1)-0xAC00)%28)?'을':'를'} 읽었어요. 틀린 글자가 있으면 고쳐 주세요.`:'글자를 읽지 못했어요. 밝은 곳에서 등록증 전체가 나오게 다시 찍거나 직접 입력해 주세요.'});
  }catch{ setBizScan({busy:false,pct:0,msg:'글자 인식을 불러오지 못했어요. 직접 입력해 주세요.'}) }
 };
 const [placeQ,setPlaceQ]=useState('');
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(t)},[]);
 const keyboard=useKeyboard(), { bottomInset }=useKeyboardInsets();
 const closeModal=()=>{keyboard.hide();setModal('')};
 const say=(text:string)=>{setInfo(text);setModal('info')};

 // 요청 조건
 const [splitOk,setSplitOk]=useState(()=>{try{return localStorage.getItem('yoyo_split')==='1'}catch{return false}});
 useEffect(()=>{try{localStorage.setItem('yoyo_split',splitOk?'1':'0')}catch{/* */}},[splitOk]);
 const [count,setCount]=useState(saved?.count ?? 4),[mins,setMins]=useState(saved?.mins ?? 10),[typed,setTyped]=useState('');
 const [main,setMain]=useState<Main>(saved?.main ?? '식당 · 카페'),[subs,setSubs]=useState<string[]>(()=>[...new Set((saved?.subs ?? []).map(v=>v==='와인바'||v==='칵테일바'?'바&펍':v))]);
 const [pick,setPick]=useState<Kind>('식당'),[draft,setDraft]=useState<string[]>([]);
 const typedNum=parseInt(typed,10), typedOk=typedNum>=MIN_MINS&&typedNum<=MAX_MINS;

 // 성인 인증 (시연: 생년월일 입력)
 const [adult,setAdult]=useState<number|null>(saved?.adult ?? null),[birth,setBirth]=useState(''),[birthErr,setBirthErr]=useState(''),[afterAdult,setAfterAdult]=useState<Kind|null>(null);

 // 매장 · 요청 · 매칭 · 방문
 const [stores,setStores]=useState<Store[]>(()=>saved?.stores?.length ? STORES.map(d=>{const x=saved.stores!.find(v=>v.id===d.id);return x?{...(x.sub==='늦게까지 여는 곳'?{...x,sub:'심야 카페'}:x.sub==='와인바'||x.sub==='칵테일바'?{...x,sub:'바&펍'}:x),name:d.name}:d}) : STORES);   // 저장된 내 가게 수정은 살리고, 새로 추가된 예시 가게도 보이게
 const [call,setCall]=useState<Call|null>(saved?.call ?? null),[askedWiden,setAskedWiden]=useState('');
 const [manual,setManual]=useState<Offer[]>(saved?.manual ?? []);
 const [match,setMatch]=useState<Match|null>(saved?.match ?? null);
 const [visits,setVisits]=useState<Visit[]>(saved?.visits ?? []);
 const [blockedUntil,setBlockedUntil]=useState(saved?.blockedUntil ?? 0),[freeDay,setFreeDay]=useState(saved?.freeDay ?? '');
 const [dailyCalls,setDailyCalls]=useState<{day:string;used:number}>(saved?.dailyCalls ?? {day:today(),used:0});
 // 서울시 실시간 도시데이터(P0): 인근 메인 거리 혼잡 단계(0~3)와 기준 시각. 관측 40분 넘으면 부스트 자동 해제.
 const [congestionAt,setCongestionAt]=useState(saved?.congestionAt ?? (Date.now() - 2*60000));
 // 진짜 값: /api/open/congestion (서울시 키는 버셀 함수 안에만). 실패하면 시연 값(붐빔)으로 돌아간다.
 const [cityLive,setCityLive]=useState<{level:number|null;label:string;observedAt:number}|null>(null);
 const [demoBusy,setDemoBusy]=useState(false);
 useEffect(()=>{
  let stop=false;
  const load=()=>fetch(`/api/open/congestion?area=${encodeURIComponent(HOTSPOT.name)}`).then(r=>r.ok?r.json():null).then(d=>{if(!stop&&d&&d.observedAt)setCityLive({level:d.level,label:d.label,observedAt:d.observedAt})}).catch(()=>{});
  load(); const t=window.setInterval(load,5*60000);
  return ()=>{stop=true;window.clearInterval(t)};
 },[]);
 // 같은 서울시 실시간 도시데이터 전체판: 주변 문화행사 · 실시간 상권 · 인구 예측 (/api/open/area)
 const [areaInfo,setAreaInfo]=useState<AreaInfo|null>(null);
 useEffect(()=>{
  let stop=false;
  const load=()=>fetch(`/api/open/area?area=${encodeURIComponent(HOTSPOT.name)}`).then(r=>r.ok?r.json():null).then(d=>{if(!stop&&d&&Array.isArray(d.events))setAreaInfo(d)}).catch(()=>{});
  load(); const t=window.setInterval(load,5*60000);
  return ()=>{stop=true;window.clearInterval(t)};
 },[]);
 // 사장님 상권 리포트: 생활인구(시간대별) · 추정매출(업종별 저녁·밤 비율) (/api/open/insight)
 const [insight,setInsight]=useState<Insight|null>(null);
 const [insightErr,setInsightErr]=useState(false);
 useEffect(()=>{
  if(page!=='insights'||insight)return;
  let stop=false;
  fetch(`/api/open/insight?dong=${MY_DONG.code}`).then(r=>r.ok?r.json():null).then(d=>{if(stop)return;if(d&&(d.people||d.sales))setInsight(d);else setInsightErr(true)}).catch(()=>{if(!stop)setInsightErr(true)});
  return ()=>{stop=true};
 },[page,insight]);
 const useLive = !!cityLive && !demoBusy;
 const hotspotLevel = useLive ? (cityLive!.level ?? 0) : 3;
 const hotspotLabel = useLive ? cityLive!.label : '붐빔';
 const congestionTime = useLive ? cityLive!.observedAt : congestionAt;
 const congestionFresh = now - congestionTime <= CONGESTION_TTL_MIN * 60000;
 const storeAlleyLevel = (s:Store) => s.alleyLevel ?? STORES.find(x=>x.id===s.id)?.alleyLevel ?? 2;
 const boostGap = (s:Store) => congestionFresh ? Math.max(0, hotspotLevel - storeAlleyLevel(s)) : 0;
 const hasBoostGap = (s:Store) => boostGap(s) >= 2;
 // 혼잡 알림(P0): 명소가 '붐빔'(3단계)이고 관측 시각이 40분 이내일 때만(서울시 공개 지연 약 30분). 알림에 빈자리를 등록한 매장은 30분간 명소 주변 콜에 먼저 보인다.
 const hotspotBusy = congestionFresh && hotspotLevel >= 3;
 const [priorityUntil,setPriorityUntil]=useState(saved?.priorityUntil ?? 0),[alertAt,setAlertAt]=useState(saved?.alertAt ?? 0);
 const [ownerSeenAt,setOwnerSeenAt]=useState(saved?.ownerSeenAt ?? Date.now()),[ownerIdleOff,setOwnerIdleOff]=useState(false);
 const [holdFails,setHoldFails]=useState<Record<string,number>>(saved?.holdFails ?? {});
 const [callFrom,setCallFrom]=useState(saved?.callFrom ?? '');
 const hasBoost = (s:Store) => hotspotBusy && distanceM(area,HOTSPOT)<=HOTSPOT_M && (s.id===MY_STORE ? priorityUntil>now : hasBoostGap(s));
 // 손님에게는 두 가지를 나눠 보여 준다: ① 큰 거리가 얼마나 붐비는지 ② 그 거리와 비교해 가게 골목이 얼마나 한산한지
 const calmOf = (s:Store) => {
  const known = s.alleyLevel ?? STORES.find(x=>x.id===s.id)?.alleyLevel;   // 골목 값을 모르는 가게는 한산하다고 말하지 않는다
  if(!nearHotspot||known==null||hotspotLevel<2)return '';
  const gap=boostGap(s); return gap>=2?'카페거리보다 한산':gap===1?'카페거리보다 조금 한산':'';
 };
 const crowdBars=(lv:number)=><span className={'crowd-bars lv'+lv} aria-hidden="true">{[0,1,2,3].map(i=><i key={i} className={i<=lv?'on':''}/>)}</span>;
 const todayCallsUsed = dailyCalls.day === today() ? dailyCalls.used : 0;
 const [menuOf,setMenuOf]=useState('');

 // 도착 인증 입력
 const [code,setCode]=useState(''),[qrOk,setQrOk]=useState(false),[verifyErr,setVerifyErr]=useState('');

 // 사장님
 const [tablesOn,setTablesOn]=useState(saved?.tablesOn ?? true),[tables,setTables]=useState(saved?.tables ?? 2),[ownerAuto,setOwnerAuto]=useState(saved?.ownerAuto ?? true);
 const [oSeat,setOSeat]=useState(''),[oBenefit,setOBenefit]=useState(''),[oTyped,setOTyped]=useState('');
 // 매칭요청 (v3 주 흐름): 사장님이 자리·기준 혜택을 먼저 보내고 손님이 고른다. 15분 유효, 자리가 차면 회수.
 const [storePhotos,setStorePhotos]=useState<Record<string,string>>(()=>{try{return JSON.parse(localStorage.getItem(PHOTO_KEY)||'{}')}catch{return {}}}),[photoErr,setPhotoErr]=useState('');
 useEffect(()=>{try{localStorage.setItem(PHOTO_KEY,JSON.stringify(storePhotos))}catch{}},[storePhotos]);
 const photoOf=(id:string):string|undefined=>storePhotos[id]??srvPhotos[id];
 useEffect(()=>{const f=(e:StorageEvent)=>{if(e.key===PHOTO_KEY)try{setStorePhotos(JSON.parse(e.newValue||'{}'))}catch{}};window.addEventListener('storage',f);return()=>window.removeEventListener('storage',f)},[]);
 const pickPhoto=async(e:React.ChangeEvent<HTMLInputElement>)=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;
  if(!f.type.startsWith('image/')){setPhotoErr('사진 파일만 올릴 수 있어요');return}
  let d='';try{d=await shrinkPhoto(f)}catch{setPhotoErr('사진을 읽지 못했어요. 다른 사진을 골라 주세요');return}
  setStorePhotos(x=>({...x,[MY_STORE]:d}));setPhotoErr('');
  if(ownerLive)liveApi('PUT','/api/store/photo',{photo:d}).catch(e=>setPhotoErr(e instanceof LiveError&&e.status!==0?e.message:'서버에 사진을 올리지 못했어요. 다시 시도해 주세요'))};
 // 사진 지우기: 서버에서 지워진 뒤에 화면에서도 지운다. 실패하면 사진을 그대로 두고 알린다 (서버에만 남는 일 방지)
 const dropPhoto=()=>{
  const off=()=>setStorePhotos(x=>{const y={...x};delete y[MY_STORE];return y});
  setPhotoErr('');
  if(!ownerLive){off();return}
  liveApi('DELETE','/api/store/photo').then(off).catch(e=>setPhotoErr(e instanceof LiveError&&e.status!==0?e.message:'서버에서 사진을 지우지 못했어요. 다시 시도해 주세요.'));
 };
 const [posts,setPosts]=useState<Post[]>([]),[postSeat,setPostSeat]=useState(''),[postNote,setPostNote]=useState('');
 const [postOf,setPostOf]=useState(''),[postBenefit,setPostBenefit]=useState('');
 const [form,setForm]=useState<Store|null>(null),[formSeats,setFormSeats]=useState(''),[formBenefits,setFormBenefits]=useState('');

 // 팀원 서버 연결: 로그인 토큰이 있으면 요청 흐름을 서버로 보낸다 (src/live.ts)
 const [srvToken,setSrvToken]=useState(liveToken());
 const isLive=!!srvToken;
 const srvDown=useSyncExternalStore(subscribeLive,liveDown);   // 서버 끊김 표시 (src/live.ts)
 const [srvStores,setSrvStores]=useState<Record<string,Store>>({});
 const [srvCall,setSrvCall]=useState<LiveCall|null>(null);
 const byId=(id:string)=>stores.find(s=>s.id===id)??srvStores[id]??{...stores[0],id,name:'매장',tagId:'',tag:''};
 const mine=byId(MY_STORE);
 // 가입 없는 손님: 기기 토큰을 받아 서버 매칭요청·콜을 쓴다. 서버가 안 되면 폰 안 시연 흐름 그대로.
 useEffect(()=>{ if(srvToken||user)return; let stop=false;
  liveApi<{token:string}>('POST','/api/auth/device',{deviceId:'yoyo-'+DEVICE_ID}).then(d=>{if(!stop&&d.token){setLiveToken(d.token);setSrvToken(d.token)}}).catch(()=>{});
  return ()=>{stop=true} },[srvToken,user]);
 const [srvPhotos,setSrvPhotos]=useState<Record<string,string>>({});

 // 매장별 도보 분 (티맵 또는 예시)
 const [area,setArea]=useState<Area>(()=>{const a0=saved?.area; const a=a0&&OLD_AREA[a0.name]?AREAS.find(x=>x.name===OLD_AREA[a0.name]):a0; return a&&!(a.name==='현재 위치'&&distanceM(a,AREAS[0])>NEAR_SEONGSU_M)?a:AREAS[0]}),[mapFailed,setMapFailed]=useState(false);
 const nearHotspot = distanceM(area,HOTSPOT)<=HOTSPOT_M;
 const [walkOf,setWalkOf]=useState<Record<string,number>>({});
 useEffect(()=>{ setWalkOf({}); if(page!=='waiting')return; let live=true;
  Promise.all(stores.map(async s=>[s.id,await walkMinutes(s,area)] as const)).then(r=>{ if(live) setWalkOf(Object.fromEntries(r)) });
  return ()=>{live=false} },[page,stores,area]);
 const walk=(s:Store)=>walkOf[s.id]??estWalk(area,s);
 const [intro,setIntro]=useState(()=>!onboardSeen());
 const [benefitKind,setBenefitKind]=useState<'식당'|'카페'|'주점'>('식당');
 // 야간 안내 대화: 내 말 → '입력 중' 점 3개 → 답이 말풍선으로 올라온다. 닫을 땐 내용이 먼저 접히고 모서리가 알약으로 돌아간다.
 const [spotSort,setSpotSort]=useState<'많이 찾는'|'빈자리 많은'|'가까운'>('많이 찾는');
 const [spotSaves,setSpotSaves]=useState<string[]>(()=>{ try { return JSON.parse(localStorage.getItem('yoyo_spot_saves')||'[]') } catch { return [] } });
 const [spotPage,setSpotPage]=useState(0),spotPagesRef=useRef<HTMLDivElement>(null),spotHold=useRef(0);
 // 명소 슬라이드 자동 넘김: 왼쪽으로 900ms 동안 천천히(ease-in-out) 넘긴 뒤 그 페이지에서 2초 쉰다. (브라우저 기본 부드러운 스크롤은 약 450ms라 너무 빨랐다)
 // 마지막(9·10위) 뒤에는 1·2위 복제본으로 계속 왼쪽으로 넘어간 뒤, 넘김이 끝나면 몰래 진짜 1·2위로 옮긴다(아래 onScroll).
 // 손가락으로 만지는 동안·화면이 숨겨진 동안은 멈추고, 놓은 뒤 2초 지나면 다시 돈다. 움직임 줄이기 설정이면 자동으로 넘기지 않는다.
 const spotAnim=useRef(0);
 useEffect(()=>{
  const SLIDE_MS=900,REST_MS=2000;let timer=0,alive=true;
  const stopAnim=()=>{if(spotAnim.current){cancelAnimationFrame(spotAnim.current);spotAnim.current=0;const el=spotPagesRef.current;if(el)el.style.scrollSnapType=''}};
  const next=(ms:number)=>{if(alive)timer=window.setTimeout(step,ms)};
  const step=()=>{
   const el=spotPagesRef.current;
   if(!el||document.hidden||Date.now()<spotHold.current||window.matchMedia('(prefers-reduced-motion: reduce)').matches){next(500);return}
   const w=Math.max(1,el.clientWidth),from=el.scrollLeft,to=(Math.round(from/w)+1)*w,t0=performance.now();
   el.style.scrollSnapType='none';
   const ease=(x:number)=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;
   const frame=(t:number)=>{
    if(Date.now()<spotHold.current){stopAnim();next(500);return}
    const x=Math.min(1,(t-t0)/SLIDE_MS);
    if(x>=1){spotAnim.current=0;const N=el.children.length-1;el.scrollLeft=N>1&&to>=N*w-1?to-N*w:to;el.style.scrollSnapType='';next(REST_MS);return}   // 복제본(=1·2위)에 닿으면 진짜 1·2위로 순간 이동
    el.scrollLeft=from+(to-from)*ease(x);spotAnim.current=requestAnimationFrame(frame);
   };
   spotAnim.current=requestAnimationFrame(frame);
  };
  next(REST_MS);
  return ()=>{alive=false;window.clearTimeout(timer);stopAnim()};
 },[]);
 const [nightSpots,setNightSpots]=useState<{title:string;lat:number;lng:number;time:string}[]|null>(null);
 useEffect(()=>{let stop=false;fetch('/api/open/nightspot').then(r=>r.ok?r.json():null).then(d=>{if(!stop&&d&&Array.isArray(d.spots))setNightSpots(d.spots)}).catch(()=>{});return()=>{stop=true}},[]);
 const nightOf=(sp:{name:string;lat:number;lng:number;night?:string})=>{
  const norm=(x:string)=>x.replace(/\s|\(.*?\)/g,'');
  const hit=nightSpots?.find(n=>{const a=norm(n.title),b=norm(sp.name);return a.length>1&&(a.includes(b)||b.includes(a))})??nightSpots?.find(n=>distanceM(n,sp)<=250);
  if(hit)return hit.time?(hit.time.length>16?hit.time.slice(0,15)+'…':hit.time):'야경 명소';
  return sp.night;
 };
 const toggleSpot=(name:string)=>setSpotSaves(v=>{const nv=v.includes(name)?v.filter(x=>x!==name):[...v,name]; try{localStorage.setItem('yoyo_spot_saves',JSON.stringify(nv))}catch{} return nv});
 const [splash,setSplash]=useState(()=>!splashSkipped());
 const endSplash=useCallback(()=>setSplash(false),[]);
 const useMyLocation=()=>{
  if(!navigator.geolocation){say('이 기기에서는 위치를 쓸 수 없어요.');return}
  navigator.geolocation.getCurrentPosition(
   p=>{
    // EC2 시연판: 기기 위치가 성수 골목에서 너무 멀거나(3km 넘음) 정확도가 낮으면(1.5km 넘음) 성수역 기준으로 보여 준다.
    // 노트북 Wi-Fi 위치는 수 km 틀리는 일이 흔하고, 시연 가게는 모두 성수에 있다.
    const here={lat:p.coords.latitude,lng:p.coords.longitude}, d=distanceM(here,AREAS[0]), acc=p.coords.accuracy||0;
    setCallFrom('');closeModal();
    if(d>NEAR_SEONGSU_M||acc>LOC_ACCURACY_M){setArea(AREAS[0]);say(acc>LOC_ACCURACY_M&&d<=NEAR_SEONGSU_M?`위치 정확도가 낮아요(오차 약 ${(acc/1000).toFixed(1)}km). 지금은 성수역 기준으로 보여 드려요.`:`지금 위치가 성수 골목에서 약 ${(d/1000).toFixed(1)}km 떨어져 있어요. 지금은 성수역 기준으로 보여 드려요.`);return}
    setArea({name:'현재 위치',...here});
   },
   ()=>say('위치를 가져오지 못했어요. 위치 권한을 확인해 주세요.'),{enableHighAccuracy:true,timeout:8000});
 };
 const stamps=(id:string)=>visits.filter(v=>v.storeId===id).length;
 const [allVisits,setAllVisits]=useState(false);

 /* ───────── 요청 → 제안 ───────── */
 const fits=(s:Store,c:Call)=>kindOk(c.main,s.kind)&&(!c.subs.length||c.subs.includes(s.sub))&&walk(s)<=c.mins&&s.max>=c.count&&(s.id!==MY_STORE||tablesOn);
 const targets=call?stores.filter(s=>fits(s,call)&&!call.excluded?.includes(s.id)):[];
 const myManual=call?[...manual].reverse().find(o=>o.callId===call.id&&o.storeId===MY_STORE):undefined;
 const srvOffers:Offer[]=call?.srv&&srvCall?.id===call.id?(srvCall.offers??[]).map(o=>({id:`${call.id}-${o.storeId}`,callId:call.id,storeId:'live_'+o.storeId,seat:o.seat,benefit:o.benefit,at:call.sentAt,auto:o.auto})):[];
 const allOffers:Offer[]=call?.srv?srvOffers:call?[
  ...targets.filter(s=>s.id!==MY_STORE||(ownerAuto&&!myManual)).map((s,i)=>({id:`${call.id}-${s.id}`,callId:call.id,storeId:s.id,seat:s.seats[0]??'테이블',benefit:s.benefits[0]??'혜택 없음',at:call.sentAt+(s.id===MY_STORE?2000:3000*(i+1)),auto:true})),
  ...(myManual&&!call.excluded?.includes(MY_STORE)?[myManual]:[]),
 ]:[];
 const effDeadline=call?(call.srv||targets.length?call.deadline:call.sentAt+4000):0;
 const scoreFor=(s:Store,seat:string,party:number)=>recommendScore({boosted:hasBoost(s)||(s.id===MY_STORE&&priorityUntil>now),visitsToday:visits.filter(v=>v.storeId===s.id&&new Date(v.at).toDateString()===today()).length,cap:seatCap(seat,s.max,splitOk),party,kindMatch:!subs.length||subs.includes(s.sub),typeMatch:true,walk:walk(s),holdFails:holdFails[s.id]??0,kept:0,total:0});
 const offers=fairOrder(allOffers.filter(o=>o.at<=now&&o.at<=effDeadline&&!isAlcohol(o.benefit)),o=>scoreFor(byId(o.storeId),o.seat,call?.count??count),o=>o.storeId,DEVICE_ID);
 const closed=!!call&&now>=effDeadline;
 const category=main+(subs.length?' · '+subs.join('·'):'');

 // 서버 가게 → 이 앱 가게 모양 (제안 카드·지도·길찾기에 쓴다)
 const liveStoreOf=(o:LiveOffer,cat:string):Store=>({...fromServer({id:o.storeId,name:o.name,cat,cuisine:o.cuisine,menus:o.menus,lat:o.lat,lng:o.lng,max:99,example:o.example,walk:o.walk}),seats:[o.seat],benefits:[o.benefit]});
 const absorb=(d:LiveCall)=>{
  setSrvCall(d);
  const add=Object.fromEntries((d.offers??[]).map(o=>['live_'+o.storeId,liveStoreOf(o,d.cat)]));
  if(d.match)add['live_'+d.match.storeId]={...(add['live_'+d.match.storeId]??liveStoreOf({...d.match,auto:false,at:0,dist:0},d.cat))};
  setSrvStores(prev=>({...prev,...add}));
  setCall(c=>c&&c.srv&&c.id===d.id&&(c.widened!==d.wide||Math.abs(c.deadline-localTime(d.deadline,d.now))>3000)?{...c,deadline:localTime(d.deadline,d.now),widened:d.wide}:c);
 };
 const liveFail=(e:unknown)=>{
  if(e instanceof LiveError&&e.status===401){const was=!!user;setLiveToken('');setSrvToken('');setUser(null);setPage('home');say(was?'로그인이 끝났어요. 다시 로그인해 주세요.':'서버 연결을 새로 했어요. 한 번 더 눌러 주세요.');return}
  say(e instanceof Error?e.message:'서버 오류가 났어요.');
 };
 // 서버 요청 상태를 2초마다 확인: 제안 도착 · 매장 취소 · 시간 초과
 useEffect(()=>{
  if(!call?.srv)return;
  let stop=false;
  const tick=()=>liveApi<LiveCall>('GET',`/api/calls/${call.id}`).then(d=>{
   if(stop)return; absorb(d);
   const st=d.match?.status??d.status;
   if(st==='store_cancelled'){setMatch(null);setCall(null);setPage('home');say('가게 자리가 꽉 찼대요. 손님께 불이익은 없어요. 다른 자리를 골라 주세요.')}
   else if(st==='expired'&&d.match){setMatch(null);setCall(null);setPage('home');setBlockedUntil(Date.now()+BLOCK_MIN*60000);say(`도착 시간이 지나 자리가 취소됐어요. ${BLOCK_MIN}분 동안 다른 자리를 고를 수 없어요.`)}
  }).catch(e=>{ if(!stop&&e instanceof LiveError&&(e.status===404||e.status===403)){setMatch(null);setCall(null);setSrvCall(null)} });
  tick(); const t=window.setInterval(tick,2000);
  return ()=>{stop=true;window.clearInterval(t)};
 },[call?.id,call?.srv]);
 const cancelWaiting=()=>{ if(call?.srv)liveApi('POST',`/api/calls/${call.id}/cancel`,{}).catch(()=>{}); setCall(null);home(); };
 const sendLocal=()=>{
  setDailyCalls({day:today(),used:todayCallsUsed+1});
  setCall({id:uid(),count,mins,main,subs,sentAt:Date.now(),deadline:Date.now()+OFFER_SEC*1000,widened:false,demo:false,from:callFrom||area.name});
  setPage('waiting');
 };
 const send=()=>{
  // 가입 없는 손님도 기기 토큰으로 서버에 바로 보낸다 (v3: 손님은 가입 없이 시작)
  if(blockedUntil>now){say(`시간 초과·취소로 새 요청은 ${mmss(blockedUntil-now)} 뒤에 보낼 수 있어요.`);return}
  if(todayCallsUsed>=MAX_DAILY_CALLS){say(`하루 요청 횟수(${MAX_DAILY_CALLS}회)를 모두 썼어요. 내일 다시 이용할 수 있어요.`);return}
  if(needsAdult(main)&&!adult){setAfterAdult(null);setModal('adult');return}
  if(!isLive){sendLocal();return}
  const {cat,cuisines}=toServerCat(main,subs);
  liveApi<LiveCall>('POST','/api/calls',{party:count,when:'지금',cat,cuisines,lat:area.lat,lng:area.lng}).then(d=>{
   setDailyCalls({day:today(),used:todayCallsUsed+1});
   absorb(d);
   setCall({id:d.id,count,mins,main,subs,sentAt:Date.now(),deadline:localTime(d.deadline,d.now),widened:d.wide,demo:false,from:callFrom||area.name,srv:true});
   setPage('waiting');
  }).catch(e=>{
   // 서버가 안 되면 시연 흐름으로 이어서 보낸다 (본선 시연 대비)
   if(e instanceof LiveError&&(e.status===0||e.status>=500||(!user&&e.status===403))){sendLocal();say('서버에 연결하지 못해 시연 모드로 보냈어요.')}
   else liveFail(e);
  });
 };
 const widen=()=>{ if(!call)return;
  if(call.srv){liveApi<LiveCall>('POST',`/api/calls/${call.id}/widen`,{}).then(d=>{absorb(d);setCall(c=>c&&{...c,widened:true,mins:c.mins+WIDEN_MIN,deadline:localTime(d.deadline,d.now)})}).catch(liveFail);closeModal();return}
  setCall({...call,id:uid(),mins:call.mins+WIDEN_MIN,sentAt:Date.now(),deadline:Date.now()+OFFER_SEC*1000,widened:true}); closeModal(); };
 // 0건 → 넓힐지 묻고, 넓혀도 0건이면 대신 갈 만한 매장을 보여 준다. 0건 종료 콜은 하루 횟수에서 빼지 않는다.
 useEffect(()=>{
  if(page!=='waiting'||!call||!closed||offers.length||askedWiden===call.id)return;
  setAskedWiden(call.id);
  if(!call.widened) setModal('widen');
  else {
   setDailyCalls(d=>d.day===today()?{day:today(),used:Math.max(0,d.used-1)}:d);
   if(call.srv)liveApi('POST',`/api/calls/${call.id}/cancel`,{}).catch(()=>{});
   setPage('fallback');
  }
 },[page,call,closed,offers.length,askedWiden]);

 const choose=(o:Offer)=>{
  if(!call)return; const s=byId(o.storeId);
  if(call.srv){
   liveApi<LiveCall>('POST',`/api/calls/${call.id}/accept`,{storeId:o.storeId.replace(/^live_/,'')}).then(d=>{
    absorb(d); const mt=d.match!;
    setMatch({callId:call.id,offer:o,storeId:o.storeId,selectedAt:localTime(mt.startedAt,d.now),arriveBy:localTime(mt.deadline,d.now),code:'',count:call.count,demo:false,token:mt.token,srv:true});
    setCode('');setQrOk(false);setVerifyErr('');setLoc({state:'idle'});setCodeMode(true);setPage('travel');
   }).catch(liveFail);
   return;
  }
  const holdMin=Math.min(MAX_TIMER_MIN, walk(s)+GRACE_MIN);
  setMatch({callId:call.id,offer:o,storeId:s.id,selectedAt:Date.now(),arriveBy:Date.now()+holdMin*60000,code:code4(),count:call.count,demo:false,token:uid()});
  setCode('');setQrOk(false);setVerifyErr('');setLoc({state:'idle'});setCodeMode(false);setPage('travel');
 };
 const endMatch=(penalty:boolean,msg:string)=>{
  if(penalty)setBlockedUntil(Date.now()+BLOCK_MIN*60000);
  if(match?.callId.startsWith('post_'))setPosts(ps=>ps.map(x=>'post_'+x.id===match.callId?{...x,taken:false}:x));
  setMatch(null);setCall(null);setPage('home');say(msg);
 };
 const cancelMatch=()=>{
  if(!match)return;
  const free=now-match.selectedAt<FREE_CANCEL_SEC*1000&&freeDay!==today();
  if(match.srv){
   liveApi<{penalty:boolean;blockedUntil:number}>('POST',`/api/calls/${match.callId}/cancel`,{usedFree:!free}).then(r=>{
    if(!r.penalty)setFreeDay(today());
    endMatch(false,r.penalty?`취소했어요. ${BLOCK_MIN}분 동안 다른 자리를 고를 수 없어요.`:'취소했어요. 1분 안 무료 취소는 하루 1번이에요.');
    setBlockedUntil(r.blockedUntil||0);
   }).catch(liveFail);
   return;
  }
  if(free){setFreeDay(today());endMatch(false,'취소했어요. 1분 안 무료 취소는 하루 1번이에요.')}
  else endMatch(true,`취소했어요. ${BLOCK_MIN}분 동안 다른 자리를 고를 수 없어요.`);
 };
 // 도착 시간이 지나면 요청 취소 + 30분 제한
 useEffect(()=>{ if(match&&!match.demo&&(page==='travel'||page==='verify')&&now>match.arriveBy) endMatch(true,`도착 시간이 지나 자리가 취소됐어요. ${BLOCK_MIN}분 동안 다른 자리를 고를 수 없어요.`) },[now]);

 /* ───────── 도착 인증 (3중) ───────── */
 // ① 일회용 토큰(매칭에 자동 포함) ② 매장 반경 50m 안 — 안 되면 4자리 코드 ③ 찍은 가게 QR이 고른 가게와 일치
 const [loc,setLoc]=useState<{state:'idle'|'checking'|'ok'|'far'|'fail';dist?:number}>({state:'idle'}),[scanErr,setScanErr]=useState(''),[codeMode,setCodeMode]=useState(false);
 const complete=()=>{
  if(!match)return; const s=byId(match.storeId);
  setVisits(v=>[{id:uid(),storeId:s.id,name:s.name,at:Date.now(),benefit:match.offer.benefit,count:match.count,seated:'wait',srvCallId:match.srv?match.callId:undefined},...v]);
  setCall(null);setMatch(null);setPage('done');   // 도착 인증이 끝나면 이동(홀드)도 끝
 };
 // 매칭요청 고르기: 손님이 혜택 하나를 골라 수락하면 바로 좌석 홀드 + 타이머
 const acceptPost=(p:Post,benefit:string)=>{
  const s=byId(p.storeId);
  if(match){say('이미 가고 있는 매장이 있어요. 먼저 그 이동을 끝내거나 취소해 주세요.');return}
  if(blockedUntil>now){say(`시간 초과·취소로 ${mmss(blockedUntil-now)} 동안 새로 고를 수 없어요.`);return}
  if(isAlcohol(benefit))return;   // 주류는 혜택으로 주지 않는다
  if(p.srvId&&isLive){
   liveApi<LiveCall>('POST',`/api/posts/${p.srvId}/accept`,{party:count,split:splitOk,benefit,lat:area.lat,lng:area.lng}).then(d=>{
    absorb(d); const mt=d.match!;
    const o:Offer={id:uid(),callId:d.id,storeId:s.id,seat:mt.seat||p.seat,benefit:mt.benefit||benefit,at:Date.now(),auto:false};
    setPosts(ps=>ps.map(x=>x.id===p.id?{...x,taken:true}:x));setCall(null);
    setMatch({callId:d.id,offer:o,storeId:s.id,selectedAt:localTime(mt.startedAt,d.now),arriveBy:localTime(mt.deadline,d.now),code:'',count,demo:false,token:mt.token,srv:true});
    setCode('');setQrOk(false);setVerifyErr('');setLoc({state:'idle'});setCodeMode(true);setModal('');setPage('travel');
   }).catch(e=>{
    if(e instanceof LiveError&&e.status===409){setPosts(ps=>ps.map(x=>x.id===p.id?{...x,taken:true}:x));setModal('');say('다른 손님이 먼저 골랐어요. 다른 곳을 골라 주세요.');return}
    liveFail(e)});
   return;
  }
  const o:Offer={id:uid(),callId:'post_'+p.id,storeId:s.id,seat:p.seat,benefit,at:Date.now(),auto:false};
  const holdMin=Math.min(MAX_TIMER_MIN, walk(s)+GRACE_MIN);
  setPosts(ps=>ps.map(x=>x.id===p.id?{...x,taken:true}:x));
  setCall(null);
  setMatch({callId:o.callId,offer:o,storeId:s.id,selectedAt:Date.now(),arriveBy:Date.now()+holdMin*60000,code:code4(),count,demo:false,token:uid()});
  setCode('');setQrOk(false);setVerifyErr('');setLoc({state:'idle'});setCodeMode(false);setModal('');setPage('travel');
 };
 const checkLocation=()=>{
  if(!match)return; const s=byId(match.storeId);
  if(!navigator.geolocation){setLoc({state:'fail'});return}
  setLoc({state:'checking'});
  navigator.geolocation.getCurrentPosition(
   p=>{const d=distanceM({lat:p.coords.latitude,lng:p.coords.longitude},s);setLoc({state:d<=GEOFENCE_M?'ok':'far',dist:d})},
   ()=>setLoc({state:'fail'}),{enableHighAccuracy:true,timeout:6000,maximumAge:0});
 };
 const onScanText=(text:string)=>{
  if(!match)return; setVerifyErr('');
  if(match.srv){ // 서버 매칭: 가게에 붙은 고정 QR(매장 태그)로 인증. 사장님 화면 코드 QR도 받는다
   const tg=storeTagFrom(text), c=tg?null:arriveCodeFrom(text);
   if(!tg&&!c){setVerifyErr('요요 가게 QR이 아니에요. 매장에 붙은 요요 QR을 찍어 주세요.');return}
   setQrOk(true); if(tg)verifyByCode(undefined,tg); else{setCode(c!);verifyByCode(c!);} return;
  }
  const tag=tagFrom(text), hit=tag?stores.find(s=>s.tagId===tag):undefined;
  if(!tag){setVerifyErr('요요 가게 QR이 아니에요.');return}
  if(!hit){setVerifyErr('등록되지 않은 가게 QR이에요.');return}
  if(hit.id!==match.storeId){setVerifyErr(`${hit.name}의 QR이에요. ${byId(match.storeId).name}의 QR을 찍어 주세요.`);return}
  setQrOk(true); checkLocation();
 };
 // QR과 위치가 모두 맞으면 바로 확정
 useEffect(()=>{ if(page==='verify'&&qrOk&&loc.state==='ok') complete() },[page,qrOk,loc.state]);
 // 정상 방문자가 인증에 실패하면 새 일회용 토큰과 확인 코드를 다시 받는다. 이전 것은 더 쓸 수 없다.
 const reissue=()=>{
  if(!match)return;
  if(match.srv){setCode('');setVerifyErr('');say('사장님 화면의 확인 코드를 다시 받아 입력해 주세요.');return}
  setMatch({...match,token:uid(),code:code4()});
  setCode('');setQrOk(false);setVerifyErr('');setLoc({state:'idle'});setCodeMode(false);
  say('다시 인증할 수 있어요. 가게 QR을 다시 찍어 주세요. 전에 받은 확인 코드는 쓸 수 없어요.');
 };
 // 휴대폰 카메라로 사장님 QR(…/?arrive=1234)을 찍어 앱이 열리면 바로 인증한다
 useEffect(()=>{ const tg=storeTagFrom(location.search), c=tg?null:arriveCodeFrom(location.search); if((!tg&&!c)||!match?.srv)return;
  history.replaceState(null,'',location.pathname+location.search.replace(/[?&](arrive=\d{4}|store=[\w-]+)/,'').replace(/^&/,'?'));
  setPage('verify');setQrOk(true); if(tg)setTimeout(()=>verifyByCode(undefined,tg),300); else{setCode(c!);setTimeout(()=>verifyByCode(c!),300);} },[match?.callId]);
 const verifyByCode=(given?:string,tag?:string)=>{
  if(!match)return;
  const cd=given??code;
  if(!tag&&cd.length!==4){setVerifyErr('4자리 확인 코드를 입력해 주세요.');return}
  if(match.srv){
   // 서버 3중 인증: ① 일회용 토큰 ② 위치(받을 수 있으면) ③ 사장님 확인 코드
   setLoc({state:'checking'});
   const go=(pos?:{lat:number;lng:number})=>liveApi<{ok:boolean;fail?:string;usedLocation?:boolean}>('POST',`/api/calls/${match.callId}/arrive`,{...(tag?{tag}:{code:cd}),token:match.token,...pos}).then(r=>{
    setLoc({state:r.usedLocation?'ok':'fail'});
    if(r.ok)complete(); else setVerifyErr(r.fail||'인증하지 못했어요.');
   }).catch(e=>{setLoc({state:'idle'});setVerifyErr(e instanceof Error?e.message:'서버 오류가 났어요.')});
   if(!navigator.geolocation){go();return}
   navigator.geolocation.getCurrentPosition(p=>go({lat:p.coords.latitude,lng:p.coords.longitude}),()=>go(),{enableHighAccuracy:true,timeout:5000,maximumAge:0});
   return;
  }
  if(cd!==match.code){setVerifyErr('확인 코드가 맞지 않아요. 사장님께 다시 확인해 주세요.');return}
  complete();
 };
 // 착석 확인: 예시 매장은 몇 초 뒤 사장님이 확인한 것으로, 내 매장은 사장님 화면에서 누르거나 10분 뒤 자동 확정
 useEffect(()=>{
  if(!visits.some(v=>v.seated==='wait'))return;
  setVisits(vs=>vs.map(v=>v.seated!=='wait'?v:v.storeId!==MY_STORE&&!v.srvCallId&&now-v.at>5000?{...v,seated:'owner'}:now-v.at>SEAT_AUTO_MIN*60000?{...v,seated:'auto'}:v));
 },[now]);

 /* ───────── 사장님 ───────── */
 const incoming=call&&fits(mine,call)?call:null;
 const lastBeep=useRef('');
 // 서버 사장님: 내 매장 불러오기·저장, 요청함 2초마다 확인
 const ownerLive=isLive&&user?.role==='owner'&&storeReady;
 const loadMyStore=()=>liveApi<{store:LiveStore|null}>('GET','/api/store').then(d=>{
  const x=d.store; if(!x)return false;
  const f=fromServer({id:x.id,name:x.name,cat:x.cat,cuisine:x.cuisine,menus:x.menus,lat:x.lat,lng:x.lng,max:x.max});
  setStores(ss=>ss.map(s=>s.id===MY_STORE?{...s,name:x.name,kind:f.kind,sub:f.sub,menu:x.menus??[],max:x.max,seats:x.seats?.length?x.seats:s.seats,benefits:x.benefits?.length?x.benefits:s.benefits,lat:x.lat,lng:x.lng}:s));
  setOwnerSeenAt(Date.now());setOwnerIdleOff(false);   // 로그인도 사장님 응답으로 친다 (30분 자동 꺼짐 타이머 새로 시작)
  setTablesOn(x.open);setOwnerAuto(x.auto);
  if(x.photo)setStorePhotos(p=>({...p,[MY_STORE]:x.photo!}));
  return true;
 }).catch(()=>false);
 const pushStore=(s:Store,open:boolean,auto:boolean)=>{const {cat,cuisine}=toServerStoreCat(s.kind,s.sub);return liveApi('PUT','/api/store',{name:s.name,cat,cuisine,menus:s.menu.filter(m=>m.name.trim()).slice(0,3),max:s.max,seats:s.seats,benefits:s.benefits,lat:s.lat,lng:s.lng,open,tables:Math.max(1,tables),auto,autoMin:2,autoBenefit:s.benefits[0]??''})};
 // 서버에서 내 매장을 먼저 읽은 뒤에만 켬/끔·자동 제안 바뀐 것을 서버에 저장한다 (예전 저장값으로 덮어쓰지 않게)
 const storeLoaded=useRef(false);
 useEffect(()=>{ if(!ownerLive){storeLoaded.current=false;return} loadMyStore().then(()=>{storeLoaded.current=true}) },[ownerLive]);
 useEffect(()=>{ if(!ownerLive)return; const t=window.setTimeout(()=>{if(storeLoaded.current)pushStore(mine,tablesOn,ownerAuto).catch(()=>{})},600); return ()=>window.clearTimeout(t) },[ownerLive,tablesOn,ownerAuto]);
 const [inbox,setInbox]=useState<LiveInboxCall[]|null>(null),[inboxErr,setInboxErr]=useState('');
 const pollInbox=()=>{
  liveApi<{posts:{id:string;status:string}[]}>('GET','/api/store/posts').then(d=>{const st=Object.fromEntries((d.posts??[]).map(x=>[x.id,x.status]));
   setPosts(ps=>ps.flatMap(p=>!p.srvId||p.storeId!==MY_STORE?[p]:st[p.srvId]==='taken'?[{...p,taken:true}]:st[p.srvId]==='open'?[p]:[]))}).catch(()=>{});
  return liveApi<{calls:LiveInboxCall[]}>('GET','/api/store/inbox').then(d=>{setInbox(d.calls??[]);setInboxErr('')}).catch(e=>setInboxErr(e instanceof Error?e.message:'서버 오류'));
 };
 useEffect(()=>{ if(!ownerLive||page!=='merchant')return; pollInbox(); const t=window.setInterval(pollInbox,2000); return ()=>window.clearInterval(t) },[ownerLive,page]);
 const liveCalls=(inbox??[]).filter(c=>['new','sent','coming','arrived'].includes(c.st)).sort((a,b)=>b.createdAt-a.createdAt);
 const pastCalls=(inbox??[]).filter(c=>['done','lost','expired'].includes(c.st)).sort((a,b)=>b.createdAt-a.createdAt).slice(0,6);
 useEffect(()=>{ const n=liveCalls.find(c=>c.st==='new'); if(n&&lastBeep.current!==n.id&&page==='merchant'){lastBeep.current=n.id;beep()} },[liveCalls.map(c=>c.id+c.st).join(),page]);
 const ownerPost=(id:string,act:string,body:object={})=>{touchOwner();return liveApi('POST',`/api/calls/${id}/${act}`,body).then(()=>{pollInbox()}).catch(liveFail)};
 // 서버 매칭: 손님이 도착한 뒤 사장님 착석 확인을 기다린다
 const seatWait=visits.find(v=>v.srvCallId&&v.seated==='wait');
 useEffect(()=>{
  if(!seatWait?.srvCallId)return; let stop=false;
  const tick=()=>liveApi<LiveCall>('GET',`/api/calls/${seatWait.srvCallId}`).then(d=>{ if(stop)return; const st=d.match?.status??d.status; if(['seated','done'].includes(st)||d.status==='done')setVisits(vs=>vs.map(v=>v.id===seatWait.id?{...v,seated:'owner'}:v)) }).catch(()=>{});
  tick(); const t=window.setInterval(tick,3000);
  return ()=>{stop=true;window.clearInterval(t)};
 },[seatWait?.id]);
 useEffect(()=>{ if(incoming&&lastBeep.current!==incoming.id&&page==='merchant'){lastBeep.current=incoming.id;beep()} },[incoming?.id,page]);
 const demoCall=()=>{ setCall({id:uid(),count:Math.min(4,mine.max),mins:10,main:mine.kind,subs:[],sentAt:Date.now(),deadline:Date.now()+OFFER_SEC*1000,widened:false,demo:true}); setMatch(null); };
 const ownerBenefit=oTyped.trim()||oBenefit;
 const touchOwner=()=>{setOwnerSeenAt(Date.now());setOwnerIdleOff(false)};
 // 30분간 사장님 응답이 없으면 '받을 수 있음'을 자동으로 끈다.
 useEffect(()=>{ if(tablesOn&&now-ownerSeenAt>OWNER_IDLE_MIN*60000){setTablesOn(false);setOwnerIdleOff(true)} },[now]);
 const alertDue=hotspotBusy&&distanceM(mine,HOTSPOT)<=HOTSPOT_M&&priorityUntil<=now&&now-alertAt>=PRIORITY_MIN*60000;
 useEffect(()=>{ if(alertDue&&page==='merchant')beep() },[alertDue,page]);
 const registerOnAlert=()=>{touchOwner();setTablesOn(true);setPriorityUntil(Date.now()+PRIORITY_MIN*60000);setAlertAt(Date.now())};
 // 혜택 맞춤 (콜 보조 경로): 금액을 올리는 게 아니라 같은 기준 안에서 종류만 바꿔 다시 보낸다. 순위는 바뀌지 않는다.
 const raiseOffer=(base:Offer)=>{
  if(!incoming||!ownerBenefit||benefitIssue(ownerBenefit,mine)||base.benefit===ownerBenefit)return;
  touchOwner();
  setManual(m=>[...m,{id:uid(),callId:incoming.id,storeId:MY_STORE,seat:base.seat,benefit:ownerBenefit,at:now,auto:false}]);
  setOTyped('');setOBenefit('');
 };
 // 자동 제안 뒤 실제 만석: 사장님이 취소하면 손님은 패널티 없이 다음 제안을 고른다. 불이행 횟수는 순위에 반영.
 const ownerCancelFull=()=>{
  if(match?.callId.startsWith('post_')){touchOwner();setHoldFails(h=>({...h,[MY_STORE]:(h[MY_STORE]??0)+1}));setPosts(ps=>ps.filter(x=>x.storeId!==MY_STORE));setMatch(null);closeModal();return}
  if(!match||!call)return; touchOwner();
  setHoldFails(h=>({...h,[MY_STORE]:(h[MY_STORE]??0)+1}));
  setCall({...call,excluded:[...(call.excluded??[]),MY_STORE]});
  setMatch(null);closeModal();
 };
 const sendOffer=()=>{
  if(!incoming||!oSeat||!ownerBenefit)return;
  if(benefitIssue(ownerBenefit,mine))return;
  touchOwner();
  setManual(m=>[...m,{id:uid(),callId:incoming.id,storeId:MY_STORE,seat:oSeat,benefit:ownerBenefit,at:now,auto:false}]);
  setOTyped('');
 };
 // 시연용 요청: 사장님이 제안하면 손님이 3초 뒤 고르고, 6초 뒤 도착한다.
 useEffect(()=>{
  if(!call?.demo)return;
  const o=allOffers.find(x=>x.storeId===MY_STORE&&x.at<=now);
  if(o&&!match&&now-o.at>3000) setMatch({callId:call.id,offer:o,storeId:MY_STORE,selectedAt:now,arriveBy:now+Math.min(MAX_TIMER_MIN,walk(mine)+GRACE_MIN)*60000,code:code4(),count:call.count,demo:true});
  if(match?.demo&&match.callId===call.id&&now-match.selectedAt>6000){
   setVisits(v=>[{id:uid(),storeId:MY_STORE,name:mine.name,at:now,benefit:match.offer.benefit,count:match.count,seated:'wait'},...v]);
   setMatch(null);setCall(null);
  }
 },[now]);
 const myPost=posts.find(p=>p.storeId===MY_STORE&&now<p.until&&!p.taken);
 const postMatch=match&&match.storeId===MY_STORE&&match.callId.startsWith('post_')?match:null;
 const okBenefits=(s:Store)=>s.benefits.filter(b=>!benefitIssue(b,s));
 const sendPost=()=>{
  const seat=postSeat||mine.seats[0]; if(!seat)return; touchOwner();setTablesOn(true);
  const t=Date.now(),note=postNote.trim()||mine.tag,benefits=okBenefits(mine);
  const put=(srvId?:string)=>setPosts(ps=>[...ps.filter(p=>p.storeId!==MY_STORE),{id:srvId?'srv_'+srvId:uid(),srvId,storeId:MY_STORE,seat,benefits,note,at:t,until:t+POST_MIN*60000,taken:false}]);
  if(ownerLive){liveApi<{post:{id:string}}>('POST','/api/store/posts',{seat,benefits,note}).then(d=>{put(d.post.id);setPostNote('');say('매칭요청을 보냈어요. 손님 화면에 바로 보여요.')}).catch(e=>e instanceof LiveError&&e.status===401?liveFail(e):say(e instanceof Error?e.message:'보내지 못했어요'));keyboard.hide();return}
  put();setPostNote('');keyboard.hide();
 };
 useEffect(()=>{ if(postMatch&&page==='merchant')beep() },[postMatch?.callId,page]);   // 손님이 매칭요청을 고르면 소리
 const recallPost=()=>{touchOwner();
  if(ownerLive)posts.filter(p=>p.storeId===MY_STORE&&p.srvId&&!p.taken).forEach(p=>liveApi('DELETE',`/api/store/posts/${p.srvId}`).catch(()=>{}));
  setPosts(ps=>ps.filter(p=>p.storeId!==MY_STORE||p.taken))};
 // 시연 전용: 발표자 혼자 가상 매장 5곳의 매칭요청을 한 번에 보낸다 (손님 화면에 1.5초 간격으로 하나씩 도착)
 const sendDemoPosts=()=>{
  const pick=stores.filter(s=>s.id!==MY_STORE&&s.open!==false&&!s.live).sort((a,b)=>walk(a)-walk(b)).slice(0,5); const t=Date.now();
  setPosts(ps=>[...ps.filter(p=>!pick.some(s=>s.id===p.storeId)),...pick.map((s,i)=>({id:uid(),storeId:s.id,seat:s.seats[0]??'테이블',benefits:s.benefits,note:s.tag,at:t+i*1500,until:t+i*1500+POST_MIN*60000,taken:false,demo:true}))]);
  say('가상 매장 5곳의 매칭요청을 보냈어요. 손님 화면에 하나씩 도착해요.');
 };
 const seedIds=useRef(new Set<string>());
 // 손님 화면 시연: 매칭요청이 하나도 없으면 근처 예시 매장 14곳이 하나씩 보내 온다
 useEffect(()=>{
  // 서버에 매칭요청 API가 생기기 전까지는 로그인 상태에서도 폰 안 예시 매칭요청을 보여 준다 (docs/서버-매칭요청-API.md)
  if(page!=='home'&&page!=='near')return;
  if(posts.some(p=>p.storeId!==MY_STORE&&now<p.until))return;
  const pick=stores.filter(s=>s.id!==MY_STORE&&s.open!==false&&!s.live).sort((a,b)=>walk(a)-walk(b)).slice(0,14); const t=Date.now();
  const seeded=pick.map((s,i)=>({id:uid(),storeId:s.id,seat:s.seats[0]??'테이블',benefits:s.benefits,note:s.tag,at:t+200+i*350,until:t+200+i*350+POST_MIN*60000,taken:false,demo:true}));
  seeded.forEach(p=>seedIds.current.add(p.id)); // 화면을 채우는 예시라 알림 띠는 띄우지 않는다
  setPosts(ps=>[...ps.filter(p=>p.storeId===MY_STORE),...seeded]);
 },[page]);
 // 서버 매칭요청: 손님 화면(홈·내 주변·명소찾기)에 있을 때 8초마다 받아 온다
 const guestView=['home','near','spots'].includes(page)&&!(user?.role==='owner');
 useEffect(()=>{ if(!isLive||!guestView)return; let stop=false;
  const load=()=>liveApi<{posts:SrvPost[];now:number}>('GET',`/api/posts?lat=${area.lat}&lng=${area.lng}&party=${count}${splitOk?'&split=1':''}`).then(d=>{ if(stop)return;
   const list=d.posts??[];
   // 혜택 기준선은 서버가 보낸 가게 평균 결제액(avg · 22시 이후 nightAvg)과 최대 인원(max)으로 계산한다. 안 보내면 예전처럼 좌석 인원 · 기본 평균
   setSrvStores(prev=>({...prev,...Object.fromEntries(list.map(x=>['live_'+x.storeId,{...fromServer({id:x.storeId,name:x.name,cat:x.cat,cuisine:x.cuisine,menus:x.menus,lat:x.lat,lng:x.lng,max:x.max??x.cap,example:x.example,walk:x.walk}),avg:x.avg,nightAvg:x.nightAvg,seats:[x.seat],benefits:x.benefits}]))}));
   setSrvPhotos(prev=>({...prev,...Object.fromEntries(list.filter(x=>x.photo).map(x=>['live_'+x.storeId,x.photo!]))}));
   setPosts(ps=>[...ps.filter(p=>!p.srvId||p.storeId===MY_STORE),...list.map(x=>({id:'srv_'+x.id,srvId:x.id,storeId:'live_'+x.storeId,seat:x.seat,benefits:x.benefits,note:x.note,at:0,until:localTime(x.until,d.now),taken:false}))]);
  }).catch(()=>{});
  load(); const t=window.setInterval(load,8000); return ()=>{stop=true;window.clearInterval(t)} },[isLive,guestView,area.lat,area.lng,count,splitOk]);
 const hasRealPosts=posts.some(p=>p.srvId&&p.storeId!==MY_STORE&&!p.taken&&now<p.until);
 const guestPosts=pinOwner(fairOrder(posts.filter(p=>{
  if(p.at>now||now>=p.until||p.taken)return false;
  if(hasRealPosts&&p.demo)return false;   // 실제 가게 매칭요청이 있으면 예시 매장은 숨긴다
  const s=byId(p.storeId);
  return kindOk(main,s.kind)&&(!subs.length||subs.includes(s.sub))&&walk(s)<=mins&&seatCap(p.seat,s.max,splitOk)>=count&&(s.kind!=='주점'||!!adult)&&(s.id!==MY_STORE||tablesOn);
 }),p=>scoreFor(byId(p.storeId),p.seat,count),p=>p.storeId,DEVICE_ID));
 const postOpts=(p:Post)=>{const s=byId(p.storeId);return p.benefits.filter(b=>!isAlcohol(b)&&fitsParty(b,s,count))};
 const myVisits=visits.filter(v=>v.storeId===MY_STORE);
 const liveDoneToday=(inbox??[]).filter(c=>(c.st==='done'||c.st==='arrived')&&new Date(c.createdAt).toDateString()===today()).length;
 const todayVisits=myVisits.filter(v=>new Date(v.at).toDateString()===today());

 const startSetup=(base:Store=mine)=>{setForm({...base});setFormSeats(base.seats.join(', '));setFormBenefits(base.benefits.join(', '));setPage('setup')};
 const formBenefitList=formBenefits.split(/,(?!\d{3}(?:\D|$))/).map(x=>x.trim()).filter(Boolean);   // 12,000원의 쉼표는 나누지 않는다
 const formBad=form?formBenefitList.map(b=>benefitIssue(b,form)).filter(Boolean):[];
 const saveSetup=()=>{
  if(!form||!form.name.trim()||formBad.length)return;
  const seats=formSeats.split(',').map(x=>x.trim()).filter(Boolean);
  const next={...form,name:form.name.trim(),seats:seats.length?seats:['테이블'],benefits:formBenefitList,menu:form.menu.filter(m=>m.name.trim())};
  setStores(ss=>ss.map(s=>s.id===MY_STORE?next:s));
  if(isLive&&user?.role==='owner')pushStore(next,tablesOn,ownerAuto).catch(liveFail);
  setStoreReady(true);keyboard.hide();setPage('merchant');
 };

 /* ───────── 로그인 · 가입 (시연용) ───────── */
 const pickRole=(r:Role)=>{setRole(r);setAuthMode('login');setAuthErr('');setPw('');setLoginFrom(page);setPage('login')};
 const submitAuth=()=>{
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())){setAuthErr('이메일을 정확히 입력해 주세요.');return}
  if(pw.length<8){setAuthErr('비밀번호는 8자 이상이에요.');return}
  if(authMode==='signup'&&!nick.trim()){setAuthErr(role==='owner'?'대표자 이름을 입력해 주세요.':'닉네임을 입력해 주세요.');return}
  if(authMode==='signup'&&!agree){setAuthErr('약관에 동의해 주세요.');return}
  if(authMode==='signup'&&role==='owner'&&!(biz&&biz.no===bizNo)){setAuthErr('사업자 확인을 먼저 해 주세요.');return}
  if(authMode==='signup'&&role==='owner'&&!(idOk&&idOk.name===nick.trim())){setAuthErr('대표자 휴대폰 본인인증을 해 주세요.');return}
  keyboard.hide();setAuthErr('');
  const mail=email.trim(), password=pw;
  const enter=(u:LiveUser|null)=>{
   setPw('');
   setUser({email:mail,nick:u?.name||nick.trim()||mail.split('@')[0],role});
   if(u&&u.blockedUntil>Date.now())setBlockedUntil(u.blockedUntil);
   if(role==='guest') setPage(pendingSend?'home':(loginFrom==='login'||loginFrom==='welcome'?'home':loginFrom));
   else if(authMode==='signup'&&!storeReady){ setPlaceQ(bizName.replace(/\(.*$/,'').trim()); setPage('findStore'); }   // 가입 화면에서 사업자 확인까지 끝낸 사장님은 가게 찾기 → 매장 등록
   else if(u&&!u.hasStore){ setPlaceQ(''); setPage('findStore'); }   // 서버에 매장이 아직 없으면 매장 등록부터
   else if(u){ loadMyStore().then(ok=>{ if(ok){setStoreReady(true);setPage('merchant')} else {setPlaceQ('');setPage('findStore')} }); }
   else { setStoreReady(true); setPage('merchant'); }
  };
  // 팀원 서버 계정으로 로그인·가입. 서버가 안 되면 이 폰 안 시연 모드로 들어간다.
  setAuthBusy(true);
  liveApi<{token:string;user:LiveUser}>('POST',`/api/auth/${authMode==='signup'?'signup':'login'}`,authMode==='signup'?{name:nick.trim(),email:mail,password,agree:true}:{email:mail,password})
   .then(d=>{setLiveToken(d.token);setSrvToken(d.token);enter(d.user)})
   .catch(e=>{
    if(e instanceof LiveError&&(e.status===0||e.status>=500)){setLiveToken('');setSrvToken('');enter(null);say('서버에 연결하지 못해 시연 모드로 들어왔어요. 요청은 이 폰 안에서만 이어져요.')}
    else setAuthErr(e instanceof Error?e.message:'로그인하지 못했어요.');
   })
   .finally(()=>setAuthBusy(false));
 };
 const checkBiz=()=>{
  const n=bizNo.replace(/\D/g,'');
  if(!bizValid(n)){setBizErr('사업자등록번호 10자리를 다시 확인해 주세요.');return}
  if(!bizRep.trim()){setBizErr('대표자 이름을 입력해 주세요.');return}
  if(!/^\d{8}$/.test(bizOpen)){setBizErr('개업일자 8자리를 입력해 주세요. 예: 20200315');return}
  keyboard.hide(); setBizErr(''); setBizFail(false); setBizChecking(true);
  // 국세청 사업자등록정보 진위확인(공공데이터포털 15081808): 번호·대표자·개업일 일치 + 계속사업자인지
  fetch('/api/open/biz',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({no:n,rep:bizRep.trim(),open:bizOpen})})
   .then(r=>r.json().then(d=>({ok:r.ok,d}))).then(({ok,d})=>{
    if(!ok){setBizErr(`${d.error||'국세청 확인을 하지 못했어요'}.`);setBizFail(true);return}
    if(!d.valid){setBizErr(d.statusCode==='01'?'등록번호는 국세청에서 영업 중으로 확인됐어요. 대표자 이름이나 개업일이 달라요. 등록증과 똑같이 고쳐 주세요.':d.status?`국세청 기준 ${d.status}예요. 영업 중인 사업자만 가입할 수 있어요.`:'국세청에 없는 등록번호예요. 번호를 다시 확인해 주세요.');setBizFail(true);return}
    if(d.statusCode&&d.statusCode!=='01'){setBizErr(`국세청 기준 ${d.status}예요. 영업 중인 사업자만 가입할 수 있어요.`);return}
    passBiz(false);
   }).catch(()=>{setBizErr('국세청에 연결하지 못했어요.');setBizFail(true)}).finally(()=>setBizChecking(false));
 };
 const passBiz=(demo:boolean)=>{ setBiz({no:bizNo.replace(/\D/g,''),rep:bizRep.trim(),at:Date.now(),demo}); setBizFail(false); setBizErr(''); if(page!=='login'){setPlaceQ('');setPage('findStore')} };
 // 심사·시연: 로그인 없이 예시 매장(s1)의 사장님 화면으로 들어간다. 서버 로그인은 풀고 폰 안 시연 모드로 돈다.
 const logout=()=>{if(isLive)liveApi('POST','/api/auth/logout',{}).catch(()=>{});setLiveToken('');setSrvToken('');setSrvCall(null);setUser(null);setCall(null);setMatch(null);setModal('');setPendingSend(false);setPage('home')};
 const goLogin=(mode:'login'|'signup')=>{setRole('guest');setAuthMode(mode);setAuthErr('');setPw('');setLoginFrom(page);closeModal();setPage('login')};
 // 로그인하고 돌아오면 보내려던 요청을 이어서 보낸다.
 useEffect(()=>{ if(user&&pendingSend&&(page==='home'||page==='near'||page==='propose')){ setPendingSend(false); send(); } },[user,pendingSend,page]);

 /* ───────── 업종 고르기 ───────── */
 const openSubs=(k:Kind)=>{setPick(k);setDraft(main===k?subs:[]);setModal('sub')};
 const chooseMain=(m:Main)=>{
  if(m==='식당 · 카페'){setMain(m);setSubs([]);setModal('');return}
  if(needsAdult(m)&&!adult){setAfterAdult(m);setBirth('');setBirthErr('');setModal('adult');return}
  openSubs(m);
 };
 const pickMain=(m:Main)=>{
  if(needsAdult(m)&&!adult){setAfterAdult(m as Kind);setBirth('');setBirthErr('');setModal('adult');return}
  setMain(m);setSubs([]);
 };
 const verifyBirth=()=>{
  const m=birth.match(/^(\d{4})(\d{2})(\d{2})$/);
  const d=m?new Date(+m[1],+m[2]-1,+m[3]):null;
  if(!m||!d||d.getMonth()!==+m[2]-1||d.getFullYear()<1900||d>new Date()){setBirthErr('생년월일 8자리를 정확히 입력해 주세요.');return}
  const n=new Date(); let age=n.getFullYear()-d.getFullYear(); if(n<new Date(n.getFullYear(),d.getMonth(),d.getDate()))age--;
  if(age<19){setBirthErr('만 19세 이상만 주점 요청을 보낼 수 있어요.');return}
  setAdult(Date.now());setBirth('');keyboard.hide();
  if(afterAdult){setMain(afterAdult);setSubs([])} setModal('');
 };

 /* ───────── 화면 조각 ───────── */
 const home=()=>setPage('home');
 const button=(label:string,fn:()=>void,disabled=false)=> <button className="primary" disabled={disabled} onClick={fn}>{label}<ArrowRightIcon /></button>;
 const menuLine=(s:Store)=>s.menu.length?<p className="menu-line">{s.menu.map(m=>`${m.name} ${won(m.price)}`).join(' · ')}</p>:null;
 const isOwnerPage=page==='merchant'||page==='insights'||page==='setup'||page==='biz'||page==='findStore';

 // 뒤로가기: 화면마다 돌아갈 곳을 정해 둔다. 진행 중인 요청·이동은 그냥 빠져나가지 않고 취소를 묻는다.
 const goBack=()=>{
  if(modal){closeModal();return}
  keyboard.hide();
  switch(page){
   case 'login': setPendingSend(false);setPage(loginFrom==='login'?'home':loginFrom);break;
   case 'waiting': setModal('cancelCall');break;
   case 'fallback': setCall(null);home();break;
   case 'travel': setModal('cancel');break;
   case 'verify': setPage('travel');break;
   case 'done': setMatch(null);home();break;
   case 'history': case 'my': case 'spots': home();break;
   case 'merchant': setPage('home');break;   // 사장님 홈에서 뒤로 → 앱 첫 화면(로그인은 유지, '사장님 화면으로'로 다시 들어옴)
   case 'insights': setPage('merchant');break;
   case 'setup': setPage(storeReady?'merchant':'findStore');break;
   case 'findStore': setPage('biz');break;
   case 'biz': logout();break;
  }
 };
 const canBack=!['welcome','home'].includes(page);
 // 손님 아래쪽 버튼: 홈 · 내 주변 · 즐겨찾기 · 마이. 이동·인증처럼 하던 일을 끝내야 하는 화면에는 두지 않는다.
 const isTabPage=page==='home'||page==='near'||page==='history'||page==='my'||page==='propose';
 // 폰·브라우저의 뒤로가기 버튼도 같은 동작을 하게 한다 (앱 밖으로 나가지 않게 기록을 하나 쌓아 둔다).
 const backRef=useRef(goBack); backRef.current=goBack;
 useEffect(()=>{
  // 행사 안내 QR(/e/<id>)로 들어오면 출발점을 그 행사로 기록하고 콜 화면으로 보낸다 (확장 시나리오).
  const ev = location.pathname.match(/^\/e\/([\w-]+)/)?.[1];
  if (ev) {
   try { history.replaceState(null, '', '/'); } catch { /* 주소 정리 불가 환경 */ }
   const e = EVENTS[ev];
   if (e) { setCallFrom(e.name); setArea({ name:e.name, lat:e.lat, lng:e.lng }); setPage('propose'); say(`${e.name} 관객이시군요. 인원만 고르면 주변 골목 사장님께 콜을 보내요.`); }
   else say('등록되지 않은 행사 QR이에요.');
  }
  // 기본 카메라로 가게 QR(/t/<tagId>)을 찍어 들어온 경우를 먼저 처리한다.
  const qrTag = tagFrom(location.pathname);
  if (qrTag) {
   const scannedHref = location.href;
   try { history.replaceState(null, '', '/'); } catch { /* 주소 정리 불가 환경 */ }
   const hit = stores.find(s => s.tagId === qrTag);
   if (match && match.arriveBy > Date.now()) {
    setPage('verify');
    onScanText(scannedHref);
   } else if (hit) {
    say(`${hit.name}의 요요 QR이에요. 먼저 요요에서 이 가게 자리를 고른 뒤에 QR을 찍어 주세요.`);
   } else {
    say('등록되지 않은 가게 QR이에요.');
   }
  }
  // 일부 보기 화면(앱 안 미리보기 등)은 기록 쌓기를 막아 두므로 실패해도 넘어간다.
  const push=()=>{ try{ history.pushState({yoyo:true},'') }catch{ /* 기록을 못 쌓는 환경 */ } };
  push();
  const onPop=()=>{ backRef.current(); push(); };
  addEventListener('popstate',onPop); return ()=>removeEventListener('popstate',onPop);
 },[]);

 // 새로고침·카메라 QR 재진입 시 로그인·매칭·방문 기록이 사라지지 않도록 브라우저에 저장한다.
 useEffect(()=>{
  try {
   const payload: SavedState = {
    page, role, user, storeReady, biz, adult, blockedUntil, freeDay,
    area, count, mins, main, subs, stores, call, manual, match, visits,
    tablesOn, tables, ownerAuto, dailyCalls, congestionAt, priorityUntil, alertAt, ownerSeenAt, holdFails, callFrom,
   };
   localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
   localStorage.removeItem(OLD_STORAGE_KEY);
  } catch { /* 저장 공간 제한 환경 */ }
 },[page, role, user, storeReady, biz, adult, blockedUntil, freeDay, area, count, mins, main, subs, stores, call, manual, match, visits, tablesOn, tables, ownerAuto, dailyCalls, congestionAt, priorityUntil, alertAt, ownerSeenAt, holdFails, callFrom]);
 // 첫 화면 카드 ↔ 지도 핀: 하나를 고르면 다른 쪽도 따라간다. 손님에게 줄 수 있는 혜택이 없는 요청은 빼고 보여 준다.
 const homePosts=guestPosts.filter(p=>postOpts(p).length>0);
 const subKinds:Kind[]=main==='식당 · 카페'?['식당','카페']:[main as Kind];
 const subBase=posts.filter(p=>{if(p.at>now||now>=p.until||p.taken||(hasRealPosts&&p.demo))return false;const s=byId(p.storeId);return kindOk(main,s.kind)&&walk(s)<=mins&&seatCap(p.seat,s.max,splitOk)>=count&&(s.kind!=='주점'||!!adult)&&(s.id!==MY_STORE||tablesOn)&&postOpts(p).length>0});
 const subCount=(x:string)=>subBase.filter(p=>homeGroup(x).includes(byId(p.storeId).sub)).length;
 const subList=subKinds.flatMap(k=>HOME_SUBS[k]);
 const calmCount=homePosts.filter(p=>calmOf(byId(p.storeId))).length;
 const postsComing=posts.some(p=>p.at>now);
 // 홈 명소: 1~10위를 두 줄씩 묶어 옆으로 넘긴다 (손가락으로 밀거나 아래 점을 눌러 이동)
 const spotRank=SPOTS.map((sp,i)=>({sp,i,n:homePosts.filter(p=>distanceM(byId(p.storeId),sp)<=sp.r).length,d:distanceM(area,sp)})).slice(0,10);
 const spotPages=Array.from({length:Math.ceil(spotRank.length/2)},(_,k)=>spotRank.slice(k*2,k*2+2));
 const spotGo=(k:number)=>{const el=spotPagesRef.current;if(el)el.scrollTo({left:k*el.clientWidth,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})};
 const spotSlider=<div className="sl-wrap">
  <div className="sl-pages" ref={spotPagesRef}
   onPointerDown={()=>{spotHold.current=Infinity}} onTouchStart={()=>{spotHold.current=Infinity}}
   onPointerUp={()=>{spotHold.current=Date.now()+2000}} onPointerCancel={()=>{spotHold.current=Date.now()+2000}} onTouchEnd={()=>{spotHold.current=Date.now()+2000}}
   onScroll={e=>{const el=e.currentTarget,w=Math.max(1,el.clientWidth),N=spotPages.length;
    if(N>1&&!spotAnim.current&&el.scrollLeft>=N*w-1){el.style.scrollSnapType='none';el.scrollLeft=el.scrollLeft-N*w;void el.offsetWidth;el.style.scrollSnapType=''}
    const k=Math.round(el.scrollLeft/w)%Math.max(1,N);if(k!==spotPage)setSpotPage(k)}} aria-label="주변 많이 찾는 명소 1위부터 10위">
  {(spotPages.length>1?[...spotPages,spotPages[0]]:spotPages).map((pg,k)=><ol key={k} className="sl-list sl-page" start={(k%spotPages.length)*2+1} aria-label={`${(k%spotPages.length)*2+1}위~${(k%spotPages.length)*2+pg.length}위`} aria-hidden={k===spotPages.length||undefined} inert={k===spotPages.length||undefined}>
  {pg.map(({sp,i,n,d})=>{const saved=spotSaves.includes(sp.name);return <li key={sp.name} className="sl-card">
    <button className="sl-main" onClick={()=>{setMain('식당 · 카페');setSubs([]);setPage('near')}} aria-label={`${i+1}위 ${sp.name}${nightOf(sp)?`, 밤에 방문 가능(${nightOf(sp)})`:''}, 근처 빈자리 ${n}곳 보기`}>
     <span className="ld-ph3" aria-hidden="true">{SPOT_PHOTO[sp.name]&&<img src={SPOT_PHOTO[sp.name]} alt="" loading="lazy" decoding="async"/>}</span>
     <span className="sl-t"><span className="ld-h3n"><i>{i+1}</i><strong>{sp.name}</strong>{nightOf(sp)&&<span className="sl-moon" title={`밤에 방문 가능 · ${nightOf(sp)}`} aria-hidden="true"><MoonIcon width={14} height={14}/></span>}</span>
      <small>{sp.kind} · {d<1000?`${Math.round(d/10)*10}m`:`${(d/1000).toFixed(1)}km`}{nightOf(sp)?` · ${nightOf(sp)}`:''}</small></span>
    </button>
    <button className={'ld-star'+(saved?' on':'')} aria-pressed={saved} aria-label={`${sp.name} 저장`} onClick={()=>toggleSpot(sp.name)}>{saved?<StarFilledIcon width={20} height={20}/>:<StarIcon width={20} height={20}/>}</button></li>})}
  </ol>)}
  </div>
  <div className="sl-dots">{spotPages.map((_,k)=><button key={k} className={k===spotPage?'on':''} aria-label={`${k*2+1}위~${k*2+2}위 보기`} aria-current={k===spotPage||undefined} onClick={()=>spotGo(k)}/>)}</div>
 </div>;
 const spotList=(limit:number)=><ol className="ld-hot3">{SPOTS.map((sp,i)=>{const lv=i===0?(congestionFresh?hotspotLevel:-1):sp.level;const n=homePosts.filter(p=>distanceM(byId(p.storeId),sp)<=sp.r).length;return {sp,i,lv,n,d:distanceM(area,sp)}}).sort((a,b)=>spotSort==='빈자리 많은'?b.n-a.n:spotSort==='가까운'?a.d-b.d:a.i-b.i).slice(0,limit).map(({sp,i,lv,n,d},r)=>{const saved=spotSaves.includes(sp.name);return <li key={sp.name}>
   <button className="ld-h3main" onClick={()=>{setMain('식당 · 카페');setSubs([]);setPage('near')}} aria-label={`${sp.name} 근처 빈자리 ${n}곳 보기`}>
    <span className="ld-ph3" aria-hidden="true">{SPOT_PHOTO[sp.name]&&<img src={SPOT_PHOTO[sp.name]} alt="" loading="lazy" decoding="async"/>}</span>
    <span className="ld-h3t"><span className="ld-h3n"><i>{r+1}</i><strong>{sp.name}</strong>{nightOf(sp)&&<span className="sl-moon" title={`밤에 방문 가능 · ${nightOf(sp)}`} aria-label={`밤에 방문 가능, ${nightOf(sp)}`}><MoonIcon width={14} height={14}/></span>}</span><small>{sp.kind} · {d<1000?`${Math.round(d/10)*10}m`:`${(d/1000).toFixed(1)}km`}{i>0||!useLive?' · 예시':''}</small>
     <span className="ld-h3tag"># {lv>=0?`지금 ${['여유','보통','약간 붐빔','붐빔'][lv]} · `:''}{n?`근처 빈자리 ${n}곳`:'근처 빈자리 없음'}</span></span>
   </button>
   <button className={'ld-star'+(saved?' on':'')} aria-pressed={saved} aria-label={`${sp.name} 저장`} onClick={()=>toggleSpot(sp.name)}>{saved?<StarFilledIcon width={20} height={20}/>:<StarIcon width={20} height={20}/>}</button></li>})}</ol>;
 const pins:Pin[]=homePosts.map(p=>{const s=byId(p.storeId);return {id:p.id,name:s.name,icon:s.sub,lat:s.lat,lng:s.lng,photo:photoOf(s.id)}});
 const [picked,setPicked]=useState(''),railRef=useRef<HTMLDivElement>(null),railMoving=useRef(0);
 const pickedPost=homePosts.some(p=>p.id===picked)?picked:homePosts[0]?.id??'';
 const pickedIndex=homePosts.findIndex(p=>p.id===pickedPost);
 const cardLeft=(rail:HTMLDivElement,id:string)=>{const c=rail.querySelector<HTMLElement>(`[data-id="${id}"]`);return c?c.offsetLeft-(rail.clientWidth-c.offsetWidth)/2:null};
 const showCard=(id:string)=>{
  setPicked(id); const rail=railRef.current; const left=rail&&cardLeft(rail,id);
  if(rail&&left!=null){railMoving.current=Date.now()+600;rail.scrollTo({left,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}
 };
 const stepCard=(d:number)=>{const p=homePosts[pickedIndex+d];if(p)showCard(p.id)};
 // 빈자리찾기 아래 시트: 지도 위에 떠 있고 손잡이를 끌어 올리거나(전체) 내리거나(접기) 중간에 둔다. 화면 자체는 스크롤되지 않는다
 type SheetAt='peek'|'mid'|'full';
 const [sheetAt,setSheetAt]=useState<SheetAt>('mid');
 const [sheetBox,setSheetBox]=useState({h:0,grab:0,body:0});   // 화면 높이 · 손잡이 칸 · 내용 높이
 const [sheetDrag,setSheetDrag]=useState<number|null>(null);
 const nearRef=useRef<HTMLElement>(null), grabRef=useRef<HTMLDivElement>(null), bodyRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(page!=='near')return;
  const measure=()=>{const h=nearRef.current?.clientHeight??0,grab=grabRef.current?.offsetHeight??0,body=(bodyRef.current?.firstElementChild as HTMLElement|null)?.offsetHeight??0;setSheetBox(b=>b.h===h&&b.grab===grab&&b.body===body?b:{h,grab,body})};
  measure(); const ro=new ResizeObserver(measure);
  [nearRef.current,grabRef.current,bodyRef.current?.firstElementChild].forEach(e=>e&&ro.observe(e));
  const mo=new MutationObserver(measure); if(bodyRef.current)mo.observe(bodyRef.current,{childList:true,subtree:true});
  return ()=>{ro.disconnect();mo.disconnect()};
 },[page]);
 const sheetH=Math.max(0,sheetBox.h-112);                       // 위쪽 조건 버튼은 늘 보이게
 const sheetSnap={full:0,mid:Math.max(0,sheetH-Math.min(sheetH,sheetBox.grab+sheetBox.body)),peek:Math.max(0,sheetH-sheetBox.grab)};
 const sheetY=sheetDrag??sheetSnap[sheetAt];
 const sheetCover=Math.round(sheetH-sheetSnap[sheetAt==='full'?'mid':sheetAt]);   // 펼쳤을 때는 지도를 다시 맞추지 않는다
 const sheetStart=useRef<{y:number,off:number,t:number,lastY:number,lastT:number}|null>(null);
 const onSheetDown=(e:React.PointerEvent)=>{
  if((e.target as HTMLElement).closest('button'))return;
  sheetStart.current={y:e.clientY,off:sheetY,t:e.timeStamp,lastY:e.clientY,lastT:e.timeStamp};
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
 };
 const onSheetMove=(e:React.PointerEvent)=>{const st=sheetStart.current;if(!st)return;
  const off=Math.min(sheetSnap.peek+24,Math.max(-12,st.off+e.clientY-st.y));
  if(sheetDrag===null&&Math.abs(e.clientY-st.y)<4)return;
  st.lastY=e.clientY;st.lastT=e.timeStamp;setSheetDrag(off)};
 const onSheetUp=(e:React.PointerEvent)=>{const st=sheetStart.current;sheetStart.current=null;if(!st)return;
  const moved=e.clientY-st.y;
  if(sheetDrag===null){ if(Math.abs(moved)<4)setSheetAt(a=>a==='peek'?'mid':a==='mid'?'full':'mid'); return }   // 손잡이를 누르기만 하면 한 단계씩
  const v=(e.clientY-st.y)/Math.max(1,e.timeStamp-st.t);       // px/ms
  const order:SheetAt[]=['full','mid','peek'];
  const proj=sheetDrag+Math.max(-1.5,Math.min(1.5,v))*220;      // 손을 뗀 속도만큼 더 간 자리에서 가장 가까운 단계
  const next=order.reduce((a,b)=>Math.abs(sheetSnap[b]-proj)<Math.abs(sheetSnap[a]-proj)?b:a);
  setSheetAt(next);setSheetDrag(null);
 };
 const onRailScroll=()=>{
  const rail=railRef.current; if(!rail||Date.now()<railMoving.current)return;   // 버튼·핀으로 옮기는 중에는 지나가는 카드를 고르지 않는다
  const atEnd=rail.scrollLeft+rail.clientWidth>=rail.scrollWidth-2, mid=rail.scrollLeft+rail.clientWidth/2;
  const cards=[...rail.querySelectorAll<HTMLElement>('[data-id]')];
  const near=rail.scrollLeft<=2?cards[0]:atEnd?cards[cards.length-1]:cards.reduce((a,b)=>Math.abs(b.offsetLeft+b.offsetWidth/2-mid)<Math.abs(a.offsetLeft+a.offsetWidth/2-mid)?b:a);
  if(near?.dataset.id)setPicked(near.dataset.id);
 };
 // 새 매칭요청 알림 띠: 손님 화면에 새 자리가 생기면 위에서 3초 동안 알려 준다
 const seenPosts=useRef<Set<string>|null>(null),[newPost,setNewPost]=useState<{id:string,text:string}|null>(null);
 useEffect(()=>{const ids=guestPosts.map(p=>p.id);
  if(!seenPosts.current){seenPosts.current=new Set(ids);return}
  const fresh=guestPosts.filter(p=>!seenPosts.current!.has(p.id)&&p.storeId!==MY_STORE&&!seedIds.current.has(p.id));ids.forEach(id=>seenPosts.current!.add(id));
  const p=fresh[fresh.length-1];if(!p||page!=='near')return; // 홈은 지역명 옆 소식 띠가 대신 알려 준다
  const s=byId(p.storeId),b=postOpts(p)[0];setNewPost({id:p.id,text:`${iga(s.name)} 자리를 올렸어요${b?` · ${b}`:''}`});
 },[guestPosts.map(p=>p.id).join()]);
 useEffect(()=>{if(!newPost)return;const t=setTimeout(()=>setNewPost(null),5200);return()=>clearTimeout(t)},[newPost]);
 // 홈 소식 띠: 지역명 옆에서 지금 올라온 매칭요청을 5초마다 하나씩 돌려 보여 준다
 const [feedId,setFeedId]=useState('');
 const feedPosts=guestPosts.filter(p=>p.storeId!==MY_STORE);
 const feedRef=useRef(feedPosts);feedRef.current=feedPosts;
 const feedMany=feedPosts.length>1;
 useEffect(()=>{if(page!=='home'||!feedMany)return;const t=window.setInterval(()=>{if(document.hidden)return;const l=feedRef.current;const i=l.findIndex(p=>p.id===shownFeed.current);setFeedId(l[(i+1)%l.length]?.id??'')},5000);return()=>window.clearInterval(t)},[page,feedMany]);
 const feedPost=feedPosts.find(p=>p.id===feedId)??feedPosts[0]??null;
 const shownFeed=useRef('');shownFeed.current=feedPost?.id??'';
 // 홈 배너: 4초마다 다음 장으로, 마지막 다음엔 되감지 않고 첫 장이 이어서 온다 (같은 묶음을 3번 이어 붙이고 가운데 묶음을 보여 줌).
 // 손으로 넘기면 8초 쉬고, '동작 줄이기'면 자동 넘김 없음.
 const bannerRef=useRef<HTMLDivElement>(null),bannerPause=useRef(0);
 useEffect(()=>{const el=bannerRef.current;if(page!=='home'||!el)return;
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches,n=BANNERS.length;
  const kids=()=>[...el.children] as HTMLElement[];
  const at=(c:HTMLElement)=>c.offsetLeft-kids()[0].offsetLeft;   // 이 배너가 왼쪽 여백에 맞는 scrollLeft
  const near=()=>{const cs=kids();return cs.reduce((b,c,j)=>Math.abs(at(c)-el.scrollLeft)<Math.abs(at(cs[b])-el.scrollLeft)?j:b,0)};
  const curve=()=>{};
  const jump=(left:number)=>{el.style.scrollSnapType='none';el.scrollTo({left,behavior:'instant' as ScrollBehavior});el.getBoundingClientRect();el.style.scrollSnapType=''};
  const wrap=()=>{const cs=kids(),i=near();if(i<n)jump(el.scrollLeft+at(cs[i+n])-at(cs[i]));else if(i>=2*n)jump(el.scrollLeft-(at(cs[i])-at(cs[i-n])));curve()};
  jump(at(kids()[n]));curve();
  let raf=0,idle=0;
  const onScroll=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(curve);clearTimeout(idle);idle=window.setTimeout(wrap,160)};
  el.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('resize',curve);
  const t=reduce?0:window.setInterval(()=>{if(Date.now()<bannerPause.current||document.hidden)return;const cs=kids();el.scrollTo({left:at(cs[Math.min(cs.length-1,near()+1)]),behavior:'smooth'})},4000);
  return()=>{el.removeEventListener('scroll',onScroll);window.removeEventListener('resize',curve);cancelAnimationFrame(raf);clearTimeout(idle);if(t)clearInterval(t)}},[page]);
 // 새 매칭요청이 끼어들거나 하나가 빠져도 보던 카드를 그대로 보여 준다 (아직 안 골랐으면 맨 앞 추천 카드)
 const railKey=homePosts.map(p=>p.id).join();
 useEffect(()=>{const rail=railRef.current;const left=rail&&(picked?cardLeft(rail,pickedPost):0);if(rail&&typeof left==='number'){railMoving.current=Date.now()+200;rail.scrollLeft=left}},[railKey,page]);
 const placeHits=PLACES.filter(p=>!placeQ.trim()||p.name.includes(placeQ.trim()));
 // 사장님 가입 인증: 서울시 일반음식점 인허가 정보(OA-23056, 서울 전체)에서 이름으로 찾아 영업 중인지 본다.
 const [permits,setPermits]=useState<{q:string;list:Permit[]|null;err:string}>({q:'',list:null,err:''});
 useEffect(()=>{
  if(page!=='findStore')return;
  const q=placeQ.trim(); if(q.length<2){setPermits({q,list:null,err:''});return}
  const ctl=new AbortController();
  const t=window.setTimeout(()=>{
   setPermits({q,list:null,err:''});
   fetch(`/api/open/license?q=${encodeURIComponent(q)}`,{signal:ctl.signal}).then(r=>r.json().then(d=>({ok:r.ok,d})))
    .then(({ok,d})=>setPermits({q,list:ok?d.results:[],err:ok?'':(d.error||'인허가 정보를 불러오지 못했어요')}))
    .catch(e=>{if(e.name!=='AbortError')setPermits({q,list:[],err:'인허가 정보를 불러오지 못했어요'})});
  },400);
  return ()=>{window.clearTimeout(t);ctl.abort()};
 },[placeQ,page]);
 const fromPermit=(p:Permit)=>{const k=permitKind(p.kind);startSetup({...mine,name:p.name,kind:k.kind,sub:k.sub})};
 const fromPlace=(p:Place)=>startSetup({...mine,name:p.name,kind:p.kind,sub:p.sub,lat:p.lat,lng:p.lng});
 const m=match, ms=m?byId(m.storeId):null, lastVisit=visits[0];
 // 이동·요청 중에 다른 화면으로 나가도 다시 돌아올 수 있게 첫 화면·지도 위에 띠를 띄운다.
 const resumeBar=m&&ms?<button className="notice resume" onClick={()=>setPage('travel')}><span>{ms.name}(으)로 가는 중 · {mmss(Math.max(0,m.arriveBy-now))} 남음</span><span>이어서 보기 ›</span></button>:call&&!call.demo?<button className="notice resume" onClick={()=>setPage(page==='fallback'?'fallback':'waiting')}><span>콜 보내는 중 · 제안 {offers.length}건</span><span>이어서 보기 ›</span></button>:null;
 // 화면에 필요한 상태가 사라지면(요청 마감·취소, 서버 정리 등) 빈 화면에 갇히지 않게 돌아갈 곳으로 보낸다.
 const stale=(page==='waiting'||page==='fallback')&&!call||(page==='travel'||page==='verify')&&!(m&&ms)||page==='done'&&!lastVisit||page==='setup'&&!form;
 useEffect(()=>{ if(stale){ setModal(''); setPage(page==='setup'?(storeReady?'merchant':'biz'):'home'); } },[stale,page,storeReady]);

 // 서버 사장님 요청 카드: 새 요청 → 제안 → 응답 대기 → 좌석 홀드(확인 코드) → 도착 인증 → 착석 확인
 const liveOwnerView=()=>{
  if(inboxErr&&!inbox)return <div className="notice">서버에 연결하지 못했어요 · {inboxErr}</div>;
  if(!inbox)return <p className="waiting-line">서버에서 요청을 불러오는 중이에요.</p>;
  if(!liveCalls.length)return <div className="notice">{tablesOn?'근처 손님의 요청을 기다리는 중이에요. 요청이 오면 소리와 함께 여기에 떠요. 이 화면을 켜 두세요.':'지금 받을 수 있음으로 켜면 요청이 와요.'}</div>;
  return <>{liveCalls.map(c=>{
   const what=c.cuisines.length?c.cuisines.join('·'):c.cat, o=c.offer;
   return <div className="request" key={c.id}>
    <div className="offer-tag">{c.when} · {what}</div>
    <h2>{c.party}명이 자리를 찾고 있어요</h2>
    <p>도보 {c.walk}분 거리 · 같은 요청을 받은 다른 매장 {c.rivals}곳</p>
    {c.st==='new'?(now>=c.deadline?<div className="owner-state"><strong>마감</strong><p>제안 시간이 지났어요.</p></div>:<>
     <p className="countdown">{mmss(c.deadline-now)} 안에 제안해 주세요</p>
     <h3 className="field-title">내줄 자리</h3>
     {mine.seats.map(x=><button className={'select-row '+(oSeat===x?'selected':'')} key={x} onClick={()=>setOSeat(x)}>{x}<span>{oSeat===x?'선택됨':''}</span></button>)}
     <h3 className="field-title">제안할 혜택</h3>
     {mine.benefits.map(x=><button className={'select-row '+(oBenefit===x&&!oTyped?'selected':'')} key={x} onClick={()=>{setOBenefit(x);setOTyped('')}}>{x}<span>{oBenefit===x&&!oTyped?'선택됨':''}</span></button>)}
     <label className="field"><span>직접 입력</span><KeyboardInput value={oTyped} placeholder="예: 사이드 메뉴 서비스" onChange={e=>setOTyped(e.target.value)}/></label>
     {benefitIssue(ownerBenefit,mine)&&<p className="form-error" role="alert">{benefitIssue(ownerBenefit,mine)}</p>}
     {button('제안 보내기',()=>{keyboard.hide();ownerPost(c.id,'offers',{seat:oSeat,benefit:ownerBenefit}).then(()=>setOTyped(''))},!oSeat||!ownerBenefit||!!benefitIssue(ownerBenefit,mine))}
    </>)
    :c.st==='sent'&&o?<div className="owner-state"><strong>응답 대기 · {o.auto?'자동 제안':'직접 제안'}</strong><p>{o.seat} · {o.benefit}</p>{now<c.deadline&&<><p className="countdown">{mmss(c.deadline-now)} 안에 혜택 종류를 맞춰 다시 보낼 수 있어요 · 금액이 아니라 종류만 바꿔요</p>{mine.benefits.filter(x=>x!==o.benefit&&!benefitIssue(x,mine)).map(x=><button className="select-row" key={x} onClick={()=>ownerPost(c.id,'offers',{seat:o.seat,benefit:x})}>{x}<span>이걸로 맞추기</span></button>)}</>}</div>
    :c.st==='coming'?<div className="owner-state"><strong>좌석 홀드 · {c.party}인 1팀, {Math.max(0,Math.ceil(((c.eta??now)-now)/60000))}분 후 도착</strong><p>{o?.seat} 비워 두기 · {o?.benefit}</p><p>손님이 도착하면 이 확인 코드를 알려 주세요</p><b className="code-big">{c.code}</b><button className="subtle" onClick={()=>ownerPost(c.id,'nofull')}>자리가 찼어요 · 홀드 취소 (손님 패널티 없음)</button></div>
    :c.st==='arrived'?<div className="owner-state"><strong>도착 인증 완료</strong><p>{c.locationChecked?'토큰 · 위치 · 확인 코드를 모두 통과했어요.':'토큰과 확인 코드를 통과했어요. 손님 위치는 받지 못했어요.'}</p>{button('착석 확인 · 혜택 드림',()=>ownerPost(c.id,'seat'))}</div>
    :null}
   </div>})}</>;
 };

 return <main className={'app '+(page==='near'?'map-page ':'')+(page==='home'?'landing-page ':'')+(isTabPage?'has-tabs':'')}>
 {page==='welcome'?<section className="welcome">
  <span className="handle" aria-hidden="true"/>
  <div className="eyebrow">YOYO <span>/ START</span></div>
  <h1>지금 함께할 자리를 찾아요</h1>
  <p>인원과 위치만 보내면, 빈 테이블이 있는 골목 사장님이 자리와 혜택을 제안해요.</p>
  <div className="role-grid" role="group" aria-label="회원 종류 고르기">
   <button className="role-tile" onClick={()=>pickRole('guest')}><span className="role-icon" aria-hidden="true"><PersonIcon/></span><strong>일반(손님)</strong><small>자리를 찾고 있어요</small></button>
   <button className="role-tile" onClick={()=>pickRole('owner')}><span className="role-icon" aria-hidden="true"><HomeIcon/></span><strong>사업자</strong><small>손님을 받고 싶어요</small></button>
  </div>
  <p className="disclaimer">시범 운영 미리보기예요. 계정은 이 화면 안에서만 쓰여요.</p>
 </section>
 :page==='login'?<section className="content auth">
  <button className="subtle left" onClick={()=>{keyboard.hide();setPendingSend(false);setPage(loginFrom==='login'?'home':loginFrom)}}>← 돌아가기</button>
  <div className="eyebrow">{role==='owner'?'사업자':'일반(손님)'} <span> / {authMode==='login'?'로그인':'회원가입'}</span></div>
  <h1>{authMode==='login'?(role==='owner'?'사장님 계정으로 로그인':'로그인'):(role==='owner'?'사장님으로 가입하기':'회원가입')}</h1>
  <p>{role==='owner'?(authMode==='signup'?'가입한 뒤 매장을 등록하면 근처 손님의 요청을 받을 수 있어요.':'로그인하면 내 매장의 요청 화면으로 가요.'):(authMode==='signup'?'가입한 뒤 성인 인증을 하면 주점 요청도 보낼 수 있어요.':'로그인하면 자리 요청 화면으로 가요.')}</p>
  {authMode==='signup'&&role==='owner'&&<>
   <input ref={bizFile} type="file" accept="image/*" hidden onChange={e=>{onBizPhoto(e.target.files?.[0]);e.target.value=''}}/>
   <button className="subtle" disabled={bizScan.busy} onClick={()=>bizFile.current?.click()}>{bizScan.busy?`등록증 글자 읽는 중 ${Math.round(bizScan.pct*100)}%`:'사업자등록증 사진으로 채우기 (찍기·앨범)'}</button>
   {bizScan.msg&&<div className="notice">{bizScan.msg}</div>}
   <label className="field"><span>상호 (가게 이름)</span><KeyboardInput value={bizName} placeholder="사업자등록증의 상호" onChange={e=>{setBizName(e.target.value);setAuthErr('')}}/></label>
   <label className="field"><span>사업자등록번호 (10자리)</span><KeyboardInput inputMode="numeric" placeholder="000-00-00000" value={bizFormat(bizNo)} onChange={e=>{setBizNo(e.target.value.replace(/\D/g,'').slice(0,10));setBiz(null);setBizErr('')}}/></label>
   <label className="field"><span>대표자 이름</span><KeyboardInput value={nick} placeholder="사업자등록증의 대표자 이름" onChange={e=>{setNick(e.target.value);setBizRep(e.target.value);setBiz(null);setBizErr('');setAuthErr('');resetId()}}/></label>
   <label className="field"><span>개업일자 (8자리)</span><KeyboardInput inputMode="numeric" maxLength={8} placeholder="예: 20200315" value={bizOpen} onChange={e=>{setBizOpen(e.target.value.replace(/\D/g,''));setBiz(null);setBizErr('')}}/></label>
   {biz&&biz.no===bizNo
    ?<div className="notice">{biz.demo?'시연용 사업자로 진행해요 (국세청 확인 건너뜀)':'국세청 확인 완료 · 영업 중인 사업자예요'}</div>
    :<>{bizErr&&<p className="form-error" role="alert">{bizErr}</p>}
     <button className="subtle" disabled={bizChecking||bizNo.length!==10} onClick={()=>{setBizRep(nick);checkBiz()}}>{bizChecking?'국세청 정보 확인 중':'국세청에 사업자 확인하기'}</button>
     {bizFail&&<button className="subtle" onClick={()=>passBiz(true)}>시연용으로 계속하기 (국세청 확인 건너뜀)</button>}</>}
   {idOk&&idOk.name===nick.trim()
    ?<div className="notice">대표자 본인인증 완료 · {idOk.name} · {idOk.phone.replace(/(\d{3})(\d{3,4})(\d{4})/,'$1-$2-$3')}{idOk.demo?' (시연용)':''}</div>
    :<>
     <label className="field"><span>대표자 휴대폰 번호</span><KeyboardInput inputMode="numeric" placeholder="01012345678" value={idPhone} onChange={e=>{setIdPhone(e.target.value.replace(/\D/g,'').slice(0,11));setIdSent('');setIdErr('')}}/></label>
     {!idSent
      ?<button className="subtle" onClick={()=>{const r=sendIdentityCode(nick,idPhone);if(r.ok){setIdSent(r.demoCode);setIdCode('');setIdErr('')}else setIdErr(r.error)}}>본인인증 인증번호 받기</button>
      :<>
       <div className="notice">시연용 인증번호 {idSent} · 실서비스는 대표자 명의 휴대폰으로 문자가 가요.</div>
       <label className="field"><span>인증번호 6자리</span><KeyboardInput inputMode="numeric" maxLength={6} value={idCode} onChange={e=>{setIdCode(e.target.value.replace(/\D/g,''));setIdErr('')}}/></label>
       <button className="subtle" disabled={idCode.length!==6} onClick={()=>{const r=confirmIdentityCode(idPhone,idCode);if(r.ok){setIdOk({name:r.name,phone:r.phone,demo:r.demo});setIdErr('');setAuthErr('')}else setIdErr(r.error)}}>인증번호 확인</button>
      </>}
     {idErr&&<p className="form-error" role="alert">{idErr}</p>}
    </>}
  </>}
  {authMode==='signup'&&role!=='owner'&&<label className="field"><span>이름(닉네임)</span><KeyboardInput value={nick} placeholder="예: 지민" onChange={e=>{setNick(e.target.value);setAuthErr('')}}/></label>}
  <label className="field"><span>이메일</span><KeyboardInput type="email" autoComplete="email" value={email} placeholder="name@example.com" onChange={e=>{setEmail(e.target.value);setAuthErr('')}}/></label>
  <label className="field"><span>비밀번호 (8자 이상)</span><KeyboardInput type="password" autoComplete={authMode==='login'?'current-password':'new-password'} value={pw} onChange={e=>{setPw(e.target.value);setAuthErr('')}} onKeyDown={e=>{if(e.key==='Enter')submitAuth()}}/></label>
  {authMode==='signup'&&<label className="agree"><input type="checkbox" checked={agree} onChange={e=>{setAgree(e.target.checked);setAuthErr('')}}/><span>이용약관, 개인정보 처리, 위치정보 이용에 동의해요 (시범 운영용)</span></label>}
  {authErr&&<p className="form-error" role="alert">{authErr}</p>}
  {button(authBusy?'서버에 확인하는 중':authMode==='login'?'로그인':'가입하기',submitAuth,authBusy)}
  <button className="subtle" onClick={()=>{setAuthMode(authMode==='login'?'signup':'login');setAuthErr('')}}>{authMode==='login'?'처음이에요 · 가입하기':'이미 계정이 있어요 · 로그인'}</button>
 </section>
 :page==='home'?<section className="landing">
  <div className="ld-top">
  <button className="ld-area" onClick={()=>setModal('location')} aria-label={`지역 ${area.name}, 바꾸기`}><SewingPinIcon width={20} height={20}/>{area.name===ORIGIN.name?'성수동 전체':area.name}<ChevronDownIcon/></button>
  {feedPost&&(()=>{const s=byId(feedPost.storeId),b=postOpts(feedPost)[0];return <button className="ld-feed" key={feedPost.id} aria-live="polite" onClick={()=>{setPicked(feedPost.id);setPostOf(feedPost.id);setPostBenefit('');setModal('post')}}>
   <i aria-hidden="true"/><span><strong>{s.name}</strong>{b?` · ${b}`:' · 자리 있음'}</span></button>})()}
  </div>
  <div className="ld-banners" ref={bannerRef} onPointerDown={()=>{bannerPause.current=Date.now()+8000}} aria-label="서울 밤 행사 안내">{[0,1,2].flatMap(k=>BANNERS.map((b,i)=><a key={k+b.src} className="ld-banner" href={b.href} target="_blank" rel="noopener noreferrer" aria-hidden={k!==1||undefined} tabIndex={k!==1?-1:undefined}><img src={b.src} alt={k===1?b.alt:''}/><span>{i+1} / {BANNERS.length}</span><small className="ld-bsrc">이미지 출처: 서울특별시</small></a>))}</div>
  <nav className="ld-quick" aria-label="주요 메뉴">
   <button onClick={()=>{setMain('식당 · 카페');setSubs([]);setPage('near')}} aria-label={`빈자리찾기, 자리 있는 가게 ${homePosts.length}곳`}><img src="/home/find-seat.webp" alt="" width={256} height={256}/><strong>빈자리찾기</strong></button>
   <button onClick={()=>setPage('spots')} aria-label="명소 찾기, 붐빔 정도와 주변 혜택"><img src="/home/find-spot.webp" alt="" width={256} height={256}/><strong>명소 찾기</strong></button>
  </nav>
  <div className="ld-sec ld-sec-s"><h2>주변 많이 찾는 명소<button className="ld-info" onClick={()=>setModal('crowd')} aria-label="붐빔 정도 안내"><InfoCircledIcon/></button></h2><span className="ld-upd"><i aria-hidden="true"/>{congestionFresh?`${Math.max(0,Math.round((now-congestionTime)/60000))}분 전 업데이트`:'예시'}</span></div>
  {spotSlider}
  <NightChat/>
  <p className="ld-src">붐빔: 서울시 실시간 도시데이터 · 소식: 내 손안에 서울</p>
 </section>
 :page==='near'?<section className="home near-sheet" ref={nearRef}>
  {/* 위: 지도 + 조건 (어디서 · 몇 명 · 몇 분) */}
  <div className={'home-map'+(mapFailed?' failed':'')}>
   {mapFailed?<p className="map-failed">지도를 불러오지 못했어요. 아래 목록은 계속 이용할 수 있어요.</p>
    :<HomeMap area={area} mins={mins} pins={pins} picked={pickedPost} onPick={id=>{showCard(id);if(sheetAt==='peek')setSheetAt('mid')}} onFail={()=>setMapFailed(true)} cover={sheetCover}/>}
   <div className="home-top">
    <div className="home-conds">
     <button className="cond on" onClick={()=>setModal('location')} aria-label={`위치 ${area.name}, 바꾸기`}>{area.name}<ChevronDownIcon/></button>
     <button className="cond" onClick={()=>setModal('people')} aria-label={`인원 ${count}명, 바꾸기`}>{count}명<ChevronDownIcon/></button>
     <button className="cond" onClick={()=>{setTyped('');setModal('time')}} aria-label={`도보 ${mins}분 안, 바꾸기`}>{mins}분 안<ChevronDownIcon/></button>
    </div>
    <div className="map-cats" role="group" aria-label="가게 종류">
     {(['식당 · 카페','식당','카페','주점'] as Main[]).map(x=>{const on=main===x;return <button key={x} className={'map-cat'+(on?' on':'')} aria-pressed={on} onClick={()=>pickMain(x)}>{x==='식당 · 카페'?'식당·카페':x==='주점'?'술집':x}</button>})}
    </div>
   </div>
  </div>
  {/* 아래: 사장님들이 먼저 보낸 자리. 옆으로 넘기며 고른다 */}
  <div className={'home-panel sheet-'+sheetAt+(sheetDrag!==null?' dragging':'')} style={{height:sheetH||undefined,transform:`translateY(${sheetY}px)`}}>
   <div className="sheet-grab" ref={grabRef} onPointerDown={onSheetDown} onPointerMove={onSheetMove} onPointerUp={onSheetUp} onPointerCancel={onSheetUp}
    role="slider" aria-label="목록 칸 높이" aria-valuetext={sheetAt==='peek'?'접힘':sheetAt==='mid'?'중간':'펼침'} tabIndex={0}
    onKeyDown={e=>{if(e.key==='ArrowUp'){e.preventDefault();setSheetAt(a=>a==='peek'?'mid':'full')}if(e.key==='ArrowDown'){e.preventDefault();setSheetAt(a=>a==='full'?'mid':'peek')}}}>
   <i className="sheet-bar" aria-hidden="true"/>
   <div className="home-head">
    <div><h1>지금 자리 있는 골목 가게</h1>
     <p>{blockedUntil>now?`새로 고르기는 ${mmss(blockedUntil-now)} 뒤에 할 수 있어요`:`${homePosts.length}곳 · 추천순`}</p></div>
    {homePosts.length>1&&<div className="rail-nav"><button onClick={()=>stepCard(-1)} disabled={pickedIndex<=0} aria-label="이전 가게"><ChevronLeftIcon/></button><button onClick={()=>stepCard(1)} disabled={pickedIndex>=homePosts.length-1} aria-label="다음 가게"><ChevronRightIcon/></button></div>}
   </div>
   </div>
   <div className="sheet-body" ref={bodyRef}><div>
   {resumeBar}
   <div className="sub-row" role="group" aria-label="세부 종류">
    <button className={'sub-chip'+(!subs.length?' on':'')} aria-pressed={!subs.length} onClick={()=>setSubs([])}>전체 <small>{subBase.length}</small></button>
    {subList.map(x=>{const n=subCount(x);const g=homeGroup(x);const on=subs.length===g.length&&g.every(v=>subs.includes(v));return <button key={x} className={'sub-chip'+(on?' on':'')+(n?'':' none')} aria-pressed={on} disabled={!n&&!on} onClick={()=>setSubs(on?[]:g)}><CatIcon name={x} size={18}/>{x} <small>{n}</small></button>})}
   </div>
   {nearHotspot&&<button className="crowd-strip" onClick={()=>setModal('crowd')}>
    {congestionFresh?<>{crowdBars(hotspotLevel)}<span><strong>{HOTSPOT.name} 지금 {hotspotLabel}{useLive?` (${hhmm(congestionTime)} 기준)`:' (예시)'}</strong><small>{hotspotLevel<2?'지금은 거리도 많이 붐비지 않아요':calmCount?`아래 가게 중 ${calmCount}곳은 골목이 더 한산해요`:'아래는 근처 골목에 있는 가게예요'}</small></span></>
     :<span><strong>{HOTSPOT.name} 붐빔 정도를 확인하지 못했어요</strong><small>가게는 그대로 고를 수 있어요</small></span>}
    <em>안내</em></button>}
   {homePosts.length?<div className="seat-rail" ref={railRef} onScroll={onRailScroll}>
    {homePosts.map(p=>{const s=byId(p.storeId);const opts=postOpts(p);const on=p.id===pickedPost;const left=Math.max(1,Math.ceil((p.until-now)/60000));return <article className={'seat-card'+(on?' on':'')} key={p.id} data-id={p.id} onClick={()=>showCard(p.id)}>
     <div className="seat-top"><span className={'seat-icon'+(photoOf(s.id)?' photo':'')} aria-hidden="true">{photoOf(s.id)?<img src={photoOf(s.id)} alt=""/>:<CatIcon name={s.sub} size={34}/>}</span><div><h2>{s.name}</h2><p>도보 {walk(s)}분 · {p.seat}</p></div></div>
     <p className="seat-benefit">{opts[0]}{opts.length>1&&<small>외 {opts.length-1}개</small>}</p>
     <p className="seat-meta"><span className={left<=5?'soon':''}>{left}분 남음</span>{splitPlan(p.seat,count)?<span className="split-pill">{splitPlan(p.seat,count)!.map(n=>n+'명').join('+')} 나눠 앉기</span>:seatCap(p.seat,s.max,splitOk)===count&&<span>{count}명에 딱 맞음</span>}{stamps(s.id)>0&&<span>방문 {stamps(s.id)}회</span>}{calmOf(s)&&<span className="calm-pill">{calmOf(s)}</span>}</p>
     <button className="primary" aria-label={`${s.name} 자리 보기`} onClick={e=>{e.stopPropagation();setPicked(p.id);setPostOf(p.id);setPostBenefit('');setModal('post')}}>자리 보기</button>
    </article>})}
   </div>:<div className="seat-empty">{postsComing?<div className="waiting-line"><Anim name="dots" size={48} loop/>사장님들이 빈자리를 올리고 있어요</div>:<p>이 조건에 맞는 자리가 아직 없어요. 인원이나 시간을 바꾸거나 제안하기 탭에서 콜을 보내 사장님들께 물어보세요.</p>}</div>}
   </div></div>
  </div>
 </section>:
 <>{!isTabPage&&<header>{canBack?<button onClick={goBack} aria-label="뒤로"><ChevronLeftIcon/></button>:<button onClick={()=>isOwnerPage?setPage('merchant'):setPage('home')} aria-label="처음으로"><HomeIcon/></button>}<strong>요요{isOwnerPage&&<> <small>사장님</small></>}</strong><button onClick={()=>isOwnerPage?logout():setPage('my')}>{isOwnerPage?'로그아웃':'설정'}</button></header>}

 {/* ── 제안 기다리기 ── */}
 {page==='waiting'&&call&&<section className="content">
  <div className="eyebrow">콜 보내는 중 <span> / {closed?'제안 마감':`마감까지 ${mmss(effDeadline-now)}`}</span></div>
  {offers.length>0&&<div className="anim-head"><Anim key={offers.length} name="bell" size={44}/></div>}
  <h1>{offers.length?'이런 자리가 있어요':call.widened?`도보 ${call.mins}분으로 넓혀 다시 알리는 중`:'근처 사장님께 알리는 중'}</h1>
  <p>{call.count}명 · {call.from?`${call.from} 기준 `:''}도보 {call.mins}분 안 · {category} · 조건에 맞는 가게 {call.srv?(srvCall?.targets??0):targets.length}곳에 물어봤어요</p>
  {!!call.excluded?.length&&<div className="notice">{iga(call.excluded.map(id=>byId(id).name).join(', '))} 자리가 꽉 차서 취소했어요. 손님께 불이익은 없어요. 다른 제안을 바로 골라 주세요.</div>}
  <div className="notice">{closed?'제안이 마감됐어요. 도착한 제안 중에서 골라 주세요.':'사장님들의 답을 기다리고 있어요. 마음에 드는 곳을 누르면 자리를 잡아 둬요.'}<br/>{nearHotspot&&congestionFresh&&<>{HOTSPOT.name}는 지금 {hotspotLabel}{useLive?` (${hhmm(congestionTime)} 서울시 관측)`:' (예시)'}{hotspotBusy&&' · 한산한 골목 가게를 조금 더 앞에 보여 드려요'}.</>}{needsAdult(call.main)&&<><br/>주점은 입장할 때 신분증 확인이 있을 수 있어요. 함께 가는 일행 모두 성인이어야 해요.</>}</div>
  {offers.map((o,i)=>{const s=byId(o.storeId);return <div className={'offer-item'+(i===0?' first':'')} key={o.id}>
   <button className="offer" onClick={()=>choose(o)}><div><span className="offer-tag">{s.sub} · 도보 {walk(s)}분 · {o.seat}</span><h2>{s.name}</h2><p>{s.tag}</p><strong>{o.benefit}</strong>{calmOf(s)&&<span className="calm-row"><span className="calm-pill">{calmOf(s)}</span></span>}<span className="badges">{o.auto?'바로 갈 수 있어요':'사장님이 직접 보낸 제안'}{stamps(s.id)>0&&` · 방문 ${stamps(s.id)}회`}</span></div><ArrowRightIcon/></button>
   {s.menu.length>0&&<button className="menu-link" onClick={()=>{setMenuOf(s.id);setModal('menu')}}>메뉴 보기</button>}
  </div>})}
  {!closed&&<div className="radar" aria-hidden="true"><span/><span/><span/><svg className="radar-ring" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><circle className="left" cx="32" cy="32" r="28" style={{strokeDashoffset:175.9*(1-Math.max(0,Math.min(1,(effDeadline-now)/(OFFER_SEC*1000))))}}/></svg><b/><em>{Math.max(0,Math.ceil((effDeadline-now)/1000))}</em></div>}
  {!offers.length&&!closed&&<p className="waiting-line"><Anim name="dots" size={48} loop/>사장님의 제안을 기다리고 있어요</p>}
  <button className="subtle" onClick={cancelWaiting}>요청 취소하고 돌아가기</button>
 </section>}

 {/* ── 넓혀도 0건: 지금 요청을 받는 매장 ── */}
 {page==='fallback'&&call&&<section className="content">
  <div className="eyebrow">제안 없음 <span> / 대신 가볼 곳</span></div>
  <h1>지금은 제안한 매장이 없어요</h1>
  <p>도보 {call.mins}분으로 넓혀도 조건에 맞는 응답이 없었어요. 가까운 매장을 보여 드려요.</p>
  <div className="notice">자리가 있는지는 확인되지 않았어요. 이번 콜은 오늘 횟수에서 빼지 않아요.</div>
  {!stores.some(s=>kindOk(call.main,s.kind)&&walk(s)<=MAX_MINS)&&<p className="waiting-line">근처에 요청을 받고 있는 매장이 아직 없어요.</p>}
  {stores.filter(s=>kindOk(call.main,s.kind)&&walk(s)<=MAX_MINS).sort((a,b)=>walk(a)-walk(b)).map(s=><div className="offer-item" key={s.id}><div className="offer"><div><span className="offer-tag">{s.sub} · 도보 {walk(s)}분 · 최대 {s.max}명</span><h2>{s.name}</h2><p>{s.tag}</p></div></div><button className="menu-link" onClick={()=>openRoute('kakao',s)}>길 안내</button></div>)}
  {button('처음으로',()=>{setCall(null);home()})}
 </section>}

 {/* ── 이동 (좌석 홀드) ── */}
 {page==='travel'&&m&&ms&&<section className="content">
  <div className="eyebrow">자리를 맡아 뒀어요 <span> / {hhmm(m.arriveBy)}까지</span></div>
  <h1>{ms.name}에서 만나요</h1><p>{ms.sub} · {m.offer.seat} · 도보 {walk(ms)}분</p>
  <div className="route-box"><button className="primary" onClick={()=>openRoute('kakao',ms)}>{ms.name}까지 길찾기 · 카카오맵<ArrowRightIcon/></button><button className="subtle" onClick={()=>openRoute('naver',ms)}>네이버지도로 길찾기</button></div>
  <div className={'timer'+(m.arriveBy-now<=60000?' urgent':'')}><span>{m.arriveBy-now<=60000?'1분도 안 남았어요':'도착까지 남은 시간'}</span><strong>{mmss(m.arriveBy-now)}</strong><small>도보 {walk(ms)}분 + 여유 {GRACE_MIN}분 (최대 {MAX_TIMER_MIN}분)</small></div>
  <div className="benefit">받기로 한 혜택 <strong>{m.offer.benefit}</strong></div>{menuLine(ms)}
  <p className="disclaimer">시간 안에 도착해 가게 QR을 찍으면 혜택을 받아요. 시간이 지나면 자리가 취소되고 {BLOCK_MIN}분 동안 다른 자리를 고를 수 없어요.</p>
  {button('도착했어요 · 인증하기',()=>setPage('verify'))}
  <button className="subtle" onClick={()=>setModal('cancel')}>{now-m.selectedAt<FREE_CANCEL_SEC*1000&&freeDay!==today()?`취소 (1분 안 무료 · ${mmss(FREE_CANCEL_SEC*1000-(now-m.selectedAt))})`:`취소 (${BLOCK_MIN}분 동안 다시 고를 수 없어요)`}</button>
 </section>}

 {/* ── 도착 인증 ── */}
 {page==='verify'&&m&&ms&&<section className="content">
  <div className="eyebrow">도착 인증 <span> / 남은 시간 {mmss(m.arriveBy-now)}</span></div>
  <h1>{ms.name} 도착 인증</h1><p>{m.srv?'가게 카운터나 입구에 붙은 요요 QR을 찍으면 끝이에요. 사장님을 부르지 않아도 돼요.':'가게 카운터나 입구의 요요 QR을 찍으면 끝이에요.'}</p>
  <ul className="checks" aria-live="polite">
   <li className="check-row"><div><strong>① 내가 고른 자리</strong><p>이 자리를 고른 손님인지 확인했어요</p></div><b className="ok">확인됨</b></li>
   <li className="check-row"><div><strong>② 가게 근처에 있는지</strong><p>{loc.state==='idle'?(m.srv?'코드를 보낼 때 위치를 함께 확인해요':'QR을 찍으면 위치를 확인해요'):loc.state==='checking'?'위치를 확인하는 중':loc.state==='ok'?`매장에서 ${loc.dist}m`:loc.state==='far'?`매장에서 ${loc.dist?.toLocaleString('ko-KR')}m 떨어져 있어요`:'위치를 가져오지 못했어요'}</p></div><b className={loc.state==='ok'?'ok':'wait'}>{loc.state==='ok'?'확인됨':loc.state==='far'||loc.state==='fail'?'코드로 대신':'대기'}</b></li>
   {m.srv?<li className="check-row"><div><strong>③ 가게 QR</strong><p>{ms.name}에 붙은 요요 QR (안 되면 4자리 코드)</p></div><b className={qrOk?'ok':'wait'}>{qrOk?'확인됨':'대기'}</b></li>:<li className="check-row"><div><strong>③ 가게 QR</strong><p>{ms.name}에 붙은 QR</p></div><b className={qrOk?'ok':'wait'}>{qrOk?'확인됨':'대기'}</b></li>}
  </ul>
  {verifyErr&&<p className="form-error with-anim" role="alert"><Anim key={verifyErr} name="error" size={28}/>{verifyErr}</p>}
  {verifyErr&&<button className="subtle" onClick={reissue}>인증이 계속 안 돼요 · 처음부터 다시 하기</button>}
  {m.srv?<>
   {button('가게 QR 찍기',()=>{setScanErr('');setModal('scan')})}
   <div className="or-line"><span>QR이 안 찍히면 사장님께 코드 받기</span></div>
   <label className="field"><span>사장님께 받은 4자리 확인 코드 (이 팀에만 발급돼요)</span><KeyboardInput className="code-input wide" inputMode="numeric" maxLength={4} placeholder="0000" value={code} onChange={e=>{setCode(e.target.value.replace(/\D/g,''));setVerifyErr('')}} onKeyDown={e=>{if(e.key==='Enter')verifyByCode()}}/></label>
   <button className="as-btn wide-btn" onClick={()=>{keyboard.hide();verifyByCode()}}>코드로 인증하기</button>
  </>:!qrOk&&!codeMode?<>
   {button('가게 QR 찍기',()=>{setScanErr('');setModal('scan')})}
   <button className="subtle" onClick={()=>{setCodeMode(true);setVerifyErr('')}}>QR이 안 찍혀요 · 사장님께 코드 받기</button>
   <button className="subtle" onClick={()=>onScanText(tagUrl(ms.tagId))}>시연용 · QR 찍은 것으로 하기</button>
  </>:(codeMode||loc.state==='far'||loc.state==='fail')?<>
   <label className="field"><span>{codeMode&&!qrOk?'사장님께 받은 4자리 확인 코드 (이 팀에만 발급돼요)':'위치 대신 사장님께 받은 4자리 확인 코드'}</span><KeyboardInput className="code-input wide" inputMode="numeric" maxLength={4} placeholder="0000" value={code} onChange={e=>{setCode(e.target.value.replace(/\D/g,''));setVerifyErr('')}} onKeyDown={e=>{if(e.key==='Enter')verifyByCode()}}/></label>
   {!m.srv&&<p className="disclaimer">시연용: 이 매장의 확인 코드는 {m.code}{ms.id===MY_STORE&&' (사장님 화면에도 보여요)'}</p>}
   {button('코드로 인증하기',()=>{keyboard.hide();verifyByCode()})}
   {!m.srv&&<button className="subtle" onClick={checkLocation}>위치 다시 확인</button>}
  </>:null}
  <button className="subtle" onClick={()=>setPage('travel')}>뒤로</button>
 </section>}

 {/* ── 완료 ── */}
 {page==='done'&&lastVisit&&<section className="content success">
  <div className="anim-head"><Anim name="check" size={72}/></div><h1>도착 완료!</h1><p>{lastVisit.name} · {hhmm(lastVisit.at)}</p>
  <div className="benefit">혜택이 확정됐어요 <strong>{lastVisit.benefit}</strong></div>
  <div className="notice">{lastVisit.seated==='wait'?`이 화면을 사장님께 보여 주세요. 사장님이 확인하면 끝이에요. (${SEAT_AUTO_MIN}분 동안 답이 없으면 자동으로 확인돼요)`:lastVisit.seated==='owner'?'사장님이 확인했어요. 맛있게 즐기세요!':lastVisit.seated==='disputed'?'사장님이 방문 내용이 다르다고 알려 왔어요. 확인한 뒤 바로잡을게요.':'사장님 답이 없어 자동으로 확인됐어요.'}</div>
  {!lastVisit.got&&<><h3 className="field-title">혜택 받으셨나요?</h3><div className="chips"><button className="toggle on" onClick={()=>setVisits(vs=>vs.map(x=>x.id===lastVisit.id?{...x,got:'yes'}:x))}>받았어요</button><button className="toggle" onClick={()=>setVisits(vs=>vs.map(x=>x.id===lastVisit.id?{...x,got:'no'}:x))}>아직이에요</button></div></>}
  {lastVisit.got&&<div className="notice">{lastVisit.got==='yes'?'알려 주셔서 고마워요. 다음 손님에게 도움이 돼요.':'아직 못 받으셨군요. 이 화면을 사장님께 보여 주세요.'}</div>}
  {button('처음으로',()=>{setMatch(null);home()})}
 </section>}

 {/* ── 내역 ── */}
 {page==='spots'&&<section className="content spots-page">
  <h1>명소찾기</h1>
  <p>주변 명소의 붐빔 정도와, 지금 바로 쓸 수 있는 골목 가게 혜택이에요.</p>
  <div className="ld-sec ld-sec-s"><h2>이 주변 많이 찾는 장소</h2><span className="ld-upd"><i aria-hidden="true"/>{congestionFresh?`${Math.max(0,Math.round((now-congestionTime)/60000))}분 전 업데이트`:'예시'}</span></div>
  <div className="ld-sort" role="group" aria-label="명소 정렬">{(['많이 찾는','빈자리 많은','가까운'] as const).map(x=><button key={x} className={spotSort===x?'on':''} aria-pressed={spotSort===x} onClick={()=>setSpotSort(x)}># {x}</button>)}</div>
  {spotList(5)}
  <div className="ld-sec ld-sec-s"><h2>주변 지금 바로 쓸 수 있는 혜택</h2></div>
  <div className="ld-sort" role="group" aria-label="혜택 업종">{(['식당','카페','주점'] as const).map(x=><button key={x} className={benefitKind===x?'on':''} aria-pressed={benefitKind===x} onClick={()=>setBenefitKind(x)}>{x}</button>)}</div>
  {(()=>{const list=homePosts.filter(p=>byId(p.storeId).kind===benefitKind);return list.length?<div className="sp-benefits">{list.map(p=>{const s=byId(p.storeId);const left=Math.max(1,Math.ceil((p.until-now)/60000));return <button key={p.id} className="sp-bcard" onClick={()=>{setPicked(p.id);setPostOf(p.id);setPostBenefit('');setModal('post')}}>
    <span className={'sp-bimg'+(photoOf(s.id)?' photo':'')} aria-hidden="true">{photoOf(s.id)?<img src={photoOf(s.id)} alt=""/>:<CatIcon name={s.sub} size={44}/>}</span>
    <strong>{postOpts(p)[0]}</strong><small>{s.name} · 도보 {walk(s)}분 · {left}분 남음</small></button>})}</div>
   :<p className="sp-empty">지금 이 업종에서 자리를 올린 가게가 없어요.</p>})()}
 </section>}

 {page==='history'&&(()=>{
  // 즐겨찾기: 홈 · 내 주변에서 별을 눌러 저장한 명소 + 지난 방문
  const favs=SPOTS.filter(sp=>spotSaves.includes(sp.name));
  const recent=[...visits].sort((a,b)=>b.at-a.at);
  const shownRecent=allVisits?recent:recent.slice(0,LIST_PREVIEW);
  return <section className="content">
  <h1>즐겨찾기</h1><p>별을 눌러 저장한 명소예요. 누르면 근처 빈자리를 보여 줘요.</p>
  {resumeBar}
  {!favs.length&&<div className="stamp-card"><strong>아직 저장한 곳이 없어요</strong><p>홈의 명소 옆 별을 누르면 여기에 모여요.</p>{button('명소 보러 가기',home)}</div>}
  {favs.length>0&&<><h2 className="section-title">저장한 명소 <small>{favs.length}곳</small></h2>
   <ol className="sl-list fav-list">{favs.map(sp=>{const d=distanceM(area,sp);const n=homePosts.filter(p=>distanceM(byId(p.storeId),sp)<=sp.r).length;return <li key={sp.name} className="sl-card">
    <button className="sl-main" onClick={()=>{setMain('식당 · 카페');setSubs([]);setPage('near')}} aria-label={`${sp.name} 근처 빈자리 ${n}곳 보기`}>
     <span className="ld-ph3" aria-hidden="true">{SPOT_PHOTO[sp.name]&&<img src={SPOT_PHOTO[sp.name]} alt="" loading="lazy" decoding="async"/>}</span>
     <span className="sl-t"><span className="ld-h3n"><strong>{sp.name}</strong></span>
      <small>{sp.kind} · {d<1000?`${Math.round(d/10)*10}m`:`${(d/1000).toFixed(1)}km`} · {n?`근처 빈자리 ${n}곳`:'근처 빈자리 없음'}</small></span>
    </button>
    <button className="ld-star on" aria-pressed={true} aria-label={`${sp.name} 즐겨찾기 해제`} onClick={()=>toggleSpot(sp.name)}><StarFilledIcon width={20} height={20}/></button></li>})}</ol></>}
  {visits.length>0&&<><h2 className="section-title">지난 방문 <small>{visits.length}번</small></h2>
   {shownRecent.map(v=><div className="select-row" key={v.id}>{v.name} · {v.count}명<span>{new Date(v.at).toLocaleDateString('ko-KR')} · {v.benefit}</span></div>)}
   {recent.length>LIST_PREVIEW&&<button className="subtle" onClick={()=>setAllVisits(v=>!v)}>{allVisits?'접기':`${recent.length-LIST_PREVIEW}건 더 보기`}</button>}</>}
 </section>})()}

 {/* ── 제안하기: 원래 내 주변 아래에 있던 '콜 보내기'를 이 탭으로 옮겼다. 보내면 같은 기다리기 화면으로 간다 ── */}
 {page==='propose'&&<section className="content tab-inbox">
  <h1>제안하기</h1><p>조건을 보내면 근처 사장님들이 {OFFER_SEC}초 안에 자리와 혜택을 제안해요.</p>
  {call&&!call.demo&&<button className="notice resume" onClick={()=>setPage(closed&&!offers.length?'fallback':'waiting')}><span>콜 보내는 중 · 제안 {offers.length}건{!closed&&` · ${mmss(Math.max(0,effDeadline-now))} 남음`}</span><span>이어서 보기 ›</span></button>}
  <div className="prop-rows">
   <button className="merchant-status my-link" onClick={()=>setModal('location')}><div><strong>어디서</strong><p>{area.name}</p></div><ChevronRightIcon width={20} height={20} aria-hidden="true"/></button>
   <button className="merchant-status my-link" onClick={()=>setModal('people')}><div><strong>몇 명</strong><p>{count}명</p></div><ChevronRightIcon width={20} height={20} aria-hidden="true"/></button>
   <button className="merchant-status my-link" onClick={()=>{setTyped('');setModal('time')}}><div><strong>얼마나 걸어서</strong><p>도보 {mins}분 안 · {area.name} 기준</p></div><ChevronRightIcon width={20} height={20} aria-hidden="true"/></button>
   <div className="merchant-status"><div><strong>무엇을</strong><div className="map-cats prop-cats" role="group" aria-label="가게 종류">{(['식당 · 카페','식당','카페','주점'] as Main[]).map(x=>{const on=main===x;return <button key={x} className={'map-cat'+(on?' on':'')} aria-pressed={on} onClick={()=>pickMain(x)}>{x==='식당 · 카페'?'식당·카페':x==='주점'?'술집':x}</button>})}</div>{subs.length>0&&<p>{subs.join(' · ')}</p>}</div></div>
  </div>
  {button(call&&!call.demo&&!closed?'콜 보내는 중이에요':'콜 보내기',send,!!(call&&!call.demo&&!closed))}
  <p className="prop-foot">오늘 {MAX_DAILY_CALLS}번 중 {todayCallsUsed}번 보냈어요 · 답이 없던 콜은 세지 않아요</p>
 </section>}

 {/* ── 마이 ── */}
 {page==='my'&&<section className="content">
  <h1>설정</h1>
  <section className="as-card lang-card" aria-label="언어 · Language"><div className="as-head"><div><h2>언어 · Language</h2><p data-no-i18n>한국어 · English · 中文 · 日本語</p></div><LangPicker/></div></section>
  {resumeBar}
  <section className="as-card" aria-labelledby="as-acc">
   <div className="as-head"><div><h2 id="as-acc">{user?(/님$/.test(user.nick)?user.nick:`${user.nick}님`):'손님'}</h2><p>{user?`${user.email?user.email+' · ':''}${user.role==='owner'?'사장님 계정이에요. 지금은 손님 화면을 보고 있어요.':'회원으로 쓰는 중이에요.'}`:'가입 없이 쓰는 중이에요. 기록은 이 휴대폰에만 남아요.'}</p></div>
    {user?<button className="as-btn" onClick={logout}>로그아웃</button>:<button className="as-btn" onClick={()=>goLogin('login')}>로그인</button>}</div>
   <ul className="as-list">
    <li className="as-row"><span className="as-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg></span>
     <div className="as-main"><div className="as-title">{DEVICE_LABEL}<span className="as-tag">지금 쓰는 기기</span></div><div className="as-meta"><span className="as-dot ok"/>지금 사용 중<span className="as-sep">·</span>{user?'로그인됨':'가입 없이 사용'}</div></div></li>
    {user?.role==='owner'&&<li className="as-row"><span className="as-ic" aria-hidden="true"><HomeIcon/></span>
     <div className="as-main"><div className="as-title">사장님 화면</div><div className="as-meta">내 매장으로 들어온 요청을 봐요</div></div><button className="as-btn" onClick={()=>{location.href='/owner.html#live'}}>열기</button></li>}
   </ul>
  </section>
  <section className="as-card" aria-labelledby="as-use">
   <div className="as-head"><div><h2 id="as-use">이용 현황</h2><p>인증과 오늘 쓴 콜, 저장한 명소를 확인해요.</p></div></div>
   <ul className="as-list">
    <li className="as-row"><span className="as-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6z"/><path d="M9 12l2.2 2.2L15.5 10"/></svg></span>
     <div className="as-main"><div className="as-title">성인 인증</div><div className="as-meta">{adult?<><span className="as-dot ok"/>인증 완료<span className="as-sep">·</span>{new Date(adult).toLocaleDateString('ko-KR')}</>:<><span className="as-dot warn"/>인증 필요 · 술집 보기용</>}</div></div>
     {!adult&&<button className="as-btn" onClick={()=>{setAfterAdult(null);setBirth('');setBirthErr('');setModal('adult')}}>인증하기</button>}</li>
    <li className="as-row"><span className="as-ic" aria-hidden="true"><PaperPlaneIcon/></span>
     <div className="as-main"><div className="as-title">오늘 보낸 콜 <b className="as-num">{todayCallsUsed}/{MAX_DAILY_CALLS}</b></div><div className="as-meta"><span className={'as-dot '+(todayCallsUsed>=MAX_DAILY_CALLS?'bad':'ok')}/>{todayCallsUsed>=MAX_DAILY_CALLS?'오늘은 다 썼어요':`${MAX_DAILY_CALLS-todayCallsUsed}번 더 보낼 수 있어요`}<span className="as-sep">·</span>답 없던 콜은 안 세요</div></div></li>
    {blockedUntil>now&&<li className="as-row"><span className="as-ic" aria-hidden="true"><MoonIcon/></span>
     <div className="as-main"><div className="as-title">잠시 쉬는 중<span className="as-tag warn">제한</span></div><div className="as-meta"><span className="as-dot bad"/>{mmss(blockedUntil-now)} 뒤에 다시 고를 수 있어요</div></div></li>}
    <li className="as-row as-link" onClick={()=>setPage('history')}><span className="as-ic" aria-hidden="true"><StarIcon/></span>
     <div className="as-main"><div className="as-title">즐겨찾기 · 지난 방문</div><div className="as-meta">{spotSaves.length?`저장한 명소 ${spotSaves.length}곳`:'별을 눌러 저장한 명소'}{visits.length?` · 방문 ${visits.length}번`:''}</div></div>
     <button className="as-chev" aria-label="즐겨찾기 · 지난 방문 열기" onClick={e=>{e.stopPropagation();setPage('history')}}><ChevronRightIcon width={18} height={18}/></button></li>
   </ul>
  </section>
  {user?.role!=='owner'&&<button className="merchant-link" onClick={()=>{location.href='/owner.html#live'}}>사장님이신가요? 사장님 앱 열기 <ArrowRightIcon/></button>}
  
  <button className="subtle" onClick={()=>setModal('sources')}>데이터 출처</button>
  <details className="demo-tools"><summary>발표용 설정</summary>
  <div className="merchant-status"><div><strong>거리 붐빔 값</strong><p>{useLive?`${HOTSPOT.name} ${hotspotLabel} · ${hhmm(congestionTime)} 서울시 기준`:`시연 값 · ${HOTSPOT.name} 붐빔`}{congestionFresh?'':` · ${CONGESTION_TTL_MIN}분 초과로 비교 표시 멈춤`}</p></div>{cityLive&&<button className="toggle" onClick={()=>setDemoBusy(v=>!v)}>{demoBusy?'실제 값 보기':'붐빔 시연'}</button>}</div>
  {!useLive&&<div className="merchant-status"><div><strong>기준 시각</strong><p>{congestionFresh?`${hhmm(congestionTime)} 기준`:`${CONGESTION_TTL_MIN}분 초과`}</p></div><button className="toggle" onClick={()=>setCongestionAt(congestionFresh?Date.now()-(CONGESTION_TTL_MIN+1)*60000:Date.now()-2*60000)}>{congestionFresh?'오래된 값 시연':'최신으로'}</button></div>}
  <div className="merchant-status"><div><strong>콜 횟수 · 이용 제한</strong><p>오늘 {todayCallsUsed}번 · {blockedUntil>now?`제한 ${mmss(blockedUntil-now)} 남음`:'제한 없음'}</p></div><button className="toggle" onClick={()=>{setDailyCalls({day:today(),used:0});setBlockedUntil(0)}}>초기화</button></div>
  <div className="merchant-status"><div><strong>내 기록 초기화</strong><p>방문 내역을 지워요.</p></div><button className="toggle" onClick={()=>setVisits([])}>초기화</button></div>
  </details>
  <p className="disclaimer">요요 미리보기 · 실제 결제나 예약 보증은 없습니다</p>
 </section>}

 {/* ── 사장님 홈 ── */}
 {page==='merchant'&&<section className="content" onPointerDown={touchOwner}>
  <div className="eyebrow">사장님 모드 <span> / 오늘 {ownerLive?liveDoneToday:todayVisits.length}팀 도착</span></div>
  <h1>{mine.name}</h1><p>{mine.kind} · {mine.sub} · 최대 {mine.max}명{biz&&` · 사업자 확인 완료 (${bizFormat(biz.no)})`}</p>
  <div className="store-photo">
   <span className={'sp-ava'+(storePhotos[MY_STORE]?' on':'')}>{storePhotos[MY_STORE]?<img src={storePhotos[MY_STORE]} alt={`${mine.name} 프로필 사진`}/>:<CatIcon name={mine.sub} size={34}/>}</span>
   <div><strong>가게 프로필 사진</strong><p>{storePhotos[MY_STORE]?'손님 지도 핀과 가게 카드에 이 사진이 보여요':'등록하면 손님 지도 핀에 음식 아이콘 대신 보여요'}</p>{photoErr&&<p className="sp-err" role="alert">{photoErr}</p>}</div>
   <label className="sp-btn">{storePhotos[MY_STORE]?'바꾸기':'사진 등록'}<input type="file" accept="image/*" onChange={pickPhoto}/></label>
   {storePhotos[MY_STORE]&&<button className="sp-del" onClick={dropPhoto}>지우기</button>}
  </div>
  <div className="owner-links"><button className="subtle left" onClick={()=>startSetup()}>매장 정보 · 가게 QR</button><button className="subtle left" onClick={()=>setPage('insights')}>상권 리포트</button><button className="subtle left" onClick={()=>match?setPage('travel'):call&&!call.demo?setPage('waiting'):home()}>손님 모드</button></div>
  {alertDue&&<div className="request alert-card" role="alert"><div className="offer-tag">혼잡 알림 · {hhmm(congestionTime)} 서울시 실시간 도시데이터</div><h2>지금 {HOTSPOT.name}가 붐벼요</h2><p>지금 빈 테이블을 등록하면 {PRIORITY_MIN}분간 {HOTSPOT.name} 주변 손님에게 내 매장 제안이 먼저 보여요. 노출 순서는 돈으로 살 수 없어요.</p>{button('지금 받을 수 있음으로 등록',registerOnAlert)}</div>}
  {priorityUntil>now&&<div className="notice">혼잡 알림으로 등록했어요. {HOTSPOT.name} 주변 콜에 내 매장 제안이 먼저 보여요 · 우선 노출 {mmss(priorityUntil-now)} 남음{!hotspotBusy&&' (지금은 붐빔이 풀려 일반 순서)'}</div>}
  <div className="merchant-status"><div><strong>{tablesOn?'지금 받을 수 있음':'지금 받을 수 없음'}</strong><p>{tablesOn?`빈 테이블이 있을 때 켜 두세요. ${OWNER_IDLE_MIN}분 동안 아무 응답이 없으면 자동으로 꺼져요.`:ownerIdleOff?`${OWNER_IDLE_MIN}분 동안 응답이 없어 자동으로 껐어요. 자리가 있으면 다시 켜 주세요.`:'요청이 오지 않아요.'}</p></div><button className={'toggle '+(tablesOn?'on':'')} onClick={()=>{touchOwner();setTablesOn(!tablesOn)}} aria-label="받을 수 있음 전환">{tablesOn?'켜짐':'꺼짐'}</button></div>
  <div className="merchant-status"><div><strong>자동 제안</strong><p>요청이 오면 기본 자리·혜택으로 바로 제안해요. 원하는 곳이 없는 손님이 콜을 보내면 기준 혜택으로 바로 답해요.</p></div><button className={'toggle '+(ownerAuto?'on':'')} onClick={()=>setOwnerAuto(!ownerAuto)} aria-label="자동 제안 전환">{ownerAuto?'켜짐':'꺼짐'}</button></div>

  <h2 className="section-title">매칭요청</h2>
  {postMatch?<div className="request"><div className="offer-tag">매칭요청 수락 · 매칭중</div><h2>{postMatch.count}명이 수락했어요!</h2>
   <div className="owner-state"><strong>좌석 홀드 · {postMatch.count}인 1팀, {Math.max(0,Math.ceil((postMatch.arriveBy-now)/60000))}분 후 도착</strong><p>{postMatch.offer.seat} 비워 두기 · {hhmm(postMatch.arriveBy)}까지 · 고른 혜택 {postMatch.offer.benefit}</p><p>손님이 도착하면 이 확인 코드를 알려 주세요</p><b className="code-big">{postMatch.code}</b><button className="subtle" onClick={()=>setModal('ownerFull')}>자리가 찼어요 · 홀드 취소 (손님 패널티 없음)</button></div></div>
  :myPost?<div className="request"><div className="offer-tag">매칭요청 보내는 중 · {mmss(myPost.until-now)} 남음</div><h2>{myPost.seat} 매칭요청</h2><p>{myPost.benefits.join(' · ')}</p><p>“{myPost.note}”</p><div className="notice">근처 손님 화면에 보이고 있어요. 손님이 고르면 소리와 함께 여기에 떠요. 자리가 차면 자동으로 회수돼요.</div><button className="subtle" onClick={recallPost}>매칭요청 회수하기</button></div>
  :<div className="request">
   <h2>{storeReady?'설정이 완료됐어요! 테이블을 정해 주세요':'테이블을 정해 매칭요청을 보내요'}</h2>
   <div className="chips">{mine.seats.map(x=><button key={x} className={'toggle '+((postSeat||mine.seats[0])===x?'on':'')} aria-pressed={(postSeat||mine.seats[0])===x} onClick={()=>setPostSeat(x)}>{x}</button>)}</div>
   <p>보낼 혜택 · {okBenefits(mine).length?okBenefits(mine).join(' · '):'기준 안 혜택이 없어요. 매장 정보에서 혜택을 정해 주세요.'}</p>
   <label className="field"><span>한마디 (손님 카드 맨 위에 보여요)</span><KeyboardInput value={postNote} placeholder={mine.tag||'예: 2층 단체석 비워 뒀어요'} onChange={e=>setPostNote(e.target.value)}/></label>
   {button(`매칭요청 보내기 · ${POST_MIN}분 유효`,sendPost,!mine.seats.length||!okBenefits(mine).length)}
   <button className="subtle" onClick={sendDemoPosts}>가상 매장 5곳 한 번에 보내기 (시연)</button>
  </div>}

  <h2 className="section-title">콜 <small>원하는 매칭요청이 없는 손님</small></h2>
  {ownerLive?liveOwnerView():incoming?(()=>{
   const others=stores.filter(s=>s.id!==MY_STORE&&fits(s,incoming)).length;
   const myOffer=allOffers.find(o=>o.storeId===MY_STORE&&o.at<=now);
   const won_=match&&match.callId===incoming.id;
   return <div className="request">
    <div className="offer-tag">출발 {incoming.from??'성수역'} · {incoming.main}{incoming.subs.length?' · '+incoming.subs.join('·'):''}{incoming.demo&&' · 시연용'}</div>
    <h2>{incoming.count}명이 자리를 찾고 있어요</h2>
    <p>도보 {walk(mine)}분 거리 · 같은 요청을 받은 다른 매장 {others}곳</p>
    {incoming.excluded?.includes(MY_STORE)?<div className="owner-state"><strong>홀드를 취소했어요</strong><p>손님은 패널티 없이 다른 매장의 제안을 고르고 있어요.</p></div>
    :won_&&match?(match.storeId===MY_STORE?<div className="owner-state"><strong>좌석 홀드 · {match.count}인 1팀, {Math.max(0,Math.ceil((match.arriveBy-now)/60000))}분 후 도착</strong><p>{match.offer.seat} 비워 두기 · {hhmm(match.arriveBy)}까지 · {match.offer.benefit}</p><p>손님이 도착하면 이 확인 코드를 알려 주세요</p><b className="code-big">{match.code}</b><button className="subtle" onClick={()=>setModal('ownerFull')}>자리가 찼어요 · 홀드 취소 (손님 패널티 없음)</button></div>:<div className="owner-state"><strong>성사되지 않음</strong><p>손님이 다른 매장을 골랐어요.</p></div>)
    :myOffer?<div className="owner-state"><strong>응답 대기 · {myOffer.auto?'자동 제안':'직접 제안'}</strong><p>{myOffer.seat} · {myOffer.benefit}</p>{now<incoming.deadline&&!match&&<><p className="countdown">{mmss(incoming.deadline-now)} 안에 혜택 종류를 맞춰 다시 보낼 수 있어요 · 금액이 아니라 종류만 바꿔요</p>{mine.benefits.filter(x=>x!==myOffer.benefit).map(x=><button className={'select-row '+(oBenefit===x&&!oTyped?'selected':'')} key={x} onClick={()=>{setOBenefit(x);setOTyped('')}}>{x}<span>{oBenefit===x&&!oTyped?'선택됨':''}</span></button>)}<label className="field"><span>직접 입력</span><KeyboardInput value={oTyped} placeholder="예: 사이드 메뉴 서비스" onChange={e=>setOTyped(e.target.value)}/></label>{benefitIssue(ownerBenefit,mine)&&<p className="form-error" role="alert">{benefitIssue(ownerBenefit,mine)}</p>}{button('이 혜택으로 맞춰 보내기',()=>{keyboard.hide();raiseOffer(myOffer)},!ownerBenefit||!!benefitIssue(ownerBenefit,mine)||myOffer.benefit===ownerBenefit)}</>}</div>
    :now>=incoming.deadline?<div className="owner-state"><strong>마감</strong><p>제안 시간이 지났어요.</p></div>
    :<>
     <p className="countdown">{mmss(incoming.deadline-now)} 안에 제안해 주세요</p>
     <h3 className="field-title">내줄 자리</h3>
     {mine.seats.map(x=><button className={'select-row '+(oSeat===x?'selected':'')} key={x} onClick={()=>setOSeat(x)}>{x}<span>{oSeat===x?'선택됨':''}</span></button>)}
     <h3 className="field-title">제안할 혜택</h3>
     {mine.benefits.map(x=><button className={'select-row '+(oBenefit===x&&!oTyped?'selected':'')} key={x} onClick={()=>{setOBenefit(x);setOTyped('')}}>{x}<span>{oBenefit===x&&!oTyped?'선택됨':''}</span></button>)}
     <label className="field"><span>직접 입력</span><KeyboardInput value={oTyped} placeholder="예: 사이드 메뉴 서비스" onChange={e=>setOTyped(e.target.value)}/></label>
     {benefitIssue(ownerBenefit,mine)&&<p className="form-error" role="alert">{benefitIssue(ownerBenefit,mine)}</p>}
     {button('제안 보내기',()=>{keyboard.hide();sendOffer()},!oSeat||!ownerBenefit||!!benefitIssue(ownerBenefit,mine))}
    </>}
   </div>})()
  :<div className="notice">{tablesOn?'근처 손님의 요청을 기다리는 중이에요. 요청이 오면 소리와 함께 여기에 떠요. 이 화면을 켜 두세요.':'지금 받을 수 있음으로 켜면 요청이 와요.'}{tablesOn&&<><br/><button className="inline-link" onClick={demoCall}>시연용 요청 받기</button></>}</div>}

  {ownerLive?<>
   <h2 className="section-title">지난 요청 <small>{pastCalls.length}건</small></h2>
   {!pastCalls.length&&<p className="disclaimer">아직 끝난 요청이 없어요.</p>}
   {pastCalls.map(c=><div className="select-row" key={c.id}>{c.party}명 · {hhmm(c.createdAt)} 요청{c.offer&&` · ${c.offer.benefit}`}<span>{c.st==='done'?'착석 완료':c.st==='lost'?'성사되지 않음':'마감'}</span></div>)}
  </>:<>
  <h2 className="section-title">도착한 팀 <small>{myVisits.length}팀</small></h2>
  {!myVisits.length&&<p className="disclaimer">아직 도착한 팀이 없어요.</p>}
  {myVisits.map(v=><div className="select-row" key={v.id}>{v.count}명 · {hhmm(v.at)} 도착 · {v.benefit}{v.seated==='wait'?<button className="toggle on" onClick={()=>setVisits(vs=>vs.map(x=>x.id===v.id?{...x,seated:'owner'}:x))}>착석 확인 · 혜택 드림</button>:v.seated==='auto'?<button className="toggle" onClick={()=>setVisits(vs=>vs.map(x=>x.id===v.id?{...x,seated:'disputed'}:x))}>자동 확정 · 이의 신청</button>:<span>{v.seated==='owner'?(v.got==='yes'?'혜택 드림 · 손님 받았어요':'혜택 드림'):'이의 신청 접수 · 확인되면 정정'}</span>}</div>)}
  </>}
  <div className="notice">수수료 안내: 도착 인증과 착석 확인이 된 팀에만 1팀 1,000원(PRO 500원)이 붙어요. 실증 기간에는 0원이에요. 오늘 {ownerLive?liveDoneToday:todayVisits.filter(v=>v.seated==='owner'||v.seated==='auto').length}팀 · 0원 (이의 신청 건 제외)</div>
 </section>}

 {/* ── 사장님 상권 리포트 (P0: 서울시 상권분석서비스 + 매칭 지표) ── */}
 {page==='insights'&&<section className="content">
  <div className="eyebrow">사장님 리포트 <span> / 서울시 상권분석서비스</span></div>
  <h1>이번 주 골목 상권 리포트</h1>
  <p>{mine.name} · 성수동2가 뒷골목 기준 (동종 매장 14곳 묶음 평균)</p>
  <div className="notice">개별 매장이 드러나지 않도록 5곳 이상 묶은 평균만 보여 드려요. (기획서 P0 기준 · 예시 데이터)</div>
  <div className="merchant-status"><div><strong>제안 채택률</strong><p>내 매장 38% · 비슷한 골목 평균 31%</p></div><span className="badge-text">+7%p</span></div>
  <div className="merchant-status"><div><strong>30일 재방문율</strong><p>내 매장 26% · 비슷한 골목 평균 19%</p></div><span className="badge-text">+7%p</span></div>
  <div className="merchant-status"><div><strong>오늘 도착 확정</strong><p>실증 0원 · 이후 1팀 1,000원 (PRO 500원)</p></div><span className="badge-text">{todayVisits.length}팀</span></div>
  <h2 className="section-title">채택률이 높았던 제안 패턴</h2>
  <div className="select-row">금·토 21~23시 4인 이상 · 음식 서비스 1개<span>채택 1.6배</span></div>
  <div className="select-row">6인 이상 단체 · 전체 10% 할인<span>채택 1.4배</span></div>
  <h2 className="section-title">지금 우리 동네 · 서울시 실시간</h2>
  {areaInfo?<>
   {areaInfo.commerce&&<div className="select-row">{HOTSPOT.name} 결제 분위기<span>{areaInfo.commerce.label} · {hhmm(areaInfo.commerce.at)} 기준</span></div>}
   {areaInfo.commerce?.byKind.filter(b=>b.big==='음식·음료').map(b=><div className="select-row" key={b.mid}><span className="row-name">{b.mid} <small>가맹점 {b.stores}곳</small></span><span>{b.label}</span></div>)}
   {!!areaInfo.forecast.length&&<div className="select-row">앞으로 사람 예측<span>{areaInfo.forecast.slice(0,4).map(f=>`${new Date(f.at).getHours()}시 ${f.label}`).join(' · ')}</span></div>}
  </>:<p className="waiting-line">서울시 실시간 데이터를 불러오는 중이에요.</p>}
  <h2 className="section-title">사람이 많은 시간 · {MY_DONG.name}</h2>
  {insight?.people?(()=>{const ph=insight.people;const evening=ph.byHour.map((v,h)=>({v:v??0,h})).filter(x=>x.h>=17);const top=[...evening].sort((a,b)=>b.v-a.v).slice(0,3).sort((a,b)=>a.h-b.h);const max=Math.max(...ph.byHour.map(v=>v??0));const peak=ph.byHour.indexOf(max);return <>
   <div className="select-row">하루 중 가장 많은 시간<span>{peak}시 · 약 {(max/10000).toFixed(1)}만 명</span></div>
   <div className="select-row">저녁 이후 많은 시간<span>{top.map(x=>`${x.h}시`).join(' · ')}</span></div>
   <p className="disclaimer">서울시 생활인구 {dateDot(ph.from)}~{dateDot(ph.to)} 하루 평균이에요(서울시 공개가 몇 달 늦어요). 이 시간대에 ‘지금 받을 수 있음’을 켜 두면 요청을 더 받을 수 있어요.</p>
  </>})():<p className="waiting-line">{insightErr?'생활인구 자료를 불러오지 못했어요.':'생활인구 자료를 불러오는 중이에요.'}</p>}
  <h2 className="section-title">업종별 저녁·밤 매출 비중 · {MY_DONG.name}</h2>
  {insight?.sales?<>
   {insight.sales.kinds.map(k=><div className="select-row" key={k.name}>{k.name.replace(/-/g,'·')}<span>저녁 {k.evening}% · 밤 {k.night}%</span></div>)}
   <p className="disclaimer">저녁은 17~21시, 밤은 21~24시 매출이 그 업종 전체 매출에서 차지하는 비율이에요. 서울시 상권분석서비스 추정매출 {insight.sales.quarter} 기준이에요.</p>
  </>:<p className="waiting-line">{insightErr?'추정매출 자료를 불러오지 못했어요.':'추정매출 자료를 불러오는 중이에요.'}</p>}
  <p className="disclaimer">서울시 상권분석서비스(추정매출·점포)와 요요 도착 인증 데이터를 결합해 제공해요. PRO 구독(월 19,000원)이면 수수료가 1팀 500원이 되고 시간대별 콜·제안 수락률 리포트를 받아요.</p>
  <button className="subtle" onClick={()=>setModal('sources')}>데이터 출처 · 수집 기간</button>
  {button('사장님 홈으로',()=>setPage('merchant'))}
 </section>}

 {/* ── 사장님 가입 1단계: 사업자 확인 (필수) ── */}
 {page==='biz'&&<section className="content">
  <div className="eyebrow">매장 등록 <span> / 1단계 사업자 확인</span></div>
  <h1>사업자등록번호를 알려 주세요</h1>
  <p>영업 중인 사업자만 요청을 받을 수 있어요. 번호·대표자·개업일이 국세청 정보와 맞는지 확인해요.</p>
  <input ref={bizFile} type="file" accept="image/*" hidden onChange={e=>{onBizPhoto(e.target.files?.[0]);e.target.value=''}}/>
  <button className="subtle" disabled={bizScan.busy} onClick={()=>bizFile.current?.click()}>{bizScan.busy?`등록증 글자 읽는 중 ${Math.round(bizScan.pct*100)}%`:'사업자등록증 사진으로 채우기 (찍기·앨범)'}</button>
  {bizScan.msg&&<div className="notice">{bizScan.msg}</div>}
  <label className="field"><span>사업자등록번호 (10자리)</span><KeyboardInput inputMode="numeric" placeholder="000-00-00000" value={bizFormat(bizNo)} onChange={e=>{setBizNo(e.target.value.replace(/\D/g,'').slice(0,10));setBizErr('')}}/></label>
  <label className="field"><span>대표자 이름</span><KeyboardInput value={bizRep} placeholder="사업자등록증의 대표자 이름" onChange={e=>{setBizRep(e.target.value);setBizErr('')}}/></label>
  <label className="field"><span>개업일자 (8자리)</span><KeyboardInput inputMode="numeric" maxLength={8} placeholder="예: 20200315" value={bizOpen} onChange={e=>{setBizOpen(e.target.value.replace(/\D/g,''));setBizErr('')}} onKeyDown={e=>{if(e.key==='Enter')checkBiz()}}/></label>
  {bizErr&&<p className="form-error" role="alert">{bizErr}</p>}
  {button(bizChecking?'국세청 정보 확인 중':'사업자 확인하기',checkBiz,bizChecking||bizNo.length!==10)}
  {bizFail&&<button className="subtle" onClick={()=>passBiz(true)}>시연용으로 계속하기 (국세청 확인 건너뜀)</button>}
  <p className="disclaimer">사진은 글자를 읽는 데만 쓰고 저장하지 않아요. 확인에는 국세청 사업자등록정보 진위확인(공공데이터포털)을 써요.</p>
 </section>}

 {/* ── 사장님 가입 2단계: 가게 찾기 ── */}
 {page==='findStore'&&<section className="content">
  <div className="eyebrow">매장 등록 <span> / 2단계 가게 찾기</span></div>
  <h1>내 가게를 찾아 주세요</h1>
  <p>서울시 일반음식점 인허가 정보에서 영업 중인 가게만 가입할 수 있어요. 고르면 이름과 업종이 채워져요.</p>
  {biz&&<div className="notice">{biz.demo?'시연용 사업자':'국세청 확인 완료'} · {bizFormat(biz.no)} · {biz.rep}</div>}
  <label className="field"><span>가게 이름</span><KeyboardInput value={placeQ} placeholder="예: 골목식탁" onChange={e=>setPlaceQ(e.target.value)}/></label>
  {placeQ.trim().length<2&&<p className="waiting-line">가게 이름을 2글자 이상 입력하면 서울시 인허가 정보에서 찾아요.</p>}
  {placeQ.trim().length>=2&&permits.list===null&&!permits.err&&<p className="waiting-line">인허가 정보에서 찾는 중…</p>}
  {permits.list?.map(p=>p.open
   ?<button className="offer" key={p.name+p.addr} onClick={()=>{keyboard.hide();fromPermit(p)}}><div><span className="offer-tag">영업 중 · {p.kind||'일반음식점'}</span><h2>{p.name}</h2><p>{p.addr}</p></div><ArrowRightIcon/></button>
   :<div className="offer" key={p.name+p.addr} aria-disabled="true"><div><span className="offer-tag">{p.state||'폐업'} · 가입할 수 없어요</span><h2>{p.name}</h2><p>{p.addr}</p></div></div>)}
  {permits.list&&!permits.list.length&&!permits.err&&<p className="waiting-line">서울시 인허가 정보에 없는 이름이에요. 간판 이름과 신고된 이름이 다를 수 있어요.</p>}
  {permits.err&&<><p className="waiting-line">{permits.err} · 아래 시연용 예시 가게로 이어갈 수 있어요.</p>
  {placeHits.map(p=><button className="offer" key={p.name} onClick={()=>{keyboard.hide();fromPlace(p)}}><div><span className="offer-tag">시연용 예시 · {p.permit}</span><h2>{p.name}</h2><p>{p.addr}</p></div><ArrowRightIcon/></button>)}</>}
  <button className="subtle" onClick={()=>{keyboard.hide();startSetup({...mine,name:placeQ.trim()})}}>목록에 없어요 · 직접 입력</button>
  <p className="disclaimer">출처: 서울시 일반음식점 인허가 정보(서울 열린데이터광장)</p>
 </section>}

 {/* ── 매장 등록·수정 ── */}
 {page==='setup'&&form&&<section className="content">
  <div className="eyebrow">{storeReady?'매장 정보 수정':'매장 등록'}</div><h1>{storeReady?'매장 정보를 고쳐요':'매장을 등록해 주세요'}</h1><p>손님 화면의 제안 카드에 그대로 보여요.</p>
  <label className="field"><span>매장 이름</span><KeyboardInput value={form.name} placeholder="예: 골목식탁 성수" onChange={e=>setForm({...form,name:e.target.value})}/></label>
  <h3 className="field-title">업종</h3>
  <div className="chips">{(['식당','카페','주점'] as Kind[]).map(k=><button key={k} className={'toggle '+(form.kind===k?'on':'')} aria-pressed={form.kind===k} onClick={()=>setForm({...form,kind:k,sub:SUBS[k][0]})}>{k}</button>)}</div>
  <h3 className="field-title">세부 종류</h3>
  <div className="chips">{SUBS[form.kind].map(x=><button key={x} className={'toggle '+(form.sub===x?'on':'')} aria-pressed={form.sub===x} onClick={()=>setForm({...form,sub:x})}>{x}</button>)}</div>
  <h3 className="field-title">대표 메뉴 (손님에게 보여요 · 최대 3개)</h3>
  {[0,1,2].map(i=>{const it=form.menu[i]??{name:'',price:0};const set=(p:Partial<MenuItem>)=>{const menu=[...form.menu];while(menu.length<=i)menu.push({name:'',price:0});menu[i]={...it,...p};setForm({...form,menu})};
   return <div className="menu-row" key={i}><KeyboardInput aria-label={`메뉴 ${i+1} 이름`} placeholder="메뉴 이름" value={it.name} onChange={e=>set({name:e.target.value})}/><KeyboardInput aria-label={`메뉴 ${i+1} 가격`} inputMode="numeric" placeholder="가격(원)" value={it.price?String(it.price):''} onChange={e=>set({price:+e.target.value.replace(/\D/g,'')||0})}/></div>})}
  <div className="merchant-status"><strong>한 번에 받을 최대 인원</strong><div className="mini-stepper"><button onClick={()=>setForm({...form,max:Math.max(1,form.max-1)})} aria-label="최대 인원 줄이기">−</button><b>{form.max}명</b><button onClick={()=>setForm({...form,max:Math.min(30,form.max+1)})} aria-label="최대 인원 늘리기">+</button></div></div>
  <label className="field"><span>내줄 수 있는 자리 (쉼표로 구분)</span><KeyboardInput value={formSeats} placeholder="4인석, 6인석" onChange={e=>setFormSeats(e.target.value)}/></label>
  <div className="merchant-status"><strong>손님 1인 평균 결제액</strong><div className="mini-stepper"><button onClick={()=>setForm({...form,avg:Math.max(5000,(form.avg??25000)-5000)})} aria-label="평균 결제액 줄이기">−</button><b>{won(form.avg??25000)}</b><button onClick={()=>setForm({...form,avg:Math.min(200000,(form.avg??25000)+5000)})} aria-label="평균 결제액 늘리기">+</button></div></div>
  <div className="merchant-status"><div><strong>22시 이후에는</strong><p>{form.nightAvg?`1인 ${won(form.nightAvg)}쯤으로 줄어요`:'평균 결제액이 같아요'}</p></div><div className="mini-stepper"><button onClick={()=>setForm({...form,nightAvg:form.nightAvg?Math.max(5000,form.nightAvg-5000)||undefined:Math.max(5000,(form.avg??25000)-5000)})} aria-label="심야 결제액 줄이기">−</button><button onClick={()=>setForm({...form,nightAvg:form.nightAvg&&form.nightAvg+5000<(form.avg??25000)?form.nightAvg+5000:undefined})} aria-label="심야 결제액 늘리기">+</button></div></div>
  <p className="disclaimer">평균 결제액은 혜택 기준 범위 계산에만 써요. 손님에게는 보이지 않아요.</p>
  {(()=>{const n=refParty(form);const r=benefitRange(form,n,false);const rn=form.nightAvg?benefitRange(form,n,true):null;return <div className="notice">요요 기준 혜택 · {n}명일 때 {won(r.lo)} ~ {won(r.hi)}{rn&&` · 22시 이후 ${won(rn.lo)} ~ ${won(rn.hi)}`}<br/>모든 가게가 같은 기준(예상 결제액의 5~10%)으로 혜택을 드려요. 더 줘도 순서는 오르지 않아요.</div>})()}
  <label className="field"><span>혜택 (쉼표로 구분 · 안주·주류는 가격 함께 · 할인은 10%)</span><KeyboardInput value={formBenefits} placeholder="계란말이 서비스 12,000원, 맥주 피처 12,000원, 전체 10% 할인" onChange={e=>setFormBenefits(e.target.value)}/></label>
  <p className="disclaimer">안주는 범위 안 메뉴 1개, 주류는 성인 인증 손님에게만 1병(피처) 상당까지 보여요. 무제한·N잔 무료·현금성 혜택은 저장되지 않아요.</p>
  {formBad.map((x,i)=><p className="form-error" role="alert" key={i}>{x}</p>)}
  {button(storeReady?'저장':'등록하고 요청 받기',saveSetup,!form.name.trim()||formBad.length>0)}
  <button className="subtle" onClick={()=>{keyboard.hide();setPage('merchant')}}>취소</button>
  <h2 className="section-title">가게 QR 스티커</h2>
  <div className="qr-card">
   <QrImage text={tagUrl(mine.tagId)}/>
   <p>카운터나 입구에 한 장 붙여 두세요. 손님이 도착해서 찍으면 도착 인증이 돼요.</p>
   <p className="disclaimer">QR에는 가게 주소({tagUrl(mine.tagId)})만 들어 있어요. 손님의 일회용 토큰과 위치가 함께 맞아야 인증되니, 사진으로 찍어 가도 쓸 수 없어요.</p>
   {button('인쇄하기',()=>printQr(mine.name,tagUrl(mine.tagId)))}
  </div>
 </section>}
 </>}

 {/* ───────── 시트 ───────── */}
 {isLive&&srvDown&&<div className="srv-down" role="status"><i aria-hidden="true"/>서버 연결이 끊겼어요 · 다시 연결하는 중</div>}
 {newPost&&<button className="new-post" role="status" key={newPost.id} onClick={()=>{const id=newPost.id;setNewPost(null);setPicked(id);setPostOf(id);setPostBenefit('');setModal('post')}}><span className="np-dot" aria-hidden="true"/><span className="np-text">{newPost.text}</span><b>보기 ›</b></button>}
 {isTabPage&&<nav className="tabs" aria-label="주요 화면">
  {([['home','홈',TAB_ICON.home],['propose','제안하기',TAB_ICON.propose],['near','내 주변',TAB_ICON.near],['my','설정',TAB_ICON.my]] as const).map(([p,label,icon])=>{const on=page===p||(p==='my'&&page==='history');return <button key={p} className={on?'on':''} aria-current={on?'page':undefined} onClick={()=>setPage(p)}>{icon}{label}</button>})}
 </nav>}
 {modal&&<div className="overlay" onClick={closeModal}><div className="dialog" style={{marginBottom:bottomInset}} onClick={e=>e.stopPropagation()}><button className="close" onClick={closeModal} aria-label="닫기"><Cross2Icon/></button>
  {modal==='people'?<><h2>몇 명이 함께하나요?</h2><p>인원에 맞는 좌석이 있는 매장에만 요청이 가요.</p><div className="stepper"><button onClick={()=>setCount(Math.max(1,count-1))}>−</button><strong>{count}명</strong><button onClick={()=>setCount(Math.min(20,count+1))}>+</button></div><button type="button" className={'split-row'+(splitOk?' on':'')} role="switch" aria-checked={splitOk} onClick={()=>setSplitOk(v=>!v)}><span><b>나눠 앉아도 OK</b><small>테이블이 떨어져 있어도 일행이 나눠 앉을 수 있어요. 켜면 4명+4명처럼 나눠 앉는 자리도 보여 줘요.</small></span><i aria-hidden="true"/></button>{button('확인',()=>setModal(''))}</>
  :modal==='adult'?<><h2>성인 인증</h2><p>포차·호프·바&펍 같은 술집은 성인 인증 뒤에만 볼 수 있어요. 식당과 카페는 인증 없이 쓸 수 있어요. 이름과 생년월일은 저장하지 않고 성인 여부만 남겨요.</p>
   <div className="auth-option disabled"><strong>통신사 PASS로 인증하기</strong><span>연결 준비 중 · 본인확인 대행사 계약 후 열려요</span></div>
   <div className="auth-option disabled"><strong>모바일 신분증</strong><span>제휴 필요 · 준비 중</span></div>
   <label className="field"><span>시연용 인증 (실제 본인확인 아님) · 생년월일 8자리</span><KeyboardInput inputMode="numeric" maxLength={8} placeholder="예: 19990101" value={birth} onChange={e=>{setBirth(e.target.value.replace(/\D/g,''));setBirthErr('')}} onKeyDown={e=>{if(e.key==='Enter')verifyBirth()}}/></label>
   {birthErr&&<p className="form-error" role="alert">{birthErr}</p>}
   {button('시연용 인증하기',verifyBirth,birth.length!==8)}<button className="subtle" onClick={closeModal}>나중에 할게요</button></>
  :modal==='crowd'?<><h2>붐빔 정도, 이렇게 보세요</h2>
   <h3 className="field-title">1. 큰 거리 ({HOTSPOT.name})</h3>
   <p>{!congestionFresh?'지금은 최신 값을 받지 못했어요.':useLive?`서울시가 ${hhmm(congestionTime)}에 잰 값이에요.`:'지금은 시연용 예시 값이에요. 실제로는 서울시가 잰 값을 보여 줘요.'}</p>
   <ul className="crowd-levels">{['여유','보통','약간 붐빔','붐빔'].map((x,i)=><li key={x} className={congestionFresh&&i===hotspotLevel?'now':''}>{crowdBars(i)}{x}{congestionFresh&&i===hotspotLevel&&<b>지금</b>}</li>)}</ul>
   <h3 className="field-title">2. 가게가 있는 골목</h3>
   <p><span className="calm-pill">카페거리보다 한산</span> 가게 앞 골목이 큰 거리보다 덜 붐빈다는 뜻이에요. 가게 안이 비었다는 뜻은 아니에요. 골목 값은 시연용 예시예요.</p>
   <p>큰 거리가 붐빌 때는 한산한 골목 가게를 조금 더 앞에 보여 드려요. 가게가 돈을 내고 앞자리를 살 수는 없어요.</p>
   {button('알겠어요',closeModal)}</>
  :modal==='sources'?<><h2>데이터 출처</h2><p>모두 공공 오픈 API를 화면이 열릴 때 바로 불러와요. 미리 모아 둔 자료는 없어요.</p>
   {SOURCES.map(x=><div className="select-row" key={x.name}><div><strong>{x.name}</strong><p>{x.use}</p><p>{x.when}</p></div></div>)}
   <p className="disclaimer">가게 목록과 사장님 제안은 체험용 예시예요(실제 가게와 무관). 지도 {KAKAO_KEY?'© Kakao (안 뜨면 © OpenStreetMap 기여자)':'© OpenStreetMap 기여자'}. UI 아이콘 Uicons by Flaticon, 음식 그림 Microsoft Fluent Emoji(MIT).</p>
   {button('닫기',closeModal)}</>
  :modal==='location'?<><h2>어디에서 찾나요?</h2>
   <div className="select-row"><div><strong>현재 위치</strong><p>기기의 위치를 사용해요</p></div><button className="toggle on" onClick={useMyLocation}>사용</button></div>
   <div className="area-list">{AREAS.map(a=><div className="select-row" key={a.name}>{a.name}{area.name===a.name?<span className="badge-text">선택됨</span>:<button className="toggle" onClick={()=>{setCallFrom('');setArea(a);closeModal()}}>선택</button>}</div>)}</div>
   {mapFailed&&<p className="disclaimer">지도를 불러오지 못했어요. 위치를 바꾸면 매장 거리는 그 위치 기준으로 계산해요.</p>}</>
  :modal==='time'?<><h2>몇 분 안에 도착할까요?</h2><p>그 시간 안에 걸어갈 수 있는 매장에만 요청해요. 지도 원 크기도 함께 바뀌어요.</p>{[5,10,15,20].map(x=><button className={'select-row '+(mins===x?'selected':'')} key={x} onClick={()=>{setMins(x);closeModal()}}>{x}분 안<span>{mins===x?'선택됨':''}</span></button>)}<label className="minutes-field" htmlFor="mins-input"><span>직접 입력</span><KeyboardInput id="mins-input" inputMode="numeric" maxLength={2} placeholder={`${MIN_MINS}~${MAX_MINS}`} value={typed} onChange={e=>setTyped(e.target.value.replace(/\D/g,''))} onKeyDown={e=>{if(e.key==='Enter'&&typedOk){setMins(typedNum);closeModal()}}}/><span>분 안</span></label>{typed&&!typedOk&&<p className="disclaimer">{MIN_MINS}분에서 {MAX_MINS}분 사이로 입력해 주세요.</p>}{button(typedOk?`${typedNum}분 안으로 정하기`:'확인',()=>{if(typedOk)setMins(typedNum);closeModal()})}</>
  :modal==='sub'?<><h2>{pick}, 어떤 메뉴가 좋아요?</h2><p>여러 개 고를 수 있어요. 안 고르면 {pick} 전체에서 제안을 받아요.</p>{SUBS[pick].map(x=>{const on=draft.includes(x);return <button className={'select-row '+(on?'selected':'')} key={x} aria-pressed={on} onClick={()=>setDraft(on?draft.filter(d=>d!==x):[...draft,x])}>{x}<span>{on?'선택됨':''}</span></button>})}{button(draft.length?`${draft.length}개 골랐어요`:`${pick} 전체로 받기`,()=>{setMain(pick);setSubs(draft);setModal('')})}<button className="subtle" onClick={()=>setModal('category')}>업종 다시 고르기</button></>
  :modal==='widen'&&call?<><h2>도보 {call.mins}분 안에 제안한 매장이 없어요</h2><p>범위를 도보 {call.mins+WIDEN_MIN}분으로 넓혀 다시 알릴까요?</p>{button(`도보 ${call.mins+WIDEN_MIN}분으로 넓히기`,widen)}<button className="subtle" onClick={()=>{closeModal();setCall(null);home()}}>그만두기</button></>
  :modal==='ownerFull'&&m?<><h2>자리가 다 찼나요?</h2><p>홀드를 취소하면 손님은 패널티 없이 다른 매장의 제안을 바로 골라요. 홀드를 지키지 못한 일이 잦으면 내 매장 제안의 순위가 내려가요.</p>{button('계속 자리 비워 둘게요',closeModal)}<button className="subtle" onClick={ownerCancelFull}>홀드 취소하기</button></>
  :modal==='cancel'&&m?<><h2>이동을 취소할까요?</h2><p>{now-m.selectedAt<FREE_CANCEL_SEC*1000&&freeDay!==today()?'지금 취소하면 불이익이 없어요. 무료 취소는 하루 1번이에요.':`지금 취소하면 ${BLOCK_MIN}분 동안 다른 자리를 고를 수 없어요.`}</p>{button('계속 갈게요',closeModal)}<button className="subtle" onClick={()=>{closeModal();cancelMatch()}}>취소하기</button></>
  :modal==='post'&&posts.find(p=>p.id===postOf)?(()=>{const p=posts.find(x=>x.id===postOf)!;const s=byId(p.storeId);const opts=postOpts(p);const gone=p.taken||now>=p.until;return <><h2>{s.name}</h2><p>{s.sub} · 도보 {walk(s)}분 · {p.seat} · {gone?'마감된 자리':`${mmss(p.until-now)} 남음`}</p>{p.note?.trim()&&<p>“{p.note.trim()}”</p>}{s.menu.length>0&&<p className="menu-line">대표 메뉴 · {s.menu.map(x=>`${x.name} ${won(x.price)}`).join(' · ')}</p>}
   <h3 className="field-title">혜택을 하나 골라 주세요</h3>
   {opts.map(b=><button className={'select-row '+(postBenefit===b?'selected':'')} key={b} aria-pressed={postBenefit===b} onClick={()=>setPostBenefit(postBenefit===b?'':b)}>{b}<span>{postBenefit===b?'선택됨':''}</span></button>)}
   {!gone&&!postBenefit&&<p className="pick-hint">혜택을 골라 주세요</p>}{button('이 혜택으로 수락하기',()=>acceptPost(p,postBenefit),gone||!postBenefit)}
   <p className="disclaimer">누르면 자리를 잡아 둬요 · 1분 안 취소 무료 (하루 1번)</p></>})()
  :modal==='menu'&&menuOf?<><h2>{byId(menuOf).name} 메뉴</h2>{byId(menuOf).menu.map(x=><div className="select-row" key={x.name}>{x.name}<span>{won(x.price)}</span></div>)}{button('닫기',closeModal)}</>
  :modal==='scan'?<><h2>가게 QR 찍기</h2><p>카운터나 입구에 붙은 요요 QR을 네모 안에 맞춰 주세요.</p>
   {!scanErr&&<QrScanner onResult={t=>{closeModal();onScanText(t)}} onError={setScanErr}/>}
   {scanErr&&<p className="form-error" role="alert">{scanErr}</p>}
   <button className="subtle" onClick={closeModal}>닫기</button></>
  :modal==='cancelCall'?<><h2>요청을 취소할까요?</h2><p>사장님들의 제안을 기다리는 중이에요. 지금 취소해도 불이익은 없어요.</p>{button('계속 기다리기',closeModal)}<button className="subtle" onClick={()=>{closeModal();setCall(null);home()}}>요청 취소</button></>
  :modal==='needLogin'?<><h2>로그인이 필요한 서비스예요</h2><p>{loginReason}</p>{button('로그인',()=>goLogin('login'))}<button className="subtle" onClick={()=>goLogin('signup')}>처음이에요 · 회원가입</button></>
  :modal==='info'?<>{/취소됐어요/.test(info)&&<div className="anim-head"><Anim name="error" size={56}/></div>}<h2>알림</h2><p>{info}</p>{button('확인',closeModal)}</>
  :<><h2>어떤 곳을 찾나요?</h2>{(['식당 · 카페','식당','카페','주점'] as Main[]).map(x=><button className={'select-row '+(main===x?'selected':'')} key={x} onClick={()=>chooseMain(x)}>{x}<span>{needsAdult(x)?(adult?'성인 인증됨':'성인 인증 필요'):x==='식당 · 카페'?'':'세부 메뉴 고르기'}</span></button>)}</>}
 </div></div>}
 {intro&&!isOwnerPage&&<Onboarding onDone={()=>setIntro(false)} onLocate={useMyLocation}/>}{splash&&!isOwnerPage&&<Splash onDone={endSplash}/>}
 </main>
}
