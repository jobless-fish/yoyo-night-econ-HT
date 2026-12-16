@AGENTS.md

## Claude Code에서만

- 모델 · effort: `/model`에서 Opus 5.5, `/effort medium` 이상. 계약 · 동시성 · 인증 · 추천 규칙 작업은 `/effort high`.
- 두 번째 세션은 다른 worktree에서: `claude --worktree W1-9` (저장소에 커밋이 하나 이상 있어야 함).
- 여러 파일을 바꾸는 작업은 plan 모드(Shift+Tab 또는 `/plan`)로 계획부터 받습니다.
- 내 역할의 금지 폴더는 `.claude/settings.local.json`에 둡니다 — `docs/prompts/roles/`의 내 역할 파일 참고.
- 프롬프트 모음: `docs/prompts/README.md`
