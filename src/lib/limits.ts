export const MAX_QUESTION_LENGTH = 2000;
export const PLAN_TIMEOUT_MS = 45_000;
// The plan now contains several actions and observations. Reasoning shares this token budget.
export const PLAN_MAX_OUTPUT_TOKENS = 8000;
export const SCENE_TIMEOUT_MS = 120_000;
// OpenRouter counts reasoning and visible scene text against the same output budget.
export const SCENE_MAX_OUTPUT_TOKENS = 32_000;
