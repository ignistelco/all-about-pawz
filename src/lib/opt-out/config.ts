// Opt-Out & Request Center — the seven request forms' shared config.
//
// Copy, choices, fields and review rows are Jaizon's, verbatim from his
// uploaded request-center designs (platform-opt-out-center.html + the
// seven all-about-pawz-*.html form files, 2026-10-21). The hub's cards
// set the public paths; each form file's own filename sets the `type`
// discriminator the API files under. This module is data only — the
// client island renders from it, the pages take their hero copy from
// it, and POST /api/opt-out validates against it.

export type OptOutFieldKind = "text" | "email" | "url" | "select" | "textarea"

export interface OptOutChoice {
  value: string
  kicker: string
  title: string
  blurb: string
}

export interface OptOutField {
  key: string
  label: string
  kind: OptOutFieldKind
  placeholder?: string
  options?: string[]
  optional?: boolean
  full?: boolean
  help?: string
  /** Marketing form only: the Preference scope select mirrors the
   *  step-01 radio choice (same three options in his design). */
  mirrorChoice?: boolean
}

export interface OptOutReviewRow {
  label: string
  /** Show the value of this field. */
  field?: string
  /** Show the selected step-01 choice's title. */
  choice?: boolean
  /** For a listing-URL textarea: "N listing URL(s) supplied". */
  format?: "urlCount"
  /** Shown when the field has a value (instead of the raw value). */
  whenSet?: string
  /** Shown when nothing applies yet. */
  fallback: string
}

export interface OptOutFormConfig {
  /** API discriminator — the design file's own name slug. */
  type: string
  /** Public path — the hub card's href. */
  path: string
  /** Short label used in the desk-ticket subject + review rows. */
  label: string
  pageTitle: string
  metaDescription: string
  heroEyebrow: string
  heroTitle: string
  heroCopy: string
  asideCopy: string
  /** Progress-strip label for step 03 ("Context" or "Evidence"). */
  step3Label: string
  step1Heading: string
  step1Blurb: string
  choices: OptOutChoice[]
  step2Heading: string
  step2Blurb: string
  step2Fields: OptOutField[]
  step3Heading: string
  step3Blurb: string
  step3Note: string
  step3Fields: OptOutField[]
  /** Closing note under the review block, where his file carries a
   *  substantive one (brand/report). The other files' step-04 note is
   *  prototype scaffolding and is not shipped. */
  step4Note?: string
  reviewRows: OptOutReviewRow[]
  /** Field key used as the ticket requester name; null when his form
   *  collects no name (the contact email stands in). */
  nameKey: string | null
  emailKey: string
}

const STANDARD_NOTE =
  "Please provide only information relevant to this request. Do not include passwords, payment card numbers, or other sensitive information that is not needed to review it."
const CONCERN_NOTE =
  "Please provide only material relevant to this request. Do not include passwords, payment card numbers, or other sensitive information that is not needed to identify the concern."
const ACTION_NOTE =
  "Submitting a request does not automatically remove a listing or change an account. The appropriate team may request additional verification or evidence."

export const OPT_OUT_FORMS: Record<string, OptOutFormConfig> = {
  "brand-or-product-removal": {
    type: "brand-or-product-removal",
    path: "/opt-out/brand-or-product",
    label: "Brand or product removal",
    pageTitle: "Brand or Product Removal | All About Pawz",
    metaDescription:
      "For manufacturers, brand owners, and authorized representatives requesting review of a brand or product listing on All About Pawz.",
    heroEyebrow: "01 / Brand protection",
    heroTitle: "Remove the listing. Keep the process focused.",
    heroCopy:
      "For manufacturers, brand owners, and authorized representatives requesting review of a brand or product listing on All About Pawz.",
    asideCopy:
      "Brand ownership, authorization, and the affected listing are kept together in one focused flow. Supporting evidence is collected separately so the request stays easy to review.",
    step3Label: "Evidence",
    step1Heading: "Brand or product removal",
    step1Blurb: "Request review and removal of a brand or product listing.",
    choices: [
      {
        value: "removal",
        kicker: "01 / REMOVAL",
        title: "Brand or product removal",
        blurb: "Request review and removal of a brand or product listing.",
      },
      {
        value: "correction",
        kicker: "02 / CORRECTION",
        title: "Listing correction",
        blurb:
          "Tell us when a listing needs a material brand or product correction rather than full removal.",
      },
    ],
    step2Heading: "Details",
    step2Blurb:
      "Tell us enough to identify the brand, product, seller, or listing. The next step collects supporting evidence separately.",
    step2Fields: [
      { key: "company", label: "Brand / company name", kind: "text", placeholder: "e.g. Acme Pet Co." },
      {
        key: "role",
        label: "Your role",
        kind: "select",
        options: ["Brand owner", "Manufacturer", "Authorized representative", "Legal representative"],
      },
      { key: "email", label: "Business email", kind: "email", placeholder: "name@company.com" },
      { key: "product", label: "Product or SKU", kind: "text", placeholder: "SKU, UPC, ASIN, or product name" },
      {
        key: "listingUrls",
        label: "Listing URL(s)",
        kind: "textarea",
        full: true,
        placeholder: "Paste one or more All About Pawz listing URLs",
        help: "One URL per line is easiest to review.",
      },
    ],
    step3Heading: "Evidence",
    step3Blurb:
      "Use the evidence step for ownership, authorization, registration, catalog, or other material that helps the team validate the request.",
    step3Note: CONCERN_NOTE,
    step3Fields: [
      {
        key: "reason",
        label: "Reason for removal",
        kind: "textarea",
        full: true,
        placeholder: "Explain why the brand or product listing should be reviewed or removed.",
      },
      {
        key: "evidenceLink",
        label: "Authorization evidence",
        kind: "url",
        placeholder: "Secure document link, if applicable",
        optional: true,
      },
      {
        key: "reference",
        label: "Additional reference",
        kind: "text",
        placeholder: "Registration, catalog, or internal reference",
        optional: true,
      },
    ],
    step4Note: ACTION_NOTE,
    reviewRows: [
      { label: "Request", choice: true, fallback: "Brand or product removal" },
      { label: "Company", field: "company", fallback: "Company supplied" },
      { label: "Role", field: "role", fallback: "Role supplied" },
      { label: "Listings", field: "listingUrls", format: "urlCount", fallback: "Listing URLs supplied" },
      {
        label: "Evidence",
        field: "evidenceLink",
        whenSet: "Authorization documentation supplied",
        fallback: "Provided in the request details",
      },
    ],
    nameKey: "company",
    emailKey: "email",
  },

  "report-seller-or-listing": {
    type: "report-seller-or-listing",
    path: "/opt-out/report-a-listing",
    label: "Report a seller or listing",
    pageTitle: "Report a Seller or Listing | All About Pawz",
    metaDescription:
      "For brand owners, manufacturers, and authorized representatives reporting potentially unauthorized sellers, suspected counterfeit products, or possible brand-rights violations.",
    heroEyebrow: "02 / Marketplace integrity",
    heroTitle: "Flag a concern. Give the right team the evidence.",
    heroCopy:
      "For brand owners, manufacturers, and authorized representatives reporting potentially unauthorized sellers, suspected counterfeit products, or possible brand-rights violations.",
    asideCopy:
      "The report path is intentionally separate from product removal. It captures the seller, affected listing, and reason for concern before asking for the supporting evidence needed for review.",
    step3Label: "Evidence",
    step1Heading: "Unauthorized seller",
    step1Blurb: "Report a seller you believe is not authorized to offer your products.",
    choices: [
      {
        value: "unauthorized-seller",
        kicker: "01 / SELLER",
        title: "Unauthorized seller",
        blurb: "Report a seller you believe is not authorized to offer your products.",
      },
      {
        value: "suspected-counterfeit",
        kicker: "02 / PRODUCT",
        title: "Suspected counterfeit",
        blurb:
          "Report a listing or product you believe may be counterfeit or materially misrepresented.",
      },
      {
        value: "brand-rights-violation",
        kicker: "03 / RIGHTS",
        title: "Brand-rights violation",
        blurb: "Report a possible trademark, authorization, or other brand-rights issue.",
      },
    ],
    step2Heading: "Details",
    step2Blurb:
      "Tell us enough to identify the brand, product, seller, or listing. The next step collects supporting evidence separately.",
    step2Fields: [
      {
        key: "relationship",
        label: "Your relationship to the brand",
        kind: "select",
        options: ["Brand owner", "Manufacturer", "Authorized representative", "Other rights holder"],
      },
      { key: "email", label: "Business email", kind: "email", placeholder: "name@company.com" },
      { key: "sellerName", label: "Seller name / store name", kind: "text", placeholder: "Name shown on the listing" },
      {
        key: "productId",
        label: "Product identifier",
        kind: "text",
        placeholder: "SKU, UPC, product name, or listing ID",
      },
      {
        key: "listingUrls",
        label: "Listing URL(s)",
        kind: "textarea",
        full: true,
        placeholder: "Paste the listing URL(s) you are reporting",
        help: "Include every affected listing you want the team to review.",
      },
    ],
    step3Heading: "Evidence",
    step3Blurb:
      "Add concise, reviewable proof such as comparison information, authorization records, registration references, or links to relevant documentation.",
    step3Note: CONCERN_NOTE,
    step3Fields: [
      {
        key: "concern",
        label: "What concerns you about this seller or listing?",
        kind: "textarea",
        full: true,
        placeholder:
          "Describe the suspected unauthorized sale, counterfeit product, misrepresentation, or rights violation.",
      },
      {
        key: "evidenceLink",
        label: "Evidence link",
        kind: "url",
        placeholder: "Secure document, image, or catalog link",
        optional: true,
      },
      {
        key: "rightsReference",
        label: "Brand-rights reference",
        kind: "text",
        placeholder: "Registration or authorization reference",
        optional: true,
      },
    ],
    step4Note: ACTION_NOTE,
    reviewRows: [
      { label: "Request", fallback: "Report a seller or listing" },
      { label: "Relationship", field: "relationship", fallback: "Relationship supplied" },
      { label: "Seller", field: "sellerName", fallback: "Seller identified" },
      { label: "Listings", field: "listingUrls", format: "urlCount", fallback: "Listing URLs supplied" },
      { label: "Concern", choice: true, fallback: "Potentially unauthorized seller / rights issue" },
    ],
    nameKey: null,
    emailKey: "email",
  },

  "seller-business-account": {
    type: "seller-business-account",
    path: "/opt-out/seller-account",
    label: "Seller or business account",
    pageTitle: "Seller or Business Account Request | All About Pawz",
    metaDescription:
      "For sellers and business partners requesting account deactivation, marketplace withdrawal, or a change to their participation on All About Pawz.",
    heroEyebrow: "03 / Seller accounts",
    heroTitle: "A clear request for your seller account.",
    heroCopy:
      "For sellers and business partners requesting account deactivation, marketplace withdrawal, or a change to their participation on All About Pawz.",
    asideCopy:
      "Use this pathway for changes to a seller or business account. We’ll collect the account details and the requested change so the appropriate team can review it.",
    step3Label: "Context",
    step1Heading: "Seller or business account",
    step1Blurb: "Choose the change you want to request for your seller or business account.",
    choices: [
      {
        value: "deactivate-account",
        kicker: "01 / DEACTIVATION",
        title: "Deactivate account",
        blurb: "Request deactivation of a seller or business account.",
      },
      {
        value: "marketplace-withdrawal",
        kicker: "02 / WITHDRAWAL",
        title: "Marketplace withdrawal",
        blurb: "Request to withdraw your business from the marketplace.",
      },
      {
        value: "change-participation",
        kicker: "03 / CHANGE",
        title: "Change participation",
        blurb: "Request a change to your account or marketplace participation.",
      },
    ],
    step2Heading: "Details",
    step2Blurb: "Identify the account and the change you are requesting.",
    step2Fields: [
      {
        key: "accountName",
        label: "Account or business name",
        kind: "text",
        placeholder: "Business name shown on All About Pawz",
      },
      { key: "email", label: "Account email", kind: "email", placeholder: "name@company.com" },
      {
        key: "role",
        label: "Your role",
        kind: "select",
        options: ["Account owner", "Business administrator", "Authorized representative", "Other"],
      },
      {
        key: "sellerId",
        label: "Seller / partner ID",
        kind: "text",
        placeholder: "Account ID, if known",
        optional: true,
      },
      {
        key: "requestedChange",
        label: "Requested change",
        kind: "textarea",
        full: true,
        placeholder: "Describe the account change or withdrawal request.",
      },
    ],
    step3Heading: "Verification and context",
    step3Blurb: "Provide context or a reference that can help verify your authority to make this request.",
    step3Note: STANDARD_NOTE,
    step3Fields: [
      {
        key: "reason",
        label: "Reason for request",
        kind: "textarea",
        full: true,
        placeholder: "Tell us why you are requesting this change.",
      },
      {
        key: "reference",
        label: "Supporting reference (optional)",
        kind: "text",
        placeholder: "Agreement, case, or partner reference, if available",
        optional: true,
      },
    ],
    reviewRows: [
      { label: "Request", fallback: "Seller or business account" },
      { label: "Account", field: "accountName", fallback: "Business account identified" },
      { label: "Requested change", choice: true, fallback: "Selected account change" },
    ],
    nameKey: "accountName",
    emailKey: "email",
  },

  "service-directory-request": {
    type: "service-directory-request",
    path: "/opt-out/partner-directory",
    label: "Service directory",
    pageTitle: "Service Directory Request | All About Pawz",
    metaDescription:
      "For a veterinary practice, groomer, pharmacy, or other service provider requesting removal or correction of a directory listing.",
    heroEyebrow: "04 / Service directory",
    heroTitle: "Update or remove a service listing.",
    heroCopy:
      "For a veterinary practice, groomer, pharmacy, or other service provider requesting removal or correction of a directory listing.",
    asideCopy:
      "Tell us which service listing is affected and whether it should be corrected or removed. Requests may require confirmation that you represent the listed business.",
    step3Label: "Context",
    step1Heading: "Directory request",
    step1Blurb: "Select the type of change needed for a service-directory listing.",
    choices: [
      {
        value: "correct-listing",
        kicker: "01 / CORRECTION",
        title: "Correct listing",
        blurb: "Update inaccurate business details or service information.",
      },
      {
        value: "remove-listing",
        kicker: "02 / REMOVAL",
        title: "Remove listing",
        blurb: "Request removal of a service-directory listing.",
      },
      {
        value: "ownership-authorization",
        kicker: "03 / OWNERSHIP",
        title: "Ownership or authorization",
        blurb: "Report an ownership change or verify authority to manage a listing.",
      },
    ],
    step2Heading: "Details",
    step2Blurb: "Identify the service provider and the directory listing.",
    step2Fields: [
      {
        key: "businessName",
        label: "Practice / business name",
        kind: "text",
        placeholder: "Name shown in the directory",
      },
      { key: "email", label: "Business email", kind: "email", placeholder: "name@business.com" },
      {
        key: "serviceType",
        label: "Service type",
        kind: "select",
        options: ["Veterinary practice", "Groomer", "Pharmacy", "Other service provider"],
      },
      {
        key: "role",
        label: "Your role",
        kind: "select",
        options: ["Owner", "Practice or business manager", "Authorized representative", "Other"],
      },
      { key: "listingUrl", label: "Listing URL", kind: "url", placeholder: "Paste the All About Pawz listing URL" },
      { key: "address", label: "Business address", kind: "text", placeholder: "Street, city, state, ZIP" },
    ],
    step3Heading: "Requested update",
    step3Blurb: "Describe the change or explain why the listing should be removed.",
    step3Note: STANDARD_NOTE,
    step3Fields: [
      {
        key: "requestedUpdate",
        label: "Requested correction or removal reason",
        kind: "textarea",
        full: true,
        placeholder: "Describe what should change or why removal is requested.",
      },
      {
        key: "correctDetails",
        label: "Correct details (if applicable)",
        kind: "textarea",
        full: true,
        placeholder: "Provide the accurate name, address, phone, website, or services.",
        optional: true,
      },
    ],
    reviewRows: [
      { label: "Request", fallback: "Service directory" },
      { label: "Business", field: "businessName", fallback: "Service provider identified" },
      { label: "Action", choice: true, fallback: "Correction or removal" },
    ],
    nameKey: "businessName",
    emailKey: "email",
  },

  "marketing-preferences": {
    type: "marketing-preferences",
    path: "/opt-out/marketing-preferences",
    label: "Marketing preferences",
    pageTitle: "Marketing Preferences | All About Pawz",
    metaDescription:
      "Manage promotional emails and other marketing communications without changing essential account, service, security, or transaction messages.",
    heroEyebrow: "05 / Communications",
    heroTitle: "Choose how we contact you.",
    heroCopy:
      "Manage promotional emails and other marketing communications without changing essential account, service, security, or transaction messages.",
    asideCopy:
      "This request is for marketing preferences only. It does not cancel orders, account notices, appointment updates, or other essential communications.",
    step3Label: "Context",
    step1Heading: "Marketing preferences",
    step1Blurb: "Select the promotional communications you want to stop receiving.",
    choices: [
      {
        value: "promotional-email",
        kicker: "01 / EMAIL",
        title: "Promotional email",
        blurb: "Opt out of marketing and promotional email.",
      },
      {
        value: "marketing-sms",
        kicker: "02 / SMS",
        title: "Marketing text messages",
        blurb: "Opt out of promotional SMS, if applicable.",
      },
      {
        value: "all-marketing",
        kicker: "03 / ALL MARKETING",
        title: "All promotional communications",
        blurb: "Request an opt-out from all available marketing channels.",
      },
    ],
    step2Heading: "Details",
    step2Blurb: "Help us identify the contact information associated with your preferences.",
    step2Fields: [
      { key: "name", label: "Name (optional)", kind: "text", placeholder: "Your name", optional: true },
      {
        key: "email",
        label: "Email address",
        kind: "email",
        placeholder: "The email address receiving promotions",
      },
      {
        key: "phone",
        label: "Phone number (optional)",
        kind: "text",
        placeholder: "Include if requesting SMS opt-out",
        optional: true,
      },
      {
        key: "scope",
        label: "Preference scope",
        kind: "select",
        options: ["Promotional email", "Marketing text messages", "All promotional communications"],
        mirrorChoice: true,
      },
      {
        key: "details",
        label: "Additional details (optional)",
        kind: "textarea",
        full: true,
        placeholder: "Describe the communications you want to stop receiving.",
        optional: true,
      },
    ],
    step3Heading: "Confirm your preference",
    step3Blurb:
      "Review the request details before submitting. Use the contact information associated with the messages.",
    step3Note: STANDARD_NOTE,
    step3Fields: [
      {
        key: "context",
        label: "Anything else we should know? (optional)",
        kind: "textarea",
        full: true,
        placeholder: "Optional context about the messages or contact address.",
        optional: true,
      },
    ],
    reviewRows: [
      { label: "Request", fallback: "Marketing preferences" },
      { label: "Contact", field: "email", fallback: "Email and/or phone supplied" },
      { label: "Scope", choice: true, fallback: "Selected promotional channels" },
    ],
    nameKey: "name",
    emailKey: "email",
  },

  "privacy-personal-data-request": {
    type: "privacy-personal-data-request",
    path: "/opt-out/privacy-rights",
    label: "Privacy & personal data",
    pageTitle: "Privacy & Personal Data Request | All About Pawz",
    metaDescription:
      "Submit a request to access, correct, or delete personal data, or exercise other privacy choices available to you.",
    heroEyebrow: "06 / Privacy",
    heroTitle: "Your data. Your privacy choices.",
    heroCopy:
      "Submit a request to access, correct, or delete personal data, or exercise other privacy choices available to you.",
    asideCopy:
      "Choose the privacy action that best fits your request. We may need to verify your identity or authority before responding to protect personal information.",
    step3Label: "Context",
    step1Heading: "Privacy request",
    step1Blurb: "Choose the privacy action you want to request.",
    choices: [
      {
        value: "access",
        kicker: "01 / ACCESS",
        title: "Access my data",
        blurb: "Request access to personal data associated with you.",
      },
      {
        value: "correction",
        kicker: "02 / CORRECTION",
        title: "Correct my data",
        blurb: "Request correction of inaccurate personal data.",
      },
      {
        value: "deletion",
        kicker: "03 / DELETION",
        title: "Delete my data",
        blurb: "Request deletion where applicable.",
      },
      {
        value: "other",
        kicker: "04 / OTHER",
        title: "Other privacy choice",
        blurb: "Describe another privacy request or choice.",
      },
    ],
    step2Heading: "Details",
    step2Blurb: "Provide enough information to locate your records and contact you about the request.",
    step2Fields: [
      { key: "name", label: "Full name", kind: "text", placeholder: "Name associated with your account" },
      { key: "email", label: "Email address", kind: "email", placeholder: "name@example.com" },
      {
        key: "accountRef",
        label: "Account or order reference (optional)",
        kind: "text",
        placeholder: "Account ID or order number, if known",
        optional: true,
      },
      {
        key: "jurisdiction",
        label: "State / country of residence",
        kind: "text",
        placeholder: "Your jurisdiction, if relevant to your request",
      },
      {
        key: "records",
        label: "Records or data involved (optional)",
        kind: "textarea",
        full: true,
        placeholder: "Describe the account or data you want us to locate.",
        optional: true,
      },
    ],
    step3Heading: "Request details and verification",
    step3Blurb:
      "Explain the scope of your request. Do not include passwords or unnecessary sensitive information.",
    step3Note: STANDARD_NOTE,
    step3Fields: [
      {
        key: "requestDetails",
        label: "Describe your privacy request",
        kind: "textarea",
        full: true,
        placeholder: "Tell us what data you want to access, correct, delete, or otherwise address.",
      },
      {
        key: "representative",
        label: "Authorized representative (optional)",
        kind: "text",
        placeholder: "If applicable, identify your representative and how we can verify their authority.",
        optional: true,
      },
    ],
    reviewRows: [
      { label: "Request", fallback: "Privacy & personal data" },
      { label: "Identity", field: "name", fallback: "Contact details supplied for verification" },
      { label: "Action", choice: true, fallback: "Selected privacy choice" },
    ],
    nameKey: "name",
    emailKey: "email",
  },

  "do-not-sell-or-share": {
    type: "do-not-sell-or-share",
    path: "/opt-out/do-not-sell",
    label: "Do Not Sell or Share",
    pageTitle: "Do Not Sell or Share My Personal Information | All About Pawz",
    metaDescription:
      "Opt out of the sale and sharing of your personal information, or ask for the personal data we hold about you.",
    heroEyebrow: "08 / PRIVACY CHOICES",
    heroTitle: "Do not sell or share my information.",
    heroCopy:
      "File your opt-out here and it is recorded as a legal request: sale and sharing of your personal information for cross-context behavioral advertising stop, and you can ask for the personal data we hold about you in the same request.",
    asideCopy:
      "This is the legal opt-out, not a cookie toggle. Cookie toggles (including advertising) live in the cookie banner's Customize panel, which you can reopen from this page. We may need to verify your identity before responding to protect personal information.",
    step3Label: "Context",
    step1Heading: "Do Not Sell or Share request",
    step1Blurb: "Choose what you are asking for.",
    choices: [
      {
        value: "do-not-sell-share",
        kicker: "01 / OPT OUT",
        title: "Do not sell or share my personal information",
        blurb: "Opt out of the sale and sharing of your personal information for cross-context behavioral advertising.",
      },
      {
        value: "access",
        kicker: "02 / ACCESS",
        title: "Ask for my data",
        blurb: "Request a copy of the personal data associated with you, alongside or instead of the opt-out.",
      },
    ],
    step2Heading: "Details",
    step2Blurb: "Provide enough information to locate your records and contact you about the request.",
    step2Fields: [
      { key: "name", label: "Full name", kind: "text", placeholder: "Name associated with your account" },
      { key: "email", label: "Email address", kind: "email", placeholder: "name@example.com" },
      {
        key: "accountRef",
        label: "Account or order reference (optional)",
        kind: "text",
        placeholder: "Account ID or order number, if known",
        optional: true,
      },
      {
        key: "jurisdiction",
        label: "State / country of residence",
        kind: "text",
        placeholder: "Your jurisdiction, if relevant to your request",
      },
      {
        key: "records",
        label: "Records or data involved (optional)",
        kind: "textarea",
        full: true,
        placeholder: "Describe the account or data you want us to locate.",
        optional: true,
      },
    ],
    step3Heading: "Request details and verification",
    step3Blurb:
      "Explain the scope of your request. Do not include passwords or unnecessary sensitive information.",
    step3Note: STANDARD_NOTE,
    step3Fields: [
      {
        key: "requestDetails",
        label: "Describe your request",
        kind: "textarea",
        full: true,
        placeholder: "Tell us what you want opted out, or what data you want to ask for.",
      },
      {
        key: "representative",
        label: "Authorized representative (optional)",
        kind: "text",
        placeholder: "If applicable, identify your representative and how we can verify their authority.",
        optional: true,
      },
    ],
    reviewRows: [
      { label: "Request", fallback: "Do Not Sell or Share" },
      { label: "Identity", field: "name", fallback: "Contact details supplied for verification" },
      { label: "Action", choice: true, fallback: "Selected request" },
    ],
    nameKey: "name",
    emailKey: "email",
  },

  "other-support-request": {
    type: "other-support-request",
    path: "/opt-out/other-request",
    label: "Other support request",
    pageTitle: "Other Request | All About Pawz Support",
    metaDescription:
      "If your request does not fit one of the listed categories, tell us what you need and we will route it to the appropriate team.",
    heroEyebrow: "07 / Support",
    heroTitle: "Something else? Start here.",
    heroCopy:
      "If your request does not fit one of the listed categories, tell us what you need and we will route it to the appropriate team.",
    asideCopy:
      "Share the essentials and include any relevant page or case reference. Please do not include passwords, payment card numbers, or other unnecessary sensitive information.",
    step3Label: "Context",
    step1Heading: "Other request",
    step1Blurb: "Choose the closest topic, or select “Other” if none of these fit.",
    choices: [
      {
        value: "account-help",
        kicker: "01 / ACCOUNT",
        title: "Account help",
        blurb: "A question or change related to your account.",
      },
      {
        value: "listing-or-service-issue",
        kicker: "02 / LISTING",
        title: "Listing or service issue",
        blurb: "A concern about a product, seller, or service listing.",
      },
      {
        value: "privacy-or-communications",
        kicker: "03 / PRIVACY",
        title: "Privacy or communications",
        blurb: "A privacy or communication preference not covered elsewhere.",
      },
      {
        value: "other",
        kicker: "04 / OTHER",
        title: "Other",
        blurb: "Something different that needs the right team.",
      },
    ],
    step2Heading: "Details",
    step2Blurb: "Tell us how to contact you and what your request relates to.",
    step2Fields: [
      { key: "name", label: "Your name", kind: "text", placeholder: "Full name" },
      { key: "email", label: "Email address", kind: "email", placeholder: "name@example.com" },
      {
        key: "topic",
        label: "Topic",
        kind: "select",
        options: [
          "Account help",
          "Product or seller listing",
          "Service directory",
          "Privacy or communications",
          "Technical issue",
          "Other",
        ],
      },
      {
        key: "reference",
        label: "Related URL or reference (optional)",
        kind: "url",
        placeholder: "Page URL or relevant reference",
        optional: true,
      },
      {
        key: "summary",
        label: "Request summary",
        kind: "textarea",
        full: true,
        placeholder: "Briefly describe what you need help with.",
      },
    ],
    step3Heading: "Additional context",
    step3Blurb: "Add any details that may help us route your request correctly.",
    step3Note: STANDARD_NOTE,
    step3Fields: [
      {
        key: "desiredOutcome",
        label: "What would you like us to do?",
        kind: "textarea",
        full: true,
        placeholder: "Describe the outcome you are looking for.",
      },
      {
        key: "relatedCase",
        label: "Related case or ticket (optional)",
        kind: "text",
        placeholder: "Existing support ticket or case number, if any",
        optional: true,
      },
    ],
    reviewRows: [
      { label: "Request", fallback: "Other support request" },
      { label: "Topic", field: "topic", fallback: "Selected topic" },
      {
        label: "Summary",
        field: "summary",
        whenSet: "Request details supplied",
        fallback: "Request details supplied",
      },
    ],
    nameKey: "name",
    emailKey: "email",
  },
}
