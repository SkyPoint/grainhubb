import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "@/features/auth/components/LoginForm";
import { redirectIfSignedIn } from "@/server/auth/guards";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  await redirectIfSignedIn();
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
