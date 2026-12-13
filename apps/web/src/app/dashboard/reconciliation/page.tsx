import React from "react";
import { PayoutReconciliationPanel } from "../../../components/PayoutReconciliationPanel";
import { requirePageSession } from "../../../lib/require-page-session";

export const dynamic = "force-dynamic";

export default async function PayoutReconciliationPage() {
  await requirePageSession();
  return <PayoutReconciliationPanel />;
}
