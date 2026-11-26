import { describe, expect, it } from "vitest";
import { escapeHtml, renderEmail } from "@/lib/email/templates";

describe("email templates", () => {
  it("renders subject, text and branded html with a call to action", () => {
    const m = renderEmail("OFFER_RECEIVED", {
      commodity: "Corn",
      quantity: "100",
      price: "$4.00",
      link: "https://x.test/farmer/offers",
    });
    expect(m.subject).toBe("New offer on your Corn");
    expect(m.text).toContain("https://x.test/farmer/offers");
    expect(m.html).toContain("#0F2E23");
    expect(m.html).toContain('href="https://x.test/farmer/offers"');
  });

  it("escapes user-supplied text so a commodity name cannot inject markup", () => {
    const m = renderEmail("OFFER_CLOSED", {
      commodity: '<script>alert("x")</script>',
      link: "https://x.test",
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(escapeHtml(`a&b"c'`)).toBe("a&amp;b&quot;c&#39;");
  });

  it("only the carrier-selected email carries buyer contact details", () => {
    const sel = renderEmail("TRANSPORT_SELECTED", {
      orderNumber: 1001,
      commodity: "Corn",
      quantity: "100",
      quotedAmount: "$500.00",
      pickup: "Ames, IA",
      destination: "88 Elevator Rd, Omaha, NE, 68102",
      buyerName: "Maria Lopez",
      buyerPhone: "402-555-0178",
      link: "https://x.test/l",
    });
    expect(sel.text).toContain("Maria Lopez");
    expect(sel.text).toContain("402-555-0178");
    const other = renderEmail("PAYMENT_CONFIRMED_FARMER", {
      commodity: "Corn",
      orderNumber: 1001,
      quantity: "100",
      grainTotal: "$400.00",
      link: "https://x.test/o",
    });
    expect(other.text).not.toMatch(/\d{3}-\d{3}-\d{4}/);
    const posted = renderEmail("FREIGHT_LOAD_POSTED", {
      commodity: "Corn",
      quantity: "300",
      pickup: "Ames, IA",
      destination: "Omaha, NE, 68102",
      link: "https://x.test/f",
    });
    expect(posted.text).toContain("Omaha, NE, 68102");
    expect(posted.text).not.toMatch(/\d{3}-\d{3}-\d{4}/);
  });
});

describe("invoice email", () => {
  it("lists the payment instructions, escapes HTML, and replies go to the seller", () => {
    const mail = renderEmail("INVOICE_FROM_SELLER", {
      orderNumber: 1024,
      commodity: "Corn",
      quantity: "1,000 bu",
      price: "$2.00",
      amount: "$2,000.00",
      sellerName: "Hilde Farms",
      sellerPhone: "406-555-0100",
      sellerEmail: "seller@example.com",
      paymentInstructions: "Bank: Test <b>Bank</b>\nAccount: 123",
      dueDate: "2030-01-31",
      link: "https://x.test/o",
    });
    expect(mail.replyTo).toBe("seller@example.com");
    expect(mail.subject).toContain("$2,000.00");
    expect(mail.text).toContain("Account: 123");
    expect(mail.text).toContain("due 2030-01-31");
    expect(mail.html).not.toContain("<b>Bank</b>");
    expect(mail.html).toContain("&lt;b&gt;Bank&lt;/b&gt;");
  });
});
