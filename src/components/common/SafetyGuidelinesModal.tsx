'use client';

import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Users,
  Volume2,
  Heart,
  X,
  Check,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { SafetyGuidelinesDoc } from '@/lib/types';

interface SafetyGuidelinesModalProps {
  isOpen: boolean;
  slug: string;
  onClose: () => void;
  onAcknowledge: (version: number) => void;
  actionButtonText?: string;
}

const ICON_MAP: Record<string, any> = {
  ShieldCheck,
  Users,
  Volume2,
  Heart,
};

export default function SafetyGuidelinesModal({
  isOpen,
  slug,
  onClose,
  onAcknowledge,
  actionButtonText = 'I Agree & Acknowledge Safety Rules',
}: SafetyGuidelinesModalProps) {
  const [guidelines, setGuidelines] = useState<SafetyGuidelinesDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasAgreed, setHasAgreed] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setHasAgreed(false);
      fetchGuidelines();
    }
  }, [isOpen, slug]);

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

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-hidden">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col relative z-10 animate-in fade-in zoom-in-95 duration-200 overflow-hidden border border-stone-200">
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between bg-stone-50/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-stone-900 font-heading">
                Safety Guidelines & Code
              </h2>
              {guidelines && (
                <p className="text-[10px] text-emerald-800 font-mono">
                  Official Version {guidelines.version} • Required Acknowledgement
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-200 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 custom-scrollbar">
          {loading ? (
            <div className="py-16 text-center">
              <RefreshCw className="w-6 h-6 animate-spin text-emerald-700 mx-auto mb-2" />
              <p className="text-xs text-stone-500 font-medium">Loading station safety guidelines...</p>
            </div>
          ) : error ? (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : guidelines ? (
            <div className="space-y-4">
              <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl">
                <p className="text-xs font-semibold text-emerald-950">{guidelines.title}</p>
                <p className="text-[11px] text-emerald-800 mt-1 leading-relaxed">
                  {guidelines.summary}
                </p>
              </div>

              {/* Sections from Firestore */}
              <div className="space-y-3">
                {guidelines.sections.map((sec) => {
                  const Icon = ICON_MAP[sec.icon || 'ShieldCheck'] || ShieldCheck;
                  return (
                    <div
                      key={sec.id}
                      className="p-3.5 bg-stone-50 border border-stone-200/80 rounded-2xl space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-emerald-700 shrink-0" />
                        <h3 className="text-xs font-bold text-stone-800 uppercase tracking-wider">
                          {sec.title}
                        </h3>
                      </div>
                      <ul className="space-y-1.5 pl-5 list-disc text-xs text-stone-600 leading-relaxed">
                        {sec.items.map((it) => (
                          <li key={it.id}>{it.text}</li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>

              {/* Agreement Checkbox */}
              <div className="pt-2">
                <label className="flex items-start gap-2.5 p-3.5 border border-stone-200 rounded-2xl bg-stone-50 hover:bg-emerald-50/40 transition-colors cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hasAgreed}
                    onChange={(e) => setHasAgreed(e.target.checked)}
                    className="w-4 h-4 text-emerald-700 border-stone-300 rounded focus:ring-emerald-600 mt-0.5"
                  />
                  <div className="text-xs text-stone-700">
                    <span className="font-semibold block text-stone-900">
                      I have read and agree to follow all safety rules (v{guidelines.version})
                    </span>
                    <span className="text-[11px] text-stone-500">
                      I understand that wearing a helmet is mandatory and I will follow road formation guidelines.
                    </span>
                  </div>
                </label>
              </div>
            </div>
          ) : null}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-stone-100 bg-stone-50 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-stone-600 hover:text-stone-900 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!hasAgreed || !guidelines}
            onClick={() => {
              if (guidelines) {
                onAcknowledge(guidelines.version);
              }
            }}
            className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{actionButtonText}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
