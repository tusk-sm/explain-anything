# Explain Anything

**Don't just read the answer. Understand it through interaction.**

Explain Anything turns questions into interactive explanations: adjust parameters,
move objects, and watch how a phenomenon changes. Explore how waves propagate,
how a pendulum moves, or how an algorithm works step by step.

The model builds each answer from a registered component library rather than
selecting a prewritten lesson. When a short factual answer is enough, the app
can show text instead of a scene.

This is an experimental project. Technical scene validation does not guarantee
scientific accuracy. Check important conclusions against independent sources.

## Features

- Interactive scenes with animation, sliders, drag controls, and reset actions.
- Step-by-step explanations of processes and algorithms, plus maps for geographic
  questions.
- Browser-local storage for explanations and their numeric settings.
- Optional Supabase integration for accounts, private history, shareable scene
  snapshots, and likes.
- Reuse of administrator-reviewed explanations for exactly matching questions.

## Quick Start

You need **Node.js 22.22+** (an up-to-date release in the Node.js 22 LTS line),
npm, and access to an OpenAI-compatible Chat Completions API to generate new explanations.

```sh
git clone https://github.com/tusk-sm/explain-anything.git
cd explain-anything
npm ci
cp .env.example .env.local
```

Set the following values in `.env.local`:

```dotenv
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_API_KEY=your_provider_api_key
LLM_MODEL=provider/model-id
OPENUI_GENERATION_MODE=planned
```

Replace the base URL, key, and model with values for your provider. The example
uses OpenRouter; another compatible API or a self-hosted service can be used.
Pricing and availability depend on the model and provider. Submitting a question,
including a starter or follow-up question, may incur provider charges.

```sh
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).
The OpenUI library specification is generated automatically before startup.

The interface starts without an API key, but it cannot generate new explanations.
There are no prebuilt offline lessons. Supabase is not required for basic use.

## Configuration

Keep all values server-side in `.env.local`. Do not use `NEXT_PUBLIC_*` for keys.

| Variable | Purpose |
| --- | --- |
| `LLM_BASE_URL` | OpenAI-compatible API base URL, e.g. `https://openrouter.ai/api/v1`. The client appends `/chat/completions`. |
| `LLM_API_KEY` | API key for that endpoint. For a local service without auth, use a placeholder such as `local`. |
| `LLM_MODEL` | Provider model identifier. The same model is used for planning and scene generation. |
| `OPENUI_GENERATION_MODE` | Defaults to `planned`: plan the experiment, then build the scene. Use `direct` to generate OpenUI without a planning step. |
| `LLM_RENDER_REASONING` | Optional, OpenRouter only: `none` (default) or `low` for scenes; planning uses `low`. Other endpoints receive no OpenRouter-specific fields and use their provider defaults. |
| `SUPABASE_URL` | Optional: your Supabase project URL. |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase key. Set this together with the URL to enable cloud features. |
| `DATABASE_URL` | Session pooler connection string for migrations. Not needed by the web runtime. |

Set all three `LLM_*` connection variables together. A partial generic configuration
is rejected; credentials from different providers are never combined. HTTP URLs
are supported for local/self-hosted APIs. URLs containing credentials, query
parameters, fragments, or the complete `/chat/completions` method are rejected.

Existing `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` configurations continue to
work when all three generic variables are absent or empty. The old optional
`OPENROUTER_RENDER_REASONING` setting also remains a fallback. To migrate, set
`LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` together, then restart the server.
Do not leave a generic base URL from `.env.example` alongside only legacy keys.

The supported protocol is OpenAI Chat Completions, including SSE streaming.
Native Anthropic Messages and OpenAI Responses endpoints require a separate
adapter. API compatibility does not guarantee that a model can produce valid
OpenUI Lang; every answer still passes the same registered-component validation.
Provider-specific cloud UI formats are not automatically interchangeable.

To enable cloud history and accounts:

1. Create your own Supabase project and set the three Supabase/Postgres variables.
2. Apply migrations to the intended database: `npm run db:migrate`.
3. Configure the Auth Site URL and allowed redirect URLs for your application.
4. Configure SMTP for public registration. Production requires HTTPS because
   session cookies use the `Secure` flag.

See [docs/PERSISTENCE.md](docs/PERSISTENCE.md) for details on RLS, storage,
snapshots, and the reviewed explanation library. Migrations change the schema
of the selected database. Only run them with the intended connection string
for a database you control.

## How Generation Works

1. The server accepts and validates the question. If Supabase is configured,
   it checks for a compatible, reviewed explanation that has not expired.
2. For a new answer in `planned` mode, the model proposes an experiment plan:
   what to change, what to observe, and which conditions to keep fixed.
3. The model describes a scene in a constrained format that is assembled into
   OpenUI Lang, or produces OpenUI Lang directly in `direct` mode.
4. The server validates the program, registered components, and parameters using
   Zod. In planned mode, it also checks the interaction contract.
5. The browser renders the validated program. Sliders, animation, and reset actions
   run locally without calling the model.

Generated HTML, SVG, and JavaScript are not executed. The model has no access to
`eval`, `new Function`, or arbitrary URLs. Maps use an application-defined
OpenStreetMap tile source and require an internet connection.
Cloud saves and account actions make requests to the server.

## Development

Stack: Next.js App Router, React, TypeScript, OpenUI, Vercel AI SDK, Zod,
Leaflet, and optional Supabase.

| Command | Action |
| --- | --- |
| `npm run dev` | Start the local development server at `127.0.0.1:3000`. |
| `npm run generate` | Regenerate `src/generated/spec.json` from the component library. |
| `npm test` | Run local tests. Generation tests use mock models without paid requests. |
| `npm run lint` | ESLint. |
| `npm run typecheck` | Check TypeScript types. |
| `npm run build` | Generate the specification and create a production build. |
| `npm start` | Serve the production build at `127.0.0.1:3000`. |
| `npm run db:migrate` | Apply migrations to the configured Supabase database. |
| `npm run evaluate` | Prepare user evaluation materials without calling the model. |

```sh
npm test
npm run lint
npm run typecheck
npm run build
```

After changing the component library, run `npm run generate` and commit the updated
specification: the server and tests depend on it. Structural tests alone cannot
establish the quality of an explanation. Inspect the scene and verify the mechanism
it demonstrates. See [evaluation/README.md](evaluation/README.md) for the evaluation
method and the separate command that makes paid live requests.

### Project Structure

```text
src/app/               Pages and server API routes
src/components/        Interface, interactive scenes, and controls
src/lib/library.tsx    Registered OpenUI component library
src/lib/               Generation, validation, state, and cloud storage
src/generated/         Library specification for the server and tests
prompts/system.md      System rules for building answers
examples/              Tests and fixtures
supabase/migrations/   SQL migrations
evaluation/            Evaluation method and tasks for explanations
docs/                  Development and setup documentation
public/                Static assets and font licenses
DESIGN.md              Design system and accessibility requirements
```

When adding components, preserve validation at trust boundaries, keyboard support,
control labels, mobile layouts, and `prefers-reduced-motion` support.
See [DESIGN.md](DESIGN.md) for visual guidelines.

## Secrets and Data

- `.env.local`, other local environment files, keys, `.data/`, logs, and build
  artifacts are excluded from Git. Only the `.env.example` template is committed,
  with credential values left empty.
- Questions that need new explanations are sent to OpenRouter and the selected
  model provider. When accounts are enabled, saved explanations are also stored
  in Supabase.
- Anyone with a snapshot link can view it. Revoking a link does not remove
  previously downloaded copies.
- Live evaluation diagnostics may contain questions and model responses. They
  are saved locally in `.data/`. Do not use sensitive data in these evaluations.
- Before exposing your own server publicly, configure external request and
  spending limits. The generation API currently accepts guest requests.

## License

The project code is available under the [MIT License](LICENSE), which permits
use, modification, and commercial distribution as long as the copyright notice
and license text are preserved. The software is provided without warranty.

Third-party dependencies retain their own licenses. Inter and Manrope are
distributed under the SIL Open Font License 1.1; see
[public/fonts/Inter-OFL.txt](public/fonts/Inter-OFL.txt) and
[public/fonts/Manrope-OFL.txt](public/fonts/Manrope-OFL.txt).
Third-party product names and logos belong to their respective owners.
MIT does not grant rights to their trademarks. Map data:
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
