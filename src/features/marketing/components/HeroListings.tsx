import Image from "next/image";
import styles from "../marketing.module.css";
import { loadSnapshot } from "../data";
import { bushelsLabel, plural, priceLabel, thumbKind, type ThumbKind } from "../format";
import { TruckIcon } from "./icons";

interface Row {
  key: string;
  name: string;
  meta: string;
  price: string;
  kind: ThumbKind;
}

/** Shown only when there is no live data (preview off, database unavailable, or no open listings). */
const SAMPLE: Row[] = [
  { key: "s1", name: "Corn", meta: "No. 2 Yellow · 12,000 bu", price: "$4.85", kind: "corn" },
  { key: "s2", name: "Soybeans", meta: "No. 1 · 6,500 bu", price: "$11.20", kind: "soy" },
  {
    key: "s3",
    name: "Hard Red Winter Wheat",
    meta: "No. 2 · 20,000 bu",
    price: "$6.40",
    kind: "wheat",
  },
];

function Thumb({ kind }: { kind: ThumbKind }) {
  if (kind === "soy") return <span className={styles.thumbBeans} aria-hidden />;
  if (kind === "grain") return <span className={styles.thumbGrain} aria-hidden />;
  return (
    <Image
      src={kind === "corn" ? "/photos/photo-3.webp" : "/photos/photo-1.webp"}
      alt=""
      width={56}
      height={56}
      sizes="56px"
      className={styles.thumbImg}
      style={{ objectPosition: kind === "corn" ? "55% 88%" : "66% 62%" }}
    />
  );
}

function ListingsCard({ rows, note }: { rows: Row[]; note: string }) {
  return (
    <div className={styles.listings}>
      <p className={styles.listingsKicker}>
        <span className={styles.listingsDot} aria-hidden /> Open on the marketplace
        <em>{note}</em>
      </p>
      <ul className={styles.listingRows} aria-label="Open listings">
        {rows.map((r) => (
          <li key={r.key}>
            <span className={styles.thumb}>
              <Thumb kind={r.kind} />
            </span>
            <div className={styles.listingText}>
              <b>{r.name}</b>
              <span>{r.meta}</span>
            </div>
            <div className={styles.listingPrice}>
              <strong>
                {r.price}
                <small>/bu</small>
              </strong>
              <i>Available</i>
            </div>
          </li>
        ))}
      </ul>
      <div className={styles.truckingNote}>
        <span className={styles.statIcon} aria-hidden>
          <TruckIcon />
        </span>
        <div>
          <b>Need trucking?</b>
          <span>Carriers bid on every load.</span>
        </div>
      </div>
    </div>
  );
}

/** Real open listings from the marketplace, newest first. */
export async function HeroListings() {
  const snap = await loadSnapshot();
  if (snap && snap.listings.length > 0) {
    const rows: Row[] = snap.listings.map((l) => ({
      key: l.id,
      name: l.commodity,
      meta: `${l.grade} · ${bushelsLabel(l.availableBushels)}`,
      price: priceLabel(l.pricePerBushel),
      kind: thumbKind(l.commodity),
    }));
    return <ListingsCard rows={rows} note={`${plural(snap.openListings, "listing")} open`} />;
  }
  return <ListingsCard rows={SAMPLE} note="Sample" />;
}

/** Same footprint as the card, so nothing shifts when the real data arrives. */
export function ListingsSkeleton() {
  return (
    <div className={styles.listings} aria-busy="true" aria-label="Loading open listings">
      <p className={styles.listingsKicker}>
        <span className={styles.listingsDot} aria-hidden /> Open on the marketplace
      </p>
      <ul className={styles.listingRows} aria-hidden>
        {[0, 1, 2].map((i) => (
          <li key={i}>
            <span className={`${styles.thumb} ${styles.skel}`} />
            <div className={styles.listingText}>
              <span className={`${styles.skel} ${styles.skelLine}`} />
              <span className={`${styles.skel} ${styles.skelLineSm}`} />
            </div>
          </li>
        ))}
      </ul>
      <div className={styles.truckingNote}>
        <span className={styles.statIcon} aria-hidden>
          <TruckIcon />
        </span>
        <div>
          <b>Need trucking?</b>
          <span>Carriers bid on every load.</span>
        </div>
      </div>
    </div>
  );
}
