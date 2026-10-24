import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import JsonLd from '@/components/seo/JsonLd';
import { getArticleSchema, getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';
import { BLOG_POSTS, getBlogPostBySlug, getAllBlogSlugs } from '@/lib/blogData';
import { Calendar, Clock, ArrowLeft, ArrowRight, User, Share2, Bike } from 'lucide-react';
import { format } from 'date-fns';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return getAllBlogSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogPostBySlug(slug);

  if (!post) {
    return {
      title: 'Article Not Found',
    };
  }

  const canonicalUrl = getCanonicalUrl(`/blog/${post.slug}`);

  return {
    title: post.title,
    description: post.description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: post.title,
      description: post.description,
      url: canonicalUrl,
      type: 'article',
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt || post.publishedAt,
      authors: [post.authorName],
    },
    twitter: {
      card: 'summary_large_image',
      title: post.title,
      description: post.description,
    },
  };
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;
  const post = getBlogPostBySlug(slug);

  if (!post) {
    notFound();
  }

  const articleSchema = getArticleSchema({
    title: post.title,
    description: post.description,
    slug: post.slug,
    publishedAt: post.publishedAt,
    updatedAt: post.updatedAt,
    authorName: post.authorName,
  });

  const breadcrumbsSchema = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Blog', url: '/blog' },
    { name: post.title, url: `/blog/${post.slug}` },
  ]);

  // Render markdown-like sections cleanly
  const paragraphs = post.content.split('\n\n');

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <JsonLd data={[articleSchema, breadcrumbsSchema]} />
      <PublicNavbar />

      <main className="flex-1">
        {/* Article Header */}
        <article className="py-12 sm:py-16">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
            <Link
              href="/blog"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-emerald-800 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to all guides</span>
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

            {/* Article Body */}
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

                if (trimmed.startsWith('1. ') || trimmed.startsWith('2. ') || trimmed.startsWith('3. ') || trimmed.startsWith('4. ')) {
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

            {/* Article Callout Banner */}
            <div className="mt-12 p-8 rounded-3xl bg-emerald-950 text-white space-y-4">
              <div className="flex items-center gap-2 text-emerald-400 font-mono text-xs font-semibold">
                <Bike className="w-4 h-4" /> Cycleflow Cloud Platform
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-white">
                Put these operational principles into practice
              </h2>
              <p className="text-emerald-200 text-xs sm:text-sm leading-relaxed max-w-xl">
                Cycleflow was built specifically to execute these best practices automatically — from proactive wear balancing to anti-conflict reservation holds.
              </p>
              <div className="pt-2">
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold rounded-xl text-xs sm:text-sm shadow-md transition-colors"
                >
                  <span>Start Free 14-Day Trial</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </div>
        </article>
      </main>

      <PublicFooter />
    </div>
  );
}
