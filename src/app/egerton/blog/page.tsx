'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  Calendar,
  Clock,
  User,
  ArrowRight,
  Search,
  Sparkles,
  Tag,
  Compass,
  ChevronRight,
  TrendingUp,
} from 'lucide-react';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import { VisualEditableText } from '@/components/cms/VisualEditable';
import ScrollReveal from '@/components/common/ScrollReveal';
import { BlogPostItem } from '@/lib/cms/types';
import PageHero from '@/components/public/PageHero';
import { sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';

export default function EgertonBlogPage() {
  const { content } = useEgertonPageCms('blog');
  const { content: galleryContent } = useEgertonPageCms('gallery');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const rawCategories =
    content.categories && content.categories.length > 0
      ? content.categories
      : ['Trail Guides', 'Club News', 'Maintenance', 'Community', 'Rider Stories'];
  const categories = Array.from(
    new Set([
      'All',
      ...rawCategories
        .map((c) => (typeof c === 'string' ? c.trim() : ''))
        .filter((c) => c.length > 0 && c.toLowerCase() !== 'all'),
    ])
  );

  const allPosts = (content.posts && content.posts.length > 0 ? content.posts : []).filter(
    (p) => p.status === 'published'
  );

  // Identify featured post (first marked as featured, or first published)
  const featuredPost = useMemo(() => {
    return allPosts.find((p) => p.isFeatured) || allPosts[0];
  }, [allPosts]);

  // Filter posts based on category and search query
  const filteredPosts = useMemo(() => {
    return allPosts.filter((post) => {
      const matchesCategory =
        selectedCategory === 'All' || post.category === selectedCategory;

      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        q === '' ||
        post.title.toLowerCase().includes(q) ||
        post.excerpt.toLowerCase().includes(q) ||
        post.authorName.toLowerCase().includes(q) ||
        (post.tags && post.tags.some((t) => t.toLowerCase().includes(q)));

      return matchesCategory && matchesSearch;
    });
  }, [allPosts, selectedCategory, searchQuery]);

  // For the grid, exclude the featured post if no filter or search is active to prevent duplication
  const gridPosts = useMemo(() => {
    if (selectedCategory === 'All' && searchQuery.trim() === '' && featuredPost) {
      return filteredPosts.filter((p) => p.id !== featuredPost.id);
    }
    return filteredPosts;
  }, [filteredPosts, selectedCategory, searchQuery, featuredPost]);

  return (
    <div className="w-full min-h-screen bg-[#FFF8EF] pb-20">
      {/* ── 1. HERO SECTION (Firebase Gallery + Adaptive Deep Jungle Scrim) ── */}
      <PageHero
        variant="compact"
        directImageUrl={content.heroBackgroundImage}
        placement="blog_hero"
        galleryItems={galleryContent.items}
        preferredContrastMode={content.heroContrastMode}
        preferredFocalPoint={content.heroFocalPoint}
        defaultTitle={content.heroHeadline || 'Highland Chronicles, Trail Wisdom & Club Dispatches.'}
        defaultSubtitle={content.heroDescription}
        fallbackAlt="Egerton Campus Cruisers editorial stories and guides"
        breadcrumbs={[
          { label: 'Home', href: '/egerton' },
          { label: 'Stories & Blog' },
        ]}
      >
        <div className="text-center flex flex-col items-center">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#174D3A]/90 border border-white/20 backdrop-blur-md text-[#E2EFE7] text-xs font-semibold uppercase tracking-widest mb-5 shadow-md">
            <BookOpen className="w-3.5 h-3.5 text-[#F47A20]" />
            <VisualEditableText
              pageKey="blog"
              path="heroBadge"
              label="Blog Hero Badge"
              value={content.heroBadge || 'The Cruiser Dispatch & Stories'}
              as="span"
            />
          </div>

          <VisualEditableText
            pageKey="blog"
            path="heroHeadline"
            label="Blog Hero Headline"
            value={content.heroHeadline || 'Highland Chronicles, Trail Wisdom & Club Dispatches.'}
            className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-extrabold text-white tracking-tight leading-[1.15] max-w-4xl mx-auto mb-5"
            as="h1"
          />

          <VisualEditableText
            pageKey="blog"
            path="heroDescription"
            label="Blog Hero Description"
            value={
              content.heroDescription ||
              'In-depth route guides, mechanical maintenance tutorials, athlete profiles, and the latest news from the Egerton cycling community in Nakuru County.'
            }
            className="text-sm sm:text-base md:text-lg text-[#E2EFE7] max-w-2xl mx-auto leading-relaxed mb-7"
            isMultiline
            as="p"
          />

          {/* Search Bar */}
          <div className="relative w-full max-w-xl mx-auto">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-[#77796F]">
              <Search className="w-4 h-4 text-[#174D3A]" />
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search trails, maintenance tips, stories or riders..."
              className="w-full pl-11 pr-14 py-3 sm:py-3.5 bg-white/95 border border-white/20 rounded-full text-sm text-[#242821] placeholder-[#77796F] focus:outline-none focus:border-[#F47A20] focus:ring-2 focus:ring-[#F47A20]/30 shadow-xl transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute inset-y-0 right-0 pr-4 flex items-center text-xs font-semibold text-[#77796F] hover:text-[#174D3A] cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </PageHero>

      {/* ── 2. CATEGORY PILL FILTER ── */}
      <section className="sticky top-20 sm:top-24 z-30 px-4 sm:px-6 lg:px-12 py-2.5 sm:py-3 bg-[#FFF8EF]/95 backdrop-blur-md border-y border-[#E5D6C1]/70">
        <div className="max-w-[1280px] mx-auto overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
          <div className="flex items-center justify-start sm:justify-center gap-2 py-1 w-max sm:w-full">
            {categories.map((cat) => {
              const count =
                cat === 'All'
                  ? allPosts.length
                  : allPosts.filter((p) => p.category === cat).length;
              const active = selectedCategory === cat;

              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`flex items-center gap-2 px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-full text-xs sm:text-sm font-semibold tracking-wide whitespace-nowrap transition-all duration-200 cursor-pointer ${
                    active
                      ? 'bg-[#174D3A] text-white shadow-md shadow-[#174D3A]/25'
                      : 'bg-white/90 hover:bg-white text-[#4A4E46] border border-[#E5D6C1] hover:border-[#174D3A]/30'
                  }`}
                >
                  <span>{cat}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      active ? 'bg-[#F47A20] text-white' : 'bg-[#E5D6C1]/60 text-[#555A50]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── 3. FEATURED STORY HERO CARD ── */}
      {selectedCategory === 'All' && searchQuery.trim() === '' && featuredPost && (
        <section className="px-4 sm:px-6 lg:px-12 pt-8 sm:pt-10 pb-6 max-w-[1280px] mx-auto">
          <ScrollReveal variant="up">
            <div className="relative rounded-2xl sm:rounded-3xl overflow-hidden bg-white border border-[#E5D6C1] shadow-lg hover:shadow-2xl transition-all duration-300">
              <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
                {/* Featured Cover Image */}
                <div className="lg:col-span-7 relative min-h-[220px] xs:min-h-[260px] sm:min-h-[340px] lg:min-h-full overflow-hidden bg-[#0F3628]">
                  {sanitizeCmsImageUrl(featuredPost.coverImage) ? (
                    <img
                      src={sanitizeCmsImageUrl(featuredPost.coverImage)}
                      alt={featuredPost.coverImageAlt || featuredPost.title}
                      className="w-full h-full object-cover img-zoom-hover"
                    />
                  ) : (
                    <div className="w-full h-full min-h-[240px] bg-gradient-to-br from-[#0F3628] via-[#174D3A] to-[#236B52] flex flex-col items-center justify-center p-8 text-center">
                      <BookOpen className="w-10 h-10 text-[#F47A20] mb-3" />
                      <span className="text-xs font-bold uppercase tracking-widest text-[#E2EFE7]/80">
                        {featuredPost.category}
                      </span>
                    </div>
                  )}
                  <div className="absolute top-3 sm:top-4 left-3 sm:left-4 z-10 flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F47A20] text-white text-[11px] sm:text-xs font-bold uppercase tracking-wider shadow-md">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Featured Story</span>
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#174D3A]/90 backdrop-blur-md text-white text-[11px] sm:text-xs font-semibold uppercase tracking-wider">
                      {featuredPost.category}
                    </span>
                  </div>
                </div>

                {/* Featured Text & Meta */}
                <div className="lg:col-span-5 p-5 sm:p-8 lg:p-10 flex flex-col justify-between gap-5 sm:gap-6 bg-gradient-to-br from-white to-[#FDF9F3]">
                  <div className="flex flex-col gap-2.5 sm:gap-3">
                    <div className="flex items-center gap-3 text-xs text-[#77796F]">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-[#F47A20]" />
                        <span>{featuredPost.publishDate}</span>
                      </span>
                      <span>&bull;</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#174D3A]" />
                        <span>{featuredPost.readTime}</span>
                      </span>
                    </div>

                    <Link href={`/egerton/blog/${featuredPost.slug}`} className="group">
                      <h2 className="text-lg xs:text-xl sm:text-2xl lg:text-3xl font-extrabold text-[#0F3628] group-hover:text-[#F47A20] transition-colors tracking-tight leading-snug">
                        {featuredPost.title}
                      </h2>
                    </Link>

                    {featuredPost.subtitle && (
                      <p className="text-xs sm:text-sm font-medium text-[#7BAE72]">
                        {featuredPost.subtitle}
                      </p>
                    )}

                    <p className="text-xs sm:text-sm text-[#555A50] leading-relaxed line-clamp-3">
                      {featuredPost.excerpt}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-4 sm:pt-6 border-t border-[#E5D6C1]/70">
                    <div className="flex items-center gap-2.5 sm:gap-3">
                      {sanitizeCmsImageUrl(featuredPost.authorAvatar) ? (
                        <img
                          src={sanitizeCmsImageUrl(featuredPost.authorAvatar)}
                          alt={featuredPost.authorName}
                          className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover border border-[#E5D6C1]"
                        />
                      ) : (
                        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#174D3A] text-white flex items-center justify-center font-bold text-xs sm:text-sm">
                          {featuredPost.authorName.charAt(0)}
                        </div>
                      )}
                      <div className="flex flex-col">
                        <span className="text-xs font-bold text-[#0F3628]">
                          {featuredPost.authorName}
                        </span>
                        <span className="text-[11px] text-[#77796F]">
                          {featuredPost.authorRole}
                        </span>
                      </div>
                    </div>

                    <Link
                      href={`/egerton/blog/${featuredPost.slug}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#174D3A] hover:bg-[#0F3628] text-white text-xs font-semibold uppercase tracking-wider transition-colors group"
                    >
                      <span>Read Story</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </ScrollReveal>
        </section>
      )}

      {/* ── 4. ARTICLES GRID ── */}
      <section className="px-4 sm:px-6 lg:px-12 py-10 lg:py-16 max-w-[1280px] mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-[#0F3628] tracking-tight">
              {selectedCategory === 'All' ? 'Latest Publications & Guides' : `${selectedCategory} Articles`}
            </h2>
            <p className="text-xs sm:text-sm text-[#77796F] mt-1">
              Showing {filteredPosts.length} {filteredPosts.length === 1 ? 'article' : 'articles'}
            </p>
          </div>
        </div>

        {gridPosts.length === 0 ? (
          <div className="text-center py-16 sm:py-20 bg-white/60 rounded-3xl border border-dashed border-[#E5D6C1] p-6 sm:p-8 max-w-lg mx-auto">
            <BookOpen className="w-12 h-12 text-[#A5A89D] mx-auto mb-4" />
            <h3 className="text-lg font-bold text-[#242821] mb-2">No articles found</h3>
            <p className="text-sm text-[#77796F] mb-6">
              We couldn’t find any articles matching your search query or filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('All');
                setSearchQuery('');
              }}
              className="px-5 py-2 rounded-full bg-[#174D3A] text-white text-xs font-semibold uppercase tracking-wider hover:bg-[#0F3628] transition-colors"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
            {gridPosts.map((post, index) => (
              <ScrollReveal
                key={post.id}
                variant="up"
                delay={(index % 3) === 0 ? 75 : (index % 3) === 1 ? 150 : 225}
                className="group flex flex-col bg-white rounded-2xl overflow-hidden border border-[#E5D6C1] shadow-sm hover:shadow-xl transition-all duration-300 hover:-translate-y-1"
              >
                {/* Article Cover */}
                <Link
                  href={`/egerton/blog/${post.slug}`}
                  className="relative aspect-[16/10] overflow-hidden bg-[#0F3628] block"
                >
                  {sanitizeCmsImageUrl(post.coverImage) ? (
                    <img
                      src={sanitizeCmsImageUrl(post.coverImage)}
                      alt={post.coverImageAlt || post.title}
                      loading="lazy"
                      className="w-full h-full object-cover img-zoom-hover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#0F3628] via-[#174D3A] to-[#236B52] flex flex-col items-center justify-center p-6 text-center">
                      <BookOpen className="w-8 h-8 text-[#F47A20] mb-2" />
                      <span className="text-[11px] font-bold uppercase tracking-widest text-[#E2EFE7]/80">
                        {post.category}
                      </span>
                    </div>
                  )}
                  <div className="absolute top-3 left-3 z-10">
                    <span className="px-2.5 py-1 rounded-full bg-[#174D3A]/90 backdrop-blur-md text-white text-[11px] font-semibold uppercase tracking-wider">
                      {post.category}
                    </span>
                  </div>
                </Link>

                {/* Article Body */}
                <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center gap-3 text-xs text-[#77796F]">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-[#F47A20]" />
                        <span>{post.publishDate}</span>
                      </span>
                      <span>&bull;</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-[#174D3A]" />
                        <span>{post.readTime}</span>
                      </span>
                    </div>

                    <Link href={`/egerton/blog/${post.slug}`} className="group/title">
                      <h3 className="text-lg font-bold text-[#0F3628] group-hover/title:text-[#F47A20] transition-colors leading-snug line-clamp-2">
                        {post.title}
                      </h3>
                    </Link>

                    <p className="text-xs sm:text-sm text-[#555A50] leading-relaxed line-clamp-3">
                      {post.excerpt}
                    </p>
                  </div>

                  {/* Author Footer */}
                  <div className="pt-4 border-t border-[#E5D6C1]/70 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      {sanitizeCmsImageUrl(post.authorAvatar) ? (
                        <img
                          src={sanitizeCmsImageUrl(post.authorAvatar)}
                          alt={post.authorName}
                          className="w-8 h-8 rounded-full object-cover border border-[#E5D6C1]"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-[#174D3A] text-white flex items-center justify-center font-bold text-xs">
                          {post.authorName.charAt(0)}
                        </div>
                      )}
                      <div className="flex flex-col">
                        <span className="text-xs font-semibold text-[#242821]">
                          {post.authorName}
                        </span>
                        <span className="text-[10px] text-[#77796F]">
                          {post.authorRole}
                        </span>
                      </div>
                    </div>

                    <Link
                      href={`/egerton/blog/${post.slug}`}
                      className="p-2 rounded-full text-[#174D3A] hover:bg-[#174D3A] hover:text-white transition-colors"
                      aria-label={`Read ${post.title}`}
                    >
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              </ScrollReveal>
            ))}
          </div>
        )}
      </section>

      {/* ── 5. NEWSLETTER / DISPATCH CTA ── */}
      <section className="px-4 sm:px-6 lg:px-12 py-12 max-w-[1280px] mx-auto">
        <ScrollReveal variant="up">
          <div className="rounded-3xl bg-[#174D3A] text-white p-8 sm:p-12 lg:p-16 border border-white/10 shadow-xl flex flex-col md:flex-row items-center justify-between gap-8">
            <div className="flex flex-col gap-3 max-w-xl text-center md:text-left">
              <span className="text-xs font-bold uppercase tracking-wider text-[#F47A20]">
                Highland Dispatch
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                Get Fresh Trail Guides and GPX Tracks
              </h2>
              <p className="text-sm text-[#E2EFE7] leading-relaxed">
                Join our student rider community newsletter for fortnightly route notes, maintenance clinics, and early festival announcements.
              </p>
            </div>

            <div className="w-full md:w-auto flex flex-col sm:flex-row items-center gap-3">
              <input
                type="email"
                placeholder="Enter your student email..."
                className="w-full sm:w-72 px-4 py-3 rounded-full bg-white/15 border border-white/20 text-white placeholder-white/60 text-sm focus:outline-none focus:ring-2 focus:ring-[#F47A20]"
              />
              <button
                type="button"
                className="w-full sm:w-auto px-6 py-3 rounded-full bg-[#F47A20] hover:bg-[#E06810] text-white font-semibold text-xs sm:text-sm uppercase tracking-wider shadow-md transition-all whitespace-nowrap cursor-pointer"
              >
                Subscribe
              </button>
            </div>
          </div>
        </ScrollReveal>
      </section>
    </div>
  );
}
