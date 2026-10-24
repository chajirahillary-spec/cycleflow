'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { 
  User, 
  Phone, 
  GraduationCap, 
  Mail, 
  Award, 
  Gift, 
  Wallet, 
  CalendarCheck, 
  CheckCircle2, 
  AlertTriangle, 
  RefreshCw, 
  ArrowRight, 
  Sparkles, 
  ShieldCheck, 
  Save, 
  Bike 
} from 'lucide-react';
import { normalizeKenyanPhone, formatPhoneDisplay } from '@/lib/phoneUtils';

interface StatsState {
  totalRentals: number;
  totalSpent: number;
  loyaltyPoints: number;
  walletBalance: number;
  tier: string;
}

export default function CustomerProfilePage() {
  const params = useParams();
  const slug = params.slug as string;
  const router = useRouter();
  const { user, userProfile, linkPhoneToProfile, refreshUserProfile, loading: authLoading } = useAuth();
  const { showSuccess, showError } = useToast();

  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [saving, setSaving] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [matchedRecord, setMatchedRecord] = useState<{
    name: string;
    regNo: string;
    bookingsCount: number;
    businessId: string;
  } | null>(null);

  const [stats, setStats] = useState<StatsState>({
    totalRentals: 0,
    totalSpent: 0,
    loyaltyPoints: 0,
    walletBalance: 0,
    tier: 'Bronze',
  });

  const lookupTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Initialize form from current authenticated profile
  useEffect(() => {
    if (userProfile) {
      if (userProfile.phone) setPhone(userProfile.phone);
      if (userProfile.displayName) setName(userProfile.displayName);
      if (userProfile.registrationNumber) setRegNumber(userProfile.registrationNumber);
    } else if (user) {
      if (user.displayName) setName(user.displayName);
    }

    // Try reading customer cached stats from localStorage
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      if (saved) {
        const parsed = JSON.parse(saved);
        setStats({
          totalRentals: parsed.totalRentals || 0,
          totalSpent: parsed.totalSpent || 0,
          loyaltyPoints: parsed.points || 0,
          walletBalance: parsed.walletBalance || 0,
          tier: parsed.tier || 'Bronze',
        });
        if (!regNumber && parsed.regNum) setRegNumber(parsed.regNum);
      }
    } catch {}
  }, [userProfile, user]);

  // Load customer stats from database for linked phone or registration number
  useEffect(() => {
    const activePhone = userProfile?.phone || phone;
    const activeReg = userProfile?.registrationNumber || regNumber;
    if ((!activePhone || activePhone.length < 9) && (!activeReg || activeReg.length < 4)) return;

    const params = new URLSearchParams();
    params.set('businessId', slug);
    if (activePhone) params.set('phone', activePhone);
    if (activeReg) params.set('regNo', activeReg);

    fetch(`/api/customers/lookup?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.found && data?.customer) {
          const c = data.customer;
          const rentals = data.bookingsCount || c.totalRentals || 0;
          let calculatedTier = c.membershipTier || (rentals >= 30 ? 'Platinum' : rentals >= 15 ? 'Gold' : rentals >= 5 ? 'Silver' : 'Bronze');

          setStats({
            totalRentals: rentals,
            totalSpent: c.totalSpent || 0,
            loyaltyPoints: c.loyaltyPoints || 0,
            walletBalance: c.walletBalance || 0,
            tier: calculatedTier,
          });

          if (!regNumber && c.registrationNumber) {
            setRegNumber(c.registrationNumber);
          }
          if (!name && c.name) {
            setName(c.name);
          }
        }
      })
      .catch(() => {});
  }, [userProfile?.phone, userProfile?.registrationNumber, slug]);

  // Real-time phone lookup when user changes phone number
  const handlePhoneInputChange = (newPhone: string) => {
    setPhone(newPhone);
    if (lookupTimeoutRef.current) clearTimeout(lookupTimeoutRef.current);

    const norm = normalizeKenyanPhone(newPhone);
    if (norm.nationalDigits.length >= 9 || newPhone.trim().length >= 9) {
      setLookupLoading(true);
      lookupTimeoutRef.current = setTimeout(async () => {
        try {
          const res = await fetch(`/api/customers/lookup?phone=${encodeURIComponent(newPhone)}&businessId=${encodeURIComponent(slug)}`);
          if (res.ok) {
            const data = await res.json();
            if (data.found && data.customer) {
              setMatchedRecord({
                name: data.customer.name,
                regNo: data.customer.registrationNumber || '',
                bookingsCount: data.bookingsCount || data.customer.totalRentals || 0,
                businessId: data.customer.businessId || slug,
              });

              // Autofill registration number and name!
              if (data.customer.registrationNumber) {
                setRegNumber(data.customer.registrationNumber);
              }
              if (data.customer.name) {
                setName(data.customer.name);
              }

              const rentals = data.bookingsCount || data.customer.totalRentals || 0;
              let calculatedTier = data.customer.membershipTier || (rentals >= 30 ? 'Platinum' : rentals >= 15 ? 'Gold' : rentals >= 5 ? 'Silver' : 'Bronze');
              setStats({
                totalRentals: rentals,
                totalSpent: data.customer.totalSpent || 0,
                loyaltyPoints: data.customer.loyaltyPoints || 0,
                walletBalance: data.customer.walletBalance || 0,
                tier: calculatedTier,
              });
            } else {
              setMatchedRecord(null);
            }
          }
        } catch (err) {
          console.error('Lookup failed:', err);
        } finally {
          setLookupLoading(false);
        }
      }, 350);
    } else {
      setMatchedRecord(null);
      setLookupLoading(false);
    }
  };

  // Real-time registration number lookup when user types university reg number
  const handleRegNumberInputChange = (newReg: string) => {
    setRegNumber(newReg);
    if (lookupTimeoutRef.current) clearTimeout(lookupTimeoutRef.current);

    const clean = newReg.trim();
    if (clean.length >= 4) {
      setLookupLoading(true);
      lookupTimeoutRef.current = setTimeout(async () => {
        try {
          const res = await fetch(`/api/customers/lookup?regNo=${encodeURIComponent(clean)}&businessId=${encodeURIComponent(slug)}`);
          if (res.ok) {
            const data = await res.json();
            if (data.found && data.customer) {
              setMatchedRecord({
                name: data.customer.name,
                regNo: data.customer.registrationNumber || clean,
                bookingsCount: data.bookingsCount || data.customer.totalRentals || 0,
                businessId: data.customer.businessId || slug,
              });

              if (!phone && data.customer.phone) {
                setPhone(data.customer.phone);
              }
              if (!name && data.customer.name) {
                setName(data.customer.name);
              }

              const rentals = data.bookingsCount || data.customer.totalRentals || 0;
              let calculatedTier = data.customer.membershipTier || (rentals >= 30 ? 'Platinum' : rentals >= 15 ? 'Gold' : rentals >= 5 ? 'Silver' : 'Bronze');
              setStats({
                totalRentals: rentals,
                totalSpent: data.customer.totalSpent || 0,
                loyaltyPoints: data.customer.loyaltyPoints || 0,
                walletBalance: data.customer.walletBalance || 0,
                tier: calculatedTier,
              });
            }
          }
        } catch (err) {
          console.error('Registration number lookup failed:', err);
        } finally {
          setLookupLoading(false);
        }
      }, 350);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      showError('Please sign in to update your profile.');
      return;
    }

    if (!phone.trim()) {
      showError('Please enter a valid phone number.');
      return;
    }

    setSaving(true);
    try {
      await linkPhoneToProfile(phone.trim(), regNumber.trim(), name.trim(), slug);
      await refreshUserProfile();
      showSuccess('Profile and phone records updated successfully!');
      setMatchedRecord(null);
    } catch (err: any) {
      showError(err.message || 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center">
        <div className="w-8 h-8 border-3 border-[#087F5B] border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-md mx-auto py-16 px-4 text-center space-y-5">
        <div className="w-16 h-16 rounded-3xl bg-emerald-100 text-[#087F5B] flex items-center justify-center mx-auto shadow-sm">
          <User className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold font-heading text-stone-900">
          Sign In to Access Your Profile
        </h2>
        <p className="text-xs text-stone-500 leading-relaxed">
          Sign in with Google to view your student details, loyalty PedalPoints balance, digital wallet, and complete ride history.
        </p>
        <Link
          href={`/login?tenant=${slug}&redirect=/portal/${slug}/profile`}
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#087F5B] text-white font-semibold text-sm hover:bg-[#075E4A] transition-colors shadow-sm"
        >
          <span>Sign In / Register</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  const isPhoneLinked = Boolean(userProfile?.phone);

  return (
    <div className="max-w-3xl mx-auto py-8 px-4 sm:px-6 space-y-6">
      {/* Profile Header Card */}
      <div className="bg-white border border-stone-200 rounded-3xl p-6 sm:p-8 shadow-xs relative overflow-hidden">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={name || 'Rider'}
                className="w-16 h-16 rounded-2xl object-cover border-2 border-emerald-500 shadow-sm"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-[#087F5B] text-white font-bold text-2xl flex items-center justify-center shadow-sm">
                {(name || user.email || 'R').charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold font-heading text-stone-900">
                  {name || user.displayName || 'CycleFlow Rider'}
                </h1>
                <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-full bg-emerald-100 text-[#087F5B] border border-emerald-200">
                  {stats.tier} Member
                </span>
              </div>
              <p className="text-xs text-stone-500 flex items-center gap-1.5 mt-1">
                <Mail className="w-3.5 h-3.5 text-stone-400" />
                <span>{user.email}</span>
              </p>
            </div>
          </div>

          <Link
            href={`/portal/${slug}/bookings`}
            className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <CalendarCheck className="w-4 h-4 text-[#087F5B]" />
            <span>My Bookings</span>
          </Link>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-stone-100">
          <div className="bg-stone-50 rounded-2xl p-3 text-center border border-stone-200/60">
            <p className="text-[10px] uppercase font-mono text-stone-400 font-semibold">Total Rides</p>
            <p className="text-lg font-bold text-stone-900 mt-0.5">{stats.totalRentals}</p>
          </div>
          <div className="bg-stone-50 rounded-2xl p-3 text-center border border-stone-200/60">
            <p className="text-[10px] uppercase font-mono text-stone-400 font-semibold">PedalPoints</p>
            <p className="text-lg font-bold text-[#087F5B] mt-0.5">{stats.loyaltyPoints.toLocaleString()}</p>
          </div>
          <div className="bg-stone-50 rounded-2xl p-3 text-center border border-stone-200/60">
            <p className="text-[10px] uppercase font-mono text-stone-400 font-semibold">Wallet</p>
            <p className="text-lg font-bold text-stone-900 mt-0.5">KES {stats.walletBalance}</p>
          </div>
          <div className="bg-stone-50 rounded-2xl p-3 text-center border border-stone-200/60">
            <p className="text-[10px] uppercase font-mono text-stone-400 font-semibold">Tier Level</p>
            <p className="text-lg font-bold text-amber-600 mt-0.5">{stats.tier}</p>
          </div>
        </div>
      </div>

      {/* Account Details & Autofill Form */}
      <div className="bg-white border border-stone-200 rounded-3xl p-6 sm:p-8 shadow-xs space-y-6">
        <div>
          <h2 className="text-lg font-bold font-heading text-stone-900">
            Student & Rider Details
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Keep your phone number and student registration number up to date to guarantee all your rentals are linked to your profile.
          </p>
        </div>

        {/* Real-time Match Banner */}
        {matchedRecord && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-1.5 animate-in fade-in">
            <div className="flex items-center gap-2 font-bold text-[#087F5B]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Historical Records Detected!</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              We found <strong>{matchedRecord.bookingsCount} previous rentals</strong> in our database matching this phone number.
              {matchedRecord.regNo && (
                <> Student ID <strong>{matchedRecord.regNo}</strong> and Name have been auto-filled below!</>
              )}
            </p>
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="space-y-5">
          {/* Phone Number with Real-Time Lookup */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-stone-700">
                Phone Number (M-Pesa / Mobile) *
              </label>
              {isPhoneLinked && (
                <span className="text-[10px] font-semibold text-[#087F5B] flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Linked to Account</span>
                </span>
              )}
            </div>
            <div className="relative">
              <Phone className="w-4 h-4 absolute left-3.5 top-3.5 text-stone-400" />
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => handlePhoneInputChange(e.target.value)}
                placeholder="e.g. 0724776462"
                className="w-full pl-10 pr-10 py-2.5 border border-stone-300 rounded-xl text-sm font-mono focus:outline-none focus:ring-1 focus:ring-[#087F5B]"
              />
              {lookupLoading && (
                <RefreshCw className="w-4 h-4 absolute right-3.5 top-3.5 text-[#087F5B] animate-spin" />
              )}
            </div>
            <p className="text-[10px] text-stone-400 mt-1">
              Typing an existing phone number automatically discovers your past bookings and student registration number.
            </p>
          </div>

          {/* Student Registration Number */}
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Student / College Registration Number {matchedRecord?.regNo ? '(Auto-filled)' : ''}
            </label>
            <div className="relative">
              <GraduationCap className="w-4 h-4 absolute left-3.5 top-3.5 text-stone-400" />
              <input
                type="text"
                value={regNumber}
                onChange={(e) => handleRegNumberInputChange(e.target.value)}
                placeholder="e.g. E12/02673/25 or National ID"
                className="w-full pl-10 pr-4 py-2.5 border border-stone-300 rounded-xl text-sm font-mono uppercase focus:outline-none focus:ring-1 focus:ring-[#087F5B]"
              />
            </div>
            <p className="text-[10px] text-stone-400 mt-1">
              Used to verify student identity and apply campus-discounted rates.
            </p>
          </div>

          {/* Full Name */}
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Full Name
            </label>
            <div className="relative">
              <User className="w-4 h-4 absolute left-3.5 top-3.5 text-stone-400" />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. John Mauti"
                className="w-full pl-10 pr-4 py-2.5 border border-stone-300 rounded-xl text-sm focus:outline-none focus:ring-1 focus:ring-[#087F5B]"
              />
            </div>
          </div>

          {/* Save Button */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto px-6 py-2.5 bg-[#087F5B] text-white font-semibold rounded-xl text-sm hover:bg-[#075E4A] transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
            >
              {saving ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save & Sync Profile</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
