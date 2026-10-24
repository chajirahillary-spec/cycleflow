'use client';

import { useState, useEffect, use } from 'react';
import { useRouter } from 'next/navigation';
import { 
  doc, 
  onSnapshot, 
  updateDoc, 
  collection, 
  query, 
  where, 
  orderBy, 
  getDocs,
  Timestamp 
} from 'firebase/firestore';
import { db, auth } from '@/lib/firebase/client';
import { Bike, Booking, MaintenanceRecord, BIKE_STATUS_STYLES } from '@/lib/types';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { 
  ArrowLeft, 
  Calendar, 
  Wrench, 
  Sparkles, 
  DollarSign, 
  Gauge, 
  MapPin, 
  Edit2, 
  Check, 
  X,
  History,
  Activity,
  AlertTriangle,
  QrCode,
  Printer, 
  Play,
  Trash2,
  RefreshCw,
  Lock
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  LineChart, 
  Line 
} from 'recharts';

import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';

export default function BikeDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const rawId = resolvedParams?.id || '';
  const id = decodeURIComponent(rawId).trim();
  const router = useRouter();
  const { currentBusiness, formatCurrency, hasPerm, currentRole } = useTenant();
  const { showSuccess, showError } = useToast();
  const { isRevealed, mask } = useFinancialPrivacy();

  const isStaff = currentRole === 'staff';

  // Core Data States
  const [bike, setBike] = useState<Bike | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // UI Navigation / Edit States
  const [activeTab, setActiveTab] = useState<'info' | 'rentals' | 'maintenance' | 'analytics'>('info');
  const [isEditing, setIsEditing] = useState(false);
  const [editFormData, setEditFormData] = useState<Partial<Bike>>({});
  const [submitting, setSubmitting] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const businessId = currentBusiness?.id;

  const handleDeleteBike = async () => {
    if (!bike) return;
    setDeleting(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/bikes?id=${bike.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
          'x-business-id': businessId || '',
        },
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to delete bike');
      }

      showSuccess('Bike deleted successfully.');
      router.push('/fleet');
    } catch (err: any) {
      showError(err.message || 'Error deleting bike. Please try again.');
      setDeleting(false);
      setDeleteModalOpen(false);
    }
  };

  // Load Bike Details (Real-time listener with bikeCode fallback)
  useEffect(() => {
    if (!id) return;
    setLoading(true);

    const docRef = doc(db, 'bikes', id);
    const unsubscribeDoc = onSnapshot(docRef, async (docSnap) => {
      if (docSnap.exists()) {
        const data = { id: docSnap.id, ...docSnap.data() } as Bike;
        if (businessId && data.businessId && data.businessId !== businessId) {
          setError(`Forbidden: This bicycle belongs to organization "${data.businessId}". Please switch organizations to view it.`);
          setBike(null);
        } else {
          setBike(data);
          setEditFormData(data);
          setError(null);
        }
        setLoading(false);
      } else {
        // Fallback: If not found directly by Document ID, query by bikeCode
        try {
          let codeQuery = businessId
            ? query(collection(db, 'bikes'), where('businessId', '==', businessId), where('bikeCode', '==', id))
            : query(collection(db, 'bikes'), where('bikeCode', '==', id));
          
          const codeSnap = await getDocs(codeQuery);
          if (!codeSnap.empty) {
            const foundDoc = codeSnap.docs[0];
            const data = { id: foundDoc.id, ...foundDoc.data() } as Bike;
            setBike(data);
            setEditFormData(data);
            setError(null);
          } else {
            setError(`Bike "${id}" could not be found in the fleet registry.`);
            setBike(null);
          }
        } catch (queryErr) {
          console.error('Fallback query error:', queryErr);
          setError(`Bike "${id}" not found in registry.`);
          setBike(null);
        }
        setLoading(false);
      }
    }, (err) => {
      console.error('Error listening to bike:', err);
      setError('Failed to fetch bike details. Please check connection and permissions.');
      setLoading(false);
    });

    return () => unsubscribeDoc();
  }, [id, businessId]);

  // Load Related Booking History (scoped by businessId)
  useEffect(() => {
    if (!businessId) return;
    const targetBikeId = bike?.id || id;
    const q = query(
      collection(db, 'bookings'),
      where('businessId', '==', businessId),
      where('bikeId', '==', targetBikeId),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: Booking[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() } as Booking);
      });
      setBookings(list);
    }, (err) => {
      console.error('Error fetching bookings history:', err);
    });

    return () => unsubscribe();
  }, [id, bike?.id, businessId]);

  // Load Maintenance Logs (scoped by businessId)
  useEffect(() => {
    if (!businessId) return;
    const targetBikeId = bike?.id || id;
    const q = query(
      collection(db, 'maintenance'),
      where('businessId', '==', businessId),
      where('bikeId', '==', targetBikeId),
      orderBy('dateReported', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: MaintenanceRecord[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() } as MaintenanceRecord);
      });
      setMaintenance(list);
    }, (err) => {
      console.error('Error fetching maintenance:', err);
    });

    return () => unsubscribe();
  }, [id, bike?.id, businessId]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    if (name.startsWith('specifications.')) {
      const field = name.split('.')[1];
      setEditFormData(prev => ({
        ...prev,
        specifications: {
          ...prev.specifications,
          [field]: value
        } as any
      }));
    } else {
      setEditFormData(prev => ({
        ...prev,
        [name]: name === 'hourlyRate' || name === 'dailyRate' ? Number(value) : value
      }));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const docRef = doc(db, 'bikes', id);
      await updateDoc(docRef, {
        name: editFormData.name,
        category: editFormData.category,
        type: editFormData.type,
        color: editFormData.color,
        specifications: editFormData.specifications,
        hourlyRate: editFormData.hourlyRate,
        dailyRate: editFormData.dailyRate,
        location: editFormData.location,
        condition: editFormData.condition,
        status: editFormData.status,
        updatedAt: Timestamp.now()
      });
      setIsEditing(false);
      showSuccess('Bike details updated successfully.');
    } catch (err: any) {
      console.error('Save bike error:', err);
      showError('Failed to save details: ' + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Compute Basic Stats
  const activeRentalsCount = bookings.filter(b => b.bookingStatus === 'ACTIVE').length;
  const reservedRentalsCount = bookings.filter(b => b.bookingStatus === 'CONFIRMED').length;
  const maintenanceCost = maintenance.reduce((sum, record) => sum + (record.totalCost || 0), 0);
  const avgRentalDuration = bookings.length > 0 
    ? Math.round(bookings.reduce((sum, b) => sum + (b.durationMinutes || 0), 0) / bookings.length) 
    : 0;

  // Chart Data preparation: Group Revenue and Rental Count by Date
  const analyticsByDate = bookings
    .filter(b => b.bookingStatus === 'COMPLETED' && b.actualReturnAt)
    .reduce((acc: Record<string, { date: string; revenue: number; rentals: number }>, booking) => {
      const dateStr = booking.actualReturnAt!.toDate().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      if (!acc[dateStr]) {
        acc[dateStr] = { date: dateStr, revenue: 0, rentals: 0 };
      }
      acc[dateStr].revenue += booking.totalFare || 0;
      acc[dateStr].rentals += 1;
      return acc;
    }, {});

  const chartData = Object.values(analyticsByDate).slice(-7); // Get past 7 days of active returns

  if (loading) {
    return (
      <AdminGuard>
        <SidebarLayout>
          <div className="py-16 text-center">
            <div className="w-8 h-8 border-3 border-primary-brand border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
            <p className="text-sm text-stone-500 font-mono">Retrieving registry records...</p>
          </div>
        </SidebarLayout>
      </AdminGuard>
    );
  }

  if (error || !bike) {
    return (
      <AdminGuard>
        <SidebarLayout>
          <div className="bg-white border border-stone-200 rounded-lg p-12 text-center shadow-xs">
            <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-4" />
            <p className="text-sm font-semibold text-stone-800">{error || 'Bicycle not found'}</p>
            <button
              onClick={() => router.push('/fleet')}
              className="mt-4 px-4 py-2 border border-stone-200 rounded-md text-xs font-semibold text-stone-600 hover:bg-stone-50"
            >
              Back to Fleet
            </button>
          </div>
        </SidebarLayout>
      </AdminGuard>
    );
  }

  const statusStyle = BIKE_STATUS_STYLES[bike.status] || BIKE_STATUS_STYLES.AVAILABLE;

  return (
    <AdminGuard>
      <SidebarLayout>
        <div className="space-y-6">
          {/* Header Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => router.push('/fleet')}
                className="p-1.5 rounded-md border border-[#E2E5E2] bg-white text-[#68736F] hover:bg-[#F8F7F3] transition-all cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#17201D] font-mono tracking-wider">{bike.bikeCode}</span>
                  <span className={`inline-flex items-center px-2 py-0.25 rounded-full text-[10px] font-medium border ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}>
                    {bike.status}
                  </span>
                </div>
                <h1 className="text-xl font-semibold text-[#17201D] mt-0.5 truncate">{bike.name}</h1>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => setQrModalOpen(true)}
                className="inline-flex items-center justify-center px-3.5 py-2 border border-[#E2E5E2] rounded-md text-xs font-medium text-[#17201D] bg-white hover:bg-[#F8F7F3] transition-all cursor-pointer gap-1.5"
                title="Print or view bike QR code"
              >
                <QrCode className="w-3.5 h-3.5 text-stone-500" />
                QR Badge
              </button>
              {bike.status === 'AVAILABLE' && (
                <button
                  onClick={() => router.push(`/bookings?bikeId=${bike.id}`)}
                  className="inline-flex items-center justify-center px-3.5 py-2 border border-transparent rounded-md text-xs font-semibold text-white bg-primary-brand hover:bg-primary-brand-dark transition-all cursor-pointer gap-1.5 shadow-sm"
                >
                  <Play className="w-3.5 h-3.5" />
                  Quick Rent
                </button>
              )}
              {!isEditing && (
                <button
                  onClick={() => setIsEditing(true)}
                  className="inline-flex items-center justify-center px-3.5 py-2 border border-[#E2E5E2] rounded-md text-xs font-medium text-[#17201D] bg-white hover:bg-[#F8F7F3] transition-all cursor-pointer gap-1.5"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Edit Details
                </button>
              )}
              {hasPerm('MANAGE_FLEET') && (
                <button
                  onClick={() => setDeleteModalOpen(true)}
                  className="inline-flex items-center justify-center px-3.5 py-2 border border-red-200 rounded-md text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 transition-all cursor-pointer gap-1.5"
                  title="Delete bike from fleet"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Bike
                </button>
              )}
            </div>
          </div>

          {/* Service Recommendation Alert (2.8) */}
          {(bike.condition === 'Requires maintenance' || bike.condition === 'Damaged' || (bike.totalRentals > 0 && bike.totalRentals >= 20 && maintenance.length === 0)) && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-amber-900 uppercase tracking-wider">Service Recommended</h4>
                  <p className="text-xs text-amber-800 mt-0.5">
                    {bike.condition === 'Damaged' || bike.condition === 'Requires maintenance'
                      ? `Bike is flagged as "${bike.condition}". It is advised to perform safety checks before renting.`
                      : `Bike has completed ${bike.totalRentals} rentals without a recorded service check. Inspection recommended.`}
                  </p>
                </div>
              </div>
              <button
                onClick={() => router.push('/maintenance')}
                className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white rounded-lg text-xs font-semibold shrink-0 transition-colors shadow-sm"
              >
                Go to Maintenance →
              </button>
            </div>
          )}

          {/* Quick Metrics Section */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 border border-stone-200 rounded-lg shadow-xs">
              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Total Rentals</p>
              {isStaff ? (
                <div className="flex items-center gap-1.5 text-stone-400 mt-1" title="Restricted to Managers / Owners">
                  <span className="text-xl font-bold font-mono select-none">••••••</span>
                  <Lock className="w-3.5 h-3.5 text-stone-400" />
                </div>
              ) : (
                <p className="text-xl font-bold text-stone-800 font-mono mt-1">{bike.totalRentals}</p>
              )}
            </div>
            <div className="bg-white p-4 border border-stone-200 rounded-lg shadow-xs">
              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Total Revenue</p>
              {isStaff ? (
                <div className="flex items-center gap-1.5 text-stone-400 mt-1" title="Restricted to Managers / Owners">
                  <span className="text-xl font-bold font-mono select-none">KES ••••••</span>
                  <Lock className="w-3.5 h-3.5 text-stone-400" />
                </div>
              ) : (
                <p className="text-xl font-bold text-emerald-800 font-mono mt-1">{mask(`KES ${bike.totalRevenue.toLocaleString()}`)}</p>
              )}
            </div>
            <div className="bg-white p-4 border border-stone-200 rounded-lg shadow-xs">
              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Maintenance Spent</p>
              {isStaff ? (
                <div className="flex items-center gap-1.5 text-stone-400 mt-1" title="Restricted to Managers / Owners">
                  <span className="text-xl font-bold font-mono select-none">KES ••••••</span>
                  <Lock className="w-3.5 h-3.5 text-stone-400" />
                </div>
              ) : (
                <p className="text-xl font-bold text-stone-800 font-mono mt-1">{mask(`KES ${maintenanceCost.toLocaleString()}`)}</p>
              )}
            </div>
            <div className="bg-white p-4 border border-stone-200 rounded-lg shadow-xs">
              <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Average Trip</p>
              <p className="text-xl font-bold text-stone-800 font-mono mt-1">{avgRentalDuration ? `${avgRentalDuration} mins` : 'N/A'}</p>
            </div>
          </div>

          {/* Tab Navigation */}
          <div className="border-b border-stone-200">
            <nav className="flex space-x-6 overflow-x-auto custom-scrollbar" aria-label="Tabs">
              {((isStaff
                ? ['info', 'rentals', 'maintenance']
                : ['info', 'rentals', 'maintenance', 'analytics']
              ) as ('info' | 'rentals' | 'maintenance' | 'analytics')[]).map((tab) => {
                const labels = {
                  info: 'Information & Specs',
                  rentals: 'Rental History',
                  maintenance: `Maintenance (${maintenance.length})`,
                  analytics: 'Performance Analytics'
                };
                const active = activeTab === tab;
                return (
                  <button
                    key={tab}
                    onClick={() => { setActiveTab(tab); setIsEditing(false); }}
                    className={`py-3 px-1 border-b-2 font-medium text-sm transition-all cursor-pointer ${
                      active
                        ? 'border-emerald-800 text-[#1A4335]'
                        : 'border-transparent text-stone-500 hover:text-stone-700 hover:border-stone-300'
                    }`}
                  >
                    {labels[tab]}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Content Panels */}
          <div className="bg-white border border-stone-200 rounded-lg p-6 shadow-xs">
            {/* TAB 1: INFO & SPECS */}
            {activeTab === 'info' && (
              isEditing ? (
                <form onSubmit={handleSave} className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Bike Name</label>
                      <input
                        type="text"
                        name="name"
                        required
                        value={editFormData.name || ''}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Category</label>
                      <select
                        name="category"
                        value={editFormData.category || ''}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm bg-white focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                      >
                        <option value="Mountain Bike">Mountain Bike</option>
                        <option value="Road Bike">Road Bike</option>
                        <option value="City/Hybrid Bike">City/Hybrid Bike</option>
                        <option value="Cruiser">Cruiser</option>
                        <option value="BMX">BMX</option>
                        <option value="Electric Bike">Electric Bike</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Type</label>
                      <input
                        type="text"
                        name="type"
                        required
                        value={editFormData.type || ''}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Color</label>
                      <input
                        type="text"
                        name="color"
                        required
                        value={editFormData.color || ''}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Hourly Rate (KES)</label>
                      <input
                        type="number"
                        name="hourlyRate"
                        required
                        value={editFormData.hourlyRate || 0}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Daily Rate (KES)</label>
                      <input
                        type="number"
                        name="dailyRate"
                        required
                        value={editFormData.dailyRate || 0}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Gears</label>
                      <input
                        type="text"
                        name="specifications.gears"
                        value={editFormData.specifications?.gears || ''}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Suspension</label>
                      <input
                        type="text"
                        name="specifications.suspension"
                        value={editFormData.specifications?.suspension || ''}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Wheel Size</label>
                      <input
                        type="text"
                        name="specifications.wheelSize"
                        value={editFormData.specifications?.wheelSize || ''}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Location</label>
                      <input
                        type="text"
                        name="location"
                        required
                        value={editFormData.location || ''}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Condition</label>
                      <select
                        name="condition"
                        value={editFormData.condition || ''}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm bg-white focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                      >
                        <option value="Excellent">Excellent</option>
                        <option value="Good">Good</option>
                        <option value="Fair">Fair</option>
                        <option value="Poor">Poor</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-500 uppercase tracking-wider">Operational Status</label>
                      <select
                        name="status"
                        value={editFormData.status || ''}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-stone-300 rounded-md text-sm bg-white focus:outline-none focus:ring-1 focus:ring-emerald-800 focus:border-emerald-800"
                      >
                        <option value="AVAILABLE">AVAILABLE</option>
                        <option value="RESERVED">RESERVED</option>
                        <option value="RENTED">RENTED</option>
                        <option value="MAINTENANCE">MAINTENANCE</option>
                        <option value="DAMAGED">DAMAGED</option>
                        <option value="LOST">LOST</option>
                        <option value="RETIRED">RETIRED</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-end space-x-3 pt-4 border-t border-stone-100">
                    <button
                      type="button"
                      onClick={() => setIsEditing(false)}
                      className="px-4 py-2 border border-stone-200 rounded-md text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 border border-transparent rounded-md text-xs font-semibold text-white bg-primary-brand hover:bg-primary-brand-dark disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Save Changes
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                  {/* Left Column: Image & Core Details */}
                  <div className="lg:col-span-4 space-y-4">
                    <div className="border border-stone-200 rounded-lg overflow-hidden bg-stone-50 shadow-inner">
                      <img 
                        src={bike.imageUrl || '/placeholder-bike.jpg'} 
                        alt={bike.name} 
                        className="w-full h-56 object-cover" 
                      />
                    </div>
                    <div className="p-4 bg-stone-50 rounded-lg border border-stone-100 space-y-2 text-xs">
                      <div className="flex justify-between gap-4">
                        <span className="text-stone-400 font-semibold uppercase">Created</span>
                        <span className="font-mono font-medium text-stone-700">
                          {bike.createdAt?.toDate().toLocaleDateString()}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-stone-400 font-semibold uppercase">Last Updated</span>
                        <span className="font-mono font-medium text-stone-700">
                          {bike.updatedAt?.toDate().toLocaleDateString()}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-stone-400 font-semibold uppercase">Location</span>
                        <span className="font-medium text-stone-700 flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                          {bike.location}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Information Grid */}
                  <div className="lg:col-span-8 space-y-6">
                    <div>
                      <h3 className="text-sm font-bold text-stone-500 uppercase tracking-wider mb-3">Specifications</h3>
                      <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                        <div className="py-2 border-b border-stone-100 flex justify-between gap-4">
                          <dt className="text-xs text-stone-400 font-medium">Category</dt>
                          <dd className="text-sm font-semibold text-stone-800">{bike.category}</dd>
                        </div>
                        <div className="py-2 border-b border-stone-100 flex justify-between gap-4">
                          <dt className="text-xs text-stone-400 font-medium">Frame Type</dt>
                          <dd className="text-sm font-semibold text-stone-800">{bike.type}</dd>
                        </div>
                        <div className="py-2 border-b border-stone-100 flex justify-between gap-4">
                          <dt className="text-xs text-stone-400 font-medium">Color</dt>
                          <dd className="text-sm font-semibold text-stone-800">{bike.color}</dd>
                        </div>
                        <div className="py-2 border-b border-stone-100 flex justify-between gap-4">
                          <dt className="text-xs text-stone-400 font-medium">Condition</dt>
                          <dd className="text-sm font-semibold text-stone-800">{bike.condition}</dd>
                        </div>
                        <div className="py-2 border-b border-stone-100 flex justify-between gap-4">
                          <dt className="text-xs text-stone-400 font-medium">Gears</dt>
                          <dd className="text-sm font-semibold text-stone-800">{bike.specifications?.gears || 'Unknown'}</dd>
                        </div>
                        <div className="py-2 border-b border-stone-100 flex justify-between gap-4">
                          <dt className="text-xs text-stone-400 font-medium">Suspension</dt>
                          <dd className="text-sm font-semibold text-stone-800">{bike.specifications?.suspension || 'Unknown'}</dd>
                        </div>
                        <div className="py-2 border-b border-stone-100 flex justify-between gap-4">
                          <dt className="text-xs text-stone-400 font-medium">Wheel Size</dt>
                          <dd className="text-sm font-semibold text-stone-800">{bike.specifications?.wheelSize || 'Unknown'}</dd>
                        </div>
                        <div className="py-2 border-b border-stone-100 flex justify-between gap-4">
                          <dt className="text-xs text-stone-400 font-medium">Frame Material</dt>
                          <dd className="text-sm font-semibold text-stone-800">{bike.specifications?.frameMaterial || 'Unknown'}</dd>
                        </div>
                        <div className="py-2 border-b border-stone-100 flex justify-between gap-4">
                          <dt className="text-xs text-stone-400 font-medium">Brake Type</dt>
                          <dd className="text-sm font-semibold text-stone-800">{bike.specifications?.brakeType || 'Unknown'}</dd>
                        </div>
                      </dl>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-stone-500 uppercase tracking-wider mb-3">Rates</h3>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="p-4 bg-emerald-50/20 border border-emerald-100 rounded-lg text-center">
                          <span className="text-[10px] font-semibold text-[#1A4335] uppercase tracking-wider">Hourly Rate</span>
                          <span className="block text-lg font-bold text-emerald-900 font-mono mt-1">KES {bike.hourlyRate} / hr</span>
                        </div>
                        <div className="p-4 bg-emerald-50/20 border border-emerald-100 rounded-lg text-center">
                          <span className="text-[10px] font-semibold text-[#1A4335] uppercase tracking-wider">Daily Rate</span>
                          <span className="block text-lg font-bold text-emerald-900 font-mono mt-1">KES {bike.dailyRate} / day</span>
                        </div>
                      </div>
                    </div>

                    {Array.isArray(bike.scheduledDates) && bike.scheduledDates.length > 0 && (
                      <div>
                        <h3 className="text-sm font-bold text-stone-500 uppercase tracking-wider mb-2">Advance Reservations</h3>
                        <div className="flex flex-wrap gap-2">
                          {bike.scheduledDates.map((dStr) => (
                            <span key={dStr} className="px-3 py-1 bg-blue-50 border border-blue-200 text-blue-800 text-xs font-mono font-semibold rounded-lg">
                              📅 {dStr}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )
            )}

            {/* TAB 2: RENTALS HISTORY */}
            {activeTab === 'rentals' && (
              bookings.length === 0 ? (
                <div className="py-8 text-center text-stone-500 text-xs">
                  <History className="w-8 h-8 text-stone-300 mx-auto mb-2" />
                  No rental bookings recorded for this bike yet.
                </div>
              ) : (
                <div className="overflow-x-auto custom-scrollbar min-w-0">
                  <table className="min-w-full divide-y divide-stone-200">
                    <thead>
                      <tr>
                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Booking ID</th>
                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Customer</th>
                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Period</th>
                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Status</th>
                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-stone-400 uppercase tracking-wider">Fare</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 text-xs text-stone-600">
                      {bookings.map((booking) => (
                        <tr key={booking.id} className="hover:bg-stone-50/50">
                          <td className="px-4 py-3 font-mono font-semibold text-[#1A4335]">{booking.bookingCode}</td>
                          <td className="px-4 py-3">
                            <div>{booking.customerName}</div>
                            <div className="text-[10px] text-stone-400 font-mono">{booking.customerPhone}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div>{booking.scheduledStartAt.toDate().toLocaleDateString()}</div>
                            <div className="text-[10px] text-stone-400">
                              {booking.scheduledStartAt.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              {booking.actualReturnAt && ` - ${booking.actualReturnAt.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              booking.bookingStatus === 'COMPLETED' ? 'bg-emerald-50 text-emerald-800 border-emerald-100' :
                              booking.bookingStatus === 'ACTIVE' ? 'bg-indigo-50 text-indigo-800 border-indigo-100' :
                              booking.bookingStatus === 'CONFIRMED' ? 'bg-blue-50 text-blue-800 border-blue-100' :
                              booking.bookingStatus === 'CANCELLED' ? 'bg-stone-100 text-stone-500 border-stone-200' :
                              'bg-amber-50 text-amber-800 border-amber-100'
                            }`}>
                              {booking.bookingStatus}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-stone-800">
                            {booking.totalFare ? `KES ${booking.totalFare}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}

            {/* TAB 3: MAINTENANCE LOGS */}
            {activeTab === 'maintenance' && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-[#17201D]">Maintenance Activity Register</h3>
                  <button
                    onClick={() => router.push(`/maintenance`)}
                    className="inline-flex items-center px-4 py-2 border border-[#E2E5E2] rounded-md text-xs font-medium text-[#17201D] bg-white hover:bg-[#F8F7F3] cursor-pointer gap-1.5 self-start sm:self-auto"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    Open Maintenance Panel
                  </button>
                </div>

                {maintenance.length === 0 ? (
                  <div className="py-8 text-center text-stone-500 text-xs">
                    <Wrench className="w-8 h-8 text-stone-300 mx-auto mb-2" />
                    No maintenance records found for this bike.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {maintenance.map((record) => (
                      <div key={record.id} className="p-4 border border-[#E2E5E2] rounded-lg flex flex-col sm:flex-row justify-between items-start gap-4">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                              record.status === 'COMPLETED' ? 'bg-[#EAF7F2] text-[#087F5B] border-[#087F5B]/20' :
                              record.status === 'IN_PROGRESS' ? 'bg-[#FFF6E3] text-[#B7791F] border-[#B7791F]/20' :
                              'bg-[#FDECEC] text-[#C24141] border-[#C24141]/20'
                            }`}>
                              {record.status}
                            </span>
                            <span className="text-xs text-[#68736F] font-mono">{record.dateReported.toDate().toLocaleDateString()}</span>
                          </div>
                          <h4 className="text-sm font-semibold text-[#17201D] truncate">{record.issue}</h4>
                          <p className="text-xs text-[#68736F] leading-relaxed break-words">{record.description}</p>
                          {record.partsUsed?.length > 0 && (
                            <div className="text-[10px] text-[#68736F]">Parts: <span className="font-medium text-[#17201D]">{record.partsUsed.join(', ')}</span></div>
                          )}
                        </div>
                        <div className="sm:text-right font-mono text-xs shrink-0">
                          <div className="font-semibold text-[#17201D]">Total: KES {record.totalCost}</div>
                          <div className="text-[#68736F] mt-0.5">Labor: KES {record.laborCost}</div>
                          <div className="text-[#68736F]">Parts: KES {record.partsCost}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: PERFORMANCE ANALYTICS */}
            {activeTab === 'analytics' && !isStaff && (
              chartData.length === 0 ? (
                <div className="py-12 text-center text-stone-500 text-xs">
                  <Activity className="w-8 h-8 text-stone-300 mx-auto mb-2" />
                  Not enough completed rental data to plot performance charts.
                </div>
              ) : (
                <div className="space-y-8">
                  <div>
                    <h3 className="text-sm font-semibold text-stone-700 mb-4">Historical Revenue Trend (Completed Rentals)</h3>
                    <div className="h-64 min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData} margin={{ top: 10, right: 30, left: 10, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F2EFE9" />
                          <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#888' }} stroke="#D6D3D1" />
                          <YAxis tick={{ fontSize: 10, fill: '#888' }} stroke="#D6D3D1" />
                          <Tooltip 
                            contentStyle={{ background: '#FFF', border: '1px solid #E4E4E7', borderRadius: '6px', fontSize: '12px' }}
                          />
                          <Line type="monotone" dataKey="revenue" stroke="#1A4335" strokeWidth={2} dot={{ r: 4, fill: '#1A4335' }} name="Revenue (KES)" />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-stone-700 mb-4">Daily Rentals Trend</h3>
                    <div className="h-64 min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} margin={{ top: 10, right: 30, left: 10, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F2EFE9" />
                          <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#888' }} stroke="#D6D3D1" />
                          <YAxis tick={{ fontSize: 10, fill: '#888' }} stroke="#D6D3D1" />
                          <Tooltip 
                            contentStyle={{ background: '#FFF', border: '1px solid #E4E4E7', borderRadius: '6px', fontSize: '12px' }}
                          />
                          <Bar dataKey="rentals" fill="#1A4335" radius={[4, 4, 0, 0]} name="Rental Count" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              )
            )}
          </div>
        </div>

        {/* QR Code Printable Badge Modal (3.6) */}
        {qrModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm">
            <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center animate-in zoom-in-95 duration-150">
              <div className="flex justify-between items-center pb-3 border-b border-stone-100 mb-4">
                <span className="text-xs font-bold text-stone-400 uppercase tracking-wider font-mono">Bike QR Tag</span>
                <button
                  onClick={() => setQrModalOpen(false)}
                  className="p-1 rounded-full text-stone-400 hover:text-stone-600 hover:bg-stone-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div id="printable-qr-card" className="p-4 bg-stone-50 border-2 border-dashed border-stone-300 rounded-xl space-y-3">
                <div className="w-48 h-48 mx-auto bg-white p-2 rounded-lg border border-stone-200 shadow-sm flex items-center justify-center">
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(`SWIFT-PEDALS:${bike.bikeCode}:${bike.id}`)}`}
                    alt={`QR Code for ${bike.bikeCode}`}
                    className="w-full h-full object-contain"
                  />
                </div>
                <div>
                  <h3 className="text-lg font-bold font-mono text-[#17201D] tracking-wider">{bike.bikeCode}</h3>
                  <p className="text-xs font-semibold text-stone-700">{bike.name}</p>
                  <p className="text-[10px] text-stone-400 font-mono mt-0.5">KES {bike.hourlyRate}/hr • {bike.category}</p>
                </div>
              </div>

              <div className="mt-5 flex gap-2">
                <button
                  onClick={() => window.print()}
                  className="flex-1 inline-flex items-center justify-center px-4 py-2.5 bg-primary-brand hover:bg-primary-brand-dark text-white text-xs font-bold rounded-xl transition-colors shadow-sm gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print QR Badge
                </button>
                <button
                  onClick={() => setQrModalOpen(false)}
                  className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {deleteModalOpen && bike && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm">
            <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center animate-in zoom-in-95 duration-150">
              <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-3">
                <Trash2 className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-stone-900 mb-1">Delete Bike {bike.bikeCode}?</h3>
              <p className="text-xs text-stone-500 mb-5">
                Are you sure you want to permanently delete <strong className="text-stone-800">{bike.name}</strong> from your fleet? This will remove all associated service logs and photos. This action cannot be undone.
              </p>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteModalOpen(false)}
                  disabled={deleting}
                  className="flex-1 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteBike}
                  disabled={deleting}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl transition-colors shadow-sm disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {deleting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Deleting...
                    </>
                  ) : (
                    'Confirm Delete'
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </SidebarLayout>
    </AdminGuard>
  );
}
