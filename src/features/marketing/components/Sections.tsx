import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { HashLink } from "@/components/ui/HashLink";
import styles from "../marketing.module.css";
import { loadSnapshot } from "../data";
import { perUnit } from "@/lib/domain/units";
import { formatQtyFor } from "@/lib/format";
import { priceLabel } from "../format";
import { CardIcon, ListIcon, TagIcon, UserIcon } from "./icons";
import { ROLE_DASHBOARD_LABEL, ROLE_HOME } from "@/lib/permissions/roles";
import type { Viewer } from "../viewer";
import { AppScreens } from "./AppScreens";
import { FaqItem } from "./FaqItem";
import { JoinButtons } from "./JoinButtons";
import { Reveal } from "./Reveal";
import { RoleShowcase } from "./RoleShowcase";

export function ProblemSolution() {
  return (
    <section className={`${styles.section} ${styles.problem}`} aria-labelledby="problem-title">
      <Image
        src="/photos/adobestock-296640317.jpeg"
        alt=""
        fill
        sizes="100vw"
        className={styles.problemBg}
      />
      <div className={styles.problemShade} aria-hidden />
      <div className={`${styles.container} ${styles.problemInner}`}>
        <Reveal>
          <p className={`${styles.kicker} ${styles.kickerLight}`}>The problem</p>
          <h2 id="problem-title" className={`${styles.h2} ${styles.h2Light}`}>
            Selling grain shouldn&apos;t take a week of phone calls.
          </h2>
        </Reveal>
        <div className={styles.versus}>
          <Reveal className={styles.before}>
            <h3>Without a shared marketplace</h3>
            <ul>
              <li>Buyers and sellers find each other by phone and word of mouth</li>
              <li>The same load of grain gets promised to two people</li>
              <li>Prices and amounts live in texts and notebooks</li>
              <li>Finding a truck is a whole new scramble after the deal</li>
            </ul>
          </Reveal>
          <Reveal delay={90} className={styles.after}>
            <h3>With GrainHubb</h3>
            <ul>
              <li>One place to browse grain by type, grade, amount and price</li>
              <li>When a deal is made, those bushels are set aside so no one else can buy them</li>
              <li>Offers, orders and payments are kept in one place</li>
              <li>Truckers send quotes, and buyers choose with ratings in view</li>
            </ul>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

export function InsideApp() {
  return (
    <section
      id="inside"
      className={`${styles.section} ${styles.sectionTint}`}
      aria-labelledby="inside-title"
    >
      <div className={styles.container}>
        <Reveal>
          <p className={styles.kicker}>Inside the app</p>
          <h2 id="inside-title" className={styles.h2}>
            See what you&apos;ll be working with.
          </h2>
        </Reveal>
        <Reveal delay={80}>
          <AppScreens />
        </Reveal>
      </div>
    </section>
  );
}

const STEPS: { n: string; title: string; body: string; icon: ReactNode }[] = [
  {
    n: "Step 1",
    title: "Create your account",
    body: "Sign up as a farmer, a buyer or a trucking company.",
    icon: <UserIcon />,
  },
  {
    n: "Step 2",
    title: "List or browse",
    body: "Farmers post grain, buyers search the marketplace, and truckers see loads to haul.",
    icon: <ListIcon />,
  },
  {
    n: "Step 3",
    title: "Buy or make an offer",
    body: "Pay the asking price, or send an offer the seller can accept.",
    icon: <TagIcon />,
  },
  {
    n: "Step 4",
    title: "Pay, then pick a truck",
    body: "Check out for the grain, tell carriers where it's going, then pick a quote or use your own truck.",
    icon: <CardIcon />,
  },
];

export function HowItWorks() {
  return (
    <section id="how" className={`${styles.section} ${styles.how}`} aria-labelledby="how-title">
      <Image
        src="/photos/grainhubb-grain-photo-1.jpeg"
        alt=""
        fill
        sizes="100vw"
        className={styles.howBg}
      />
      <div className={styles.howShade} aria-hidden />
      <div className={`${styles.container} ${styles.howInner}`}>
        <Reveal>
          <p className={`${styles.kicker} ${styles.kickerLight}`}>How it works</p>
          <h2 id="how-title" className={`${styles.h2} ${styles.h2Light}`}>
            Four steps from field to checkout.
          </h2>
        </Reveal>
        <ol className={styles.steps}>
          {STEPS.map((s, i) => (
            <li key={s.n}>
              <Reveal delay={i * 80}>
                <span className={styles.stepIcon}>{s.icon}</span>
                <span className={styles.stepNum}>{s.n}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** The buyer tab shows the real marketplace; the farmer and carrier tabs show private screens. */
async function LiveRoleShowcase() {
  const snap = await loadSnapshot();
  const rows = snap?.listings.map((l) => ({
    label: `${l.commodity} · ${l.grade} · ${formatQtyFor(l.commodity, l.availableBushels)}`,
    value: `${priceLabel(l.pricePerBushel)}/${perUnit(l.commodity)}`,
    tone: "ink" as const,
  }));
  return <RoleShowcase buyerRows={rows && rows.length > 0 ? rows : undefined} />;
}

export function Roles() {
  return (
    <section id="roles" className={styles.section} aria-labelledby="roles-title">
      <div className={styles.container}>
        <Reveal>
          <p className={styles.kicker}>Who it&apos;s for</p>
          <h2 id="roles-title" className={styles.h2}>
            One marketplace, three ways in.
          </h2>
        </Reveal>
        <Reveal delay={80}>
          <Suspense fallback={<RoleShowcase />}>
            <LiveRoleShowcase />
          </Suspense>
        </Reveal>
      </div>
    </section>
  );
}

export function OurStory() {
  return (
    <section id="story" className={styles.section} aria-labelledby="story-title">
      <div className={styles.container}>
        <Reveal>
          <p className={styles.kicker}>Our Story</p>
          <h2 id="story-title" className={styles.h2}>
            Built from the industry. Built for the industry.
          </h2>
        </Reveal>
        <Reveal delay={80}>
          <div className={styles.storyBody}>
            <p>
              GrainHubb was founded on a simple belief: the agricultural commodity industry needs
              better ways to connect.
            </p>
            <p>
              After years of firsthand experience in grain marketing and transportation, I saw an
              opportunity to bring producers, buyers, brokers, sellers, and trucking companies
              closer together. Too often, these parts of the industry operate separately, making it
              harder to find competitive markets, reliable supply, and dependable transportation.
            </p>
            <p>I started GrainHubb to help change that.</p>
            <p>
              GrainHubb is an online marketplace designed to bring the agricultural commodity
              industry together in one place. Our goal is to make it easier to market commodities,
              discover new business opportunities, connect with buyers and sellers, and find
              transportation solutions.
            </p>
            <p>
              We believe better connections create better opportunities. By bringing more
              participants and resources into one marketplace, GrainHubb aims to expand market
              access, encourage competition, and simplify the way agricultural commodities are
              bought, sold, and moved.
            </p>
            <p>
              Our vision is to build more than a marketplace. It&apos;s to create a central resource
              for the agricultural commodity industry, built around the people, relationships, and
              businesses that keep it moving.
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

const FAQS = [
  {
    q: "What is GrainHubb?",
    a: "A marketplace where farmers list grain for sale, buyers purchase it or make offers, and trucking companies bid to haul it.",
  },
  {
    q: "Who can sign up?",
    a: "Farmers and sellers, buyers, and trucking companies can create an account themselves. Administrator accounts are set up by the GrainHubb team.",
  },
  {
    q: "How does buying work?",
    a: "Choose a listing and buy all or part of what's available at the asking price, or make an offer below it. At the asking price, your bushels are held while you check out. If the order isn't paid in time, they go back on sale.",
  },
  {
    q: "Can sellers negotiate?",
    a: "Buyers can send offers, and sellers accept or decline them. There are no counteroffers.",
  },
  {
    q: "How is trucking handled?",
    a: "After you buy, you tell us where the grain is going and trucking companies bid on the haul. You can choose one of the bids, and that choice is final. Freight is paid straight to the carrier and isn't part of the GrainHubb checkout. If you have your own carrier, just skip it.",
  },
  {
    q: "Does GrainHubb track deliveries?",
    a: "No. GrainHubb handles the purchase and the choice of carrier. Delivery tracking and dispute handling are not part of the platform.",
  },
  {
    q: "What does it cost?",
    a: "Farmers and grain listings are free. Buyers pay GrainHubb a small transaction fee per short ton purchased, shown before you pay, and a monthly buyer subscription lowers that fee. Transportation companies have one monthly subscription. Founding buyers and transportation companies get their first months free. The grain itself is paid for directly between you and the seller, who sends you an invoice.",
  },
];

export function Faq() {
  return (
    <section
      id="faq"
      className={`${styles.section} ${styles.sectionTint}`}
      aria-labelledby="faq-title"
    >
      <div className={`${styles.container} ${styles.faqGrid}`}>
        <Reveal className={styles.faqAside}>
          <p className={styles.kicker}>FAQ</p>
          <h2 id="faq-title" className={styles.h2}>
            Straight answers.
          </h2>
          <p>
            What GrainHubb does, what it doesn&apos;t, and how buying, offers and trucking work.
          </p>
          <Link href="/register" className={`${styles.btn} ${styles.btnForest}`}>
            Create an account
          </Link>
        </Reveal>
        <div className={styles.faqList}>
          {FAQS.map((f) => (
            <FaqItem key={f.q} q={f.q} a={f.a} />
          ))}
        </div>
      </div>
    </section>
  );
}

export function FinalCta({ viewer }: { viewer: Viewer }) {
  return (
    <section className={styles.finalCta} aria-labelledby="cta-title">
      <Image
        src="/photos/truck-with-grain-at-sunset.jpg"
        alt=""
        fill
        sizes="100vw"
        className={styles.ctaBg}
      />
      <div className={styles.ctaShade} aria-hidden />
      <div className={`${styles.container} ${styles.ctaInner}`}>
        <Reveal>
          <h2 id="cta-title" className={`${styles.h2} ${styles.h2Light}`}>
            Ready to move your grain?
          </h2>
          <p className={styles.lead}>It takes a few minutes to set up your account.</p>
          <JoinButtons labelId="cta-join-label" viewer={viewer} />
        </Reveal>
      </div>
    </section>
  );
}

const FOOTER_COLS = [
  {
    title: "Explore",
    links: [
      { href: "#platform", label: "Platform" },
      { href: "#how", label: "How it works" },
      { href: "#roles", label: "Who it's for" },
      { href: "#story", label: "Our story" },
      { href: "#faq", label: "FAQ" },
    ],
  },
  {
    title: "Join as a",
    links: [
      { href: "/register?role=farmer", label: "Farmer" },
      { href: "/register?role=buyer", label: "Buyer" },
      { href: "/register?role=carrier", label: "Trucking company" },
    ],
  },
];

/** Account links depend on whether the visitor is signed in. */
function accountColumn(viewer: Viewer) {
  return {
    title: "Your account",
    links: viewer
      ? [{ href: ROLE_HOME[viewer.role], label: ROLE_DASHBOARD_LABEL[viewer.role] }]
      : [
          { href: "/login", label: "Sign in" },
          { href: "/register", label: "Create an account" },
        ],
  };
}

export function MarketingFooter({ viewer }: { viewer: Viewer }) {
  return (
    <footer className={styles.footer}>
      <Image
        src="/photos/adobestock-276359933.jpeg"
        alt=""
        fill
        sizes="100vw"
        className={styles.footerBg}
      />
      <div className={styles.footerShade} aria-hidden />
      <div className={`${styles.container} ${styles.footerMain}`}>
        <div className={styles.footerBrand}>
          <Link href="/" aria-label="GrainHubb home">
            <Image
              src="/brand/logo-white-trim.png"
              unoptimized
              alt="GrainHubb"
              width={219}
              height={140}
            />
          </Link>
          <p className={styles.footerTag}>Buy &bull; Sell &bull; Ship</p>
          <p className={styles.footerBlurb}>
            One marketplace where farmers list their grain, buyers purchase it, and trucking
            companies bid to haul it.
          </p>
        </div>
        <nav aria-label="Footer" className={styles.footerCols}>
          {[...FOOTER_COLS, accountColumn(viewer)].map((col) => (
            <div key={col.title} className={styles.footerCol}>
              <h3>{col.title}</h3>
              <ul>
                {col.links.map((l) => (
                  <li key={l.href}>
                    {l.href.startsWith("#") ? (
                      <HashLink href={l.href as `#${string}`}>{l.label}</HashLink>
                    ) : (
                      <Link href={l.href}>{l.label}</Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <div className={`${styles.container} ${styles.footerBottom}`}>
        <span>&copy; {new Date().getFullYear()} GrainHubb</span>
        <nav aria-label="Legal" className={styles.legalLinks}>
          <Link href="/terms">Terms &amp; Conditions</Link>
          <Link href="/privacy">Privacy Policy</Link>
        </nav>
        <p className={styles.credit}>
          <span>Platform Designed &amp; Developed by</span>
          <a
            href="https://skypnt.com/"
            target="_blank"
            rel="noopener"
            title="SkyPoint Studios – Custom Web Design & Software Development"
          >
            SkyPoint Studios
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M7 17L17 7" />
              <path d="M7 7H17V17" />
            </svg>
          </a>
        </p>
        <HashLink href="#main" className={styles.toTop}>
          Back to top <span aria-hidden>&uarr;</span>
        </HashLink>
      </div>
    </footer>
  );
}
