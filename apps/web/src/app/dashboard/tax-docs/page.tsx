import React from "react";
import { CpaLenderPortalPanel } from "../../../components/CpaLenderPortalPanel";
import { requirePageSession } from "../../../lib/require-page-session";

export const dynamic = "force-dynamic";

export default async function TaxDocsPage() {
  await requirePageSession();
  return <CpaLenderPortalPanel initialSection="tax" />;
}
