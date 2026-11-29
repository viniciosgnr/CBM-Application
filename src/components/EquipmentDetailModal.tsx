'use client';

import React, { useState, useEffect } from 'react';
import { X, Maximize2, Minimize2 } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
} from 'recharts';
import {
  getWorstTechniqueStatus,
  calculateEquipmentCbmRisk,
  formatEquipmentClass,
} from '@/utils/riskMatrix';

export const NON_COLLECTION_REASONS = [
  'Not collected',
  'Awaiting Maintenance',
  'No Safe Access',
  'No Data Collector',
  'Incomplete Data',
  'Poor Quality Data',
  'Not Configured',
  'Operational Constraints',
  'On Standby',
  'Process Not Running',
  'No Reason',
] as const;

export type NonCollectionReason = (typeof NON_COLLECTION_REASONS)[number];

export interface Equipment {
  id: number;
  tag: string;
  fpso: string;
  name: string;
  class: string;
  system: string;
  criticality: string;
  objectType: string;
  condition: string;
  vibrationStatus: string;
  lubeOilStatus: string;
  lastUpdate: string;
  observation?: string | null;
  frequency?: string | null;
  vibrationFrequency?: string | null;
  lubeOilFrequency?: string | null;
  lastVibrationUpdate?: string | null;
  lastLubeOilUpdate?: string | null;
  collectionMethod?: string | null;
  vibrationNonCollectionReason?: string | null;
  lubeOilNonCollectionReason?: string | null;
  vibrationNonCollectionDate?: string | null;
  lubeOilNonCollectionDate?: string | null;
  nonCollectionReason?: string | null;
}

export interface HistoryEntry {
  id: number;
  equipmentTag: string;
  vibrationStatus: string;
  lubeOilStatus: string;
  overallCondition: string;
  changedAt: string;
}

export interface NonCollectionReasonUpdatePayload {
  technology: 'Vibration' | 'Lub Oil';
  reason: string;
  date: string;
}

interface EquipmentDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipment: Equipment | null;
  history?: HistoryEntry[];
  onLogNewAnalysis?: () => void;
  onUpdateNonCollectionReason?: (
    payload: NonCollectionReasonUpdatePayload
  ) => Promise<void> | void;
}

const CHART_VALUE_MAP: Record<string, number> = {
  'Good - Tier 4': 4,
  'Good - Tier 3': 3,
  'Degraded - Tier 2': 2,
  'Critical - Tier 1': 1,
  'Good': 4,
  'Degraded': 2,
  'Critical': 1,
  'Machine Off': 0,
};

function formatFrequencyBadge(freq?: string | null, defaultDays = 24): string {
  if (!freq) return `${defaultDays} days`;
  if (/\d+/.test(freq)) {
    const num = freq.match(/\d+/)?.[0];
    return `${num} days`;
  }
  return `${defaultDays} days`;
}

function getFrequencyDays(frequency?: string | null, defaultDays = 30): number {
  if (!frequency) return defaultDays;
  const numMatch = frequency.match(/\d+/);
  if (numMatch) return parseInt(numMatch[0], 10);
  return defaultDays;
}

function parseDate(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const clean = dateStr.split(',')[0].trim();
  const parts = clean.split('/');
  if (parts.length === 3) {
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const year = parseInt(parts[2], 10);
    if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
      return new Date(year, month, day);
    }
  }
  const iso = new Date(dateStr);
  return isNaN(iso.getTime()) ? null : iso;
}

function calculateNextPlannedDate(
  lastUpdateStr?: string | null,
  frequency?: string | null,
  defaultDays = 30
): { plannedDateStr: string; isOverdue: boolean } {
  const lastDate = parseDate(lastUpdateStr) || new Date(2026, 7, 8);
  const freqDays = getFrequencyDays(frequency, defaultDays);
  const plannedDate = new Date(lastDate);
  plannedDate.setDate(plannedDate.getDate() + freqDays);

  const day = String(plannedDate.getDate()).padStart(2, '0');
  const month = String(plannedDate.getMonth() + 1).padStart(2, '0');
  const year = plannedDate.getFullYear();
  const plannedDateStr = `${day}/${month}/${year}`;

  const today = new Date();
  const planned = new Date(plannedDate.getFullYear(), plannedDate.getMonth(), plannedDate.getDate());
  const ref = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const isOverdue = planned.getTime() < ref.getTime();

  return { plannedDateStr, isOverdue };
}

// Format status to standardized CBM badge (matching dropdown: 'Good - Tier 4', 'Degraded - Tier 2', etc.)
function formatTierBadge(status?: string | null): { text: string; bgClass: string; textClass: string } {
  if (!status) return { text: 'Good - Tier 4', bgClass: 'bg-[#10b981]', textClass: 'text-black font-semibold' };
  
  if (status.includes('Critical') || status.includes('Tier 1')) {
    return { text: 'Critical - Tier 1', bgClass: 'bg-[#ff5a5f]', textClass: 'text-black font-semibold' };
  }
  if (status.includes('Degraded') || status.includes('Tier 2') || status.includes('Warning')) {
    return { text: 'Degraded - Tier 2', bgClass: 'bg-[#f59e0b]', textClass: 'text-black font-semibold' };
  }
  if (status.includes('Tier 3')) {
    return { text: 'Good - Tier 3', bgClass: 'bg-[#ffd000]', textClass: 'text-black font-semibold' };
  }
  return { text: 'Good - Tier 4', bgClass: 'bg-[#10b981]', textClass: 'text-black font-semibold' };
}

interface CustomYAxisTickProps {
  x?: number;
  y?: number;
  payload?: {
    value?: number;
  };
}

// Custom Y-Axis Tick matching SLB CBM standard labels
const CustomYAxisTick = ({ x = 0, y = 0, payload }: CustomYAxisTickProps) => {
  let color = '#94a3b8';
  let text = '';

  switch (payload?.value) {
    case 4:
      color = '#94a3b8';
      text = 'Good - Tier 4';
      break;
    case 3:
      color = '#94a3b8';
      text = 'Good - Tier 3';
      break;
    case 2:
      color = '#94a3b8';
      text = 'Degraded - Tier 2';
      break;
    case 1:
      color = '#94a3b8';
      text = 'Critical - Tier 1';
      break;
    default:
      text = '';
  }

  return (
    <text x={x} y={y + 3} textAnchor="end" fill={color} fontSize={9} fontWeight={500}>
      {text}
    </text>
  );
};

// Tooltip matching SLB Side Drawer style
interface TooltipPayloadEntry {
  name: string;
  payload: {
    name: string;
    overallLabel: string;
    vibrationLabel: string;
    lubeOilLabel: string;
  };
}

const CustomTooltip = ({ active, payload }: { active?: boolean; payload?: TooltipPayloadEntry[] }) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;

    return (
      <div className="bg-[#121929] border border-[#222e47] p-2.5 rounded-lg shadow-2xl text-[11px] text-[#cbd5e1] flex flex-col gap-1.5 min-w-[190px]">
        <p className="font-bold text-[#f8fafc] text-xs pb-1 border-b border-[#222e47]">
          {data.name}
        </p>
        <p className="flex items-center justify-between gap-3 text-xs">
          <span className="flex items-center gap-1.5 text-[#94a3b8]">
            <span className="w-2 h-2 rounded-full bg-[#a855f7]" />
            Vibration Status:
          </span>
          <span className="font-semibold text-[#c084fc]">
            {data.vibrationLabel}
          </span>
        </p>
        <p className="flex items-center justify-between gap-3 text-xs">
          <span className="flex items-center gap-1.5 text-[#94a3b8]">
            <span className="w-2 h-2 rounded-full bg-[#f59e0b]" />
            Lube Oil Status:
          </span>
          <span className="font-semibold text-[#fbbf24]">
            {data.lubeOilLabel}
          </span>
        </p>
      </div>
    );
  }
  return null;
};

export default function EquipmentDetailModal({
  isOpen,
  onClose,
  equipment,
  history = [],
  onLogNewAnalysis,
  onUpdateNonCollectionReason,
}: EquipmentDetailModalProps) {
  const [mounted, setMounted] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [reasonModalOpen, setReasonModalOpen] = useState(false);
  const [isSavingReason, setIsSavingReason] = useState(false);
  const [isReasonSaved, setIsReasonSaved] = useState(false);
  const [reasonTech, setReasonTech] = useState<'Vibration' | 'Lub Oil'>('Vibration');
  const [reasonValue, setReasonValue] = useState<string>('Not collected');
  const [reasonDate, setReasonDate] = useState<string>(() =>
    new Date().toISOString().split('T')[0]
  );

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!equipment) return;
    const vDate = equipment.lastVibrationUpdate || equipment.lastUpdate;
    const oDate = equipment.lastLubeOilUpdate || equipment.lastUpdate;
    const vFreq = formatFrequencyBadge(equipment.vibrationFrequency, 24);
    const oFreq = formatFrequencyBadge(equipment.lubeOilFrequency, 84);
    const vNext = calculateNextPlannedDate(vDate, vFreq, 24);
    const oNext = calculateNextPlannedDate(oDate, oFreq, 84);

    const defaultTech: 'Vibration' | 'Lub Oil' = vNext.isOverdue
      ? 'Vibration'
      : oNext.isOverdue
      ? 'Lub Oil'
      : 'Vibration';
    setReasonTech(defaultTech);

    const savedReason =
      defaultTech === 'Vibration'
        ? (equipment.vibrationNonCollectionDate &&
            equipment.vibrationNonCollectionReason) ||
          'Not collected'
        : (equipment.lubeOilNonCollectionDate &&
            equipment.lubeOilNonCollectionReason) ||
          'Not collected';
    setReasonValue(savedReason);

    const savedDate =
      defaultTech === 'Vibration'
        ? equipment.vibrationNonCollectionDate
        : equipment.lubeOilNonCollectionDate;
    setReasonDate(savedDate || new Date().toISOString().split('T')[0]);
    setIsReasonSaved(false);
    setReasonModalOpen(false);
  }, [equipment?.tag]);

  const handleTechSelectChange = (newTech: 'Vibration' | 'Lub Oil') => {
    setReasonTech(newTech);
    if (!equipment) return;
    const savedReason =
      newTech === 'Vibration'
        ? (equipment.vibrationNonCollectionDate &&
            equipment.vibrationNonCollectionReason) ||
          'Not collected'
        : (equipment.lubeOilNonCollectionDate &&
            equipment.lubeOilNonCollectionReason) ||
          'Not collected';
    setReasonValue(savedReason);

    const savedDate =
      newTech === 'Vibration'
        ? equipment.vibrationNonCollectionDate
        : equipment.lubeOilNonCollectionDate;
    setReasonDate(savedDate || new Date().toISOString().split('T')[0]);
    setIsReasonSaved(false);
  };

  const handleConfirmReason = async () => {
    if (!onUpdateNonCollectionReason) return;
    setIsSavingReason(true);
    setIsReasonSaved(false);
    try {
      await onUpdateNonCollectionReason({
        technology: reasonTech,
        reason: reasonValue,
        date: reasonDate,
      });
      setIsReasonSaved(true);
      setTimeout(() => {
        setIsReasonSaved(false);
        setReasonModalOpen(false);
      }, 600);
    } finally {
      setIsSavingReason(false);
    }
  };

  if (!isOpen || !equipment) return null;

  const modalOverallCondition = getWorstTechniqueStatus(
    equipment.vibrationStatus,
    equipment.lubeOilStatus,
    equipment.condition
  );
  const eqCbmRisk = calculateEquipmentCbmRisk(equipment);

  const vibDate = equipment.lastVibrationUpdate || equipment.lastUpdate;
  const oilDate = equipment.lastLubeOilUpdate || equipment.lastUpdate;
  const vibFreq = formatFrequencyBadge(equipment.vibrationFrequency, 24);
  const oilFreq = formatFrequencyBadge(equipment.lubeOilFrequency, 84);

  const vibNext = calculateNextPlannedDate(vibDate, vibFreq, 24);
  const oilNext = calculateNextPlannedDate(oilDate, oilFreq, 84);

  const vibLastDateStr = vibDate ? vibDate.split(',')[0] : '08/09/2026';
  const oilLastDateStr = oilDate ? oilDate.split(',')[0] : '08/09/2026';

  const formatNonCollectionDate = (dateStr?: string | null) => {
    if (!dateStr) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [y, m, d] = dateStr.split('-');
      return `${d}/${m}/${y}`;
    }
    return dateStr.split(',')[0];
  };

  const overallBadge = formatTierBadge(modalOverallCondition);
  const vibBadge = formatTierBadge(equipment.vibrationStatus);
  const oilBadge = formatTierBadge(equipment.lubeOilStatus);

  const formatStatusText = (status?: string | null) => {
    if (!status) return 'Good - Tier 4';
    if (status.includes(' - Tier ')) return status;
    if (status.includes('Tier 1') || status.includes('Critical')) return 'Critical - Tier 1';
    if (status.includes('Tier 2') || status.includes('Degraded') || status.includes('Warning')) return 'Degraded - Tier 2';
    if (status.includes('Tier 3')) return 'Good - Tier 3';
    if (status.includes('Tier 4') || status.includes('Good')) return 'Good - Tier 4';
    return status;
  };

  const getChartData = () => {
    if (!history || history.length === 0) {
      return [
        { name: '14 May', vibration: 4, vibrationLabel: 'Good - Tier 4', lubeOil: 4, lubeOilLabel: 'Good - Tier 4' },
        { name: '28 Jun', vibration: 3, vibrationLabel: 'Good - Tier 3', lubeOil: 4, lubeOilLabel: 'Good - Tier 4' },
        { name: '8 Sept', vibration: 1, vibrationLabel: 'Critical - Tier 1', lubeOil: 1, lubeOilLabel: 'Critical - Tier 1' },
      ];
    }

    return [...history].reverse().map((h) => {
      const date = new Date(h.changedAt);
      const label = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

      const overallStr = formatStatusText(h.overallCondition);
      const vibrationStr = formatStatusText(h.vibrationStatus);
      const lubeStr = formatStatusText(h.lubeOilStatus);

      return {
        name: label,
        overall: CHART_VALUE_MAP[overallStr] ?? 4,
        overallLabel: overallStr,
        vibration: CHART_VALUE_MAP[vibrationStr] ?? 4,
        vibrationLabel: vibrationStr,
        lubeOil: CHART_VALUE_MAP[lubeStr] ?? 4,
        lubeOilLabel: lubeStr,
      };
    });
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[998] flex justify-end animate-fadeIn">
      {/* Click outside to close backdrop */}
      <div className="flex-1" onClick={onClose} />

      {/* SLB Side Drawer Panel */}
      <aside
        data-testid="equipment-detail-drawer"
        className={`bg-[#0c1220] border-l border-[#1a233a] h-full h-screen shadow-2xl relative flex flex-col justify-between transition-all duration-300 ease-in-out z-10 ${
          isExpanded ? 'w-full max-w-[760px]' : 'w-full max-w-[490px]'
        }`}
      >
        {/* Scrollable Container */}
        <div className="overflow-y-auto flex-1 p-6 text-left">
          {/* Top Actions: Maximize / Minimize + Close X */}
          <div className="flex items-center justify-end gap-2 mb-2">
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="text-[#94a3b8] hover:text-[#f8fafc] p-1.5 rounded-md hover:bg-[#19233c] transition-colors cursor-pointer"
              title={isExpanded ? 'Collapse drawer' : 'Expand drawer'}
            >
              {isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button
              onClick={onClose}
              className="text-[#94a3b8] hover:text-[#f8fafc] p-1.5 rounded-md hover:bg-[#19233c] transition-colors cursor-pointer"
              title="Close drawer"
            >
              <X size={18} />
            </button>
          </div>

          {/* Drawer Title */}
          <div className="mb-5">
            <h2 className="text-base font-bold text-[#f8fafc] tracking-wide">
              {equipment.tag} {equipment.name}
            </h2>
          </div>

          {/* Metadata Grid (Overall Status, Equipment Class, Latest Observation, Risk Indicators) */}
          <div className="flex flex-col gap-3 py-3 border-y border-[#18233a] text-xs">
            {/* Overall Status */}
            <div className="grid grid-cols-[140px_1fr] items-center gap-2">
              <span className="text-[#8a94a6] font-medium">Overall Status</span>
              <div>
                <span
                  className={`inline-block px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wide ${overallBadge.bgClass} ${overallBadge.textClass}`}
                >
                  {overallBadge.text}
                </span>
              </div>
            </div>

            {/* Equipment Class */}
            <div className="grid grid-cols-[140px_1fr] items-start gap-2">
              <span className="text-[#8a94a6] font-medium">Equipment Class</span>
              <span className="text-[#f1f5f9] font-medium">
                {equipment.class ? `${formatEquipmentClass(equipment.class)} - ` : ''}
                {equipment.name}
              </span>
            </div>

            {/* Latest Observation */}
            <div className="grid grid-cols-[140px_1fr] items-start gap-2">
              <span className="text-[#8a94a6] font-medium">Latest Observation</span>
              <p className="text-[#f1f5f9] leading-relaxed">
                {equipment.observation || 'High vibration amplitude and particle contamination detected.'}
              </p>
            </div>

            {/* CBM Scores */}
            <div className="grid grid-cols-[140px_1fr] items-center gap-2 pt-1 border-t border-[#18233a]/60">
              <span className="text-[#8a94a6] font-medium">CBM Scores</span>
              <div className="flex items-center gap-2">
                <span
                  className="bg-[#141b2d] border border-[#23314f] text-[10px] font-semibold px-2 py-0.5 rounded"
                  title={`CBM Condition Score: ${eqCbmRisk.faultRisk}/12`}
                >
                  <span className="text-[#8a94a6]">Condition: </span>
                  <span style={{ color: eqCbmRisk.faultColorHex }} className="font-bold">
                    {eqCbmRisk.faultRisk}/12
                  </span>
                </span>

                <span
                  className="bg-[#141b2d] border border-[#23314f] text-[10px] font-semibold px-2 py-0.5 rounded"
                  title={`PM Compliance Score: ${eqCbmRisk.complianceRisk}/15`}
                >
                  <span className="text-[#8a94a6]">Compliance: </span>
                  <span style={{ color: eqCbmRisk.complianceResult.colorHex }} className="font-bold">
                    {eqCbmRisk.complianceRisk}/15
                  </span>
                </span>

                <span
                  className="bg-[#141b2d] border border-[#23314f] text-[10px] font-semibold px-2 py-0.5 rounded"
                  title={`Overall CBM Score: ${eqCbmRisk.totalRisk}/15`}
                >
                  <span className="text-[#8a94a6]">Overall: </span>
                  <span style={{ color: eqCbmRisk.totalColorHex }} className="font-bold">
                    {eqCbmRisk.totalRisk}/15
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* Techniques Section (Vibration & Lube Oil Analysis) */}
          <div className="grid grid-cols-1 md:grid-cols-2 border-y border-[#1c253b] my-4 divide-y md:divide-y-0 md:divide-x divide-[#1c253b]">
            {/* Vibration Analysis Column */}
            <div className="py-3 md:pr-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#f8fafc] font-bold text-[13px] tracking-wide">
                  Vibration Analysis
                </span>
                <span className="bg-[#242f48] text-[#94a3b8] text-[10px] font-medium rounded px-2 py-0.5 shrink-0">
                  {vibFreq}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                <div>
                  <span className="text-[#8a94a6] text-[11px] block mb-1">Tier:</span>
                  <span
                    className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${vibBadge.bgClass} ${vibBadge.textClass}`}
                  >
                    {vibBadge.text}
                  </span>
                </div>
                <div>
                  <span className="text-[#8a94a6] text-[11px] block mb-1">Last:</span>
                  <span className="text-[#f8fafc] text-xs font-normal">
                    {vibLastDateStr}
                  </span>
                </div>
                <div>
                  <span className="text-[#8a94a6] text-[11px] block mb-1">Next:</span>
                  <span className={`text-xs ${vibNext.isOverdue ? 'text-[#ff5a5f] font-semibold' : 'text-[#f8fafc] font-normal'}`}>
                    {vibNext.plannedDateStr}
                  </span>
                </div>
              </div>

              {equipment.vibrationNonCollectionReason &&
                equipment.vibrationNonCollectionDate && (
                  <div className="mt-1.5 pt-2 border-t border-[#1c253b]/80 flex items-center justify-between gap-2 text-[11px] animate-fadeIn">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[#8a94a6] shrink-0">
                        Non-collection:
                      </span>
                      <span
                        className="text-[#fbbf24] font-semibold truncate"
                        title={equipment.vibrationNonCollectionReason}
                      >
                        {equipment.vibrationNonCollectionReason}
                      </span>
                    </div>
                    <span className="text-[#94a3b8] font-mono text-[10px] shrink-0">
                      {formatNonCollectionDate(
                        equipment.vibrationNonCollectionDate
                      )}
                    </span>
                  </div>
                )}
            </div>

            {/* Lube Oil Analysis Column */}
            <div className="py-3 md:pl-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#f8fafc] font-bold text-[13px] tracking-wide">
                  Lube Oil Analysis
                </span>
                <span className="bg-[#242f48] text-[#94a3b8] text-[10px] font-medium rounded px-2 py-0.5 shrink-0">
                  {oilFreq}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                <div>
                  <span className="text-[#8a94a6] text-[11px] block mb-1">Tier:</span>
                  <span
                    className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${oilBadge.bgClass} ${oilBadge.textClass}`}
                  >
                    {oilBadge.text}
                  </span>
                </div>
                <div>
                  <span className="text-[#8a94a6] text-[11px] block mb-1">Last:</span>
                  <span className="text-[#f8fafc] text-xs font-normal">
                    {oilLastDateStr}
                  </span>
                </div>
                <div>
                  <span className="text-[#8a94a6] text-[11px] block mb-1">Next:</span>
                  <span className={`text-xs ${oilNext.isOverdue ? 'text-[#ff5a5f] font-semibold' : 'text-[#f8fafc] font-normal'}`}>
                    {oilNext.plannedDateStr}
                  </span>
                </div>
              </div>

              {equipment.lubeOilNonCollectionReason &&
                equipment.lubeOilNonCollectionDate && (
                  <div className="mt-1.5 pt-2 border-t border-[#1c253b]/80 flex items-center justify-between gap-2 text-[11px] animate-fadeIn">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[#8a94a6] shrink-0">
                        Non-collection:
                      </span>
                      <span
                        className="text-[#fbbf24] font-semibold truncate"
                        title={equipment.lubeOilNonCollectionReason}
                      >
                        {equipment.lubeOilNonCollectionReason}
                      </span>
                    </div>
                    <span className="text-[#94a3b8] font-mono text-[10px] shrink-0">
                      {formatNonCollectionDate(
                        equipment.lubeOilNonCollectionDate
                      )}
                    </span>
                  </div>
                )}
            </div>
          </div>

          {/* Historical Condition Trend */}
          <div className="my-5">
            <h4 className="text-xs font-bold text-[#f8fafc] mb-4">
              Historical condition trend
            </h4>

            {mounted ? (
              <ResponsiveContainer width="100%" height={230}>
                <LineChart data={getChartData()} margin={{ top: 10, right: 15, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1c253b" vertical={false} opacity={0.6} />
                  <XAxis
                    dataKey="name"
                    stroke="#64748b"
                    fontSize={10}
                    tickLine={false}
                    axisLine={{ stroke: '#1c253b', strokeWidth: 1 }}
                  />
                  <YAxis
                    stroke="#64748b"
                    fontSize={9}
                    axisLine={false}
                    tickLine={false}
                    width={95}
                    domain={[0.5, 4.3]}
                    ticks={[1, 2, 3, 4]}
                    tick={<CustomYAxisTick />}
                  />
                  <RechartsTooltip content={<CustomTooltip />} />

                  {/* Vibration Trend: Purple Dashed with Solid Dots */}
                  <Line
                    name="Vibration Status"
                    type="monotone"
                    dataKey="vibration"
                    stroke="#a855f7"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 4, fill: '#a855f7', strokeWidth: 0 }}
                    activeDot={{ r: 6 }}
                  />

                  {/* Lube Oil Trend: Amber/Orange Dashed with Solid Dots */}
                  <Line
                    name="Lube Oil Status"
                    type="monotone"
                    dataKey="lubeOil"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    strokeDasharray="2 2"
                    dot={{ r: 4, fill: '#f59e0b', strokeWidth: 0 }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[230px] flex items-center justify-center text-[#64748b] text-xs">
                Loading trend...
              </div>
            )}
          </div>
        </div>

        {/* Drawer Bottom Bar: Log Non-Collection Reason & Log New Analysis Buttons */}
        <div className="p-6 bg-transparent flex items-center justify-end gap-3">
          {onUpdateNonCollectionReason && (
            <button
              type="button"
              onClick={() => setReasonModalOpen(true)}
              className="border border-[#334155] bg-[#0c1220] hover:border-[#38bdf8] text-[#f8fafc] px-5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer shadow-md"
            >
              Log Non-Collection Reason
            </button>
          )}
          {onLogNewAnalysis && (
            <button
              type="button"
              onClick={onLogNewAnalysis}
              className="border border-[#334155] bg-[#0c1220] hover:border-[#38bdf8] text-[#f8fafc] px-6 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer shadow-md"
            >
              Log New Analysis
            </button>
          )}
        </div>
      </aside>

      {/* Dedicated Compact Modal for Logging Non-Collection Reason */}
      {reasonModalOpen && (
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[1010] flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setReasonModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#111625] border border-[#222b45] rounded-xl w-full max-w-[440px] shadow-2xl overflow-hidden text-left"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-[#222b45] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#f8fafc]">
                  Log Non-Collection Reason
                </h3>
                <p className="text-[11px] text-[#8a94a6] mt-0.5">
                  {equipment.tag} — {equipment.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReasonModalOpen(false)}
                className="text-[#8a94a6] hover:text-white p-1 rounded transition-colors cursor-pointer"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 flex flex-col gap-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Technology */}
                <div className="flex flex-col gap-1">
                  <label className="text-[#94a3b8] font-medium text-[11px]">
                    Technology
                  </label>
                  <select
                    aria-label="Non-collection Technology"
                    value={reasonTech}
                    onChange={(e) =>
                      handleTechSelectChange(
                        e.target.value as 'Vibration' | 'Lub Oil'
                      )
                    }
                    className="bg-[#0c101d] border border-[#232a42] hover:border-[#3b82f6] focus:border-[#38bdf8] text-[#f8fafc] text-xs rounded-md px-2.5 py-2 outline-none transition-colors cursor-pointer w-full"
                  >
                    <option value="Vibration" className="bg-[#0c101d] text-[#f8fafc]">
                      Vibration
                    </option>
                    <option value="Lub Oil" className="bg-[#0c101d] text-[#f8fafc]">
                      Lub Oil
                    </option>
                  </select>
                </div>

                {/* Date */}
                <div className="flex flex-col gap-1">
                  <label className="text-[#94a3b8] font-medium text-[11px]">
                    Date
                  </label>
                  <input
                    type="date"
                    aria-label="Non-collection Date"
                    value={reasonDate}
                    onChange={(e) => setReasonDate(e.target.value)}
                    className="bg-[#0c101d] border border-[#232a42] hover:border-[#3b82f6] focus:border-[#38bdf8] text-[#f8fafc] text-xs rounded-md px-2.5 py-2 outline-none transition-colors cursor-pointer w-full [color-scheme:dark]"
                  />
                </div>
              </div>

              {/* Reason */}
              <div className="flex flex-col gap-1">
                <label className="text-[#94a3b8] font-medium text-[11px]">
                  Non-Collection Reason
                </label>
                <select
                  aria-label="Non-collection Reason"
                  value={reasonValue}
                  onChange={(e) => setReasonValue(e.target.value)}
                  className="bg-[#0c101d] border border-[#232a42] hover:border-[#3b82f6] focus:border-[#38bdf8] text-[#f8fafc] text-xs rounded-md px-2.5 py-2 outline-none transition-colors cursor-pointer w-full"
                >
                  {NON_COLLECTION_REASONS.map((r) => (
                    <option
                      key={r}
                      value={r}
                      className="bg-[#0c101d] text-[#f8fafc]"
                    >
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-[#222b45] bg-[#0e1320] flex items-center justify-between">
              <div>
                {isReasonSaved && (
                  <span className="text-xs text-[#10b981] font-semibold">
                    Saved ✓
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setReasonModalOpen(false)}
                  className="border border-[#2b3552] text-[#cbd5e1] hover:text-white hover:border-[#475569] px-5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingReason}
                  onClick={handleConfirmReason}
                  className="bg-[#5096ff] hover:bg-[#3b82f6] disabled:opacity-50 text-[#0a1020] font-semibold px-5 py-1.5 rounded-full text-xs shadow-md transition-colors cursor-pointer"
                >
                  {isSavingReason ? 'Saving...' : 'Confirm'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
