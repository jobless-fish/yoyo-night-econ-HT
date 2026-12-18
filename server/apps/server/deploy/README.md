# 요요 AWS 배포 (W0-3 · W2-6)

EC2 한 대에 Docker로 `Caddy(HTTPS·WSS) → app(웹·REST·WS 한 프로세스) → Postgres`를 올린다.
심사 URL 하나(`https://<도메인>`)에서 웹·REST·WSS가 모두 같은 오리진이라 CORS·쿠키 문제가 없다. 기존 iwinv 서비스는 건드리지 않는다.

## 준비 (E · B)

1. EC2: Ubuntu 24.04, t3.small 이상(로컬 측정에서 3컨테이너 합계 약 200MB), 보안 그룹 인바운드 22(팀 IP만) · 80 · 443.
2. 탄력적 IP를 붙이고 심사용 도메인 A 레코드를 그 IP로. DNS가 먼저 맞아야 Caddy가 인증서를 받는다.
3. Docker 설치: `curl -fsSL https://get.docker.com | sh`
4. 카카오 개발자 콘솔 → 앱 → 플랫폼 → Web 사이트 도메인에 `https://<도메인>` 추가 (A · E).

## 배포

```bash
git clone https://github.com/jobless-fish/yoyo-night-econ-HT.git && cd yoyo-night-econ-HT
git checkout <배포할 커밋>
cp apps/server/deploy/.env.example apps/server/deploy/.env   # 값 채우기 — 커밋 금지
docker compose -f apps/server/deploy/compose.yaml --env-file apps/server/deploy/.env up -d --build
docker compose -f apps/server/deploy/compose.yaml --env-file apps/server/deploy/.env ps   # 셋 다 Up, app healthy
```

- 서버는 `YOYO_PUBLIC_DEMO=1`, HTTPS `PUBLIC_ORIGIN`, 32바이트 이상 `YOYO_SESSION_KEY`가 없으면 외부 바인딩을 거부한다. compose가 셋 다 넣는다.
- `VITE_KAKAO_MAP_JS_KEY`는 웹 빌드 때 들어가므로 바꾸면 `--build`로 다시 올린다.
- DB는 새 볼륨일 때만 `initdb/10-yoyo.sh`가 `db/migrations/*.sql` → `db/seed.sql` → 시연 매장 테이블 3개 순으로 넣는다.

## yoyo-vercel-app 화면 (v.<도메인>)

`yoyo-vercel-app` 브랜치(별도 Vite 앱)를 `https://v.<도메인>`에서 같이 띄운다. main의 `/api`와 안 겹치게 오리진을 나눴다.
`vapp/server.mjs`가 정적 파일, `/api/open/*`(그 브랜치의 Vercel 함수), `/api/*` → vercel.json과 같은 jaricall Lambda 프록시를 맡는다.

```bash
git fetch origin && git archive origin/yoyo-vercel-app | ssh ubuntu@<IP> 'rm -rf ~/yoyo-v && mkdir ~/yoyo-v && tar -x -C ~/yoyo-v'
```

## 검증

```bash
npm ci
node apps/server/scripts/smoke.ts https://<도메인> --clients 50          # 읽기만
node apps/server/scripts/smoke.ts https://<도메인> --clients 50 --write  # 발행 → 50명 WS 갱신 → 수락 (시연 데이터에 1건 남음)
```

health · 웹 4개 화면 로그인 없이 · REST · 다른 Origin WS 거절 · WSS 동시 연결 · 발행/수락 WS 지연(p95 < 1초)을 확인한다.
두 폰 확인은 그다음: 폰 A 사장님 발행 → 폰 B 손님 수락 · 시연 매장 QR → 폰 A 착석, 손님 쿠폰 · 운영 피드가 새로고침 없이 갱신.

## 운영

| 할 일 | 명령 (`C="docker compose -f apps/server/deploy/compose.yaml --env-file apps/server/deploy/.env"`) |
|---|---|
| 새 커밋 배포 | `git pull && $C up -d --build app` |
| 로그 | `$C logs -f app` |
| 시드 초기화 (DB만 지움, 인증서 유지) | `$C rm -sf db && docker volume rm yoyo_pgdata && $C up -d && $C restart app` |
| 배포 고정 (12/19 05:30) | 배포한 커밋 SHA를 로그에 남기고, 그 뒤 `git pull` · `up --build` 금지 |
