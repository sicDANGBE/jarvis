import test from "node:test";
import assert from "node:assert/strict";
import { SettingsManager } from "@earendil-works/pi-coding-agent";
import { applyCompactionThreshold, compactionReserveTokens } from "../dist/compaction-threshold.js";

const big = { provider: "p", id: "big", contextWindow: 1_000_000 } as never;
const small = { provider: "p", id: "small", contextWindow: 200_000 } as never;

await test("the threshold moves pi's trigger earlier, never later", () => {
  assert.equal(compactionReserveTokens(16_384, 1_000_000, 400_000), 600_000);
  // A window smaller than the threshold keeps pi's own trigger.
  assert.equal(compactionReserveTokens(16_384, 200_000, 400_000), 16_384);
  assert.equal(compactionReserveTokens(16_384, 1_000_000, undefined), 16_384);
  assert.equal(compactionReserveTokens(16_384, undefined, 400_000), 16_384);
});

await test("a wrapped SettingsManager compacts at the threshold, read at every check", () => {
  const settings = SettingsManager.inMemory({});
  let threshold: number | undefined = 400_000;
  applyCompactionThreshold(settings, () => threshold);
  applyCompactionThreshold(settings, () => 1); // a second wrap is ignored
  assert.equal(settings.getCompactionSettings(big).reserveTokens, 600_000);
  assert.equal(settings.getCompactionSettings(small).reserveTokens, 16_384);
  threshold = 800_000;
  assert.equal(settings.getCompactionSettings(big).reserveTokens, 200_000);
  threshold = undefined;
  assert.equal(settings.getCompactionSettings(big).reserveTokens, 16_384);
});

await test("a per-model reserve the user wrote in pi's settings wins", () => {
  const settings = SettingsManager.inMemory({
    compaction: { modelOverrides: { "p/big": { reserveTokens: 50_000 } } },
  });
  applyCompactionThreshold(settings, () => 400_000);
  assert.equal(settings.getCompactionSettings(big).reserveTokens, 50_000);
});
