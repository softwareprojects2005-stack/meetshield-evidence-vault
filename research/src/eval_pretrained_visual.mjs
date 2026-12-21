import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import * as ort from "onnxruntime-web/wasm";

const CACHE_DIR = path.join(os.tmpdir(), "ms-eval-visual");
const MODEL_PATH = path.resolve("public/models/community-forensics-vit-int8.onnx");
const RESULT_PATH = path.resolve("research/results/visual-eval-2026-12-19.json");
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];

function preprocessImage384(imgBuffer) {
  const tmpImg = path.join(CACHE_DIR, `tmp-${process.pid}.bin`);
  fs.writeFileSync(tmpImg, imgBuffer);
  try {
    const raw = execFileSync("ffmpeg", [
      "-v",
      "error",
      "-i",
      tmpImg,
      "-vf",
      "scale=440:440:force_original_aspect_ratio=increase:flags=bicubic,crop=384:384",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "pipe:1",
    ]);
    const floatData = new Float32Array(3 * 384 * 384);
    const hw = 384 * 384;
    for (let i = 0; i < hw; i++) {
      floatData[i] = ((raw[i * 3] ?? 0) / 255.0 - MEAN[0]) / STD[0];
      floatData[hw + i] = ((raw[i * 3 + 1] ?? 0) / 255.0 - MEAN[1]) / STD[1];
      floatData[2 * hw + i] = ((raw[i * 3 + 2] ?? 0) / 255.0 - MEAN[2]) / STD[2];
    }
    return floatData;
  } finally {
    fs.rmSync(tmpImg, { force: true });
  }
}

function computeClassificationMetrics(records, threshold = 0.5) {
  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  for (const r of records) {
    const pred = r.score >= threshold ? 1 : 0;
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

  // Exact Wilcoxon/trapezoidal ROC-AUC & step PR-AUC
  const sorted = [...records].sort((a, b) => b.score - a.score);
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

async function fetchBalancedSamples() {
  const realOffsets = [
    0, 5, 10, 15, 500, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000,
  ];
  const fakeOffsets = [
    15000, 16000, 18000, 20000, 22000, 24000, 26000, 28000, 30000, 32000, 34000, 36000, 38000,
    40000,
  ];
  const reals = [];
  const fakes = [];
  const seenNames = new Set();

  async function pullPage(offset, targetLabel, bucket, limitCount) {
    const res = await fetch(
      `https://datasets-server.huggingface.co/rows?dataset=OwensLab/CommunityForensics-Eval&config=default&split=CompEval&offset=${offset}&length=5`,
    );
    if (!res.ok) return;
    const payload = await res.json();
    for (const item of payload.rows ?? []) {
      const row = item.row;
      if (!row || row.label !== targetLabel) continue;
      const key = `${row.real_source ?? ""}|${row.model_name ?? ""}|${row.image_name}`;
      if (seenNames.has(key)) continue;
      const b64 = typeof row.image_data === "string" ? row.image_data : null;
      if (!b64) continue;
      seenNames.add(key);
      bucket.push({
        imageName: row.image_name,
        label: row.label,
        source: row.label === 0 ? row.real_source : row.model_name,
        buffer: Buffer.from(b64, "base64"),
      });
      if (bucket.length >= limitCount) break;
    }
  }

  for (const off of realOffsets) {
    if (reals.length >= 20) break;
    await pullPage(off, 0, reals, 20);
  }
  for (const off of fakeOffsets) {
    if (fakes.length >= 20) break;
    await pullPage(off, 1, fakes, 20);
  }
  return [...reals, ...fakes];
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

const samples = await fetchBalancedSamples();
const records = [];
const latencies = [];

for (const sample of samples) {
  const tensorData = preprocessImage384(sample.buffer);
  const t0 = performance.now();
  const out = await session.run({
    [session.inputNames[0]]: new ort.Tensor("float32", tensorData, [1, 3, 384, 384]),
  });
  const ms = performance.now() - t0;
  latencies.push(ms);
  const logit = Number(out[session.outputNames[0]].data[0]);
  const sigmoid = 1 / (1 + Math.exp(-logit));
  records.push({
    imageName: sample.imageName,
    label: sample.label,
    source: sample.source,
    logit: Number(logit.toFixed(4)),
    score: Number(sigmoid.toFixed(4)),
    latencyMs: Number(ms.toFixed(1)),
  });
}

await session.release();

const report = {
  evaluatedAt: new Date().toISOString(),
  model: {
    id: "community-forensics-vit-int8",
    source: "https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT",
    license: "MIT",
    sha256: modelSha256,
    preprocessing: "ffmpeg scale shortest-440 bicubic + center crop 384x384 + CLIP mean/std NCHW",
    runtime: "onnxruntime-web/wasm (numThreads=1, CPU WASM)",
    initLatencyMs: initMs,
  },
  dataset: {
    id: "OwensLab/CommunityForensics-Eval",
    split: "CompEval",
    license: "cc-by-nc-sa-4.0",
    sampleCount: records.length,
    realCount: records.filter((r) => r.label === 0).length,
    syntheticCount: records.filter((r) => r.label === 1).length,
    deduplication: "Unique (real_source/model_name, image_name) across distinct dataset offsets",
  },
  metrics: computeClassificationMetrics(records, 0.5),
  latency: summarizeLatency(latencies),
  limitations: [
    "Small stratified slice (n=" +
      records.length +
      ") from CompEval for baseline verification; not a substitute for full-split benchmark certification.",
    "Operating threshold 0.50 on sigmoid output is an uncalibrated default; domain shift on compressed webcam/conferencing streams requires calibrated thresholds.",
  ],
  samples: records,
};

fs.writeFileSync(RESULT_PATH, JSON.stringify(report, null, 2) + "\n");
console.log(
  "Visual Evaluation Summary:",
  JSON.stringify(
    { dataset: report.dataset, metrics: report.metrics, latency: report.latency },
    null,
    2,
  ),
);
