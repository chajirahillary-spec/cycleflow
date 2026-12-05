'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import AdminGuard from '@/components/layout/AdminGuard';
import { 
  Building2, 
  Sparkles, 
  ArrowRight, 
  Check, 
  AlertCircle, 
  MapPin, 
  DollarSign, 
  Bike as BikeIcon, 
  Compass, 
  RefreshCw 
} from 'lucide-react';

export default function OnboardingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { switchBusiness } = useTenant();

  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [codePrefix, setCodePrefix] = useState('');
  const [location, setLocation] = useState('');
  const [phone, setPhone] = useState('');
  const [currency, setCurrency] = useState('KES');
  const [timezone, setTimezone] = useState('Africa/Nairobi');
  const [hourlyRate, setHourlyRate] = useState(60);
  const [dailyRate, setDailyRate] = useState(300);
  const [billingModel, setBillingModel] = useState<'exact' | 'round_half_hour' | 'round_hour'>('exact');

  const handleNameChange = (val: string) => {
    setName(val);
    if (!slug || slug === name.toLowerCase().replace(/[^a-z0-9]/g, '-')) {
      const generatedSlug = val.toLowerCase().trim().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
      setSlug(generatedSlug);
    }
    if (!codePrefix || codePrefix === name.slice(0, 2).toUpperCase()) {
      const words = val.trim().split(' ');
      const prefix = (words.length > 1 ? words.map(w => w[0]).join('') : val.slice(0, 2)).toUpperCase();
      setCodePrefix(prefix.slice(0, 3));
    }
  };

  const handleFinish = async () => {
    if (!user) return;
    setSubmitting(true);
    setError(null);

    try {
      const token = await user.getIdToken();
      const payload = {
        name,
        slug,
        codePrefix,
        location,
        phone,
        email: user.email,
        currency,
        timezone,
        settings: {
          pricing: {
            hourlyRate: Number(hourlyRate) || 60,
            dailyRate: Number(dailyRate) || 300,
            billingModel,
          },
          rental: {
            defaultLocation: location || 'Main Station',
            defaultCondition: 'Excellent',
          },
        },
      };

      const res = await fetch('/api/businesses', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to create organization.');
      }

      const data = await res.json();
      switchBusiness(data.businessId);
      router.push('/settings?onboarding=pending');
    } catch (err: any) {
      console.error('Onboarding failed:', err);
      setError(err.message || 'Failed to set up organization.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminGuard requiredRole="owner">
      <div className="min-h-screen bg-[#F8F7F3] flex flex-col justify-center py-12 sm:px-6 lg:px-8">
        <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-[#087F5B] text-white shadow-md mb-4">
            <Compass className="w-6 h-6" />
          </div>
          <h2 className="text-2xl font-bold text-stone-900 font-heading">
            Welcome to CycleFlow
          </h2>
          <p className="text-xs text-stone-500 font-mono mt-1">
            Set up your bike rental organization in just 3 quick steps.
          </p>

          {/* Stepper Dots */}
          <div className="flex items-center justify-center gap-2 mt-6">
            <div className={`w-8 h-1.5 rounded-full transition-colors ${step >= 1 ? 'bg-[#087F5B]' : 'bg-stone-200'}`}></div>
            <div className={`w-8 h-1.5 rounded-full transition-colors ${step >= 2 ? 'bg-[#087F5B]' : 'bg-stone-200'}`}></div>
            <div className={`w-8 h-1.5 rounded-full transition-colors ${step >= 3 ? 'bg-[#087F5B]' : 'bg-stone-200'}`}></div>
          </div>
        </div>

        <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-lg">
          <div className="bg-white py-8 px-6 sm:px-10 border border-stone-200 rounded-2xl shadow-sm space-y-6">
            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-100 text-red-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* STEP 1: Organization Identity */}
            {step === 1 && (
              <div className="space-y-4">
                <div className="border-b border-stone-100 pb-3">
                  <h3 className="text-sm font-bold text-stone-900">Step 1: Business Identity</h3>
                  <p className="text-xs text-stone-400">Tell us the name and location of your bike rental fleet.</p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Business / Brand Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="e.g. Lake Bikes & Rentals"
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Business Slug *</label>
                    <input
                      type="text"
                      required
                      value={slug}
                      onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                      placeholder="lake-bikes"
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono focus:ring-1 focus:ring-[#087F5B]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Bike Code Prefix *</label>
                    <input
                      type="text"
                      required
                      maxLength={4}
                      value={codePrefix}
                      onChange={(e) => setCodePrefix(e.target.value.toUpperCase())}
                      placeholder="LB"
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono uppercase focus:ring-1 focus:ring-[#087F5B]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Primary Station Location *</label>
                  <input
                    type="text"
                    required
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Main Park Entrance"
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>

                <button
                  type="button"
                  disabled={!name || !slug || !codePrefix || !location}
                  onClick={() => setStep(2)}
                  className="w-full py-2.5 bg-[#087F5B] text-white font-semibold rounded-lg text-sm hover:bg-[#075E4A] transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer mt-4"
                >
                  Continue <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* STEP 2: Regional Preferences */}
            {step === 2 && (
              <div className="space-y-4">
                <div className="border-b border-stone-100 pb-3">
                  <h3 className="text-sm font-bold text-stone-900">Step 2: Regional Preferences</h3>
                  <p className="text-xs text-stone-400">Configure currency and contact details for rental receipts.</p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Operating Currency</label>
                    <select
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white focus:ring-1 focus:ring-[#087F5B]"
                    >
                      <option value="KES">KES (Kenyan Shilling)</option>
                      <option value="USD">USD (US Dollar)</option>
                      <option value="EUR">EUR (Euro)</option>
                      <option value="GBP">GBP (British Pound)</option>
                      <option value="UGX">UGX (Ugandan Shilling)</option>
                      <option value="TZS">TZS (Tanzanian Shilling)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Timezone</label>
                    <select
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white focus:ring-1 focus:ring-[#087F5B]"
                    >
                      <option value="Africa/Nairobi">Africa/Nairobi (EAT)</option>
                      <option value="UTC">UTC</option>
                      <option value="Africa/Johannesburg">Africa/Johannesburg</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Station Contact Phone</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0712345678"
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="w-1/3 py-2.5 border border-stone-200 text-stone-600 font-semibold rounded-lg text-sm hover:bg-stone-50 transition-colors cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="w-2/3 py-2.5 bg-[#087F5B] text-white font-semibold rounded-lg text-sm hover:bg-[#075E4A] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    Continue <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: Pricing & Rates */}
            {step === 3 && (
              <div className="space-y-4">
                <div className="border-b border-stone-100 pb-3">
                  <h3 className="text-sm font-bold text-stone-900">Step 3: Pricing & Billing Policy</h3>
                  <p className="text-xs text-stone-400">Set default hourly and daily rental rates for new bikes.</p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Hourly Rate ({currency})</label>
                    <input
                      type="number"
                      min="0"
                      value={hourlyRate}
                      onChange={(e) => setHourlyRate(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono focus:ring-1 focus:ring-[#087F5B]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Daily Rate ({currency})</label>
                    <input
                      type="number"
                      min="0"
                      value={dailyRate}
                      onChange={(e) => setDailyRate(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono focus:ring-1 focus:ring-[#087F5B]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Billing Calculation Model</label>
                  <select
                    value={billingModel}
                    onChange={(e) => setBillingModel(e.target.value as any)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white focus:ring-1 focus:ring-[#087F5B]"
                  >
                    <option value="exact">Exact Minutes (e.g. 45 min = 0.75 hrs)</option>
                    <option value="round_half_hour">Round to Nearest 30 Mins</option>
                    <option value="round_hour">Round Up to Full Hour</option>
                  </select>
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    disabled={submitting}
                    className="w-1/3 py-2.5 border border-stone-200 text-stone-600 font-semibold rounded-lg text-sm hover:bg-stone-50 transition-colors cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleFinish}
                    className="w-2/3 py-2.5 bg-[#087F5B] text-white font-semibold rounded-lg text-sm hover:bg-[#075E4A] transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" /> Launching...
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" /> Launch Organization
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </AdminGuard>
  );
}
