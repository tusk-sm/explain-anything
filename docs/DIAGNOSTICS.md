# Generation failure diagnostics

Failed accepted generation requests return a server-generated `diagnosticId` and
a validated `failureKind`. The UI shows the corresponding plain-language reason
and a copyable error reference. Raw model output and provider errors are never
returned to production clients, including requests with the development
evaluation header.

Reports live under `.data/generation-failures/<diagnosticId>.json`, outside the
public directory. The folder is mode 700 and files are mode 600 on Linux. Only
the server administrator can retrieve them; no web endpoint exposes reports.
From the application's directory:

```bash
npm run diagnostics -- <error-reference-uuid>
```

Each record contains the time, original question, model and generation mode,
registry, reasoning setting, limits, duration, rejected/partial model output,
parser or schema errors, per-stage finish reasons, token usage when available,
and the upstream response ID/model when provided. Records also retain the
configured API base URL without credentials and the effective reasoning policy;
generic endpoints use their provider defaults. SHA-256 fingerprints identify
the exact prompt, generated registry, generator, validator, and LLM client source versions.
Requests cancelled by the client retain partial diagnostics when available.

SDK exceptions are reduced to bounded name/message/status/code summaries rather
than serialized: request headers, request bodies, and response bodies are not
stored as exception metadata. Known environment secrets and common credential
formats are redacted. Questions and model outputs remain private user content.
The journal contains only reference IDs, category, and whether persistence worked.

At most 200 recent reports are retained. Reports older than 14 days are removed
on the next report write. Oversized records retain a shortened source and mark
`sourceTruncated`. A disk failure does not replace the original generation error;
the journal reports `stored: false` for investigation. Server process crashes or
an infrastructure kill may prevent a final report from being written.

This change adds observation only. Model, prompt, time/token limits, existing
generation attempts, and validation acceptance remain unchanged. No repair call
or automatic retry has been added. Browser-only renderer failures after a
successful server response are outside this first diagnostics step.

Verification uses mock model streams and an API handler bundle with the model
and cloud dependencies replaced by fixtures. It covers rejected programs,
truncation, provider failure, cancellation, private storage, retention, redaction,
HTTP error envelopes, and responsive UI references. No paid model calls are
required. Evidence: `.data/diagnostics-check/`.
