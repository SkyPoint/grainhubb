import { z } from "zod";
import { phoneField } from "@/features/auth/schemas";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined)
    .optional();
const requiredText = (label: string, max = 120) =>
  z.string().trim().min(1, `${label} is required`).max(max);

export const farmerProfileSchema = z.object({
  role: z.literal("FARMER"),
  fullName: requiredText("Full name"),
  farmName: optionalText(120),
  phone: phoneField,
  addressLine: optionalText(160),
  city: optionalText(80),
  state: optionalText(40),
});

export const buyerProfileSchema = z.object({
  role: z.literal("BUYER"),
  fullName: requiredText("Full name"),
  companyName: optionalText(120),
  phone: phoneField,
  city: optionalText(80),
  state: optionalText(40),
});

export const transportProfileSchema = z.object({
  role: z.literal("TRANSPORT"),
  companyName: requiredText("Company name"),
  contactName: requiredText("Contact name"),
  phone: phoneField,
  dotNumber: optionalText(30),
  mcNumber: optionalText(30),
  city: optionalText(80),
  state: optionalText(40),
});

export const updateProfileSchema = z.discriminatedUnion("role", [
  farmerProfileSchema,
  buyerProfileSchema,
  transportProfileSchema,
]);
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: z
      .string()
      .min(10, "Use at least 10 characters")
      .max(128)
      .regex(/[A-Za-z]/, "Include at least one letter")
      .regex(/\d/, "Include at least one number"),
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });
