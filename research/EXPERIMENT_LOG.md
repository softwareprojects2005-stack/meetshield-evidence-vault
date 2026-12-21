# Experiment Log

## Current status

No scientific experiment has been run. No dataset media was acquired. No model was trained, calibrated, or evaluated. The synthetic harness is a software regression check only and its fixed metric values must never be cited as scientific performance.

## Run metadata

The local registry writes one JSON metadata record per run beneath `%USERPROFILE%\.meetshield\research\runs` by default (or `$MEETSHIELD_RESEARCH_HOME\runs` when configured). The registry is local-only, stores no raw media, and enforces immutable run identity/configuration fields when resuming status.

Run records include the run/milestone/modality, dataset and split-manifest hashes, preprocessing/model/checkpoint/configuration hashes, seed, software and hardware, execution settings, train/validation/evaluation counts, metrics/intervals, abstentions/failures, local artifact references, scope, status, and bounded sanitized error summaries.

## Log an approved research result

Before adding an entry here, confirm its dataset agreement and locked/exploratory status. Report the exact run ID, dataset/version, split hash, grouping policy, model/preprocessing/checkpoint/config hashes, sample unit, metric intervals, abstention/coverage, failures, and known limitations. Never include personal identifiers, credentials, media, face crops, audio, physiological waveforms, or claims unsupported by the protocol.
