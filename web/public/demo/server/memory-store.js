// 흐름 체험 페이지용 저장소: 실서버 legacy_items(pk, t, data jsonb, ttl) 테이블과 같은 규칙을 탭 메모리 Map으로 흉내 낸다.
// 규칙 출처: server/apps/server/src/legacy/index.ts의 createLegacy() — get · put(onlyNew) · del · scan · addOffer · swap
const conflict = () => Object.assign(new Error('exists'), { name: 'ConditionalCheckFailedException' });
const clone = v => JSON.parse(JSON.stringify(v));

export function createMemoryStore(onChange = () => {}) {
  const rows = new Map(); // pk → { pk, t, data, ttl }
  const alive = r => r && (r.ttl == null || r.ttl > Date.now() / 1000);
  const write = item => { rows.set(item.pk, { pk: item.pk, t: String(item.t ?? ''), data: clone(item), ttl: Number.isFinite(item.ttl) ? item.ttl : null }); onChange(item.pk); };
  return {
    rows: () => [...rows.values()].filter(alive),
    clear: () => { rows.clear(); onChange(''); },
    get: async pk => { const r = rows.get(pk); return alive(r) ? clone(r.data) : undefined; },
    put: async (item, onlyNew) => {
      // DynamoDB attribute_not_exists(pk)와 같게: 만료된 항목은 없는 것으로 본다.
      if (onlyNew && alive(rows.get(item.pk))) throw conflict();
      write(item); return item;
    },
    del: async pk => { rows.delete(pk); onChange(pk); },
    scan: async t => [...rows.values()].filter(r => r.t === t && alive(r)).map(r => clone(r.data)),
    addOffer: async (pk, storeId, offer) => {
      const r = rows.get(pk); if (!alive(r) || r.data.status !== 'open') throw conflict();
      r.data.offers = Object.assign(r.data.offers || {}, { [storeId]: clone(offer) }); onChange(pk);
    },
    // 원자적 교체: data[field]가 아직 expect일 때만 item으로 바꾼다 (매칭요청 홀드).
    swap: async (item, field, expect) => {
      const r = rows.get(item.pk); if (!alive(r) || String(r.data[field]) !== expect) throw conflict();
      write(item);
    },
  };
}
