import { compareTimestamp, summarizeSegments } from "./evaluation-core.mjs";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_DURATION_SECONDS = 5;
const MAX_PACKETS_PER_TRACK = 1000;
const MAX_DECODED_SAMPLES_PER_TRACK = 1_000_000;
const MAX_VIDEO_SAMPLES = 100;
const TARGET_SAMPLE_RATE_HZ = 16000;
const runButton = document.querySelector("#run");
const downloadButton = document.querySelector("#download");
const statusElement = document.querySelector("#status");
const outputElement = document.querySelector("#output");
let latestResult = null;

function safeError(error) {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

async function sha256(bytes) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function collectPackets(track, EncodedPacketSink) {
  const sink = new EncodedPacketSink(track);
  const packets = [];
  let exceededBound = false;
  for await (const packet of sink.packets(undefined, undefined, { metadataOnly: true })) {
    if (packets.length >= MAX_PACKETS_PER_TRACK) {
      exceededBound = true;
      break;
    }
    packets.push({
      timestampSec: packet.timestamp,
      durationSec: packet.duration,
    });
  }
  return { packets, exceededBound };
}

async function collectAudio(track, AudioBufferSink) {
  const sink = new AudioBufferSink(track);
  const segments = [];
  let sampleCount = 0;
  let exceededBound = false;
  let resampling = null;
  for await (const wrapped of sink.buffers()) {
    const buffer = wrapped.buffer;
    sampleCount += buffer.length * buffer.numberOfChannels;
    if (segments.length >= MAX_PACKETS_PER_TRACK || sampleCount > MAX_DECODED_SAMPLES_PER_TRACK) {
      exceededBound = true;
      break;
    }
    segments.push({
      timestampSec: wrapped.timestamp,
      durationSec: wrapped.duration,
      sampleRateHz: buffer.sampleRate,
      sampleCount: buffer.length,
      channelCount: buffer.numberOfChannels,
    });
    if (segments.length === 1) {
      try {
        const context = new OfflineAudioContext(
          buffer.numberOfChannels,
          Math.max(1, Math.ceil(wrapped.duration * TARGET_SAMPLE_RATE_HZ)),
          TARGET_SAMPLE_RATE_HZ,
        );
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.start();
        const output = await context.startRendering();
        const durationErrorSec = output.length / output.sampleRate - wrapped.duration;
        const toleranceSec = 1 / buffer.sampleRate + 1 / output.sampleRate;
        resampling = {
          inputSampleRateHz: buffer.sampleRate,
          inputSampleCount: buffer.length,
          outputSampleRateHz: output.sampleRate,
          outputSampleCount: output.length,
          segmentTimestampSec: wrapped.timestamp,
          inputDurationSec: wrapped.duration,
          outputDurationSec: output.length / output.sampleRate,
          durationErrorSec,
          toleranceSec,
          status: Math.abs(durationErrorSec) <= toleranceSec ? "PASS" : "FAIL",
        };
      } catch (error) {
        resampling = { status: "UNAVAILABLE", error: safeError(error) };
      }
    }
  }
  return {
    segments,
    sampleCount,
    exceededBound,
    timeline: summarizeSegments(
      segments,
      segments[0]?.sampleRateHz ? 1 / segments[0].sampleRateHz : 0,
    ),
    resampling,
  };
}

async function collectVideo(track, VideoSampleSink) {
  const sink = new VideoSampleSink(track);
  const samples = [];
  let exceededBound = false;
  for await (const sample of sink.samples()) {
    if (samples.length >= MAX_VIDEO_SAMPLES) {
      exceededBound = true;
      sample.close();
      break;
    }
    samples.push({
      timestampSec: sample.timestamp,
      durationSec: sample.duration,
    });
    sample.close();
  }
  return { samples, exceededBound };
}

async function evaluateFixtureOnce(fixture, library) {
  const startedAt = performance.now();
  let input;
  const result = {
    id: fixture.id,
    file: fixture.file,
    expectedOutcome: fixture.expectedOutcome,
    requestedInputOffsetsSec: fixture.requestedInputOffsetsSec,
    tracks: [],
    status: "ABSTAINED",
    error: null,
    elapsedMs: null,
  };

  try {
    if (fixture.durationSec > MAX_DURATION_SECONDS) {
      throw new Error("Fixture exceeds the declared browser duration bound.");
    }
    const response = await fetch(`/fixtures/${encodeURIComponent(fixture.file)}`);
    if (!response.ok) throw new Error(`Fixture request failed with HTTP ${response.status}.`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_FILE_BYTES)
      throw new Error("Fixture exceeds the browser size bound.");
    result.sizeBytes = bytes.byteLength;
    result.sha256 = await sha256(bytes);

    const blob = new Blob([bytes], { type: response.headers.get("content-type") ?? "" });
    input = new library.Input({
      source: new library.BlobSource(blob),
      formats: library.ALL_FORMATS,
    });
    const [audioTracks, videoTracks, format] = await Promise.all([
      input.getAudioTracks(),
      input.getVideoTracks(),
      input.getFormat(),
    ]);
    result.containerFormat = format?.constructor?.name ?? null;

    for (const [kind, tracks] of [
      ["audio", audioTracks],
      ["video", videoTracks],
    ]) {
      for (let index = 0; index < tracks.length; index += 1) {
        const track = tracks[index];
        const trackResult = {
          kind,
          index,
          codec: track.codec ?? null,
          firstTimestampSec: await track.getFirstTimestampOrNull(),
          durationSec: await track.computeDurationOrNull(),
          timeResolutionSec: track.getTimeResolution?.() ?? null,
          canDecode: null,
          decoderConfig: null,
          packets: [],
          packetBoundExceeded: false,
          decodeError: null,
        };
        if (
          Number.isFinite(trackResult.durationSec) &&
          trackResult.durationSec > MAX_DURATION_SECONDS
        ) {
          throw new Error("Decoded track duration exceeds the browser duration bound.");
        }
        const decoderConfig = await track.getDecoderConfig().catch((error) => {
          trackResult.decoderConfigError = safeError(error);
          return null;
        });
        if (decoderConfig) {
          trackResult.decoderConfig = {
            codec: decoderConfig.codec ?? null,
            sampleRate: decoderConfig.sampleRate ?? null,
            numberOfChannels: decoderConfig.numberOfChannels ?? null,
          };
          if (kind === "audio" && typeof AudioDecoder !== "undefined") {
            try {
              const support = await AudioDecoder.isConfigSupported(decoderConfig);
              trackResult.webCodecsSupported = support.supported;
            } catch (error) {
              trackResult.webCodecsSupportError = safeError(error);
            }
          } else if (kind === "video" && typeof VideoDecoder !== "undefined") {
            try {
              const support = await VideoDecoder.isConfigSupported(decoderConfig);
              trackResult.webCodecsSupported = support.supported;
            } catch (error) {
              trackResult.webCodecsSupportError = safeError(error);
            }
          }
        }
        try {
          trackResult.canDecode = await track.canDecode();
        } catch (error) {
          trackResult.canDecodeError = safeError(error);
        }
        const packetResult = await collectPackets(track, library.EncodedPacketSink);
        trackResult.packets = packetResult.packets;
        trackResult.packetBoundExceeded = packetResult.exceededBound;

        if (kind === "audio" && trackResult.canDecode) {
          try {
            Object.assign(trackResult, await collectAudio(track, library.AudioBufferSink));
          } catch (error) {
            trackResult.decodeError = safeError(error);
          }
        } else if (kind === "video" && trackResult.canDecode) {
          try {
            trackResult.decodedSamples = await collectVideo(track, library.VideoSampleSink);
          } catch (error) {
            trackResult.decodeError = safeError(error);
          }
        }
        result.tracks.push(trackResult);
      }
    }

    result.status =
      result.tracks.length > 0 &&
      result.tracks.every((track) => track.canDecode && !track.decodeError)
        ? "DECODED"
        : "ABSTAINED";
  } catch (error) {
    result.error = safeError(error);
  } finally {
    if (input) {
      try {
        await input.dispose();
      } catch (error) {
        result.disposeError = safeError(error);
      }
    }
    result.elapsedMs = Math.round((performance.now() - startedAt) * 1000) / 1000;
  }
  return result;
}

async function evaluateFixture(fixture, library) {
  const runs = [];
  for (let runIndex = 0; runIndex < 2; runIndex += 1) {
    const result = await evaluateFixtureOnce(fixture, library);
    result.runIndex = runIndex + 1;
    runs.push(result);
  }
  return {
    id: fixture.id,
    file: fixture.file,
    expectedOutcome: fixture.expectedOutcome,
    requestedInputOffsetsSec: fixture.requestedInputOffsetsSec,
    runs,
    status: runs.every((run) => run.status === "DECODED") ? "DECODED" : "ABSTAINED",
  };
}

function runNegativeControls(manifest) {
  return manifest.negativeCases.map((negativeCase) => {
    if (negativeCase.input.segments) {
      return {
        id: negativeCase.id,
        actualOutcome: summarizeSegments(
          negativeCase.input.segments.map((segment) => ({
            timestampSec: segment.timestampSec,
            durationSec: segment.durationSec,
          })),
        ).status,
        expectedOutcome: negativeCase.expectedOutcome,
      };
    }
    const input = negativeCase.input;
    return {
      id: negativeCase.id,
      actualOutcome: compareTimestamp(
        input.expectedSec,
        input.observedSec === "NaN" ? Number.NaN : input.observedSec,
        0.001,
      ).status,
      expectedOutcome: negativeCase.expectedOutcome,
    };
  });
}

async function runEvaluation() {
  runButton.disabled = true;
  downloadButton.disabled = true;
  latestResult = null;
  outputElement.textContent = "";
  statusElement.textContent = "Running bounded local fixture evaluation…";

  try {
    const [manifestResponse, candidateResponse, library] = await Promise.all([
      fetch("/manifest.json"),
      fetch("/candidate-version.json"),
      import("/candidate/dist/bundles/mediabunny.min.mjs"),
    ]);
    if (!manifestResponse.ok || !candidateResponse.ok) {
      throw new Error("Fixture manifest or candidate package metadata is unavailable.");
    }
    const [manifest, candidate] = await Promise.all([
      manifestResponse.json(),
      candidateResponse.json(),
    ]);
    const fixtureResults = [];
    for (const fixture of manifest.fixtures) {
      fixtureResults.push(await evaluateFixture(fixture, library));
    }
    latestResult = {
      schemaVersion: "meetshield-source-clock-browser-result-v1",
      browser: {
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        secureContext: isSecureContext,
        audioDecoderAvailable: typeof AudioDecoder !== "undefined",
        audioDataAvailable: typeof AudioData !== "undefined",
        audioContextAvailable: typeof AudioContext !== "undefined",
        videoDecoderAvailable: typeof VideoDecoder !== "undefined",
        videoFrameAvailable: typeof VideoFrame !== "undefined",
      },
      candidate,
      limits: {
        maxFileBytes: MAX_FILE_BYTES,
        maxDurationSeconds: MAX_DURATION_SECONDS,
        maxPacketsPerTrack: MAX_PACKETS_PER_TRACK,
        maxDecodedSamplesPerTrack: MAX_DECODED_SAMPLES_PER_TRACK,
        maxVideoSamples: MAX_VIDEO_SAMPLES,
      },
      negativeControls: runNegativeControls(manifest),
      fixtures: fixtureResults,
    };
    const savedResponse = await fetch("/evaluation-results", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(latestResult),
    });
    if (!savedResponse.ok) {
      throw new Error(`Local results could not be saved (HTTP ${savedResponse.status}).`);
    }
    outputElement.textContent = JSON.stringify(
      {
        browser: latestResult.browser,
        candidate: latestResult.candidate,
        negativeControls: latestResult.negativeControls,
        fixtures: latestResult.fixtures.map((fixture) => ({
          id: fixture.id,
          status: fixture.status,
          runs: fixture.runs.map((run) => ({
            runIndex: run.runIndex,
            elapsedMs: run.elapsedMs,
            tracks: run.tracks.map((track) => ({
              kind: track.kind,
              codec: track.codec,
              canDecode: track.canDecode,
              firstTimestampSec: track.firstTimestampSec,
              decodedStartSec:
                track.timeline?.startSec ??
                track.decodedSamples?.samples?.[0]?.timestampSec ??
                null,
              decodedEndSec: track.timeline?.endSec ?? null,
              resampling: track.resampling?.status ?? null,
              error: track.decodeError ?? run.error,
            })),
          })),
        })),
      },
      null,
      2,
    );
    statusElement.textContent =
      "Evaluation complete. Browser results were saved locally beside the synthetic fixtures.";
    downloadButton.disabled = false;
  } catch (error) {
    statusElement.textContent = `Evaluation failed: ${safeError(error)}`;
  } finally {
    runButton.disabled = false;
  }
}

runButton.addEventListener("click", runEvaluation);
downloadButton.addEventListener("click", () => {
  if (!latestResult) return;
  const blob = new Blob([`${JSON.stringify(latestResult, null, 2)}\n`], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "source-clock-browser-results.json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

statusElement.textContent =
  "Harness loaded. Click Run evaluation to process the synthetic fixtures locally.";
