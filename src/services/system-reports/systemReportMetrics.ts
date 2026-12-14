import {
  BrokerGroupAssociation,
  ExecutiveOverviewMetrics,
  FinalArrivalMrRef,
  MillInspectionQualityRecord,
  PaymentOperationsVoucher,
  ReportFilterCriteria,
  ReportGroupDimension,
  ReportTransactionLine,
  ShortExcessSummaryItem,
  SystemReportDataset
} from '../../types/systemReport.types';
import { isInvalidAgency, normalizeToISODate } from './systemReportSanitizers';
import {
  isDirectBrokerName,
  resolveBusinessDimensionBroker,
  resolveConsolidatedBrokerBucket
} from './brokerGroupResolver';

export interface BrokerGroupSubBrokerRow {
  subBrokerName: string;
  isMainSelf: boolean;
  poCount: number;
  purchaseQtyMt: number;
  arrivedMt?: number;
  pendingMt?: number;
  purchaseValue: number;
  poDeductionAmt?: number;
  avgPurchaseRate: number;
  groupQtySharePct: number;
  groupValueSharePct: number;
  mrCount: number;
  receivedMt: number;
  avgGradeDown: number;
  avgMoisture: number;
  avgDust: number;
  totalDeductionAmt: number;
  performanceScore: number;
  hasInspections: boolean;
  tier: 'Excellent' | 'Good' | 'Watch' | 'Poor';
  transactions: ReportTransactionLine[];
  records: MillInspectionQualityRecord[];
}

export interface MillInspectionRankingRow {
  key: string;
  mrCount: number;
  poCount: number;
  totalMt: number;
  estimatedValue: number;
  avgGradeDown: number;
  avgMoisture: number;
  avgMoistureLimit: number;
  avgExcessMoisture: number;
  avgDust: number;
  avgNcv: number;
  totalHabijabiChattaRopeKg: number;
  avgCtPct: number;
  excessMoistureLots: number;
  gradeDownLots: number;
  dustLots: number;
  ncvLots: number;
  ctLots: number;
  cleanLots: number;
  cleanRatePct: number;
  performanceScore: number;
  defectScore: number;
  tier: 'Excellent' | 'Good' | 'Watch' | 'Poor';
  valueSharePct: number;
  mtSharePct: number;
  totalDeliveryPenaltyAmt: number;
  delayedLots: number;
  avgDeliveryDelayDays: number;
  deliveryPenaltyRatePct: number;
  records: MillInspectionQualityRecord[];
  // Optional Broker Group-Wise enrichment fields
  groupMode?: 'master' | 'associated';
  groupType?: 'MAIN_GROUP' | 'UNGROUPED';
  ungroupedSource?: 'SUB_BROKER' | 'DIRECT_SUPPLIER';
  hasInspections?: boolean;
  purchaseQtyMt?: number;
  arrivedMt?: number;
  pendingMt?: number;
  purchaseValue?: number;
  poDeductionAmt?: number;
  avgPurchaseRate?: number;
  qtyContributionPct?: number;
  valueContributionPct?: number;
  subBrokerCount?: number;
  mappedSubBrokers?: string[];
  subBrokers?: BrokerGroupSubBrokerRow[];
  transactions?: ReportTransactionLine[];
}

export interface MasterBrokerContributionRow {
  rank: number;
  brokerName: string;
  groupType?: 'MAIN_GROUP' | 'UNGROUPED';
  ungroupedSource?: 'SUB_BROKER' | 'DIRECT_SUPPLIER';
  subBrokerCount?: number;
  poCount: number;
  purchaseQtyMt: number;
  receivedMt: number;
  pendingMt: number;
  avgPurchaseRate: number;
  purchaseValue: number;
  qtyContributionPct: number;
  valueContributionPct: number;
  receivedContributionPct: number;
  transactions: ReportTransactionLine[];
}

export interface DimensionSummaryRow {
  key: string;
  poCount: number;
  quantityMT: number;
  arrivedMT: number;
  pendingMT: number;
  purchaseValue: number;
  baseRateValue: number;
  premiumAmount: number;
  deductionAmount: number;
  effectiveCost: number;
  realizationValue: number;
  grossProfit: number;
  paidAmount: number;
  settledAmount: number;
  txnCount: number;
  flaggedCount: number;
  delayedCount: number;
  settledCount: number;
  completedArrivalCount: number;
  sumQtyRate: number;
  sumQtyBase: number;
  sumQtyMoist: number;
  avgPurchaseRate: number;
  avgBaseRate: number;
  avgMoisture: number;
  profitPct: number;
  premiumPct: number;
  deductionPct: number;
  businessSharePct: number;
  deliveryPct: number;
  flaggedRatePct: number;
  onTimePct: number;
  settlementPct: number;
  status: 'PROFITABLE' | 'BREAK-EVEN' | 'NON-PROFITABLE' | 'LOSS';
  transactions: ReportTransactionLine[];
}

export interface PeriodComparisonMetric {
  label: string;
  unitType: 'mt' | 'currency' | 'rate' | 'percent' | 'count';
  current: number;
  previous: number;
  diff: number;
  pctChange: number;
  direction: 'up' | 'down' | 'flat';
}

export function filterByReportCriteria<
  T extends {
    date?: string;
    month?: string;
    financialYear?: string;
    broker?: string;
    individualBroker?: string;
    supplier?: string;
    agency?: string;
    area?: string;
    grade?: string;
    poNo?: string;
    saudaNo?: string;
    mrNo?: string;
    voucherNo?: string;
    saudaStatus?: string;
    arrivalStatus?: string;
    inspectionStatus?: string;
    paymentStatus?: string;
    settlementStatus?: string;
    deductionType?: string;
    status?: string;
  }
>(items: T[], filters: ReportFilterCriteria): T[] {
  if (!items || items.length === 0) return [];

  const qSearch = (filters.searchQuery || '').trim().toLowerCase();
  const fBroker = (filters.broker || '').trim().toUpperCase();
  const fIndBroker = (filters.individualBroker || '').trim().toUpperCase();
  const fSupplier = (filters.supplier || '').trim().toUpperCase();
  const fAgency = (filters.agency || '').trim();
  const fArea = (filters.area || '').trim();
  const fGrade = (filters.grade || '').trim();
  const fSauda = (filters.sauda || '').trim().toLowerCase();
  const fPo = (filters.po || '').trim().toLowerCase();
  const fMr = (filters.mrNo || '').trim().toLowerCase();
  const fVoucher = (filters.voucherNo || '').trim().toLowerCase();
  const fSaudaStatus = (filters.saudaStatus || '').trim().toUpperCase();
  const fArrivalStatus = (filters.arrivalStatus || '').trim().toUpperCase();
  const fInspStatus = (filters.inspectionStatus || '').trim().toUpperCase();
  const fPayStatus = (filters.paymentStatus || '').trim().toUpperCase();
  const fSettStatus = (filters.settlementStatus || '').trim().toUpperCase();
  const fDedType = (filters.deductionType || '').trim().toLowerCase();
  const fDateFrom = filters.dateFrom ? normalizeToISODate(filters.dateFrom) : '';
  const fDateTo = filters.dateTo ? normalizeToISODate(filters.dateTo) : '';

  return items.filter(item => {
    if (qSearch) {
      const match =
        (item.saudaNo || '').toLowerCase().includes(qSearch) ||
        (item.poNo || '').toLowerCase().includes(qSearch) ||
        (item.mrNo || '').toLowerCase().includes(qSearch) ||
        (item.voucherNo || '').toLowerCase().includes(qSearch) ||
        (item.supplier || '').toLowerCase().includes(qSearch) ||
        (item.broker || '').toLowerCase().includes(qSearch) ||
        (item.individualBroker || '').toLowerCase().includes(qSearch) ||
        (item.agency || '').toLowerCase().includes(qSearch) ||
        (item.area || '').toLowerCase().includes(qSearch) ||
        (item.grade || '').toLowerCase().includes(qSearch);
      if (!match) return false;
    }

    if (filters.financialYear) {
      if (!item.financialYear || item.financialYear !== filters.financialYear) return false;
    }
    if (filters.month) {
      if (!item.month || item.month !== filters.month) return false;
    }
    if (fBroker && (item.broker || '').trim().toUpperCase() !== fBroker) return false;
    if (fIndBroker) {
      const itemInd = (item.individualBroker || item.broker || '').trim().toUpperCase();
      if (itemInd !== fIndBroker) return false;
    }
    if (fSupplier && (item.supplier || '').trim().toUpperCase() !== fSupplier) return false;
    if (fAgency) {
      const aStr = item.agency || '';
      const parts = aStr.split(',').map(p => p.trim().toUpperCase());
      const targetUpper = fAgency.toUpperCase();
      if (aStr.trim().toUpperCase() !== targetUpper && !parts.includes(targetUpper)) return false;
    }
    if (fArea && (item.area || '').trim().toUpperCase() !== fArea.toUpperCase()) return false;
    if (fGrade) {
      const gStr = item.grade || '';
      const parts = gStr.split(',').map(p => p.trim().toUpperCase());
      const targetUpper = fGrade.toUpperCase();
      if (gStr.trim().toUpperCase() !== targetUpper && !parts.includes(targetUpper)) return false;
    }

    if (fSauda && !(item.saudaNo || '').toLowerCase().includes(fSauda)) return false;
    if (fPo && !(item.poNo || '').toLowerCase().includes(fPo)) return false;
    if (fMr && !(item.mrNo || '').toLowerCase().includes(fMr)) return false;
    if (fVoucher && !(item.voucherNo || '').toLowerCase().includes(fVoucher)) return false;

    if (fSaudaStatus && item.saudaStatus !== undefined && String(item.saudaStatus).trim().toUpperCase() !== fSaudaStatus) return false;
    if (fArrivalStatus && item.arrivalStatus !== undefined && String(item.arrivalStatus).trim().toUpperCase() !== fArrivalStatus) return false;
    if (fInspStatus && item.inspectionStatus !== undefined && String(item.inspectionStatus).trim().toUpperCase() !== fInspStatus) return false;
    if (fPayStatus && item.paymentStatus !== undefined && String(item.paymentStatus).trim().toUpperCase() !== fPayStatus) return false;
    if (fSettStatus && item.settlementStatus !== undefined && String(item.settlementStatus).trim().toUpperCase() !== fSettStatus) return false;
    if (fDedType && item.deductionType !== undefined && !String(item.deductionType || '').toLowerCase().includes(fDedType)) return false;

    if (fDateFrom || fDateTo) {
      const itemIso = normalizeToISODate(item.date);
      if (!itemIso) return false;
      if (fDateFrom && itemIso < fDateFrom) return false;
      if (fDateTo && itemIso > fDateTo) return false;
    }

    return true;
  });
}

const isPlaceholderText = (val?: string, extraBad: string[] = []): boolean => {
  const s = (val || '').trim();
  if (!s || s === '-' || s === '—' || s === 'N/A' || s === 'NA') return true;
  const u = s.toUpperCase();
  if (u === 'UNASSIGNED' || u === 'UNKNOWN' || u === 'NULL' || u === 'NONE') return true;
  return extraBad.some(b => u === b.toUpperCase());
};

export function calculateExecutiveOverviewMetrics(params: {
  transactions: ReportTransactionLine[];
  paymentOperations: PaymentOperationsVoucher[];
  millInspections: MillInspectionQualityRecord[];
  finalArrivalMrs: FinalArrivalMrRef[];
  shortExcessItems: ShortExcessSummaryItem[];
}): ExecutiveOverviewMetrics {
  const {
    transactions,
    paymentOperations,
    millInspections,
    finalArrivalMrs,
    shortExcessItems
  } = params;

  // 1. Contracted Volume (ONLY Sauda Check Point -> Total Contract M.Ton)
  let contractedVolumeMT = 0;
  const scpPoSet = new Set<string>();
  const scpSaudaAllSet = new Set<string>();
  const scpSaudaInMillInspSet = new Set<string>();
  const pendingArrivalPoSet = new Set<string>();

  const supplierSet = new Set<string>();
  const brokerSet = new Set<string>();
  const agencySet = new Set<string>();
  const areaSet = new Set<string>();
  const gradeSet = new Set<string>();

  transactions.forEach((t, idx) => {
    contractedVolumeMT += Number(t.quantityMT || 0);

    const poKey = !isPlaceholderText(t.poNo, ['Pending P.O.'])
      ? t.poNo.trim().toUpperCase()
      : '';
    if (poKey) scpPoSet.add(poKey);

    const saudaKey = !isPlaceholderText(t.saudaNo)
      ? t.saudaNo.trim().toUpperCase()
      : poKey || t.txnId || `SCP-${idx}`;
    scpSaudaAllSet.add(saudaKey);

    if (t.hasInspection) {
      scpSaudaInMillInspSet.add(saudaKey);
    } else if (poKey) {
      pendingArrivalPoSet.add(poKey);
    }

    if (!isPlaceholderText(t.supplier, ['Unassigned Supplier'])) {
      supplierSet.add(t.supplier.trim().toUpperCase());
    }
    if (!isPlaceholderText(t.broker, ['Direct', 'Direct Purchase'])) {
      brokerSet.add(t.broker.trim().toUpperCase());
    }
    // Unique AGENCY Name from Purchase Order Details (Items Table Matrix)
    if (Array.isArray(t.detailAgencies) && t.detailAgencies.length > 0) {
      t.detailAgencies.forEach(ag => {
        const clean = (ag || '').trim();
        if (!isPlaceholderText(clean, ['Direct Purchase / Head Office']) && !isInvalidAgency(clean)) {
          agencySet.add(clean.toUpperCase());
        }
      });
    } else if (!isPlaceholderText(t.agency, ['Direct Purchase / Head Office']) && !isInvalidAgency(t.agency)) {
      t.agency.split(',').forEach(part => {
        const clean = part.trim();
        if (!isPlaceholderText(clean, ['Direct Purchase / Head Office']) && !isInvalidAgency(clean)) {
          agencySet.add(clean.toUpperCase());
        }
      });
    }
    if (!isPlaceholderText(t.area, ['Unassigned Area'])) {
      areaSet.add(t.area.trim().toUpperCase());
    }
    if (!isPlaceholderText(t.grade, ['NORMAL', 'STANDARD GRADE', 'NORMAL GRADE'])) {
      t.grade.split(',').forEach(part => {
        const g = part.trim();
        if (!isPlaceholderText(g, ['NORMAL', 'STANDARD GRADE', 'NORMAL GRADE'])) {
          gradeSet.add(g.toUpperCase());
        }
      });
    }
  });

  // 2, 3, 4. Payment Operations -> Payable Amt, Paid Amount, Premium
  let paymentPayableAmt = 0;
  let paymentPaidAmt = 0;
  let paymentPremiumAmt = 0;
  const premiumMrSet = new Set<string>();

  paymentOperations.forEach((p, idx) => {
    paymentPayableAmt += Number(p.payableAmount || 0);
    paymentPaidAmt += Number(p.paidAmount || 0);
    paymentPremiumAmt += Number(p.premiumAmount || 0);
    if (Number(p.premiumAmount || 0) > 0) {
      const mrKey = !isPlaceholderText(p.mrNo)
        ? p.mrNo.trim().toUpperCase()
        : p.voucherNo || p.id || `PAY-${idx}`;
      premiumMrSet.add(mrKey);
    }
  });

  // 5. Total Short & Excess Deductions (Sauda Check Point -> Extra & Short Weight & Rate Settlement)
  let shortExcessDeductionAmt = 0;
  const shortExcessPoSet = new Set<string>();
  shortExcessItems.forEach((s, idx) => {
    const amt = Number(s.deductionAmount || 0);
    shortExcessDeductionAmt += amt;
    if (amt > 0) {
      shortExcessPoSet.add((s.poNo || `SE-${idx}`).trim().toUpperCase());
    }
  });

  // 13. Inspection Pending: Final Arrival - Mill Inspection
  const finalArrivalUniqueSet = new Set<string>();
  finalArrivalMrs.forEach(m => {
    if (!isPlaceholderText(m.mrNo)) {
      finalArrivalUniqueSet.add(m.mrNo.trim().toUpperCase().replace(/[\s\-_]/g, ''));
    }
  });
  const millInspectionUniqueSet = new Set<string>();
  millInspections.forEach(m => {
    if (!isPlaceholderText(m.mrNo)) {
      millInspectionUniqueSet.add(m.mrNo.trim().toUpperCase().replace(/[\s\-_]/g, ''));
    }
  });
  const finalArrivalCount = finalArrivalUniqueSet.size;
  const millInspectionCount = millInspectionUniqueSet.size;
  const inspectionPendingCount = Math.max(0, finalArrivalCount - millInspectionCount);

  // 14. Settlement Pending: Unique P.O No. in Mill Inspection NOT present in Settlement
  const settlementPendingPoSet = new Set<string>();
  millInspections.forEach(m => {
    if (!m.hasSettlement && !isPlaceholderText(m.poNo, ['Pending P.O.'])) {
      settlementPendingPoSet.add(m.poNo.trim().toUpperCase());
    }
  });

  return {
    contractedVolumeMT,
    scpPoCount: scpPoSet.size || transactions.length,
    paymentPayableAmt,
    paymentVoucherCount: paymentOperations.length,
    paymentPaidAmt,
    paymentPremiumAmt,
    paymentPremiumMrCount: premiumMrSet.size,
    shortExcessDeductionAmt,
    shortExcessPoCount: shortExcessPoSet.size,
    scpInMillInspectionUniqueCount: scpSaudaInMillInspSet.size,
    scpTotalSaudaCount: scpSaudaAllSet.size,
    scpUniqueSuppliers: supplierSet.size,
    scpUniqueBrokers: brokerSet.size,
    scpUniqueAgencies: agencySet.size,
    scpUniqueAreas: areaSet.size,
    scpUniqueGrades: gradeSet.size,
    pendingArrivalCount: pendingArrivalPoSet.size,
    inspectionPendingCount,
    finalArrivalCount,
    millInspectionCount,
    settlementPendingCount: settlementPendingPoSet.size
  };
}

export function calculateMillInspectionRankings(
  millInspections: MillInspectionQualityRecord[],
  entity: 'broker' | 'supplier',
  options?: { useSupplierForDirectBroker?: boolean }
): MillInspectionRankingRow[] {
  const map = new Map<string, {
    key: string;
    mrSet: Set<string>;
    poSet: Set<string>;
    lotCount: number;
    totalMt: number;
    estimatedValue: number;
    weightSum: number;
    wGradeDown: number;
    wMoisture: number;
    wMoistureLimit: number;
    wExcessMoisture: number;
    wDust: number;
    wNcv: number;
    wCtPct: number;
    totalHabijabiChattaRopeKg: number;
    excessMoistureLots: number;
    gradeDownLots: number;
    dustLots: number;
    ncvLots: number;
    ctLots: number;
    cleanLots: number;
    totalDeliveryPenaltyAmt: number;
    delayedLots: number;
    wDelayDays: number;
    records: MillInspectionQualityRecord[];
  }>();

  millInspections.forEach((rec, idx) => {
    const rawName =
      entity === 'broker'
        ? (options?.useSupplierForDirectBroker
            ? resolveBusinessDimensionBroker(rec.broker, rec.supplier)
            : rec.broker)
        : rec.supplier;
    const cleaned = String(rawName || '').trim().replace(/\s+/g, ' ');
    const key = cleaned && cleaned !== '-'
      ? cleaned.toUpperCase()
      : (entity === 'broker' ? 'DIRECT / UNASSIGNED' : 'UNASSIGNED SUPPLIER');

    if (!map.has(key)) {
      map.set(key, {
        key,
        mrSet: new Set<string>(),
        poSet: new Set<string>(),
        lotCount: 0,
        totalMt: 0,
        estimatedValue: 0,
        weightSum: 0,
        wGradeDown: 0,
        wMoisture: 0,
        wMoistureLimit: 0,
        wExcessMoisture: 0,
        wDust: 0,
        wNcv: 0,
        wCtPct: 0,
        totalHabijabiChattaRopeKg: 0,
        excessMoistureLots: 0,
        gradeDownLots: 0,
        dustLots: 0,
        ncvLots: 0,
        ctLots: 0,
        cleanLots: 0,
        totalDeliveryPenaltyAmt: 0,
        delayedLots: 0,
        wDelayDays: 0,
        records: []
      });
    }

    const g = map.get(key)!;
    g.lotCount += 1;
    g.mrSet.add(rec.mrNo || `MR-${idx}`);
    if (rec.poNo && rec.poNo !== '-') g.poSet.add(rec.poNo);

    const wt = rec.receivedMt > 0 ? rec.receivedMt : 1;
    g.totalMt += rec.receivedMt;
    g.estimatedValue += rec.estimatedValue;
    g.weightSum += wt;
    g.wGradeDown += rec.gradeDownPct * wt;
    g.wMoisture += rec.actualMoisture * wt;
    g.wMoistureLimit += rec.moistureLimit * wt;
    g.wExcessMoisture += rec.excessMoisture * wt;
    g.wDust += rec.dustPct * wt;
    g.wNcv += rec.ncvPct * wt;
    g.wCtPct += rec.ctPct * wt;
    g.totalHabijabiChattaRopeKg += rec.habijabiChattaRopeKg;

    const hasMoist = rec.excessMoisture > 0.01;
    const hasGd = rec.gradeDownPct > 0.01;
    const hasDust = rec.dustPct > 0.01;
    const hasNcv = rec.ncvPct > 0.01;
    const hasCt = rec.habijabiChattaRopeKg > 0.01 || rec.ctPct > 0.01;

    if (hasMoist) g.excessMoistureLots += 1;
    if (hasGd) g.gradeDownLots += 1;
    if (hasDust) g.dustLots += 1;
    if (hasNcv) g.ncvLots += 1;
    if (hasCt) g.ctLots += 1;
    if (!hasMoist && !hasGd && !hasDust && !hasNcv && !hasCt) g.cleanLots += 1;

    const penAmt = Number(rec.deliveryPenaltyAmount || 0);
    const delayDays = Number(rec.deliveryDelayDays || 0);
    g.totalDeliveryPenaltyAmt += penAmt;
    if (delayDays > 0 || penAmt > 0) g.delayedLots += 1;
    g.wDelayDays += delayDays * wt;

    g.records.push(rec);
  });

  const totalAllValue = millInspections.reduce((s, r) => s + r.estimatedValue, 0);
  const totalAllMt = millInspections.reduce((s, r) => s + r.receivedMt, 0);

  return Array.from(map.values())
    .map(g => {
      const denom = g.weightSum > 0 ? g.weightSum : 1;
      const avgGradeDown = g.wGradeDown / denom;
      const avgMoisture = g.wMoisture / denom;
      const avgMoistureLimit = g.wMoistureLimit / denom;
      const avgExcessMoisture = g.wExcessMoisture / denom;
      const avgDust = g.wDust / denom;
      const avgNcv = g.wNcv / denom;
      const avgCtPct = g.wCtPct / denom;

      // Higher Grade Down, Excess Moisture (above active seasonal limit), Dust, NCV, or CT/Habijabi/Chatta/Rope reduces performance score
      const penaltyGradeDown = Math.min(35, avgGradeDown * 2.5);
      const penaltyMoisture = Math.min(30, avgExcessMoisture * 4.0);
      const penaltyDust = Math.min(15, avgDust * 3.0);
      const penaltyNcv = Math.min(10, avgNcv * 3.0);
      const penaltyCt = Math.min(10, avgCtPct * 2.5);

      const performanceScore = Math.max(
        0,
        Math.min(100, Number((100 - penaltyGradeDown - penaltyMoisture - penaltyDust - penaltyNcv - penaltyCt).toFixed(1)))
      );
      const defectScore = Number((100 - performanceScore).toFixed(1));
      const cleanRatePct = g.lotCount > 0 ? (g.cleanLots / g.lotCount) * 100 : 100;

      let tier: MillInspectionRankingRow['tier'] = 'Excellent';
      if (performanceScore < 50) tier = 'Poor';
      else if (performanceScore < 70) tier = 'Watch';
      else if (performanceScore < 85) tier = 'Good';

      const avgDeliveryDelayDays = g.wDelayDays / denom;
      const deliveryPenaltyRatePct = g.estimatedValue > 0 ? (g.totalDeliveryPenaltyAmt / g.estimatedValue) * 100 : 0;

      return {
        key: g.key,
        mrCount: g.mrSet.size || g.lotCount,
        poCount: g.poSet.size,
        totalMt: g.totalMt,
        estimatedValue: g.estimatedValue,
        avgGradeDown,
        avgMoisture,
        avgMoistureLimit,
        avgExcessMoisture,
        avgDust,
        avgNcv,
        totalHabijabiChattaRopeKg: g.totalHabijabiChattaRopeKg,
        avgCtPct,
        excessMoistureLots: g.excessMoistureLots,
        gradeDownLots: g.gradeDownLots,
        dustLots: g.dustLots,
        ncvLots: g.ncvLots,
        ctLots: g.ctLots,
        cleanLots: g.cleanLots,
        cleanRatePct,
        performanceScore,
        defectScore,
        tier,
        valueSharePct: totalAllValue > 0 ? (g.estimatedValue / totalAllValue) * 100 : 0,
        mtSharePct: totalAllMt > 0 ? (g.totalMt / totalAllMt) * 100 : 0,
        totalDeliveryPenaltyAmt: g.totalDeliveryPenaltyAmt,
        delayedLots: g.delayedLots,
        avgDeliveryDelayDays,
        deliveryPenaltyRatePct,
        records: g.records
      };
    })
    .sort((a, b) => b.performanceScore - a.performanceScore || b.totalMt - a.totalMt);
}

/**
 * Computes Master Broker Wise Contribution to Total Purchase using complete purchase transactions.
 * Mapped `broker_gropu` Master Brokers consolidate their sub-brokers; ungrouped brokers stand
 * individually by Sub-Broker (or Supplier Name when Direct / NO BROKER), sorted by Share % descending.
 */
export function calculateMasterBrokerPurchaseContribution(
  txns: ReportTransactionLine[],
  millInspections: MillInspectionQualityRecord[] = [],
  options?: {
    brokerGroupMap?: Record<string, BrokerGroupAssociation>;
    includeUngroupedBucket?: boolean;
    groupMode?: 'master' | 'associated';
  }
): MasterBrokerContributionRow[] {
  const groupMode = options?.groupMode || 'master';
  const mainBrokerByUpper = new Map<string, string>();
  if (options?.brokerGroupMap) {
    Object.values(options.brokerGroupMap).forEach(entry => {
      const clean = String(entry?.mainBroker || '').trim();
      if (clean && !isDirectBrokerName(clean) && clean.toUpperCase() !== 'NO BROKER') {
        mainBrokerByUpper.set(clean.toUpperCase(), clean);
      }
    });
  }

  const resolveBucket = (rawBroker?: string, rawIndBroker?: string, rawSupplier?: string) =>
    resolveConsolidatedBrokerBucket({
      broker: rawBroker,
      individualBroker: rawIndBroker,
      supplier: rawSupplier,
      mainBrokerByUpper,
      groupMode
    });

  const inspMtByBroker = new Map<string, number>();
  (millInspections || []).forEach(m => {
    const bucket = resolveBucket(m.broker, m.individualBroker, m.supplier);
    inspMtByBroker.set(bucket.key, (inspMtByBroker.get(bucket.key) || 0) + Number(m.receivedMt || 0));
  });

  const map = new Map<
    string,
    {
      brokerName: string;
      groupType: 'MAIN_GROUP' | 'UNGROUPED';
      ungroupedSource?: 'SUB_BROKER' | 'DIRECT_SUPPLIER';
      subBrokerSet: Set<string>;
      poSet: Set<string>;
      purchaseQtyMt: number;
      receivedMt: number;
      pendingMt: number;
      purchaseValue: number;
      transactions: ReportTransactionLine[];
    }
  >();

  (txns || []).forEach(t => {
    const bucket = resolveBucket(t.broker, t.individualBroker, t.supplier);
    if (!map.has(bucket.key)) {
      map.set(bucket.key, {
        brokerName: bucket.name,
        groupType: bucket.groupType,
        ungroupedSource: bucket.ungroupedSource,
        subBrokerSet: new Set<string>(),
        poSet: new Set<string>(),
        purchaseQtyMt: 0,
        receivedMt: 0,
        pendingMt: 0,
        purchaseValue: 0,
        transactions: []
      });
    }
    const g = map.get(bucket.key)!;
    if (t.poNo && t.poNo !== '-' && t.poNo !== 'Pending P.O.') {
      g.poSet.add(t.poNo.trim().toUpperCase());
    }
    const subName =
      groupMode === 'associated' || bucket.groupType !== 'MAIN_GROUP'
        ? resolveBusinessDimensionBroker('Direct', t.supplier)
        : resolveBusinessDimensionBroker(t.individualBroker || t.broker, t.supplier);
    if (subName) g.subBrokerSet.add(subName.toUpperCase());
    g.purchaseQtyMt += Number(t.quantityMT || 0);
    g.receivedMt += Number(t.arrivedWeightMT || 0);
    g.pendingMt += Number(t.pendingWeightMT || 0);
    g.purchaseValue += Number(t.grossPurchaseValue || 0);
    g.transactions.push(t);
  });

  const rowsRaw = Array.from(map.entries()).map(([key, g]) => {
    const receivedMt = g.receivedMt > 0 ? g.receivedMt : (inspMtByBroker.get(key) || 0);
    const avgPurchaseRate = g.purchaseQtyMt > 0 ? g.purchaseValue / (g.purchaseQtyMt * 10) : 0;
    return {
      brokerName: g.brokerName,
      groupType: g.groupType,
      ungroupedSource: g.ungroupedSource,
      subBrokerCount: g.subBrokerSet.size,
      poCount: g.poSet.size || g.transactions.length,
      purchaseQtyMt: g.purchaseQtyMt,
      receivedMt,
      pendingMt: g.pendingMt,
      avgPurchaseRate,
      purchaseValue: g.purchaseValue,
      transactions: g.transactions
    };
  });

  const totalQty = rowsRaw.reduce((s, r) => s + r.purchaseQtyMt, 0);
  const totalVal = rowsRaw.reduce((s, r) => s + r.purchaseValue, 0);
  const totalRec = rowsRaw.reduce((s, r) => s + r.receivedMt, 0);

  return rowsRaw
    .map(r => ({
      ...r,
      qtyContributionPct: totalQty > 0 ? (r.purchaseQtyMt / totalQty) * 100 : 0,
      valueContributionPct: totalVal > 0 ? (r.purchaseValue / totalVal) * 100 : 0,
      receivedContributionPct: totalRec > 0 ? (r.receivedMt / totalRec) * 100 : 0
    }))
    .sort(
      (a, b) =>
        b.valueContributionPct - a.valueContributionPct ||
        b.purchaseValue - a.purchaseValue ||
        b.purchaseQtyMt - a.purchaseQtyMt ||
        b.receivedMt - a.receivedMt
    )
    .map((r, idx) => ({
      rank: idx + 1,
      ...r
    }));
}

/**
 * Consolidates ALL purchase transactions and mill inspections strictly at the `broker_gropu`
 * Main Broker level, keeping ungrouped brokers consolidated into a separate bucket so ZERO
 * transactions or inspections are excluded, while building inline Sub-Broker breakdowns.
 */
export function calculateBrokerGroupWiseReport(params: {
  transactions: ReportTransactionLine[];
  millInspections: MillInspectionQualityRecord[];
  brokerGroupMap?: Record<string, BrokerGroupAssociation>;
  ratingFilter?: string;
  groupMode?: 'master' | 'associated';
}): MillInspectionRankingRow[] {
  const { transactions, millInspections, brokerGroupMap = {}, ratingFilter, groupMode = 'master' } = params;

  const mainBrokerByUpper = new Map<string, string>();
  const mappedSubBrokersByUpper = new Map<string, string[]>();
  Object.values(brokerGroupMap).forEach(entry => {
    const cleanMain = String(entry?.mainBroker || '').trim();
    if (!cleanMain || isDirectBrokerName(cleanMain) || cleanMain.toUpperCase() === 'NO BROKER') return;
    const u = cleanMain.toUpperCase();
    mainBrokerByUpper.set(u, cleanMain);
    mappedSubBrokersByUpper.set(u, entry.subBrokers || []);
  });

  type SubAcc = {
    subBrokerName: string;
    poSet: Set<string>;
    purchaseQtyMt: number;
    arrivedMt: number;
    pendingMt: number;
    purchaseValue: number;
    poDeductionAmt: number;
    transactions: ReportTransactionLine[];
    mrSet: Set<string>;
    lotCount: number;
    totalMt: number;
    estimatedValue: number;
    weightSum: number;
    wGradeDown: number;
    wMoisture: number;
    wMoistureLimit: number;
    wExcessMoisture: number;
    wDust: number;
    wNcv: number;
    wCtPct: number;
    totalHabijabiChattaRopeKg: number;
    totalDeductionAmt: number;
    excessMoistureLots: number;
    gradeDownLots: number;
    dustLots: number;
    ncvLots: number;
    ctLots: number;
    cleanLots: number;
    totalDeliveryPenaltyAmt: number;
    delayedLots: number;
    wDelayDays: number;
    records: MillInspectionQualityRecord[];
    seenMrKeys: Set<string>;
  };

  type GroupAcc = {
    key: string;
    groupType: 'MAIN_GROUP' | 'UNGROUPED';
    ungroupedSource?: 'SUB_BROKER' | 'DIRECT_SUPPLIER';
    mappedSubBrokers: string[];
    poSet: Set<string>;
    purchaseQtyMt: number;
    arrivedMt: number;
    pendingMt: number;
    purchaseValue: number;
    poDeductionAmt: number;
    transactions: ReportTransactionLine[];
    mrSet: Set<string>;
    lotCount: number;
    totalMt: number;
    estimatedValue: number;
    weightSum: number;
    wGradeDown: number;
    wMoisture: number;
    wMoistureLimit: number;
    wExcessMoisture: number;
    wDust: number;
    wNcv: number;
    wCtPct: number;
    totalHabijabiChattaRopeKg: number;
    excessMoistureLots: number;
    gradeDownLots: number;
    dustLots: number;
    ncvLots: number;
    ctLots: number;
    cleanLots: number;
    totalDeliveryPenaltyAmt: number;
    delayedLots: number;
    wDelayDays: number;
    records: MillInspectionQualityRecord[];
    seenMrKeys: Set<string>;
    seenTxnIds: Set<string>;
    subMap: Map<string, SubAcc>;
  };

  const makeSubAcc = (subBrokerName: string): SubAcc => ({
    subBrokerName,
    poSet: new Set<string>(),
    purchaseQtyMt: 0,
    arrivedMt: 0,
    pendingMt: 0,
    purchaseValue: 0,
    poDeductionAmt: 0,
    transactions: [],
    mrSet: new Set<string>(),
    lotCount: 0,
    totalMt: 0,
    estimatedValue: 0,
    weightSum: 0,
    wGradeDown: 0,
    wMoisture: 0,
    wMoistureLimit: 0,
    wExcessMoisture: 0,
    wDust: 0,
    wNcv: 0,
    wCtPct: 0,
    totalHabijabiChattaRopeKg: 0,
    totalDeductionAmt: 0,
    excessMoistureLots: 0,
    gradeDownLots: 0,
    dustLots: 0,
    ncvLots: 0,
    ctLots: 0,
    cleanLots: 0,
    totalDeliveryPenaltyAmt: 0,
    delayedLots: 0,
    wDelayDays: 0,
    records: [],
    seenMrKeys: new Set<string>()
  });

  const groupMap = new Map<string, GroupAcc>();

  const ensureGroup = (rawBroker?: string, rawIndBroker?: string, rawSupplier?: string): GroupAcc => {
    const resolved = resolveConsolidatedBrokerBucket({
      broker: rawBroker,
      individualBroker: rawIndBroker,
      supplier: rawSupplier,
      mainBrokerByUpper,
      groupMode
    });
    const gKey = resolved.key;
    if (!groupMap.has(gKey)) {
      groupMap.set(gKey, {
        key: resolved.name,
        groupType: resolved.groupType,
        ungroupedSource: resolved.ungroupedSource,
        mappedSubBrokers:
          groupMode === 'master' && resolved.groupType === 'MAIN_GROUP'
            ? (mappedSubBrokersByUpper.get(gKey) || [])
            : [],
        poSet: new Set<string>(),
        purchaseQtyMt: 0,
        arrivedMt: 0,
        pendingMt: 0,
        purchaseValue: 0,
        poDeductionAmt: 0,
        transactions: [],
        mrSet: new Set<string>(),
        lotCount: 0,
        totalMt: 0,
        estimatedValue: 0,
        weightSum: 0,
        wGradeDown: 0,
        wMoisture: 0,
        wMoistureLimit: 0,
        wExcessMoisture: 0,
        wDust: 0,
        wNcv: 0,
        wCtPct: 0,
        totalHabijabiChattaRopeKg: 0,
        excessMoistureLots: 0,
        gradeDownLots: 0,
        dustLots: 0,
        ncvLots: 0,
        ctLots: 0,
        cleanLots: 0,
        totalDeliveryPenaltyAmt: 0,
        delayedLots: 0,
        wDelayDays: 0,
        records: [],
        seenMrKeys: new Set<string>(),
        seenTxnIds: new Set<string>(),
        subMap: new Map<string, SubAcc>()
      });
    }
    return groupMap.get(gKey)!;
  };

  const ensureSub = (g: GroupAcc, rawSub?: string, fallbackBroker?: string, supplier?: string): SubAcc => {
    const subDisplay =
      groupMode === 'master' && g.groupType === 'MAIN_GROUP'
        ? resolveBusinessDimensionBroker(rawSub || fallbackBroker, supplier)
        : resolveBusinessDimensionBroker('Direct', supplier);
    const sKey = subDisplay.toUpperCase();
    if (!g.subMap.has(sKey)) {
      g.subMap.set(sKey, makeSubAcc(subDisplay));
    }
    return g.subMap.get(sKey)!;
  };

  // 1. Consolidate Purchase Transactions
  (transactions || []).forEach((t, idx) => {
    const g = ensureGroup(t.broker, t.individualBroker, t.supplier);
    const txnDedupKey = t.txnId || (t.poNo && t.poNo !== '-' ? `PO:${t.poNo.trim().toUpperCase()}` : `IDX:${idx}`);
    if (g.seenTxnIds.has(txnDedupKey)) return;
    g.seenTxnIds.add(txnDedupKey);

    const sub = ensureSub(g, t.individualBroker, t.broker, t.supplier);
    const poUpper = t.poNo && t.poNo !== '-' && t.poNo !== 'Pending P.O.' ? t.poNo.trim().toUpperCase() : '';
    if (poUpper) {
      g.poSet.add(poUpper);
      sub.poSet.add(poUpper);
    }
    const qty = Number(t.quantityMT || 0);
    const arr = Number(t.arrivedWeightMT || 0);
    const pend = Number(t.pendingWeightMT || 0);
    const val = Number(t.grossPurchaseValue || 0);
    const ded = Number(t.deductionAmount || 0);
    g.purchaseQtyMt += qty;
    g.arrivedMt += arr;
    g.pendingMt += pend;
    g.purchaseValue += val;
    g.poDeductionAmt += ded;
    g.transactions.push(t);

    sub.purchaseQtyMt += qty;
    sub.arrivedMt += arr;
    sub.pendingMt += pend;
    sub.purchaseValue += val;
    sub.poDeductionAmt += ded;
    sub.transactions.push(t);
  });

  // 2. Consolidate Mill Inspections
  (millInspections || []).forEach((rec, idx) => {
    const g = ensureGroup(rec.broker, rec.individualBroker, rec.supplier);
    const mrCanon = String(rec.mrNo || '').trim().toUpperCase().replace(/[\s\-_]/g, '') || String(rec.id || `MR-${idx}`);
    if (g.seenMrKeys.has(mrCanon)) return;
    g.seenMrKeys.add(mrCanon);

    const sub = ensureSub(g, rec.individualBroker, rec.broker, rec.supplier);
    const mrDisplayKey = String(rec.mrNo || `MR-${idx}`).trim().toUpperCase();
    g.mrSet.add(mrDisplayKey);
    sub.mrSet.add(mrDisplayKey);
    if (rec.poNo && rec.poNo !== '-' && rec.poNo !== 'Pending P.O.') {
      const poUpper = rec.poNo.trim().toUpperCase();
      g.poSet.add(poUpper);
      sub.poSet.add(poUpper);
    }

    const wt = rec.receivedMt > 0 ? rec.receivedMt : 1;
    const hasMoist = rec.excessMoisture > 0.01;
    const hasGd = rec.gradeDownPct > 0.01;
    const hasDust = rec.dustPct > 0.01;
    const hasNcv = rec.ncvPct > 0.01;
    const hasCt = rec.habijabiChattaRopeKg > 0.01 || rec.ctPct > 0.01;
    const penAmt = Number(rec.deliveryPenaltyAmount || 0);
    const delayDays = Number(rec.deliveryDelayDays || 0);
    const totalDed = Number(rec.totalDeductionAmt || 0);

    const addInspMetrics = (target: GroupAcc | SubAcc) => {
      target.lotCount += 1;
      target.totalMt += rec.receivedMt;
      target.estimatedValue += rec.estimatedValue;
      target.weightSum += wt;
      target.wGradeDown += rec.gradeDownPct * wt;
      target.wMoisture += rec.actualMoisture * wt;
      target.wMoistureLimit += rec.moistureLimit * wt;
      target.wExcessMoisture += rec.excessMoisture * wt;
      target.wDust += rec.dustPct * wt;
      target.wNcv += rec.ncvPct * wt;
      target.wCtPct += rec.ctPct * wt;
      target.totalHabijabiChattaRopeKg += rec.habijabiChattaRopeKg;
      if (hasMoist) target.excessMoistureLots += 1;
      if (hasGd) target.gradeDownLots += 1;
      if (hasDust) target.dustLots += 1;
      if (hasNcv) target.ncvLots += 1;
      if (hasCt) target.ctLots += 1;
      if (!hasMoist && !hasGd && !hasDust && !hasNcv && !hasCt) target.cleanLots += 1;
      target.totalDeliveryPenaltyAmt += penAmt;
      if (delayDays > 0 || penAmt > 0) target.delayedLots += 1;
      target.wDelayDays += delayDays * wt;
      target.records.push(rec);
    };

    addInspMetrics(g);
    addInspMetrics(sub);
    sub.totalDeductionAmt += totalDed;
  });

  const computeScoreAndTier = (
    lotCount: number,
    weightSum: number,
    wGradeDown: number,
    wExcessMoisture: number,
    wDust: number,
    wNcv: number,
    wCtPct: number
  ): { score: number; defectScore: number; tier: 'Excellent' | 'Good' | 'Watch' | 'Poor'; hasInsp: boolean } => {
    if (lotCount <= 0) {
      return { score: 0, defectScore: 0, tier: 'Good', hasInsp: false };
    }
    const denom = weightSum > 0 ? weightSum : 1;
    const avgGradeDown = wGradeDown / denom;
    const avgExcessMoisture = wExcessMoisture / denom;
    const avgDust = wDust / denom;
    const avgNcv = wNcv / denom;
    const avgCtPct = wCtPct / denom;

    const penaltyGradeDown = Math.min(35, avgGradeDown * 2.5);
    const penaltyMoisture = Math.min(30, avgExcessMoisture * 4.0);
    const penaltyDust = Math.min(15, avgDust * 3.0);
    const penaltyNcv = Math.min(10, avgNcv * 3.0);
    const penaltyCt = Math.min(10, avgCtPct * 2.5);

    const score = Math.max(
      0,
      Math.min(100, Number((100 - penaltyGradeDown - penaltyMoisture - penaltyDust - penaltyNcv - penaltyCt).toFixed(1)))
    );
    const defectScore = Number((100 - score).toFixed(1));
    let tier: 'Excellent' | 'Good' | 'Watch' | 'Poor' = 'Excellent';
    if (score < 50) tier = 'Poor';
    else if (score < 70) tier = 'Watch';
    else if (score < 85) tier = 'Good';
    return { score, defectScore, tier, hasInsp: true };
  };

  const totalAllPurchaseQtyMt = Array.from(groupMap.values()).reduce((s, g) => s + g.purchaseQtyMt, 0);
  const totalAllPurchaseValue = Array.from(groupMap.values()).reduce((s, g) => s + g.purchaseValue, 0);
  const totalAllInspValue = Array.from(groupMap.values()).reduce((s, g) => s + g.estimatedValue, 0);
  const totalAllInspMt = Array.from(groupMap.values()).reduce((s, g) => s + g.totalMt, 0);

  const rows: MillInspectionRankingRow[] = Array.from(groupMap.values()).map(g => {
    const denom = g.weightSum > 0 ? g.weightSum : 1;
    const avgGradeDown = g.lotCount > 0 ? g.wGradeDown / denom : 0;
    const avgMoisture = g.lotCount > 0 ? g.wMoisture / denom : 0;
    const avgMoistureLimit = g.lotCount > 0 ? g.wMoistureLimit / denom : 0;
    const avgExcessMoisture = g.lotCount > 0 ? g.wExcessMoisture / denom : 0;
    const avgDust = g.lotCount > 0 ? g.wDust / denom : 0;
    const avgNcv = g.lotCount > 0 ? g.wNcv / denom : 0;
    const avgCtPct = g.lotCount > 0 ? g.wCtPct / denom : 0;
    const avgDeliveryDelayDays = g.lotCount > 0 ? g.wDelayDays / denom : 0;
    const deliveryPenaltyRatePct = g.estimatedValue > 0 ? (g.totalDeliveryPenaltyAmt / g.estimatedValue) * 100 : 0;

    const { score, defectScore, tier, hasInsp } = computeScoreAndTier(
      g.lotCount,
      g.weightSum,
      g.wGradeDown,
      g.wExcessMoisture,
      g.wDust,
      g.wNcv,
      g.wCtPct
    );

    const subBrokers: BrokerGroupSubBrokerRow[] = Array.from(g.subMap.values())
      .map(sub => {
        const sDenom = sub.weightSum > 0 ? sub.weightSum : 1;
        const sGradeDown = sub.lotCount > 0 ? sub.wGradeDown / sDenom : 0;
        const sMoisture = sub.lotCount > 0 ? sub.wMoisture / sDenom : 0;
        const sDust = sub.lotCount > 0 ? sub.wDust / sDenom : 0;
        const sScoreInfo = computeScoreAndTier(
          sub.lotCount,
          sub.weightSum,
          sub.wGradeDown,
          sub.wExcessMoisture,
          sub.wDust,
          sub.wNcv,
          sub.wCtPct
        );
        return {
          subBrokerName: sub.subBrokerName,
          isMainSelf:
            groupMode === 'master' &&
            g.groupType === 'MAIN_GROUP' &&
            sub.subBrokerName.trim().toUpperCase() === g.key.trim().toUpperCase(),
          poCount: sub.poSet.size || sub.transactions.length,
          purchaseQtyMt: sub.purchaseQtyMt,
          arrivedMt: sub.arrivedMt,
          pendingMt: sub.pendingMt,
          purchaseValue: sub.purchaseValue,
          poDeductionAmt: sub.poDeductionAmt,
          avgPurchaseRate: sub.purchaseQtyMt > 0 ? sub.purchaseValue / (sub.purchaseQtyMt * 10) : 0,
          groupQtySharePct: g.purchaseQtyMt > 0 ? (sub.purchaseQtyMt / g.purchaseQtyMt) * 100 : 0,
          groupValueSharePct: g.purchaseValue > 0 ? (sub.purchaseValue / g.purchaseValue) * 100 : 0,
          mrCount: sub.mrSet.size || sub.lotCount,
          receivedMt: sub.totalMt,
          avgGradeDown: sGradeDown,
          avgMoisture: sMoisture,
          avgDust: sDust,
          totalDeductionAmt: sub.totalDeductionAmt,
          performanceScore: sScoreInfo.score,
          hasInspections: sScoreInfo.hasInsp,
          tier: sScoreInfo.tier,
          transactions: sub.transactions,
          records: sub.records
        };
      })
      .sort((a, b) => b.purchaseValue - a.purchaseValue || b.receivedMt - a.receivedMt);

    const poCount = g.poSet.size || g.transactions.length;
    const avgPurchaseRate = g.purchaseQtyMt > 0 ? g.purchaseValue / (g.purchaseQtyMt * 10) : 0;

    return {
      key: g.key,
      groupMode,
      groupType: g.groupType,
      ungroupedSource: g.ungroupedSource,
      hasInspections: hasInsp,
      mrCount: g.mrSet.size || g.lotCount,
      poCount,
      totalMt: g.totalMt,
      estimatedValue: g.estimatedValue,
      avgGradeDown,
      avgMoisture,
      avgMoistureLimit,
      avgExcessMoisture,
      avgDust,
      avgNcv,
      totalHabijabiChattaRopeKg: g.totalHabijabiChattaRopeKg,
      avgCtPct,
      excessMoistureLots: g.excessMoistureLots,
      gradeDownLots: g.gradeDownLots,
      dustLots: g.dustLots,
      ncvLots: g.ncvLots,
      ctLots: g.ctLots,
      cleanLots: g.cleanLots,
      cleanRatePct: g.lotCount > 0 ? (g.cleanLots / g.lotCount) * 100 : 100,
      performanceScore: score,
      defectScore,
      tier,
      valueSharePct: totalAllInspValue > 0 ? (g.estimatedValue / totalAllInspValue) * 100 : 0,
      mtSharePct: totalAllInspMt > 0 ? (g.totalMt / totalAllInspMt) * 100 : 0,
      totalDeliveryPenaltyAmt: g.totalDeliveryPenaltyAmt,
      delayedLots: g.delayedLots,
      avgDeliveryDelayDays,
      deliveryPenaltyRatePct,
      records: g.records,
      purchaseQtyMt: g.purchaseQtyMt,
      arrivedMt: g.arrivedMt,
      pendingMt: g.pendingMt,
      purchaseValue: g.purchaseValue,
      poDeductionAmt: g.poDeductionAmt,
      avgPurchaseRate,
      qtyContributionPct: totalAllPurchaseQtyMt > 0 ? (g.purchaseQtyMt / totalAllPurchaseQtyMt) * 100 : 0,
      valueContributionPct: totalAllPurchaseValue > 0 ? (g.purchaseValue / totalAllPurchaseValue) * 100 : 0,
      subBrokerCount: subBrokers.length,
      mappedSubBrokers: g.mappedSubBrokers,
      subBrokers,
      transactions: g.transactions
    };
  });

  const filtered = ratingFilter
    ? rows.filter(r => r.hasInspections && r.tier.toUpperCase() === ratingFilter.trim().toUpperCase())
    : rows;

  return filtered.sort((a, b) =>
    (b.valueContributionPct || 0) - (a.valueContributionPct || 0) ||
    (b.purchaseValue || 0) - (a.purchaseValue || 0) ||
    (b.purchaseQtyMt || 0) - (a.purchaseQtyMt || 0) ||
    b.totalMt - a.totalMt
  );
}

/**
 * Period-over-Period comparison between two date ranges for Management Comparison reports.
 */
export function calculatePeriodComparison(
  txns: ReportTransactionLine[],
  curRange: { dateFrom?: string; dateTo?: string },
  prevRange: { dateFrom?: string; dateTo?: string }
): {
  currentTxns: ReportTransactionLine[];
  previousTxns: ReportTransactionLine[];
  metrics: PeriodComparisonMetric[];
} {
  const filterRange = (range: { dateFrom?: string; dateTo?: string }): ReportTransactionLine[] => {
    const fromIso = range.dateFrom ? normalizeToISODate(range.dateFrom) : '';
    const toIso = range.dateTo ? normalizeToISODate(range.dateTo) : '';
    return (txns || []).filter(t => {
      const d = normalizeToISODate(t.date);
      if (!d) return false;
      if (fromIso && d < fromIso) return false;
      if (toIso && d > toIso) return false;
      return true;
    });
  };

  const currentTxns = filterRange(curRange);
  const previousTxns = filterRange(prevRange);

  const summarize = (list: ReportTransactionLine[]) => {
    const poSet = new Set<string>();
    let qtyMt = 0;
    let recMt = 0;
    let pendMt = 0;
    let purchaseVal = 0;
    let premiumAmt = 0;
    let deductionAmt = 0;
    let paidAmt = 0;

    list.forEach(t => {
      if (t.poNo && t.poNo !== '-' && t.poNo !== 'Pending P.O.') poSet.add(t.poNo.trim().toUpperCase());
      qtyMt += Number(t.quantityMT || 0);
      recMt += Number(t.arrivedWeightMT || 0);
      pendMt += Number(t.pendingWeightMT || 0);
      purchaseVal += Number(t.grossPurchaseValue || 0);
      premiumAmt += Number(t.premiumAmount || 0);
      deductionAmt += Number(t.deductionAmount || 0);
      paidAmt += Number(t.paidAmount || 0);
    });

    const avgRate = qtyMt > 0 ? purchaseVal / (qtyMt * 10) : 0;
    const deliveryPct = qtyMt > 0 ? Math.min(100, (recMt / qtyMt) * 100) : 0;

    return {
      poCount: poSet.size || list.length,
      qtyMt,
      recMt,
      pendMt,
      avgRate,
      purchaseVal,
      premiumAmt,
      deductionAmt,
      paidAmt,
      deliveryPct
    };
  };

  const c = summarize(currentTxns);
  const p = summarize(previousTxns);

  const makeRow = (
    label: string,
    unitType: PeriodComparisonMetric['unitType'],
    current: number,
    previous: number
  ): PeriodComparisonMetric => {
    const diff = current - previous;
    const pctChange =
      Math.abs(previous) > 0.0001
        ? (diff / Math.abs(previous)) * 100
        : Math.abs(current) > 0.0001
          ? 100
          : 0;
    const direction: PeriodComparisonMetric['direction'] =
      Math.abs(diff) < 0.0001 ? 'flat' : diff > 0 ? 'up' : 'down';
    return { label, unitType, current, previous, diff, pctChange, direction };
  };

  const metrics: PeriodComparisonMetric[] = [
    makeRow('PO Count', 'count', c.poCount, p.poCount),
    makeRow('Purchase Quantity (MT)', 'mt', c.qtyMt, p.qtyMt),
    makeRow('Received Quantity (MT)', 'mt', c.recMt, p.recMt),
    makeRow('Pending Quantity (MT)', 'mt', c.pendMt, p.pendMt),
    makeRow('Weighted Avg Rate', 'rate', c.avgRate, p.avgRate),
    makeRow('Purchase Value', 'currency', c.purchaseVal, p.purchaseVal),
    makeRow('Quality Premium', 'currency', c.premiumAmt, p.premiumAmt),
    makeRow('Deductions', 'currency', c.deductionAmt, p.deductionAmt),
    makeRow('Payment Made', 'currency', c.paidAmt, p.paidAmt),
    makeRow('Delivery Completion %', 'percent', c.deliveryPct, p.deliveryPct)
  ];

  return { currentTxns, previousTxns, metrics };
}

// Compute all aggregated metrics from filtered transaction records
export function calculateReportMetrics(txns: ReportTransactionLine[]): SystemReportDataset['metrics'] {
  let totalBusinessValue = 0;
  let totalQuantityMT = 0;
  let totalPurchaseValue = 0;
  let totalPremium = 0;
  let totalDeduction = 0;
  let totalClaim = 0;
  let totalSettlement = 0;
  let totalPayment = 0;
  let grossProfit = 0;
  let totalLoss = 0;
  let nonProfitableBusiness = 0;
  let effectiveCostSum = 0;
  let sumQtyRate = 0;
  let sumQtyBase = 0;

  let arrivedMT = 0;
  let pendingDeliveryMT = 0;

  let saudaPendingCount = 0;
  let temporaryArrivalPendingCount = 0;
  let finalArrivalPendingCount = 0;
  let millInspectionPendingCount = 0;
  let paymentPendingCount = 0;
  let settlementPendingCount = 0;

  let abnormalCount = 0;
  let highDeductionCount = 0;
  let highPremiumCount = 0;
  let highMoistureCount = 0;
  let gradeDownCount = 0;
  let highClaimCount = 0;
  let lossMakingCount = 0;
  let delayedCount = 0;
  let profitableCount = 0;
  let breakEvenCount = 0;

  const poSet = new Set<string>();
  const saudaSet = new Set<string>();
  const supplierSet = new Set<string>();
  const brokerSet = new Set<string>();
  const agencySet = new Set<string>();
  const areaSet = new Set<string>();
  const gradeSet = new Set<string>();
  const premiumMRSet = new Set<string>();

  txns.forEach((t, idx) => {
    totalQuantityMT += t.quantityMT;
    totalPurchaseValue += t.grossPurchaseValue;
    totalBusinessValue += t.grossPurchaseValue;
    effectiveCostSum += t.effectiveCost;
    totalPremium += t.premiumAmount;
    if (t.premiumAmount > 0) {
      if (t.mrNo) {
        t.mrNo.split(',').forEach(m => {
          const trimmed = m.trim();
          if (trimmed) premiumMRSet.add(trimmed);
        });
      } else {
        const mrKey = t.poNo || t.saudaNo || t.txnId || `TXN-${idx}`;
        premiumMRSet.add(mrKey);
      }
    }
    totalDeduction += t.deductionAmount;
    totalClaim += t.claimAmount;
    totalSettlement += (t.settledAmount !== undefined ? t.settledAmount : t.claimSettled);
    totalPayment += t.paidAmount;
    grossProfit += t.grossProfit;

    arrivedMT += t.arrivedWeightMT;
    pendingDeliveryMT += t.pendingWeightMT;

    sumQtyRate += t.quantityMT * t.purchaseRate;
    sumQtyBase += t.quantityMT * t.baseRate;

    if (t.poNo && t.poNo !== 'Pending P.O.' && t.poNo !== '-') poSet.add(t.poNo);
    if (t.saudaNo && t.saudaNo !== '-') saudaSet.add(t.saudaNo);
    if (t.supplier && t.supplier !== 'Unassigned Supplier' && t.supplier !== '-') supplierSet.add(t.supplier.trim().toUpperCase());
    if (t.broker && t.broker.trim().toUpperCase() !== 'DIRECT' && t.broker !== '-') brokerSet.add(t.broker.trim().toUpperCase());
    if (t.agency && t.agency !== '-') agencySet.add(t.agency);
    if (t.area && t.area !== '-') areaSet.add(t.area);
    if (t.grade && t.grade !== '-' && t.grade.toUpperCase() !== 'NORMAL' && t.grade.toUpperCase() !== 'STANDARD GRADE' && t.grade.toUpperCase() !== 'NORMAL GRADE') gradeSet.add(t.grade);

    if (t.grossProfit < 0) {
      totalLoss += Math.abs(t.grossProfit);
      lossMakingCount++;
    } else if (t.grossProfit === 0 || t.profitStatus === 'BREAK-EVEN') {
      breakEvenCount++;
    } else {
      profitableCount++;
    }

    if (t.profitStatus === 'NON-PROFITABLE' || t.profitStatus === 'LOSS') {
      nonProfitableBusiness += t.grossPurchaseValue;
    }

    if (t.pendingWeightMT > 0.01) saudaPendingCount++;
    if (t.arrivalStatus === 'PENDING') temporaryArrivalPendingCount++;
    if (t.arrivalStatus === 'IN_TRANSIT') finalArrivalPendingCount++;
    if (t.inspectionStatus === 'PENDING') millInspectionPendingCount++;
    if (t.paymentStatus !== 'PAID') paymentPendingCount++;
    if (t.settlementStatus !== 'SETTLED') settlementPendingCount++;

    if (t.isAbnormal || t.hasMismatch) abnormalCount++;
    if (t.deductionPct > 2) highDeductionCount++;
    if (t.premiumRate > 50 || t.premiumAmount > 5000) highPremiumCount++;
    if (t.moisturePct > 18) highMoistureCount++;
    if (t.gradeDownQty > 0) gradeDownCount++;
    if (t.claimAmount > 5000) highClaimCount++;
    if (t.isDelayed) delayedCount++;
  });

  const profitMarginPct = effectiveCostSum > 0 ? (grossProfit / effectiveCostSum) * 100 : 0;
  const weightedPurchaseRate = totalQuantityMT > 0 ? sumQtyRate / totalQuantityMT : 0;
  const weightedBaseRate = totalQuantityMT > 0 ? sumQtyBase / totalQuantityMT : 0;

  return {
    totalBusinessValue,
    totalQuantityMT,
    totalPOCount: poSet.size,
    totalSaudaCount: saudaSet.size,
    totalSupplierCount: supplierSet.size,
    totalBrokerCount: brokerSet.size,
    totalAgencyCount: agencySet.size,
    totalAreaCount: areaSet.size,
    totalGradeCount: gradeSet.size,

    totalPurchaseValue,
    totalPremium,
    premiumMRCount: premiumMRSet.size,
    totalDeduction,
    totalClaim,
    totalSettlement,
    totalPayment,
    grossProfit,
    netProfit: grossProfit - (totalDeduction * 0.1),
    totalLoss,
    nonProfitableBusiness,
    profitMarginPct,
    weightedPurchaseRate,
    weightedBaseRate,

    saudaPendingCount,
    temporaryArrivalPendingCount,
    finalArrivalPendingCount,
    millInspectionPendingCount,
    paymentPendingCount,
    settlementPendingCount,
    pendingDeliveryMT,
    arrivedMT,

    abnormalCount,
    highDeductionCount,
    highPremiumCount,
    highMoistureCount,
    gradeDownCount,
    highClaimCount,
    lossMakingCount,
    delayedCount,
    profitableCount,
    breakEvenCount
  };
}

// Group transactions by any dimension for Business Analysis & Rankings
export function groupTransactionsByDimension(
  txns: ReportTransactionLine[],
  dimension: ReportGroupDimension,
  options?: { useSupplierForDirectBroker?: boolean }
): DimensionSummaryRow[] {
  let workingTxns = txns || [];

  if (dimension === 'agency') {
    workingTxns = workingTxns.map(t => {
      if (isInvalidAgency(t.agency)) {
        return { ...t, agency: 'Direct Purchase / Head Office' };
      }
      return t;
    });
  }

  if (dimension === 'area') {
    workingTxns = workingTxns.map(t => {
      if (!t.area || t.area === '-' || t.area === 'UNASSIGNED') {
        return { ...t, area: 'Unassigned Area' };
      }
      return t;
    });
  }

  const map = new Map<string, {
    key: string;
    poSet: Set<string>;
    quantityMT: number;
    arrivedMT: number;
    pendingMT: number;
    purchaseValue: number;
    baseRateValue: number;
    premiumAmount: number;
    deductionAmount: number;
    effectiveCost: number;
    realizationValue: number;
    grossProfit: number;
    paidAmount: number;
    settledAmount: number;
    txnCount: number;
    flaggedCount: number;
    delayedCount: number;
    settledCount: number;
    completedArrivalCount: number;
    sumQtyRate: number;
    sumQtyBase: number;
    sumQtyMoist: number;
    transactions: ReportTransactionLine[];
  }>();

  workingTxns.forEach(t => {
    let rawVal: string | undefined;
    if (dimension === 'broker') {
      rawVal = options?.useSupplierForDirectBroker
        ? resolveBusinessDimensionBroker(t.broker, t.supplier)
        : (String(t.broker || '').trim() || 'Direct');
    } else if (dimension === 'individualBroker') {
      rawVal = String(t.individualBroker || t.broker || '').trim() || 'Direct';
    } else if (dimension === 'month') {
      rawVal = t.month || 'Missing Date';
    } else if (dimension === 'date') {
      rawVal = t.date || 'Missing Date';
    } else if (dimension === 'mrNo') {
      rawVal = String(t.mrNo || '').trim() || 'Pending MR';
    } else {
      rawVal = String((t as any)[dimension] || '').trim() || 'UNASSIGNED';
    }

    const displayKey = String(rawVal || '').trim() || (dimension === 'broker' || dimension === 'individualBroker' ? 'Direct' : 'UNASSIGNED');
    const mapKey =
      dimension === 'broker' || dimension === 'individualBroker' || dimension === 'supplier'
        ? displayKey.toUpperCase()
        : displayKey;

    if (!map.has(mapKey)) {
      map.set(mapKey, {
        key: displayKey,
        poSet: new Set<string>(),
        quantityMT: 0,
        arrivedMT: 0,
        pendingMT: 0,
        purchaseValue: 0,
        baseRateValue: 0,
        premiumAmount: 0,
        deductionAmount: 0,
        effectiveCost: 0,
        realizationValue: 0,
        grossProfit: 0,
        paidAmount: 0,
        settledAmount: 0,
        txnCount: 0,
        flaggedCount: 0,
        delayedCount: 0,
        settledCount: 0,
        completedArrivalCount: 0,
        sumQtyRate: 0,
        sumQtyBase: 0,
        sumQtyMoist: 0,
        transactions: []
      });
    }

    const cur = map.get(mapKey)!;
    if (t.poNo && t.poNo !== '-' && t.poNo !== 'Pending P.O.') {
      cur.poSet.add(t.poNo.trim().toUpperCase());
    }
    cur.quantityMT += t.quantityMT;
    cur.arrivedMT += t.arrivedWeightMT;
    cur.pendingMT += t.pendingWeightMT;
    cur.purchaseValue += t.grossPurchaseValue;
    cur.baseRateValue += t.baseRateValue;
    cur.premiumAmount += t.premiumAmount;
    cur.deductionAmount += t.deductionAmount;
    cur.effectiveCost += t.effectiveCost;
    cur.realizationValue += t.realizationValue;
    cur.grossProfit += t.grossProfit;
    cur.paidAmount += t.paidAmount;
    cur.settledAmount += (t.settledAmount || 0);
    cur.txnCount += 1;
    if (t.isAbnormal || t.hasMismatch) cur.flaggedCount += 1;
    if (t.isDelayed) cur.delayedCount += 1;
    if (t.settlementStatus === 'SETTLED') cur.settledCount += 1;
    if (t.arrivalStatus === 'COMPLETED') cur.completedArrivalCount += 1;
    cur.sumQtyRate += t.quantityMT * t.purchaseRate;
    cur.sumQtyBase += t.quantityMT * t.baseRate;
    cur.sumQtyMoist += t.quantityMT * t.moisturePct;
    cur.transactions.push(t);
  });

  const totalAllValue = workingTxns.reduce((acc, t) => acc + t.grossPurchaseValue, 0);

  return Array.from(map.values()).map(g => {
    const avgPurchaseRate = g.quantityMT > 0 ? g.sumQtyRate / g.quantityMT : 0;
    const avgBaseRate = g.quantityMT > 0 ? g.sumQtyBase / g.quantityMT : 0;
    const avgMoisture = g.quantityMT > 0 ? g.sumQtyMoist / g.quantityMT : 0;
    const profitPct = g.effectiveCost > 0 ? (g.grossProfit / g.effectiveCost) * 100 : 0;
    const premiumPct = g.baseRateValue > 0 ? (g.premiumAmount / g.baseRateValue) * 100 : 0;
    const deductionPct = g.purchaseValue > 0 ? (g.deductionAmount / g.purchaseValue) * 100 : 0;
    const businessSharePct = totalAllValue > 0 ? (g.purchaseValue / totalAllValue) * 100 : 0;
    const deliveryPct = g.quantityMT > 0 ? Math.min(100, (g.arrivedMT / g.quantityMT) * 100) : 0;
    const flaggedRatePct = g.txnCount > 0 ? (g.flaggedCount / g.txnCount) * 100 : 0;
    const onTimePct = g.txnCount > 0 ? ((g.txnCount - g.delayedCount) / g.txnCount) * 100 : 100;
    const settlementPct = g.txnCount > 0 ? (g.settledCount / g.txnCount) * 100 : 0;

    let status: DimensionSummaryRow['status'] = 'PROFITABLE';
    if (g.grossProfit < -1000) status = 'LOSS';
    else if (Math.abs(g.grossProfit) <= 1000) status = 'BREAK-EVEN';
    else if (profitPct < 1.0) status = 'NON-PROFITABLE';

    return {
      key: g.key,
      poCount: g.poSet.size || g.txnCount,
      quantityMT: g.quantityMT,
      arrivedMT: g.arrivedMT,
      pendingMT: g.pendingMT,
      purchaseValue: g.purchaseValue,
      baseRateValue: g.baseRateValue,
      premiumAmount: g.premiumAmount,
      deductionAmount: g.deductionAmount,
      effectiveCost: g.effectiveCost,
      realizationValue: g.realizationValue,
      grossProfit: g.grossProfit,
      paidAmount: g.paidAmount,
      settledAmount: g.settledAmount,
      txnCount: g.txnCount,
      flaggedCount: g.flaggedCount,
      delayedCount: g.delayedCount,
      settledCount: g.settledCount,
      completedArrivalCount: g.completedArrivalCount,
      sumQtyRate: g.sumQtyRate,
      sumQtyBase: g.sumQtyBase,
      sumQtyMoist: g.sumQtyMoist,
      avgPurchaseRate,
      avgBaseRate,
      avgMoisture,
      profitPct,
      premiumPct,
      deductionPct,
      businessSharePct,
      deliveryPct,
      flaggedRatePct,
      onTimePct,
      settlementPct,
      status,
      transactions: g.transactions
    };
  }).sort((a, b) => {
    if (dimension === 'month' || dimension === 'date') {
      return a.key.localeCompare(b.key);
    }
    return b.purchaseValue - a.purchaseValue;
  });
}
