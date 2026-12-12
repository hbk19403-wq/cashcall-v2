import React from "react";
import { HotelNightAuditWorkspace } from "../../../components/HotelNightAuditWorkspace";
import { requirePageSession } from "../../../lib/require-page-session";

export const dynamic = "force-dynamic";

export default async function HotelNightAuditPage() {
  const session = await requirePageSession();
  return <HotelNightAuditWorkspace tenantSlug={session.tenantSlug} />;
}
