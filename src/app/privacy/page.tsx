import React from 'react';
import Link from 'next/link';
import { Shield } from 'lucide-react';

export const metadata = {
  title: 'Privacy Policy | Cycleflow',
  description: 'Cycleflow Privacy Policy explaining how rider, organization, and payment telemetry data is handled.',
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-[#FDFBF7] text-[#17201D] py-10 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="bg-white border border-[#E2E5E2] rounded-2xl p-6 sm:p-8 space-y-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF7F2] border border-[#087F5B]/20 text-[#087F5B] text-xs font-bold">
            <Shield className="w-3.5 h-3.5" /> Data Protection &amp; Privacy
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#17201D]">Cycleflow Privacy Policy</h1>
          <p className="text-sm text-[#68736F] leading-relaxed">
            How Cycleflow and participating bicycle rental organizations collect, safeguard, and retain personal data in
            connection with rentals, M-Pesa payments, loyalty points, and Digital Wallets.
          </p>
        </div>

        <div className="bg-white border border-[#E2E5E2] rounded-xl p-6 space-y-4 text-xs sm:text-sm text-[#3E4A45] leading-relaxed">
          <section className="space-y-1.5">
            <h2 className="text-base font-bold text-[#17201D]">1. Data Collected &amp; Purpose</h2>
            <p>
              We process account identity information (name, email, verified phone number, student/member reference,
              and where required by station policy, masked identification numbers) solely to administer bicycle rentals,
              prepaid Digital Wallets, customer support, and anti-fraud controls.
            </p>
          </section>
          <section className="space-y-1.5">
            <h2 className="text-base font-bold text-[#17201D]">2. Organization Data Isolation</h2>
            <p>
              Your Digital Wallet balance, transaction history, and rental records belong strictly to the rental
              organization you transact with. Cross-organization transfers or unauthorized visibility are blocked at both
              application and database levels.
            </p>
          </section>
          <section className="space-y-1.5">
            <h2 className="text-base font-bold text-[#17201D]">3. Financial &amp; Audit Retention</h2>
            <p>
              Verified M-Pesa receipts, wallet ledger entries, financial journals, and Terms acceptance timestamps are
              retained immutably for financial reconciliation, dispute resolution, and regulatory compliance under the
              Kenya Data Protection Act, 2019 (pending formal DPO/legal counsel sign-off).
            </p>
          </section>
          <section className="space-y-1.5">
            <h2 className="text-base font-bold text-[#17201D]">4. Support &amp; Rights Requests</h2>
            <p>
              To request correction of non-ledger profile details or raise a privacy concern, contact your rental
              organization’s support team. See also the{' '}
              <Link href="/wallet-terms" className="text-[#087F5B] font-semibold underline">
                Digital Wallet Terms of Service
              </Link>
              .
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
