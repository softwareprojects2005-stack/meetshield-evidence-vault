import { useState, type ChangeEvent } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AlertTriangle, CalendarClock, HardDrive, Lock, ShieldCheck, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatTimestamp, type SupportedLanguage } from "@/lib/preferences";
import { hasPermission, type UserRole } from "@/lib/rbac";
import { RETENTION_POLICIES, type RetentionPolicy } from "@/lib/security";
import {
  RELATIONAL_WORKFLOW_WRITES_AVAILABLE,
  WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE,
} from "@/lib/workflow-persistence";
import {
  retentionPolicyLabel,
  type CaseRetentionState,
} from "@/lib/vault-storage";

export function RetentionControlsPanel({
  retention,
  role,
  language,
  timezone,
  lastAnalyzedFile,
  onUpdatePolicy,
  onRetainFile,
  onPurgeMedia,
}: {
  retention: CaseRetentionState;
  role: UserRole;
  language: SupportedLanguage;
  timezone: string;
  lastAnalyzedFile: File | null;
  onUpdatePolicy: (policy: RetentionPolicy, legalHoldReason?: string) => Promise<void>;
  onRetainFile: (file: File) => Promise<void>;
  onPurgeMedia: () => Promise<void>;
}) {
  const [policy, setPolicy] = useState<RetentionPolicy>(retention.policy);
  const [legalHoldReason, setLegalHoldReason] = useState(retention.legalHoldReason);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [purging, setPurging] = useState(false);

  const canManageRetention = hasPermission(role, "retention:manage");
  const canRetainMedia = hasPermission(role, "media:retain");
  const canDeleteMedia = hasPermission(role, "media:delete");

  async function handleSavePolicy() {
    if (!RELATIONAL_WORKFLOW_WRITES_AVAILABLE) {
      toast.error(WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE);
      return;
    }
    if (!canManageRetention) {
      toast.error("Your role cannot modify retention policies.");
      return;
    }
    if (policy === "LEGAL_HOLD" && legalHoldReason.trim().length < 4) {
      toast.error("Enter a brief Legal Hold justification before applying.");
      return;
    }
    setSavingPolicy(true);
    try {
      await onUpdatePolicy(policy, legalHoldReason);
      toast.success(`Retention policy updated to ${retentionPolicyLabel(policy)}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update retention policy.");
    } finally {
      setSavingPolicy(false);
    }
  }

  async function handleUploadToVault(file: File) {
    if (!RELATIONAL_WORKFLOW_WRITES_AVAILABLE) {
      toast.error(WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE);
      return;
    }
    if (!canRetainMedia) {
      toast.error("Your role cannot retain media in cloud storage.");
      return;
    }
    setUploadingMedia(true);
    try {
      await onRetainFile(file);
      toast.success("Media passed file signature checks and was retained in the configured private storage.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not retain media file.");
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) await handleUploadToVault(file);
  }

  async function handlePurge() {
    if (!RELATIONAL_WORKFLOW_WRITES_AVAILABLE) {
      toast.error(WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE);
      return;
    }
    if (!canDeleteMedia) {
      toast.error("Only Admin or Lead Investigator roles can purge retained evidence.");
      return;
    }
    setPurging(true);
    try {
      await onPurgeMedia();
      toast.success("Retained media permanently purged from private vault.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not purge retained media.");
    } finally {
      setPurging(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Policy configuration */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-base font-semibold">Retention Metadata Snapshot</h2>
            </div>
            <Badge variant="outline" className="font-mono text-[10px] uppercase">
              {retention.policy === "LEGAL_HOLD" ? "Hold Snapshot" : "Storage Snapshot"}
            </Badge>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            Retention values below are read from owner-editable Storage JSON. Expiry deadlines are not enforced by a scheduled server process.
          </p>

          {!RELATIONAL_WORKFLOW_WRITES_AVAILABLE && (
            <p
              className="rounded-md border border-chart-2/35 bg-chart-2/10 p-3 text-xs leading-5 text-foreground"
              role="status"
            >
              {WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE}
            </p>
          )}

          <div className="space-y-2">
            <Label htmlFor="retention-policy-select">Stored policy value</Label>
            <Select
              value={policy}
              disabled={!canManageRetention || !RELATIONAL_WORKFLOW_WRITES_AVAILABLE}
              onValueChange={(val) => setPolicy(val as RetentionPolicy)}
            >
              <SelectTrigger id="retention-policy-select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RETENTION_POLICIES.map((p) => (
                  <SelectItem key={p} value={p}>
                    {retentionPolicyLabel(p)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {policy === "LEGAL_HOLD" && (
            <div className="space-y-2">
              <Label htmlFor="legal-hold-reason">Legal Hold justification</Label>
              <Input
                id="legal-hold-reason"
                value={legalHoldReason}
                maxLength={500}
                placeholder="e.g. Counsel preservation order #2026-114"
                onChange={(event) => setLegalHoldReason(event.target.value)}
              />
            </div>
          )}

          <div className="rounded-lg border border-border bg-muted/25 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Stored expiry deadline</span>
              <span className="font-mono font-medium">
                {retention.expiresAt
                  ? formatTimestamp(retention.expiresAt, { language, timezone })
                  : retention.policy === "LEGAL_HOLD"
                    ? "Deadline suppressed (not enforced)"
                    : "None (Zero-Retention)"}
              </span>
            </div>
            {retention.autoPurgedAt && (
              <p className="mt-2 font-mono text-[10px] uppercase text-chart-2">
                Legacy Storage record says media was purged on {formatTimestamp(retention.autoPurgedAt, { language, timezone })}; this is unverified.
              </p>
            )}
          </div>

          <Button
            type="button"
            disabled={!canManageRetention || !RELATIONAL_WORKFLOW_WRITES_AVAILABLE || savingPolicy}
            onClick={() => void handleSavePolicy()}
          >
            {savingPolicy ? "Saving policy..." : "Apply retention policy"}
          </Button>
        </section>

        {/* Private Vault Media Artifact */}
        <section className="space-y-4 rounded-xl border border-border bg-card p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-base font-semibold">Legacy Retained Media Reference</h2>
            </div>
            <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-chart-1">
              <Lock className="size-3" aria-hidden="true" /> Cloud policy unverified
            </span>
          </div>

          {retention.retainedMediaPath ? (
            <div className="space-y-4 rounded-lg border border-chart-1/30 bg-chart-1/5 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{retention.retainedMediaName}</p>
                  <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                    {(retention.retainedMediaBytes / 1024).toFixed(1)} KB · Legacy scan label: {retention.scanStatus} (unverified)
                  </p>
                  {retention.retainedMediaSha256 && (
                    <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
                      Stored SHA-256 (unverified): {retention.retainedMediaSha256}
                    </p>
                  )}
                </div>
                <AlertTriangle className="size-5 shrink-0 text-chart-2" aria-hidden="true" />
              </div>

              <div className="flex flex-wrap gap-2">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={!canDeleteMedia || !RELATIONAL_WORKFLOW_WRITES_AVAILABLE || purging}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      {purging ? "Purging..." : "Manual purge media"}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Purge retained evidence media?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Purge is unavailable until a trusted deletion workflow and relational retry state are configured.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        disabled={!RELATIONAL_WORKFLOW_WRITES_AVAILABLE}
                        onClick={() => void handlePurge()}
                      >
                        Purge media
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-lg border border-dashed border-border bg-muted/20 p-5">
              <p className="text-sm font-medium">No retained media reference in this snapshot</p>
              <p className="text-xs leading-5 text-muted-foreground">
                Media analysis stays in the browser. Evidence retention is currently disabled because Cloud-managed role and deletion policies are not available.
              </p>

              <div className="flex flex-wrap gap-2 pt-1">
                {lastAnalyzedFile && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canRetainMedia || !RELATIONAL_WORKFLOW_WRITES_AVAILABLE || uploadingMedia}
                    onClick={() => void handleUploadToVault(lastAnalyzedFile)}
                  >
                    <UploadCloud className="size-4" aria-hidden="true" />
                    {uploadingMedia ? "Scanning & retaining..." : `Retain "${lastAnalyzedFile.name}"`}
                  </Button>
                )}
                <label
                  className={`inline-flex items-center gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium ${
                    canRetainMedia && RELATIONAL_WORKFLOW_WRITES_AVAILABLE
                      ? "cursor-pointer hover:bg-accent"
                      : "cursor-not-allowed opacity-50"
                  }`}
                >
                  <UploadCloud className="size-3.5" aria-hidden="true" />
                  <span>{uploadingMedia ? "Uploading..." : "Select & retain media"}</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,audio/wav,audio/mpeg,audio/webm"
                    className="sr-only"
                    disabled={!canRetainMedia || !RELATIONAL_WORKFLOW_WRITES_AVAILABLE || uploadingMedia}
                    onChange={(event) => void handleFileSelect(event)}
                  />
                </label>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2.5 border-t border-border pt-3 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Local file checks validate structure and SHA-256 only; they are not malware scanning. Cloud retention is disabled.
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
