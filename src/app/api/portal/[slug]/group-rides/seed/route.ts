import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { calculateGroupRidePoints, EGERTON_COORDINATES } from '@/lib/groupRides';
import { verifyApiAuth } from '@/lib/firebase/authServer';

async function getBusinessId(slug: string): Promise<string | null> {
  if (!adminDb) return null;
  let doc = await adminDb.collection('businesses').doc(slug).get();
  if (!doc.exists) {
    const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
    if (snap.empty) return null;
    doc = snap.docs[0];
  }
  return doc.id;
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { authContext, errorResponse } = await verifyApiAuth(req, { allowPlatformAdminOnly: true });
  if (errorResponse) return errorResponse;
  const { slug } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  const businessId = await getBusinessId(slug);
  if (!businessId) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });

  try {
    // 1. Ensure dynamic safety guidelines exist in Firestore
    const safetyDocRef = adminDb.collection('safetyGuidelines').doc('groupRide');
    const safetySnap = await safetyDocRef.get();
    if (!safetySnap.exists) {
      await safetyDocRef.set({
        version: 1,
        title: 'Cycleflow Community Ride Safety Guidelines',
        summary: 'All riders must follow these safety requirements to participate in community group rides. Organizers and members must acknowledge before each ride.',
        emergencyContacts: [
          { label: 'Kenya Emergency Police', phone: '999', desc: 'National police emergency line' },
          { label: 'Red Cross Ambulance Service', phone: '1199', desc: 'Emergency medical dispatch' },
          { label: 'Egerton University Health Centre / Security', phone: '+254 51 2217891', desc: 'Campus emergency dispatch' },
          { label: 'Cycleflow Station Desk Dispatch', phone: '+254 718 030816', desc: 'Cycleflow station & mechanical support' },
        ],
        sections: [
          {
            id: 'mandatory_gear',
            title: 'Mandatory Safety Gear',
            icon: 'ShieldCheck',
            items: [
              { id: 'helmet', text: 'Certified cycling helmet securely fastened throughout the entire trip.' },
              { id: 'brakes', text: 'Functioning front and rear brakes tested before rolling off from the station.' },
              { id: 'lights', text: 'White front light and red rear reflector/light if riding near dusk or overcast conditions.' },
              { id: 'clothing', text: 'High-visibility or bright clothing; pants tucked to prevent chain snagging.' },
            ],
          },
          {
            id: 'road_formation',
            title: 'Formation & Road Etiquette',
            icon: 'Users',
            items: [
              { id: 'single_file', text: 'Ride single file on open roads and highways. Never ride more than two abreast on campus paths.' },
              { id: 'gap', text: 'Maintain at least one bicycle length gap from the rider ahead (two lengths on descents).' },
              { id: 'leader_backmarker', text: 'Never pass the Ride Leader unless instructed; never drop behind the assigned Backmarker.' },
              { id: 'overtaking', text: 'Always announce "On your right!" or "Passing right!" with sufficient warning.' },
            ],
          },
          {
            id: 'signals_communication',
            title: 'Hand Signals & Hazard Calls',
            icon: 'Volume2',
            items: [
              { id: 'stop_signal', text: 'Hand raised vertically or downward palm back indicates "Slowing" or "Stopping".' },
              { id: 'point_hazard', text: 'Point toward the ground with voice callout: "Pothole!", "Gravel!", or "Glass!".' },
              { id: 'car_callouts', text: 'Echo warnings from leaders to backmarkers: "Car back!" and "Car up!".' },
            ],
          },
          {
            id: 'conduct_wellness',
            title: 'Rider Conduct & Physical Wellness',
            icon: 'Heart',
            items: [
              { id: 'sobriety', text: 'Zero tolerance for riding under the influence of alcohol, drugs, or impairing medication.' },
              { id: 'hydration', text: 'Carry at least 500ml water and appropriate snacks for rides over 15 km.' },
              { id: 'distraction', text: 'No headphones covering both ears; keep mobile phones securely mounted or stowed.' },
              { id: 'drop_policy', text: 'No-Drop Policy: If any rider punctures or struggles, the entire group slows down or halts in a safe area.' },
            ],
          },
        ],
        isActive: true,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // 2. Exactly 5 realistic Egerton/Njoro rides in different lifecycle states
    const SEED_RIDES = [
      {
        id: `seed_ride_egerton_loop_${businessId}`,
        title: 'Egerton Campus Scenic Loop',
        description: 'A relaxed sunrise cruise exploring the student centre, agricultural farms, and university botanical gardens. Perfect for beginners and casual riders looking to meet fellow cyclists.',
        routeName: 'Egerton Inner Circle & Farm Trail',
        startLocationName: 'Cycleflow Station, Egerton University Main Campus',
        startLatitude: -0.3698,
        startLongitude: 35.9323,
        destinationName: 'Egerton Botanical Gardens & Dairy Pavilion',
        distanceKm: 12,
        estimatedDurationMinutes: 50,
        scheduledAt: new Date(Date.now() + 86400000 * 2), // 2 days from now
        maxParticipants: 20,
        difficulty: 'Easy',
        pace: 'Leisurely (10-15 km/h)',
        status: 'PUBLISHED',
        organizerPhone: '0712345678',
        organizerName: 'Brian Kiprono',
        requiredGear: ['Helmet', 'Water Bottle'],
        coverImageUrl: 'https://images.unsplash.com/photo-1544197150-b99a580bb7a8?auto=format&fit=crop&w=1200&q=80',
        members: [
          { phone: '0712345678', name: 'Brian Kiprono', role: 'ORGANIZER' },
          { phone: '0722113344', name: 'Faith Wanjiku', role: 'MEMBER' },
          { phone: '0733556677', name: 'Dennis Omondi', role: 'MEMBER' },
        ],
        initialMessage: 'Welcome to the Egerton Campus Scenic Loop! We roll out at 8:00 AM sharp from the station desk. Bring your enthusiasm!',
      },
      {
        id: `seed_ride_njoro_forest_${businessId}`,
        title: 'Njoro River & Forest Trail',
        description: 'Explore the scenic green paths along Njoro River and the perimeter of the university research forests. Mixed gravel and tarmac with light rolling hills.',
        routeName: 'Njoro Town - River Trail - Gate B',
        startLocationName: 'Egerton Gate A Station, Njoro-Mau Narok Road',
        startLatitude: -0.3645,
        startLongitude: 35.9288,
        destinationName: 'Njoro River Footbridge',
        distanceKm: 22,
        estimatedDurationMinutes: 80,
        scheduledAt: new Date(Date.now() + 86400000 * 4), // 4 days from now
        maxParticipants: 15,
        difficulty: 'Moderate',
        pace: 'Moderate (15-20 km/h)',
        status: 'PUBLISHED',
        organizerPhone: '0723456789',
        organizerName: 'Mercy Chebet',
        requiredGear: ['Helmet', 'Water Bottle', 'Tire Repair Kit'],
        coverImageUrl: 'https://images.unsplash.com/photo-1517649763962-0c623266ddc0?auto=format&fit=crop&w=1200&q=80',
        members: [
          { phone: '0723456789', name: 'Mercy Chebet', role: 'ORGANIZER' },
          { phone: '0799887766', name: 'Kelvin Mwangi', role: 'MEMBER' },
        ],
        initialMessage: 'Pleased to host this river ride! Ensure your tires are pumped to at least 45 PSI for the gravel segments.',
      },
      {
        id: `seed_ride_mau_narok_${businessId}`,
        title: 'Mau Narok Hill Climb Challenge',
        description: 'High-elevation training ride pushing up toward the Mau escarpment. Sustained climbing, incredible mountain views, and rewarding fast descents.',
        routeName: 'Njoro - Mau Narok Ascent',
        startLocationName: 'Njoro Post Office Junction',
        startLatitude: -0.3541,
        startLongitude: 35.9412,
        destinationName: 'Mau Narok Viewpoint',
        distanceKm: 35,
        estimatedDurationMinutes: 120,
        scheduledAt: new Date(Date.now() + 86400000 * 6), // 6 days from now
        maxParticipants: 6,
        difficulty: 'Challenging',
        pace: 'Fast (20-25 km/h)',
        status: 'FULL',
        organizerPhone: '0734567890',
        organizerName: 'Victor Korir',
        requiredGear: ['Helmet', '2x Water Bottles', 'Spare Tube', 'Cycling Gloves'],
        coverImageUrl: 'https://images.unsplash.com/photo-1502680390469-be75c86b636f?auto=format&fit=crop&w=1200&q=80',
        members: [
          { phone: '0734567890', name: 'Victor Korir', role: 'ORGANIZER' },
          { phone: '0711223344', name: 'Samuel Otieno', role: 'LEADER' },
          { phone: '0722334455', name: 'Sharon Jelagat', role: 'BACKMARKER' },
          { phone: '0733445566', name: 'Patrick Kamau', role: 'MEMBER' },
          { phone: '0744556677', name: 'Cynthia Achieng', role: 'MEMBER' },
          { phone: '0755667788', name: 'Edwin Mutua', role: 'MEMBER' },
        ],
        initialMessage: 'We have hit maximum capacity of 6 riders! Please check your brakes and gear cables before Saturday.',
      },
      {
        id: `seed_ride_sunset_cruise_${businessId}`,
        title: 'Botanical Gardens Sunset Cruise',
        description: 'Peaceful evening ride through Egerton arboretum and botanical grounds to catch the sunset over the Rift Valley hills.',
        routeName: 'Botanical West Circuit',
        startLocationName: 'Egerton Botanical Gardens Entrance Gate',
        startLatitude: -0.3725,
        startLongitude: 35.9367,
        destinationName: 'Rift Valley Sunset Lookout',
        distanceKm: 8,
        estimatedDurationMinutes: 40,
        scheduledAt: new Date(Date.now() - 1800000), // Started 30 mins ago
        maxParticipants: 12,
        difficulty: 'Easy',
        pace: 'Leisurely (10-15 km/h)',
        status: 'IN_PROGRESS',
        organizerPhone: '0745678901',
        organizerName: 'Alice Muthoni',
        requiredGear: ['Helmet', 'Front & Rear Lights'],
        coverImageUrl: 'https://images.unsplash.com/photo-1474962558142-9ca83af74bb7?auto=format&fit=crop&w=1200&q=80',
        members: [
          { phone: '0745678901', name: 'Alice Muthoni', role: 'ORGANIZER' },
          { phone: '0766778899', name: 'George Ndegwa', role: 'MEMBER' },
          { phone: '0777889900', name: 'Beatrice Cherono', role: 'MEMBER' },
        ],
        initialMessage: '🏁 We are rolling on the sunset cruise! Beautiful weather today.',
      },
      {
        id: `seed_ride_nakuru_sprint_${businessId}`,
        title: 'Lake Nakuru Escarpment Sprint',
        description: 'Fast-paced endurance ride down toward the Nakuru basin border roads and back up the hill. Completed yesterday with stellar team teamwork.',
        routeName: 'Egerton - Lanet Border - Njoro Return',
        startLocationName: 'Cycleflow Station, Egerton Main Campus',
        startLatitude: -0.3698,
        startLongitude: 35.9323,
        destinationName: 'Lanet Overpass',
        distanceKm: 42,
        estimatedDurationMinutes: 140,
        scheduledAt: new Date(Date.now() - 86400000), // Yesterday
        maxParticipants: 10,
        difficulty: 'Challenging',
        pace: 'Fast (20-25 km/h)',
        status: 'COMPLETED',
        organizerPhone: '0756789012',
        organizerName: 'Geoffrey Rotich',
        requiredGear: ['Helmet', '2x Water Bottles', 'Rain Jacket'],
        coverImageUrl: 'https://images.unsplash.com/photo-1541625602330-2277a4c46182?auto=format&fit=crop&w=1200&q=80',
        members: [
          { phone: '0756789012', name: 'Geoffrey Rotich', role: 'ORGANIZER' },
          { phone: '0788990011', name: 'Naomi Jepkoech', role: 'MEMBER' },
          { phone: '0719283746', name: 'Peter Karanja', role: 'MEMBER' },
        ],
        initialMessage: '🎉 Sprint completed! Big kudos to Naomi and Peter for strong pace lines today. Bonus points awarded!',
      },
    ];

    for (const r of SEED_RIDES) {
      const rideRef = adminDb.collection('groupRides').doc(r.id);
      const points = calculateGroupRidePoints(r.distanceKm, true);

      await rideRef.set({
        id: r.id,
        businessId,
        title: r.title,
        description: r.description,
        routeName: r.routeName,
        startLocationName: r.startLocationName,
        startLatitude: r.startLatitude,
        startLongitude: r.startLongitude,
        destinationName: r.destinationName,
        distanceKm: r.distanceKm,
        estimatedDurationMinutes: r.estimatedDurationMinutes,
        scheduledAt: Timestamp.fromDate(r.scheduledAt),
        maxParticipants: r.maxParticipants,
        currentParticipantsCount: r.members.length,
        difficulty: r.difficulty,
        pace: r.pace,
        status: r.status,
        organizerPhone: r.organizerPhone,
        organizerName: r.organizerName,
        requiredGear: r.requiredGear,
        coverImageUrl: r.coverImageUrl,
        basePointsReward: points.basePoints,
        distancePointsReward: points.distanceBonus,
        organizerBonusPoints: points.organizerBonus,
        safetyGuidelineVersion: 1,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        ...(r.status === 'COMPLETED' ? { completedAt: Timestamp.fromDate(new Date(Date.now() - 80000000)) } : {}),
      }, { merge: true });

      // Add members
      for (const m of r.members) {
        const memberDocId = `${r.id}_${m.phone}`;
        await adminDb.collection('groupRideMembers').doc(memberDocId).set({
          id: memberDocId,
          groupRideId: r.id,
          businessId,
          customerPhone: m.phone,
          customerName: m.name,
          role: m.role,
          status: 'ACTIVE',
          safetyGuidelineVersion: 1,
          safetyAcknowledgedAt: FieldValue.serverTimestamp(),
          joinedAt: FieldValue.serverTimestamp(),
          ...(r.status === 'COMPLETED' ? {
            completedAt: Timestamp.fromDate(new Date(Date.now() - 80000000)),
            pointsAwarded: points.totalPoints,
          } : {}),
        }, { merge: true });
      }

      // Add chat announcement
      const msgRef = adminDb.collection('groupRideMessages').doc(`${r.id}_welcome`);
      await msgRef.set({
        id: `${r.id}_welcome`,
        groupRideId: r.id,
        businessId,
        senderPhone: r.organizerPhone,
        senderName: r.organizerName,
        senderRole: 'ORGANIZER',
        message: r.initialMessage,
        isAnnouncement: true,
        createdAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }

    return NextResponse.json({
      success: true,
      message: 'Successfully seeded 5 realistic Egerton/Njoro rides and dynamic safety guidelines!',
      seededRidesCount: SEED_RIDES.length,
    });
  } catch (err: unknown) {
    console.error('Group rides seed error:', err);
    return NextResponse.json({ error: 'Failed to seed group rides' }, { status: 500 });
  }
}
