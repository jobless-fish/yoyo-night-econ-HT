# 디스코드 팀 봇 설정 — 🧭 다음 작업 · 📊 파트별 진행률 · 🔀 병합 투표

| 봇 | 언제 | 무엇을 | 비용 |
|---|---|---|---|
| 🧭 다음 작업 | **3시간마다 전체 요약**(최근 3시간 커밋이 있을 때만) + 수동 실행. push마다는 `NEXT_TASK_ON_PUSH=on` | 이번 push 요약 → WBS 판단 → 다음 작업 1~3개 + 에이전트용 프롬프트 | Claude 사용료 (세션당 상한 $3) |
| 📊 파트별 진행률 | 30분마다 (12/16 12:00 ~ 12/19 07:30, 새벽 2~8시 쉼) | A~E 진행률 % · 예정 대비 · 지연 WP · 다음 체크포인트까지 남은 시간 | 없음 (GitHub API만) |
| 🔀 병합 심사 | 매시 7분 심사 · 10분마다 집계 | 각자 브랜치 → main 병합 판단 → 디스코드 ✅ · ❌ 투표 → **전원 ✅면 자동 병합** | 새 커밋이 있을 때만 Claude 세션 1개 (상한 $4) |

```text
각자 브랜치에 push ─▶ next-task.yml ─▶ Claude 세션(이번 커밋 마운트) ─▶ next-task.md ─▶ 웹후크 🧭

매시 7분 ─▶ merge-gate.yml (judge)
             ├ 먼저 투표 집계(아래 tally)
             ├ 브랜치마다 main과 비교: 새 커밋 없음 · 이미 심사한 커밋 · CI 진행 중 → 건너뜀
             ├ CI 실패 · main과 충돌 → 🟡 보류 (Claude 안 부름, PR 댓글 + 주인 멘션)
             └ 나머지 후보 → Claude 세션 1개가 diff 심사 → merge-review.json
                  ├ "hold"  → 🟡 보류 (PR 댓글에 할 일)
                  └ "merge" → 디스코드 봇이 5명 멘션 + ✅ ❌ 투표 메시지, PR에 merge-vote 라벨

10분마다 ─▶ merge-gate.yml (tally): merge-vote 라벨 PR마다 ✅ · ❌를 읽음
             ├ 전원 ✅            → main에 병합(투표한 커밋일 때만) → 🧭 봇을 main으로 깨움
             ├ ❌ 하나            → 취소 (같은 커밋은 다시 안 올림)
             ├ 투표 뒤 새 커밋     → 취소 → 다음 정시에 새 커밋으로 다시 심사
             ├ 1시간 지나도 미완    → 안 누른 사람만 다시 멘션 (한 번)
             └ 3시간 지나면        → 만료 → 다음 정시에 다시 심사

30분마다 ─▶ progress.yml ─▶ 커밋 메시지의 WP ID + docs/progress.json ─▶ 웹후크 📊
```

- 봇이 브랜치마다 PR `[병합] A 박은서 · a-frontend → main`을 하나 만들어 상태를 기록합니다(본문 끝 `<!-- merge-gate … -->`). 이 PR은 닫지 말고 브랜치에 계속 push하세요. 병합된 뒤 새 커밋이 오면 새 PR이 열립니다.
- 디스코드 웹후크 URL · 봇 토큰은 Actions만 알고, Claude 에이전트는 모릅니다. 에이전트는 결과 파일만 쓰고 전송 · 병합은 Actions가 합니다.

## 0. 준비물

1. **디스코드 웹후크** (🧭 · 📊) — 채널 설정 → 연동 → 웹후크 → 새 웹후크 → URL 복사. 진행률을 다른 채널로 받으려면 하나 더.
2. **디스코드 봇** (🔀 투표 — 웹후크는 반응을 읽지 못해 봇이 필요합니다)
   1. https://discord.com/developers/applications → New Application → 이름 `요요 병합`.
   2. Bot 탭 → Reset Token → 토큰 복사 (한 번만 보임). Privileged Gateway Intents는 모두 꺼 둬도 됩니다.
   3. OAuth2 → URL Generator → Scopes `bot` → Bot Permissions **View Channels · Send Messages · Embed Links · Add Reactions · Read Message History** → 아래 URL로 서버에 초대.
   4. 디스코드 설정 → 고급 → **개발자 모드** 켜기 → 투표 채널 우클릭 → 채널 ID 복사, 팀원 5명 각각 우클릭 → 사용자 ID 복사.
3. **Anthropic API 키** — Claude Console에서 발급. Managed Agents(베타)를 쓸 수 있는 워크스페이스여야 합니다.
4. **저장소 읽기 전용 토큰** (`BOT_REPO_TOKEN`) — GitHub → Settings → Developer settings → Fine-grained tokens → 이 저장소만, Repository permissions **Contents: Read-only**, 만료 12/20. 에이전트 샌드박스에는 들어가지 않고 Anthropic의 git 프록시가 clone · fetch할 때만 씁니다.
5. (선택) **병합용 토큰** (`MERGE_TOKEN`) — Actions 기본 토큰은 `.github/workflows/`를 바꾸는 브랜치를 병합하지 못합니다. E의 브랜치가 워크플로를 자주 바꾸면 fine-grained 토큰(Contents · Pull requests · Workflows: Read and write)을 만들어 넣으세요. 없으면 그런 병합만 실패로 표시되고 E가 GitHub에서 직접 병합합니다.

## 1. 에이전트 · 환경 만들기 (한 번)

### A. `ant` CLI — 추천 (파일로 관리, 고치면 다시 apply)

`ant` 2.18.0 이상이 필요합니다 (`ant --version`).

```bash
ant auth login   # 또는 ANTHROPIC_API_KEY 설정
```

```bash
ant apply --dry-run -v agents/next-task/agent.md agents/merge-judge/agent.md environments/team-bot.yaml
```

```bash
ant apply agents/next-task/agent.md agents/merge-judge/agent.md environments/team-bot.yaml
```

```bash
jq '.resources' claude-lock.json
```

`agent_…` 두 개와 `env_…` 하나를 2단계의 Variables에 넣고, `claude-lock.json`은 커밋합니다. 판단 규칙을 고치려면 `agents/*/agent.md`를 고치고 다시 `ant apply` — 에이전트 새 버전이 생기고 다음 세션부터 적용됩니다.

### B. Console 화면

Agents → Create에서 두 번 만듭니다. YAML 칸에 아래를 넣고 `name` · `system`만 바꿉니다. 화면의 effort 기본값 `low` → **`medium`**.

```yaml
name: yoyo-next-task          # 두 번째는 yoyo-merge-judge
model:
  id: claude-opus-5-5
  effort: medium
system: |
  (agents/next-task/agent.md 또는 agents/merge-judge/agent.md의 --- 아래 본문을 두 칸 들여써서 붙여넣기)
tools:
  - type: agent_toolset_20260401
    default_config:
      permission_policy:
        type: auto
    configs:
      - name: web_fetch
        enabled: false
      - name: web_search
        enabled: false
mcp_servers: []
skills: []
```

환경은 Environments → Create 한 개: 이름 `yoyo-team-bot` · cloud · networking **limited** · package managers **off**. Console에서 만든 것은 나중에 `ant apply`로 넘겨받을 수 없으니 둘 중 한 방법만 씁니다.

## 2. GitHub 설정

### Settings → Actions → General

- Workflow permissions: **Read and write permissions**
- **Allow GitHub Actions to create and approve pull requests** 체크 — 봇이 `[병합]` PR을 만들 때 필요

### Settings → Rules(또는 Branches) → main 보호 (선택이지만 추천)

- 켤 것: Require a pull request before merging(**승인 수 0**), Block force pushes, (CI가 생기면) Require status checks — CI 잡.
- 켜지 말 것: **Required approvals 1 이상** · Require review from Code Owners — 켜면 봇이 병합하지 못합니다(투표가 승인 역할).

### Settings → Secrets and variables → Actions

**Secrets**

| 이름 | 값 | 쓰는 봇 |
|---|---|---|
| `ANTHROPIC_API_KEY` | Anthropic API 키 | 🧭 🔀 |
| `BOT_REPO_TOKEN` | 저장소 읽기 전용 토큰 | 🧭 🔀 |
| `DISCORD_WEBHOOK_URL` | 디스코드 웹후크 URL | 🧭 📊 |
| `DISCORD_PROGRESS_WEBHOOK_URL` | (선택) 진행률 전용 채널 웹후크 — 없으면 위 URL로 | 📊 |
| `DISCORD_BOT_TOKEN` | 디스코드 봇 토큰 | 🔀 |
| `MERGE_TOKEN` | (선택) 워크플로 파일까지 병합할 토큰 | 🔀 |

**Variables**

| 이름 | 값 | 쓰는 봇 |
|---|---|---|
| `NEXT_TASK_AGENT_ID` | `agent_…` (yoyo-next-task) | 🧭 |
| `MERGE_JUDGE_AGENT_ID` | `agent_…` (yoyo-merge-judge) | 🔀 |
| `BOT_ENVIRONMENT_ID` | `env_…` (yoyo-team-bot, 둘이 같이 씀) | 🧭 🔀 |
| `DISCORD_VOTE_CHANNEL_ID` | 투표 채널 ID | 🔀 |
| `MERGE_VOTERS` | `A=사용자ID,B=사용자ID,C=…,D=…,E=…` — 이 사람들 **전원 ✅**여야 병합 | 🔀 |
| `CONSOLE_WORKSPACE` | (선택) 세션 기록 링크용 Console 워크스페이스 ID, 기본 `default` | 🧭 🔀 |
| `NEXT_TASK_BUDGET_CENTS` · `MERGE_BUDGET_CENTS` | (선택) 세션당 상한, 센트 단위 정수 문자열. 기본 `300` · `400` | 🧭 🔀 |
| `NEXT_TASK_MAX_ITERATIONS` | (선택) outcome 채점 반복, 기본 `2` | 🧭 |
| `NEXT_TASK_ON_PUSH` | (선택) `on`이면 push마다 🧭도 돎. 기본(없음)은 3시간 정기 요약 + 수동만 | 🧭 |
| `NEXT_TASK_AFTER_MERGE` | (선택) `on`이면 병합 뒤 🧭를 깨움. 기본은 안 깨움 | 🔀 |

사용자 ID는 비밀은 아니지만 저장소에 두지 않으려고 Variables에 넣습니다. 봇 설정이 하나라도 비어 있으면 🔀는 "건너뜀"만 찍고 끝나니(실패 아님), 준비되는 대로 넣으면 됩니다.

## 3. 파일 넣기 · 브랜치 이름 맞추기

1. 이 묶음을 저장소 루트에 그대로 복사해 **main에 첫 커밋**으로 올립니다. schedule(📊 · 🔀)은 **기본 브랜치에 있는 워크플로만** 돕니다.

```text
.github/workflows/next-task.yml   .github/workflows/progress.yml   .github/workflows/merge-gate.yml
scripts/team-bot/                 agents/next-task/  agents/merge-judge/   environments/team-bot.yaml
docs/WBS.md  docs/progress.json  docs/team.json  docs/prompts/  docs/team-bot-setup.md
AGENTS.md  CLAUDE.md  .claude/settings.json  .gitignore
```

2. **브랜치는 역할별로** `a-frontend` · `b-backend` · `c-data` · `d-design` · `e-pm`입니다(`docs/team.json`의 `branch`). 이름을 바꾸면 GitHub 브랜치와 `docs/team.json`을 같이 바꿉니다. 브랜치가 main보다 먼저 만들어졌다면 main 첫 커밋 뒤에 각 브랜치에서 `git merge origin/main`을 한 번 해 두세요.

## 4. 시험

1. Actions → **progress** → Run workflow (force 체크) → 디스코드에 📊가 오는지.
2. Actions → **next-task** → Run workflow (main) → 디스코드에 🧭가 오는지. 실행 로그 첫 줄의 '기록' 링크로 세션을 Console에서 볼 수 있습니다.
3. 아무 브랜치에 `W0-1: 봇 시험` 커밋을 push → Actions → **merge-gate** → Run workflow (mode `judge`) → 디스코드에 🔀 투표가 오는지 → 5명이 ✅ → 10분 안에 병합되는지. 시험이 싫으면 한 명이 ❌로 취소.
4. 로컬에서 (API 호출 없음, GitHub · 디스코드는 가짜 서버로):

```bash
cd scripts/team-bot && npm ci && npm test
```

```bash
cd scripts/team-bot && node progress.ts
```

## 병합 심사 규칙

| 상황 | 결과 |
|---|---|
| 브랜치가 main과 같음 / 이미 심사한 커밋(보류 · 반대 · 병합됨) | 건너뜀 — 새 커밋이 오면 다시 |
| CI 진행 중 (봇 잡 next-task · merge-gate · progress는 제외) | 다음 정시에 |
| CI 실패 · main과 충돌 | 🟡 보류 (Claude 안 부름) |
| Claude가 '하지 말 것' 위반 · 비밀값 · 남의 폴더 · 계약 무단 변경 · 기존 마이그레이션 수정 · main을 깰 코드 발견 | 🟡 보류 + PR 댓글에 파일:줄과 할 일 |
| 그 밖 (미완성이어도 main을 깨지 않으면) | 🔀 투표 |
| CP3(토 03:00, `docs/team.json`의 `freezeAfter`) 이후 | 시연을 막는 수정 · 시연 데이터 · 문서만 투표 |
| **토 05:30 이후** (`docs/team.json`의 `mergeUntil`) | 심사 · 병합을 멈추고 열린 투표를 모두 취소 — 대회 규정상 07:00 제출 뒤 코드 · 배포를 바꾸면 실격이라 최종 배포 고정(05:30)에 맞춤 |

- 같은 커밋을 다시 심사하려면 Actions → merge-gate → Run workflow에서 mode `judge`, branch에 브랜치 이름.
- 심사 기준은 `agents/merge-judge/agent.md`, 채점 기준은 `scripts/team-bot/gate.ts`의 `JUDGE_RUBRIC`.
- 투표 시간 · 다시 부르는 시간 · 동결 체크포인트는 `docs/team.json`의 `vote` · `freezeAfter`.

## 진행률 계산 규칙

| 단계 | % | GitHub에서 보이는 것 |
|---|---|---|
| 대기 | 0 | WP ID가 들어간 커밋 없음 |
| 작업 중 | 30 | 누군가의 브랜치에 `W1-4: …` 커밋 (main에는 아직 없음) |
| 병합 투표 | 60 | 그 브랜치의 병합 투표가 진행 중 |
| main 반영 | 80 | `W1-4` 커밋이 main에 들어감 |
| 완료 | 100 | `W1-4: 완료 …`(또는 `done`) 커밋이 main에 들어감 |
| 수동 | 적은 값 | `docs/progress.json`의 `manual` — GitHub 값보다 우선 |

- 파트 % = 내 WP들의 (에이전트 + 사람 시간) 가중 평균. 공동 WP(W2-4 · W2-8 · W2-10 · W2-12)는 반씩, 선택 WP(W2-P1)는 % 계산에서 뺍니다. WBS 2-2의 1인별 부담과 같은 방식입니다.
- **예정** = `docs/progress.json`의 `windows`(WP 묶음별 시작 · 마감)로 계산한 "지금쯤 끝났어야 할 비율". W0 마감(목 10:00)은 WBS에 없어 임의로 정한 값이니 팀에 맞게 고치세요.
- 마감이 지났는데 100%가 아닌 WP는 **⚠ 지연** 목록에 나옵니다. 예정보다 15%p 넘게 뒤처지면 빨간색.
- WP ID는 `W1-4` · `w1-4` · `W2_P1` 모두 인식하고 `W1-1`과 `W1-10`을 구분합니다.

## 비용과 한도

- 🧭는 push마다 Opus 5.5 세션 1개 — 토큰 + 세션 실행 시간이 과금되고, outcome 채점이 최대 2회 고치게 해 그만큼 늘어납니다. 세션당 `$3` 상한(`budget`)에 닿으면 세션이 멈추고 그때까지의 결과를 보냅니다. 같은 브랜치에 새 push가 오면 이전 실행과 세션을 멈춥니다(이미 쓴 만큼은 과금).
- 🔀 심사는 **새 커밋이 있고 CI를 통과한 브랜치가 있을 때만** 매시 세션 1개(후보 전부를 한 세션에서), 상한 `$4`, outcome 채점 1회. 집계(10분마다)는 LLM을 쓰지 않습니다.
- 5명이 자주 push하면 🧭가 가장 많이 듭니다. 줄이는 법: ① 에이전트는 push하지 않고 사람이 검토 후 push(AGENTS.md 규칙) ② `NEXT_TASK_MAX_ITERATIONS=1` ③ `NEXT_TASK_ON_PUSH=off` — 병합 뒤에만 🧭.
- **async tools를 켜 두었습니다**(`async_tools: enabled`). 에이전트가 도구 호출을 기다리지 않고 이어서 일할 수 있어 빨라지지만 실행 시간 · 토큰이 조금 늘 수 있습니다. 끄려면 해당 워크플로의 마지막 단계 env에 `ASYNC_TOOLS: disabled`. 이 설정을 지원하지 않으면 스크립트가 알아서 끄고 다시 만듭니다.
- 세션 기록은 지울 때까지 Anthropic Console에 남습니다. 해커톤이 끝나면 Console에서 정리하세요.
- private 저장소면 Actions 무료 분량이 줄어듭니다: 📊 3일간 약 150분, 🔀 집계 10분마다 1분씩 하루 약 150분. public이면 무료.

## 문제 해결

| 증상 | 확인 |
|---|---|
| 진행률이 계속 0% | 커밋 메시지가 `W1-4: …`로 시작하지 않음 |
| 📊 · 🔀가 안 돎 | 워크플로가 main에 있는지, `docs/progress.json`의 `active` · `quiet` 시간인지(🔀 심사만 쉼, 집계는 계속). GitHub schedule은 몇 분~십여 분 늦을 수 있음 |
| 🔀 "건너뜁니다" 로그만 | `DISCORD_BOT_TOKEN` · `DISCORD_VOTE_CHANNEL_ID` · `MERGE_VOTERS` 중 빈 것 |
| 🔀 "브랜치 없음" | `docs/team.json`의 `branch`가 GitHub 브랜치 이름과 다름 |
| 🔀 PR을 못 만듦 (403) | Actions → General의 "Allow GitHub Actions to create and approve pull requests" |
| 🔀 전원 ✅인데 병합 실패 | 디스코드 답글의 이유 — 보호 규칙의 승인 수, 필수 체크 실패, 워크플로 파일 변경(`MERGE_TOKEN`) |
| 🔀 투표 메시지가 안 옴 · Discord 403 | 봇이 그 채널을 볼 수 있는지, 권한 5개(View · Send · Embed · Add Reactions · Read History) |
| 🧭 · 🔀 결과가 엉뚱함 | `agents/*/agent.md`(판단 규칙)나 `RUBRIC` · `JUDGE_RUBRIC`(채점 기준)을 고침. 실행 로그의 '기록' 링크로 세션 확인 |
| 디스코드 429 | 자동으로 기다렸다 재전송 |
