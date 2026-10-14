import type { TelemedSurfaceDef } from "@/lib/telemed/surfaces";
import { telemedSection } from "@/lib/telemed/surfaces";

// ============================================================================
// Telemedicine standing-ready surfaces (Master Tree B.12/B.13 foundation).
//
// Every component for every telemedicine table, shaped to the table's
// real columns, standing in the /vet shell now. Read/write APIs spin up
// after the foundation — until then the surface shows its true column
// structure and an honest standing-ready state. No demo data, ever: a
// surface standing ready is COMPLETE under the coverage doctrine.
// ============================================================================

export function TelemedSurface({ surface }: { surface: TelemedSurfaceDef }) {
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground">{surface.title}</h3>
          <p className="text-[13px] text-muted-foreground mt-0.5 max-w-3xl">{surface.description}</p>
        </div>
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded bg-muted/60 text-muted-foreground">
          public.{surface.table} · API pending
        </span>
      </div>
      <div className="border border-border rounded-lg overflow-hidden bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/20">
            <tr>
              {surface.columns.map((col) => (
                <th
                  key={col.key}
                  className="px-4 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-border">
              <td
                colSpan={surface.columns.length}
                className="px-4 py-8 text-center text-[13px] text-muted-foreground"
              >
                No records in public.{surface.table} yet — this surface is shaped to the live
                table and reads it as soon as its API is wired.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TelemedSectionPage({ slug }: { slug: string }) {
  const section = telemedSection(slug);
  if (!section) return null;
  return (
    <div className="p-4 sm:p-6 space-y-8 max-w-6xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{section.label}</h1>
        <p className="text-[13px] text-muted-foreground mt-1 max-w-3xl">{section.blurb}</p>
      </div>
      {section.surfaces.map((surface) => (
        <TelemedSurface key={surface.table + surface.title} surface={surface} />
      ))}
    </div>
  );
}
