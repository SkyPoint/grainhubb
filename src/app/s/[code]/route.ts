import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/server/auth/guards";

/** QR target printed on sample bags: sends the scanner to the right screen for their role. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const safe = /^GHS-[A-Z0-9]{8}$/.test(code) ? code : "";
  const user = await getCurrentUser();
  const to = !user
    ? `/login?callbackUrl=${encodeURIComponent(`/s/${safe}`)}`
    : user.role === "ADMIN"
      ? `/admin/samples?code=${safe}`
      : user.role === "FARMER"
        ? `/farmer/samples/${safe}/label`
        : "/";
  return NextResponse.redirect(new URL(to, req.nextUrl));
}
