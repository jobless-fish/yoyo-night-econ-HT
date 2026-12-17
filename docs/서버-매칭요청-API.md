# 매칭요청 API 요청서 (형준 님께)

본선 기획안 v3에서는 **사장님이 먼저 매칭요청을 보내고, 손님이 가입 없이 고르는 흐름**이 주 흐름이 됩니다. 지금 서버의 콜(`/api/calls`)은 "원하는 곳이 없을 때" 쓰는 보조 흐름으로 그대로 둡니다.

앱(손님·사장님 화면)은 이미 이 흐름으로 바꿔 두었습니다. 지금은 폰 안 시연 모드로만 돌아가요. 아래 API가 생기면 앱을 연결해서 폰 여러 대가 같은 매칭요청을 보게 됩니다.

수락한 뒤의 단계(도착 인증, 착석, 취소, 사장님 요청함)는 **기존 콜 API를 그대로 쓰는 것**이 목표입니다. 그래서 수락 응답을 지금 `/api/calls/{id}/accept`와 같은 모양으로 맞춰 주시면 됩니다.

## 1. 손님 기기 토큰 (가입 없이 시작)

```
POST /api/auth/device   { deviceId }
→ { token, user:{ id, name:'손님', adult:false, blockedUntil, hasStore:false, guest:true } }
```

- 같은 deviceId로 다시 부르면 같은 손님입니다.
- 동시 1건, 하루 5회, 노쇼 30분 제한은 이 기기 손님 단위로 적용합니다.
- 기존 이메일 로그인은 사장님용으로, 그리고 손님이 스탬프를 저장하려고 가입할 때 씁니다.

## 2. 사장님: 매칭요청 보내기 · 회수

```
POST   /api/store/posts       { seat:'4인석', benefits:['계란말이 서비스 12,000원','맥주 피처 서비스 12,000원','전체 10% 할인'], note:'2층 단체석 비워 뒀어요' }
→ { post }
GET    /api/store/posts       → { posts:[post] }
DELETE /api/store/posts/{id}  → { ok }
```

- `post = { id, storeId, seat, cap, benefits, note, at, until, status:'open'|'taken'|'recalled'|'expired' }`
- `until = at + 15분`. 한 가게에 열린 매칭요청은 1개만 둡니다. 새로 보내면 이전 것을 바꿉니다.
- 저장할 때 서버에서도 기준선을 검사해 주세요. 기준선 밖이면 400 `{error}`를 돌려주세요.
  - 아래선·윗선: 팀 예상 결제액(인원 × 가게 1인 평균 결제액)의 5~10%, 최소 3,000원, 최대 10% 또는 20,000원 중 낮은 값
  - 할인은 10% 하나만 됩니다.
  - 무제한, N잔 무료, 현금·상품권·포인트는 막습니다.
  - 주류 혜택은 저장은 되지만, 성인 인증 손님에게만 보입니다.
  - 앱 쪽 같은 규칙: `src/rules.ts`의 `benefitIssue`, `benefitRange`

`PUT /api/store`에 필드 2개를 추가해 주세요. 기준 범위 계산에 씁니다.

- `avg`: 1인 평균 결제액
- `nightAvg`: 22시 이후 1인 평균 결제액, 없으면 null

## 3. 손님: 근처 매칭요청 목록

```
GET /api/posts?lat=&lng=&party=&cat=&cuisines=
→ { posts:[{ id, storeId, name, cat, cuisine, menus, seat, cap, benefits, note, walk, dist, lat, lng, until, example }], now }
```

**필수 조건** (하나라도 아니면 빼 주세요)
- 인허가 '영업 중' 가게
- 유효한 매칭요청 (15분 안, 아직 안 잡힘)
- `party ≤ cap`
- 도보 10분 안
- 주점, 그리고 주류 혜택은 성인 손님에게만
- 혜택이 기준선 안

**순서 (추천 점수 100점, 점수는 응답에 넣지 말고 순서만)**
- 골목 분산 30: 혼잡 알림 뒤 30분 안에 보낸 가게 +15, 오늘 요요 손님이 적은 가게일수록 +15
- 손님 조건 맞춤 30: 좌석 크기 15 (4명 → 4인석 만점, 큰 자리는 감점), 손님이 고른 혜택 종류 10, 업종 5
- 도착 가능성 25: 도보 3분 이내 만점, 10분이면 0점
- 약속 이행 15: 홀드 이행률 + 손님의 "받았어요" 비율. 신규 가게는 중간값
- **혜택 금액, 수수료, PRO 여부는 점수에 넣지 않습니다.**
- 공정 노출: 점수 차 5점 이내는 한 묶음으로 보고, 묶음 안 순서는 손님마다 다르게 섞어 주세요.
- 앱 쪽 같은 규칙: `recommendScore`, `fairOrder`

## 4. 손님: 매칭요청 수락

```
POST /api/posts/{id}/accept  { party, benefit, lat, lng }
→ 지금 /api/calls/{id}/accept 와 같은 call 객체 (status:'matched', match:{ storeId, name, seat, benefit, walk, lat, lng, startedAt, deadline, status:'moving', token })
```

- 원자적 홀드를 걸어 주세요. 동시에 두 명이 누르면 한 명만 성공하고, 나머지는 409 `{error:'방금 다른 손님이 골랐어요'}`입니다.
- 수락하면 post를 `taken`으로 바꿉니다. 손님이 취소하거나 시간을 넘기면 다시 `open`으로 돌립니다(15분 안일 때).
- 이 뒤로는 기존 API를 그대로 씁니다.
  - `/api/calls/{id}/arrive`, `/cancel`, `/nofull`, `/seat`
  - `GET /api/calls/{id}`
  - 사장님 `GET /api/store/inbox`에는 이 건이 `st:'coming'`으로 확인 코드와 함께 뜨면 됩니다.
- 혜택 '받았어요' 기록용으로 하나 추가해 주세요: `POST /api/calls/{id}/got { got:'yes'|'no' }`

## 5. 시연 전용

`POST /api/demo/posts { storeIds?:[] }`: 가상 매장 5곳이 매칭요청을 1.5초 간격으로 보냅니다. 발표자 혼자 "5곳 한 번에 보내기"를 할 때 씁니다.

## 바뀐 규칙 요약 (v3)

- 콜 보조 경로의 '혜택 얹기'(금액을 올려 순위를 올리는 기능)는 없앱니다.
  - 사장님은 같은 기준 안에서 혜택 **종류만** 바꿔 다시 보낼 수 있습니다.
  - 서버가 `"A + B"` 식으로 합친 혜택을 받지 않게 막아 주세요.
- 사장님 버튼은 [착석 확인 · 혜택 드림] 하나입니다. 기존 `/seat`과 같은 의미입니다.
