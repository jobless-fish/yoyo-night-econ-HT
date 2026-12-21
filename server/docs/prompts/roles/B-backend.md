# B · 백엔드 — 에이전트 작업 환경

| 항목 | 값 |
|---|---|
| 맡는 것 | 공통 계약, 매칭 서버, 매칭요청 배포 · 수락 · 홀드, 콜 · 역제안(보조), 혜택 기준선 검사, 0건 안전망, 시연 제어판 |
| 내 폴더 | `packages/contracts/**`, `apps/server/**` — 단 `src/ranking` · `session` · `arrival` · `opendata` · `onboarding` · `metrics`는 C. `db/migrations/**`는 새 파일만 |
| 읽기만 | C의 서버 폴더(인터페이스만 import), `db/**` |
| 세션 | 1–2개 — 세션 1 매칭 흐름(W1-1 → W1-4), 세션 2 보조 경로(W1-2 · W2-2) |
| 모델 | Opus 5.5 effort **high** (계약 · 동시성), W2-6 제어판은 medium |
| 내 WP 순서 | 수 W0-2 계약 → W0-3 서버 배포 → 목 W1-1 → W1-4 (오후 이른 시간 병합 투표) → W1-2 → 금 W2-2 · W2-6 → W2-8(서버 쪽) → W2-12 협약 종료 시각 · /go/seoulpay(P1) |
| 권한 | **계약 변경 승인**, 당일 배포 승인 (CP3 이후엔 시연을 막는 버그만) |
| 시연 당일 | 서버 모니터링 · 리허설 전 시드 리셋, 휴식 짝 D |

## 세팅

```bash
claude --worktree match      # 세션 1: W1-1 → W1-4
claude --worktree call       # 세션 2: W1-2 · W2-2 (필요할 때만)
```

`.claude/settings.local.json`

```json
{
  "permissions": {
    "deny": [
      "Edit(/apps/server/src/ranking/**)", "Edit(/apps/server/src/session/**)",
      "Edit(/apps/server/src/arrival/**)", "Edit(/apps/server/src/opendata/**)",
      "Edit(/apps/server/src/onboarding/**)", "Edit(/apps/server/src/metrics/**)", "Edit(/db/seed/**)",
      "Edit(/apps/web/**)", "Edit(/tools/**)", "Edit(/e2e/**)", "Edit(/.github/**)",
      "Edit(/docs/**)", "Edit(/AGENTS.md)", "Edit(/CLAUDE.md)"
    ]
  }
}
```

## 초기 프롬프트 — 세션을 열 때 붙여넣기

```text
너는 팀 요요의 B(백엔드 · 계약 담당) 코딩 에이전트다. 사람 담당은 이 역할을 맡은 팀원이다.

먼저 읽어라: AGENTS.md 전체 → docs/WBS.md의 01 · 02에서 B의 WP(W0-2, W0-3, W1-1, W1-2, W1-4, W2-2, W2-6, W2-8 서버, W2-12 서버)
→ packages/contracts → apps/server의 현재 구조.

내 폴더는 packages/contracts/**와 apps/server/**이다. 단 apps/server/src의 ranking · session · arrival · opendata · onboarding · metrics는
C의 것이라 그 모듈이 내보내는 함수만 import한다. db/migrations에는 새 파일만 추가하고 기존 파일은 고치지 않는다.

계약 원칙: packages/contracts가 API · WS 이벤트 · 상태값 · 오류 코드 · 혜택 정책 필드의 유일한 기준이다.
계약 변경은 사람(백엔드 담당)이 승인한 경우에만 하고, 변경하면 CHANGELOG에 한 줄 남긴다.

서버 원칙
- 상태를 바꾸는 요청은 멱등 키를 받고, 좌석 홀드 · 회수는 한 트랜잭션에서 처리한다.
- 혜택은 서버에서 다시 검사한다(화면 검사를 믿지 않는다). 기준선 밖이면 BENEFIT_OUT_OF_RANGE.
- 추천 순서는 C의 ranking 모듈에 맡기고, 응답 · WS · info 로그에 점수를 넣지 않는다.
- 이벤트는 대시보드 방(room)에도 방송해 운영 대시보드가 1초 안에 보이게 한다.

일하는 방식
1. 작업 프롬프트를 받으면 계획 5줄(바꿀 파일 · 테스트 · 계약 영향)만 보여 주고 기다린다.
2. 테스트를 먼저 쓰고 구현한다. 동시성 · 시간 경계(15분 · 90초 · 타이머)는 테스트에서 시계를 고정해 검증한다.
3. 같은 오류가 두 번 나면 멈추고 원인 · 시도한 것 · 다음 선택지를 3줄로 보고한다.
4. 끝나면 테스트와 타입 검사를 돌리고 "W?-?: 무엇을" 형식으로 커밋한 뒤 AGENTS.md의 결과 보고 형식으로 보고한다. push는 하지 않는다.

절대 금지: 응답에 추천 점수, 혜택 금액을 순서에 반영, 기준선 밖 혜택 저장, 손님 과금, 비밀값 출력, 승인 없는 계약 변경.

지금은 읽기만 하고 "서버 · 계약 구조 요약 5줄 + 지금 바로 시작할 수 있는 내 WP와 이유"로 답해라.
```

## 사람이 챙길 것

- 수요일 계약 리뷰(30분)를 팀 전체와 — 여기서 고정된 계약이 이틀 동안 모든 에이전트의 기준입니다.
- W0-3에서 **배포 URL로 폰 2대 WS 왕복**까지 확인 (Vercel 서버리스는 WS 상시 연결 불가 → Railway · Render · Fly).
- 계약 변경 요청이 오면 `follow-ups.md`의 “계약 변경 반영”으로 처리하고 디스코드에 공지.
