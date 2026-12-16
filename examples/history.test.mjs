import assert from "node:assert/strict";
import { test } from "node:test";
import { historyLimit, readHistory } from "../src/lib/exploration-history.ts";
import { MAX_PROGRAM_BYTES } from "../src/lib/program-stream.ts";
import { declaredNumericState } from "../src/lib/exploration-context.ts";

const example = {
  id: "e609c95e-1c0c-4cd0-a3d6-b257888d2f71",
  title: "A saved experiment",
  program: 'root = Experiment("Saved", "neutral", [Note("Example")])',
  registry: "explain-anything-live-v10",
};

test("local history keeps well-formed, unique records and rejects unbounded data", () => {
  const invalid = { ...example, program: "x".repeat(MAX_PROGRAM_BYTES + 1) };
  assert.deepEqual(readHistory(JSON.stringify([invalid, example, { ...example, title: "Duplicate" }])), [example]);
  assert.deepEqual(readHistory(JSON.stringify(Array.from({ length: historyLimit + 1 }, () => example))), []);
  assert.deepEqual(readHistory("{broken"), []);
  assert.deepEqual(readHistory(JSON.stringify([{ ...example, registry: undefined }])), []);
});

test("storage keeps only bounded, declared numeric settings", () => {
  const defaults = { $rate: 2, $caption: "text", $limit: 5 };
  assert.deepEqual(declaredNumericState(defaults, { $rate: 0, $caption: 4, $limit: Infinity, $injected: 1 }), { $rate: 0 });
});

test("history preserves the original question and continuations without dropping older or otherwise valid records", () => {
  const followUps = ["How does a longer spring change its period?", "Where does the energy in an oscillating spring go?"];
  const saved = { ...example, question: "How does a spring oscillate?", followUps };
  assert.deepEqual(readHistory(JSON.stringify([saved])), [saved]);
  assert.deepEqual(readHistory(JSON.stringify([example])), [example]);
  const [withoutSuggestions] = readHistory(JSON.stringify([{ ...saved, followUps: ["bad"] }]));
  assert.equal(withoutSuggestions.program, example.program);
  assert.equal(withoutSuggestions.followUps, undefined);
});
