'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Clock, DollarSign, Plus, Search, Tag, Scissors } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  useEditPricingRules,
  useAddServicePackage,
  useAddServiceAddon,
  useAddService,
  useEditService,
} from '@/hooks/admin/useActions';

// ---------------------------------------------------------------------------
// Services & Pricing Menu — live from GET /api/admin/crm/services, which
// reads public.crm_services for the active tenant. Creates go through the
// real action endpoints (cms_add_package / cms_add_addon insert package and
// add-on rows; sys_add_service inserts a plain service; cms_edit_service
// updates pricing). Nothing on this screen is sample data.
// ---------------------------------------------------------------------------

interface UiService {
  id: string;
  name: string;
  description: string;
  category: string; // filter key (raw value from the API)
  categoryLabel: string;
  price: number;
  durationMinutes: number;
  isAddOn: boolean;
}

function toUiService(s: any): UiService {
  const rawCategory: string =
    s.serviceCategory || s.category || (s.isAddOn ? 'add_on' : 'general');
  return {
    id: String(s.id),
    name: s.name ?? '—',
    description: s.description ?? '',
    category: rawCategory,
    categoryLabel: rawCategory.replace(/_/g, ' '),
    price: Number(s.defaultPrice ?? 0),
    durationMinutes: Number(s.defaultDurationMinutes ?? 0),
    isAddOn: !!s.isAddOn,
  };
}

export const ServicesView: React.FC = () => {
  const [services, setServices] = useState<UiService[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const editPricingRules = useEditPricingRules();
  const addPackage = useAddServicePackage();
  const addAddon = useAddServiceAddon();
  const addService = useAddService();
  const editService = useEditService();

  const loadServices = useCallback(() => {
    fetch('/api/admin/crm/services?limit=500')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => {
        setServices((d.services || []).map(toUiService));
        setLoadError(null);
      })
      .catch((e: Error) => {
        setServices([]);
        setLoadError(e.message);
      });
  }, []);

  useEffect(() => {
    loadServices();
  }, [loadServices]);

  const catalog = services ?? [];

  const categories = ['all', ...Array.from(new Set(catalog.map((s) => s.category)))];

  const filtered = catalog.filter((srv) => {
    const matchesCategory = selectedCategory === 'all' || srv.category === selectedCategory;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch = !q || srv.name.toLowerCase().includes(q) || srv.description.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  const avgPrice =
    catalog.length > 0
      ? (catalog.reduce((sum, s) => sum + s.price, 0) / catalog.length).toFixed(2)
      : '0.00';
  const avgDuration =
    catalog.length > 0
      ? Math.round(catalog.reduce((sum, s) => sum + s.durationMinutes, 0) / catalog.length)
      : 0;

  // The CMS action handlers read `default_price` / `default_duration_minutes`
  // from the payload — send those exact field names (a `price` key is ignored
  // server-side and would silently create a $0 service).
  const promptCreate = (
    kind: 'package' | 'addon' | 'service',
  ) => {
    const name = window.prompt(kind === 'addon' ? 'Add-on name:' : kind === 'package' ? 'Package name:' : 'Service name:');
    if (!name) return;
    const priceRaw = window.prompt('Price ($):');
    if (priceRaw === null) return;
    const price = Number(priceRaw) || 0;
    setActionError(null);
    const opts = {
      onSuccess: () => loadServices(),
      onError: (e: Error) => setActionError(e.message),
    };
    if (kind === 'package') {
      addPackage.mutate({ name, default_price: price }, opts);
    } else if (kind === 'addon') {
      addAddon.mutate({ name, default_price: price }, opts);
    } else {
      const durationRaw = window.prompt('Duration (minutes):', '60');
      if (durationRaw === null) return;
      addService.mutate(
        { name, default_price: price, default_duration_minutes: Number(durationRaw) || 60 },
        opts,
      );
    }
  };

  const promptEditPrice = (srv: UiService) => {
    const priceRaw = window.prompt(`New price for ${srv.name} ($):`, srv.price.toFixed(2));
    if (priceRaw === null) return;
    setActionError(null);
    editService.mutate(
      { service_id: srv.id, default_price: Number(priceRaw) || 0 },
      {
        onSuccess: () => loadServices(),
        onError: (e: Error) => setActionError(e.message),
      },
    );
  };

  return (
    <div className="flex flex-col w-full bg-background text-foreground min-h-full">
      {/* STATUS STRIP */}
      <div className="w-full bg-muted/60 border-b border-border px-4 py-2 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-success animate-pulse shrink-0"></span>
          <span className="font-medium text-[11px] text-muted-foreground">Services & Pricing Menu</span>
        </div>
        <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
          <span className="font-medium">
            Catalog: <span className="text-foreground font-semibold">{catalog.length}</span>
          </span>
          <span className="font-medium">
            Avg Price: <span className="text-primary font-semibold tabular-nums">${avgPrice}</span>
          </span>
          <span className="font-medium">
            Avg Duration: <span className="text-foreground font-semibold tabular-nums">{avgDuration} min</span>
          </span>
        </div>
      </div>

      {/* PAGE HEADER */}
      <div className="p-6 border-b border-border bg-background flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
              Services &amp; Pricing Menu
            </h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-muted text-muted-foreground border border-border">
              {catalog.length} Services
            </span>
          </div>
          <p className="text-[13px] text-muted-foreground mt-1 max-w-2xl leading-relaxed">
            Grooming packages, bath options, breed-size pricing tiers, and spa add-ons.
          </p>
          {actionError && (
            <p className="text-[12px] text-destructive mt-2">Action failed: {actionError}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => promptCreate('package')}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card hover:bg-muted/40 h-9 px-3.5 text-[13px] font-medium cursor-pointer"
          >
            <Plus className="size-4" />
            Add Package
          </button>
          <button
            onClick={() => promptCreate('addon')}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card hover:bg-muted/40 h-9 px-3.5 text-[13px] font-medium cursor-pointer"
          >
            <Plus className="size-4" />
            Add Add-on
          </button>
          <button
            onClick={() => editPricingRules.mutate({})}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card hover:bg-muted/40 h-9 px-3.5 text-[13px] font-medium cursor-pointer"
          >
            <DollarSign className="size-4" />
            Edit Pricing Rules
          </button>
          <button
            onClick={() => promptCreate('service')}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 h-9 px-3.5 text-[13px] font-medium shadow-card transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <Plus className="size-4" />
            Add New Service
          </button>
        </div>
      </div>

      {/* CONTENT */}
      <div className="p-6 space-y-6">
        {/* FILTERS ROW */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-xl shadow-card p-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[12px] font-semibold text-muted-foreground flex items-center gap-1.5 mr-1">
              <Search className="size-3.5" />
              Search:
            </span>
            <div className="relative">
              <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name or description..."
                className="bg-background border border-input rounded-md pl-8 pr-3 h-8 text-[12px] text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring transition-colors w-64 max-w-full"
              />
            </div>
          </div>
          <span className="text-[12px] font-medium text-muted-foreground">
            {filtered.length} of {catalog.length} services
          </span>
        </div>

        {/* CATEGORY FILTER PILLS */}
        <div className="flex items-center gap-2 flex-wrap">
          {categories.map((cat) => {
            const isActive = selectedCategory === cat;
            return (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={cn(
                  'px-3 py-1.5 rounded-full text-[12px] font-medium border cursor-pointer transition-colors duration-150 capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isActive
                    ? 'bg-primary text-primary-foreground border-primary shadow-card'
                    : 'bg-background border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground hover:border-primary/30',
                )}
              >
                {cat.replace(/_/g, ' ')}
              </button>
            );
          })}
        </div>

        {/* SERVICES GRID */}
        {services === null ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <p className="text-[14px] font-medium text-foreground">Loading services…</p>
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="size-12 rounded-full bg-muted flex items-center justify-center mb-3">
              <Scissors className="size-6 text-muted-foreground" />
            </div>
            <p className="text-[14px] font-medium text-foreground">Services unavailable</p>
            <p className="text-[12px] text-muted-foreground mt-1">
              The service catalog could not be loaded ({loadError}).
            </p>
          </div>
        ) : catalog.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="size-12 rounded-full bg-muted flex items-center justify-center mb-3">
              <Scissors className="size-6 text-muted-foreground" />
            </div>
            <p className="text-[14px] font-medium text-foreground">No services in the catalog yet</p>
            <p className="text-[12px] text-muted-foreground mt-1">
              Use Add New Service, Add Package, or Add Add-on to create the first one.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="size-12 rounded-full bg-muted flex items-center justify-center mb-3">
              <Scissors className="size-6 text-muted-foreground" />
            </div>
            <p className="text-[14px] font-medium text-foreground">No services found</p>
            <p className="text-[12px] text-muted-foreground mt-1">
              Try adjusting your search or category filter.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-fade-in-up">
            {filtered.map((srv) => (
              <div
                key={srv.id}
                className="bg-card border border-border rounded-xl shadow-card p-5 flex flex-col justify-between space-y-4 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-card-md hover:border-primary/30"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider text-primary border border-primary/20">
                      <Tag className="size-3" />
                      {srv.categoryLabel}
                    </span>
                    <span className="text-xl font-display font-semibold tabular-nums text-foreground">
                      ${srv.price.toFixed(2)}
                    </span>
                  </div>
                  <h3 className="font-display font-semibold text-foreground text-[15px] tracking-tight">{srv.name}</h3>
                  <p className="text-[12px] text-muted-foreground leading-relaxed">{srv.description}</p>
                </div>

                <div className="pt-3 border-t border-border flex items-center justify-between text-[12px]">
                  <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                    <Clock className="size-3.5" />
                    <span className="tabular-nums">{srv.durationMinutes} min</span>
                  </span>
                  <button
                    onClick={() => promptEditPrice(srv)}
                    className="inline-flex items-center gap-1 px-2.5 h-7 rounded-md border border-border bg-background hover:bg-accent hover:text-accent-foreground text-foreground text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <DollarSign className="size-3.5" />
                    Edit Pricing
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
