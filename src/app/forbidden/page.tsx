import Link from "next/link";
import { Button, Result } from "antd";
import { getCurrentUser } from "@/server/auth/guards";
import { ROLE_HOME } from "@/lib/permissions/roles";

export const metadata = { title: "Access denied" };

export default async function ForbiddenPage() {
  const user = await getCurrentUser();
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <Result
        status="403"
        title="Access denied"
        subTitle="You do not have permission to view this page."
        extra={
          <Link href={user ? ROLE_HOME[user.role] : "/login"}>
            <Button type="primary">{user ? "Back to my dashboard" : "Sign in"}</Button>
          </Link>
        }
      />
    </div>
  );
}
