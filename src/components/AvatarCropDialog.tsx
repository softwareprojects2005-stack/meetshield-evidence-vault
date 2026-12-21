import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Check, LoaderCircle, RotateCcw, Upload, ZoomIn } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { inspectFileBeforeUse } from "@/lib/security";
import { formatNumber, type SupportedLanguage } from "@/lib/preferences";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

const CROP_VIEWPORT = 240;
const OUTPUT_SIZE = 192;

export function AvatarCropDialog({
  open,
  onOpenChange,
  onSaveCropped,
  triggerRef,
  language = "en",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaveCropped: (dataUrl: string) => Promise<void>;
  triggerRef?: { current: HTMLButtonElement | null };
  language?: SupportedLanguage;
}) {
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [scanSummary, setScanSummary] = useState("");
  const dragStartRef = useRef({ x: 0, y: 0, startX: 0, startY: 0 });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setImageEl(null);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setScanSummary("");
    }
  }, [open]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, CROP_VIEWPORT, CROP_VIEWPORT);
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, CROP_VIEWPORT, CROP_VIEWPORT);

    if (imageEl) {
      const baseScale = Math.max(
        CROP_VIEWPORT / imageEl.naturalWidth,
        CROP_VIEWPORT / imageEl.naturalHeight,
      );
      const scale = baseScale * zoom;
      const drawW = imageEl.naturalWidth * scale;
      const drawH = imageEl.naturalHeight * scale;
      const drawX = (CROP_VIEWPORT - drawW) / 2 + offset.x;
      const drawY = (CROP_VIEWPORT - drawH) / 2 + offset.y;

      ctx.drawImage(imageEl, drawX, drawY, drawW, drawH);
    }

    // Draw subtle circular framing guide
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, CROP_VIEWPORT, CROP_VIEWPORT);
    ctx.arc(CROP_VIEWPORT / 2, CROP_VIEWPORT / 2, CROP_VIEWPORT / 2 - 8, 0, Math.PI * 2, true);
    ctx.fillStyle = "rgba(2, 6, 23, 0.55)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(CROP_VIEWPORT / 2, CROP_VIEWPORT / 2, CROP_VIEWPORT / 2 - 8, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(45, 212, 191, 0.85)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }, [imageEl, zoom, offset]);

  async function handleFileSelect(file: File | undefined) {
    if (!file) return;
    const inspection = await inspectFileBeforeUse(file, "avatar");
    if (inspection.status !== "CLEAN") {
      toast.error(inspection.rejectionReason || text("Image rejected by security inspection."));
      return;
    }
    if (!inspection.sha256) {
      toast.error(text("Image integrity could not be verified."));
      return;
    }

    setScanSummary(
      text("Structural check: {status} · {format} · SHA-256 {hash}…", {
        status: inspection.status,
        format: inspection.detectedFormat,
        hash: inspection.sha256.slice(0, 10),
      }),
    );
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setImageEl(img);
        setZoom(1);
        setOffset({ x: 0, y: 0 });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (!imageEl) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    dragStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      startX: offset.x,
      startY: offset.y,
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!dragging) return;
    const dx = event.clientX - dragStartRef.current.x;
    const dy = event.clientY - dragStartRef.current.y;
    setOffset({
      x: Math.max(-160, Math.min(160, dragStartRef.current.startX + dx)),
      y: Math.max(-160, Math.min(160, dragStartRef.current.startY + dy)),
    });
  }

  function handlePointerUp(event: PointerEvent<HTMLCanvasElement>) {
    if (!dragging) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    setDragging(false);
  }

  function handlePositionKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!imageEl) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        fileInputRef.current?.click();
      }
      return;
    }
    const step = event.shiftKey ? 16 : 8;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    if (event.key === "ArrowRight") dx = step;
    if (event.key === "ArrowUp") dy = -step;
    if (event.key === "ArrowDown") dy = step;
    if (!dx && !dy) return;
    event.preventDefault();
    setOffset((current) => ({
      x: Math.max(-160, Math.min(160, current.x + dx)),
      y: Math.max(-160, Math.min(160, current.y + dy)),
    }));
  }

  async function handleApplyCrop() {
    if (!imageEl) return;
    setSaving(true);
    try {
      const outCanvas = document.createElement("canvas");
      outCanvas.width = OUTPUT_SIZE;
      outCanvas.height = OUTPUT_SIZE;
      const outCtx = outCanvas.getContext("2d");
      if (!outCtx) throw new Error(text("Canvas unavailable"));

      const baseScale = Math.max(
        CROP_VIEWPORT / imageEl.naturalWidth,
        CROP_VIEWPORT / imageEl.naturalHeight,
      );
      const scale = baseScale * zoom;
      const ratio = OUTPUT_SIZE / CROP_VIEWPORT;
      const drawW = imageEl.naturalWidth * scale * ratio;
      const drawH = imageEl.naturalHeight * scale * ratio;
      const drawX = (OUTPUT_SIZE - drawW) / 2 + offset.x * ratio;
      const drawY = (OUTPUT_SIZE - drawH) / 2 + offset.y * ratio;

      outCtx.drawImage(imageEl, drawX, drawY, drawW, drawH);
      const webpData = outCanvas.toDataURL("image/webp", 0.85);
      const finalData = webpData.startsWith("data:image/webp")
        ? webpData
        : outCanvas.toDataURL("image/jpeg", 0.85);

      await onSaveCropped(finalData);
      onOpenChange(false);
    } catch {
      toast.error(text("Could not save cropped profile photo."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-[440px]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          canvasRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (triggerRef?.current?.isConnected) {
            event.preventDefault();
            triggerRef.current.focus();
          }
        }}
      >
        <DialogHeader>
          <p className="font-mono text-[10px] uppercase text-primary">{text("Profile photo")}</p>
          <DialogTitle>{text("Upload & crop avatar")}</DialogTitle>
          <DialogDescription>
            {text(
              "Choose a PNG, JPEG, or WebP photo, drag to center, and adjust zoom before saving.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-col items-center">
            <div className="relative overflow-hidden rounded-xl border border-border bg-muted/40">
              <canvas
                ref={canvasRef}
                width={CROP_VIEWPORT}
                height={CROP_VIEWPORT}
                tabIndex={0}
                role="group"
                aria-label={text("Avatar crop position")}
                aria-describedby="avatar-crop-instructions avatar-crop-position"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onKeyDown={handlePositionKeyDown}
                className={
                  imageEl ? "cursor-grab touch-none active:cursor-grabbing" : "cursor-pointer"
                }
                onClick={() => {
                  if (!imageEl) fileInputRef.current?.click();
                }}
              />
              <p id="avatar-crop-instructions" className="sr-only">
                {text(
                  "When a photo is selected, use the arrow keys to position it. Hold Shift for larger movement.",
                )}
              </p>
              {imageEl && (
                <p id="avatar-crop-position" className="sr-only" aria-live="polite">
                  {text("Horizontal position {x}, vertical position {y}.", {
                    x: formatNumber(offset.x, language),
                    y: formatNumber(offset.y, language),
                  })}
                </p>
              )}
              {!imageEl && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Upload className="size-6 text-primary" aria-hidden="true" />
                  <span>{text("Select image file")}</span>
                </button>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label={text("Choose avatar image")}
              onChange={(event) => void handleFileSelect(event.target.files?.[0])}
            />

            {scanSummary && (
              <p className="mt-2 font-mono text-[10px] uppercase text-chart-1">{scanSummary}</p>
            )}
          </div>

          {imageEl && (
            <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <ZoomIn className="size-3.5" aria-hidden="true" />{" "}
                  {text("Zoom ({zoom}x)", {
                    zoom: formatNumber(zoom, language, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    }),
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setOffset({ x: 0, y: 0 });
                  }}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  <RotateCcw className="size-3" aria-hidden="true" /> {text("Reset")}
                </button>
              </div>
              <Slider
                value={[zoom]}
                min={1}
                max={3}
                step={0.05}
                aria-label={text("Avatar crop zoom")}
                onValueChange={([value]) => setZoom(value ?? 1)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="size-3.5" aria-hidden="true" /> {text("Choose different photo")}
              </Button>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {text("Cancel")}
          </Button>
          <Button
            type="button"
            disabled={!imageEl || saving}
            onClick={() => void handleApplyCrop()}
          >
            {saving ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <Check aria-hidden="true" />
            )}
            {text("Save avatar")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
