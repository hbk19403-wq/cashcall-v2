import React from "react";
import { requirePageSession } from "../../lib/require-page-session";

export const dynamic = "force-dynamic";

/** Private area: signed-in members only. */
export default async function PrivateAreaLayout({ children }: { children: React.ReactNode }) {
  await requirePageSession();
  return <>{children}</>;
}
