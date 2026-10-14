import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { getEnv } from "@/env";
import type { SendMail } from "../services/notifications";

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
