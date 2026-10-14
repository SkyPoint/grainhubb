"use client";

import { useRouter } from "next/navigation";

/** Pushes filter/page changes into the URL so admin pages are linkable and server-rendered. */
export function useFilters(basePath: string, current: Record<string, string | undefined>) {
  const router = useRouter();
  return (next: Record<string, string | number | undefined>) => {
    const merged: Record<string, string | undefined> = { ...current };
    for (const [k, v] of Object.entries(next)) merged[k] = v === undefined ? undefined : String(v);
    if (!("page" in next)) merged.page = undefined;
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(merged))
      if (v && !(k === "page" && v === "1")) params.set(k, v);
    const qs = params.toString();
    router.push(qs ? `${basePath}?${qs}` : basePath);
  };
}
