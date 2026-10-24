import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Point of Sale',
  robots: {
    index: false,
    follow: false,
  },
};

export default function POSLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
