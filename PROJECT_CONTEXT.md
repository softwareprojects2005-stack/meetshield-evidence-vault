# MeetShield Project Context

Updated: 2026-12-07

## Architecture and decisions

- React, TypeScript, TanStack Start and Vite; Lovable Cloud/Supabase provides auth, case records and private Storage.
- Meeting-media analysis stays in the browser. Roles are authorized from verified Supabase `app_metadata`, not editable profile metadata.
- Do not edit generated files or `drizzle/` / `supabase/migrations/`; Cloud schema changes must use Lovable's supported workflow. Do not commit or push without explicit authorization.
- Preserve the current dirty worktree (`main`, HEAD `604cd70`); do not reset or discard existing user changes.

## Current status

- Authentication, owner-scoped case CRUD, case create/update audit events, profile/settings UI, and theme preferences are implemented locally. Role authorization uses verified `app_metadata`; absent or invalid claims fail closed.
- Phase 1 now enforces a 100 MB file cap, 120-second and 1920x1080 media limits, signature checks before hashing, and browser-local cancellation/resource cleanup. Reports contain 14 exploratory frame/audio windows, independent stream timestamps, versioned technical quality gates, and an always-`INCONCLUSIVE` interpretation. AV synchronization, face tracking, native frame rate, rPPG, and authenticity analysis remain unavailable/unvalidated.
- Phase 2 Milestone 1 adds a separate Zod evidence contract (`meetshield-evidence-v1`) for status-aware measurements, explicit source clocks, quality conditions, uncertainty, method/engine/preprocessing versions, explanations, and rule traces. It does not change or adapt the Phase 1 report schema, add analysis logic, or claim scientific validation.
- Analysis and preview media remain local; no analysis upload or telemetry path was added. Structural signature validation and SHA-256 integrity checks are not malware scanning. Client-generated PDFs remain summaries, not chain-of-custody records.
- Review, retention, workflow-audit, and analysis persistence writes remain disabled. Legacy Storage JSON is owner-editable and unverified; retention expiry is not scheduled. Storage owner policies still permit direct insert/update/delete, and deployed Cloud policies have not been verified.
- The feature-gap audit and subsequent implementation iterations are recorded in [roadmap.md](./roadmap.md).
- Phase 1 local verification: full Vitest suite, TypeScript check, production build, local HTTP smoke test, focused lifecycle/media privacy tests, and non-format lint checks passed. The repository's normal targeted lint still flags formatting in already-dirty files; no broad formatting was applied.

## Blockers and security limits

- The schema has `profiles`, `cases` and `case_audit_events`, but no relational analysis, evidence, review or retention workflow tables.
- Checked-in owner policies permit direct case-status updates and owner-scoped Storage insert/update/delete; they do not enforce application roles. Deployed Cloud policies have not been verified.
- No trusted retention worker, scheduler or legacy JSON backfill/reconciliation is configured.
- The Lovable project is connected, but the latest Cloud capability attempt was blocked by the account's plan/credit limit. No Cloud resources or repository files were changed by that attempt.

## Next priority

Phase 2 Milestone 1 is implemented locally and verified; stop for review and approval before beginning face tracking, AV synchronization, rPPG, or evidence fusion. The next local milestone, if approved, is a shared face-sampling/quality foundation. Cloud provisioning remains a separate owner-authorized blocker. Do not enable workflow writes until relational persistence, least-privilege RLS, restricted Storage operations, trusted functions, and any scheduler are deployed and verified.

## Sources of truth

See [README.md](./README.md) for the current security limitations and proposed relational model; [AGENTS.md](./AGENTS.md) and [Agent_rules.md](./Agent_rules.md) for repository rules; [roadmap.md](./roadmap.md) for product milestones; and the PRD and MVP Blueprint documents for product requirements.
