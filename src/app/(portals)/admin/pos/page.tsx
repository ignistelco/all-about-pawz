'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { cn } from '@/lib/utils';
import {
  Search, ShoppingCart, User, Package, Scissors, Repeat, RefreshCw,
  Plus, Minus, X, DollarSign, Receipt, Lock, Tag, Percent, Wallet,
  Gift, Check, Pause, Trash2, CreditCard, Barcode, Clock, WifiOff,
  RotateCcw, Printer, MessageSquare, StickyNote, Link2, Copy, Mail, Loader2, FileText,
  AlertTriangle,
} from 'lucide-react';
import StripeCardForm from '@/components/pawz/StripeCardForm';

type CatalogItem = {
  id: string; sku: string; name: string;
  itemType: 'product' | 'service' | 'subscription';
  price: number; compareAtPrice: number | null; stock: number | null;
  categoryName?: string;
};

type Category = { id: string | null; name: string; itemCount: number };
type PaymentMethod = { id: string; code: string; name: string; methodType: string };
type Register = {
  id: string; registerNumber: string; name: string;
  activeSession: { id: string; openingCash: number; expectedCash: number; openedAt: string } | null;
};

type CartLine = {
  key: string; catalogItemId?: string; serviceId?: string; subscriptionPlanId?: string;
  description: string; quantity: number; unitPrice: number; discountAmount: number;
  itemType: 'product' | 'service' | 'subscription';
  // Product lines carry the sale warehouse's on-hand from the catalog
  // payload — the register warns (never blocks) when a line sells past
  // it. Null/absent = stock unknown (services, restored carts).
  stock?: number | null;
  // Booking lines carry the booking's final total (tax already inside the
  // booking price) — excluded from the register's own tax computation.
  taxExempt?: boolean;
};

type PosCustomer = {
  id: string; first_name: string; last_name: string;
  email: string; phone: string | null;
};

type OpenBooking = {
  id: string; appointment_number: string; starts_at: string; status: string;
  total: number; deposit_amount: number;
};

const fmtAppt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

type TodaySummary = {
  salesCount: number; grossSales: number; discounts: number;
  tax: number; netSales: number; cashSales: number; cardSales: number;
};

// ---- localStorage cart backup (survives browser crash/refresh) ----
const CART_STORAGE_KEY = (sessionId: string) => `pos-cart-${sessionId}`;

export default function PosPage() {
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [registers, setRegisters] = useState<Register[]>([]);
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [heldCarts, setHeldCarts] = useState<CartLine[][]>([]);
  const [customerEmail, setCustomerEmail] = useState('');
  // ---- Customer attach + open bookings (register → CRM data graph) ----
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState<PosCustomer[]>([]);
  const [attachedCustomer, setAttachedCustomer] = useState<PosCustomer | null>(null);
  const [openBookings, setOpenBookings] = useState<OpenBooking[]>([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [attachedBooking, setAttachedBooking] = useState<OpenBooking | null>(null);
  const [showPayment, setShowPayment] = useState(false);
  const [showOpenDrawer, setShowOpenDrawer] = useState(false);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [openingCash, setOpeningCash] = useState('100.00');
  // Register access PIN (access only — gates opening the drawer).
  const [registerPin, setRegisterPin] = useState('');
  const [pinNotSet, setPinNotSet] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinMsg, setPinMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastSale, setLastSale] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  // ---- audit 3.8 additions ----
  const [orderNotes, setOrderNotes] = useState('');
  const [orderTip, setOrderTip] = useState('0.00');
  const [showRecent, setShowRecent] = useState(false);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [isOnline, setIsOnline] = useState(true);
  const [nowTick, setNowTick] = useState(Date.now());
  const [refundBusy, setRefundBusy] = useState(false);
  // SA-83: coupon state — priced via the validate_coupon API action for
  // display; the server re-validates + counts the redemption in the sale.
  // Register tax rates come from the tenant's own acct_tax_rules via the
  // POS payload (Settings → Taxes) — never a hardcoded constant. null =
  // not loaded yet (no tax shown); configured=false = the store has no
  // active auto-calc rules, so no tax is calculated and the register
  // says so instead of inventing a rate.
  const [taxRates, setTaxRates] = useState<{ configured: boolean; productRate: number; otherRate: number } | null>(null);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptMsg, setReceiptMsg] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponMsg, setCouponMsg] = useState('');
  // Header/session: signed-in cashier (from the POS payload) + register pick.
  const [cashier, setCashier] = useState<{ name: string | null; email: string | null } | null>(null);
  const [selectedRegisterId, setSelectedRegisterId] = useState<string | null>(null);
  // Transaction log / shift report modal.
  const [showLog, setShowLog] = useState(false);
  const [logSales, setLogSales] = useState<any[] | null>(null);
  const [sessionReport, setSessionReport] = useState<any | null>(null);
  const [logBusy, setLogBusy] = useState(false);

  // Recent items (localStorage) — items added to cart, most recent first.
  useEffect(() => {
    try {
      const raw = localStorage.getItem('pos-recent-items');
      if (raw) setRecentIds(JSON.parse(raw));
    } catch {}
  }, []);
  const pushRecent = (id: string) => {
    setRecentIds((prev) => {
      const next = [id, ...prev.filter((x) => x !== id)].slice(0, 24);
      try { localStorage.setItem('pos-recent-items', JSON.stringify(next)); } catch {}
      return next;
    });
  };

  // Online/offline indicator — honest: no store-and-forward, sales need connection.
  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);

  // Shift timer tick (1 min).
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const activeRegister = registers.find((r) => r.id === selectedRegisterId) || registers[0];
  const activeSession = activeRegister?.activeSession;

  // Audit 3.8: shift timer — elapsed since the drawer was opened.
  const shiftElapsed = activeSession?.openedAt
    ? (() => {
        const mins = Math.max(0, Math.floor((nowTick - new Date(activeSession.openedAt).getTime()) / 60000));
        const h = Math.floor(mins / 60), m = mins % 60;
        return `${h}h ${m}m`;
      })()
    : null;

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/pos');
      if (!res.ok) return;
      const data = await res.json();
      setCatalog(data.catalog || []);
      setCategories(data.categories || []);
      setPaymentMethods(data.paymentMethods || []);
      setRegisters(data.registers || []);
      setSummary(data.todaySummary || null);
      if (data.taxRates) setTaxRates(data.taxRates);
      if (data.cashier) setCashier(data.cashier);
    } catch {} finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Customer search (debounced) — real CRM customers via the admin API.
  useEffect(() => {
    if (attachedCustomer || customerQuery.trim().length < 2) { setCustomerResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/crm/customers?search=${encodeURIComponent(customerQuery.trim())}&limit=8`);
        if (!res.ok) { setCustomerResults([]); return; }
        const data = await res.json();
        setCustomerResults(((data.data || []) as any[]).map((c) => ({
          id: c.id, first_name: c.first_name || '', last_name: c.last_name || '',
          email: c.email || '', phone: c.phone || c.mobile_phone || null,
        })));
      } catch { setCustomerResults([]); }
    }, 250);
    return () => clearTimeout(t);
  }, [customerQuery, attachedCustomer]);

  // ---- localStorage cart backup ----
  // Mirror the active cart to localStorage keyed by register_session_id.
  // If the browser crashes or the cashier hits refresh, the cart survives.
  useEffect(() => {
    if (activeSession?.id) {
      const saved = localStorage.getItem(CART_STORAGE_KEY(activeSession.id));
      if (saved && cart.length === 0) {
        try { setCart(JSON.parse(saved)); } catch {}
      }
    }
  }, [activeSession?.id]);

  useEffect(() => {
    if (activeSession?.id) {
      localStorage.setItem(CART_STORAGE_KEY(activeSession.id), JSON.stringify(cart));
    }
  }, [cart, activeSession?.id]);

  // ---- keyboard shortcut: focus search on "/" ----
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  const filtered = catalog.filter((c) => {
    // Audit 3.8: recent items view
    if (showRecent && !recentIds.includes(c.id)) return false;
    if (activeCategory && activeCategory !== 'All Items' && c.categoryName !== activeCategory) return false;
    if (search) {
      const q = search.toLowerCase();
      return c.name.toLowerCase().includes(q) || c.sku.toLowerCase().includes(q);
    }
    return true;
  });
  // Keep recent-first ordering when in recent view
  const sorted = showRecent
    ? [...filtered].sort((a, b) => recentIds.indexOf(a.id) - recentIds.indexOf(b.id))
    : filtered;

  const addToCart = (item: CatalogItem) => {
    pushRecent(item.id);
    setCart((prev) => {
      const key = `${item.itemType}-${item.id}`;
      const existing = prev.find((l) => l.key === key);
      if (existing) return prev.map((l) => l.key === key ? { ...l, quantity: l.quantity + 1, stock: item.itemType === 'product' ? item.stock : l.stock } : l);
      return [...prev, {
        key, catalogItemId: item.itemType === 'product' ? item.id : undefined,
        serviceId: item.itemType === 'service' ? item.id : undefined,
        subscriptionPlanId: item.itemType === 'subscription' ? item.id : undefined,
        description: item.name, quantity: 1, unitPrice: item.price, discountAmount: 0, itemType: item.itemType,
        stock: item.itemType === 'product' ? item.stock : null,
      }];
    });
    setSearch('');
    searchInputRef.current?.focus();
  };

  const updateQty = (key: string, delta: number) => {
    setCart((prev) => prev.map((l) => l.key === key ? { ...l, quantity: Math.max(1, l.quantity + delta) } : l));
  };
  const updatePrice = (key: string, price: number) => {
    setCart((prev) => prev.map((l) => l.key === key ? { ...l, unitPrice: price } : l));
  };
  // Audit 3.8: per-line discount UI (model already had discountAmount).
  const updateLineDiscount = (key: string, discount: number) => {
    setCart((prev) => prev.map((l) => {
      if (l.key !== key) return l;
      const maxDisc = l.unitPrice * l.quantity;
      return { ...l, discountAmount: Math.min(Math.max(0, discount), maxDisc) };
    }));
  };
  const removeLine = (key: string) => {
    if (attachedBooking && key === `booking-${attachedBooking.id}`) setAttachedBooking(null);
    setCart((prev) => prev.filter((l) => l.key !== key));
  };
  const clearCart = () => { setCart([]); setError(null); setAttachedBooking(null); };

  // ---- Customer attach + open bookings ----
  // Attaching a customer links the sale to their CRM record. Their open
  // bookings can be checked out here: the booking's price comes from the
  // booking itself, any deposit already paid is applied, and staff pick
  // the tender for the remainder — a card on file is NEVER auto-charged.
  const attachCustomer = async (c: PosCustomer) => {
    setAttachedCustomer(c);
    setCustomerEmail(c.email || '');
    setCustomerResults([]);
    setCustomerQuery('');
    setAttachedBooking(null);
    setBookingsLoading(true);
    try {
      const res = await fetch(`/api/admin/crm/appointments?customer_id=${c.id}&limit=100`);
      const data = await res.json();
      const rows = (data.data || []) as any[];
      setOpenBookings(rows
        .filter((a) => ['scheduled', 'confirmed', 'in_service', 'checked_in'].includes(a.status))
        .map((a) => ({
          id: a.id, appointment_number: a.appointment_number || 'Appointment',
          starts_at: a.starts_at, status: a.status,
          total: Number(a.total) || 0, deposit_amount: Number(a.deposit_amount) || 0,
        })));
    } catch { setOpenBookings([]); } finally { setBookingsLoading(false); }
  };

  const detachCustomer = () => {
    setAttachedCustomer(null); setAttachedBooking(null); setOpenBookings([]);
    setCustomerQuery(''); setCustomerEmail('');
    setCart((prev) => prev.filter((l) => !l.key.startsWith('booking-')));
  };

  const addBookingToCart = (b: OpenBooking) => {
    // One booking per sale: replace any previously attached booking line.
    setCart((prev) => [
      ...prev.filter((l) => !l.key.startsWith('booking-')),
      {
        key: `booking-${b.id}`,
        description: `Appointment ${b.appointment_number} · ${fmtAppt(b.starts_at)}`,
        quantity: 1, unitPrice: Number(b.total) || 0, discountAmount: 0,
        itemType: 'service' as const, taxExempt: true,
      },
    ]);
    setAttachedBooking(b);
  };
  const holdCart = () => { if (cart.length > 0) { setHeldCarts([...heldCarts, cart]); setCart([]); } };
  const resumeCart = (idx: number) => { setCart(heldCarts[idx]); setHeldCarts(heldCarts.filter((_, i) => i !== idx)); };

  // Subtotal is GROSS; discounts (line + coupon) come off once. The old
  // math netted line discounts out of subtotal AND subtracted them again
  // in discountTotal — every line discount was taken twice.
  const subtotal = cart.reduce((s, l) => s + (l.unitPrice * l.quantity), 0);
  const lineDiscountTotal = cart.reduce((s, l) => s + l.discountAmount, 0);
  const couponDiscount = appliedCoupon ? appliedCoupon.discount : 0;
  const discountTotal = lineDiscountTotal + couponDiscount;
  // Tax from the tenant's configured rules (acct_tax_rules via the POS
  // payload): goods-only rules (Shelby County RETAIL_GOODS_ONLY) ride
  // product lines only; all-sales rules (TN 7%) ride everything taxable.
  // The old code hardcoded 9.25% on the WHOLE base — that overcharged
  // services by the county rate and ignored the store's own settings.
  // Booking lines are tax-exempt here — the booking total is the final
  // price (its tax is already inside it), so the register must not tax it
  // a second time.
  const lineNet = (l: (typeof cart)[number]) => (l.unitPrice * l.quantity) - l.discountAmount;
  const goodsNet = cart.filter((l) => l.itemType === 'product' && !l.taxExempt).reduce((s, l) => s + lineNet(l), 0);
  const otherNet = cart.filter((l) => l.itemType !== 'product' && !l.taxExempt).reduce((s, l) => s + lineNet(l), 0);
  const taxableNet = goodsNet + otherNet;
  // Coupon discount reduces the taxable base pro-rata across both buckets.
  const couponShare = (bucket: number) => (taxableNet > 0 ? couponDiscount * (bucket / taxableNet) : 0);
  const productRate = taxRates?.configured ? taxRates.productRate : 0;
  const otherRate = taxRates?.configured ? taxRates.otherRate : 0;
  const taxTotal = Math.round((
    Math.max(0, goodsNet - couponShare(goodsNet)) * productRate +
    Math.max(0, otherNet - couponShare(otherNet)) * otherRate
  ) * 100) / 100;
  const total = subtotal - discountTotal + taxTotal;
  // Audit 3.8: tip is part of the amount due.
  const tipAmount = Number(orderTip) || 0;
  const grandTotal = total + tipAmount;
  // Deposit already paid on the attached booking settles part of the
  // total — only the remainder is due at the register.
  const bookingAttached = !!(attachedBooking && cart.some((l) => l.key === `booking-${attachedBooking.id}`));
  const depositApplied = bookingAttached && attachedBooking
    ? Math.min(Math.max(0, Number(attachedBooking.deposit_amount) || 0), Math.max(0, Number(attachedBooking.total) || 0))
    : 0;
  const amountDue = Math.max(0, grandTotal - depositApplied);

  const openDrawer = async () => {
    if (!activeRegister || busy) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch('/api/admin/pos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'open_register', registerId: activeRegister.id, openingCash: Number(openingCash), pin: registerPin }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error || 'Failed');
        setPinNotSet(d.code === 'pin_not_set');
        setBusy(false);
        return;
      }
      setRegisterPin('');
      setPinNotSet(false);
      setShowOpenDrawer(false); load();
    } catch { setError('Failed'); } finally { setBusy(false); }
  };

  // First-run path: the server said this cashier has no PIN yet — they
  // set their own (on their staff profile) right here, then open.
  const saveRegisterPin = async () => {
    if (pinBusy) return;
    setPinBusy(true); setPinMsg('');
    try {
      const res = await fetch('/api/admin/pos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'set_register_pin', pin: newPin }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setPinMsg(d.error || 'PIN could not be saved'); return; }
      setPinNotSet(false);
      setRegisterPin(newPin);
      setNewPin('');
      setError(null);
      setPinMsg('PIN saved — now open the register.');
    } catch { setPinMsg('PIN could not be saved'); } finally { setPinBusy(false); }
  };

  // SA-83: price a coupon against the gross subtotal for display. The
  // server re-validates and counts the redemption inside the sale
  // transaction, so a coupon that goes stale mid-sale fails honestly
  // there instead of discounting silently.
  const applyCoupon = async () => {
    const code = couponCode.trim();
    if (!code || couponBusy) return;
    setCouponBusy(true); setCouponMsg('');
    try {
      const res = await fetch('/api/admin/pos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'validate_coupon', code, subtotal,
          // Lines make the pre-check scope-aware (targeted promotions
          // price only eligible lines — same math the sale will charge).
          lines: cart.map((l) => ({ catalogItemId: l.catalogItemId ?? null, quantity: l.quantity, unitPrice: l.unitPrice })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setAppliedCoupon(null);
        setCouponMsg(data.message || data.error || 'Coupon is not valid');
        return;
      }
      setAppliedCoupon({ code: code.toUpperCase(), discount: Number(data.discount) || 0 });
      setCouponMsg(`Coupon applied: −$${(Number(data.discount) || 0).toFixed(2)}`);
    } catch { setCouponMsg('Coupon check failed'); } finally { setCouponBusy(false); }
  };
  const removeCoupon = () => { setAppliedCoupon(null); setCouponCode(''); setCouponMsg(''); };

  const completeSale = async (payments: any[]) => {
    if (!activeSession || busy) return;
    setBusy(true); setError(null);
    try {
      // Generate a client-side idempotency key — blocks double-submission.
      const idempotencyKey = crypto.randomUUID();
      const res = await fetch('/api/admin/pos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'complete_sale',
          idempotencyKey,
          registerSessionId: activeSession.id,
          lines: cart.map((l) => ({
            catalogItemId: l.catalogItemId, serviceId: l.serviceId,
            subscriptionPlanId: l.subscriptionPlanId, description: l.description,
            quantity: l.quantity, unitPrice: l.unitPrice, discountAmount: l.discountAmount,
            itemType: l.itemType,
          })),
          discountTotal: lineDiscountTotal, couponCode: appliedCoupon?.code || null, taxTotal, payments,
          customerId: attachedCustomer?.id || null,
          appointmentId: bookingAttached && attachedBooking ? attachedBooking.id : null,
          depositAmount: depositApplied,
          notes: orderNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Sale failed'); setBusy(false); return; }
      setLastSale(data.sale);
      setCart([]); setOrderNotes(''); setOrderTip('0.00');
      setAppliedCoupon(null); setCouponCode(''); setCouponMsg('');
      setAttachedCustomer(null); setAttachedBooking(null); setOpenBookings([]);
      setCustomerQuery(''); setCustomerEmail('');
      if (activeSession?.id) localStorage.removeItem(CART_STORAGE_KEY(activeSession.id));
      setShowPayment(false); load();
    } catch { setError('Sale failed'); } finally { setBusy(false); }
  };

  // Card payments (keyed / link / card on file) complete server-side through
  // finalizePendingCharge → completePosSale; the drawer hands us the same
  // sale summary shape the success screen already renders.
  const handleCardSaleCompleted = (sale: any) => {
    setLastSale(sale);
    setCart([]); setOrderNotes(''); setOrderTip('0.00');
    setAppliedCoupon(null); setCouponCode(''); setCouponMsg('');
    setAttachedCustomer(null); setAttachedBooking(null); setOpenBookings([]);
    setCustomerQuery(''); setCustomerEmail('');
    if (activeSession?.id) localStorage.removeItem(CART_STORAGE_KEY(activeSession.id));
    setShowPayment(false); load();
  };

  // P0-8: Close register — was server-only, drawer couldn't be closed from UI.
  // FIX (audit 3.8): API expects { sessionId, countedCash }, not
  // { registerSessionId, closingCash }.
  const closeRegister = async () => {
    if (!activeSession || busy) return;
    const closingCash = prompt('Enter closing cash count:', String(activeSession.expectedCash ?? ''));
    if (closingCash === null) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch('/api/admin/pos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'close_register', sessionId: activeSession.id, countedCash: Number(closingCash) }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Close failed'); return; }
      load();
    } catch { setError('Close failed'); } finally { setBusy(false); }
  };

  // P0-8: Cash movement (in/out) — was server-only.
  // FIX (audit 3.8): API requires { sessionId, type, amount, reason } where
  // type is 'cash_in' | 'cash_out'. Opens a modal instead of prompt()s.
  const [showCashMove, setShowCashMove] = useState(false);
  const cashMovement = async (type: 'cash_in' | 'cash_out', amount: number, reason: string) => {
    if (!activeSession || busy) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch('/api/admin/pos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cash_movement', sessionId: activeSession.id, type, amount: Number(amount), reason }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Movement failed'); return; }
      setShowCashMove(false); load();
    } catch { setError('Movement failed'); } finally { setBusy(false); }
  };

  // Transaction log + shift report — real sales/movements/session rows
  // via the register_log actions on the POS API.
  const openLog = async () => {
    setShowLog(true); setLogBusy(true); setLogSales(null); setSessionReport(null);
    try {
      const [logRes, repRes] = await Promise.all([
        fetch('/api/admin/pos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'today_log' }) }),
        activeSession
          ? fetch('/api/admin/pos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'session_report', sessionId: activeSession.id }) })
          : Promise.resolve(null),
      ]);
      const logData = await logRes.json().catch(() => ({}));
      if (logRes.ok) setLogSales(logData.sales || []);
      if (repRes) {
        const repData = await repRes.json().catch(() => ({}));
        if (repRes.ok) setSessionReport(repData.report || null);
      }
    } catch { /* modal shows its empty states */ } finally { setLogBusy(false); }
  };

  // B.2.5 Receipts: the receipt PDF + email routes exist
  // (GET/POST /api/admin/pos/receipt). Printing uses the receipt print
  // view (/api/admin/pos/receipt/print): the sale rendered at the
  // tenant's receipt paper size, printed on THIS device's printer via
  // the OS print dialog. Works for every sale — register sales and
  // webhook-completed payment-link sales alike (no client receiptRaw
  // needed).
  const receiptPdfUrl = (saleId: string) => `/api/admin/pos/receipt?saleId=${encodeURIComponent(saleId)}`;
  const receiptPrintUrl = (saleId: string) => `/api/admin/pos/receipt/print?saleId=${encodeURIComponent(saleId)}`;
  const reprintReceipt = () => {
    if (!lastSale?.saleId) return;
    window.open(receiptPrintUrl(lastSale.saleId), '_blank');
  };
  const emailReceiptCopy = async () => {
    if (!lastSale?.saleId || receiptBusy) return;
    const email = prompt('Email receipt to:', '');
    if (email === null) return;
    setReceiptBusy(true); setReceiptMsg('');
    try {
      const res = await fetch('/api/admin/pos/receipt', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ saleId: lastSale.saleId, email: email.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setReceiptMsg(data.error || 'Email failed'); return; }
      setReceiptMsg(`Receipt emailed to ${data.emailed || email.trim()}.`);
    } catch { setReceiptMsg('Email failed'); } finally { setReceiptBusy(false); }
  };
  // Audit 3.8 / BL-10: SMS receipt — a real Twilio text via
  // POST /api/admin/pos/receipt { channel: 'sms' } (lib/messaging/sms).
  // The API fails loudly when no provider is configured; we surface
  // that message instead of pretending the text went out.
  const smsReceiptCopy = async () => {
    if (!lastSale?.saleId || receiptBusy) return;
    const phone = prompt('Text receipt to (phone number):', '');
    if (phone === null) return;
    setReceiptBusy(true); setReceiptMsg('');
    try {
      const res = await fetch('/api/admin/pos/receipt', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ saleId: lastSale.saleId, channel: 'sms', phone: phone.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setReceiptMsg(data.error || 'Text failed'); return; }
      setReceiptMsg(`Receipt texted to ${data.texted || phone.trim()}.`);
    } catch { setReceiptMsg('Text failed'); } finally { setReceiptBusy(false); }
  };

  // Audit 3.8: Refund/Return — wired to the existing `refund` API action.
  const processSaleRefund = async () => {
    if (!lastSale?.saleId || refundBusy) return;
    const amountStr = prompt(`Refund amount (sale total $${Number(lastSale.total).toFixed(2)}):`, String(Number(lastSale.total).toFixed(2)));
    if (amountStr === null) return;
    const reason = prompt('Refund reason:', 'Customer return') || 'Customer return';
    setRefundBusy(true); setError(null);
    try {
      const res = await fetch('/api/admin/pos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'refund',
          originalSaleId: lastSale.saleId,
          amount: Number(amountStr),
          refundMethod: 'cash',
          reason,
        }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Refund failed'); return; }
      alert(`Refund ${data.refund.refundNumber} processed: $${Number(amountStr).toFixed(2)}`);
      setLastSale(null); load();
    } catch { setError('Refund failed'); } finally { setRefundBusy(false); }
  };

  if (loading) return <div className="p-6 text-muted-foreground">Loading POS…</div>;

  // ---- No active session → open drawer screen ----
  if (!activeSession) {
    return (
      <div className="flex flex-col items-center justify-center min-h-full bg-background p-6">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center">
            <Lock className="size-12 mx-auto text-muted-foreground/40" />
            <h1 className="text-2xl font-semibold tracking-tight mt-4">Register Closed</h1>
            <p className="text-[13px] text-muted-foreground mt-1">
              {activeRegister?.name || 'Register #1'} — open the drawer to start making sales.
            </p>
          </div>
          <div className="bg-card border border-border rounded-xl p-6 space-y-4">
            {registers.length > 1 && (
              <div>
                <label className="block text-[12px] font-medium text-foreground mb-1.5">Register / Terminal</label>
                <select value={activeRegister?.id || ''} onChange={(e) => setSelectedRegisterId(e.target.value)}
                  className="w-full border border-border rounded-lg px-3 py-2.5 text-[13px] bg-background focus:outline-none focus:border-foreground">
                  {registers.map((r) => (
                    <option key={r.id} value={r.id}>{r.name} ({r.registerNumber}){r.activeSession ? ' — session open' : ''}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-[12px] font-medium text-foreground mb-1.5">Opening Cash Float</label>
              <div className="relative">
                <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                <input type="number" step="0.01" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)}
                  className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-[15px] focus:outline-none focus:border-foreground" />
              </div>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-foreground mb-1.5">Your Register PIN</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                <input type="password" inputMode="numeric" autoComplete="off" value={registerPin}
                  onChange={(e) => setRegisterPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
                  placeholder="PIN"
                  className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-[15px] tracking-widest focus:outline-none focus:border-foreground" />
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">Your PIN is how you get access to the register — it opens the drawer under your name.</p>
            </div>
            <button onClick={openDrawer} disabled={busy}
              className="w-full py-3 bg-ink text-white rounded-lg text-[13px] font-semibold tracking-wider uppercase hover:opacity-90 disabled:opacity-60 cursor-pointer">
              {busy ? 'Opening…' : 'Open Register'}
            </button>
            {error && <p className="text-[12px] text-destructive text-center">{error}</p>}
            {pinNotSet && (
              <div className="border border-border rounded-lg p-3 space-y-2">
                <p className="text-[12px] font-medium text-foreground">Set your register PIN</p>
                <p className="text-[11px] text-muted-foreground">You don't have a PIN on your staff profile yet. Choose 4–8 digits — you'll use it every time you open a register.</p>
                <input type="password" inputMode="numeric" autoComplete="new-password" value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
                  placeholder="New PIN"
                  className="w-full border border-border rounded-lg px-3 py-2 text-[14px] tracking-widest focus:outline-none focus:border-foreground" />
                <button onClick={saveRegisterPin} disabled={pinBusy || newPin.length < 4}
                  className="w-full py-2 border border-border rounded-lg text-[12px] font-semibold uppercase tracking-wider hover:bg-muted disabled:opacity-60 cursor-pointer">
                  {pinBusy ? 'Saving…' : 'Save PIN'}
                </button>
              </div>
            )}
            {pinMsg && <p className="text-[12px] text-center text-muted-foreground">{pinMsg}</p>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full bg-background overflow-hidden">
      {/* =========================================== */}
      {/* LEFT: Catalog & Inputs (65% width) */}
      {/* =========================================== */}
      <div className="flex-1 flex flex-col overflow-hidden border-r border-border" style={{ flexBasis: '65%' }}>
        {/* Search/barcode bar */}
        <div className="p-3 border-b border-border">
          <div className="flex items-center gap-2">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <input
                ref={searchInputRef}
                type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search or scan barcode… (press / to focus)"
                className="w-full border border-border rounded-lg pl-9 pr-3 py-2.5 text-[13px] focus:outline-none focus:border-ink"
                autoFocus
              />
            </div>
            {/* Audit 3.8: barcode scanner = keyboard wedge, focuses search */}
            <button onClick={() => searchInputRef.current?.focus()}
              className="p-2.5 rounded-lg border border-border hover:bg-muted cursor-pointer" title="Barcode scanner (keyboard wedge) — focuses search">
              <Barcode className="size-4 text-muted-foreground" />
            </button>
            <button onClick={load} className="p-2.5 rounded-lg border border-border hover:bg-muted cursor-pointer" title="Refresh">
              <RefreshCw className="size-4 text-muted-foreground" />
            </button>
            {/* Audit 3.8: recent items toggle */}
            <button onClick={() => setShowRecent(!showRecent)}
              className={cn('p-2.5 rounded-lg border cursor-pointer', showRecent ? 'bg-ink text-white border-ink' : 'border-border hover:bg-muted')}
              title="Recent items">
              <Clock className={cn('size-4', showRecent ? 'text-white' : 'text-muted-foreground')} />
            </button>
            <button onClick={() => setShowQuickAdd(true)} className="px-3 py-2.5 rounded-lg bg-ink text-white text-[12px] font-semibold hover:opacity-90 cursor-pointer flex items-center gap-1.5" title="Quick add item">
              <Plus className="size-4" /> Add Item
            </button>
          </div>
        </div>

        {/* Category navigation */}
        <div className="px-3 py-2 border-b border-border overflow-x-auto custom-scrollbar">
          <div className="flex items-center gap-1">
            {categories.map((cat) => (
              <button
                key={cat.name} onClick={() => setActiveCategory(cat.name === 'All Items' ? null : cat.name)}
                className={cn(
                  'px-3 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer',
                  (activeCategory === null && cat.name === 'All Items') || activeCategory === cat.name
                    ? 'bg-ink text-white' : 'bg-muted/50 text-muted-foreground hover:bg-muted',
                )}
              >
                {cat.name} <span className="opacity-60">({cat.itemCount})</span>
              </button>
            ))}
          </div>
        </div>

        {/* Product quick-keys grid */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-3">
          {showRecent && recentIds.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-[13px]">No recent items yet — items you sell appear here.</div>
          ) : sorted.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-[13px]">No items found.</div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5">
              {sorted.map((item) => (
                <button
                  key={item.id} onClick={() => addToCart(item)}
                  className="flex flex-col items-start p-3 bg-card border border-border rounded-lg hover:border-ink hover:shadow-sm transition-all text-left cursor-pointer"
                >
                  <div className="flex items-center gap-1 mb-1">
                    {item.itemType === 'product' && <Package className="size-3.5 text-muted-foreground" />}
                    {item.itemType === 'service' && <Scissors className="size-3.5 text-muted-foreground" />}
                    {item.itemType === 'subscription' && <Repeat className="size-3.5 text-muted-foreground" />}
                    <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">{item.itemType}</span>
                  </div>
                  <span className="text-[13px] font-medium leading-tight line-clamp-2">{item.name}</span>
                  <div className="flex items-center justify-between w-full mt-2">
                    <span className="text-[14px] font-bold">${item.price.toFixed(2)}</span>
                    {item.stock != null && item.stock > 0 && <span className="text-[10px] text-muted-foreground">{item.stock}</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* =========================================== */}
      {/* RIGHT: Cart & Summary (35% width) */}
      {/* =========================================== */}
      <div className="flex flex-col bg-card overflow-hidden" style={{ flexBasis: '35%', maxWidth: '480px' }}>
        {/* Cart header */}
        <div className="p-3 border-b border-border">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[14px] font-semibold flex items-center gap-2">
              <ShoppingCart className="size-4" /> Current Ticket
            </h2>
            <div className="flex items-center gap-1.5">
              {/* Audit 3.8: honest online/offline indicator */}
              <span className={cn('text-[10px] font-medium px-2 py-1 rounded-full flex items-center gap-1',
                isOnline ? 'text-success bg-success/10' : 'text-destructive bg-destructive/10')}>
                <span className={cn('size-1.5 rounded-full', isOnline ? 'bg-success' : 'bg-destructive')} />
                {isOnline ? 'Online' : 'Offline'}
              </span>
              {activeSession && (
                <span className="text-[10px] font-medium text-success bg-success/10 px-2 py-1 rounded-full" title={`Opened with $${activeSession.openingCash.toFixed(2)} float`}>
                  Drawer expected ${activeSession.expectedCash.toFixed(2)}
                </span>
              )}
            </div>
          </div>
          {/* Register + cashier identity */}
          <p className="text-[10px] text-muted-foreground mb-1">
            {activeRegister?.name || 'Register'}
            {cashier ? <> · Cashier: {cashier.name || cashier.email}</> : null}
          </p>
          {/* Audit 3.8: shift timer */}
          {activeSession && shiftElapsed && (
            <p className="text-[10px] text-muted-foreground mb-2">Shift elapsed: {shiftElapsed}</p>
          )}
          {!isOnline && (
            <p className="text-[11px] text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-2 py-1.5 mb-2">
              Offline — cart is saved locally. Sales cannot complete until reconnected (no offline queue).
            </p>
          )}
          {/* P0-8: Register session controls — close, cash in/out */}
          {activeSession && (
            <div className="flex gap-1.5 mb-2">
              <button onClick={() => setShowCashMove(true)} disabled={busy}
                className="flex-1 py-1.5 border border-border rounded-lg text-[11px] font-medium hover:bg-muted cursor-pointer disabled:opacity-50">
                Cash In/Out
              </button>
              <button onClick={openLog} disabled={busy}
                className="flex-1 py-1.5 border border-border rounded-lg text-[11px] font-medium hover:bg-muted cursor-pointer disabled:opacity-50">
                Log / Shift
              </button>
              <button onClick={closeRegister} disabled={busy}
                className="flex-1 py-1.5 border border-destructive/50 text-destructive rounded-lg text-[11px] font-medium hover:bg-destructive/10 cursor-pointer disabled:opacity-50">
                Close Register
              </button>
            </div>
          )}
          {/* Customer — real CRM search. Attaching a customer links the
              sale; their open bookings can be checked out from here. */}
          <div className="relative">
            <User className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
            <input type="text" readOnly={!!attachedCustomer}
              value={attachedCustomer ? `${attachedCustomer.first_name} ${attachedCustomer.last_name}`.trim() || attachedCustomer.email : customerQuery}
              onChange={(e) => setCustomerQuery(e.target.value)}
              placeholder="Search customer — name, email, or phone…"
              className="w-full border border-border rounded-lg pl-8 pr-3 py-1.5 text-[12px] focus:outline-none focus:border-ink" />
            {!attachedCustomer && customerQuery.trim().length >= 2 && (
              <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-card border border-border rounded-lg shadow-xl overflow-hidden">
                {customerResults.length === 0 ? (
                  <p className="px-3 py-2 text-[11px] text-muted-foreground">No customers found — this sale will be unlinked.</p>
                ) : customerResults.map((c) => (
                  <button key={c.id} onClick={() => attachCustomer(c)}
                    className="w-full text-left px-3 py-2 hover:bg-muted cursor-pointer border-b border-border last:border-0">
                    <span className="block text-[12px] font-medium">{`${c.first_name} ${c.last_name}`.trim() || c.email}</span>
                    <span className="block text-[10px] text-muted-foreground">{c.email}{c.phone ? ` · ${c.phone}` : ''}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {attachedCustomer && (
            <div className="mt-2 border border-border rounded-lg p-2 bg-muted/30">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold">{`${attachedCustomer.first_name} ${attachedCustomer.last_name}`.trim() || attachedCustomer.email}</p>
                  <p className="text-[10px] text-muted-foreground">{attachedCustomer.email}{attachedCustomer.phone ? ` · ${attachedCustomer.phone}` : ''}</p>
                </div>
                <button onClick={detachCustomer} className="text-muted-foreground hover:text-destructive cursor-pointer" title="Detach customer">
                  <X className="size-3.5" />
                </button>
              </div>
              {bookingsLoading ? (
                <p className="text-[10px] text-muted-foreground mt-1.5">Loading open bookings…</p>
              ) : openBookings.length === 0 ? (
                <p className="text-[10px] text-muted-foreground mt-1.5">No open bookings for this customer.</p>
              ) : (
                <div className="mt-1.5 space-y-1 max-h-36 overflow-y-auto custom-scrollbar">
                  {openBookings.map((b) => {
                    const isAttached = attachedBooking?.id === b.id;
                    return (
                      <button key={b.id} onClick={() => addBookingToCart(b)} disabled={isAttached}
                        className={cn('w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border text-left cursor-pointer',
                          isAttached ? 'border-success bg-success/10' : 'border-border bg-card hover:bg-muted')}>
                        <span className="text-[11px] font-medium">{b.appointment_number} · {fmtAppt(b.starts_at)}</span>
                        <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                          ${Number(b.total).toFixed(2)}{Number(b.deposit_amount) > 0 ? ` · $${Number(b.deposit_amount).toFixed(2)} paid` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {attachedBooking && depositApplied > 0 && (
                <p className="text-[10px] text-success mt-1.5">
                  Deposit of ${depositApplied.toFixed(2)} will be applied — ${amountDue.toFixed(2)} due today. Tender for the amount due is chosen at payment — never auto-charged.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Held carts */}
        {heldCarts.length > 0 && (
          <div className="px-3 py-2 border-b border-border bg-muted/30">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Held Tickets ({heldCarts.length})</p>
            <div className="flex gap-1 flex-wrap">
              {heldCarts.map((hc, i) => (
                <button key={i} onClick={() => resumeCart(i)}
                  className="px-2 py-1 rounded text-[11px] bg-card border border-border hover:bg-muted cursor-pointer">
                  <Pause className="size-2.5 inline mr-1" />{hc.length} items
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Cart lines */}
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full py-12 text-muted-foreground">
              <ShoppingCart className="size-10 mb-3 opacity-30" />
              <p className="text-[13px]">Scan or tap items to start</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {cart.map((line) => (
                <div key={line.key} className="p-2.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[12px] font-medium flex-1">{line.description}</span>
                    <button onClick={() => removeLine(line.key)} className="text-muted-foreground hover:text-destructive cursor-pointer">
                      <X className="size-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1">
                      <button onClick={() => updateQty(line.key, -1)} className="p-0.5 rounded border border-border hover:bg-muted cursor-pointer"><Minus className="size-3" /></button>
                      <span className="w-7 text-center text-[12px] font-medium">{line.quantity}</span>
                      <button onClick={() => updateQty(line.key, 1)} className="p-0.5 rounded border border-border hover:bg-muted cursor-pointer"><Plus className="size-3" /></button>
                    </div>
                    <div className="relative">
                      <DollarSign className="absolute left-1.5 top-1/2 -translate-y-1/2 size-2.5 text-muted-foreground" />
                      <input type="number" step="0.01" value={line.unitPrice} onChange={(e) => updatePrice(line.key, Number(e.target.value))}
                        className="w-16 border border-border rounded pl-5 pr-1 py-0.5 text-[11px] focus:outline-none focus:border-ink" title="Unit price" />
                    </div>
                    {/* Audit 3.8: per-line discount (model already supported it) */}
                    <div className="relative" title="Line discount ($)">
                      <Tag className="absolute left-1.5 top-1/2 -translate-y-1/2 size-2.5 text-muted-foreground" />
                      <input type="number" step="0.01" min="0" value={line.discountAmount || ''}
                        placeholder="Disc"
                        onChange={(e) => updateLineDiscount(line.key, Number(e.target.value))}
                        className="w-14 border border-border rounded pl-5 pr-1 py-0.5 text-[11px] focus:outline-none focus:border-ink" />
                    </div>
                    <span className="ml-auto text-[12px] font-semibold">${(line.unitPrice * line.quantity - line.discountAmount).toFixed(2)}</span>
                  </div>
                  {/* Zero-stock policy: warn clearly, NEVER block the sale.
                      Oversold lines are flagged server-side for the
                      admin's daily report (pos_stock_alerts). */}
                  {line.itemType === 'product' && line.stock != null && line.quantity > line.stock && (
                    <p className="flex items-start gap-1 text-[11px] font-medium text-amber-600">
                      <AlertTriangle className="mt-px size-3.5 shrink-0" />
                      <span>
                        {line.stock <= 0
                          ? 'No stock on hand — this sale will be flagged in the daily report.'
                          : `Only ${line.stock} in stock — selling ${line.quantity - line.stock} without stock. This sale will be flagged in the daily report.`}
                      </span>
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Order totals + action buttons */}
        {cart.length > 0 && (
          <div className="border-t border-border p-3 space-y-2.5">
            <div className="space-y-0.5 text-[12px]">
              <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span>${subtotal.toFixed(2)}</span></div>
              {lineDiscountTotal > 0 && <div className="flex justify-between text-muted-foreground"><span>Discounts</span><span>−${lineDiscountTotal.toFixed(2)}</span></div>}
              {couponDiscount > 0 && <div className="flex justify-between text-muted-foreground"><span>Coupon {appliedCoupon?.code}</span><span>−${couponDiscount.toFixed(2)}</span></div>}
              {/* SA-83: coupon entry */}
              <div className="flex gap-1.5 items-center">
                <input type="text" value={couponCode} onChange={(e) => setCouponCode(e.target.value)}
                  placeholder="Coupon code" disabled={!!appliedCoupon}
                  className="flex-1 border border-border rounded px-2 py-1 text-[11px] uppercase focus:outline-none focus:border-ink disabled:opacity-50" />
                {appliedCoupon ? (
                  <button onClick={removeCoupon} className="px-2 py-1 border border-border rounded text-[11px] font-medium hover:bg-muted cursor-pointer">Remove</button>
                ) : (
                  <button onClick={applyCoupon} disabled={couponBusy || !couponCode.trim()} className="px-2 py-1 border border-border rounded text-[11px] font-medium hover:bg-muted cursor-pointer disabled:opacity-50">{couponBusy ? 'Checking…' : 'Apply'}</button>
                )}
              </div>
              {couponMsg && <p className={`text-[11px] ${appliedCoupon ? 'text-success' : 'text-destructive'}`}>{couponMsg}</p>}
              <div className="flex justify-between text-muted-foreground"><span>{productRate === otherRate ? `Tax (${(productRate * 100).toFixed(2)}%)` : `Tax (${(otherRate * 100).toFixed(2)}% + ${(productRate * 100).toFixed(2)}% goods)`}</span><span>${taxTotal.toFixed(2)}</span></div>
              {taxRates && !taxRates.configured && <p className="text-[11px] text-warning">No tax rules configured for this store — tax is not being calculated. Add rules in Settings → Taxes.</p>}
              {/* Audit 3.8: tip in order summary (flows into payment drawer) */}
              <div className="flex justify-between items-center text-muted-foreground">
                <span>Tip</span>
                <div className="relative">
                  <DollarSign className="absolute left-1.5 top-1/2 -translate-y-1/2 size-2.5 text-muted-foreground" />
                  <input type="number" step="0.01" min="0" value={orderTip} onChange={(e) => setOrderTip(e.target.value)}
                    className="w-20 border border-border rounded pl-5 pr-1 py-0.5 text-[11px] text-right focus:outline-none focus:border-ink" />
                </div>
              </div>
              <div className="flex justify-between text-[16px] font-bold pt-1 border-t border-border"><span>Total</span><span>${grandTotal.toFixed(2)}</span></div>
              {depositApplied > 0 && (
                <>
                  <div className="flex justify-between text-success"><span>Deposit applied</span><span>−${depositApplied.toFixed(2)}</span></div>
                  <div className="flex justify-between text-[14px] font-bold"><span>Due today</span><span>${amountDue.toFixed(2)}</span></div>
                </>
              )}
            </div>
            {/* Audit 3.8: order notes */}
            <div className="relative">
              <StickyNote className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
              <textarea value={orderNotes} onChange={(e) => setOrderNotes(e.target.value)} rows={1}
                placeholder="Order notes (optional)…"
                className="w-full border border-border rounded-lg pl-8 pr-3 py-1.5 text-[12px] focus:outline-none focus:border-ink resize-none" />
            </div>
            {/* Action buttons */}
            <div className="flex gap-1.5">
              <button onClick={clearCart} className="flex-1 py-2 border border-border rounded-lg text-[11px] font-medium hover:bg-muted cursor-pointer flex items-center justify-center gap-1">
                <Trash2 className="size-3" /> Clear
              </button>
              <button onClick={holdCart} className="flex-1 py-2 border border-border rounded-lg text-[11px] font-medium hover:bg-muted cursor-pointer flex items-center justify-center gap-1">
                <Pause className="size-3" /> Hold
              </button>
            </div>
            <button onClick={() => setShowPayment(true)} disabled={!isOnline}
              title={!isOnline ? 'Reconnect to complete sales' : undefined}
              className="w-full py-3 bg-ink text-white rounded-lg text-[14px] font-semibold tracking-wider uppercase hover:opacity-90 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2">
              <Wallet className="size-4" /> Charge ${amountDue.toFixed(2)}
            </button>
          </div>
        )}

        {/* Today's summary */}
        {summary && (
          <div className="border-t border-border p-2.5 bg-muted/30">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div><p className="text-[15px] font-bold">{summary.salesCount}</p><p className="text-[9px] text-muted-foreground uppercase">Sales</p></div>
              <div><p className="text-[15px] font-bold">${summary.netSales.toFixed(0)}</p><p className="text-[9px] text-muted-foreground uppercase">Net</p></div>
              <div><p className="text-[15px] font-bold">${(summary.cashSales + summary.cardSales).toFixed(0)}</p><p className="text-[9px] text-muted-foreground uppercase">Tendered</p></div>
            </div>
          </div>
        )}
      </div>

      {/* Payment drawer */}
      {showPayment && (
        <PaymentDrawer
          total={amountDue} subtotal={subtotal} taxTotal={taxTotal} discountTotal={discountTotal}
          depositApplied={depositApplied}
          initialTip={orderTip}
          paymentMethods={paymentMethods} onComplete={completeSale} onClose={() => setShowPayment(false)}
          busy={busy} error={error}
          saleContext={activeSession ? {
            registerSessionId: activeSession.id,
            customerId: attachedCustomer?.id || null,
            customerName: attachedCustomer ? `${attachedCustomer.first_name} ${attachedCustomer.last_name}`.trim() : null,
            petId: null,
            appointmentId: bookingAttached && attachedBooking ? attachedBooking.id : null,
            lines: cart.map((l) => ({
              catalogItemId: l.catalogItemId, serviceId: l.serviceId,
              subscriptionPlanId: l.subscriptionPlanId, description: l.description,
              quantity: l.quantity, unitPrice: l.unitPrice, discountAmount: l.discountAmount,
              itemType: l.itemType,
            })),
            discountTotal: lineDiscountTotal, couponCode: appliedCoupon?.code || null, taxTotal,
            depositAmount: depositApplied,
            notes: orderNotes,
          } : null}
          onCardSaleCompleted={handleCardSaleCompleted}
        />
      )}

      {/* Sale success + receipt printing */}
      {lastSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/90 p-4">
          <div className="w-full max-w-sm bg-card rounded-2xl border border-border p-6 space-y-4 text-center">
            <Receipt className="size-12 mx-auto text-success" />
            <h3 className="text-[18px] font-semibold">Sale Complete</h3>
            <div className="space-y-1 text-[13px]">
              <p className="text-muted-foreground">Receipt #{lastSale.receiptNumber}</p>
              <p className="text-[20px] font-bold">${lastSale.total.toFixed(2)}</p>
              {lastSale.changeDue > 0 && <p className="text-[14px] font-semibold text-success">Change: ${lastSale.changeDue.toFixed(2)}</p>}
              {lastSale.journalEntryId && <p className="text-[10px] text-muted-foreground">GL Entry: {lastSale.journalEntryId.slice(0,8)}</p>}
            </div>
            <div className="flex gap-2">
              <button onClick={reprintReceipt}
                className="flex-1 py-2.5 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer flex items-center justify-center gap-1.5">
                <Printer className="size-3.5" /> { /* Reprint: the receipt print view — prints on this device's printer via the print dialog */ } Reprint
              </button>
              {/* Audit 3.8 / BL-10: SMS receipt — real Twilio send via /api/admin/pos/receipt */}
              <button onClick={smsReceiptCopy} disabled={receiptBusy} title="Text the receipt to the customer"
                className="flex-1 py-2.5 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5">
                <MessageSquare className="size-3.5" /> {receiptBusy ? 'Sending…' : 'SMS'}
              </button>
            </div>
            <div className="flex gap-2">
              {/* B.2.5: email + PDF receipt copies via /api/admin/pos/receipt */}
              <button onClick={emailReceiptCopy} disabled={receiptBusy}
                className="flex-1 py-2.5 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5">
                <Mail className="size-3.5" /> {receiptBusy ? 'Sending…' : 'Email Receipt'}
              </button>
              <button onClick={() => lastSale.saleId && window.open(receiptPdfUrl(lastSale.saleId), '_blank')}
                className="flex-1 py-2.5 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer flex items-center justify-center gap-1.5">
                <FileText className="size-3.5" /> Receipt PDF
              </button>
            </div>
            {receiptMsg && <p className="text-[12px] text-muted-foreground">{receiptMsg}</p>}
            <div className="flex gap-2">
              {/* Audit 3.8: Refund/Return wired to the refund API action */}
              <button onClick={processSaleRefund} disabled={refundBusy}
                className="flex-1 py-2.5 border border-destructive/50 text-destructive rounded-lg text-[13px] font-semibold hover:bg-destructive/10 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5">
                <RotateCcw className="size-3.5" /> {refundBusy ? 'Processing…' : 'Refund / Return'}
              </button>
              <button onClick={() => setLastSale(null)}
                className="flex-1 py-2.5 bg-ink text-white rounded-lg text-[13px] font-semibold cursor-pointer">
                New Sale
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cash In/Out modal */}
      {showCashMove && (
        <CashMoveModal onClose={() => setShowCashMove(false)} onSubmit={cashMovement} busy={busy} />
      )}

      {/* Transaction log / shift report modal */}
      {showLog && (
        <RegisterLogModal
          busy={logBusy} sales={logSales} report={sessionReport}
          registerName={activeRegister?.name || 'Register'}
          receiptPdfUrl={receiptPdfUrl}
          onRefund={(s) => {
            // Hand the sale to the same success/refund surface a fresh
            // sale uses — Reprint opens the receipt print view (device
            // printer) and Refund / Return calls the refund API.
            setShowLog(false);
            setLastSale({ saleId: s.id, total: s.total, receiptNumber: s.receiptNumber || s.saleNumber });
          }}
          onClose={() => setShowLog(false)}
        />
      )}

      {/* Quick Add Item modal — cashier creates a new item on the fly */}
      {showQuickAdd && (
        <QuickAddItem
          onClose={() => setShowQuickAdd(false)}
          onCreated={(item) => {
            // Add the new item to the cart immediately
            setCart((prev) => {
              const key = `product-${item.id}`;
              return [...prev, {
                key, catalogItemId: item.id, description: item.name,
                quantity: 1, unitPrice: item.price, discountAmount: 0,
                itemType: 'product' as const,
              }];
            });
            setShowQuickAdd(false);
            load(); // refresh catalog
          }}
        />
      )}
    </div>
  );
}

// ---- Cash In/Out modal (audit 3.8: sends the type the API requires) ----
function CashMoveModal({ onClose, onSubmit, busy }: {
  onClose: () => void;
  onSubmit: (type: 'cash_in' | 'cash_out', amount: number, reason: string) => void;
  busy: boolean;
}) {
  const [type, setType] = useState<'cash_in' | 'cash_out'>('cash_in');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('Petty cash');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/90 p-4">
      <div className="w-full max-w-sm bg-card rounded-2xl border border-border shadow-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-semibold">Cash In / Out</h3>
          <button onClick={onClose} className="p-1 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"><X className="size-5" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(['cash_in', 'cash_out'] as const).map((t) => (
            <button key={t} onClick={() => setType(t)}
              className={cn('py-2.5 rounded-lg text-[13px] font-semibold border cursor-pointer',
                type === t ? 'bg-ink text-white border-ink' : 'border-border hover:bg-muted')}>
              {t === 'cash_in' ? 'Cash In' : 'Cash Out'}
            </button>
          ))}
        </div>
        <div>
          <label className="block text-[11px] font-medium text-foreground mb-1">Amount</label>
          <div className="relative">
            <DollarSign className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00" autoFocus
              className="w-full border border-border rounded-lg pl-8 pr-3 py-2 text-[14px] focus:outline-none focus:border-ink" />
          </div>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-foreground mb-1">Reason</label>
          <input type="text" value={reason} onChange={(e) => setReason(e.target.value)}
            className="w-full border border-border rounded-lg px-3 py-2 text-[13px] focus:outline-none focus:border-ink" />
        </div>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 py-2.5 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer">Cancel</button>
          <button onClick={() => { if (Number(amount) > 0) onSubmit(type, Number(amount), reason || 'Petty cash'); }}
            disabled={busy || !(Number(amount) > 0)}
            className="flex-1 py-2.5 bg-ink text-white rounded-lg text-[13px] font-semibold hover:opacity-90 disabled:opacity-60 cursor-pointer">
            {busy ? 'Recording…' : 'Record'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---- Transaction Log / Shift Report modal ----
// Today's sales across registers (real commerce_sales rows with their
// tenders + receipt links) and this session's shift report: float,
// cash movements, expected cash, session sales and refunds — the
// end-of-day picture before the drawer is counted.
function RegisterLogModal({ busy, sales, report, registerName, receiptPdfUrl, onRefund, onClose }: {
  busy: boolean;
  sales: any[] | null;
  report: any | null;
  registerName: string;
  receiptPdfUrl: (saleId: string) => string;
  onRefund: (sale: any) => void;
  onClose: () => void;
}) {
  const fmtTime = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { hour: 'numeric', minute: '2-digit' });
  };
  const sess = report?.session;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/90 p-4">
      <div className="w-full max-w-2xl bg-card rounded-2xl border border-border shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between p-5 border-b border-border">
          <h3 className="text-[16px] font-semibold">Today&apos;s Sales &amp; Shift — {registerName}</h3>
          <button onClick={onClose} className="p-1 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"><X className="size-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {busy ? (
            <p className="text-[13px] text-muted-foreground flex items-center gap-2"><Loader2 className="size-4 animate-spin" /> Loading…</p>
          ) : (
            <>
              {/* Shift report */}
              {sess ? (
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">Shift report (this session)</p>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="border border-border rounded-lg p-2.5"><p className="text-[15px] font-bold">${Number(sess.openingCash).toFixed(2)}</p><p className="text-[9px] text-muted-foreground uppercase">Opening float</p></div>
                    <div className="border border-border rounded-lg p-2.5"><p className="text-[15px] font-bold">${Number(sess.expectedCash).toFixed(2)}</p><p className="text-[9px] text-muted-foreground uppercase">Expected in drawer</p></div>
                    <div className="border border-border rounded-lg p-2.5"><p className="text-[15px] font-bold">{report.salesCount}</p><p className="text-[9px] text-muted-foreground uppercase">Session sales</p></div>
                    <div className="border border-border rounded-lg p-2.5"><p className="text-[15px] font-bold">${Number(report.salesTotal).toFixed(2)}</p><p className="text-[9px] text-muted-foreground uppercase">Session total</p></div>
                    <div className="border border-border rounded-lg p-2.5"><p className="text-[15px] font-bold">${Number(report.cashSales).toFixed(2)}</p><p className="text-[9px] text-muted-foreground uppercase">Cash tendered</p></div>
                    <div className="border border-border rounded-lg p-2.5"><p className="text-[15px] font-bold">${Number(report.refundsTotal).toFixed(2)}</p><p className="text-[9px] text-muted-foreground uppercase">Refunds</p></div>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-2">Opened {new Date(sess.openedAt).toLocaleString('en-US')} · Status: {sess.status}</p>
                  {report.movements?.length > 0 && (
                    <div className="mt-2 border border-border rounded-lg divide-y divide-border">
                      {report.movements.map((m: any) => (
                        <div key={m.id} className="flex justify-between px-3 py-1.5 text-[12px]">
                          <span>{m.movementType === 'cash_in' ? 'Cash in' : m.movementType === 'cash_out' ? 'Cash out' : m.movementType} — {m.reason || '—'} <span className="text-muted-foreground">{fmtTime(m.createdAt)}</span></span>
                          <span className="font-medium">${Number(m.amount).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[12px] text-muted-foreground">No session report available.</p>
              )}

              {/* Today's transaction log */}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">Today&apos;s transactions</p>
                {sales === null ? (
                  <p className="text-[12px] text-muted-foreground">Could not load today&apos;s sales.</p>
                ) : sales.length === 0 ? (
                  <p className="text-[12px] text-muted-foreground">No sales yet today.</p>
                ) : (
                  <div className="border border-border rounded-lg divide-y divide-border">
                    {sales.map((s: any) => (
                      <div key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]">
                        <span className="font-medium">{s.saleNumber}</span>
                        <span className="text-muted-foreground">{fmtTime(s.saleAt)}</span>
                        <span className="text-muted-foreground flex-1 truncate">{s.source === 'pos_refund' ? 'Refund reversal' : (s.tenders || '—')}</span>
                        <span className="font-semibold">${Number(s.total).toFixed(2)}</span>
                        {s.source === 'pos' && (
                          <>
                            <button onClick={() => window.open(receiptPdfUrl(s.id), '_blank')}
                              className="text-[11px] underline text-muted-foreground hover:text-foreground cursor-pointer">Receipt</button>
                            <button onClick={() => onRefund(s)}
                              className="text-[11px] underline text-destructive hover:text-foreground cursor-pointer">Refund</button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---- Payment Drawer (cash/change, check, gift card, card) ----
// Card is charged through Stripe (lib/card-payments.ts), never recorded
// blind: staff can type the card (keyed), send a payment link, or charge a
// card on file. Recording a card payment WITHOUT charging stays available
// as the manual "Card" tender (method_type 'other') in the selector below.
function PaymentDrawer({
  total, subtotal, taxTotal, discountTotal, depositApplied, initialTip, paymentMethods, onComplete, onClose, busy, error, saleContext, onCardSaleCompleted,
}: {
  total: number; subtotal: number; taxTotal: number; discountTotal: number; depositApplied?: number; initialTip?: string;
  paymentMethods: PaymentMethod[];
  onComplete: (payments: any[]) => void;
  onClose: () => void; busy: boolean; error: string | null;
  saleContext: {
    registerSessionId: string; customerId: string | null; customerName: string | null;
    petId: string | null; appointmentId: string | null; lines: any[];
    discountTotal: number; couponCode?: string | null; taxTotal: number; depositAmount: number; notes: string;
  } | null;
  onCardSaleCompleted: (sale: any) => void;
}) {
  const [selectedMethod, setSelectedMethod] = useState<string>('');
  const [amount, setAmount] = useState(total.toFixed(2));
  const [tip, setTip] = useState(initialTip || '0.00');
  const [payments, setPayments] = useState<any[]>([]);
  const [giftCardNumber, setGiftCardNumber] = useState('');
  const [giftCardBalance, setGiftCardBalance] = useState<number | null>(null);
  const [checkRef, setCheckRef] = useState('');
  const [showKeypad, setShowKeypad] = useState(false);

  // ---- Stripe card paths ----
  const [cardOptions, setCardOptions] = useState<any | null>(null);
  const [cardMode, setCardMode] = useState<null | 'keyed' | 'link' | 'onfile'>(null);
  const [cardBusy, setCardBusy] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const [cardNotice, setCardNotice] = useState<string | null>(null);
  const [saveCard, setSaveCard] = useState(false);
  const [keyed, setKeyed] = useState<{ pendingId: string; clientSecret: string; amount: number } | null>(null);
  const [linkState, setLinkState] = useState<{ pendingId: string; url: string; emailed: boolean; emailError?: string } | null>(null);
  const [savedCardId, setSavedCardId] = useState<string>('');
  const [pollId, setPollId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/admin/card-payments', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'options', customerId: saleContext?.customerId || null }),
        });
        const data = await res.json();
        if (!cancelled && res.ok && data.ok) {
          setCardOptions(data);
          if (data.savedCards?.length) setSavedCardId(data.savedCards[0].id);
        }
      } catch { /* options stay null — card section shows its checking state */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll a pending charge (payment link out with the customer, or a keyed
  // charge the bank is still processing) until the server completes the sale.
  useEffect(() => {
    if (!pollId) return;
    let stopped = false;
    const tick = async () => {
      try {
        const res = await fetch('/api/admin/card-payments', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'status', pendingId: pollId }),
        });
        const data = await res.json();
        if (stopped || !res.ok || !data.ok) return;
        if (data.status === 'completed' && data.sale) {
          setPollId(null);
          onCardSaleCompleted(data.sale);
        } else if (data.status === 'expired' || data.status === 'cancelled' || data.status === 'failed') {
          setPollId(null);
          setCardNotice(`The payment link is no longer active (${data.status}). The sale was not completed.`);
          setLinkState(null);
          setCardMode(null);
        }
      } catch { /* next tick retries */ }
    };
    const iv = setInterval(tick, 4000);
    tick();
    return () => { stopped = true; clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollId]);

  const cardSnapshot = () => ({
    kind: 'pos_sale',
    customerId: saleContext?.customerId || null,
    amount: remaining,
    sale: {
      registerSessionId: saleContext?.registerSessionId,
      customerId: saleContext?.customerId || null,
      petId: saleContext?.petId || null,
      appointmentId: saleContext?.appointmentId || null,
      lines: saleContext?.lines || [],
      discountTotal: saleContext?.discountTotal || 0,
      couponCode: saleContext?.couponCode || null,
      taxTotal: saleContext?.taxTotal || 0,
      depositAmount: saleContext?.depositAmount || 0,
      notes: saleContext?.notes || '',
    },
    priorPayments: payments,
    tipAmount: payments.reduce((s, p) => s + (Number(p.tipAmount) || 0), 0) + (Number(tip) || 0),
  });

  const postCard = async (payload: any) => {
    const res = await fetch('/api/admin/card-payments', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  const backToTenders = () => {
    setCardMode(null); setKeyed(null); setCardError(null); setCardNotice(null);
  };

  const startKeyed = async () => {
    if (cardBusy || remaining <= 0) return;
    setCardBusy(true); setCardError(null); setCardNotice(null);
    try {
      const { res, data } = await postCard({ action: 'keyed_intent', ...cardSnapshot(), saveCard });
      if (!res.ok || !data.ok) { setCardError(data.error || 'Could not start the card payment.'); return; }
      setKeyed({ pendingId: data.pendingId, clientSecret: data.clientSecret, amount: remaining });
      setCardMode('keyed');
    } catch { setCardError('Could not start the card payment — network error.'); }
    finally { setCardBusy(false); }
  };

  const onKeyedConfirmed = async (paymentIntentId: string) => {
    if (!keyed) return;
    setCardBusy(true); setCardError(null);
    try {
      const { res, data } = await postCard({ action: 'confirm', pendingId: keyed.pendingId, paymentIntentId });
      if (res.ok && data.ok && data.status === 'completed' && data.sale) {
        onCardSaleCompleted(data.sale);
        return;
      }
      if (res.ok && data.ok && data.status === 'processing') {
        setCardNotice('The bank is still processing this charge — the sale completes here automatically when it clears. Don\'t re-charge the card.');
        setPollId(keyed.pendingId);
        return;
      }
      setCardError(data.error || 'The charge did not complete. Nothing was recorded.');
    } catch { setCardError('Could not verify the charge — network error. Check Payments before re-charging.'); }
    finally { setCardBusy(false); }
  };

  const startLink = async () => {
    if (cardBusy || remaining <= 0) return;
    setCardBusy(true); setCardError(null); setCardNotice(null);
    try {
      const { res, data } = await postCard({ action: 'link', ...cardSnapshot(), saveCard });
      if (!res.ok || !data.ok) { setCardError(data.error || 'Could not create the payment link.'); return; }
      setLinkState({ pendingId: data.pendingId, url: data.url, emailed: false });
      setCardMode('link');
      setPollId(data.pendingId);
    } catch { setCardError('Could not create the payment link — network error.'); }
    finally { setCardBusy(false); }
  };

  const sendLinkEmail = async () => {
    if (!linkState || cardBusy) return;
    setCardBusy(true);
    try {
      const { res, data } = await postCard({ action: 'link_send', pendingId: linkState.pendingId });
      if (res.ok && data.ok && data.emailed) setLinkState({ ...linkState, emailed: true });
      else setLinkState({ ...linkState, emailError: data.error || 'Email could not be sent — show or copy the link instead.' });
    } catch { setLinkState({ ...linkState, emailError: 'Email could not be sent — network error.' }); }
    finally { setCardBusy(false); }
  };

  const cancelLink = async () => {
    if (!linkState) return;
    setCardBusy(true);
    try { await postCard({ action: 'cancel', pendingId: linkState.pendingId }); } catch { /* local state still resets */ }
    setPollId(null); setLinkState(null); setCardMode(null);
    setCardNotice('Payment link cancelled — this sale will not complete from that link. If the customer already paid, the money still appears in Payments for reconcile/refund.');
    setCardBusy(false);
  };

  const chargeOnFile = async () => {
    if (cardBusy || remaining <= 0) return;
    setCardBusy(true); setCardError(null); setCardNotice(null);
    try {
      const { res, data } = await postCard({ action: 'on_file_charge', ...cardSnapshot(), paymentMethodId: savedCardId || undefined });
      if (!res.ok || !data.ok) { setCardError(data.error || 'The card on file could not be charged.'); return; }
      if (data.outcome === 'completed' && data.sale) { onCardSaleCompleted(data.sale); return; }
      if (data.outcome === 'completed') {
        // Completed without an inline sale summary — fetch it via status.
        const s = await postCard({ action: 'status', pendingId: data.pendingId });
        if (s.data?.sale) { onCardSaleCompleted(s.data.sale); return; }
        setCardError('The card was charged but the sale summary could not be loaded. Check Payments before re-charging.');
        return;
      }
      if (data.outcome === 'authentication_required') { setCardNotice(data.message); return; }
      setCardError(data.message || 'The card on file was declined.');
    } catch { setCardError('Could not charge the card on file — network error.'); }
    finally { setCardBusy(false); }
  };

  // Numeric keypad input for the amount field (audit 3.8).
  const keypadPress = (key: string) => {
    setAmount((prev) => {
      if (key === 'C') return '0.00';
      if (key === '⌫') return prev.length > 1 ? prev.slice(0, -1) : '0';
      if (key === '.' && prev.includes('.')) return prev;
      const next = prev === '0.00' || prev === '0' ? key : prev + key;
      return next.replace(/^0+(?=\d)/, '');
    });
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (paymentMethods.length > 0 && !selectedMethod) setSelectedMethod(paymentMethods[0].id);
  }, [paymentMethods, selectedMethod]);

  const remaining = Math.max(0, total - payments.reduce((s, p) => s + p.amount, 0));
  const selectedPM = paymentMethods.find(m => m.id === selectedMethod);
  const isCash = selectedPM?.methodType === 'cash';
  const isCheck = selectedPM?.methodType === 'check';
  const isGiftCard = selectedPM?.code === 'STORE_CREDIT';
  const changeDue = Math.max(0, Number(amount) - remaining);

  const checkGiftCard = async () => {
    const res = await fetch('/api/admin/pos', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'query_gift_card', cardNumber: giftCardNumber }),
    });
    const data = await res.json();
    if (res.ok) {
      if (data.card.status !== 'active' && data.card.status !== 'partially_redeemed') {
        setGiftCardBalance(null);
        alert(`Gift card is ${data.card.status} and cannot be redeemed`);
      } else setGiftCardBalance(data.card.balance);
    }
    else { setGiftCardBalance(null); alert(data.error || 'Gift card not found'); }
  };

  const addPayment = () => {
    const amt = Number(amount);
    if (!selectedMethod || amt <= 0) return;
    if (isGiftCard && giftCardBalance != null && amt > giftCardBalance) {
      alert(`Gift card balance is only $${giftCardBalance.toFixed(2)}`);
      return;
    }
    setPayments([...payments, {
      paymentMethodId: selectedMethod, amount: amt, tipAmount: Number(tip) || 0,
      giftCardNumber: isGiftCard ? giftCardNumber : undefined,
      checkReference: isCheck ? checkRef : undefined,
    }]);
    // Next tender defaults to what's left AFTER this one — `remaining`
    // here is still the pre-payment value, so the field used to reset to
    // the full outstanding amount and invite a double-tender.
    setAmount(Math.max(0, remaining - amt).toFixed(2)); setTip('0.00');
    if (isGiftCard) { setGiftCardNumber(''); setGiftCardBalance(null); }
    if (isCheck) setCheckRef('');
  };

  const grouped = paymentMethods.reduce((acc, m) => {
    // P0-5 (superseded, not removed): brand card methods (Visa/MC/Amex/…)
    // stay OUT of the plain tender grid — recording them as 'succeeded'
    // without capture would create phantom GL revenue. Cards are instead
    // CHARGED through the Stripe card panel below (keyed / link / on file),
    // which records them under the 'stripe_card' method only after Stripe
    // confirms. Manual recording stays available as its own tender
    // (manual_card, method_type 'other'). Cash, check, gift card unchanged.
    if (m.methodType === 'card') return acc;
    (acc[m.methodType] = acc[m.methodType] || []).push(m);
    return acc;
  }, {} as Record<string, PaymentMethod[]>);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/90 p-4">
      <div className="w-full max-w-lg bg-card rounded-2xl border border-border shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between p-5 border-b border-border">
          <h3 className="text-[16px] font-semibold">Payment</h3>
          <button onClick={onClose} className="p-1 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"><X className="size-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Totals */}
          <div className="bg-muted/40 rounded-lg p-3 space-y-0.5 text-[12px]">
            <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span>${subtotal.toFixed(2)}</span></div>
            {discountTotal > 0 && <div className="flex justify-between text-muted-foreground"><span>Discounts</span><span>−${discountTotal.toFixed(2)}</span></div>}
            <div className="flex justify-between text-muted-foreground"><span>Tax</span><span>${taxTotal.toFixed(2)}</span></div>
            {depositApplied ? <div className="flex justify-between text-success"><span>Deposit applied</span><span>−${depositApplied.toFixed(2)}</span></div> : null}
            <div className="flex justify-between text-[17px] font-bold pt-1 border-t border-border"><span>Total Due</span><span>${total.toFixed(2)}</span></div>
          </div>

          {/* Tendered so far */}
          {payments.length > 0 && (
            <div className="space-y-1">
              {payments.map((p, i) => {
                const m = paymentMethods.find(m => m.id === p.paymentMethodId);
                return <div key={i} className="flex justify-between text-[12px]"><span>{m?.name}</span><span>${p.amount.toFixed(2)}</span></div>;
              })}
              <div className="flex justify-between text-[13px] font-semibold pt-1 border-t border-border">
                <span className="text-muted-foreground">Remaining</span>
                <span className={remaining > 0 ? 'text-destructive' : 'text-success'}>${remaining.toFixed(2)}</span>
              </div>
            </div>
          )}

          {/* Payment method selector */}
          <div className="space-y-2">
            {/* Honest Stripe status — drives the card panel below */}
            {cardOptions === null ? (
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-muted-foreground inline-block" />
                Checking card options…
              </p>
            ) : cardOptions.configured ? (
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-success inline-block" />
                Card charging: enabled — type the card, send a link, or charge a card on file.
              </p>
            ) : (
              <p className="text-[11px] text-warning bg-warning/10 border border-warning/20 rounded px-2 py-1">
                {cardOptions.reason}
              </p>
            )}
            {Object.entries(grouped).map(([type, methods]) => (
              <div key={type}>
                <p className="text-[10px] text-muted-foreground/70 capitalize mb-1">{type}</p>
                <div className="grid grid-cols-3 gap-2">
                  {methods.map((m) => (
                    <button key={m.id} onClick={() => setSelectedMethod(m.id)}
                      className={cn('py-2 px-2 rounded-lg text-[12px] font-medium border transition-colors cursor-pointer',
                        selectedMethod === m.id ? 'bg-ink text-white border-ink' : 'border-border hover:bg-muted')}>
                      {m.name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Card — charged through Stripe (keyed / link / on file) */}
          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-[10px] text-muted-foreground/70 mb-1">Card — charged with Stripe</p>

            {cardMode === null && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <button onClick={startKeyed} disabled={!cardOptions?.configured || remaining <= 0 || cardBusy}
                    className="py-2 px-2 rounded-lg text-[12px] font-medium border border-border hover:bg-muted cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5">
                    <CreditCard className="size-3.5" /> Type card
                  </button>
                  <button onClick={startLink} disabled={!cardOptions?.configured || remaining <= 0 || cardBusy}
                    className="py-2 px-2 rounded-lg text-[12px] font-medium border border-border hover:bg-muted cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5">
                    <Link2 className="size-3.5" /> Payment link
                  </button>
                  <button onClick={() => { setCardMode('onfile'); setCardError(null); setCardNotice(null); }}
                    disabled={!cardOptions?.configured || remaining <= 0 || cardBusy || !(cardOptions?.savedCards?.length > 0)}
                    className="py-2 px-2 rounded-lg text-[12px] font-medium border border-border hover:bg-muted cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
                    Card on file{cardOptions?.savedCards?.length ? ` •••• ${cardOptions.savedCards[0].last4}` : ''}
                  </button>
                </div>
                {cardOptions?.configured && !saleContext?.customerId && (
                  <p className="text-[10px] text-muted-foreground">Walk-in sale: typed cards and payment links work. Attach a customer to charge or save a card on file.</p>
                )}
                {cardOptions?.configured && saleContext?.customerId && cardOptions.savedCards?.length === 0 && (
                  <p className="text-[10px] text-muted-foreground">No card on file for {saleContext.customerName || 'this customer'} yet — a typed card or a payment link can save one for next time.</p>
                )}
                {cardOptions?.configured && saleContext?.customerId && cardOptions.canSaveCard && (
                  <label className="flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer">
                    <input type="checkbox" checked={saveCard} onChange={(e) => setSaveCard(e.target.checked)} className="rounded border-border" />
                    Save the card for next time (typed card / link)
                  </label>
                )}
                <p className="text-[10px] text-muted-foreground">Taking a card another way? Use the “Card” tender above to record it manually — that records only, it doesn&apos;t charge.</p>
              </>
            )}

            {cardMode === 'keyed' && keyed && (
              <div className="space-y-2 border border-border rounded-lg p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-semibold">Type the customer&apos;s card — ${keyed.amount.toFixed(2)}</p>
                  <button onClick={backToTenders} className="text-[11px] underline text-muted-foreground cursor-pointer">Back</button>
                </div>
                <StripeCardForm clientSecret={keyed.clientSecret} amount={keyed.amount} onConfirmed={onKeyedConfirmed} />
              </div>
            )}

            {cardMode === 'link' && linkState && (
              <div className="space-y-2 border border-border rounded-lg p-3">
                <p className="text-[12px] font-semibold flex items-center gap-2">
                  <Loader2 className="size-3.5 animate-spin" /> Waiting for the customer to pay…
                </p>
                <div className="flex gap-2">
                  <input readOnly value={linkState.url} onFocus={(e) => e.target.select()}
                    className="flex-1 border border-border rounded-lg px-2 py-1.5 text-[11px] bg-muted/40 focus:outline-none" />
                  <button onClick={() => { try { navigator.clipboard.writeText(linkState.url); } catch { /* select-to-copy fallback above */ } }}
                    className="px-2.5 py-1.5 border border-border rounded-lg text-[11px] font-medium hover:bg-muted cursor-pointer flex items-center gap-1">
                    <Copy className="size-3" /> Copy
                  </button>
                </div>
                {cardOptions?.customerEmail ? (
                  <button onClick={sendLinkEmail} disabled={linkState.emailed || cardBusy}
                    className="w-full py-2 border border-border rounded-lg text-[12px] font-medium hover:bg-muted cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5">
                    <Mail className="size-3.5" /> {linkState.emailed ? `Sent to ${cardOptions.customerEmail}` : `Email the link to ${cardOptions.customerEmail}`}
                  </button>
                ) : (
                  <p className="text-[10px] text-muted-foreground">No email on file for this customer — show them the link or copy it to text it to them.</p>
                )}
                {linkState.emailError && <p className="text-[11px] text-destructive">{linkState.emailError}</p>}
                <p className="text-[10px] text-muted-foreground">This sale completes itself the moment they pay — don&apos;t ring these items again. Closing the drawer doesn&apos;t cancel the link.</p>
                <div className="flex gap-2">
                  <button onClick={backToTenders} className="flex-1 py-1.5 border border-border rounded-lg text-[11px] font-medium hover:bg-muted cursor-pointer">Back to tenders (link stays live)</button>
                  <button onClick={cancelLink} disabled={cardBusy} className="flex-1 py-1.5 border border-destructive/50 text-destructive rounded-lg text-[11px] font-semibold hover:bg-destructive/10 cursor-pointer disabled:opacity-50">Cancel link</button>
                </div>
              </div>
            )}

            {cardMode === 'onfile' && (
              <div className="space-y-2 border border-border rounded-lg p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-semibold">Charge card on file</p>
                  <button onClick={backToTenders} className="text-[11px] underline text-muted-foreground cursor-pointer">Back</button>
                </div>
                {cardOptions?.savedCards?.length > 1 && (
                  <select value={savedCardId} onChange={(e) => setSavedCardId(e.target.value)}
                    className="w-full border border-border rounded-lg px-2 py-2 text-[12px] bg-background focus:outline-none">
                    {cardOptions.savedCards.map((c: any) => (
                      <option key={c.id} value={c.id}>{c.brand} •••• {c.last4} — exp {c.expMonth}/{c.expYear}</option>
                    ))}
                  </select>
                )}
                <button onClick={chargeOnFile} disabled={cardBusy || remaining <= 0}
                  className="w-full py-2.5 bg-ink text-white rounded-lg text-[13px] font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer">
                  {cardBusy ? 'Charging…' : (() => {
                    const c = cardOptions?.savedCards?.find((x: any) => x.id === savedCardId) || cardOptions?.savedCards?.[0];
                    return c ? `Charge ${c.brand} •••• ${c.last4} — $${remaining.toFixed(2)}` : 'Charge card on file';
                  })()}
                </button>
              </div>
            )}

            {cardNotice && (
              <p className="text-[11px] text-warning bg-warning/10 border border-warning/20 rounded px-2 py-1.5">{cardNotice}</p>
            )}
            {cardError && (
              <p className="text-[11px] font-medium text-destructive bg-destructive/10 border border-destructive/20 rounded px-2 py-1.5">{cardError}</p>
            )}
          </div>

          {/* Gift card input */}
          {isGiftCard && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Gift className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                  <input type="text" value={giftCardNumber} onChange={(e) => setGiftCardNumber(e.target.value)}
                    placeholder="Gift card number…"
                    className="w-full border border-border rounded-lg pl-8 pr-2 py-2 text-[12px] focus:outline-none focus:border-ink" />
                </div>
                <button onClick={checkGiftCard} className="px-3 py-2 border border-border rounded-lg text-[12px] font-medium hover:bg-muted cursor-pointer">Check</button>
              </div>
              {giftCardBalance != null && <p className="text-[11px] text-success">Balance: ${giftCardBalance.toFixed(2)}</p>}
            </div>
          )}

          {/* Check reference */}
          {isCheck && (
            <input type="text" value={checkRef} onChange={(e) => setCheckRef(e.target.value)}
              placeholder="Check # / reference…"
              className="w-full border border-border rounded-lg px-3 py-2 text-[12px] focus:outline-none focus:border-ink" />
          )}

          {/* Amount + tip */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Amount</label>
              <div className="relative">
                <DollarSign className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                <input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)}
                  className="w-full border border-border rounded-lg pl-8 pr-2 py-2 text-[14px] focus:outline-none focus:border-ink" />
              </div>
              {/* Audit 3.8: numeric keypad */}
              <button onClick={() => setShowKeypad(!showKeypad)}
                className="mt-1.5 text-[11px] text-muted-foreground underline hover:text-foreground cursor-pointer">
                {showKeypad ? 'Hide keypad' : 'Show keypad'}
              </button>
              {showKeypad && (
                <div className="grid grid-cols-3 gap-1.5 mt-2">
                  {['1','2','3','4','5','6','7','8','9','.','0','⌫'].map((k) => (
                    <button key={k} onClick={() => keypadPress(k)}
                      className="py-2.5 rounded-lg border border-border text-[15px] font-semibold hover:bg-muted active:bg-muted cursor-pointer">
                      {k}
                    </button>
                  ))}
                  <button onClick={() => keypadPress('C')}
                    className="col-span-3 py-1.5 rounded-lg border border-destructive/40 text-destructive text-[12px] font-semibold hover:bg-destructive/10 cursor-pointer">
                    Clear
                  </button>
                </div>
              )}
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Tip</label>
              <div className="relative">
                <DollarSign className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                <input type="number" step="0.01" value={tip} onChange={(e) => setTip(e.target.value)}
                  className="w-full border border-border rounded-lg pl-8 pr-2 py-2 text-[14px] focus:outline-none focus:border-ink" />
              </div>
            </div>
          </div>

          {/* Change due (cash/check) */}
          {(isCash || isCheck) && changeDue > 0 && (
            <div className="bg-success/10 border border-success/20 rounded-lg p-3 text-center">
              <p className="text-[11px] text-muted-foreground uppercase">Change Due</p>
              <p className="text-[20px] font-bold text-success">${changeDue.toFixed(2)}</p>
              <p className="text-[9px] text-muted-foreground mt-1">Cash drawer will open automatically</p>
            </div>
          )}

          {/* Quick cash buttons */}
          {(isCash || isCheck) && (
            <div className="grid grid-cols-5 gap-1.5">
              {[20, 50, 100, 'Exact', 'Next'].map((q) => (
                <button key={q} onClick={() => {
                  if (q === 'Exact') setAmount(remaining.toFixed(2));
                  else if (q === 'Next') { const n = Math.ceil(remaining / 20) * 20; setAmount(n.toFixed(2)); }
                  else setAmount(String(q));
                }} className="py-1.5 rounded-lg border border-border text-[11px] font-medium hover:bg-muted cursor-pointer">
                  {q === 'Exact' || q === 'Next' ? q : `$${q}`}
                </button>
              ))}
            </div>
          )}

          {error && <p className="text-[12px] text-destructive text-center">{error}</p>}
        </div>

        {/* Actions — hidden while a Stripe card flow owns the drawer */}
        {!cardMode && (
        <div className="border-t border-border p-4 flex gap-2">
          {remaining > 0.01 && (
            <button onClick={addPayment} className="flex-1 py-2.5 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer">Add Payment</button>
          )}
          <button
            onClick={() => onComplete(payments.length > 0 ? payments : [{ paymentMethodId: selectedMethod, amount: Number(amount) || total, tipAmount: Number(tip) || 0, giftCardNumber: isGiftCard ? giftCardNumber : undefined, checkReference: isCheck ? checkRef : undefined }])}
            disabled={busy || !selectedMethod}
            className="flex-1 py-2.5 bg-ink text-white rounded-lg text-[13px] font-semibold hover:opacity-90 disabled:opacity-60 cursor-pointer">
            {busy ? 'Processing…' : remaining > 0.01 ? 'Complete (Split)' : 'Complete Sale'}
          </button>
        </div>
        )}
      </div>
    </div>
  );
}

// ---- Quick Add Item — create a new catalog item from the register ----
function QuickAddItem({ onClose, onCreated }: {
  onClose: () => void;
  onCreated: (item: { id: string; name: string; price: number }) => void;
}) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [ecoEnabled, setEcoEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    if (!name.trim() || !price) { setError('Name and price required'); return; }
    setBusy(true); setError(null);
    try {
      const res = await fetch('/api/admin/products', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          base_price: Number(price),
          pos_enabled: true,
          ecommerce_enabled: ecoEnabled,
          short_description: 'Quick-add from POS register',
          inventory_count: 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Failed'); setBusy(false); return; }
      onCreated({ id: data.product.id, name: data.product.name, price: data.product.priceCents / 100 });
    } catch { setError('Failed'); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/90 p-4">
      <div className="w-full max-w-md bg-card rounded-2xl border border-border shadow-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-semibold flex items-center gap-2">
            <Plus className="size-4" /> Quick Add Item
          </h3>
          <button onClick={onClose} className="p-1 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer">
            <X className="size-5" />
          </button>
        </div>
        <p className="text-[12px] text-muted-foreground">
          Create a new item to sell right now. It'll be added to the cart + the catalog.
        </p>
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-foreground mb-1">Item Name</label>
            <input
              type="text" value={name} onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Oatmeal Shampoo (new arrival)"
              className="w-full border border-border rounded-lg px-3 py-2 text-[13px] focus:outline-none focus:border-ink"
              autoFocus
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-foreground mb-1">Price ($)</label>
            <div className="relative">
              <DollarSign className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="w-full border border-border rounded-lg pl-8 pr-3 py-2 text-[13px] focus:outline-none focus:border-ink"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-muted-foreground cursor-pointer">
            <input
              type="checkbox" checked={ecoEnabled} onChange={(e) => setEcoEnabled(e.target.checked)}
              className="rounded border-border"
            />
            Also sell on the website (storefront)
          </label>
        </div>
        {error && <p className="text-[12px] text-destructive text-center">{error}</p>}
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 py-2.5 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer">
            Cancel
          </button>
          <button onClick={create} disabled={busy}
            className="flex-1 py-2.5 bg-ink text-white rounded-lg text-[13px] font-semibold hover:opacity-90 disabled:opacity-60 cursor-pointer">
            {busy ? 'Creating…' : 'Add to Cart'}
          </button>
        </div>
      </div>
    </div>
  );
}
