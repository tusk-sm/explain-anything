import { apiFailure, json, readJson, sameOrigin } from "@/lib/api-safety";
import { credentials } from "@/lib/cloud-schema";
import { cloudConfigured, supabaseServer } from "@/lib/supabase-server";

export async function GET() {
  if (!cloudConfigured()) return json({ configured: false, user: null });
  try {
    const client = await supabaseServer();
    const { data: { user }, error } = await client.auth.getUser();
    if (error && error.name !== "AuthSessionMissingError" && error.status !== 400 && error.status !== 401) throw error;
    return json({ configured: true, user: user ? { id: user.id, email: user.email } : null });
  } catch (error) { return apiFailure(error); }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const input = await readJson(request, credentials, 4096);
    const client = await supabaseServer();
    const { data, error } = input.action === "signup"
      ? await client.auth.signUp({ email: input.email, password: input.password })
      : await client.auth.signInWithPassword({ email: input.email, password: input.password });
    if (error) return json({ error: error.status === 429 ? "Too many attempts. Please wait before trying again."
      : input.action === "signup" ? "Could not create an account. Check your email and password, or try signing in."
        : "Could not sign in. Check your email and password, and confirm your email first." }, error.status === 429 ? 429 : 400);
    return json({ user: data.session && data.user ? { id: data.user.id, email: data.user.email } : null,
      confirmationRequired: !data.session });
  } catch (error) { return apiFailure(error); }
}
export async function DELETE(request: Request) {
  try {
    sameOrigin(request);
    const client = await supabaseServer();
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) throw error;
    return json({ user: null });
  } catch (error) { return apiFailure(error); }
}
