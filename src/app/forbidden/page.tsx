import Link from "next/link";
import { Button, Result } from "antd";

export const metadata = { title: "Access denied" };

export default function ForbiddenPage() {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <Result
        status="403"
        title="Access denied"
        subTitle="You do not have permission to view this page."
        extra={
          <Link href="/">
            <Button type="primary">Back to my dashboard</Button>
          </Link>
        }
      />
    </div>
  );
}
