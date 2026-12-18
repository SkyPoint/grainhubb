import { z } from "zod";

/** Shared by client forms and server actions. */
export const emailField = z
  .string()
  .trim()
  .min(1, "Email is required")
  .max(254)
  .pipe(z.email("Enter a valid email address"));

export const passwordField = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(128, "Password is too long")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/\d/, "Include at least one number");

export const phoneField = z
  .string()
  .trim()
  .regex(/^[+()\d][\d\s().+-]{6,24}$/, "Enter a valid phone number");

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined)
    .optional();

const requiredText = (label: string, max = 120) =>
  z.string().trim().min(1, `${label} is required`).max(max);

const location = {
  city: optionalText(80),
  state: optionalText(40),
};

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Password is required").max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const verifyCodeSchema = z.object({
  challengeId: z.uuid("Start again from the sign-in page"),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code"),
});
export type VerifyCodeInput = z.infer<typeof verifyCodeSchema>;

export const resendCodeSchema = z.object({ challengeId: z.uuid() });

const credentials = {
  email: emailField,
  password: passwordField,
  confirmPassword: z.string(),
};

const farmerFields = z.object({
  role: z.literal("FARMER"),
  ...credentials,
  fullName: requiredText("Full name"),
  farmName: optionalText(120),
  phone: phoneField,
  ...location,
});

const buyerFields = z.object({
  role: z.literal("BUYER"),
  ...credentials,
  fullName: requiredText("Full name"),
  companyName: optionalText(120),
  phone: phoneField,
  ...location,
});

const transportFields = z.object({
  role: z.literal("TRANSPORT"),
  ...credentials,
  companyName: requiredText("Company name"),
  contactName: requiredText("Contact name"),
  phone: phoneField,
  dotNumber: optionalText(30),
  mcNumber: optionalText(30),
  ...location,
});

/** Only the three public roles. ADMIN is deliberately absent: admins are never self-registered. */
export const registerSchema = z
  .discriminatedUnion("role", [farmerFields, buyerFields, transportFields])
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const forgotPasswordSchema = z.object({ email: emailField });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    token: z.string().min(10).max(200),
    password: passwordField,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
