import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Loyalty & Rewards Management | CycleFlow',
  description: 'Manage customer loyalty points, rewards catalog, points earn rates, and audit transaction ledger.',
  robots: { index: false, follow: false },
};

export default function LoyaltyLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
