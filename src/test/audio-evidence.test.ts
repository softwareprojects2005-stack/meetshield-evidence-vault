import { describe, expect, it } from "vitest";

import {
  analyzeAudioChannels,
  AUDIO_LOG_ENERGY_FLOOR_DBFS,
  createUnavailableAudioFeatureResult,
} from "@/lib/forensic/audio-features";
import { createAudioEvidenceBundle } from "@/lib/forensic/audio-evidence-adapter";
import { EvidenceBundleSchema } from "@/lib/forensic/evidence-schema";

describe("browser-local audio feature extraction", () => {
  it("downmixes and measures a complete frame without inventing analysis conclusions", async () => {
    const result = await analyzeAudioChannels(
      [new Float32Array(400).fill(0.25), new Float32Array(400).fill(0.75)],
      16_000,
    );

    expect(result.status).toBe("AVAILABLE");
    expect(result.frames).toHaveLength(1);
    expect(result.frames[0]).toMatchObject({
      startSec: 0,
      endSec: 0.025,
      rmsAmplitude: 0.5,
      status: "AVAILABLE",
    });
    expect(result.frames[0]?.logEnergyDbfs).toBeCloseTo(-6.0206, 4);
    expect(result.rmsAmplitude).toBe(0.5);
    expect(result.frames[0]?.peakAmplitude).toBe(0.5);
  });

  it("matches independently calculated sine-wave RMS, peak, and log energy", async () => {
    const samples = Float32Array.from({ length: 400 }, (_, index) =>
      Math.sin((2 * Math.PI * 1_000 * index) / 16_000),
    );
    const expectedRms = Math.sqrt(0.5);
    const result = await analyzeAudioChannels([samples], 16_000);
    const frame = result.frames[0];

    expect(frame?.rmsAmplitude).toBeCloseTo(expectedRms, 5);
    expect(frame?.peakAmplitude).toBe(1);
    expect(frame?.logEnergyDbfs).toBeCloseTo(10 * Math.log10(0.5), 4);
    expect(frame?.clippedSampleFraction).toBeGreaterThan(0);
  });

  it("counts frame hops exactly over one second and returns deterministic repeated output", async () => {
    const source = new Float32Array(44_100).fill(0.25);
    const first = await analyzeAudioChannels([source], 44_100);
    const second = await analyzeAudioChannels([source], 44_100);

    expect(first.sampleCount).toBe(16_000);
    expect(first.frameCount).toBe(98);
    expect(first.frames[97]).toMatchObject({ startSec: 0.97, endSec: 0.995 });
    expect(second).toEqual(first);
  });

  it("computes clipping fraction from the exact declared full-scale criterion", async () => {
    const samples = new Float32Array(400);
    samples.fill(0.5, 0, 200);
    samples.fill(1, 200);
    const result = await analyzeAudioChannels([samples], 16_000);

    expect(result.frames[0]?.clippedSampleFraction).toBe(0.5);
    expect(result.clippedSampleFraction).toBe(0.5);
  });

  it("uses the documented floor for digital silence and represents incomplete coverage", async () => {
    const silence = await analyzeAudioChannels([new Float32Array(400)], 16_000);
    expect(silence.frames[0]?.logEnergyDbfs).toBe(AUDIO_LOG_ENERGY_FLOOR_DBFS);

    const lowAmplitude = await analyzeAudioChannels([new Float32Array(400).fill(1e-8)], 16_000);
    expect(lowAmplitude.frames[0]?.rmsAmplitude).toBeCloseTo(1e-8, 15);
    expect(lowAmplitude.frames[0]?.logEnergyDbfs).toBe(AUDIO_LOG_ENERGY_FLOOR_DBFS);

    const short = await analyzeAudioChannels([new Float32Array(399).fill(0.2)], 16_000);
    expect(short.status).toBe("INSUFFICIENT_QUALITY");
    expect(short.frameCount).toBe(0);
    expect(short.frameCoverageFraction).toBeNull();
    expect(short.reason).toMatch(/shorter than one complete 25 ms/i);
  });

  it("resamples higher-rate channels to the fixed 16 kHz target before framing", async () => {
    const result = await analyzeAudioChannels([new Float32Array(800).fill(0.25)], 32_000);

    expect(result.targetSampleRateHz).toBe(16_000);
    expect(result.sampleCount).toBe(400);
    expect(result.frames[0]?.rmsAmplitude).toBe(0.25);
  });

  it("reports analysis intervals relative to the decoded buffer after non-integer-rate conversion", async () => {
    const source = new Float32Array(4_412).fill(0.2);
    const sourceRate = 44_117;
    const result = await analyzeAudioChannels([source], sourceRate);

    expect(result.sourceDurationSec).toBeCloseTo(source.length / sourceRate, 10);
    expect(result.sampleCount).toBe(Math.floor((source.length * 16_000) / sourceRate));
    expect(result.frames[0]?.startSec).toBe(0);
    expect(result.frames.at(-1)?.endSec).toBe(0.095);
    expect(result.frameCoverageFraction).toBe(1);
  });

  it("applies the documented area-average frequency response during resampling", async () => {
    const sourceRate = 32_000;
    const frequency = 1_000;
    const source = Float32Array.from({ length: 800 }, (_, index) =>
      Math.sin((2 * Math.PI * frequency * index) / sourceRate),
    );
    const result = await analyzeAudioChannels([source], sourceRate);
    const expectedRms = Math.cos((Math.PI * frequency) / sourceRate) * Math.SQRT1_2;

    expect(result.frames[0]?.rmsAmplitude).toBeCloseTo(expectedRms, 5);
  });

  it("keeps frames with invalid decoded samples unavailable and bounds unsupported input", async () => {
    const samples = new Float32Array(400).fill(0.2);
    samples[12] = Number.NaN;
    const invalid = await analyzeAudioChannels([samples], 16_000);
    expect(invalid.status).toBe("INSUFFICIENT_QUALITY");
    expect(invalid.frames[0]).toMatchObject({
      status: "INSUFFICIENT_QUALITY",
      logEnergyDbfs: null,
      rmsAmplitude: null,
      invalidSampleCount: 1,
    });

    const infiniteSamples = new Float32Array(400).fill(0.2);
    infiniteSamples[13] = Number.POSITIVE_INFINITY;
    const infinite = await analyzeAudioChannels([infiniteSamples], 16_000);
    expect(infinite.frames[0]).toMatchObject({
      status: "INSUFFICIENT_QUALITY",
      logEnergyDbfs: null,
      invalidSampleCount: 1,
    });

    const unsupported = await analyzeAudioChannels([new Float32Array(400)], 200_000);
    expect(unsupported.status).toBe("UNSUPPORTED");
    const tooManyChannels = await analyzeAudioChannels(
      Array.from({ length: 9 }, () => new Float32Array(400)),
      16_000,
    );
    expect(tooManyChannels.status).toBe("UNSUPPORTED");
    const oversizedChannel = new Proxy(new Float32Array(1), {
      get(target, property) {
        return property === "length" ? 50_000_001 : Reflect.get(target, property, target);
      },
    });
    const tooManySamples = await analyzeAudioChannels([oversizedChannel], 16_000);
    expect(tooManySamples.status).toBe("UNSUPPORTED");
    const overDuration = await analyzeAudioChannels([new Float32Array(192_001)], 1_600);
    expect(overDuration.status).toBe("UNSUPPORTED");
  });

  it("rejects cancellation rather than returning a successful partial feature set", async () => {
    const controller = new AbortController();
    const samples = new Float32Array(16_000 * 4).fill(0.1);
    const extraction = analyzeAudioChannels([samples], 16_000, controller.signal);
    setTimeout(() => controller.abort(), 0);

    await expect(extraction).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("audio evidence contract adapter", () => {
  it("emits schema-valid audio frames, summaries, provenance, source clocks, and bounded rule references", async () => {
    const result = await analyzeAudioChannels([new Float32Array(16_000).fill(0.125)], 16_000);
    const bundle = createAudioEvidenceBundle(result);
    const validated = EvidenceBundleSchema.parse(bundle);

    expect(validated.evidence.some((record) => record.branch === "AUDIO_SIGNAL")).toBe(true);
    expect(validated.evidence.some((record) => record.category === "audio_rms_summary")).toBe(true);
    expect(validated.evidence[0]).toMatchObject({
      schemaVersion: "meetshield-evidence-v1",
      status: "AVAILABLE",
      sourceInterval: {
        timeBase: {
          stream: "AUDIO",
          origin: "UNSPECIFIED",
          clockId: "audio-decoded-buffer-relative",
          description: expect.stringContaining("mapping to original media timestamps"),
        },
        requestedStartSec: 0,
        startSec: 0,
      },
      method: { id: "meetshield-audio-log-energy", evaluationStatus: "EXPERIMENTAL" },
      engine: { id: "meetshield-audio-feature-extractor" },
    });
    expect(validated.ruleTraces[0]?.outcome).toBe("SATISFIED");
    expect(validated.ruleTraces[0]?.inputEvidenceIds.length).toBeLessThan(
      validated.evidence.length,
    );
    expect(validated.ruleTraces[0]?.ruleId).toBe("audio-feature-processing");
  });

  it("preserves unavailable processing and insufficient-coverage abstention as distinct states", () => {
    const unavailableResult = {
      status: "DECODE_FAILED" as const,
      reason: "Synthetic decoder failure.",
      sourceSampleRateHz: null,
      targetSampleRateHz: null,
      channelCount: null,
      sourceDurationSec: null,
      sampleCount: 0,
      validSampleCount: 0,
      invalidSampleCount: 0,
      frameCount: 0,
      validFrameCount: 0,
      frameCoverageFraction: null,
      rmsAmplitude: null,
      peakAmplitude: null,
      clippedSampleFraction: null,
      frames: [],
    };
    const unavailable = createAudioEvidenceBundle(unavailableResult);
    expect(unavailable.evidence[0]).toMatchObject({
      status: "UNAVAILABLE",
      measurement: { value: null },
      category: "audio_decode_failed",
    });
    expect(unavailable.ruleTraces[0]?.outcome).toBe("ABSTAINED");

    const incomplete = createAudioEvidenceBundle({
      ...unavailableResult,
      status: "INSUFFICIENT_QUALITY",
      reason: "No complete frames.",
      sourceSampleRateHz: 16_000,
      targetSampleRateHz: 16_000,
      channelCount: 1,
      sourceDurationSec: 0.01,
      sampleCount: 160,
      validSampleCount: 160,
      frameCoverageFraction: 0,
      rmsAmplitude: 0.1,
      peakAmplitude: 0.1,
      clippedSampleFraction: 0,
    });
    expect(incomplete.evidence).toHaveLength(5);
    expect(incomplete.evidence.every((record) => record.status === "INSUFFICIENT_QUALITY")).toBe(
      true,
    );
    expect(incomplete.ruleTraces[0]?.outcome).toBe("ABSTAINED");
  });

  it("keeps unavailable processing causes distinct and never fabricates timestamped values", async () => {
    const statuses = [
      ["NO_AUDIO_STREAM", "audio_no_stream"],
      ["UNSUPPORTED", "audio_unsupported"],
      ["DECODE_FAILED", "audio_decode_failed"],
      ["PROCESSING_FAILED", "audio_processing_failed"],
      ["CANCELLED", "audio_cancelled"],
    ] as const;
    for (const [status, category] of statuses) {
      const bundle = createAudioEvidenceBundle(
        createUnavailableAudioFeatureResult(status, `Synthetic ${status}.`),
      );
      expect(bundle.evidence[0]).toMatchObject({
        branch: "AUDIO_SIGNAL",
        category,
        status: "UNAVAILABLE",
        measurement: { value: null },
        sourceInterval: null,
      });
      expect(bundle.ruleTraces[0]?.outcome).toBe("ABSTAINED");
    }

    const result = await analyzeAudioChannels([new Float32Array(400).fill(0.25)], 16_000);
    const frame = result.frames[0];
    if (!frame) throw new Error("Expected one synthetic audio frame.");
    frame.startSec = null;
    const invalidTimestamp = createAudioEvidenceBundle(result).evidence[0];

    expect(invalidTimestamp).toMatchObject({
      status: "INSUFFICIENT_QUALITY",
      measurement: { value: null },
      sourceInterval: null,
      quality: {
        status: "FAIL",
        conditions: expect.arrayContaining([
          expect.objectContaining({ id: "AUDIO_TIMESTAMP_VALID", status: "FAIL" }),
        ]),
      },
    });
  });

  it.skipIf(process.env["MEETSHIELD_AUDIO_BENCHMARK"] !== "1")(
    "measures bounded synthetic processing at increasing durations",
    async () => {
      const measurements: Array<{
        durationSec: number;
        elapsedMs: number;
        frameCount: number;
        bundleRecords: number;
        heapDeltaBytes: number;
        arrayBufferDeltaBytes: number;
        residentSetDeltaBytes: number;
        serializedEvidenceBytes: number;
      }> = [];
      for (const durationSec of [1, 10, 30, 120]) {
        const before = process.memoryUsage();
        const source = new Float32Array(16_000 * durationSec).fill(0.125);
        const startedAt = performance.now();
        const features = await analyzeAudioChannels([source], 16_000);
        const bundle = createAudioEvidenceBundle(features);
        const elapsedMs = performance.now() - startedAt;
        const after = process.memoryUsage();
        measurements.push({
          durationSec,
          elapsedMs: Number(elapsedMs.toFixed(1)),
          frameCount: features.frameCount,
          bundleRecords: bundle.evidence.length,
          heapDeltaBytes: after.heapUsed - before.heapUsed,
          arrayBufferDeltaBytes: after.arrayBuffers - before.arrayBuffers,
          residentSetDeltaBytes: after.rss - before.rss,
          serializedEvidenceBytes: Buffer.byteLength(JSON.stringify(bundle)),
        });
      }
      process.stdout.write(
        `Audio benchmark (synthetic; ${process.version}): ${JSON.stringify(measurements)}\n`,
      );
    },
    30_000,
  );
});
