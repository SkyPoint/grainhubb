import Image from "next/image";
import { Suspense } from "react";
import styles from "../marketing.module.css";
import type { Viewer } from "../viewer";
import { CheckCircleIcon, TagIcon, TruckIcon } from "./icons";
import { HeroTicker, TickerFallback } from "./HeroTicker";
import { HeroVideo } from "./HeroVideo";
import { JoinButtons } from "./JoinButtons";

/** One deal, start to finish: what happens on GrainHubb in three notifications. */
const DEAL = [
  { icon: <TagIcon />, title: "New offer received", sub: "4,000 bu Corn at $4.80/bu", time: "now" },
  {
    icon: <CheckCircleIcon />,
    title: "Offer accepted · Platform fee paid",
    sub: "Order GH-1042 · Grain value: $19,200",
    time: "2 min",
  },
  {
    icon: <TruckIcon />,
    title: "Carrier selected",
    sub: "Heartland Freight · $1,250 quote",
    time: "5 min",
  },
];

/**
 * Cinematic hero: the field footage fills the screen, the title sits low on the left like a film
 * title, and live prices run along the bottom instead of a card covering the video.
 */
export function Hero({ viewer }: { viewer: Viewer }) {
  return (
    <section className={styles.hero} aria-labelledby="hero-title">
      {/* Still frame: shown to visitors who prefer reduced motion, and while the video loads. */}
      <Image
        src="/video/hero-poster.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className={styles.heroBg}
      />
      {/* The client's footage, looping with a dissolve. Web encodes of the 4K original (82 MB):
          1080p for wider screens, 720p for phones. */}
      <HeroVideo
        src="/video/hero-1080.mp4"
        smallSrc="/video/hero-720.mp4"
        poster="/video/hero-poster.webp"
        className={styles.heroVideo}
      />
      <div className={styles.heroShade} aria-hidden />

      <div className={`${styles.container} ${styles.heroMain}`}>
        <div className={styles.heroCopy}>
          <p className={styles.heroPill}>
            <span className={styles.liveDot} aria-hidden />
            Farmers · Buyers · Carriers
          </p>
          <h1 id="hero-title" className={styles.heroTitle}>
            {/* Always exactly two lines; the size follows the width of the text column. */}
            <span className={styles.titleLine}>The smarter way</span>{" "}
            <span className={styles.titleLine}>
              to trade{" "}
              <span className={styles.heroAccent}>
                grain.
                <svg viewBox="0 0 220 24" preserveAspectRatio="none" aria-hidden>
                  <path d="M4 17 C 60 5, 150 4, 216 13" />
                </svg>
              </span>
            </span>
          </h1>
          <p className={styles.heroLead}>
            Farmers list. Buyers purchase or make an offer. Truckers bid to haul it.
          </p>
          <JoinButtons labelId="join-label" viewer={viewer} variant="hero" />
        </div>

        <aside className={styles.deal} aria-label="Example of a deal on GrainHubb">
          <p className={styles.dealLabel}>A deal, start to finish</p>
          <ol className={styles.dealList}>
            {DEAL.map((d, i) => (
              <li key={d.title} style={{ ["--i" as string]: i }}>
                <span className={styles.dealIcon} aria-hidden>
                  {d.icon}
                </span>
                <span className={styles.dealText}>
                  <b>{d.title}</b>
                  <span>{d.sub}</span>
                </span>
                <time className={styles.dealTime}>{d.time}</time>
              </li>
            ))}
          </ol>
        </aside>
      </div>

      <Suspense fallback={<TickerFallback />}>
        <HeroTicker />
      </Suspense>
    </section>
  );
}
