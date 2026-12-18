// UI 아이콘 생성기 — Flaticon UIcons(Regular Rounded)에서 쓰는 아이콘만 골라 SVG 컴포넌트로 만든다.
// 아이콘을 직접 그리지 않고, 이 목록에 이름만 추가한 뒤 `npm run icons` 를 실행한다.
//   이름 찾기: https://www.flaticon.com/uicons  (Regular · Rounded, 예: fi-rr-home → 'home')
//   채운 모양(Solid Rounded)은 'sr:' 를 앞에 붙인다 (예: 'sr:star').
// 결과: src/icons/uicons.tsx (직접 고치지 않는다)
// 라이선스: Uicons by Flaticon — 무료 사용 시 출처 표기 필요 (앱의 '데이터 출처'에 표기)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const opentype = require('opentype.js');

// ── 앱에서 쓰는 아이콘 [컴포넌트 이름, UIcons 이름] ───────────────
const ICONS = [
  ['ArrowRightIcon', 'arrow-right'],
  ['ChevronLeftIcon', 'angle-small-left'],
  ['ChevronRightIcon', 'angle-small-right'],
  ['ChevronDownIcon', 'angle-small-down'],
  ['Cross2Icon', 'cross-small'],
  ['HomeIcon', 'home'],
  ['PersonIcon', 'user'],
  ['BookmarkIcon', 'bookmark'],
  ['SewingPinIcon', 'marker'],
  ['CameraIcon', 'camera'],
  ['BellIcon', 'bell'],
  ['CheckIcon', 'check'],
  ['InfoCircledIcon', 'info'],
  ['StarIcon', 'star'],
  ['StarFilledIcon', 'sr:star'],
  ['MoonIcon', 'moon'],
  ['MagnifyingGlassIcon', 'search'],
  ['SparklesIcon', 'sparkles'],
  ['PaperPlaneIcon', 'paper-plane-top'],
  ['InboxInIcon', 'inbox-in'],
];

const pkg = dirname(require.resolve('@flaticon/flaticon-uicons/package.json'));
const sets = {
  rr: { css: 'css/regular/rounded.css', font: 'uicons-regular-rounded' },
  sr: { css: 'css/solid/rounded.css', font: 'uicons-solid-rounded' },
};
const cache = {};
function load(set) {
  if (cache[set]) return cache[set];
  const css = readFileSync(join(pkg, sets[set].css), 'utf8');
  const woff = css.match(new RegExp(`\\.\\./(${sets[set].font}-[A-Z0-9]+\\.woff)\\)`))?.[1];
  if (!woff) throw new Error(`${set}: woff 파일을 찾지 못했어요`);
  const buf = readFileSync(join(pkg, 'css', woff));
  const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  return (cache[set] = { css, font });
}

const out = [];
for (const [comp, spec] of ICONS) {
  const [set, name] = spec.includes(':') ? spec.split(':') : ['rr', spec];
  const { css, font } = load(set);
  const m = css.match(new RegExp(`\\.fi-${set}-${name.replace(/[-]/g, '\\-')}:before\\{content:"\\\\([0-9a-f]+)"`));
  if (!m) throw new Error(`아이콘 이름을 찾지 못했어요: fi-${set}-${name}`);
  const glyph = font.charToGlyph(String.fromCodePoint(parseInt(m[1], 16)));
  const upm = font.unitsPerEm;
  const d = glyph.getPath(0, font.ascender, upm).toPathData(2);
  if (!d) throw new Error(`빈 아이콘: fi-${set}-${name}`);
  const top = font.ascender - upm; // 글꼴 상자를 0..upm 정사각형으로 맞춘다
  out.push({ comp, d, view: `0 ${top < 0 ? 0 : top} ${upm} ${upm}`, src: `fi-${set}-${name}` });
}

const file = `// 자동 생성 파일 — 직접 고치지 말고 scripts/uicons.mjs 의 목록을 고친 뒤 \`npm run icons\`.
// 아이콘: Uicons by Flaticon (https://www.flaticon.com/uicons) · Regular/Solid Rounded
import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { width?: number | string; height?: number | string };
function make(d: string, viewBox: string, name: string) {
  const Icon = ({ width = 15, height = 15, ...rest }: IconProps) => (
    <svg viewBox={viewBox} width={width} height={height} fill="currentColor" aria-hidden="true" focusable="false" {...rest}>
      <path d={d} />
    </svg>
  );
  Icon.displayName = name;
  return Icon;
}

${out.map(o => `/** ${o.src} */\nexport const ${o.comp} = make(${JSON.stringify(o.d)}, '${o.view}', '${o.comp}');`).join('\n')}
`;
const dest = join(process.cwd(), 'src/icons/uicons.tsx');
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, file);
console.log(`아이콘 ${out.length}개 → src/icons/uicons.tsx`);
