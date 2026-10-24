'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  Calendar,
  Clock,
  MapPin,
  Users,
  ShieldCheck,
  AlertCircle,
  Sparkles,
  RefreshCw,
  Trophy,
  CheckCircle2,
  ImageIcon,
  Compass,
  Check,
  Plus,
  X,
  UploadCloud,
  Camera,
  Trash2,
} from 'lucide-react';
import SafetyGuidelinesModal from '@/components/common/SafetyGuidelinesModal';
import { calculateGroupRidePoints, EGERTON_COORDINATES } from '@/lib/groupRides';

interface StationInfo {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

export default function CreateGroupRideWizardPage() {
  const params = useParams();
  const slug = params.slug as string;
  const router = useRouter();

  // Wizard Step (1: Basics, 2: Schedule, 3: Details, 4: Review)
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

  // Step 1: Basics
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState<string>('');
  const [coverImageFile, setCoverImageFile] = useState<File | null>(null);
  const [coverImagePreview, setCoverImagePreview] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 2: Schedule (Friendly UI)
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().slice(0, 10); // YYYY-MM-DD
  });
  const [selectedHour, setSelectedHour] = useState('08');
  const [selectedMinute, setSelectedMinute] = useState('00');
  const [selectedAmPm, setSelectedAmPm] = useState<'AM' | 'PM'>('AM');
  const [durationHours, setDurationHours] = useState<number>(2);

  // Step 3: Details
  const [mainStation, setMainStation] = useState<StationInfo | null>(null);
  const [loadingStation, setLoadingStation] = useState(true);
  const [routeName, setRouteName] = useState('');
  const [distanceKm, setDistanceKm] = useState<number>(18);
  const [difficulty, setDifficulty] = useState<'Easy' | 'Moderate' | 'Challenging' | 'Expert'>('Moderate');
  const [pace, setPace] = useState<string>('Moderate (15-20 km/h)');
  const [maxParticipants, setMaxParticipants] = useState<number>(15);
  const [requiredGear, setRequiredGear] = useState<string[]>(['Helmet', 'Water Bottle']);
  const [gearInput, setGearInput] = useState('');

  // Organizer Identification
  const [organizerName, setOrganizerName] = useState('');
  const [organizerPhone, setOrganizerPhone] = useState('');

  // Safety Guidelines Modal & Submission State
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load Customer Profile from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.name) setOrganizerName(parsed.name);
        if (parsed.phone) setOrganizerPhone(parsed.phone);
      }
    } catch {
      // ignore
    }
  }, []);

  // Fetch Main Station from Firestore
  useEffect(() => {
    const loadPrerequisites = async () => {
      try {
        const stationRes = await fetch(`/api/portal/${slug}/stations`);
        if (stationRes.ok) {
          const sData = await stationRes.json();
          if (sData.mainStation) {
            setMainStation(sData.mainStation);
          }
        }
      } catch (err) {
        console.error('Failed to load creation prerequisites:', err);
      } finally {
        setLoadingStation(false);
      }
    };

    if (slug) {
      loadPrerequisites();
    }
  }, [slug]);

  const handleFileSelect = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a valid image file (PNG, JPG, WEBP).');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setUploadError('Image size exceeds 10MB limit. Please choose a smaller photo.');
      return;
    }

    setUploadError(null);
    setCoverImageFile(file);
    const localPreview = URL.createObjectURL(file);
    setCoverImagePreview(localPreview);

    setIsUploadingImage(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`/api/portal/${slug}/group-rides/upload`, {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to upload image.');
      setCoverImageUrl(data.imageUrl);
    } catch (err: any) {
      setUploadError(err.message || 'Failed to upload image.');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleRemoveImage = () => {
    setCoverImageFile(null);
    setCoverImagePreview(null);
    setCoverImageUrl('');
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePhoneChange = (val: string) => {
    let clean = val.replace(/[^\d+]/g, '');
    if (clean.startsWith('+254')) clean = '0' + clean.slice(4);
    else if (clean.startsWith('254')) clean = '0' + clean.slice(3);
    setOrganizerPhone(clean);
  };

  const handleAddGear = () => {
    if (!gearInput.trim()) return;
    if (!requiredGear.includes(gearInput.trim())) {
      setRequiredGear([...requiredGear, gearInput.trim()]);
    }
    setGearInput('');
  };

  const handleRemoveGear = (item: string) => {
    setRequiredGear(requiredGear.filter((g) => g !== item));
  };

  // Convert friendly date and time into authoritative ISO timestamp
  const computeScheduledIso = () => {
    let hour = parseInt(selectedHour, 10);
    if (selectedAmPm === 'PM' && hour < 12) hour += 12;
    if (selectedAmPm === 'AM' && hour === 12) hour = 0;
    const hourStr = String(hour).padStart(2, '0');
    return `${selectedDate}T${hourStr}:${selectedMinute}:00`;
  };

  // Format date preview
  const formatFriendlyDate = (dateStr: string) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    return dateObj.toLocaleDateString('en-KE', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  // Step Validations
  const validateStep1 = () => {
    if (!title.trim()) {
      setError('Please provide a title for your group ride.');
      return false;
    }
    if (!description.trim()) {
      setError('Please provide a short description of the ride.');
      return false;
    }
    if (isUploadingImage) {
      setError('Please wait for your cover photo to finish uploading.');
      return false;
    }
    setError(null);
    return true;
  };

  const validateStep2 = () => {
    const scheduledTime = new Date(computeScheduledIso()).getTime();
    if (scheduledTime <= Date.now()) {
      setError('The scheduled start time must be in the future.');
      return false;
    }
    setError(null);
    return true;
  };

  const validateStep3 = () => {
    if (!routeName.trim()) {
      setError('Please describe your intended route or destination loop.');
      return false;
    }
    if (!organizerName.trim() || !organizerPhone.trim()) {
      setError('Organizer name and phone number are required.');
      return false;
    }
    if (organizerPhone.length < 10) {
      setError('Please provide a valid 10-digit phone number (e.g. 0712345678).');
      return false;
    }
    setError(null);
    return true;
  };

  const handleNext = () => {
    if (currentStep === 1 && validateStep1()) setCurrentStep(2);
    else if (currentStep === 2 && validateStep2()) setCurrentStep(3);
    else if (currentStep === 3 && validateStep3()) setCurrentStep(4);
  };

  const handleBack = () => {
    setError(null);
    if (currentStep > 1) setCurrentStep((prev) => (prev - 1) as any);
  };

  const handlePublishClick = () => {
    setSafetyModalOpen(true);
  };

  const handleAcknowledgeAndPublish = async (version: number) => {
    setSafetyModalOpen(false);
    setSubmitting(true);
    setError(null);

    const scheduledAtIso = computeScheduledIso();
    const meetingPoint = mainStation
      ? mainStation.name
      : 'Cycleflow Station, Egerton Main Campus';

    try {
      const res = await fetch(`/api/portal/${slug}/group-rides`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          routeName: routeName.trim(),
          startLocationName: meetingPoint,
          startLatitude: mainStation?.latitude || EGERTON_COORDINATES.latitude,
          startLongitude: mainStation?.longitude || EGERTON_COORDINATES.longitude,
          destinationName: routeName.trim(),
          distanceKm: Number(distanceKm),
          estimatedDurationMinutes: Number(durationHours * 60),
          scheduledAt: scheduledAtIso,
          maxParticipants: Number(maxParticipants),
          difficulty,
          pace,
          organizerName: organizerName.trim(),
          organizerPhone: organizerPhone.trim(),
          requiredGear,
          coverImageUrl: coverImageUrl || null,
          safetyGuidelineVersion: version,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create group ride.');
      }

      // Save customer to localStorage
      try {
        const saved = localStorage.getItem('cycleflow_customer');
        const existing = saved ? JSON.parse(saved) : {};
        localStorage.setItem(
          'cycleflow_customer',
          JSON.stringify({ ...existing, name: organizerName.trim(), phone: organizerPhone.trim() })
        );
      } catch {
        // ignore
      }

      // Redirect to the newly created ride details page
      router.push(`/portal/${slug}/group-rides/${data.groupRideId}`);
    } catch (err: any) {
      setError(err.message || 'An error occurred while publishing the ride.');
      setCurrentStep(4);
    } finally {
      setSubmitting(false);
    }
  };

  const potentialPoints = calculateGroupRidePoints(Number(distanceKm), true);

  return (
    <div className="max-w-2xl mx-auto space-y-6 pb-16">
      {/* Back Link */}
      <Link
        href={`/portal/${slug}/group-rides`}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Group Rides</span>
      </Link>

      {/* Header & Steps Tracker */}
      <div className="space-y-4">
        <div>
          <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200 mb-1.5">
            <Users className="w-3 h-3 text-emerald-700" />
            <span>Community Ride Organizer</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold font-heading text-stone-900">
            Create a Group Ride
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Organize a ride for fellow cyclists. Meeting point automatically defaults to the station.
          </p>
        </div>

        {/* 4-Step Progress Bar (Section 90) */}
        <div className="grid grid-cols-4 gap-2 pt-2">
          {[
            { num: 1, label: 'Basics' },
            { num: 2, label: 'Schedule' },
            { num: 3, label: 'Details' },
            { num: 4, label: 'Review' },
          ].map((s) => (
            <div key={s.num} className="space-y-1">
              <div
                className={`h-1.5 rounded-full transition-all ${
                  currentStep >= s.num ? 'bg-emerald-700' : 'bg-stone-200'
                }`}
              />
              <p
                className={`text-[10px] font-bold ${
                  currentStep === s.num ? 'text-emerald-800' : 'text-stone-400'
                }`}
              >
                Step {s.num}: {s.label}
              </p>
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2.5 text-rose-800 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* STEP 1: BASICS */}
      {currentStep === 1 && (
        <div className="bg-white border border-stone-200 rounded-3xl p-6 space-y-5 shadow-2xs">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-stone-900">Step 1 — Ride Basics</h2>
            <p className="text-xs text-stone-500">
              Give your community ride a clear name and select a cover image.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Ride Name / Title <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Egerton Morning Countryside Loop"
                className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Description & Vibe <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what riders should expect (terrain, scenic stops, coffee breaks)..."
                className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            {/* Cover Image Upload */}
            <div className="space-y-2 pt-2 border-t border-stone-100">
              <div className="flex items-center justify-between">
                <div>
                  <label className="block text-xs font-semibold text-stone-700">
                    Ride Cover Photo
                  </label>
                  <p className="text-[11px] text-stone-500">
                    Upload an image from your device to showcase your ride route or group.
                  </p>
                </div>
                {coverImagePreview && (
                  <button
                    type="button"
                    onClick={handleRemoveImage}
                    className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Remove</span>
                  </button>
                )}
              </div>

              {/* Hidden Native File Input */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileSelect(file);
                }}
              />

              {coverImagePreview ? (
                /* Uploaded / Selected Preview Card */
                <div className="space-y-2">
                  <div className="relative aspect-video rounded-2xl overflow-hidden border border-stone-200 bg-stone-100 group shadow-xs">
                    <img
                      src={coverImagePreview}
                      alt="Cover Preview"
                      className="w-full h-full object-cover"
                    />

                    {/* Gradient Overlay with actions & metadata */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent flex flex-col justify-between p-3.5">
                      <div className="flex items-center justify-between">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold backdrop-blur-xs ${
                            isUploadingImage
                              ? 'bg-amber-500/90 text-white'
                              : 'bg-emerald-600/90 text-white'
                          }`}
                        >
                          {isUploadingImage ? (
                            <>
                              <RefreshCw className="w-3 h-3 animate-spin" />
                              Uploading...
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3 h-3" />
                              Photo Uploaded
                            </>
                          )}
                        </span>

                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-2.5 py-1 rounded-xl bg-white/95 hover:bg-white text-stone-800 text-[11px] font-bold shadow-xs transition-all flex items-center gap-1 cursor-pointer"
                        >
                          <Camera className="w-3 h-3" />
                          Change Photo
                        </button>
                      </div>

                      {/* File Details at bottom */}
                      {coverImageFile && (
                        <div className="text-white text-xs">
                          <p className="font-semibold truncate">{coverImageFile.name}</p>
                          <p className="text-[10px] text-white/80 font-mono">
                            {(coverImageFile.size / (1024 * 1024)).toFixed(2)} MB
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {uploadError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-xs text-rose-800">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>{uploadError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => coverImageFile && handleFileSelect(coverImageFile)}
                        className="text-xs font-bold underline hover:text-rose-950 cursor-pointer shrink-0"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                /* Drag & Drop Upload Zone */
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleFileSelect(file);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-6 sm:p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3 ${
                    dragActive
                      ? 'border-emerald-600 bg-emerald-50/50 scale-[1.01]'
                      : 'border-stone-200 hover:border-emerald-500 bg-stone-50/60 hover:bg-emerald-50/20'
                  }`}
                >
                  <div className="w-12 h-12 rounded-2xl bg-white border border-stone-200 shadow-xs flex items-center justify-center text-emerald-700">
                    <UploadCloud className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-stone-900">
                      Click to upload cover photo, or drag and drop
                    </p>
                    <p className="text-[11px] text-stone-400">
                      PNG, JPG, or WEBP up to 10MB
                    </p>
                  </div>
                  <button
                    type="button"
                    className="px-3.5 py-1.5 rounded-xl bg-white border border-stone-200 text-stone-700 text-xs font-semibold shadow-2xs hover:bg-stone-50 transition-colors pointer-events-none"
                  >
                    Select Photo
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 flex justify-end">
            <button
              type="button"
              onClick={handleNext}
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span>Continue to Schedule</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: SCHEDULE (Friendly Date & Time UI - Section 23) */}
      {currentStep === 2 && (
        <div className="bg-white border border-stone-200 rounded-3xl p-6 space-y-6 shadow-2xs">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-stone-900">Step 2 — When is your ride?</h2>
            <p className="text-xs text-stone-500">
              Pick a friendly date, departure time, and expected duration.
            </p>
          </div>

          {/* Friendly Date Picker Display */}
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-stone-700">Date of Ride</label>
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider">
                  Selected Ride Day
                </p>
                <p className="text-base font-bold text-stone-900">
                  {formatFriendlyDate(selectedDate)}
                </p>
              </div>
              <input
                type="date"
                value={selectedDate}
                min={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="px-3 py-1.5 bg-white border border-stone-300 rounded-xl text-xs font-semibold text-stone-800 cursor-pointer shadow-2xs"
              />
            </div>
          </div>

          {/* Friendly Time Selector (12-hour AM/PM) */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-stone-700">Start Time</label>
            <div className="flex items-center gap-2">
              {/* Hours */}
              <select
                value={selectedHour}
                onChange={(e) => setSelectedHour(e.target.value)}
                className="px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold text-stone-800 cursor-pointer"
              >
                {['06', '07', '08', '09', '10', '11', '12', '01', '02', '03', '04', '05'].map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
              <span className="font-bold text-stone-400">:</span>
              {/* Minutes */}
              <select
                value={selectedMinute}
                onChange={(e) => setSelectedMinute(e.target.value)}
                className="px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold text-stone-800 cursor-pointer"
              >
                {['00', '15', '30', '45'].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              {/* AM/PM */}
              <div className="flex rounded-xl bg-stone-100 p-0.5 border border-stone-200">
                {(['AM', 'PM'] as const).map((period) => (
                  <button
                    type="button"
                    key={period}
                    onClick={() => setSelectedAmPm(period)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      selectedAmPm === period
                        ? 'bg-emerald-700 text-white shadow-2xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {period}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Duration Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-stone-700">
              Expected Duration
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { label: '1 hour', hours: 1 },
                { label: '2 hours', hours: 2 },
                { label: '3 hours', hours: 3 },
                { label: '4 hours', hours: 4 },
              ].map((opt) => (
                <button
                  type="button"
                  key={opt.hours}
                  onClick={() => setDurationHours(opt.hours)}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer text-center ${
                    durationHours === opt.hours
                      ? 'bg-stone-900 text-white border-stone-900 shadow-2xs'
                      : 'bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 flex justify-between">
            <button
              type="button"
              onClick={handleBack}
              className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span>Continue to Details</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: DETAILS (Main Station Auto-Selected - Section 21, 22, 91) */}
      {currentStep === 3 && (
        <div className="bg-white border border-stone-200 rounded-3xl p-6 space-y-6 shadow-2xs">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-stone-900">Step 3 — Route & Details</h2>
            <p className="text-xs text-stone-500">
              Meeting point is automatically defaulted to our main hub.
            </p>
          </div>

          {/* Meeting Point Box (Auto-Populated from Firestore) */}
          <div className="bg-emerald-50/60 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5">
              <MapPin className="w-4 h-4" />
            </div>
            <div className="space-y-0.5">
              <span className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider">
                Meeting Point (Auto-Selected)
              </span>
              <p className="text-xs font-bold text-stone-900">
                {mainStation ? mainStation.name : 'Cycleflow Main Station'}
              </p>
              <p className="text-[11px] text-stone-500">
                {mainStation ? mainStation.address : 'Egerton University Main Campus Gate Hub'}
              </p>
            </div>
          </div>

          {/* Destination / Route (Section 22) */}
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-stone-700">
              Intended Route / Destination <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={routeName}
              onChange={(e) => setRouteName(e.target.value)}
              placeholder="e.g. Egerton → Njoro Town → Mau Narok Road loop"
              className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {/* Distance & Capacity */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Distance (km)
              </label>
              <input
                type="number"
                min={2}
                max={150}
                value={distanceKm}
                onChange={(e) => setDistanceKm(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Max Riders Capacity
              </label>
              <input
                type="number"
                min={2}
                max={50}
                value={maxParticipants}
                onChange={(e) => setMaxParticipants(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 focus:outline-hidden"
              />
            </div>
          </div>

          {/* Difficulty & Pace */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as any)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-800 cursor-pointer"
              >
                <option value="Easy">Easy (Flat roads)</option>
                <option value="Moderate">Moderate (Rolling hills)</option>
                <option value="Challenging">Challenging (Climbs/gravel)</option>
                <option value="Expert">Expert (Long technical)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Pace</label>
              <select
                value={pace}
                onChange={(e) => setPace(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-800 cursor-pointer"
              >
                <option value="Leisurely (10-15 km/h)">Leisurely (10-15 km/h)</option>
                <option value="Moderate (15-20 km/h)">Moderate (15-20 km/h)</option>
                <option value="Fast (20-25 km/h)">Fast (20-25 km/h)</option>
                <option value="Training (25+ km/h)">Training (25+ km/h)</option>
              </select>
            </div>
          </div>

          {/* Gear Checklist */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-stone-700">
              Required Gear & Notes
            </label>
            <div className="flex flex-wrap gap-1.5">
              {requiredGear.map((g) => (
                <span
                  key={g}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-stone-100 text-stone-800"
                >
                  <span>{g}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveGear(g)}
                    className="p-0.5 hover:text-rose-600 rounded-full"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={gearInput}
                onChange={(e) => setGearInput(e.target.value)}
                placeholder="Add gear (e.g. Rain Jacket, Snacks)"
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddGear())}
                className="flex-1 px-3 py-1.5 bg-stone-50 border border-stone-200 rounded-xl text-xs"
              />
              <button
                type="button"
                onClick={handleAddGear}
                className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-bold"
              >
                Add
              </button>
            </div>
          </div>

          {/* Organizer Identification */}
          <div className="pt-2 border-t border-stone-100 space-y-3">
            <h3 className="text-xs font-bold text-stone-800 uppercase tracking-wider">
              Your Organizer Profile
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                  Your Full Name
                </label>
                <input
                  type="text"
                  value={organizerName}
                  onChange={(e) => setOrganizerName(e.target.value)}
                  placeholder="e.g. John Kamau"
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                  Your Phone Number
                </label>
                <input
                  type="tel"
                  value={organizerPhone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  placeholder="e.g. 0712345678"
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-mono"
                />
              </div>
            </div>
          </div>

          <div className="pt-3 flex justify-between">
            <button
              type="button"
              onClick={handleBack}
              className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span>Review Ride</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: REVIEW & PUBLISH */}
      {currentStep === 4 && (
        <div className="bg-white border border-stone-200 rounded-3xl overflow-hidden shadow-2xs space-y-6">
          {/* Cover Preview */}
          {coverImageUrl && (
            <div className="h-44 w-full bg-stone-100 relative">
              <img src={coverImageUrl} alt="Ride Cover" className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent flex items-end p-5">
                <div className="text-white">
                  <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-700 px-2 py-0.5 rounded-md">
                    {difficulty} · {distanceKm} km
                  </span>
                  <h2 className="text-lg font-bold font-heading mt-1 text-white">{title}</h2>
                </div>
              </div>
            </div>
          )}

          <div className="p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-stone-900">Step 4 — Review & Publish</h2>
              <p className="text-xs text-stone-500">
                Please verify the ride schedule and details before publishing to the community.
              </p>
            </div>

            <div className="bg-stone-50 border border-stone-200 rounded-2xl p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-[10px] uppercase font-bold text-stone-400">Scheduled Date</span>
                  <p className="font-semibold text-stone-900">{formatFriendlyDate(selectedDate)}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-stone-400">Departure Time</span>
                  <p className="font-semibold text-stone-900">
                    {selectedHour}:{selectedMinute} {selectedAmPm} ({durationHours} hours)
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-stone-200/60">
                <span className="text-[10px] uppercase font-bold text-stone-400">Meeting Point</span>
                <p className="font-semibold text-stone-900">
                  {mainStation ? mainStation.name : 'Cycleflow Main Station'}
                </p>
              </div>

              <div className="pt-2 border-t border-stone-200/60">
                <span className="text-[10px] uppercase font-bold text-stone-400">Route</span>
                <p className="font-semibold text-stone-900">{routeName}</p>
              </div>

              <div className="pt-2 border-t border-stone-200/60 grid grid-cols-3 gap-2">
                <div>
                  <span className="text-[10px] uppercase font-bold text-stone-400">Distance</span>
                  <p className="font-semibold text-stone-900">{distanceKm} km</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-stone-400">Pace</span>
                  <p className="font-semibold text-stone-900">{pace.split(' ')[0]}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-stone-400">Rider Limit</span>
                  <p className="font-semibold text-stone-900">{maxParticipants} riders</p>
                </div>
              </div>
            </div>

            {/* Loyalty Rewards Preview */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-emerald-700" />
                <div>
                  <p className="font-bold text-emerald-900">Organizer Reward</p>
                  <p className="text-[11px] text-emerald-700">
                    You will earn +{potentialPoints.totalPoints} PedalPoints upon completing this ride.
                  </p>
                </div>
              </div>
              <span className="font-mono font-bold text-emerald-800 text-sm">
                +{potentialPoints.totalPoints} pts
              </span>
            </div>

            <div className="pt-3 flex justify-between gap-3">
              <button
                type="button"
                onClick={handleBack}
                className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Back to Edit
              </button>
              <button
                type="button"
                onClick={handlePublishClick}
                disabled={submitting}
                className="px-6 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Acknowledge Safety & Publish</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Firestore Safety Guidelines Modal */}
      <SafetyGuidelinesModal
        isOpen={safetyModalOpen}
        onClose={() => setSafetyModalOpen(false)}
        onAcknowledge={handleAcknowledgeAndPublish}
        slug={slug}
      />
    </div>
  );
}
