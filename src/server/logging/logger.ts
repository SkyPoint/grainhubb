import pino from "pino";

const isDev = process.env.NODE_ENV !== "production";

const LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"];
const defaultLevel = isDev ? "debug" : "info";
const requested = process.env.LOG_LEVEL?.trim().toLowerCase();

/** An invalid LOG_LEVEL (e.g. "prod") must never crash the build or the server: fall back. */
const level = requested && LEVELS.includes(requested) ? requested : defaultLevel;

/** Structured logger. Secrets and credentials are redacted. */
export const logger = pino({
  level,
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
