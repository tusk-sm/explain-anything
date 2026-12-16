import type { UIMessageChunk } from "ai";
import { experimentCheck, type ExperimentCheck } from "./experiment-check.ts";
import { followUpQuestions } from "./follow-up-questions.ts";
import { z } from "zod";

export const MAX_PROGRAM_BYTES = 128 * 1024;

export async function readProgramStream(
  stream: ReadableStream<UIMessageChunk>,
  signal: AbortSignal,
  onPartial?: (program: string) => void,
  onCheck?: (contract: ExperimentCheck) => void,
  onFollowUps?: (questions: string[]) => void,
  onPersistence?: (info: { saved: boolean; reused: boolean }) => void,
): Promise<string | null> {
  const reader = stream.getReader();
  const cancel = () => reader.cancel().catch(() => {});
  const onAbort = () => void cancel();
  signal.addEventListener("abort", onAbort, { once: true });

  const encoder = new TextEncoder();
  let size = 0;
  let program = "";
  let finished = false;
  let hasCheck = false;
  let hasFollowUps = false;
  try {
    signal.throwIfAborted();
    while (true) {
      const { done, value: chunk } = await reader.read();
      signal.throwIfAborted();
      if (done) return finished ? program : null;
      if (chunk.type === "error" || chunk.type === "abort") throw new Error("Stream failed.");
      if (chunk.type === "finish") finished = chunk.finishReason === "stop";
      if (chunk.type === "data-persistence" && "data" in chunk) {
        const info = z.object({ saved: z.boolean(), reused: z.boolean() }).safeParse(chunk.data);
        if (info.success) onPersistence?.(info.data);
      }
      if (chunk.type === "data-experiment-check" && "data" in chunk) {
        const parsed = experimentCheck.safeParse(chunk.data);
        if (hasCheck || !parsed.success) throw new Error("Invalid experiment check.");
        hasCheck = true;
        onCheck?.(parsed.data);
      }
      if (chunk.type === "data-follow-up-questions" && "data" in chunk && !hasFollowUps) {
        const parsed = followUpQuestions.safeParse(chunk.data);
        if (parsed.success) {
          hasFollowUps = true;
          onFollowUps?.(parsed.data);
        }
      }
      if (chunk.type === "text-delta") {
        size += encoder.encode(chunk.delta).byteLength;
        if (size > MAX_PROGRAM_BYTES) throw new Error("Program too large.");
        program += chunk.delta;
        onPartial?.(program);
      }
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    await cancel();
    reader.releaseLock();
  }
}
