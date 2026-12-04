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
import { CalendarClock, CheckCircle2, HardDrive, Lock, ShieldCheck, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatTimestamp, type SupportedLanguage } from "@/lib/preferences";
import { hasPermission, type UserRole } from "@/lib/rbac";
import { RETENTION_POLICIES, type RetentionPolicy } from "@/lib/security";
import { retentionPolicyLabel, type CaseRetentionState } from "@/lib/vault-storage";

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
    if (!canRetainMedia) {
      toast.error("Your role cannot retain media in cloud storage.");
      return;
    }
    setUploadingMedia(true);
    try {
      await onRetainFile(file);
      toast.success("Media passed virus-scan check and was retained in private owner-scoped storage.");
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
              <h2 className="text-base font-semibold">Retention & Auto-Expiry Policy</h2>
            </div>
            <Badge variant="outline" className="font-mono text-[10px] uppercase">
              {retention.policy === "LEGAL_HOLD" ? "Hold Active" : "Auto-Enforced"}
            </Badge>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            Control how long retained artifacts remain in private storage. Selecting Zero-Retention keeps analysis strictly on-device and purges any prior vault upload.
          </p>

          <div className="space-y-2">
            <Label htmlFor="retention-policy-select">Active retention schedule</Label>
            <Select
              value={policy}
              disabled={!canManageRetention}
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
              <span className="text-muted-foreground">Current expiry deadline</span>
              <span className="font-mono font-medium">
                {retention.expiresAt
                  ? formatTimestamp(retention.expiresAt, { language, timezone })
                  : retention.policy === "LEGAL_HOLD"
                    ? "Suspended (Legal Hold)"
                    : "None (Zero-Retention)"}
              </span>
            </div>
            {retention.autoPurgedAt && (
              <p className="mt-2 font-mono text-[10px] uppercase text-chart-2">
                Previous media auto-purged on {formatTimestamp(retention.autoPurgedAt, { language, timezone })}
              </p>
            )}
          </div>

          <Button
            type="button"
            disabled={!canManageRetention || savingPolicy}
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
              <h2 className="text-base font-semibold">Private Evidence Blob Custody</h2>
            </div>
            <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-chart-1">
              <Lock className="size-3" aria-hidden="true" /> Owner-scoped RLS
            </span>
          </div>

          {retention.retainedMediaPath ? (
            <div className="space-y-4 rounded-lg border border-chart-1/30 bg-chart-1/5 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{retention.retainedMediaName}</p>
                  <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                    {(retention.retainedMediaBytes / 1024).toFixed(1)} KB · Scan: {retention.scanStatus}
                  </p>
                  {retention.retainedMediaSha256 && (
                    <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
                      SHA-256: {retention.retainedMediaSha256}
                    </p>
                  )}
                </div>
                <CheckCircle2 className="size-5 shrink-0 text-chart-1" aria-hidden="true" />
              </div>

              <div className="flex flex-wrap gap-2">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant="destructive" size="sm" disabled={!canDeleteMedia || purging}>
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      {purging ? "Purging..." : "Manual purge media"}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Purge retained evidence media?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This permanently deletes &ldquo;{retention.retainedMediaName}&rdquo; from private cloud storage. Case records, forensic JSON summary, and audit logs remain intact.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => void handlePurge()}>Purge media</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-lg border border-dashed border-border bg-muted/20 p-5">
              <p className="text-sm font-medium">No raw media stored in cloud</p>
              <p className="text-xs leading-5 text-muted-foreground">
                MeetShield keeps raw video strictly on-device by default. Only retain a copy in your private case folder when required by compliance or escalation.
              </p>

              <div className="flex flex-wrap gap-2 pt-1">
                {lastAnalyzedFile && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canRetainMedia || uploadingMedia}
                    onClick={() => void handleUploadToVault(lastAnalyzedFile)}
                  >
                    <UploadCloud className="size-4" aria-hidden="true" />
                    {uploadingMedia ? "Scanning & retaining..." : `Retain "${lastAnalyzedFile.name}"`}
                  </Button>
                )}
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent">
                  <UploadCloud className="size-3.5" aria-hidden="true" />
                  <span>{uploadingMedia ? "Uploading..." : "Select & retain media"}</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,audio/wav,audio/mpeg,audio/webm"
                    className="sr-only"
                    disabled={!canRetainMedia || uploadingMedia}
                    onChange={(event) => void handleFileSelect(event)}
                  />
                </label>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2.5 border-t border-border pt-3 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              All retained uploads undergo MIME allowlist, size limit, magic-byte virus signature check, and SHA-256 verification before storage.
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
