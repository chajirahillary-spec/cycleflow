'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { BookOpen, Calendar, Clock, ArrowRight, User, ArrowLeft, Bike } from 'lucide-react';
import { format } from 'date-fns';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import PlatformCmsShell from '@/components/cms/PlatformCmsShell';
import { useEgertonPageCms, useOptionalEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import {
  VisualEditableText,
  VisualEditableButton,
  VisualEditableSection,
  CustomPromoSectionBlock,
} from '@/components/cms/VisualEditable';
import { BlogPost, BLOG_POSTS } from '@/lib/blogData';

function PlatformBlogListInner() {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('platform_blog');
  const setActivePageKey = cmsCtx?.setActivePageKey;

  useEffect(() => {
    setActivePageKey?.('platform_blog');
  }, [setActivePageKey]);

  const customSections = Array.isArray(content.customSections) ? content.customSections : [];

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <PublicNavbar />

      <main className="flex-1">
        <VisualEditableSection
          pageKey="platform_blog"
          visiblePath="sectionConfigs.hero.visible"
          label="Blog Hero"
          isVisible={content.sectionConfigs?.hero?.visible !== false}
          className="pt-12 pb-14 sm:pt-16 sm:pb-20 border-b border-[#E2E5E2] bg-white"
        >
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
              <BookOpen className="w-3.5 h-3.5" />
              <VisualEditableText
                pageKey="platform_blog"
                path="heroBadge"
                label="Hero Badge"
                value={content.heroBadge || 'Editorial & Operational Knowledge'}
              />
            </div>
            <VisualEditableText
              pageKey="platform_blog"
              path="heroHeadline"
              label="Blog Headline"
              value={content.heroHeadline || 'The Bike Rental Playbook'}
              as="h1"
              className="text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900"
            />
            <VisualEditableText
              pageKey="platform_blog"
              path="heroDescription"
              label="Blog Description"
              value={
                content.heroDescription ||
                'Actionable operational strategies, fleet maintenance benchmarks, and pricing tactics written specifically for commercial bike rental businesses.'
              }
              isMultiline
              as="p"
              className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed"
            />
          </div>
        </VisualEditableSection>

        <VisualEditableSection
          pageKey="platform_blog"
          visiblePath="sectionConfigs.posts.visible"
          label="Articles Grid"
          isVisible={content.sectionConfigs?.posts?.visible !== false}
          className="py-16 sm:py-24"
        >
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {BLOG_POSTS.map((post, idx) => {
                const postOverride = (content as any).postOverrides?.[idx];
                return (
                  <article
                    key={post.slug}
                    className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs hover:border-emerald-600/40 hover:shadow-md transition-all flex flex-col justify-between"
                  >
                    <div className="p-6 space-y-3">
                      <div className="flex items-center justify-between text-[11px] font-mono text-stone-500">
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold border border-emerald-100">
                          {post.category}
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {post.readTime}
                        </span>
                      </div>

                      <h2 className="text-lg font-bold text-stone-900 leading-snug group">
                        <Link
                          href={`/blog/${post.slug}`}
                          className="hover:text-emerald-800 transition-colors"
                        >
                          {postOverride?.title || post.title}
                        </Link>
                      </h2>

                      <p className="text-xs text-stone-600 leading-relaxed line-clamp-3">
                        {postOverride?.description || post.description}
                      </p>
                    </div>

                    <div className="px-6 py-4 bg-stone-50/70 border-t border-stone-100 flex items-center justify-between text-xs text-stone-500">
                      <span className="flex items-center gap-1.5 font-medium text-stone-700">
                        <User className="w-3.5 h-3.5 text-stone-400" />
                        {post.authorName}
                      </span>
                      <span className="flex items-center gap-1 text-[11px]">
                        <Calendar className="w-3 h-3" />
                        {format(new Date(post.publishedAt), 'MMM dd, yyyy')}
                      </span>
                      <Link
                        href={`/blog/${post.slug}`}
                        className="font-bold text-emerald-800 hover:text-emerald-950 inline-flex items-center gap-1"
                      >
                        <VisualEditableText
                          pageKey="platform_blog"
                          path="heroPrimaryCtaText"
                          label="Read Guide Label"
                          value={content.heroPrimaryCtaText || 'Read guide'}
                        />
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </VisualEditableSection>

        {customSections.map((block, idx) => (
          <CustomPromoSectionBlock
            key={block.id || idx}
            pageKey="platform_blog"
            item={block}
            index={idx}
          />
        ))}
      </main>

      <PublicFooter />
    </div>
  );
}

export function PlatformBlogListView() {
  return (
    <PlatformCmsShell pageKey="platform_blog">
      <PlatformBlogListInner />
    </PlatformCmsShell>
  );
}

function PlatformBlogArticleInner({ post }: { post: BlogPost }) {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('platform_blog');
  const setActivePageKey = cmsCtx?.setActivePageKey;

  useEffect(() => {
    setActivePageKey?.('platform_blog');
  }, [setActivePageKey]);

  const paragraphs = post.content.split('\n\n');

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <PublicNavbar />

      <main className="flex-1">
        <article className="py-12 sm:py-16">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
            <Link
              href="/blog"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-emerald-800 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <VisualEditableText
                pageKey="platform_blog"
                path="heroSecondaryCtaText"
                label="Back to Blog Label"
                value={content.heroSecondaryCtaText || 'Back to all guides'}
              />
            </Link>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-xs text-stone-500 font-mono">
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold border border-emerald-100">
                  {post.category}
                </span>
                <span className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  {format(new Date(post.publishedAt), 'MMMM dd, yyyy')}
                </span>
                <span className="flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {post.readTime}
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-stone-900 tracking-tight leading-[1.2]">
                {post.title}
              </h1>

              <p className="text-base sm:text-lg text-stone-600 leading-relaxed pt-1">
                {post.description}
              </p>

              <div className="pt-2 flex items-center gap-2 text-xs text-stone-500">
                <span className="font-semibold text-stone-800">By {post.authorName}</span>
                <span>•</span>
                <span>Editorial Team</span>
              </div>
            </div>

            <hr className="border-stone-200" />

            <div className="prose prose-stone max-w-none space-y-5 text-stone-800 text-sm sm:text-base leading-relaxed">
              {paragraphs.map((para, index) => {
                const trimmed = para.trim();

                if (trimmed.startsWith('### ')) {
                  return (
                    <h2
                      key={index}
                      className="text-xl sm:text-2xl font-bold text-stone-900 pt-6 pb-1 tracking-tight"
                    >
                      {trimmed.replace('### ', '')}
                    </h2>
                  );
                }

                if (trimmed.startsWith('#### ')) {
                  return (
                    <h3
                      key={index}
                      className="text-lg font-bold text-stone-900 pt-4 pb-1"
                    >
                      {trimmed.replace('#### ', '')}
                    </h3>
                  );
                }

                if (trimmed.startsWith('---')) {
                  return <hr key={index} className="border-stone-200 my-6" />;
                }

                if (trimmed.startsWith('- ')) {
                  const items = trimmed.split('\n').filter((l) => l.trim().startsWith('- '));
                  return (
                    <ul key={index} className="list-disc pl-6 space-y-1.5 my-3 text-stone-700">
                      {items.map((it, i) => (
                        <li key={i}>{it.replace(/^- /, '')}</li>
                      ))}
                    </ul>
                  );
                }

                if (/^[1-4]\.\s/.test(trimmed)) {
                  const items = trimmed.split('\n').filter((l) => /^\d+\.\s/.test(l.trim()));
                  return (
                    <ol key={index} className="list-decimal pl-6 space-y-2 my-3 text-stone-700">
                      {items.map((it, i) => (
                        <li key={i}>{it.replace(/^\d+\.\s/, '')}</li>
                      ))}
                    </ol>
                  );
                }

                return (
                  <p key={index} className="leading-relaxed">
                    {trimmed}
                  </p>
                );
              })}
            </div>

            <VisualEditableSection
              pageKey="platform_blog"
              visiblePath="sectionConfigs.callout.visible"
              label="Article Bottom Callout"
              isVisible={content.sectionConfigs?.callout?.visible !== false}
              className="mt-12 p-8 rounded-3xl bg-emerald-950 text-white space-y-4"
            >
              <div className="flex items-center gap-2 text-emerald-400 font-mono text-xs font-semibold">
                <Bike className="w-4 h-4" />
                <VisualEditableText
                  pageKey="platform_blog"
                  path="calloutEyebrow"
                  label="Callout Eyebrow"
                  value={(content as any).calloutEyebrow || 'Cycleflow Cloud Platform'}
                />
              </div>
              <VisualEditableText
                pageKey="platform_blog"
                path="calloutHeading"
                label="Callout Headline"
                value={content.calloutHeading || 'Put these operational principles into practice'}
                as="h2"
                className="text-xl sm:text-2xl font-extrabold text-white"
              />
              <VisualEditableText
                pageKey="platform_blog"
                path="calloutDescription"
                label="Callout Description"
                value={
                  content.calloutDescription ||
                  'Cycleflow was built specifically to execute these best practices automatically — from proactive wear balancing to anti-conflict reservation holds.'
                }
                isMultiline
                as="p"
                className="text-emerald-200 text-xs sm:text-sm leading-relaxed max-w-xl"
              />
              <div className="pt-2">
                <VisualEditableButton
                  pageKey="platform_blog"
                  textPath="calloutButtonText"
                  urlPath="calloutButtonLink"
                  label="Callout CTA Button"
                  buttonText={content.calloutButtonText || 'Start Free 14-Day Trial'}
                  buttonUrl={content.calloutButtonLink || '/signup'}
                >
                  <Link
                    href={content.calloutButtonLink || '/signup'}
                    className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold rounded-xl text-xs sm:text-sm shadow-md transition-colors"
                  >
                    <span>{content.calloutButtonText || 'Start Free 14-Day Trial'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </VisualEditableButton>
              </div>
            </VisualEditableSection>
          </div>
        </article>
      </main>

      <PublicFooter />
    </div>
  );
}

export function PlatformBlogArticleView({ post }: { post: BlogPost }) {
  return (
    <PlatformCmsShell pageKey="platform_blog">
      <PlatformBlogArticleInner post={post} />
    </PlatformCmsShell>
  );
}
