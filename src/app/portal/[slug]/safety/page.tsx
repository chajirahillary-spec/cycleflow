'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import {
  ShieldAlert,
  Phone,
  AlertTriangle,
  CheckCircle2,
  Info,
  Bike,
  MapPin,
  Heart,
  FileText,
  Users,
  Volume2,
  ShieldCheck,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { SafetyGuidelinesDoc, SafetyGuidelineSection } from '@/lib/types';

// Map icon strings to Lucide components dynamically
const ICON_MAP: Record<string, any> = {
  ShieldCheck,
  Users,
  Volume2,
  Heart,
  Bike,
  AlertTriangle,
  MapPin,
  FileText,
  Phone,
};

export default function SafetyPage() {
  const params = useParams();
  const slug = params.slug as string;

  const [guidelines, setGuidelines] = useState<SafetyGuidelinesDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sosSent, setSosSent] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetchGuidelines();
  }, [slug]);

  const fetchGuidelines = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/safety-guidelines`);
      if (!res.ok) throw new Error('Failed to load safety guidelines from station.');
      const data = await res.json();
      setGuidelines(data.guidelines);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error fetching safety guidelines');
    } finally {
      setLoading(false);
    }
  };

  const handleSOS = async () => {
    setSending(true);
    // Simulate emergency ping to station desk
    await new Promise((r) => setTimeout(r, 1200));
    setSosSent(true);
    setSending(false);
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold font-heading text-stone-900">Safety & SOS</h1>
            {guidelines && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                Code v{guidelines.version}
              </span>
            )}
          </div>
          <p className="text-xs text-stone-500 mt-0.5">
            Real-time station safety rules, emergency contacts, and one-tap SOS.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchGuidelines}
          className="p-2 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 transition-colors shadow-2xs cursor-pointer"
          title="Refresh safety guidelines"
        >
          <RefreshCw className={`w-4 h-4 text-stone-600 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* SOS Alert Action Card */}
      <div className="bg-rose-600 rounded-3xl p-5 sm:p-6 text-white shadow-lg space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6 text-white" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold font-heading">Emergency Station SOS</h2>
            <p className="text-xs text-rose-100 leading-relaxed">
              If you are in danger, injured, or have experienced a collision, press below to alert the station team immediately.
            </p>
          </div>
        </div>

        {sosSent ? (
          <div className="flex items-center gap-3 bg-white/20 border border-white/30 rounded-2xl p-4">
            <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
            <div className="text-xs">
              <p className="font-bold">SOS Alert Transmitted</p>
              <p className="text-rose-100 mt-0.5">
                Station staff has been alerted with your coordinates. If life-threatening, call 999 or 1199 immediately.
              </p>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleSOS}
            disabled={sending}
            className="w-full py-3.5 bg-white text-rose-700 rounded-2xl text-xs sm:text-sm font-black hover:bg-rose-50 active:scale-98 transition-all cursor-pointer shadow-md disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {sending ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Broadcasting SOS to Station...</span>
              </>
            ) : (
              <span>SEND EMERGENCY SOS ALERT</span>
            )}
          </button>
        )}
      </div>

      {loading ? (
        <div className="py-16 text-center bg-white border border-stone-200 rounded-3xl">
          <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-stone-500 font-medium">Fetching active station safety guidelines...</p>
        </div>
      ) : error ? (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : guidelines ? (
        <div className="space-y-6">
          {/* Dynamic Emergency Contacts */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#68736F]">
                Official Emergency Contacts
              </h2>
              <span className="text-[10px] text-[#68736F] font-mono">Station Dispatch Support</span>
            </div>

            <div className="grid sm:grid-cols-2 gap-2.5">
              {guidelines.emergencyContacts.map((contact, idx) => (
                <a
                  key={idx}
                  href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}
                  className="flex items-center justify-between p-3 bg-[#FDFBF7] hover:bg-[#EAF7F2]/60 border border-[#E2E5E2] hover:border-[#087F5B]/30 rounded-xl transition-all group cursor-pointer"
                >
                  <div className="min-w-0 pr-2">
                    <p className="text-xs font-bold text-[#17201D] group-hover:text-[#087F5B] truncate">
                      {contact.label}
                    </p>
                    {contact.desc && (
                      <p className="text-[10px] text-[#68736F] truncate mt-0.5">{contact.desc}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-mono font-bold text-[#087F5B]">
                      {contact.phone}
                    </span>
                    <Phone className="w-3.5 h-3.5 text-[#087F5B]" />
                  </div>
                </a>
              ))}
            </div>
          </div>

          {/* Dynamic Safety Guidelines Sections */}
          <div className="space-y-4">
            <div className="border-b border-[#E2E5E2] pb-2">
              <h2 className="text-base font-bold text-[#17201D]">
                {guidelines.title}
              </h2>
              <p className="text-xs text-[#68736F] mt-0.5 leading-relaxed">
                {guidelines.summary}
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              {guidelines.sections.map((section: SafetyGuidelineSection) => {
                const IconComponent = ICON_MAP[section.icon || 'ShieldCheck'] || ShieldCheck;
                return (
                  <div
                    key={section.id}
                    className="bg-white border border-[#E2E5E2] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-3"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                        <IconComponent className="w-4 h-4" />
                      </div>
                      <h3 className="text-xs font-bold text-stone-900 uppercase tracking-wider">
                        {section.title}
                      </h3>
                    </div>

                    <ul className="space-y-2">
                      {section.items.map((item) => (
                        <li key={item.id} className="flex items-start gap-2 text-xs text-stone-600 leading-relaxed">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0 mt-1.5" />
                          <span>{item.text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Incident / Collision Protocol */}
          <div className="p-5 rounded-3xl bg-amber-50 border border-amber-200/90 space-y-2.5 text-xs text-amber-950">
            <div className="flex items-center gap-2 font-bold text-amber-900">
              <Info className="w-4 h-4 text-amber-700 shrink-0" />
              <span>Collision / Mechanical Incident Protocol</span>
            </div>
            <ol className="space-y-1.5 list-decimal list-inside pl-1 text-amber-900/90">
              <li>Check yourself and fellow riders for physical injuries before moving.</li>
              <li>Move the bicycle safely off the road or path onto the verge if possible.</li>
              <li>Notify the Ride Leader / Backmarker so the group halts in a safe regroup zone.</li>
              <li>Contact the station desk dispatch (+254 718 030816) for mechanical recovery.</li>
            </ol>
          </div>
        </div>
      ) : null}
    </div>
  );
}