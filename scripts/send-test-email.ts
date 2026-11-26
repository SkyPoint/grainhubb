import "dotenv/config";
import nodemailer from "nodemailer";
import { renderEmail } from "../src/lib/email/templates";

async function main() {
  const to = process.argv[2] ?? process.env.EMAIL_SMTP_USER;
  if (!to) throw new Error("Pass a recipient or set EMAIL_SMTP_USER");
  const mail = renderEmail("PAYMENT_CONFIRMED_BUYER", {
    commodity: "Yellow Corn",
    orderNumber: 1000,
    fee: "$8.00",
    grainTotal: "$400.00",
    link: `${process.env.APP_URL ?? "http://localhost:3000"}/buyer/orders`,
  });
  const transport = nodemailer.createTransport({
    host: process.env.EMAIL_SMTP_HOST,
    port: Number(process.env.EMAIL_SMTP_PORT ?? 587),
    secure: Number(process.env.EMAIL_SMTP_PORT) === 465,
    auth: process.env.EMAIL_SMTP_USER
      ? { user: process.env.EMAIL_SMTP_USER, pass: process.env.EMAIL_SMTP_PASSWORD }
      : undefined,
  });
  const info = await transport.sendMail({ from: process.env.EMAIL_FROM, to, ...mail });
  console.log("sent", info.messageId);
}
main().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
