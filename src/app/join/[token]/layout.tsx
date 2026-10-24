import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Accept Team Invitation — Cycleflow',
  robots: {
    index: false,
    follow: false,
  },
};

export default function JoinLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
