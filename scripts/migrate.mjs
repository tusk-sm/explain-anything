import { readdir, readFile } from "node:fs/promises";
import nextEnv from "@next/env";
import postgres from "postgres";

nextEnv.loadEnvConfig(process.cwd());
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing in .env.local.");
const sql = postgres(process.env.DATABASE_URL.trim(), { ssl: "require", max: 1, connect_timeout: 15 });
try {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(749231086)`;
    await tx`create table if not exists public.ea_migrations (name text primary key, applied_at timestamptz not null default now())`;
    await tx`revoke all on public.ea_migrations from anon, authenticated`;
    const applied = new Set((await tx`select name from public.ea_migrations`).map((row) => row.name));
    for (const name of (await readdir(new URL("../supabase/migrations/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort()) {
      if (applied.has(name)) continue;
      await tx.unsafe(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"));
      await tx`insert into public.ea_migrations (name) values (${name})`;
      console.log(`Applied ${name}`);
    }
  });
} catch (error) {
  // Connection errors can contain credentials. Report codes only.
  console.error(`Migration failed (${error.code ?? error.name}). No partial migration was committed.`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
