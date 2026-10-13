'use client';

import React, { useState } from 'react';
import { 
  Terminal, 
  Cpu, 
  HardDrive, 
  Network, 
  Database, 
  ShieldAlert, 
  RefreshCw, 
  Download, 
  Play, 
  StopCircle,
  Clock,
  Lock
} from 'lucide-react';

interface ScreenProps {
  onNavigateScreen?: (screenId: string) => void;
  selectedLocation?: string;
  onSelectLocation?: (loc: string) => void;
  systemSettings?: any;
  saveSettingsToDb?: (updates: any) => Promise<void>;
}

export const SystemHealthTelemetryScreen: React.FC<ScreenProps> = ({
  onNavigateScreen,
  selectedLocation,
  onSelectLocation,
  systemSettings,
  saveSettingsToDb,
}) => {
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  // The only live telemetry this panel has is the platform audit log
  // (GET /api/admin/audit-logs) — real system events, polled every 5s.
  // There is no infrastructure monitoring feed (CPU / memory / pool /
  // replication) connected to this app, so those panels state that
  // honestly instead of rendering invented readings.
  const [dbLogs, setDbLogs] = useState<{ id: number; timestamp: string; action: string; details: string }[]>([]);

  const fetchAuditLogs = React.useCallback(async () => {
    try {
      const res = await fetch("/api/admin/audit-logs");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setDbLogs(data);
      }
    } catch (err) {
      console.error("Error fetching audit logs:", err);
    }
  }, []);

  React.useEffect(() => {
    fetchAuditLogs();
    const interval = setInterval(fetchAuditLogs, 5000); // 5s real-time poll
    return () => clearInterval(interval);
  }, [fetchAuditLogs]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const handleRefreshAuditLog = async () => {
    await fetchAuditLogs();
    showToast('AUDIT LOG REFRESHED');
  };

  const handleDownloadDiagnostic = () => {
    const lines = [
      'ALL ABOUT PAWZ — SYSTEM DIAGNOSTIC DUMP',
      `Generated: ${new Date().toISOString()}`,
      'Source: platform audit log (GET /api/admin/audit-logs)',
      '',
      ...dbLogs.map((l) => `[${l.timestamp}] [${l.action}] ${l.details}`),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aapawz-diagnostic-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`DIAGNOSTIC DUMP DOWNLOADED — ${dbLogs.length} AUDIT EVENTS`);
  };

  return (
    <div className="w-full bg-card text-foreground font-sans antialiased text-[13px]">
      {/* Toast */}
      {toastMsg && (
        <div className="fixed bottom-4 right-4 bg-primary text-primary-foreground px-4 py-3 border border-white z-50 flex items-center gap-3 tabular-nums text-[13px] shadow-2xl">
          <span className="w-2 h-2 bg-card animate-pulse"></span>
          <span className="uppercase font-semibold tracking-wider">{toastMsg}</span>
          <button onClick={() => setToastMsg(null)} className="ml-2 text-white hover:opacity-70 cursor-pointer">✕</button>
        </div>
      )}

      {/* SECURITY CLEARANCE BAR */}
      <div className="w-full bg-primary text-primary-foreground px-4 py-2 flex flex-wrap items-center justify-between border-b border-border text-[10px] tabular-nums tracking-wider uppercase">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2 h-2 bg-destructive animate-pulse"></span>
          <span className="text-destructive font-semibold tracking-tight">RESTRICTED SECURITY PROFILE</span>
          <span className="text-muted-foreground">{"//"}</span>
          <span className="text-white">AUTH_SCOPE: SUPER_ADMIN_LEVEL_0</span>
          <span className="text-muted-foreground">{"//"}</span>
          <span className="text-muted-foreground/50">NODE: PRODUCTION</span>
        </div>
        <div className="flex items-center gap-4 text-[10px] tabular-nums text-muted-foreground/70">
          <span>SUPABASE PROJECT: qdgfkxbkqcnuhckhvhzd</span>
          <span>STATION STATUS: SECURE</span>
        </div>
      </div>

      {/* BREADCRUMB & EXECUTIVE TOOLBAR */}
      <div className="w-full bg-card border-b border-border p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 tabular-nums text-[10px] text-muted-foreground">
            <span>ADMIN SETTINGS</span>
            <span className="text-foreground font-semibold">&gt;&gt;</span>
            <span className="text-foreground font-semibold">SYSTEM TELEMETRY &amp; ENVIRONMENT</span>
            <span className="text-foreground font-semibold">&gt;&gt;</span>
            <span className="bg-primary text-primary-foreground px-1 text-[9px] font-semibold">L0 ROOT</span>
          </div>
          <div className="flex items-baseline gap-2">
            <h1 className="font-semibold text-lg md:text-xl tracking-tight uppercase text-foreground">SYSTEM HEALTH, REPLICATION &amp; TELEMETRY</h1>
            <span className="tabular-nums text-[11px] text-muted-foreground">{"// LIVE SOURCE: PLATFORM AUDIT LOG"}</span>
          </div>
        </div>
        
        {/* ACTION BUTTONS */}
        <div className="flex flex-wrap items-center gap-2">
          <button 
            onClick={handleRefreshAuditLog}
            className="h-8 px-3 bg-primary text-primary-foreground border border-border tabular-nums text-[10px] uppercase hover:bg-muted transition-none flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            REFRESH AUDIT LOG
          </button>
          <button 
            onClick={handleDownloadDiagnostic}
            className="h-8 px-3 bg-card border border-border text-foreground tabular-nums text-[10px] uppercase hover:bg-muted/40 transition-none flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            DOWNLOAD DIAGNOSTIC BINDER
          </button>
        </div>
      </div>

      {/* RESTRICTED SETTINGS SUB-NAV TAB MATRIX */}
      <div className="w-full bg-muted/40 border-b border-border overflow-x-auto">
        <div className="flex items-stretch min-w-max text-[11px] tabular-nums">
          <button onClick={() => onNavigateScreen?.('org-multiloc')} className="px-4 py-2 border-r border-border/20 hover:bg-card text-muted-foreground cursor-pointer">
            01 LOCATIONS &amp; SALONS
          </button>
          <button onClick={() => onNavigateScreen?.('users-staff')} className="px-4 py-2 border-r border-border/20 hover:bg-card text-muted-foreground cursor-pointer">
            02 USERS, STAFF &amp; ROLES
          </button>
          <button onClick={() => onNavigateScreen?.('booking-rules')} className="px-4 py-2 border-r border-border/20 hover:bg-card text-muted-foreground cursor-pointer">
            03 BOOKING RULES &amp; POLICIES
          </button>
          <button onClick={() => onNavigateScreen?.('revenue-stripe')} className="px-4 py-2 border-r border-border/20 hover:bg-card text-muted-foreground cursor-pointer">
            04 REVENUE &amp; STRIPE GATEWAY
          </button>
          <div className="px-4 py-2 bg-primary text-primary-foreground border-r border-border flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 bg-card inline-block"></span>
            <span>05 SYSTEM HEALTH &amp; TELEMETRY</span>
            <span className="text-[9px] px-1 bg-card text-foreground uppercase font-semibold ml-1">[ACTIVE]</span>
          </div>
          <button onClick={() => onNavigateScreen?.('services-pricing')} className="px-4 py-2 border-r border-border/20 hover:bg-card text-muted-foreground cursor-pointer">
            06 SERVICES &amp; PRICING MATRIX
          </button>
          <button onClick={() => onNavigateScreen?.('analytics-reporting')} className="px-4 py-2 border-r border-border/20 hover:bg-card text-muted-foreground cursor-pointer">
            07 ANALYTICS &amp; REPORTING
          </button>
          <button onClick={() => onNavigateScreen?.('cms-wizard')} className="px-4 py-2 text-muted-foreground hover:bg-card cursor-pointer">
            08 CMS &amp; BOOKING WIZARD
          </button>
        </div>
      </div>

      {/* CORE INFRASTRUCTURE TELEMETRY METRIC STRIP — no monitoring feed is
          connected to this app, so every reading states that plainly rather
          than showing an invented number. */}
      <div className="w-full grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 border-b border-border bg-card tabular-nums text-[13px]">
        {/* CPU */}
        <div className="p-3 border-r border-b lg: border-border flex flex-col justify-between">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground uppercase font-semibold">
            <span>CPU UTILIZATION</span>
            <Cpu className="w-3.5 h-3.5 text-muted-foreground/70" />
          </div>
          <div className="my-2">
            <div className="text-lg md:text-xl font-semibold tracking-tight text-muted-foreground">No data yet</div>
          </div>
          <div className="flex items-center gap-1 tabular-nums text-[10px] text-muted-foreground">
            <span>NOT INSTRUMENTED</span>
          </div>
        </div>

        {/* MEMORY */}
        <div className="p-3 border-r border-b lg: border-border flex flex-col justify-between">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground uppercase font-semibold">
            <span>MEMORY RESIDENT</span>
            <HardDrive className="w-3.5 h-3.5 text-muted-foreground/70" />
          </div>
          <div className="my-2">
            <div className="text-lg md:text-xl font-semibold tracking-tight text-muted-foreground">No data yet</div>
          </div>
          <div className="flex items-center gap-1 tabular-nums text-[10px] text-muted-foreground">
            <span>NOT INSTRUMENTED</span>
          </div>
        </div>

        {/* POOL CONNECTIONS */}
        <div className="p-3 border-r border-b lg: border-border flex flex-col justify-between">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground uppercase font-semibold">
            <span>DB CONNECTION POOL</span>
            <Database className="w-3.5 h-3.5 text-muted-foreground/70" />
          </div>
          <div className="my-2">
            <div className="text-lg md:text-xl font-semibold tracking-tight text-muted-foreground">No data yet</div>
          </div>
          <div className="flex items-center gap-1 tabular-nums text-[10px] text-muted-foreground">
            <span>NOT INSTRUMENTED</span>
          </div>
        </div>

        {/* EDGE LATENCY */}
        <div className="p-3 border-r border-b lg: border-border flex flex-col justify-between">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground uppercase font-semibold">
            <span>EDGE RESOLUTION TIME</span>
            <Network className="w-3.5 h-3.5 text-muted-foreground/70" />
          </div>
          <div className="my-2">
            <div className="text-lg md:text-xl font-semibold tracking-tight text-muted-foreground">No data yet</div>
          </div>
          <div className="flex items-center gap-1 tabular-nums text-[10px] text-muted-foreground">
            <span>NOT INSTRUMENTED</span>
          </div>
        </div>

        {/* SYNC DELAY */}
        <div className="p-3 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground uppercase font-semibold">
            <span>REPLICATION STATE</span>
            <span className="text-foreground font-semibold">SYNC</span>
          </div>
          <div className="my-2">
            <div className="text-lg md:text-xl font-semibold tracking-tight text-muted-foreground">No data yet</div>
          </div>
          <div className="flex items-center gap-1 tabular-nums text-[10px] text-muted-foreground">
            <span>NOT INSTRUMENTED</span>
          </div>
        </div>
      </div>

      {/* SYSTEM CONTROLS & REPLICATION MONITORING GRID */}
      <div className="w-full flex flex-col">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 border-b border-border">
          
          {/* SEC:A REPLICATION ENGINE STATUS (7 COLS) */}
          <div className="lg:col-span-7 bg-card border-b lg: lg:border-r border-border flex flex-col">
            <div className="px-4 py-2 border-b border-border bg-muted/40 flex items-center justify-between">
              <span className="font-semibold tabular-nums text-[13px] uppercase text-foreground">SEC:A // PLATFORM AUDIT STREAM (LIVE)</span>
              <span className="bg-primary text-primary-foreground px-1.5 py-0.5 text-[9px] font-semibold">PLATFORM_AUDIT_LOG</span>
            </div>
            
            <div className="p-4 flex-1 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-border p-3 bg-muted/30 space-y-1.5">
                  <div className="text-[10px] text-muted-foreground uppercase font-semibold">LOGICAL REPLICATION CHANNELS</div>
                  <div className="text-[11px] text-muted-foreground leading-snug">
                    No data yet — no replication telemetry source is connected to this panel. Channel
                    state appears here when a monitoring feed is wired in.
                  </div>
                </div>

                <div className="border border-border p-3 bg-muted/30 space-y-1.5">
                  <div className="text-[10px] text-muted-foreground uppercase font-semibold">CDC CLIENT CONNECTION HEALTH</div>
                  <div className="text-[11px] text-muted-foreground leading-snug">
                    No data yet — connected-client health is not instrumented. The audit stream below is
                    the live signal this panel actually receives.
                  </div>
                </div>
              </div>

              {/* LIVE CONSOLE EXCERPT — real rows from the platform audit log */}
              <div className="border border-border bg-primary text-primary-foreground tabular-nums p-3 text-[11px] leading-relaxed space-y-1 overflow-y-auto max-h-[180px]">
                <div className="text-muted-foreground text-[10px] uppercase border-b border-border pb-1 flex items-center justify-between">
                  <span>LIVE AUDIT STREAM // PLATFORM_AUDIT_LOG</span>
                  <span className="animate-pulse text-success font-semibold">[{dbLogs.length} EVENTS · POLLING 5S]</span>
                </div>
                {dbLogs.length === 0 ? (
                  <div className="text-muted-foreground">No audit events recorded yet — real system events appear here as they happen.</div>
                ) : (
                  dbLogs.map((log) => (
                    <div key={log.id} className="text-success truncate flex gap-2">
                      <span className="text-muted-foreground">[{new Date(log.timestamp).toLocaleTimeString()}]</span>
                      <span className="text-warning font-semibold">[{log.action}]</span>
                      <span>{log.details}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* SEC:B DISPATCH REPLICATION & RE-SYNC MATRIX (5 COLS) */}
          <div className="lg:col-span-5 bg-card flex flex-col">
            <div className="px-4 py-2 border-b border-border bg-muted/40 flex items-center justify-between">
              <span className="font-semibold tabular-nums text-[13px] uppercase text-foreground">SEC:B // MANAGE CLUSTER CONFIG &amp; ENV</span>
              <span className="tabular-nums text-[9px] text-muted-foreground">ENV: PRODUCTION_L0</span>
            </div>
            
            <div className="p-4 flex-1 space-y-4">
              <div className="border border-border p-3 bg-card space-y-2">
                <div className="flex items-center justify-between text-[10px] font-semibold border-b border-border pb-1">
                  <span className="uppercase">DATABASE DIRECTORY</span>
                  <span className="text-muted-foreground">SUPABASE</span>
                </div>
                <div className="space-y-1.5 text-[13px] tabular-nums text-muted-foreground">
                  <div className="flex justify-between">
                    <span>Project Ref:</span>
                    <span className="font-semibold text-foreground">qdgfkxbkqcnuhckhvhzd</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Database Host:</span>
                    <span className="font-semibold text-foreground">db.qdgfkxbkqcnuhckhvhzd.supabase.co</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Active Region:</span>
                    <span className="font-semibold text-foreground">—</span>
                  </div>
                  <div className="flex justify-between">
                    <span>SSL Mode:</span>
                    <span className="font-semibold text-foreground">—</span>
                  </div>
                </div>
              </div>

              <div className="border border-border p-3 bg-card space-y-2">
                <div className="flex items-center justify-between text-[10px] font-semibold border-b border-border pb-1">
                  <span className="uppercase text-foreground">SMS TWILIO API TELEMETRY</span>
                  <span className="text-foreground font-semibold">NOT CONFIGURED</span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  No SMS provider is connected to this platform — SMS sending is unavailable, so there is
                  no dispatch pipeline or queue to report on.
                </div>
                <div className="flex items-center justify-between text-[13px] tabular-nums">
                  <span>Pending Outbound Queue:</span>
                  <span className="font-semibold text-foreground">—</span>
                </div>
              </div>

              {/* ENVIRONMENT VAULT KEYS PREVIEW — names only; values live in the
                  deployment environment and are never displayed here. */}
              <div className="border border-border p-3 bg-card space-y-2">
                <div className="flex items-center justify-between text-[10px] font-semibold border-b border-border pb-1">
                  <span className="uppercase text-foreground">ENVIRONMENT SECRET VAULT</span>
                  <span className="text-muted-foreground">SECRET CREDENTIALS</span>
                </div>
                <div className="space-y-1.5 text-[11px] tabular-nums">
                  <div className="flex justify-between items-center">
                    <span>SUPABASE_SERVICE_ROLE_KEY:</span>
                    <span className="tabular-nums text-[10px] text-muted-foreground select-none">SET IN ENVIRONMENT — NOT DISPLAYED</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span>STRIPE_SECRET_KEY:</span>
                    <span className="tabular-nums text-[10px] text-muted-foreground select-none">SET IN ENVIRONMENT — NOT DISPLAYED</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span>RESEND_API_KEY:</span>
                    <span className="tabular-nums text-[10px] text-muted-foreground select-none">SET IN ENVIRONMENT — NOT DISPLAYED</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SUPER ADMIN SECURITY LOCK FOOTER / HARDWARE ATTESTATION */}
      <div className="w-full bg-muted/30 border-b border-border p-4 flex flex-col md:flex-row items-center justify-between gap-4 select-none tabular-nums text-[13px]">
        <div className="flex items-center gap-3">
          <div className="w-6 h-6 bg-primary text-primary-foreground flex items-center justify-center border border-border font-semibold">
            <Lock className="w-3.5 h-3.5" />
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-2 text-[10px] font-semibold text-foreground uppercase">
              <span>SUPER_ADMIN LEVEL 0 // CORE ENCLAVE VAULT KEY</span>
              <span className="border border-border px-1.5 bg-card text-[9px] font-semibold">[AUDIT LOGGED]</span>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Changes to database credentials, Stripe webhook triggers, or SMS notification handlers require dual-signature multi-factor hardware ratification.
            </span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-muted-foreground text-[10px] uppercase">AUDIT TRAIL:</span>
          <span className="border border-border bg-card px-2 py-0.5 text-foreground font-semibold tabular-nums">PLATFORM_AUDIT_LOG</span>
          <button 
            onClick={() => showToast('SIGN OUT FROM THE PORTAL HEADER TO END YOUR SESSION')}
            className="h-6 px-3 bg-primary text-primary-foreground text-[10px] uppercase font-semibold hover:bg-muted transition-none cursor-pointer"
          >
            TERMINATE SESSION
          </button>
        </div>
      </div>

      {/* MONOCHROME TERMINAL STATUS LINE */}
      <div className="w-full bg-primary text-primary-foreground px-4 py-1.5 flex items-center justify-between tabular-nums text-[11px]">
        <div className="flex items-center gap-2">
          <span>&gt; CONSOLE_DAEMON: LISTENING</span>
          <span className="inline-block w-[7px] h-[14px] bg-card animate-pulse"></span>
        </div>
        <div className="flex items-center gap-4 text-muted-foreground/70">
          <span>SOURCE: PLATFORM AUDIT LOG</span>
          <span>DAWG-OS TELEMETRY ENGINE v1.2</span>
        </div>
      </div>
    </div>
  );
};
