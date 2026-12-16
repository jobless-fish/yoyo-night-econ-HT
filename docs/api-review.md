# W0-2 API 리뷰 · 핵심 매칭 시연

이 문서는 B 리뷰용 후보 계약과 시연 실행 방법이다. 예선 제출본의 6-1 API 10종과 대조한 후보이며, 아래에 현재 시연 경로와 달라진 계약을 적었다. WBS의 수락 예시 `POST /api/offers/{id}/accept`는 시연에서도 그대로 사용한다. [WBS](WBS.md) · [공통 계약 후보](../packages/contracts/index.ts)

## 실행

Node 24에서 저장소 루트의 `npm ci`와 `npm run dev`를 실행한다. 기본 주소는 `http://127.0.0.1:3000`이다. 시작할 때 웹을 빌드하고 동일한 오리진에서 정적 파일, REST 및 WebSocket을 제공한다.

- `/owner`에서 빈 테이블을 골라 시연용 혜택을 발행한다.
- `/guest`에서 매칭요청을 수락하고, 사장님 화면의 시연 매장 QR 또는 QR 값으로 도착을 인증한다. 브라우저 위치 권한과 시연 반경 내 위치가 필요하다. 테스트에서는 브라우저 위치를 성수 시연 좌표인 37.5445, 127.0559로 설정한다. 대회장 좌표는 현장에서 확인한다.
- 사장님이 **착석 완료**를 누르면 손님 쿠폰과 `/admin`의 착석 피드가 갱신된다. 도착 후 10분이 지나면 서버가 자동 확정한다.
- 로컬 기본 실행은 메모리 PostgreSQL 엔진을 사용하고 SQL 마이그레이션 두 개와 시드를 적용한다. 재시작하면 시연 상태가 초기화된다. 외부 PostgreSQL을 쓰려면 전용 DB에 마이그레이션 두 개와 `db/seed.sql`을 적용한 뒤 연결값을 서버 환경으로 제공한다. 외부 DB에 마이그레이션이나 시드를 자동 실행하지 않는다.
- `npm run typecheck`로 계약과 화면 타입을 확인한다. `npx playwright install chromium` 후 `npm run e2e`로 API와 화면을 검증한다. Linux에 설치된 Chromium을 쓸 때는 `CHROMIUM_EXECUTABLE`로 경로를 지정한다.

외부 시연은 `HOST`, HTTPS 공개 주소 `PUBLIC_ORIGIN`, `YOYO_PUBLIC_DEMO=1`, 서버용 세션 서명 키 `YOYO_SESSION_KEY`가 필요하다. 접근은 시연 역할에 한정되고 사업자 인증·실매장 등록·외부 데이터 연동은 후속 작업이다. 시연 매장 테이블은 착석 확정 후 점유 상태를 유지한다. 운영 리셋과 동시 50명 검증은 W2-6에서 진행한다.

## REST와 실시간 동기화

| 동작 | 경로 | 입력 및 처리 |
| --- | --- | --- |
| 시연 세션 | POST `/api/demo/session` | 손님·사장님·운영 중 역할을 선택한다. 동일 브라우저에서 역할별 HttpOnly 쿠키로 각 화면을 사용할 수 있다. |
| 전체/재연결 상태 조회 | GET `/api/snapshot` | `X-Yoyo-Role`과 서명 세션으로 읽는다. 손님은 자기 매칭, 사장님은 시연 매장, 운영은 확정 매칭 피드를 받는다. |
| 매칭요청 발행 | POST `/api/match-requests` | 테이블 ID, 인원, 시연 프리셋 또는 10% 할인을 받는다. 기준 밖 금액과 지원 범위 밖 혜택을 거절한다. 유효 시간은 15분이다. |
| 수락 | POST `/api/offers/{id}/accept` | 경로 ID는 손님이 선택한 제안 ID다. 현재 발행된 매칭요청 ID를 사용한다. UUID 형식의 `Idempotency-Key`가 필요하다. 응답 `200 { id }`의 ID는 매칭 ID다. 같은 기기·키·제안의 재시도에는 같은 매칭 ID를 돌려준다. 손님은 수락 직후 스냅샷을 다시 조회해 자기 `held` 매칭의 `holdUntil`과 `arrivalToken`을 받는다. 토큰은 도착 또는 만료 후 스냅샷에 포함되지 않는다. |
| 도착 | POST `/api/matches/{id}/arrive` | 손님 세션에 묶인 서명 토큰, 매장 QR, 위도·경도를 확인한다. 예선 경로는 `POST /api/arrivals`였다. 유효 홀드는 한 번만 도착으로 바뀐다. 실매장별 QR·좌표, 토큰 재발급, 위치 실패 시 대체 인증은 후속이다. |
| 착석 | POST `/api/matches/{id}/seat` | 도착한 매칭을 착석으로 바꾸고 확정 시각을 유지한다. 동일 요청의 재시도와 자동 확정이 겹쳐도 착석 기록을 중복 생성하지 않는다. |

WebSocket은 `/ws?role=...`에서 같은 오리진의 서명 쿠키를 확인하고 `snapshot.changed` 신호를 전달한다. 화면은 연결 · 재연결 · 갱신 신호마다 REST를 다시 읽는다. 역할별로 필터링한 응답은 추천 점수, 기기 ID, 위치를 공개하지 않는다.

공통 매칭 상태는 `held → arrived → seated`, 홀드 시간 초과는 `held → expired`다. 취소를 구현할 때는 취소 주체와 사유를 만료와 구분한다. 오류 본문은 `{ error, message }`다.

| HTTP 상태 | 오류 코드 | 조건 |
| --- | --- | --- |
| 409 | `SEAT_TAKEN`, `DEVICE_LIMIT`, `IDEMPOTENCY_KEY_REUSED` | 좌석 확보 충돌, 기기 이용 제한, 다른 제안에 같은 멱등 키 사용 |
| 422 | `ARRIVAL_INVALID` | 토큰·QR·위치 검증 실패 |
| 409 | `ARRIVAL_NOT_AVAILABLE` | 도착이 이미 처리됐거나 유효한 홀드가 없음 |
| 404 | `MATCH_NOT_FOUND` | 착석 대상이 없거나 사장님 매장 범위 밖 |
| 409 | `MATCH_NOT_SEATABLE` | 사장님 매장의 매칭이지만 도착 전이거나 만료됨 |

가입 인증은 예선의 `POST /api/merchants/verify`에서 `POST /api/onboarding/verify`로 변경했다. 입력은 `{ name, roadAddress, businessNumber }`이며 현재 주소 범위는 서울 성동구다. 인허가 영업 상태·주소와 국세청 사업자 상태를 확인해 `200 { source: "live" | "demo" }`를 반환한다. `POST /api/onboarding/register`는 저장 전에 같은 검증을 다시 한다. 인증 조건을 충족하지 못하면 `422 STORE_NOT_VERIFIED`, 공급처 장애로 확인할 수 없으면 `503 VERIFICATION_UNAVAILABLE`을 반환한다.

## B 검토 항목

1. 콜·역제안을 연결할 때 제안 ID를 발급하는 방식과 시연 경로의 최종 채택 여부.
2. 시연 상태 갱신 신호와 제품용 WS 이벤트 모델. 외부 트래픽 검증 전 서버는 단일 프로세스로 운용한다.
3. 실제 매장 권한, 영업 시간·상권 종료 시각, 실측 도보 시간, 선택 가능한 혜택 종류·조건, 다점포 추천 및 사업자 인증 연결.
4. 취소·재발급·이의 신청, 착석 후 테이블 해제와 수수료·지표 기록 정책. 현재 시연은 금액할인과 가상 매장 한 곳의 핵심 경로에 한정된다.

## W0-5 외부 데이터 프록시

| 조회 | 시연 API | 제공처 | 서버 환경 변수 |
| --- | --- | --- | --- |
| 성수 혼잡도 | GET `/api/open-data/crowd` | [서울시 실시간 도시데이터 OA-21285](https://data.seoul.go.kr/dataList/OA-21285/A/1/datasetView.do), 성수카페거리 | `SEOUL_OPEN_DATA_KEY`, 필요 시 HTTPS `SEOUL_CITYDATA_BASE_URL` |
| 음식점 인허가 | POST `/api/open-data/restaurant-license` · `{ name, roadAddress }` | [서울시 인허가 카탈로그](https://data.seoul.go.kr/dataList/OA-16094/S/1/datasetView.do)가 연결하는 [행정안전부 원본 API 15154916](https://www.data.go.kr/data/15154916/openapi.do) | `MOIS_RESTAURANT_API_KEY` |
| 사업자 상태 | POST `/api/open-data/business-status` · `{ businessNumber }` | [국세청 상태조회 15081808](https://www.data.go.kr/data/15081808/openapi.do) | `NTS_BUSINESS_STATUS_API_KEY` |

세 응답은 `source: "live" | "demo"`, 출처, 조회 시각(`checkedAt`), 제공처 관측·갱신 시각(`observedAt`)을 전달한다. 서울 혼잡도는 5분간 캐시하고 관측값이 15분 경과하면 `stale: true`로 표시한다. 관측 시각이 없는 시연값의 `observedAt`은 `null`이다. 미설정·장애·호출 제한 시 `source: "demo"`와 사유를 함께 전달한다. 인허가 또는 사업자 상태를 확인할 수 없으면 `unverified`로 처리한다. WBS 시연 매장과 사업자번호 `123-45-67890`은 명시적으로 시연 값으로 응답한다.

인허가와 사업자 조회는 사장님 세션을 요구한다. 현재 공개 심사 세션은 사업자 인증 없이 만들 수 있어 미리보기에서 이 두 공급처의 실제 조회는 비활성화한다. 실제 키 확인은 루프백에만 바인딩한 서버에서 진행하고, 사업자 로그인과의 연결은 W2-4에서 구현한다.

키 값은 채팅이나 저장소에 적지 않는다. GitHub Actions를 사용할 경우 저장소 **Settings → Secrets and variables → Actions → New repository secret**에서 이름별로 PM이 등록하고, 실행하는 백엔드 프로세스에는 별도로 같은 이름의 서버 환경 변수로 주입한다. 기본 CI는 공급처 대역 응답을 사용하므로 키가 필요 없다. 서울 문서의 호스트·포트는 HTTPS 연결이 확인된 환경에서만 사용한다. 기본 주소에서 TLS 연결이 되지 않으면 실제 키를 평문으로 보내지 않고, 운영팀이 제공한 HTTPS 연결 경로를 검증할 때까지 시연 값으로 처리한다.
