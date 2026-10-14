import pino from "pino";

const isDev = process.env.NODE_ENV !== "production";

/** Structured logger. Secrets and credentials are redacted. */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (isDev ? "debug" : "info"),
  redact: {
    paths: [
      "password",
      "*.password",
      "passwordHash",
      "*.passwordHash",
      "authorization",
      "headers.authorization",
      "headers.cookie",
      "secret",
      "*.secret",
    ],
    censor: "[redacted]",
  },
});
