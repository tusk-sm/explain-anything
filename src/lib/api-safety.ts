import { z } from "zod";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const internal = new URL(request.url);
  const host = request.headers.get("host") ?? internal.host;
  const scheme = request.headers.get("x-forwarded-proto") ?? internal.protocol.slice(0, -1);
  let expected: string;
  try { expected = new URL(`${scheme}://${host}`).origin; }
  catch { throw new ApiError(403, "Invalid request origin."); }
  if (!origin || origin !== expected || request.headers.get("sec-fetch-site") === "cross-site")
    throw new ApiError(403, "This action must be sent from this site.");
}
export async function readJson<T>(request: Request, schema: z.ZodType<T>, maxBytes = 160 * 1024): Promise<T> {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new ApiError(415, "Expected JSON.");
  if (!request.body) throw new ApiError(400, "Expected a request body.");
  let size = 0;
  const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > maxBytes) controller.error(new ApiError(413, "Request too large."));
      else controller.enqueue(chunk);
    },
  }));
  let input: unknown;
  try { input = await new Response(body).json(); }
  catch { throw new ApiError(size > maxBytes ? 413 : 400, size > maxBytes ? "Request too large." : "Invalid JSON."); }
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "Check the supplied fields.");
  return parsed.data;
}
export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}
export function apiFailure(error: unknown) {
  return error instanceof ApiError ? json({ error: error.message }, error.status)
    : json({ error: "The account service is unavailable. Please try again." }, 503);
}
