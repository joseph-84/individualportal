import { headers } from "next/headers";
import { requireUser } from "@/lib/guard";
import { prisma } from "@/lib/prisma";
import { AccountClient } from "@/components/AccountClient";

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const user = await requireUser();
  const { google } = await searchParams;
  const { googleSub } = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { googleSub: true } });
  const h = await headers();
  const proto = h.get("x-forwarded-proto") || "http";
  const host = h.get("x-forwarded-host") || h.get("host") || "localhost";
  const mcpUrl = `${proto}://${host}/mcp`;

  return <AccountClient name={user.name} email={user.email} isAdmin={user.role === "admin"} mcpUrl={mcpUrl} googleLinked={!!googleSub} googleResult={google} />;
}
