import { ListSkeleton } from "@/components/ui/Skeletons";

/** Shown inside the sidebar shell, so only the content area is a skeleton while a shared page loads. */
export default function Loading() {
  return <ListSkeleton />;
}
