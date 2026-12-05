'use client';

import React from 'react';
import { Inbox } from 'lucide-react';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export default function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`bg-white border border-[#E2E5E2] rounded-xl p-8 sm:p-10 text-center flex flex-col items-center justify-center ${className}`}
    >
      <div className="w-11 h-11 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2] flex items-center justify-center text-[#68736F] mb-3">
        {icon || <Inbox className="w-5 h-5" />}
      </div>
      <h3 className="text-sm font-bold text-[#17201D]">{title}</h3>
      {description && (
        <p className="text-xs text-[#68736F] mt-1 max-w-md leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
