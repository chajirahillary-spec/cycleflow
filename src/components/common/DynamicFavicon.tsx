'use client';

import { useEffect, useState } from 'react';
import { db } from '@/lib/firebase/client';
import { doc, onSnapshot } from 'firebase/firestore';

export default function DynamicFavicon() {
  const [faviconUrl, setFaviconUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    // 1. Fetch initially via public REST API (works reliably for public portal riders & admins alike)
    fetch('/api/platform/branding')
      .then((res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (!cancelled && data?.faviconUrl) {
          setFaviconUrl(data.faviconUrl);
        }
      })
      .catch(() => {});

    // 2. Realtime listener with graceful error callback
    try {
      const unsub = onSnapshot(
        doc(db, 'systemSettings', 'platformBranding'),
        (snap) => {
          if (!cancelled && snap.exists()) {
            const data = snap.data();
            if (data?.faviconUrl) {
              setFaviconUrl(data.faviconUrl);
            }
          }
        },
        (_error) => {
          // Gracefully suppress permission-denied errors on public portal rider sessions
        }
      );
      return () => {
        cancelled = true;
        unsub();
      };
    } catch {
      return () => {
        cancelled = true;
      };
    }
  }, []);

  useEffect(() => {
    if (!faviconUrl || typeof document === 'undefined') return;

    const rels = ['icon', 'shortcut icon', 'apple-touch-icon'];
    rels.forEach((rel) => {
      let link: HTMLLinkElement | null = document.querySelector(`link[rel='${rel}']`);
      if (!link) {
        link = document.createElement('link');
        link.rel = rel;
        document.head.appendChild(link);
      }
      link.href = faviconUrl;
    });

    // Refresh PWA Web Manifest link with cache-busting param so modern browsers refetch the manifest with new icon
    try {
      let manifestLink: HTMLLinkElement | null = document.querySelector("link[rel='manifest']");
      if (!manifestLink) {
        manifestLink = document.createElement('link');
        manifestLink.rel = 'manifest';
        document.head.appendChild(manifestLink);
      }
      manifestLink.href = `/manifest.json?v=${encodeURIComponent(faviconUrl.slice(-16))}`;
    } catch {
      // Handled gracefully
    }
  }, [faviconUrl]);

  return null;
}
