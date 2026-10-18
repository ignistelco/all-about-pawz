"use client";

// Shared document renderer for every library surface (public Document
// Center, public policy pages, seller docs, admin docs preview).
//
// Bodies are Markdown authored under the library Charter. This component
// renders them with the designed document treatment:
//   - numbered section navigation anchors on H2/H3 (ids for the TOC)
//   - the Charter's five callouts, written in the source as
//       > [!NOTICE]
//       > text…
//     and rendered as labelled boxes with semantic lucide icons
//   - tables, lists, and code in the surface's existing palette
//     (stone/orange on white — no new colors are introduced here).
//
// "tone" adjusts density only: "site" for the public pages, "portal" for
// the in-app portals. Colors and type come from the surfaces' own design
// systems in both cases.

import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BookOpen, Info, Mail, Scale, TriangleAlert } from "lucide-react";

export type DocumentTone = "site" | "portal";

export interface TocEntry {
  depth: 2 | 3;
  text: string;
  id: string;
}

export function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Extract the H2/H3 outline of a Markdown body for the table of contents. */
export function extractToc(body: string): TocEntry[] {
  const out: TocEntry[] = [];
  let inFence = false;
  for (const line of body.split("\n")) {
    if (line.trimStart().startsWith("```")) inFence = !inFence;
    if (inFence) continue;
    const m = line.match(/^(#{2,3})\s+(.+?)\s*$/);
    if (!m) continue;
    const text = m[2].replace(/\*\*/g, "").replace(/`/g, "");
    out.push({ depth: m[1].length as 2 | 3, text, id: headingId(text) });
  }
  return out;
}

const CALLOUT_META: Record<
  string,
  { label: string; Icon: any; box: string; iconClass: string; labelClass: string }
> = {
  DEFINITION: {
    label: "Definition",
    Icon: BookOpen,
    box: "border-stone-300 bg-stone-50",
    iconClass: "text-stone-500",
    labelClass: "text-stone-700",
  },
  NOTICE: {
    label: "Notice",
    Icon: Info,
    box: "border-orange-300 bg-orange-50",
    iconClass: "text-orange-600",
    labelClass: "text-orange-800",
  },
  WARNING: {
    label: "Warning",
    Icon: TriangleAlert,
    box: "border-amber-300 bg-amber-50",
    iconClass: "text-amber-600",
    labelClass: "text-amber-800",
  },
  LIABILITY: {
    label: "Liability",
    Icon: Scale,
    box: "border-stone-800 bg-stone-900",
    iconClass: "text-stone-300",
    labelClass: "text-stone-100",
  },
  CONTACT: {
    label: "Contact",
    Icon: Mail,
    box: "border-orange-300 bg-white",
    iconClass: "text-orange-600",
    labelClass: "text-stone-800",
  },
};

/**
 * Rewrite Charter callout blockquotes into fenced blocks the renderer can
 * intercept:  ```callout-notice … ```  — the fence content is the callout's
 * Markdown, rendered recursively inside the callout box.
 */
export function expandCallouts(body: string): string {
  const lines = body.split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const start = lines[i].match(/^>\s*\[!(DEFINITION|NOTICE|WARNING|LIABILITY|CONTACT)\]\s*(.*)$/);
    if (!start) {
      out.push(lines[i]);
      i++;
      continue;
    }
    const type = start[1].toLowerCase();
    const content: string[] = [];
    if (start[2]) content.push(start[2]);
    i++;
    while (i < lines.length && /^>/.test(lines[i])) {
      content.push(lines[i].replace(/^>\s?/, ""));
      i++;
    }
    out.push("```callout-" + type, ...content, "```", "");
  }
  return out.join("\n");
}

function CalloutBox({ type, text, tone }: { type: string; text: string; tone: DocumentTone }) {
  const meta = CALLOUT_META[type.toUpperCase()] ?? CALLOUT_META.NOTICE;
  const { Icon } = meta;
  const dark = type.toUpperCase() === "LIABILITY";
  return (
    <div className={`my-5 flex gap-3 rounded-md border px-4 py-3.5 ${meta.box}`} role="note">
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${meta.iconClass}`} strokeWidth={1.9} aria-hidden />
      <div className="min-w-0">
        <p
          className={`mb-1 text-[11px] font-bold uppercase tracking-[0.14em] ${meta.labelClass}`}
        >
          {meta.label}
        </p>
        <div className={dark ? "text-stone-200 [&_p]:text-stone-200" : ""}>
          <DocumentBody body={text} tone={tone} nested />
        </div>
      </div>
    </div>
  );
}

function textOf(children: React.ReactNode): string {
  if (children == null) return "";
  if (typeof children === "string") return children;
  if (Array.isArray(children)) return children.map(textOf).join("");
  if (React.isValidElement(children)) return textOf((children.props as any)?.children);
  return "";
}

export function DocumentBody({
  body,
  tone = "site",
  nested = false,
}: {
  body: string;
  tone?: DocumentTone;
  nested?: boolean;
}) {
  const portal = tone === "portal";
  const prose = portal ? "text-[13.5px] leading-[1.75]" : "text-[14.5px] leading-[1.85]";

  const components: Record<string, any> = {
    h1: ({ node, children, ...p }: any) => (
      <h1
        className={`mb-3 mt-7 font-bold text-stone-900 ${portal ? "text-xl" : "text-2xl"}`}
        {...p}
      >
        {children}
      </h1>
    ),
    h2: ({ node, children, ...p }: any) => (
      <h2
        id={headingId(textOf(children))}
        className={`mb-2 mt-8 scroll-mt-24 font-bold text-stone-900 ${portal ? "text-[17px]" : "text-xl"}`}
        {...p}
      >
        {children}
      </h2>
    ),
    h3: ({ node, children, ...p }: any) => (
      <h3
        id={headingId(textOf(children))}
        className={`mb-2 mt-6 scroll-mt-24 font-semibold text-stone-900 ${portal ? "text-[15px]" : "text-lg"}`}
        {...p}
      >
        {children}
      </h3>
    ),
    p: ({ node, ...p }: any) => <p className="my-3 text-stone-700" {...p} />,
    a: ({ node, ...p }: any) => (
      <a
        className="break-words font-medium text-orange-600 underline decoration-orange-200 underline-offset-2 hover:text-orange-700"
        {...p}
      />
    ),
    ul: ({ node, ...p }: any) => <ul className="my-3 list-disc space-y-1.5 pl-6 text-stone-700" {...p} />,
    ol: ({ node, ...p }: any) => <ol className="my-3 list-decimal space-y-1.5 pl-6 text-stone-700" {...p} />,
    li: ({ node, ...p }: any) => <li className="leading-relaxed" {...p} />,
    strong: ({ node, ...p }: any) => <strong className="font-semibold text-stone-900" {...p} />,
    blockquote: ({ node, ...p }: any) => (
      <blockquote className="my-4 border-l-4 border-orange-200 pl-4 italic text-stone-600" {...p} />
    ),
    hr: () => <hr className="my-8 border-stone-200" />,
    table: ({ node, ...p }: any) => (
      <div className="my-5 overflow-x-auto">
        <table className="w-full border-collapse text-left text-[13px]" {...p} />
      </div>
    ),
    th: ({ node, ...p }: any) => (
      <th className="border-b-2 border-stone-300 bg-stone-50 px-3 py-2 font-semibold text-stone-900" {...p} />
    ),
    td: ({ node, ...p }: any) => <td className="border-b border-stone-200 px-3 py-2 text-stone-700" {...p} />,
    code: ({ node, className, children, ...p }: any) => (
      <code
        className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[12.5px] text-stone-800"
        {...p}
      >
        {children}
      </code>
    ),
    pre: ({ node, children, ...p }: any) => {
      // Intercept the callout fences produced by expandCallouts().
      const codeEl = React.Children.toArray(children).find(
        (c) => React.isValidElement(c),
      ) as React.ReactElement<any> | undefined;
      const cls = String(codeEl?.props?.className ?? "");
      const m = cls.match(/language-callout-([a-z]+)/);
      if (m) {
        return <CalloutBox type={m[1]} text={textOf(codeEl?.props?.children).replace(/\n$/, "")} tone={tone} />;
      }
      return (
        <pre className="my-4 overflow-x-auto rounded-md bg-stone-900 p-4 font-mono text-[12.5px] leading-relaxed text-stone-100" {...p}>
          {children}
        </pre>
      );
    },
    img: ({ node, ...p }: any) => <img className="h-auto max-w-full" {...p} alt={p.alt || ""} />,
  };

  return (
    <div className={nested ? "" : prose}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{expandCallouts(body)}</ReactMarkdown>
    </div>
  );
}

/** Numbered table-of-contents rail for a document body. */
export function DocumentToc({
  body,
  className = "",
}: {
  body: string;
  className?: string;
}) {
  const toc = extractToc(body).filter((e) => e.depth === 2);
  if (toc.length < 2) return null;
  return (
    <nav aria-label="Contents" className={className}>
      <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-stone-500">
        Contents
      </p>
      <ol className="space-y-1.5">
        {toc.map((entry, i) => (
          <li key={entry.id}>
            <a
              href={`#${entry.id}`}
              className="group flex items-baseline gap-2.5 text-[13px] leading-snug text-stone-600 hover:text-orange-700"
            >
              <span className="font-mono text-[11px] font-semibold text-orange-600">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="group-hover:underline group-hover:underline-offset-2">
                {entry.text.replace(/^Article\s+\d+\s+—\s+/, "")}
              </span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
