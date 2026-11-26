import { z } from "zod";

/**
 * How a seller wants to be paid for the grain. The payment itself happens off platform: these are
 * only the details GrainHubb emails to the buyer. Pure and shared by the form and the server action.
 */

/** US ABA routing numbers carry a checksum: 3(d1+d4+d7) + 7(d2+d5+d8) + (d3+d6+d9) must be a multiple of 10. */
export function isValidRoutingNumber(v: string): boolean {
  if (!/^[0-9]{9}$/.test(v)) return false;
  const d = v.split("").map(Number);
  const sum = 3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + (d[2] + d[5] + d[8]);
  return sum % 10 === 0;
}

const line = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min, `${label} is required`)
    .max(max, `${label} is too long (max ${max})`)
    // The details go into an email and a page: one line per field, no pasted blocks.
    .refine((s) => !/[\r\n]/.test(s), `${label} must be on one line`);

const note = line("Note", 0, 200).optional();

export const bankTransferSchema = z.object({
  method: z.literal("BANK_TRANSFER"),
  accountName: line("Account holder name", 2, 100),
  bankName: line("Bank name", 2, 100),
  accountType: z.enum(["CHECKING", "SAVINGS"]),
  accountNumber: z
    .string()
    .trim()
    .regex(/^[0-9]{4,17}$/, "Account number must be 4 to 17 digits, numbers only"),
  routingNumber: z
    .string()
    .trim()
    .refine(isValidRoutingNumber, "Enter a valid 9-digit routing number"),
  note,
});

export const chequeSchema = z.object({
  method: z.literal("CHEQUE"),
  payableTo: line("Payable to", 2, 100),
  mailingAddress: line("Mailing address", 8, 200),
  note,
});

export const otherPaymentSchema = z.object({
  method: z.literal("OTHER"),
  details: z.string().trim().min(10, "Describe how to pay you (at least 10 characters)").max(500),
  note,
});

export const paymentDetailsSchema = z.discriminatedUnion("method", [
  bankTransferSchema,
  chequeSchema,
  otherPaymentSchema,
]);
export type PaymentDetails = z.infer<typeof paymentDetailsSchema>;

/** The text stored on the order and shown in the email: one readable line per field. */
export function formatPaymentInstructions(p: PaymentDetails): string {
  const lines: string[] = [];
  if (p.method === "BANK_TRANSFER") {
    lines.push(
      "Pay by bank transfer (ACH or wire)",
      `Account holder: ${p.accountName}`,
      `Bank: ${p.bankName}`,
      `Account type: ${p.accountType === "CHECKING" ? "Checking" : "Savings"}`,
      `Account number: ${p.accountNumber}`,
      `Routing number: ${p.routingNumber}`,
    );
  } else if (p.method === "CHEQUE") {
    lines.push(
      "Pay by cheque",
      `Make the cheque payable to: ${p.payableTo}`,
      `Mail to: ${p.mailingAddress}`,
    );
  } else {
    lines.push(
      "Pay by other method",
      ...p.details
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    );
  }
  if (p.note) lines.push(`Note: ${p.note}`);
  return lines.join("\n");
}
