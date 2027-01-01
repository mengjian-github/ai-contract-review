// The reader's demo documents, shared so the contract-analyzer page can quote
// and analyze the exact same text the reader's "Try sample" button loads.
// Fictional two-party consulting agreement written for this site; the revised
// draft changes five sentences (fee, invoice window, start date, termination
// notice, non-renewal notice) for the comparison demo.
export const SAMPLE_CONTRACT = [
  "CONSULTING AGREEMENT",
  "",
  "1. Services. The Consultant will provide product design services as described in Schedule A.",
  "2. Fees. Client shall pay a monthly fee of $2,400.00, invoiced on the first business day of each month.",
  "3. Payment. Invoices are due within 30 days of receipt. A late fee of 1.5% per month applies to overdue invoices.",
  "4. Term. This Agreement begins on 1 March 2027 and continues until 28 February 2028.",
  "5. Renewal. This Agreement automatically renews for successive one-year terms unless either party gives written notice of non-renewal at least 60 days before the renewal date.",
  "6. Termination. Either party may terminate this Agreement for any reason with 30 days' written notice. Client may terminate immediately for material breach.",
  "7. Confidentiality. Each party will keep the other's confidential information secret during and after the term.",
].join("\n");

export const SAMPLE_REVISED = SAMPLE_CONTRACT
  .replace("$2,400.00", "$2,750.00")
  .replace("due within 30 days", "due within 14 days")
  .replace("begins on 1 March 2027", "begins on 15 March 2027")
  .replace("with 30 days' written notice", "with 45 days' written notice")
  .replace(
    "renews for successive one-year terms unless either party gives written notice of non-renewal at least 60 days",
    "renews for successive one-year terms unless either party gives written notice of non-renewal at least 90 days",
  );
