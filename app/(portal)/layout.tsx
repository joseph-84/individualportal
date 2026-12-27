import { requireUser } from "@/lib/guard";
import { accessLevel } from "@/lib/permissions";
import { PAGES, UTILITY_PAGES } from "@/lib/constants";
import { Sidebar } from "@/components/Sidebar";
import { Header } from "@/components/Header";
import { ThemedShell } from "@/components/ThemedShell";
import { MobileNavProvider } from "@/lib/mobile-nav-context";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  const allowedPages = [...PAGES.map((p) => p.key), ...UTILITY_PAGES.map((p) => p.key), "settings" as const].filter((key) => accessLevel(user, key) > 0);

  return (
    <MobileNavProvider>
      <ThemedShell>
        <Sidebar userName={user.name} allowedPages={allowedPages} />
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
          <Header />
          <main style={{ flex: 1, minWidth: 0, padding: 18 }}>{children}</main>
        </div>
      </ThemedShell>
    </MobileNavProvider>
  );
}
