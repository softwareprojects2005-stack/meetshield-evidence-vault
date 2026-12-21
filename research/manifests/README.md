# Research manifests and acquisition checklist

Manifests are metadata only. Use `dataset_registry.json` to track candidate status, and `examples/synthetic_manifest.json` only for software tests. Each sample record uses `dataset_manifest.schema.json`; labels and identifiers distinguish `KNOWN`, `UNKNOWN`, and `UNAVAILABLE` where applicable. Keep identity data out of manifests; subject grouping IDs must be provider-assigned or locally pseudonymous and not reversible by this repository.

Before any dataset acquisition:

1. Confirm the exact version, provider, paper, usage terms, license, access approval, and institutional eligibility in `../DATASET_REGISTER.md`.
2. Do not request or accept terms on behalf of the user. Never bypass gated access or use unverified mirrors.
3. Record official labels, source/subject group IDs, derivative relationships, hashes, split, license, and provenance without storing media bytes or direct personal identifiers.
4. Keep media in a dedicated local directory outside the repository; no downloads are included in tests.
5. Preserve provider splits and run the split-integrity validator before any training or evaluation.
6. Store acquisition receipts only in the approved local institutional record system, not in this Git repository.

No actual dataset manifest or media acquisition is present in this workspace.
