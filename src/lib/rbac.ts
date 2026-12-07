export const USER_ROLES = ["ADMIN", "LEAD_INVESTIGATOR", "REVIEWER", "ANALYST"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export type Permission =
  | "case:create"
  | "case:edit"
  | "analysis:run"
  | "review:flag"
  | "review:decide"
  | "retention:manage"
  | "media:retain"
  | "media:delete"
  | "report:export"
  | "audit:view";

const ROLE_META: Record<
  UserRole,
  { label: string; badgeClass: string; description: string; permissions: readonly Permission[] }
> = {
  ADMIN: {
    label: "Admin",
    badgeClass: "border-primary/35 bg-primary/15 text-primary",
    description: "Full platform governance, retention overrides, media purge, and final review authority.",
    permissions: [
      "case:create",
      "case:edit",
      "analysis:run",
      "review:flag",
      "review:decide",
      "retention:manage",
      "media:retain",
      "media:delete",
      "report:export",
      "audit:view",
    ],
  },
  LEAD_INVESTIGATOR: {
    label: "Lead Investigator",
    badgeClass: "border-chart-1/35 bg-chart-1/15 text-chart-1",
    description: "Leads forensic investigations, finalizes dispositions, and manages case retention.",
    permissions: [
      "case:create",
      "case:edit",
      "analysis:run",
      "review:flag",
      "review:decide",
      "retention:manage",
      "media:retain",
      "media:delete",
      "report:export",
      "audit:view",
    ],
  },
  REVIEWER: {
    label: "Reviewer",
    badgeClass: "border-chart-2/35 bg-chart-2/15 text-chart-2",
    description: "Evaluates forensic dossiers, approves/rejects/escalates cases, and configures retention.",
    permissions: [
      "case:create",
      "case:edit",
      "analysis:run",
      "review:flag",
      "review:decide",
      "retention:manage",
      "media:retain",
      "report:export",
      "audit:view",
    ],
  },
  ANALYST: {
    label: "Analyst",
    badgeClass: "border-chart-4/35 bg-chart-4/15 text-chart-4",
    description: "Creates cases, executes on-device forensic scans, flags anomalies, and exports reports.",
    permissions: [
      "case:create",
      "case:edit",
      "analysis:run",
      "review:flag",
      "media:retain",
      "report:export",
      "audit:view",
    ],
  },
};

export function normalizeUserRole(value: unknown): UserRole {
  return parseUserRole(value) ?? "ANALYST";
}

export function parseUserRole(value: unknown): UserRole | null {
  if (typeof value !== "string" || !(USER_ROLES as readonly string[]).includes(value)) {
    return null;
  }
  return value as UserRole;
}

export function getRoleMeta(role: UserRole) {
  return ROLE_META[role];
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_META[role].permissions.includes(permission);
}
