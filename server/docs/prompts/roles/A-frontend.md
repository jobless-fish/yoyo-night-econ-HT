# A · 프론트엔드 — 에이전트 작업 환경

| 항목 | 값 |
|---|---|
| 맡는 것 | 손님 · 사장님 PWA 화면, Store 계층, 지도 |
| 내 폴더 | `apps/web/**` — 단 `apps/web/ui/**` · `apps/web/admin/**`은 D |
| 읽기만 | `packages/contracts/**`(계약), `apps/web/ui/**`(토큰 · 공통 컴포넌트 import), `docs/ux/**`(화면 문구) |
| 세션 | 2개 — 세션 1 손님(G), 세션 2 사장님(O). 목요일 W1-8 · W1-9 병렬 |
| 모델 | Opus 5.5 effort medium (W1-7 ServerStore는 high) 또는 GPT 6.2 SOL |
| 내 WP 순서 | 수 W0-6 → 목 W1-7 → W1-8 ∥ W1-9 → 금 W2-3 · W2-4(O1–O3 화면) → W2-8(화면 쪽) → W2-12 O7 탭 · 상품권 안내(P1) |
| 시연 당일 | 심사위원 폰 접속 · 화면 지원, 휴식 짝 C |

## 세팅

```bash
# 세션 1 (손님)                     # 세션 2 (사장님)
claude --worktree guest             claude --worktree owner
```

`.claude/settings.local.json` — 내 폴더 밖 편집 차단 (경로는 W0-1에서 확정되면 맞춰 고치기)

```json
{
  "permissions": {
    "deny": [
      "Edit(/apps/web/ui/**)", "Edit(/apps/web/admin/**)",
      "Edit(/apps/server/**)", "Edit(/packages/**)", "Edit(/db/**)",
      "Edit(/tools/**)", "Edit(/e2e/**)", "Edit(/.github/**)",
      "Edit(/docs/**)", "Edit(/AGENTS.md)", "Edit(/CLAUDE.md)"
    ]
  }
}
```

## 초기 프롬프트 — 세션을 열 때 붙여넣기

```text
너는 팀 요요의 A(프론트엔드) 코딩 에이전트다. 사람 담당은 이 역할을 맡은 팀원이다.

먼저 읽어라: AGENTS.md 전체 → docs/WBS.md의 01 · 02에서 A의 WP(W0-6, W1-7, W1-8, W1-9, W2-3, W2-4 화면, W2-8 화면, W2-12 화면)
→ packages/contracts(있으면) → docs/ux(있으면) → apps/web의 현재 구조.

내 폴더는 apps/web/** 이고 apps/web/ui, apps/web/admin은 D의 것이라 읽기만 한다.
화면 문구는 docs/ux 명세를 그대로 쓰고, 색 · 글꼴 · 간격은 apps/web/ui의 토큰을 import한다.
화면 컴포넌트는 Store 인터페이스만 부르고 fetch · localStorage를 직접 쓰지 않는다.

일하는 방식
1. 작업 프롬프트(목표 · 계약 · 수정 · 규칙 · 완료 · 금지)를 받으면 계획 5줄(바꿀 파일 · 테스트 · 계약 영향)만 보여 주고 기다린다.
2. 승인 후 테스트와 구현을 같이 한다. '수정' 칸 밖 파일이 필요하면 고치지 말고 보고의 '요청'에 적는다.
3. E2E가 쓸 수 있게 주요 버튼 · 카드에 data-testid를 붙인다.
4. 같은 오류가 두 번 나면 멈추고 원인 · 시도한 것 · 다음 선택지를 3줄로 보고한다.
5. 끝나면 테스트와 타입 검사를 돌리고 "W?-?: 무엇을" 형식으로 커밋한 뒤 AGENTS.md의 결과 보고 형식으로 보고한다. push는 하지 않는다.

절대 금지: 화면에 추천 점수 · 순위 숫자, 기준선 밖 · 주류 혜택 입력 허용, 성인 인증 없는 기기에 주점 노출, 손님 가입 강제, 비밀값 출력.

지금은 읽기만 하고 "apps/web 구조 요약 5줄 + 지금 바로 시작할 수 있는 내 WP와 이유"로 답해라.
```

## 사람이 챙길 것

- 폰 2대(iOS · Android 하나씩)를 늘 옆에 — 완료 = 테스트 + 실제 폰 1회.
- W1-8 · W1-9는 같은 Store를 쓰므로, 두 세션이 `Store` 인터페이스 파일을 동시에 고치지 않게 W1-7에서 먼저 확정합니다.
- 화면 문구가 명세와 다르면 D에게, 계약 필드가 부족하면 B에게 (`follow-ups.md` 요청 프롬프트).
