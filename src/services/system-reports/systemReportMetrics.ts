import {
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
import {
  getFinancialYear,
  getFinancialYearBounds,
  isInvalidAgency,
  parseOptionalISODate
} from './systemReportSanitizers';
import { resolveBusinessDimensionBroker } from './brokerGroupResolver';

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
  records: MillInspectionQualityRecord[];
}

export interface MasterBrokerContributionRow {
  rank: number;
  brokerName: string;
  poCount: number;
  saudaCount: number;
  supplierCount: number;
  purchaseQtyMt: number;
  receivedMt: number;
  pendingMt: number;
  purchaseValue: number;
  avgPurchaseRate: number;
  qtyContributionPct: number;
  valueContributionPct: number;
  receivedContributionPct: number;
  transactions: ReportTransactionLine[];
}

export interface DimensionSummaryRow {
  key: string;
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
  poCount: number;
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
  qtySharePct: number;
  deliveryPct: number;
  flaggedRatePct: number;
  onTimePct: number;
  settlementPct: number;
  status: 'PROFITABLE' | 'BREAK-EVEN' | 'NON-PROFITABLE' | 'LOSS';
  transactions: ReportTransactionLine[];
}

export interface PeriodComparisonMetric {
  metric: string;
  label: string;
  unitType: 'mt' | 'currency' | 'rate' | 'count' | 'percent';
  current: number;
  previous: number;
  diff: number;
  pctChange: number;
  direction: 'up' | 'down' | 'flat';
}

const isPlaceholderText = (val?: string, extraBad: string[] = []): boolean => {
  const s = (val || '').trim();
  if (!s || s === '-' || s === '—' || s === 'N/A' || s === 'NA') return true;
  const u = s.toUpperCase();
  if (u === 'UNASSIGNED' || u === 'UNKNOWN' || u === 'NULL' || u === 'NONE') return true;
  return extraBad.some(b => u === b.toUpperCase());
};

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
    deductionTypes?: string[];
    deductionType?: string;
    detailAgencies?: string[];
  }
>(items: T[], filters: ReportFilterCriteria): T[] {
  if (!items || items.length === 0) return [];

  const hasDateWindow = Boolean(filters.dateFrom || filters.dateTo || filters.month || filters.financialYear);
  const fyBounds = filters.financialYear ? getFinancialYearBounds(filters.financialYear) : null;

  return items.filter(item => {
    if (filters.searchQuery) {
      const q = filters.searchQuery.toLowerCase().trim();
      const match =
        (item.saudaNo || '').toLowerCase().includes(q) ||
        (item.poNo || '').toLowerCase().includes(q) ||
        (item.mrNo || '').toLowerCase().includes(q) ||
        (item.voucherNo || '').toLowerCase().includes(q) ||
        (item.supplier || '').toLowerCase().includes(q) ||
        (item.broker || '').toLowerCase().includes(q) ||
        (item.individualBroker || '').toLowerCase().includes(q) ||
        (item.area || '').toLowerCase().includes(q) ||
        (item.agency || '').toLowerCase().includes(q) ||
        (item.grade || '').toLowerCase().includes(q);
      if (!match) return false;
    }

    const itemIsoDate = parseOptionalISODate(item.date);
    if (hasDateWindow) {
      // Strictly exclude records missing valid dates when a date/month/FY filter is active
      if (!itemIsoDate && !item.month && !item.financialYear) return false;
    }

    if (filters.financialYear) {
      const itemFy = item.financialYear || (itemIsoDate ? getFinancialYear(itemIsoDate) : '');
      if (itemFy) {
        if (itemFy !== filters.financialYear) return false;
      } else if (fyBounds && itemIsoDate) {
        if (itemIsoDate < fyBounds.from || itemIsoDate > fyBounds.to) return false;
      } else {
        return false;
      }
    }

    if (filters.month) {
      const itemMonth = item.month || (itemIsoDate ? itemIsoDate.substring(0, 7) : '');
      if (!itemMonth || itemMonth !== filters.month) return false;
    }

    if (filters.dateFrom) {
      if (!itemIsoDate || itemIsoDate < filters.dateFrom) return false;
    }
    if (filters.dateTo) {
      if (!itemIsoDate || itemIsoDate > filters.dateTo) return false;
    }

    if (filters.broker && (item.broker || '').trim().toUpperCase() !== filters.broker.trim().toUpperCase()) {
      return false;
    }
    if (filters.multiBrokers && filters.multiBrokers.length > 0) {
      const b = (item.broker || '').trim().toUpperCase();
      if (!filters.multiBrokers.some(mb => mb.trim().toUpperCase() === b)) return false;
    }

    if (filters.individualBroker && (item.individualBroker || '').trim().toUpperCase() !== filters.individualBroker.trim().toUpperCase()) {
      return false;
    }

    if (filters.supplier && (item.supplier || '').trim().toUpperCase() !== filters.supplier.trim().toUpperCase()) {
      return false;
    }
    if (filters.multiSuppliers && filters.multiSuppliers.length > 0) {
      const s = (item.supplier || '').trim().toUpperCase();
      if (!filters.multiSuppliers.some(ms => ms.trim().toUpperCase() === s)) return false;
    }

    if (filters.agency) {
      const target = filters.agency.trim().toUpperCase();
      const matchesDetail = Array.isArray(item.detailAgencies) && item.detailAgencies.some(a => a.trim().toUpperCase() === target);
      const parts = (item.agency || '').split(',').map(p => p.trim().toUpperCase());
      if (!matchesDetail && (item.agency || '').trim().toUpperCase() !== target && !parts.includes(target)) return false;
    }
    if (filters.multiAgencies && filters.multiAgencies.length > 0) {
      const targets = new Set(filters.multiAgencies.map(a => a.trim().toUpperCase()));
      const parts = (item.agency || '').split(',').map(p => p.trim().toUpperCase());
      const detailParts = Array.isArray(item.detailAgencies) ? item.detailAgencies.map(a => a.trim().toUpperCase()) : [];
      if (![...parts, ...detailParts].some(a => targets.has(a))) return false;
    }

    if (filters.area && (item.area || '').trim().toUpperCase() !== filters.area.trim().toUpperCase()) {
      return false;
    }
    if (filters.multiAreas && filters.multiAreas.length > 0) {
      const ar = (item.area || '').trim().toUpperCase();
      if (!filters.multiAreas.some(ma => ma.trim().toUpperCase() === ar)) return false;
    }

    if (filters.grade) {
      const target = filters.grade.trim().toUpperCase();
      const parts = (item.grade || '').split(',').map(p => p.trim().toUpperCase());
      if ((item.grade || '').trim().toUpperCase() !== target && !parts.includes(target)) return false;
    }
    if (filters.multiGrades && filters.multiGrades.length > 0) {
      const targets = new Set(filters.multiGrades.map(g => g.trim().toUpperCase()));
      const parts = (item.grade || '').split(',').map(p => p.trim().toUpperCase());
      if (!parts.some(g => targets.has(g))) return false;
    }

    if (filters.po && !(item.poNo || '').toUpperCase().includes(filters.po.trim().toUpperCase())) return false;
    if (filters.sauda && !(item.saudaNo || '').toUpperCase().includes(filters.sauda.trim().toUpperCase())) return false;
    if (filters.mrNo && !(item.mrNo || '').toUpperCase().includes(filters.mrNo.trim().toUpperCase())) return false;
    if (filters.voucherNo && !(item.voucherNo || '').toUpperCase().includes(filters.voucherNo.trim().toUpperCase())) return false;

    if (filters.saudaStatus && item.saudaStatus && item.saudaStatus !== filters.saudaStatus) return false;
    if (filters.arrivalStatus && item.arrivalStatus && item.arrivalStatus !== filters.arrivalStatus) return false;
    if (filters.inspectionStatus && item.inspectionStatus && item.inspectionStatus !== filters.inspectionStatus) return false;
    if (filters.paymentStatus && item.paymentStatus && item.paymentStatus !== filters.paymentStatus) return false;
    if (filters.settlementStatus && item.settlementStatus && item.settlementStatus !== filters.settlementStatus) return false;

    if (filters.deductionType) {
      const dtTarget = filters.deductionType.trim().toUpperCase();
      const hasType =
        (item.deductionType || '').toUpperCase().includes(dtTarget) ||
        (Array.isArray(item.deductionTypes) && item.deductionTypes.some(t => t.toUpperCase().includes(dtTarget)));
      if (!hasType) return false;
    }

    return true;
  });
}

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

    const poKey = !isPlaceholderText(t.poNo, ['Pending P.O.']) ? t.poNo.trim().toUpperCase() : '';
    if (poKey) scpPoSet.add(poKey);

    const saudaKey = !isPlaceholderText(t.saudaNo) ? t.saudaNo.trim().toUpperCase() : poKey || t.txnId || `SCP-${idx}`;
    scpSaudaAllSet.add(saudaKey);

    if (t.hasInspection) {
      scpSaudaInMillInspSet.add(saudaKey);
    } else if (poKey) {
      pendingArrivalPoSet.add(poKey);
    }

    if (!isPlaceholderText(t.supplier, ['Unassigned Supplier', 'Direct Supplier'])) {
      supplierSet.add(t.supplier.trim().toUpperCase());
    }
    if (!isPlaceholderText(t.broker, ['Direct', 'Direct Purchase'])) {
      brokerSet.add(t.broker.trim().toUpperCase());
    }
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

  let paymentPayableAmt = 0;
  let paymentPaidAmt = 0;
  let paymentPremiumAmt = 0;
  const premiumMrSet = new Set<string>();

  paymentOperations.forEach((p, idx) => {
    paymentPayableAmt += Number(p.payableAmount || 0);
    paymentPaidAmt += Number(p.paidAmount || 0);
    paymentPremiumAmt += Number(p.premiumAmount || 0);
    if (Number(p.premiumAmount || 0) > 0) {
      const mrKey = !isPlaceholderText(p.mrNo) ? p.mrNo.trim().toUpperCase() : p.voucherNo || p.id || `PAY-${idx}`;
      premiumMrSet.add(mrKey);
    }
  });

  let shortExcessDeductionAmt = 0;
  const shortExcessPoSet = new Set<string>();
  shortExcessItems.forEach((s, idx) => {
    const amt = Number(s.deductionAmount || 0);
    shortExcessDeductionAmt += amt;
    if (amt > 0) shortExcessPoSet.add((s.poNo || `SE-${idx}`).trim().toUpperCase());
  });

  // Authoritative unmatched pending counts so KPI cards match their drilldowns 1:1
  const finalArrivalCount = finalArrivalMrs.length;
  const millInspectionCount = millInspections.length;
  const unmatchedInspectionPendingCount = finalArrivalMrs.filter(m => !m.hasMillInspection).length;
  const unsettledInspectionCount = millInspections.filter(m => !m.hasSettlement).length;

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
    inspectionPendingCount: unmatchedInspectionPendingCount,
    finalArrivalCount,
    millInspectionCount,
    settlementPendingCount: unsettledInspectionCount
  };
}

export function calculateMasterBrokerPurchaseContribution(
  txns: ReportTransactionLine[],
  millInspections: MillInspectionQualityRecord[] = []
): MasterBrokerContributionRow[] {
  const receivedByBrokerFromInsp = new Map<string, number>();
  millInspections.forEach(mi => {
    const key = (String(mi.broker || '').trim() || 'Direct').toUpperCase();
    receivedByBrokerFromInsp.set(key, (receivedByBrokerFromInsp.get(key) || 0) + Number(mi.receivedMt || 0));
  });

  const map = new Map<string, {
    brokerName: string;
    poSet: Set<string>;
    saudaSet: Set<string>;
    supplierSet: Set<string>;
    purchaseQtyMt: number;
    receivedFromTxnMt: number;
    pendingMt: number;
    purchaseValue: number;
    transactions: ReportTransactionLine[];
  }>();

  txns.forEach(t => {
    const rawName = String(t.broker || '').trim() || 'Direct';
    const key = rawName.toUpperCase();
    if (!map.has(key)) {
      map.set(key, {
        brokerName: rawName,
        poSet: new Set<string>(),
        saudaSet: new Set<string>(),
        supplierSet: new Set<string>(),
        purchaseQtyMt: 0,
        receivedFromTxnMt: 0,
        pendingMt: 0,
        purchaseValue: 0,
        transactions: []
      });
    }
    const cur = map.get(key)!;
    if (t.poNo && t.poNo !== '-' && t.poNo !== 'Pending P.O.') cur.poSet.add(t.poNo.trim().toUpperCase());
    if (t.saudaNo && t.saudaNo !== '-') cur.saudaSet.add(t.saudaNo.trim().toUpperCase());
    if (t.supplier && t.supplier !== '-') cur.supplierSet.add(t.supplier.trim().toUpperCase());
    cur.purchaseQtyMt += Number(t.quantityMT || 0);
    cur.receivedFromTxnMt += Number(t.arrivedWeightMT || 0);
    cur.pendingMt += Number(t.pendingWeightMT || 0);
    cur.purchaseValue += Number(t.grossPurchaseValue || 0);
    cur.transactions.push(t);
  });

  const rowsRaw = Array.from(map.entries()).map(([key, cur]) => {
    const receivedMt = cur.receivedFromTxnMt > 0 ? cur.receivedFromTxnMt : (receivedByBrokerFromInsp.get(key) || 0);
    return {
      brokerName: cur.brokerName,
      poCount: cur.poSet.size || cur.transactions.length,
      saudaCount: cur.saudaSet.size || cur.transactions.length,
      supplierCount: cur.supplierSet.size,
      purchaseQtyMt: cur.purchaseQtyMt,
      receivedMt,
      pendingMt: cur.pendingMt,
      purchaseValue: cur.purchaseValue,
      avgPurchaseRate: cur.purchaseQtyMt > 0 ? cur.purchaseValue / (cur.purchaseQtyMt * 10) : 0,
      transactions: cur.transactions
    };
  });

  const totalQty = rowsRaw.reduce((s, r) => s + r.purchaseQtyMt, 0);
  const totalValue = rowsRaw.reduce((s, r) => s + r.purchaseValue, 0);
  const totalReceived = rowsRaw.reduce((s, r) => s + r.receivedMt, 0);

  return rowsRaw
    .sort((a, b) => b.purchaseQtyMt - a.purchaseQtyMt || b.purchaseValue - a.purchaseValue)
    .map((r, idx) => ({
      rank: idx + 1,
      ...r,
      qtyContributionPct: totalQty > 0 ? (r.purchaseQtyMt / totalQty) * 100 : 0,
      valueContributionPct: totalValue > 0 ? (r.purchaseValue / totalValue) * 100 : 0,
      receivedContributionPct: totalReceived > 0 ? (r.receivedMt / totalReceived) * 100 : 0
    }));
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
      : (entity === 'broker' ? 'DIRECT' : 'UNASSIGNED SUPPLIER');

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

      const penaltyGradeDown = Math.min(35, avgGradeDown * 2.5);
      const penaltyMoisture = Math.min(30, avgExcessMoisture * 4.0);
      const penaltyDust = Math.min(15, avgDust * 3.0);
      const penaltyNcv = Math.min(10, avgNcv * 3.0);
      const penaltyCt = Math.min(10, avgCtPct * 2.5);

      const performanceScore = Math.max(
        0,
        Math.min(100, Number((100 - penaltyGradeDown - penaltyMoisture - penaltyDust - penaltyNcv - penaltyCt).toFixed(2)))
      );
      const defectScore = Number((100 - performanceScore).toFixed(2));
      const cleanRatePct = g.lotCount > 0 ? (g.cleanLots / g.lotCount) * 100 : 100;

      let tier: MillInspectionRankingRow['tier'] = 'Excellent';
      if (performanceScore < 50) tier = 'Poor';
      else if (performanceScore < 70) tier = 'Watch';
      else if (performanceScore < 85) tier = 'Good';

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
        records: g.records
      };
    })
    .sort((a, b) => b.performanceScore - a.performanceScore || b.totalMt - a.totalMt);
}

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
        premiumMRSet.add(t.poNo || t.saudaNo || t.txnId || `TXN-${idx}`);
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
    if (t.supplier && t.supplier !== 'Unassigned Supplier' && t.supplier !== 'Direct Supplier' && t.supplier !== '-') supplierSet.add(t.supplier.trim().toUpperCase());
    if (t.broker && t.broker.trim().toUpperCase() !== 'DIRECT' && t.broker !== '-') brokerSet.add(t.broker.trim().toUpperCase());
    if (t.agency && t.agency !== '-' && !isInvalidAgency(t.agency)) agencySet.add(t.agency);
    if (t.area && t.area !== '-' && t.area !== 'Unassigned Area') areaSet.add(t.area);
    if (t.grade && t.grade !== '-' && t.grade.toUpperCase() !== 'NORMAL' && t.grade.toUpperCase() !== 'STANDARD GRADE' && t.grade.toUpperCase() !== 'NORMAL GRADE') {
      t.grade.split(',').forEach(p => {
        const g = p.trim();
        if (g) gradeSet.add(g.toUpperCase());
      });
    }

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

export function groupTransactionsByDimension(
  txns: ReportTransactionLine[],
  dimension: ReportGroupDimension,
  options?: { useSupplierForDirectBroker?: boolean }
): DimensionSummaryRow[] {
  type Accumulator = {
    key: string;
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
    poSet: Set<string>;
    flaggedCount: number;
    delayedCount: number;
    settledCount: number;
    completedArrivalCount: number;
    sumQtyRate: number;
    sumQtyBase: number;
    sumQtyMoist: number;
    txnSet: Set<string>;
    transactions: ReportTransactionLine[];
  };

  const map = new Map<string, Accumulator>();

  const ensureBucket = (displayKey: string, mapKey: string): Accumulator => {
    if (!map.has(mapKey)) {
      map.set(mapKey, {
        key: displayKey,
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
        poSet: new Set<string>(),
        flaggedCount: 0,
        delayedCount: 0,
        settledCount: 0,
        completedArrivalCount: 0,
        sumQtyRate: 0,
        sumQtyBase: 0,
        sumQtyMoist: 0,
        txnSet: new Set<string>(),
        transactions: []
      });
    }
    return map.get(mapKey)!;
  };

  const addAllocatedSlice = (
    displayKey: string,
    mapKey: string,
    t: ReportTransactionLine,
    shareRatio: number,
    sliceQty: number,
    sliceValue: number,
    sliceRate: number
  ) => {
    const cur = ensureBucket(displayKey, mapKey);
    cur.quantityMT += sliceQty;
    cur.arrivedMT += t.arrivedWeightMT * shareRatio;
    cur.pendingMT += t.pendingWeightMT * shareRatio;
    cur.purchaseValue += sliceValue;
    cur.baseRateValue += t.baseRateValue * shareRatio;
    cur.premiumAmount += t.premiumAmount * shareRatio;
    cur.deductionAmount += t.deductionAmount * shareRatio;
    cur.effectiveCost += t.effectiveCost * shareRatio;
    cur.realizationValue += t.realizationValue * shareRatio;
    cur.grossProfit += t.grossProfit * shareRatio;
    cur.paidAmount += t.paidAmount * shareRatio;
    cur.settledAmount += (t.settledAmount || 0) * shareRatio;
    cur.sumQtyRate += sliceQty * sliceRate;
    cur.sumQtyBase += sliceQty * t.baseRate;
    cur.sumQtyMoist += sliceQty * t.moisturePct;

    if (!cur.txnSet.has(t.txnId)) {
      cur.txnSet.add(t.txnId);
      cur.txnCount += 1;
      if (t.poNo && t.poNo !== '-') cur.poSet.add(t.poNo.trim().toUpperCase());
      if (t.isAbnormal || t.hasMismatch) cur.flaggedCount += 1;
      if (t.isDelayed) cur.delayedCount += 1;
      if (t.settlementStatus === 'SETTLED') cur.settledCount += 1;
      if (t.arrivalStatus === 'COMPLETED') cur.completedArrivalCount += 1;
      cur.transactions.push(t);
    }
  };

  txns.forEach(t => {
    if ((dimension === 'grade' || dimension === 'agency') && Array.isArray(t.poItemLines) && t.poItemLines.length > 0) {
      const totalLineMt = t.poItemLines.reduce((s, l) => s + Number(l.quantityMT || 0), 0);
      const totalLineVal = t.poItemLines.reduce((s, l) => s + Number(l.value || 0), 0);
      t.poItemLines.forEach(line => {
        let displayKey = dimension === 'agency' ? line.agency : line.grade;
        if (dimension === 'agency' && isInvalidAgency(displayKey)) displayKey = 'Direct Purchase / Head Office';
        displayKey = String(displayKey || '').trim() || 'UNASSIGNED';
        const ratio = totalLineMt > 0 ? (line.quantityMT / totalLineMt) : (totalLineVal > 0 ? (line.value / totalLineVal) : 1 / t.poItemLines!.length);
        const allocMt = t.quantityMT > 0 ? t.quantityMT * ratio : line.quantityMT;
        const allocVal = t.grossPurchaseValue > 0 ? t.grossPurchaseValue * ratio : line.value;
        addAllocatedSlice(displayKey, displayKey.toUpperCase(), t, ratio, allocMt, allocVal, line.rate || t.purchaseRate);
      });
      return;
    }

    if (dimension === 'mrNo') {
      const mrList = (t.mrNo || '').split(',').map(m => m.trim()).filter(Boolean);
      if (mrList.length > 1) {
        const ratio = 1 / mrList.length;
        mrList.forEach(mr => {
          addAllocatedSlice(mr, mr.toUpperCase(), t, ratio, t.quantityMT * ratio, t.grossPurchaseValue * ratio, t.purchaseRate);
        });
        return;
      }
    }

    let rawVal = '';
    if (dimension === 'broker') {
      rawVal = options?.useSupplierForDirectBroker
        ? resolveBusinessDimensionBroker(t.broker, t.supplier)
        : (String(t.broker || '').trim() || 'Direct');
    } else if (dimension === 'individualBroker') {
      rawVal = String(t.individualBroker || t.broker || '').trim() || 'Direct';
    } else if (dimension === 'agency') {
      rawVal = isInvalidAgency(t.agency) ? 'Direct Purchase / Head Office' : String(t.agency || '').trim();
    } else if (dimension === 'area') {
      rawVal = (!t.area || t.area === '-' || t.area === 'UNASSIGNED') ? 'Unassigned Area' : String(t.area).trim();
    } else if (dimension === 'month') {
      rawVal = t.month || 'Missing Date';
    } else if (dimension === 'date') {
      rawVal = t.date || 'Missing Date';
    } else if (dimension === 'mrNo') {
      rawVal = t.mrNo || 'Pending MR';
    } else {
      rawVal = String((t as any)[dimension] || '').trim() || 'UNASSIGNED';
    }

    const displayKey = String(rawVal).trim() || (dimension === 'broker' || dimension === 'individualBroker' ? 'Direct' : 'UNASSIGNED');
    const mapKey = (dimension === 'broker' || dimension === 'individualBroker' || dimension === 'supplier')
      ? displayKey.toUpperCase()
      : displayKey;

    addAllocatedSlice(displayKey, mapKey, t, 1, t.quantityMT, t.grossPurchaseValue, t.purchaseRate);
  });

  const rows = Array.from(map.values());
  const totalAllValue = rows.reduce((acc, r) => acc + r.purchaseValue, 0);
  const totalAllQty = rows.reduce((acc, r) => acc + r.quantityMT, 0);

  return rows
    .map(g => {
      const avgPurchaseRate = g.quantityMT > 0 ? g.sumQtyRate / g.quantityMT : 0;
      const avgBaseRate = g.quantityMT > 0 ? g.sumQtyBase / g.quantityMT : 0;
      const avgMoisture = g.quantityMT > 0 ? g.sumQtyMoist / g.quantityMT : 0;
      const profitPct = g.effectiveCost > 0 ? (g.grossProfit / g.effectiveCost) * 100 : 0;
      const premiumPct = g.baseRateValue > 0 ? (g.premiumAmount / g.baseRateValue) * 100 : 0;
      const deductionPct = g.purchaseValue > 0 ? (g.deductionAmount / g.purchaseValue) * 100 : 0;
      const businessSharePct = totalAllValue > 0 ? (g.purchaseValue / totalAllValue) * 100 : 0;
      const qtySharePct = totalAllQty > 0 ? (g.quantityMT / totalAllQty) * 100 : 0;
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
        poCount: g.poSet.size || g.txnCount,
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
        qtySharePct,
        deliveryPct,
        flaggedRatePct,
        onTimePct,
        settlementPct,
        status,
        transactions: g.transactions
      };
    })
    .sort((a, b) => {
      if (dimension === 'month' || dimension === 'date') {
        return a.key.localeCompare(b.key);
      }
      return b.purchaseValue - a.purchaseValue;
    });
}

export function calculatePeriodComparison(
  txns: ReportTransactionLine[],
  currentRange: { dateFrom: string; dateTo: string },
  previousRange: { dateFrom: string; dateTo: string }
): {
  metrics: PeriodComparisonMetric[];
  currentTxns: ReportTransactionLine[];
  previousTxns: ReportTransactionLine[];
} {
  const currentTxns = filterByReportCriteria(txns, { dateFrom: currentRange.dateFrom, dateTo: currentRange.dateTo });
  const previousTxns = filterByReportCriteria(txns, { dateFrom: previousRange.dateFrom, dateTo: previousRange.dateTo });

  const cur = calculateReportMetrics(currentTxns);
  const prev = calculateReportMetrics(previousTxns);

  const makeRow = (
    metric: string,
    label: string,
    unitType: PeriodComparisonMetric['unitType'],
    cVal: number,
    pVal: number
  ): PeriodComparisonMetric => {
    const diff = cVal - pVal;
    const pctChange = pVal !== 0 ? (diff / Math.abs(pVal)) * 100 : (cVal > 0 ? 100 : 0);
    const direction: PeriodComparisonMetric['direction'] = Math.abs(diff) < 0.001 ? 'flat' : diff > 0 ? 'up' : 'down';
    return { metric, label, unitType, current: cVal, previous: pVal, diff, pctChange, direction };
  };

  return {
    currentTxns,
    previousTxns,
    metrics: [
      makeRow('qty', 'Purchase Quantity (MT)', 'mt', cur.totalQuantityMT, prev.totalQuantityMT),
      makeRow('arrived', 'Arrived / Received (MT)', 'mt', cur.arrivedMT, prev.arrivedMT),
      makeRow('value', 'Purchase Value', 'currency', cur.totalPurchaseValue, prev.totalPurchaseValue),
      makeRow('pos', 'Purchase Order Count', 'count', cur.totalPOCount, prev.totalPOCount),
      makeRow('rate', 'Weighted Avg Rate / Qtl', 'rate', cur.weightedPurchaseRate, prev.weightedPurchaseRate),
      makeRow('paid', 'Disbursed Payments', 'currency', cur.totalPayment, prev.totalPayment),
      makeRow('premium', 'Total Premium Paid', 'currency', cur.totalPremium, prev.totalPremium),
      makeRow('deduction', 'Total Deductions', 'currency', cur.totalDeduction, prev.totalDeduction),
      makeRow('profit', 'Gross Margin / Variance', 'currency', cur.grossProfit, prev.grossProfit)
    ]
  };
}
