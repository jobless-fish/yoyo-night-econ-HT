// 휴대폰 본인인증. 가입한 사람이 사업자등록증의 대표자 본인인지 확인한다.
// 지금은 시연용(demo)만 동작한다. 실서비스는 사업자 계약 후 PortOne 본인인증(다날 등)으로 바꾼다:
//   1) 화면에서 PortOne.requestIdentityVerification({ storeId, channelKey, identityVerificationId })
//   2) 서버에서 GET https://api.portone.io/identity-verifications/{id} 로 결과(verifiedCustomer.name, phoneNumber) 확인
//   3) 그 이름이 대표자 이름과 같은지 비교
// 아래 함수 모양(보내기 → 확인 → 이름 돌려받기)을 유지하면 화면 코드는 그대로 둘 수 있다.

export type IdentityResult = { ok: true; name: string; phone: string; demo: boolean } | { ok: false; error: string };

export const IDENTITY_PROVIDER: 'demo' | 'portone' = 'demo';

const pending = new Map<string, { code: string; name: string; at: number }>();

export const phoneValid = (p: string) => /^01[016789]\d{7,8}$/.test(p.replace(/\D/g, ''));

// 인증번호 보내기. 시연용은 문자를 보내지 않고 화면에 번호를 보여 준다.
export function sendIdentityCode(name: string, phone: string): { ok: true; demoCode: string } | { ok: false; error: string } {
  const p = phone.replace(/\D/g, '');
  if (!name.trim()) return { ok: false, error: '대표자 이름을 먼저 입력해 주세요.' };
  if (!phoneValid(p)) return { ok: false, error: '휴대폰 번호를 다시 확인해 주세요.' };
  const code = String(Math.floor(100000 + Math.random() * 900000));
  pending.set(p, { code, name: name.trim(), at: Date.now() });
  return { ok: true, demoCode: code };
}

// 인증번호 확인. 3분이 지나면 다시 받아야 한다.
export function confirmIdentityCode(phone: string, code: string): IdentityResult {
  const p = phone.replace(/\D/g, '');
  const s = pending.get(p);
  if (!s) return { ok: false, error: '인증번호를 먼저 받아 주세요.' };
  if (Date.now() - s.at > 3 * 60000) { pending.delete(p); return { ok: false, error: '인증번호 시간이 지났어요. 다시 받아 주세요.' }; }
  if (code.trim() !== s.code) return { ok: false, error: '인증번호가 달라요.' };
  pending.delete(p);
  return { ok: true, name: s.name, phone: p, demo: true };
}
