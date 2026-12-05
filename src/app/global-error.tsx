'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/diagnostics/clientReporter';

/**
 * Last-resort boundary: replaces the root layout when it crashes, so it must render its own
 * <html>/<body> and cannot rely on global styles or providers.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    reportClientError({
      kind: 'render',
      name: error.name,
      message: `[global] ${error.message || 'Root layout error'}`,
      stack: error.stack,
      digest: error.digest,
    });
  }, [error]);

  return (
    <html lang="en" suppressHydrationWarning>
      <body
        suppressHydrationWarning
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
          background: '#f8faf9',
          color: '#17201D',
        }}
      >
        <div style={{ maxWidth: 420, padding: 32, textAlign: 'center' }}>
          <h2 style={{ fontSize: 22, marginBottom: 8 }}>Something went wrong</h2>
          <p style={{ fontSize: 14, opacity: 0.75 }}>
            Cycleflow hit an unexpected problem and our team has been notified.
          </p>
          {error.digest && (
            <p style={{ fontSize: 12, opacity: 0.6, fontFamily: 'monospace' }}>Reference: {error.digest}</p>
          )}
          <button
            onClick={() => retry()}
            style={{
              marginTop: 20,
              padding: '10px 18px',
              borderRadius: 8,
              border: 'none',
              background: '#065f46',
              color: '#fff',
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
