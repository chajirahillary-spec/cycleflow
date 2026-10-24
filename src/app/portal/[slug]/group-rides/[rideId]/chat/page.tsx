'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Send,
  Sparkles,
  Megaphone,
  RefreshCw,
  AlertCircle,
  Users,
  ShieldCheck,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  senderPhone: string;
  senderName: string;
  senderRole?: string;
  message: string;
  isAnnouncement?: boolean;
  createdAt: string;
}

export default function GroupRideChatPage() {
  const params = useParams();
  const slug = params.slug as string;
  const rideId = params.rideId as string;
  const router = useRouter();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [inputMessage, setInputMessage] = useState('');
  const [isAnnouncement, setIsAnnouncement] = useState(false);

  // User state
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [userRole, setUserRole] = useState<string>('MEMBER');
  const [rideTitle, setRideTitle] = useState<string>('Group Ride');

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.phone) setCustomerPhone(parsed.phone);
        if (parsed.name) setCustomerName(parsed.name);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchRideAndMessages();
    // Poll messages every 6 seconds while tab is visible
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchMessages();
    }, 6000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchMessages();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [slug, rideId, customerPhone]);

  const fetchRideAndMessages = async () => {
    setLoading(true);
    try {
      const url = customerPhone
        ? `/api/portal/${slug}/group-rides/${rideId}?phone=${encodeURIComponent(customerPhone)}`
        : `/api/portal/${slug}/group-rides/${rideId}`;

      const rideRes = await fetch(url);
      if (rideRes.ok) {
        const rData = await rideRes.json();
        setRideTitle(rData.ride?.title || 'Group Ride');
        if (rData.currentUser?.membership?.role) {
          setUserRole(rData.currentUser.membership.role);
        } else if (rData.currentUser?.isOrganizer) {
          setUserRole('ORGANIZER');
        }
      }
      await fetchMessages();
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  const fetchMessages = async () => {
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}/chat`);
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputMessage.trim() || !customerPhone) return;

    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/group-rides/${rideId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderPhone: customerPhone,
          senderName: customerName || 'Rider',
          message: inputMessage.trim(),
          isAnnouncement: isAnnouncement && (userRole === 'ORGANIZER' || userRole === 'LEADER'),
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Failed to send message.');
      }

      setInputMessage('');
      setIsAnnouncement(false);
      fetchMessages();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error sending message');
    } finally {
      setSending(false);
    }
  };

  const isLeaderOrOrganizer = userRole === 'ORGANIZER' || userRole === 'LEADER';

  return (
    <div className="max-w-2xl mx-auto flex flex-col h-[calc(100dvh-110px)] pb-4 animate-in fade-in duration-200">
      {/* Header */}
      <div className="bg-white border border-stone-200 rounded-3xl p-4 shadow-xs flex items-center justify-between shrink-0 mb-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={`/portal/${slug}/group-rides/${rideId}`}
            className="p-2 rounded-2xl bg-stone-100 hover:bg-stone-200 text-stone-600 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm font-bold font-heading text-stone-900 truncate">
              {rideTitle}
            </h1>
            <p className="text-[11px] text-stone-500 flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Riders Chat & Announcements</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={fetchMessages}
          className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
          title="Refresh chat"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {error && (
        <div className="p-3 mb-2 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-2xl flex items-center gap-2 shrink-0">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Messages Feed Area */}
      <div className="flex-1 overflow-y-auto bg-stone-50/50 border border-stone-200/80 rounded-3xl p-4 space-y-3 custom-scrollbar">
        {loading ? (
          <div className="py-20 text-center text-xs text-stone-400">
            <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-700" />
            Loading messages...
          </div>
        ) : messages.length === 0 ? (
          <div className="py-20 text-center space-y-2">
            <div className="w-10 h-10 rounded-2xl bg-stone-100 flex items-center justify-center mx-auto text-stone-400">
              <Users className="w-5 h-5" />
            </div>
            <p className="text-xs font-semibold text-stone-600">No messages yet</p>
            <p className="text-[11px] text-stone-400 max-w-xs mx-auto">
              Say hello to the group or coordinate departure details!
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isSelf = customerPhone && m.senderPhone === customerPhone;
            const isSystem = m.senderPhone === 'SYSTEM';

            if (isSystem) {
              return (
                <div key={m.id} className="text-center py-1">
                  <span className="inline-block px-3 py-1 rounded-full text-[10px] font-semibold bg-stone-200/80 text-stone-600">
                    {m.message}
                  </span>
                </div>
              );
            }

            if (m.isAnnouncement) {
              return (
                <div
                  key={m.id}
                  className="p-4 bg-amber-50 border border-amber-300/90 rounded-2xl shadow-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold bg-amber-500 text-white font-mono uppercase tracking-wider text-[9px]">
                      <Megaphone className="w-3 h-3" /> Announcement
                    </span>
                    <span className="text-[10px] text-amber-800/80 font-mono">
                      {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-xs text-amber-950 font-medium leading-relaxed">
                    {m.message}
                  </p>
                  <p className="text-[10px] text-amber-800 font-bold">
                    — {m.senderName} ({m.senderRole || 'Organizer'})
                  </p>
                </div>
              );
            }

            return (
              <div
                key={m.id}
                className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-1.5 mb-0.5 px-1">
                  <span className="text-[10px] font-bold text-stone-600">
                    {isSelf ? 'You' : m.senderName}
                  </span>
                  {m.senderRole && m.senderRole !== 'MEMBER' && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800">
                      {m.senderRole}
                    </span>
                  )}
                  <span className="text-[9px] text-stone-400 font-mono">
                    {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                <div
                  className={`max-w-[82%] px-4 py-2.5 rounded-2xl text-xs leading-relaxed ${
                    isSelf
                      ? 'bg-stone-900 text-white rounded-tr-xs'
                      : 'bg-white border border-stone-200 text-stone-800 rounded-tl-xs shadow-2xs'
                  }`}
                >
                  {m.message}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Message Composer Area */}
      <div className="bg-white border border-stone-200 rounded-3xl p-3 shadow-sm shrink-0 mt-3 space-y-2">
        {isLeaderOrOrganizer && (
          <div className="flex items-center gap-2 px-1">
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAnnouncement}
                onChange={(e) => setIsAnnouncement(e.target.checked)}
                className="w-3.5 h-3.5 text-amber-600 border-amber-300 rounded focus:ring-amber-500"
              />
              <span>Highlight as Official Announcement</span>
            </label>
          </div>
        )}

        <form onSubmit={handleSendMessage} className="flex items-center gap-2">
          <input
            type="text"
            placeholder={
              customerPhone
                ? 'Type your message to the group...'
                : 'Join this ride first to send messages...'
            }
            disabled={!customerPhone || sending}
            value={inputMessage}
            onChange={(e) => setInputMessage(e.target.value)}
            className="flex-1 px-4 py-2.5 bg-stone-50 border border-stone-200 rounded-2xl text-xs focus:ring-2 focus:ring-emerald-600 focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!inputMessage.trim() || !customerPhone || sending}
            className="p-3 bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white rounded-2xl transition-colors cursor-pointer shadow-xs"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
