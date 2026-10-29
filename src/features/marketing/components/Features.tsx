import Image from "next/image";
import { Suspense, type ReactNode } from "react";
import type { MarketplaceSnapshot } from "@/server/services/public-marketplace";
import styles from "../marketing.module.css";
import { loadSnapshot } from "../data";
import { bushelsLabel, plural, priceLabel } from "../format";
import { LeafIcon, TagIcon, TruckIcon } from "./icons";
import { Reveal } from "./Reveal";

/** `undefined` = still loading, `null` = no live data (show clearly labelled examples). */
type Snap = MarketplaceSnapshot | null | undefined;

/** Real data needs no label; only example content is marked as such. */
const chipFor = (snap: Snap, live: boolean) => (snap === undefined || live ? undefined : "Example");

function Tile({
  num,
  label,
  icon,
  title,
  body,
  delay,
  photo,
  alt,
  position,
  chip,
  children,
}: {
  num: string;
  label: string;
  icon: ReactNode;
  title: string;
  body: string;
  delay: number;
  photo: string;
  alt: string;
  position: string;
  chip?: string;
  children: ReactNode;
}) {
  return (
    <Reveal delay={delay} className={styles.tileWrap}>
      <article className={styles.tile}>
        <header className={styles.tileHead}>
          <span className={styles.tileNum}>{num}</span>
          <i aria-hidden />
          <span className={styles.tileLabel}>{label}</span>
        </header>
        <div className={styles.tileMedia}>
          <Image
            src={photo}
            alt={alt}
            fill
            sizes="(max-width: 899px) 100vw, 380px"
            className={styles.tileImg}
            style={{ objectPosition: position }}
          />
          {chip && <span className={styles.tileChip}>{chip}</span>}
          <div className={styles.tileOverlay}>{children}</div>
        </div>
        <div className={styles.tileBody}>
          {/* <span className={styles.tileIcon}>{icon}</span> */}
          <h3>{title}</h3>
          <p>{body}</p>
        </div>
      </article>
    </Reveal>
  );
}

function OverlaySkeleton() {
  return (
    <div aria-hidden>
      <span className={`${styles.skel} ${styles.skelLine}`} />
      <span className={`${styles.skel} ${styles.skelLineSm}`} />
    </div>
  );
}

/** Tile 1: one clear number first; the held / sold breakdown only when there is something to show. */
function StockOverlay({ snap }: { snap: Snap }) {
  if (snap === undefined) return <OverlaySkeleton />;

  const live = snap !== null && snap.openListings > 0;
  const inv = live ? snap.inventory : { available: "11500", reserved: "3000", sold: "5500" };
  const a = Number(inv.available);
  const held = Number(inv.reserved);
  const sold = Number(inv.sold);
  const total = a + held + sold || 1;
  const pct = (v: number) => `${(v / total) * 100}%`;

  return (
    <>
      <p className={styles.ovBig}>{bushelsLabel(a)}</p>
      <p className={styles.ovSub}>
        {live ? `to buy across ${plural(snap.openListings, "listing")}` : "to buy (example)"}
      </p>
      {(held > 0 || sold > 0) && (
        <>
          <div
            className={styles.bar}
            role="img"
            aria-label={`${bushelsLabel(a)} available, ${bushelsLabel(held)} held for buyers, ${bushelsLabel(sold)} sold`}
          >
            <i className={styles.barAvail} style={{ width: pct(a) }} />
            <i className={styles.barRes} style={{ width: pct(held) }} />
            <i className={styles.barSold} style={{ width: pct(sold) }} />
          </div>
          <ul className={styles.ovLegend}>
            <li>
              <i className={`${styles.legendDot} ${styles.dotAvail}`} aria-hidden />
              Available
            </li>
            {held > 0 && (
              <li>
                <i className={`${styles.legendDot} ${styles.dotRes}`} aria-hidden />
                Held for buyers {bushelsLabel(held)}
              </li>
            )}
            {sold > 0 && (
              <li>
                <i className={`${styles.legendDot} ${styles.dotSold}`} aria-hidden />
                Sold {bushelsLabel(sold)}
              </li>
            )}
          </ul>
        </>
      )}
    </>
  );
}

/** Tile 2: the two ways to buy, in plain words. */
function BuyOverlay({ snap }: { snap: Snap }) {
  if (snap === undefined) return <OverlaySkeleton />;

  const top = snap?.listings[0];
  const price = top ? priceLabel(top.pricePerBushel) : "$6.40";

  return (
    <>
      <p className={styles.ovHead}>Two ways to buy</p>
      <ul className={styles.ovRows}>
        <li>
          <span>Buy now</span>
          <b>{price} / bu</b>
        </li>
        <li>
          <span>Make an offer</span>
          <b>You set the price</b>
        </li>
      </ul>
      <p className={styles.ovSub}>{top ? `${top.commodity}, ${top.grade}` : "Example listing"}</p>
    </>
  );
}

/** Tile 3: only real counts that are above zero. */
function TruckOverlay({ snap }: { snap: Snap }) {
  if (snap === undefined) return <OverlaySkeleton />;

  const parts: string[] = [];
  if (snap && snap.carriers > 0) {
    parts.push(plural(snap.carriers, "trucking company", "trucking companies"));
  }
  if (snap && snap.openBids > 0) parts.push(plural(snap.openBids, "open bid"));

  return (
    <p className={styles.ovTruck}>
      <span className={styles.ovTruckIcon} aria-hidden>
        <TruckIcon />
      </span>
      {parts.length > 0 ? parts.join(" · ") : "Truckers bid on every load"}
    </p>
  );
}

function FeatureTiles({ snap }: { snap: Snap }) {
  const liveStock = snap !== null && snap !== undefined && snap.openListings > 0;
  const livePrice = !!snap && snap.listings.length > 0;

  return (
    <div className={styles.tiles}>
      <Tile
        num="01"
        label="Availability snapshot"
        icon={<LeafIcon />}
        title="See what's available at a glance"
        body="Every listing shows how much grain is left to buy, how much a buyer is already holding, and how much has sold. It updates as deals happen, so you're never guessing."
        delay={0}
        photo="/photos/adobestock-276359933.jpeg"
        alt="Golden wheat in the evening light"
        position="60% 40%"
        chip={chipFor(snap, liveStock)}
      >
        <StockOverlay snap={snap} />
      </Tile>
      <Tile
        num="02"
        label="Purchasing options"
        icon={<TagIcon />}
        title="Pay the asking price, or offer less"
        body="Buy at the asking price and your bushels are held while you check out. Or make a lower offer: the seller simply accepts or declines."
        delay={80}
        photo="/photos/adobestock-305407613.jpeg"
        alt="Corn being poured into a truck"
        position="45% 30%"
        chip={chipFor(snap, livePrice)}
      >
        <BuyOverlay snap={snap} />
      </Tile>
      <Tile
        num="03"
        label="Freight quotes"
        icon={<TruckIcon />}
        title="Find a truck after the sale"
        body="Once you've paid, say where the grain is going and trucking companies bid on the haul. Compare quotes and ratings, pick one or use your own. Freight is paid straight to the carrier."
        delay={160}
        photo="/photos/grain-truck.jpg"
        alt="A grain tanker truck parked at a grain elevator"
        position="40% 45%"
      >
        <TruckOverlay snap={snap} />
      </Tile>
    </div>
  );
}

async function LiveTiles() {
  return <FeatureTiles snap={await loadSnapshot()} />;
}

export function Features() {
  return (
    <section id="platform" className={styles.section} aria-labelledby="features-title">
      <div className={styles.container}>
        <Reveal>
          <p className={`${styles.kicker} ${styles.kickerRule}`}>The platform</p>
          <h2 id="features-title" className={styles.platformTitle}>
            From first listing to final payment.
          </h2>
        </Reveal>
        <Suspense fallback={<FeatureTiles snap={undefined} />}>
          <LiveTiles />
        </Suspense>
      </div>
    </section>
  );
}
