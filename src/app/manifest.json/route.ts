import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    let iconUrl = '/globe.svg';
    let iconType = 'image/svg+xml';

    if (adminDb) {
      try {
        const snap = await adminDb.collection('systemSettings').doc('platformBranding').get();
        if (snap.exists) {
          const data = snap.data();
          const customIcon = data?.faviconUrl || data?.logoUrl;
          if (customIcon) {
            iconUrl = customIcon;
            iconType = customIcon.endsWith('.svg')
              ? 'image/svg+xml'
              : customIcon.endsWith('.ico')
              ? 'image/x-icon'
              : 'image/png';
          }
        }
      } catch (e) {
        console.error('Failed to read platformBranding for manifest:', e);
      }
    }

    const manifest = {
      name: 'CycleFlow — Campus Bicycle Rentals & Station Pass',
      short_name: 'CycleFlow Pass',
      description: 'Access bicycle reservations, 4-digit station PINs, and bike rentals offline.',
      start_url: '/',
      display: 'standalone',
      background_color: '#FDFBF7',
      theme_color: '#174A3A',
      orientation: 'portrait-primary',
      categories: ['transportation', 'utilities', 'lifestyle'],
      icons: [
        {
          src: iconUrl,
          sizes: '192x192',
          type: iconType,
          purpose: 'any',
        },
        {
          src: iconUrl,
          sizes: '512x512',
          type: iconType,
          purpose: 'maskable',
        },
      ],
    };

    return NextResponse.json(manifest, {
      headers: {
        'Content-Type': 'application/manifest+json',
        'Cache-Control': 'public, max-age=60, s-maxage=60',
      },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
