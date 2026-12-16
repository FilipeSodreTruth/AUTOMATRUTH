import type { TokenPayload } from "./auth-token";
import type { ProjectPortal } from "@prisma/client";

export const PORTAL_COOKIE = "truth_vitrine";
type Access = Pick<ProjectPortal, "projectId" | "revision" | "expiresAt">;

export function portalAllowed(access: Access | null, session: TokenPayload | null) {
  return !!access && (!access.expiresAt || access.expiresAt.getTime() > Date.now()) &&
    session?.scope === "portal" && session.projectId === access.projectId && session.sub === access.revision;
}

export const activeProject = { deletedAt: null, archivedAt: null };
