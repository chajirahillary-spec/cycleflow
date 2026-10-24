import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Customer Database',
  robots: {
    index: false,
    follow: false,
  },
};

export default function CustomersLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
