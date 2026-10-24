import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Platform Super-Admin',
  robots: {
    index: false,
    follow: false,
  },
};

export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
