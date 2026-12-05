'use client';

import React from 'react';
import { EgertonCmsProvider } from '@/context/EgertonCmsContext';
import { FloatingCmsToolbar } from '@/components/cms/FloatingCmsToolbar';
import { CmsPageKey } from '@/lib/cms/types';

export default function PlatformCmsShell({
  children,
  pageKey = 'platform_about',
}: {
  children: React.ReactNode;
  pageKey?: CmsPageKey;
}) {
  return (
    <EgertonCmsProvider organisationId="platform" defaultPageKey={pageKey}>
      {children}
      <FloatingCmsToolbar />
    </EgertonCmsProvider>
  );
}
