import type { Metadata } from 'next';
import Link from 'next/link';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import JsonLd from '@/components/seo/JsonLd';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';
import { BLOG_POSTS } from '@/lib/blogData';
import { BookOpen, Calendar, Clock, ArrowRight, User } from 'lucide-react';
import { format } from 'date-fns';

export const metadata: Metadata = {
  title: 'Blog & Operational Guides — Bike Rental Business Strategies',
  description:
    'In-depth operational playbooks, fleet maintenance strategies, and pricing guides for bike rental operators, fleets, and tourism mobility shops.',
  alternates: {
    canonical: getCanonicalUrl('/blog'),
  },
  openGraph: {
    title: 'Cycleflow Blog — Guides for Bike Rental Operators',
    description:
      'Practical guides on managing bike fleets, preventing reservation conflicts, and optimizing rental pricing.',
    url: getCanonicalUrl('/blog'),
  },
};

export default function BlogIndexPage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Blog', url: '/blog' },
  ]);

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <JsonLd data={breadcrumbs} />
      <PublicNavbar />

      <main className="flex-1">
        {/* Header */}
        <section className="pt-12 pb-14 sm:pt-16 sm:pb-20 border-b border-[#E2E5E2] bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
              <BookOpen className="w-3.5 h-3.5" /> Editorial & Operational Knowledge
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900">
              The Bike Rental Playbook
            </h1>
            <p className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed">
              Actionable operational strategies, fleet maintenance benchmarks, and pricing tactics written specifically for commercial bike rental businesses.
            </p>
          </div>
        </section>

        {/* Articles List */}
        <section className="py-16 sm:py-24">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {BLOG_POSTS.map((post) => (
                <article
                  key={post.slug}
                  className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs hover:border-emerald-600/40 hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div className="p-6 space-y-3">
                    <div className="flex items-center justify-between text-xs text-stone-400 font-mono">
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
                        {post.title}
                      </Link>
                    </h2>

                    <p className="text-xs sm:text-sm text-stone-600 line-clamp-3 leading-relaxed">
                      {post.description}
                    </p>
                  </div>

                  <div className="px-6 pb-6 pt-2 border-t border-stone-100 flex items-center justify-between text-xs text-stone-500">
                    <span className="flex items-center gap-1 font-mono">
                      <Calendar className="w-3.5 h-3.5 text-stone-400" />
                      {format(new Date(post.publishedAt), 'dd MMM yyyy')}
                    </span>
                    <Link
                      href={`/blog/${post.slug}`}
                      className="font-bold text-emerald-800 hover:text-emerald-950 inline-flex items-center gap-1"
                    >
                      <span>Read guide</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
