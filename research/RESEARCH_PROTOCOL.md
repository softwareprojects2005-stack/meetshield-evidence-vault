# MeetShield Research Protocol

## Scope and governance

This is a research-only protocol; it does not authorize data acquisition or change the production application. Work remains local. Before collecting or using a dataset, verify the current provider terms, institutional eligibility, consent/rights, privacy restrictions, storage rules, retention/deletion obligations, and redistribution restrictions. Do not accept legal terms or submit applications on behalf of the project owner. Do not download large or gated media before approval.

Every dataset sample must have a versioned metadata record with provenance and license references. Keep identifiers pseudonymous and only as detailed as needed for split grouping. Do not infer labels across modalities: a video label is not an audio label; a face video is not a physiological reference; a manipulated clip is not automatically out of sync. Record unknown and unavailable separately. Preserve official splits unless a documented, leakage-safe protocol requires otherwise. Derivatives of one original and related recordings must not cross splits.

Before any result is described as scientific:

1. Define the intended claim and target population.
2. Verify dataset usage rights and independent ground truth.
3. Freeze preprocessing, exclusions, thresholds, metrics, and grouping policy.
4. Separate development from a locked, source/subject-disjoint evaluation set.
5. Report coverage, failures, abstentions, uncertainty, confidence intervals, and subgroup limitations.
6. Compare against a suitable baseline and seek independent review/replication.

Synthetic software fixtures validate code paths only. They are never benchmark samples and their metrics must not be described as accuracy.

## Visual manipulation evidence

- Initial reference: Xception; resource-conscious comparison: EfficientNet-B0. Confirm implementation, checkpoint provenance, and weight license before use.
- Define a deterministic video-level frame-sampling policy, maximum frame count, handling of variable frame rates, and face preprocessing. Do not leak adjacent frames or derivatives across data partitions.
- Train/evaluate at the video/source level. Aggregate frame outputs using a pre-registered method; report frame-level metrics only as secondary diagnostics.
- Calibrate scores on validation data only. Pre-register abstention and quality rules; unavailable face detection or unsupported preprocessing must remain unavailable, not a negative label.
- Preserve official splits when possible, and add cross-dataset evaluation with source and subject disjointness. Do not transfer a threshold across datasets without calibration evidence.
- Review DeepfakeBench as a standardization reference, not as permission to copy code, weights, datasets, preprocessing, or thresholds without compatibility and license review.

## Audio spoof evidence

- Baselines: LFCC + SVM and log-Mel features + a lightweight CNN. LCNN and RawNet2 are later comparisons only.
- Lock the sample-rate conversion, channel downmix, segment duration/stride, silence handling, loudness handling, codec policy, and training augmentation before evaluation.
- Use bona fide/spoof labels explicitly supplied by the audio dataset; never infer them from video labels or speaker identity.
- Preserve official speaker/session/generation splits where available. Evaluate unseen generation algorithms and channels; report EER/FPR/FNR and threshold/calibration behavior in addition to general classification measures.
- Do not use speaker recognition, voiceprints, or identity inference. Audio spoof evidence is not proof of authenticity or speaker identity.

## Audiovisual synchronization

- Start with deterministic controlled fixtures with known injected offsets, including positive/negative offsets, no offset, unequal durations, non-zero starts, resampling, discontinuities, gaps, truncation, and unsupported codecs.
- Record integer timestamp ticks and rational time bases, injected offsets, codec delay/priming/edit-list metadata, decoded sample/frame presentation points, and independent reference checks. Preserve rational timestamps; do not treat display-rounded times as ground truth.
- Test signal-based audio/mouth synchrony only after both stream timelines are mapped to a verified common origin. A pretrained audiovisual baseline is optional and requires model/checkpoint license, training-data provenance, and deployment compatibility review.
- Report signed/absolute offset error, drift, sensitivity, false alarms, valid-coverage rate, unsupported rate, abstention, and confidence intervals. Include natural synchrony, difficult recording conditions, and neutral/no-correspondence controls.
- Existing MeetShield Web Audio decoded-buffer-zero and HTML video `currentTime` clocks are not a verified common source clock. Existing synthetic source-clock experiments document unresolved browser codec/edit-list/priming/gap behavior. Production AV-sync must remain unavailable until independent end-to-end mapping evidence satisfies a declared per-format tolerance.

## rPPG physiological measurement

- Compare GREEN, CHROM, and POS as separate established signal-processing baselines. Lock face/ROI selection, color conversion, detrending, documented bandpass filter, windowing, and Welch spectral estimation before examining held-out results.
- Require synchronized ECG/PPG/BVP reference signals with documented device, sample rate, clock alignment, uncertainty, and consent. A face video without a physiological reference cannot establish pulse ground truth.
- Report MAE, RMSE, correlation, Bland-Altman bias/limits, valid-estimate coverage, and quality-based abstention. Use participant/session-grouped confidence intervals; frames are not independent subjects.
- Treat pulse measurement as a separate physiological research question, not a deepfake label. Poor signal quality, motion, low pulse quality, or no estimate is not evidence of manipulation.
- The application's current rPPG acquisition/spectrum is engineering-only and does not report a validated heart-rate estimate.

## Quality-aware multimodal fusion

- Fuse calibrated outputs only after the contributing modalities pass their own independent ground-truth/reliability gates.
- Preserve per-modality quality, coverage, provenance, uncertainty, and availability/missingness indicators. Never encode a missing modality as a zero-valued signal or treat its failure as a positive manipulation label.
- Begin with interpretable logistic-regression late fusion. Compare against the strongest single modality and run pre-registered modality ablations.
- Calibrate on development data and evaluate once on a locked multimodal test split with source/subject separation. Report missingness/coverage strata and abstentions.
- Fusion must not produce an authenticity verdict. Human review and explicit uncertainty remain mandatory.

## Evaluation and reporting

For binary classification, report confusion matrix, accuracy, balanced accuracy, precision, recall, specificity, F1, ROC-AUC, PR-AUC, FPR, FNR, EER where appropriate, calibration (Brier and ECE), abstention, and grouped confidence intervals. State the unit of analysis (frame/video/clip/segment/session/subject), split protocol, and whether the result is exploratory or locked.

For continuous timing/physiological quantities, report error and agreement measures separately from classification. Identify valid estimates, abstentions, missing references, decode failures, and coverage. Do not report a continuous estimate without the matching reference and unit.

Experiment runs record manifests/config hashes, preprocessing/model/checkpoint identity, seed, software, hardware, sample counts, metrics, grouped confidence intervals, abstentions/failures, local output references, status, and bounded error codes. Run records contain metadata only, no secrets, raw media, frame data, audio samples, or derived biometric series.
