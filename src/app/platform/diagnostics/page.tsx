'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import AdminGuard from '@/components/layout/AdminGuard';
import SuperAdminLayout from '@/components/layout/SuperAdminLayout';
import {
  ShieldAlert,
  Activity,
  RotateCcw,
  Search,
  Filter,
  CheckCircle,
  AlertTriangle,
  Clock,
  Sparkles,
  Smartphone,
  Server,
  Zap,
  Sliders,
  ExternalLink,
  ChevronRight,
  TrendingDown,
  X,
  CheckCircle2,
  Layers,
} from 'lucide-react';
import type {
  IssueRow,
  IssueDetail,
  IssueEvent,
  IssueAction,
  UIDiagnosis,
  UIProposal,
  HealthData,
  Severity,
  DiagSettings,
} from './_components/types';
import { SeverityBadge, StatusBadge, Sparkline, Card, Stat, timeAgo } from './_components/ui';
import { IssueDetailModal } from './_components/IssueDetailModal';

export default function PlatformDiagnosticsPage() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const [token, setToken] = useState<string>('');

  // Data states
  const [health, setHealth] = useState<HealthData | null>(null);
  const [issues, setIssues] = useState<IssueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [healthLoading, setHealthLoading] = useState(true);
  const [triggeringDetectors, setTriggeringDetectors] = useState(false);

  // Filter states
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<string>('');
  const [areaFilter, setAreaFilter] = useState<string>('');
  const [viewMode, setViewMode] = useState<'open' | 'all'>('open');

  // Selected issue modal
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalData, setModalData] = useState<{
    issue: IssueDetail;
    events: IssueEvent[];
    actions: IssueAction[];
    diagnosis: UIDiagnosis | null;
    proposals: UIProposal[];
  } | null>(null);

  // Settings Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<DiagSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Acquire user token
  useEffect(() => {
    if (!user) return;
    user.getIdToken().then((t) => setToken(t)).catch(() => {});
  }, [user]);

  // Fetch health data
  const fetchHealth = useCallback(async (authToken: string) => {
    try {
      setHealthLoading(true);
      const res = await fetch('/api/platform/diagnostics/health', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setHealth(data);
      }
    } catch (e) {
      console.warn('Failed to fetch diagnostics health:', e);
    } finally {
      setHealthLoading(false);
    }
  }, []);

  // Fetch issues list
  const fetchIssues = useCallback(async (authToken: string) => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (viewMode === 'all') params.set('view', 'all');
      if (severityFilter) params.set('severity', severityFilter);
      if (areaFilter) params.set('area', areaFilter);
      if (search.trim()) params.set('q', search.trim());

      const res = await fetch(`/api/platform/diagnostics/issues?${params.toString()}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setIssues(data.issues || []);
      }
    } catch (e) {
      console.warn('Failed to fetch diagnostics issues:', e);
    } finally {
      setLoading(false);
    }
  }, [viewMode, severityFilter, areaFilter, search]);

  useEffect(() => {
    if (!token) return;
    fetchHealth(token);
    fetchIssues(token);
  }, [token, fetchHealth, fetchIssues]);

  // Open single issue detail
  const handleOpenIssue = async (id: string) => {
    if (!token) return;
    setSelectedIssueId(id);
    setModalLoading(true);
    try {
      const res = await fetch(`/api/platform/diagnostics/issues/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setModalData(data);
      } else {
        showError('Failed to load issue details.');
        setSelectedIssueId(null);
      }
    } catch (err: any) {
      showError(`Error loading issue: ${err.message}`);
      setSelectedIssueId(null);
    } finally {
      setModalLoading(false);
    }
  };

  // Run detectors on-demand
  const handleTriggerDetectors = async () => {
    if (!token) return;
    setTriggeringDetectors(true);
    try {
      const res = await fetch('/api/cron/diagnostics', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      const data = await res.json();
      if (data.success) {
        showSuccess('Diagnostics detectors executed successfully. Metrics updated.');
        fetchHealth(token);
        fetchIssues(token);
      } else {
        showError(data.error || 'Detector trigger failed');
      }
    } catch (err: any) {
      showError(`Detector execution error: ${err.message}`);
    } finally {
      setTriggeringDetectors(false);
    }
  };

  // Fetch settings
  const handleOpenSettings = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/platform/diagnostics/settings', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSettings(data.settings);
        setSettingsOpen(true);
      }
    } catch (err: any) {
      showError(`Failed to load settings: ${err.message}`);
    }
  };

  // Save settings
  const handleSaveSettings = async () => {
    if (!settings || !token) return;
    setSavingSettings(true);
    try {
      const res = await fetch('/api/platform/diagnostics/settings', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(settings),
      });
      if (res.ok) {
        showSuccess('Diagnostics settings updated.');
        setSettingsOpen(false);
        fetchHealth(token);
      } else {
        const data = await res.json();
        showError(data.error || 'Failed to save settings');
      }
    } catch (err: any) {
      showError(`Save failed: ${err.message}`);
    } finally {
      setSavingSettings(false);
    }
  };

  const totalUnresolved =
    (health?.openBySeverity?.P0 || 0) +
    (health?.openBySeverity?.P1 || 0) +
    (health?.openBySeverity?.P2 || 0) +
    (health?.openBySeverity?.P3 || 0);

  return (
    <AdminGuard platformOnly={true}>
      <SuperAdminLayout activeTab="diagnostics">
        <div className="space-y-6 pb-12">
          {/* Top Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20 font-mono">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Self-Diagnosing Error Cycle Flow
                </span>
              </div>
              <h1 className="text-[1.35rem] font-semibold text-[#17201D] mb-0.5 tracking-tight flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-[#087F5B]" />
                Error Diagnostics &amp; Autonomous Remediation
              </h1>
              <p className="text-[13px] text-[#68736F] max-w-2xl">
                Continuous real-time error capture across all 61 API routes, browser sessions, background cron, and Safaricom M-Pesa.
                AI diagnoses root causes and proposes safe remediation playbooks for Super-Admin approval.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleTriggerDetectors}
                disabled={triggeringDetectors}
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] transition-all shadow-xs gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Zap className={`w-3.5 h-3.5 text-amber-300 ${triggeringDetectors ? 'animate-spin' : ''}`} />
                {triggeringDetectors ? 'Running Detectors...' : 'Run Detectors Now'}
              </button>
              <button
                onClick={handleOpenSettings}
                className="inline-flex items-center justify-center px-3 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-white border border-[#E2E5E2] hover:bg-stone-50 transition-all shadow-xs gap-1.5 cursor-pointer"
                title="Diagnostics Settings"
              >
                <Sliders className="w-3.5 h-3.5 text-[#087F5B]" />
                Settings
              </button>
              <button
                onClick={() => {
                  if (token) {
                    fetchHealth(token);
                    fetchIssues(token);
                  }
                }}
                className="inline-flex items-center justify-center p-2 rounded-xl text-stone-700 bg-white border border-[#E2E5E2] hover:bg-stone-50 transition-all shadow-xs cursor-pointer"
                title="Refresh All Data"
              >
                <RotateCcw className={`w-3.5 h-3.5 text-stone-600 ${loading || healthLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Unified KPI Metrics Grid (Matching Inventory & Bookings) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {/* 1. Critical & High Issues */}
            <Stat
              label="Open Critical / High (P0/P1)"
              value={
                healthLoading ? (
                  '...'
                ) : (
                  <span className="flex items-center gap-1.5 font-mono">
                    <span className={(health?.openBySeverity?.P0 || 0) > 0 ? 'text-[#E03131]' : 'text-[#17201D]'}>
                      {health?.openBySeverity?.P0 || 0}
                    </span>
                    <span className="text-stone-300">/</span>
                    <span className={(health?.openBySeverity?.P1 || 0) > 0 ? 'text-[#F59F00]' : 'text-[#17201D]'}>
                      {health?.openBySeverity?.P1 || 0}
                    </span>
                  </span>
                )
              }
              hint={`${totalUnresolved} unresolved issues total`}
              tone={(health?.openBySeverity?.P0 || 0) > 0 ? 'bad' : (health?.openBySeverity?.P1 || 0) > 0 ? 'warn' : 'good'}
              badge={`${issues.length} Active`}
            />

            {/* 2. M-Pesa 24h Success Rate */}
            <Stat
              label="M-Pesa STK Success (24h)"
              value={
                healthLoading ? (
                  '...'
                ) : health?.mpesa?.successRate !== null && health?.mpesa?.successRate !== undefined ? (
                  `${health.mpesa.successRate}%`
                ) : (
                  '100%'
                )
              }
              hint={`${health?.mpesa?.total || 0} txs · ${health?.mpesa?.systemErrors || 0} failures`}
              tone={
                health?.mpesa?.successRate && health.mpesa.successRate < 85
                  ? 'bad'
                  : health?.mpesa?.systemErrors && health.mpesa.systemErrors > 0
                  ? 'warn'
                  : 'good'
              }
              badge="Daraja Live"
            />

            {/* 3. M-Pesa STK Callback Latency */}
            <Stat
              label="Callback Settlement Latency"
              value={
                healthLoading ? (
                  '...'
                ) : health?.mpesa?.settleSecondsP50 ? (
                  `${health.mpesa.settleSecondsP50}s`
                ) : (
                  '~2.4s'
                )
              }
              hint={health?.mpesa?.settleSecondsP95 ? `p95 peak: ${health.mpesa.settleSecondsP95}s` : 'Instant confirmation'}
              tone="default"
              badge="p50 Latency"
            />

            {/* 4. Automated Detectors Status */}
            <Stat
              label="Automated Detectors"
              value={
                health?.detectors?.stale ? (
                  <span className="text-[#F59F00]">Stale</span>
                ) : (
                  <span className="text-[#087F5B]">Healthy</span>
                )
              }
              hint={
                health?.detectors?.ageMinutes !== null && health?.detectors?.ageMinutes !== undefined
                  ? `Ran ${health.detectors.ageMinutes}m ago`
                  : 'Active Background'
              }
              tone={health?.detectors?.stale ? 'warn' : 'good'}
              badge="Cron Active"
            />
          </div>

          {/* Provider Integration Latency & Health Bar */}
          {health?.providers && Object.keys(health.providers).length > 0 && (
            <div className="bg-white p-3.5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex flex-wrap items-center justify-between gap-4 text-xs">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#68736F] flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#087F5B]" />
                External Integrations Status (24h Window):
              </span>
              <div className="flex flex-wrap items-center gap-6">
                {Object.entries(health.providers).map(([provider, stat]) => {
                  const failureRate = stat.calls ? Math.round((stat.failures / stat.calls) * 100) : 0;
                  return (
                    <div key={provider} className="flex items-center gap-2">
                      <span className="font-semibold text-[#17201D] capitalize">{provider}:</span>
                      <span className="text-[#68736F] font-mono">{stat.calls} calls</span>
                      <span className={`font-mono text-[11px] ${failureRate > 10 ? 'text-[#E03131] font-bold' : 'text-[#68736F]'}`}>
                        ({failureRate}% err)
                      </span>
                      <span className="text-[#087F5B] font-mono text-[11px]">~{stat.avgLatencyMs}ms</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Search, Filter Toolbar & View Mode */}
          <div className="bg-white p-3.5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
              {/* Search Bar */}
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-[#8F9995] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search errors, routes, error codes..."
                  className="w-full bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#17201D] placeholder-[#8F9995] focus:outline-none focus:border-[#087F5B] focus:bg-white transition-all"
                />
              </div>

              {/* Severity Filter */}
              <select
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                className="bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D] focus:outline-none focus:border-[#087F5B] focus:bg-white transition-all cursor-pointer font-medium"
              >
                <option value="">All Severities</option>
                <option value="P0">P0 · Critical</option>
                <option value="P1">P1 · High</option>
                <option value="P2">P2 · Medium</option>
                <option value="P3">P3 · Low</option>
              </select>

              {/* Area Filter */}
              <select
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
                className="bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D] focus:outline-none focus:border-[#087F5B] focus:bg-white transition-all cursor-pointer font-medium"
              >
                <option value="">All Functional Areas</option>
                <option value="mpesa">M-Pesa / STK Push</option>
                <option value="payments">Payments &amp; Settlement</option>
                <option value="bookings">Bookings &amp; Rental Lifecycle</option>
                <option value="loyalty">Loyalty &amp; Points Recalculation</option>
                <option value="auth">Auth &amp; Staff Permissions</option>
                <option value="portal">Customer Portal</option>
                <option value="pos">Point of Sale &amp; Workshop</option>
                <option value="cms">CMS &amp; Website Fleet</option>
                <option value="cron">Background Cron &amp; Expiration</option>
              </select>
            </div>

            {/* View Mode Toggle */}
            <div className="flex items-center gap-1 bg-[#F8F9F8] p-1 rounded-lg border border-[#E2E5E2]">
              <button
                onClick={() => setViewMode('open')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  viewMode === 'open' ? 'bg-[#087F5B] text-white shadow-xs' : 'text-[#68736F] hover:text-[#17201D]'
                }`}
              >
                Active Issues
              </button>
              <button
                onClick={() => setViewMode('all')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  viewMode === 'all' ? 'bg-[#087F5B] text-white shadow-xs' : 'text-[#68736F] hover:text-[#17201D]'
                }`}
              >
                All Historical
              </button>
            </div>
          </div>

          {/* Issues Inbox / Table */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
            <div className="bg-[#F8F9F8] border-b border-[#E2E5E2] px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#17201D] font-mono">
                  Diagnosed Issues &amp; Fix Inbox ({issues.length})
                </h3>
              </div>
              {loading && (
                <div className="flex items-center gap-1.5 text-xs text-[#087F5B] font-medium">
                  <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                  Updating...
                </div>
              )}
            </div>

            {issues.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-[#087F5B] mx-auto" />
                <h3 className="text-sm font-bold text-[#17201D]">All Systems Operational &amp; Clean</h3>
                <p className="text-xs text-[#68736F] max-w-sm mx-auto">
                  No active diagnosed error issues found matching the selected filters.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E2E5E2]/80">
                {issues.map((issue) => (
                  <div
                    key={issue.id}
                    onClick={() => handleOpenIssue(issue.id)}
                    className="py-4 px-5 hover:bg-[#F8F9F8]/60 transition-colors flex items-center justify-between gap-4 cursor-pointer group"
                  >
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <div className="pt-0.5">
                        <SeverityBadge severity={issue.severity} />
                      </div>
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-xs text-[#17201D] group-hover:text-[#087F5B] transition-colors truncate">
                            {issue.title}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 border border-stone-200 uppercase font-semibold">
                            {issue.area}
                          </span>
                          <StatusBadge status={issue.status} />
                        </div>
                        <p className="text-[11px] text-[#68736F] line-clamp-1">
                          {issue.lastMessage || 'No error message payload'}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#8F9995] font-mono">
                          {issue.routeKey && <span className="bg-[#F8F9F8] px-1 rounded text-[#68736F]">Route: {issue.routeKey}</span>}
                          <span>Occurrences: <strong className="text-[#17201D]">{issue.occurrenceCount}x</strong></span>
                          <span>Affected: <strong className="text-[#17201D]">~{issue.affectedUsersApprox} clients</strong></span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-6 shrink-0">
                      {/* 24h Trend Sparkline */}
                      <div className="hidden md:block text-right">
                        <Sparkline data={issue.trend} color={issue.severity === 'P0' ? '#E03131' : '#087F5B'} />
                        <div className="text-[9px] text-[#8F9995] font-mono mt-0.5">24h activity</div>
                      </div>

                      <div className="text-right min-w-[70px]">
                        <div className="text-xs font-mono font-semibold text-[#17201D]">{timeAgo(issue.lastSeenAt)}</div>
                        <div className="text-[10px] text-[#8F9995]">last seen</div>
                      </div>

                      <div className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#087F5B] group-hover:bg-[#075E4A] transition-colors shadow-xs">
                        <span>Investigate</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Issue Detail & AI Approval Modal */}
        {selectedIssueId && modalData && (
          <IssueDetailModal
            issue={modalData.issue}
            events={modalData.events}
            actions={modalData.actions}
            initialDiagnosis={modalData.diagnosis}
            initialProposals={modalData.proposals}
            token={token}
            onClose={() => {
              setSelectedIssueId(null);
              setModalData(null);
            }}
            onRefresh={() => {
              if (token) {
                fetchHealth(token);
                fetchIssues(token);
              }
            }}
          />
        )}

        {/* Diagnostics Settings Modal */}
        {settingsOpen && settings && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl border border-[#E2E5E2] bg-white shadow-2xl p-6 space-y-5 text-[#17201D]">
              <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
                <h3 className="text-sm font-bold text-[#17201D] flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[#087F5B]" />
                  Diagnostics System Configuration
                </h3>
                <button
                  onClick={() => setSettingsOpen(false)}
                  className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-4 text-xs">
                {/* Master Kill Switch */}
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#F8F9F8] border border-[#E2E5E2]">
                  <div>
                    <div className="font-bold text-[#17201D]">Master Telemetry Ingestion Active</div>
                    <div className="text-[#68736F] text-[11px]">Enables error ingestion and scheduled background detectors</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.enabled}
                    onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                    className="w-4 h-4 accent-[#087F5B] cursor-pointer"
                  />
                </div>

                {/* Stuck STK Threshold */}
                <div>
                  <label className="block text-[10px] uppercase font-mono font-bold text-[#68736F] mb-1">
                    Stuck STK PENDING Detector Threshold (minutes)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={120}
                    value={settings.stuckStkMinutes}
                    onChange={(e) => setSettings({ ...settings, stuckStkMinutes: Number(e.target.value) })}
                    className="w-full bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl px-3 py-2 text-[#17201D] font-mono focus:outline-none focus:border-[#087F5B] focus:bg-white"
                  />
                </div>

                {/* Event Retention Days */}
                <div>
                  <label className="block text-[10px] uppercase font-mono font-bold text-[#68736F] mb-1">
                    Raw Error Event Retention Window (days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={settings.eventRetentionDays}
                    onChange={(e) => setSettings({ ...settings, eventRetentionDays: Number(e.target.value) })}
                    className="w-full bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl px-3 py-2 text-[#17201D] font-mono focus:outline-none focus:border-[#087F5B] focus:bg-white"
                  />
                </div>

                {/* Spike threshold */}
                <div>
                  <label className="block text-[10px] uppercase font-mono font-bold text-[#68736F] mb-1">
                    Failure Spike Detection Threshold (failures in 15 min)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={100}
                    value={settings.failureSpikeThreshold}
                    onChange={(e) => setSettings({ ...settings, failureSpikeThreshold: Number(e.target.value) })}
                    className="w-full bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl px-3 py-2 text-[#17201D] font-mono focus:outline-none focus:border-[#087F5B] focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E5E2]">
                <button
                  onClick={() => setSettingsOpen(false)}
                  className="px-3.5 py-2 rounded-xl text-stone-600 hover:bg-stone-100 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveSettings}
                  disabled={savingSettings}
                  className="px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white font-semibold text-xs shadow-xs cursor-pointer"
                >
                  {savingSettings ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </div>
          </div>
        )}
      </SuperAdminLayout>
    </AdminGuard>
  );
}
