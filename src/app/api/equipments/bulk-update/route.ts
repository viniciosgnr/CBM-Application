import { NextResponse } from 'next/server';
import { db } from '@/db';
import { equipments, equipmentHistory } from '@/db/schema';
import { inArray } from 'drizzle-orm';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { tags, technology = 'Vibration' } = body;

    if (!Array.isArray(tags) || tags.length === 0) {
      return NextResponse.json({ error: 'Nenhuma tag de equipamento fornecida' }, { status: 400 });
    }

    const nowStr = new Date().toLocaleString('en-GB'); // dd/mm/yyyy, hh:mm:ss
    const nowIso = new Date().toISOString();

    const setPayload =
      technology === 'Lub Oil'
        ? {
            lastUpdate: nowStr,
            lastLubeOilUpdate: nowStr,
            lubeOilStatus: 'Good - Tier 4',
            lubeOilNonCollectionReason: null,
            lubeOilNonCollectionDate: null,
          }
        : {
            lastUpdate: nowStr,
            lastVibrationUpdate: nowStr,
            vibrationStatus: 'Good - Tier 4',
            vibrationNonCollectionReason: null,
            vibrationNonCollectionDate: null,
          };

    // Atualiza os equipamentos selecionados especificamente na tecnologia escolhida mantendo Good - Tier 4
    await db
      .update(equipments)
      .set(setPayload)
      .where(inArray(equipments.tag, tags));

    // Insere registros no histórico para auditoria
    const historyEntries = tags.map((tag) => ({
      equipmentTag: tag,
      vibrationStatus: 'Good - Tier 4',
      lubeOilStatus: 'Good - Tier 4',
      thermographyStatus: 'Good',
      overallCondition: 'Good - Tier 4',
      changedAt: nowIso,
    }));

    await db.insert(equipmentHistory).values(historyEntries);

    return NextResponse.json({
      success: true,
      updatedCount: tags.length,
      updatedDate: nowStr,
      technology,
    });
  } catch (error) {
    console.error('Failed to perform bulk update:', error);
    return NextResponse.json({ error: 'Falha ao realizar atualização em batelada' }, { status: 500 });
  }
}

export const dynamic = 'force-dynamic';
