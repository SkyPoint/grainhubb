import Image from "next/image";
import { Suspense, type ReactNode } from "react";
import styles from "../marketing.module.css";
import { HeroListings, ListingsSkeleton } from "./HeroListings";
import { LeafIcon, ShieldIcon, TagIcon, TruckIcon } from "./icons";
import type { Viewer } from "../viewer";
import { JoinButtons } from "./JoinButtons";

const STATS: { title: string; caption: string; icon: ReactNode }[] = [
  { title: "Up-to-date stock", caption: "Stocks updated instanly", icon: <LeafIcon /> },
  {
    title: "Buy or make an offer",
    caption: "Pay asked price or bid lower",
    icon: <TagIcon />,
  },
  { title: "Truckers bid to haul", caption: "Pick the quote you like", icon: <TruckIcon /> },
  { title: "Safe payments", caption: "Checked before an order paid", icon: <ShieldIcon /> },
];

export function Hero({ viewer }: { viewer: Viewer }) {
  return (
    <section className={styles.hero} aria-labelledby="hero-title">
      <Image
        src="/photos/photo-3.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className={styles.heroBg}
      />
      <div className={styles.heroShade} aria-hidden />

      <div className={`${styles.container} ${styles.heroMain}`}>
        <div className={styles.heroCopy}>
          <p className={styles.tagline}>
            Buy <i aria-hidden /> Sell <i aria-hidden /> Ship
          </p>
          <h1 id="hero-title" className={styles.display}>
            The smarter way to trade <span>grain.</span>
          </h1>
          <p className={styles.lead}>
            GrainHubb connects farmers, buyers and trucking companies. Farmers list their grain,
            buyers purchase it or make an offer, and truckers bid to haul it.
          </p>
          <JoinButtons labelId="join-label" viewer={viewer} />
        </div>

        <div className={styles.heroCard}>
          <Suspense fallback={<ListingsSkeleton />}>
            <HeroListings />
          </Suspense>
        </div>
      </div>

      <ul className={`${styles.container} ${styles.heroStats}`} aria-label="Platform highlights">
        {STATS.map((s) => (
          <li key={s.title}>
            <span className={styles.statIcon} aria-hidden>
              {s.icon}
            </span>
            <div>
              <b>{s.title}</b>
              <span>{s.caption}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
