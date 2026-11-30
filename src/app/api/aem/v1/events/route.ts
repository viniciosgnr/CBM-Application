import { NextResponse } from 'next/server';
import { db } from '@/db';
import { analysisReports, equipments } from '@/db/schema';
import { desc, eq } from 'drizzle-orm';
import {
  buildCbmEventContract,
  formatContractEventId,
  mapEventTypeCodeToLabel,
} from '@/utils/cbmEventContract';

/**
 * GET /api/aem/v1/events
 * Returns all CBM Events formatted according to the AEM API v2 / CBM Data Contract.
 */
export async function GET() {
  try {
    const reports = await db
      .select()
      .from(analysisReports)
      .orderBy(desc(analysisReports.createdAt));

    const events = reports.map((r) => buildCbmEventContract(r));
    return NextResponse.json(events);
  } catch (error) {
    console.error('Failed to fetch CBM events:', error);
    return NextResponse.json(
      { error: 'Failed to fetch CBM events' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/aem/v1/events
 * Accepts a CBM Event creation request matching the CBM Data Contract
 * (duplicate key: sourceData.cbmRecommendationId) and returns 201 Created
 * with status = "VALIDATED", eventId = FPSOYY-VA# / FPSOYY-LA#, and
 * processingConfigurationRef = { profileId: "cbm-analysis-recommendation", version: 1 }.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      sourceApplicationId = 'SRC-0002',
      eventType = 'ETY-CBM-0001',
      occurredAt,
      reportedBy = 'CBM',
      validationIndicator = 'VALNR-0002',
      eventDescription,
      suggestedTierLevel = 'Tier 2',
      dueDate,
      context,
      sourceData,
    } = body;

    if (sourceApplicationId !== 'SRC-0002') {
      return NextResponse.json(
        { error: 'Invalid sourceApplicationId. Expected SRC-0002.' },
        { status: 400 }
      );
    }

    if (validationIndicator !== 'VALNR-0002') {
      return NextResponse.json(
        {
          error:
            'Invalid validationIndicator. Only VALNR-0002 (Validation Not Required) is accepted.',
        },
        { status: 400 }
      );
    }

    const equipmentRef = context?.equipmentRef;
    const assetRef = context?.assetRef;
    const cbmRecommendationId = sourceData?.cbmRecommendationId;

    if (!equipmentRef || !assetRef || !eventDescription || !cbmRecommendationId) {
      return NextResponse.json(
        {
          error:
            'Missing required contract fields: context.equipmentRef, context.assetRef, eventDescription, or sourceData.cbmRecommendationId',
        },
        { status: 400 }
      );
    }

    // Duplicate key check on cbmRecommendationId ("CBM-REC-000457" -> id 457)
    const recIdMatch = String(cbmRecommendationId).match(/(\d+)$/);
    const numericRecId = recIdMatch ? Number(recIdMatch[1]) : null;
    if (numericRecId) {
      const existing = await db
        .select()
        .from(analysisReports)
        .where(eq(analysisReports.id, numericRecId))
        .all();
      if (existing.length > 0) {
        const contractEvent = buildCbmEventContract(existing[0]);
        return NextResponse.json(contractEvent, { status: 201 });
      }
    }

    const technologyLabel = mapEventTypeCodeToLabel(eventType);
    const tierConditionMap: Record<string, string> = {
      'Tier 1': 'Critical - Tier 1',
      'Tier 2': 'Degraded - Tier 2',
      'Tier 3': 'Good - Tier 3',
      'Tier 4': 'Good - Tier 4',
    };
    const mappedCondition =
      tierConditionMap[suggestedTierLevel] || 'Degraded - Tier 2';

    const eqList = await db
      .select()
      .from(equipments)
      .where(eq(equipments.tag, equipmentRef))
      .all();
    const eqRecord = eqList[0];

    const fpsoClean = assetRef.replace(/^FPSO[\s-]*/i, '').trim() || 'UNY';
    const nowIso = new Date().toISOString();
    const raisedDateStr = occurredAt
      ? String(occurredAt).substring(0, 10)
      : nowIso.substring(0, 10);
    const targetDateStr = dueDate ? String(dueDate).substring(0, 10) : null;

    const inserted = await db
      .insert(analysisReports)
      .values({
        equipmentTag: equipmentRef,
        vibrationStatus:
          eventType === 'ETY-CBM-0001'
            ? mappedCondition
            : eqRecord?.vibrationStatus || 'Good - Tier 4',
        lubeOilStatus:
          eventType === 'ETY-CBM-0002'
            ? mappedCondition
            : eqRecord?.lubeOilStatus || 'Good - Tier 4',
        thermographyStatus: eqRecord?.thermographyStatus || 'Good',
        overallCondition: mappedCondition,
        facility: `FPSO ${fpsoClean}`,
        system: context?.systemRef || eqRecord?.system || 'Oil & Process',
        tagNumber: equipmentRef,
        cof: sourceData?.severity || eqRecord?.criticality || 'MEDIUM',
        technology: technologyLabel,
        component: sourceData?.component || eqRecord?.name || 'Main Assembly',
        raisedBy: reportedBy || 'CBM',
        raisedDate: raisedDateStr,
        targetDate: targetDateStr,
        shortDescription: eventDescription,
        conditionAssessment: eventDescription,
        longDescription:
          sourceData?.recommendation ||
          'Inspect equipment according to CBM recommendation.',
        failureModeDescription:
          sourceData?.failureModeDescription || 'NOI - Abnormal Noise',
        failureMechanismSubdivision:
          sourceData?.failureMechanismSubdivision ||
          'Material Failure - Cavitation',
        cbmCaseStatus: 'Validated',
        effectiveness: 'Pending Assessment',
        createdAt: nowIso,
      })
      .returning()
      .get();

    // Generate official Event ID (FPSOYY-VA# or FPSOYY-LA#) and store it on the recommendation
    const generatedEventId = formatContractEventId({
      id: inserted.id,
      facility: inserted.facility,
      technology: inserted.technology,
      raisedDate: inserted.raisedDate,
      createdAt: inserted.createdAt,
    });

    const updated = await db
      .update(analysisReports)
      .set({ cmmsNumber: generatedEventId })
      .where(eq(analysisReports.id, inserted.id))
      .returning()
      .get();

    const responsePayload = buildCbmEventContract(updated);
    return NextResponse.json(responsePayload, { status: 201 });
  } catch (error) {
    console.error('Failed to create CBM event via contract:', error);
    return NextResponse.json(
      { error: 'Failed to create CBM event' },
      { status: 500 }
    );
  }
}

export const dynamic = 'force-dynamic';

