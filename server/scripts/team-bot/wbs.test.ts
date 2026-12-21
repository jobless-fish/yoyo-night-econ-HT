import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { findWpIds, parseDeps, parseMinutes, parseWbs } from "./wbs.ts";

const md = readFileSync(fileURLToPath(new URL("../../docs/WBS.md", import.meta.url)), "utf8");

test("docs/WBS.md에서 WP 34개(선택 1개 포함)와 역할 5개를 읽는다", () => {
  const { wps, parts } = parseWbs(md);
  assert.equal(wps.length, 34);
  assert.equal(wps.filter((w) => w.optional).map((w) => w.id).join(), "W2-P1");
  assert.deepEqual(
    parts.map((p) => `${p.id}:${p.name}`),
    ["A:프론트 담당", "B:백엔드 담당", "C:데이터 담당", "D:디자인 담당", "E:PM"],
  );
});

test("공동 담당 · 시간 · 선행을 읽는다", () => {
  const { wps } = parseWbs(md);
  const get = (id: string) => wps.find((w) => w.id === id)!;
  assert.deepEqual(get("W2-4").owners, ["C", "A"]);
  assert.deepEqual(get("W2-10").owners, ["E", "D"]);
  assert.equal(get("W2-10").humanMin, 240);
  assert.deepEqual(get("W1-11").deps, ["W1-8", "W1-9"]);
  assert.deepEqual(get("W2-4").deps, ["W0-5", "W1-1"]);
  assert.deepEqual(get("W2-7").deps, ["W1-6", "W1-10"]);
  assert.equal(get("W1-4").title.includes("**"), false);
});

test("parseMinutes · parseDeps", () => {
  assert.equal(parseMinutes("20분"), 20);
  assert.equal(parseMinutes("4시간"), 240);
  assert.equal(parseMinutes("1.5시간"), 90);
  assert.equal(parseMinutes("—"), 0);
  assert.deepEqual(parseDeps("W0-3·4"), ["W0-3", "W0-4"]);
  assert.deepEqual(parseDeps("—"), []);
});

test("findWpIds는 W1-1과 W1-10을 구분하고 여러 표기를 인식한다", () => {
  assert.deepEqual(findWpIds("wp/W1-10-dashboard"), ["W1-10"]);
  assert.deepEqual(findWpIds("wp/w1-1-match-request"), ["W1-1"]);
  assert.deepEqual(findWpIds("[W2-P1] 상권 리포트"), ["W2-P1"]);
  assert.deepEqual(findWpIds("feat/w2_p1"), ["W2-P1"]);
  assert.deepEqual(findWpIds("W1-4: 수락 + W1-5 준비"), ["W1-4", "W1-5"]);
  assert.deepEqual(findWpIds("AW1-4 HW1-4x"), []);
  assert.deepEqual(findWpIds("W9-9 W1-4", new Set(["W1-4"])), ["W1-4"]);
});
