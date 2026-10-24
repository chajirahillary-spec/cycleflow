'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/diagnostics/clientReporter';

export default function AppError({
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
      message: error.message || 'Render error',
      stack: error.stack,
      digest: error.digest,
    });
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-6">
      <div className="max-w-md w-full text-center rounded-2xl border border-red-200 bg-red-50 p-8 shadow-sm">
        <h2 className="text-xl font-semibold text-red-800">Something went wrong</h2>
        <p className="mt-2 text-sm text-red-700">
          We hit an unexpected problem and our team has been notified. Please try again.
        </p>
        {error.digest && (
          <p className="mt-3 text-xs text-red-600/80 font-mono">Reference: {error.digest}</p>
        )}
        <button
          onClick={() => retry()}
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 transition-colors cursor-pointer"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
