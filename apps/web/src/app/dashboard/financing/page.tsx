import React from "react";
import { FintechHooksConsole } from "../../../components/FintechHooksConsole";
import { requirePageSession } from "../../../lib/require-page-session";

export const dynamic = "force-dynamic";

export default async function FinancingPage() {
  await requirePageSession();
  return <FintechHooksConsole initialTab="consent" />;
}
