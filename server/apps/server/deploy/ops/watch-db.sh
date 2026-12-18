#!/bin/bash
# 시연용 DB 실시간 보기: 컨테이너 상태와 한 매장의 매칭요청(post)·콜(call) 상태를 0.7초마다 /tmp/yoyo-watch.txt에 쓴다.
# 시연 영상 아래쪽 터미널이 이 파일을 보여 준다.   사용: STORE_ID=st29eff4d238eac91e bash ops/watch-db.sh
STORE_ID=${STORE_ID:-st29eff4d238eac91e}
cd "$(dirname "$0")/.."
while true; do
 {
 echo "\$ docker compose ps"
 docker compose ps --format '{{.Name}}  {{.Status}}' | grep -E 'vapp-1|app-1|db-1|caddy-1'
 echo
 echo "\$ psql  매칭요청(post) · 콜(call) — $STORE_ID   $(TZ=Asia/Seoul date '+%H:%M:%S')"
 docker compose exec -T db psql -U yoyo -d yoyo -P pager=off -P footer=off -c "
 select * from (
  select pk, t, data->>'seat' as seat, data->>'status' as status, coalesce(data->'match'->>'status','') as step, coalesce(data->'match'->>'code','') as code,
   to_char(to_timestamp(coalesce((data->>'createdAt')::bigint,(data->>'at')::bigint,0)/1000) at time zone 'Asia/Seoul','HH24:MI:SS') as at
  from legacy_items where (t='post' and data->>'storeId'='$STORE_ID') or (t='call' and data->'match'->>'storeId'='$STORE_ID')
  order by coalesce((data->>'createdAt')::bigint,(data->>'at')::bigint,0) desc limit 5) x;" 2>&1
 } > /tmp/yoyo-watch.tmp; mv /tmp/yoyo-watch.tmp /tmp/yoyo-watch.txt; sleep 0.7
done
