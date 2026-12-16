import { z } from "zod";
import { apiFailure, json, readJson, sameOrigin } from "@/lib/api-safety";
import { requireUser } from "@/lib/cloud-store";
import { supabaseServer } from "@/lib/supabase-server";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const input = z.object({ id: z.uuid(), token: z.uuid().nullable() }).safeParse({ id: params.get("id"), token: params.get("token") });
    if (!input.success) return json({ error: "Invalid explanation ID." }, 400);
    const client = await supabaseServer();
    const { data, error } = await client.rpc("ea_reactions", { target: input.data.id, token: input.data.token });
    if (error) throw error;
    return data ? json(data) : json({ error: "Explanation not found." }, 404);
  } catch (error) { return apiFailure(error); }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const input = await readJson(request, z.strictObject({ id: z.uuid(), token: z.uuid().nullable(), liked: z.boolean() }), 1024);
    const client = await supabaseServer();
    await requireUser(client);
    const { data, error } = await client.rpc("ea_like", { target: input.id, token: input.token, desired: input.liked });
    if (error?.code === "42501") return json({ error: "Explanation not found." }, 404);
    if (error) throw error;
    return json(data);
  } catch (error) { return apiFailure(error); }
}
