'use client';

import { useState, useEffect, useMemo } from 'react';
import { Bike } from '@/lib/types';
import { X, Printer, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import PlatformLogo from '@/components/common/PlatformLogo';

interface PrintableQRModalProps {
  isOpen: boolean;
  onClose: () => void;
  bikes: Bike[];
  businessName: string;
  businessId: string;
}

interface QRCardData {
  bikeId: string;
  bikeCode: string;
  bikeName: string;
  category: string;
  hourlyRate: number;
  qrDataUrl: string;
}

export default function PrintableQRModal({
  isOpen,
  onClose,
  bikes,
  businessName,
  businessId,
}: PrintableQRModalProps) {
  const [qrList, setQrList] = useState<QRCardData[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [loading, setLoading] = useState<boolean>(true);

  const bikesKey = useMemo(
    () => bikes.map((b) => `${b.id}:${b.bikeCode}:${b.name}`).join('|'),
    [bikes]
  );

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    const generateAllQRs = async () => {
      setLoading(true);
      const generatedResults = await Promise.all(
        bikes.map(async (bike): Promise<QRCardData | null> => {
          const payload = JSON.stringify({
            cycleflow: 'v1',
            businessId: bike.businessId || businessId,
            bikeId: bike.id,
            bikeCode: bike.bikeCode,
          });

          try {
            const qrDataUrl = await QRCode.toDataURL(payload, {
              errorCorrectionLevel: 'H',
              margin: 2,
              width: 250,
              color: {
                dark: '#0f3a2b',
                light: '#ffffff',
              },
            });

            return {
              bikeId: bike.id,
              bikeCode: bike.bikeCode,
              bikeName: bike.name,
              category: bike.category,
              hourlyRate: bike.hourlyRate || 60,
              qrDataUrl,
            };
          } catch (err) {
            console.error(`Failed to generate QR for ${bike.bikeCode}`, err);
            return null;
          }
        })
      );

      if (!cancelled) {
        setQrList(generatedResults.filter((item): item is QRCardData => item !== null));
        setLoading(false);
      }
    };

    generateAllQRs();
    return () => {
      cancelled = true;
    };
  }, [isOpen, bikesKey, businessId]);

  if (!isOpen) return null;

  const categories = ['ALL', ...Array.from(new Set(bikes.map((b) => b.category)))];
  const filteredList =
    selectedCategory === 'ALL'
      ? qrList
      : qrList.filter((item) => item.category === selectedCategory);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/70 backdrop-blur-sm print:p-0 print:bg-white">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden border border-stone-200 print:shadow-none print:border-none print:max-h-none print:w-full">
        {/* Header - Hidden in Print */}
        <div className="px-6 py-4 border-b border-stone-200 bg-stone-50 flex items-center justify-between print:hidden">
          <div className="flex items-center gap-3">
            <PlatformLogo
              forcePlatform={true}
              size="sm"
              className="w-9 h-9 rounded-lg bg-[#174A3A]/10 border border-[#174A3A]/20 p-1 flex items-center justify-center shrink-0"
            />
            <div>
              <h3 className="text-base font-bold text-stone-900 font-heading">Printable Fleet QR Stickers</h3>
              <p className="text-xs text-stone-500 font-mono">
                {businessName} • {filteredList.length} stickers ready
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-xs font-semibold text-stone-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c === 'ALL' ? 'All Categories' : c}
                </option>
              ))}
            </select>

            <button
              onClick={handlePrint}
              className="px-4 py-2 bg-[#174A3A] hover:bg-[#123B30] text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-sm transition-all cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Print Sticker Sheet
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-200 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body - Printable Grid */}
        <div className="p-6 overflow-y-auto flex-1 custom-scrollbar print:p-0 print:overflow-visible">
          {loading ? (
            <div className="py-24 flex flex-col items-center justify-center">
              <div className="w-8 h-8 border-3 border-emerald-600/20 border-t-emerald-600 rounded-full animate-spin mb-3"></div>
              <p className="text-xs text-stone-500 font-mono">Generating High-Res QR Vectors...</p>
            </div>
          ) : filteredList.length === 0 ? (
            <div className="text-center py-16 text-stone-400 text-sm">No bicycles found for this selection.</div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 print:grid-cols-3 print:gap-4 print:m-4">
              {filteredList.map((item) => (
                <div
                  key={item.bikeId}
                  className="border-2 border-stone-900 rounded-xl p-3 bg-white flex flex-col items-center text-center shadow-xs page-break-inside-avoid relative overflow-hidden"
                >
                  {/* Top Branding Badge */}
                  <div className="w-full border-b-2 border-stone-900 pb-1.5 mb-2 flex items-center justify-between">
                    <span className="text-[9px] font-black uppercase tracking-wider text-stone-900 font-sans truncate pr-1">
                      {businessName}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <PlatformLogo forcePlatform={true} size="xs" className="w-3.5 h-3.5 rounded-xs" />
                      <span className="text-[8px] font-bold px-1.5 py-0.2 rounded bg-stone-900 text-white font-mono">
                        CYCLEFLOW
                      </span>
                    </div>
                  </div>

                  {/* QR Image */}
                  <img
                    src={item.qrDataUrl}
                    alt={`QR for ${item.bikeCode}`}
                    className="w-32 h-32 object-contain my-1"
                  />

                  {/* Bike Identifier */}
                  <div className="w-full border-t-2 border-stone-900 pt-1.5 mt-1">
                    <p className="text-lg font-mono font-black text-stone-950 tracking-tight leading-none">
                      {item.bikeCode}
                    </p>
                    <p className="text-[10px] font-bold text-stone-700 truncate mt-1">{item.bikeName}</p>
                    <p className="text-[9px] text-stone-500 font-mono mt-0.5">
                      Scan to Rent • KES {item.hourlyRate}/hr
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Note - Hidden in Print */}
        <div className="px-6 py-3 bg-stone-50 border-t border-stone-200 text-stone-500 text-xs flex justify-between items-center print:hidden">
          <span>💡 Tip: Print on adhesive A4 sticker paper and affix to bicycle handlebars or top tubes.</span>
          <button
            onClick={onClose}
            className="px-3 py-1.5 bg-white border border-stone-200 text-stone-600 rounded-md hover:bg-stone-100 font-medium text-xs cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
