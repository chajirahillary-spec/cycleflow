'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, PencilLine, BookOpen } from 'lucide-react';
import { useEgertonPageCms, useOptionalEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import { VisualEditableText } from '@/components/cms/VisualEditable';
import { BlogPostItem } from '@/lib/cms/types';

export function BlogDetailCmsSync({ postSlug }: { postSlug: string }) {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('blog');
  const setActivePageKey = cmsCtx?.setActivePageKey;

  useEffect(() => {
    setActivePageKey?.('blog');
  }, [setActivePageKey]);

  const isEditorActive = Boolean(cmsCtx?.canEdit && cmsCtx?.isEditMode);
  if (!isEditorActive) return null;

  const postIndex = Array.isArray(content.posts)
    ? content.posts.findIndex((p) => p.slug === postSlug)
    : -1;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
      <div className="p-3.5 rounded-2xl bg-emerald-50/90 border border-emerald-300 shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-emerald-950 font-semibold">
          <BookOpen className="w-4 h-4 text-[#174D3A]" />
          <span>
            Visual Edit Mode — Click any headline, label, hero banner, or shared story copy below, or open the full markdown editor.
          </span>
        </div>
        <div className="flex items-center gap-2">
          {postIndex >= 0 && (
            <button
              type="button"
              onClick={() =>
                cmsCtx?.openTextEditor(
                  'blog',
                  `posts.${postIndex}.title`,
                  'Article Title',
                  content.posts[postIndex]?.title || ''
                )
              }
              className="px-3 py-1.5 rounded-full bg-white border border-emerald-300 text-[#174D3A] font-bold hover:bg-emerald-100 transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              <PencilLine className="w-3.5 h-3.5" /> Edit Title
            </button>
          )}
          <Link
            href="/admin/website/cms?tab=blog"
            className="px-3.5 py-1.5 rounded-full bg-[#174D3A] text-white font-bold hover:bg-[#0F3628] transition-colors inline-flex items-center gap-1"
          >
            <span>Open Story Studio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}

export function BlogDetailEditablePostField({
  postSlug,
  field,
  fallback,
  label,
  isMultiline = false,
  className = '',
  as = 'span',
}: {
  postSlug: string;
  field: keyof BlogPostItem;
  fallback: string;
  label: string;
  isMultiline?: boolean;
  className?: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span' | 'div';
}) {
  const { content } = useEgertonPageCms('blog');
  const posts = Array.isArray(content.posts) ? content.posts : [];
  const postIndex = posts.findIndex((p) => p.slug === postSlug);
  const currentPost = postIndex >= 0 ? posts[postIndex] : undefined;
  const liveValue =
    currentPost && typeof currentPost[field] === 'string' && String(currentPost[field]).length > 0
      ? String(currentPost[field])
      : fallback;

  if (postIndex < 0) {
    const Tag = as;
    return <Tag className={className}>{fallback}</Tag>;
  }

  return (
    <VisualEditableText
      pageKey="blog"
      path={`posts.${postIndex}.${String(field)}`}
      label={label}
      value={liveValue}
      isMultiline={isMultiline}
      as={as}
      className={className}
    />
  );
}

export function BlogDetailEditableSharedText({
  path,
  label,
  fallback,
  isMultiline = false,
  className = '',
  as = 'span',
}: {
  path:
    | 'detailAuthorBioText'
    | 'detailRelatedHeading'
    | 'detailRelatedSubheading'
    | 'detailRelatedAllText'
    | 'detailBackButtonText';
  label: string;
  fallback: string;
  isMultiline?: boolean;
  className?: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span' | 'div';
}) {
  const { content } = useEgertonPageCms('blog');
  const raw = content[path];
  const value = typeof raw === 'string' && raw.length > 0 ? raw : fallback;

  return (
    <VisualEditableText
      pageKey="blog"
      path={path}
      label={label}
      value={value}
      isMultiline={isMultiline}
      as={as}
      className={className}
    />
  );
}

export function BlogDetailBottomNav({ fallbackLabel }: { fallbackLabel: string }) {
  const { content } = useEgertonPageCms('blog');
  const label = content.detailBackButtonText || fallbackLabel;
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 mt-16 text-center">
      <Link
        href="/egerton/blog"
        className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#174D3A] hover:bg-[#0F3628] text-white text-xs sm:text-sm font-semibold uppercase tracking-wider transition-colors shadow-md"
      >
        <ArrowLeft className="w-4 h-4" />
        <VisualEditableText
          pageKey="blog"
          path="detailBackButtonText"
          label="Back to Blog Button"
          value={label}
        />
      </Link>
    </div>
  );
}
