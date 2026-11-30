import { NextResponse } from 'next/server';
import { db } from '@/db';
import { equipments, equipmentHistory, analysisReports, workOrders } from '@/db/schema';
import { desc, eq } from 'drizzle-orm';
import { resolveCbmCaseStatus } from '@/utils/cbmCaseStatus';
import { formatContractEventId } from '@/utils/cbmEventContract';

function getOverallCondition(vibration: string, lube: string, thermography: string = 'Good'): string {
  const statuses = [vibration, lube, thermography];
  if (statuses.some(s => s.includes('Critical'))) return 'Critical - Tier 1';
  if (statuses.some(s => s.includes('Degraded'))) return 'Degraded - Tier 2';
  if (statuses.some(s => s.includes('Tier 3'))) return 'Good - Tier 3';
  if (statuses.some(s => s.includes('Good'))) return 'Good - Tier 4';
  return 'Machine Off';
}

// GET all reports
export async function GET() {
  try {
    const reports = await db
      .select()
      .from(analysisReports)
      .orderBy(desc(analysisReports.createdAt));
    return NextResponse.json(reports);
  } catch (error) {
    console.error('Failed to fetch reports:', error);
    return NextResponse.json({ error: 'Failed to fetch reports' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      equipmentTag,
      analysisType, // 'Vibration' | 'Lube Oil' | 'Thermography'
      vibrationStatus,
      lubeOilStatus,
      thermographyStatus,
      cbmStatus, // Unified status tier (e.g. 'Good - Tier 4', 'Degraded - Tier 2')
      facility,
      system,
      tagNumber,
      cmmsNumber,
      cof,
      location,
      machineName,
      mcProtection,
      operatingContext,
      technology,
      component,
      raisedBy,
      raisedDate,
      targetDate,
      shortDescription,
      woNumber,
      conditionAssessment,
      longDescription,
      imageUrl,
      equipmentClass,
      subunit,
      maintainableItem,
      failureModeDescription,
      failureMechanismSubdivision,
      effectiveness,
    } = body;

    // Validate required fields
    if (
      !equipmentTag ||
      !facility ||
      !system ||
      !tagNumber ||
      !raisedBy ||
      !raisedDate ||
      !shortDescription ||
      !conditionAssessment ||
      !longDescription
    ) {
      return NextResponse.json({ error: 'Missing required report fields' }, { status: 400 });
    }


    // Use transaction to update equipment, history and save report
    const result = db.transaction((tx) => {
      // Fetch current equipment status
      const eqList = tx
        .select()
        .from(equipments)
        .where(eq(equipments.tag, equipmentTag))
        .all();
      
      if (eqList.length === 0) {
        throw new Error('Equipment not found');
      }
      const eqRecord = eqList[0];

      let finalVibrationStatus = eqRecord.vibrationStatus;
      let finalLubeOilStatus = eqRecord.lubeOilStatus;
      let finalThermographyStatus = eqRecord.thermographyStatus || 'Good';

      const statusToApply = cbmStatus || vibrationStatus || lubeOilStatus || thermographyStatus || 'Good - Tier 4';

      if (analysisType === 'Vibration') {
        finalVibrationStatus = statusToApply;
      } else if (analysisType === 'Lube Oil') {
        finalLubeOilStatus = statusToApply;
      } else if (analysisType === 'Thermography') {
        finalThermographyStatus = statusToApply;
      } else {
        if (vibrationStatus) finalVibrationStatus = vibrationStatus;
        if (lubeOilStatus) finalLubeOilStatus = lubeOilStatus;
        if (thermographyStatus) finalThermographyStatus = thermographyStatus;
      }

      const overallCondition = getOverallCondition(finalVibrationStatus, finalLubeOilStatus, finalThermographyStatus);
      const nowStr = new Date().toLocaleString('en-GB'); // dd/mm/yyyy, hh:mm:ss
      const nowIso = new Date().toISOString();

      const updatePayload: Record<string, string | null> = {
        vibrationStatus: finalVibrationStatus,
        lubeOilStatus: finalLubeOilStatus,
        thermographyStatus: finalThermographyStatus,
        condition: overallCondition,
        observation: conditionAssessment,
        lastUpdate: nowStr,
      };

      if (analysisType === 'Vibration') {
        updatePayload.lastVibrationUpdate = nowStr;
        updatePayload.vibrationNonCollectionReason = null;
        updatePayload.vibrationNonCollectionDate = null;
        if (!eqRecord.lubeOilNonCollectionReason) {
          updatePayload.nonCollectionReason = null;
        }
      } else if (analysisType === 'Lube Oil') {
        updatePayload.lastLubeOilUpdate = nowStr;
        updatePayload.lubeOilNonCollectionReason = null;
        updatePayload.lubeOilNonCollectionDate = null;
        if (!eqRecord.vibrationNonCollectionReason) {
          updatePayload.nonCollectionReason = null;
        }
      }

      // 1. Update equipment active status
      tx.update(equipments)
        .set(updatePayload)
        .where(eq(equipments.tag, equipmentTag))
        .run();

      // 2. Insert into equipment history
      tx.insert(equipmentHistory).values({
        equipmentTag,
        vibrationStatus: finalVibrationStatus,
        lubeOilStatus: finalLubeOilStatus,
        thermographyStatus: finalThermographyStatus,
        overallCondition,
        changedAt: nowIso,
      }).run();

      let linkedWoStatus: string | null = null;
      if (woNumber && woNumber !== 'N/A') {
        const foundWo = tx.select().from(workOrders).where(eq(workOrders.reference, woNumber)).all();
        if (foundWo.length > 0) {
          linkedWoStatus = foundWo[0].status;
        }
      }

      const caseStatusInfo = resolveCbmCaseStatus(
        overallCondition,
        linkedWoStatus,
        effectiveness
      );

      // 3. Insert into analysis reports
      const inserted = tx
        .insert(analysisReports)
        .values({
          equipmentTag,
          vibrationStatus: finalVibrationStatus,
          lubeOilStatus: finalLubeOilStatus,
          thermographyStatus: finalThermographyStatus,
          overallCondition,
          facility,
          system,
          tagNumber,
          cmmsNumber: cmmsNumber || null,
          cof: cof || null,
          location: location || null,
          machineName: machineName || null,
          mcProtection: mcProtection || null,
          operatingContext: operatingContext || null,
          technology: technology || (analysisType === 'Thermography' ? 'Thermography Analysis' : analysisType === 'Vibration' ? 'Vibration Analysis' : 'Lube Oil Analysis'),
          component: component || null,
          raisedBy,
          raisedDate,
          targetDate: targetDate || null,
          shortDescription,
          woNumber: woNumber && woNumber !== 'N/A' ? woNumber : null,
          conditionAssessment,
          longDescription,
          imageUrl: imageUrl || null,
          equipmentClass: equipmentClass || null,
          subunit: subunit || null,
          maintainableItem: maintainableItem || null,
          failureModeDescription: failureModeDescription || null,
          failureMechanismSubdivision: failureMechanismSubdivision || null,
          effectiveness: caseStatusInfo.effectiveness,
          cbmCaseStatus: 'Validated',
          createdAt: nowIso,
        })
        .returning()
        .get();

      // CBM Data Contract Rule:
      // Event ID format: FPSOYY-VA# (Vibration Analysis) or FPSOYY-LA# (Lube Oil Analysis)
      // Keeping the link: CBM stores the Event ID on its recommendation (cmmsNumber).
      const generatedEventId = formatContractEventId({
        id: inserted.id,
        facility: inserted.facility,
        technology: inserted.technology,
        raisedDate: inserted.raisedDate,
        createdAt: inserted.createdAt,
        cmmsNumber,
      });

      const updatedWithEventId = tx
        .update(analysisReports)
        .set({ cmmsNumber: generatedEventId })
        .where(eq(analysisReports.id, inserted.id))
        .returning()
        .get();

      return updatedWithEventId;
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('Failed to create report:', error);
    return NextResponse.json({ error: 'Failed to create report' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const { id, imageUrl, effectiveness, woNumber, cbmCaseStatus } = body;
    if (!id) {
      return NextResponse.json({ error: 'Missing report id' }, { status: 400 });
    }

    const currentReports = await db
      .select()
      .from(analysisReports)
      .where(eq(analysisReports.id, Number(id)))
      .all();

    if (currentReports.length === 0) {
      return NextResponse.json({ error: 'Report not found' }, { status: 404 });
    }
    const currentReport = currentReports[0];

    const updateData: Record<string, string | null> = {};

    if ('imageUrl' in body) {
      updateData.imageUrl = imageUrl || null;
    }
    if ('raisedBy' in body && typeof body.raisedBy === 'string') {
      updateData.raisedBy = body.raisedBy;
    }
    if ('targetDate' in body) {
      updateData.targetDate = body.targetDate || null;
    }
    if ('longDescription' in body && typeof body.longDescription === 'string') {
      updateData.longDescription = body.longDescription;
    }
    if ('cof' in body && typeof body.cof === 'string') {
      updateData.cof = body.cof;
    }
    if ('cbmCaseStatus' in body && typeof body.cbmCaseStatus === 'string') {
      updateData.cbmCaseStatus = body.cbmCaseStatus;
    }

    const hasWoUpdate = 'woNumber' in body;
    const hasEffectivenessUpdate = 'effectiveness' in body;
    const hasCaseStatusUpdate = 'cbmCaseStatus' in body;

    if (hasWoUpdate || hasEffectivenessUpdate) {
      const targetWoNumber = hasWoUpdate 
        ? (woNumber && woNumber !== 'N/A' ? woNumber : null) 
        : currentReport.woNumber;
      
      // If user is explicitly updating effectiveness, use that value;
      // If only the Work Order is being changed/linked, reset effectiveness to 'Pending Assessment'
      // so that linking a Completed WO moves the case to 'Awaiting Feedback' (never auto-closing).
      const targetEffectiveness = hasEffectivenessUpdate 
        ? effectiveness 
        : hasWoUpdate 
        ? 'Pending Assessment' 
        : currentReport.effectiveness;

      let targetWoStatus: string | null = null;
      if (targetWoNumber) {
        const foundWo = await db
          .select()
          .from(workOrders)
          .where(eq(workOrders.reference, targetWoNumber))
          .all();
        if (foundWo.length > 0) {
          targetWoStatus = foundWo[0].status;
        }
      }

      const caseStatusInfo = resolveCbmCaseStatus(
        currentReport.overallCondition,
        targetWoStatus,
        targetEffectiveness
      );

      if (hasWoUpdate) {
        updateData.woNumber = targetWoNumber;
      }
      updateData.effectiveness = caseStatusInfo.effectiveness;
      if (!hasCaseStatusUpdate) {
        updateData.cbmCaseStatus = caseStatusInfo.cbmCaseStatus;
      }
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: 'No fields provided to update' }, { status: 400 });
    }

    const updated = await db
      .update(analysisReports)
      .set(updateData)
      .where(eq(analysisReports.id, Number(id)))
      .returning();

    return NextResponse.json(updated[0]);
  } catch (error) {
    console.error('Failed to update report:', error);
    return NextResponse.json({ error: 'Failed to update report' }, { status: 500 });
  }
}

export const dynamic = 'force-dynamic';
