export interface CbmSupportingImageContract {
  fileExternalId: string;
  caption: string;
}

export interface CbmEventContractPayload {
  sourceApplicationId: 'SRC-0002';
  sourceEventId: string; // e.g. "CBM-2026-000457"
  eventType: 'ETY-CBM-0001' | 'ETY-CBM-0002';
  occurredAt: string; // ISO string from Raised Date
  reportedBy: string; // Raised by, defaults to "CBM"
  validationIndicator: 'VALNR-0002';
  eventDescription: string; // Short Description
  suggestedTierLevel: 'Tier 1' | 'Tier 2' | 'Tier 3' | 'Tier 4';
  dueDate?: string; // ISO string from Target Date
  context: {
    equipmentRef: string; // Equipment Tag
    assetRef: string; // e.g. "FPSO-UNY"
    systemRef?: string; // e.g. "AUX-FW-COOLING"
    lodRef: 'LOD 1';
  };
  sourceData: {
    cbmRecommendationId: string; // e.g. "CBM-REC-000457"
    recommendation: string; // Long Description
    severity: 'LOW' | 'MEDIUM' | 'HIGH'; // Criticality — not the Tier
    component: string;
    failureModeDescription: string;
    failureMechanismSubdivision: string;
    supportingImages?: CbmSupportingImageContract[];
  };
}

export interface CbmEventContractResponse extends CbmEventContractPayload {
  eventId: string; // FPSOYY-VA# or FPSOYY-LA# (e.g. "UNY26-VA1")
  submittedAt: string;
  status: string; // "VALIDATED" on creation
  processingConfigurationRef: {
    profileId: 'cbm-analysis-recommendation';
    version: 1;
  };
}

/**
 * Formats the Event ID according to the CBM Data Contract rule:
 * FPSOYY-VA# (Vibration Analysis) or FPSOYY-LA# (Lube Oil Analysis)
 */
export function formatContractEventId(params: {
  id: number;
  facility?: string | null;
  technology?: string | null;
  raisedDate?: string | null;
  createdAt?: string | null;
  cmmsNumber?: string | null;
}): string {
  // If already stored in FPSOYY-VA# or FPSOYY-LA# format, return it
  if (
    params.cmmsNumber &&
    /^[A-Z]{3}\d{2}-(VA|LA)\d+$/i.test(params.cmmsNumber.trim())
  ) {
    return params.cmmsNumber.trim().toUpperCase();
  }

  const fpsoClean =
    (params.facility || 'UNY')
      .replace(/^FPSO[\s-]*/i, '')
      .trim()
      .toUpperCase()
      .slice(0, 3) || 'UNY';

  const dateSource = params.raisedDate || params.createdAt || '';
  const yearMatch = dateSource.match(/^(\d{4})/);
  const yy = yearMatch ? yearMatch[1].slice(2, 4) : '26';

  const tech = (params.technology || '').toLowerCase();
  const isLubeOil =
    tech.includes('lube') || tech.includes('oil') || tech.includes('la');
  const techPrefix = isLubeOil ? 'LA' : 'VA';

  return `${fpsoClean}${yy}-${techPrefix}${params.id}`;
}

export function mapTechnologyToEventTypeCode(
  technology?: string | null
): 'ETY-CBM-0001' | 'ETY-CBM-0002' {
  const tech = (technology || '').toLowerCase();
  if (tech.includes('lube') || tech.includes('oil')) {
    return 'ETY-CBM-0002';
  }
  return 'ETY-CBM-0001';
}

export function mapEventTypeCodeToLabel(codeOrTech?: string | null): string {
  if (!codeOrTech) return 'Vibration Analysis';
  if (codeOrTech === 'ETY-CBM-0002') return 'Lube Oil Analysis';
  if (codeOrTech === 'ETY-CBM-0001') return 'Vibration Analysis';
  const lower = codeOrTech.toLowerCase();
  if (lower.includes('lube') || lower.includes('oil')) return 'Lube Oil Analysis';
  return 'Vibration Analysis';
}

export function mapConditionToSuggestedTierLevel(
  condition?: string | null
): 'Tier 1' | 'Tier 2' | 'Tier 3' | 'Tier 4' {
  const c = (condition || '').toUpperCase();
  if (c.includes('TIER 1') || c.includes('CRITICAL') || c.includes('T1')) {
    return 'Tier 1';
  }
  if (c.includes('TIER 2') || c.includes('DEGRADED') || c.includes('T2')) {
    return 'Tier 2';
  }
  if (c.includes('TIER 3') || c.includes('T3')) {
    return 'Tier 3';
  }
  return 'Tier 4';
}

export function mapCriticalityToSeverity(
  criticality?: string | null
): 'LOW' | 'MEDIUM' | 'HIGH' {
  const c = (criticality || '').toUpperCase();
  if (c.includes('HIGH') || c.includes('CRITICAL') || c.includes('SECE')) {
    return 'HIGH';
  }
  if (c.includes('LOW')) {
    return 'LOW';
  }
  return 'MEDIUM';
}

export function formatSystemRefCode(system?: string | null): string {
  if (!system) return 'OIL-AND-PROCESS';
  return system
    .trim()
    .toUpperCase()
    .replace(/&/g, 'AND')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function formatAssetRefCode(facility?: string | null): string {
  const trigram =
    (facility || 'UNY')
      .replace(/^FPSO[\s-]*/i, '')
      .trim()
      .toUpperCase()
      .slice(0, 3) || 'UNY';
  return `FPSO-${trigram}`;
}

export function buildCbmEventContract(report: {
  id: number;
  equipmentTag: string;
  facility?: string | null;
  system?: string | null;
  cmmsNumber?: string | null;
  cof?: string | null;
  technology?: string | null;
  component?: string | null;
  raisedBy?: string | null;
  raisedDate?: string | null;
  targetDate?: string | null;
  shortDescription?: string | null;
  longDescription?: string | null;
  vibrationStatus?: string | null;
  lubeOilStatus?: string | null;
  overallCondition?: string | null;
  failureModeDescription?: string | null;
  failureMechanismSubdivision?: string | null;
  imageUrl?: string | null;
  cbmCaseStatus?: string | null;
  createdAt?: string | null;
}): CbmEventContractResponse {
  const paddedId = String(report.id).padStart(6, '0');
  const recId = `CBM-REC-${paddedId}`;
  const yearStr =
    (report.raisedDate || report.createdAt || '2026').slice(0, 4) || '2026';
  const sourceEventId = `CBM-${yearStr}-${paddedId}`;
  const eventType = mapTechnologyToEventTypeCode(report.technology);

  const conditionSource =
    eventType === 'ETY-CBM-0002'
      ? report.lubeOilStatus || report.overallCondition
      : report.vibrationStatus || report.overallCondition;

  const suggestedTierLevel = mapConditionToSuggestedTierLevel(conditionSource);
  const severity = mapCriticalityToSeverity(report.cof);

  const occurredAtIso = report.raisedDate
    ? report.raisedDate.includes('T')
      ? report.raisedDate
      : `${report.raisedDate}T09:10:00Z`
    : report.createdAt || new Date().toISOString();

  const dueDateIso = report.targetDate
    ? report.targetDate.includes('T')
      ? report.targetDate
      : `${report.targetDate}T17:00:00Z`
    : undefined;

  const eventId = formatContractEventId({
    id: report.id,
    facility: report.facility,
    technology: report.technology,
    raisedDate: report.raisedDate,
    createdAt: report.createdAt,
    cmmsNumber: report.cmmsNumber,
  });

  const supportingImages: CbmSupportingImageContract[] = report.imageUrl
    ? [
        {
          fileExternalId: `${recId.toLowerCase()}-spectrum-1`,
          caption:
            eventType === 'ETY-CBM-0002'
              ? 'Lube oil analysis evidence'
              : 'Vibration spectrum',
        },
      ]
    : [];

  return {
    sourceApplicationId: 'SRC-0002',
    sourceEventId,
    eventType,
    occurredAt: occurredAtIso,
    reportedBy: report.raisedBy || 'CBM',
    validationIndicator: 'VALNR-0002',
    eventDescription: report.shortDescription || 'Cavitation',
    suggestedTierLevel,
    ...(dueDateIso ? { dueDate: dueDateIso } : {}),
    context: {
      equipmentRef: report.equipmentTag,
      assetRef: formatAssetRefCode(report.facility),
      systemRef: formatSystemRefCode(report.system),
      lodRef: 'LOD 1',
    },
    sourceData: {
      cbmRecommendationId: recId,
      recommendation:
        report.longDescription ||
        'Inspect impeller and suction line; check NPSH margin.',
      severity,
      component: report.component || 'Main Assembly',
      failureModeDescription:
        report.failureModeDescription || 'NOI - Abnormal Noise',
      failureMechanismSubdivision:
        report.failureMechanismSubdivision || 'Material Failure - Cavitation',
      ...(supportingImages.length > 0 ? { supportingImages } : {}),
    },
    eventId,
    submittedAt: report.createdAt || occurredAtIso,
    status: (report.cbmCaseStatus || 'VALIDATED').toUpperCase(),
    processingConfigurationRef: {
      profileId: 'cbm-analysis-recommendation',
      version: 1,
    },
  };
}

