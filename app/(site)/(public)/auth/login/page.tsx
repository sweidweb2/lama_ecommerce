import { LoginForm } from "@/components/auth/LoginForm";

interface LoginPageProps {
  searchParams: Promise<{
    reason?: string | string[];
    error?: string | string[];
    redirect?: string | string[];
  }>;
}

function firstParam(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/**
 * Query values are read here on the server and passed down, so the form
 * renders in the first HTML instead of after a "Loading..." fallback.
 */
export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;

  return (
    <LoginForm
      reason={firstParam(params.reason)}
      error={firstParam(params.error)}
      redirect={firstParam(params.redirect)}
    />
  );
}
