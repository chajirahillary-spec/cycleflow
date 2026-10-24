'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { 
  collection, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  addDoc, 
  doc, 
  updateDoc, 
  deleteDoc,
  increment, 
  serverTimestamp,
  getDocs,
  limit,
  writeBatch
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useToast } from '@/context/ToastContext';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { 
  POSSale, 
  POSSaleItem, 
  SaleType, 
  InventoryItem, 
  RepairService,
  PaymentMethod, 
  PaymentStatus,
  Booking,
  Bike
} from '@/lib/types';
import AddDrinkToBookingModal from '@/components/common/AddDrinkToBookingModal';
import PlatformLogo from '@/components/common/PlatformLogo';
import MpesaPromptCheckoutPanel from '@/components/payments/MpesaPromptCheckoutPanel';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';
import { useRouter } from 'next/navigation';
import { 
  ShoppingCart, 
  Wrench, 
  Package, 
  Gamepad2, 
  CupSoda, 
  Plus, 
  Minus, 
  Trash2, 
  Search, 
  Check, 
  X, 
  Printer, 
  DollarSign, 
  Clock, 
  User, 
  Phone, 
  Receipt, 
  Tag, 
  CreditCard, 
  Smartphone, 
  Banknote,
  AlertTriangle,
  ArrowRight,
  Filter,
  MessageCircle,
  Share2, 
  Bike as BikeIcon,
  Edit2,
  Lock
} from 'lucide-react';
import { format } from 'date-fns';
import { getKenyaDateString, getKenyaTimeString, toKenyaISOString } from '@/lib/kenyaTime';
import { logAuditEvent } from '@/lib/auditLogger';

export default function POSPage() {
  const { user } = useAuth();
  const { currentBusiness, formatCurrency, hasPerm, currentRole } = useTenant();
  const { showSuccess, showError } = useToast();
  const { isRevealed, mask } = useFinancialPrivacy();
  const router = useRouter();

  const isStaff = currentRole === 'staff';
  const businessId = currentBusiness?.id;
  const isMpesaOrg = Boolean(currentBusiness?.mpesaEnabled || currentBusiness?.settings?.modules?.mpesaStkPush);
  const businessSlugForMpesa = currentBusiness?.slug || businessId || 'swift-pedals';

  // Active Catalog Tab
  const [activeTab, setActiveTab] = useState<'repairs' | 'spare_parts' | 'drinks' | 'gaming'>('repairs');
  const [searchTerm, setSearchTerm] = useState('');

  // Mobile UX Drawer & Toast States
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Firestore Realtime Data
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [repairServices, setRepairServices] = useState<RepairService[]>([]);
  const [recentSales, setRecentSales] = useState<POSSale[]>([]);
  const [loading, setLoading] = useState(true);

  // Workshop Repair Service Management Modal State
  const [repairServiceModalOpen, setRepairServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<RepairService | null>(null);
  const [serviceName, setServiceName] = useState('');
  const [servicePrice, setServicePrice] = useState('');
  const [serviceDescription, setServiceDescription] = useState('');
  const [serviceSubmitting, setServiceSubmitting] = useState(false);

  // Cart State
  const [cart, setCart] = useState<POSSaleItem[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('mpesa');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('PAID');
  const [discount, setDiscount] = useState<string>('0');
  const [saleNotes, setSaleNotes] = useState('');
  const [processing, setProcessing] = useState(false);

  // Custom Item Modal/Form
  const [customItemModal, setCustomItemModal] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [customCategory, setCustomCategory] = useState<'repair' | 'spare_part' | 'drink' | 'gaming'>('repair');

  // PlayStation Session Form state
  const [psStation, setPsStation] = useState('PS Console 1');
  const [psType, setPsType] = useState<'timed' | 'daily_batch'>('timed');
  const [psDuration, setPsDuration] = useState('60'); // minutes
  const [psRate, setPsRate] = useState('100'); // KES per hour or custom amount
  const [psPlayerNames, setPsPlayerNames] = useState('');

  // Receipt Modal State
  const [completedSale, setCompletedSale] = useState<POSSale | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [pendingPosSale, setPendingPosSale] = useState<POSSale | null>(null);

  // Booking Linking & Modal State
  const [addDrinkModalOpen, setAddDrinkModalOpen] = useState(false);
  const [recentBookings, setRecentBookings] = useState<Booking[]>([]);
  const [linkToBooking, setLinkToBooking] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState('');

  // Internal Fleet Servicing State (zero-profit shop maintenance)
  const [isInternalMode, setIsInternalMode] = useState(false);
  const [targetBikeId, setTargetBikeId] = useState('');
  const [fleetBikes, setFleetBikes] = useState<Bike[]>([]);

  // Sync Fleet Bikes for Internal Service Target Picker
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'bikes'),
      where('businessId', '==', businessId),
      orderBy('bikeCode', 'asc')
    );
    const unsubscribe = onSnapshot(q, (snap) => {
      const list: Bike[] = [];
      snap.forEach(d => list.push({ id: d.id, ...d.data() } as Bike));
      setFleetBikes(list);
    });
    return () => unsubscribe();
  }, [businessId]);

  // Sync Recent Bookings for Linking
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'bookings'),
      where('businessId', '==', businessId),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: Booking[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          if (data.bookingStatus === 'ACTIVE' || data.bookingStatus === 'COMPLETED') {
            list.push({ id: d.id, ...data } as Booking);
          }
        });
        setRecentBookings(list);
      },
      (err) => {
        console.error('Error fetching bookings in POS:', err);
      }
    );
    return () => unsubscribe();
  }, [businessId]);

  // 1. Sync Inventory for current business
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'businesses', businessId, 'inventory')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: InventoryItem[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as InventoryItem);
      });
      setInventoryItems(list);
    }, (err) => {
      console.error('Error fetching inventory in POS:', err);
    });
    return () => unsubscribe();
  }, [businessId]);

  // 2. Sync Recent POS Sales for current business
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'businesses', businessId, 'pos_sales'),
      orderBy('createdAt', 'desc'),
      limit(25)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: POSSale[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as POSSale);
      });
      setRecentSales(list);
      setLoading(false);
    }, (err) => {
      console.error('Error fetching recent sales:', err);
      setLoading(false);
    });
    return () => unsubscribe();
  }, [businessId]);

  // 3. Sync Custom Workshop Repair Services for current business
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'businesses', businessId, 'repair_services')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: RepairService[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as RepairService);
      });
      list.sort((a, b) => a.name.localeCompare(b.name));
      setRepairServices(list);
    }, (err) => {
      console.error('Error fetching repair services:', err);
    });
    return () => unsubscribe();
  }, [businessId]);

  // Filtered Inventory Spare Parts
  const sparePartItems = useMemo(() => {
    return inventoryItems.filter(item => 
      item.category === 'spare part' || item.category === 'accessory'
    );
  }, [inventoryItems]);

  // Filtered Drinks & Snacks Inventory
  const drinkInventoryItems = useMemo(() => {
    return inventoryItems.filter(item => 
      item.category === 'drink' || (item.category as string) === 'snack'
    );
  }, [inventoryItems]);

  // Cart Calculations
  const internalPartsAcquisitionCost = useMemo(() => {
    return cart.reduce((sum, item) => sum + (item.unitCost || 0) * item.quantity, 0);
  }, [cart]);

  const cartSubtotal = useMemo(() => {
    if (isInternalMode) return 0;
    return cart.reduce((sum, item) => sum + item.total, 0);
  }, [cart, isInternalMode]);

  const discountAmount = isInternalMode ? 0 : (parseFloat(discount) || 0);
  const grandTotal = isInternalMode ? 0 : Math.max(0, cartSubtotal - discountAmount);

  // Today's Sales Metrics
  const todayDateStr = getKenyaDateString();
  const todaySales = useMemo(() => {
    return recentSales.filter(s => {
      if (s.dateStr === todayDateStr) return true;
      if (s.createdAt?.toDate) {
        return format(s.createdAt.toDate(), 'yyyy-MM-dd') === todayDateStr;
      }
      return false;
    });
  }, [recentSales, todayDateStr]);

  const todayRevenue = useMemo(() => {
    return todaySales
      .filter(s => !s.isInternal && s.saleType !== 'internal_maintenance')
      .reduce((sum, s) => sum + (s.totalAmount || 0), 0);
  }, [todaySales]);

  const repairSales = useMemo(() => todaySales.filter(s => s.saleType === 'repair' && !s.isInternal), [todaySales]);
  const repairRevenue = useMemo(() => repairSales.reduce((sum, s) => sum + (s.totalAmount || 0), 0), [repairSales]);
  const partsAndRetailSales = useMemo(() => todaySales.filter(s => (s.saleType === 'spare_part' || s.saleType === 'drink') && !s.isInternal), [todaySales]);
  const partsAndRetailRevenue = useMemo(() => partsAndRetailSales.reduce((sum, s) => sum + (s.totalAmount || 0), 0), [partsAndRetailSales]);
  const gamingSales = useMemo(() => todaySales.filter(s => s.saleType === 'playstation' && !s.isInternal), [todaySales]);
  const gamingRevenue = useMemo(() => gamingSales.reduce((sum, s) => sum + (s.totalAmount || 0), 0), [gamingSales]);

  const toggleInternalMode = (enable: boolean) => {
    setIsInternalMode(enable);
    if (enable) {
      // Reprice cart to unitCost (zero profit for internal fleet servicing)
      setCart((prev) =>
        prev.map((item) => {
          const cost = item.unitCost || 0;
          return {
            ...item,
            unitPrice: cost,
            total: item.quantity * cost,
          };
        })
      );
      setDiscount('0');
      setPaymentMethod('cash');
      setPaymentStatus('PAID');
    } else {
      // Restore retail selling prices from inventory
      setCart((prev) =>
        prev.map((item) => {
          if (item.itemId) {
            const inv = inventoryItems.find((i) => i.id === item.itemId);
            const originalPrice = inv?.sellingPrice ?? item.unitPrice;
            return {
              ...item,
              unitPrice: originalPrice,
              total: item.quantity * originalPrice,
            };
          }
          return item;
        })
      );
    }
  };

  // Add Item to Cart
  const addToCart = (
    name: string, 
    unitPrice: number, 
    category: 'spare_part' | 'repair' | 'drink' | 'gaming' | 'general', 
    itemId?: string,
    unitCost?: number
  ) => {
    const effectivePrice = isInternalMode && (unitCost !== undefined || itemId) ? (unitCost || 0) : unitPrice;
    setCart((prev) => {
      const existingIdx = prev.findIndex(i => i.name.toLowerCase() === name.toLowerCase());
      if (existingIdx >= 0) {
        const updated = [...prev];
        const current = updated[existingIdx];
        const newQty = current.quantity + 1;
        updated[existingIdx] = {
          ...current,
          quantity: newQty,
          total: newQty * effectivePrice
        };
        return updated;
      } else {
        return [
          ...prev,
          {
            itemId,
            name,
            category,
            quantity: 1,
            unitPrice: effectivePrice,
            unitCost: unitCost || 0,
            total: effectivePrice
          }
        ];
      }
    });
    setToastMessage(`Added "${name}" (+${formatCurrency(effectivePrice)})`);
    setTimeout(() => setToastMessage(null), 2000);
  };

  // WhatsApp Digital Receipt Link Generator
  const getWhatsAppShareUrl = (sale: POSSale) => {
    const refCode = sale.mpesaReceiptNumber || sale.transactionCode || sale.paymentReference;
    const lines = [
      `*${(currentBusiness?.name || 'CAMPUSCRUISERS').toUpperCase()} RECEIPT*`,
      `Receipt: ${sale.saleCode}`,
      ...(refCode ? [`Transaction Ref: ${refCode}`] : []),
      `Date: ${sale.dateStr || getKenyaDateString()} at ${getKenyaTimeString()}`,
      `Customer: ${sale.customerName}`,
      '--------------------------------',
      ...sale.items.map((i) => `${i.quantity}x ${i.name} - KES ${i.total}`),
      '--------------------------------',
      `*TOTAL PAID: KES ${sale.totalAmount}* (${(sale.paymentMethod || 'CASH').toUpperCase()})`,
      'Thank you for your business!',
      '_Powered by CycleFlow_'
    ];
    const text = encodeURIComponent(lines.join('\n'));
    const phoneClean = (sale.customerPhone || '').replace(/\D/g, '');
    const phoneParam = phoneClean ? (phoneClean.startsWith('0') ? '254' + phoneClean.slice(1) : phoneClean) : '';
    return `https://wa.me/${phoneParam}?text=${text}`;
  };

  // Auto-lookup customer by phone on POS
  useEffect(() => {
    if (!businessId || !customerPhone || customerPhone.replace(/\D/g, '').length < 9) return;
    const lookupKeys = generatePhoneLookupKeys(customerPhone).slice(0, 10);
    if (lookupKeys.length === 0) return;
    let cancelled = false;
    const q = query(
      collection(db, 'customers'),
      where('businessId', '==', businessId),
      where('phone', 'in', lookupKeys),
      limit(1)
    );
    getDocs(q)
      .then((snap) => {
        if (!cancelled && !snap.empty) {
          const cust = snap.docs[0].data();
          if (cust.name && !customerName) {
            setCustomerName(cust.name);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [businessId, customerPhone]);

  const updateCartQty = (index: number, newQty: number) => {
    if (newQty <= 0) {
      removeFromCart(index);
      return;
    }
    setCart(prev => {
      const updated = [...prev];
      updated[index] = {
        ...updated[index],
        quantity: newQty,
        total: newQty * updated[index].unitPrice
      };
      return updated;
    });
  };

  const removeFromCart = (index: number) => {
    setCart(prev => prev.filter((_, i) => i !== index));
  };

  const clearCart = () => {
    setCart([]);
    setCustomerName('');
    setCustomerPhone('');
    setDiscount('0');
    setSaleNotes('');
    setPendingPosSale(null);
  };

  // Workshop Repair Service Management Handlers
  const openAddServiceModal = () => {
    setEditingService(null);
    setServiceName('');
    setServicePrice('');
    setServiceDescription('');
    setRepairServiceModalOpen(true);
  };

  const openEditServiceModal = (srv: RepairService, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingService(srv);
    setServiceName(srv.name);
    setServicePrice(String(srv.price));
    setServiceDescription(srv.description || '');
    setRepairServiceModalOpen(true);
  };

  const handleSaveRepairService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId || !serviceName.trim()) return;
    setServiceSubmitting(true);
    try {
      const price = parseFloat(servicePrice) || 0;
      if (editingService) {
        await updateDoc(doc(db, 'businesses', businessId, 'repair_services', editingService.id), {
          name: serviceName.trim(),
          price,
          description: serviceDescription.trim() || '',
          updatedAt: serverTimestamp(),
        });
        setToastMessage(`Updated repair service "${serviceName}"`);
      } else {
        await addDoc(collection(db, 'businesses', businessId, 'repair_services'), {
          businessId,
          name: serviceName.trim(),
          price,
          category: 'repair',
          description: serviceDescription.trim() || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showSuccess(editingService ? `Updated repair service "${serviceName}"` : `Added new repair service "${serviceName}"`);
      }
      setRepairServiceModalOpen(false);
      setEditingService(null);
      setServiceName('');
      setServicePrice('');
      setServiceDescription('');
    } catch (err) {
      console.error('Failed to save repair service:', err);
      showError('Failed to save repair service. Please try again.');
    } finally {
      setServiceSubmitting(false);
    }
  };

  const handleDeleteRepairService = async (serviceId: string, name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!businessId) return;
    if (!confirm(`Are you sure you want to delete the service "${name}" from your workshop menu?`)) return;
    try {
      await deleteDoc(doc(db, 'businesses', businessId, 'repair_services', serviceId));
      showSuccess(`Deleted repair service "${name}"`);
    } catch (err) {
      console.error('Failed to delete service:', err);
      showError('Failed to delete service. Please try again.');
    }
  };

  // Add custom line item
  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const price = parseFloat(customPrice);
    if (!customName.trim() || isNaN(price)) return;
    addToCart(customName.trim(), price, customCategory);
    setCustomName('');
    setCustomPrice('');
    setCustomItemModal(false);
  };

  // Add PlayStation Session / Daily Entry
  const handleAddPlayStationSession = (e: React.FormEvent) => {
    e.preventDefault();
    const rate = parseFloat(psRate);
    if (isNaN(rate) || rate <= 0) return;

    if (psType === 'timed') {
      const mins = parseInt(psDuration) || 60;
      const hours = mins / 60;
      const amount = Math.round(rate * hours);
      const name = `${psStation} (${mins} mins play)${psPlayerNames ? ` - ${psPlayerNames}` : ''}`;
      addToCart(name, amount, 'gaming');
    } else {
      // Daily batch aggregate
      const name = `${psStation} - Daily Batch Gaming Revenue`;
      addToCart(name, rate, 'gaming');
    }
  };

  // Complete Sale Checkout
  const handleCheckout = async () => {
    if (cart.length === 0 || !businessId) return;
    setProcessing(true);

    try {
      const codeSuffix = Math.floor(1000 + Math.random() * 9000);
      const saleCode = `POS-${codeSuffix}`;
      const manualRefCode = `${paymentMethod === 'mpesa' ? 'MP' : paymentMethod === 'card' ? 'CRD' : 'CSH'}-${Date.now().toString(36).slice(-6).toUpperCase()}`;

      // Determine main sale type
      const hasRepair = cart.some(i => i.category === 'repair');
      const hasParts = cart.some(i => i.category === 'spare_part');
      const hasGaming = cart.some(i => i.category === 'gaming');
      const hasDrinks = cart.some(i => i.category === 'drink');

      const isInternal = isInternalMode;
      const targetBike = fleetBikes.find(b => b.id === targetBikeId);
      const targetBikeCode = targetBike?.bikeCode || '';

      let determinedType: SaleType = 'general';
      if (isInternal) determinedType = 'internal_maintenance';
      else if (hasRepair && hasParts) determinedType = 'spare_and_repair';
      else if (hasRepair) determinedType = 'repair';
      else if (hasParts) determinedType = 'spare_part';
      else if (hasGaming) determinedType = 'playstation';
      else if (hasDrinks) determinedType = 'drink';

      const cleanItems = cart.map((i) => ({
        itemId: i.itemId || '',
        name: i.name,
        category: i.category,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        unitCost: i.unitCost || 0,
        total: i.total,
      }));

      const salePayload: any = {
        businessId,
        saleCode,
        customerName: isInternal 
          ? `Internal Fleet (${targetBikeCode || 'Shop Bike'})` 
          : (customerName.trim() || 'Walk-in Customer'),
        customerPhone: isInternal ? '' : (customerPhone.trim() || ''),
        saleType: determinedType,
        isInternal,
        ...(isInternal && targetBikeId ? { targetBikeId, targetBikeCode } : {}),
        items: cleanItems,
        subtotal: cartSubtotal,
        discount: isInternal ? 0 : discountAmount,
        totalAmount: grandTotal,
        paymentMethod: isInternal ? 'cash' : paymentMethod,
        paymentStatus: 'PAID',
        paymentReference: isInternal ? null : manualRefCode,
        transactionCode: isInternal ? null : manualRefCode,
        notes: isInternal
          ? `Internal fleet maintenance for bike ${targetBikeCode || 'shop bike'}. Consumed at acquisition cost (KES ${grandTotal}) — zero profit counted. ${saleNotes}`.trim()
          : (saleNotes.trim() || ''),
        servedBy: user?.displayName || user?.email || 'Staff',
        dateStr: todayDateStr,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...(linkToBooking && selectedBookingId ? { linkedBookingId: selectedBookingId } : {}),
      };

      // 1. Write sale document
      const docRef = await addDoc(
        collection(db, 'businesses', businessId, 'pos_sales'),
        salePayload
      );

      // 2. If linked to a booking, forward drinks/snacks to booking record
      const drinksToAttach = cleanItems
        .filter((item: any) => item.category === 'drink' || item.category === 'snack')
        .map((item: any) => ({
          itemId: item.itemId,
          name: item.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          total: item.total,
        }));

      const hasLinkedBookingDrinks = linkToBooking && selectedBookingId && drinksToAttach.length > 0;

      if (hasLinkedBookingDrinks) {
        try {
          const token = await user?.getIdToken();
          await fetch(`/api/bookings/${selectedBookingId}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`,
              'x-business-id': businessId,
            },
            body: JSON.stringify({
              action: 'add-drinks',
              selectedDrinks: drinksToAttach,
              paid: paymentStatus === 'PAID',
              paymentMethod,
            }),
          });
        } catch (bookingErr) {
          console.error('Failed to attach items to booking:', bookingErr);
        }
      }

      // 3. Decrement inventory for physical items atomically (skip items handled by add-drinks to prevent double deduction)
      const batch = writeBatch(db);
      let hasInventoryUpdates = false;
      for (const item of cart) {
        if (item.itemId) {
          const isDecrementedByBooking = hasLinkedBookingDrinks && (item.category === 'drink' || item.category === 'snack');
          if (!isDecrementedByBooking) {
            const itemDocRef = doc(db, 'businesses', businessId, 'inventory', item.itemId);
            batch.update(itemDocRef, {
              remainingStock: increment(-item.quantity),
              stockOutTotal: increment(item.quantity),
              updatedAt: serverTimestamp(),
            });
            hasInventoryUpdates = true;
          }
        }
      }
      if (hasInventoryUpdates) {
        await batch.commit();
      }

      // 4. Log Audit Trail
      await logAuditEvent({
        businessId,
        action: 'POS_SALE',
        performedByUid: user?.uid || 'anonymous',
        performedByEmail: user?.email || 'unknown',
        entityId: docRef.id,
        details: {
          saleCode,
          grandTotal,
          paymentMethod,
          itemsCount: cart.length,
          customer: customerName || 'Walk-in',
          ...(linkToBooking && selectedBookingId ? { linkedBookingId: selectedBookingId } : {}),
        }
      });

      const completedRecord: POSSale = {
        id: docRef.id,
        ...salePayload,
        createdAt: { toDate: () => new Date() } as any,
      };

      setCompletedSale(completedRecord);
      setReceiptModalOpen(true);
      setLinkToBooking(false);
      setSelectedBookingId('');
      setIsInternalMode(false);
      setTargetBikeId('');
      clearCart();
      showSuccess(isInternal ? 'Internal fleet maintenance recorded at cost.' : 'Sale recorded successfully!');
    } catch (err) {
      console.error('Failed to complete sale:', err);
      showError('Error recording sale. Please check your connection and retry.');
    } finally {
      setProcessing(false);
    }
  };

  // Create or reuse a PENDING POS sale record before sending an M-Pesa STK Push prompt
  const ensurePendingPosSaleForMpesa = async (): Promise<{
    ok: boolean;
    posSaleId?: string;
    saleCode?: string;
    error?: string;
  }> => {
    if (pendingPosSale?.id) {
      return {
        ok: true,
        posSaleId: pendingPosSale.id,
        saleCode: pendingPosSale.saleCode,
      };
    }
    if (cart.length === 0 || !businessId) {
      return { ok: false, error: 'Cart is empty.' };
    }

    setProcessing(true);
    try {
      const codeSuffix = Math.floor(1000 + Math.random() * 9000);
      const saleCode = `POS-${codeSuffix}`;

      const hasRepair = cart.some((i) => i.category === 'repair');
      const hasParts = cart.some((i) => i.category === 'spare_part');
      const hasGaming = cart.some((i) => i.category === 'gaming');
      const hasDrinks = cart.some((i) => i.category === 'drink');

      let determinedType: SaleType = 'general';
      if (hasRepair && hasParts) determinedType = 'spare_and_repair';
      else if (hasRepair) determinedType = 'repair';
      else if (hasParts) determinedType = 'spare_part';
      else if (hasGaming) determinedType = 'playstation';
      else if (hasDrinks) determinedType = 'drink';

      const cleanItems = cart.map((i) => ({
        itemId: i.itemId || '',
        name: i.name,
        category: i.category,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        unitCost: i.unitCost || 0,
        total: i.total,
      }));

      const salePayload: any = {
        businessId,
        saleCode,
        customerName: customerName.trim() || 'Walk-in Customer',
        customerPhone: customerPhone.trim() || '',
        saleType: determinedType,
        isInternal: false,
        items: cleanItems,
        subtotal: cartSubtotal,
        discount: discountAmount,
        totalAmount: grandTotal,
        paymentMethod: 'mpesa',
        paymentStatus: 'PENDING',
        notes: saleNotes.trim() || '',
        servedBy: user?.displayName || user?.email || 'Staff',
        dateStr: todayDateStr,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...(linkToBooking && selectedBookingId ? { linkedBookingId: selectedBookingId } : {}),
      };

      const docRef = await addDoc(
        collection(db, 'businesses', businessId, 'pos_sales'),
        salePayload
      );

      // Attach drinks to linked booking if requested
      const drinksToAttach = cleanItems
        .filter((item: any) => item.category === 'drink' || item.category === 'snack')
        .map((item: any) => ({
          itemId: item.itemId,
          name: item.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          total: item.total,
        }));

      const hasLinkedBookingDrinks =
        linkToBooking && selectedBookingId && drinksToAttach.length > 0;

      if (hasLinkedBookingDrinks) {
        try {
          const token = await user?.getIdToken();
          await fetch(`/api/bookings/${selectedBookingId}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
              'x-business-id': businessId,
            },
            body: JSON.stringify({
              action: 'add-drinks',
              selectedDrinks: drinksToAttach,
              paid: true,
              paymentMethod: 'mpesa',
            }),
          });
        } catch (bookingErr) {
          console.error('Failed to attach items to booking:', bookingErr);
        }
      }

      // Decrement inventory once
      const batch = writeBatch(db);
      let hasInventoryUpdates = false;
      for (const item of cart) {
        if (item.itemId) {
          const isDecrementedByBooking =
            hasLinkedBookingDrinks && (item.category === 'drink' || item.category === 'snack');
          if (!isDecrementedByBooking) {
            const itemDocRef = doc(db, 'businesses', businessId, 'inventory', item.itemId);
            batch.update(itemDocRef, {
              remainingStock: increment(-item.quantity),
              stockOutTotal: increment(item.quantity),
              updatedAt: serverTimestamp(),
            });
            hasInventoryUpdates = true;
          }
        }
      }
      if (hasInventoryUpdates) {
        await batch.commit();
      }

      const pendingRecord: POSSale = {
        id: docRef.id,
        ...salePayload,
        createdAt: { toDate: () => new Date() } as any,
      };
      setPendingPosSale(pendingRecord);

      return {
        ok: true,
        posSaleId: docRef.id,
        saleCode,
      };
    } catch (err: any) {
      console.error('Failed to create pending POS sale:', err);
      return {
        ok: false,
        error: err?.message || 'Failed to prepare POS sale.',
      };
    } finally {
      setProcessing(false);
    }
  };

  // Reusable Cart & Checkout Register Component (used for desktop side-rail and mobile bottom sheet)
  const renderCartPanel = (isDrawer = false) => (
    <div className={`bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden flex flex-col ${
      isDrawer ? 'max-h-[85vh]' : 'sticky top-6'
    }`}>
      {/* Cart Header */}
      <div className="p-3.5 bg-stone-50/60 border-b border-[#E2E5E2] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShoppingCart className="w-4 h-4 text-[#087F5B]" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#17201D]">Current Order</h2>
          <span className="text-xs font-mono font-bold bg-[#087F5B] text-white px-2 py-0.5 rounded-full">
            {cart.reduce((s, i) => s + i.quantity, 0)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {cart.length > 0 && (
            <button
              onClick={clearCart}
              className="text-xs text-stone-400 hover:text-rose-600 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
          {isDrawer && (
            <button
              onClick={() => setMobileCartOpen(false)}
              className="p-1 rounded-lg bg-stone-100 text-stone-600 hover:bg-stone-200 ml-2 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Internal Fleet Service Mode Switch */}
      <div className="px-3.5 py-2.5 bg-amber-50/70 border-b border-amber-200/80 flex flex-col gap-2">
        <label className="flex items-center justify-between cursor-pointer select-none">
          <div className="flex items-center gap-1.5">
            <Wrench className="w-3.5 h-3.5 text-amber-700" />
            <span className="text-xs font-bold text-amber-950">Internal Fleet Service</span>
          </div>
          <input
            type="checkbox"
            checked={isInternalMode}
            onChange={(e) => toggleInternalMode(e.target.checked)}
            className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer"
          />
        </label>
        {isInternalMode && (
          <div className="space-y-1.5 animate-in fade-in duration-150">
            <select
              value={targetBikeId}
              onChange={(e) => setTargetBikeId(e.target.value)}
              className="w-full text-xs p-1.5 bg-white border border-amber-300 rounded-lg font-mono focus:ring-1 focus:ring-amber-500 focus:outline-none"
            >
              <option value="">-- Target Fleet Bike Being Serviced --</option>
              {fleetBikes.map(b => (
                <option key={b.id} value={b.id}>{b.bikeCode} - {b.name}</option>
              ))}
            </select>
            <p className="text-[10px] text-amber-900 leading-tight">
              ⚡ <strong>In-Shop Maintenance:</strong> Parts are consumed directly from inventory to service your fleet bike. Zero business expense incurred &amp; zero retail profit counted.
            </p>
          </div>
        )}
      </div>

      {/* Cart Items List */}
      <div className={`p-3.5 space-y-2.5 overflow-y-auto sidebar-scrollbar ${
        isDrawer ? 'max-h-[300px]' : 'min-h-[200px] max-h-[320px]'
      }`}>
        {cart.length === 0 ? (
          <div className="h-44 flex flex-col items-center justify-center text-center text-stone-400">
            <ShoppingCart className="w-9 h-9 opacity-30 mb-2 text-stone-400" />
            <p className="text-xs font-semibold text-stone-600">Cart is empty</p>
            <p className="text-[11px] text-stone-400 mt-0.5">Select any repair service, spare part, or drink to add</p>
          </div>
        ) : (
          cart.map((item, idx) => (
            <div
              key={`${item.name}-${idx}`}
              className="p-2.5 bg-stone-50/50 rounded-xl border border-[#E2E5E2] flex items-center justify-between gap-3 text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[#17201D] truncate">{item.name}</p>
                <p className="text-[11px] font-mono text-[#68736F]">
                  {isInternalMode ? `Stock item (Cost: ${formatCurrency(item.unitCost || 0)})` : `${formatCurrency(item.unitPrice)} each`}
                </p>
              </div>

              {/* Qty Controls */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => updateCartQty(idx, item.quantity - 1)}
                  className="p-1 rounded-lg bg-white border border-[#E2E5E2] text-stone-600 hover:bg-stone-100 transition-colors cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="font-mono font-bold px-1.5 min-w-[20px] text-center text-xs text-[#17201D]">
                  {item.quantity}
                </span>
                <button
                  onClick={() => updateCartQty(idx, item.quantity + 1)}
                  className="p-1 rounded-lg bg-white border border-[#E2E5E2] text-stone-600 hover:bg-stone-100 transition-colors cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              <div className="text-right shrink-0 min-w-[60px]">
                <span className="font-bold font-mono text-[#087F5B]">
                  {isInternalMode ? 'In-Shop' : formatCurrency(item.total)}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Customer Details Form */}
      <div className="p-3.5 bg-white border-t border-[#E2E5E2] space-y-3">
        {isInternalMode ? (
          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center gap-2">
            <Wrench className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Internal Servicing: <strong>{fleetBikes.find(b => b.id === targetBikeId)?.bikeCode || 'Select bike above'}</strong>
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-[#68736F] mb-1">
                Customer / Student Name
              </label>
              <input
                type="text"
                placeholder="e.g. John Mauti"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-stone-50/40 border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#68736F] mb-1">
                Phone Number
              </label>
              <input
                type="text"
                placeholder="07XX XXX XXX"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-stone-50/40 border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none font-mono"
              />
            </div>
          </div>
        )}

        {/* Attach to Rider's Booking Option (disabled in internal mode) */}
        {!isInternalMode && (
          <div className="bg-stone-50 border border-[#E2E5E2] rounded-lg p-2.5 space-y-1.5">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[11px] font-bold text-[#17201D] flex items-center gap-1.5">
                <CupSoda className="w-3.5 h-3.5 text-[#087F5B]" />
                Attach to Rider&apos;s Booking
              </span>
              <input
                type="checkbox"
                checked={linkToBooking}
                onChange={(e) => {
                  setLinkToBooking(e.target.checked);
                  if (!e.target.checked) setSelectedBookingId('');
                }}
                className="w-3.5 h-3.5 text-[#087F5B] rounded border-stone-300 focus:ring-[#087F5B]"
              />
            </label>
            
            {linkToBooking && (
              <div className="space-y-1.5 pt-1">
                <select
                  value={selectedBookingId}
                  onChange={(e) => {
                    const bId = e.target.value;
                    setSelectedBookingId(bId);
                    const found = recentBookings.find(b => b.id === bId);
                    if (found) {
                      setCustomerName(found.customerName || customerName);
                      setCustomerPhone(found.customerPhone || customerPhone);
                    }
                  }}
                  className="w-full px-2 py-1.5 bg-white border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] focus:border-[#087F5B] focus:outline-none"
                >
                  <option value="">-- Choose active or recent booking --</option>
                  {recentBookings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bookingCode} — {b.customerName} ({b.bikeCode}) [{b.bookingStatus}]
                    </option>
                  ))}
                </select>
                {selectedBookingId && (
                  <p className="text-[10px] text-[#087F5B] font-medium">
                    Drinks &amp; snacks in this sale will be added directly to the rider&apos;s booking record.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Payment Method Selector */}
        {isInternalMode ? (
          <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 font-medium space-y-1">
            <div className="font-bold flex items-center gap-1.5 text-emerald-950">
              <Check className="w-3.5 h-3.5 text-emerald-700" />
              In-Shop Fleet Maintenance (Zero Cost)
            </div>
            <p className="text-[11px] text-emerald-800">
              Spare parts will be deducted from shop stock. No customer payment required, and no expense incurred to the business.
            </p>
          </div>
        ) : !isMpesaOrg ? (
          <div>
            <label className="block text-[11px] font-semibold text-[#68736F] mb-1">
              Payment Method
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('mpesa')}
                className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
                  paymentMethod === 'mpesa'
                    ? 'bg-[#087F5B] text-white border-[#087F5B] shadow-xs'
                    : 'bg-white border-[#E2E5E2] text-stone-600 hover:bg-stone-50'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>M-PESA</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
                  paymentMethod === 'cash'
                    ? 'bg-[#17201D] text-white border-[#17201D] shadow-xs'
                    : 'bg-white border-[#E2E5E2] text-stone-600 hover:bg-stone-50'
                }`}
              >
                <Banknote className="w-3.5 h-3.5" />
                <span>Cash</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('card')}
                className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
                  paymentMethod === 'card'
                    ? 'bg-[#2563A6] text-white border-[#2563A6] shadow-xs'
                    : 'bg-white border-[#E2E5E2] text-stone-600 hover:bg-stone-50'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Card</span>
              </button>
            </div>
          </div>
        ) : null}

        {/* Discount & Notes */}
        <div className="flex items-center gap-2">
          {!isInternalMode && (
            <div className="w-1/3">
              <label className="block text-[10px] font-semibold text-[#68736F] mb-0.5">Discount</label>
              <input
                type="number"
                placeholder="0"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-full px-2 py-1 bg-stone-50/40 border border-[#E2E5E2] rounded-lg text-xs font-mono text-[#17201D] focus:border-[#087F5B] focus:outline-none"
              />
            </div>
          )}
          <div className="flex-1">
            <label className="block text-[10px] font-semibold text-[#68736F] mb-0.5">
              {isInternalMode ? 'Servicing Notes' : 'Sale Notes'}
            </label>
            <input
              type="text"
              placeholder={isInternalMode ? 'e.g. Replaced worn brake pads' : 'Optional repair comments / notes'}
              value={saleNotes}
              onChange={(e) => setSaleNotes(e.target.value)}
              className="w-full px-2 py-1 bg-stone-50/40 border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] focus:border-[#087F5B] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Totals & Submit Button */}
      <div className="p-3.5 bg-stone-50/60 border-t border-[#E2E5E2] space-y-3">
        <div className="space-y-1 text-xs">
          {isInternalMode ? (
            <>
              <div className="flex justify-between text-[#68736F]">
                <span>Spare Parts Count</span>
                <span className="font-mono font-bold text-stone-900">{cart.reduce((s, i) => s + i.quantity, 0)} units</span>
              </div>
              <div className="flex justify-between text-[#68736F]">
                <span>Inventory Value Consumed</span>
                <span className="font-mono">{formatCurrency(internalPartsAcquisitionCost)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-[#17201D] pt-1 border-t border-[#E2E5E2]">
                <span>Amount to Collect</span>
                <span className="font-mono text-[#087F5B] text-base">{formatCurrency(0)}</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-between text-[#68736F]">
                <span>Subtotal</span>
                <span className="font-mono">{formatCurrency(cartSubtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-rose-600 font-medium">
                  <span>Discount</span>
                  <span className="font-mono">-{formatCurrency(discountAmount)}</span>
                </div>
              )}
              {!isMpesaOrg && (
                <div className="flex justify-between text-sm font-bold text-[#17201D] pt-1 border-t border-[#E2E5E2]">
                  <span>Total Amount</span>
                  <span className="font-mono text-[#087F5B] text-base">{formatCurrency(grandTotal)}</span>
                </div>
              )}
            </>
          )}
        </div>

        {isMpesaOrg && !isInternalMode ? (
          cart.length === 0 ? (
            <button
              type="button"
              disabled
              className="w-full py-2.5 px-4 rounded-xl bg-stone-200 text-stone-500 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-not-allowed"
            >
              <Smartphone className="w-4 h-4" />
              <span>Add Items to Send M-Pesa Prompt</span>
            </button>
          ) : (
            <MpesaPromptCheckoutPanel
              mode="pos"
              businessSlug={businessSlugForMpesa}
              booking={{
                id: pendingPosSale?.id || '',
                bookingCode: pendingPosSale?.saleCode || 'POS Order',
                customerName: customerName.trim() || 'Walk-in Customer',
                customerPhone: customerPhone,
              }}
              totalFare={grandTotal}
              hideLoyalty={true}
              isSubmittingExternal={processing}
              onEnsurePosSaleCreated={ensurePendingPosSaleForMpesa}
              onCompleteWithLoyaltyOnly={async () => {
                await handleCheckout();
                if (isDrawer) setMobileCartOpen(false);
              }}
              onPaymentConfirmed={({ mpesaReceiptNumber }) => {
                const resolvedCode = pendingPosSale?.saleCode || `POS-${Math.floor(1000 + Math.random() * 9000)}`;
                const finalizedSale: POSSale = {
                  ...(pendingPosSale || {
                    id: 'pos-mpesa',
                    businessId: businessId || '',
                    saleCode: resolvedCode,
                    customerName: customerName.trim() || 'Walk-in Customer',
                    customerPhone: customerPhone.trim() || '',
                    saleType: 'general',
                    items: cart,
                    subtotal: cartSubtotal,
                    discount: discountAmount,
                    totalAmount: grandTotal,
                    paymentMethod: 'mpesa',
                    paymentStatus: 'PAID',
                    servedBy: user?.displayName || user?.email || 'Staff',
                    dateStr: todayDateStr,
                    createdAt: { toDate: () => new Date() } as any,
                  }),
                  paymentStatus: 'PAID',
                  paymentMethod: 'mpesa',
                  mpesaReceiptNumber: mpesaReceiptNumber || undefined,
                  paymentReference: mpesaReceiptNumber || undefined,
                  transactionCode: mpesaReceiptNumber || undefined,
                };
                setTimeout(() => {
                  setCompletedSale(finalizedSale);
                  setPendingPosSale(null);
                  setReceiptModalOpen(true);
                  clearCart();
                  setLinkToBooking(false);
                  setSelectedBookingId('');
                  if (isDrawer) setMobileCartOpen(false);
                }, 2400);
              }}
            />
          )
        ) : (
          <button
            onClick={async () => {
              await handleCheckout();
              if (isDrawer) setMobileCartOpen(false);
            }}
            disabled={cart.length === 0 || processing}
            className="w-full py-2.5 px-4 rounded-xl text-white font-semibold text-xs shadow-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer bg-[#087F5B] hover:bg-[#075E4A] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {processing ? (
              <span>Processing...</span>
            ) : isInternalMode ? (
              <>
                <Package className="w-4 h-4" />
                <span>Deduct Stock &amp; Complete Servicing</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>Complete Sale ({formatCurrency(grandTotal)})</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <AdminGuard>
      <SidebarLayout>
        <div className="space-y-6 pb-10">
          
          {/* Top Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-[1.35rem] font-semibold text-[#17201D] mb-0.5">Point of Sale & Workshop</h1>
              <p className="text-[13px] text-[#68736F]">Process repair services, spare parts sales, retail items, and customer walk-ins.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {hasPerm('VIEW_INVENTORY') && (
                <button
                  onClick={() => router.push('/inventory')}
                  className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-white border border-stone-200 hover:bg-stone-50 transition-all shadow-xs gap-1.5 cursor-pointer"
                >
                  <Package className="w-4 h-4 text-[#087F5B]" />
                  Spare Parts Stock
                </button>
              )}
              <button
                onClick={() => setCustomItemModal(true)}
                className="inline-flex items-center justify-center px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] transition-all shadow-xs gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Custom Item
              </button>
            </div>
          </div>

          {/* Unified KPI Metrics Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Today's Sales</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#087F5B] bg-[#EAF7F2] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#087F5B]/10">
                  {todaySales.length} orders
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                {isStaff ? (
                  <div className="flex items-center gap-1.5 text-stone-400" title="Restricted to Managers / Owners">
                    <span className="text-lg sm:text-2xl xl:text-3xl font-bold font-mono tracking-tight select-none">KES ••••••</span>
                    <Lock className="w-3.5 h-3.5 text-stone-400" />
                  </div>
                ) : (
                  <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                    {mask(formatCurrency(todayRevenue))}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#2563A6]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Workshop Repairs</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#2563A6] bg-[#EEF4FA] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#2563A6]/10">
                  {repairSales.length} tickets
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                {isStaff ? (
                  <div className="flex items-center gap-1.5 text-stone-400" title="Restricted to Managers / Owners">
                    <span className="text-lg sm:text-2xl xl:text-3xl font-bold font-mono tracking-tight select-none">KES ••••••</span>
                    <Lock className="w-3.5 h-3.5 text-stone-400" />
                  </div>
                ) : (
                  <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                    {mask(formatCurrency(repairRevenue))}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Parts & Retail</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-emerald-200">
                  {partsAndRetailSales.length} items
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                {isStaff ? (
                  <div className="flex items-center gap-1.5 text-stone-400" title="Restricted to Managers / Owners">
                    <span className="text-lg sm:text-2xl xl:text-3xl font-bold font-mono tracking-tight select-none">KES ••••••</span>
                    <Lock className="w-3.5 h-3.5 text-stone-400" />
                  </div>
                ) : (
                  <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                    {mask(formatCurrency(partsAndRetailRevenue))}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#B7791F]"></div>
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Gaming Lounge</p>
                <span className="text-[9px] sm:text-[11px] font-semibold text-[#B7791F] bg-[#FFF6E3] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#B7791F]/20">
                  {gamingSales.length} sessions
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                {isStaff ? (
                  <div className="flex items-center gap-1.5 text-stone-400" title="Restricted to Managers / Owners">
                    <span className="text-lg sm:text-2xl xl:text-3xl font-bold font-mono tracking-tight select-none">KES ••••••</span>
                    <Lock className="w-3.5 h-3.5 text-stone-400" />
                  </div>
                ) : (
                  <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight truncate">
                    {mask(formatCurrency(gamingRevenue))}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Main Grid: Catalog (Left) + Cart / Checkout (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

            {/* LEFT 7 COLS: Service & Catalog Navigation */}
            <div className="lg:col-span-7 space-y-4">
              
              {/* Horizontal & Mobile UX-Friendly Controls Card */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-2 sm:p-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-2">
                {/* Top Row: Search Input + Quick Action Buttons (Horizontal on Mobile) */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                    <input
                      type="text"
                      placeholder={`Search ${activeTab.replace('_', ' ')} catalog...`}
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="block w-full pl-9 pr-3 py-1.5 sm:py-2 bg-stone-50/60 border border-[#E2E5E2] rounded-lg sm:rounded-xl text-xs text-[#17201D] placeholder:text-stone-400 focus:outline-none focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] transition-all"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setCustomItemModal(true)}
                    className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold text-stone-700 bg-stone-50/60 border border-[#E2E5E2] hover:bg-stone-100 transition-all shrink-0 cursor-pointer"
                    title="Add Custom Item to Cart"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#087F5B]" />
                    <span className="hidden sm:inline">Custom</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => router.push('/inventory')}
                    className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-xs font-semibold text-stone-700 bg-stone-50/60 border border-[#E2E5E2] hover:bg-stone-100 transition-all shrink-0 cursor-pointer"
                    title="Open Inventory Catalog"
                  >
                    <Package className="w-3.5 h-3.5 text-[#087F5B]" />
                    <span className="hidden sm:inline">Stock</span>
                  </button>
                </div>

                {/* Bottom Row: Smooth Horizontal Scrollable Category Filter Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 whitespace-nowrap">
                  {[
                    { id: 'repairs', label: 'Workshop Repairs', count: repairServices.length, icon: Wrench },
                    { id: 'spare_parts', label: 'Spare Parts', count: sparePartItems.length, icon: Package },
                    { id: 'drinks', label: 'Drinks & Snacks', count: drinkInventoryItems.length, icon: CupSoda },
                    { id: 'gaming', label: 'PlayStation Zone', count: null, icon: Gamepad2 },
                  ].map(tab => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id as any)}
                        className={`inline-flex items-center shrink-0 px-2.5 sm:px-3.5 py-1 rounded-full text-[11px] sm:text-xs font-semibold transition-all border cursor-pointer gap-1.5 ${
                          isActive
                            ? 'bg-[#087F5B] text-white border-[#087F5B] shadow-xs'
                            : 'bg-white text-[#68736F] border-stone-200 hover:border-stone-300 hover:bg-stone-50'
                        }`}
                      >
                        <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-[#68736F]'}`} />
                        <span>{tab.label}</span>
                        {tab.count !== null && (
                          <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono leading-none ${
                            isActive ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-500'
                          }`}>
                            {tab.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* TAB 1: WORKSHOP & REPAIRS (DYNAMIC FIRESTORE CATALOG) */}
              {activeTab === 'repairs' && (
                <div className="space-y-3">
                  {/* Workshop Subheader Controls */}
                  <div className="flex items-center justify-between bg-stone-50/60 p-2.5 rounded-xl border border-[#E2E5E2]">
                    <div className="text-xs">
                      <span className="font-semibold text-[#17201D]">Workshop Repair Menu</span>
                      <span className="text-[#68736F] ml-1.5 font-mono">({repairServices.length} services configured)</span>
                    </div>
                    {hasPerm('MANAGE_PRICING') && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={openAddServiceModal}
                          className="inline-flex items-center gap-1 px-3 py-1 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-lg text-xs font-semibold cursor-pointer shadow-xs transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Service</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {repairServices.length === 0 ? (
                    <div className="p-8 text-center bg-white border border-[#E2E5E2] rounded-xl space-y-3">
                      <Wrench className="w-8 h-8 text-stone-300 mx-auto" />
                      <div>
                        <p className="text-xs font-semibold text-[#17201D]">No workshop repair services configured yet</p>
                        <p className="text-[11px] text-[#68736F] mt-1">Add custom repair services to set labor charges and service rates for your technicians.</p>
                      </div>
                      {hasPerm('MANAGE_PRICING') && (
                        <div className="flex items-center justify-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={openAddServiceModal}
                            className="px-3 py-1.5 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-semibold cursor-pointer"
                          >
                            + Add Repair Service
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {repairServices
                        .filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()) || (s.description && s.description.toLowerCase().includes(searchTerm.toLowerCase())))
                        .map((svc) => (
                          <div
                            key={svc.id}
                            onClick={() => addToCart(svc.name, svc.price, 'repair')}
                            className="p-3.5 bg-white border border-[#E2E5E2] hover:border-[#087F5B] rounded-xl text-left transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)] group cursor-pointer flex flex-col justify-between h-28"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <span className="text-xs font-semibold text-[#17201D] group-hover:text-[#087F5B] line-clamp-1 block">
                                  {svc.name}
                                </span>
                                {svc.description && (
                                  <span className="text-[10px] text-[#68736F] line-clamp-1 block mt-0.5">
                                    {svc.description}
                                  </span>
                                )}
                              </div>
                              {hasPerm('MANAGE_PRICING') && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => openEditServiceModal(svc, e)}
                                    className="p-1 rounded text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors"
                                    title="Edit Service"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => handleDeleteRepairService(svc.id, svc.name, e)}
                                    className="p-1 rounded text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                    title="Delete Service"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>

                            <div className="flex items-center justify-between mt-2 pt-2 border-t border-stone-100">
                              <span className="text-xs font-bold font-mono text-[#087F5B]">
                                {formatCurrency(svc.price)}
                              </span>
                              <span className="text-[11px] font-semibold text-[#68736F] group-hover:text-[#087F5B] flex items-center gap-0.5">
                                Add <Plus className="w-3 h-3 inline" />
                              </span>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: SPARE PARTS INVENTORY */}
              {activeTab === 'spare_parts' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {sparePartItems.length === 0 ? (
                    <div className="col-span-2 p-8 text-center bg-white border border-[#E2E5E2] rounded-xl">
                      <Package className="w-8 h-8 text-stone-300 mx-auto mb-2" />
                      <p className="text-xs font-semibold text-[#17201D]">No spare parts registered yet</p>
                      <p className="text-[11px] text-stone-400 mt-1">Navigate to Management &gt; Inventory to register spare parts.</p>
                    </div>
                  ) : (
                    sparePartItems
                      .filter(item => item.name.toLowerCase().includes(searchTerm.toLowerCase()))
                      .map((item) => {
                        const price = item.sellingPrice || item.unitCost || 0;
                        const isLowStock = item.remainingStock <= (item.reorderLevel || 5);
                        const isOut = item.remainingStock <= 0;

                        return (
                          <button
                            key={item.id}
                            onClick={() => !isOut && addToCart(item.name, price, 'spare_part', item.id, item.unitCost)}
                            disabled={isOut}
                            className={`p-3.5 bg-white border rounded-xl text-left transition-all flex flex-col justify-between h-24 shadow-[0_1px_2px_rgba(0,0,0,0.02)] ${
                              isOut 
                                ? 'opacity-40 border-stone-200 cursor-not-allowed'
                                : 'hover:border-[#087F5B] border-[#E2E5E2] group cursor-pointer'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-semibold text-[#17201D] group-hover:text-[#087F5B] line-clamp-2">
                                {item.name}
                              </span>
                              <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-semibold shrink-0 ${
                                isOut 
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : isLowStock
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                  : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              }`}>
                                {item.remainingStock} in stock
                              </span>
                            </div>
                            <div className="flex items-center justify-between mt-2 pt-2 border-t border-stone-100">
                              <span className="text-xs font-bold font-mono text-[#087F5B]">
                                {formatCurrency(price)}
                              </span>
                              <span className="text-[11px] font-semibold text-[#68736F] group-hover:text-[#087F5B] flex items-center gap-0.5">
                                Add <Plus className="w-3 h-3 inline" />
                              </span>
                            </div>
                          </button>
                        );
                      })
                  )}
                </div>
              )}

              {/* TAB 3: DRINKS & REFRESHMENTS (PURE INVENTORY SYNC) */}
              {activeTab === 'drinks' && (
                <div className="space-y-3">
                  {/* Drinks Subheader Controls */}
                  <div className="flex items-center justify-between bg-stone-50/60 p-2.5 rounded-xl border border-[#E2E5E2]">
                    <div className="text-xs">
                      <span className="font-semibold text-[#17201D]">Drinks & Snacks Catalog</span>
                      <span className="text-[#68736F] ml-1.5 font-mono">({drinkInventoryItems.length} items in inventory)</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAddDrinkModalOpen(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 text-emerald-900 rounded-lg text-xs font-semibold cursor-pointer shadow-xs transition-colors"
                        title="Add drink directly to a rider's booking"
                      >
                        <CupSoda className="w-3.5 h-3.5 text-[#087F5B]" />
                        <span>Add to Booking</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomCategory('drink');
                          setCustomItemModal(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 rounded-lg text-xs font-semibold cursor-pointer shadow-xs transition-colors"
                        title="Sell custom drink or snack"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#087F5B]" />
                        <span>Quick Item</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => router.push('/inventory')}
                        className="inline-flex items-center gap-1 px-3 py-1 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-lg text-xs font-semibold cursor-pointer shadow-xs transition-colors"
                      >
                        <Package className="w-3.5 h-3.5" />
                        <span>Manage Stock</span>
                      </button>
                    </div>
                  </div>

                  {drinkInventoryItems.length === 0 ? (
                    <div className="p-8 text-center bg-white border border-[#E2E5E2] rounded-xl space-y-3">
                      <CupSoda className="w-8 h-8 text-stone-300 mx-auto" />
                      <div>
                        <p className="text-xs font-semibold text-[#17201D]">No drinks or snacks registered yet</p>
                        <p className="text-[11px] text-[#68736F] mt-1">Register drinks, beverages, and snacks under Inventory to track real stock and sell them at the POS counter.</p>
                      </div>
                      <div className="flex items-center justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setCustomCategory('drink');
                            setCustomItemModal(true);
                          }}
                          className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          + Add Quick Item
                        </button>
                        <button
                          type="button"
                          onClick={() => router.push('/inventory')}
                          className="px-3 py-1.5 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          Go to Inventory
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {drinkInventoryItems
                        .filter(item => item.name.toLowerCase().includes(searchTerm.toLowerCase()))
                        .map((item) => {
                          const price = item.sellingPrice || item.unitCost || 0;
                          const isLowStock = item.remainingStock <= (item.reorderLevel || 5);
                          const isOut = item.remainingStock <= 0;

                          return (
                            <button
                              key={item.id}
                              onClick={() => !isOut && addToCart(item.name, price, 'drink', item.id, item.unitCost)}
                              disabled={isOut}
                              className={`p-3.5 bg-white border rounded-xl text-left transition-all flex flex-col justify-between h-24 shadow-[0_1px_2px_rgba(0,0,0,0.02)] ${
                                isOut 
                                  ? 'opacity-40 border-stone-200 cursor-not-allowed' 
                                  : 'hover:border-[#087F5B] border-[#E2E5E2] group cursor-pointer'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-semibold text-[#17201D] group-hover:text-[#087F5B] line-clamp-2">
                                  {item.name}
                                </span>
                                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-semibold shrink-0 ${
                                  isOut 
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200' 
                                    : isLowStock 
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200' 
                                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                }`}>
                                  {item.remainingStock} in stock
                                </span>
                              </div>
                              <div className="flex items-center justify-between mt-2 pt-2 border-t border-stone-100">
                                <span className="text-xs font-bold font-mono text-[#087F5B]">
                                  {formatCurrency(price)}
                                </span>
                                <span className="text-[11px] font-semibold text-[#68736F] group-hover:text-[#087F5B] flex items-center gap-0.5">
                                  Add <Plus className="w-3 h-3 inline" />
                                </span>
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: PLAYSTATION ZONE */}
              {activeTab === 'gaming' && (
                <div className="bg-white p-5 rounded-xl border border-[#E2E5E2] shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                  <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
                        <Gamepad2 className="w-4 h-4 text-[#087F5B]" />
                        <span>PlayStation Lounge Station</span>
                      </h3>
                      <p className="text-[11px] text-[#68736F] mt-0.5">Log timed console sessions or record daily batch gaming income</p>
                    </div>

                    <div className="flex p-0.5 bg-stone-100 rounded-lg text-xs font-semibold border border-[#E2E5E2]">
                      <button
                        type="button"
                        onClick={() => setPsType('timed')}
                        className={`px-3 py-1 rounded-md transition-all ${
                          psType === 'timed' ? 'bg-white text-[#17201D] shadow-xs' : 'text-stone-500'
                        }`}
                      >
                        Timed Match
                      </button>
                      <button
                        type="button"
                        onClick={() => setPsType('daily_batch')}
                        className={`px-3 py-1 rounded-md transition-all ${
                          psType === 'daily_batch' ? 'bg-white text-[#17201D] shadow-xs' : 'text-stone-500'
                        }`}
                      >
                        Batch Revenue
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleAddPlayStationSession} className="space-y-4 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#68736F] mb-1">Station / Console</label>
                        <select
                          value={psStation}
                          onChange={(e) => setPsStation(e.target.value)}
                          className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:outline-none"
                        >
                          <option value="PS5 Station 1">PS5 Station 1 (Main Lounge)</option>
                          <option value="PS5 Station 2">PS5 Station 2 (FIFA Arena)</option>
                          <option value="PS4 Station 1">PS4 Station 1</option>
                        </select>
                      </div>

                      {psType === 'timed' ? (
                        <div>
                          <label className="block text-xs font-semibold text-[#68736F] mb-1">Session Duration</label>
                          <select
                            value={psDuration}
                            onChange={(e) => setPsDuration(e.target.value)}
                            className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:outline-none font-mono"
                          >
                            <option value="30">30 Minutes (Half Match)</option>
                            <option value="60">60 Minutes (1 Hour)</option>
                            <option value="90">90 Minutes (1.5 Hours)</option>
                            <option value="120">120 Minutes (2 Hours)</option>
                          </select>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-xs font-semibold text-[#68736F] mb-1">Batch Revenue Amount (KES)</label>
                          <input
                            type="number"
                            placeholder="e.g. 1500"
                            value={psRate}
                            onChange={(e) => setPsRate(e.target.value)}
                            className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:outline-none font-mono"
                            required
                          />
                        </div>
                      )}
                    </div>

                    {psType === 'timed' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-[#68736F] mb-1">Hourly Rate (KES/hr)</label>
                          <input
                            type="number"
                            value={psRate}
                            onChange={(e) => setPsRate(e.target.value)}
                            className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:outline-none font-mono"
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#68736F] mb-1">Player Tag / Names (Optional)</label>
                          <input
                            type="text"
                            placeholder="e.g. Eric vs Reagan"
                            value={psPlayerNames}
                            onChange={(e) => setPsPlayerNames(e.target.value)}
                            className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:outline-none"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end pt-2">
                      <button
                        type="submit"
                        className="px-4 py-2 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Gaming Charge to Cart</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* RECENT POS TRANSACTIONS LIST */}
              <div className="bg-white p-4 rounded-xl border border-[#E2E5E2] shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-3">
                <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-1.5">
                    <Receipt className="w-4 h-4 text-[#087F5B]" />
                    <span>Recent Sales ({recentSales.length})</span>
                  </h3>
                  <span className="text-[11px] text-stone-400 font-mono">Live Feed</span>
                </div>

                {recentSales.length === 0 ? (
                  <p className="text-xs text-stone-400 text-center py-4">No sales recorded yet today.</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1 sidebar-scrollbar divide-y divide-stone-100">
                    {recentSales.slice(0, 8).map((sale) => (
                      <div
                        key={sale.id}
                        className="pt-2 first:pt-0 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-semibold text-[#17201D]">
                              {sale.saleCode}
                            </span>
                            {(sale.mpesaReceiptNumber || sale.transactionCode || sale.paymentReference) && (
                              <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-[#087F5B] border border-emerald-200">
                                Ref: {sale.mpesaReceiptNumber || sale.transactionCode || sale.paymentReference}
                              </span>
                            )}
                            <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-stone-100 text-[#68736F] uppercase">
                              {sale.saleType.replace('_', ' ')}
                            </span>
                            <span className="text-[11px] text-stone-400">
                              {sale.createdAt?.toDate ? format(sale.createdAt.toDate(), 'HH:mm') : ''}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#68736F] truncate mt-0.5">
                            {sale.customerName} &bull; {sale.items.map(i => `${i.name} (x${i.quantity})`).join(', ')}
                          </p>
                        </div>

                        <div className="text-right shrink-0 flex items-center gap-2">
                          <div>
                            <span className="font-semibold font-mono text-[#087F5B]">
                              {formatCurrency(sale.totalAmount)}
                            </span>
                            <p className="text-[10px] uppercase text-stone-400 font-mono">{sale.paymentMethod}</p>
                          </div>
                          <button
                            onClick={() => {
                              setCompletedSale(sale);
                              setReceiptModalOpen(true);
                            }}
                            className="p-1.5 bg-stone-100 hover:bg-stone-200 rounded-lg text-stone-600 transition-colors cursor-pointer"
                            title="Print / View Receipt"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT 5 COLS: Cart & Checkout Register (Desktop Side-Rail) */}
            <div className="hidden lg:block lg:col-span-5">
              {renderCartPanel(false)}
            </div>
          </div>

          {/* FLOATING MOBILE CHECKOUT BAR */}
          {cart.length > 0 && (
            <div className="lg:hidden fixed bottom-4 left-4 right-4 z-40 animate-in slide-in-from-bottom-4 duration-200">
              <button
                onClick={() => setMobileCartOpen(true)}
                className="w-full bg-[#17201D] hover:bg-[#25332F] text-white p-3 rounded-xl shadow-xl flex items-center justify-between border border-stone-700 active:scale-98 transition-all cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg bg-[#087F5B] text-white flex items-center justify-center font-bold text-xs font-mono">
                    {cart.reduce((s, i) => s + i.quantity, 0)}
                  </span>
                  <div className="text-left">
                    <p className="text-[10px] text-stone-400 font-semibold uppercase tracking-wider">Cart Total</p>
                    <p className="text-xs font-bold font-mono text-white">{formatCurrency(grandTotal)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-xs font-semibold bg-[#087F5B] px-3 py-1.5 rounded-lg text-white">
                  <span>Review Order</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>
            </div>
          )}

          {/* MOBILE SLIDE-UP BOTTOM SHEET DRAWER */}
          {mobileCartOpen && (
            <div className="lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end justify-center">
              <div className="bg-white rounded-t-2xl w-full max-h-[90vh] overflow-hidden flex flex-col shadow-2xl border-t border-[#E2E5E2] animate-in slide-in-from-bottom duration-200">
                <div className="w-12 h-1.5 bg-stone-300 rounded-full mx-auto my-2 shrink-0" />
                {renderCartPanel(true)}
              </div>
            </div>
          )}

          {/* FLOATING ACTION TOAST NOTIFICATION */}
          {toastMessage && (
            <div className="fixed top-5 right-5 z-50 bg-[#17201D] text-white text-xs font-medium px-4 py-2 rounded-xl shadow-xl flex items-center gap-2 border border-stone-700 animate-in fade-in slide-in-from-top-3 duration-150">
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>{toastMessage}</span>
            </div>
          )}

          {/* MODAL 1: CUSTOM ITEM ENTRY */}
          {customItemModal && (
            <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#E2E5E2] space-y-4">
                <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
                  <h3 className="text-sm font-semibold text-[#17201D]">Add Custom Line Item</h3>
                  <button onClick={() => setCustomItemModal(false)} className="text-stone-400 hover:text-stone-600 cursor-pointer">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleAddCustomItem} className="space-y-4 text-xs">
                  <div>
                    <label className="block text-xs font-semibold text-[#68736F] mb-1">Item / Service Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Custom cable fitting, Used rim"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none"
                      required
                      autoFocus
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#68736F] mb-1">Price (KES)</label>
                      <input
                        type="number"
                        placeholder="e.g. 150"
                        value={customPrice}
                        onChange={(e) => setCustomPrice(e.target.value)}
                        className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none font-mono"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#68736F] mb-1">Category</label>
                      <select
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value as any)}
                        className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:outline-none"
                      >
                        <option value="repair">Workshop Repair</option>
                        <option value="spare_part">Spare Part</option>
                        <option value="drink">Beverage / Food</option>
                        <option value="gaming">Gaming</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E5E2]">
                    <button
                      type="button"
                      onClick={() => setCustomItemModal(false)}
                      className="px-4 py-2 bg-stone-100 text-[#68736F] hover:bg-stone-200 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-semibold shadow-xs cursor-pointer"
                    >
                      Add to Order
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* MODAL 2: PRINTABLE RECEIPT */}
          {receiptModalOpen && completedSale && (
            <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-[#E2E5E2] space-y-4 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-50 text-[#087F5B] border border-emerald-200 mx-auto flex items-center justify-center">
                  <Check className="w-6 h-6" />
                </div>

                <div>
                  <h3 className="text-base font-bold text-[#17201D]">Sale Completed</h3>
                  <p className="text-xs text-[#68736F] font-mono mt-0.5">{completedSale.saleCode}</p>
                </div>

                {/* Printable receipt card */}
                <div id="pos-receipt-print" className="p-4 bg-stone-50/60 rounded-xl border border-[#E2E5E2] text-left text-xs font-mono space-y-2">
                  <div className="text-center border-b border-stone-200 pb-2">
                    <div className="flex justify-center mb-1.5">
                      <PlatformLogo
                        forcePlatform={true}
                        size="sm"
                        className="w-8 h-8 rounded-lg bg-white border border-stone-200 p-1 flex items-center justify-center shadow-xs"
                      />
                    </div>
                    <p className="font-bold text-sm text-[#17201D] uppercase">{currentBusiness?.name || 'Swift Pedals'}</p>
                    <p className="text-[10px] text-stone-500">Campus Mobility & Hub</p>
                    <p className="text-[10px] text-stone-400">{getKenyaDateString()} &bull; {getKenyaTimeString()}</p>
                  </div>

                  <div className="space-y-1 py-1">
                    <p className="text-[11px] text-[#68736F]">Customer: <span className="font-semibold text-[#17201D]">{completedSale.customerName}</span></p>
                    {completedSale.customerPhone && <p className="text-[11px] text-[#68736F]">Phone: {completedSale.customerPhone}</p>}
                    <p className="text-[11px] text-[#68736F]">Staff: {completedSale.servedBy}</p>
                  </div>

                  <div className="border-t border-dashed border-stone-300 pt-2 space-y-1">
                    {completedSale.items.map((it, i) => (
                      <div key={i} className="flex justify-between">
                        <span className="truncate pr-2">{it.quantity}x {it.name}</span>
                        <span className="shrink-0">{formatCurrency(it.total)}</span>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-dashed border-stone-300 pt-2 space-y-1">
                    <div className="flex justify-between font-bold text-[#17201D]">
                      <span>TOTAL PAID:</span>
                      <span className="text-[#087F5B]">{formatCurrency(completedSale.totalAmount)}</span>
                    </div>
                    <div className="flex justify-between text-[10px] text-stone-500">
                      <span>METHOD:</span>
                      <span className="uppercase">{completedSale.paymentMethod}</span>
                    </div>
                    {(completedSale.mpesaReceiptNumber || completedSale.transactionCode || completedSale.paymentReference) && (
                      <div className="flex justify-between text-[10px] text-stone-600 font-semibold">
                        <span>REF CODE:</span>
                        <span className="font-mono text-[#087F5B]">
                          {completedSale.mpesaReceiptNumber || completedSale.transactionCode || completedSale.paymentReference}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-stone-200 pt-2 text-center text-[10px] text-stone-400 space-y-1">
                    <p>Thank you for your business</p>
                    <div className="flex items-center justify-center gap-1 text-[9px] text-stone-500 font-sans">
                      <PlatformLogo forcePlatform={true} size="xs" className="w-3.5 h-3.5 rounded-xs" />
                      <span>Receipt verified by CycleFlow</span>
                    </div>
                  </div>
                </div>

                {/* WhatsApp One-Touch Digital Receipt Button */}
                <a
                  href={getWhatsAppShareUrl(completedSale)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Share Receipt via WhatsApp</span>
                </a>

                <div className="flex gap-2">
                  <button
                    onClick={() => window.print()}
                    className="flex-1 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer border border-[#E2E5E2]"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>

                  <button
                    onClick={() => setReceiptModalOpen(false)}
                    className="flex-1 py-2 bg-[#17201D] hover:bg-[#25332F] text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Next Sale
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* MODAL: ADD / EDIT WORKSHOP REPAIR SERVICE */}
          {repairServiceModalOpen && (
            <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#E2E5E2] space-y-4">
                <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
                  <h3 className="text-sm font-semibold text-[#17201D]">
                    {editingService ? 'Edit Workshop Service' : 'Add Workshop Repair Service'}
                  </h3>
                  <button 
                    onClick={() => setRepairServiceModalOpen(false)} 
                    className="text-stone-400 hover:text-stone-600 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleSaveRepairService} className="space-y-4 text-xs">
                  <div>
                    <label className="block text-xs font-semibold text-[#68736F] mb-1">
                      Service / Repair Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Brake Pad Replacement & Tuning, Rim Truing"
                      value={serviceName}
                      onChange={(e) => setServiceName(e.target.value)}
                      className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none"
                      required
                      autoFocus
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#68736F] mb-1">
                      Service / Labor Price (KES)
                    </label>
                    <input
                      type="number"
                      placeholder="e.g. 150"
                      value={servicePrice}
                      onChange={(e) => setServicePrice(e.target.value)}
                      className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none font-mono"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#68736F] mb-1">
                      Description / Tech Notes (Optional)
                    </label>
                    <textarea
                      rows={2}
                      placeholder="e.g. Includes brake cable check, rotor inspection and pad alignment"
                      value={serviceDescription}
                      onChange={(e) => setServiceDescription(e.target.value)}
                      className="w-full px-3 py-2 bg-stone-50/40 border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E5E2]">
                    <button
                      type="button"
                      onClick={() => setRepairServiceModalOpen(false)}
                      className="px-4 py-2 bg-stone-100 text-[#68736F] hover:bg-stone-200 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={serviceSubmitting}
                      className="px-4 py-2 bg-[#087F5B] hover:bg-[#075E4A] text-white rounded-xl text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-50"
                    >
                      {serviceSubmitting ? 'Saving...' : editingService ? 'Update Service' : 'Save Service'}
                    </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* MODAL 4: ADD DRINKS DIRECTLY TO BOOKING */}
            <AddDrinkToBookingModal
              isOpen={addDrinkModalOpen}
              onClose={() => setAddDrinkModalOpen(false)}
              businessId={businessId || 'swift-pedals'}
            />

          </div>
      </SidebarLayout>
    </AdminGuard>
  );
}
