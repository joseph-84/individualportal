import { NextResponse, type NextRequest } from "next/server";
import { pageAccess } from "@/lib/guard";
import { externalOrigin } from "@/lib/origin";
import { writeAudit } from "@/lib/audit";
import { exchangeCode, parseLoginAttempt } from "@/lib/google-login";
import { DriveError, saveDriveAccount, DRIVE_CALLBACK_PATH, DRIVE_OAUTH_COOKIE, DRIVE_OAUTH_COOKIE_PATH } from "@/lib/google-drive";

export async function GET(req: NextRequest) {
  const { user } = await pageAccess("drive");
  const origin = externalOrigin(req.headers);
  const params = req.nextUrl.searchParams;
  const attempt = parseLoginAttempt(req.cookies.get(DRIVE_OAUTH_COOKIE)?.value);

  const finish = (error?: string) => {
    const res = NextResponse.redirect(new URL(error ? `/drive?error=${encodeURIComponent(error)}` : "/drive", origin));
    res.cookies.set(DRIVE_OAUTH_COOKIE, "", { path: DRIVE_OAUTH_COOKIE_PATH, maxAge: 0 });
    return res;
  };

  const code = params.get("code");
  if (!attempt || params.get("state") !== attempt.state || attempt.next !== user.id) return finish("인증 요청이 유효하지 않습니다. 다시 시도해 주세요.");
  if (params.get("error") || !code) return finish("Google 계정 연결이 취소되었습니다.");

  try {
    const { identity, tokens } = await exchangeCode(code, `${origin}${DRIVE_CALLBACK_PATH}`, attempt);
    await saveDriveAccount(user.id, identity, tokens);
  } catch (e) {
    console.error("[google-drive] connect:", e instanceof Error ? e.message : e);
    return finish(e instanceof DriveError ? e.message : "Google 계정을 연결하지 못했습니다.");
  }
  await writeAudit(user, "drive.connect", "google_drive");
  return finish();
}
