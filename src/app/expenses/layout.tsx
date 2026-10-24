import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Expenses & Ledgers',
  robots: {
    index: false,
    follow: false,
  },
};

export default function ExpensesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
