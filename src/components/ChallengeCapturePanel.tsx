import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Download, Square, Video } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { SupportedLanguage } from "@/lib/preferences";
import {
  buildChallengeCaptureMetadata,
  createChallengePrompt,
  isChallengePromptActive,
  sha256Blob,
  type ChallengeCaptureMetadata,
  type ChallengePrompt,
} from "@/lib/challenge-capture";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

export function ChallengeCapturePanel({ language = "en" }: { language?: SupportedLanguage }) {
  const [prompt, setPrompt] = useState<ChallengePrompt | null>(null);
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [consented, setConsented] = useState(false);
  const [remainingSec, setRemainingSec] = useState(0);
  const [error, setError] = useState("");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [metadata, setMetadata] = useState<ChallengeCaptureMetadata | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(false);
  const captureRequestRef = useRef(0);
  const captureStartedAtRef = useRef<number | null>(null);
  const recordingFailedRef = useRef(false);
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      captureRequestRef.current += 1;
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (recorderRef.current?.state === "recording") {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  function releaseStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function createChallenge() {
    setError("");
    setBlob(null);
    setMetadata(null);
    setConsented(false);
    try {
      setPrompt(createChallengePrompt(new Date(), 300, language));
    } catch {
      setPrompt(null);
      setError(text("Secure random challenge generation is unavailable in this browser."));
    }
  }

  async function startChallenge() {
    const activePrompt = prompt;
    if (!activePrompt || !isChallengePromptActive(activePrompt)) {
      setError(text("This challenge expired before capture. Create a new challenge."));
      return;
    }
    if (!consented) {
      setError(text("Confirm consent before starting capture."));
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(text("Camera and microphone capture is not supported by this browser."));
      return;
    }

    setError("");
    setStarting(true);
    const requestId = captureRequestRef.current + 1;
    captureRequestRef.current = requestId;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      if (!mountedRef.current || requestId !== captureRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      if (!isChallengePromptActive(activePrompt)) {
        stream.getTracks().forEach((track) => track.stop());
        setPrompt({ ...activePrompt, completed: true });
        setError(text("This challenge expired before capture. Create a new challenge."));
        return;
      }

      streamRef.current = stream;
      const preferred = ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
      const mimeType = preferred.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recordingFailedRef.current = false;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        if (
          !mountedRef.current ||
          requestId !== captureRequestRef.current ||
          recordingFailedRef.current
        ) {
          return;
        }
        const startedAt = captureStartedAtRef.current;
        captureStartedAtRef.current = null;
        const recordedDurationSec =
          startedAt === null ? 0 : Math.max(0, (performance.now() - startedAt) / 1000);
        void finalizeRecording(activePrompt, recordedDurationSec);
      };
      recorder.onerror = () => {
        recordingFailedRef.current = true;
        releaseStream();
        if (timerRef.current !== null) window.clearInterval(timerRef.current);
        timerRef.current = null;
        if (mountedRef.current) {
          setRecording(false);
          setError(text("The local recording failed. No challenge action was verified."));
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      captureStartedAtRef.current = performance.now();
      setRecording(true);
      setRemainingSec(activePrompt.durationSec);

      timerRef.current = window.setInterval(() => {
        setRemainingSec((current) => {
          if (current <= 1) {
            if (timerRef.current !== null) window.clearInterval(timerRef.current);
            stopChallenge();
            return 0;
          }
          return current - 1;
        });
      }, 1000);
    } catch (captureError) {
      releaseStream();
      if (mountedRef.current) {
        setError(
          captureError instanceof Error
            ? captureError.message
            : text("Camera or microphone permission could not be granted."),
        );
      }
    } finally {
      if (mountedRef.current) setStarting(false);
    }
  }

  function stopChallenge() {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    setRecording(false);
    setRemainingSec(0);
  }

  async function finalizeRecording(completedPrompt: ChallengePrompt, recordedDurationSec: number) {
    releaseStream();
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    const result = new Blob(chunksRef.current, {
      type: recorderRef.current?.mimeType || "video/webm",
    });
    if (result.size === 0) {
      if (mountedRef.current) setError(text("No media was captured. Please try again."));
      return;
    }
    try {
      const sha256 = await sha256Blob(result);
      const completed = { ...completedPrompt, completed: true };
      const captureMetadata = buildChallengeCaptureMetadata(
        completed,
        result,
        sha256,
        recordedDurationSec,
      );
      if (mountedRef.current) {
        setPrompt(completed);
        setBlob(result);
        setMetadata(captureMetadata);
        toast.success(text("Local challenge captured. No media was uploaded."));
      }
    } catch (hashError) {
      if (mountedRef.current) {
        setError(
          hashError instanceof Error
            ? hashError.message
            : text("The capture could not be finalized."),
        );
      }
    }
  }

  function downloadBlob() {
    if (!blob || !metadata) return;
    const mediaUrl = URL.createObjectURL(blob);
    const mediaLink = document.createElement("a");
    mediaLink.href = mediaUrl;
    mediaLink.download = `${metadata.challengeId}.${blob.type.includes("mp4") ? "mp4" : "webm"}`;
    document.body.appendChild(mediaLink);
    mediaLink.click();
    mediaLink.remove();
    URL.revokeObjectURL(mediaUrl);

    const metadataUrl = URL.createObjectURL(
      new Blob([JSON.stringify(metadata, null, 2)], { type: "application/json" }),
    );
    const metadataLink = document.createElement("a");
    metadataLink.href = metadataUrl;
    metadataLink.download = `${metadata.challengeId}-metadata.json`;
    document.body.appendChild(metadataLink);
    metadataLink.click();
    metadataLink.remove();
    URL.revokeObjectURL(metadataUrl);
  }

  const active = prompt ? isChallengePromptActive(prompt) : false;

  return (
    <div className="space-y-5 rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Video className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-base font-semibold">{text("Local challenge-response capture")}</h2>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
            {text(
              "Create a random prompt and explicitly consent before local media capture. Requested action and timing are not verified; media is not uploaded and no identity or authenticity inference is made.",
            )}
          </p>
        </div>
        <Badge variant="outline" className="font-mono text-[10px] uppercase">
          {text("Session memory only")}
        </Badge>
      </div>

      {prompt && (
        <div className="rounded-lg border border-primary/25 bg-primary/5 p-4">
          <p className="font-mono text-[10px] uppercase text-muted-foreground">{prompt.id}</p>
          <p className="mt-2 text-sm font-medium">{prompt.instruction}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            {text("Nonce: {nonce}", { nonce: prompt.nonce })}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            {text(
              "Capture records media only; it does not verify whether the requested action or timing occurred.",
            )}
          </p>
          {recording && (
            <p className="mt-3 font-mono text-sm text-primary" role="status" aria-live="polite">
              {text("{seconds} seconds remaining", { seconds: remainingSec })}
            </p>
          )}
        </div>
      )}

      {prompt && !recording && (
        <div className="flex items-start gap-3">
          <Checkbox
            id="challenge-capture-consent"
            checked={consented}
            onCheckedChange={(checked) => setConsented(checked === true)}
            disabled={starting}
          />
          <Label
            htmlFor="challenge-capture-consent"
            className="cursor-pointer text-sm leading-5 text-muted-foreground"
          >
            {text("I consent to capture audio and video in this browser session.")}
          </Label>
        </div>
      )}

      {starting && (
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {text("Requesting camera and microphone access...")}
        </p>
      )}

      {metadata && (
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {text(
            "Browser capture ran for {recorded} of the requested {requested} seconds; media duration and requested action are not independently verified.",
            {
              recorded: metadata.recordedDurationSec.toFixed(2),
              requested: metadata.requestedDurationSec,
            },
          )}{" "}
          {text("Requested action verification: not performed.")}
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {!prompt && !recording && (
          <Button type="button" onClick={createChallenge}>
            <Video className="size-4" aria-hidden="true" />
            {text("Create challenge")}
          </Button>
        )}
        {prompt && !recording && (
          <>
            <Button
              type="button"
              onClick={() => void startChallenge()}
              disabled={!consented || starting || !active}
            >
              <Video className="size-4" aria-hidden="true" />
              {starting
                ? text("Requesting camera and microphone access...")
                : text("Start local capture")}
            </Button>
            <Button type="button" variant="outline" onClick={createChallenge} disabled={starting}>
              {text("Create new challenge")}
            </Button>
          </>
        )}
        {recording && (
          <Button type="button" variant="outline" onClick={stopChallenge}>
            <Square className="size-4" aria-hidden="true" />
            {text("Stop capture")}
          </Button>
        )}
        {blob && metadata && (
          <Button type="button" variant="outline" onClick={downloadBlob}>
            <Download className="size-4" aria-hidden="true" />
            {text("Download media & metadata")}
          </Button>
        )}
      </div>
    </div>
  );
}
