// ============================================================================
// Admin Accounting types — mirrors the /api/admin/{invoices,payments,deposits,
// payroll} response shapes (camelCase).
// Source tables: acct_ar_invoices, acct_ar_invoice_lines, commerce_payments, acct_journal_entries,
//   acct_chart_of_accounts, acct_payroll_runs, deposits.
// ============================================================================

export type InvoiceStatus =
  | "DRAFT"
  | "OPEN"
  | "SENT"
  | "PARTIAL"
  | "PAID"
  | "OVERDUE"
  | "VOID"
  | "CANCELLED";

export interface InvoiceItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface Invoice {
  id: string;
  number: string;
  status: string;
  currency: string;
  subtotal: number;
  total: number;
  depositPaid: number;
  balanceDue: number;
  amountPaid: number;
  customerId: string | null;
  bookingId: string | null;
  customerEmail: string | null;
  customerName: string;
  petName: string | null;
  bookingService: string | null;
  bookingDate: string | null;
  bookingTime: string | null;
  sentAt: string | null;
  paidAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  dueDate: string | null;
  notes: string | null;
  items: InvoiceItem[];
}

export interface CreateInvoiceFromBookingInput {
  fromBookingId: string;
  extraItems?: Array<{ description: string; quantity: number; unitPrice: number }>;
  depositOverride?: number;
  dueDate?: string | null;
  notes?: string | null;
}

export interface CreateInvoiceStandaloneInput {
  customerEmail: string;
  items: Array<{ description: string; quantity: number; unitPrice: number }>;
  depositPaid?: number;
  dueDate?: string | null;
  notes?: string | null;
}

export interface InvoiceListResponse {
  invoices: Invoice[];
}

// ---- Payments (from /api/admin/payments) ----

export type PaymentStatus = "PAID" | "PENDING" | "FAILED" | "REFUNDED" | "PARTIAL";

export interface Payment {
  id: string;
  customer: string;
  amount: number;
  tips: number;
  tender: string | null;
  status: string;
  date: string | null;
  time: string | null;
  reference: string | null;
  staff: string;
}

export interface PaymentListResponse {
  payments: Payment[];
  total: number;
}

export interface FailedPayment {
  id: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  amount: number;
  paymentMethod: string | null;
  failureReason: string | null;
  stripePaymentIntentId: string | null;
  retryUrl: string | null;
  createdAt: string | null;
}

export interface FailedPaymentListResponse {
  failed_payments: FailedPayment[];
  total: number;
}

// ---- Journal entries / chart of accounts (Agent B builds /api/admin/finance/*) ----

export interface JournalEntryLine {
  accountId: string;
  accountName: string;
  debit: number;
  credit: number;
  memo: string | null;
}

export interface JournalEntry {
  id: string;
  entryNumber: string;
  entryDate: string | null;
  description: string | null;
  status: string;
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
  lines: JournalEntryLine[];
  createdAt: string | null;
}

export interface Account {
  id: string;
  code: string;
  name: string;
  accountType: string;
  normalBalance: string;
  balance: number;
  isActive: boolean;
}

export interface JournalEntryListResponse {
  entries: JournalEntry[];
  total: number;
}

export interface AccountListResponse {
  accounts: Account[];
}
