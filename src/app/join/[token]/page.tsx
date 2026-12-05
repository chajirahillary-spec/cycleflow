'use client';

import { useState, useEffect, use } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { auth } from '@/lib/firebase/client';
import {
  Bike,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  User,
  Mail,
  KeyRound,
  MapPin,
  Clock,
  Sparkles,
} from 'lucide-react';
import { format } from 'date-fns';

interface PageProps {
  params: Promise<{ token: string }>;
}

export default function JoinOrganizationPage({ params }: PageProps) {
  const { token } = use(params);
  const router = useRouter();
  const { user, signInWithGoogle, refreshUserProfile, setActiveBusinessId } = useAuth();
  const { switchBusiness } = useTenant();

  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState<any | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Acceptance & Form States
  const [accepting, setAccepting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);

  // 1. Fetch public invite details
  useEffect(() => {
    if (!token) return;
    const loadInvite = async () => {
      setLoading(true);
      setFetchError(null);
      try {
        const res = await fetch(`/api/invites/${token}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load invitation.');
        }
        setInvite(data.invite);
        if (data.invite.invitedEmail) {
          setEmail(data.invite.invitedEmail);
        }
      } catch (err: any) {
        setFetchError(err.message || 'Invitation is invalid or has expired.');
      } finally {
        setLoading(false);
      }
    };
    loadInvite();
  }, [token]);

  // 2. Accept Invite Action (Executed when user is authenticated)
  const handleAcceptInvite = async () => {
    if (!user) return;
    setAccepting(true);
    setAuthError(null);

    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/invites/${token}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`,
        },
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to accept invitation.');
      }

      // Switch context & update storage + admin session cookie immediately before navigation
      setActiveBusinessId(data.businessId, { force: true });
      await switchBusiness(data.businessId);
      await refreshUserProfile();

      // AdminGuard automatically lands staff without VIEW_DASHBOARD on their first allowed workspace
      router.replace('/dashboard');
    } catch (err: any) {
      console.error('Accept invite error:', err);
      setAuthError(err.message || 'Failed to join organization.');
      setAccepting(false);
    }
  };

  // 3. Handle Google Sign-in to join
  const handleGoogleJoin = async () => {
    setAuthError(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
      // Once signed in, useEffect or next render handles accept
    } catch (err: any) {
      console.error('Google Sign In Error:', err);
      setAuthError(err.message || 'Google sign-in failed. Please try again.');
      setGoogleLoading(false);
    }
  };

  // 4. Handle Email/Password Sign-in or Registration
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setAuthError('Please enter both email and password.');
      return;
    }

    if (authMode === 'signup' && !displayName.trim()) {
      setAuthError('Please enter your full name.');
      return;
    }

    setAccepting(true);

    try {
      if (authMode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(cred.user, { displayName: displayName.trim() });
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      }
      // User will be updated in context; handleAcceptInvite will trigger
    } catch (err: any) {
      console.error('Auth error:', err);
      setAuthError(err.message || 'Authentication failed.');
      setAccepting(false);
    }
  };

  // Auto-accept if user signs in while on this page
  useEffect(() => {
    if (user && invite && !accepting && !fetchError) {
      handleAcceptInvite();
    }
  }, [user, invite]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-3 border-emerald-800 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-mono text-stone-500">Verifying invitation link...</p>
        </div>
      </div>
    );
  }

  if (fetchError || !invite) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-3xl p-8 shadow-sm text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-stone-900">Invitation Unavailable</h1>
            <p className="text-xs text-stone-600 leading-relaxed">
              {fetchError || 'This invitation could not be found or has already expired.'}
            </p>
          </div>
          <div className="pt-2">
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-stone-900 text-white text-xs font-semibold rounded-xl hover:bg-stone-800 transition-colors"
            >
              <span>Back to Cycleflow</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const roleLabels: Record<string, string> = {
    owner: 'Organization Co-Owner',
    manager: 'Station Manager',
    staff: 'Counter Staff / Cashier',
    mechanic: 'Workshop Mechanic',
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full mx-auto space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-800 text-white shadow-xs">
            <Bike className="w-6 h-6 text-emerald-200" />
          </div>
          <h2 className="text-2xl font-extrabold text-stone-900 tracking-tight">Cycleflow</h2>
        </div>

        {/* Invitation Card */}
        <div className="bg-white border border-stone-200 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="text-center space-y-3 pb-5 border-b border-stone-100">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-mono font-semibold">
              <Sparkles className="w-3 h-3" /> Team Member Invitation
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-stone-900">
              Join <span className="text-emerald-800">{invite.businessName}</span>
            </h1>
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-stone-500">
              <span className="flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-stone-400" />
                {invite.location}
              </span>
              <span>•</span>
              <span className="font-semibold text-emerald-900 bg-emerald-100/70 px-2 py-0.5 rounded">
                {roleLabels[invite.role] || invite.role}
              </span>
            </div>
            <p className="text-xs text-stone-500">
              Invited by <strong className="text-stone-700">{invite.inviterName}</strong>
            </p>
          </div>

          {authError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {/* If user is already logged in */}
          {user ? (
            <div className="space-y-4 text-center">
              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 text-xs text-stone-600 space-y-1">
                <p>You are currently signed in as:</p>
                <p className="font-bold text-stone-900 font-mono">{user.email}</p>
              </div>

              {invite.invitedEmail && invite.invitedEmail.toLowerCase() !== user.email?.toLowerCase() && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs text-left">
                  ⚠️ Note: This invitation was designated for{' '}
                  <strong className="font-mono">{invite.invitedEmail}</strong>.
                </div>
              )}

              <button
                onClick={handleAcceptInvite}
                disabled={accepting}
                className="w-full py-3.5 px-4 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-sm font-bold shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {accepting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Joining {invite.businessName}...</span>
                  </>
                ) : (
                  <>
                    <span>Accept & Enter Dashboard</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          ) : (
            /* If user is NOT logged in: Provide direct Google or Email Auth */
            <div className="space-y-5">
              {/* Google Sign-in Button */}
              <button
                type="button"
                onClick={handleGoogleJoin}
                disabled={googleLoading || accepting}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-white hover:bg-stone-50 text-stone-700 border border-stone-300 rounded-xl text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {googleLoading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-emerald-800" />
                    <span>Connecting Google...</span>
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path
                        fill="#4285F4"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                      />
                    </svg>
                    <span>Continue with Google</span>
                  </>
                )}
              </button>

              <div className="relative flex items-center justify-center">
                <div className="border-t border-stone-200 w-full" />
                <span className="bg-white px-3 text-[11px] text-stone-400 uppercase font-mono tracking-wider shrink-0">
                  Or with email
                </span>
              </div>

              {/* Tabs: Sign Up vs Sign In */}
              <div className="flex rounded-xl bg-stone-100 p-1 text-xs font-semibold text-stone-600">
                <button
                  type="button"
                  onClick={() => setAuthMode('signup')}
                  className={`flex-1 py-1.5 rounded-lg transition-all ${
                    authMode === 'signup' ? 'bg-white text-stone-900 shadow-xs' : 'hover:text-stone-900'
                  }`}
                >
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('signin')}
                  className={`flex-1 py-1.5 rounded-lg transition-all ${
                    authMode === 'signin' ? 'bg-white text-stone-900 shadow-xs' : 'hover:text-stone-900'
                  }`}
                >
                  Sign In
                </button>
              </div>

              <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                {authMode === 'signup' && (
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Your Full Name *
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-stone-400 absolute left-3 top-3" />
                      <input
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
                        placeholder="Alex Kimani"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Email Address *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-stone-400 absolute left-3 top-3" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
                      placeholder="alex@example.com"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Password *
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-stone-400 absolute left-3 top-3" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={accepting}
                  className="w-full py-3 px-4 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-xs sm:text-sm font-bold shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 pt-2"
                >
                  {accepting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Joining {invite.businessName}...</span>
                    </>
                  ) : (
                    <>
                      <span>{authMode === 'signup' ? 'Sign Up & Join' : 'Sign In & Join'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
