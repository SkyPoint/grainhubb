import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info")
    .catch("info"),
  AUTH_SECRET: z.string().min(16),
  DATABASE_URL: z.string().min(1),
  DB_POOL_MAX: z.coerce.number().int().positive().default(5),
  PAYMENT_PROVIDER: z.string().default("mock"),
  PAYMENT_PROVIDER_SECRET_KEY: z.string().optional(),
  /** Alias accepted for the Stripe secret key. */
  STRIPE_SECRET_KEY: z.string().optional(),
  PAYMENT_PROVIDER_WEBHOOK_SECRET: z.string().optional(),
  /** Single platform currency (multi-currency is out of scope). ISO 4217 code. */
  PAYMENT_CURRENCY: z.string().length(3).default("USD"),
  /** Safety latch: the mock provider is refused in production unless explicitly allowed. */
  PAYMENT_ALLOW_MOCK_IN_PRODUCTION: z.enum(["1", "0"]).optional(),
  PLATFORM_FEE_PERCENT: z.coerce.number().min(0).max(100).default(0),
  EMAIL_SMTP_HOST: z.string().default("localhost"),
  EMAIL_SMTP_PORT: z.coerce.number().int().default(1025),
  EMAIL_SMTP_USER: z.string().optional(),
  EMAIL_SMTP_PASSWORD: z.string().optional(),
  EMAIL_FROM: z.string().default("GrainHubb <no-reply@grainhubb.com>"),
  /** When true, new listings start as PENDING until an admin approves them. */
  LISTING_APPROVAL_REQUIRED: z
    .enum(["true", "false", "1", "0"])
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  RESERVATION_EXPIRY_MINUTES: z.coerce.number().int().positive().default(30),
  OFFER_RESERVATION_EXPIRY_MINUTES: z.coerce.number().int().positive().default(1440),
  /** Admin Inventory Lab (teaching/diagnostic tool). Always off in production unless set to 1. */
  DEV_LAB_ENABLED: z.enum(["1", "0"]).optional(),
  CRON_SECRET: z.string().min(8),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Validated server environment. Throws a readable error listing every bad variable. */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}
