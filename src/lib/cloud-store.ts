import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "./api-safety";
import { validateSavedScene } from "./server-scene";
import type { SavedExploration } from "./exploration-history";

export async function requireUser(client: SupabaseClient) {
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) throw new ApiError(401, "Sign in to continue.");
  return user;
}
export async function storeScene(client: SupabaseClient, input: SavedExploration, metadata: object = {}) {
  const scene = validateSavedScene(input);
  if (!scene) throw new ApiError(422, "This explanation is incompatible or failed validation.");
  const { id, state = {}, ...payload } = scene;
  const { error } = await client.from("ea_explanations").upsert({ id, payload, state, metadata }, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw new ApiError(503, "The explanation could not be saved. Please try again.");
  // RLS protects ownership; the program cannot be overwritten by an upsert.
  const { data: existing, error: readError } = await client.from("ea_explanations").select("payload").eq("id", id).maybeSingle();
  if (readError || !existing) throw new ApiError(404, "Explanation not found.");
  if (existing.payload.program !== payload.program || existing.payload.registry !== payload.registry)
    throw new ApiError(409, "This saved explanation has a different program.");
  const { error: stateError } = await client.from("ea_explanations").update({ state }).eq("id", id);
  if (stateError) throw new ApiError(503, "The settings could not be saved.");
  return scene;
}
