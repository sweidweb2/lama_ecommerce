import { redirect } from "next/navigation";
import { getCurrentAuthUserFromComponent } from "@/repositories/auth.repository";
import { getCurrentUserProfile } from "@/services/profile.service";
import { AdminBreadcrumbs } from "@/components/admin/AdminBreadcrumbs";
import { EditProfileForm } from "@/components/account/EditProfileForm";
import { ChangePasswordForm } from "@/components/account/ChangePasswordForm";
import { ChangeEmailForm } from "@/components/account/ChangeEmailForm";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ROUTES, loginRedirect } from "@/lib/constants/routes";

export const metadata = {
  title: "Account | Admin",
  description: "Update your admin name, login email, and password.",
};

export default async function AdminAccountPage() {
  const user = await getCurrentAuthUserFromComponent();
  if (!user) redirect(loginRedirect(ROUTES.ADMIN_ACCOUNT));

  const profile = await getCurrentUserProfile();
  if (!profile) redirect(loginRedirect(ROUTES.ADMIN_ACCOUNT));

  return (
    <div className="space-y-6 max-w-7xl">
      <AdminBreadcrumbs
        items={[
          { label: "Admin", href: "/admin" },
          { label: "Account" },
        ]}
      />

      <div>
        <h1 className="text-2xl sm:text-3xl font-bold">Account</h1>
        <p className="text-muted-foreground text-sm sm:text-base mt-2">
          Update your name, login email, or password. Each change is saved separately.
        </p>
        {user.email && (
          <p className="text-sm text-muted-foreground mt-1">{user.email}</p>
        )}
      </div>

      {/* 1 column on mobile, 2 on tablet, all 3 sections on one row on desktop */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Display name</CardTitle>
            <CardDescription>Change the name shown in the admin panel.</CardDescription>
          </CardHeader>
          <CardContent>
            <EditProfileForm fullName={profile.full_name} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Password</CardTitle>
            <CardDescription>
              Enter your current password to set a new one.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Login email</CardTitle>
            <CardDescription>
              Enter your current password to request a new login email.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChangeEmailForm />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
