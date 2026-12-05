'use client';

import { useState } from 'react';
import { useToast } from '@/context/ToastContext';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import ModalShell from '@/components/ui/ModalShell';
import {
  X,
  Sparkles,
  CheckCircle,
  AlertTriangle,
  Clock,
  ArrowRight,
  ShieldAlert,
  Database,
  Terminal,
  Activity,
  History,
  Play,
  RotateCcw,
  Check,
  Zap,
} from 'lucide-react';
import type { IssueDetail, IssueEvent, IssueAction, UIDiagnosis, UIProposal, Severity } from './types';
import { SeverityBadge, StatusBadge, Sparkline, timeAgo } from './ui';

interface IssueDetailModalProps {
  issue: IssueDetail;
  events: IssueEvent[];
  actions: IssueAction[];
  initialDiagnosis: UIDiagnosis | null;
  initialProposals: UIProposal[];
  token: string;
  onClose: () => void;
  onRefresh: () => void;
}

export function IssueDetailModal({
  issue,
  events,
  actions,
  initialDiagnosis,
  initialProposals,
  token,
  onClose,
  onRefresh,
}: IssueDetailModalProps) {
  const { showSuccess, showError } = useToast();
  const [activeTab, setActiveTab] = useState<'diagnosis' | 'events' | 'history'>('diagnosis');
  const [diagnosis, setDiagnosis] = useState<UIDiagnosis | null>(initialDiagnosis);
  const [proposals, setProposals] = useState<UIProposal[]>(initialProposals);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [selectedEventIndex, setSelectedEventIndex] = useState(0);

  const [confirmApproveProposal, setConfirmApproveProposal] = useState<{
    id: string;
    hash: string;
  } | null>(null);
  const [rejectProposalId, setRejectProposalId] = useState<string | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('');

  const selectedEvent = events[selectedEventIndex] || events[0];

  const handleRunDiagnosis = async () => {
    setIsAnalyzing(true);
    try {
      const res = await fetch(`/api/platform/diagnostics/issues/${issue.id}/analyze`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success && data.diagnosis) {
        setDiagnosis(data.diagnosis);
        if (data.diagnosis.proposals) {
          setProposals(data.diagnosis.proposals);
        }
        showSuccess('Diagnosis completed.');
        onRefresh();
      } else {
        showError(data.error || 'Diagnosis failed');
      }
    } catch (err: any) {
      showError(`Diagnosis request failed: ${err.message}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleApproveProposal = async (proposalId: string, proposalHash: string) => {
    setConfirmApproveProposal({ id: proposalId, hash: proposalHash });
  };

  const executeApproveProposal = async () => {
    if (!confirmApproveProposal) return;
    const { id: proposalId, hash: proposalHash } = confirmApproveProposal;
    setActionLoading(proposalId);
    try {
      const res = await fetch(`/api/platform/diagnostics/proposals/${proposalId}/approve`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ proposalHash, executeImmediately: true }),
      });
      const data = await res.json();
      if (data.success) {
        showSuccess(data.message || 'Proposal executed successfully.');
        setProposals((prev) =>
          prev.map((p) => (p.id === proposalId ? { ...p, status: 'APPLIED', resultMessage: data.message } : p))
        );
        setConfirmApproveProposal(null);
        onRefresh();
      } else {
        showError(data.error || 'Failed to approve proposal');
      }
    } catch (err: any) {
      showError(`Approval error: ${err.message}`);
    } finally {
      setActionLoading(null);
    }
  };

  const handleRejectProposal = async (proposalId: string) => {
    setRejectReasonInput('');
    setRejectProposalId(proposalId);
  };

  const executeRejectProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectProposalId) return;
    const proposalId = rejectProposalId;
    setActionLoading(proposalId);
    try {
      const res = await fetch(`/api/platform/diagnostics/proposals/${proposalId}/reject`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reason: rejectReasonInput.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setProposals((prev) => prev.map((p) => (p.id === proposalId ? { ...p, status: 'REJECTED' } : p)));
        setRejectProposalId(null);
        showSuccess('Proposal rejected.');
        onRefresh();
      } else {
        showError(data.error || 'Failed to reject proposal');
      }
    } catch (err: any) {
      showError(`Rejection error: ${err.message}`);
    } finally {
      setActionLoading(null);
    }
  };

  const handleTriageAction = async (action: 'acknowledge' | 'resolve' | 'ignore' | 'snooze' | 'reopen') => {
    setActionLoading(action);
    try {
      const res = await fetch(`/api/platform/diagnostics/issues/${issue.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action, hours: 24 }),
      });
      const data = await res.json();
      if (data.success) {
        showSuccess(`Issue ${action}d.`);
        onRefresh();
        onClose();
      } else {
        showError(data.error || 'Failed to update issue');
      }
    } catch (err: any) {
      showError(`Action error: ${err.message}`);
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/50 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-5xl my-auto rounded-2xl border border-[#E2E5E2] bg-white shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-[#17201D]">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#E2E5E2] flex items-start justify-between bg-[#F8F9F8]">
          <div className="space-y-1.5 flex-1 pr-4">
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={issue.severity as Severity} />
              <StatusBadge status={issue.status} />
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 border border-stone-200">
                {issue.area.toUpperCase()}
              </span>
              <span className="text-[11px] font-mono text-[#68736F]">
                ID: {issue.id}
              </span>
            </div>
            <h2 className="text-lg font-bold text-[#17201D] tracking-tight leading-snug">
              {issue.title}
            </h2>
            <div className="flex flex-wrap items-center gap-4 text-xs text-[#68736F] pt-0.5">
              <span>Seen: <strong className="text-[#17201D] font-mono">{issue.occurrenceCount}x</strong></span>
              <span>Affected Clients: <strong className="text-[#17201D] font-mono">~{issue.affectedUsersApprox}</strong></span>
              <span>Last Seen: <strong className="text-[#17201D]">{timeAgo(issue.lastSeenAt)}</strong></span>
              {issue.routeKey && <span className="font-mono text-[#68736F] px-1.5 py-0.5 bg-stone-100 rounded text-[11px]">{issue.routeKey}</span>}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-stone-400 hover:text-[#17201D] hover:bg-stone-200/60 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center justify-between px-6 border-b border-[#E2E5E2] bg-white">
          <div className="flex gap-2">
            <button
              onClick={() => setActiveTab('diagnosis')}
              className={`px-4 py-3 text-xs font-semibold border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'diagnosis'
                  ? 'border-[#087F5B] text-[#087F5B] font-bold'
                  : 'border-transparent text-[#68736F] hover:text-[#17201D]'
              }`}
            >
              <Sparkles className="w-4 h-4 text-[#087F5B]" />
              AI Diagnosis &amp; Recommended Fixes
              {proposals.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20 font-mono font-bold">
                  {proposals.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('events')}
              className={`px-4 py-3 text-xs font-semibold border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'events'
                  ? 'border-[#087F5B] text-[#087F5B] font-bold'
                  : 'border-transparent text-[#68736F] hover:text-[#17201D]'
              }`}
            >
              <Terminal className="w-4 h-4 text-[#68736F]" />
              Captured Traces &amp; Breadcrumbs ({events.length})
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`px-4 py-3 text-xs font-semibold border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'history'
                  ? 'border-[#087F5B] text-[#087F5B] font-bold'
                  : 'border-transparent text-[#68736F] hover:text-[#17201D]'
              }`}
            >
              <History className="w-4 h-4 text-[#68736F]" />
              Audit Log ({actions.length})
            </button>
          </div>

          {/* Quick Triage Buttons */}
          <div className="hidden sm:flex items-center gap-1.5 py-2">
            {issue.status === 'NEW' && (
              <button
                disabled={actionLoading !== null}
                onClick={() => handleTriageAction('acknowledge')}
                className="px-2.5 py-1 text-xs rounded-lg bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 font-medium cursor-pointer"
              >
                Acknowledge
              </button>
            )}
            {issue.status !== 'RESOLVED' && (
              <button
                disabled={actionLoading !== null}
                onClick={() => handleTriageAction('resolve')}
                className="px-2.5 py-1 text-xs rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 font-semibold cursor-pointer"
              >
                Mark Resolved
              </button>
            )}
            <button
              disabled={actionLoading !== null}
              onClick={() => handleTriageAction('snooze')}
              className="px-2.5 py-1 text-xs rounded-lg bg-stone-100 text-stone-700 hover:bg-stone-200 border border-stone-200 font-medium cursor-pointer"
            >
              Snooze 24h
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 p-6 overflow-y-auto space-y-6 bg-[#FDFBF7]">
          {/* TAB 1: AI DIAGNOSIS & PROPOSALS */}
          {activeTab === 'diagnosis' && (
            <div className="space-y-6">
              {!diagnosis ? (
                <div className="p-8 rounded-2xl border border-dashed border-[#E2E5E2] text-center space-y-4 bg-white shadow-xs">
                  <div className="w-12 h-12 rounded-2xl bg-[#EAF7F2] text-[#087F5B] flex items-center justify-center mx-auto border border-[#087F5B]/20">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#17201D]">No AI Diagnosis Generated Yet</h3>
                    <p className="text-xs text-[#68736F] max-w-md mx-auto mt-1 leading-relaxed">
                      Our Gemini diagnostic engine will analyze the error traces, Daraja M-Pesa transaction results, user journeys, and formulate
                      researched remediation proposals with rollback plans for your Super-Admin approval.
                    </p>
                  </div>
                  <button
                    onClick={handleRunDiagnosis}
                    disabled={isAnalyzing}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold shadow-xs transition-all cursor-pointer"
                  >
                    {isAnalyzing ? (
                      <>
                        <RotateCcw className="w-4 h-4 animate-spin" />
                        Analyzing with Gemini...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        Run AI Diagnosis &amp; Suggest Fixes
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Diagnosis Card */}
                  <div className="p-5 rounded-xl border border-[#087F5B]/30 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4 relative overflow-hidden">
                    <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]" />
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-5 h-5 text-[#087F5B]" />
                        <h3 className="text-sm font-bold text-[#17201D]">Root Cause Diagnosis</h3>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20 font-semibold">
                          {diagnosis.model}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-xs text-[#68736F]">
                          Confidence:{' '}
                          <strong className="text-[#087F5B] font-mono">{Math.round(diagnosis.confidence * 100)}%</strong>
                        </div>
                        <button
                          onClick={handleRunDiagnosis}
                          disabled={isAnalyzing}
                          className="p-1.5 rounded-lg text-stone-500 hover:text-[#17201D] hover:bg-stone-100 text-xs flex items-center gap-1 cursor-pointer"
                          title="Re-analyze incident"
                        >
                          <RotateCcw className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </div>

                    <p className="text-sm text-[#17201D] leading-relaxed font-medium bg-[#F8F9F8] p-4 rounded-xl border border-[#E2E5E2]">
                      {diagnosis.rootCause}
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="p-3 rounded-xl bg-white border border-[#E2E5E2]">
                        <div className="text-[10px] uppercase font-mono font-bold text-[#68736F] mb-1">Impact</div>
                        <div className="text-[#17201D]">{diagnosis.impact}</div>
                      </div>
                      <div className="p-3 rounded-xl bg-white border border-[#E2E5E2]">
                        <div className="text-[10px] uppercase font-mono font-bold text-[#68736F] mb-1">
                          Classification
                        </div>
                        <div className="text-[#17201D] font-mono">{diagnosis.classification}</div>
                      </div>
                    </div>

                    {diagnosis.evidence?.length > 0 && (
                      <div className="pt-2">
                        <div className="text-[10px] uppercase font-mono font-bold text-[#68736F] mb-2">
                          Supporting Evidence Citing
                        </div>
                        <ul className="space-y-1.5 text-xs text-[#17201D] font-mono bg-[#F8F9F8] p-3 rounded-xl border border-[#E2E5E2]">
                          {diagnosis.evidence.map((ev, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span className="text-[#087F5B]">▸</span>
                              <span>{ev}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Proposals List */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#68736F] font-mono">
                        Recommended Fix Proposals ({proposals.length})
                      </h3>
                      <span className="text-[11px] text-[#68736F]">
                        Explicit Super-Admin approval required prior to execution
                      </span>
                    </div>

                    {proposals.map((prop) => {
                      const isApplying = actionLoading === prop.id;
                      return (
                        <div
                          key={prop.id}
                          className={`p-5 rounded-xl border transition-all ${
                            prop.status === 'APPLIED'
                              ? 'border-emerald-300 bg-emerald-50/50'
                              : prop.status === 'REJECTED'
                              ? 'border-[#E2E5E2] bg-stone-100/60 opacity-60'
                              : 'border-[#E2E5E2] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.02)]'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                            <div>
                              <div className="flex items-center gap-2 mb-1.5">
                                <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                                  Class {prop.class} {prop.class === 'A' ? '(Runtime Playbook)' : prop.class === 'B' ? '(Data Patch)' : '(Config/PR)'}
                                </span>
                                <span
                                  className={`text-[10px] font-bold font-mono uppercase px-2 py-0.5 rounded-full border ${
                                    prop.risk === 'money'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : prop.risk === 'high'
                                      ? 'bg-red-50 text-red-700 border-red-200'
                                      : 'bg-stone-100 text-stone-600 border-stone-200'
                                  }`}
                                >
                                  Risk: {prop.risk}
                                </span>
                                <StatusBadge status={prop.status} />
                              </div>
                              <h4 className="text-base font-bold text-[#17201D]">{prop.title}</h4>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center gap-2">
                              {prop.status === 'PROPOSED' && (
                                <>
                                  <button
                                    onClick={() => handleRejectProposal(prop.id)}
                                    disabled={actionLoading !== null}
                                    className="px-3 py-1.5 rounded-xl border border-stone-200 hover:bg-stone-100 text-xs font-semibold text-stone-600 cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                  <button
                                    onClick={() => handleApproveProposal(prop.id, prop.proposalHash)}
                                    disabled={actionLoading !== null}
                                    className="px-4 py-1.5 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer"
                                  >
                                    {isApplying ? (
                                      <>
                                        <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                                        Applying...
                                      </>
                                    ) : (
                                      <>
                                        <Check className="w-3.5 h-3.5" />
                                        Approve &amp; Apply Fix
                                      </>
                                    )}
                                  </button>
                                </>
                              )}
                              {prop.status === 'APPLIED' && (
                                <div className="flex items-center gap-1.5 text-xs font-bold text-[#087F5B]">
                                  <CheckCircle className="w-4 h-4" />
                                  Remediation Executed
                                </div>
                              )}
                            </div>
                          </div>

                          <p className="text-xs text-[#17201D] mb-4 leading-relaxed">{prop.rationale}</p>

                          {prop.resultMessage && (
                            <div className="p-3 mb-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                              <strong>Execution Outcome:</strong> {prop.resultMessage}
                            </div>
                          )}

                          {/* Steps List */}
                          <div className="space-y-1.5 mb-4">
                            <div className="text-[10px] uppercase font-mono font-bold text-[#68736F]">
                              Implementation Steps
                            </div>
                            <ol className="list-decimal list-inside text-xs text-[#17201D] space-y-1 bg-[#F8F9F8] p-3 rounded-xl border border-[#E2E5E2]">
                              {prop.steps.map((st, sIdx) => (
                                <li key={sIdx}>{st}</li>
                              ))}
                            </ol>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-[#68736F]">
                            <div className="p-2.5 rounded-lg bg-[#F8F9F8] border border-[#E2E5E2]">
                              <span className="font-semibold text-[#17201D]">Rollback Plan:</span> {prop.rollbackPlan}
                            </div>
                            <div className="p-2.5 rounded-lg bg-[#F8F9F8] border border-[#E2E5E2]">
                              <span className="font-semibold text-[#17201D]">Verification:</span> {prop.verificationPlan}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: EVIDENCE & STACK TRACES */}
          {activeTab === 'events' && (
            <div className="space-y-4">
              {events.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#68736F]">No raw event records sampled.</div>
              ) : (
                <div className="space-y-4">
                  {/* Event Selector */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {events.map((ev, i) => (
                      <button
                        key={ev.id || i}
                        onClick={() => setSelectedEventIndex(i)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono shrink-0 cursor-pointer border ${
                          selectedEventIndex === i
                            ? 'bg-[#087F5B] text-white font-bold border-[#087F5B]'
                            : 'bg-white text-stone-700 hover:bg-stone-50 border-[#E2E5E2]'
                        }`}
                      >
                        Sample #{i + 1} ({timeAgo(ev.ts)})
                      </button>
                    ))}
                  </div>

                  {selectedEvent && (
                    <div className="space-y-4">
                      {/* Meta Card */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-white p-4 rounded-xl border border-[#E2E5E2]">
                        <div>
                          <div className="text-[10px] uppercase font-mono text-[#68736F]">Route / Request</div>
                          <div className="font-semibold text-[#17201D] truncate">{selectedEvent.routeKey || selectedEvent.requestId || '—'}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase font-mono text-[#68736F]">Path</div>
                          <div className="font-mono text-[#17201D] truncate">{selectedEvent.path || '—'}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase font-mono text-[#68736F]">Method / Status</div>
                          <div className="font-mono text-[#17201D]">{selectedEvent.method || '—'} · {selectedEvent.status ?? '—'}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase font-mono text-[#68736F]">User / Business</div>
                          <div className="font-mono text-[#17201D] truncate">
                            {selectedEvent.businessId || 'global'} · {selectedEvent.uidHash ? selectedEvent.uidHash.slice(0, 10) + '…' : 'anon'}
                          </div>
                        </div>
                      </div>

                      {/* Stack Trace */}
                      {selectedEvent.stack && (
                        <div>
                          <div className="text-[10px] uppercase font-mono font-bold text-[#68736F] mb-1">
                            Redacted Stack Trace
                          </div>
                          <pre className="p-4 rounded-xl bg-[#17201D] text-emerald-300 font-mono text-[11px] overflow-x-auto leading-relaxed border border-stone-800">
                            {selectedEvent.stack}
                          </pre>
                        </div>
                      )}

                      {/* Breadcrumbs Ring Buffer */}
                      {selectedEvent.breadcrumbs && selectedEvent.breadcrumbs.length > 0 && (
                        <div>
                          <div className="text-[10px] uppercase font-mono font-bold text-[#68736F] mb-2">
                            User Journey Breadcrumbs ({selectedEvent.breadcrumbs.length})
                          </div>
                          <div className="space-y-1.5 bg-white p-4 rounded-xl border border-[#E2E5E2]">
                            {selectedEvent.breadcrumbs.map((bc, bIdx) => (
                              <div key={bIdx} className="flex items-center gap-3 text-xs font-mono">
                                <span className="text-[10px] text-[#68736F] w-14 shrink-0">{timeAgo(new Date(bc.t).toISOString())}</span>
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                                  bc.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' :
                                  bc.type === 'nav' ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' :
                                  bc.type === 'fetch' ? 'bg-sky-50 text-sky-700 border border-sky-200' :
                                  'bg-stone-100 text-stone-700 border border-stone-200'
                                }`}>
                                  {bc.type}
                                </span>
                                <span className="text-[#17201D] truncate flex-1">{bc.msg}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: AUDIT TRAIL */}
          {activeTab === 'history' && (
            <div className="space-y-3">
              {actions.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#68736F]">No remediation actions taken yet.</div>
              ) : (
                <div className="space-y-2 bg-white p-4 rounded-xl border border-[#E2E5E2]">
                  {actions.map((act) => (
                    <div
                      key={act.id}
                      className="p-3 rounded-lg bg-[#F8F9F8] border border-[#E2E5E2] flex items-center justify-between text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="font-semibold text-[#17201D] flex items-center gap-2">
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 uppercase">
                            {act.action}
                          </span>
                          <span>by {act.actor}</span>
                        </div>
                        {act.note && <div className="text-[11px] text-[#68736F]">{act.note}</div>}
                      </div>
                      <span className="text-[10px] font-mono text-[#68736F]">{timeAgo(act.ts)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Bottom Bar */}
        <div className="px-6 py-4 border-t border-[#E2E5E2] bg-[#F8F9F8] flex items-center justify-between">
          <div className="text-xs text-[#68736F]">
            CycleFlow Automated Cycle Flow &middot; Human-in-the-loop Governance
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#E2E5E2] bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 cursor-pointer shadow-xs"
          >
            Close
          </button>
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(confirmApproveProposal)}
        onClose={() => setConfirmApproveProposal(null)}
        onConfirm={executeApproveProposal}
        title="Approve & Execute Remediation?"
        message="This will execute the recommended diagnostic remediation fix immediately and record the action in the audit log."
        confirmLabel="Execute Fix"
        loading={Boolean(confirmApproveProposal && actionLoading === confirmApproveProposal.id)}
      />

      <ModalShell
        isOpen={Boolean(rejectProposalId)}
        onClose={() => setRejectProposalId(null)}
        title="Reject Remediation Proposal"
        subtitle="Provide an optional reason saved in the audit log"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={executeRejectProposal} className="space-y-4">
          <textarea
            rows={3}
            value={rejectReasonInput}
            onChange={(e) => setRejectReasonInput(e.target.value)}
            placeholder="Optional rejection reason..."
            className="w-full px-3 py-2 rounded-xl border border-[#E2E5E2] text-xs"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectProposalId(null)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(rejectProposalId && actionLoading === rejectProposalId)}
              className="px-4 py-2 rounded-xl bg-[#C24141] hover:bg-red-800 text-white text-xs font-bold disabled:opacity-50"
            >
              Confirm Reject
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}
