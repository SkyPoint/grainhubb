"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { MapPoint } from "@/server/services/map";
import { SPEC_STATUS_LABEL } from "@/lib/constants/labels";

const esc = (v: string) =>
  v.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Town-level map of listings (green) and buyers (blue) on OpenStreetMap tiles. */
export function LeafletMap({
  points,
  basePath,
  center,
}: {
  points: MapPoint[];
  /** Where a listing's detail page lives for the viewer's role. */
  basePath: string;
  center?: { lat: number; lng: number };
}) {
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let map: import("leaflet").Map | undefined;
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current) return;
      map = L.map(el.current, { scrollWheelZoom: false }).setView(
        center ? [center.lat, center.lng] : [46.8, -103],
        center ? 7 : 5,
      );
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 12,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      const bounds: [number, number][] = [];
      for (const p of points) {
        const color = p.kind === "LISTING" ? "#3d8b37" : "#2f6fb5";
        const tags = [
          p.kind === "LISTING" ? "For sale" : "Buyer",
          p.verified ? "Verified buyer" : "",
          p.isOrganic ? "Organic" : "",
          p.specStatus ? SPEC_STATUS_LABEL[p.specStatus] : "",
        ].filter(Boolean);
        const link =
          p.kind === "LISTING"
            ? `<br><a href="${basePath}/${encodeURIComponent(p.id)}">View listing</a>`
            : p.href
              ? `<br><a href="${esc(p.href)}" target="_blank" rel="noopener noreferrer">Website</a>`
              : "";
        L.circleMarker([p.lat, p.lng], { radius: 8, color, fillColor: color, fillOpacity: 0.7 })
          .bindPopup(
            `<strong>${esc(p.title)}</strong><br>${esc(p.subtitle)}<br><small>${esc(tags.join(" · "))}</small>${link}`,
          )
          .addTo(map);
        bounds.push([p.lat, p.lng]);
      }
      if (!center && bounds.length > 1) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 9 });
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [points, basePath, center]);

  return (
    <div
      ref={el}
      role="application"
      aria-label="Map of listings and buyers"
      style={{
        height: 480,
        borderRadius: 8,
        overflow: "hidden",
        border: "1px solid var(--gh-border, #ddd)",
      }}
    />
  );
}
