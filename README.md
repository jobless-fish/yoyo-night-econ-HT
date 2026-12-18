# 요요 (Yoyo) · 지금 10분 거리 빈자리 매칭

서울 밤 골목 상권을 위한 서비스입니다. 손님이 "지금, 몇 명, 몇 분 안"을 보내면 근처 사장님이 빈자리와 혜택을 제안합니다. 손님은 가게에 도착해 고정 QR을 찍으면 도착이 인증되고, 사장님이 착석을 확인하면 혜택이 확정됩니다.

이 저장소는 2026 서울시 해커톤 본선 시연에 쓰는 **실서버 코드 그대로**입니다. 예전 앱들은 `backup/main-1219` 태그에 남아 있습니다.

## 시연 주소 (EC2 서울)

| 화면 | 주소 |
| --- | --- |
| 손님 웹 (한국어·English·中文·日本語) | https://v.52-78-230-143.sslip.io/ |
| 사장님 앱 | https://v.52-78-230-143.sslip.io/owner.html |
| 운영 대시보드 | https://v.52-78-230-143.sslip.io/admin.html |

시연 영상(37초): [`media/yoyo-demo-37s.mp4`](media/yoyo-demo-37s.mp4)

## 폴더

```
web/      손님 웹(React·Vite) + public/owner.html(사장님 앱) + public/admin.html(운영 대시보드)
          src/Prototype.tsx 손님 화면 · src/i18n.ts 다국어 · src/rules.ts 혜택·좌석 규칙
          api/open/*  공공데이터 프록시(서울 실시간 도시데이터 등)
server/   API 서버(Node) + 배포 설정
          apps/server/src/legacy/jaricall.mjs  매칭요청·콜·도착 인증·착석 API
          apps/server/deploy/  compose.yaml · Caddyfile · Dockerfile · vapp/(web 서빙)
media/    시연 영상
```

## 구조

```
브라우저 ─HTTPS→ Caddy ─┬→ vapp (web/ 빌드 + /api/open 공공데이터) ─┐
                        └→ app  (server/, REST·WebSocket) ←──────────┘
                                   └→ Postgres (legacy_items 테이블)
```

## 실행 (EC2 또는 Docker가 있는 PC)

```bash
cp server/apps/server/deploy/.env.example server/apps/server/deploy/.env
# .env에 YOYO_DOMAIN, YOYO_SESSION_KEY, POSTGRES_PASSWORD, 공공데이터 키를 채운다 (커밋 금지)
cd server/apps/server/deploy
docker compose --env-file .env up -d --build
```

- 손님 웹만 로컬에서 볼 때: `cd web && npm ci && npm run dev`
- 키가 없으면 지도는 오픈스트리트맵으로, 공공데이터는 시연용 예시 값으로 대신 보여 줍니다.
- 비밀값(.env, 키, pem)은 저장소에 올리지 않습니다. `.env.example`만 있습니다.

## 주요 기능

- **손님:** 내 주변 빈자리 보기, 제안하기(콜), 혜택 골라 수락, 가게 고정 QR로 도착 인증(안 되면 4자리 코드), 언어 선택(한국어·English·中文·日本語), 일행이 나눠 앉아도 되면 "나눠 앉아도 OK"
- **사장님:** 테이블 종류(4인·6인) 중복 선택과 개수, 붙일 수 있음/따로 떨어져 있음(붙임은 한 번 더 확인), 기준 안 혜택으로 매칭요청, 들어온 콜 응답, 가게 QR 보기·인쇄, 착석 확인
- **운영 대시보드:** 실시간 피드, 점포 상세(가게 선택), 매칭 퍼널, 지역별 흐름
- **노쇼 방지:** 수락 뒤 짧은 홀드와 자동 해제, 혜택은 도착 인증과 착석 확인 뒤에만 지급

## 데이터 출처

| 데이터 | 제공 | 쓰는 곳 |
| --- | --- | --- |
| 서울시 실시간 도시데이터 (citydata, citydata_ppltn) | 서울 열린데이터광장 | 명소·골목 붐빔 정도, 한산한 골목 가게 앞에 보여 주기 |
| 서울시 야경명소 정보 (viewNightSpot) | 서울 열린데이터광장 | 홈 "주변 많이 찾는 명소" |
| 서울시 일반음식점 인허가 정보 (LOCALDATA) | 서울 열린데이터광장 | 성수동 시연 가게 목록 |
| 일반음식점 정보 (general_restaurants) | 행정안전부 · 공공데이터포털 | 가게 기본 정보 보완 |
| 사업자등록 상태조회 | 국세청 · 공공데이터포털 | 사장님 가입 때 사업자 확인 |
| 지도 | 카카오맵 JavaScript SDK (키 없으면 OpenStreetMap) | 손님·대시보드 지도 |

시연 가게 이름은 "더미매장 NN"으로 바꿔 표시하며, 매출·방문 수치 중 일부는 시연용 예시 값입니다.
