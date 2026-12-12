export type UserRole = "agent" | "lead";

export interface AuthenticatedUserContext {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  workspaceId: string;
  workspaceName: string;
}

export interface ProfileRow {
  id: string;
  workspace_id: string;
  full_name: string;
  role: UserRole;
  workspaces: { name: string } | { name: string }[] | null;
}

export function formatUserRoleLabel(role: UserRole): string {
  return role === "lead" ? "Support Lead" : "Support Agent";
}

export function normalizeProfileContext(
  userId: string,
  email: string,
  profile: ProfileRow | null
): AuthenticatedUserContext | null {
  if (!profile) {
    return null;
  }

  const workspaceRecord = Array.isArray(profile.workspaces)
    ? profile.workspaces[0]
    : profile.workspaces;

  return {
    userId,
    email,
    fullName: profile.full_name,
    role: profile.role,
    workspaceId: profile.workspace_id,
    workspaceName: workspaceRecord?.name ?? "TriageOS Workspace",
  };
}
