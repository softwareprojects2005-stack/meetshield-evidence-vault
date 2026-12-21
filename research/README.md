# MeetShield Research Workspace

This is an isolated, local-only foundation for future scientific evaluation. It does not change the React/TanStack application, its `meetshield-evidence-v1` contract, authentication, browser-local media handling, or Phase 1 `INCONCLUSIVE` report behavior. No benchmark media has been downloaded, no model has been trained, and no scientific validity or detector accuracy is claimed.

## Local setup

The research package has its own pinned direct dependencies and does not add Python packages to the application:

```powershell
cd research
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -e .
```

Python 3.12 or later is required. `jsonschema` validates the versioned contracts; `PyYAML` safely parses the YAML experiment templates and rejects duplicate mapping keys before hashing. No ML framework is installed or required for this milestone. These dependency pins are for the isolated research workspace only.

Run the focused software tests from the repository root after activating the environment:

```powershell
python -m unittest discover -s research\tests -v
```

Run the deterministic synthetic software smoke test:

```powershell
python -m meetshield_research synthetic-smoke --registry "$env:USERPROFILE\.meetshield\research\runs"
```

The smoke test uses synthetic metadata and fixed in-code score values to exercise schema validation, split checks, metric calculations, hashes, and local metadata persistence. Its metrics are not a benchmark and must not be reported as model performance.

Validate a sample-manifest JSON array or a split-manifest JSON document:

```powershell
python -m meetshield_research validate-manifest research\manifests\examples\synthetic_manifest.json
python -m meetshield_research validate-splits research\manifests\split_manifests\synthetic-split.json
```

The split validator requires subject, source-video, original-media, and exact-file-hash identifiers by default. A missing or unavailable required identifier results in `INCOMPLETE`, not a safe result. Do not waive a grouping check to make a split pass; document a dataset-specific reason and protocol before selecting a policy.

## Storage and privacy

- The default experiment registry is `%USERPROFILE%\.meetshield\research\runs` (or `~/.meetshield/research/runs`); `MEETSHIELD_RESEARCH_HOME` can select another local directory. UNC/network-share paths are rejected.
- The registry writes only bounded JSON run metadata. It refuses raw-media fields, known secret-shaped values, and raw audio/video file references. It never uploads or fetches research content.
- Put acquired media in a separate access-controlled local directory outside Git and outside the app. Do not place media in `research/`, application storage, experiment logs, or test fixtures.
- `research/data/raw/`, `research/data/processed/`, `research/results/` outputs, local virtual environments, and generated research reports are Git-ignored. Never commit dataset media, credentials, or person-identifying records.
- Manifest subject values must be pseudonymous dataset grouping IDs, not names, email addresses, or identity-recognition outputs.
- Metadata hashes establish file/content integrity only. They do not prove dataset rights, scientific validity, or chain of custody.

## Workspace map

- `RESEARCH_PROTOCOL.md` — preconditions and modality protocols.
- `DATASET_REGISTER.md` and `manifests/dataset_registry.json` — candidate access/rights register.
- `MODEL_REGISTER.md` — reference methods and license/checkpoint gates.
- `EXPERIMENT_LOG.md` — current state and local run-log location.
- `VALIDATION_ROADMAP.md` — gated research sequence and blockers.
- `schemas/` — sample manifest, experiment-run, and modality-result JSON Schemas.
- `src/meetshield_research/` — validators, split integrity, metadata-only tracking, metric utilities, and smoke test.
- `configs/` — modality experiment templates; these are planning inputs, not approved final protocols.
- `manifests/` — synthetic software-only examples and split fixture.
- `tests/` — offline `unittest` regression tests.
- `results/` and `reports/` — ignored local outputs; no output is included in this change.

## Current resource assessment

The inspected Windows 11 machine has an Intel Core i5-13420H (8 physical / 12 logical cores), about 15.6 GiB installed RAM (about 5.2 GiB free at inspection), an NVIDIA GeForce RTX 3050 Laptop GPU with 4 GiB VRAM (about 3.8 GiB free), and about 305 GiB free on `C:`. Python 3.12.10 and 3.14.7 are installed. The inspected Python 3.14 global environment had NumPy 2.5.2, SciPy 1.18.0, PyYAML 6.0.3, and jsonschema 4.26.0, but no PyTorch, TensorFlow, scikit-learn, or pytest. The isolated package does not depend on the global environment or those ML packages.

This hardware is adequate for governance, CPU software tests, and carefully bounded small experiments. Four GiB VRAM and roughly five GiB free system RAM are not sufficient justification for large video-model training or full-resolution research datasets. The full MMPD (reported 370 GB) and iBVP (reported about 400 GB) exceed the available free disk. DeeperForensics-1.0 reports about 284 GB and recommends at least 300 GB; acquiring it would leave insufficient practical headroom for extraction, temporary files, or other work. Do not download these full datasets.

## First-data recommendation

No real-media candidate is currently cleared for acquisition: the project has not established institutional eligibility, signed any dataset agreement, or verified local storage policy. The ASVspoof 2021 DF record is openly listed on Zenodo, but the organizer page says Open Data Commons Attribution while the Zenodo record currently reports an `odc-odbl` license identifier; resolve that discrepancy before downloading or using the audio. The only approved immediate run is the synthetic software smoke test, which is not scientific evaluation.

After rights and institutional approval, begin with a small, single-modality subset whose verified license, provenance, participant/group identifiers, official split protocol, and local size fit available resources. MMPD's 48 GB mini set is a possible rPPG candidate only if its academic-only agreement is accepted by an eligible faculty applicant; the repository states commercial use is banned. Do not combine modalities until each stream independently passes its ground-truth, split, and reliability gates. Acquisition is a separate, human-approved step; this workspace contains no downloader.

## Scientific boundary

The application remains browser-local for raw media and must not upload raw audio/video, face observations, or derived biometric signals. Research protocol completion, synthetic unit tests, model scores, low-quality measurements, failed rPPG, and AV offsets are not authenticity evidence. No identity recognition, speaker recognition, authenticity verdict, or claim of universal deepfake detection is introduced. Every study must preserve uncertainty, missingness, abstention, provenance, and human review.
