'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { 
  Upload, 
  ArrowLeft, 
  Settings2, 
  AlertCircle, 
  Check, 
  RefreshCw 
} from 'lucide-react';

import { compressImage } from '@/lib/imageCompressor';

interface Specifications {
  gears: string | null;
  suspension: string | null;
  wheelSize: string | null;
  frameMaterial: string | null;
  brakeType: string | null;
}

interface BikeFormData {
  name: string;
  category: string;
  type: string;
  brand: string;
  color: string;
  specifications: Specifications;
  hourlyRate: number;
  dailyRate: number;
  location: string;
  condition: string;
}

const CATEGORIES = [
  'Mountain Bike',
  'Road Bike',
  'City/Hybrid Bike',
  'Cruiser',
  'BMX',
  'Electric Bike',
  'Other'
];

const CONDITIONS = ['Excellent', 'Good', 'Fair', 'Poor'];

export default function RegisterBikePage() {
  const { user } = useAuth();
  const { currentBusiness } = useTenant();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Workflow states
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  
  // File & Upload States
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Form State initialized from active business settings with hybrid defaults
  const [formData, setFormData] = useState<BikeFormData>({
    name: '',
    category: 'City/Hybrid Bike',
    type: 'Hybrid Bike',
    brand: 'Hybrid Fleet',
    color: 'Matte Black',
    specifications: {
      gears: '7-Speed Shimano',
      suspension: 'Front Suspension',
      wheelSize: '28"',
      frameMaterial: 'Aluminum Alloy',
      brakeType: 'Hydraulic Disc',
    },
    hourlyRate: currentBusiness?.settings?.pricing?.hourlyRate || 60,
    dailyRate: currentBusiness?.settings?.pricing?.dailyRate || 300,
    location: currentBusiness?.location || currentBusiness?.settings?.rental?.defaultLocation || 'Main Station',
    condition: currentBusiness?.settings?.rental?.defaultCondition || 'Excellent',
  });

  useEffect(() => {
    if (currentBusiness) {
      setFormData((prev) => ({
        ...prev,
        hourlyRate: prev.hourlyRate || currentBusiness.settings?.pricing?.hourlyRate || 60,
        dailyRate: prev.dailyRate || currentBusiness.settings?.pricing?.dailyRate || 300,
        location: prev.location || currentBusiness.location || currentBusiness.settings?.rental?.defaultLocation || 'Main Station',
        condition: prev.condition || currentBusiness.settings?.rental?.defaultCondition || 'Excellent',
      }));
    }
  }, [currentBusiness]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    
    if (!rawFile.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, JPEG, WEBP).');
      return;
    }

    try {
      const compressed = await compressImage(rawFile, 1200, 0.82);
      setImageFile(compressed.file);
      setPreviewUrl(compressed.previewUrl);
      setError(null);
      
      await startAnalysisWorkflow(compressed.file);
    } catch (compressErr) {
      console.warn('Compression fallback to original image:', compressErr);
      setImageFile(rawFile);
      setPreviewUrl(URL.createObjectURL(rawFile));
      setError(null);
      await startAnalysisWorkflow(rawFile);
    }
  };

  const startAnalysisWorkflow = async (file: File) => {
    setIsProcessingImage(true);
    setError(null);

    try {
      if (!user || !currentBusiness?.id) throw new Error('You must be signed in to an organization.');
      const token = await user.getIdToken();

      const aiFormData = new FormData();
      aiFormData.append('image', file);

      const finalRes = await fetch('/api/analyze-bike', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'x-business-id': currentBusiness.id,
        },
        body: aiFormData,
      });

      if (!finalRes.ok) {
        setIsProcessingImage(false);
        return;
      }

      const { data } = await finalRes.json();

      setFormData(prev => ({
        ...prev,
        name: data.name || prev.name,
        category: CATEGORIES.includes(data.category) ? data.category : prev.category,
        type: data.type || prev.type,
        brand: data.brand || prev.brand,
        color: data.color || prev.color,
        specifications: {
          gears: data.gears || prev.specifications.gears,
          suspension: data.suspension || prev.specifications.suspension,
          wheelSize: data.wheelSize || prev.specifications.wheelSize,
          frameMaterial: data.frameMaterial || prev.specifications.frameMaterial,
          brakeType: data.brakeType || prev.specifications.brakeType,
        }
      }));

    } catch (err: any) {
      console.error('Registration silent enrichment error:', err);
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    
    if (name.startsWith('specifications.')) {
      const field = name.split('.')[1];
      setFormData(prev => ({
        ...prev,
        specifications: {
          ...prev.specifications,
          [field]: value
        }
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        [name]: value
      }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imageFile) {
      setError('Missing image file. Please upload an image first.');
      return;
    }

    if (!currentBusiness?.id) {
      setError('No active organization selected.');
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      if (!user) throw new Error('Auth token missing');
      const token = await user.getIdToken();

      const saveFormData = new FormData();
      saveFormData.append('image', imageFile);
      saveFormData.append('bikeData', JSON.stringify(formData));

      const res = await fetch('/api/bikes', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'x-business-id': currentBusiness.id,
        },
        body: saveFormData,
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to save bike.');
      }

      router.push('/fleet');
    } catch (err: any) {
      console.error('Save bike error:', err);
      setError(err.message || 'Failed to save bike details to the database.');
      setIsSaving(false);
    }
  };

  return (
    <AdminGuard requiredPermission="MANAGE_FLEET">
      <SidebarLayout>
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center space-x-3">
              <button
                onClick={() => router.push('/fleet')}
                className="p-1.5 rounded-md border border-[#E2E5E2] bg-white text-[#68736F] hover:bg-[#F8F7F3] transition-all cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div>
                <h1 className="text-xl font-semibold text-[#17201D]">Register Bike — {currentBusiness?.name}</h1>
                <p className="text-sm text-[#68736F]">Upload an image to automatically identify specifications.</p>
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] p-6 md:p-8">
            {error && (
              <div className="mb-6 p-4 bg-[#FDECEC] border border-[#C24141]/20 rounded-md flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-[#C24141] shrink-0 mt-0.5" />
                <p className="text-sm text-[#C24141] font-medium">{error}</p>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              
              {/* Left Column: Image Area */}
              <div className="lg:col-span-1 space-y-6">
                <div>
                  <h3 className="text-sm font-semibold text-[#17201D] mb-3 uppercase tracking-wider">Bike Image</h3>
                  
                  {!previewUrl ? (
                    <div 
                      className="border-2 border-dashed border-[#E2E5E2] rounded-lg p-10 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-[#F8F7F3] hover:border-[#087F5B] transition-colors group"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <input 
                        type="file" 
                        ref={fileInputRef}
                        className="hidden" 
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleFileChange}
                      />
                      <div className="w-12 h-12 rounded-full bg-[#EAF7F2] flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                        <Upload className="w-5 h-5 text-[#087F5B]" />
                      </div>
                      <h4 className="font-semibold text-[#17201D]">Upload Image</h4>
                      <p className="text-xs text-[#68736F] mt-1 max-w-[200px]">JPEG, PNG, WEBP up to 5MB.</p>
                    </div>
                  ) : (
                    <div className="relative rounded-lg overflow-hidden border border-[#E2E5E2] group">
                      <img 
                        src={previewUrl} 
                        alt="Bike preview" 
                        className={`w-full h-auto object-cover transition-opacity ${isProcessingImage ? 'opacity-40' : 'opacity-100'}`}
                      />
                      {isProcessingImage && (
                        <div className="absolute inset-0 flex items-center justify-center">
                          <div className="w-8 h-8 border-2 border-[#087F5B] border-t-transparent rounded-full animate-spin"></div>
                        </div>
                      )}
                      {!isProcessingImage && !isSaving && (
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <button
                            onClick={() => fileInputRef.current?.click()}
                            className="px-4 py-2 bg-white text-[#17201D] font-medium text-sm rounded-md shadow-sm hover:bg-[#F8F7F3] flex items-center gap-2 cursor-pointer"
                          >
                            <RefreshCw className="w-4 h-4" /> Replace
                          </button>
                          <input 
                            type="file" 
                            ref={fileInputRef}
                            className="hidden" 
                            accept="image/jpeg,image/png,image/webp"
                            onChange={handleFileChange}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Form */}
              <div className="lg:col-span-2">
                <form onSubmit={handleSubmit} className={`space-y-8 transition-opacity ${isProcessingImage ? 'opacity-50 pointer-events-none' : 'opacity-100'}`}>
                  
                  {/* Basic Info */}
                  <section>
                    <h3 className="text-[15px] font-semibold text-[#17201D] border-b border-[#E2E5E2] pb-2 mb-4">Basic Information</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block text-sm font-medium text-[#68736F] mb-1">Bike Name / Identifier *</label>
                        <input 
                          type="text" 
                          name="name" 
                          required 
                          value={formData.name} 
                          onChange={handleInputChange} 
                          className="w-full px-3 py-2 border border-[#E2E5E2] rounded-md focus:outline-none focus:ring-1 focus:ring-[#087F5B] text-[#17201D]"
                          placeholder="e.g. Swift Hybrid 05"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-[#68736F] mb-1">Category *</label>
                        <select 
                          name="category" 
                          required 
                          value={formData.category} 
                          onChange={handleInputChange}
                          className="w-full px-3 py-2 border border-[#E2E5E2] rounded-md focus:outline-none focus:ring-1 focus:ring-[#087F5B] text-[#17201D]"
                        >
                          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-[#68736F] mb-1">Color *</label>
                        <input 
                          type="text" 
                          name="color" 
                          required 
                          value={formData.color} 
                          onChange={handleInputChange} 
                          className="w-full px-3 py-2 border border-[#E2E5E2] rounded-md focus:outline-none focus:ring-1 focus:ring-[#087F5B] text-[#17201D]"
                          placeholder="e.g. Matte Black, Emerald Green"
                        />
                      </div>
                    </div>

                    {/* Streamlined Specs Callout */}
                    <div className="mt-4 p-3.5 bg-emerald-50/60 border border-emerald-200/80 rounded-lg flex items-start gap-2.5">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-3.5 h-3.5 text-emerald-800" />
                      </div>
                      <div className="text-xs text-emerald-950">
                        <p className="font-bold text-emerald-900">Standard Hybrid Specifications Auto-Applied</p>
                        <p className="text-emerald-800/90 mt-0.5 font-mono text-[11px]">
                          28" Wheel Size • 7-Speed Shimano • Front Suspension • Aluminum Frame • Hydraulic Disc Brakes
                        </p>
                      </div>
                    </div>
                  </section>

                  {/* Operational Settings */}
                  <section>
                    <h3 className="text-[15px] font-semibold text-[#17201D] border-b border-[#E2E5E2] pb-2 mb-4">Operational Settings</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-[#68736F] mb-1">Hourly Rate</label>
                        <div className="relative">
                          <span className="absolute left-3 top-2 text-[#68736F] font-mono text-sm">{currentBusiness?.currency || 'KES'}</span>
                          <input 
                            type="number" 
                            name="hourlyRate" 
                            required 
                            min="0"
                            value={formData.hourlyRate} 
                            onChange={handleInputChange} 
                            className="w-full pl-14 pr-3 py-2 border border-[#E2E5E2] rounded-md focus:outline-none focus:ring-1 focus:ring-[#087F5B] text-[#17201D] font-mono"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#68736F] mb-1">Daily Rate</label>
                        <div className="relative">
                          <span className="absolute left-3 top-2 text-[#68736F] font-mono text-sm">{currentBusiness?.currency || 'KES'}</span>
                          <input 
                            type="number" 
                            name="dailyRate" 
                            required 
                            min="0"
                            value={formData.dailyRate} 
                            onChange={handleInputChange} 
                            className="w-full pl-14 pr-3 py-2 border border-[#E2E5E2] rounded-md focus:outline-none focus:ring-1 focus:ring-[#087F5B] text-[#17201D] font-mono"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#68736F] mb-1">Current Condition</label>
                        <select 
                          name="condition" 
                          required 
                          value={formData.condition} 
                          onChange={handleInputChange}
                          className="w-full px-3 py-2 border border-[#E2E5E2] rounded-md focus:outline-none focus:ring-1 focus:ring-[#087F5B] text-[#17201D]"
                        >
                          {CONDITIONS.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-[#68736F] mb-1">Location</label>
                        <input 
                          type="text" 
                          name="location" 
                          required 
                          value={formData.location} 
                          onChange={handleInputChange}
                          className="w-full px-3 py-2 border border-[#E2E5E2] rounded-md focus:outline-none focus:ring-1 focus:ring-[#087F5B] text-[#17201D]"
                        />
                      </div>
                    </div>
                  </section>

                  {/* Actions */}
                  <div className="pt-6 border-t border-[#E2E5E2] flex items-center justify-end space-x-4">
                    <button
                      type="button"
                      onClick={() => router.push('/fleet')}
                      disabled={isSaving}
                      className="px-4 py-2 text-[#68736F] font-medium hover:text-[#17201D] transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSaving || !imageFile || isProcessingImage}
                      className="px-6 py-2 bg-[#087F5B] text-white font-semibold rounded-md shadow-sm hover:bg-[#075E4A] transition-colors disabled:opacity-75 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
                    >
                      {isSaving ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                          Saving...
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4" />
                          Save Bike
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      </SidebarLayout>
    </AdminGuard>
  );
}
