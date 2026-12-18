"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Button, ConfigProvider, Input } from "antd";
import { ArrowRightIcon } from "@/components/ui/icons";
import { resendCodeAction, verifyCodeAction } from "../actions";
import styles from "./auth-form.module.css";

const RESEND_SECONDS = 30;

function safeCallback(url: string | null): string | null {
  // Only same-site relative paths (prevents open redirects).
  return url && url.startsWith("/") && !url.startsWith("//") ? url : null;
}

/** Second sign-in step: the 6-digit code that was emailed after the password was accepted. */
export function TwoFactorForm({
  challengeId: initialId,
  email,
  onBack,
}: {
  challengeId: string;
  email: string;
  onBack: () => void;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [challengeId, setChallengeId] = useState(initialId);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [wait, setWait] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function submit(value: string) {
    if (!/^\d{6}$/.test(value)) return;
    setLoading(true);
    setError(null);
    const result = await verifyCodeAction({ challengeId, code: value });
    if (result.ok) {
      router.replace(safeCallback(params.get("callbackUrl")) ?? result.data.redirectTo);
      router.refresh();
      return;
    }
    setLoading(false);
    setCode("");
    setError(result.fieldErrors?.code ?? result.error);
  }

  async function resend() {
    setError(null);
    setNotice(null);
    const result = await resendCodeAction({ challengeId });
    if (result.ok) {
      setChallengeId(result.data.challengeId);
      setNotice("A new code is on its way.");
      setWait(RESEND_SECONDS);
    } else {
      setError(result.error);
    }
  }

  return (
    <div className={styles.wrap}>
      <h1 className={styles.title}>Check your email</h1>
      <p className={styles.lead}>
        We sent a 6-digit sign-in code to <b>{email}</b>. It expires in 10 minutes.
      </p>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      {notice && <Alert type="success" showIcon title={notice} style={{ marginBottom: 16 }} />}
      <ConfigProvider theme={{ token: { controlHeight: 52 } }}>
        <div style={{ marginBottom: 20 }}>
          <Input.OTP
            length={6}
            size="large"
            value={code}
            disabled={loading}
            autoFocus
            inputMode="numeric"
            aria-label="Sign-in code"
            onChange={(v) => {
              setCode(v);
              if (v.length === 6) void submit(v);
            }}
          />
        </div>
        <Button
          type="primary"
          size="large"
          block
          loading={loading}
          disabled={code.length !== 6}
          onClick={() => submit(code)}
        >
          <span className={styles.cta}>
            Verify and sign in
            <ArrowRightIcon />
          </span>
        </Button>
      </ConfigProvider>
      <p className={styles.forgot} style={{ marginTop: 16, textAlign: "center" }}>
        <Button type="link" disabled={wait > 0 || loading} onClick={resend}>
          {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
        </Button>
        <Button type="link" onClick={onBack}>
          Use a different account
        </Button>
      </p>
    </div>
  );
}
