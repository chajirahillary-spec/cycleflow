import { ImageResponse } from 'next/og';

export const alt = 'Cycleflow — Bike Rental Management Software';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          background: 'linear-gradient(135deg, #061912 0%, #174A3A 60%, #0d281e 100%)',
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          padding: '80px',
          fontFamily: 'sans-serif',
          color: 'white',
        }}
      >
        {/* Brand Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              background: '#10b981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#061912',
              fontSize: '28px',
              fontWeight: 'bold',
            }}
          >
            🚲
          </div>
          <div style={{ fontSize: '38px', fontWeight: '800', letterSpacing: '-1px' }}>
            Cycleflow
          </div>
        </div>

        {/* Hero Title & Value Proposition */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div
            style={{
              fontSize: '56px',
              fontWeight: '800',
              lineHeight: 1.15,
              maxWidth: '920px',
              letterSpacing: '-1.5px',
            }}
          >
            Bike Rental Management Software
          </div>
          <div
            style={{
              fontSize: '24px',
              color: '#a7f3d0',
              maxWidth: '860px',
              lineHeight: 1.4,
            }}
          >
            Fleet tracking, anti-conflict reservations, walk-in point of sale, and automated maintenance for rental operators.
          </div>
        </div>

        {/* Footer Meta */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            borderTop: '1px solid rgba(255, 255, 255, 0.15)',
            paddingTop: '28px',
          }}
        >
          <div style={{ fontSize: '22px', color: '#d1fae5', fontWeight: '600' }}>
            cycleflow.site
          </div>
          <div
            style={{
              background: 'rgba(16, 185, 129, 0.2)',
              border: '1px solid rgba(16, 185, 129, 0.4)',
              color: '#6ee7b7',
              padding: '8px 22px',
              borderRadius: '999px',
              fontSize: '18px',
              fontWeight: '600',
            }}
          >
            Cloud Platform for Bike Rentals
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
