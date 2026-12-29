import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/app/lib/auth";
import { getUserById, getUserUploads } from "@/app/lib/accounts";
import AccountSettings from "@/app/components/AccountSettings";

export default async function AccountPage() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId || userId === "admin") {
    redirect("/auth/signin");
  }

  const user = await getUserById(userId);
  if (!user) {
    redirect("/auth/signin");
  }
  const uploads = await getUserUploads(userId);

  return (
    <AccountSettings
      initialProfile={{
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        email: user.email || "",
        emailVerified: !!user.emailVerified,
        createdAt: user.createdAt,
        uploadCount: uploads.length,
      }}
    />
  );
}
