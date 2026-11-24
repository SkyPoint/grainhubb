import "server-only";
import { logger } from "../logging/logger";

/** Approximate centre of each US state, the fallback when a town cannot be looked up. */
const STATE_CENTROIDS: Record<string, [number, number]> = {
  AL: [32.8, -86.8],
  AK: [64.2, -149.5],
  AZ: [34.3, -111.7],
  AR: [34.9, -92.4],
  CA: [37.2, -119.5],
  CO: [39.0, -105.5],
  CT: [41.6, -72.7],
  DE: [39.0, -75.5],
  FL: [28.6, -82.4],
  GA: [32.7, -83.4],
  HI: [20.8, -156.3],
  ID: [44.4, -114.6],
  IL: [40.0, -89.2],
  IN: [39.9, -86.3],
  IA: [42.1, -93.5],
  KS: [38.5, -98.4],
  KY: [37.5, -85.3],
  LA: [31.1, -92.0],
  ME: [45.4, -69.2],
  MD: [39.0, -76.8],
  MA: [42.3, -71.8],
  MI: [44.3, -85.4],
  MN: [46.3, -94.3],
  MS: [32.7, -89.7],
  MO: [38.4, -92.5],
  MT: [47.0, -109.6],
  NE: [41.5, -99.8],
  NV: [39.3, -116.6],
  NH: [43.7, -71.6],
  NJ: [40.1, -74.7],
  NM: [34.4, -106.1],
  NY: [42.9, -75.5],
  NC: [35.5, -79.4],
  ND: [47.5, -100.5],
  OH: [40.3, -82.8],
  OK: [35.6, -97.5],
  OR: [43.9, -120.6],
  PA: [40.9, -77.8],
  RI: [41.7, -71.5],
  SC: [33.9, -80.9],
  SD: [44.4, -100.2],
  TN: [35.8, -86.3],
  TX: [31.5, -99.3],
  UT: [39.3, -111.7],
  VT: [44.1, -72.7],
  VA: [37.5, -78.8],
  WA: [47.4, -120.5],
  WV: [38.6, -80.6],
  WI: [44.6, -89.9],
  WY: [43.0, -107.6],
};

export interface Point {
  lat: number;
  lng: number;
}

/** About 1 km: enough for "which town", never a farm gate. */
const approx = (n: number) => Math.round(n * 100) / 100;

function stateOf(place: string): string | null {
  const m = place.toUpperCase().match(/\b([A-Z]{2})\b\s*$/);
  return m && STATE_CENTROIDS[m[1]] ? m[1] : null;
}

/**
 * Town-level coordinates for a "City, ST" style place. Uses a geocoder (OpenStreetMap Nominatim by
 * default, overridable with GEOCODER_URL; set GEOCODING=off to disable) and falls back to the state's
 * centre. Never throws: a listing must save even when the lookup is down.
 */
export async function geocodePlace(place: string | null | undefined): Promise<Point | null> {
  const text = place?.trim();
  if (!text) return null;
  if (process.env.GEOCODING !== "off") {
    try {
      const base = process.env.GEOCODER_URL ?? "https://nominatim.openstreetmap.org/search";
      const url = `${base}?format=jsonv2&limit=1&countrycodes=us&q=${encodeURIComponent(text)}`;
      const res = await fetch(url, {
        headers: { "User-Agent": "GrainHubb-marketplace/1.0", Accept: "application/json" },
        signal: AbortSignal.timeout(3000),
        cache: "no-store",
      });
      if (res.ok) {
        const [hit] = (await res.json()) as { lat: string; lon: string }[];
        if (hit) return { lat: approx(Number(hit.lat)), lng: approx(Number(hit.lon)) };
      }
    } catch (err) {
      logger.warn({ err: String(err) }, "geocoding failed, using state centre");
    }
  }
  const st = stateOf(text);
  return st ? { lat: STATE_CENTROIDS[st][0], lng: STATE_CENTROIDS[st][1] } : null;
}

/** Great-circle distance in miles. */
export function distanceMiles(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}
