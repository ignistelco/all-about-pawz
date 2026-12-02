"use client"

import React, { useState } from "react"
import Link from "next/link"
import { SIDEBAR_ICONS } from "./market-ui"
import type { MarketUnifiedNode } from "@/lib/shop/market-data"

// ---------------------------------------------------------------------------
// MarketUnifiedSidebar — the marketplace's category rail, organized by the
// UNIFIED 7 top-level categories (owner directive 2026-10-21): the exact
// same taxonomy as the Pet Education blog.
//
//   Nutrition & Feeding ▾
//     Feeding & Watering ▾          ← /shop/nutrition-and-feeding/feeding-and-watering
//       Dog Bowls & Feeding          ← the live per-animal aisles
//       Cat Bowls & Feeders
//   Grooming & Hygiene ▾            ← ONE grooming hierarchy
//     Grooming Essentials ▾
//       Dog Grooming
//       Cat Grooming & Bathing
//   …
//   Animals ▾                       ← the live species routes
//     Dog ▾ → Cat ▾ → Fish & Aquatics → Bird → Reptile → Small Animal
//
// The expanding-line pattern is the Help Center's (owner: "that same line
// that expands from the sidebar… needs to be present — that is the one
// consistent thing throughout this app"): click a row and its children
// unfold beneath it; the current page's whole trail starts expanded and the
// active row carries the accent. Every row is a REAL crawlable <Link>.
// ---------------------------------------------------------------------------

function isActive(current: string, node: MarketUnifiedNode): boolean {
  if (current === node.href) return true
  return (node.altHrefs ?? []).some((alt) => current === alt)
}

/** A node is in the active trail when the current route IS the node (or a
 *  twin), sits under its href prefix, OR lives anywhere in its subtree —
 *  the Animals category's species routes (/shop/dog…) are not nested under
 *  /shop/animals in the URL space, so the trail must walk the children too. */
function subtreeActive(current: string, node: MarketUnifiedNode): boolean {
  if (isActive(current, node)) return true
  if (current.startsWith(`${node.href}/`)) return true
  return (node.children ?? []).some((c) => subtreeActive(current, c))
}

/** When onSelect is set (the admin panel), a row is a button that reports
 *  the node instead of navigating — the same sidebar, same tree, same
 *  styling, no navigation. Otherwise rows are real crawlable <Link>s. */
function SidebarRowLink({
  node,
  href,
  className,
  active,
  onSelect,
  children,
}: {
  node: MarketUnifiedNode | null
  href: string
  className: string
  active: boolean
  onSelect?: (node: MarketUnifiedNode | null) => void
  children: React.ReactNode
}) {
  if (onSelect) {
    return (
      <button
        type="button"
        onClick={() => onSelect(node)}
        className={className}
        aria-current={active ? "page" : undefined}
      >
        {children}
      </button>
    )
  }
  return (
    <Link href={href} className={className} aria-current={active ? "page" : undefined}>
      {children}
    </Link>
  )
}

export function MarketUnifiedSidebar({
  nodes,
  currentPath,
  allRow,
  onSelect,
}: {
  nodes: MarketUnifiedNode[]
  /** The current route ("" on the /shop landing — everything collapsed). */
  currentPath: string | null
  /** Optional "All Products" reset row (the /shop landing affordance). */
  allRow?: boolean
  /** When set, rows report the clicked node instead of navigating (admin panel). */
  onSelect?: (node: MarketUnifiedNode | null) => void
}) {
  return (
    <div className="taxonomy-tree" id="taxonomyTree">
      {allRow && (
        <div className="sidebar-group">
          <SidebarRowLink
            node={null}
            href="/shop"
            className={`sidebar-category link ${!currentPath || currentPath === "/shop" ? "active" : ""}`}
            active={!currentPath || currentPath === "/shop"}
            onSelect={onSelect}
          >
            <span className="sidebar-left">
              <span className="side-icon" aria-hidden="true">
                {SIDEBAR_ICONS.grid}
              </span>
              <span>All Products</span>
            </span>
          </SidebarRowLink>
        </div>
      )}
      {nodes.map((node) => (
        <UnifiedRow
          key={node.key}
          node={node}
          currentPath={currentPath ?? ""}
          depth={0}
          onSelect={onSelect}
        />
      ))}
    </div>
  )
}

function UnifiedRow({
  node,
  currentPath,
  depth,
  onSelect,
}: {
  node: MarketUnifiedNode
  currentPath: string
  depth: number
  onSelect?: (node: MarketUnifiedNode | null) => void
}) {
  const active = isActive(currentPath, node)
  const trail = subtreeActive(currentPath, node)
  const hasChildren = (node.children ?? []).length > 0
  const [expanded, setExpanded] = useState(trail)

  // The top-level rows carry the animal/category icon; deeper rows are text.
  const icon = depth === 0 && node.icon ? (
    <span className="side-icon" aria-hidden="true">
      {SIDEBAR_ICONS[node.icon] ?? SIDEBAR_ICONS.more}
    </span>
  ) : null

  if (depth === 0) {
    return (
      <div className="sidebar-group">
        <div className="sidebar-category-row">
          <SidebarRowLink
            node={node}
            href={node.href}
            className={`sidebar-category link ${active ? "active" : ""}`}
            active={active}
            onSelect={onSelect}
          >
            <span className="sidebar-left">
              {icon}
              <span>{node.label}</span>
            </span>
          </SidebarRowLink>
          {hasChildren && (
            <button
              type="button"
              className="side-expander"
              aria-expanded={expanded}
              aria-label={`${expanded ? "Collapse" : "Expand"} ${node.label} subcategories`}
              onClick={() => setExpanded((v) => !v)}
            >
              <span className="side-chevron">⌄</span>
            </button>
          )}
        </div>
        {hasChildren && expanded && (
          <div className="sidebar-subitems">
            {node.children!.map((child) => (
              <UnifiedRow
                key={child.key}
                node={child}
                currentPath={currentPath}
                depth={depth + 1}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  // Depth ≥ 1 — the sub rows: expandable when they carry children (the
  // live aisles), plain links when they are leaves.
  if (hasChildren) {
    return (
      <div>
        <div className="sidebar-category-row">
          <SidebarRowLink
            node={node}
            href={node.href}
            className={`sidebar-subcategory link ${active ? "active" : ""}`}
            active={active}
            onSelect={onSelect}
          >
            <span className="sidebar-left">
              <span>{node.label}</span>
            </span>
          </SidebarRowLink>
          <button
            type="button"
            className="side-expander sub"
            aria-expanded={expanded}
            aria-label={`${expanded ? "Collapse" : "Expand"} ${node.label} subcategories`}
            onClick={() => setExpanded((v) => !v)}
          >
            <span className="side-chevron">⌄</span>
          </button>
        </div>
        {expanded && (
          <div className="sidebar-subitems nested">
            {node.children!.map((child) => (
              <UnifiedRow
                key={child.key}
                node={child}
                currentPath={currentPath}
                depth={depth + 1}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <SidebarRowLink
      node={node}
      href={node.href}
      className={`sidebar-subcategory link${depth > 1 ? " deep" : ""} ${active ? "active" : ""}`}
      active={active}
      onSelect={onSelect}
    >
      {node.label}
    </SidebarRowLink>
  )
}
