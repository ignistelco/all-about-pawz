#!/usr/bin/env python3
"""Scope the aapawz-landing globals.css under .pawz-landing (v3 — char-level
tokenizer: handles single-line rules, compact '} @media' sequences,
comments anywhere, @media recursion, @keyframes renaming)."""
import re, sys

SRC = "/home/z/my-project/design-imports/aapawz-landing/app/globals.css"
DST = "/home/z/my-project/src/app/landing.css"

ELEMENTS = {"a","button","img","input","select","textarea","form","ul","li","p","h1","h2","h3","h4","span","div","table","header","footer","nav","main","section"}

def transform_selector(sel):
    s = sel.strip()
    if not s: return None
    if s == "*": return ".pawz-landing, .pawz-landing *"
    if s == ":root": return ".pawz-landing"
    if s == "::selection": return ".pawz-landing ::selection"
    if s == "body.lock": return "body.lock"
    if s == "html": return "html:has(.pawz-landing)"
    if s.startswith("html"): return s.replace("html", "html:has(.pawz-landing)", 1)
    if s == "body": return ".pawz-landing"
    if s.startswith("body"): return ".pawz-landing" + s[len("body"):]
    m = re.match(r"[a-zA-Z]+", s)
    if m and m.group(0) in ELEMENTS: return f".pawz-landing {s}"
    return f".pawz-landing {s}"

def transform_list(text):
    parts = [transform_selector(p) for p in text.split(",")]
    parts = [p for p in parts if p]
    if len(parts) == 1: return parts[0]
    return ",\n".join(parts)

def strip_comments(prelude):
    """Split a prelude into (comment_text, selector_text)."""
    out_comments = []
    s = prelude
    while True:
        m = re.search(r"/\*.*?\*/", s, flags=re.S)
        if not m: break
        out_comments.append(m.group(0))
        s = s[:m.start()] + " " + s[m.end():]
    return ("\n".join(c for c in out_comments if c.strip()), s.strip())

def scope_block(css):
    """Transform one CSS text (top-level rules; @media recursed)."""
    out = []
    i, n = 0, len(css)
    while i < n:
        # scan prelude until '{' at this level (skip strings/comments)
        j = i
        prelude = []
        while j < n:
            c = css[j]
            if c == "/" and j+1 < n and css[j+1] == "*":
                end = css.find("*/", j+2)
                end = n if end == -1 else end+2
                prelude.append(css[j:end]); j = end; continue
            if c == '"':
                end = css.find('"', j+1); end = n if end == -1 else end+1
                prelude.append(css[j:end]); j = end; continue
            if c == "{":
                break
            prelude.append(c); j += 1
        prelude_text = "".join(prelude)
        if j >= n:
            # trailing text (comments/whitespace) — emit as-is
            if prelude_text.strip():
                out.append(prelude_text)
            break
        # find matching close brace for this '{'
        depth = 1
        k = j + 1
        while k < n and depth > 0:
            c = css[k]
            if c == "/" and k+1 < n and css[k+1] == "*":
                end = css.find("*/", k+2); k = (n if end == -1 else end+2); continue
            if c == "{": depth += 1
            elif c == "}": depth -= 1
            k += 1
        body = css[j+1:k-1] if depth == 0 else css[j+1:k]
        comments, sel = strip_comments(prelude_text)
        sel_stripped = sel.strip()
        if comments:
            out.append(comments)
        if not sel_stripped:
            # bare braces / stray — emit raw
            out.append(prelude_text + "{" + body + "}")
        elif sel_stripped.startswith("@media"):
            out.append(sel_stripped + " {\n" + scope_block(body) + "\n}")
        elif sel_stripped.startswith("@keyframes"):
            m = re.match(r"(@keyframes\s+)([A-Za-z0-9_-]+)(.*)$", sel_stripped, flags=re.S)
            if m:
                out.append(m.group(1) + "pawz-landing-" + m.group(2) + m.group(3).strip() + " {" + body + "}")
            else:
                out.append(sel_stripped + " {" + body + "}")
        elif sel_stripped.startswith("@"):
            out.append(sel_stripped + " {" + body + "}")
        else:
            t = transform_list(sel_stripped)
            out.append((t if t else sel_stripped) + " {" + body + "}")
        i = k
    return "\n".join(out)

def main():
    css = open(SRC).read()
    css = css.replace('@import "tailwindcss";', "")
    result = scope_block(css)
    result = re.sub(r"animation:\s*drop\b", "animation: pawz-landing-drop", result)
    result = re.sub(r"animation-name:\s*drop\b", "animation-name: pawz-landing-drop", result)
    header = """/* ------------------------------------------------------------------
 * aapawz-landing design system — imported 2026-10-20 from
 * github.com/planvirymarketplace-max/aapawz-landing (reference copy in
 * design-imports/aapawz-landing). Scoped under .pawz-landing: every rule
 * lives inside the landing wrapper, so no existing page's styling is
 * touched. The scope also WINS collisions (.eyebrow, .btn, .container)
 * inside the landing via double-class specificity, while the site's own
 * classes keep working everywhere else.
 * ------------------------------------------------------------------ */

"""
    footer = """
/* Landing drawer scroll-lock (the landing JS toggles body.lock; the rule
 * is inert for every other page — nothing else uses that class). */
body.lock {
  overflow: hidden;
}
"""
    final = header + result + footer
    open(DST, "w").write(final)
    print(f"written {DST}: {len(final.splitlines())} lines")

main()
