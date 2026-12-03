import {
  isPerUnitQuote,
  quoteRateLabel,
  quoteTotalLabel,
  type QuoteRate,
} from "@/lib/domain/freight";

/**
 * A carrier's quote as the buyer sees it: the rate the carrier quoted ("$3.20 / bushel"), with the
 * load total in small print so quotes in different units can still be compared. Flat quotes show
 * the flat price only.
 */
export function QuoteAmount({ quote }: { quote: QuoteRate }) {
  return (
    <span data-testid="quote-amount">
      <strong>{quoteRateLabel(quote)}</strong>
      {isPerUnitQuote(quote) && (
        <span style={{ color: "var(--gh-text-2)", fontSize: 12, marginLeft: 6 }}>
          ({quoteTotalLabel(quote)})
        </span>
      )}
    </span>
  );
}
