'use client';

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
} from 'react';
import { CheckCircle, XCircle, Info, X } from 'lucide-react';
import { addBreadcrumb } from '@/lib/diagnostics/clientReporter';

export type ToastType = 'success' | 'error' | 'info';

export interface Toast {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
}

interface ToastContextType {
  toasts: Toast[];
  showToast: (message: string, type?: ToastType, title?: string) => void;
  showSuccess: (message: string, title?: string) => void;
  showError: (message: string, title?: string) => void;
  showInfo: (message: string, title?: string) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextType>({
  toasts: [],
  showToast: () => {},
  showSuccess: () => {},
  showError: () => {},
  showInfo: () => {},
  dismissToast: () => {},
});

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const duration = toast.type === 'error' ? 6000 : 4000;
    timerRef.current = setTimeout(() => onDismiss(toast.id), duration);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [toast.id, toast.type, onDismiss]);

  const styleMap = {
    success: {
      bg: 'bg-emerald-50 border-emerald-300',
      iconEl: CheckCircle,
      iconClass: 'text-emerald-600',
      titleClass: 'text-emerald-800',
      msgClass: 'text-emerald-700',
    },
    error: {
      bg: 'bg-red-50 border-red-300',
      iconEl: XCircle,
      iconClass: 'text-red-500',
      titleClass: 'text-red-800',
      msgClass: 'text-red-700',
    },
    info: {
      bg: 'bg-blue-50 border-blue-300',
      iconEl: Info,
      iconClass: 'text-blue-500',
      titleClass: 'text-blue-800',
      msgClass: 'text-blue-700',
    },
  } as const;

  const cfg = styleMap[toast.type];
  const IconEl = cfg.iconEl;

  return (
    <div
      className={'flex items-start gap-3 w-full max-w-sm p-4 rounded-xl border shadow-lg ' + cfg.bg}
      role="alert"
    >
      <IconEl className={'w-5 h-5 shrink-0 mt-0.5 ' + cfg.iconClass} />
      <div className="flex-1 min-w-0">
        {toast.title && (
          <p className={'text-sm font-semibold leading-tight mb-0.5 ' + cfg.titleClass}>
            {toast.title}
          </p>
        )}
        <p className={'text-sm leading-snug ' + cfg.msgClass}>{toast.message}</p>
      </div>
      <button
        onClick={() => onDismiss(toast.id)}
        className="shrink-0 p-0.5 rounded text-gray-400 hover:text-gray-600 transition-colors cursor-pointer"
        aria-label="Dismiss"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info', title?: string) => {
      const id = 'toast-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      // Diagnostics: user-visible errors become breadcrumbs that enrich any real error report
      // (toasts alone are often plain validation messages, so they don't create issues).
      if (type === 'error') addBreadcrumb('error', `toast: ${message}`);
      setToasts((prev) => [...prev.slice(-4), { id, type, message, title }]);
    },
    []
  );

  const showSuccess = useCallback(
    (message: string, title?: string) => showToast(message, 'success', title),
    [showToast]
  );
  const showError = useCallback(
    (message: string, title?: string) => showToast(message, 'error', title),
    [showToast]
  );
  const showInfo = useCallback(
    (message: string, title?: string) => showToast(message, 'info', title),
    [showToast]
  );

  return (
    <ToastContext.Provider value={{ toasts, showToast, showSuccess, showError, showInfo, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="fixed top-4 right-4 z-[9999] flex flex-col gap-3 pointer-events-none"
      >
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto">
            <ToastItem toast={t} onDismiss={dismissToast} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
