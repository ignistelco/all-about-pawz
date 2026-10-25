// ============================================================================
// Admin Settings types — tenant settings, admin users, roles & permissions.
// Source tables: platform_* (incl. platform_quick_action_registry — M3: a
// read-only view over its archive, not a live table), tenant_*,
//   crm_staff, permissions.
// Agent B builds /api/admin/settings/* routes. These types define the contract.
// ============================================================================

export interface TenantSettings {
  tenantId: string;
  businessName: string | null;
  tagline: string | null;
  logoUrl: string | null;
  primaryColor: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
  address: string | null;
  timezone: string;
  currency: string;
  taxRate: number | null;
  bookingEnabled: boolean;
  shopEnabled: boolean;
  groomingEnabled: boolean;
  updatedAt: string | null;
}

export interface UpdateTenantSettingsInput {
  businessName?: string | null;
  tagline?: string | null;
  logoUrl?: string | null;
  primaryColor?: string | null;
  supportEmail?: string | null;
  supportPhone?: string | null;
  address?: string | null;
  timezone?: string;
  currency?: string;
  taxRate?: number | null;
  bookingEnabled?: boolean;
  shopEnabled?: boolean;
  groomingEnabled?: boolean;
}

export type AdminRole =
  | "owner"
  | "admin"
  | "manager"
  | "groomer"
  | "staff"
  | "viewer";

export interface AdminUser {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  displayName: string;
  role: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string | null;
}

export interface Role {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  userCount: number;
}

export interface Permission {
  id: string;
  module: string;
  action: string;
  description: string | null;
}

export interface QuickActionRegistryEntry {
  id: string;
  module: string;
  actionKey: string;
  label: string;
  icon: string | null;
  route: string | null;
  isEnabled: boolean;
  sortOrder: number;
}

export interface TenantSettingsResponse {
  settings: TenantSettings;
}

export interface AdminUserListResponse {
  users: AdminUser[];
  total: number;
}

export interface RoleListResponse {
  roles: Role[];
}
