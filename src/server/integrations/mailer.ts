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
 * Sends queued emails once the current response has finished, so notifications go out right away
 * instead of waiting for the send-emails cron (which stays as the retry path). Cheap to call on
 * every request: an empty queue is one query, and rows are claimed with SKIP LOCKED.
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
