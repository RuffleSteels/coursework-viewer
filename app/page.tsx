import { listPresentations } from "@/app/lib/pdf-processor";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/lib/auth";
import { getPublicUploads, libraryWithAccess, sharedUploads } from "@/app/lib/accounts";
import { HomeWorkspace } from "./components/HomeWorkspace";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getServerSession(authOptions);
  const sessionUser = session?.user as
    | { id?: string; name?: string | null; username?: string; email?: string | null; role?: string }
    | undefined;

  const isAdmin = sessionUser?.role === "admin";
  const userId = sessionUser?.id || (isAdmin ? "admin" : undefined);

  const user = userId
    ? {
        id: userId,
        name: sessionUser?.name || sessionUser?.username || "User",
        username: sessionUser?.username || sessionUser?.email || "user",
        role: sessionUser?.role || "user",
      }
    : null;

  const [initialUploads, initialPublicUploads, initialShared] = await Promise.all([
    userId ? libraryWithAccess(userId) : Promise.resolve([]),
    getPublicUploads(),
    userId ? sharedUploads(userId) : [],
  ]);

  const legacyPresentations = listPresentations()
    .filter((p) => isAdmin || p.isPublic)
    .map((p) => ({
      id: p.id,
      title: p.title,
      totalPages: p.totalPages,
      createdAt: p.createdAt,
    }));

  return (
    <HomeWorkspace
      key={userId || "guest"}
      user={user}
      initialShared={initialShared}
      initialUploads={initialUploads}
      initialPublicUploads={initialPublicUploads}
      legacyPresentations={legacyPresentations}
    />
  );
}
