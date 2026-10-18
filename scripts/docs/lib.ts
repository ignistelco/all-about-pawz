// Shared library for the document-library tooling (lint, generate, publish).
//
// The rewritten corpus lives in content/library/ and is the single source of
// truth for every document the app serves. Each document is Markdown with a
// small YAML frontmatter block (see CHARTER §4 in the library workspace).
// This module parses that frontmatter (a deliberately small, fixed schema —
// no YAML dependency), walks the corpus, and exposes the taxonomy the app
// stores use (doc_domains / doc_sections / doc_audiences in the Document
// Center; seller_policies for the seller-governance set).

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const CORPUS_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "content", "library");

export const AUDIENCES = [
  "everyone",
  "buyer", "seller", "brand", "manufacturer", "franchise", "vet", "pharmacy",
  "groomer", "employee", "admin", "developer", "internal",
] as const;
export type Audience = (typeof AUDIENCES)[number];

export const AUDIENCE_LABELS: Record<Audience, string> = {
  everyone: "Everyone",
  buyer: "Buyer",
  seller: "Seller",
  brand: "Brand Partner",
  manufacturer: "Manufacturer",
  franchise: "Franchisee",
  vet: "Veterinarian",
  pharmacy: "Pharmacy",
  groomer: "Groomer & Pet Services",
  employee: "Employee",
  admin: "Admin",
  developer: "Developer & Partner",
  internal: "Internal",
};

export interface DomainDef {
  number: string;
  slug: string;
  title: string;
  description: string;
  sort: number;
  dir: string;
}

// Titles/descriptions match the app's DOC_DOMAIN_FALLBACK (src/lib/docs-center.ts).
export const DOMAINS: DomainDef[] = [
  { number: "1", slug: "api", title: "API Development", description: "Reference and developer guides for building on Pawz Shop.", sort: 10, dir: "1-api-platform" },
  { number: "2", slug: "legal", title: "Legal Policies", description: "Binding, versioned policies by audience.", sort: 20, dir: "2-legal-policies" },
  { number: "3", slug: "help", title: "Help Centers", description: "Operational help by portal and audience.", sort: 30, dir: "3-help-portals" },
  { number: "4", slug: "operations", title: "Back-of-House Operations Help", description: "POS, CRM, accounting, settings, CMS, and AI Ops help.", sort: 40, dir: "4-back-of-house" },
];

// Section titles by library number ("2.1"). Slugs derive from the directory
// name minus its numeric prefix ("2.1-everyone" -> "everyone").
export const SECTION_TITLES: Record<string, string> = {
  "1.1": "API Reference",
  "1.2": "Developer Guide",
  "2.1": "Everyone",
  "2.2": "Buyers",
  "2.3": "Sellers",
  "2.4": "Brands and Franchises",
  "2.5": "Veterinary and Pharmacy",
  "2.6": "Groomers",
  "2.7": "Developers and Partners",
  "2.8": "Internal Policies",
  "2.9": "Regulatory",
  "3.1": "Public Website",
  "3.2": "Customer Portal",
  "3.3": "Seller Center",
  "3.4": "Brand, Manufacturer and Franchise",
  "3.6": "Groomer Services",
  "3.7": "Employee Portal",
  "3.8": "Franchise Portal",
  "3.9": "Admin Portal",
  "3.11": "Learning Portal",
  "3.12": "Corporate and Legal",
  "4.1": "Point of Sale",
  "4.2": "CRM",
  "4.3": "Accounting",
  "4.4": "Organization Settings",
  "4.5": "CMS",
  "4.6": "AI Operations",
};

// Which template each library section must use (Charter §§5–8).
export const SECTION_TEMPLATE: Record<string, string> = {
  "1.1": "C", "1.2": "C",
  "2.1": "A", "2.2": "A", "2.3": "A", "2.4": "A", "2.5": "A", "2.6": "A", "2.7": "A", "2.8": "A", "2.9": "A",
  "3.1": "B", "3.2": "B", "3.3": "B", "3.4": "B", "3.6": "B", "3.7": "B", "3.8": "B", "3.9": "B", "3.11": "B", "3.12": "D",
  "4.1": "D", "4.2": "D", "4.3": "D", "4.4": "D", "4.5": "D", "4.6": "D",
};

export interface SellerPolicyMeta {
  layer: string;
  category: string;
}

export interface LibraryDoc {
  /** Path relative to content/library/, POSIX separators. */
  relPath: string;
  absPath: string;
  number: string;
  title: string;
  slug: string;
  audience: string;
  template: string;
  contentType: string;
  sellerPolicy: SellerPolicyMeta | null;
  origin: string;
  source: string;
  body: string;
  raw: string;
  sha256: string;
  wordCount: number;
  domain: DomainDef;
  sectionNumber: string;
  sectionSlug: string;
  sectionTitle: string;
}

/** The public policy page's slug algorithm (src/app/(site)/policies/[slug]/page.tsx). */
export function policySlug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function unquote(v: string): string {
  const t = v.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

/** Parse the fixed-schema frontmatter. Returns null when absent/malformed. */
export function parseFrontmatter(raw: string): { data: Record<string, unknown>; body: string } | null {
  if (!raw.startsWith("---\n")) return null;
  const end = raw.indexOf("\n---\n", 4);
  if (end < 0) return null;
  const block = raw.slice(4, end);
  const body = raw.slice(end + 5);
  const data: Record<string, unknown> = {};
  const lines = block.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const m = line.match(/^([a-z_]+):\s*(.*)$/);
    if (!m) return null;
    const key = m[1];
    const rest = m[2].trim();
    if (rest === "" ) {
      // Nested block (only seller_policy uses this).
      const nested: Record<string, string> = {};
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
        i++;
        const nm = lines[i].match(/^\s+([a-z_]+):\s*(.*)$/);
        if (!nm) return null;
        nested[nm[1]] = unquote(nm[2]);
      }
      data[key] = nested;
    } else if (rest === "null" || rest === "~") {
      data[key] = null;
    } else if (rest.startsWith("{") && rest.endsWith("}")) {
      const inner: Record<string, string> = {};
      for (const part of rest.slice(1, -1).split(",")) {
        const pm = part.match(/\s*([a-z_]+):\s*(.*)\s*/);
        if (!pm) return null;
        inner[pm[1]] = unquote(pm[2]);
      }
      data[key] = inner;
    } else {
      data[key] = unquote(rest);
    }
  }
  return { data, body };
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".md")) out.push(p);
  }
}

/** "2-1-19" filename prefix -> "2.1.19"; null when the name carries no number. */
export function numberFromFileName(name: string): string | null {
  const m = name.match(/^(\d+)-(\d+)-(\d+)-/);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : null;
}

export function loadCorpus(root: string = CORPUS_ROOT): LibraryDoc[] {
  const files: string[] = [];
  walk(root, files);
  const docs: LibraryDoc[] = [];
  for (const absPath of files) {
    const relPath = relative(root, absPath).split("\\").join("/");
    const raw = readFileSync(absPath, "utf8");
    const parts = relPath.split("/");
    const domain = DOMAINS.find((d) => d.dir === parts[0]);
    if (!domain) throw new Error(`Unknown domain directory: ${parts[0]} (${relPath})`);
    const sectionDir = parts[1] ?? "";
    const sm = sectionDir.match(/^(\d+)\.(\d+)-/);
    const sectionNumber = sm ? `${sm[1]}.${sm[2]}` : "";
    const sectionSlug = sectionDir.replace(/^\d+\.\d+-/, "");
    const fm = parseFrontmatter(raw);
    const data = (fm?.data ?? {}) as Record<string, any>;
    const body = fm?.body ?? raw;
    docs.push({
      relPath,
      absPath,
      number: String(data.number ?? ""),
      title: String(data.title ?? ""),
      slug: String(data.slug ?? ""),
      audience: String(data.audience ?? ""),
      template: String(data.template ?? ""),
      contentType: String(data.content_type ?? ""),
      sellerPolicy: (data.seller_policy as SellerPolicyMeta | null) ?? null,
      origin: String(data.origin ?? ""),
      source: String(data.source ?? ""),
      body,
      raw,
      sha256: createHash("sha256").update(raw).digest("hex"),
      wordCount: body.split(/\s+/).filter(Boolean).length,
      domain,
      sectionNumber,
      sectionSlug,
      sectionTitle: SECTION_TITLES[sectionNumber] ?? sectionSlug,
    });
  }
  docs.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return docs;
}

/** Deterministic sort key from a library number ("2.1.19" -> 20119). */
export function numberSort(number: string): number {
  const p = number.split(".").map((x) => parseInt(x, 10) || 0);
  return (p[0] ?? 0) * 10000 + (p[1] ?? 0) * 100 + (p[2] ?? 0);
}

export const CALLOUT_TYPES = ["DEFINITION", "NOTICE", "WARNING", "LIABILITY", "CONTACT"] as const;

export const BANNED_PATTERNS: { label: string; re: RegExp }[] = [
  { label: "canonical (family)", re: /canonical/i },
  { label: "governance architecture", re: /governance architecture/i },
  { label: "architectural intent", re: /architectural intent/i },
  { label: "Enforcement Ladder", re: /enforcement ladder/i },
  { label: "operationalized", re: /operationalized/i },
  { label: "algorithmic sovereignty", re: /algorithmic sovereignty/i },
  { label: "tombstone", re: /tombstone/i },
  { label: "GOV- document code", re: /\bGOV-[A-Z]{2,}-[0-9]{2,}\b/ },
  { label: "author name (Jaizon)", re: /jaizon/i },
  { label: "status: draft", re: /\bdraft\b/i },
  { label: "unpublished", re: /unpublished/i },
  { label: "not yet in effect", re: /not yet in effect/i },
  { label: "document presents itself as not in effect", re: /(this (document|policy|agreement|instrument))[^.]{0,40}?\bis (not (yet )?(in effect|effective|published)|a draft)\b|not part of the published/i },
  { label: "TBD", re: /\bTBD\b/ },
  { label: "provenance block", re: /provenance\s*(\(|:|—)/i },
  { label: "Owner: line", re: /^\s*\**\s*Owner\s*:/im },
  { label: "Classification: line", re: /classification\s*:/i },
  { label: "HTML comment", re: /<!--/ },
  // --- Internal implementation exposure (owner ruling 2026-10-18) ----------
  // Published documents state the parties' rights, obligations, and the
  // Platform's external interfaces. They never describe how the app is
  // built: no vendor internals, no repository paths, no key or row-level
  // security mechanics, no database table inventories, no migration
  // references, no internal hostnames or record identifiers.
  { label: "Supabase (vendor internals)", re: /\bsupabase\b/i },
  { label: "PostgREST", re: /postgrest/i },
  { label: "repository path (src/app, src/lib)", re: /\bsrc\/(app|lib|components)\// },
  { label: "repository path (supabase/functions)", re: /supabase\/functions\// },
  { label: "route.ts file reference", re: /route\.ts\b/ },
  { label: "service_role / service role", re: /service[_\s-]?role/i },
  { label: "tenant_id column", re: /tenant_id/ },
  { label: "internal tenant UUID", re: /b2a3b20c-9816-5518-92db-f9395c063acd/ },
  { label: "database table inventory (commerce_/erp_/doc_)", re: /\b(commerce|erp|doc)_[a-z]+\b/ },
  { label: "migration reference", re: /\bmigration\s+(number\s+|no\.\s*|#\s*)?20\d{6}\b/i },
  { label: "migration file path", re: /supabase\/migrations\// },
  { label: "Vercel (hosting internals)", re: /\bvercel\b/i },
  { label: "Next.js (framework internals)", re: /next\.js/i },
];

export const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

export function emailAllowed(email: string): boolean {
  const e = email.toLowerCase();
  if (e === "support@aapawz.com" || e === "legal@aapawz.com") return true;
  const domain = e.split("@")[1] ?? "";
  return domain === "example.com" || domain === "example.org" || domain.endsWith(".example");
}
