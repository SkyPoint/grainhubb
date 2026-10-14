import type { Metadata } from "next";
import { RegisterForm } from "@/features/auth/components/RegisterForm";
import { redirectIfSignedIn } from "@/server/auth/guards";

export const metadata: Metadata = { title: "Create account" };

/** Marketing links may preselect a role: /register?role=farmer|buyer|carrier. */
const ROLE_PARAM = { farmer: "FARMER", buyer: "BUYER", carrier: "TRANSPORT" } as const;

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string | string[] }>;
}) {
  await redirectIfSignedIn();
  const { role } = await searchParams;
  const key = (Array.isArray(role) ? role[0] : role)?.toLowerCase();
  const initialRole =
    key && key in ROLE_PARAM ? ROLE_PARAM[key as keyof typeof ROLE_PARAM] : undefined;
  return <RegisterForm initialRole={initialRole} />;
}
