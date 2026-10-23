#!/usr/bin/env node
/**
 * Sentry triage for All About Pawz — the dedicated Sentry watch loop's pull.
 *
 * Reads SENTRY_AUTH_TOKEN from the environment (it is never printed, logged,
 * or written to any output). Pulls from the Sentry API:
 *   (a) unresolved issues for the project, sorted by frequency, each with its
 *       latest event's top stack frames;
 *   (b) the project's performance transactions, slowest p95 first.
 *
 * Writes <out>/triage.json and <out>/triage.md (default out dir:
 * "sentry-triage" in the current working directory; override with
 * SENTRY_TRIAGE_OUT). Org/project default to all-about-pawz-llc/allaboutpawz
 * and can be overridden with SENTRY_ORG / SENTRY_PROJECT.
 *
 * Usage:
 *   SENTRY_AUTH_TOKEN=… node scripts/sentry-triage.mjs
 *
 * Coordinator verification artifacts (the SDK setup test events) are flagged
 * `verificationArtifact: true` in the report and excluded from fix counts —
 * they prove ingestion works; they are not app defects.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const API_BASE = "https://us.sentry.io/api/0";
const ORG = process.env.SENTRY_ORG || "all-about-pawz-llc";
const PROJECT = process.env.SENTRY_PROJECT || "allaboutpawz";
const OUT_DIR = process.env.SENTRY_TRIAGE_OUT || "sentry-triage";
const ISSUES_STATS_PERIOD = process.env.SENTRY_ISSUES_PERIOD || "14d";
const PERF_STATS_PERIOD = process.env.SENTRY_PERF_PERIOD || "24h";
const REQUEST_TIMEOUT_MS = 30_000;

// Titles (substrings) of the coordinator's SDK-verification test events.
const VERIFICATION_ARTIFACT_MARKERS = [
  "AAPAWZ Sentry setup verification",
  "Sentry.captureException is not a function",
];

const token = process.env.SENTRY_AUTH_TOKEN;
if (!token) {
  console.error(
    "SENTRY_AUTH_TOKEN is not set. Export the Sentry auth token in the environment and re-run."
  );
  process.exit(2);
}

async function api(pathname, params = {}) {
  const url = new URL(API_BASE + pathname);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Sentry API ${res.status} on ${pathname}: ${body.slice(0, 200)}`);
  }
  return { data: await res.json(), link: res.headers.get("link") || "" };
}

function nextCursor(linkHeader) {
  // Link: <url>; rel="next"; results="true"; cursor="…"
  for (const part of linkHeader.split(",")) {
    if (part.includes('rel="next"') && part.includes('results="true"')) {
      const m = part.match(/cursor="([^"]+)"/);
      if (m) return m[1];
    }
  }
  return null;
}

async function fetchAllIssues() {
  const issues = [];
  let cursor = null;
  do {
    const params = {
      query: "is:unresolved",
      sort: "freq",
      statsPeriod: ISSUES_STATS_PERIOD,
      limit: "100",
    };
    if (cursor) params.cursor = cursor;
    const { data, link } = await api(
      `/projects/${ORG}/${PROJECT}/issues/`,
      params
    );
    issues.push(...data);
    cursor = nextCursor(link);
  } while (cursor);
  return issues;
}

function topFramesFromEvent(event) {
  const entries = event?.entries || [];
  const exc = entries.find((e) => e.type === "exception");
  const values = exc?.data?.values || [];
  const frames = values[0]?.stacktrace?.frames || [];
  // Sentry orders frames oldest-first; the crash point is last.
  return frames
    .slice(-6)
    .reverse()
    .map((f) => {
      const file = f.filename || f.module || "<unknown>";
      const loc = f.lineNo ? `${file}:${f.lineNo}` : file;
      return f.function ? `${loc} in ${f.function}` : loc;
    });
}

async function fetchLatestEvent(issueId) {
  const { data } = await api(
    `/organizations/${ORG}/issues/${issueId}/events/latest/`
  );
  return data;
}

async function fetchPerformanceRows(projectId) {
  const url = new URL(`${API_BASE}/organizations/${ORG}/events/`);
  url.searchParams.append("dataset", "transactions");
  url.searchParams.append("field", "transaction");
  url.searchParams.append("field", "count()");
  url.searchParams.append("field", "p95(transaction.duration)");
  url.searchParams.append("field", "avg(transaction.duration)");
  url.searchParams.set("query", "event.type:transaction");
  url.searchParams.set("sort", "-p95(transaction.duration)");
  url.searchParams.set("statsPeriod", PERF_STATS_PERIOD);
  url.searchParams.set("project", String(projectId));
  url.searchParams.set("per_page", "25");
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Sentry API ${res.status} on events: ${body.slice(0, 200)}`);
  }
  const data = await res.json();
  return (data.data || []).map((row) => ({
    transaction: row.transaction,
    count: row["count()"],
    p95DurationMs: Math.round(row["p95(transaction.duration)"] || 0),
    avgDurationMs: Math.round(row["avg(transaction.duration)"] || 0),
  }));
}

function isVerificationArtifact(title) {
  return VERIFICATION_ARTIFACT_MARKERS.some((m) => (title || "").includes(m));
}

function renderMarkdown(report) {
  const lines = [];
  lines.push(`# Sentry Triage — ${report.project}`);
  lines.push("");
  lines.push(`Generated: ${report.generatedAt}`);
  lines.push(
    `Unresolved issues: ${report.counts.unresolved} (${report.counts.real} real, ${report.counts.verificationArtifacts} verification artifacts)`
  );
  lines.push("");
  if (report.issues.length === 0) {
    lines.push("## Issues");
    lines.push("");
    lines.push("No unresolved issues returned by the Sentry API for this period.");
    lines.push("");
  } else {
    lines.push("## Issues (by frequency)");
    lines.push("");
    for (const issue of report.issues) {
      const tag = issue.verificationArtifact ? " [verification artifact — excluded]" : "";
      lines.push(
        `### ${issue.title}${tag}`
      );
      lines.push(
        `- Count: ${issue.count} · Level: ${issue.level} · First seen: ${issue.firstSeen} · Last seen: ${issue.lastSeen}`
      );
      lines.push(`- Culprit: ${issue.culprit || "(none reported)"}`);
      if (issue.permalink) lines.push(`- Sentry: ${issue.permalink}`);
      if (issue.topFrames.length) {
        lines.push("- Top frames:");
        for (const f of issue.topFrames) lines.push(`  - \`${f}\``);
      }
      lines.push("");
    }
  }
  lines.push(`## Performance (transactions, ${report.performance.period}, slowest p95 first)`);
  lines.push("");
  if (report.performance.error) {
    lines.push(`Performance data unavailable: ${report.performance.error}`);
  } else if (report.performance.transactions.length === 0) {
    lines.push("No transactions recorded in this period.");
  } else {
    lines.push("| Transaction | Count | p95 (ms) | avg (ms) |");
    lines.push("|---|---:|---:|---:|");
    for (const t of report.performance.transactions) {
      lines.push(`| ${t.transaction} | ${t.count} | ${t.p95DurationMs} | ${t.avgDurationMs} |`);
    }
  }
  lines.push("");
  return lines.join("\n");
}

async function main() {
  const generatedAt = new Date().toISOString();
  const notes = [];

  const { data: project } = await api(`/projects/${ORG}/${PROJECT}/`);
  const rawIssues = await fetchAllIssues();

  const issues = [];
  for (const raw of rawIssues) {
    const title = raw.title || raw.metadata?.title || "(untitled)";
    let topFrames = [];
    try {
      const event = await fetchLatestEvent(raw.id);
      topFrames = topFramesFromEvent(event);
    } catch (e) {
      notes.push(`Latest event for issue ${raw.id} unavailable: ${e.message}`);
    }
    issues.push({
      id: raw.id,
      shortId: raw.shortId,
      title,
      culprit: raw.culprit || null,
      level: raw.level,
      status: raw.status,
      count: Number(raw.count || 0),
      userCount: raw.userCount || 0,
      firstSeen: raw.firstSeen,
      lastSeen: raw.lastSeen,
      permalink: raw.permalink || null,
      platform: raw.platform || null,
      verificationArtifact: isVerificationArtifact(title),
      topFrames,
    });
  }

  let performance = { period: PERF_STATS_PERIOD, transactions: [], error: null };
  try {
    performance.transactions = await fetchPerformanceRows(project.id);
  } catch (e) {
    performance.error = e.message;
  }

  const report = {
    generatedAt,
    org: ORG,
    project: PROJECT,
    projectId: project.id,
    counts: {
      unresolved: issues.length,
      verificationArtifacts: issues.filter((i) => i.verificationArtifact).length,
      real: issues.filter((i) => !i.verificationArtifact).length,
    },
    issues,
    performance,
    notes,
  };

  await mkdir(OUT_DIR, { recursive: true });
  const jsonPath = path.join(OUT_DIR, "triage.json");
  const mdPath = path.join(OUT_DIR, "triage.md");
  await writeFile(jsonPath, JSON.stringify(report, null, 2) + "\n");
  await writeFile(mdPath, renderMarkdown(report));

  console.log(
    `Triage complete: ${report.counts.unresolved} unresolved issue(s) — ${report.counts.real} real, ${report.counts.verificationArtifacts} verification artifact(s); ${performance.transactions.length} transaction group(s).`
  );
  console.log(`Wrote ${jsonPath} and ${mdPath}`);
  if (performance.error) {
    console.log(`Performance pull failed: ${performance.error}`);
  }
}

main().catch((e) => {
  console.error(`sentry-triage failed: ${e.message}`);
  process.exit(1);
});
