import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Organization Settings',
  robots: {
    index: false,
    follow: false,
  },
};

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
