# MeetShield controlled testing handoff

MeetShield is ready for a restricted local or hosted pilot only as an exploratory evidence-review tool. It must not be described or used as a validated authenticity, deepfake, identity, or physiological-detection system.

## Supported initial scope

- Automated browser regressions run in Chromium Playwright on Windows (`Node.js 24.11.0`) against Vite, plus real-hardware verification in both **Google Chrome** and **Microsoft Edge** executables on Windows (`HP Wide Vision HD Camera` + `Intel Smart Sound Technology Digital Microphone Array`). Firefox, Safari, VoiceOver, and production-host browser behavior have not been verified in this environment.
- Desktop widths and mobile Chromium/Edge widths at `320 px`, `375 px`, `768 px`, and `1280 px` (zero horizontal overflow verified).
- English and Spanish workspace copy (`workspace-copy.ts`, `SUPPORTED_LANGUAGES = ["en", "es"]`); complete application translation is not claimed.
- Synthetic or consented meeting media supplied by the trial operator.
- Browser-local analysis and browser-local MIT ONNX WASM experimental screening (`CommunityForensics ViT INT8` + `AASIST`) only.

## Initial file boundaries

- Maximum file size: 100 MB.
- Maximum video duration: 120 seconds.
- Maximum width/height: 1920x1080.
- Structural signature and SHA-256 checks are resource safeguards, not malware scanning.
- Browser decode may allocate memory before post-decode limits can be enforced.

The upload inspection recognizes MP4/MOV, WebM, WAV, MP3, and OGG/OGA by extension, declared MIME, and file signature. This is an input-recognition list, not a browser/codec compatibility guarantee. Video analysis additionally requires browser video decoding; audio feature extraction requires browser Web Audio decoding. Supported codec/container combinations have not been comprehensively established across browsers. Report unsupported or inconsistent decoding as abstention rather than interpreting it.

## Hardware and browser capabilities

- A desktop or laptop browser with modern JavaScript, Web Workers, WebAssembly, Web Audio, HTML media timeline, Canvas, and WebGL support.
- Enough memory for a 100 MB/120-second bounded sample plus browser-local ONNX WASM sessions (~38 MB static `.onnx`/`.wasm` assets served same-origin). Development and production processing times vary.
- Face Landmarker and ONNX runtime require same-origin WASM and local `/models/` assets (`/mediapipe-wasm/`, `/ort-wasm/ort-wasm-simd-threaded.wasm`, `/models/face_landmarker.task`, `/models/community-forensics-vit-int8.onnx`, `/models/aasist.onnx`).
- User-authorized browser-local camera/microphone (`getUserMedia`) and tab/screen capture (`getDisplayMedia`, audio dependent on browser permissions) are supported via the Live capture mode with explicit consent, pause/resume/stop/cancel controls, bounded telemetry/backpressure tracking, and deterministic resource release. Raw live media stays in browser RAM. Native Zoom, Teams, or Meet bots are not integrated, and screen-share behavior across third-party platforms/Firefox/Safari remains a manual pilot check.

## Trial consent and data handling

- Obtain explicit consent before using participant or meeting media.
- Raw media remains in browser memory/session preview and must not be uploaded by MeetShield analysis.
- Completed reports/evidence remain browser-session artifacts unless explicitly persisted or exported by the existing case workflow.
- PDF/JSON exports are not tamper-evident chain-of-custody records.
- Trial operators must manually delete downloaded/exported files and browser session data at the end of the trial.

## Manual acceptance checklist

1. Create and sign in to an approved test account.
2. Open `/`, `/auth`, `/dashboard`, `/cases`, `/profile`, `/settings`, and `/retention`.
3. Verify unauthenticated and cross-case routes fail closed.
4. Upload a synthetic or consented, bounded media file (video or WAV/MP3/OGG audio).
5. Test Live capture (Camera & microphone and Browser tab / screen) with explicit consent, pause/resume/stop, and cancel/discard; verify hardware track release and unavailable pretrained-model notices.
6. Cancel uploaded-media analysis and confirm preview/worker cleanup.
7. Complete face, audio, rPPG, and Evidence Review views as applicable.
8. Confirm unavailable/missing evidence remains unavailable or abstained.
9. Export PDF and JSON and verify labels, provenance, and uncertainty remain explicit.
10. Test English and Spanish, 320 px layout, keyboard navigation, dialogs, dropdowns, and focus restoration.
11. Inspect console and Network for media POST, external inference, CSP violations, or failed WASM/model requests.

## Known limitations

- Cloud review, retention, relational evidence, durable audit, and scheduled deletion are unverified or disabled (`RELATIONAL_WORKFLOW_WRITES_AVAILABLE = false`).
- AV synchronization remains abstained: browser `HTML_MEDIA_TIMELINE` and `AUDIO_CONTEXT_CLOCK` timelines remain separate (`commonContainerClockAvailable: false`) without container PTS/priming/edit-list verification.
- rPPG is experimental (POS + CHROM spectral cross-check telemetry) and not a physiological or authenticity result.
- Pretrained ONNX ViT INT8 and AASIST outputs are experimental, uncalibrated screening signals evaluated on small accessible benchmark slices (`n=40` visual, `n=29` audio), not validated operating thresholds or proof of authenticity/manipulation.
- Face observations are not identity or manipulation evidence.
- Audio features are deterministic software measurements, not scientifically validated forensic findings.
- Manual screen-reader listening tests (NVDA/Narrator) remain an external accessibility sign-off step beyond automated Chrome/Edge CDP AXTree and keyboard-focus verification.

## Verification environment (2026-12-21)

- Windows, `Node.js 24.11.0`, `Google Chrome`, `Microsoft Edge`, physical `HP Wide Vision HD Camera (0408:5482)`, `Microphone Array (Intel Smart Sound Technology for Digital Microphones)`.
- Automated E2E regressions (`npm run quality:all`), CDP accessibility tree checks (`2491` Chrome AX nodes, `2445` Edge AX nodes, `Export Case Summary` Escape focus restoration, `0` horizontal overflow at `320–1280 px`), and permission-denied handling verified across Chrome and Microsoft Edge.
