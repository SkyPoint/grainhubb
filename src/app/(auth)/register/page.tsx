import type { Metadata } from "next";
import { RegisterForm } from "@/features/auth/components/RegisterForm";
import { redirectIfSignedIn } from "@/server/auth/guards";

export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage() {
  await redirectIfSignedIn();
  return <RegisterForm />;
}
