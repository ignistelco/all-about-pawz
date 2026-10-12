'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AlertTriangle, Plus, Check, Search, Package, X, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

type StatusFilter = 'all' | 'instock' | 'lowstock';
type Tab = 'instore' | 'dropship';

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All Statuses' },
  { value: 'instock', label: 'In Stock' },
  { value: 'lowstock', label: 'Low Stock' },
];

interface InventoryItem {
  id: string;
  product_id: string;
  sku_id?: string;
  sku: string;
  name: string;
  brand?: string;
  category: string;
  price: number;
  cost?: number;
  currentStock: number;
  minStock: number;
  reserved?: number;
  supplier?: string;
  isLow: boolean;
}

export const InventoryView: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [tab, setTab] = useState<Tab>('instore');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [counts, setCounts] = useState({ instore: 0, dropship: 0 });

  const fetchInventory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        tab,
        q: searchQuery,
        page: '0',
      });
      const res = await fetch(`/api/admin/inventory?${params}`, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (data.error) {
        throw new Error(data.error);
      }

      setCounts(data.counts || { instore: 0, dropship: 0 });

      const mapped: InventoryItem[] = (data.rows || []).map((r: any) => {
        if (tab === 'instore') {
          const stock = Number(r.on_hand || 0);
          const min = Number(r.reorder_point || 5);
          return {
            id: r.sku_id || r.product_id,
            product_id: r.product_id,
            sku_id: r.sku_id,
            sku: r.sku || '',
            name: r.name || '',
            brand: r.brand,
            category: 'In-Store',
            price: Number(r.unit_price || 0),
            currentStock: stock,
            minStock: min,
            reserved: Number(r.reserved || 0),
            isLow: stock <= min,
          };
        } else {
          // Dropship: no physical stock, supplier fulfills
          return {
            id: r.product_id,
            product_id: r.product_id,
            sku: r.sku || '',
            name: r.name || '',
            brand: r.brand,
            category: r.type || 'Dropship',
            price: Number(r.unit_price || 0),
            cost: Number(r.cost || 0),
            currentStock: -1, // N/A for dropship
            minStock: 0,
            supplier: r.supplier,
            isLow: false,
          };
        }
      });

      setItems(mapped);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load inventory');
    } finally {
      setLoading(false);
    }
  }, [tab, searchQuery]);

  useEffect(() => {
    const t = setTimeout(fetchInventory, 300); // debounce search
    return () => clearTimeout(t);
  }, [fetchInventory]);

  const filtered = items.filter((item) => {
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'instock' && !item.isLow) ||
      (statusFilter === 'lowstock' && item.isLow);
    return matchesStatus;
  });

  const totalItems = tab === 'instore' ? counts.instore : counts.dropship;
  const lowStockCount = items.filter((i) => i.isLow).length;
  const inStockCount = items.length - lowStockCount;
  const totalValue = items.reduce((sum, i) => sum + (i.currentStock > 0 ? i.currentStock * i.price : 0), 0);

  return (
    <div className="flex flex-col w-full bg-background text-foreground min-h-full">
      {/* STATUS STRIP */}
      <div className="w-full bg-muted/60 border-b border-border px-4 py-2 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className={cn("size-2 rounded-full shrink-0", error ? "bg-destructive" : "bg-success animate-pulse")}></span>
          <span className="font-medium text-[11px] text-muted-foreground">
            {tab === 'instore' ? 'In-Store Inventory' : 'Dropship Catalog'}
          </span>
        </div>
        <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
          <span className="font-medium">
            Items: <span className="text-foreground font-semibold">{totalItems}</span>
          </span>
          {tab === 'instore' && (
            <>
              <span className="font-medium">
                Low Stock: <span className={cn('font-semibold', lowStockCount > 0 ? 'text-warning' : 'text-success')}>{lowStockCount}</span>
              </span>
              <span className="font-medium">
                Value: <span className="text-primary font-semibold tabular-nums">${totalValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </span>
            </>
          )}
        </div>
      </div>

      {/* PAGE HEADER */}
      <div className="p-6 border-b border-border bg-background flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
              {tab === 'instore' ? 'In-Store Inventory' : 'Dropship Products'}
            </h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-muted text-muted-foreground border border-border">
              {totalItems} Items
            </span>
          </div>
          <p className="text-[13px] text-muted-foreground mt-1 max-w-2xl leading-relaxed">
            {tab === 'instore'
              ? 'Physical stock on your shelves. Monitor reorder thresholds and total inventory value.'
              : 'Supplier-fulfilled products. No physical stock held — the supplier ships directly.'}
          </p>
          {/* Tab switcher */}
          <div className="mt-3 inline-flex rounded-md border border-border overflow-hidden">
            <button
              onClick={() => setTab('instore')}
              className={cn(
                "px-4 py-1.5 text-[12px] font-medium transition-colors cursor-pointer",
                tab === 'instore' ? "bg-primary text-primary-foreground" : "bg-background hover:bg-muted"
              )}
            >
              In-Store ({counts.instore})
            </button>
            <button
              onClick={() => setTab('dropship')}
              className={cn(
                "px-4 py-1.5 text-[12px] font-medium transition-colors cursor-pointer",
                tab === 'dropship' ? "bg-primary text-primary-foreground" : "bg-background hover:bg-muted"
              )}
            >
              Dropship ({counts.dropship})
            </button>
          </div>
        </div>
      </div>

      {/* CONTENT */}
      <div className="p-6 space-y-6">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="size-8 animate-spin text-muted-foreground" />
            <span className="ml-2 text-[13px] text-muted-foreground">Loading inventory…</span>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <AlertTriangle className="size-8 text-destructive mb-2" />
            <p className="text-[14px] font-medium">Failed to load inventory</p>
            <p className="text-[12px] text-muted-foreground mt-1">{error}</p>
            <button
              onClick={fetchInventory}
              className="mt-4 rounded-md bg-primary text-primary-foreground px-4 py-2 text-[12px] font-medium cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {/* KPI TILES */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-4 rounded-xl border border-border bg-card shadow-card flex flex-col">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Total Items</span>
                <div className="text-2xl font-display font-semibold tabular-nums text-foreground mt-2">{items.length}</div>
                <span className="text-[11px] text-muted-foreground mt-1">{tab === 'instore' ? 'SKUs' : 'Products'}</span>
              </div>
              {tab === 'instore' ? (
                <>
                  <div className="p-4 rounded-xl border border-border bg-card shadow-card flex flex-col">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">In Stock</span>
                    <div className="text-2xl font-display font-semibold tabular-nums text-success mt-2">{inStockCount}</div>
                    <span className="text-[11px] text-muted-foreground mt-1">Healthy stock levels</span>
                  </div>
                  <div className="p-4 rounded-xl border border-border bg-card shadow-card flex flex-col">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Low Stock</span>
                    <div className={cn('text-2xl font-display font-semibold tabular-nums mt-2', lowStockCount > 0 ? 'text-warning' : 'text-success')}>
                      {lowStockCount}
                    </div>
                    <span className="text-[11px] text-muted-foreground mt-1">{lowStockCount > 0 ? 'Needs reorder' : 'All good'}</span>
                  </div>
                  <div className="p-4 rounded-xl border border-border bg-card shadow-card flex flex-col">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Total Value</span>
                    <div className="text-2xl font-display font-semibold tabular-nums text-primary mt-2">
                      ${totalValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <span className="text-[11px] text-muted-foreground mt-1">At current stock × price</span>
                  </div>
                </>
              ) : (
                <div className="p-4 rounded-xl border border-border bg-card shadow-card flex flex-col col-span-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Fulfillment</span>
                  <div className="text-2xl font-display font-semibold text-foreground mt-2">Supplier Direct</div>
                  <span className="text-[11px] text-muted-foreground mt-1">No warehouse stock — supplier ships to customer</span>
                </div>
              )}
            </div>

            {/* FILTERS ROW */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-xl shadow-card p-3">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative">
                  <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by name or SKU..."
                    className="bg-background border border-input rounded-md pl-8 pr-3 h-8 text-[12px] text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring transition-colors w-64 max-w-full"
                  />
                </div>
                {tab === 'instore' && (
                  <div className="relative inline-flex">
                    <select
                      aria-label="Filter by stock status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                      className="appearance-none bg-background border border-input hover:border-primary/40 rounded-md pl-3 pr-8 h-8 text-[12px] font-medium text-foreground cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {(searchQuery || statusFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('all');
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-muted hover:bg-accent text-muted-foreground hover:text-accent-foreground h-8 px-2.5 text-[12px] font-medium transition-colors cursor-pointer"
                  >
                    <X className="size-3.5" />
                    Reset
                  </button>
                )}
              </div>
              <span className="text-[12px] font-medium text-muted-foreground">
                {filtered.length} items
              </span>
            </div>

            {/* TABLE */}
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="size-12 rounded-full bg-muted flex items-center justify-center mb-3">
                  <Package className="size-6 text-muted-foreground" />
                </div>
                <p className="text-[14px] font-medium text-foreground">No items found</p>
                <p className="text-[12px] text-muted-foreground mt-1">
                  Try adjusting your search or filter.
                </p>
              </div>
            ) : (
              <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden overflow-x-auto">
                <table className="w-full text-left text-[13px] text-foreground">
                  <thead className="bg-muted/40 border-b border-border font-semibold uppercase text-[11px] tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-3 px-4 border-r border-border font-semibold">Item Name &amp; SKU</th>
                      {tab === 'instore' ? (
                        <>
                          <th className="py-3 px-4 border-r border-border font-semibold">Stock</th>
                          <th className="py-3 px-4 border-r border-border font-semibold">Reorder At</th>
                          <th className="py-3 px-4 border-r border-border font-semibold">Price</th>
                          <th className="py-3 px-4 border-r border-border font-semibold">Status</th>
                        </>
                      ) : (
                        <>
                          <th className="py-3 px-4 border-r border-border font-semibold">Supplier</th>
                          <th className="py-3 px-4 border-r border-border font-semibold">Price</th>
                          <th className="py-3 px-4 border-r border-border font-semibold">Cost</th>
                        </>
                      )}
                      <th className="py-3 px-4 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.map((item) => (
                      <tr key={item.id} className="hover:bg-accent/50 transition-colors">
                        <td className="py-3.5 px-4 border-r border-border">
                          <p className="font-medium text-foreground">{item.name}</p>
                          <p className="text-[10px] text-muted-foreground tabular-nums">{item.sku}</p>
                        </td>
                        {tab === 'instore' ? (
                          <>
                            <td className="py-3.5 px-4 border-r border-border">
                              <span className={cn('font-semibold tabular-nums', item.isLow ? 'text-warning' : 'text-foreground')}>
                                {item.currentStock}
                              </span>
                              <span className="text-[11px] text-muted-foreground ml-1">units</span>
                            </td>
                            <td className="py-3.5 px-4 border-r border-border text-muted-foreground tabular-nums">
                              Min {item.minStock}
                            </td>
                            <td className="py-3.5 px-4 border-r border-border font-semibold tabular-nums">
                              ${item.price.toFixed(2)}
                            </td>
                            <td className="py-3.5 px-4 border-r border-border">
                              {item.isLow ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-warning/10 text-warning border-warning/20">
                                  <AlertTriangle className="size-3" />
                                  Low Stock
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-success/10 text-success border-success/20">
                                  <Check className="size-3" />
                                  In Stock
                                </span>
                              )}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-3.5 px-4 border-r border-border text-muted-foreground">
                              {item.supplier || '—'}
                            </td>
                            <td className="py-3.5 px-4 border-r border-border font-semibold tabular-nums">
                              ${item.price.toFixed(2)}
                            </td>
                            <td className="py-3.5 px-4 border-r border-border tabular-nums text-muted-foreground">
                              {item.cost ? `$${item.cost.toFixed(2)}` : '—'}
                            </td>
                          </>
                        )}
                        <td className="py-3.5 px-4 text-right">
                          <button className="inline-flex items-center gap-1 rounded-md h-7 px-2.5 text-[11px] font-medium border border-border bg-background hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer">
                            <Plus className="size-3.5" />
                            {tab === 'instore' ? 'Restock' : 'View'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
