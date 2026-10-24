'use client';

import React from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Wallet,
  Sparkles,
  Zap,
  ShieldCheck,
  CreditCard,
  ArrowRight,
  Bike,
  Clock,
} from 'lucide-react';

export default function WalletComingSoonPage() {
  const params = useParams();
  const slug = params.slug as string;
  const router = useRouter();

  return (
    <div className="max-w-2xl mx-auto py-12 px-4 space-y-8">
      {/* Header Badge */}
      <div className="text-center space-y-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 text-xs font-bold border border-emerald-200">
          <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
          <span>Feature In Development</span>
        </div>

        <div className="w-20 h-20 bg-stone-900 text-white rounded-3xl flex items-center justify-center mx-auto shadow-md">
          <Wallet className="w-10 h-10 text-emerald-400" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold font-heading text-stone-900 tracking-tight">
            Cycleflow Digital Wallet
          </h1>
          <p className="text-sm text-stone-500 max-w-md mx-auto leading-relaxed">
            Wallet payments are coming soon. We&apos;re building a faster, seamless way to pre-fund rides, manage rental passes, and speed through station checkout.
          </p>
        </div>
      </div>

      {/* Feature Preview Cards */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-2.5 shadow-2xs">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
            <Zap className="w-5 h-5" />
          </div>
          <h2 className="text-xs font-bold text-stone-900">Instant Express Pickup</h2>
          <p className="text-[11px] text-stone-500 leading-relaxed">
            Pre-authorize rental holds directly from your digital balance with zero checkout delays.
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-2.5 shadow-2xs">
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-bold">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h2 className="text-xs font-bold text-stone-900">Secure Station Desk</h2>
          <p className="text-[11px] text-stone-500 leading-relaxed">
            Present your pass PIN or settle with the attendant at the hub desk via Cash or M-Pesa.
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-2.5 shadow-2xs">
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center font-bold">
            <CreditCard className="w-5 h-5" />
          </div>
          <h2 className="text-xs font-bold text-stone-900">Combined Rewards</h2>
          <p className="text-[11px] text-stone-500 leading-relaxed">
            Auto-apply loyalty discounts and vouchers directly onto your rental invoices.
          </p>
        </div>
      </div>

      {/* Current Payment Instructions Box */}
      <div className="bg-stone-50 border border-stone-200 rounded-2xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-stone-800">
          <Clock className="w-4 h-4 text-emerald-700" />
          <h2 className="text-xs font-bold uppercase tracking-wider">
            How Rental Payments Work Today
          </h2>
        </div>
        <p className="text-xs text-stone-600 leading-relaxed">
          While digital wallet balances are being finalized, all rental fares and group ride rentals are settled directly at the station desk. Simply complete your trip, visit the attendant at the hub desk, and confirm payment via Cash or M-Pesa.
        </p>
        <div className="pt-2 flex flex-col sm:flex-row gap-2">
          <Link
            href={`/portal/${slug}`}
            className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold text-center transition-colors shadow-xs"
          >
            Browse Station Fleet
          </Link>
          <Link
            href={`/portal/${slug}/bookings`}
            className="flex-1 py-2.5 bg-white border border-stone-300 hover:bg-stone-50 text-stone-700 rounded-xl text-xs font-bold text-center transition-colors"
          >
            View My Bookings
          </Link>
        </div>
      </div>
    </div>
  );
}