import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  Gavel,
  History,
  LoaderCircle,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatTimestamp, type SupportedLanguage } from "@/lib/preferences";
import { hasPermission, parseUserRole, type UserRole } from "@/lib/rbac";
import { getLocalizedRoleMeta, workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";
import {
  RELATIONAL_WORKFLOW_WRITES_AVAILABLE,
  WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE,
} from "@/lib/workflow-persistence";
import { type ReviewDecisionRecord, type ReviewDecisionType } from "@/lib/vault-storage";

const DECISION_META: Record<
  ReviewDecisionType,
  { label: string; description: string; badgeClass: string; icon: typeof CheckCircle2 }
> = {
  APPROVE: {
    label: "Approve case",
    description:
      "Closes the case with an approved reviewer disposition. This does not establish media authenticity.",
    badgeClass: "border-chart-1/35 bg-chart-1/10 text-chart-1",
    icon: CheckCircle2,
  },
  REJECT: {
    label: "Reject case",
    description:
      "Closes the case with a rejected reviewer disposition. This does not establish that media is synthetic or manipulated.",
    badgeClass: "border-destructive/35 bg-destructive/10 text-destructive",
    icon: XCircle,
  },
  FLAG: {
    label: "Flag for Secondary Inspection",
    description: "Keeps case in Pending Review with flagged anomaly rationale.",
    badgeClass: "border-chart-2/35 bg-chart-2/10 text-chart-2",
    icon: Flag,
  },
  ESCALATE: {
    label: "Escalate to Legal / Compliance",
    description: "Escalates high-risk evidence for formal compliance or legal review.",
    badgeClass: "border-chart-3/35 bg-chart-3/10 text-chart-3",
    icon: ShieldAlert,
  },
};

const REASON_CODES = [
  "REVIEWER_ASSESSMENT",
  "MEDIA_QUALITY_CONCERN",
  "CONTEXT_MISMATCH",
  "IDENTITY_CONCERN",
  "COMPLIANCE_ESCALATION",
] as const;

export function ReviewDecisionPanel({
  decisions,
  role,
  language,
  timezone,
  onSubmitDecision,
}: {
  decisions: ReviewDecisionRecord[];
  role: UserRole;
  language: SupportedLanguage;
  timezone: string;
  onSubmitDecision: (input: {
    decision: ReviewDecisionType;
    comment: string;
    reasonCode: string;
  }) => Promise<void>;
}) {
  const canDecide = hasPermission(role, "review:decide");
  const canFlag = hasPermission(role, "review:flag");
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);

  const [decision, setDecision] = useState<ReviewDecisionType>(canDecide ? "APPROVE" : "FLAG");
  const [reasonCode, setReasonCode] = useState<string>(REASON_CODES[0]);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!RELATIONAL_WORKFLOW_WRITES_AVAILABLE) {
      toast.error(text(WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE));
      return;
    }
    if (decision !== "FLAG" && !canDecide) {
      toast.error(
        text(
          "Analysts may Flag cases; Approve, Reject, and Escalate require Reviewer, Lead Investigator, or Admin role.",
        ),
      );
      return;
    }
    if (decision !== "APPROVE" && comment.trim().length < 5) {
      toast.error(
        text(
          "Please enter reviewer rationale (at least 5 characters) for Reject, Flag, or Escalate.",
        ),
      );
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitDecision({ decision, comment: comment.trim(), reasonCode });
      setComment("");
      toast.success(text('Review disposition "{decision}" recorded and synced.', { decision }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : text("Could not record review decision."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Decision Form */}
      <form
        className="space-y-5 rounded-xl border border-border bg-card p-6"
        onSubmit={(e) => void handleSubmit(e)}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gavel className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-base font-semibold">{text("Record Human Disposition")}</h2>
          </div>
          <Badge variant="outline" className="font-mono text-[10px] uppercase">
            {getLocalizedRoleMeta(role, language).label}
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {(["APPROVE", "REJECT", "FLAG", "ESCALATE"] as const).map((option) => {
            const meta = DECISION_META[option];
            const Icon = meta.icon;
            const allowed =
              RELATIONAL_WORKFLOW_WRITES_AVAILABLE && (option === "FLAG" ? canFlag : canDecide);
            const selected = decision === option;
            return (
              <button
                key={option}
                type="button"
                disabled={!allowed}
                onClick={() => setDecision(option)}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-all ${
                  selected
                    ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/40"
                    : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                } ${!allowed ? "cursor-not-allowed opacity-45" : ""}`}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span>
                  {text(
                    option === "APPROVE"
                      ? "Approve"
                      : option === "REJECT"
                        ? "Reject"
                        : option === "FLAG"
                          ? "Flag"
                          : "Escalate",
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <p className="rounded-md border border-border bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
          {text(
            decision === "APPROVE"
              ? "Closes the case with an approved reviewer disposition. This does not establish media authenticity."
              : decision === "REJECT"
                ? "Closes the case with a rejected reviewer disposition. This does not establish that media is synthetic or manipulated."
                : decision === "FLAG"
                  ? "Keeps case in Pending Review with flagged anomaly rationale."
                  : "Escalates high-risk evidence for formal compliance or legal review.",
          )}
        </p>

        {!RELATIONAL_WORKFLOW_WRITES_AVAILABLE && (
          <p
            className="rounded-md border border-chart-2/35 bg-chart-2/10 p-3 text-xs leading-5 text-foreground"
            role="status"
          >
            {text(WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE)}{" "}
            {text("Existing decision records are an unverified, owner-editable Storage snapshot.")}
          </p>
        )}

        {!canDecide && (
          <div className="flex items-start gap-2 rounded-md border border-chart-2/35 bg-chart-2/10 p-3 text-xs text-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-chart-2" aria-hidden="true" />
            <span>
              {text(
                "Your current role ({role}) can Flag cases for secondary inspection. Contact a workspace administrator to request an authorized role change.",
                {
                  role: getLocalizedRoleMeta(role, language).label,
                },
              )}
            </span>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="review-reason-code">{text("Disposition reason code")}</Label>
          <Select
            value={reasonCode}
            onValueChange={setReasonCode}
            disabled={!RELATIONAL_WORKFLOW_WRITES_AVAILABLE}
          >
            <SelectTrigger id="review-reason-code">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REASON_CODES.map((code) => (
                <SelectItem key={code} value={code}>
                  {text(
                    code === "REVIEWER_ASSESSMENT"
                      ? "Reviewer assessment"
                      : code === "MEDIA_QUALITY_CONCERN"
                        ? "Media quality concern"
                        : code === "CONTEXT_MISMATCH"
                          ? "Context mismatch"
                          : code === "IDENTITY_CONCERN"
                            ? "Identity concern"
                            : "Compliance escalation",
                  )}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="review-comment">
            {text("Reviewer comments")}{" "}
            {decision !== "APPROVE" && <span className="text-destructive">*</span>}
          </Label>
          <Textarea
            id="review-comment"
            rows={4}
            maxLength={2000}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            disabled={!RELATIONAL_WORKFLOW_WRITES_AVAILABLE}
            placeholder={text(
              "Document reviewer observations and the rationale for this disposition...",
            )}
          />
        </div>

        <Button
          type="submit"
          className="w-full"
          disabled={submitting || !RELATIONAL_WORKFLOW_WRITES_AVAILABLE}
        >
          {submitting && <LoaderCircle className="animate-spin" aria-hidden="true" />}
          {text("Submit {decision} disposition", { decision })}
        </Button>
      </form>

      {/* Decision History */}
      <section className="rounded-xl border border-border bg-card p-6">
        <div className="flex items-center justify-between border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <History className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-base font-semibold">
              {text("Stored Decision Snapshot ({count})", { count: decisions.length })}
            </h2>
          </div>
        </div>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          {text(
            "These legacy Storage records are editable by the case owner and are not an authoritative or append-only review history.",
          )}
        </p>

        {decisions.length > 0 ? (
          <ol className="divide-y divide-border">
            {decisions.map((item) => {
              const meta = DECISION_META[item.decision];
              if (!meta) return null;
              const reviewerRole = parseUserRole(item.reviewerRole);
              return (
                <li key={item.id} className="space-y-2 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="outline" className={meta.badgeClass}>
                      {text(
                        item.decision === "APPROVE"
                          ? "Approve"
                          : item.decision === "REJECT"
                            ? "Reject"
                            : item.decision === "FLAG"
                              ? "Flag"
                              : "Escalate",
                      )}
                    </Badge>
                    <time
                      className="font-mono text-[10px] uppercase text-muted-foreground"
                      dateTime={item.createdAt}
                    >
                      {formatTimestamp(item.createdAt, { language, timezone })}
                    </time>
                  </div>
                  <p className="text-xs font-medium text-foreground">
                    {text(
                      item.reasonCode === "REVIEWER_ASSESSMENT"
                        ? "Reviewer assessment"
                        : item.reasonCode === "MEDIA_QUALITY_CONCERN"
                          ? "Media quality concern"
                          : item.reasonCode === "CONTEXT_MISMATCH"
                            ? "Context mismatch"
                            : item.reasonCode === "IDENTITY_CONCERN"
                              ? "Identity concern"
                              : "Compliance escalation",
                    )}{" "}
                    ·{" "}
                    {text("Status: {from} → {to}", {
                      from: item.previousStatus,
                      to: item.nextStatus,
                    })}
                  </p>
                  {item.comment && (
                    <p className="rounded-md bg-muted/30 px-3 py-2 text-xs leading-5 text-muted-foreground">
                      {item.comment}
                    </p>
                  )}
                  <p className="font-mono text-[10px] uppercase text-muted-foreground">
                    {text("Reviewer: {name} ({role})", {
                      name: item.reviewerName,
                      role: reviewerRole
                        ? getLocalizedRoleMeta(reviewerRole, language).label
                        : text("Unknown role (unverified)"),
                    })}
                    {item.reportSha256 ? ` · SHA ${item.reportSha256.slice(0, 10)}…` : ""}
                  </p>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="py-12 text-center">
            <p className="text-sm font-medium">{text("No entries in the current snapshot")}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {text(
                "Review decision submission is disabled until trusted relational persistence is configured.",
              )}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
