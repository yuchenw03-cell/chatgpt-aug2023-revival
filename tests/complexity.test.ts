import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  classifyComplexity,
  TIER_LIMITS,
  type BudgetTier,
} from "../server/complexity.ts";

type Case = {
  text: string;
  files?: { name: string; size?: number }[];
  sessionFileCount?: number;
  previous?: { tier?: BudgetTier; tripped: boolean; endedWithError: boolean };
  expect: BudgetTier;
  repair?: number;
};
const cases: Case[] = JSON.parse(
  readFileSync(new URL("./fixtures/complexity.json", import.meta.url), "utf8")
);

test("complexity fixtures land on their expected tier", () => {
  const misses: string[] = [];
  for (const c of cases) {
    const r = classifyComplexity({
      text: c.text,
      files: c.files || [],
      sessionFileCount: c.sessionFileCount || 0,
      previous: c.previous,
    });
    if (r.tier !== c.expect)
      misses.push(
        `${JSON.stringify(c.text)} → ${r.tier} (score ${r.score}: ${r.reasons.join(", ")}), expected ${c.expect}`
      );
    if (c.repair !== undefined) assert.equal(r.extraRepairCredits, c.repair);
  }
  assert.ok(cases.length >= 55, "fixture set should stay broad");
  assert.deepEqual(misses, []);
});

test("tier limits grow monotonically and T2 is at least the old fixed budget", () => {
  assert.ok(TIER_LIMITS.T2.rounds >= 5 && TIER_LIMITS.T2.calls >= 8);
  const order: BudgetTier[] = ["T0", "T1", "T2", "T3", "T4"];
  for (let i = 1; i < order.length; i++) {
    const a = TIER_LIMITS[order[i - 1]];
    const b = TIER_LIMITS[order[i]];
    assert.ok(b.rounds >= a.rounds && b.calls >= a.calls && b.timeMs >= a.timeMs);
  }
});

test("reasons explain the score", () => {
  const r = classifyComplexity({
    text: "合并这两个表，按地区做回归",
    files: [{ name: "a.csv" }, { name: "b.csv" }],
    sessionFileCount: 0,
  });
  assert.ok(r.reasons.includes("2 files"));
  assert.ok(r.reasons.includes("statistics"));
  assert.ok(r.reasons.includes("data cleaning"));
});
