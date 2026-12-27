import { NextResponse } from "next/server";
import { apiRequirePerm } from "@/lib/guard";
import { disconnectGoogle } from "@/lib/google-calendar";
import { writeAudit } from "@/lib/audit";

export async function POST() {
  const auth = await apiRequirePerm("settings", 2);
  if ("error" in auth) return auth.error;

  await disconnectGoogle();
  await writeAudit(auth.user, "integration.disconnect", "google_calendar");
  return NextResponse.json({ ok: true });
}
