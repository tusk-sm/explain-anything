# Supabase persistence

All Supabase requests run in Next.js route handlers. The browser receives no
Supabase keys or session tokens in JSON. Sessions use HttpOnly, SameSite=Lax
cookies; production cookies require HTTPS. The public HTTP production address
needs HTTPS before this feature is deployed.

## Setup

Keep `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `DATABASE_URL` in `.env.local`.
Use the Session pooler connection string for DATABASE_URL. It is used by
`npm run db:migrate`, not the web runtime. Migrations run in a transaction and
record their names in `ea_migrations`. Existing unrelated tables are untouched.

Registration uses Supabase email/password auth. Email confirmation follows the
project settings. Configure Auth Site URL and allowed redirect URLs for the
actual local or production origin. Hosted email limits and delivery are managed
by Supabase. Its default SMTP only sends to project team addresses and is limited
to two messages per hour; configure custom SMTP before opening registration to
other people. See https://supabase.com/docs/guides/auth/auth-smtp.
No secrets use NEXT_PUBLIC_*.

## Data and access

- `ea_explanations`: immutable validated OpenUI program, question, registry,
  contract, follow-up questions; separately mutable private numeric settings.
  Server-generated scenes also retain the plan, model, and generation mode.
- `ea_shares`: explicit unlisted UUID links, each with a frozen copy of numeric
  settings. A later save does not alter an existing shared snapshot.
- `ea_likes`: unique user/explanation pairs. A like is a preference, not review.
- `ea_curated`: administrator approval, exact question key, registry, expiry,
  and a still-active share. User roles cannot modify this table.

RLS restricts history and share management to their owner. Program columns have
no UPDATE grant. Shared reads and reactions use narrowly scoped security-definer
functions with an empty search_path, explicit access checks, and restricted
EXECUTE grants. Anonymous clients cannot list records or share tokens. API writes
also validate the request origin, bounded JSON, Zod schemas, and OpenUI program.
Saved scenes are checked against the current registry again before display.

Logged-in generation automatically enters private history. A storage failure
does not discard a valid explanation; Save to account can retry. Save also stores
current numeric settings. Guest browser saves remain available, with explicit
copy-to-account actions. Import never deletes the browser copy.

Share snapshot creates a readable link only on request. Anyone with the link can
view it. Revoke links removes all shares for that explanation, including curated
references to those shares. Deleting the explanation removes its shares and likes.
Previously downloaded content cannot be recalled.

## Reviewed reuse

`/api/chat` checks `ea_reusable` before generating. Keys normalize NFC and
whitespace, preserving case, punctuation, and mathematical symbols. Only reviewed,
unexpired, compatible scenes with an active share and valid contract are reused.
No semantic matching or automatic promotion based on likes is implemented.
The optional `reuseOnly: true` request field returns 404 on a miss and never
calls the model; this also supports safe integration checks.

An administrator can approve an already shared explanation with SQL, after
checking the mechanism and scientific accuracy. Insert its explanation UUID,
share UUID, `questionKey(question)` from `src/lib/cloud-schema.ts`, and registry
into `ea_curated`. Approval expires after 30 days by default. Keep time-sensitive
questions out of the library or use a shorter explicit `valid_until`.

The reviewed library starts empty. Selecting examples to guide generation for
different questions is a future step; exact scene reuse is implemented now.

## Verification

`npm test` includes validation, reuse-key, origin, and request-size checks.
The local integration script `.data/supabase/check.mjs` creates two temporary
accounts using the database, uses real Auth and REST endpoints, verifies RLS,
snapshot sharing, idempotent likes, curated reuse, revocation, and sign-out, then
deletes its accounts and dependent data. It does not send registration emails.
Browser evidence is written to `.data/supabase/`. Test credentials are random and
are neither logged nor stored in source files.
