import { Breadcrumbs } from "@/components/breadcrumbs";
import { ProfileSettings } from "@/components/profile-settings";
import { requireUser } from "@/lib/auth";

export default async function ProfilePage() {
  const user = await requireUser();
  if (!user) return null;

  return (
    <section className="mx-auto flex w-full max-w-lg flex-col gap-1">
      <Breadcrumbs items={[{ label: "Profile" }]} />
      <ProfileSettings
        user={{
          id: user.id,
          username: user.username,
          base_level: user.base_level,
        }}
      />
    </section>
  );
}
