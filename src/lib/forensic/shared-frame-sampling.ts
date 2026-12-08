export function abortError(): Error {
  const error = new Error("Media analysis was cancelled.");
  error.name = "AbortError";
  return error;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function waitForMediaEvent(
  media: HTMLMediaElement,
  eventName: "loadedmetadata" | "seeked",
  timeoutMs: number,
  timeoutMessage: string,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let timer = 0;
    const cleanup = () => {
      window.clearTimeout(timer);
      media.removeEventListener(eventName, handleSuccess);
      media.removeEventListener("error", handleError);
      signal?.removeEventListener("abort", handleAbort);
    };
    const handleSuccess = () => {
      cleanup();
      resolve();
    };
    const handleError = () => {
      cleanup();
      reject(new Error("Browser media decoder reported an error."));
    };
    const handleAbort = () => {
      cleanup();
      reject(abortError());
    };

    media.addEventListener(eventName, handleSuccess, { once: true });
    media.addEventListener("error", handleError, { once: true });
    signal?.addEventListener("abort", handleAbort, { once: true });
    timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(timeoutMessage));
    }, timeoutMs);
    if (signal?.aborted) handleAbort();
  });
}

export async function seekVideoFrame(
  video: HTMLVideoElement,
  requestedTimestampSec: number,
  signal?: AbortSignal,
): Promise<number> {
  throwIfAborted(signal);
  const seeked = waitForMediaEvent(
    video,
    "seeked",
    5000,
    "Timed out while sampling a video frame.",
    signal,
  );
  video.currentTime = Math.max(0, requestedTimestampSec);
  await seeked;
  throwIfAborted(signal);
  return Number.isFinite(video.currentTime) ? video.currentTime : requestedTimestampSec;
}

export function calculateFaceFrameDimensions(
  sourceWidth: number,
  sourceHeight: number,
  maxWidth = 640,
  maxHeight = 360,
): { width: number; height: number } {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    return { width: maxWidth, height: maxHeight };
  }
  const scale = Math.min(1, maxWidth / sourceWidth, maxHeight / sourceHeight);
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}

export function awaitWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const handleAbort = () => reject(abortError());
    signal.addEventListener("abort", handleAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", handleAbort));
  });
}
