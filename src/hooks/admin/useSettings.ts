// ============================================================================
// Admin Settings hooks — TanStack Query wrappers for /api/admin/settings/*.
// NOTE: Hooks target the agreed /api/admin/settings/* contract. A failed
// read rejects through react-query's error state — never null/empty.
// Types: @/lib/admin/settings
// ============================================================================

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  TenantSettings,
  TenantSettingsResponse,
  UpdateTenantSettingsInput,
  AdminUser,
  AdminUserListResponse,
  Role,
  RoleListResponse,
} from "@/lib/admin/settings";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${r.status})`);
  }
  return r.json() as Promise<T>;
}

// ---- Tenant settings ----

export function useTenantSettings() {
  return useQuery({
    queryKey: ["admin", "settings", "tenant"],
    queryFn: async (): Promise<TenantSettings | null> => {
      const res =
        await api<TenantSettingsResponse>("/api/admin/settings/tenant");
      return res.settings;
    },
    staleTime: 60_000,
  });
}

export function useUpdateTenantSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateTenantSettingsInput) =>
      api<TenantSettingsResponse>("/api/admin/settings/tenant", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: (res) => {
      qc.setQueryData(["admin", "settings", "tenant"], res.settings);
    },
  });
}

// ---- Admin users ----

export function useAdminUsers(limit = 200) {
  return useQuery({
    queryKey: ["admin", "settings", "users", limit],
    queryFn: async (): Promise<AdminUserListResponse> => {
      return api<AdminUserListResponse>(
        `/api/admin/settings/users?limit=${limit}`,
      );
    },
    staleTime: 60_000,
  });
}

// ---- Roles & permissions ----

export function useRoles() {
  return useQuery({
    queryKey: ["admin", "settings", "roles"],
    queryFn: async (): Promise<RoleListResponse> => {
      return api<RoleListResponse>("/api/admin/settings/roles");
    },
    staleTime: 300_000,
  });
}

export type { TenantSettings, AdminUser, Role };
