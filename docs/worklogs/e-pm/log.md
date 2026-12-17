# E 이어진 · 작업 로그

역할 브랜치 `e-pm` · [역할 인수인계](../../handoffs/2026-12-17/E-pm.md)

이 파일에 최근 기록을 추가하고, 이 파일의 변경을 `main` 병합 PR에 포함합니다. 기존 기록은 남겨두고 비밀값·개인정보는 기록에서 제외합니다.

## 2026-12-17 KST · 시작 기록 · W0-1·7 / W1-11 / W2-9

- 변경 · 초기 설계는 PR #2로 main에 반영됐다. PR #8에서 시연 매칭·가입 자동검증, 카카오맵·내 위치, 운영 피드와 Visant 참고 자료를 정리했다.
- 근거 · [`393a256`](https://github.com/jobless-fish/yoyo-night-econ-HT/commit/393a256) · [통합 PR #8](https://github.com/jobless-fish/yoyo-night-econ-HT/pull/8)
- 자동검증 · PR #8의 393a256에서 타입 검사와 기존 Playwright 9개 통과 이력, GitHub 푸시·PR CI 통과 확인.
- 실기기 · AWS 배포에서 두 폰 검증 결과는 확인 대기.
- 배포 · 실제 배포 커밋·심사용 URL·HTTPS/WSS 및 부하 결과는 확인 대기.
- 계약 · PR #8의 수락·도착·가입 계약에 대한 B 승인 결과 확인 대기.
- 다음 작업 · 실제 배포 커밋, URL, HTTPS·WSS·카카오맵·두 폰·동시접속 결과와 실패 원인을 모아 PR 로그를 검토한다. 세부 의존관계는 역할 인수인계를 참조.

## 다음부터 추가할 기록 형식

```md
## YYYY-MM-DD HH:MM KST · WP · 작업 제목
- 상태 · 구현 / 자동검증 / 실기기 / 배포 / 차단 중 해당 항목과 결과
- 변경 · 파일 경로와 변경 요약
- 근거 · 관련 커밋 SHA 또는 PR·CI 링크
- 테스트 · 실행 명령과 결과, 미실행 항목과 사유
- 실기기·배포 · 실제 확인 내용, 환경/브라우저/기기, URL 및 배포 SHA(해당 시)
- 계약 · 영향과 B 승인·관련 리뷰 링크(해당 시)
- 남은 일 · 차단 요인, 필요한 담당자와 다음 작업
```

## 2026-12-17 10:34 KST · W1-8 · Vercel 시연판의 손님 지도·매칭 카드 이식

- 상태 · 구현 및 로컬 자동검증. 실제 심사용 주소와 실기기 검증 대기.
- 변경 · `apps/web/src/main.ts`와 `guest-offers.css`에 가로 카드, 이전·다음, 목록 전환 추가. `seongsu-map.ts`에서 핀과 카드 선택을 연결하고, 지도 미지원 시 기존 목록을 제공.
- 출처 · [Vercel 시연판 8f1d7d7](https://github.com/jobless-fish/yoyo-night-econ-HT/tree/8f1d7d7), [D 하단 카드 기준](https://github.com/jobless-fish/yoyo-night-econ-HT/blob/0ad76f7/docs/ux/map-bottom-card.md). 음식 아이콘은 [Microsoft Fluent Emoji의 Cooked Rice 3D](https://github.com/microsoft/fluentui-emoji/tree/main/assets/Cooked%20rice/3D) 동일 원본이며, `apps/web/src/assets/fluent-emoji-LICENSE.txt`를 포함. 이미지는 Vite 인라인 자산으로 서빙.
- 검증 · `npm run typecheck` 통과. 카카오맵 SDK 스텁과 Chromium에서 기존 Playwright 9개 통과. 추가 브라우저 검증에서 가로 카드 2개, 핀↔카드 상태, 목록·인원 필터, 화면 가로 넘침 없음 확인.
- 계약 · API·WS 변경 없음. 분류·도보 시간·잔여 좌석 수가 스냅샷에 없어 공용 음식 아이콘과 현재 계약 필드 사용.
- 남은 일 · A·D 화면 검토, 심사용 주소에서 실제 카카오맵·두 기기 검증. GitHub 게시 전 PM 및 역할 브랜치 규칙 확인.
