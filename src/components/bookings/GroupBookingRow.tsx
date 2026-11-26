'use client';

import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { 
  ChevronDown, 
  ChevronUp, 
  Users, 
  Bike as BikeIcon, 
  Clock, 
  PhoneCall, 
  CheckCircle2, 
  CheckSquare,
  Square,
  AlertTriangle, 
  Lock, 
  Unlock, 
  RotateCcw, 
  Receipt, 
  ShieldAlert,
  Sparkles,
  Trash2
} from 'lucide-react';
import { db } from '@/lib/firebase/client';
import { Booking, GroupCheckout } from '@/lib/types';
import { useTenant } from '@/context/TenantContext';
import { formatKenyaDateTime, formatKenyaTime } from '@/lib/kenyaTime';
import { calculateFare } from '@/lib/pricing';

export interface GroupBookingItem {
  groupId: string;
  groupCode: string;
  bookings: Booking[];
  leaderName: string;
  leaderPhone: string;
  leaderEmail?: string | null;
  leaderRegNumber?: string | null;
  startedAt: any;
  bikeCount: number;
  activeCount: number;
  returnedCount: number;
  totalFare: number;
  status: 'ACTIVE' | 'COMPLETED' | 'PAYMENT_PENDING' | 'CLOSED';
  collateralReleased?: boolean;
}

interface GroupBookingRowProps {
  item: GroupBookingItem;
  isSelected?: boolean;
  onToggleSelect?: (groupId: string) => void;
  onDeleteGroup?: (item: GroupBookingItem) => void;
  onOpenGroupReturn: (groupId: string) => void;
  onReturnSingleBike: (booking: Booking) => void;
  onOpenReceipt: (booking: Booking) => void;
  formatCurrency?: (amount: number) => string;
}

function tsToDate(ts: any): Date {
  if (!ts) return new Date();
  if (typeof ts.toDate === 'function') return ts.toDate();
  if (typeof ts.toMillis === 'function') return new Date(ts.toMillis());
  return new Date(ts);
}

function LiveDurationBadge({ startTimestamp }: { startTimestamp?: any }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!startTimestamp) return <span>00:00:00</span>;
  const startMs = tsToDate(startTimestamp).getTime();
  const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = String(Math.floor(diffSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0');
  const secs = String(diffSec % 60).padStart(2, '0');
  return <span className="font-mono text-xs font-bold text-indigo-700">{`${hrs}:${mins}:${secs}`}</span>;
}

function LiveRunningFare({ startTimestamp, isDaily }: { startTimestamp?: any; isDaily?: boolean }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  const start = tsToDate(startTimestamp);
  const res = calculateFare(start, new Date(nowMs), Boolean(isDaily));
  return <div className="font-mono font-bold text-emerald-800 text-xs">~KES {res.totalFare.toFixed(0)}</div>;
}

export default function GroupBookingRow({
  item,
  isSelected = false,
  onToggleSelect,
  onDeleteGroup,
  onOpenGroupReturn,
  onReturnSingleBike,
  onOpenReceipt,
  formatCurrency = (n) => `KES ${n.toLocaleString()}`,
}: GroupBookingRowProps) {
  const { hasPerm } = useTenant();
  const canReturnGroup = hasPerm('GROUP_CHECKOUT_RETURN');
  const canReleaseCollateral = hasPerm('RELEASE_COLLATERAL');
  const canDeleteGroup = hasPerm('MANAGE_BOOKINGS');
  const [expanded, setExpanded] = useState(false);
  const [groupDetails, setGroupDetails] = useState<GroupCheckout | null>(null);

  // Active real-time listener for parent group checkout document for collateral & state updates
  useEffect(() => {
    if (!item.groupId) return;
    const unsub = onSnapshot(
      doc(db, 'groupCheckouts', item.groupId),
      (snap) => {
        if (snap.exists()) {
          setGroupDetails({ id: snap.id, ...snap.data() } as GroupCheckout);
        }
      },
      (err) => {
        console.error('Failed to listen to group details:', err);
      }
    );
    return () => unsub();
  }, [item.groupId]);

  const startDateObj = useMemo(() => tsToDate(item.startedAt), [item.startedAt]);

  const allBikesReturned = item.activeCount === 0;
  const isClosed =
    groupDetails?.status === 'CLOSED' ||
    Boolean(item.collateralReleased) ||
    item.bookings.some((b: any) => b.groupStatus === 'CLOSED' || b.collateralReleased === true);
  const awaitingCollateralRelease = allBikesReturned && !isClosed;

  const itemDescriptions = useMemo(() => {
    const list = groupDetails?.collateral?.items || [];
    return list.map((it: any) => (typeof it === 'string' ? it : it?.description || '')).filter(Boolean);
  }, [groupDetails]);

  return (
    <>
      {/* Primary Group Leader Row */}
      <tr className={`hover:bg-indigo-50/30 transition-colors border-l-4 border-l-indigo-600 ${isSelected ? 'bg-emerald-50/40' : ''}`}>
        {/* Selection Checkbox */}
        <td className="px-3 py-3 text-center" onClick={(e) => e.stopPropagation()}>
          {allBikesReturned ? (
            <button
              type="button"
              onClick={() => onToggleSelect?.(item.groupId)}
              className="text-stone-400 hover:text-stone-700 cursor-pointer p-0.5 inline-flex items-center justify-center transition-colors"
              title="Select completed group ride to delete"
            >
              {isSelected ? (
                <CheckSquare className="w-4 h-4 text-emerald-600" />
              ) : (
                <Square className="w-4 h-4 text-stone-400 hover:text-stone-600" />
              )}
            </button>
          ) : (
            <div className="flex items-center justify-center" title="Group ride active - bikes currently dispatched">
              <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 shadow-xs" />
            </div>
          )}
        </td>

        {/* Group Code & Expand Toggle */}
        <td className="px-3 py-3 whitespace-nowrap">
          <div className="flex items-center gap-2">
            <span className="font-mono font-bold text-indigo-900 bg-indigo-100/80 px-2 py-0.5 rounded border border-indigo-200 text-xs">
              {item.groupCode}
            </span>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
              <Users className="w-2.5 h-2.5 text-indigo-600" />
              {item.bikeCount} Bikes
            </span>
          </div>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-900 mt-1 cursor-pointer select-none"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" /> Hide bikes & details
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" /> Show {item.bikeCount} bikes & collateral
              </>
            )}
          </button>
        </td>

        {/* Group Leader Details (Customer Column) */}
        <td className="px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="font-bold text-stone-900">{item.leaderName}</span>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[9px] font-bold uppercase tracking-tight">
              Group Leader
            </span>
          </div>
          <div className="text-[10px] text-stone-500 font-mono mt-0.5 flex flex-wrap items-center gap-1.5">
            <a
              href={`tel:${item.leaderPhone}`}
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1 hover:text-indigo-700 hover:underline"
              title="Call Group Leader"
            >
              <PhoneCall className="w-3 h-3 text-indigo-600" /> {item.leaderPhone}
            </a>
            {item.leaderRegNumber && (
              <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 border border-stone-200 text-[9px] font-bold">
                {item.leaderRegNumber}
              </span>
            )}
          </div>
        </td>

        {/* Fleet Summary (Bike Column) */}
        <td className="px-4 py-3">
          <div className="font-semibold text-stone-900 flex items-center gap-1.5 text-xs">
            <BikeIcon className="w-3.5 h-3.5 text-indigo-600" />
            <span>{item.bikeCount} Dispatched Bicycles</span>
          </div>
          <div className="text-[11px] font-mono text-stone-500 mt-0.5">
            <span className="font-bold text-stone-800">{item.activeCount} active</span> out •{' '}
            <span className="font-bold text-emerald-700">{item.returnedCount} returned</span>
          </div>
        </td>

        {/* Time / Duration */}
        <td className="px-4 py-3 whitespace-nowrap">
          <div className="text-xs text-stone-600 font-mono">
            Start: <span className="font-bold text-stone-900">{formatKenyaTime(startDateObj)}</span>
          </div>
          {item.activeCount > 0 ? (
            <LiveDurationBadge startTimestamp={item.startedAt} />
          ) : (
            <span className="text-[10px] text-stone-500 font-mono">All bikes back</span>
          )}
        </td>

        {/* Status */}
        <td className="px-4 py-3 whitespace-nowrap">
          <div className="flex flex-col items-start gap-1">
            {item.activeCount > 0 ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase border bg-indigo-50 text-indigo-700 border-indigo-200">
                ACTIVE ({item.activeCount} out)
              </span>
            ) : awaitingCollateralRelease ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase border bg-amber-50 text-amber-800 border-amber-300 animate-pulse">
                RELEASE PENDING
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase border bg-emerald-50 text-emerald-800 border-emerald-200">
                <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                COMPLETED
              </span>
            )}

            {isClosed ? (
              <span className="inline-flex items-center gap-1 text-[9px] text-emerald-800 font-bold font-mono bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                <Unlock className="w-2.5 h-2.5 text-emerald-600" /> Collateral released
              </span>
            ) : (
              <span className="inline-flex items-center gap-0.5 text-[9px] text-amber-700 font-mono font-semibold">
                <Lock className="w-2.5 h-2.5 text-amber-600" /> Collateral held
              </span>
            )}
          </div>
        </td>

        {/* Fare Column */}
        <td className="px-4 py-3 whitespace-nowrap">
          <div className="font-mono font-bold text-stone-900 text-xs">
            {item.totalFare > 0 ? formatCurrency(item.totalFare) : 'Calculating...'}
          </div>
          <div className="text-[10px] text-stone-500 font-mono">
            {item.returnedCount} of {item.bikeCount} settled
          </div>
        </td>

        {/* Action Column */}
        <td className="px-4 py-3 whitespace-nowrap text-right">
          <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
            {awaitingCollateralRelease ? (
              <button
                type="button"
                onClick={() => onOpenGroupReturn(item.groupId)}
                className={`inline-flex items-center justify-center px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer gap-1.5 ${
                  canReleaseCollateral
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : 'bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-200'
                }`}
                title={!canReleaseCollateral ? 'View details (Release Collateral permission required to release)' : undefined}
              >
                <Unlock className="w-3 h-3" /> {canReleaseCollateral ? 'Release Collateral' : 'View Group'}
              </button>
            ) : item.activeCount > 0 ? (
              <button
                type="button"
                onClick={() => onOpenGroupReturn(item.groupId)}
                className={`inline-flex items-center justify-center px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer gap-1.5 ${
                  canReturnGroup
                    ? 'bg-[#174A3A] hover:bg-[#123B30] text-white'
                    : 'bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-200'
                }`}
                title={!canReturnGroup ? 'View details (Check In Group Bikes permission required to return)' : undefined}
              >
                <RotateCcw className="w-3 h-3" /> {canReturnGroup ? 'Return Flow' : 'View Group'}
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-md border border-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Closed
                </span>
                {onDeleteGroup && canDeleteGroup && (
                  <button
                    type="button"
                    onClick={() => onDeleteGroup(item)}
                    className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-md border border-stone-200 transition-colors cursor-pointer"
                    title="Delete completed group check-out record"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </td>
      </tr>

      {/* Expanded Accordion: Leader Details & Child Bikes */}
      {expanded && (
        <tr className="bg-stone-50/70 border-b border-stone-200">
          <td colSpan={8} className="p-4 sm:p-5">
            <div className="space-y-4 max-w-5xl">
              {/* Group Leader Credentials & Collateral Vault Card */}
              <div className="bg-white rounded-xl border border-stone-200 p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-stone-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-indigo-700" />
                    <h4 className="text-xs font-bold text-stone-800 uppercase tracking-wider">
                      Group Leader Credentials & Physical Collateral Vault
                    </h4>
                  </div>
                  <span className="font-mono text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                    {item.groupCode}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  {/* Leader Contact Details */}
                  <div className="p-3 rounded-lg bg-stone-50 border border-stone-200 space-y-1">
                    <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider block">
                      Registered Group Leader
                    </span>
                    <div className="font-bold text-stone-900 text-sm">{item.leaderName}</div>
                    <div className="font-mono text-stone-600">{item.leaderPhone}</div>
                    {item.leaderEmail && <div className="text-stone-500 text-[11px]">{item.leaderEmail}</div>}
                    {item.leaderRegNumber && (
                      <div className="text-[11px] text-stone-600 font-mono">ID/Reg: {item.leaderRegNumber}</div>
                    )}
                  </div>

                  {/* Physical Collateral Held */}
                  <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 space-y-1">
                    <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider flex items-center gap-1">
                      <Lock className="w-3 h-3 text-amber-700" />
                      Physical Collateral Held in Custody
                    </span>
                    <div className="font-bold text-amber-950">
                      {groupDetails?.collateral?.idType || 'Official ID'} held:
                    </div>
                    {groupDetails?.collateral?.idNumber && (
                      <div className="font-mono text-[11px] text-amber-900">
                        Doc No: {groupDetails.collateral.idNumber}
                      </div>
                    )}
                    <div className="text-[11px] text-amber-900 mt-1">
                      <strong>Possessions: </strong>
                      {itemDescriptions.length > 0 ? (
                        <span>{itemDescriptions.join(', ')}</span>
                      ) : (
                        <span className="italic text-stone-400">Primary ID only</span>
                      )}
                    </div>
                    {groupDetails?.notes && (
                      <div className="text-[10px] text-amber-800 italic">
                        Notes: {groupDetails.notes}
                      </div>
                    )}
                  </div>

                  {/* Liability & Headcount Notice */}
                  <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-100 space-y-1 text-xs">
                    <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider block">
                      Rider Headcount & Liability
                    </span>
                    <div className="font-bold text-indigo-950">
                      {groupDetails?.declaredHeadcount || item.bikeCount} Riders Dispatched
                    </div>
                    <p className="text-[11px] text-indigo-800 leading-snug">
                      Group members are unverified. <strong>{item.leaderName}</strong> is solely responsible for all {item.bikeCount} bicycles until every bike is returned and payment is settled.
                    </p>
                  </div>
                </div>
              </div>

              {/* Sub-Table of Bikes under this Leader */}
              <div className="bg-white rounded-xl border border-stone-200 overflow-hidden shadow-xs">
                <div className="px-4 py-2.5 bg-stone-50 border-b border-stone-100 flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-700 uppercase tracking-wider">
                    Dispatched Bicycles ({item.bookings.length})
                  </span>
                  <span className="text-[11px] text-stone-500 font-mono">
                    Individual return releases bike to AVAILABLE immediately
                  </span>
                </div>

                <div className="divide-y divide-stone-100">
                  {item.bookings.map((b) => {
                    const isBikeActive = b.bookingStatus === 'ACTIVE';
                    const isBikeCompleted = b.bookingStatus === 'COMPLETED';
                    const startTs = b.actualStartAt || b.scheduledStartAt;

                    return (
                      <div
                        key={b.id}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-stone-50/50 transition-colors"
                      >
                        {/* Bike Identifiers */}
                        <div className="min-w-[180px]">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-stone-900 bg-stone-100 px-2 py-0.5 rounded border border-stone-200 text-xs">
                              {b.bikeCode}
                            </span>
                            <span className="font-semibold text-stone-800">{b.bikeName}</span>
                          </div>
                          <div className="text-[10px] text-stone-500 font-mono mt-0.5">
                            Booking #{b.bookingCode}
                          </div>
                        </div>

                        {/* Timing */}
                        <div>
                          <div className="font-mono text-stone-700 text-xs">
                            Start: <span className="font-bold">{startTs ? formatKenyaTime(tsToDate(startTs)) : '—'}</span>
                          </div>
                          {b.actualReturnAt ? (
                            <div className="font-mono text-emerald-700 text-[11px]">
                              Ret: {formatKenyaTime(tsToDate(b.actualReturnAt))}
                            </div>
                          ) : (
                            <div className="text-[10px] text-stone-500 font-mono">
                              <LiveDurationBadge startTimestamp={startTs} />
                            </div>
                          )}
                        </div>

                        {/* Fare & Payment */}
                        <div>
                          {b.totalFare !== null && b.totalFare !== undefined ? (
                            <div className="font-mono font-bold text-stone-900">
                              {formatCurrency(b.totalFare)}
                            </div>
                          ) : isBikeActive ? (
                            <LiveRunningFare startTimestamp={startTs} isDaily={b.rentalType === 'daily'} />
                          ) : (
                            <span className="text-stone-400 italic">Pending</span>
                          )}
                          <span
                            className={`inline-flex px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider border mt-0.5 ${
                              b.paymentStatus === 'PAID'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-red-50 text-red-800 border-red-200'
                            }`}
                          >
                            {b.paymentStatus || 'PENDING'}
                          </span>
                        </div>

                        {/* Status Badge & Direct Return Action */}
                        <div className="flex items-center gap-2">
                          {isBikeCompleted ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              Returned & Ready in Fleet
                            </span>
                          ) : isBikeActive ? (
                            <button
                              type="button"
                              disabled={!canReturnGroup}
                              onClick={() => canReturnGroup && onReturnSingleBike(b)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#174A3A] hover:bg-[#123B30] text-white text-xs font-bold transition-all shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                              title={
                                canReturnGroup
                                  ? 'Check in this bike, settle payment, and immediately make it available'
                                  : 'Check In Group Bikes permission required'
                              }
                            >
                              <RotateCcw className="w-3 h-3" /> Return Bike
                            </button>
                          ) : (
                            <span className="text-[10px] font-mono text-stone-500">{b.bookingStatus}</span>
                          )}

                          {isBikeCompleted && (
                            <button
                              type="button"
                              onClick={() => onOpenReceipt(b)}
                              className="p-1.5 text-stone-500 hover:text-stone-800 hover:bg-stone-100 rounded-md border border-stone-200 transition-colors cursor-pointer"
                              title="Print / View Receipt"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {allBikesReturned && onDeleteGroup && canDeleteGroup && (
                  <div className="p-3 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-stone-500 font-mono">
                      All bikes returned and accounted for. This completed group checkout can now be deleted.
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteGroup(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Completed Group Ride
                    </button>
                  </div>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
