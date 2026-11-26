'use client';

import { useEffect, useState } from 'react';
import { Bell, Check, Clock, AlertTriangle, FileText, CheckCircle2 } from 'lucide-react';

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

export function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const unreadCount = notifications.filter((n) => !n.read).length;

  async function fetchNotifications() {
    try {
      const res = await fetch('/api/notifications');
      if (res.ok) {
        const data = await res.json();
        setNotifications(data);
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void fetchNotifications();
    const interval = setInterval(fetchNotifications, 30000);
    return () => clearInterval(interval);
  }, []);

  async function markRead(id: string) {
    try {
      await fetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch {
      // ignore
    }
  }

  async function markAllRead() {
    try {
      await fetch('/api/notifications/mark-all-read', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {
      // ignore
    }
  }

  const iconForType = (type: string) => {
    switch (type) {
      case 'deadline_risk':
        return <Clock size={16} className="text-amber-500" />;
      case 'digest':
        return <FileText size={16} className="text-blue-500" />;
      case 'alert':
        return <AlertTriangle size={16} className="text-red-500" />;
      default:
        return <CheckCircle2 size={16} className="text-emerald-500" />;
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        className="secondary-button"
        onClick={() => setOpen((prev) => !prev)}
        style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '6px' }}
      >
        <Bell size={16} />
        {unreadCount > 0 && (
          <span
            style={{
              background: '#ef4444',
              color: '#ffffff',
              borderRadius: '9999px',
              padding: '1px 6px',
              fontSize: '11px',
              fontWeight: 600,
            }}
          >
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            right: 0,
            top: '110%',
            width: '320px',
            maxHeight: '400px',
            overflowY: 'auto',
            background: 'var(--panel-bg, #ffffff)',
            border: '1px solid var(--border-color, #e5e7eb)',
            borderRadius: '8px',
            boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
            zIndex: 100,
            padding: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontWeight: 600, fontSize: '13px' }}>Notifications</span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                style={{ fontSize: '11px', color: '#3b82f6', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                Mark all read
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <p style={{ fontSize: '12px', color: '#6b7280', margin: '16px 0', textAlign: 'center' }}>No notifications</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => markRead(n.id)}
                  style={{
                    padding: '8px',
                    borderRadius: '6px',
                    background: n.read ? 'transparent' : 'rgba(59, 130, 246, 0.05)',
                    border: '1px solid',
                    borderColor: n.read ? '#f3f4f6' : '#dbeafe',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px' }}>
                    {iconForType(n.type)}
                    <span style={{ fontSize: '12px', fontWeight: 600 }}>{n.title}</span>
                  </div>
                  <p style={{ fontSize: '11.5px', color: '#4b5563', margin: '2px 0 0' }}>{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
