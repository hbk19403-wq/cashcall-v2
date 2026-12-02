import React from "react";
import { requireSuperAdminPage } from "../../lib/admin-guard";
import { SuperAdminConsole } from "../../components/SuperAdminConsole";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const admin = await requireSuperAdminPage();
  return <SuperAdminConsole adminEmail={admin.session.email} />;
}
