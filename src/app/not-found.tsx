import Link from 'next/link';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import { Bike, ArrowLeft, Home, Compass } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <PublicNavbar />

      <main className="flex-1 flex items-center justify-center py-20 px-4">
        <div className="max-w-md w-full text-center space-y-6">
          <div className="w-16 h-16 rounded-2xl bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-500 mx-auto">
            <Compass className="w-8 h-8 text-emerald-800" />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-mono font-bold uppercase text-emerald-800 tracking-wider">
              404 Error
            </p>
            <h1 className="text-3xl font-extrabold text-stone-900">Page Not Found</h1>
            <p className="text-sm text-stone-600 leading-relaxed">
              The page you're looking for doesn't exist, has been moved, or is located in a private operator workspace.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link
              href="/"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-emerald-800 text-white rounded-xl text-xs sm:text-sm font-bold shadow-xs hover:bg-emerald-900 transition-colors"
            >
              <Home className="w-4 h-4" />
              <span>Back to Homepage</span>
            </Link>
            <Link
              href="/features"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-white border border-stone-300 text-stone-700 rounded-xl text-xs sm:text-sm font-semibold hover:bg-stone-50 transition-colors"
            >
              <span>Explore Features</span>
            </Link>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
