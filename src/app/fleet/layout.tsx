import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Fleet Management',
  robots: {
    index: false,
    follow: false,
  },
};

export default function FleetLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
