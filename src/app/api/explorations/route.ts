import { z } from "zod";
import { apiFailure, ApiError, json, readJson, sameOrigin } from "@/lib/api-safety";
import { requireUser, storeScene } from "@/lib/cloud-store";
import { savedExploration } from "@/lib/exploration-history";
import { supabaseServer } from "@/lib/supabase-server";
import { cloudExploration } from "@/lib/cloud-schema";

export async function GET(request: Request) {
  try {
    const client = await supabaseServer();
    await requireUser(client);
    const before = new URL(request.url).searchParams.get("before");
    let cursor: { at: string; id: string } | undefined;
    if (before) {
      try {
        if (before.length > 512) throw new Error();
        cursor = z.strictObject({ at: z.iso.datetime({ offset: true }), id: z.uuid() })
          .parse(JSON.parse(Buffer.from(before, "base64url").toString("utf8")));
      } catch { throw new ApiError(400, "Invalid history cursor."); }
    }
    let query = client.from("ea_explanations").select("id,payload,state,created_at")
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(31);
    if (cursor) query = query.or(`created_at.lt.${cursor.at},and(created_at.eq.${cursor.at},id.lt.${cursor.id})`);
    const { data, error } = await query;
    if (error) throw error;
    const scenes = data.slice(0, 30).flatMap((row) => {
      const parsed = cloudExploration.safeParse({ ...row.payload, id: row.id, state: row.state, createdAt: new Date(row.created_at).toISOString() });
      return parsed.success ? [parsed.data] : [];
    });
    const next = data.length > 30 ? Buffer.from(JSON.stringify({ at: data[29].created_at, id: data[29].id })).toString("base64url") : null;
    return json({ scenes, next });
  } catch (error) { return apiFailure(error); }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const input = await readJson(request, savedExploration);
    const client = await supabaseServer();
    await requireUser(client);
    const scene = await storeScene(client, input);
    return json({ scene });
  } catch (error) { return apiFailure(error); }
}
