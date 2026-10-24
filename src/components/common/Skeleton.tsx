'use client';

import React from 'react';

/**
 * Reusable animated skeleton placeholder for tabular data
 */
export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="w-full bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs animate-pulse">
      {/* Header bar */}
      <div className="bg-stone-50 border-b border-stone-200 px-4 py-3 flex items-center justify-between">
        <div className="h-4 bg-stone-200 rounded-md w-32" />
        <div className="h-4 bg-stone-200 rounded-md w-20" />
      </div>

      {/* Rows */}
      <div className="divide-y divide-stone-100">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div key={rIdx} className="px-4 py-3.5 flex items-center gap-4">
            {/* Avatar / Icon slot */}
            <div className="w-8 h-8 rounded-full bg-stone-200 shrink-0" />
            
            {/* Column slots */}
            <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 items-center">
              <div className="space-y-1">
                <div className="h-3.5 bg-stone-200 rounded-md w-3/4" />
                <div className="h-2.5 bg-stone-100 rounded-md w-1/2" />
              </div>
              <div className="h-3 bg-stone-200 rounded-md w-24 hidden sm:block" />
              <div className="h-5 bg-stone-100 rounded-full w-16 hidden lg:block" />
              <div className="h-3 bg-stone-200 rounded-md w-16 hidden lg:block" />
              <div className="h-3.5 bg-stone-200 rounded-md w-20 hidden lg:block" />
              <div className="flex justify-end gap-1.5">
                <div className="h-6 bg-stone-200 rounded-lg w-16" />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Pagination Footer */}
      <div className="bg-stone-50/60 border-t border-stone-200 px-4 py-3 flex items-center justify-between">
        <div className="h-3 bg-stone-200 rounded-md w-28" />
        <div className="flex gap-2">
          <div className="h-7 bg-stone-200 rounded-lg w-16" />
          <div className="h-7 bg-stone-200 rounded-lg w-16" />
        </div>
      </div>
    </div>
  );
}

/**
 * Metric stats cards skeleton
 */
export function MetricsCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className={`grid grid-cols-2 lg:grid-cols-${count} gap-3 sm:gap-4 animate-pulse`}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="bg-white border border-stone-200 rounded-2xl p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <div className="h-3 bg-stone-200 rounded-md w-20" />
            <div className="w-7 h-7 rounded-lg bg-stone-100" />
          </div>
          <div className="h-7 bg-stone-200 rounded-md w-24" />
          <div className="h-2.5 bg-stone-100 rounded-md w-32" />
        </div>
      ))}
    </div>
  );
}

/**
 * Grid of cards skeleton (e.g. bikes, catalog rewards)
 */
export function CardGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs space-y-3 p-4">
          <div className="h-36 bg-stone-200 rounded-xl w-full" />
          <div className="space-y-1.5">
            <div className="h-4 bg-stone-200 rounded-md w-3/4" />
            <div className="h-3 bg-stone-100 rounded-md w-1/2" />
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-stone-100">
            <div className="h-5 bg-stone-100 rounded-md w-16" />
            <div className="h-8 bg-stone-200 rounded-xl w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Drawer / detail modal skeleton
 */
export function CustomerDrawerSkeleton() {
  return (
    <div className="p-6 space-y-6 animate-pulse">
      {/* Header */}
      <div className="flex items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-stone-200 shrink-0" />
        <div className="space-y-2 flex-1">
          <div className="h-5 bg-stone-200 rounded-md w-48" />
          <div className="h-3 bg-stone-100 rounded-md w-32" />
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-stone-50 border border-stone-200 rounded-xl p-3 space-y-1 text-center">
            <div className="h-2.5 bg-stone-200 rounded-md w-14 mx-auto" />
            <div className="h-5 bg-stone-200 rounded-md w-12 mx-auto" />
          </div>
        ))}
      </div>

      {/* History section */}
      <div className="space-y-3 pt-2">
        <div className="h-4 bg-stone-200 rounded-md w-32" />
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="p-3 bg-stone-50 border border-stone-200 rounded-xl space-y-2">
            <div className="flex justify-between items-center">
              <div className="h-3 bg-stone-200 rounded-md w-28" />
              <div className="h-4 bg-stone-100 rounded-md w-14" />
            </div>
            <div className="h-2.5 bg-stone-100 rounded-md w-40" />
          </div>
        ))}
      </div>
    </div>
  );
}
