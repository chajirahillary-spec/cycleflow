'use client';

import { useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { setDiagnosticsIdentity } from '@/lib/diagnostics/clientReporter';

/** Renders nothing. Tells the diagnostics reporter who is signed in and which tenant is active. */
export default function DiagnosticsBridge() {
  const { user, activeBusinessId } = useAuth();
  const uid = user?.uid ?? null;

  useEffect(() => {
    setDiagnosticsIdentity({ uid, businessId: activeBusinessId || null });
  }, [uid, activeBusinessId]);

  return null;
}
