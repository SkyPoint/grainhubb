"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import styles from "../marketing.module.css";

interface Screen {
  id: string;
  tab: string;
  url: string;
  title: string;
  body: string;
  alt: string;
}

const SCREENS: Screen[] = [
  {
    id: "farmer",
    tab: "Farmer dashboard",
    url: "grainhubb.com/farmer/dashboard",
    title: "Your listings, offers and orders at a glance.",
    body: "See what is for sale, which offers are waiting for you and which orders have the platform fee paid, with the latest activity right underneath.",
    alt: "The farmer dashboard showing active listings, pending offers, orders and recent activity",
  },
  {
    id: "buyer",
    tab: "Buyer marketplace",
    url: "grainhubb.com/buyer/marketplace",
    title: "Search every listing, then buy or make an offer.",
    body: "Filter by grain type, grade, location, price and amount. Each card shows the seller, what is left and the asking price.",
    alt: "The buyer marketplace with search filters and cards for wheat, corn, soybeans and barley",
  },
  {
    id: "carrier",
    tab: "Carrier dashboard",
    url: "grainhubb.com/transport/dashboard",
    title: "Find loads that need hauling and track your bids.",
    body: "Open loads, the bids you have sent and the loads you won are all in one place, so you always know what to quote next.",
    alt: "The carrier dashboard showing open loads, bids sent, bids won and recent activity",
  },
];

/** Real screens from the app, in both themes. The image that matches the visitor's theme is shown by CSS. */
export function AppScreens() {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent) {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const next = (active + dir + SCREENS.length) % SCREENS.length;
    setActive(next);
    tabRefs.current[next]?.focus();
  }

  const current = SCREENS[active];

  return (
    <div className={styles.screens}>
      <div
        role="tablist"
        aria-label="Choose a screen"
        className={`${styles.tabs} ${styles.screenTabs}`}
        onKeyDown={onKeyDown}
      >
        {SCREENS.map((s, i) => (
          <button
            key={s.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            role="tab"
            id={`screen-tab-${s.id}`}
            type="button"
            aria-selected={i === active}
            aria-controls="screen-panel"
            tabIndex={i === active ? 0 : -1}
            className={`${styles.tab} ${i === active ? styles.tabActive : ""}`}
            onClick={() => setActive(i)}
          >
            {s.tab}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id="screen-panel"
        aria-labelledby={`screen-tab-${current.id}`}
        className={styles.screenPanel}
      >
        <p className={styles.screenCaption}>
          <b>{current.title}</b> {current.body}
        </p>

        <div className={styles.browser}>
          <div className={styles.browserBar} aria-hidden>
            <i />
            <i />
            <i />
            <span>{current.url}</span>
          </div>
          <div className={styles.browserView}>
            {SCREENS.map((s, i) => (
              <div key={s.id} className={styles.shot} data-on={i === active || undefined}>
                <Image
                  src={`/screens/${s.id}-light.webp`}
                  alt={i === active ? s.alt : ""}
                  width={1440}
                  height={900}
                  sizes="(min-width: 1200px) 1136px, 100vw"
                  className={styles.shotLight}
                />
                <Image
                  src={`/screens/${s.id}-dark.webp`}
                  alt=""
                  width={1440}
                  height={900}
                  sizes="(min-width: 1200px) 1136px, 100vw"
                  className={styles.shotDark}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
