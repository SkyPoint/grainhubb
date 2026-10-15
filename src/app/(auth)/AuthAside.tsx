"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { LeafIcon, ShieldIcon, StarIcon, TagIcon, TruckIcon } from "@/components/ui/icons";
import styles from "./auth.module.css";

interface Copy {
  photo: string;
  position: string;
  headline: ReactNode;
  text: string;
  benefits: { icon: ReactNode; title: string; text: string }[];
}

const LOGIN: Copy = {
  photo: "/photos/photo-1.webp",
  position: "30% 50%",
  headline: (
    <>
      The smarter way to trade <span>grain.</span>
    </>
  ),
  text: "Farmers list grain, buyers purchase it or make an offer, and truckers bid to haul it, all in one marketplace.",
  benefits: [
    { icon: <LeafIcon />, title: "One marketplace", text: "Farmers, buyers and truckers together" },
    { icon: <ShieldIcon />, title: "Safe payments", text: "Every payment is checked" },
    { icon: <TruckIcon />, title: "Faster hauling", text: "Truckers bid on every load" },
  ],
};

const REGISTER: Copy = {
  photo: "/photos/grain-hero.webp",
  position: "60% 50%",
  headline: (
    <>
      Join the marketplace for <span>grain.</span>
    </>
  ),
  text: "Create your account and start listing, buying or hauling in a few minutes.",
  benefits: [
    { icon: <TagIcon />, title: "Fair prices", text: "Buy at the asking price or make an offer" },
    { icon: <StarIcon />, title: "Honest ratings", text: "Reviews come from paid orders" },
    { icon: <TruckIcon />, title: "Easy hauling", text: "Compare quotes from truckers" },
  ],
};

/** The photo panel beside the form. Its copy follows the page: sign in or sign up. */
export function AuthAside() {
  const copy = usePathname().startsWith("/register") ? REGISTER : LOGIN;
  return (
    <aside className={styles.aside}>
      <Image
        key={copy.photo}
        src={copy.photo}
        alt=""
        fill
        priority
        sizes="(min-width: 992px) 45vw, 0px"
        className={styles.asideImg}
        style={{ objectPosition: copy.position }}
      />
      <div className={styles.asideShade} aria-hidden />
      <div className={styles.asideContent}>
        <div>
          <Link href="/" aria-label="GrainHubb home">
            <Image
              src="/brand/logo-on-dark.png"
              unoptimized
              alt="GrainHubb"
              width={132}
              height={84}
              priority
            />
          </Link>
          <p className={styles.tagline}>Buy · Sell · Ship</p>
        </div>

        <div className={styles.asideCopy}>
          <h2 className={styles.headline}>{copy.headline}</h2>
          <p className={styles.lede}>{copy.text}</p>
        </div>

        <ul className={styles.benefits}>
          {copy.benefits.map((b) => (
            <li key={b.title}>
              <span className={styles.benefitIcon} aria-hidden>
                {b.icon}
              </span>
              <span>
                <b>{b.title}</b>
                <small>{b.text}</small>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
