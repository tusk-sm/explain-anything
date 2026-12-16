import assert from "node:assert/strict";
import { test } from "node:test";
import { parseExperimentPlan } from "../src/lib/experiment-plan.ts";

const comparison = { prediction: "После другого разрыва лампа тоже погаснет", change: "Положение выключателя", fixed: "Источник и лампа", observation: "Лампа загорается при замыкании" };
const source = `root = ExperimentPlan({takeaway: "Замкнутая цепь", mechanism: "Движение зарядов", action: "Нажми на выключатель", before: "Цепь разомкнута", after: "Цепь замкнута", assumptions: "Схема", comparison: ${JSON.stringify(comparison)}, check: {interaction: "click", from: 0, to: 1, property: "opacity", direction: "increase"}})`;

test("the planner accepts one bounded OpenUI experiment plan", () => {
  assert.deepEqual(parseExperimentPlan(source), {
    takeaway: "Замкнутая цепь",
    mechanism: "Движение зарядов",
    interaction: "click",
    action: "Нажми на выключатель",
    before: "Цепь разомкнута",
    after: "Цепь замкнута",
    assumptions: "Схема",
    comparison,
    check: { state: "$input", from: 0, to: 1, property: "opacity", direction: "increase" },
  });
  assert.deepEqual(parseExperimentPlan(source.slice("root = ".length)), parseExperimentPlan(source));
});

test("the planner rejects incomplete, unsupported and non-observable plans", () => {
  for (const invalid of [
    source.slice(0, -1),
    source.replace('"click"', '"rotate"'),
    source.replace('"Цепь замкнута"', '"Цепь разомкнута"'),
    source.replace('"Схема"', '"x".repeat(900)'),
    source.replace('to: 1', 'to: 0'),
    source.replace('property: "opacity"', 'property: "text"'),
    source.replace(`comparison: ${JSON.stringify(comparison)}, `, ""),
    source.replace(comparison.fixed, comparison.change),
    source.replace("Схема", "x".repeat(651)),
    source + "\nextra = Note(\"unrelated\")",
    "comment\n" + source,
  ]) {
    assert.equal(parseExperimentPlan(invalid), null);
  }
});

test("a static plan has no interactive check", () => {
  const plan = parseExperimentPlan('root = ExperimentPlan({takeaway: "Answer", mechanism: "Reason", action: "none", before: "none", after: "none", assumptions: "Static", check: "none"})');
  assert.equal(plan?.interaction, "none");
  assert.equal(plan.check, null);
});

test("a motion comparison preserves a bounded observation time separate from the clock control", () => {
  const timed = source.replace('direction: "increase"', 'direction: "increase", atTime: 1');
  assert.equal(parseExperimentPlan(timed)?.check.atTime, 1);
  assert.equal(parseExperimentPlan(timed.replace("atTime: 1", "atTime: -1")), null);
  assert.equal(parseExperimentPlan(timed.replace('"click"', '"timeline"')), null);
  assert.equal(parseExperimentPlan(timed.replace('"opacity"', '"onsetTime"')), null);
});

test("the checked event needs a control separate from the clock", () => {
  const eventPlan = source.replace('"opacity"', '"onsetTime"');
  assert.equal(parseExperimentPlan(eventPlan)?.check.property, "onsetTime");
  assert.equal(parseExperimentPlan(eventPlan.replace('"click"', '"timeline"')), null);
});

test("follow-up suggestions never turn an otherwise valid experiment into a failed plan", () => {
  const questions = ["What changes when two lamps are connected in series?", "How does electrical resistance affect current in a closed circuit?"];
  const withSuggestions = (followUps) => source.replace("takeaway:", `followUps: ${JSON.stringify(followUps)}, takeaway:`);
  assert.deepEqual(parseExperimentPlan(withSuggestions(questions)).followUps, questions);
  for (const invalid of [123, [], ["Short"], [...questions, ...questions], [questions[0], questions[0]], ["x".repeat(181), questions[1]]]) {
    const result = parseExperimentPlan(withSuggestions(invalid));
    assert.equal(result?.interaction, "click");
    assert.equal(result.followUps, undefined);
  }
});
