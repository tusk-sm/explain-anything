import { z } from "zod";
import { apiFailure, ApiError, json, sameOrigin } from "@/lib/api-safety";
import { requireUser } from "@/lib/cloud-store";
import { supabaseServer } from "@/lib/supabase-server";

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request);
    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success) throw new ApiError(400, "Invalid explanation ID.");
    const client = await supabaseServer();
    await requireUser(client);
    const { data, error } = await client.from("ea_explanations").delete().eq("id", id).select("id");
    if (error) throw error;
    if (!data.length) throw new ApiError(404, "Explanation not found.");
    return json({ removed: true });
  } catch (error) { return apiFailure(error); }
}
