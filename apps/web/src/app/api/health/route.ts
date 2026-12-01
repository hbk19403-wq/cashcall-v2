import { NextResponse } from "next/server";

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    service: "cashcall-v2-web",
    status: "ok",
    isolationModel: "db-per-subscriber-neon-kms-sts",
    timestamp: new Date().toISOString()
  });
}
