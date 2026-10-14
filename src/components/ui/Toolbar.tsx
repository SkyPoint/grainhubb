"use client";

import type { ReactNode } from "react";
import { ConfigProvider } from "antd";
import styles from "./toolbar.module.css";

/** Filter row above a table: a count and the filters, all at one consistent control height. */
export function Toolbar({
  count,
  noun,
  children,
}: {
  count?: number;
  noun?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.bar} role="search">
      {count !== undefined && (
        <span className={styles.count}>
          <b>{count.toLocaleString("en-US")}</b> {noun ? `${noun} ` : ""}in total
        </span>
      )}
      <ConfigProvider theme={{ token: { controlHeight: 42, borderRadius: 12 } }}>
        <div className={styles.filters}>{children}</div>
      </ConfigProvider>
    </div>
  );
}
