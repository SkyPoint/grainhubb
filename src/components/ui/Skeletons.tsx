import type { CSSProperties } from "react";
import styles from "./skeleton.module.css";

/** A single shimmering placeholder. Size it with width/height (numbers are px). */
export function Bone({
  w = "100%",
  h = 14,
  r,
  style,
}: {
  w?: number | string;
  h?: number | string;
  r?: number;
  style?: CSSProperties;
}) {
  return (
    <span className={styles.bone} style={{ width: w, height: h, borderRadius: r, ...style }} />
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.frame} role="status" aria-busy="true" aria-live="polite">
      <span className={styles.srOnly}>Loading…</span>
      <div aria-hidden>{children}</div>
    </div>
  );
}

function Heading() {
  return (
    <div className={styles.heading}>
      <Bone w={110} h={12} />
      <Bone w={240} h={30} r={8} />
      <Bone w={340} h={14} />
    </div>
  );
}

/** Welcome banner, stat cards and an activity list: mirrors the role dashboards. */
export function DashboardSkeleton() {
  return (
    <Frame>
      <div className={styles.banner}>
        <div className={styles.stack}>
          <Bone w={150} h={12} />
          <Bone w={260} h={30} r={8} />
          <Bone w={320} h={14} />
        </div>
        <div className={styles.row}>
          <Bone w={130} h={44} r={22} />
          <Bone w={120} h={44} r={22} />
        </div>
      </div>
      <div className={styles.stats}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={styles.card}>
            <Bone w={44} h={44} r={14} />
            <div className={styles.stack}>
              <Bone w={48} h={24} r={6} />
              <Bone w={110} h={12} />
            </div>
          </div>
        ))}
      </div>
      <div className={styles.panel}>
        <Bone w={150} h={18} />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={styles.feedRow}>
            <Bone w={10} h={10} r={5} />
            <div className={styles.stack} style={{ flex: 1 }}>
              <Bone w="46%" h={14} />
              <Bone w="30%" h={12} />
            </div>
            <Bone w={70} h={12} />
          </div>
        ))}
      </div>
    </Frame>
  );
}

/** Page heading, a filter bar and table rows: for lists, tables and the marketplace. */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Frame>
      <Heading />
      <div className={styles.filters}>
        <Bone w={220} h={40} r={10} />
        <Bone w={150} h={40} r={10} />
        <Bone w={150} h={40} r={10} />
        <Bone w={96} h={40} r={10} style={{ marginLeft: "auto" }} />
      </div>
      <div className={styles.table}>
        <div className={styles.tableHead}>
          {[22, 18, 14, 16, 12].map((w, i) => (
            <Bone key={i} w={`${w}%`} h={12} />
          ))}
        </div>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={styles.tableRow}>
            {[24, 18, 12, 16, 10].map((w, j) => (
              <Bone key={j} w={`${w}%`} h={14} />
            ))}
          </div>
        ))}
      </div>
    </Frame>
  );
}

/** Heading plus a main card and a side card: for a single listing, order or bid. */
export function DetailSkeleton() {
  return (
    <Frame>
      <Heading />
      <div className={styles.detail}>
        <div className={styles.panel}>
          <Bone w={180} h={18} />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={styles.kv}>
              <Bone w={110} h={12} />
              <Bone w="38%" h={14} />
            </div>
          ))}
        </div>
        <div className={styles.panel}>
          <Bone w={140} h={18} />
          <Bone w="100%" h={12} />
          <Bone w="85%" h={12} />
          <Bone w="100%" h={44} r={22} style={{ marginTop: 8 }} />
        </div>
      </div>
    </Frame>
  );
}

/** Placeholder shaped like the public website: top bar, hero copy, listings card and highlight row. */
export function WebsiteSkeleton() {
  return (
    <div className={styles.site}>
      <Frame>
        <div className={styles.siteNav}>
          <Bone w={64} h={44} r={10} />
          <div className={styles.siteLinks}>
            {[70, 96, 84, 80, 40].map((w, i) => (
              <Bone key={i} w={w} h={12} />
            ))}
          </div>
          <div className={styles.row} style={{ justifyContent: "flex-end" }}>
            <Bone w={38} h={38} r={19} />
            <Bone w={96} h={38} r={19} />
          </div>
        </div>
        <div className={styles.siteHero}>
          <div className={styles.stack} style={{ gap: 16 }}>
            <Bone w={150} h={12} />
            <Bone w="88%" h={44} r={10} />
            <Bone w="62%" h={44} r={10} />
            <Bone w="82%" h={14} style={{ marginTop: 8 }} />
            <Bone w="76%" h={14} />
            <Bone w="58%" h={14} />
            <Bone w={120} h={12} style={{ marginTop: 14 }} />
            <div className={styles.row}>
              <Bone w={120} h={48} r={24} />
              <Bone w={120} h={48} r={24} />
              <Bone w={120} h={48} r={24} />
            </div>
          </div>
          <div className={styles.siteCard}>
            <Bone w="55%" h={12} />
            {[0, 1].map((i) => (
              <div key={i} className={styles.feedRow}>
                <Bone w={52} h={52} r={10} />
                <div className={styles.stack} style={{ flex: 1 }}>
                  <Bone w="50%" h={14} />
                  <Bone w="70%" h={11} />
                </div>
                <Bone w={56} h={18} />
              </div>
            ))}
            <Bone w="100%" h={52} r={12} />
          </div>
        </div>
        <div className={styles.siteStats}>
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={styles.row}
              style={{ flexWrap: "nowrap", alignItems: "center" }}
            >
              <Bone w={40} h={40} r={20} />
              <div className={styles.stack} style={{ flex: 1, gap: 8 }}>
                <Bone w="70%" h={13} />
                <Bone w="90%" h={11} />
              </div>
            </div>
          ))}
        </div>
      </Frame>
    </div>
  );
}

/** Centred card placeholder for the sign-in and sign-up pages. */
/**
 * Shown inside the sign-in / sign-up panel (under its top bar, beside the photo) while the page
 * checks the session. Sized like the form, not the screen: a full-height skeleton made the panel
 * taller than the window and everything jumped when the form replaced it.
 */
export function AuthSkeleton() {
  return (
    <div className={styles.authPanel}>
      <Frame>
        <div className={styles.authInner}>
          <Bone w={56} h={40} r={8} />
          <Bone w="50%" h={30} r={8} />
          <Bone w="70%" h={14} />
          <Bone w="100%" h={48} r={12} style={{ marginTop: 12 }} />
          <Bone w="100%" h={48} r={12} />
          <Bone w="100%" h={48} r={12} />
        </div>
      </Frame>
    </div>
  );
}
