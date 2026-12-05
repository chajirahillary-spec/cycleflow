'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createUserWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { auth, db } from '@/lib/firebase/client';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import Link from 'next/link';
import { 
  Building2, 
  Bike, 
  Mail, 
  KeyRound, 
  User, 
  MapPin, 
  ArrowRight, 
  Check, 
  AlertTriangle, 
  Eye, 
  EyeOff, 
  DollarSign, 
  Sparkles,
  RefreshCw 
} from 'lucide-react';
import PlatformLogo from '@/components/common/PlatformLogo';

export default function SignUpPage() {
  const router = useRouter();
  const { setActiveBusinessId, signInWithGoogle } = useAuth();
  const { switchBusiness } = useTenant();

  const [accountType, setAccountType] = useState<'rider' | 'business'>('rider');
  const [googleLoading, setGoogleLoading] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1: User Account Credentials
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Step 2: Organization Identity & Defaults
  const [businessName, setBusinessName] = useState('');
  const [slug, setSlug] = useState('');
  const [codePrefix, setCodePrefix] = useState('');
  const [location, setLocation] = useState('');
  const [phone, setPhone] = useState('');
  const [currency, setCurrency] = useState('KES');
  const [timezone, setTimezone] = useState('Africa/Nairobi');
  const [hourlyRate, setHourlyRate] = useState<number>(60);
  const [dailyRate, setDailyRate] = useState<number>(300);

  const handleBusinessNameChange = (val: string) => {
    setBusinessName(val);
    if (!slug || slug === businessName.toLowerCase().replace(/[^a-z0-9]/g, '-')) {
      const generatedSlug = val.toLowerCase().trim().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-');
      setSlug(generatedSlug);
    }
    if (!codePrefix || codePrefix === businessName.slice(0, 2).toUpperCase()) {
      const words = val.trim().split(' ');
      const prefix = (words.length > 1 ? words.map(w => w[0]).join('') : val.slice(0, 2)).toUpperCase();
      setCodePrefix(prefix.slice(0, 3));
    }
  };

  const handleStep1Next = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!displayName.trim() || !trimmedEmail || !password) {
      setError('Please fill in all required account fields.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setStep(2);
  };

  const handleRegisterOrganization = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!businessName.trim() || !slug.trim() || !codePrefix.trim() || !location.trim()) {
      setError('Please fill in all required organization fields.');
      return;
    }

    setSubmitting(true);

    try {
      // 1. Create Firebase Authentication User
      const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const firebaseUser = userCredential.user;

      // 2. Update Firebase Display Name
      await updateProfile(firebaseUser, { displayName: displayName.trim() });

      // 3. Create Firestore User Profile Document
      const userDocRef = doc(db, 'users', firebaseUser.uid);
      await setDoc(userDocRef, {
        uid: firebaseUser.uid,
        email: email.trim().toLowerCase(),
        displayName: displayName.trim(),
        isPlatformAdmin: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // 4. Register the Business & Owner Membership via Server API
      const token = await firebaseUser.getIdToken();
      const payload = {
        name: businessName.trim(),
        slug: slug.trim().toLowerCase(),
        codePrefix: codePrefix.trim().toUpperCase(),
        location: location.trim(),
        phone: phone.trim(),
        email: email.trim().toLowerCase(),
        currency,
        timezone,
        settings: {
          pricing: {
            hourlyRate: Number(hourlyRate) || 60,
            dailyRate: Number(dailyRate) || 300,
            billingModel: 'exact',
          },
          rental: {
            defaultLocation: location.trim(),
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
        throw new Error(errData.error || 'Failed to initialize organization.');
      }

      const data = await res.json();
      setActiveBusinessId(data.businessId, { force: true });
      switchBusiness(data.businessId);

      // Organization starts in PENDING_APPROVAL until verified by Platform Super-Admin
      router.push('/settings?onboarding=pending');
    } catch (err: any) {
      console.error('Registration failed:', err);
      if (err.code === 'auth/email-already-in-use' || err.code === 'auth/email-already-exists') {
        setError('An account with this email already exists. Please sign in instead.');
      } else {
        setError(err.message || 'Registration failed. Please try again.');
      }
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center py-12 sm:px-6 lg:px-8 bg-[#F8F7F3]">
      {/* Header */}
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <div className="inline-flex items-center justify-center p-2.5 rounded-2xl bg-[#087F5B] text-white mb-4 shadow-md overflow-hidden">
          <PlatformLogo
            size="lg"
            fallbackIcon={<Bike className="w-8 h-8 text-white" />}
            className="w-12 h-12 flex items-center justify-center"
          />
        </div>
        <h2 className="text-3xl font-bold tracking-tight text-stone-900 font-heading">
          Get Started on CycleFlow
        </h2>
        <p className="mt-1 text-xs text-stone-500 font-mono tracking-wider">
          Register your bike rental business & launch your fleet operations
        </p>

        {/* Step Indicator (only shown for business onboarding) */}
        {accountType === 'business' && (
          <div className="flex items-center justify-center gap-3 mt-4">
            <span className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border ${
              step === 1 ? 'bg-emerald-50 text-[#087F5B] border-emerald-200' : 'bg-white text-stone-400 border-stone-200'
            }`}>
              <span className="w-4 h-4 rounded-full bg-[#087F5B] text-white text-[10px] flex items-center justify-center">1</span>
              Admin Account
            </span>
            <span className="text-stone-300">→</span>
            <span className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border ${
              step === 2 ? 'bg-emerald-50 text-[#087F5B] border-emerald-200' : 'bg-white text-stone-400 border-stone-200'
            }`}>
              <span className="w-4 h-4 rounded-full bg-[#087F5B] text-white text-[10px] flex items-center justify-center">2</span>
              Organization Fleet
            </span>
          </div>
        )}
      </div>

      {/* Card */}
      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-lg">
        <div className="bg-white py-8 px-6 sm:px-10 border border-stone-200 shadow-sm rounded-2xl">
          {/* Account Type Toggle */}
          <div className="flex rounded-xl bg-stone-100 p-1 text-xs font-semibold mb-6">
            <button
              type="button"
              onClick={() => { setAccountType('rider'); setError(null); }}
              className={`flex-1 py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                accountType === 'rider' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Rider / Student Account</span>
            </button>
            <button
              type="button"
              onClick={() => { setAccountType('business'); setError(null); }}
              className={`flex-1 py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                accountType === 'business' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Fleet Business</span>
            </button>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-100 flex items-start gap-2 text-red-800 text-xs">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* RIDER ACCOUNT OPTION */}
          {accountType === 'rider' && (
            <div className="space-y-5 text-center">
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-100 text-emerald-900 text-xs text-left space-y-1">
                <p className="font-semibold text-emerald-800 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#087F5B]" />
                  <span>Looking to rent bikes or view your rides?</span>
                </p>
                <p className="text-[11px] text-stone-600 leading-relaxed">
                  Sign in or create your rider account with Google to automatically sync all your previous bookings, student ID, and PedalPoints!
                </p>
              </div>

              <div>
                <button
                  type="button"
                  onClick={async () => {
                    setError(null);
                    setGoogleLoading(true);
                    try {
                      await signInWithGoogle();
                      router.push('/login');
                    } catch (err: any) {
                      setError(err.message || 'Google sign-in failed');
                      setGoogleLoading(false);
                    }
                  }}
                  disabled={googleLoading}
                  className="w-full py-3 px-4 border border-stone-300 rounded-xl shadow-xs bg-white text-stone-700 font-semibold text-sm hover:bg-stone-50 active:scale-[0.99] flex items-center justify-center gap-3 transition-all cursor-pointer disabled:opacity-50"
                >
                  {googleLoading ? (
                    <div className="w-4 h-4 border-2 border-[#087F5B] border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                    </svg>
                  )}
                  <span>Sign Up with Google (Instant)</span>
                </button>
              </div>

              <div className="pt-2 text-center">
                <p className="text-xs text-stone-500">
                  Prefer email or already have an account?{' '}
                  <Link href="/login" className="font-semibold text-[#087F5B] hover:underline">
                    Go to Login Page →
                  </Link>
                </p>
              </div>
            </div>
          )}

          {/* STEP 1: Account Credentials (Business) */}
          {accountType === 'business' && step === 1 && (
            <form onSubmit={handleStep1Next} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Your Full Name *</label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Sarah Kimani"
                    className="w-full pl-9 pr-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Email Address *</label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="sarah@organization.com"
                    className="w-full pl-9 pr-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Password *</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full pl-9 pr-10 py-2 border border-stone-300 rounded-lg text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-stone-400 hover:text-stone-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Confirm Password *</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full pl-9 pr-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-[#087F5B] text-white font-semibold rounded-lg text-sm hover:bg-[#075E4A] transition-colors flex items-center justify-center gap-2 cursor-pointer mt-5"
              >
                Continue to Organization Setup <ArrowRight className="w-4 h-4" />
              </button>

              <div className="text-center pt-2">
                <p className="text-xs text-stone-500">
                  Already have an organization?{' '}
                  <Link href="/login" className="font-semibold text-[#087F5B] hover:underline">
                    Sign in here
                  </Link>
                </p>
              </div>
            </form>
          )}

          {/* STEP 2: Organization Setup */}
          {accountType === 'business' && step === 2 && (
            <form onSubmit={handleRegisterOrganization} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Business / Brand Name *</label>
                <div className="relative">
                  <Building2 className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                  <input
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => handleBusinessNameChange(e.target.value)}
                    placeholder="e.g. Coastal Wheels Rentals"
                    className="w-full pl-9 pr-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Slug Identifier *</label>
                  <input
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                    placeholder="coastal-wheels"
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
                    placeholder="CW"
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono uppercase focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Primary Station Location *</label>
                <div className="relative">
                  <MapPin className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                  <input
                    type="text"
                    required
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Diani Beach Entrance"
                    className="w-full pl-9 pr-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Contact Phone</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0712345678"
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Currency</label>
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
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Default Hourly Rate ({currency})</label>
                  <input
                    type="number"
                    min="0"
                    value={hourlyRate}
                    onChange={(e) => setHourlyRate(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Default Daily Rate ({currency})</label>
                  <input
                    type="number"
                    min="0"
                    value={dailyRate}
                    onChange={(e) => setDailyRate(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-mono focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  disabled={submitting}
                  className="w-1/3 py-2.5 border border-stone-200 text-stone-600 font-semibold rounded-lg text-sm hover:bg-stone-50 transition-colors cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-2/3 py-2.5 bg-[#087F5B] text-white font-semibold rounded-lg text-sm hover:bg-[#075E4A] transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                >
                  {submitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" /> Launching...
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" /> Launch Platform
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
