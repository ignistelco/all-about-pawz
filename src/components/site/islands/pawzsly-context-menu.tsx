"use client";

// ---------------------------------------------------------------------------
// PawzslyContextMenu — the hamburger control in the Pawzsly chat header.
// Picking an entry sets Pawzsly's operating context for the conversation
// (Shop / Book / Tele-triage / Telemedicine / Learn / Manage); the host
// component owns the state, acknowledges the switch in-thread, and sends
// the context with every chat request. Presentational: no data, no fetch.
// ---------------------------------------------------------------------------

import { useState } from "react";
import {
  CalendarPlus,
  Check,
  GraduationCap,
  List,
  Stethoscope,
  Storefront,
  UserCircle,
  VideoCamera,
  type Icon,
} from "@phosphor-icons/react";
import {
  PAWZSLY_CONTEXTS,
  PAWZSLY_CONTEXT_META,
  type PawzslyContext,
} from "@/lib/pawzsly/context";

const CONTEXT_ICONS: Record<PawzslyContext, Icon> = {
  shop: Storefront,
  book: CalendarPlus,
  triage: Stethoscope,
  telemedicine: VideoCamera,
  learn: GraduationCap,
  manage: UserCircle,
};

export function PawzslyContextMenu({
  context,
  onSelect,
}: {
  context: PawzslyContext;
  onSelect: (next: PawzslyContext) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Pawzsly mode: ${PAWZSLY_CONTEXT_META[context].label}. Choose a mode`}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-neutral-700 transition-colors hover:bg-neutral-100"
      >
        <List size={19} weight="bold" aria-hidden />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-20 cursor-default" onClick={() => setOpen(false)} aria-hidden />
          <div
            role="menu"
            aria-label="Pawzsly modes"
            className="absolute left-0 top-full z-30 mt-2 w-60 rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-xl"
          >
            <p className="px-3 pb-1 pt-2 text-[10.5px] font-bold uppercase tracking-[0.12em] text-neutral-400">
              Pawzsly mode
            </p>
            {PAWZSLY_CONTEXTS.map((id) => {
              const meta = PAWZSLY_CONTEXT_META[id];
              const CtxIcon = CONTEXT_ICONS[id];
              const active = id === context;
              return (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    setOpen(false);
                    onSelect(id);
                  }}
                  className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] transition-colors hover:bg-neutral-100 ${
                    active ? "font-bold text-neutral-900" : "font-medium text-neutral-600"
                  }`}
                >
                  <CtxIcon size={16} weight={active ? "fill" : "regular"} aria-hidden className="shrink-0" />
                  <span className="flex-1">{meta.label}</span>
                  {active && <Check size={14} weight="bold" aria-hidden className="shrink-0 text-neutral-900" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
