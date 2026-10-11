// Server-side Supabase client.
// Uses SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (no RLS — service role
// bypasses RLS for trusted server use).

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const supabaseServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();

if (!supabaseUrl || !supabaseServiceKey) {
  if (process.env.NODE_ENV !== "production") {
    console.error(
      "[supabase] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY env vars — queries will return empty results.",
    );
  }
}

let _client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (_client) return _client;
  const url = supabaseUrl || "https://placeholder.supabase.co";
  const key = supabaseServiceKey || "placeholder-key";
  _client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _client;
}

export const supabase = getSupabase();
