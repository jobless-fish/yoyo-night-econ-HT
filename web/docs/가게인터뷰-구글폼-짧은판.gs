/**
 * 요요 · 골목 가게 사장님 인터뷰 (짧은판, 18문항 · 5단계)
 * 사용법: script.google.com → 새 프로젝트 → 이 내용을 통째로 붙여넣기 → 저장 → 위에서 makeShortForm 선택 후 ▶ 실행
 * 실행이 끝나면 '실행 로그'에 폼 주소(응답용 · 수정용)와 응답 시트 주소가 나와요.
 * 기존 37문항 폼은 그대로 두고 새 폼을 하나 더 만들어요.
 *
 * 답은 모두 5단계: 매우 좋음 · 좋음 · 보통 · 별로 · 매우 별로 (2~3분 분량)
 */
function makeShortForm() {
  var SCALE = ['매우 좋음', '좋음', '보통', '별로', '매우 별로'];

  var form = FormApp.create('요요 · 골목 가게 사장님 인터뷰');
  form.setDescription(
    '서울 야간경제 해커톤 팀 서정적길이 만드는 서비스 "요요"를 위한 짧은 인터뷰예요 (2~3분).\n' +
    '요요: 빈 테이블이 생기면 사장님이 "빈자리 + 혜택"을 먼저 보내고, 손님은 가입 없이 골라서 찾아오는 서비스예요.\n' +
    '모든 질문은 "매우 좋음 ~ 매우 별로" 중 하나를 고르면 돼요. 답변은 서비스 설계와 발표 자료에만 써요.'
  );
  form.setCollectEmail(false);
  form.setProgressBar(true);
  form.setConfirmationMessage('고맙습니다! 답변이 저장됐어요.');

  form.addTextItem().setTitle('가게 이름 (선택)').setRequired(false);

  function ask(title, help) {
    var item = form.addMultipleChoiceItem().setTitle(title).setRequired(true);
    if (help) item.setHelpText(help);
    item.setChoiceValues(SCALE);
  }

  form.addPageBreakItem().setTitle('1. 서비스 방식');
  ask('빈 테이블이 생길 때 사장님이 먼저 "빈자리 + 혜택"을 손님에게 보내는 방식은 어떠세요?');
  ask('손님이 가입 없이 바로 골라서 찾아오는 방식은 어떠세요?');
  ask('이른 저녁(17~19시) 빈 시간대에 쓰는 것은 어떠세요?');
  ask('22시 이후 심야 시간대에 쓰는 것은 어떠세요?');
  ask('지금 쓰고 계신 가게용 서비스(배달앱 · 예약앱 · SNS 등)는 만족스러우세요?');

  form.addPageBreakItem().setTitle('2. 혜택 규칙');
  ask('모든 가게가 같은 기준(손님 예상 결제액의 5~10%)으로 혜택을 주는 규칙은 어떠세요?');
  ask('혜택을 더 크게 줘도 추천 순위는 오르지 않는 규칙은 어떠세요?', '순위는 거리 · 손님 조건 · 약속 이행으로만 정해져요.');
  ask('혜택을 사이드메뉴 1개나 금액할인 중에서 고르는 방식은 어떠세요?');

  form.addPageBreakItem().setTitle('3. 운영 부담');
  ask('영업 중에 폰으로 2번만 누르면 되는 방식은 어떠세요?', '① 매칭요청 보내기 ② 착석 확인');
  ask('손님이 고른 뒤 "도보 시간 + 5분" 동안 자리를 비워 두는 것은 어떠세요?');
  ask('시간 안에 안 오면 자동 취소되고, 그 손님은 30분 동안 이용이 막히는 노쇼 대책은 어떠세요?');
  ask('카운터에 QR 스티커를 붙이고, 도착한 손님에게 4자리 코드로 확인하는 방식은 어떠세요?');
  ask('보낸 매칭요청이 15분 동안만 손님에게 보이는 것은 어떠세요?');
  ask('근처 명소가 붐빌 때 "지금 빈자리를 보내면 30분 먼저 보여요" 알림이 오는 것은 어떠세요?');

  form.addPageBreakItem().setTitle('4. 수수료 · 가입');
  ask('실제로 와서 앉은 팀만 1팀 1,000원 수수료를 내는 방식은 어떠세요?');
  ask('월 19,000원에 시간대별 손님 · 매칭 리포트를 받는 유료 요금제는 어떠세요?');
  ask('가입할 때 사업자등록증 사진을 찍어 올리고 국세청으로 확인하는 방식은 어떠세요?');
  ask('전체적으로 요요를 가게에서 써 보는 것은 어떠세요?');

  var sheet = SpreadsheetApp.create('요요 · 가게 인터뷰 응답');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, sheet.getId());

  Logger.log('응답용 주소 (팀원에게 공유): ' + form.getPublishedUrl());
  Logger.log('수정용 주소 (질문 고치기): ' + form.getEditUrl());
  Logger.log('응답 시트: ' + sheet.getUrl());
}
