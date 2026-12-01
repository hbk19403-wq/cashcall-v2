import { NextResponse } from "next/server";
import { buildDeterministicSandboxState } from "@cashcall/domain-accounting";

export async function GET(): Promise<NextResponse> {
  const sb = buildDeterministicSandboxState();
  return NextResponse.json(
    JSON.parse(
      JSON.stringify(sb, (_k, v) => (typeof v === "bigint" ? v.toString() : v))
    )
  );
}
