import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Digital Wallet Administration | CycleFlow',
  description: 'Manage customer prepaid rental credit, M-Pesa deposits, dual-control adjustments, and financial reconciliation.',
  robots: { index: false, follow: false },
};

export default function WalletAdminLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
