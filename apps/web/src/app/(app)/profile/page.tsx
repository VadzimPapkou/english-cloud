import type { Metadata } from "next";
import { ProfileSettings } from "@/components/profile-settings";
import { requireUserWithPermissions } from "@/lib/auth";
import { Permission } from "@/lib/permissions";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireUserWithPermissions();
  if (!user) return null;

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-1">
      <ProfileSettings
        user={{
          id: user.id,
          username: user.username,
          base_level: user.base_level,
          permissions: user.permissions,
        }}
        canAccessAdmin={user.permissions.includes(Permission.AdminAccess)}
      />
    </section>
  );
}
