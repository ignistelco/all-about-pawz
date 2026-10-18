'use client';

// Master template library (S6) — the registry of website templates and
// per-tenant assignment. Assignment is a master prerogative; the API
// enforces it (403 for non-master sessions). Data comes from
// GET /api/admin/website/templates; assignments save through its PATCH.

import { useCallback, useEffect, useState } from 'react';
import { LayoutTemplate } from 'lucide-react';
import TemplateBuilder from './template-builder';

type SiteTemplate = { key: string; name: string; description: string; surfaces: string[] };
type TenantRow = {
  id: string;
  name: string;
  slug: string;
  tenant_type: string | null;
  template_key: string | null;
  custom_domain: string | null;
  primary_domain: string | null;
};

export default function WebsiteTemplatesPage() {
  const [templates, setTemplates] = useState<SiteTemplate[]>([]);
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [savingTenant, setSavingTenant] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/admin/website/templates');
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
      setTemplates(j.templates || []);
      setTenants(j.tenants || []);
      setError('');
    } catch (e: any) {
      setError(e.message || 'Failed to load the template library');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const assign = async (tenant: TenantRow, templateKey: string) => {
    setSavingTenant(tenant.id);
    setNotice('');
    setError('');
    try {
      const r = await fetch('/api/admin/website/templates', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId: tenant.id, templateKey }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Assignment failed (${r.status})`);
      setTenants((prev) => prev.map((t) => (t.id === tenant.id ? { ...t, template_key: templateKey } : t)));
      setNotice(`${tenant.name} now uses the “${templates.find((t) => t.key === templateKey)?.name || templateKey}” template.`);
    } catch (e: any) {
      setError(e.message || 'Assignment failed');
    } finally {
      setSavingTenant(null);
    }
  };

  const childTenants = tenants.filter((t) => t.slug !== 'all-about-pawz');

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <LayoutTemplate className="size-6" /> Website Templates
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          The master template library. Built-in templates are code; templates from the Template
          Builder below are composed from content blocks. Both render a complete site from a
          tenant&rsquo;s brand settings. Assigning a template is a master-tenant action; franchise
          tenants choose only among these templates from their own My Website page.
        </p>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-700">{notice}</div>}

      {loading ? (
        <p className="text-[13px] text-muted-foreground">Loading the template library…</p>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Registered templates ({templates.length})</h2>
            {templates.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No templates are registered.</p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {templates.map((t) => (
                  <div key={t.key} className="rounded-xl border border-border bg-card p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[15px] font-semibold text-foreground">{t.name}</span>
                      <span className="rounded bg-muted px-2 py-0.5 text-[11px] font-mono text-muted-foreground">{t.key}</span>
                    </div>
                    <p className="text-[13px] text-muted-foreground">{t.description}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {t.surfaces.map((s) => (
                        <span key={s} className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">{s}</span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <TemplateBuilder />

          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Tenant assignments</h2>
            {tenants.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No tenants were returned.</p>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border">
                <table className="w-full text-[13px]">
                  <thead className="bg-muted/50 text-left text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">Tenant</th>
                      <th className="px-4 py-2 font-medium">Type</th>
                      <th className="px-4 py-2 font-medium">Domain</th>
                      <th className="px-4 py-2 font-medium">Template</th>
                      <th className="px-4 py-2 font-medium">Assign</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tenants.map((t) => {
                      const current = templates.find((x) => x.key === t.template_key);
                      return (
                        <tr key={t.id} className="border-t border-border">
                          <td className="px-4 py-2">
                            <span className="font-medium text-foreground">{t.name}</span>
                            <span className="block text-[11px] text-muted-foreground">{t.slug}</span>
                          </td>
                          <td className="px-4 py-2 text-muted-foreground">{t.tenant_type || '—'}</td>
                          <td className="px-4 py-2 text-muted-foreground">{t.primary_domain || t.custom_domain || '—'}</td>
                          <td className="px-4 py-2 text-foreground">
                            {current ? current.name : t.template_key ? t.template_key : 'House (default)'}
                          </td>
                          <td className="px-4 py-2">
                            <select
                              className="rounded-lg border border-border bg-background px-2 py-1.5 text-[13px]"
                              value={t.template_key || ''}
                              disabled={savingTenant === t.id}
                              onChange={(e) => { if (e.target.value) assign(t, e.target.value); }}
                            >
                              <option value="" disabled>{savingTenant === t.id ? 'Saving…' : 'Choose…'}</option>
                              {templates.map((x) => (
                                <option key={x.key} value={x.key}>{x.name}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {childTenants.length === 0 && tenants.length > 0 && (
              <p className="text-[13px] text-muted-foreground">
                No franchise tenants exist yet — only the master tenant is listed. New franchise
                tenants appear here after franchise signup.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
