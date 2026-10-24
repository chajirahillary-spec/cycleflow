import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import {
  Calendar,
  Clock,
  User,
  ArrowLeft,
  ArrowRight,
  Share2,
  Tag,
  BookOpen,
  Sparkles,
  ChevronRight,
  Check,
} from 'lucide-react';
import { getBlogPostBySlug, fetchCmsContent } from '@/lib/cms/egertonCmsService';
import { DEFAULT_BLOG_CONTENT } from '@/lib/cms/defaultContent';
import { BlogPostItem } from '@/lib/cms/types';
import BlogDetailClientActions from './_components/BlogDetailClientActions';

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ preview?: string }>;
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const sParams = searchParams ? await searchParams : {};
  const isPreview = sParams.preview === 'true';
  const post = await getBlogPostBySlug(slug, 'egerton', isPreview);

  if (!post) {
    return {
      title: 'Article Not Found | Egerton Campus Cruisers',
    };
  }

  return {
    title: `${post.title} | Egerton Campus Cruisers`,
    description: post.excerpt,
    openGraph: {
      title: `${post.title} | Egerton Campus Cruisers`,
      description: post.excerpt,
      images: [
        {
          url: post.coverImage,
          alt: post.coverImageAlt || post.title,
        },
      ],
      type: 'article',
      publishedTime: post.publishDate,
      authors: [post.authorName],
    },
  };
}

/**
 * Simple semantic markdown renderer for editorial blog narrative
 */
function renderArticleContent(rawText: string) {
  if (!rawText) return null;

  // If content contains rich HTML tags from Google Docs Editor, render with typography styling
  if (/<(p|h[1-6]|table|blockquote|div|figure|ul|ol|img|hr)[\s>]/i.test(rawText)) {
    return (
      <div
        className="prose prose-slate max-w-none text-[#374151] text-base sm:text-lg leading-relaxed [&_h1]:text-2xl [&_h1]:sm:text-3xl [&_h1]:font-extrabold [&_h1]:text-[#0F3628] [&_h1]:mt-10 [&_h1]:mb-4 [&_h2]:text-xl [&_h2]:sm:text-2xl [&_h2]:font-bold [&_h2]:text-[#0F3628] [&_h2]:mt-8 [&_h2]:mb-3 [&_h3]:text-lg [&_h3]:sm:text-xl [&_h3]:font-bold [&_h3]:text-[#174D3A] [&_h3]:mt-6 [&_h3]:mb-2 [&_p]:mb-5 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-5 [&_blockquote]:border-l-4 [&_blockquote]:border-[#F47A20] [&_blockquote]:bg-[#FFF8EF] [&_blockquote]:rounded-r-xl [&_blockquote]:px-5 [&_blockquote]:py-4 [&_blockquote]:my-6 [&_blockquote]:text-[#174D3A] [&_blockquote]:italic [&_table]:w-full [&_table]:border-collapse [&_table]:border [&_table]:border-[#E5D6C1] [&_table]:rounded-xl [&_table]:overflow-hidden [&_table]:my-6 [&_th]:bg-[#174D3A] [&_th]:text-white [&_th]:p-3 [&_th]:text-left [&_td]:p-3 [&_td]:border [&_td]:border-[#E5D6C1] [&_img]:rounded-2xl [&_img]:shadow-lg [&_img]:my-6"
        dangerouslySetInnerHTML={{ __html: rawText }}
      />
    );
  }

  const lines = rawText.split('\n');
  const elements: React.ReactNode[] = [];
  let index = 0;

  let inList = false;
  let listItems: string[] = [];
  let inTable = false;
  let tableRows: string[][] = [];

  const flushList = () => {
    if (inList && listItems.length > 0) {
      elements.push(
        <ul key={`list-${index}`} className="list-disc pl-6 my-5 space-y-2 text-[#374151]">
          {listItems.map((item, i) => (
            <li key={i} dangerouslySetInnerHTML={{ __html: formatInline(item) }} />
          ))}
        </ul>
      );
      listItems = [];
      inList = false;
    }
  };

  const flushTable = () => {
    if (inTable && tableRows.length > 0) {
      const [headerRow, ...bodyRows] = tableRows;
      elements.push(
        <div key={`table-${index}`} className="overflow-x-auto my-8 -mx-4 px-4 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[500px] text-left border-collapse border border-[#E5D6C1] rounded-xl overflow-hidden shadow-sm">
            <thead className="bg-[#174D3A] text-white text-xs uppercase tracking-wider">
              <tr>
                {headerRow.map((col, ci) => (
                  <th key={ci} className="py-3 px-4 font-semibold">
                    {col.trim()}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5D6C1] text-sm text-[#374151]">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className={ri % 2 === 0 ? 'bg-white' : 'bg-[#FAF6EF]'}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="py-3 px-4" dangerouslySetInnerHTML={{ __html: formatInline(cell.trim()) }} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      tableRows = [];
      inTable = false;
    }
  };

  const formatInline = (text: string) => {
    return text
      .replace(/\*\*(.*?)\*\*/g, '<strong class="text-[#0F3628] font-bold">$1</strong>')
      .replace(/\*(.*?)\*/g, '<em class="italic">$1</em>')
      .replace(/`([^`]+)`/g, '<code class="px-1.5 py-0.5 rounded bg-[#F1E6D5] text-[#174D3A] text-xs font-mono">$1</code>');
  };

  for (let i = 0; i < lines.length; i++) {
    index++;
    const line = lines[i].trim();

    if (!line) {
      flushList();
      flushTable();
      continue;
    }

    // Markdown Table rows
    if (line.startsWith('|') && line.endsWith('|')) {
      flushList();
      // Skip separator rows like |---|---|
      if (line.replace(/[|\-\s:]/g, '') === '') {
        continue;
      }
      const cols = line.slice(1, -1).split('|');
      inTable = true;
      tableRows.push(cols);
      continue;
    } else {
      flushTable();
    }

    // Markdown Headings
    if (line.startsWith('#### ')) {
      flushList();
      elements.push(
        <h4 key={index} className="text-base sm:text-lg font-bold text-[#174D3A] mt-6 mb-2">
          {line.replace('#### ', '')}
        </h4>
      );
      continue;
    }
    if (line.startsWith('### ')) {
      flushList();
      elements.push(
        <h3 key={index} className="text-lg sm:text-xl font-bold text-[#0F3628] mt-8 mb-3">
          {line.replace('### ', '')}
        </h3>
      );
      continue;
    }
    if (line.startsWith('## ')) {
      flushList();
      elements.push(
        <h2 key={index} className="text-xl sm:text-2xl font-extrabold text-[#0F3628] mt-10 mb-4 tracking-tight">
          {line.replace('## ', '')}
        </h2>
      );
      continue;
    }

    // Markdown Blockquote
    if (line.startsWith('> ')) {
      flushList();
      elements.push(
        <blockquote
          key={index}
          className="border-l-4 border-[#F47A20] bg-[#FFF8EF] rounded-r-xl px-5 py-4 my-6 text-[#174D3A] italic text-base leading-relaxed"
          dangerouslySetInnerHTML={{ __html: formatInline(line.replace(/^>\s*/, '')) }}
        />
      );
      continue;
    }

    // Markdown Horizontal Rule
    if (line === '---' || line === '***') {
      flushList();
      elements.push(<hr key={index} className="border-t border-[#E5D6C1] my-8" />);
      continue;
    }

    // Markdown Lists
    if (line.startsWith('- ') || line.startsWith('* ') || /^\d+\.\s/.test(line)) {
      inList = true;
      const cleanItem = line.replace(/^([-*]|\d+\.)\s*/, '');
      listItems.push(cleanItem);
      continue;
    } else {
      flushList();
    }

    // Regular Paragraph
    elements.push(
      <p
        key={index}
        className="text-[#374151] text-base sm:text-lg leading-relaxed mb-5"
        dangerouslySetInnerHTML={{ __html: formatInline(line) }}
      />
    );
  }

  flushList();
  flushTable();

  return elements;
}

export default async function EgertonBlogPostPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const sParams = searchParams ? await searchParams : {};
  const isPreview = sParams.preview === 'true';

  // Retrieve post from Firestore (with automatic fallback to curated defaults)
  let post: BlogPostItem | null = await getBlogPostBySlug(slug, 'egerton', isPreview);

  if (!post) {
    post =
      DEFAULT_BLOG_CONTENT.posts.find(
        (p) => p.slug === slug && (isPreview || p.status === 'published')
      ) || null;
  }

  if (!post) {
    notFound();
  }

  // Retrieve related posts for bottom section
  const allBlogContent = await fetchCmsContent('blog', { orgId: 'egerton', preview: isPreview });
  const relatedPosts = (allBlogContent.posts || DEFAULT_BLOG_CONTENT.posts)
    .filter((p) => p.slug !== post!.slug && p.status === 'published')
    .slice(0, 3);

  return (
    <article className="w-full min-h-screen bg-[#FFF8EF] pt-24 sm:pt-28 pb-24">
      {/* Preview Notice Banner */}
      {isPreview && (
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 mb-6">
          <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex items-center justify-between">
            <span className="font-semibold">
              Administrator Preview Mode — Viewing {post.status === 'published' && post.hasDraftChanges ? 'Unpublished Draft Edits' : post.status.toUpperCase()} version.
            </span>
            <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-800 text-[10px] font-bold uppercase">
              Draft Preview
            </span>
          </div>
        </div>
      )}

      {/* ── 1. BREADCRUMBS & TOP NAV ── */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 mb-6">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#77796F]">
          <Link href="/egerton" className="hover:text-[#174D3A] transition-colors">
            Home
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-[#A5A89D]" />
          <Link href="/egerton/blog" className="hover:text-[#174D3A] transition-colors">
            Stories &amp; Blog
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-[#A5A89D]" />
          <span className="text-[#174D3A] font-semibold truncate max-w-[200px] sm:max-w-none">
            {post.category}
          </span>
        </nav>
      </div>

      {/* ── 2. ARTICLE HEADER ── */}
      <header className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 mb-10">
        <div className="flex flex-wrap items-center gap-3 mb-5">
          <span className="px-3.5 py-1 rounded-full bg-[#174D3A] text-white text-xs font-bold uppercase tracking-wider">
            {post.category}
          </span>
          <div className="flex items-center gap-3 text-xs text-[#77796F]">
            <span className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#F47A20]" />
              <span>{post.publishDate}</span>
            </span>
            <span>&bull;</span>
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#174D3A]" />
              <span>{post.readTime}</span>
            </span>
          </div>
        </div>

        <h1 className="text-2xl xs:text-3xl sm:text-4xl md:text-5xl font-extrabold text-[#0F3628] tracking-tight leading-[1.2] mb-4">
          {post.title}
        </h1>

        {post.subtitle && (
          <p className="text-base sm:text-lg md:text-xl font-medium text-[#7BAE72] leading-relaxed mb-6">
            {post.subtitle}
          </p>
        )}

        {/* Author Bio Header & Interactive Share Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-4 border-y border-[#E5D6C1] mt-6">
          <div className="flex items-center gap-3">
            {post.authorAvatar ? (
              <img
                src={post.authorAvatar}
                alt={post.authorName}
                className="w-11 h-11 sm:w-12 sm:h-12 rounded-full object-cover border-2 border-[#174D3A]/20 shadow-sm"
              />
            ) : (
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#174D3A] text-white flex items-center justify-center font-bold text-sm sm:text-base">
                {post.authorName.charAt(0)}
              </div>
            )}
            <div className="flex flex-col">
              <span className="text-sm font-bold text-[#0F3628]">
                {post.authorName}
              </span>
              <span className="text-xs text-[#77796F]">
                {post.authorRole}
              </span>
            </div>
          </div>

          <BlogDetailClientActions title={post.title} />
        </div>
      </header>

      {/* ── 3. COVER IMAGE ── */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 mb-10 sm:mb-12">
        <div className="relative aspect-[16/10] sm:aspect-[16/9] rounded-2xl sm:rounded-3xl overflow-hidden shadow-xl border border-[#E5D6C1] bg-[#0F3628]">
          <img
            src={post.coverImage}
            alt={post.coverImageAlt || post.title}
            className="w-full h-full object-cover"
          />
        </div>
        {post.coverImageAlt && (
          <p className="text-xs text-center text-[#77796F] mt-3 italic">
            {post.coverImageAlt}
          </p>
        )}
      </div>

      {/* ── 4. ARTICLE BODY ── */}
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 mb-16">
        <div className="cruiser-prose">
          {renderArticleContent(post.content)}
        </div>

        {/* Tags */}
        {post.tags && post.tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-8 mt-12 border-t border-[#E5D6C1]">
            <span className="text-xs font-semibold text-[#77796F] mr-1">Tags:</span>
            {post.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-[#E5D6C1] text-xs font-medium text-[#174D3A]"
              >
                <Tag className="w-3 h-3 text-[#F47A20]" />
                <span>{tag}</span>
              </span>
            ))}
          </div>
        )}
      </main>

      {/* ── 5. AUTHOR BIO FOOTER CARD ── */}
      <section className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 mb-16">
        <div className="rounded-2xl bg-white border border-[#E5D6C1] p-6 sm:p-8 shadow-sm flex flex-col sm:flex-row items-center sm:items-start gap-6 text-center sm:text-left">
          {post.authorAvatar ? (
            <img
              src={post.authorAvatar}
              alt={post.authorName}
              className="w-16 h-16 rounded-full object-cover border-2 border-[#F47A20] shadow-md shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-[#174D3A] text-white flex items-center justify-center font-bold text-xl shrink-0">
              {post.authorName.charAt(0)}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-center sm:justify-start gap-2">
              <h3 className="text-base sm:text-lg font-bold text-[#0F3628]">
                {post.authorName}
              </h3>
              <span className="text-xs text-[#7BAE72] font-semibold">
                &bull; {post.authorRole}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#555A50] leading-relaxed">
              Contributing rider and writer for Egerton Campus Cruisers. Passioned about trail scout logistics, sustainable campus transit, and training new riders in the Rift Valley highlands.
            </p>
          </div>
        </div>
      </section>

      {/* ── 6. RELATED ARTICLES ── */}
      {relatedPosts.length > 0 && (
        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 border-t border-[#E5D6C1]">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-[#0F3628] tracking-tight">
                More Stories from the Highlands
              </h2>
              <p className="text-xs sm:text-sm text-[#77796F] mt-1">
                Explore related trails, maintenance guides, and community rider spotlights.
              </p>
            </div>
            <Link
              href="/egerton/blog"
              className="text-xs sm:text-sm font-semibold text-[#174D3A] hover:text-[#F47A20] flex items-center gap-1 transition-colors"
            >
              <span>View All</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
            {relatedPosts.map((rel) => (
              <Link
                key={rel.id}
                href={`/egerton/blog/${rel.slug}`}
                className="group flex flex-col bg-white rounded-2xl overflow-hidden border border-[#E5D6C1] shadow-sm hover:shadow-lg transition-all duration-300"
              >
                <div className="relative aspect-[16/10] overflow-hidden bg-[#0F3628]">
                  <img
                    src={rel.coverImage}
                    alt={rel.title}
                    className="w-full h-full object-cover img-zoom-hover"
                  />
                  <div className="absolute top-2.5 left-2.5">
                    <span className="px-2 py-0.5 rounded-full bg-[#174D3A]/90 text-white text-[10px] font-semibold uppercase">
                      {rel.category}
                    </span>
                  </div>
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <span className="text-[11px] text-[#77796F]">
                      {rel.publishDate} &bull; {rel.readTime}
                    </span>
                    <h3 className="text-sm font-bold text-[#0F3628] group-hover:text-[#F47A20] transition-colors line-clamp-2 mt-1">
                      {rel.title}
                    </h3>
                  </div>
                  <span className="text-xs font-semibold text-[#174D3A] flex items-center gap-1">
                    <span>Read Article</span>
                    <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ── 7. BACK TO BLOG NAVIGATION ── */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 mt-16 text-center">
        <Link
          href="/egerton/blog"
          className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#174D3A] hover:bg-[#0F3628] text-white text-xs sm:text-sm font-semibold uppercase tracking-wider transition-colors shadow-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to All Stories &amp; Guides</span>
        </Link>
      </div>
    </article>
  );
}
