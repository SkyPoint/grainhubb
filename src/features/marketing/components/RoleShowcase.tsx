"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import styles from "../marketing.module.css";

interface Row {
  label: string;
  value: string;
  tone?: "leaf" | "grain" | "ink";
}

interface RoleDemo {
  id: string;
  tab: string;
  title: string;
  body: string;
  points: string[];
  screen: string;
  rows: Row[];
  cta: string;
  join: string;
  photo: string;
  photoAlt: string;
  position: string;
}

const ROLES: RoleDemo[] = [
  {
    id: "farmer",
    tab: "Farmers",
    title: "List your grain, name your price, and choose which offers to accept.",
    body: "Post what you have: type, grade, amount, asking price, location and when it can be picked up. Buyers can pay your price or send an offer, and you accept or decline.",
    points: [
      "Change or cancel a listing while you manage the sale",
      "See offers and fee-paid orders in one place",
      "Build a rating from buyers' reviews",
    ],
    screen: "My listings",
    rows: [
      { label: "Hard Red Winter Wheat · No. 2", value: "Active", tone: "leaf" },
      { label: "Offer: 4,000 bu at $6.10", value: "Waiting for you", tone: "grain" },
      { label: "Your latest order", value: "Platform fee paid", tone: "ink" },
    ],
    cta: "Join as a farmer",
    join: "farmer",
    photo: "/photos/adobestock-276359933.jpeg",
    photoAlt: "Golden wheat in the evening light",
    position: "60% 50%",
  },
  {
    id: "buyer",
    tab: "Buyers",
    title: "Browse available grain and buy it, or offer a lower price.",
    body: "Filter by type, grade, location, price and amount. Buy all or part of a listing at the asking price, or send an offer the seller can accept.",
    points: [
      "Your bushels are held while you check out",
      "See your total before you pay",
      "Pick a carrier after you buy, or bring your own",
    ],
    screen: "Marketplace",
    rows: [
      { label: "Corn · No. 2 Yellow · 12,000 bu", value: "$4.85/bu", tone: "ink" },
      { label: "Soybeans · No. 1 · 6,500 bu", value: "$11.20/bu", tone: "ink" },
      { label: "Your offer on Corn", value: "Waiting for seller", tone: "grain" },
    ],
    cta: "Join as a buyer",
    join: "buyer",
    photo: "/photos/adobestock-305407613.jpeg",
    photoAlt: "Corn being poured into a truck",
    position: "50% 40%",
  },
  {
    id: "carrier",
    tab: "Carriers",
    title: "Find loads that need hauling and send your quote.",
    body: "See loads with the platform fee paid, with their pickup and delivery points, and quote the haul. The buyer sees your quote next to your company rating.",
    points: [
      "Bid on available loads from one list",
      "Keep track of your bids and the loads you won",
      "Earn ratings that help buyers choose you",
    ],
    screen: "Available loads",
    rows: [
      { label: "Wheat · 8,000 bu · Salina, KS to Wichita, KS", value: "Open", tone: "leaf" },
      { label: "Your bid: $1,250", value: "Sent", tone: "grain" },
      { label: "Awarded load", value: "You won it", tone: "ink" },
    ],
    cta: "Join as a carrier",
    join: "carrier",
    photo: "/photos/truck-getting-filled-with-grain.jpg",
    photoAlt: "Grain being loaded into a truck in the field",
    position: "30% 60%",
  },
];

/** `buyerRows` are real listings; without them the buyer tab shows an example screen. */
export function RoleShowcase({ buyerRows }: { buyerRows?: Row[] }) {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent) {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const next = (active + dir + ROLES.length) % ROLES.length;
    setActive(next);
    tabRefs.current[next]?.focus();
  }

  const base = ROLES[active];
  const live = base.id === "buyer" && !!buyerRows;
  const role = live ? { ...base, rows: buyerRows } : base;

  return (
    <div className={styles.showcase}>
      <div role="tablist" aria-label="Choose a role" className={styles.tabs} onKeyDown={onKeyDown}>
        {ROLES.map((r, i) => (
          <button
            key={r.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            role="tab"
            id={`tab-${r.id}`}
            type="button"
            aria-selected={i === active}
            aria-controls={`panel-${r.id}`}
            tabIndex={i === active ? 0 : -1}
            className={`${styles.tab} ${i === active ? styles.tabActive : ""}`}
            onClick={() => setActive(i)}
          >
            {r.tab}
          </button>
        ))}
      </div>

      <div
        key={role.id}
        role="tabpanel"
        id={`panel-${role.id}`}
        aria-labelledby={`tab-${role.id}`}
        className={styles.tabPanel}
      >
        <div className={styles.tabCopy}>
          <h3>{role.title}</h3>
          <p>{role.body}</p>
          <ul className={styles.checks}>
            {role.points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <Link
            href={`/register?role=${role.join}`}
            className={`${styles.btn} ${styles.btnForest}`}
          >
            {role.cta}
          </Link>
        </div>

        <figure className={styles.roleVisual}>
          <Image
            src={role.photo}
            alt={role.photoAlt}
            fill
            sizes="(max-width: 899px) 100vw, 560px"
            className={styles.rolePhoto}
            style={{ objectPosition: role.position }}
          />
          <figcaption className={styles.roleChip}>
            {live ? "Live from the marketplace" : "Example screen"}
          </figcaption>
          <div className={styles.roleGlass}>
            <p className={styles.roleGlassHead}>{role.screen}</p>
            <ul>
              {role.rows.map((row) => (
                <li key={row.label}>
                  <span>{row.label}</span>
                  <b className={styles[`pill_${row.tone ?? "ink"}`]}>{row.value}</b>
                </li>
              ))}
            </ul>
          </div>
        </figure>
      </div>
    </div>
  );
}
