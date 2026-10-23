// ---------------------------------------------------------------------------
// sellers/tax-id.ts — structural validation for a seller's tax ID (TIN).
//
// What this is: the validation leg of the tax-identity chain (census
// B6.4 — D.3/G.9/G.10). When a seller files a full tax ID through
// onboarding, the number is checked HERE, server-side, before it is
// reduced to its last four (the only part ever stored). The result is
// recorded on the step record and on the tax_verification task, so the
// review desk sees the check beside the filing.
//
// What this checks — published structural rules only:
//   · exactly 9 digits;
//   · ITIN: leading 9xx with the IRS ITIN middle ranges (70–88, 90–92,
//     94–99);
//   · SSN: area 001–899 excluding 666, group 01–99, serial 0001–9999
//     (the SSA issuance structure);
//   · EIN: the two-digit campus prefix is one the IRS assigns (the
//     published EIN prefix list).
// A 9-digit number passes if it satisfies the SSN structure or the EIN
// prefix rule (a sole proprietor files an SSN, a business an EIN — the
// filing does not declare which, so both structures are honored).
//
// What this is NOT: an IRS TIN-matching lookup. Matching a number
// against the IRS database requires an IRS e-Services TIN Matching
// enrollment the platform does not hold; no code here claims it. The
// structural result is gate evidence for the verification desk, whose
// human review (verification_tasks) remains the deciding step — the
// same admin-decided gate shape the seller verification model uses
// (List A2/L5) until a TIN-matching provider is connected.
// ---------------------------------------------------------------------------

export interface TaxIdValidation {
  /** Detected number family. */
  kind: "itin" | "ssn_or_ein" | "unknown";
  /** True when every applicable structural rule passes. */
  valid: boolean;
  /** Human-readable rule failures (empty when valid). */
  errors: string[];
  /** Rules actually applied, for the record. */
  checks: string[];
  checked_at: string;
}

// IRS-assigned EIN campus prefixes (published EIN reference list).
const EIN_PREFIXES = new Set([
  "01", "02", "03", "04", "05", "06", "10", "11", "12", "13", "14", "15",
  "16", "20", "21", "22", "23", "24", "25", "26", "27", "30", "32", "33",
  "34", "35", "36", "37", "38", "39", "40", "41", "42", "43", "44", "45",
  "46", "47", "48", "50", "51", "52", "53", "54", "55", "56", "57", "58",
  "59", "60", "61", "62", "63", "64", "65", "66", "68", "71", "72", "73",
  "74", "75", "76", "77", "80", "81", "82", "83", "84", "85", "86", "87",
  "88", "89", "90", "91", "92", "93", "94", "95", "98", "99",
]);

function ssnStructureErrors(area: number, group: number, serial: number): string[] {
  const errs: string[] = [];
  if (area === 0) errs.push("SSN area number 000 is never issued");
  if (area === 666) errs.push("SSN area number 666 is never issued");
  if (area >= 900) errs.push("SSN area number is in the ITIN range");
  if (group === 0) errs.push("SSN group number 00 is never issued");
  if (serial === 0) errs.push("SSN serial number 0000 is never issued");
  return errs;
}

export function validateTaxId(raw: string): TaxIdValidation {
  const checked_at = new Date().toISOString();
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length !== 9) {
    return {
      kind: "unknown",
      valid: false,
      errors: [
        `A tax ID is 9 digits — this filing carried ${digits.length}. Enter the full EIN or SSN/ITIN (only the last four digits are stored).`,
      ],
      checks: ["digit_count"],
      checked_at,
    };
  }

  const area = Number(digits.slice(0, 3));
  const group = Number(digits.slice(3, 5));
  const serial = Number(digits.slice(5));

  // ITIN: 9xx area with the IRS-reserved middle ranges.
  if (area >= 900) {
    const errs: string[] = [];
    const itinMiddle =
      (group >= 70 && group <= 88) || (group >= 90 && group <= 92) || (group >= 94 && group <= 99);
    if (!itinMiddle) errs.push("ITIN middle digits fall outside the IRS ITIN ranges (70–88, 90–92, 94–99)");
    if (serial === 0) errs.push("ITIN serial number 0000 is never issued");
    return {
      kind: "itin",
      valid: errs.length === 0,
      errors: errs,
      checks: ["digit_count", "itin_middle_range", "itin_serial"],
      checked_at,
    };
  }

  // SSN structure OR EIN prefix — either satisfied structure passes.
  const ssnErrs = ssnStructureErrors(area, group, serial);
  const einOk = EIN_PREFIXES.has(digits.slice(0, 2));
  const checks = ["digit_count", "ssn_structure", "ein_prefix"];
  if (ssnErrs.length === 0 || einOk) {
    return { kind: "ssn_or_ein", valid: true, errors: [], checks, checked_at };
  }
  return {
    kind: "ssn_or_ein",
    valid: false,
    errors: [
      ...ssnErrs,
      `EIN prefix ${digits.slice(0, 2)} is not an IRS-assigned prefix`,
    ],
    checks,
    checked_at,
  };
}

/** One-line summary for task notes / audit records. */
export function taxIdValidationSummary(v: TaxIdValidation): string {
  if (v.valid) {
    return `Tax ID structure check: passed (${v.kind === "itin" ? "ITIN" : "SSN/EIN"} format, IRS structural rules). This is a format check, not an IRS database match.`;
  }
  return `Tax ID structure check: FAILED — ${v.errors.join("; ")}`;
}
