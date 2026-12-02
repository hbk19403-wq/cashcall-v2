import React from "react";
import { requireSuperAdminPage } from "../../lib/admin-guard";

export const dynamic = "force-dynamic";

/**
 * Layer 2 Server Component Gate for /admin.
 * Runs before any admin UI chunk or data is rendered: non-admins or unverified MFA sessions
 * are redirected immediately.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireSuperAdminPage();
  return <>{children}</>;
}
