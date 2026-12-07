import { useState } from "react";
import { Download, FileText, LoaderCircle, ShieldCheck } from "lucide-react";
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
import type { CaseRecord } from "@/lib/meetshield-data";
import { generateForensicPdfBlob } from "@/lib/pdf-report";
import { formatTimestamp, type SupportedLanguage } from "@/lib/preferences";
import { getRoleMeta, type UserRole } from "@/lib/rbac";
import { retentionPolicyLabel, type CaseVaultBundle } from "@/lib/vault-storage";

export function PdfReportDialog({
  open,
  onOpenChange,
  caseRecord,
  caseReference,
  vault,
  investigator,
  onBeforeExport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseRecord: CaseRecord;
  caseReference: string;
  vault: CaseVaultBundle;
  investigator: {
    name: string;
    email: string;
    role: UserRole;
    badgeId: string;
    organization?: string;
    language: SupportedLanguage;
    timezone: string;
  };
  onBeforeExport: () => Promise<void>;
}) {
  const [generating, setGenerating] = useState(false);

  async function handleDownloadPdf() {
    setGenerating(true);
    try {
      await onBeforeExport();
      const { blob, fileName } = await generateForensicPdfBlob({
        caseRecord,
        caseReference,
        vault,
        investigator,
      });

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      toast.success(`Downloaded ${fileName}`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not generate PDF report.");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <p className="font-mono text-[10px] uppercase text-primary">Case summary export</p>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="size-5 text-primary" aria-hidden="true" />
            Case Summary PDF Preview
          </DialogTitle>
          <DialogDescription>
            Generates a client-side PDF with exploratory measurements and an unverified snapshot of legacy Storage records.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 rounded-lg border border-border bg-muted/25 p-4 text-xs">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <span className="font-semibold text-foreground">{caseRecord.title}</span>
            <span className="font-mono text-primary">{caseReference}</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="font-mono text-[10px] uppercase text-muted-foreground">Investigator</p>
              <p className="mt-0.5 font-medium">
                {investigator.name} ({getRoleMeta(investigator.role).label})
              </p>
            </div>
            <div>
              <p className="font-mono text-[10px] uppercase text-muted-foreground">Signal sample</p>
              <p className="mt-0.5 font-medium">
                {vault.forensicReport
                  ? "Exploratory Storage snapshot (unverified)"
                  : vault.legacyForensicReport
                    ? "Legacy report requires re-analysis"
                    : "Not run yet"}
              </p>
            </div>
            <div>
              <p className="font-mono text-[10px] uppercase text-muted-foreground">Retention policy</p>
              <p className="mt-0.5 font-medium">{retentionPolicyLabel(vault.retention.policy)}</p>
            </div>
            <div>
              <p className="font-mono text-[10px] uppercase text-muted-foreground">Review decisions</p>
              <p className="mt-0.5 font-medium">{vault.decisions.length} in unverified snapshot</p>
            </div>
          </div>
          <p className="border-t border-border pt-2 font-mono text-[10px] text-muted-foreground">
            Timestamps formatted in {investigator.timezone} ·{" "}
            {formatTimestamp(new Date().toISOString(), {
              language: investigator.language,
              timezone: investigator.timezone,
            })}
          </p>
        </div>

        <div className="flex items-start gap-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-chart-1" aria-hidden="true" />
          <span>
            Exporting is not recorded in the server audit table. Legacy review and retention JSON is owner-editable and is not an authoritative record.
          </span>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={generating} onClick={() => void handleDownloadPdf()}>
            {generating ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
            Download Case Summary PDF
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
