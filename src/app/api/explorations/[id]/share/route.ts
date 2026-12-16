import { z } from "zod";
import { apiFailure, ApiError, json, readJson, sameOrigin } from "@/lib/api-safety";
import { requireUser } from "@/lib/cloud-store";
import { explorationState } from "@/lib/exploration-context";
import { supabaseServer } from "@/lib/supabase-server";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request);
    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success) throw new ApiError(400, "Invalid explanation ID.");
    const { state } = await readJson(request, z.strictObject({ state: explorationState }), 8192);
    const client = await supabaseServer();
    await requireUser(client);
    const { data: owned, error: ownError } = await client.from("ea_explanations").select("id").eq("id", id).maybeSingle();
    if (ownError) throw ownError;
    if (!owned) throw new ApiError(404, "Explanation not found.");
    const { data, error } = await client.from("ea_shares").insert({ explanation_id: id, state }).select("id").single();
    if (error) throw error;
    return json({ path: `/s/${data.id}` });
  } catch (error) { return apiFailure(error); }
}
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request);
    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success) throw new ApiError(400, "Invalid explanation ID.");
    const client = await supabaseServer();
    await requireUser(client);
    const { error } = await client.from("ea_shares").delete().eq("explanation_id", id);
    if (error) throw error;
    return json({ revoked: true });
  } catch (error) { return apiFailure(error); }
}
