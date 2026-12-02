import React from "react";
import { requireSuperAdminPage } from "../../lib/admin-guard";
import { SuperAdminConsole } from "../../components/SuperAdminConsole";

export const dynamic = "force-dynamic";

export default async function AdminPage({
  searchParams
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const admin = await requireSuperAdminPage();
  const params = await searchParams;
  return <SuperAdminConsole adminEmail={admin.session.email} initialTab={params.tab} />;
}
