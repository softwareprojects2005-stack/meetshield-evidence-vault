import { hasPermission, parseUserRole, type Permission, type UserRole } from "@/lib/rbac";

function getRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

export function roleFromVerifiedClaims(claims: unknown): UserRole | null {
  const appMetadata = getRecord(getRecord(claims)["app_metadata"]);
  return parseUserRole(appMetadata["role"]);
}

export function requireClaimPermission(claims: unknown, permission: Permission): UserRole {
  const role = roleFromVerifiedClaims(claims);
  if (!role || !hasPermission(role, permission)) {
    throw new Error("You are not authorized to perform this operation.");
  }
  return role;
}
