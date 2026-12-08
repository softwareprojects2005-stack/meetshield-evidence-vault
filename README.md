# MeetShield Evidence Vault

MeetShield is a React and TypeScript case-management application using Lovable Cloud/Supabase for authentication, case records, and private storage. The analysis workflow processes raw meeting media in the browser and does not upload it.

## Security and analysis limitations

- The browser sampler accepts files up to 100 MB, videos up to 120 seconds, and dimensions up to 1920x1080. It checks size, extension, MIME, and a bounded file signature before hashing; media duration and dimensions are checked before expensive sampling. These are resource limits, not malware scanning.
- The sampler reports exploratory measurements only: 14 timestamped frame samples, sampled pixel change, and audio-window measurements only when the browser can decode audio. Audio and video timestamps are reported on separate clocks; normalized-window correlation is not timestamp-aligned and is not AV synchronization. Reports are always `INCONCLUSIVE`; face landmarks/coverage, native frame rate, mouth-motion alignment, and rPPG are unavailable and not measured.
- A browser-local face-sampling foundation uses pinned `@mediapipe/tasks-vision@1.3.0` and a pinned float16 Face Landmarker asset. Chromium validation has confirmed real worker initialization and synthetic no-face inference, repeated initialization and worker termination. It reports face count, bounded face geometry, landmark availability and sampling quality only; it does not recognize identities or classify authenticity/manipulation. One-face, multiple-face and partial-occlusion model behavior remain untested. Browser capture found no media/frame POST traffic or ODML telemetry after the worker-side guard.
- Production preview is protected by an application response CSP permitting same-origin workers, local WASM/model assets and pinned inline-script nonces. Chromium has verified production worker initialization, synthetic no-face inference, close acknowledgement, repeated worker startup and model SHA-256 consistency. No CSP violation or media/face/telemetry POST was observed.
- Quality gates are basic screening heuristics, not scientifically validated thresholds. Poor or unavailable signals produce warnings or unavailable values, not evidence of manipulation.
- Cancellation stops media-event waits and sampling loops, closes the audio context, clears temporary audio/frame buffers where possible, detaches media elements, and revokes temporary object URLs. Browser media decoders may perform bounded internal work that the Web APIs do not expose for cancellation.
- File signature and SHA-256 checks are structural checks, not malware scanning.
- Roles are read from trusted Supabase `app_metadata`; profile settings cannot assign roles. An operator must provision roles through a trusted Supabase Auth Admin workflow. Never expose a service-role key in browser code.
- The checked-in schema contains `profiles`, `cases`, and `case_audit_events`; it does not contain relational analysis, evidence, review, or retention tables. Review, retention, and audit mutations are disabled in the application until those records can use relational persistence and role-enforcing policies. Existing Storage JSON is read only as an unverified legacy snapshot.
- The checked-in grants let a case owner update the case `status` and directly insert, update, or delete owner-scoped Storage objects. Those database rules enforce ownership, not application roles. Deployed Cloud policies have not been queried or verified, so role restrictions do not protect direct Storage/API requests.
- Retention expiry is not scheduled or guaranteed. Legacy expiry values are informational only; no media is automatically purged by opening a case.
- PDF files are client-generated summaries, not forensic or chain-of-custody records. Review, retention, and Storage activity snapshots can be modified by the case owner and are not immutable, append-only, or tamper-evident.

## Scientific evaluation status

No representative licensed or consented evaluation dataset was included or used for this phase. Synthetic and mocked tests verify software behavior only; they do not establish detector accuracy or scientific validity. No authenticity, deepfake, synchronization, or physiological inference is claimed.

Before evaluating any future forensic method:

1. Define the intended method and claim, collect rights-cleared/consented recordings with documented provenance, and obtain independent ground truth appropriate to that method.
2. Pre-register capture conditions, supported codecs/devices, quality exclusions, sampling parameters, metrics, and decision thresholds. Keep subjects and source recordings disjoint between development and held-out evaluation.
3. Measure technical decode/quality coverage, timestamp reproducibility/error, and method-specific false-positive/false-negative rates across lighting, motion, compression, demographics, and recording setups. Report confidence intervals, exclusions, and subgroup limitations.
4. Evaluate AV synchronization against recordings with known injected offsets and aligned ground truth. Evaluate rPPG only with consented face video and synchronized physiological reference measurements. Compare against appropriate established baselines.
5. Require independent replication and review before changing any outcome from `INCONCLUSIVE` or presenting a method as validated. Synthetic signals alone cannot satisfy this protocol.

## Relational workflow model and Cloud activation

The current relational model reuses `profiles`, `cases`, and `case_audit_events`. The normalized workflow still needs these Cloud-managed records:

- `analysis_runs`: case foreign key, initiating user, explicit processing status, engine/configuration versions, result summary, start/completion times, and safe failure details.
- `evidence_items`: analysis-run foreign key, branch/metric, typed value and unit, status/quality, time interval, and explanation key.
- `media_assets`: case foreign key, private Storage key, validated metadata, retention state, and lifecycle timestamps; raw media remains outside Postgres.
- `review_decisions`: case and reviewer foreign keys, disposition, rationale, and database-generated timestamp. Reviewer identity/role must come from verified server context; authenticated clients must not update or delete decisions.
- `case_retention` and `retention_attempts`: one current policy per case plus idempotent deletion attempts, retry state, confirmed outcome, and timestamps.
- Reuse and extend `case_audit_events` for workflow events rather than creating a duplicate audit table. Actor identity and timestamps must be set by trusted database/server operations, and authenticated clients must not forge or rewrite events.

Cloud RLS must preserve case-owner isolation, derive elevated permissions only from trusted `app_metadata`, and deny missing or invalid roles. Any backfill from existing Storage JSON must be idempotent, retain the original data for reconciliation, and mark imported records as unverified. Do not treat legacy JSON as authoritative after migration.

This repository is not permitted to edit generated files or `drizzle/`/`supabase/migrations/`; the schema, RLS policies, generated Supabase types, and scheduled worker must be provisioned through Lovable Cloud. The generated cron-auth helper alone is not a scheduled job; no worker or schedule is configured here. No deployed schema, policy, or scheduler operation was available to verify in this iteration. Until Cloud activation is complete, the application fails closed for review, retention, audit, and report persistence writes.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/2ddfdb66-de7a-482d-ae32-ffd6acf36b68).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
