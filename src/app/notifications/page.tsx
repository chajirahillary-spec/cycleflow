'use client';

import { useState, useEffect, useMemo } from 'react';
import { collection, onSnapshot, query, where, orderBy, limit } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase/client';
import { SystemNotification, NotificationType, NotificationPriority } from '@/lib/types';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { 
  Bell, 
  Check, 
  Trash2, 
  AlertTriangle, 
  Clock, 
  DollarSign, 
  Wrench, 
  Bike, 
  Info,
  CheckCircle,
  Eye
} from 'lucide-react';
import { format } from 'date-fns';
import { formatKenyaDateTime } from '@/lib/kenyaTime';

const PRIORITY_COLORS: Record<NotificationPriority, { bg: string; text: string; border: string; icon: any }> = {
  INFO: { bg: 'bg-blue-50', text: 'text-blue-800', border: 'border-blue-100', icon: Info },
  WARNING: { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-100', icon: AlertTriangle },
  CRITICAL: { bg: 'bg-red-50', text: 'text-red-800', border: 'border-red-100', icon: AlertTriangle },
  SUCCESS: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-100', icon: CheckCircle },
};

import { useTenant } from '@/context/TenantContext';

export default function NotificationsPage() {
  const { currentBusiness, hasPerm } = useTenant();
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [triggeringCron, setTriggeringCron] = useState(false);

  const businessId = currentBusiness?.id;

  // Sync Notifications (scoped to active businessId)
  useEffect(() => {
    if (!businessId) return;
    const q = query(
      collection(db, 'notifications'),
      where('businessId', '==', businessId),
      orderBy('timestamp', 'desc'),
      limit(50)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: SystemNotification[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() } as SystemNotification);
      });
      setNotifications(list);
      setLoading(false);
    }, (err) => {
      console.error('Error fetching notifications:', err);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [businessId]);

  const triggerAlarmCheck = async () => {
    setTriggeringCron(true);
    try {
      await fetch('/api/cron');
    } catch (err) {
      console.error('Failed to trigger background alerts check:', err);
    } finally {
      setTriggeringCron(false);
    }
  };

  const markAsRead = async (id: string) => {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      await fetch('/api/notifications', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(businessId ? { 'x-business-id': businessId } : {}),
        },
        body: JSON.stringify({ id }),
      });
    } catch (err) {
      console.error('Failed to mark notification as read:', err);
    }
  };

  const deleteNotification = async (id: string) => {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      await fetch(`/api/notifications?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(businessId ? { 'x-business-id': businessId } : {}),
        },
      });
    } catch (err) {
      console.error('Failed to delete notification:', err);
    }
  };

  const markAllAsRead = async () => {
    const unread = notifications.filter(n => !n.read);
    if (unread.length === 0) return;
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      await fetch('/api/notifications', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(businessId ? { 'x-business-id': businessId } : {}),
        },
        body: JSON.stringify({ markAllRead: true }),
      });
    } catch (err) {
      console.error('Failed to mark all as read:', err);
    }
  };

  const filteredNotifications = useMemo(
    () => notifications.filter((n) => filter === 'ALL' || !n.read),
    [notifications, filter]
  );

  return (
    <AdminGuard>
      <SidebarLayout>
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-stone-900 font-heading">Operations Log & Notifications</h1>
              <p className="text-sm text-stone-500 font-mono">Real-time system warnings, upcoming bookings, and service logs.</p>
            </div>
            {hasPerm('MANAGE_NOTIFICATIONS') && (
              <div className="flex gap-2">
                <button
                  onClick={triggerAlarmCheck}
                  disabled={triggeringCron}
                  className="px-3 py-1.5 border border-stone-200 bg-white text-stone-600 hover:bg-stone-50 text-xs font-semibold rounded-md disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {triggeringCron ? 'Scanning...' : 'Scan For Alerts'}
                </button>
                {notifications.some(n => !n.read) && (
                  <button
                    onClick={markAllAsRead}
                    className="px-3 py-1.5 border border-transparent bg-primary-brand hover:bg-primary-brand-dark text-white text-xs font-semibold rounded-md transition-colors flex items-center gap-1 cursor-pointer shadow-xs"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Mark All Read
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Filters Card */}
          <div className="bg-white border border-stone-200 rounded-lg shadow-xs p-4 flex gap-2">
            <button
              onClick={() => setFilter('ALL')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-all cursor-pointer ${
                filter === 'ALL'
                  ? 'bg-emerald-950 text-white border-emerald-950'
                  : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
              }`}
            >
              All Notifications ({notifications.length})
            </button>
            <button
              onClick={() => setFilter('UNREAD')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-all cursor-pointer ${
                filter === 'UNREAD'
                  ? 'bg-emerald-950 text-white border-emerald-950'
                  : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
              }`}
            >
              Unread Only ({notifications.filter(n => !n.read).length})
            </button>
          </div>

          {/* Notifications List */}
          {loading ? (
            <div className="py-16 text-center">
              <div className="w-8 h-8 border-3 border-primary-brand border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-sm text-stone-500 font-mono">Synchronizing Alerts Ledger...</p>
            </div>
          ) : filteredNotifications.length === 0 ? (
            <div className="bg-white border border-stone-200 rounded-lg p-12 text-center shadow-xs">
              <Bell className="w-10 h-10 text-stone-300 mx-auto mb-3" />
              <p className="text-sm font-semibold text-stone-800">Clear logs</p>
              <p className="text-xs text-stone-400 mt-1">No alerts matching the selected filters are logged.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredNotifications.map((n) => {
                const config = PRIORITY_COLORS[n.priority] || PRIORITY_COLORS.INFO;
                const PriorityIcon = config.icon;
                
                return (
                  <div 
                    key={n.id}
                    className={`p-4 border rounded-lg flex items-start gap-4 transition-all ${
                      !n.read 
                        ? 'bg-white border-stone-300/80 shadow-xs' 
                        : 'bg-stone-50/40 border-stone-200 opacity-70'
                    }`}
                  >
                    {/* Priority Colored icon container */}
                    <div className={`p-2 rounded border shrink-0 ${config.bg} ${config.text} ${config.border}`}>
                      <PriorityIcon className="w-4 h-4" />
                    </div>

                    <div className="flex-1 space-y-1">
                      <div className="flex items-center space-x-2">
                        <span className="text-[10px] font-bold text-stone-400 uppercase tracking-widest font-mono">
                          {n.type.replace('_', ' ')}
                        </span>
                        <span className="text-stone-300 font-mono text-[10px]">•</span>
                        <span className="text-[10px] text-stone-400 font-mono">
                          {n.timestamp ? formatKenyaDateTime(n.timestamp.toDate(), true) : 'Pending'}
                        </span>
                      </div>
                      <p className="text-xs text-stone-700 leading-relaxed font-medium">
                        {n.message}
                      </p>
                      {/* Deep-link shortcuts */}
                      <div className="flex gap-3 mt-1">
                        {n.relatedBookingId && (
                          <a
                            href={`/bookings`}
                            className="text-[10px] font-semibold text-emerald-700 hover:text-emerald-900 flex items-center gap-0.5 transition-colors"
                          >
                            View Bookings →
                          </a>
                        )}
                        {n.relatedBikeId && (
                          <a
                            href={`/fleet/${n.relatedBikeId}`}
                            className="text-[10px] font-semibold text-blue-700 hover:text-blue-900 flex items-center gap-0.5 transition-colors"
                          >
                            View Bike →
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    {hasPerm('MANAGE_NOTIFICATIONS') && (
                      <div className="flex items-center space-x-2 shrink-0 self-center">
                        {!n.read && (
                          <button
                            onClick={() => markAsRead(n.id)}
                            className="p-1 rounded hover:bg-emerald-50 hover:text-emerald-800 text-stone-400 transition-colors cursor-pointer"
                            title="Mark as Read"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => deleteNotification(n.id)}
                          className="p-1 rounded hover:bg-red-50 hover:text-red-800 text-stone-400 transition-colors cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </SidebarLayout>
    </AdminGuard>
  );
}
