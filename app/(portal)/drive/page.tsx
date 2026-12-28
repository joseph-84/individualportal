import { pageAccess } from "@/lib/guard";
import { listDrive, listDriveAccounts } from "@/lib/google-drive";
import { DriveClient } from "@/components/DriveClient";

export default async function DrivePage({ searchParams }: { searchParams: Promise<{ path?: string; error?: string }> }) {
  const { user, level } = await pageAccess("drive");
  const { path, error } = await searchParams;
  const [accounts, roots] = await Promise.all([listDriveAccounts(user.id), listDrive(user.id, "")]);

  return (
    <DriveClient
      accounts={accounts.map(({ id, email, needsReconnect }) => ({ id, email, needsReconnect }))}
      roots={roots}
      canWrite={level === 2}
      initialSelectedPath={path}
      error={error}
    />
  );
}
