'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { resolveDefaultOperatorRoute } from '@/lib/permissions';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  updateProfile 
} from 'firebase/auth';
import { auth, db } from '@/lib/firebase/client';
import { doc, getDoc } from 'firebase/firestore';
import { 
  KeyRound, 
  Mail, 
  AlertTriangle, 
  Bike, 
  Eye, 
  EyeOff, 
  Building2, 
  User, 
  Phone, 
  GraduationCap, 
  CheckCircle2, 
  ArrowRight, 
  Sparkles, 
  RefreshCw 
} from 'lucide-react';
import { normalizeKenyanPhone, formatPhoneDisplay } from '@/lib/phoneUtils';
import PlatformLogo from '@/components/common/PlatformLogo';

function mapAuthError(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact your system administrator.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes before trying again.';
    case 'auth/network-request-failed':
      return 'Unable to reach Firebase. Check your internet connection.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in cancelled. Please complete the Google login popup.';
    default:
      return 'Authentication failed. Please try again.';
  }
}

function LoginFormContent() {
  const { 
    user, 
    userProfile, 
    isAdmin, 
    isPlatformAdmin, 
    memberships,
    membershipsLoaded,
    activeBusinessId, 
    setActiveBusinessId, 
    signInWithGoogle, 
    linkPhoneToProfile,
    loading 
  } = useAuth();
  const { hasPerm, currentBusiness, loadingBusiness } = useTenant();

  const router = useRouter();
  const searchParams = useSearchParams();

  const explicitTenant = searchParams.get('tenant');
  const reasonParam = searchParams.get('reason');
  const tenantSlug = explicitTenant || '';
  const redirectTarget = searchParams.get('redirect');
  const [tenantName, setTenantName] = useState<string | null>(null);

  // Tabs: 'signin' | 'signup'
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  // Phone Linking Modal / Flow for authenticated users without phone
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [regNumberInput, setRegNumberInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [matchFound, setMatchFound] = useState<{
    name: string;
    regNo: string;
    bookingsCount: number;
    businessId: string;
  } | null>(null);
  const [linkSubmitting, setLinkSubmitting] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const lookupTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Fetch tenant brand details if available
  useEffect(() => {
    if (!explicitTenant) return;
    const fetchTenantDetails = async () => {
      try {
        const snap = await getDoc(doc(db, 'businesses', explicitTenant));
        if (snap.exists()) {
          setTenantName(snap.data()?.name || null);
        }
      } catch (err) {
        console.error('Failed to lookup tenant:', err);
      }
    };
    fetchTenantDetails();
  }, [explicitTenant]);

  // Handle post-authentication flow and routing
  useEffect(() => {
    if (!loading && user) {
      if (isAdmin && activeBusinessId) {
        if (explicitTenant && (memberships.some((m) => m.businessId === explicitTenant) || isPlatformAdmin)) {
          setActiveBusinessId(explicitTenant);
        }
        if (loadingBusiness) return;
        const fallbackRoute = resolveDefaultOperatorRoute(hasPerm, currentBusiness, isPlatformAdmin);
        router.replace(redirectTarget || fallbackRoute);
      } else if (!isAdmin && !isPlatformAdmin) {
        if (reasonParam === 'no-access' || reasonParam === 'unauthorized') {
          setError('Your account does not currently have active staff access to this portal. Ask your station administrator for an invite link or sign in with a staff account.');
          return;
        }
        const tenant = explicitTenant || activeBusinessId || userProfile?.lastActiveBusinessId;
        if (tenant) {
          // Customer / Rider arriving from a specific station portal or with prior business activity
          if (userProfile && !userProfile.phone) {
            setShowPhoneModal(true);
            setNameInput(userProfile.displayName || user.displayName || '');
          } else if (userProfile && userProfile.phone) {
            let target = redirectTarget;
            // Never bounce customers to admin-only pages
            if (!target || target.startsWith('/admin') || target.startsWith('/dashboard') || target.startsWith('/inventory') || target.startsWith('/expenses') || target.startsWith('/reports') || target.startsWith('/analytics') || target.startsWith('/fleet') || target.startsWith('/settings')) {
              target = `/portal/${tenant}/dashboard`;
            }
            if (target === `/portal/${tenant}` || target === `/portal/${tenant}/`) {
              target = `/portal/${tenant}/dashboard`;
            }
            router.replace(target);
          }
        } else if (membershipsLoaded) {
          setError('No organization portal membership was found for this account. Request an invite link from your station owner or register a new station.');
        }
      }
    }
  }, [user, userProfile, isAdmin, isPlatformAdmin, memberships, membershipsLoaded, activeBusinessId, loading, loadingBusiness, router, explicitTenant, redirectTarget, reasonParam, setActiveBusinessId, hasPerm, currentBusiness]);

  // Handle Google Sign In
  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      console.error('Google Sign In Error:', err);
      setError(mapAuthError(err.code));
      setGoogleLoading(false);
    }
  };

  // Handle Email / Password Submit
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter both email and password.');
      return;
    }

    if (mode === 'signup' && !displayName.trim()) {
      setError('Please enter your full name.');
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      if (mode === 'signup') {
        const userCred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(userCred.user, { displayName: displayName.trim() });
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      }
    } catch (err: any) {
      console.error('Auth error:', err.code, err.message);
      setError(mapAuthError(err.code));
      setSubmitting(false);
    }
  };

  // Debounced Phone Lookup to find existing customer & bookings
  const handlePhoneChange = (val: string) => {
    setPhoneInput(val);
    setLinkError(null);
    if (lookupTimeoutRef.current) clearTimeout(lookupTimeoutRef.current);

    const norm = normalizeKenyanPhone(val);
    // Trigger search once user has entered at least 9 national digits or full number
    if (norm.nationalDigits.length >= 9 || val.trim().length >= 9) {
      setLookupLoading(true);
      lookupTimeoutRef.current = setTimeout(async () => {
        try {
          const res = await fetch(`/api/customers/lookup?phone=${encodeURIComponent(val)}&businessId=${encodeURIComponent(tenantSlug)}`);
          if (res.ok) {
            const data = await res.json();
            if (data.found && data.customer) {
              setMatchFound({
                name: data.customer.name,
                regNo: data.customer.registrationNumber || '',
                bookingsCount: data.bookingsCount || data.customer.totalRentals || 0,
                businessId: data.customer.businessId || tenantSlug,
              });
              if (data.customer.registrationNumber) {
                setRegNumberInput(data.customer.registrationNumber);
              }
              if (data.customer.name) {
                setNameInput(data.customer.name);
              }
            } else {
              setMatchFound(null);
            }
          }
        } catch (err) {
          console.error('Phone lookup failed:', err);
        } finally {
          setLookupLoading(false);
        }
      }, 350);
    } else {
      setMatchFound(null);
      setLookupLoading(false);
    }
  };

  // Submit Phone Linking
  const handleLinkPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneInput.trim()) {
      setLinkError('Please enter your phone number.');
      return;
    }

    setLinkSubmitting(true);
    setLinkError(null);

    try {
      await linkPhoneToProfile(
        phoneInput.trim(),
        regNumberInput.trim(),
        nameInput.trim() || user?.displayName || '',
        tenantSlug
      );
      setShowPhoneModal(false);
      let target = redirectTarget || `/portal/${tenantSlug}/dashboard`;
      if (target === `/portal/${tenantSlug}` || target === `/portal/${tenantSlug}/`) {
        target = `/portal/${tenantSlug}/dashboard`;
      }
      router.replace(target);
    } catch (err: any) {
      console.error('Failed to link phone:', err);
      setLinkError(err.message || 'Failed to link phone number.');
      setLinkSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F7F3]">
        <div className="w-8 h-8 border-3 border-[#087F5B] border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  const displayNameHeader = tenantName || (tenantSlug ? tenantSlug.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ') : null);

  return (
    <div className="min-h-screen flex flex-col justify-center py-12 sm:px-6 lg:px-8 bg-[#F8F7F3]">
      {/* Brand Header */}
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <div className="inline-flex items-center justify-center p-2.5 rounded-2xl bg-[#087F5B] text-white mb-4 shadow-md overflow-hidden">
          <PlatformLogo
            size="lg"
            fallbackIcon={displayNameHeader ? <Building2 className="w-8 h-8" /> : <Bike className="w-8 h-8" />}
            className="w-12 h-12 flex items-center justify-center"
          />
        </div>

        <h2 className="text-3xl font-bold tracking-tight text-stone-900 font-heading">
          {displayNameHeader || 'CycleFlow'}
        </h2>
        <p className="mt-1 text-xs text-stone-500 font-mono tracking-wider">
          Bike Rental & Micro-Mobility Portal
        </p>
      </div>

      {/* Main Card */}
      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 sm:px-10 border border-stone-200 shadow-sm rounded-2xl space-y-5">
          {/* Sign In vs Sign Up Tabs */}
          <div className="flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => { setMode('signin'); setError(null); }}
              className={`flex-1 py-2 rounded-lg transition-all cursor-pointer ${
                mode === 'signin' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('signup'); setError(null); }}
              className={`flex-1 py-2 rounded-lg transition-all cursor-pointer ${
                mode === 'signup' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-100 flex items-start gap-2 text-red-800 text-xs">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Google One-Click Button */}
          <div>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={googleLoading || submitting}
              className="w-full py-2.5 px-4 border border-stone-300 rounded-xl shadow-xs bg-white text-stone-700 font-semibold text-sm hover:bg-stone-50 active:scale-[0.99] flex items-center justify-center gap-3 transition-all cursor-pointer disabled:opacity-50"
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
              <span>{mode === 'signup' ? 'Sign up with Google' : 'Continue with Google'}</span>
            </button>
          </div>

          <div className="relative flex items-center justify-center">
            <div className="border-t border-stone-200 w-full"></div>
            <span className="bg-white px-3 text-[11px] font-mono text-stone-400 uppercase tracking-wider">
              or email
            </span>
          </div>

          {/* Email / Password Form */}
          <form className="space-y-4" onSubmit={handleSubmit} noValidate>
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">
                  Full Name *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. John Mauti"
                    className="w-full pl-9 pr-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">
                Email Address *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="your.email@gmail.com"
                  className="w-full pl-9 pr-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">
                Password *
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-10 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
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

            <button
              type="submit"
              disabled={submitting || googleLoading}
              className="w-full py-2.5 px-4 rounded-xl shadow-xs text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#087F5B] disabled:opacity-50 flex items-center justify-center cursor-pointer"
            >
              {submitting ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              ) : (
                <span>{mode === 'signup' ? 'Create Rider Account' : 'Sign In'}</span>
              )}
            </button>
          </form>

          {/* Business Sign up link */}
          <div className="pt-3 border-t border-stone-100 text-center">
            <p className="text-xs text-stone-500">
              Station owner?{' '}
              <Link href="/signup" className="font-semibold text-[#087F5B] hover:underline">
                Register a new bike rental business →
              </Link>
            </p>
          </div>
        </div>
      </div>

      {/* PHONE LINKING & BOOKING SYNC MODAL */}
      {showPhoneModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white max-w-md w-full rounded-2xl shadow-xl border border-stone-200 p-6 space-y-5 animate-in fade-in zoom-in duration-200">
            <div className="text-center space-y-1">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-[#087F5B] flex items-center justify-center mx-auto mb-2">
                <Sparkles className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-stone-900 font-heading">
                Link Your Bike Rentals
              </h3>
              <p className="text-xs text-stone-500 leading-relaxed">
                Enter your phone number to automatically link your previous bike rentals and student registration number so you don't start from scratch!
              </p>
            </div>

            {linkError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-100 text-red-800 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{linkError}</span>
              </div>
            )}

            <form onSubmit={handleLinkPhone} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">
                  Phone Number (M-Pesa / Mobile) *
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                  <input
                    type="tel"
                    required
                    value={phoneInput}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    placeholder="e.g. 0724776462"
                    className="w-full pl-9 pr-8 py-2 border border-stone-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-1 focus:ring-[#087F5B]"
                  />
                  {lookupLoading && (
                    <RefreshCw className="w-4 h-4 absolute right-3 top-3 text-[#087F5B] animate-spin" />
                  )}
                </div>
                <p className="text-[10px] text-stone-400 mt-1">
                  Supports 07..., 01..., or +254... formats.
                </p>
              </div>

              {/* Match Found Banner */}
              {matchFound && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5 text-xs text-emerald-900 animate-in fade-in">
                  <div className="flex items-center gap-1.5 font-bold text-[#087F5B]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Records Found in System!</span>
                  </div>
                  <p className="text-[11px]">
                    We found <strong>{matchFound.bookingsCount} previous rental{matchFound.bookingsCount === 1 ? '' : 's'}</strong> under this number.
                  </p>
                  {matchFound.regNo && (
                    <div className="text-[11px] font-mono text-emerald-800 bg-emerald-100/60 px-2 py-0.5 rounded-md inline-block">
                      Student Reg No: <strong>{matchFound.regNo}</strong>
                    </div>
                  )}
                </div>
              )}

              {/* Student Registration Number */}
              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">
                  Student / National ID Reg No. {matchFound?.regNo ? '(Auto-filled)' : ''}
                </label>
                <div className="relative">
                  <GraduationCap className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                  <input
                    type="text"
                    value={regNumberInput}
                    onChange={(e) => setRegNumberInput(e.target.value)}
                    placeholder="e.g. E12/02673/25 or National ID"
                    className="w-full pl-9 pr-3 py-2 border border-stone-300 rounded-lg text-sm font-mono uppercase focus:outline-none focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>
              </div>

              {/* Name Confirmation */}
              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">
                  Your Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-3 text-stone-400" />
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="e.g. John Mauti"
                    className="w-full pl-9 pr-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-[#087F5B]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={linkSubmitting}
                className="w-full py-2.5 bg-[#087F5B] text-white font-semibold rounded-xl text-sm hover:bg-[#075E4A] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {linkSubmitting ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : (
                  <>
                    <span>Confirm & Link Account</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F8F7F3]">
          <div className="w-8 h-8 border-3 border-[#087F5B] border-t-transparent rounded-full animate-spin"></div>
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
