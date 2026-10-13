-- 20261022_tenant_printer_settings.sql
-- Per-tenant station printer preferences (Sunny's printer ruling,
-- 2026-10-13): every print surface (receipts, shipping labels, documents
-- such as packing slips / pick lists / invoices) prints on the printer
-- attached to the device running the app, through the OS print dialog.
-- Web apps cannot enumerate printers, so this table stores only what the
-- app legitimately controls: the paper format each document type is
-- rendered for, and whether the print dialog fires automatically when
-- the document opens. One row per tenant; a missing row means the
-- documented defaults (receipt 80mm, label 4x6, document letter, all
-- auto-print on) — see src/lib/printing/geometry.ts.

CREATE TABLE IF NOT EXISTS public.tenant_printer_settings (
  tenant_id          uuid PRIMARY KEY,
  receipt_paper      text    NOT NULL DEFAULT '80mm',
  receipt_auto_print boolean NOT NULL DEFAULT true,
  label_paper        text    NOT NULL DEFAULT '4x6',
  label_auto_print   boolean NOT NULL DEFAULT true,
  document_paper     text    NOT NULL DEFAULT 'letter',
  document_auto_print boolean NOT NULL DEFAULT true,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tenant_printer_settings IS
  'Per-tenant paper format + auto-print preference per print document type (receipt / label / document). Read by src/lib/printing/settings.ts; written only via /api/admin/settings/printing.';
