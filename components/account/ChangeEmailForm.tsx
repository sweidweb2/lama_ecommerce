"use client";

import { usePathname } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Mail } from "lucide-react";
import {
  accountChangeEmailSchema,
  type AccountChangeEmailInput,
} from "@/lib/validators/auth/auth";
import { changeEmailService } from "@/services/auth.service";
import { useAuth } from "@/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";

/** Keep the "check your inbox" message up long enough to read. */
const CONFIRMATION_TOAST_MS = 10_000;

interface ChangeEmailFormProps {
  onSuccess?: () => void;
}

export function ChangeEmailForm({ onSuccess }: ChangeEmailFormProps) {
  const { user } = useAuth();
  const pathname = usePathname();

  const form = useForm<AccountChangeEmailInput>({
    resolver: zodResolver(accountChangeEmailSchema),
    defaultValues: {
      newEmail: "",
      currentPassword: "",
    },
  });

  const onSubmit = async (data: AccountChangeEmailInput) => {
    const email = user?.email;
    if (!email) {
      toast.error("Email update failed", {
        description: "Unable to verify your account. Please sign in again.",
      });
      return;
    }

    const result = await changeEmailService({
      email,
      newEmail: data.newEmail,
      currentPassword: data.currentPassword,
      origin: window.location.origin,
      nextPath: pathname,
    });

    if (!result.success) {
      toast.error("Email update failed", {
        description: result.error ?? "Please try again.",
      });
      return;
    }

    toast.success("Check your inbox", {
      description: `We sent a confirmation link to ${data.newEmail.trim()}. Your login email changes after you confirm it. If you also get a link at your current email, confirm that one too.`,
      duration: CONFIRMATION_TOAST_MS,
    });
    form.reset();
    onSuccess?.();
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {user?.email && (
          <p className="text-sm text-muted-foreground">
            Current email: <span className="font-medium text-foreground">{user.email}</span>
          </p>
        )}
        <FormField
          control={form.control}
          name="newEmail"
          render={({ field }) => (
            <FormItem>
              <FormLabel>New email</FormLabel>
              <FormControl>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="email"
                    placeholder="name@example.com"
                    className="pl-9"
                    autoComplete="email"
                    {...field}
                  />
                </div>
              </FormControl>
              <FormDescription>
                You&apos;ll need to confirm the change from your email.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="currentPassword"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Current password</FormLabel>
              <FormControl>
                <PasswordInput
                  placeholder="Current password"
                  autoComplete="current-password"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" loading={form.formState.isSubmitting} className="w-full sm:w-auto">
          Update email
        </Button>
      </form>
    </Form>
  );
}
