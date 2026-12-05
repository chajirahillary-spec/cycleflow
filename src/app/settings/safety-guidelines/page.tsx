'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { auth } from '@/lib/firebase/client';
import { getFastIdToken } from '@/lib/swrCache';
import {
  ShieldCheck,
  Plus,
  Trash2,
  Save,
  RefreshCw,
  Phone,
  FileText,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react';
import { SafetyGuidelinesDoc, SafetyGuidelineSection } from '@/lib/types';

export default function AdminSafetyGuidelinesPage() {
  const { currentBusiness } = useTenant();
  const { showSuccess, showError } = useToast();
  const slug = currentBusiness?.slug || 'egerton';

  const [guidelines, setGuidelines] = useState<SafetyGuidelinesDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchGuidelines();
  }, [slug]);

  const fetchGuidelines = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/safety-guidelines`);
      if (!res.ok) throw new Error('Failed to load safety guidelines.');
      const data = await res.json();
      setGuidelines(data.guidelines);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error fetching safety guidelines');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guidelines) return;

    setSaving(true);
    try {
      const token = await getFastIdToken(auth.currentUser);
      const res = await fetch(`/api/portal/${slug}/safety-guidelines`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(currentBusiness?.id ? { 'x-business-id': currentBusiness.id } : {}),
        },
        body: JSON.stringify({
          title: guidelines.title,
          summary: guidelines.summary,
          emergencyContacts: guidelines.emergencyContacts,
          sections: guidelines.sections,
          isActive: guidelines.isActive,
          updatedBy: 'Admin Operator',
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Failed to update safety guidelines.');
      }

      const d = await res.json();
      showSuccess(`Safety guidelines successfully updated to Version ${d.version}!`);
      fetchGuidelines();
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const handleAddSection = () => {
    if (!guidelines) return;
    const newSection: SafetyGuidelineSection = {
      id: `sec_${Date.now()}`,
      title: 'New Safety Rule Category',
      icon: 'ShieldCheck',
      items: [{ id: `item_${Date.now()}`, text: 'Enter required rule text here.' }],
    };
    setGuidelines({
      ...guidelines,
      sections: [...guidelines.sections, newSection],
    });
  };

  const handleRemoveSection = (secIndex: number) => {
    if (!guidelines) return;
    const next = [...guidelines.sections];
    next.splice(secIndex, 1);
    setGuidelines({ ...guidelines, sections: next });
  };

  const handleAddItem = (secIndex: number) => {
    if (!guidelines) return;
    const next = [...guidelines.sections];
    next[secIndex].items.push({
      id: `item_${Date.now()}`,
      text: 'New rule requirement',
    });
    setGuidelines({ ...guidelines, sections: next });
  };

  const handleRemoveItem = (secIndex: number, itemIndex: number) => {
    if (!guidelines) return;
    const next = [...guidelines.sections];
    next[secIndex].items.splice(itemIndex, 1);
    setGuidelines({ ...guidelines, sections: next });
  };

  return (
    <AdminGuard>
      <SidebarLayout>
        <div className="space-y-6 pb-16 max-w-4xl">
          {/* Top Banner Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Link
                  href="/settings"
                  className="p-1 text-stone-400 hover:text-stone-700 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                </Link>
                <h1 className="text-xl font-bold font-heading text-stone-900">
                  Safety Guidelines & Code Management
                </h1>
                {guidelines && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                    v{guidelines.version} Active
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-500 mt-1">
                Configure community ride safety rules, dynamic customer acknowledgement versions, and emergency dispatch numbers.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={fetchGuidelines}
                className="p-2 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 transition-colors text-stone-600 shadow-2xs cursor-pointer"
                title="Refresh"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !guidelines}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Publishing...' : 'Publish New Version'}</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className="py-24 text-center bg-white border border-stone-200 rounded-3xl">
              <RefreshCw className="w-8 h-8 animate-spin text-emerald-700 mx-auto mb-3" />
              <p className="text-xs text-stone-500">Loading guidelines from Firestore...</p>
            </div>
          ) : error ? (
            <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : guidelines ? (
            <form onSubmit={handleSave} className="space-y-6">
              {/* General Policy Card */}
              <div className="bg-white border border-stone-200 rounded-3xl p-6 shadow-xs space-y-4">
                <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                  General Policy Overview
                </h2>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Guideline Document Title
                  </label>
                  <input
                    type="text"
                    required
                    value={guidelines.title}
                    onChange={(e) => setGuidelines({ ...guidelines, title: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Preamble / Summary Statement
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={guidelines.summary}
                    onChange={(e) => setGuidelines({ ...guidelines, summary: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Emergency Contacts Card */}
              <div className="bg-white border border-stone-200 rounded-3xl p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                    Emergency Dispatch Numbers
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setGuidelines({
                        ...guidelines,
                        emergencyContacts: [
                          ...guidelines.emergencyContacts,
                          { label: 'New Contact', phone: '+254', desc: 'Dispatch line' },
                        ],
                      });
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800 hover:text-emerald-950 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Contact</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {guidelines.emergencyContacts.map((c, idx) => (
                    <div
                      key={idx}
                      className="p-3 bg-stone-50 border border-stone-200 rounded-2xl flex flex-col sm:flex-row items-center gap-2"
                    >
                      <input
                        type="text"
                        placeholder="Label (e.g. Police)"
                        value={c.label}
                        onChange={(e) => {
                          const next = [...guidelines.emergencyContacts];
                          next[idx].label = e.target.value;
                          setGuidelines({ ...guidelines, emergencyContacts: next });
                        }}
                        className="flex-1 w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                      />
                      <input
                        type="text"
                        placeholder="Phone Number"
                        value={c.phone}
                        onChange={(e) => {
                          const next = [...guidelines.emergencyContacts];
                          next[idx].phone = e.target.value;
                          setGuidelines({ ...guidelines, emergencyContacts: next });
                        }}
                        className="flex-1 w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs font-mono"
                      />
                      <input
                        type="text"
                        placeholder="Description"
                        value={c.desc || ''}
                        onChange={(e) => {
                          const next = [...guidelines.emergencyContacts];
                          next[idx].desc = e.target.value;
                          setGuidelines({ ...guidelines, emergencyContacts: next });
                        }}
                        className="flex-1 w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs text-stone-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...guidelines.emergencyContacts];
                          next.splice(idx, 1);
                          setGuidelines({ ...guidelines, emergencyContacts: next });
                        }}
                        className="p-2 text-stone-400 hover:text-rose-600 transition-colors cursor-pointer"
                        title="Delete contact"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Dynamic Safety Rule Categories */}
              <div className="bg-white border border-stone-200 rounded-3xl p-6 shadow-xs space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                    Safety Rule Categories & Requirements
                  </h2>
                  <button
                    type="button"
                    onClick={handleAddSection}
                    className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800 hover:text-emerald-950 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Category</span>
                  </button>
                </div>

                <div className="space-y-5">
                  {guidelines.sections.map((sec, secIdx) => (
                    <div
                      key={sec.id}
                      className="p-4 bg-stone-50/70 border border-stone-200 rounded-2xl space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={sec.title}
                          onChange={(e) => {
                            const next = [...guidelines.sections];
                            next[secIdx].title = e.target.value;
                            setGuidelines({ ...guidelines, sections: next });
                          }}
                          className="flex-1 px-3 py-1.5 bg-white border border-stone-200 rounded-xl text-xs font-bold text-stone-800"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveSection(secIdx)}
                          className="p-1.5 text-stone-400 hover:text-rose-600 transition-colors cursor-pointer"
                          title="Remove Category"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Items */}
                      <div className="space-y-2 pl-2">
                        {sec.items.map((item, itemIdx) => (
                          <div key={item.id} className="flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />
                            <input
                              type="text"
                              value={item.text}
                              onChange={(e) => {
                                const next = [...guidelines.sections];
                                next[secIdx].items[itemIdx].text = e.target.value;
                                setGuidelines({ ...guidelines, sections: next });
                              }}
                              className="flex-1 px-3 py-1.5 bg-white border border-stone-200 rounded-xl text-xs text-stone-700"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(secIdx, itemIdx)}
                              className="p-1 text-stone-300 hover:text-rose-500 cursor-pointer"
                              title="Remove item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}

                        <button
                          type="button"
                          onClick={() => handleAddItem(secIdx)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 mt-1 cursor-pointer pl-3"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Rule Item</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Submit CTA */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-2xl text-xs font-bold transition-all shadow-md cursor-pointer disabled:opacity-50 flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Publishing New Version...' : 'Save & Publish Version'}</span>
                </button>
              </div>
            </form>
          ) : null}
        </div>
      </SidebarLayout>
    </AdminGuard>
  );
}
