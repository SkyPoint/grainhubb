import styles from "../marketing.module.css";
import { loadSnapshot } from "../data";
import { formatQtyFor } from "@/lib/format";
import { plural, priceLabel } from "../format";

interface Quote {
  key: string;
  name: string;
  meta: string;
  price: string;
}

/** Shown only when there is no live data (preview off, database unavailable, or no open listings). */
const SAMPLE: Quote[] = [
  { key: "s1", name: "Corn", meta: "No. 2 Yellow · 12,000 bu", price: "$4.85" },
  { key: "s2", name: "Soybeans", meta: "No. 1 · 6,500 bu", price: "$11.20" },
  { key: "s3", name: "Hard Red Winter Wheat", meta: "No. 2 · 20,000 bu", price: "$6.40" },
];

const NOTES = [
  "Stock updated instantly",
  "Pay the asking price or offer lower",
  "Pick the trucker quote you like",
  "Platform fee confirmed before an order is final",
];

type Item = { kind: "quote"; q: Quote } | { kind: "note"; text: string };

/** Quotes and platform notes alternate, so the band reads as a market wire. */
function interleave(quotes: Quote[]): Item[] {
  const items: Item[] = [];
  const n = Math.max(quotes.length, NOTES.length);
  for (let i = 0; i < n; i++) {
    if (quotes[i]) items.push({ kind: "quote", q: quotes[i] });
    if (NOTES[i]) items.push({ kind: "note", text: NOTES[i] });
  }
  return items;
}

function Track({ items, hidden }: { items: Item[]; hidden?: boolean }) {
  return (
    <ul className={styles.tickerSet} aria-hidden={hidden || undefined}>
      {items.map((it, i) =>
        it.kind === "quote" ? (
          <li key={`${it.q.key}-${i}`} className={styles.tickQuote}>
            <b>{it.q.name}</b>
            <span>{it.q.meta}</span>
            <strong>
              {it.q.price}
              <small>/bu</small>
            </strong>
          </li>
        ) : (
          <li key={`n-${i}`} className={styles.tickNote}>
            {it.text}
          </li>
        ),
      )}
    </ul>
  );
}

function TickerBand({ quotes, label }: { quotes: Quote[]; label: string }) {
  const items = interleave(quotes);
  return (
    <div className={styles.ticker}>
      <p className={styles.tickerLabel}>
        <span className={styles.liveDot} aria-hidden />
        {label}
      </p>
      <div className={styles.tickerViewport} aria-label="Open on the marketplace" role="region">
        {/* The set is repeated so the loop is seamless; screen readers get it once. */}
        <div className={styles.tickerTrack}>
          <Track items={items} />
          <Track items={items} hidden />
        </div>
      </div>
    </div>
  );
}

/** Live asking prices from the marketplace, scrolling along the bottom of the hero. */
export async function HeroTicker() {
  const snap = await loadSnapshot();
  if (snap && snap.listings.length > 0) {
    const quotes = snap.listings.map((l) => ({
      key: l.id,
      name: l.commodity,
      meta: `${l.grade} · ${formatQtyFor(l.commodity, l.availableBushels)}`,
      price: priceLabel(l.pricePerBushel),
    }));
    return <TickerBand quotes={quotes} label={`Live · ${plural(snap.openListings, "listing")}`} />;
  }
  return <TickerBand quotes={SAMPLE} label="Sample prices" />;
}

/** Same height as the band, so nothing shifts when prices arrive. */
export function TickerFallback() {
  return <TickerBand quotes={[]} label="Marketplace" />;
}
