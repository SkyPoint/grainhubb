import Link from "next/link";
import { Button, Result } from "antd";

export default function NotFound() {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <Result
        status="404"
        title="Page not found"
        subTitle="The page you are looking for does not exist or was moved."
        extra={
          <Link href="/">
            <Button type="primary">Go home</Button>
          </Link>
        }
      />
    </div>
  );
}
