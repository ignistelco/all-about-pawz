'use client';

import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Printer,
  Truck,
  Mail,
  CreditCard,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Send,
  AlertCircle
} from 'lucide-react';
import { DawgNavSection } from '@/lib/types';
import { usePrintPackingSlip, usePrintShippingLabel, useResendFulfillmentAlert } from '@/hooks/admin/useActions';

interface OrderDetailsViewProps {
  onNavigateSection?: (section: DawgNavSection) => void;
  orderId?: string;
}

type OrderItem = {
  id: string;
  product_name?: string; name?: string;
  sku?: string; sku_id?: string;
  quantity: number;
  unit_price?: number; price?: number;
  total?: number;
};

type Order = {
  id: string;
  order_number?: string;
  status?: string;
  fulfillment_status?: string;
  total_amount?: string | number;
  subtotal?: string | number;
  shipping_cost?: string | number;
  tax_amount?: string | number;
  customer_email?: string;
  customer_name?: string;
  shipping_address?: string;
  carrier?: string;
  tracking_number?: string | null;
  created_at?: string;
  payment_method?: string;
  items?: OrderItem[];
};

const money = (v: any) => {
  const n = Number(v);
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : '—';
};

const fmtDate = (iso: any) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};

export const OrderDetailsView: React.FC<OrderDetailsViewProps> = ({ onNavigateSection, orderId: propOrderId }) => {
  const [orderId, setOrderId] = useState<string | null>(propOrderId || null);
  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [sentNotice, setSentNotice] = useState(false);
  const [msg, setMsg] = useState('');

  const printSlip = usePrintPackingSlip();
  const printLabel = usePrintShippingLabel();
  const resendAlert = useResendFulfillmentAlert();

  // Read ?id= from URL if no prop
  useEffect(() => {
    if (propOrderId) { setOrderId(propOrderId); return; }
    try {
      const id = new URLSearchParams(window.location.search).get('id');
      if (id) setOrderId(id);
      else { setLoading(false); setError('No order selected. Open an order from the Orders page.'); }
    } catch { setLoading(false); }
  }, [propOrderId]);

  useEffect(() => {
    if (!orderId) return;
    (async () => {
      setLoading(true); setError(null);
      try {
        const res = await fetch(`/api/admin/orders/${orderId}`);
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || 'Order not found');
        const o: Order = j.data || j.order || j;
        setOrder(o);
        // Load line items
        const ir = await fetch(`/api/admin/orders/${orderId}/items`).then(r => r.json().catch(() => null));
        const list = ir?.data || ir?.items || o.items || [];
        setItems(Array.isArray(list) ? list : []);
      } catch (e: any) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [orderId]);

  const handleSend = () => {
    if (!message.trim() || !order) return;
    resendAlert.mutate({ action: 'com_resend_alert', payload: { order_id: order.id, message } } as any, {
      onSuccess: () => { setSentNotice(true); setTimeout(() => { setMessage(''); setSentNotice(false); }, 2500); },
      onError: (e) => setMsg(e.message),
    });
  };

  const doSlip = () => {
    if (!order) return;
    printSlip.mutate({ order_id: order.id } as any, { onError: (e) => setMsg(e.message) });
  };

  const doLabel = () => {
    if (!order) return;
    printLabel.mutate({ order_id: order.id } as any, {
      onSuccess: (r: any) => {
        const l = r?.label || r?.data?.label;
        if (l?.labelUrl) window.open(l.labelUrl, '_blank');
        else setMsg(l?.message || r?.message || 'Label requested');
      },
      onError: (e) => setMsg(e.message),
    });
  };

  if (loading) return <div className="p-8 text-muted-foreground">Loading order…</div>;
  if (error || !order) {
    return (
      <div className="p-8 space-y-4">
        <p className="text-destructive text-[14px]">{error || 'Order not found.'}</p>
        <button onClick={() => onNavigateSection?.('orders')} className="px-3 py-1.5 border border-border text-[13px] uppercase font-semibold flex items-center gap-1">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Orders
        </button>
      </div>
    );
  }

  const orderNum = order.order_number || `#${String(order.id).slice(0, 8).toUpperCase()}`;
  const status = (order.status || order.fulfillment_status || 'pending').toUpperCase();
  const total = Number(order.total_amount) || 0;
  const subtotal = Number(order.subtotal) || total;
  const shipping = Number(order.shipping_cost) || 0;
  const tax = Number(order.tax_amount) || 0;

  let shipAddr: any = null;
  try { shipAddr = typeof order.shipping_address === 'string' ? JSON.parse(order.shipping_address) : order.shipping_address; } catch { /* keep null */ }

  const handleResendAlert = () => {
    resendAlert.mutate({ action: 'com_resend_alert', payload: { order_id: order.id } } as any, {
      onSuccess: () => setMsg('Alert resent.'),
      onError: (e) => setMsg(e.message),
    });
  };

  return (
    <div className="p-6 space-y-6 max-w-[1600px] mx-auto text-foreground bg-card min-h-full">
      {msg && (
        <div className="border border-border bg-muted/30 px-4 py-2 text-[13px]">{msg}</div>
      )}
      {/* Top Breadcrumb & Actions Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between border border-border p-4 bg-card gap-4">
        <div>
          <div className="flex items-center gap-2 text-[10px] tabular-nums uppercase tracking-wider text-muted-foreground">
            <button
              onClick={() => onNavigateSection?.('orders')}
              className="hover:underline flex items-center gap-1 text-foreground font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>ORDERS</span>
            </button>
            <span>{'//'}</span>
            <span className="text-foreground font-semibold">{orderNum}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            <h1 className="text-xl font-semibold uppercase text-foreground">Order {orderNum}</h1>
            <span className="px-2 py-0.5 border border-border bg-primary text-primary-foreground text-[11px] font-medium uppercase">
              {status}
            </span>
            {order.carrier && (
              <span className="px-2 py-0.5 border border-border bg-card text-foreground text-[11px] font-medium uppercase">
                {order.carrier}
              </span>
            )}
          </div>
          <p className="text-[11px] tabular-nums text-muted-foreground mt-1">
            PLACED: {fmtDate(order.created_at)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={doSlip}
            className="px-3 py-1.5 border border-border bg-card hover:bg-accent/50 font-semibold text-[13px] uppercase flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Packing Slip</span>
          </button>
          <button
            onClick={doLabel}
            className="px-3 py-1.5 border border-border bg-primary text-primary-foreground hover:bg-primary/90 font-semibold text-[13px] uppercase flex items-center gap-1.5 cursor-pointer"
          >
            <Truck className="w-3.5 h-3.5" />
            <span>Shipping Label</span>
          </button>
          <button
            onClick={handleResendAlert}
            className="px-3 py-1.5 border border-border bg-card hover:bg-accent/50 font-semibold text-[13px] uppercase flex items-center gap-1.5 cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Resend Alert</span>
          </button>
        </div>
      </div>

      {/* 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (8 cols) */}
        <div className="lg:col-span-8 space-y-6">
          {/* Line Items */}
          <div className="border border-border bg-card">
            <div className="p-3.5 border-b border-border flex items-center justify-between bg-muted/30">
              <h2 className="font-semibold uppercase text-[13px] text-foreground">
                Line Items ({items.length} Items)
              </h2>
            </div>

            <div className="overflow-x-auto">
              {items.length === 0 ? (
                <p className="p-6 text-[13px] text-muted-foreground">No line items found for this order.</p>
              ) : (
              <table className="w-full text-left text-[13px] border-collapse tabular-nums">
                <thead>
                  <tr className="bg-card border-b border-border text-[11px] uppercase font-semibold text-muted-foreground">
                    <th className="p-3 border-r border-border w-10 text-center">#</th>
                    <th className="p-3 border-r border-border">Product Details</th>
                    <th className="p-3 border-r border-border text-center">Qty</th>
                    <th className="p-3 border-r border-border text-right">Unit</th>
                    <th className="p-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-[13px]">
                  {items.map((it, i) => {
                    const qty = Number(it.quantity) || 0;
                    const unit = Number(it.unit_price ?? it.price) || 0;
                    const lineTotal = Number(it.total) || qty * unit;
                    return (
                      <tr key={it.id || i} className="hover:bg-accent/50">
                        <td className="p-3 text-center border-r border-border text-muted-foreground/70">{String(i + 1).padStart(2, '0')}</td>
                        <td className="p-3 border-r border-border">
                          <p className="font-semibold font-sans text-foreground">{it.product_name || it.name || 'Item'}</p>
                          <p className="text-[10px] text-muted-foreground">SKU: {it.sku || (it.sku_id ? String(it.sku_id).slice(0, 8) : '—')}</p>
                        </td>
                        <td className="p-3 text-center border-r border-border font-semibold">{qty}</td>
                        <td className="p-3 text-right border-r border-border">{money(unit)}</td>
                        <td className="p-3 text-right font-semibold">{money(lineTotal)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              )}
            </div>

            {/* Financial Summary */}
            <div className="border-t border-border grid grid-cols-1 md:grid-cols-2 bg-card">
              <div className="p-4 border-b md:border-b-0 md:border-r border-border space-y-2">
                <p className="font-semibold text-[10px] uppercase tracking-wider text-muted-foreground tabular-nums">Payment</p>
                <div className="flex items-center gap-2 text-[12px]">
                  <CreditCard className="w-4 h-4 text-foreground" />
                  <span className="font-semibold text-foreground">{order.payment_method || '—'}</span>
                </div>
              </div>

              <div className="p-4 space-y-1.5 text-[12px]">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal:</span>
                  <span className="font-semibold text-foreground">{money(subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Shipping:</span>
                  <span className="font-semibold text-foreground">{money(shipping)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Tax:</span>
                  <span className="font-semibold text-foreground">{money(tax)}</span>
                </div>
                <div className="border-t border-border pt-2 flex justify-between font-semibold text-sm text-foreground">
                  <span>TOTAL:</span>
                  <span>{money(total)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Dispatch Note */}
          <div className="border border-border bg-card p-4 space-y-3">
            <h3 className="font-semibold uppercase text-[13px] text-foreground">Dispatch Customer Note</h3>
            <textarea
              rows={2}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={`Type message to ${order.customer_name || order.customer_email || 'customer'}...`}
              className="w-full p-2 text-[13px] border border-border focus:outline-none resize-none tabular-nums"
            />
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-muted-foreground tabular-nums">{order.customer_email || ''}</span>
              <button
                onClick={handleSend}
                className="px-3 py-1.5 bg-primary text-primary-foreground text-[13px] font-semibold uppercase flex items-center gap-1 cursor-pointer"
              >
                <Send className="w-3 h-3" />
                <span>Dispatch</span>
              </button>
            </div>
            {sentNotice && (
              <p className="text-[13px] font-semibold text-foreground tabular-nums">✓ Dispatch note logged and sent!</p>
            )}
          </div>
        </div>

        {/* Right Column (4 cols) */}
        <div className="lg:col-span-4 space-y-6">
          {/* Customer */}
          <div className="border border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="font-semibold uppercase text-[13px] text-foreground">Customer</h3>
            </div>
            <div>
              <p className="text-base font-semibold text-foreground uppercase">{order.customer_name || '—'}</p>
              <p className="text-[10px] tabular-nums text-muted-foreground">{order.customer_email || ''}</p>
            </div>
          </div>

          {/* Shipping */}
          <div className="border border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="font-semibold uppercase text-[13px] text-foreground">Shipping</h3>
            </div>
            {shipAddr ? (
              <div className="p-2 border border-border bg-muted/30 text-[13px] tabular-nums">
                <p className="font-semibold text-foreground uppercase">{shipAddr.name || order.customer_name || ''}</p>
                <p>{shipAddr.street1 || ''}</p>
                <p>{[shipAddr.city, shipAddr.state, shipAddr.zip].filter(Boolean).join(', ')}</p>
              </div>
            ) : (
              <p className="text-[13px] text-muted-foreground">No shipping address on file.</p>
            )}
            <div className="text-[13px] tabular-nums space-y-1">
              <p className="text-muted-foreground uppercase text-[10px]">Tracking #:</p>
              <p className="font-semibold text-foreground bg-muted/40 p-1 border border-border select-all">
                {order.tracking_number || 'Not shipped yet'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
