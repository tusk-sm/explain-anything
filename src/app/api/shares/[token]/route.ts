import { z } from "zod";
import { apiFailure, ApiError, json } from "@/lib/api-safety";
import { sharedExploration } from "@/lib/cloud-schema";
import { validateSavedScene } from "@/lib/server-scene";
import { supabaseServer } from "@/lib/supabase-server";

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    if (!z.uuid().safeParse(token).success) throw new ApiError(404, "This link is unavailable.");
    const client = await supabaseServer();
    const { data, error } = await client.rpc("ea_shared_scene", { token });
    if (error) throw error;
    if (!data) throw new ApiError(404, "This link is unavailable or has been revoked.");
    const shared = sharedExploration.safeParse(data);
    if (!shared.success || !validateSavedScene(shared.data.exploration)) throw new ApiError(422, "This explanation requires a different library version or failed validation.");
    return json(shared.data);
  } catch (error) { return apiFailure(error); }
}
