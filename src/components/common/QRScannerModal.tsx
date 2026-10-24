'use client';

import { useState, useEffect, useRef } from 'react';
import { Bike } from '@/lib/types';
import { X, Camera, QrCode, AlertCircle, ArrowRight, Zap, Check } from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';

interface QRScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  bikes: Bike[];
  onSelectBikeForRental: (bike: Bike) => void;
  onSelectBikeForReturn: (bike: Bike) => void;
}

export default function QRScannerModal({
  isOpen,
  onClose,
  bikes,
  onSelectBikeForRental,
  onSelectBikeForReturn,
}: QRScannerModalProps) {
  const [manualCode, setManualCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [matchedBike, setMatchedBike] = useState<Bike | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const readerElementId = 'cycleflow-qr-reader';

  const handleProcessCode = (rawPayload: string) => {
    let bikeCodeToFind = rawPayload.trim();

    // Check if payload is structured JSON
    try {
      if (rawPayload.startsWith('{') && rawPayload.endsWith('}')) {
        const parsed = JSON.parse(rawPayload);
        if (parsed.bikeCode) {
          bikeCodeToFind = parsed.bikeCode;
        } else if (parsed.bikeId) {
          const found = bikes.find((b) => b.id === parsed.bikeId);
          if (found) {
            setMatchedBike(found);
            setError(null);
            return;
          }
        }
      }
    } catch {
      // Not JSON, treat as raw text/code
    }

    // Lookup in fleet by bikeCode (case-insensitive) or bike ID
    const found = bikes.find(
      (b) =>
        b.bikeCode.toLowerCase() === bikeCodeToFind.toLowerCase() ||
        b.id.toLowerCase() === bikeCodeToFind.toLowerCase() ||
        b.name.toLowerCase() === bikeCodeToFind.toLowerCase()
    );

    if (found) {
      setMatchedBike(found);
      setError(null);
    } else {
      setError(`No bicycle found matching code "${bikeCodeToFind}". Please verify the sticker.`);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      if (scannerRef.current && isScanning) {
        scannerRef.current.stop().catch(() => {});
      }
      setMatchedBike(null);
      setManualCode('');
      setError(null);
      return;
    }

    let isMounted = true;

    const startScanner = async () => {
      try {
        // Wait for DOM element
        await new Promise((r) => setTimeout(r, 200));
        const element = document.getElementById(readerElementId);
        if (!element || !isMounted) return;

        const html5QrCode = new Html5Qrcode(readerElementId);
        scannerRef.current = html5QrCode;

        await html5QrCode.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
          },
          (decodedText) => {
            handleProcessCode(decodedText);
            html5QrCode.stop().catch(() => {});
            setIsScanning(false);
          },
          () => {
            // Frame scan miss, ignore
          }
        );

        if (isMounted) {
          setIsScanning(true);
        }
      } catch (err: any) {
        console.warn('Camera scan could not start or permission denied:', err);
        if (isMounted) {
          setError('Camera permission needed or camera unavailable. You can enter the Bike Code manually below.');
        }
      }
    };

    startScanner();

    return () => {
      isMounted = false;
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    handleProcessCode(manualCode);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/70 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-stone-200 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 flex items-center justify-center text-emerald-800">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-stone-900 font-heading">Scan Bike QR Code</h3>
              <p className="text-xs text-stone-500 font-mono">Quick Dispatch & Return</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5">
          {/* Camera Viewport */}
          <div className="relative rounded-xl overflow-hidden bg-stone-900 aspect-square max-h-64 flex flex-col items-center justify-center border-2 border-dashed border-stone-700">
            <div id={readerElementId} className="w-full h-full"></div>
            {matchedBike && (
              <div className="absolute inset-0 bg-[#0f3a2b]/90 backdrop-blur-xs flex flex-col items-center justify-center text-white p-4 text-center animate-in fade-in">
                <div className="w-12 h-12 rounded-full bg-emerald-400/20 flex items-center justify-center mb-2">
                  <Check className="w-6 h-6 text-emerald-300" />
                </div>
                <p className="text-xs uppercase font-mono font-bold tracking-wider text-emerald-300">
                  Bicycle Identified
                </p>
                <h4 className="text-xl font-mono font-black mt-1">{matchedBike.bikeCode}</h4>
                <p className="text-xs text-stone-200 mt-0.5">{matchedBike.name}</p>
                <span
                  className={`mt-2 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase font-mono ${
                    matchedBike.status === 'AVAILABLE'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : matchedBike.status === 'RENTED'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                      : 'bg-red-500/20 text-red-300 border border-red-400/30'
                  }`}
                >
                  Status: {matchedBike.status}
                </span>
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Result Actions */}
          {matchedBike ? (
            <div className="space-y-3 pt-2">
              {matchedBike.status === 'AVAILABLE' ? (
                <button
                  onClick={() => {
                    onSelectBikeForRental(matchedBike);
                    onClose();
                  }}
                  className="w-full py-3 bg-[#174A3A] hover:bg-[#123B30] text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Zap className="w-4 h-4 text-emerald-300" /> Start New Rental for {matchedBike.bikeCode}
                </button>
              ) : matchedBike.status === 'RENTED' ? (
                <button
                  onClick={() => {
                    onSelectBikeForReturn(matchedBike);
                    onClose();
                  }}
                  className="w-full py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4" /> Process Return for {matchedBike.bikeCode}
                </button>
              ) : (
                <div className="p-3 bg-stone-100 rounded-xl text-center text-xs text-stone-600 font-medium">
                  Bike {matchedBike.bikeCode} is currently in {matchedBike.status} status.
                </div>
              )}

              <button
                type="button"
                onClick={() => setMatchedBike(null)}
                className="w-full py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Scan Another Bicycle
              </button>
            </div>
          ) : (
            /* Manual Entry Form */
            <form onSubmit={handleManualSubmit} className="space-y-2 pt-2 border-t border-stone-100">
              <label className="block text-xs font-semibold text-stone-600">
                Or Enter Bike Code Manually
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="e.g. SP-001 or 001"
                  className="flex-1 px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#174A3A] hover:bg-[#123B30] text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                >
                  Lookup
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
