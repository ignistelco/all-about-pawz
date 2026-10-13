'use client';

import { useCallback, useEffect, useState } from 'react';
import { Search, Store, Truck, Plus, Barcode, PackagePlus, ArrowRightLeft, AlertTriangle, Download, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  useRestockInventory,
  useAddInventory,
  useExportInventoryCsv,
  useExportInventoryLedger,
  useCommerceAction,
} from '@/hooks/admin/useActions';

type Row = {
  product_id: string; sku: string; name: string; brand: string | null; unit_price: number | string;
  on_hand?: number; reserved?: number; reorder_point?: number; sku_id?: string;
  cost?: number | null; supplier?: string | null; type?: string | null; bin_locations?: string | null;
};
type Data = { counts: { instore: number; dropship: number }; rows: Row[]; page: number; pageSize: number };

const money = (n: number | string | null | undefined) => (n == null ? '—' : `$${Number(n).toFixed(2)}`);

export function InventoryTabs() {
  const [tab, setTab] = useState<'instore' | 'dropship'>('instore');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState('');

  // Quick action hooks — tree §4 inventory actions
  const restock = useRestockInventory();
  const addInventory = useAddInventory();
  const exportCsv = useExportInventoryCsv();
  const exportLedger = useExportInventoryLedger();
  const commerce = useCommerceAction();

  const doRestock = () => {
    const productId = prompt('Product ID or SKU to restock:');
    if (!productId) return;
    const qty = Number(prompt('Quantity to add:', '10') || '0');
    if (!qty) return;
    restock.mutate({ product_id: productId, quantity: qty } as any, {
      onSuccess: () => { setMsg('Restocked.'); load(); },
      onError: (e) => setMsg(e.message),
    });
  };

  const doBarcodeLookup = () => {
    const code = prompt('Scan or enter barcode:');
    if (!code) return;
    commerce.mutate({ action: 'com_barcode_lookup', payload: { barcode: code } }, {
      onSuccess: (res: any) => {
        const d = res?.data || res;
        setMsg(d?.name ? `Found: ${d.name} (SKU ${d.sku || '—'})` : 'No product found for that barcode.');
      },
      onError: (e) => setMsg(e.message),
    });
  };

  const doReceiveShipment = async () => {
    const poId = prompt('Purchase order ID to receive:');
    if (!poId) return;
    // Receive = receive the PO's OUTSTANDING lines in full. The commerce
    // receive action refuses an empty item list on purpose (an empty
    // receive used to flip PO status without moving stock), so fetch the
    // lines, show exactly what will land, and submit explicit quantities
    // (each capped server-side at what was ordered). Partial receipts
    // belong on the Purchase Orders screen, which edits per line.
    try {
      const r = await fetch(`/api/admin/purchase-orders/${encodeURIComponent(poId.trim())}/lines`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg(j.error || 'Could not load that purchase order.'); return; }
      const lines = (j.lines || []) as { sku_id: string; sku_code?: string; description?: string; quantity_ordered: number; quantity_received: number; unit_cost: number }[];
      const outstanding = lines
        .map((l) => ({ ...l, remaining: Number(l.quantity_ordered || 0) - Number(l.quantity_received || 0) }))
        .filter((l) => l.sku_id && l.remaining > 0);
      if (!outstanding.length) {
        setMsg(lines.length ? 'That purchase order has nothing outstanding to receive.' : 'That purchase order has no lines.');
        return;
      }
      const summary = outstanding.map((l) => `${l.remaining} × ${l.sku_code || l.description || 'item'}`).join('\n');
      if (!window.confirm(`Receive the full outstanding shipment?\n\n${summary}`)) return;
      commerce.mutate({
        action: 'com_receive_po',
        payload: {
          po_id: poId.trim(),
          received_items: outstanding.map((l) => ({ sku_id: l.sku_id, quantity: l.remaining, unit_cost: Number(l.unit_cost || 0) })),
        },
      }, {
        onSuccess: () => { setMsg('Shipment received.'); load(); },
        onError: (e) => setMsg(e.message),
      });
    } catch {
      setMsg('Could not load that purchase order.');
    }
  };

  const doTransfer = () => {
    const productId = prompt('Product ID to transfer:');
    if (!productId) return;
    const fromWh = prompt('From warehouse ID:');
    const toWh = prompt('To warehouse ID:');
    const qty = Number(prompt('Quantity:', '1') || '0');
    if (!fromWh || !toWh || !qty) return;
    commerce.mutate({ action: 'com_transfer_stock', payload: { product_id: productId, from_warehouse_id: fromWh, to_warehouse_id: toWh, quantity: qty } }, {
      onSuccess: () => { setMsg('Transfer recorded.'); load(); },
      onError: (e) => setMsg(e.message),
    });
  };

  const doLowStockReport = () => {
    commerce.mutate({ action: 'com_low_stock_report', payload: {} }, {
      onSuccess: (res: any) => {
        const rows = res?.data || res?.rows || [];
        setMsg(Array.isArray(rows) ? `${rows.length} low-stock items found.` : 'Report generated.');
      },
      onError: (e) => setMsg(e.message),
    });
  };

  const doExport = (kind: 'csv' | 'ledger') => {
    const hook = kind === 'csv' ? exportCsv : exportLedger;
    hook.mutate({} as any, {
      onSuccess: (res: any) => {
        // Both exports return a real CSV payload — download it. (The old
        // handler announced "Export started" and delivered nothing.)
        const csv = res?.csv;
        if (csv) {
          const blob = new Blob([csv], { type: 'text/csv' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = kind === 'csv' ? 'inventory-stock.csv' : 'inventory-movements.csv';
          a.click();
          URL.revokeObjectURL(url);
          const n = kind === 'csv' ? (res?.csvData?.totalSkus ?? 0) : (res?.ledgerData?.totalMovements ?? 0);
          setMsg(`Downloaded ${kind === 'csv' ? 'stock levels' : 'movement ledger'} — ${n} row${n === 1 ? '' : 's'}.`);
        } else {
          setMsg('Export returned no data.');
        }
      },
      onError: (e) => setMsg(e.message),
    });
  };

  const load = useCallback(async () => {
    const r = await fetch(`/api/admin/inventory?tab=${tab}&q=${encodeURIComponent(q)}&page=${page}`);
    setData(r.ok ? await r.json() : null);
  }, [tab, q, page]);

  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  async function act(body: object) {
    setMsg('');
    const r = await fetch('/api/admin/inventory', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) setMsg(j.error || 'Failed');
    else await load();
  }

  const tabBtn = (id: 'instore' | 'dropship', label: string, Icon: any, n?: number) => (
    <button
      onClick={() => { setTab(id); setPage(0); setQ(''); }}
      className={cn('flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold', tab === id ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
    >
      <Icon className="size-4" /> {label}{n != null && <span className="rounded-full bg-muted px-2 text-xs">{n.toLocaleString()}</span>}
    </button>
  );

  return (
    <div className="flex w-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4">
        <div className="flex">
          {tabBtn('instore', 'In Store', Store, data?.counts.instore)}
          {tabBtn('dropship', 'Dropship', Truck, data?.counts.dropship)}
        </div>
        <div className="relative my-2">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Search name or SKU"
            className="h-9 w-64 rounded-md border border-border bg-background pl-8 pr-3 text-sm" />
        </div>
      </div>

      <p className="px-4 pt-3 text-xs text-muted-foreground">
        {tab === 'instore'
          ? 'Products on our shelves. Counts come off as POS and in-store pickups sell.'
          : 'Supplier-shipped products. We hold no stock — the supplier ships when an order is paid.'}
      </p>

      {/* Quick actions — tree §4 inventory */}
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
        <button onClick={doRestock} className="inline-flex items-center gap-1.5 rounded border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">
          <PackagePlus className="size-3.5" /> Restock
        </button>
        <button onClick={doBarcodeLookup} className="inline-flex items-center gap-1.5 rounded border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">
          <Barcode className="size-3.5" /> Barcode Lookup
        </button>
        <button onClick={doReceiveShipment} className="inline-flex items-center gap-1.5 rounded border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">
          <Truck className="size-3.5" /> Receive Shipment
        </button>
        <button onClick={doTransfer} className="inline-flex items-center gap-1.5 rounded border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">
          <ArrowRightLeft className="size-3.5" /> Transfer
        </button>
        <button onClick={doLowStockReport} className="inline-flex items-center gap-1.5 rounded border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">
          <AlertTriangle className="size-3.5" /> Low Stock Report
        </button>
        <button onClick={() => doExport('csv')} className="inline-flex items-center gap-1.5 rounded border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">
          <Download className="size-3.5" /> Export CSV
        </button>
        <button onClick={() => doExport('ledger')} className="inline-flex items-center gap-1.5 rounded border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">
          <FileText className="size-3.5" /> Export Ledger
        </button>
      </div>
      {msg && <p className="px-4 pt-2 text-sm text-destructive">{msg}</p>}

      <div className="overflow-x-auto p-4">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="py-2 pr-3">Product</th><th className="pr-3">SKU</th><th className="pr-3">Category</th>
              {tab === 'instore' ? (<><th className="pr-3">On hand</th><th className="pr-3">Reserved</th><th className="pr-3">Reorder at</th><th className="pr-3">Bin</th><th className="pr-3">Price</th><th /></>)
                : (<><th className="pr-3">Supplier</th><th className="pr-3">Cost</th><th className="pr-3">Price</th><th className="pr-3">Margin</th><th /></>)}
            </tr>
          </thead>
          <tbody>
            {(data?.rows || []).map((r) => {
              const margin = r.cost ? Math.round(((Number(r.unit_price) - r.cost) / Number(r.unit_price)) * 100) : null;
              return (
                <tr key={r.sku + r.product_id} className="border-t border-border">
                  <td className="py-2 pr-3"><div className="font-medium">{r.name}</div><div className="text-xs text-muted-foreground">{r.brand}</div></td>
                  <td className="pr-3 font-mono text-xs">{r.sku}</td>
                  <td className="pr-3 text-xs">{r.type || '—'}</td>
                  {tab === 'instore' ? (
                    <>
                      <StockCell value={r.on_hand || 0} onSave={(v) => act({ action: 'set_stock', skuId: r.sku_id, onHand: v })} low={(r.on_hand || 0) <= (r.reorder_point || 0)} />
                      <td className="pr-3">{r.reserved}</td>
                      <StockCell value={r.reorder_point || 0} onSave={(v) => act({ action: 'set_stock', skuId: r.sku_id, onHand: r.on_hand || 0, reorderPoint: v })} />
                      <td className="pr-3 text-xs font-mono">{r.bin_locations || '—'}</td>
                      <td className="pr-3">{money(r.unit_price)}</td>
                      <td><button className="text-xs underline" onClick={() => act({ action: 'make_dropship', productId: r.product_id })}>Make dropship</button></td>
                    </>
                  ) : (
                    <>
                      <td className="pr-3">{r.supplier || '—'}</td><td className="pr-3">{money(r.cost)}</td>
                      <td className="pr-3">{money(r.unit_price)}</td><td className="pr-3">{margin == null ? '—' : `${margin}%`}</td>
                      <td><button className="inline-flex items-center gap-1 text-xs font-semibold underline" onClick={() => act({ action: 'add_in_store', productId: r.product_id })}><Plus className="size-3" />Stock in store</button></td>
                    </>
                  )}
                </tr>
              );
            })}
            {data && data.rows.length === 0 && (
              <tr><td colSpan={9} className="py-10 text-center text-muted-foreground">
                {tab === 'instore' ? 'Nothing stocked in store yet. Open the Dropship tab and choose “Stock in store” on any product you keep on the shelf.' : 'No dropship products match.'}
              </td></tr>
            )}
          </tbody>
        </table>
        <div className="mt-4 flex justify-end gap-2 text-sm">
          <button disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded border border-border px-3 py-1 disabled:opacity-40">Prev</button>
          <button disabled={!data || data.rows.length < data.pageSize} onClick={() => setPage(page + 1)} className="rounded border border-border px-3 py-1 disabled:opacity-40">Next</button>
        </div>
      </div>
    </div>
  );
}

function StockCell({ value, onSave, low }: { value: number; onSave: (v: number) => void; low?: boolean }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <td className="pr-3">
      <input type="number" min={0} value={v} onChange={(e) => setV(e.target.value)}
        onBlur={() => Number(v) !== value && Number(v) >= 0 && onSave(Number(v))}
        className={cn('h-8 w-20 rounded border border-border bg-background px-2', low && 'border-warning text-warning')} />
    </td>
  );
}
