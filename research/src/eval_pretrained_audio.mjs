import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import * as ort from "onnxruntime-web/wasm";

const CACHE_DIR = path.join(os.tmpdir(), "ms-eval-audio");
const MODEL_PATH = path.resolve("public/models/aasist.onnx");
const RESULT_PATH = path.resolve("research/results/audio-eval-2026-12-19.json");
const TARGET_SAMPLES = 64_600;

function padFixed(samples) {
  const out = new Float32Array(TARGET_SAMPLES);
  if (samples.length === 0) return out;
  if (samples.length >= TARGET_SAMPLES) {
    out.set(samples.subarray(0, TARGET_SAMPLES));
    return out;
  }
  let offset = 0;
  while (offset < TARGET_SAMPLES) {
    const remaining = TARGET_SAMPLES - offset;
    if (samples.length <= remaining) {
      out.set(samples, offset);
      offset += samples.length;
    } else {
      out.set(samples.subarray(0, remaining), offset);
      offset += remaining;
    }
  }
  return out;
}

function decodeAudioTo16kFloat32(filePath) {
  const raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", filePath, "-t", "5", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const copy = new Uint8Array(raw).buffer;
  return new Float32Array(copy);
}

function computeClassificationMetrics(records, threshold = 0.5) {
  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  for (const r of records) {
    const pred = r.spoofScore >= threshold ? 1 : 0;
    if (r.label === 1 && pred === 1) tp += 1;
    else if (r.label === 0 && pred === 0) tn += 1;
    else if (r.label === 0 && pred === 1) fp += 1;
    else fn += 1;
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
  const fnr = fn + tp > 0 ? fn / (fn + tp) : 0;

  const sorted = [...records].sort((a, b) => b.spoofScore - a.spoofScore);
  const totalPos = records.filter((r) => r.label === 1).length;
  const totalNeg = records.length - totalPos;
  let rocAuc = null;
  let prAuc = null;
  if (totalPos > 0 && totalNeg > 0) {
    let prevFpr = 0;
    let prevTpr = 0;
    let area = 0;
    let curTp = 0;
    let curFp = 0;
    let prArea = 0;
    let prevRecall = 0;
    for (const item of sorted) {
      if (item.label === 1) curTp += 1;
      else curFp += 1;
      const curTpr = curTp / totalPos;
      const curFpr = curFp / totalNeg;
      const curPrec = curTp / (curTp + curFp);
      area += ((curFpr - prevFpr) * (curTpr + prevTpr)) / 2;
      if (curTpr > prevRecall) {
        prArea += (curTpr - prevRecall) * curPrec;
        prevRecall = curTpr;
      }
      prevFpr = curFpr;
      prevTpr = curTpr;
    }
    rocAuc = Number(area.toFixed(4));
    prAuc = Number(prArea.toFixed(4));
  }

  return {
    threshold,
    confusionMatrix: { tp, tn, fp, fn },
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(f1.toFixed(4)),
    falsePositiveRate: Number(fpr.toFixed(4)),
    falseNegativeRate: Number(fnr.toFixed(4)),
    rocAuc,
    prAuc,
  };
}

function summarizeLatency(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((a, b) => a + b, 0);
  const p95Idx = Math.min(sorted.length - 1, Math.floor(0.95 * (sorted.length - 1)));
  return {
    n: values.length,
    meanMs: Number((sum / values.length).toFixed(1)),
    medianMs: Number((sorted[Math.floor(sorted.length / 2)] ?? 0).toFixed(1)),
    p95Ms: Number((sorted[p95Idx] ?? 0).toFixed(1)),
    minMs: Number((sorted[0] ?? 0).toFixed(1)),
    maxMs: Number((sorted.at(-1) ?? 0).toFixed(1)),
  };
}

async function collectSamples() {
  const samples = [];
  const seenSpeakers = new Set();
  const sentences = [];

  for (let offset = 0; offset <= 800 && seenSpeakers.size < 15; offset += 50) {
    const res = await fetch(
      `https://datasets-server.huggingface.co/rows?dataset=openslr/librispeech_asr&config=clean&split=test&offset=${offset}&length=25`,
    );
    if (!res.ok) continue;
    const payload = await res.json();
    for (const item of payload.rows ?? []) {
      const row = item.row;
      if (!row || seenSpeakers.has(row.speaker_id)) continue;
      const srcUrl = row.audio?.[0]?.src;
      if (!srcUrl) continue;
      seenSpeakers.add(row.speaker_id);
      const localPath = path.join(CACHE_DIR, `real_spk_${row.speaker_id}_${row.id}.flac`);
      if (!fs.existsSync(localPath)) {
        const audioRes = await fetch(srcUrl);
        if (!audioRes.ok) continue;
        fs.writeFileSync(localPath, Buffer.from(await audioRes.arrayBuffer()));
      }
      sentences.push(String(row.text || "MeetShield audio screening control utterance."));
      samples.push({
        id: `real_${row.id}`,
        speakerId: row.speaker_id,
        label: 0,
        origin: "openslr/librispeech_asr test-clean (cc-by-4.0)",
        filePath: localPath,
      });
      if (seenSpeakers.size >= 15) break;
    }
  }

  // Generate 15 local Windows SAPI TTS utterances cleanly as controlled synthetic-speech negatives/spoofs
  const synthDir = path.join(CACHE_DIR, "tts");
  fs.mkdirSync(synthDir, { recursive: true });
  const psLines = [
    "Add-Type -AssemblyName System.Speech",
    "$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer",
  ];
  const synthEntries = [];
  for (let i = 0; i < 15; i++) {
    const outWav = path.join(synthDir, `tts_${i + 1}.wav`);
    const text = (sentences[i] ?? "Synthetic verification speech sample.")
      .replace(/[^A-Za-z0-9 ,.']/g, " ")
      .slice(0, 140);
    if (!fs.existsSync(outWav)) {
      psLines.push(`$synth.Rate = ${(i % 5) - 2}`);
      psLines.push(`$synth.SetOutputToWaveFile('${outWav}')`);
      psLines.push(`$synth.Speak('${text.replace(/'/g, "''")}')`);
    }
    synthEntries.push({
      id: `tts_sapi_${i + 1}`,
      speakerId: `sapi-rate-${(i % 5) - 2}`,
      label: 1,
      origin: "Windows System.Speech local concatenative/parametric TTS",
      filePath: outWav,
    });
  }
  if (psLines.length > 2) {
    psLines.push("$synth.Dispose()");
    execFileSync("powershell", ["-NoProfile", "-Command", psLines.join("; ")]);
  }

  return [...samples, ...synthEntries];
}

fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(path.dirname(RESULT_PATH), { recursive: true });

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = pathToFileURL(path.resolve("public/ort-wasm")).href + "/";

const modelBytes = fs.readFileSync(MODEL_PATH);
const modelSha256 = crypto.createHash("sha256").update(modelBytes).digest("hex");
const initStart = performance.now();
const session = await ort.InferenceSession.create(new Uint8Array(modelBytes), {
  executionProviders: ["wasm"],
});
const initMs = Number((performance.now() - initStart).toFixed(1));

const samples = await collectSamples();
const records = [];
const latencies = [];

for (const sample of samples) {
  const pcm16k = decodeAudioTo16kFloat32(sample.filePath);
  const window64600 = padFixed(pcm16k);
  const t0 = performance.now();
  const out = await session.run({
    [session.inputNames[0]]: new ort.Tensor("float32", window64600, [1, TARGET_SAMPLES]),
  });
  const ms = performance.now() - t0;
  latencies.push(ms);
  const logits = Array.from(out[session.outputNames[0]].data);
  const spoofLogit = Number(logits[0] ?? 0);
  const bonafideLogit = Number(logits[1] ?? 0);
  const maxL = Math.max(spoofLogit, bonafideLogit);
  const expSpoof = Math.exp(spoofLogit - maxL);
  const expBona = Math.exp(bonafideLogit - maxL);
  const spoofScore = expSpoof / (expSpoof + expBona);

  records.push({
    id: sample.id,
    speakerId: sample.speakerId,
    label: sample.label,
    origin: sample.origin,
    spoofLogit: Number(spoofLogit.toFixed(4)),
    bonafideLogit: Number(bonafideLogit.toFixed(4)),
    spoofScore: Number(spoofScore.toFixed(4)),
    latencyMs: Number(ms.toFixed(1)),
  });
}

await session.release();

const report = {
  evaluatedAt: new Date().toISOString(),
  model: {
    id: "aasist-asvspoof2019-la",
    source: "https://huggingface.co/SpeechAntiSpoofingBenchmarks/AASIST",
    upstream: "https://github.com/clovaai/aasist",
    license: "MIT",
    sha256: modelSha256,
    preprocessing: "16 kHz mono float32 PCM, deterministic pad_fixed 64,600 samples",
    runtime: "onnxruntime-web/wasm (numThreads=1, CPU WASM)",
    initLatencyMs: initMs,
  },
  dataset: {
    genuineSource: `openslr/librispeech_asr test-clean (cc-by-4.0, speaker-disjoint n=${records.filter((r) => r.label === 0).length})`,
    syntheticSource: `Local Windows System.Speech TTS (n=${records.filter((r) => r.label === 1).length}); ASVspoof2019 LA dataset excluded due to ODC licensing restrictions`,
    sampleCount: records.length,
    genuineCount: records.filter((r) => r.label === 0).length,
    syntheticCount: records.filter((r) => r.label === 1).length,
  },
  metrics: computeClassificationMetrics(records, 0.5),
  latency: summarizeLatency(latencies),
  limitations: [
    "Small cross-domain sample (n=" +
      records.length +
      ") comparing LibriSpeech clean human speech vs local SAPI TTS.",
    "Published AASIST out-of-domain benchmarks show substantial EER degradation on compressed/neural TTS outside ASVspoof2019 LA (ASVspoof2021 DF EER 17.04%, InTheWild 43.01%).",
    "Scores reflect relative uncalibrated model logits and do not perform speaker identification or voiceprint extraction.",
  ],
  samples: records,
};

fs.writeFileSync(RESULT_PATH, JSON.stringify(report, null, 2) + "\n");
console.log(
  "Audio Evaluation Summary:",
  JSON.stringify(
    { dataset: report.dataset, metrics: report.metrics, latency: report.latency },
    null,
    2,
  ),
);
