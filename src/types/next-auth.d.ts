import type { DefaultSession } from "next-auth";
import type { AccountStatus, UserRole } from "@/lib/constants/enums";

// ..having check comment
declare module "next-auth" {
  interface User {
    role: UserRole;
    status: AccountStatus;
    sessionVersion: number;
  }
  interface Session {
    user: {
      id: string;
      role: UserRole;
      status: AccountStatus;
      sessionVersion: number;
    } & DefaultSession["user"];
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    uid: string;
    role: UserRole;
    status: AccountStatus;
    sv: number;
  }
}
