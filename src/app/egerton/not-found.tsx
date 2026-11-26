import Link from 'next/link';
import { ArrowLeft, Compass, Bike, MapPin } from 'lucide-react';

export default function EgertonNotFound() {
  return (
    <div className="min-h-[75vh] bg-[#FAF6EF] flex items-center justify-center px-4 sm:px-6 py-24">
      <div className="max-w-xl w-full bg-white rounded-3xl border border-[#E5D6C1] shadow-lg p-8 sm:p-12 text-center flex flex-col items-center gap-6">
        <div className="w-16 h-16 rounded-2xl bg-[#0F3628] text-white flex items-center justify-center shadow-md relative">
          <Compass className="w-8 h-8 text-[#F47A20]" />
        </div>

        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F1E6D5] text-[#174D3A] text-xs font-bold uppercase tracking-wider">
            <MapPin className="w-3.5 h-3.5 text-[#F47A20]" />
            Trailhead 404
          </span>
          <h1 className="font-headline-xl text-[#0F3628] tracking-tight pt-1">
            Off the Mapped Trail
          </h1>
          <p className="text-sm sm:text-base text-[#555A50] leading-relaxed">
            This story, route, or destination could not be found on the Egerton Campus Cruisers map. Let&apos;s get you back onto clear singletrack.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2 w-full">
          <Link
            href="/egerton"
            className="btn-primary-adventure text-xs sm:text-sm inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </Link>
          <Link
            href="/egerton/rides"
            className="px-5 py-3 rounded-full bg-[#FAF6EF] hover:bg-[#F1E6D5] text-[#174D3A] border border-[#E5D6C1] text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-2"
          >
            <Compass className="w-4 h-4 text-[#F47A20]" />
            <span>Rides &amp; Trails</span>
          </Link>
          <Link
            href="/portal/egerton"
            className="px-5 py-3 rounded-full bg-[#174D3A] hover:bg-[#0F3628] text-white text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-2"
          >
            <Bike className="w-4 h-4 text-[#F47A20]" />
            <span>Explore Bikes</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
