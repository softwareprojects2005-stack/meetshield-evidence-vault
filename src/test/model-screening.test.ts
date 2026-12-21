import { describe, expect, it } from "vitest";

import {
  AUDIO_AASIST_WINDOW_SAMPLES,
  PRETRAINED_SCREENING_SCHEMA_VERSION,
  VISUAL_VIT_INPUT_SIZE,
  buildModelScreeningEvidenceRecords,
  createPretrainedModelScreeningProvider,
  downsampleMonoTo16k,
  preprocessAudioSamplesForAasist,
  preprocessRgba384ToNchw,
  type ModelScreeningSnapshot,
} from "@/lib/forensic/model-screening";

describe("pretrained model screening boundary and preprocessing", () => {
  it("reports bundled MIT checkpoints as AVAILABLE assets with UNAVAILABLE scores prior to inference", () => {
    const provider = createPretrainedModelScreeningProvider();
    const snapshot = provider.inspectAvailability();

    expect(snapshot.schemaVersion).toBe(PRETRAINED_SCREENING_SCHEMA_VERSION);
    expect(snapshot.visual.status).toBe("UNAVAILABLE");
    expect(snapshot.visual.score).toBeNull();
    expect(snapshot.visual.rawLogit).toBeNull();
    expect(snapshot.visual.label).toBeNull();
    expect(snapshot.visual.candidate.licenseStatus).toBe("VERIFIED_REDISTRIBUTABLE");
    expect(snapshot.visual.candidate.evaluationStatus).toBe("EXPERIMENTAL");
    expect(snapshot.visual.candidate.assetStatus).toBe("AVAILABLE");
    expect(snapshot.visual.candidate.assetPath).toBe("/models/community-forensics-vit-int8.onnx");
    expect(snapshot.visual.candidate.sha256).toHaveLength(64);

    expect(snapshot.audio.status).toBe("UNAVAILABLE");
    expect(snapshot.audio.score).toBeNull();
    expect(snapshot.audio.label).toBeNull();
    expect(snapshot.audio.candidate.licenseStatus).toBe("VERIFIED_REDISTRIBUTABLE");
    expect(snapshot.audio.candidate.assetStatus).toBe("AVAILABLE");
    expect(snapshot.audio.candidate.assetPath).toBe("/models/aasist.onnx");
    expect(snapshot.audio.candidate.sha256).toHaveLength(64);
  });

  it("downsamples multi-channel PCM to 16 kHz mono and deterministically pads/truncates to 64,600 samples", () => {
    const stereoLeft = new Float32Array(48_000).fill(0.5);
    const stereoRight = new Float32Array(48_000).fill(-0.1);
    const downsampled = downsampleMonoTo16k([stereoLeft, stereoRight], 48_000);
    expect(downsampled.length).toBe(16_000);
    expect(downsampled[0]).toBeCloseTo(0.2, 5);

    const padded = preprocessAudioSamplesForAasist(new Float32Array([0.25, -0.25, 0.5]));
    expect(padded.length).toBe(AUDIO_AASIST_WINDOW_SAMPLES);
    expect(padded[0]).toBe(0.25);
    expect(padded[1]).toBe(-0.25);
    expect(padded[2]).toBe(0.5);
    expect(padded[3]).toBe(0.25);

    const oversized = new Float32Array(AUDIO_AASIST_WINDOW_SAMPLES + 500).fill(0.1);
    expect(preprocessAudioSamplesForAasist(oversized).length).toBe(AUDIO_AASIST_WINDOW_SAMPLES);
  });

  it("normalizes 384x384 RGBA buffers into CLIP NCHW Float32 tensors", () => {
    const hw = VISUAL_VIT_INPUT_SIZE * VISUAL_VIT_INPUT_SIZE;
    const rgba = new Uint8ClampedArray(hw * 4);
    rgba[0] = 255;
    rgba[1] = 0;
    rgba[2] = 0;
    rgba[3] = 255;

    const tensor = preprocessRgba384ToNchw(rgba);
    expect(tensor.length).toBe(3 * hw);
    // R = 1.0 -> (1.0 - 0.48145466) / 0.26862954 ≈ 1.9303
    expect(tensor[0]).toBeCloseTo(1.9303, 3);
    // G = 0.0 -> (0.0 - 0.4578275) / 0.26130258 ≈ -1.7521
    expect(tensor[hw]).toBeCloseTo(-1.7521, 3);
    // B = 0.0 -> (0.0 - 0.40821073) / 0.27577711 ≈ -1.4802
    expect(tensor[2 * hw]).toBeCloseTo(-1.4802, 3);
  });

  it("emits schema-valid meetshield-evidence-v1 records for both UNAVAILABLE and AVAILABLE ONNX screening snapshots", () => {
    const provider = createPretrainedModelScreeningProvider();
    const initial = provider.inspectAvailability();
    const unexecutedRecords = buildModelScreeningEvidenceRecords(initial, 12.5);

    expect(unexecutedRecords).toHaveLength(2);
    expect(unexecutedRecords[0]).toMatchObject({
      id: "visual-pretrained-deepfake-screening",
      branch: "TEMPORAL_CONSISTENCY",
      category: "visual_deepfake_model_screening",
      status: "UNAVAILABLE",
      measurement: { metric: "pretrained_visual_screening_score", value: null },
      quality: { status: "UNASSESSED" },
      method: { evaluationStatus: "EXPERIMENTAL" },
      sourceInterval: { startSec: 0, endSec: 12.5 },
    });

    const executedSnapshot: ModelScreeningSnapshot = {
      ...initial,
      visual: {
        ...initial.visual,
        status: "AVAILABLE",
        score: 0.9125,
        rawLogit: 2.345,
        inferenceMs: 1420,
        label: "ELEVATED_SYNTHETIC_SIGNAL",
        failureReason: null,
      },
      audio: {
        ...initial.audio,
        status: "AVAILABLE",
        score: 0.042,
        rawLogit: -1.5,
        secondaryLogit: 1.62,
        inferenceMs: 980,
        label: "LOW_SPOOF_SIGNAL",
        failureReason: null,
      },
    };
    const executedRecords = buildModelScreeningEvidenceRecords(executedSnapshot, 12.5);
    expect(executedRecords[0]).toMatchObject({
      status: "AVAILABLE",
      measurement: { metric: "pretrained_visual_screening_score", value: 0.9125 },
      quality: { status: "PASS" },
    });
    expect(executedRecords[1]).toMatchObject({
      status: "AVAILABLE",
      measurement: { metric: "pretrained_audio_spoof_score", value: 0.042 },
      quality: { status: "PASS" },
    });
  });

  it("supports custom independently evaluated manifest overrides without fabricating live scores", () => {
    const provider = createPretrainedModelScreeningProvider();
    const snapshot = provider.inspectAvailability({
      visualModel: {
        modelId: "verified-onnx-visual-v1",
        candidateFamily: "EfficientNet-B0",
        assetPath: "/models/verified-visual.onnx",
        sha256: "a".repeat(64),
        licenseId: "Apache-2.0",
        evaluationReference: "internal-bench-v1",
      },
    });

    expect(snapshot.visual.candidate.assetStatus).toBe("AVAILABLE");
    expect(snapshot.visual.candidate.licenseStatus).toBe("VERIFIED_REDISTRIBUTABLE");
    expect(snapshot.visual.candidate.evaluationStatus).toBe("INDEPENDENTLY_EVALUATED");
    expect(snapshot.visual.status).toBe("UNAVAILABLE");
    expect(snapshot.visual.score).toBeNull();
  });
});
