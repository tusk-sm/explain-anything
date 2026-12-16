import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { ApiError, readJson, sameOrigin } from "../src/lib/api-safety.ts";
import { questionKey, sharedExploration } from "../src/lib/cloud-schema.ts";
import { validateSavedScene, promptLibrary } from "../src/lib/server-scene.ts";

const scene = { id: "e609c95e-1c0c-4cd0-a3d6-b257888d2f71", title: "A factual answer", question: "What is a prime number?",
  registry: promptLibrary.id, program: 'root = Experiment("Prime numbers", "math", [Note("A prime has exactly two positive divisors.")])',
  contract: { interaction: "none", check: null } };

test("stored scenes are revalidated against the current registry and OpenUI rules", () => {
  assert.ok(validateSavedScene(scene));
  assert.equal(validateSavedScene({ ...scene, registry: "obsolete" }), null);
  assert.equal(validateSavedScene({ ...scene, program: '<script>alert(1)</script>' }), null);
  assert.equal(validateSavedScene({ ...scene, program: 'root = Unknown("hello")' }), null);
  assert.equal(validateSavedScene({ ...scene, program: "x".repeat(128 * 1024 + 1) }), null);
  assert.equal(validateSavedScene({ ...scene, state: { $t: Infinity } }), null);
  assert.ok(sharedExploration.safeParse({ exploration: scene, likes: 0, liked: false }).success);
});

test("reuse keys preserve case, punctuation, and mathematical distinctions", () => {
  assert.equal(questionKey("  How  does\nlight travel? "), "How does light travel?");
  for (const [a, b] of [["What is x²?", "What is x2?"], ["What is A?", "What is a?"], ["Is it safe?", "Is it safe!"]])
    assert.notEqual(questionKey(a), questionKey(b));
});

test("cookie-authenticated changes reject missing and cross-site origins", () => {
  const request = (origin, site) => new Request("https://example.test/api/account", { method: "POST",
    headers: { ...(origin ? { origin } : {}), ...(site ? { "sec-fetch-site": site } : {}) } });
  assert.doesNotThrow(() => sameOrigin(request("https://example.test", "same-origin")));
  assert.doesNotThrow(() => sameOrigin(new Request("http://localhost:3000/api/account", { headers: {
    origin: "https://example.test", host: "example.test", "x-forwarded-proto": "https",
  } })));
  for (const req of [request(null), request("https://attacker.test"), request("https://example.test", "cross-site")])
    assert.throws(() => sameOrigin(req), (error) => error instanceof ApiError && error.status === 403);
});

test("JSON inputs are bounded by actual streamed bytes, even without content-length", async () => {
  const req = (body, contentType = "application/json") => new Request("http://localhost/api", { method: "POST", body,
    headers: { "content-type": contentType } });
  assert.deepEqual(await readJson(req('{"name":"fine"}'), z.object({ name: z.string() }), 32), { name: "fine" });
  await assert.rejects(readJson(req(JSON.stringify({ name: "я".repeat(40) })), z.unknown(), 64), (e) => e.status === 413);
  await assert.rejects(readJson(req("{"), z.unknown()), (e) => e.status === 400);
  await assert.rejects(readJson(req("{}", "text/plain"), z.unknown()), (e) => e.status === 415);
});
