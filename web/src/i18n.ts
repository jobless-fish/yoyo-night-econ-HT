// 손님 웹 다국어: 화면의 한국어 문구를 그대로 두고, 고른 언어로 바꿔 보여 준다.
// React가 그린 글자(텍스트 노드·placeholder·aria-label)를 MutationObserver로 따라가며 바꾸고,
// 한국어로 돌아오면 원래 글자를 되살린다. 번역은 사람이 다듬은 사전 + 숫자·이름이 들어간 문장 패턴.
export type Lang = 'ko' | 'en' | 'zh' | 'ja';
export const LANGS: { id: Lang; label: string; sub: string }[] = [
  { id: 'ko', label: '한국어', sub: 'Korean' }, { id: 'en', label: 'English', sub: '영어' }, { id: 'zh', label: '中文 (简体)', sub: 'Chinese · 중국어' }, { id: 'ja', label: '日本語', sub: 'Japanese · 일본어' },
];
type T3 = [string, string, string];
const IX: Record<Exclude<Lang, 'ko'>, number> = { en: 0, zh: 1, ja: 2 };

// ── 문장·버튼 사전 (ko → [en, zh, ja]) ──
const D: Record<string, T3> = {
  // 하단 탭 · 공통
  '홈': ['Home', '首页', 'ホーム'], '제안하기': ['Request', '发出请求', 'リクエスト'], '내 주변': ['Nearby', '附近', '周辺'], '설정': ['Settings', '设置', '設定'],
  '요요': ['Yoyo', 'Yoyo', 'Yoyo'], '뒤로': ['Back', '返回', '戻る'], '닫기': ['Close', '关闭', '閉じる'], '확인': ['OK', '确认', 'OK'], '알림': ['Notice', '提示', 'お知らせ'],
  '나눠 앉아도 OK': ['OK to sit separately', '可以分开坐', '分かれて座ってもOK'],
  '테이블이 떨어져 있어도 일행이 나눠 앉을 수 있어요. 켜면 4명+4명처럼 나눠 앉는 자리도 보여 줘요.': ['Your group can split across separate tables. Turn on to also see seats like 4 + 4.', '桌子分开也能分开坐。开启后也会显示4人+4人这样分开坐的座位。', 'テーブルが離れていても分かれて座れます。オンにすると4名+4名のような席も表示します。'],
  '따로': ['separate tables', '分开的桌', '別々の席'],
  '선택됨': ['Selected', '已选择', '選択中'], '선택': ['Select', '选择', '選択'], '사용': ['Use', '使用', '使用'], '접기': ['Collapse', '收起', '閉じる'], '예시': ['Example', '示例', '例'], '(예시)': ['(example)', '（示例）', '（例）'], '· 예시': ['· example', '· 示例', '· 例'],
  '알겠어요': ['Got it', '知道了', 'わかりました'], '처음으로': ['Back to start', '返回首页', '最初に戻る'], '안내': ['Info', '说明', '案内'], '전체': ['All', '全部', 'すべて'], '지금': ['Now', '现在', '今'],
  // 첫 화면 권한 안내
  '요요 앱': ['Yoyo app', 'Yoyo 应用', 'Yoyoアプリ'], '접근 권한 안내': ['Permissions', '权限说明', 'アクセス権限のご案内'],
  '필요한 권한을 확인해 주세요.': ['Please review the permissions below.', '请确认所需权限。', '必要な権限をご確認ください。'],
  '선택 권한은 허용하지 않아도 요요를 쓸 수 있어요.': ['You can use Yoyo without the optional ones.', '不开启可选权限也能使用 Yoyo。', '任意の権限は許可しなくてもYoyoを使えます。'],
  '일부 기능은 쓰는 순간에 한 번 더 물어봐요.': ['Some features will ask again when you use them.', '部分功能会在使用时再次询问。', '一部の機能は使うときにもう一度確認します。'],
  '알림 권한': ['Notifications', '通知权限', '通知'], '(선택)': ['(optional)', '（可选）', '（任意）'],
  '자리가 잡혔을 때, 남은 시간 알림': ['When your seat is held, and time left', '座位保留成功和剩余时间提醒', '席が確保されたとき・残り時間のお知らせ'],
  '사장님이 보낸 콜 제안 도착': ['Offers sent by shop owners', '店主发来的推荐', 'お店からの提案が届いたとき'],
  '위치 권한, 위치기반서비스 이용약관': ['Location & location-based service terms', '位置权限与位置服务条款', '位置情報・位置情報サービス利用規約'],
  '내 주변 빈자리 가게 찾기': ['Find shops with free seats near you', '查找附近有空位的店', '近くの空席があるお店を探す'],
  '가게까지 걸어서 걸리는 시간 계산': ['Walking time to the shop', '计算步行到店时间', 'お店までの徒歩時間を計算'],
  '도착 인증 때 가게 근처인지 확인': ['Check you are at the shop on arrival', '到店验证时确认是否在店附近', '到着確認のときにお店の近くか確認'],
  '카메라 · 사진': ['Camera · Photos', '相机 · 照片', 'カメラ・写真'], '가게에 도착해서 QR 찍기': ['Scan the shop QR when you arrive', '到店后扫描二维码', 'お店に着いたらQRを読み取る'],
  '위치 권한 설정 및 이용 동의': ['Location settings & consent', '位置权限设置与同意', '位置情報の設定と同意'], '위치 서비스': ['Location services', '定位服务', '位置情報サービス'],
  '휴대폰의 위치 서비스가 켜져 있어야 해요': ['Location services on your phone must be on', '需要开启手机定位服务', 'スマホの位置情報サービスをオンにしてください'],
  '켜기': ['Turn on', '开启', 'オンにする'], '위치 접근 허용': ['Allow location access', '允许访问位置', '位置情報へのアクセスを許可'],
  '휴대폰 설정에서 언제든 바꿀 수 있어요': ['You can change this anytime in Settings', '可随时在手机设置中更改', 'スマホの設定でいつでも変更できます'], '허용': ['Allow', '允许', '許可'],
  '위치기반서비스 이용약관 동의': ['Agree to location-based service terms', '同意位置服务条款', '位置情報サービス利用規約に同意'], '동의': ['Agree', '同意', '同意する'],
  '위치를 쓰지 않으려면 [닫기]를 눌러 주세요. 성수역 근처를 보여 드려요.': ["To skip location, tap [Close]. We'll show the Seongsu Station area.", '不想使用位置请点[关闭]，将显示圣水站附近。', '位置情報を使わない場合は［閉じる］を押してください。聖水駅周辺を表示します。'],
  // 홈
  '성수동 전체': ['All of Seongsu', '圣水洞全部', '聖水洞全体'], '이미지 출처: 서울특별시': ['Image: Seoul Metropolitan Government', '图片来源：首尔市', '画像出典：ソウル特別市'],
  '빈자리찾기': ['Find a seat', '找空位', '空席を探す'], '명소 찾기': ['Hot spots', '热门地点', '人気スポット'], '명소찾기': ['Hot spots', '热门地点', '人気スポット'],
  '주변 많이 찾는 명소': ['Popular spots nearby', '附近热门地点', '近くの人気スポット'], '이 주변 많이 찾는 장소': ['Popular places around here', '这附近的热门地点', 'この周辺の人気スポット'],
  '골목 상권': ['Alley shops', '小巷商圈', '路地の商店街'], '공원': ['Park', '公园', '公園'], '· 24시간 개방': ['· Open 24 hours', '· 24小时开放', '· 24時間開放'], '복합문화공간': ['Culture complex', '复合文化空间', '複合文化スペース'],
  '전망 명소': ['Viewpoint', '观景点', '展望スポット'], '· 야경 명소': ['· Night view', '· 夜景胜地', '· 夜景スポット'], '밤에 방문 가능 · 24시간 개방': ['Open at night · 24 hours', '夜间可去 · 24小时开放', '夜も行ける · 24時間開放'], '밤에 방문 가능 · 야경 명소': ['Open at night · Night view', '夜间可去 · 夜景胜地', '夜も行ける · 夜景スポット'],
  '달빛상품권': ['Moonlight vouchers', '月光消费券', '月光商品券'], '안심귀가': ['Safe ride home', '安心回家', '安心帰宅'], '심야약국': ['Late-night pharmacy', '深夜药店', '深夜薬局'], '공공시설': ['Public facilities', '公共设施', '公共施設'],
  '붐빔: 서울시 실시간 도시데이터 · 소식: 내 손안에 서울': ['Crowds: Seoul real-time city data · News: Seoul in My Hand', '拥挤度：首尔实时城市数据 · 资讯：掌上首尔', '混雑：ソウル市リアルタイム都市データ · ニュース：ソウル市公式'],
  '서울 밤 행사 안내': ['Seoul night events', '首尔夜间活动', 'ソウルの夜のイベント'], '주요 메뉴': ['Main menu', '主菜单', 'メインメニュー'], '주요 화면': ['Main screens', '主要页面', '主な画面'],
  '붐빔 정도 안내': ['How to read crowd levels', '拥挤度说明', '混雑度の見方'], '야간 안내': ['Night info', '夜间指南', '夜のご案内'], '야간 안내 열기': ['Open night info', '打开夜间指南', '夜のご案内を開く'],
  // 명소 찾기
  '주변 명소의 붐빔 정도와, 지금 바로 쓸 수 있는 골목 가게 혜택이에요.': ['Crowd levels at nearby spots, plus alley-shop perks you can use right now.', '附近地点的拥挤度，以及现在就能用的小巷店铺优惠。', '近くのスポットの混雑度と、今すぐ使える路地のお店の特典です。'],
  '많이 찾는': ['Popular', '热门', '人気'], '빈자리 많은': ['Most seats', '空位多', '空席が多い'], '가까운': ['Closest', '最近', '近い'],
  '근처 빈자리 없음': ['No free seats nearby', '附近没有空位', '近くに空席なし'], '주변 지금 바로 쓸 수 있는 혜택': ['Perks you can use right now', '附近现在可用的优惠', '今すぐ使える近くの特典'],
  '명소 정렬': ['Sort spots', '地点排序', 'スポットの並び替え'], '혜택 업종': ['Perk category', '优惠类别', '特典の業種'],
  '보통': ['Normal', '一般', '普通'], '약간 붐빔': ['A bit busy', '稍微拥挤', 'やや混雑'], '붐빔': ['Busy', '拥挤', '混雑'], '여유': ['Quiet', '宽松', '空いている'],
  '지금 여유 ·': ['Quiet now ·', '现在宽松 ·', '今は空いている ·'], '지금 약간 붐빔 ·': ['A bit busy now ·', '现在稍微拥挤 ·', '今はやや混雑 ·'], '지금 보통 ·': ['Normal now ·', '现在一般 ·', '今は普通 ·'], '지금 붐빔 ·': ['Busy now ·', '现在拥挤 ·', '今は混雑 ·'],
  '지금은 거리도 많이 붐비지 않아요': ["The streets aren't crowded right now", '现在街上也不太拥挤', '今は通りもそれほど混んでいません'],
  '붐빔 정도, 이렇게 보세요': ['How to read crowd levels', '拥挤度这样看', '混雑度の見方'], '2. 가게가 있는 골목': ['2. The alley where the shop is', '2. 店铺所在的小巷', '2. お店のある路地'], '카페거리보다 한산': ['Quieter than Cafe Street', '比咖啡街清静', 'カフェ通りより空いている'],
  '가게 앞 골목이 큰 거리보다 덜 붐빈다는 뜻이에요. 가게 안이 비었다는 뜻은 아니에요. 골목 값은 시연용 예시예요.': ["It means the alley is less crowded than the main street, not that the shop itself is empty. Alley values are demo examples.", '表示店门口的小巷比大街清静，并不代表店内空着。小巷数值为演示示例。', 'お店の前の路地が大通りより空いているという意味で、店内が空いているという意味ではありません。路地の値はデモ用の例です。'],
  '큰 거리가 붐빌 때는 한산한 골목 가게를 조금 더 앞에 보여 드려요. 가게가 돈을 내고 앞자리를 살 수는 없어요.': ["When the main street is busy, we show quieter alley shops a little higher. Shops can't pay to be ranked higher.", '大街拥挤时，会把清静小巷里的店排得靠前一些。店铺无法付费购买排名。', '大通りが混んでいるときは、空いている路地のお店を少し上に表示します。お店がお金で順位を買うことはできません。'],
  '모두 공공 오픈 API를 화면이 열릴 때 바로 불러와요. 미리 모아 둔 자료는 없어요.': ['All data comes live from public open APIs when the screen opens. Nothing is pre-collected.', '所有数据都在打开页面时从公共开放API实时获取，没有预先收集的资料。', 'すべて画面を開いたときに公共オープンAPIから取得します。事前に集めたデータはありません。'],
  '지금은 최신 값을 받지 못했어요.': ["We couldn't get the latest values right now.", '暂时没能获取最新数据。', '最新の値を取得できませんでした。'],
  '지금은 시연용 예시 값이에요. 실제로는 서울시가 잰 값을 보여 줘요.': ['These are demo values. In service, we show values measured by Seoul City.', '现在是演示用示例数据，实际会显示首尔市测得的数据。', '今はデモ用の例です。実際はソウル市が測定した値を表示します。'],
  '명소 보러 가기': ['See hot spots', '去看热门地点', 'スポットを見る'],
  // 내 주변
  '도보 10분 이내': ['Within 10 min walk', '步行10分钟内', '徒歩10分以内'], '지금 자리 있는 골목 가게': ['Alley shops with seats now', '现在有空位的小巷店铺', '今、席がある路地のお店'],
  '한식': ['Korean', '韩餐', '韓国料理'], '중식': ['Chinese', '中餐', '中華'], '양식': ['Western', '西餐', '洋食'], '일식': ['Japanese', '日料', '和食'], '커피': ['Coffee', '咖啡', 'コーヒー'], '디저트': ['Dessert', '甜点', 'デザート'], '브런치': ['Brunch', '早午餐', 'ブランチ'], '심야 카페': ['Late-night cafe', '深夜咖啡', '深夜カフェ'],
  '고기·구이': ['BBQ', '烤肉', '焼肉'], '해산물': ['Seafood', '海鲜', '海鮮'], '분식': ['Street food', '小吃', '粉食'], '아시안': ['Asian', '亚洲菜', 'アジア料理'], '포차': ['Pocha bar', '大排档', 'ポチャ'], '호프': ['Beer pub', '啤酒屋', 'ビアホール'], '바&펍': ['Bar & pub', '酒吧', 'バー&パブ'],
  '자리 보기': ['View seat', '查看座位', '席を見る'], '외': [' +', '等', 'ほか'], '개': [' more', '项', '件'], '대표 메뉴': ['Signature menu', '招牌菜', '看板メニュー'], '테이블': ['table', '桌', 'テーブル'],
  '이전 가게': ['Previous shop', '上一家', '前のお店'], '다음 가게': ['Next shop', '下一家', '次のお店'], '세부 종류': ['Sub-category', '细分类型', '細かい種類'], '목록 칸 높이': ['List height', '列表高度', 'リストの高さ'],
  '지금 이 업종에서 자리를 올린 가게가 없어요.': ['No shop in this category has posted a seat yet.', '这个类别暂时没有店铺发布空位。', 'この業種で席を出しているお店はまだありません。'],
  '서버 연결이 끊겼어요 · 다시 연결하는 중': ['Connection lost · reconnecting', '连接已断开 · 正在重连', '接続が切れました · 再接続中'],
  // 가게 시트
  '대표 메뉴 ·': ['Signature menu ·', '招牌菜 ·', '看板メニュー ·'], '혜택을 하나 골라 주세요': ['Pick one perk', '请选择一项优惠', '特典をひとつ選んでください'], '혜택을 골라 주세요': ['Choose a perk', '请选择优惠', '特典を選んでください'],
  '이 혜택으로 수락하기': ['Accept with this perk', '选这个优惠并接受', 'この特典で受ける'],
  '누르면 자리를 잡아 둬요 · 1분 안 취소 무료 (하루 1번)': ['Tapping holds the seat · free cancel within 1 min (once a day)', '点击即为你保留座位 · 1分钟内免费取消（每天1次）', '押すと席を確保します · 1分以内のキャンセルは無料（1日1回）'],
  '메뉴 보기': ['View menu', '查看菜单', 'メニューを見る'], '마감된 자리': ['Seat closed', '座位已截止', '受付終了の席'],
  // 제안하기
  '조건을 보내면 근처 사장님들이': ['Send what you want and nearby owners will', '发送条件后，附近店主会在', '条件を送ると近くのお店が'],
  '초 안에 자리와 혜택을 제안해요.': [' sec to offer a seat and a perk.', '秒内向你推荐座位和优惠。', '秒以内に席と特典を提案します。'],
  '어디서': ['Where', '在哪里', 'どこで'], '몇 명': ['How many', '几位', '何名'], '얼마나 걸어서': ['How far to walk', '步行多久', '徒歩何分まで'], '무엇을': ['What', '想吃什么', '何を'],
  '식당·카페': ['Food & cafe', '餐厅·咖啡', '食事・カフェ'], '식당 · 카페': ['Food & cafe', '餐厅·咖啡', '食事・カフェ'], '식당': ['Restaurant', '餐厅', '食堂'], '카페': ['Cafe', '咖啡', 'カフェ'], '술집': ['Bar', '酒吧', '飲み屋'], '주점': ['Bar', '酒吧', '飲み屋'],
  '콜 보내기': ['Send request', '发送请求', 'リクエストを送る'], '오늘': ['Today: ', '今天', '今日'], '번 중': [' max · ', '次中', '回中'], '번 보냈어요 · 답이 없던 콜은 세지 않아요': [' sent · unanswered requests don’t count', '次已发送 · 无人回复的不计', '回送りました · 返事がなかったものは数えません'],
  '가게 종류': ['Shop type', '店铺类型', 'お店の種類'], '기준': [' based', '为准', '基準'], '도보': ['Walk ', '步行', '徒歩'], '명': [' people', '人', '名'], '분 안 ·': [' min ·', '分钟内 ·', '分以内 ·'], '분 안': [' min', '分钟内', '分以内'],
  '몇 명이 함께하나요?': ['How many people?', '一共几位？', '何名様ですか？'], '인원에 맞는 좌석이 있는 매장에만 요청이 가요.': ['Requests only go to shops with seats for your group.', '请求只会发给有合适座位的店。', '人数に合う席があるお店にだけリクエストが届きます。'],
  '어디에서 찾나요?': ['Where are you looking?', '在哪里找？', 'どこで探しますか？'], '현재 위치': ['Current location', '当前位置', '現在地'], '기기의 위치를 사용해요': ["Uses your device's location", '使用设备位置', '端末の位置情報を使います'],
  '몇 분 안에 도착할까요?': ['How soon can you get there?', '几分钟内能到？', '何分以内に着きますか？'], '그 시간 안에 걸어갈 수 있는 매장에만 요청해요. 지도 원 크기도 함께 바뀌어요.': ['We only ask shops you can walk to in that time. The map circle changes too.', '只向这段时间内能步行到达的店发送请求，地图圆圈也会随之变化。', 'その時間内に歩いて行けるお店にだけリクエストします。地図の円も変わります。'],
  '직접 입력': ['Enter manually', '手动输入', '直接入力'], '어떤 곳을 찾나요?': ['What kind of place?', '想找什么样的店？', 'どんなお店を探しますか？'], '업종 다시 고르기': ['Choose category again', '重新选择类别', '業種を選び直す'], '세부 메뉴 고르기': ['Choose specific menu', '选择具体菜品', '細かいメニューを選ぶ'],
  '지도를 불러오지 못했어요. 위치를 바꾸면 매장 거리는 그 위치 기준으로 계산해요.': ["Couldn't load the map. If you change location, distances are measured from there.", '地图加载失败。更改位置后将以该位置计算距离。', '地図を読み込めませんでした。位置を変えると、その位置から距離を計算します。'],
  '콜 보내는 중이에요': ['Sending your request', '正在发送请求', 'リクエスト送信中'], '콜 보내는 중': ['Sending request', '发送中', '送信中'],
  '사장님의 제안을 기다리고 있어요': ['Waiting for offers from owners', '正在等待店主的推荐', 'お店からの提案を待っています'], '요청 취소하고 돌아가기': ['Cancel and go back', '取消请求并返回', 'リクエストを取り消して戻る'],
  '제안 마감': ['Offers closed', '推荐已截止', '提案締め切り'], '이런 자리가 있어요': ['Here are some seats', '有这些座位', 'こんな席があります'], '근처 사장님께 알리는 중': ['Notifying nearby owners', '正在通知附近店主', '近くのお店に通知中'],
  '제안이 마감됐어요. 도착한 제안 중에서 골라 주세요.': ['Offers are closed. Pick one of the offers you received.', '推荐已截止，请从收到的推荐中选择。', '提案は締め切りました。届いた提案から選んでください。'],
  '사장님들의 답을 기다리고 있어요. 마음에 드는 곳을 누르면 자리를 잡아 둬요.': ['Waiting for owners to reply. Tap a place you like to hold the seat.', '正在等待店主回复。点击喜欢的店即可保留座位。', 'お店の返事を待っています。気に入ったお店を押すと席を確保します。'],
  '· 한산한 골목 가게를 조금 더 앞에 보여 드려요': ['· quieter alley shops are shown a bit higher', '· 清静小巷的店会排得更靠前', '· 空いている路地のお店を少し上に表示します'],
  '바로 갈 수 있어요': ['You can go right away', '可以马上去', 'すぐ行けます'], '사장님이 직접 보낸 제안': ['Offer sent by the owner', '店主亲自发来的推荐', 'お店が直接送った提案'],
  '제안 없음': ['No offers', '没有推荐', '提案なし'], '/ 대신 가볼 곳': ['/ Places to try instead', '/ 可以改去的地方', '/ 代わりに行けるお店'], '지금은 제안한 매장이 없어요': ['No shop has made an offer yet', '暂时没有店铺推荐', 'まだ提案したお店はありません'],
  "자리가 있는지는 확인되지 않았어요. 이번 콜은 오늘 횟수에서 빼지 않아요.": ["Seats aren't confirmed. This request won't count toward today's limit.", '尚未确认是否有座位，本次请求不计入今日次数。', '空席は確認されていません。今回のリクエストは今日の回数に数えません。'],
  '근처에 요청을 받고 있는 매장이 아직 없어요.': ['No nearby shop is taking requests yet.', '附近还没有接受请求的店铺。', '近くでリクエストを受け付けているお店はまだありません。'],
  '계속 기다리기': ['Keep waiting', '继续等待', '待ち続ける'], '요청을 취소할까요?': ['Cancel the request?', '要取消请求吗？', 'リクエストを取り消しますか？'],
  '사장님들의 제안을 기다리는 중이에요. 지금 취소해도 불이익은 없어요.': ["You're waiting for offers. There's no penalty if you cancel now.", '正在等待店主推荐，现在取消没有任何影响。', 'お店からの提案を待っています。今取り消しても不利益はありません。'],
  '요청 취소': ['Cancel request', '取消请求', 'リクエスト取り消し'], '그만두기': ['Stop', '不要了', 'やめる'],
  // 이동 · 도착 인증 · 완료
  '길 안내': ['Directions', '导航', '道案内'], '자리를 맡아 뒀어요': ['Your seat is held', '已为你保留座位', '席を確保しました'], '네이버지도로 길찾기': ['Directions in Naver Map', '用 Naver 地图导航', 'NAVERマップで道案内'],
  '받기로 한 혜택': ['Your perk', '将获得的优惠', '受け取る特典'], '도착까지 남은 시간': ['Time left to arrive', '到达剩余时间', '到着までの残り時間'], '1분도 안 남았어요': ['Less than a minute left', '不到1分钟了', '残り1分を切りました'],
  '도착했어요 · 인증하기': ["I'm here · Check in", '我到了 · 验证', '着きました · 認証する'],
  '계속 자리 비워 둘게요': ["We'll keep your seat", '会继续为你保留座位', '席はそのまま空けておきます'], '지금 취소하면 불이익이 없어요. 무료 취소는 하루 1번이에요.': ["No penalty if you cancel now. Free cancellation is once a day.", '现在取消没有影响，每天可免费取消1次。', '今キャンセルしても不利益はありません。無料キャンセルは1日1回です。'],
  '계속 갈게요': ["I'll keep going", '我继续去', 'このまま向かいます'], '이동을 취소할까요?': ['Cancel your trip?', '要取消前往吗？', '移動をキャンセルしますか？'], '취소하기': ['Cancel', '取消', 'キャンセル'],
  '도착 인증': ['Check-in', '到店验证', '到着確認'], '① 내가 고른 자리': ['① The seat you chose', '① 你选的座位', '① 選んだ席'], '이 자리를 고른 손님인지 확인했어요': ['We confirmed you chose this seat', '已确认你是选择此座位的顾客', 'この席を選んだお客様か確認しました'],
  '② 가게 근처에 있는지': ['② Near the shop', '② 是否在店附近', '② お店の近くか'], '③ 가게 QR': ['③ Shop QR', '③ 店铺二维码', '③ お店のQR'],
  '가게 카운터나 입구에 붙은 요요 QR을 찍으면 끝이에요. 사장님을 부르지 않아도 돼요.': ["Just scan the Yoyo QR at the counter or entrance. No need to call the owner.", '扫描柜台或门口的 Yoyo 二维码即可，无需叫店主。', 'カウンターか入口のYoyo QRを読み取れば完了です。お店の人を呼ぶ必要はありません。'],
  '가게 카운터나 입구의 요요 QR을 찍으면 끝이에요.': ['Just scan the Yoyo QR at the counter or entrance.', '扫描柜台或门口的 Yoyo 二维码即可。', 'カウンターか入口のYoyo QRを読み取れば完了です。'],
  '코드를 보낼 때 위치를 함께 확인해요': ['We check your location when you check in', '验证时会一并确认位置', '認証するときに位置も確認します'], 'QR을 찍으면 위치를 확인해요': ['Your location is checked when you scan', '扫码时会确认位置', 'QRを読み取ると位置を確認します'],
  '위치를 확인하는 중': ['Checking location', '正在确认位置', '位置を確認中'], '위치를 가져오지 못했어요': ["Couldn't get your location", '无法获取位置', '位置を取得できませんでした'],
  '확인됨': ['Confirmed', '已确认', '確認済み'], '코드로 대신': ['Using code', '改用验证码', 'コードで代用'], '대기': ['Waiting', '等待', '待機'],
  '가게 QR 찍기': ['Scan shop QR', '扫描店铺二维码', 'お店のQRを読み取る'], 'QR이 안 찍히면 사장님께 코드 받기': ["If the QR won't scan, get a code from the owner", '扫不了码时向店主要验证码', 'QRが読めないときはお店でコードをもらう'],
  'QR이 안 찍혀요 · 사장님께 코드 받기': ["QR won't scan · get a code", '扫不了码 · 向店主要验证码', 'QRが読めない · コードをもらう'],
  '사장님께 받은 4자리 확인 코드 (이 팀에만 발급돼요)': ['4-digit code from the owner (issued only to your group)', '店主给的4位验证码（仅发给你们这一桌）', 'お店からもらう4桁のコード（このグループ専用）'],
  '위치 대신 사장님께 받은 4자리 확인 코드': ['4-digit code from the owner instead of location', '用店主给的4位验证码代替位置', '位置の代わりにお店からもらう4桁のコード'],
  '코드로 인증하기': ['Check in with code', '用验证码验证', 'コードで認証'], '인증이 계속 안 돼요 · 처음부터 다시 하기': ['Still not working · start over', '一直验证不了 · 重新开始', '認証できない · 最初からやり直す'],
  '시연용 · QR 찍은 것으로 하기': ['Demo · treat as scanned', '演示 · 视为已扫码', 'デモ · 読み取ったことにする'], '위치 다시 확인': ['Check location again', '再次确认位置', '位置を再確認'],
  '카운터나 입구에 붙은 요요 QR을 네모 안에 맞춰 주세요.': ['Fit the Yoyo QR at the counter or entrance inside the frame.', '请把柜台或门口的 Yoyo 二维码放进框内。', 'カウンターか入口のYoyo QRを枠の中に合わせてください。'],
  '도착 완료!': ["You're checked in!", '到店完成！', '到着完了！'], '혜택이 확정됐어요': ['Your perk is confirmed', '优惠已确认', '特典が確定しました'], '혜택 받으셨나요?': ['Did you get your perk?', '收到优惠了吗？', '特典は受け取れましたか？'],
  '받았어요': ['Yes, got it', '收到了', '受け取りました'], '아직이에요': ['Not yet', '还没有', 'まだです'],
  '사장님이 확인했어요. 맛있게 즐기세요!': ['The owner confirmed. Enjoy your meal!', '店主已确认，请慢慢享用！', 'お店が確認しました。どうぞお楽しみください！'],
  '사장님이 방문 내용이 다르다고 알려 왔어요. 확인한 뒤 바로잡을게요.': ['The owner reported a mismatch. We will check and fix it.', '店主反馈到店信息不符，我们核实后会更正。', 'お店から内容が違うと連絡がありました。確認して修正します。'],
  '사장님 답이 없어 자동으로 확인됐어요.': ['Confirmed automatically since the owner did not reply.', '店主未回复，已自动确认。', 'お店から返事がなかったため自動で確認されました。'],
  '알려 주셔서 고마워요. 다음 손님에게 도움이 돼요.': ['Thanks for letting us know. It helps the next guest.', '谢谢告知，这会帮助下一位顾客。', 'お知らせありがとうございます。次のお客様の役に立ちます。'],
  '아직 못 받으셨군요. 이 화면을 사장님께 보여 주세요.': ["Not yet? Please show this screen to the owner.", '还没收到吗？请把这个页面给店主看。', 'まだですね。この画面をお店の人に見せてください。'],
  // 설정
  '손님': ['Guest', '顾客', 'ゲスト'], '가입 없이 쓰는 중이에요. 기록은 이 휴대폰에만 남아요.': ["You're using Yoyo without an account. History stays on this phone only.", '你正在免注册使用，记录只保存在这部手机上。', '登録なしで利用中です。記録はこのスマホにだけ残ります。'],
  '로그인': ['Log in', '登录', 'ログイン'], '지금 쓰는 기기': ['This device', '当前设备', '使用中の端末'], '지금 사용 중': ['In use now', '正在使用', '使用中'], '가입 없이 사용': ['No account', '免注册使用', '登録なしで利用'],
  '이용 현황': ['Usage', '使用情况', '利用状況'], '인증과 오늘 쓴 콜, 저장한 명소를 확인해요.': ['Your verification, requests today, and saved spots.', '查看认证、今天的请求和收藏的地点。', '認証、今日のリクエスト、保存したスポットを確認します。'],
  '성인 인증': ['Age verification', '成人认证', '年齢認証'], '인증 필요 · 술집 보기용': ['Needed · to see bars', '需要认证 · 用于查看酒吧', '認証が必要 · 飲み屋を見るため'], '인증하기': ['Verify', '去认证', '認証する'],
  '성인 인증됨': ['Age verified', '已成人认证', '年齢認証済み'], '성인 인증 필요': ['Age verification needed', '需要成人认证', '年齢認証が必要'],
  '오늘 보낸 콜': ['Requests today', '今天发出的请求', '今日のリクエスト'], '답 없던 콜은 안 세요': ["Unanswered ones don't count", '无人回复的不计', '返事がなかったものは数えません'],
  '즐겨찾기 · 지난 방문': ['Favorites · Past visits', '收藏 · 历史到店', 'お気に入り · 過去の訪問'], '별을 눌러 저장한 명소': ['Spots you starred', '点星收藏的地点', '星を押して保存したスポット'], '즐겨찾기 · 지난 방문 열기': ['Open favorites · past visits', '打开收藏 · 历史到店', 'お気に入り · 過去の訪問を開く'],
  '사장님이신가요? 사장님 앱 열기': ['Shop owner? Open the owner app', '你是店主吗？打开店主端', 'お店の方ですか？オーナーアプリを開く'], '데이터 출처': ['Data sources', '数据来源', 'データ出典'],
  '발표용 설정': ['Demo settings', '演示设置', 'デモ用設定'], '거리 붐빔 값': ['Street crowd value', '街道拥挤度数值', '通りの混雑値'], '붐빔 시연': ['Crowd demo', '拥挤演示', '混雑デモ'], '콜 횟수 · 이용 제한': ['Request count · limits', '请求次数 · 使用限制', 'リクエスト回数 · 利用制限'],
  '제한 없음': ['No limit', '无限制', '制限なし'], '초기화': ['Reset', '重置', 'リセット'], '내 기록 초기화': ['Reset my history', '重置我的记录', '自分の記録をリセット'], '방문 내역을 지워요.': ['Clears your visit history.', '清除到店记录。', '訪問履歴を消去します。'],
  '요요 미리보기 · 실제 결제나 예약 보증은 없습니다': ['Yoyo preview · no real payment or guaranteed booking', 'Yoyo 预览版 · 不含真实支付或预订保证', 'Yoyoプレビュー · 実際の決済や予約保証はありません'],
  '언어 · Language': ['Language', '语言 · Language', '言語 · Language'],
  '즐겨찾기': ['Favorites', '收藏', 'お気に入り'], '별을 눌러 저장한 명소예요. 누르면 근처 빈자리를 보여 줘요.': ['Spots you starred. Tap one to see free seats nearby.', '这是你点星收藏的地点，点击可查看附近空位。', '星を押して保存したスポットです。押すと近くの空席を表示します。'],
  '아직 저장한 곳이 없어요': ['Nothing saved yet', '还没有收藏', 'まだ保存したお店はありません'], '홈의 명소 옆 별을 누르면 여기에 모여요.': ['Tap the star next to a spot on Home to save it here.', '在首页点地点旁的星星，就会收藏到这里。', 'ホームのスポット横の星を押すとここに集まります。'],
  '저장한 명소': ['Saved spots', '收藏的地点', '保存したスポット'], '지난 방문': ['Past visits', '历史到店', '過去の訪問'], '이어서 보기 ›': ['Continue ›', '继续查看 ›', '続きを見る ›'], '보기 ›': ['View ›', '查看 ›', '見る ›'],
  '포차·호프·바&펍 같은 술집은 성인 인증 뒤에만 볼 수 있어요. 식당과 카페는 인증 없이 쓸 수 있어요. 이름과 생년월일은 저장하지 않고 성인 여부만 남겨요.': ['Bars such as pocha, beer pubs and bars are shown only after age verification. Restaurants and cafes need no verification. We keep only whether you are an adult, not your name or birth date.', '大排档、啤酒屋、酒吧等需成人认证后才能查看，餐厅和咖啡店无需认证。我们不保存姓名和生日，只保留是否成年。', 'ポチャ・ビアホール・バーなどの飲み屋は年齢認証後に表示されます。食堂とカフェは認証なしで使えます。名前と生年月日は保存せず、成人かどうかだけを残します。'],
  '통신사 PASS로 인증하기': ['Verify with carrier PASS', '用运营商 PASS 认证', '通信キャリアPASSで認証'], '연결 준비 중 · 본인확인 대행사 계약 후 열려요': ['Coming soon · after ID-check partner contract', '准备中 · 与身份验证机构签约后开放', '準備中 · 本人確認代行会社との契約後に公開'],
  '모바일 신분증': ['Mobile ID', '手机身份证', 'モバイル身分証'], '제휴 필요 · 준비 중': ['Partnership needed · coming soon', '需合作 · 准备中', '提携が必要 · 準備中'],
  '시연용 인증 (실제 본인확인 아님) · 생년월일 8자리': ['Demo verification (not real ID check) · 8-digit birth date', '演示认证（非真实身份验证）· 8位生日', 'デモ認証（実際の本人確認ではありません）· 生年月日8桁'],
  '나중에 할게요': ['Maybe later', '以后再说', 'あとで'], '시연용 인증하기': ['Demo verify', '演示认证', 'デモ認証する'], '예: 19990101': ['e.g. 19990101', '例：19990101', '例：19990101'],
  '주점은 입장할 때 신분증 확인이 있을 수 있어요. 함께 가는 일행 모두 성인이어야 해요.': ['Bars may check ID at the door. Everyone in your group must be an adult.', '酒吧入场时可能会查验证件，同行的人都必须成年。', '飲み屋では入店時に身分証の確認があるかもしれません。同行者全員が成人である必要があります。'],
  '로그인이 필요한 서비스예요': ['This service needs you to log in', '此服务需要登录', 'ログインが必要なサービスです'], '처음이에요 · 회원가입': ['New here · Sign up', '第一次使用 · 注册', 'はじめて · 会員登録'],
};

// ── 이름·메뉴·좌석처럼 문장 안에 끼는 낱말 ──
const W: Record<string, T3> = {
  '성수역': ['Seongsu Stn.', '圣水站', '聖水駅'], '성수카페거리': ['Seongsu Cafe Street', '圣水咖啡街', '聖水カフェ通り'], '서울숲공원': ['Seoul Forest Park', '首尔林公园', 'ソウルの森公園'], '뚝섬한강공원': ['Ttukseom Hangang Park', '纛岛汉江公园', 'トゥクソム漢江公園'],
  '성수동 수제화거리': ['Seongsu Handmade Shoe Street', '圣水洞手工鞋街', '聖水洞手作り靴通り'], '언더스탠드에비뉴': ['Understand Avenue', 'Understand Avenue', 'アンダースタンドアベニュー'], 'KT&G 상상플래닛': ['KT&G Sangsang Planet', 'KT&G 想象星球', 'KT&Gサンサンプラネット'],
  '커먼그라운드': ['Common Ground', 'Common Ground', 'コモングラウンド'], '건대 맛의거리': ['Konkuk Food Street', '建大美食街', '建大グルメ通り'], '응봉산': ['Eungbongsan', '鹰峰山', '鷹峰山'], '왕십리역 상권': ['Wangsimni Stn. shops', '往十里站商圈', '往十里駅商店街'],
  '더미매장': ['Store', '店铺', '店舗'],
  '창가 자리로 업그레이드': ['Upgrade to a window seat', '升级为靠窗座位', '窓際席にアップグレード'], '창가 자리 업그레이드': ['Window seat upgrade', '靠窗座位升级', '窓際席アップグレード'],
  '창가 4인석': ['Window seat for 4', '靠窗4人座', '窓際4人席'], '바 4석': ['4 bar seats', '吧台4座', 'カウンター4席'], '바 좌석': ['Bar seats', '吧台座位', 'カウンター席'], '다찌 4석': ['4 counter seats', '板前吧台4座', 'カウンター4席'],
  '6인 대형 테이블': ['Large table for 6', '6人大桌', '6人用大テーブル'], '8인 대형 테이블': ['Large table for 8', '8人大桌', '8人用大テーブル'], '6인 소파석': ['Sofa seats for 6', '6人沙发座', '6人ソファ席'], '8인 좌식': ['Floor seating for 8', '8人席地座', '8人座敷'],
  '전체': ['everything', '全单', '全品'], '서비스': ['on the house', '赠送', 'サービス'], '할인': ['off', '折扣', '割引'],
  '육전': ['Beef jeon', '牛肉煎饼', 'ユッジョン'], '한우국밥': ['Hanwoo rice soup', '韩牛汤饭', '韓牛クッパ'], '수육 소': ['Boiled pork (S)', '白切肉(小)', 'スユク(小)'], '공깃밥': ['Rice', '米饭', 'ご飯'],
  '어묵': ['Fish cake', '鱼饼', 'おでん'], '마늘빵': ['Garlic bread', '蒜香面包', 'ガーリックトースト'], '스프링롤': ['Spring rolls', '春卷', '春巻き'], '토핑 추가': ['Extra topping', '加料', 'トッピング追加'], '수프': ['Soup', '汤', 'スープ'],
  '미니 빙수': ['Mini bingsu', '迷你刨冰', 'ミニかき氷'], '파스타': ['Pasta', '意面', 'パスタ'], '미소장국·계란찜': ['Miso soup & steamed egg', '味噌汤·蒸蛋', '味噌汁・茶碗蒸し'], '꿔바로우 반접시': ['Half plate of guobaorou', '半份锅包肉', '鍋包肉ハーフ'],
  '라면사리': ['Ramen noodles', '拉面', 'ラーメン麺'], '주먹밥': ['Rice ball', '饭团', 'おにぎり'], '순대': ['Sundae', '血肠', 'スンデ'], '된장찌개': ['Doenjang stew', '大酱汤', 'テンジャンチゲ'], '쿠키 1개': ['1 cookie', '1块饼干', 'クッキー1枚'], '쿠키': ['Cookie', '饼干', 'クッキー'],
  '미니 카레': ['Mini curry', '迷你咖喱', 'ミニカレー'], '사모사': ['Samosa', '咖喱角', 'サモサ'], '스콘': ['Scone', '司康', 'スコーン'], '크로플': ['Croffle', '可颂华夫', 'クロッフル'], '막국수': ['Makguksu', '荞麦冷面', 'マッククス'],
  '계란말이': ['Rolled omelet', '鸡蛋卷', '卵焼き'], '맥주 피처': ['Beer pitcher', '扎啤', 'ビールピッチャー'], '첫 주문': ['First order', '首单', '最初の注文'], '디저트': ['Dessert', '甜点', 'デザート'], '브런치': ['Brunch', '早午餐', 'ブランチ'],
  '규동': ['Gyudon', '牛丼', '牛丼'], '가츠동': ['Katsudon', '猪排饭', 'カツ丼'], '카라아게': ['Karaage', '日式炸鸡', '唐揚げ'], '온센 타마고': ['Onsen egg', '温泉蛋', '温泉卵'], '모둠 초밥': ['Assorted sushi', '什锦寿司', '寿司盛り合わせ'], '연어 덮밥': ['Salmon bowl', '三文鱼盖饭', 'サーモン丼'],
  '에비 텐동': ['Ebi tendon', '炸虾天丼', '海老天丼'], '야채 텐동': ['Veggie tendon', '蔬菜天丼', '野菜天丼'], '붕장어 튀김': ['Conger eel tempura', '炸星鳗', '穴子天'], '미소시루': ['Miso soup', '味噌汤', '味噌汁'],
};

const pick = (t: T3, l: Exclude<Lang, 'ko'>) => t[IX[l]];
const won = (n: string, l: Exclude<Lang, 'ko'>) => l === 'en' ? `₩${n}` : l === 'zh' ? `${n}韩元` : `${n}ウォン`;
const words = (s: string, l: Exclude<Lang, 'ko'>) => {
  let out = s;
  for (const k of Object.keys(W).sort((a, b) => b.length - a.length)) if (out.includes(k)) out = out.split(k).join(pick(W[k], l));
  return out.replace(/([\d,]+)원/g, (_m, n) => won(n, l));
};
// 숫자·이름이 들어간 문장 (전체가 맞을 때만)
type P = [RegExp, (m: RegExpMatchArray, l: Exclude<Lang, 'ko'>) => string];
const P: P[] = [
  [/^더미매장 (\d+)$/, (m, l) => `${pick(W['더미매장'], l)} ${m[1]}`],
  [/^더미매장 (\d+) 자리 보기$/, (m, l) => l === 'en' ? `View seat at Store ${m[1]}` : l === 'zh' ? `查看店铺 ${m[1]} 的座位` : `店舗 ${m[1]} の席を見る`],
  [/^(\d+)인 테이블$/, (m, l) => l === 'en' ? `Table for ${m[1]}` : l === 'zh' ? `${m[1]}人桌` : `${m[1]}人テーブル`],
  [/^((?:\d+명\+)+\d+명) 나눠 앉기$/, (m, l) => { const ns = m[1].match(/\d+/g)!; return l === 'en' ? `Split ${ns.join(' + ')}` : l === 'zh' ? `分开坐 ${ns.map(n => n + '人').join('+')}` : `${ns.map(n => n + '名').join('+')}で分かれて座る`; }],
  [/^(\d+)인\s?[×x](\d+)$/, (m, l) => l === 'en' ? `${m[1]}-seat ×${m[2]}` : l === 'zh' ? `${m[1]}人桌×${m[2]}` : `${m[1]}人席×${m[2]}`],
  [/^(\d+)인석 [×x](\d+)$/, (m, l) => l === 'en' ? `${m[2]} tables for ${m[1]}` : l === 'zh' ? `${m[1]}人座 ×${m[2]}` : `${m[1]}人席 ×${m[2]}`],
  [/^(\d+)인 테이블 [×x](\d+)$/, (m, l) => l === 'en' ? `${m[2]} tables for ${m[1]}` : l === 'zh' ? `${m[1]}人桌 ×${m[2]}` : `${m[1]}人テーブル ×${m[2]}`],
  [/^(\d+)인석$/, (m, l) => l === 'en' ? `Seat for ${m[1]}` : l === 'zh' ? `${m[1]}人座` : `${m[1]}人席`],
  [/^(.+?) 서비스 ([\d,]+)원$/, (m, l) => l === 'en' ? `Free ${words(m[1], l)} (${won(m[2], l)})` : l === 'zh' ? `赠送${words(m[1], l)}（${won(m[2], l)}）` : `${words(m[1], l)}サービス（${won(m[2], l)}）`],
  [/^(.+?) 서비스$/, (m, l) => l === 'en' ? `Free ${words(m[1], l)}` : l === 'zh' ? `赠送${words(m[1], l)}` : `${words(m[1], l)}サービス`],
  [/^전체 (\d+)% 할인$/, (m, l) => l === 'en' ? `${m[1]}% off everything` : l === 'zh' ? `全单${100 - +m[1]}折`.replace(/(\d)0折/, '$1折') : `全品${m[1]}%オフ`],
  [/^(.+?) (\d+)% 할인$/, (m, l) => l === 'en' ? `${m[2]}% off ${words(m[1], l)}` : l === 'zh' ? `${words(m[1], l)}${m[2]}%折扣` : `${words(m[1], l)}${m[2]}%オフ`],
  [/^(.+?) ([\d,]+)원$/, (m, l) => `${words(m[1], l)} ${won(m[2], l)}`],
  [/^([\d,]+)원$/, (m, l) => won(m[1], l)],
  [/^(\d+)분 남음$/, (m, l) => l === 'en' ? `${m[1]} min left` : l === 'zh' ? `剩${m[1]}分钟` : `残り${m[1]}分`],
  [/^(\d+:\d+) 남음$/, (m, l) => l === 'en' ? `${m[1]} left` : l === 'zh' ? `剩余 ${m[1]}` : `残り ${m[1]}`],
  [/^분 남음$/, (_m, l) => l === 'en' ? ' min left' : l === 'zh' ? '分钟剩余' : '分残り'],
  [/^명에 딱 맞음$/, (_m, l) => l === 'en' ? ' people, perfect fit' : l === 'zh' ? '人正合适' : '名にぴったり'],
  [/^분 ·$/, (_m, l) => l === 'en' ? ' min ·' : l === 'zh' ? '分钟 ·' : '分 ·'],
  [/^· 도보$/, (_m, l) => l === 'en' ? '· walk' : l === 'zh' ? '· 步行' : '· 徒歩'],
  [/^도보 (\d+)분$/, (m, l) => l === 'en' ? `${m[1]} min walk` : l === 'zh' ? `步行${m[1]}分钟` : `徒歩${m[1]}分`],
  [/^도보 (\d+)분 안$/, (m, l) => l === 'en' ? `within ${m[1]} min walk` : l === 'zh' ? `步行${m[1]}分钟内` : `徒歩${m[1]}分以内`],
  [/^(\d+)분 안$/, (m, l) => l === 'en' ? `within ${m[1]} min` : l === 'zh' ? `${m[1]}分钟内` : `${m[1]}分以内`],
  [/^(\d+)분 전 업데이트$/, (m, l) => l === 'en' ? `Updated ${m[1]} min ago` : l === 'zh' ? `${m[1]}分钟前更新` : `${m[1]}分前に更新`],
  [/^(\d+)곳 · 추천순$/, (m, l) => l === 'en' ? `${m[1]} places · recommended` : l === 'zh' ? `${m[1]}家 · 推荐顺序` : `${m[1]}件 · おすすめ順`],
  [/^근처 빈자리 (\d+)곳$/, (m, l) => l === 'en' ? `${m[1]} free seats nearby` : l === 'zh' ? `附近空位${m[1]}处` : `近くの空席 ${m[1]}件`],
  [/^(.+) 근처 빈자리 (\d+)곳 보기$/, (m, l) => l === 'en' ? `See ${m[2]} free seats near ${words(m[1], l)}` : l === 'zh' ? `查看${words(m[1], l)}附近的${m[2]}处空位` : `${words(m[1], l)}近くの空席${m[2]}件を見る`],
  [/^(.+) 저장$/, (m, l) => l === 'en' ? `Save ${words(m[1], l)}` : l === 'zh' ? `收藏${words(m[1], l)}` : `${words(m[1], l)}を保存`],
  [/^(\d+)번 더 보낼 수 있어요$/, (m, l) => l === 'en' ? `${m[1]} more left today` : l === 'zh' ? `今天还能发${m[1]}次` : `あと${m[1]}回送れます`],
  [/^(\d+)위~(\d+)위( 보기)?$/, (m, l) => l === 'en' ? `#${m[1]}–${m[2]}` : l === 'zh' ? `第${m[1]}–${m[2]}名` : `${m[1]}〜${m[2]}位`],
  [/^\((오전|오후) (\d+:\d+) 기준\)$/, (m, l) => l === 'en' ? `(as of ${m[2]} ${m[1] === '오전' ? 'AM' : 'PM'})` : l === 'zh' ? `（${m[1] === '오전' ? '上午' : '下午'}${m[2]}）` : `（${m[1] === '오전' ? '午前' : '午後'}${m[2]}時点）`],
  [/^(.+) (오전|오후) (\d+:\d+)$/, (m, l) => `${words(m[1], l)} ${l === 'en' ? m[3] + (m[2] === '오전' ? ' AM' : ' PM') : (l === 'zh' ? (m[2] === '오전' ? '上午' : '下午') : (m[2] === '오전' ? '午前' : '午後')) + m[3]}`],
  [/^(.+) 도착 인증$/, (m, l) => l === 'en' ? `Check in at ${words(m[1], l)}` : l === 'zh' ? `${words(m[1], l)} 到店验证` : `${words(m[1], l)} 到着確認`],
  [/^(.+)에 붙은 요요 QR \(안 되면 4자리 코드\)$/, (m, l) => l === 'en' ? `Yoyo QR at ${words(m[1], l)} (or 4-digit code)` : l === 'zh' ? `${words(m[1], l)}的 Yoyo 二维码（不行就用4位码）` : `${words(m[1], l)}のYoyo QR（だめなら4桁コード）`],
  [/^매장에서 ([\d,]+)m$/, (m, l) => l === 'en' ? `${m[1]} m from the shop` : l === 'zh' ? `距店${m[1]}米` : `お店から${m[1]}m`],
  [/^위치 (.+), 바꾸기$/, (m, l) => l === 'en' ? `Location ${words(m[1], l)}, change` : l === 'zh' ? `位置 ${words(m[1], l)}，更改` : `場所 ${words(m[1], l)}、変更`],
  [/^인원 (\d+)명, 바꾸기$/, (m, l) => l === 'en' ? `${m[1]} people, change` : l === 'zh' ? `${m[1]}人，更改` : `${m[1]}名、変更`],
  [/^지역 (.+), 바꾸기$/, (m, l) => l === 'en' ? `Area ${words(m[1], l)}, change` : l === 'zh' ? `区域 ${words(m[1], l)}，更改` : `エリア ${words(m[1], l)}、変更`],
  [/^(\d+)명$/, (m, l) => l === 'en' ? `${m[1]} people` : l === 'zh' ? `${m[1]}人` : `${m[1]}名`],
  [/^(.+)가 자리를 올렸어요$/, (m, l) => l === 'en' ? `${words(m[1], l)} posted a seat` : l === 'zh' ? `${words(m[1], l)}发布了空位` : `${words(m[1], l)}が席を出しました`],
  [/^이 화면을 사장님께 보여 주세요\. 사장님이 확인하면 끝이에요\. \((\d+)분 동안 답이 없으면 자동으로 확인돼요\)$/, (m, l) => l === 'en' ? `Show this screen to the owner. Done once they confirm. (Auto-confirmed after ${m[1]} min without reply)` : l === 'zh' ? `请把这个页面给店主看，店主确认即可。（${m[1]}分钟无回复将自动确认）` : `この画面をお店の人に見せてください。確認されたら完了です。（${m[1]}分返事がなければ自動で確認されます）`],
  [/^취소 \(1분 안 무료 · (.+)\)$/, (m, l) => l === 'en' ? `Cancel (free within 1 min · ${m[1]})` : l === 'zh' ? `取消（1分钟内免费 · ${m[1]}）` : `キャンセル（1分以内無料 · ${m[1]}）`],
  [/^도보 (\d+)분 \+ 여유 (\d+)분 \(최대 (\d+)분\)$/, (m, l) => l === 'en' ? `${m[1]} min walk + ${m[2]} min buffer (max ${m[3]} min)` : l === 'zh' ? `步行${m[1]}分钟 + 余量${m[2]}分钟（最多${m[3]}分钟）` : `徒歩${m[1]}分 + 余裕${m[2]}分（最大${m[3]}分）`],
  [/^(.+)에서 만나요$/, (m, l) => l === 'en' ? `See you at ${words(m[1], l)}` : l === 'zh' ? `在${words(m[1], l)}见` : `${words(m[1], l)}で会いましょう`],
  [/^(.+)까지 길찾기 · 카카오맵$/, (m, l) => l === 'en' ? `Directions to ${words(m[1], l)} · KakaoMap` : l === 'zh' ? `导航到${words(m[1], l)} · Kakao地图` : `${words(m[1], l)}まで道案内 · カカオマップ`],
];

export function tr(raw: string, l: Lang): string {
  if (l === 'ko' || !/[가-힣]/.test(raw)) return raw;
  const lead = raw.match(/^\s*/)![0], tail = raw.match(/\s*$/)![0], s = raw.trim();
  if (/^· ./.test(s) && !D[s]) return lead + '· ' + tr(s.slice(2), l).trim() + tail;
  const one = (x: string, plain = false): string | null => {
    if (D[x]) return pick(D[x], l);
    if (W[x]) return pick(W[x], l);
    for (const [re, f] of P) { if (plain && x.includes(' · ') && !re.source.includes('·')) continue; const m = x.match(re); if (m) return f(m, l); }
    return null;
  };
  let out = one(s, true);
  if (out == null) {
    for (const sep of [' · ', ', ', ' / ']) {
      if (s.includes(sep)) { const parts = s.split(sep).map(p => one(p) ?? words(p, l)); out = parts.join(sep); break; }
    }
  }
  if (out == null) out = words(s, l);
  return lead + out + tail;
}

// ── 화면 따라가며 바꾸기 ──
const ORIG = new WeakMap<Node, string>();
const MINE = new WeakMap<Node, string>();
const ATTRS = ['placeholder', 'aria-label', 'title'];
let cur: Lang = 'ko', obs: MutationObserver | null = null;
const skip = (n: Node) => { const e = n.nodeType === 1 ? n as Element : n.parentElement; return !e || !!e.closest('script,style,[data-no-i18n],.leaflet-container,.map-wrap'); };
function doText(n: Text) {
  if (skip(n)) return;
  const v = n.nodeValue ?? '';
  if (MINE.get(n) === v) return;               // 내가 바꾼 값이면 그대로
  ORIG.set(n, v);                               // React가 새로 쓴 값 = 새 원문
  const t = tr(v, cur); if (t !== v) { MINE.set(n, t); n.nodeValue = t; } else MINE.delete(n);
}
function doEl(e: Element) {
  if (skip(e)) return;
  for (const a of ATTRS) {
    const v = e.getAttribute(a); if (v == null) continue;
    const k = 'data-i18n-' + a, mine = e.getAttribute(k + '-t');
    if (mine === v) continue;
    e.setAttribute(k, v); const t = tr(v, cur);
    if (t !== v) { e.setAttribute(k + '-t', t); e.setAttribute(a, t); } else e.removeAttribute(k + '-t');
  }
}
function walk(root: Node) {
  if (root.nodeType === 3) { doText(root as Text); return; }
  if (root.nodeType !== 1) return;
  doEl(root as Element);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n: Node | null; while ((n = w.nextNode())) n.nodeType === 3 ? doText(n as Text) : doEl(n as Element);
}
function restore() {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n: Node | null;
  while ((n = w.nextNode())) {
    if (n.nodeType === 3) { const o = ORIG.get(n); if (o != null && MINE.get(n) === n.nodeValue) n.nodeValue = o; MINE.delete(n); }
    else for (const a of ATTRS) { const e = n as Element, o = e.getAttribute('data-i18n-' + a); if (o != null && e.getAttribute('data-i18n-' + a + '-t') === e.getAttribute(a)) e.setAttribute(a, o); e.removeAttribute('data-i18n-' + a + '-t'); }
  }
}
export const getLang = (): Lang => { const v = localStorage.getItem('yoyo_lang'); return v === 'en' || v === 'zh' || v === 'ja' ? v : 'ko'; };
export function setLang(l: Lang) {
  localStorage.setItem('yoyo_lang', l);
  if (cur !== 'ko') restore();
  cur = l; document.documentElement.lang = l === 'zh' ? 'zh-Hans' : l;
  obs?.disconnect(); obs = null;
  if (l === 'ko') return;
  walk(document.body);
  obs = new MutationObserver(ms => { for (const m of ms) {
    if (m.type === 'characterData') doText(m.target as Text);
    else if (m.type === 'attributes') doEl(m.target as Element);
    else m.addedNodes.forEach(walk);
  } });
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  window.dispatchEvent(new Event('yoyo-lang'));
}

// 저장된 언어로 시작
if (typeof window !== 'undefined') { const l0 = getLang(); if (l0 !== 'ko') { if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', () => setLang(l0)); else setTimeout(() => setLang(l0), 0); } }
