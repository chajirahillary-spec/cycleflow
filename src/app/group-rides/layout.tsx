import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Group Rides Management',
  robots: { index: false, follow: false },
};

export default function GroupRidesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
