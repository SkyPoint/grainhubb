"use client";

import type { AnchorHTMLAttributes, MouseEvent } from "react";

/** Scrolls to an element on this page (smoothly unless the visitor prefers reduced motion). */
export function scrollToId(id: string): boolean {
  const el = document.getElementById(id);
  if (!el) return false;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  el.focus({ preventScroll: true });
  return true;
}

/**
 * In-page link that never writes a #fragment into the address bar. The href stays as the fallback
 * for no-JavaScript, crawlers and "open in new tab".
 */
export function HashLink({
  href,
  onClick,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: `#${string}` }) {
  function handle(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    if (scrollToId(href.slice(1))) e.preventDefault();
  }
  return <a href={href} onClick={handle} {...rest} />;
}
