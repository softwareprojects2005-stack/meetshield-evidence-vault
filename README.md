# MeetShield Evidence Vault

MeetShield is a React and TypeScript case-management application using Supabase for authentication, case records, and private storage. The analysis workflow processes raw meeting media in the browser and does not upload it.

## Quality gate

Run the deterministic repository quality gate with:

```sh
npm run quality:all
```

The gate runs the complete Vitest suite once, source-clock evaluator tests, all 79 configured Playwright Chromium checks, TypeScript, production build, ESLint and Prettier on changed implementation files, staged/unstaged diff checks, and the production dependency audit. Repository-wide `npm run lint` and `npx prettier --check .` remain separately available diagnostics. They currently report pre-existing formatting debt across generated and legacy files; they are not silently omitted from repository reporting.

The 2026-12-16 cold-start recovery verified Vite readiness, HTTP `200` responses for `/` and `/cases`, and 20/20 authenticated Playwright workflows. React and React DOM are prebundled in development so cold hydration does not depend on first-browser-request optimization. Playwright route assertions also wait for route hydration rather than treating the startup splash as application readiness. The real face-worker cancellation, shutdown, navigation recovery, and fresh-worker lifecycle passed in both the focused run and complete authenticated suite.

The first 2026-12-16 consolidated gate completed with Vitest 218 passed / 1 skipped, source-clock tests 14/14, TypeScript, build, changed-file ESLint/Prettier, diff checks, and a 0-vulnerability production audit. Playwright reported 76 passed / 3 failed. The later 2026-12-17 second gate is reported in the functional-closure section below.

## Final functional closure updates

Completed local analysis now presents a graphical, accessible case-results summary derived from the actual report and evidence bundle. It distinguishes face/ROI coverage, decoded-audio duration and clock basis, experimental rPPG status/spectrum, evidence availability counts, and inconclusive abstention without inventing an authenticity or physiological result. The summary includes text/table alternatives and is covered by unit and synthetic-media browser tests.

The browser tab favicon uses a modest rounded-square MeetShield silhouette derived from the existing 384x384 project icon, with separate PNG and ICO declarations. The theme now uses the icon-derived deep-navy and cyan/teal visual identity centrally through existing OKLCH design tokens; hardcoded Evidence Review chart colors were moved to chart tokens.

The 768px dashboard and case-inventory performance failures were traced to startup document-locale readiness and the splash/route lifecycle. Document language is now initialized in the root bootstrap and the authenticated shell applies its profile locale with layout timing. The three affected dark-theme 768px baseline tests passed in a separate isolated run. Cold/warm route targets and remaining performance measurements are documented only from observed runs, not inferred improvements.

**Final gate outcome:** the justified second consolidated gate ran once after cross-cutting favicon, locale and performance-harness corrections. Vitest passed 220 tests with 1 skipped, source-clock tests passed 14/14, build/TypeScript/changed-file checks and the production dependency audit passed. Playwright reported 67 passed and 12 failed; the remaining failures were performance-baseline case-inventory workflow-sweep expectations that still assumed the old 5-sample navigation count. The post-gate representative 768px case-inventory test passed after fixing the fixed-sweep expectation. The gate is not green and no third gate was run.

Changed-file discovery includes staged tracked files, unstaged tracked files, and untracked implementation files. Paths are deduplicated and Git NUL-separated output preserves filenames containing spaces. Generated route-tree, WASM and build output paths are excluded where justified.

## Manual accessibility and responsive verification

Playwright automates a subset of browser behavior; no axe, Cypress, or Lighthouse runner is configured. Verify the shared UI manually in a local browser:

1. From any authenticated page, press Tab at page load and activate “Skip to main content”.
2. Open the theme button and test Light, Dark, and Device default with Enter/Space, Escape, outside click, and refresh persistence.
3. On the Evidence Review page, search local descriptive metadata by record ID, method, or quality reason; combine it with status/branch filters, clear it, and paginate. Use the Inspector's "Locate in timeline" action and a timeline record's "Inspect" action to move between views; confirm the selected record, result count, and keyboard focus remain understandable.
4. On case detail, open Challenge capture and create a prompt. Confirm the capture button stays disabled until explicit consent, and that the English or Spanish prompt and non-verification boundary are understandable. The displayed capture interval is a browser stopwatch, not decoded media duration; the requested action is not checked, and media stays in session memory unless explicitly downloaded.
5. Test each dialog and dropdown by keyboard only; verify focus enters the control, Escape/outside interaction closes it, and focus returns to the trigger.
6. At 320–375 px width, verify the mobile navigation, case list, settings tabs, analyzer, Evidence Review, and retention controls have no clipped controls or horizontal page overflow.
7. Inspect forensic values and abstentions for text alternatives, not color alone.

Automated browser checks do not replace manual screen-reader, assistive-technology, or full keyboard review.

## Real-browser Playwright validation

MeetShield includes `@playwright/test@1.65.2` as a dev-only dependency with Apache-2.0 licensing. It does not affect the production bundle. The local configuration prefers an existing Chrome executable and falls back to Playwright-managed Chromium. Browser binaries are downloaded separately where needed and are not committed.

Run locally:

```sh
npm run test:e2e
```

The suite starts the Vite/TanStack development server on `127.0.0.1:4179` and uses one Chromium worker. Alongside public/auth routing, it covers simulated authenticated case inventory and detail routes, URL-backed search/filter/pagination, skip-link and dialog focus behavior, responsive layouts, and browser-local synthetic media analysis with Evidence Review. The simulated Supabase fixture is deterministic and rejects writes; tests assert that the local analysis makes no external or mutating requests. Browser checks also look for CSP console violations and hydration warnings. These checks do not use real credentials or prove deployed authentication, RLS, Storage, CSP headers/nonces, or screen-reader compatibility.

CI should install Chromium and system dependencies with `npx playwright install --with-deps chromium`, cache the browser binary when appropriate, run the server in bound loopback mode, and upload Playwright artifacts only for failures. Playwright browser binaries require additional disk and CI runtime time.

## Production CSP readiness procedure

`src/server.ts` sets a nonce-bearing CSP for HTML responses in the production server wrapper. Deploying or changing production hosting is outside this repository milestone.

Before production sign-off, verify a real deployed response:

1. Capture response headers and confirm `content-security-policy`, `x-content-type-options`, `x-frame-options`, `referrer-policy`, and `permissions-policy`.
2. Confirm inline theme/bootstrap scripts carry the response nonce and that no script or worker lacks the nonce without an allowed fallback.
3. Load the landing, auth, dashboard, analyzer, Evidence Review, WASM, worker, and model assets.
4. Confirm worker, WASM, same-origin assets, and fonts are allowed; confirm no unexpected remote stylesheet, script, media, face, or audio request occurs.
5. Inspect browser console and Network for CSP violations and failed nonce/script/worker/wasm loads.

Local Playwright currently verifies no CSP console violations or hydration warnings in the development server. It does not verify deployed CSP headers or nonce behavior.

The case inventory supports URL-backed title search, status filters, and pagination. Invalid or out-of-range inventory parameters are normalized fail-safely, and case timestamps use the investigator's saved language and timezone preference.

The authenticated workspace applies the saved supported language and timezone preference to document metadata and locale-aware numbers. UI translation across every label is not claimed.

## Email and Google authentication

MeetShield uses Supabase Auth directly for email/password and Google OAuth.

- Email signup sends a confirmation link to `${window.location.origin}/auth/callback`.
- Google OAuth uses `${window.location.origin}/auth/callback` as its redirect target.
- After a successful email or Google sign-in, the app returns to the landing page. Authenticated visitors see their name and an Open Vault action instead of Sign in.
- Configure Google in the Supabase Auth provider settings with the Google OAuth client ID and client secret.
- Add each exact application origin to the provider's Supabase redirect allowlist, including local development and the deployed production origin.
- Email signup requires a real deliverable email domain; reserved placeholder domains are rejected by the auth backend.

## Security and analysis limitations

- The browser sampler accepts files up to 100 MB, videos up to 120 seconds, and dimensions up to 1920x1080. It checks size, extension, MIME, and a bounded file signature before hashing; media duration and dimensions are checked before expensive sampling. These are resource limits, not malware scanning.
- Iteration 26 adds a bounded, browser-local rPPG acquisition foundation when face/evidence collection is active. Iteration 27 raises the nominal seek target to 10 Hz and preserves actual post-seek HTML media timestamps, reuses exactly-one-face MediaPipe results to screen forehead/cheek ROIs, and records mean RGB, luminance, saturation, clipping and usable-pixel observations. The pass is capped at 1200 frames and 320x180 extraction, with missing observations for duplicates, invalid timestamps, no/multiple faces and processing failures. Evidence Review shows the actual channel series and quality conditions. Iteration 27 additionally applies an experimental POS-style `2G-R-B`, linear detrending, Hann window and 0.5–3 Hz FFT spectrum, with linear interpolation disclosed only on the uniform processing grid. These observations and frequency components are engineering evidence, not a pulse/heart-rate estimate or scientific validation.
- Iteration 28 strengthens rPPG fail-closed behavior: capture-order timestamps are not sorted, gaps above twice the median observed interval are not interpolated, ROI exposure/clipping/coverage screens are rechecked, and abrupt luminance-step outliers abstain before spectrum generation. Maximum timestamp gap and quality conditions are included in evidence. Unexpected acquisition failures remain `FAILED` even when partial observations exist. Iteration 29 adds a browser-local streaming assessment of normalized face-box-derived forehead/cheek candidate ROIs, with separate aggregate displacement, size-change, contribution, and overlap metrics. Insufficient spatial coverage or non-overlapping adjacent ROIs abstain before spectrum generation. Motion cause remains not evaluated: face-box changes cannot distinguish subject movement from camera movement, framing, or another cause. The nominal 10 Hz seek target is not claimed to be consistently achieved. These are engineering screens, not validated scientific thresholds.
- The legacy Phase 1 report retains exploratory measurements only: 14 timestamped frame samples, sampled pixel change, and audio-window measurements only when the browser can decode audio. Audio and video timestamps are reported on separate clocks; normalized-window correlation is not timestamp-aligned and is not AV synchronization. Reports are always `INCONCLUSIVE` and do not include face landmarks/coverage, native frame rate, mouth-motion alignment, or rPPG. Separate additive Phase 2 evidence may expose browser-local face/rPPG observations without changing this report contract.
- The versioned `meetshield-evidence-v1` contract also receives browser-local audio measurements from the existing decoded `AudioBuffer`: deterministic arithmetic-mean channel downmix, area-weighted mono conversion to 16 kHz, complete 25 ms frames at 10 ms hops, mean-square log energy in dBFS, RMS, peak amplitude, clipping fraction and frame coverage. Synthetic known-signal tests verify these numerical operations, including silence/low-amplitude behavior, 44.1 kHz resampling and the current resampler's measured sinusoid response. Amplitudes retain significant-digit precision so small nonzero samples are not rounded to zero. No spectral feature is implemented; area averaging has not been validated as a high-fidelity anti-alias filter. Timestamps are relative to the first decoded buffer sample; the evidence explicitly marks original-media clock origin `UNSPECIFIED`, because Web Audio does not provide a reliable container presentation timestamp or track-start offset. Do not treat decoded-buffer zero as media time zero. Unsupported processing, decode failures, cancellations and insufficient frame coverage remain distinct and abstain rather than producing fabricated values. These software measurements do not detect speech or infer speaker identity, emotion, authenticity or manipulation. Audio-only evidence does not initialize a face worker.
- A browser-local face-sampling foundation uses pinned `@mediapipe/tasks-vision@1.3.0` and a pinned float16 Face Landmarker asset. Chromium validation has confirmed real worker initialization and synthetic no-face inference, repeated initialization and worker termination. Face-sampling quality and per-frame observations map into the same evidence contract, preserving requested vs post-seek timestamps, null unavailable metrics, explicit abstentions, and cancellation/partial-result rejection without changing the Phase 1 report schema or interpretation. The reviewer-facing `EvidenceReviewPanel` consumes the combined audio/face/rPPG/fusion bundle in memory, provides paginated record inspection and timelines grouped by independent clock, and exposes quality, uncertainty, provenance, explanations and rule references under a human-review boundary. The metadata JSON may include bounded, timestamped rPPG acquisition frame-status records and rejection reasons; it excludes raw media/pixels, RGB channel means, face coordinates, landmarks and raw face observations. The interface does not upload evidence. Face records report geometry and landmark availability only, not identity or authenticity. One-face, multiple-face and partial-occlusion model behavior remain untested. Audio features are deterministic software measurements, not validated forensic findings. Browser capture found no media/frame POST traffic or ODML telemetry after the worker-side guard.
- Production preview is protected by an application response CSP permitting same-origin workers, local WASM/model assets and pinned inline-script nonces. Chromium has verified production worker initialization, synthetic no-face inference, close acknowledgement, repeated worker startup and model SHA-256 consistency. No CSP violation or media/face/telemetry POST was observed.
- Quality gates are basic screening heuristics, not scientifically validated thresholds. Poor or unavailable signals produce warnings or unavailable values, not evidence of manipulation.
- Cancellation stops media-event waits and sampling loops, closes the audio context, clears temporary audio/frame buffers where possible, detaches media elements, and revokes temporary object URLs. Browser media decoders may perform bounded internal work that the Web APIs do not expose for cancellation.
- Audio feature extraction is bounded to 120 seconds, eight channels, 192 kHz source sample rate, and 50 million decoded channel samples. Temporary resampled mono samples are cleared after extraction. Audio, face, rPPG, and fusion evidence remain browser-memory-only. Phase 1 report fields and interpretation are unchanged; PDF exports can add bounded evidence versions, explanations, quality conditions, and abstention reasons.
- The versioned `EVIDENCE_FUSION` adapter appends a traceable, conservative fusion record to available combined evidence. It remains `INCONCLUSIVE` because no validated multimodal AV-sync/rPPG policy is enabled; it does not produce authenticity or manipulation verdicts.
- In a synthetic Node v24.11.0 Windows benchmark, 120 seconds of mono 16 kHz input produced 11,998 frame records and 12,003 total audio evidence records in 3.2 seconds; serialized evidence was about 30.3 MB. A single post-operation process sample showed about 8.8 MB RSS change, which is not a peak-memory measurement and varies between runs with garbage collection. This is not a browser or production performance guarantee. Browser decode memory is allocated before decoded-sample limits can be checked, and Web Audio does not expose original audio-track offsets or container timestamps.
- File signature and SHA-256 checks are structural checks, not malware scanning.
- Roles are read from trusted Supabase `app_metadata`; profile settings cannot assign roles. An operator must provision roles through a trusted Supabase Auth Admin workflow. Never expose a service-role key in browser code.
- The checked-in schema contains `profiles`, `cases`, and `case_audit_events`; it does not contain relational analysis, evidence, review, or retention tables. Review, retention, and audit mutations are disabled in the application until those records can use relational persistence and role-enforcing policies. Existing Storage JSON is read only as an unverified legacy snapshot.
- The checked-in grants let a case owner update the case `status` and directly insert, update, or delete owner-scoped Storage objects. Those database rules enforce ownership, not application roles. Deployed Cloud policies have not been queried or verified, so role restrictions do not protect direct Storage/API requests.
- Retention expiry is not scheduled or guaranteed. Legacy expiry values are informational only; no media is automatically purged by opening a case.
- PDF files are client-generated summaries, not forensic or chain-of-custody records. Supplemental evidence details are bounded and do not make case, review, retention, or Storage activity snapshots immutable, append-only, or tamper-evident.

### Iteration 29: browser-local spatial ROI stability

The existing per-frame face-worker observation and forehead/cheek candidate generation are reused during bounded rPPG acquisition. The worker contract is unchanged: only its existing normalized face bounding box is used; raw landmark tracks are not exposed. A streaming accumulator retains only the first and previous candidate rectangle per region while processing. It produces aggregate valid-frame coverage, per-region candidate/selected counts, normalized adjacent and maximum baseline displacement, relative ROI size change, overlap-loss counts, region-switch counts, and missing-face/geometry/timestamp/sequence counts. It clears transient rectangles on completion, failure, and cancellation; partial spatial summaries are discarded when processing fails.

The existing 75% valid-sample processing gate is reused for spatial coverage; no new displacement cutoff was introduced. Candidate rectangles that cease to overlap between adjacent valid acquisition frames fail spatial quality and block the experimental spectrum. Other displacement is descriptive, not a motion detector. The Evidence Review panel and additive `meetshield-evidence-v1` records expose aggregate measurements and limitations in English and Spanish. No face geometry, landmarks, images, or media are stored or transmitted; no report schema version or existing evidence identifiers changed.

Synthetic tests cover stable, gradually displaced, size-changed and abruptly non-overlapping geometry; distinct forehead/cheek contributions; missing/no/multiple-face frames; low and boundary coverage; invalid geometry, timestamps and capture sequences; processor failure/cancellation cleanup; privacy-safe evidence; and blocking a strong synthetic RGB spectrum when spatial quality fails. Synthetic checks verify software behavior only and are not scientific or physiological validation.

## Scientific evaluation status

No representative licensed or consented evaluation dataset was included or used for this phase. Synthetic and mocked tests verify software behavior only; they do not establish detector accuracy or scientific validity. No authenticity, deepfake, synchronization, or physiological inference is claimed.

Before evaluating any future forensic method:

1. Define the intended method and claim, collect rights-cleared/consented recordings with documented provenance, and obtain independent ground truth appropriate to that method.
2. Pre-register capture conditions, supported codecs/devices, quality exclusions, sampling parameters, metrics, and decision thresholds. Keep subjects and source recordings disjoint between development and held-out evaluation.
3. Measure technical decode/quality coverage, timestamp reproducibility/error, and method-specific false-positive/false-negative rates across lighting, motion, compression, demographics, and recording setups. Report confidence intervals, exclusions, and subgroup limitations.
4. Before beginning AV synchronization implementation, demonstrate reliable audio/video source-clock mapping using consented fixtures with known injected offsets and aligned ground truth; browser AudioBuffer time alone is insufficient. The source-clock feasibility investigation and minimum evaluation plan below are prerequisites, not evidence that mapping is implemented. Evaluate rPPG only with consented face video and synchronized physiological reference measurements. Compare against appropriate established baselines.
5. Require independent replication and review before changing any outcome from `INCONCLUSIVE` or presenting a method as validated. Synthetic signals alone cannot satisfy this protocol.

For any future rPPG reference evaluation, require documented consent, dataset licence and provenance; pseudonymous participant/session identifiers; synchronized reference samples and clock uncertainty; recording device, codec and disturbance metadata; predeclared exclusions; algorithm/configuration freeze; and participant- and session-disjoint train/validation/test splits. Report technical coverage and abstention, frequency error, MAE, RMSE, bias, uncertainty intervals and held-out results stratified by lighting, motion, compression and recording condition. Keep raw media in controlled local evaluation storage. No suitable reference set was available for Iterations 28–29; the synthetic engineering suite is not physiological validation.

### Source-clock mapping feasibility (2026-12-09)

**Current guarantees are deliberately narrow.** `decodeAudioData()` returns decoded PCM resampled to its `AudioContext` rate; `AudioBuffer` exposes sample rate, length, duration and channels, not a source PTS or track origin ([Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData), [AudioBuffer](https://developer.mozilla.org/en-US/docs/Web/API/AudioBuffer)). MeetShield therefore reports audio sample positions relative to decoded-buffer sample zero and records original-media origin as `UNSPECIFIED`. It does not derive that zero from the container, add leading silence, or align it to video. Video sample requests are target seek positions; face observations additionally preserve the browser's post-seek `HTMLVideoElement.currentTime`. That value is an approximate media playback position and seeking may adjust it to a supported position ([HTMLMediaElement.currentTime](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/currentTime)); it is not raw container PTS.

An ephemeral, synthetic FFmpeg/ffprobe probe demonstrated why these clocks must remain distinct. FFmpeg 9.1 generated a two-second sine track with requested input offset 1.25 s and a video track with requested input offset 0.5 s. ffprobe reported Matroska stream starts of 0.500 s (video) and 1.251 s (audio), with container start 0.500 s. The MP4 fixture reported video start 0.500 s, AAC audio start 1.228667 s, and container start 0.500 s. These are fixture/container observations, not a general decoder guarantee or a validated audio/video mapping. In integrated Chromium 150.0.7871.250, the MP4 video element began at `currentTime` 0.5 s; seeking to 0.1 s returned 0.5 s, while seeking to 0.75 s returned 0.75 s. Thus target time and post-seek time can differ for a non-zero media start. The same browser's `decodeAudioData()` rejected the generated full MP4, Matroska, audio-only M4A and audio-only WebM inputs with `EncodingError`; Matroska playback was unsupported. This browser run could not observe an audio `AudioBuffer` for these fixtures, so it did **not** validate browser audio PTS mapping. MP4 edit-list metadata was later inspected with ffprobe, but browser audio priming behavior and other browsers remain untested.

| Option                                                         | Feasibility and trade-off                                                                                                                                                                                                                                                                                                    | Decision                                                                                         |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Existing `HTMLMediaElement` + `AudioContext.decodeAudioData()` | Broadly available and keeps the existing browser-local path, but the audio buffer loses source PTS/track origin; browser/codec support varies.                                                                                                                                                                               | Keep for measurements only; preserve audio origin as `UNSPECIFIED`.                              |
| `HTMLMediaElement` playback + `MediaElementAudioSourceNode`    | The browser schedules media on its presentation timeline, but Web Audio node samples expose no per-sample source PTS/track origin; playback capture adds context/output latency and browser variability. `requestVideoFrameCallback` can report video-frame media time, not audio sample PTS.                                | Not a source-offset mapping without a dedicated, measured clock-bridge design.                   |
| Local container demuxer + current `decodeAudioData()`          | Could expose container/stream time bases and sample PTS for supported formats. MP4Box.js is an ISO-BMFF parser (BSD-3-Clause), not a WebM/Matroska solution; demux PTS alone does not establish which decoded/resampled `AudioBuffer` sample corresponds to each packet after edit lists, priming, gaps or decoder trimming. | Do not add a format-limited parser before end-to-end mapping fixtures exist.                     |
| WebCodecs `AudioDecoder` + local demuxer                       | `EncodedAudioChunk`/`AudioData` carry timestamps, and WebCodecs defines timestamp propagation, but the application must first demux and correctly handle codec delay, pre-skip, discontinuities and resampling. `AudioDecoder`/`AudioData` are not Baseline across browsers ([WebCodecs](https://www.w3.org/TR/webcodecs/)). | Technically promising for a separately scoped prototype; not a safe drop-in and not implemented. |
| Broader local toolkit (for example Mediabunny)                 | Upstream currently advertises MP4/MOV/WebM/MKV parsing, WebCodecs-backed decoding and tree-shaking; its package is MPL-2.0. Compatibility, exact feature path, license obligations, bundle size and resource use need project-specific review/measurement.                                                                   | Candidate for evaluation only; no dependency added.                                              |

MP4Box.js and Mediabunny are not installed project dependencies. FFmpeg/ffprobe were used only as local fixture tools; they were not added to the application. No media was uploaded or persisted.

**Minimum future evaluation set and acceptance protocol**

- Start with deterministic synthetic, rights-cleared fixtures. For any recorded material, obtain documented consent from all participants, usage rights, purpose limitation and deletion/withdrawal procedures. Keep source media in controlled local evaluation storage; do not upload it to MeetShield or a third-party analysis service.
- Include MP4/MOV (AAC and supported alternate audio codecs, edit lists and non-zero stream starts), WebM/Matroska (Opus/Vorbis, timestamp scale, codec delay/pre-skip), multiple tracks, non-zero container origins, audio-leading and video-leading offsets, unequal durations, resampling rates, fragmented/variable-rate media, gaps/discontinuities, and truncated or malformed inputs. Record exact container, codec, tool/version and browser/OS versions.
- For each fixture, publish a separate machine-readable ground-truth manifest with the intended input offsets **and** independently probed output container/stream time bases, integer PTS/DTS, durations, edit/gap/priming annotations, first/last presentable sample/frame, expected audible onset where applicable, and expected mapping from decoded sample index to presentation time. Preserve rational ticks until conversion; do not use rounded display timestamps as ground truth.
- Pre-register per-format/browser tolerances derived from timestamp tick resolution, decoded sample period and documented codec delay before examining results. Acceptance requires repeatable mapping within those bounds for every claimed combination; any missing, inconsistent, truncated or unsupported mapping must abstain as `UNSPECIFIED`/unavailable, never fall back to zero or an estimated offset. Report absolute start/end error, drift across duration, repeatability, decode/coverage rate, unsupported/abstention rate, peak memory, processing time, cancellation and cleanup behavior. No AV-sync score or scientific manipulation claim is in scope.
- Keep synthetic decoded-buffer tests distinct from container-level tests. The current Node/Vitest `AudioBuffer` mocks validate arithmetic and unknown-clock behavior only; they cannot establish container PTS or browser decoder mapping.

### Iteration 9 source-clock foundation (2026-12-12)

MeetShield now includes a production-internal rational source-clock and synchronization-eligibility contract in `src/lib/forensic/source-clock.ts`. It preserves stream identity, time base, origin, mapping status, coverage, gaps, discontinuities, uncertainty and decoder provenance. Rational timestamps remain exact for eligibility calculations; no floating-point display timestamp is used as a mapping ground truth.

The browser engine emits a versioned `AUDIO_VIDEO_SYNCHRONIZATION` evidence record and rule trace for every local analysis. Its current result is always an explicit abstention because decoded audio uses an unspecified origin and browser video uses an HTML media timeline, neither of which is mapped to a verified container/track presentation origin. The browser-local MP4, AAC, Matroska, Opus and HTML media paths remain unverified for synchronization; PCM WAV is file-relative and cannot establish a common A/V origin.

The eligibility service may emit `AVAILABLE` only when separate mappings share a source SHA-256 and analysis run, expose the same verified common-origin identifier, cover complete overlapping ranges, and contain no unresolved gaps or discontinuities. Its origin allowlist currently accepts only `CONTAINER_PRESENTATION`; `HTML_MEDIA_TIMELINE` and `DECODED_STREAM_ZERO` abstain even if marked verified and given a shared origin identifier. It does not infer an offset from decoded-buffer zero, packet PTS or arbitrary AAC/Opus priming assumptions. It emits named abstentions for unknown origin, incompatible clock domains, invalid timestamps, non-monotonic coverage, missing streams, unsupported decoders, packet gaps, incomplete coverage, processing failure and cancellation. No production dependency was added.

### Source-clock evaluation harness and decoder feasibility (2026-12-09)

The isolated harness in `scripts/source-clock-evaluation/` generates bounded, byte-reproducible synthetic fixtures and a machine-readable manifest from FFmpeg/ffprobe. FFmpeg and ffprobe 9.1 generated seven files: H.264/AAC MP4 and VP9/Opus Matroska with requested video/audio offsets of 0.5/1.25 seconds; audio-only M4A and WebM copies; a 44.1 kHz PCM WAV; an Opus Matroska stream with a known timestamp gap; and a truncated MP4. The manifest preserves integer PTS/DTS and rational time bases, packet/frame metadata, file hashes, tool versions, ffprobe edit-list trace highlights, and codec-delay annotations. The files are generated into a caller-selected temporary directory; no recordings or binary fixtures are committed.

Pre-registered checks use one stream time-base tick for packet PTS, one decoded sample plus one time-base tick for decoded start/end, and one input plus one output sample period for the resampling-duration check. Unsupported, missing and invalid timestamps must abstain. The harness limits fixtures to 5 MiB and five seconds, bounds packet/sample iteration, repeats each fixture twice, and writes only bounded JSON evaluation metadata to the local fixture directory. It binds to loopback; media is fetched by the local browser from that server and is not posted, uploaded, or persisted by the application.

Reproduce on Windows with FFmpeg/ffprobe on `PATH`:

```powershell
$fixtures = Join-Path $env:TEMP 'meetshield-source-clock-fixtures'
$candidate = Join-Path $env:TEMP 'meetshield-source-clock-deps'
node scripts\source-clock-evaluation\generate-fixtures.mjs --out $fixtures
npm install --prefix $candidate --no-save --ignore-scripts mediabunny@1.66.5
node scripts\source-clock-evaluation\serve-browser.mjs --fixtures $fixtures --candidate (Join-Path $candidate 'node_modules\mediabunny')
```

Open `http://127.0.0.1:41777/`, run the evaluation, stop the local server with Ctrl+C, and classify the saved result:

```powershell
node scripts\source-clock-evaluation\evaluate-results.mjs --fixtures $fixtures --browser-results (Join-Path $fixtures 'source-clock-browser-results.json') --out (Join-Path $fixtures 'evaluation-summary.json')
node --test scripts\source-clock-evaluation\evaluation-core.test.mjs
```

The candidate was Mediabunny 1.66.5 (MPL-2.0), installed only in a temporary directory. In integrated Chrome 150.0.7871.250 / Electron 43.8.13 on Windows, WebCodecs interfaces existed, H.264 video and PCM-S16 audio decoded, but `AudioDecoder.isConfigSupported()` and Mediabunny `canDecode()` returned false for the generated AAC and Opus audio tracks; VP9 video was also unsupported. MP4 H.264 timestamps and all 30 decoded video samples matched the synthetic 0.5–3.5 s timeline in two runs. AAC packet timestamps matched ffprobe, but no AAC audio samples were decoded, so the 0.75 s injected A/V offset could not be reproduced. For Opus, ffprobe reported first packet PTS 1.244 s, stream/frame start 1.251 s, and 312 samples (6.5 ms) of codec priming; the browser exposed packet metadata but did not decode samples. Thus matching packet PTS alone does not establish the first presented audio sample.

The WAV decoded to a repeatable file-relative 0–2 s timeline. Its first 44.1 kHz block resampled in `OfflineAudioContext` to 744 samples at 16 kHz, with 60.1 μs duration error against the predeclared 85.2 μs tolerance. This verifies only a short, file-relative PCM sample-clock case; WAV contains no absolute recording origin and the test does not validate the production resampler. The gap fixture's ffprobe metadata contains a 512 ms discontinuity (plus a one-tick quantization gap), but Opus was unsupported in the browser, so decoded gap preservation was not tested. Missing/non-finite/inconsistent timestamp negative controls exercised the comparator only, not malformed container files.

The truncated MP4 did not yield an explicit parser error: the candidate exposed 21 H.264 frames instead of 30, ending at 2.6 s rather than 3.5 s. The harness flags that incomplete coverage as a failure even though the fixture-level decode outcome abstained because AAC was unsupported. This is not acceptable evidence of truncation handling.

Two same-browser runs showed repeatable exposed PTS and decoded timestamps for the supported H.264 and PCM cases. Their measured processing times were approximately 6–19 ms per synthetic fixture; they are single-machine, short-fixture observations, not browser performance guarantees. Peak browser memory and long-duration behavior were not measured. The full minified Mediabunny browser bundle used by this prototype is 760,541 bytes before transfer compression; this is not a tree-shaken production-size estimate. MP4Box.js (BSD-3-Clause) remains an MP4-only demux option, but packet extraction cannot overcome the tested browser's AAC decode limitation or independently map decoded samples through priming/edit lists. Neither candidate was added to production dependencies; review MPL-2.0 obligations before considering Mediabunny for distribution.

As a maintenance snapshot only, the public Mediabunny repository's latest commit observed on 2026-12-09 was dated 2026-12-04 ([commit](https://github.com/Vanilagy/mediabunny/commit/4fc067952d9c2a92832409325863df5111596949)); GPAC MP4Box.js had a commit dated 2026-12-09 ([commit](https://github.com/gpac/mp4box.js/commit/550c33b620a3821211b7f59fa0f491ece580d1a4)). Recent activity is not a support, compatibility or security-maintenance guarantee; re-check it before any dependency decision.

The complete machine-readable result is [the Chromium evaluation report](./scripts/source-clock-evaluation/results/chromium-150-2026-12-09.json); the test utilities and fixture specification are in `scripts/source-clock-evaluation/`. The report has one passing file-relative PCM case, one failing truncated-coverage case, and five unsupported/unknown cases; all three comparator negative controls abstained as required. **Reliable audio source-clock mapping is not established.** Keep audio origin `UNSPECIFIED`; do not implement AV synchronization from these results. A future milestone must first test a browser/codec combination that decodes the offset AAC/Opus fixtures end to end, explicitly reconcile priming/edit lists and gaps, reject partial inputs, and reproduce decoded start/end mapping within the declared tolerances across browsers and runs.

### Cross-browser audio decoder compatibility (2026-12-09)

The existing isolated Mediabunny 1.66.5 fixtures were rerun unchanged twice in three local browser environments: the Windows Google Chrome 158 executable, the Windows Microsoft Edge 158 executable, and bundled Playwright Chromium 140. The Chrome and Edge executable runs both reported Chromium 158 with an `Edg/158.0.0.0` suffix and produced identical raw result hashes; this does not establish them as separate browser-product implementations. Playwright Chromium reported `HeadlessChrome/140.0.0.0`.

| Environment             | AAC         | Opus      | H.264       | VP9       | PCM-S16   |
| ----------------------- | ----------- | --------- | ----------- | --------- | --------- |
| Chrome/158 executable   | Supported   | Supported | Supported   | Supported | Supported |
| Edge/158 executable     | Supported   | Supported | Supported   | Supported | Supported |
| Playwright Chromium/140 | Unsupported | Supported | Unsupported | Supported | Supported |

Chrome 158 and Edge 158 decode the synthetic AAC and Opus fixtures through Mediabunny and WebCodecs. However, the existing tolerances were not met end to end:

- AAC MP4 exposes packet PTS 1.2286666666666666 s and decoded-buffer start 1.2286666666666666 s, versus the synthetic expected start 1.25 s. The start error is 21.333 ms; the expected declared start tolerance is 41.667 us. The decoded end is 3.255333333333333 s versus 3.25 s, an error of 5.333 ms. This combination therefore cannot establish the MP4 edit-list/priming-presented sample origin.
- Opus exposes decoded start 1.2505 s versus 1.25 s (0.5 ms error) but ends at 3.264 s versus 3.25 s (14 ms error). Repeated runs preserve the exposed values, but the complete start/end mapping fails.
- The Opus gap fixture has independently probed a 512 ms packet discontinuity; Chrome 158 and Edge 158 report no internal `AudioBufferSink` gaps and end at 2.493 s versus 2.5 s. Gap preservation is not established.
- The truncated MP4 returns AAC end 2.5726666666666667 s and H.264 end 2.6 s, below complete coverage. The 158 builds expose incomplete media instead of silently extending or manufacturing an origin.
- The WAV/PCM 44.1 kHz check passes in all tested browsers; 158 builds produce 60.0907 us duration error within an 85.1757 us tolerance. Chromium 140 is not an absolute-origin or production-resampler validation.
- Chromium 140 abstains for AAC/H.264 and supports Opus/VP9/PCM. It does not improve the source-clock gate.

Short headless timing ranged from about 14.1-63 ms across the 158 runs and 9.1-26 ms for the Chromium 140 exposed runs. These are not browser performance guarantees, and peak memory/long-duration resource behavior was not measured.

The new machine-readable summary is [cross-browser-audio-decoding-2026-12-09.json](./scripts/source-clock-evaluation/results/cross-browser-audio-decoding-2026-12-09.json). No browser support result changes production behavior: Mediabunny remains uninstalled, no evidence schema or report/PDF contract changed, and AAC/Opus support does not establish a trustworthy source clock. The AV synchronization gate remains unsatisfied.

### AAC and Opus source-clock discrepancy investigation (2026-12-09)

The discrepancy experiment regenerated the unchanged AAC/Opus fixtures and inspected both packet/frame metadata and the Mediabunny 1.66.5 browser sink. Exact browser product identity was obtained with CDP `Browser.getVersion`; the executable paths and revisions are recorded in [source-clock-discrepancy-investigation-2026-12-09.json](./scripts/source-clock-evaluation/results/source-clock-discrepancy-investigation-2026-12-09.json).

**AAC:** The MP4 audio stream time base is `1/48000`; first packet and first decoded frame PTS are both `58976` ticks (`1.2286666666666666 s`). The MP4 trace has AAC edit entries at media times `-1` and `0`, with durations `58976` and `97024` ticks. ffprobe reports `initial_padding = 0`, first-frame `skip_samples = 0`, and final-frame `discard_padding = 0`. The exact 1024-sample difference between `1.2286666666666666 s` and the injected `1.25 s` onset is `1024 / 48000 = 21.333333 ms`. Chrome 158 and Edge 158 exposed the same first 1024-sample frame and subsequent frames, producing a decoded timeline from `1.2286666666666666 s` to `3.255333333333333 s`. This is consistent with FFmpeg AAC encoder/muxer priming or a fixture edit/trim metadata gap, but `initial_padding`, `skip_samples`, and edit semantics are insufficiently explicit for a verified source-clock correction. The browser result does not establish that the file's first 1024 samples are presentation-eligible. No offset correction was applied.

**Opus:** The Matroska stream starts at `1.251 s`, with packet PTS `1.244 s` and 312 first-packet skip samples (`6.5 ms`). The browser sink's first `AudioBuffer` starts at `1.2505 s`, 0.5 ms after the injected onset. ffprobe's last audio frame PTS is `3.244 s` with 312 samples, while the browser candidate exposes the last segment as a 960-sample/20 ms segment, making the evaluated end `3.264 s`. This is likely an end-trimming/duration propagation limitation in the tested candidate path, but it has not yet been isolated from the browser decoder or demuxer. The 512 ms gap fixture is also captured as packet PTS `1.014 s` to `1.546 s` plus a separate 1 ms quantization gap. Chrome 158 and Edge 158 exposed continuous 20 ms Opus segments and no internal gap; Chromium 140 showed the same behavior. The evidence identifies the sink/candidate path as failing to preserve the gap, but it does not prove whether Matroska parsing, browser decoder output, or `AudioBufferSink` accounting is the final responsible layer.

The exact browser identities were Chrome `158.0.8127.108` (revision `@5ff9b21a37fbc784561076fb23670ae4694bb605`), Edge `158.0.4370.61` (revision `@933a6f1fcbadb6aa7d2048f66b7228145e38e68d`), and bundled Chromium `140.0.7339.16` (revision `@b50d93d6db089ce82ddf985f059aa524051fcb2a`). Chrome and Edge are separate executable launches, while Chrome 158 and Edge 158 were not proven to use independent AAC/Opus decoder implementations. Chromium 140 does not decode the tested AAC/H.264 fixtures.

### AAC presentation and direct Opus decode isolation (2026-12-09)

MP4Box 0.5.4 independently parsed the existing MP4 and M4A AAC controls. The AAC offset fixture's movie and track timelines use a 48 kHz track timescale, edits of 58976 and 97024 ticks, and audio packet/frame PTS `1.2286666666666666 s`. The 1.25 s generator request is not independently represented as the parsed presentation onset. A separate zero-offset AAC control was verified with an explicit 1024-sample edit/media-time 1024 and 1024 skip samples. The isolated offset control reproduces 97,280 raw FFmpeg samples and starts with the same edit structure. Using 10 ms RMS windows and a 1e-4 threshold, FFmpeg-decoded PCM is active in the first 10 ms window; this is file-relative audible onset evidence, not an absolute recording-clock measurement.

For Opus, ffprobe reports 312 initial-padding samples (6.5 ms), seek pre-roll of 3840 samples (80 ms), and final discard padding of 648 samples in the offset fixture and 264 samples in the gap fixture. Direct Chrome 158 `AudioDecoder` decoding, feeding candidate EncodedAudioChunk packets independently of Mediabunny `AudioBufferSink`, returned the first offset output at 1.244 s with 648 frames; Mediabunny shifted the first sink segment to 1.2505 s. Direct Chrome decoding also emitted a full 960-frame/20 ms final segment rather than honoring the 7 ms final packet duration or 648-sample discard, and Mediabunny exposed the same full final segment at PTS 3.244 s.

Mediabunny's gap fixture packet sink contained no 512 ms gap. Direct Chrome decoding fed candidate data and FFprobe-aligned timestamps also emitted no 512 ms `AudioData` gap. This is verified candidate/demux behavior and direct-decoder output behavior in this one browser; it does not establish whether another demuxer or browser would preserve the gap. The machine-readable record is [aac-presentation-opus-direct-isolation-2026-12-09.json](./scripts/source-clock-evaluation/results/aac-presentation-opus-direct-isolation-2026-12-09.json).

No general source-clock mapping is established. AAC presentation behavior is resolved for this synthetic fixture construction, but the requested 1.25 s offset is confirmed to be a mux-time discrepancy rather than browser-clock evidence. Opus gap/final-trim propagation and browser-independent coverage remain unresolved. Keep audio origin `UNSPECIFIED` and retain the AV-sync gate as blocked.

### Independent FFprobe/FFmpeg reference triangulation (2026-12-09)

FFprobe and FFmpeg 9.1 reference decoding were compared with the existing Mediabunny/Chrome 158 observations. Temporary AAC and Opus controls isolated priming and gap construction.

**AAC.** A zero-offset AAC control has a verified first packet PTS of `-1024/48000 s`, 1024 skip samples, a first presented frame PTS of zero, and a 768-sample final frame with 256 discarded samples. FFmpeg reference output contains exactly 96,000 samples. An independently generated 1.25 s AAC MP4 offset control, and the existing AAC fixture, both have stream/first packet PTS `1.2286666666666666 s`, no initial padding or first-frame skip metadata, and no first-packet edit metadata. FFprobe and FFmpeg both report 97,280 raw samples (`2.0266666666666666 s`). Chrome/Mediabunny repeat the 1.228667 s start and 3.255333 s end. The difference is reproduced in fixture/mux construction rather than introduced by the browser. It is not enough to prove that edit-list presentation should be 1.25 s without an independent ISO-BMFF parser and a fixture that explicitly carries priming/skip metadata.

**Opus.** A zero-offset Opus control verified 312-sample pre-skip, a first presented frame PTS of zero with 648 samples, a final 312-sample frame with 648 discard samples, and 144,000 FFmpeg-decoded samples. The existing offset fixture has the same 312-sample pre-skip and a 312-sample final frame; FFmpeg reference output contains exactly 96,000 samples. Mediabunny/Chrome expose a 648-sample first buffer at `1.2505 s` and a full 960-sample/20 ms last buffer at `3.244 s`, producing `3.264 s`.

The isolated Opus gap control and existing gap fixture both contain a 512 ms packet gap plus a 1 ms quantization gap. FFprobe records both gaps, and FFmpeg reference decoding produces 119,424 samples (`2.488 s`). Mediabunny/Chrome 158 reports continuous segments and `2.493 s` with no internal gap. This localizes the missing gap to the candidate/demux/decode segment path, but the browser decoder itself was not isolated; the candidate may conceal or drop gap timestamps before or at `AudioBufferSink`.

The machine-readable triangulation is [reference-timeline-triangulation-2026-12-09.json](./scripts/source-clock-evaluation/results/reference-timeline-triangulation-2026-12-09.json). FFprobe, FFmpeg, Mediabunny and browser agreement/ disagreement are preserved without timestamp correction. The reliable source-clock gate remains unsatisfied and audio origin remains `UNSPECIFIED`.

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

## Deployment and controlled testing

- [Deployment handoff](./DEPLOYMENT.md) records environment variables, CSP, hosting assumptions, smoke tests, rollback, and external Cloud blockers.
- [Controlled testing handoff](./CONTROLLED_TESTING.md) records supported scope, file limits, hardware assumptions, consent/data handling, manual acceptance checks, and known limitations.
- Unnecessary Lovable editor and OAuth branding was removed from the application, user-facing copy, and unused package footprint. The Supabase/Vite integration remains where technically required, and its provider-specific operations are documented only for operators.

## Repository closure

The cleanup removed duplicate Bun lock/config metadata, Lovable editor metadata, regenerable Wrangler/TanStack caches, and unreferenced shadcn UI scaffolds. It also removed direct dependencies that were imported only by those deleted UI modules. The npm lockfile remains authoritative. Required source, public WASM/model assets, evidence schemas, research records, tests, fixtures, migrations, deployment docs, and the Lovable Vite/TanStack build integration remain.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

### Iteration 10 continuation checkpoint (2026-12-12; historical status)

At this checkpoint, the controlled AV-sync evaluation remained a research/foundation milestone. Existing reports contained repeated FFprobe/FFmpeg/Mediabunny/browser comparisons, but no browser candidate established the complete common-origin path. The requested 1.25 s AAC input offset was not independently present in its generated presentation timeline (observed start: 1.228666… s). The tested Opus path lost a 512 ms packet gap and exposed an untrimmed final segment. Those findings remain valid for those fixtures; production synchronization must remain unavailable.

The continuation checkout at that time lacked temporary fixtures, the temporary Mediabunny package, and FFmpeg/FFprobe on PATH, so no additional browser probe ran then. The later reference result below supersedes only that checkpoint's availability note; it does not change the AAC/Opus/browser conclusions or production behavior.

### Iteration 10 controlled Matroska reference path (2026-12-13)

**Status: `IMPLEMENTED_AND_VERIFIED` for the isolated synthetic FFmpeg/FFprobe reference evaluator only. MeetShield production/browser AV synchronization remains unverified and ineligible.** The result is a software/timeline validation, not real-world deepfake detection, manipulation evidence, or browser compatibility.

#### Strategy selection

| Candidate                                            | Finding                                                                                                                                                                                  | Decision                                                                                                                                            |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing `decodeAudioData()` plus `HTMLMediaElement` | AudioBuffer sample zero has no container PTS; browser post-seek `currentTime` is a separate timeline.                                                                                    | Retain existing fail-closed production behavior.                                                                                                    |
| WebCodecs plus Mediabunny                            | Prior temporary tests showed browser/version-dependent support and unresolved AAC priming/edit semantics, Opus final trimming, and packet-gap propagation. Mediabunny 1.66.5 is MPL-2.0. | Do not add a production dependency or infer mapping from decode success.                                                                            |
| FFmpeg/FFprobe command-line reference                | A controlled Matroska H.264/no-B-frame plus PCM-S16LE fixture has explicit PTS, no codec priming/edit list, and reproducible decoded sample/frame timestamps.                            | Use only as a local reference/evaluation path. FFprobe and FFmpeg are tools from the same project, so this is not cross-vendor decoder replication. |

#### Fixture, reference timeline, and results

Generate and evaluate into a new temporary directory (Node v24.11.0 and FFmpeg/FFprobe 9.1 were used):

```powershell
$fixtures = Join-Path $env:TEMP 'meetshield-source-clock-reference'
node scripts\source-clock-evaluation\generate-reference-fixture.mjs --out $fixtures
node --experimental-strip-types scripts\source-clock-evaluation\reference-pipeline.mjs --fixtures $fixtures --out (Join-Path $fixtures 'evaluation.json')
node --experimental-strip-types --test scripts\source-clock-evaluation\evaluation-core.test.mjs scripts\source-clock-evaluation\reference-pipeline.test.mjs
```

The generator refuses a non-empty output directory. It records generator/version and exact arguments, FFmpeg/FFprobe versions, stream/packet/frame references, codec-boundary metadata, the fixture SHA-256, and the SHA-256 of the FFprobe reference artifact. No media binary is committed; the reproducible machine-readable evaluation, including its manifest and complete timestamp references, is [controlled-h264-pcm-reference-2026-12-13.json](./scripts/source-clock-evaluation/results/controlled-h264-pcm-reference-2026-12-13.json).

The fixture is a 116,890-byte Matroska file with H.264 video (64×64, 10 fps, no B-frames) and mono PCM-S16LE audio (48 kHz). Two separately generated directories produced the same media hash `b2d6c290e4b9d470493ebd99d253062bb822df76c30aa69a1f05f25111b76c09` and FFprobe-artifact hash `59146bd7c952ad96829e0d6ec1d738fcae1a07be8f44fd31974ea09ec00cc2d6`.

The requested audio offset is 3/4 s, but the evaluator uses actual FFprobe presentation timestamps as ground truth: Matroska/container origin 0; video stream 0 starts at PTS 0 with time base 1/1000; audio stream 1 starts at PTS 750 with time base 1/1000. FFmpeg `-copyts` video decoding produced 20 frames at PTS 0 through 1900 (coverage ends at 2 s). The decoded audio sample clock was explicitly set to 1/48000; its first sample PTS was 36000, and 48,000 contiguous samples cover 3/4–7/4 s. FFprobe frame PTS/sample counts agreed with decoded audio frames within one 1/1000 stream tick. The 15 one-tick packet-end discrepancies are quantization from the coarser Matroska packet time base; decoded PCM sample PTS remain contiguous and show no internal gap.

Two deterministic audio landmarks were recovered at decoded sample ranges `[0, 960)` and `[24000, 24960)`, mapping to common-clock intervals `[3/4, 77/100)` and `[5/4, 127/100)` s. Deterministic decoded video frame checksums and every FFprobe packet/frame timestamp are retained in the report. MeetShield's existing rational `alignStreamMappings` service returned video-minus-audio offset `-3/4` s (audio starts 3/4 s after video), overlap `[3/4, 7/4)` s, and conservative summed uncertainty `97/48000` s (about 2.021 ms: one 1 ms audio stream tick plus one audio sample, plus one 1 ms video tick). The existing synchronization evidence adapter serialized this as `meetshield-evidence-v1` with an `AVAILABLE` record and satisfied rule trace in the local evaluation artifact.

The fixture was generated twice with identical media/reference hashes; each evaluation repeated the decode twice with identical PTS, frame checksums, PCM hash, landmarks, and alignment (`AVAILABLE` both runs). Four per-run evaluations took 0.509–0.874 s across the two fixture directories on this machine. Each retained 96,000 bytes of decoded PCM; decoded video frames were retained only as timestamp/checksum metadata. Peak FFmpeg child-process memory was not measured, and the timing is not a browser or long-duration performance claim. The local evaluator enforces 5 MiB media, 5 s duration, 1,000 packets/stream, 1,000,000 decoded audio samples, 100 video frames, 8 MiB process-output, and a 30 s subprocess timeout.

#### Capability matrix and production blocker

| Tested path                                                    | Status                         | Scope and limitation                                                                                                                                                                           |
| -------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Matroska / H.264 (no B-frames) + PCM-S16LE, FFmpeg/FFprobe 9.1 | `IMPLEMENTED_AND_VERIFIED`     | One deterministic synthetic, offline reference fixture only; FFprobe and FFmpeg share the FFmpeg project and were not independently replicated by another demuxer/decoder. Not a browser path. |
| MP4 / H.264 + AAC                                              | `UNSUPPORTED_OR_UNVERIFIED`    | Requested offset, edit-list presentation, and 1024-sample priming remain unresolved for the tested browser path.                                                                               |
| Matroska / VP9 + Opus                                          | `UNSUPPORTED_OR_UNVERIFIED`    | Browser candidate did not preserve the tested 512 ms gap or final discard.                                                                                                                     |
| WAV / PCM                                                      | `IMPLEMENTED_WITH_LIMITATIONS` | File-relative sample clock only; no common video origin.                                                                                                                                       |
| Production browser `HTMLMediaElement` + Web Audio              | `IMPLEMENTED_WITH_LIMITATIONS` | Separate HTML media and decoded-buffer clocks; source-PTS mapping is unknown.                                                                                                                  |

The research reference row is explicitly `synchronizationEligible: false` in the application support matrix. No production dependency was added, and the FFmpeg executable is neither bundled nor distributed; check the locally configured FFmpeg build/license before redistributing that tool. The evaluator is a local command-line process, not a browser worker. It is not integrated into the forensic engine, Evidence Review, or PDF. The production engine continues to emit its existing unavailable synchronization record because `decodeAudioData()` does not expose a source PTS/track origin and the browser video timeline has not been mapped to it. Bridging those separate browser clocks, verifying a browser-local demux/decode path and codec boundaries, and independent cross-implementation replication are prerequisites to any production integration. The Phase 1 report/PDF contracts, independent audio/video observations, privacy boundary, and fail-closed UI remain unchanged.

The evaluator's negative tests verify abstention for mismatched media hashes or stream identities, unknown origins, incomplete overlap/coverage, invalid mappings, gaps, cancellation, processing failure, and unsupported paths. Existing fixtures retain AAC/Opus priming, gap, truncation, and browser-support failures; the controlled H.264/PCM result does not upgrade those paths.

## Isolated scientific research foundation (2026-12-17)

The separate [`research/`](./research/README.md) workspace now provides versioned metadata-only dataset/run/result schemas, provenance-aware label fields, source/subject/original/hash/derivative split checks, deterministic YAML/JSON hashing, a local-only metadata registry, classification and continuous metrics, grouped bootstrap intervals, modality protocol/config templates, and an offline synthetic software harness. Python dependencies are pinned in `research/pyproject.toml`; no Python ML framework or application dependency was added.

The dataset register records official source links and known access/license gates. No dataset was downloaded, no terms were accepted, and no models were trained. The ASVspoof 2021 DF license identifiers conflict between the organizer page and Zenodo metadata, so acquisition is blocked pending clarification. Full MMPD and iBVP exceed current free disk; DeeperForensics has insufficient operational headroom. The synthetic harness verifies software only; MeetShield retains browser-local raw-media processing and its existing `INCONCLUSIVE` boundary. See [`research/VALIDATION_ROADMAP.md`](./research/VALIDATION_ROADMAP.md) for the next gates.

## 2026-12-21 Pre-Cloud Freeze, Pretrained Screening & Hardware Validation

- **Browser-local pretrained ONNX screening (`meetshield-model-screening-v2`):** Integrated MIT-licensed `community-forensics-vit-int8.onnx` (`22.0 MB`) and `aasist.onnx` (`1.54 MB`) on `onnxruntime-web@1.31.1` WASM inside `src/lib/forensic/workers/screening.worker.ts` for both uploaded media (`forensic-engine.ts`) and live browser capture (`live-streaming.ts`), keeping inference 100% browser-local and overall verdict conservatively `INCONCLUSIVE`.
- **Verified offline benchmarks & experimental rPPG cross-check:** Recorded reproducible accessible slices (`research/results/visual-eval-2026-12-19.json` n=40, `audio-eval-2026-12-19.json` n=29) and added De Haan & Jeanne (2013) CHROM cross-check telemetry to `rppg-processing.ts` plus explicit `LiveClockMetadata` for separate `HTML_MEDIA_TIMELINE` and `AUDIO_CONTEXT_CLOCK` streams.
- **Cross-browser real hardware & UI verification:** Verified live physical camera/mic streaming, permission denial, CDP AXTree landmarks, dialog focus restoration, and zero `320–1280 px` overflow in both Google Chrome and Microsoft Edge, alongside router/query/lazy-chunk optimizations and permanent cleanup of unused UI modules and stale build caches. See [DEPLOYMENT.md](./DEPLOYMENT.md), [CONTROLLED_TESTING.md](./CONTROLLED_TESTING.md), and [`research/MODEL_REGISTER.md`](./research/MODEL_REGISTER.md).
