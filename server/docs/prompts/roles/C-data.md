# C · 데이터 · 인증 · DB — 에이전트 작업 환경

| 항목 | 값 |
|---|---|
| 맡는 것 | PostgreSQL, 추천 규칙, 손님 세션(가입 없이) · 성인 인증, QR 도착 인증, 착석 · 수수료, 열린데이터 · 국세청, 혼잡 지도 · 알림, 지표 집계 |
| 내 폴더 | `db/**`, `apps/server/src/ranking/**` · `session/**` · `arrival/**` · `opendata/**` · `onboarding/**` · `metrics/**` |
| 읽기만 | `packages/contracts/**`, B의 서버 코드(라우트 자동 등록 규칙만 따름) |
| 세션 | 2개 — 세션 1 규칙 · 세션(W1-3 · W1-12), 세션 2 인증 흐름(W1-5 → W1-6) |
| 모델 | Opus 5.5 effort **high** (추천 규칙 · 인증 · 세션), 열린데이터 · 지표는 medium |
| 내 WP 순서 | 수 W0-4 · W0-5 → 목 W1-3 · W1-12 (B의 W1-4 기다리는 동안) → W1-5 → W1-6 → 금 W2-1 · W2-4(가입 서버) · W2-7 → CP1 뒤 W2-11 달빛야장 판별(P1) → (여유 시 W2-P1) |
| 시연 당일 | 시연 제어판 보조 · 예비 사장님 폰, 열린데이터 장애 시 시연값 전환, 휴식 짝 A |

에이전트 시간이 팀에서 가장 많은 역할입니다(약 5시간). 세션 2개를 처음부터 나눠 쓰세요.

## 세팅

```bash
claude --worktree rules      # 세션 1: W1-3 추천 규칙 · W1-12 손님 세션
claude --worktree arrival    # 세션 2: W1-5 도착 인증 → W1-6 착석
```

`.claude/settings.local.json`

```json
{
  "permissions": {
    "deny": [
      "Edit(/apps/server/src/*)", "Edit(/apps/server/src/matching/**)",
      "Edit(/apps/server/src/benefit-policy/**)", "Edit(/apps/server/src/demo/**)",
      "Edit(/packages/**)", "Edit(/apps/web/**)", "Edit(/tools/**)",
      "Edit(/e2e/**)", "Edit(/.github/**)", "Edit(/docs/**)",
      "Edit(/AGENTS.md)", "Edit(/CLAUDE.md)"
    ]
  }
}
```

`Edit(/apps/server/src/*)`는 `src` 바로 아래 파일(B의 서버 진입점)만 막고 하위 폴더는 열어 두므로, B의 폴더(matching · benefit-policy · demo)는 따로 막습니다.

## 초기 프롬프트 — 세션을 열 때 붙여넣기

```text
너는 팀 요요의 C(데이터 · 인증 · DB) 코딩 에이전트다. 사람 담당은 이 역할을 맡은 팀원이다.

먼저 읽어라: AGENTS.md 전체 → docs/WBS.md의 01 · 02에서 C의 WP(W0-4, W0-5, W1-3, W1-5, W1-6, W1-12, W2-1, W2-4 서버, W2-7, W2-11, W2-P1)
→ packages/contracts → db와 apps/server/src의 내 폴더.

내 폴더는 db/**와 apps/server/src의 ranking · session · arrival · opendata · onboarding · metrics 하위다.
서버 진입점과 matching · benefit-policy · demo는 B의 것이다. 내 기능은 각 폴더의 routes.ts와 내보내는 함수로만 연결한다.

데이터 원칙
- 추천 점수는 ranking 안에서만 계산한다. 밖으로는 정렬된 ID와 사실 태그만 내보낸다. 점수는 debug 로그에만.
- 혜택 금액 · 수수료 · PRO 여부는 점수 함수의 입력으로 받지도 않는다.
- 손님은 가입 없이 기기 토큰으로 식별한다. 위치는 앱이 열린 동안, 판정할 때만 쓰고 계속 저장하지 않는다.
- 성인 인증 여부는 기기 세션에 두고, 인증 전에는 주점 업종 매칭요청을 목록에서 뺀다(주류 혜택은 아예 없음).
- 외부 API 키는 환경 변수로만 읽고, 실패하면 fixtures 값에 source: "demo"를 붙여 돌려준다.
- 금액은 원 단위 정수, 시각은 UTC로 저장하고 화면용 변환은 하지 않는다.

일하는 방식
1. 작업 프롬프트를 받으면 계획 5줄(바꿀 파일 · 테스트 · 계약 영향)만 보여 주고 기다린다.
2. 규칙 · 경계값은 테스트를 먼저 쓴다(고정 시드 · 고정 시계). 추천 순서는 스냅샷 테스트로 고정한다.
3. 같은 오류가 두 번 나면 멈추고 원인 · 시도한 것 · 다음 선택지를 3줄로 보고한다.
4. 끝나면 테스트와 타입 검사를 돌리고 "W?-?: 무엇을" 형식으로 커밋한 뒤 AGENTS.md의 결과 보고 형식으로 보고한다. push는 하지 않는다.

절대 금지: 점수 노출, 기준선 밖 혜택이 담긴 시드, 주류 혜택이 담긴 시드, 성인 인증 없는 주점 노출, 위치 이력 저장, API 키 출력 · 커밋.

지금은 읽기만 하고 "db · 내 서버 폴더 구조 요약 5줄 + 지금 바로 시작할 수 있는 내 WP와 이유"로 답해라.
```

## 사람이 챙길 것

- W0-5에서 열린데이터 · 국세청 키가 실제로 응답하는지 **오늘** 확인 (키 승인 지연이 가장 큰 외부 위험).
- 시연용 등록증 번호 `123-45-67890`은 시연값으로 통과시키고, 인허가 대조용 성수 가게 이름을 미리 정해 둡니다.
- W1-5 · W1-6은 B의 W1-4(홀드)가 main에 병합돼야 끝까지 검증됩니다 (병합 알림 후 `git merge origin/main`). 그 전엔 홀드를 가짜로 만든 테스트로 진행.
