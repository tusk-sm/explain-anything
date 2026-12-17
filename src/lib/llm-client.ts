import { createOpenAI } from "@ai-sdk/openai";

type Environment = Record<string, string | undefined>;
export type LLMConfig = {
  baseURL: string;
  apiKey: string;
  model: string;
  openRouter: boolean;
  renderReasoning: "none" | "low";
  source: "generic" | "legacy-openrouter";
};

export class LLMConfigurationError extends Error {
  constructor(message: string) { super(message); this.name = "LLMConfigurationError"; }
}

const value = (env: Environment, name: string) => env[name]?.trim() || undefined;

export function resolveLLMConfig(env: Environment = process.env): LLMConfig | null {
  const generic = ["LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"].some((name) => value(env, name));
  const names = generic ? ["LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"] : ["OPENROUTER_API_KEY", "OPENROUTER_MODEL"];
  if (!generic && !names.some((name) => value(env, name))) return null;
  const missing = names.filter((name) => !value(env, name));
  if (missing.length) throw new LLMConfigurationError(`Missing LLM settings: ${missing.join(", ")}.`);

  const endpoint = generic ? value(env, "LLM_BASE_URL")! : "https://openrouter.ai/api/v1";
  let url: URL;
  try { url = new URL(endpoint); }
  catch { throw new LLMConfigurationError("LLM_BASE_URL must be an absolute HTTP or HTTPS API base URL."); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new LLMConfigurationError("LLM_BASE_URL must use HTTP or HTTPS and contain no credentials, query, or fragment.");
  if (/\/(?:chat\/completions|responses|messages)\/?$/.test(url.pathname))
    throw new LLMConfigurationError("LLM_BASE_URL must be the API base URL; the client appends /chat/completions.");
  const openRouter = ["openrouter.ai", "eu.openrouter.ai"].includes(url.hostname);
  const reasoning = value(env, "LLM_RENDER_REASONING");
  if (reasoning && !["none", "low"].includes(reasoning))
    throw new LLMConfigurationError("LLM_RENDER_REASONING must be none or low.");

  return {
    baseURL: url.toString().replace(/\/+$/, ""),
    apiKey: value(env, generic ? "LLM_API_KEY" : "OPENROUTER_API_KEY")!,
    model: value(env, generic ? "LLM_MODEL" : "OPENROUTER_MODEL")!,
    openRouter,
    renderReasoning: reasoning === "low" || (!reasoning && env.OPENROUTER_RENDER_REASONING === "low") ? "low" : "none",
    source: generic ? "generic" : "legacy-openrouter",
  };
}

export function effectiveReasoning(config: LLMConfig | null) {
  return config?.openRouter ? config.renderReasoning : "provider-default";
}

// Used only by the server route. Endpoint and credentials never come from the question.
export function createLLM(config: LLMConfig, fetchImplementation: typeof fetch = fetch) {
  const provider = createOpenAI({
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    fetch: config.openRouter ? (url, init) => {
      const body = JSON.parse(String(init?.body));
      const effort = body.stream ? config.renderReasoning : "low";
      return fetchImplementation(url, { ...init, body: JSON.stringify({ ...body, reasoning: { effort, exclude: true } }) });
    } : fetchImplementation,
  });
  return provider.chat(config.model);
}
