import "server-only";
import { after } from "next/server";
import nodemailer, { type Transporter } from "nodemailer";
import { getEnv } from "@/env";
import { db } from "../db";
import { logger } from "../logging/logger";
import { processOutbox, type SendMail } from "../services/notifications";

let transporter: Transporter | undefined;

function getTransporter(): Transporter {
  if (transporter) return transporter;
  const env = getEnv();
  transporter = nodemailer.createTransport({
    host: env.EMAIL_SMTP_HOST,
    port: env.EMAIL_SMTP_PORT,
    secure: env.EMAIL_SMTP_PORT === 465,
    auth: env.EMAIL_SMTP_USER
      ? { user: env.EMAIL_SMTP_USER, pass: env.EMAIL_SMTP_PASSWORD }
      : undefined,
  });
  return transporter;
}

/** SMTP sender used by the outbox worker. */
export const sendMail: SendMail = async (mail) => {
  await getTransporter().sendMail({ from: getEnv().EMAIL_FROM, ...mail });
};

/**
 * Sends queued emails once the current response has finished (Next.js `after`, which Vercel keeps
 * alive with waitUntil), so notifications go out right away without any scheduler. Every server
 * action, the payment webhook and the cron routes call it. Cheap on every request: an empty queue is
 * one query, and rows are claimed with SKIP LOCKED.
 */
export function sendQueuedEmailsSoon(): void {
  try {
    after(async () => {
      try {
        await processOutbox(db, sendMail, { batchSize: 20 });
      } catch (err) {
        logger.error({ err }, "sending queued emails failed");
      }
    });
  } catch (err) {
    // Outside a request (scripts, tests): the cron worker sends them instead.
    logger.debug({ err }, "could not schedule queued emails");
  }
}

/** Signed-in page views flush the queue at most this often per server instance. */
const PAGE_VIEW_INTERVAL_MS = 30_000;
let lastPageViewFlush = 0;

/**
 * Called on signed-in page loads. Vercel's free plan has no every-minute cron, so this is what
 * picks up emails that are waiting for a retry (after an SMTP error, with 1-8 minute backoff) or
 * that were queued outside an action. Throttled, so most page views cost nothing.
 */
export function sendDueEmailsOccasionally(): void {
  const now = Date.now();
  if (now - lastPageViewFlush < PAGE_VIEW_INTERVAL_MS) return;
  lastPageViewFlush = now;
  sendQueuedEmailsSoon();
}
