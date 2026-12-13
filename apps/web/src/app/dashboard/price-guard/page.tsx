import React from "react";
import { AnomalyCommandPanel } from "../../../components/AnomalyCommandPanel";
import { requirePageSession } from "../../../lib/require-page-session";

export const dynamic = "force-dynamic";

export default async function PriceGuardPage() {
  await requirePageSession();
  return <AnomalyCommandPanel />;
}
