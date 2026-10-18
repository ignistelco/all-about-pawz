// QA lint for the rewritten document library (Charter §11).
//
// Run: bun scripts/docs/lint.ts [path-to-corpus]
// Exit code 0 = zero violations. Every rule here is from the Charter; a
// document that fails lint is not finished, whatever its prose quality.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AUDIENCES, BANNED_PATTERNS, CALLOUT_TYPES, EMAIL_RE, SECTION_TEMPLATE,
  emailAllowed, loadCorpus, numberFromFileName, policySlug,
} from "./lib";

const root = process.argv[2];
const docs = loadCorpus(root ? `${process.cwd()}/${root}` : undefined);

const violations: string[] = [];
const fail = (doc: string, rule: string, detail = "") =>
  violations.push(`${doc} :: ${rule}${detail ? ` :: ${detail}` : ""}`);

const numbers = new Set(docs.map((d) => d.number));
const sections = new Set(docs.map((d) => d.sectionNumber));

const TEMPLATE_A_REQUIRED: [string, RegExp][] = [
  ["Introduction and Scope", /introduction and scope/i],
  ["Definitions", /^#{2}\s.*definitions/im],
  ["Liability article", /^#{2}\s.*liabilit/im],
  ["Indemnification article", /^#{2}\s.*indemnif/im],
  ["Enforcement and Appeals article", /^#{2}\s.*enforcement and appeals/im],
  ["Term and Termination article", /^#{2}\s.*term and termination/im],
  ["Dispute Resolution article", /^#{2}\s.*dispute resolution/im],
  ["General Provisions article", /^#{2}\s.*general provisions/im],
];

for (const doc of docs) {
  const at = doc.relPath;

  // --- Frontmatter presence and schema -------------------------------------
  if (!doc.number || !doc.title || !doc.slug || !doc.audience || !doc.template) {
    fail(at, "frontmatter incomplete", "number/title/slug/audience/template are required");
  }
  const fileNumber = numberFromFileName(at.split("/").pop() ?? "");
  if (fileNumber && doc.number !== fileNumber) {
    fail(at, "number disagrees with file name", `frontmatter ${doc.number} vs file ${fileNumber}`);
  }
  if (!numbers.has(doc.number)) fail(at, "number not registered");
  if (doc.slug !== policySlug(doc.title)) {
    fail(at, "slug disagrees with title", `slug "${doc.slug}" vs title-derived "${policySlug(doc.title)}"`);
  }
  if (!AUDIENCES.includes(doc.audience as (typeof AUDIENCES)[number])) {
    fail(at, "audience not in taxonomy", doc.audience);
  }
  const wantTemplate = SECTION_TEMPLATE[doc.sectionNumber];
  if (wantTemplate && doc.template !== wantTemplate) {
    fail(at, "template disagrees with section", `section ${doc.sectionNumber} requires ${wantTemplate}, got ${doc.template}`);
  }
  if (doc.sectionNumber.startsWith("2.") && doc.contentType !== "policy") {
    fail(at, "legal document must be content_type policy", doc.contentType);
  }
  if (!doc.sectionNumber.startsWith("2.") && doc.contentType !== "article") {
    fail(at, "non-legal document must be content_type article", doc.contentType);
  }
  if (doc.origin !== "rebuild" && doc.origin !== "gap-fill") {
    fail(at, "origin must be rebuild or gap-fill", doc.origin);
  }
  if (!doc.source) fail(at, "source missing");

  // --- seller_policy discipline --------------------------------------------
  if (doc.sellerPolicy) {
    if (!doc.sectionNumber.startsWith("2.3")) {
      fail(at, "seller_policy set outside §2.3", doc.sectionNumber);
    }
    if (!["Agreement", "Policy", "Standard", "Program Terms"].includes(doc.sellerPolicy.layer)) {
      fail(at, "seller_policy layer invalid", doc.sellerPolicy.layer);
    }
    if (!doc.sellerPolicy.category) fail(at, "seller_policy category empty");
  }

  // --- H1 agreement ----------------------------------------------------------
  const h1 = doc.body.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (!h1) fail(at, "no H1");
  else if (h1 !== doc.title) fail(at, "H1 disagrees with frontmatter title", `"${h1}" vs "${doc.title}"`);

  // --- Banned content ---------------------------------------------------------
  for (const { label, re } of BANNED_PATTERNS) {
    const m = doc.raw.match(new RegExp(re.source, re.flags.includes("i") ? "gi" : "g"));
    if (m) fail(at, `banned content: ${label}`, `${m.length} occurrence(s)`);
  }

  // --- Emails ------------------------------------------------------------------
  for (const email of doc.raw.match(EMAIL_RE) ?? []) {
    if (!emailAllowed(email)) fail(at, "non-permitted email", email);
  }

  // --- Callouts ------------------------------------------------------------------
  for (const m of doc.body.matchAll(/>\s*\[!([A-Z]+)\]/g)) {
    if (!CALLOUT_TYPES.includes(m[1] as (typeof CALLOUT_TYPES)[number])) {
      fail(at, "unknown callout type", m[1]);
    }
  }

  // --- Cross-references ------------------------------------------------------------
  for (const m of doc.body.matchAll(/§\s*(\d+)\.(\d+)\.(\d+)/g)) {
    const ref = `${m[1]}.${m[2]}.${m[3]}`;
    if (!numbers.has(ref)) fail(at, "cross-reference does not resolve", `§${ref}`);
  }
  for (const m of doc.body.matchAll(/§\s*(\d+)\.(\d+)(?!\.\d)/g)) {
    // Library sections live in domains 1–4; anything larger is a statutory
    // citation (e.g. Cal. Civ. Code §1798.100, 47 CFR §64.1200), not a
    // library reference.
    if (Number(m[1]) > 4) continue;
    const ref = `${m[1]}.${m[2]}`;
    if (!sections.has(ref)) fail(at, "section reference does not resolve", `§${ref}`);
  }

  // --- Template A anatomy ------------------------------------------------------------
  if (doc.template === "A") {
    if (!doc.body.includes("**Effective Date:** October 15, 2026")) {
      fail(at, "caption: effective date missing or wrong");
    }
    if (!doc.body.includes("**Version:** 1.0")) fail(at, "caption: version missing");
    if (!doc.body.includes("**Applies to:**")) fail(at, "caption: applies-to missing");
    for (const [label, re] of TEMPLATE_A_REQUIRED) {
      if (!re.test(doc.body)) fail(at, `Template A article missing: ${label}`);
    }
    // The Dispute Resolution article incorporates §2.1.36 — except in §2.1.36 itself.
    if (doc.number !== "2.1.36" && !/2\.1\.36/.test(doc.body)) {
      fail(at, "Dispute Resolution article does not incorporate §2.1.36");
    }
  }
}

// --- Duplicate slugs (the doc store enforces UNIQUE (tenant_id, slug)) -------
const bySlug = new Map<string, string[]>();
for (const d of docs) bySlug.set(d.slug, [...(bySlug.get(d.slug) ?? []), d.relPath]);
for (const [slug, paths] of bySlug) {
  if (paths.length > 1) fail(paths.join(" + "), "duplicate slug", slug);
}

// --- Duplicate numbers ---------------------------------------------------------
const byNumber = new Map<string, string[]>();
for (const d of docs) byNumber.set(d.number, [...(byNumber.get(d.number) ?? []), d.relPath]);
for (const [n, paths] of byNumber) {
  if (paths.length > 1) fail(paths.join(" + "), "duplicate library number", n);
}

// --- Reader-UI provenance badges (owner ruling 2026-10-18) ------------------
// No production metadata in reader-facing UI: no "[generated]" badges, no
// GeneratedMarker component, no "will be generated" labels in any component
// that renders documents to a reader (public center, policy pages, portal
// doc/policy readers, the admin docs console tree).
const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const UI_SCAN_PATHS = [
  "src/components/site/document-center.tsx",
  "src/components/documents",
  "src/components/admin/docs-admin.tsx",
  "src/app/(site)/docs",
  "src/app/(site)/policies",
  "src/app/(portals)/admin/docs",
  "src/app/(portals)/seller/docs",
  "src/app/(portals)/seller/governance",
  "src/app/(portals)/employee/policies",
];
const UI_BADGE_PATTERNS: { label: string; re: RegExp }[] = [
  { label: "[generated] badge", re: /\[generated\]/i },
  { label: "GeneratedMarker component", re: /GeneratedMarker/ },
  { label: "generated provenance label", re: /will be generated/i },
  { label: "bare 'generated' badge text", re: />\s*generated\s*</i },
];
function scanUiFile(abs: string) {
  const rel = relative(REPO, abs);
  const lines = readFileSync(abs, "utf8").split("\n");
  lines.forEach((line, i) => {
    for (const { label, re } of UI_BADGE_PATTERNS) {
      if (re.test(line)) fail(`${rel}:${i + 1}`, `reader-UI provenance badge: ${label}`);
    }
  });
}
function walkUi(p: string) {
  if (!existsSync(p)) return;
  if (statSync(p).isFile()) {
    if (/\.tsx?$/.test(p)) scanUiFile(p);
    return;
  }
  for (const name of readdirSync(p)) walkUi(join(p, name));
}
for (const p of UI_SCAN_PATHS) walkUi(join(REPO, p));

console.log(`Linted ${docs.length} documents.`);
if (violations.length) {
  console.log(`\n${violations.length} VIOLATION(S):`);
  for (const v of violations) console.log(`  - ${v}`);
  process.exit(1);
}
console.log("Zero violations.");
