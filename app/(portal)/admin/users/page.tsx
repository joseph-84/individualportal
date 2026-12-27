import { pageAccess } from "@/lib/guard";
import { prisma } from "@/lib/prisma";
import { UsersClient } from "@/components/UsersClient";

export default async function UsersPage() {
  await pageAccess("users");
  const users = await prisma.user.findMany({
    where: { role: "member" },
    orderBy: { createdAt: "asc" },
    include: { pagePermissions: true },
  });

  return (
    <UsersClient
      users={users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        active: u.active,
        linked: u.googleSub !== null,
        lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
        permissions: Object.fromEntries(u.pagePermissions.map((p) => [p.page, p.level])),
      }))}
    />
  );
}
