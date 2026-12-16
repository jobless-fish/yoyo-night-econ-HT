import { test } from "node:test";
import assert from "node:assert/strict";
import { postWebhook, splitForDiscord } from "./discord.ts";

const fences = (s: string) => (s.match(/^\s*```/gm) ?? []).length;

test("짧은 글은 한 조각", () => {
  assert.deepEqual(splitForDiscord("안녕\n하세요"), ["안녕\n하세요"]);
});

test("모든 조각이 한도 안이고 코드 블록이 조각마다 닫힌다", () => {
  const prompt = ["```text", ...Array.from({ length: 120 }, (_, i) => `규칙 ${i} 손님이 고른 혜택 옵션을 매칭에 고정`), "```"].join("\n");
  const text = `## 다음 작업\n${"설명 줄\n".repeat(40)}${prompt}\n끝`;
  const chunks = splitForDiscord(text);
  assert.ok(chunks.length >= 2);
  for (const c of chunks) {
    assert.ok(c.length <= 1900, `길이 ${c.length}`);
    assert.equal(fences(c) % 2, 0, "코드 블록이 열린 채 끝나면 안 됨");
  }
  assert.match(chunks[1], /^```text/, "이어지는 조각은 같은 언어로 다시 연다");
  const rejoined = chunks.join("\n").replace(/```\n```text\n/g, "");
  for (let i = 0; i < 120; i++) assert.ok(rejoined.includes(`규칙 ${i} `));
});

test("아주 긴 한 줄도 나눈다", () => {
  const chunks = splitForDiscord("가".repeat(5000));
  assert.ok(chunks.length >= 3);
  assert.equal(chunks.join(""), "가".repeat(5000));
});

test("빈 코드 블록 조각은 보내지 않는다", () => {
  for (const c of splitForDiscord("a\n```text\n```\nb")) assert.notEqual(c.replace(/```\w*/g, "").trim(), "");
});

test("429면 retry_after만큼 기다렸다 다시 보내고, @멘션을 막는다", async () => {
  const calls: { url: string; body: string }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    calls.push({ url, body: String(init.body) });
    return calls.length === 1
      ? new Response(JSON.stringify({ retry_after: 0.01 }), { status: 429 })
      : new Response("{}", { status: 200 });
  };
  await postWebhook("https://discord.example/api/webhooks/1/x", { content: "@everyone 안녕" }, { fetchImpl: fake });
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\?wait=true$/);
  assert.deepEqual(JSON.parse(calls[1].body).allowed_mentions, { parse: [] });
});

test("400은 바로 실패", async () => {
  const fake = async () => new Response("bad", { status: 400 });
  await assert.rejects(postWebhook("https://d.example/w", { content: "x" }, { fetchImpl: fake }), /400/);
});
