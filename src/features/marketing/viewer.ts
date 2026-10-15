import type { UserRole } from "@/lib/constants/enums";

/** The signed-in visitor, if any. The public website adapts its buttons to it. */
export type Viewer = { role: UserRole } | null;
