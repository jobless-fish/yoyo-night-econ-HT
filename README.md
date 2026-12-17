# 요요 · D 류지예 · 디자인 브랜치 (`d-design`)

서울 야간경제 해커톤 본선 「요요」의 **디자인 · UX · 운영 대시보드 · 더미** 담당 브랜치입니다.
팀 공통 안내는 [main의 README](https://github.com/jobless-fish/yoyo-night-econ-HT/blob/main/README.md)를 보세요.

| 항목 | 내용 |
| --- | --- |
| 담당 | D 류지예 · 디자인 · UX · UI · 더미 |
| 폴더 | `apps/web/ui` · `apps/web/admin` · `tools/dummy` · `docs/ux` |
| 폰트 · 색 | Pretendard 하나. 시안은 **무채색 · 푸른 기 도는 검정** `#111622` 계열(12/17 변경). 앱 공통 [토큰](apps/web/ui/tokens.css)은 각 담당 파트가 반영 |
| 시안 원본 | [`docs/ux/designs/`](docs/ux/designs) — HTML 파일을 브라우저로 열면 바로 동작 |

---

## 1. 운영 대시보드 시안 · [`dashboard-v5.html`](docs/ux/designs/dashboard-v5.html)

발표장 대형 화면용. **스크롤 없이 한 화면**에 모든 정보가 보입니다(1366×768 · 1920×1080).

![운영 대시보드 · 실시간](docs/ux/designs/images/dashboard-live.png)

| 실제 매칭 강조 (5곳 매칭요청 시연) | 공정 지표 탭 |
| --- | --- |
| ![실제 매칭 강조](docs/ux/designs/images/dashboard-live-1.png) | ![공정 지표](docs/ux/designs/images/dashboard-live-2.png) |

- **상단 고정** — 업종 필터(왼쪽) · 실제/더미 보기(오른쪽) · 반영 지연
- **KPI 줄 고정** — 앉은 손님 + 약속 이행 링, 매칭요청 0건 접속 · 요청→착석 전환 · 혼잡 알림 응답 · 노쇼율 · 쏠림(목표선 게이지)
- **왼쪽 사이드바 탭** — 실시간 · 매장 현황 · 공정 지표 · 시간대 흐름 · 점포 상세, 아래에 **시연 제어판**(시드 리셋 · 붐빔 · 관측 15분 초과 · 5곳 매칭요청 · 더미 ×2 · 오프라인 백업, 켜면 '시연 값 켜짐' 표시)
- **실시간** — 출발 명소 → 골목 가게 지도(개별 손님 위치 없음), 오늘 흐름(요청 → 수락 → 도착 → 착석), 실시간 매칭 피드(**실제는 검정 강조 + 6초 상단 고정**)
- **하단 데이터 출처** — 데이터 이름 · 제공처 · 수집 기간(SR-F-31)

## 2. 사장님 앱 시안 · [`owner-v5.html`](docs/ux/designs/owner-v5.html)

폰 한 화면 기준(390×844). 하단 탭 4개.

| 영업 | 성과 | 후기 | 가게 |
| --- | --- | --- | --- |
| ![영업](docs/ux/designs/images/owner-home.png) | ![성과](docs/ux/designs/images/owner-home-1.png) | ![후기](docs/ux/designs/images/owner-home-2.png) | ![가게](docs/ux/designs/images/owner-home-3.png) |
| 혼잡 알림 → 매칭요청 보내기(테이블 · 기준 안 혜택 · 15분 유효) → 지금 오는 손님(홀드 · 도착 처리) → 콜 자동 응답 | 약속 이행률 링, 매칭 퍼널 · 시간대 · 혜택 · 출발지 | 손님 "받았어요" 비율과 태그, 답글 | 사업자 · 기준 혜택(사이드메뉴 · 음료수 · 금액할인 10%) · 알림 |

- 사장님 필수 탭 2번(매칭요청 보내기 · 착석 완료), 다른 가게의 혜택 · 순위는 보이지 않고 **약속 이행률만**
- 혜택은 기준선(예상 결제액 5~10%, 최소 3,000원, 최대 10% 또는 20,000원) 안에서만, **주류 혜택 없음**

## 디자인 기준 (12/17)

- **색** — 무채색. 강조는 푸른 기 도는 검정(`#111622`), 글자 `#1B202B`, 배경 `#EFF0F6`. 상태(실제/더미, 목표 안/밖, 퍼널 단계)는 색 대신 **명암 · 채움**으로 구분하고, 지도 업종 핀은 식당 검정 · 카페 회색 · 술집 연회색
- **손맛** — [web-design-guidelines](https://github.com/vercel-labs/agent-skills) · [emil-design-eng](https://github.com/emilkowalski/skills) 기준: 버튼 누름 반응(`scale(.97)`), 터치 지연 제거, ease-out 곡선, 숫자 자릿수 고정(`tabular-nums`), 움직임 줄이기 설정 존중
- **한 화면** — 1920 · 1366 · 1024 · 390 · 375 크기에서 스크롤 없음 확인

## 3. 저장소에 들어간 D 구현

| 경로 | 내용 | WP |
| --- | --- | --- |
| [`apps/web/admin/`](apps/web/admin) | `/admin` 운영 대시보드: KPI · 오늘 흐름 · 실제 피드 강조 · 데이터 출처, 1100px 이상 한 화면 고정 | W1-10 |
| [`tools/dummy/`](tools/dummy) | 더미매장 01~24, 17~19 · 21~24시 트래픽, 기준선 안 혜택, 테스트 5개 | W2-5 |
| [`apps/web/ui/tokens.css`](apps/web/ui/tokens.css) | 공통 색 · 간격 토큰(코랄 · 목표 안/밖 · 실제/더미). 무채색 시안 반영은 담당 파트 | W0-8 |
| [`docs/ux/`](docs/ux) | [화면 상태 문구](docs/ux/screen-states.md) · [지도 하단 매칭 카드 기준](docs/ux/map-bottom-card.md) | W0-8 |

작업 기록: [`docs/worklogs/d-design/log.md`](docs/worklogs/d-design/log.md)

## 남은 일

- A: 지도 원형 음식 핀 · 하단 가로 매칭 카드, 사장님 화면을 시안에 맞추기
- B: 시연 제어판 API → 대시보드 버튼 연결
- C: 0건 접속 · 혼잡 알림 응답 집계
- 전원: 12/17 17:30 CP0 두 폰 실기기 확인
