import { NextResponse, NextRequest } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { SafetyGuidelinesDoc } from '@/lib/types';
import { verifyApiAuth } from '@/lib/firebase/authServer';

const DEFAULT_GUIDELINES: Omit<SafetyGuidelinesDoc, 'id' | 'updatedAt'> = {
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
};

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  try {
    const docRef = adminDb.collection('safetyGuidelines').doc('groupRide');
    const docSnap = await docRef.get();

    if (!docSnap.exists) {
      // Initialize default guidelines in Firestore so they are stored dynamically
      const initialDoc = {
        ...DEFAULT_GUIDELINES,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      await docRef.set(initialDoc);

      return NextResponse.json({
        guidelines: {
          id: 'groupRide',
          ...initialDoc,
          updatedAt: new Date().toISOString(),
        },
      });
    }

    const data = docSnap.data()!;
    return NextResponse.json({
      guidelines: {
        id: docSnap.id,
        version: data.version || 1,
        title: data.title || DEFAULT_GUIDELINES.title,
        summary: data.summary || DEFAULT_GUIDELINES.summary,
        emergencyContacts: data.emergencyContacts || DEFAULT_GUIDELINES.emergencyContacts,
        sections: data.sections || DEFAULT_GUIDELINES.sections,
        isActive: data.isActive !== false,
        updatedAt: data.updatedAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
      },
    });
  } catch (err: unknown) {
    console.error('Safety guidelines GET error:', err);
    return NextResponse.json({ error: 'Failed to fetch safety guidelines' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'MANAGE_BUSINESS_SETTINGS',
  });
  if (errorResponse) return errorResponse;

  const { slug } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });
  if (!authContext!.isPlatformAdmin) {
    const bizSnap = await adminDb.collection('businesses').doc(authContext!.businessId).get();
    const orgSlug = bizSnap.exists ? String(bizSnap.data()?.slug || authContext!.businessId) : authContext!.businessId;
    if (orgSlug.toLowerCase() !== String(slug || '').toLowerCase() && authContext!.businessId !== slug) {
      return NextResponse.json({ error: 'Forbidden: Tenant slug mismatch' }, { status: 403 });
    }
  }

  try {
    const body = await req.json();
    const { title, summary, emergencyContacts, sections, isActive, updatedBy } = body;

    const docRef = adminDb.collection('safetyGuidelines').doc('groupRide');
    const docSnap = await docRef.get();

    const currentVersion = docSnap.exists ? (docSnap.data()?.version || 1) : 1;
    const nextVersion = currentVersion + 1;

    const updatedData = {
      version: nextVersion,
      title: title || DEFAULT_GUIDELINES.title,
      summary: summary || DEFAULT_GUIDELINES.summary,
      emergencyContacts: emergencyContacts || DEFAULT_GUIDELINES.emergencyContacts,
      sections: sections || DEFAULT_GUIDELINES.sections,
      isActive: isActive !== false,
      updatedBy: updatedBy || 'admin',
      updatedAt: FieldValue.serverTimestamp(),
    };

    await docRef.set(updatedData, { merge: true });

    return NextResponse.json({
      success: true,
      message: `Safety guidelines updated to version ${nextVersion}`,
      version: nextVersion,
    });
  } catch (err: unknown) {
    console.error('Safety guidelines POST error:', err);
    return NextResponse.json({ error: 'Failed to update safety guidelines' }, { status: 500 });
  }
}
