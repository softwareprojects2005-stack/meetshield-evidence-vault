# Research schema versioning

The JSON Schemas use draft 2020-12 and an explicit `schema_version`. Version `1.0.0` is the initial metadata-only contract for sample manifests, experiment runs, and modality results.

When a schema changes incompatibly, create a new major schema version and document field mappings and data-handling implications here before migrating any manifest/run records. Add backward-compatible optional fields only with a minor version increment and update validation tests. Never rewrite historical run records or silently relabel unknown/unavailable fields. No migration is currently required.

## Initial contract (`1.0.0`)

- Sample manifests separate video, audio, AV manipulation, synchronization, and physiological-reference fields. Unknown and unavailable are explicit.
- Experiment runs are local JSON metadata only and exclude raw media, secrets, and remote storage.
- Modality results preserve sample unit, scope, quality, uncertainty, provenance, and abstention.
