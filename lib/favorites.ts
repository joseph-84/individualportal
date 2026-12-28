import "server-only";
import { prisma } from "./prisma";

// Shared between app/actions/favorites.ts (the web UI's "use server" actions, which can only
// export async functions -- see lib/todo-status.ts for the same constraint) and the MCP
// create_favorite tool (lib/mcp/build-server.ts), so both paths normalize URLs and assign
// order the same way.


/** After everything the owner has: folders are encrypted, so "last in this folder" can't be asked
 * of the database, and the overall maximum sorts last in any folder just the same. */
export async function nextFavoriteOrder(ownerId: string): Promise<number> {
  const last = await prisma.favorite.findFirst({ where: { ownerId }, orderBy: { order: "desc" } });
  return (last?.order ?? 0) + 1000;
}
