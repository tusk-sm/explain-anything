import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export function cloudConfigured() {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_PUBLISHABLE_KEY?.trim());
}

export async function supabaseServer() {
  if (!cloudConfigured()) throw new Error("Cloud storage is not configured.");
  const jar = await cookies();
  return createServerClient(process.env.SUPABASE_URL!.trim(), process.env.SUPABASE_PUBLISHABLE_KEY!.trim(), {
    global: { fetch: (input, init) => fetch(input, { ...init,
      signal: AbortSignal.any([...(init?.signal ? [init.signal] : []), AbortSignal.timeout(12_000)]) }) },
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (values) => { for (const { name, value, options } of values) jar.set(name, value, options); },
    },
  });
}
