#!/usr/bin/env node
// 흐름 체험 페이지(/demo.html)가 쓰는 브라우저용 서버를 만든다.
// 실서버 코드 server/apps/server/src/legacy/jaricall.mjs를 고치지 않고 그대로 가져와, Node 전용 import만 public/demo/server/node-shim.js로 바꾼다.
// 원본이 바뀌면 이 스크립트를 다시 돌린다:  node scripts/build-demo-server.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const legacy = path.resolve(web, "../server/apps/server/src/legacy");
const out = path.join(web, "public/demo/server");
mkdirSync(out, { recursive: true });

const head = "// 자동 생성 파일입니다. 고치지 마세요. 원본: server/apps/server/src/legacy/";
let src = readFileSync(path.join(legacy, "jaricall.mjs"), "utf8");
const swaps = [
  ["import { readFileSync } from 'node:fs';\n", ""],
  ["import { randomBytes, randomInt, scryptSync, timingSafeEqual, createHash } from 'node:crypto';\n",
    "import { readFileSync, randomBytes, randomInt, scryptSync, timingSafeEqual, createHash, Buffer, process } from './node-shim.js';\n"],
];
for (const [from, to] of swaps) {
  if (!src.includes(from)) throw new Error("원본 import 줄이 바뀌었어요: " + from.trim());
  src = src.replace(from, to);
}
writeFileSync(path.join(out, "jaricall.js"), `${head}jaricall.mjs (scripts/build-demo-server.mjs가 import 두 줄만 바꿈)\n${src}`);

for (const name of ["seeds", "demo-stores"]) {
  const data = JSON.parse(readFileSync(path.join(legacy, name + ".json"), "utf8"));
  writeFileSync(path.join(out, name + ".js"), `${head}${name}.json\nexport default ${JSON.stringify(data)};\n`);
}
console.log("public/demo/server: jaricall.js · seeds.js · demo-stores.js");
