# 요요 · 2026 서울 야간경제 활성화 해커톤 본선

사장님이 빈 테이블에 기준 혜택을 걸어 매칭요청을 보내면, 근처 손님이 가입 없이 골라서 가는 심야 골목 매칭 PWA입니다.

## 12월 17일 작업 현황

- `main` `c38b4bd`에 시스템 설계, CI, 역할 브랜치와 서버·DB·웹 초기 구조가 반영됐습니다.
- [통합 PR #8](https://github.com/jobless-fish/yoyo-night-econ-HT/pull/8)의 확인 기준 `393a256`에서 발행 → 수락 → QR 도착 → 착석 → 쿠폰·운영 피드 자동 갱신, 사장님 등록 → 발행이 자동검증을 통과했습니다. 타입 검사, Playwright 9개, GitHub 푸시·PR CI 통과 이력이 있습니다.
- B의 API 계약 승인 및 `main` 병합은 별도 절차입니다. AWS 배포, 실제 카카오맵, 두 폰과 동시 접속 50명 검증의 결과는 아직 기록 대기입니다.

| WBS | 평균 진척률 | 남은 우선 작업 |
| --- | ---: | --- |
| W0 기반 | 61.1% | 계약 승인, AWS·WSS, 열린데이터 실응답 재확인, UX·대본 합의 |
| W1 핵심 매칭 | 50.0% | 두 폰 실기기, 콜·90초 역제안, 도착·세션 예외, 운영 KPI |
| W2 심사 준비 | 20.8% | 0건 안전망·행사 QR·혼잡, 심사 모드·50명 부하, 리허설·제출물 |
| 전체 | **42.4%** | 배포·실기기 검증과 예선 필수 시연 확보 |

평균 진척률은 WBS 산출물 확인율과 완료 기준 충족률을 같은 비중으로 평균한 팀 보고서 지표입니다. 산출물 확인 23/33, 완료 기준 충족 5/33이며 선택 과제 W2-P1은 제외했습니다. 팀 봇의 병합 단계 점수와 실기기 완료 표기는 별도입니다.

## 마감 · KST

- 12/17 17:30 KST CP0 · 배포 주소에서 두 폰으로 발행 → 수락 → 시연 매장 QR → 착석. 손님 쿠폰·운영 피드 자동 갱신, 현재 위치, 사장님 등록 후 발행 확인.
- 12/18 19:00 CP1 · 초기안·예선 필수 장면과 혜택 기준선. 23:00 CP2 · 기능 동결과 리허설.
- 12/19 03:00 CP3 · 코드 동결과 심사 모드·시드 리셋·오프라인 백업 점검. 05:30 배포 고정, 07:00 시연 URL·발표 PDF·데모 영상·저장소 제출.

시연 제안은 팀 AWS에 요요를 분리 배포하고 웹·REST·WSS를 동일 HTTPS 도메인에 두는 구성입니다. 기존 iwinv 서비스는 계속 운영합니다.

## 각 역할의 첫 문서와 작업 로그

| 역할 | 인수인계 | 누적 기록 |
| --- | --- | --- |
| A 박은서 | [A 인수인계](https://github.com/jobless-fish/yoyo-night-econ-HT/blob/a-frontend/docs/handoffs/2026-12-17/A-frontend.md) | [A log.md](https://github.com/jobless-fish/yoyo-night-econ-HT/blob/a-frontend/docs/worklogs/a-frontend/log.md) |
| B 김형준 | [B 인수인계](https://github.com/jobless-fish/yoyo-night-econ-HT/blob/b-backend/docs/handoffs/2026-12-17/B-backend.md) | [B log.md](https://github.com/jobless-fish/yoyo-night-econ-HT/blob/b-backend/docs/worklogs/b-backend/log.md) |
| C 박준범 | [C 인수인계](https://github.com/jobless-fish/yoyo-night-econ-HT/blob/c-data/docs/handoffs/2026-12-17/C-data.md) | [C log.md](https://github.com/jobless-fish/yoyo-night-econ-HT/blob/c-data/docs/worklogs/c-data/log.md) |
| D 류지예 | [D 인수인계](https://github.com/jobless-fish/yoyo-night-econ-HT/blob/d-design/docs/handoffs/2026-12-17/D-design.md) | [D log.md](https://github.com/jobless-fish/yoyo-night-econ-HT/blob/d-design/docs/worklogs/d-design/log.md) |
| E 이어진 | [E 인수인계](docs/handoffs/2026-12-17/E-pm.md) | [E log.md](docs/worklogs/e-pm/log.md) |

팀원과 각 AI는 역할 브랜치의 `log.md`에 WP별 구현, 커밋, 테스트, 실기기·배포, 계약 검토, 차단 사항과 다음 담당자를 누적합니다. `main`으로 보낼 PR에는 로그 변경을 포함하고 PR 설명에 경로를 적습니다. PM의 AI는 병합 전에 PR diff와 로그의 변경 파일·검증·계약 승인·후속 담당자를 대조하고, 병합 뒤 `main`의 역할별 경로에서 이력을 확인합니다.

[AGENTS.md](AGENTS.md) · [WBS v5](docs/WBS.md) · [요구사항](docs/requirements.md) · [팀 설정](docs/team.json)
