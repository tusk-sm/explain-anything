import assert from "node:assert/strict";
import { test } from "node:test";
import { explorationFollowUps, followUpQuestions } from "../src/lib/follow-up-questions.ts";

test("follow-ups are useful-sized, distinct plain questions rather than unchecked model metadata", () => {
  const questions = ["How do satellites change their orbits?", "Why do astronauts feel weightless in orbit?"];
  assert.deepEqual(followUpQuestions.parse(questions.map((question) => ` ${question} `)), questions);
  assert.equal(followUpQuestions.safeParse([questions[0], questions[0].toUpperCase()]).success, false);
  assert.equal(followUpQuestions.safeParse([...questions, ...questions]).success, false);
  assert.deepEqual(explorationFollowUps(questions, "Satellites"), questions.map((question) => ({ label: question, question })));
});

test("older answers get self-contained continuations with the original topic, not the next draft question", () => {
  const suggestions = explorationFollowUps(undefined, "How do satellites stay in orbit?");
  assert.equal(suggestions.length, 3);
  for (const { question } of suggestions) assert.match(question, /satellites stay in orbit/);
  assert.ok(followUpQuestions.safeParse(suggestions.map(({ question }) => question)).success);
});
