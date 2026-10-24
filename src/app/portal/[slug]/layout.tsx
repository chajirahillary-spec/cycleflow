import React from 'react';
import type { Metadata } from 'next';
import { adminDb } from '@/lib/firebase/admin';
import { ShieldAlert, AlertTriangle, Phone } from 'lucide-react';
import { PortalClientShell } from './_components/PortalClientShell';

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

interface PortalLayoutProps {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}

export default async function PortalLayout({ children, params }: PortalLayoutProps) {
  const { slug } = await params;

  if (!adminDb) {
    return (
      <div className="min-h-screen bg-stone-100 flex items-center justify-center p-4">
        <div className="bg-white p-6 rounded-2xl shadow-lg max-w-md text-center">
          <p className="text-red-600 font-semibold">Service temporarily unavailable</p>
        </div>
      </div>
    );
  }

  // Lookup organization
  let bizDoc = await adminDb.collection('businesses').doc(slug).get();
  if (!bizDoc.exists) {
    const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
    if (!snap.empty) {
      bizDoc = snap.docs[0];
    }
  }

  if (!bizDoc.exists) {
    return (
      <div className="min-h-screen bg-stone-900 text-white flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-4">
          <div className="w-12 h-12 bg-red-500/20 text-red-400 rounded-2xl flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold font-heading">Organization Not Found</h1>
          <p className="text-stone-400 text-sm">
            We could not find an organization registered with code <code className="text-indigo-400 font-mono">"{slug}"</code>.
          </p>
        </div>
      </div>
    );
  }

  const bizData = bizDoc.data()!;
  const isPortalAllowed = Boolean(bizData.portalEnabled || bizData.settings?.portal?.enabled);

  // If Super-Admin has NOT allowed customer portal for this organization:
  if (!isPortalAllowed || bizData.status === 'suspended') {
    return (
      <div className="min-h-screen bg-stone-50 text-stone-800 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-3xl p-8 shadow-xl text-center space-y-5">
          {bizData.settings?.branding?.logoUrl ? (
            <img
              src={bizData.settings.branding.logoUrl}
              alt={bizData.name}
              className="w-16 h-16 object-contain mx-auto rounded-2xl p-1 bg-stone-100"
            />
          ) : (
            <div className="w-14 h-14 bg-amber-100 text-amber-700 rounded-2xl flex items-center justify-center mx-auto font-bold text-xl">
              {bizData.codePrefix || 'CF'}
            </div>
          )}

          <div>
            <h1 className="text-xl font-bold font-heading text-stone-900">{bizData.name}</h1>
            <p className="text-xs text-stone-500 mt-1">{bizData.location || 'Main Station'}</p>
          </div>

          <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 text-amber-900 text-xs text-left space-y-2">
            <div className="flex items-center gap-1.5 font-bold text-amber-800">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Online Reservations Inactive</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              Public online bike reservations are currently not enabled for this station. Please visit the desk at the physical station to rent directly.
            </p>
          </div>

          {bizData.phone && (
            <div className="pt-2 text-xs text-stone-500 flex items-center justify-center gap-2">
              <Phone className="w-3.5 h-3.5 text-stone-400" />
              <span>Station Desk: <a href={`tel:${bizData.phone}`} className="text-indigo-600 font-semibold">{bizData.phone}</a></span>
            </div>
          )}

          <p className="text-[10px] text-stone-400 pt-4 border-t border-stone-100">
            Powered by CycleFlow Micro-Mobility
          </p>
        </div>
      </div>
    );
  }

  // Branding & Configuration
  const branding = bizData.settings?.branding || {};
  const portal = bizData.settings?.portal || {};
  const primaryColor = branding.primaryColor || '#087F5B';
  const secondaryColor = branding.secondaryColor || '#174A3A';
  const accentColor = branding.accentColor || '#10B981';
  const logoUrl = branding.logoUrl || bizData.logoUrl || null;

  const startHours = portal.operatingHoursStart || '07:00';
  const endHours = portal.operatingHoursEnd || '20:00';

  // Check station open in Kenya time
  const nowKenya = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Nairobi' }));
  const curMin = nowKenya.getHours() * 60 + nowKenya.getMinutes();
  const [sH, sM] = startHours.split(':').map(Number);
  const [eH, eM] = endHours.split(':').map(Number);
  const isOpen = curMin >= (sH * 60 + (sM || 0)) && curMin <= (eH * 60 + (eM || 0));

  return (
    <PortalClientShell
      slug={slug}
      orgName={bizData.name || 'CycleFlow Station'}
      orgLocation={bizData.location || ''}
      orgPhone={bizData.phone || ''}
      logoUrl={logoUrl}
      codePrefix={bizData.codePrefix || 'CF'}
      primaryColor={primaryColor}
      secondaryColor={secondaryColor}
      accentColor={accentColor}
      isOpen={isOpen}
      operatingHoursStart={startHours}
      operatingHoursEnd={endHours}
    >
      {children}
    </PortalClientShell>
  );
}

