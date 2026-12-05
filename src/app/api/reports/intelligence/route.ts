import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { checkMemberPermission } from '@/lib/permissions';
import { computeFleetAnalytics } from '@/lib/analytics/bikeMetrics';

export const dynamic = 'force-dynamic';

function csvCell(val: any): string {
  const s = val === null || val === undefined ? '' : String(val);
  return `"${s.replace(/"/g, '""')}"`;
}

function toCsv(headers: string[], rows: any[][]): string {
  return [
    headers.map(csvCell).join(','),
    ...rows.map((r) => r.map(csvCell).join(',')),
  ].join('\n');
}

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_REPORTS',
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;

    if (
      !authContext!.isPlatformAdmin &&
      !checkMemberPermission(authContext!, 'EXPORT_DATA', authContext!.orgRoleOverrides)
    ) {
      return NextResponse.json(
        { error: "Forbidden: Missing required permission 'EXPORT_DATA'." },
        { status: 403 }
      );
    }

    const canViewFinancials =
      authContext!.isPlatformAdmin ||
      checkMemberPermission(authContext!, 'VIEW_FINANCIAL_METRICS', authContext!.orgRoleOverrides);

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const sp = req.nextUrl.searchParams;
    const type = String(sp.get('type') || 'bike-intelligence').toLowerCase();
    const startDate = sp.get('startDate');
    const endDate = sp.get('endDate');
    const businessId = authContext!.businessId;

    let csv = '';
    let filename = `CycleFlow_${type}.csv`;

    if (type === 'customer-reliability') {
      const [profilesSnap, custSnap] = await Promise.all([
        adminDb.collection('customerReliabilityProfiles').where('businessId', '==', businessId).get(),
        adminDb.collection('customers').where('businessId', '==', businessId).get(),
      ]);
      const custById = new Map(custSnap.docs.map((d) => [d.id, d.data()]));
      const rows = profilesSnap.docs.map((d) => {
        const p = d.data();
        const c = custById.get(p.customerId);
        return [
          c?.name || 'Customer',
          c?.phone || '',
          p.tier || 'Good',
          p.score ?? 85,
          p.completedRentals ?? 0,
          p.totalReturnedBikes ?? 0,
          p.cleanReturnsCount ?? 0,
          p.reportedDamageCount ?? 0,
          p.confirmedIncidentCount ?? 0,
          p.resolvedIncidentCount ?? 0,
          p.outstandingDamageBalance ?? 0,
          p.disputedIncidentCount ?? 0,
        ];
      });
      csv = toCsv(
        [
          'Customer Name',
          'Phone',
          'Reliability Tier',
          'Score',
          'Completed Rentals',
          'Returned Bikes',
          'Clean Returns',
          'Reported Incidents',
          'Confirmed Incidents',
          'Resolved Incidents',
          'Outstanding Repair Balance (KES)',
          'Disputed Count',
        ],
        rows
      );
      filename = `CycleFlow_Customer_Reliability_${businessId}.csv`;
    } else if (type === 'damage-incidents') {
      const snap = await adminDb
        .collection('damageIncidents')
        .where('businessId', '==', businessId)
        .get();
      const rows = snap.docs.map((d) => {
        const inc = d.data();
        return [
          inc.id,
          inc.bikeCode || '',
          inc.bookingCode || inc.bookingId || '',
          inc.customerName || '',
          inc.customerPhone || '',
          inc.category || '',
          inc.severity || '',
          inc.attribution || '',
          inc.status || '',
          inc.assessedRepairCost || 0,
          inc.settledAmount || 0,
          inc.description || '',
          inc.disputeNote || '',
          inc.resolutionNote || '',
        ];
      });
      csv = toCsv(
        [
          'Incident ID',
          'Bike Code',
          'Booking Code',
          'Customer Name',
          'Customer Phone',
          'Category',
          'Severity',
          'Attribution',
          'Status',
          'Assessed Repair Cost (KES)',
          'Settled Amount (KES)',
          'Description',
          'Dispute Note',
          'Resolution Note',
        ],
        rows
      );
      filename = `CycleFlow_Damage_Incidents_${businessId}.csv`;
    } else if (type === 'allocation-audit') {
      const snap = await adminDb
        .collection('bikeAllocationHistory')
        .where('businessId', '==', businessId)
        .get();
      const rows = snap.docs.map((d) => {
        const a = d.data();
        return [
          a.id,
          a.bookingCode || a.bookingId || '',
          a.customerName || '',
          a.bikeCode || '',
          a.bikeClassLabel || a.bikePerformanceClass || '',
          a.customerReliabilityTier || '',
          a.customerReliabilityScore ?? '',
          a.decision || '',
          a.overrideReason || a.reason || '',
          a.overriddenByName || a.createdByUid || '',
        ];
      });
      csv = toCsv(
        [
          'Record ID',
          'Booking',
          'Customer',
          'Bike Code',
          'Bike Classification',
          'Customer Tier',
          'Customer Score',
          'Decision',
          'Reason / Override Justification',
          'Staff / Actor',
        ],
        rows
      );
      filename = `CycleFlow_Allocation_Audit_${businessId}.csv`;
    } else {
      const report = await computeFleetAnalytics({
        businessId,
        period: startDate && endDate ? 'custom' : '30d',
        startDate,
        endDate,
      });
      const rows = report.bikes.map((b: any) => [
        b.bikeCode,
        b.bikeName,
        b.category,
        b.status,
        b.rentalsCount,
        b.bookingRequestsCount,
        b.cancellationRate,
        b.rentalHours,
        b.maintenanceHours,
        b.utilizationPercent,
        canViewFinancials ? b.verifiedRevenue : '[Restricted]',
        canViewFinancials ? b.maintenanceCost : '[Restricted]',
        canViewFinancials ? b.netRevenue : '[Restricted]',
        canViewFinancials ? b.revenuePerOperatingDay : '[Restricted]',
        b.mtbfDays,
        b.favoriteCount,
        b.unavailableDemandCount,
        b.verifiedRating ?? 'N/A',
        b.reviewCount,
        b.repeatRatePercent,
      ]);
      csv = toCsv(
        [
          'Bike Code',
          'Bike Name',
          'Category',
          'Status',
          'Completed/Started Rentals',
          'Total Requests',
          'Cancellation Rate (%)',
          'Rental Hours',
          'Maintenance Hours',
          'Utilization (%)',
          'Verified Revenue (KES)',
          'Maintenance Cost (KES)',
          'Net Profit (KES)',
          'Revenue / Operating Day',
          'MTBF (Days)',
          'Favorites',
          'Unavailable Demand Requests',
          'Verified Rating',
          'Review Count',
          'Repeat Rider Rate (%)',
        ],
        rows
      );
      filename = `CycleFlow_Bike_Performance_Intelligence_${businessId}.csv`;
    }

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error: any) {
    console.error('Intelligence report export error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to generate CSV report' },
      { status: 500 }
    );
  }
}
