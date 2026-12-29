import { dbModule } from "../dbModule";
import { aggregatePremiumsFromTables, normalizeKey as normalizePayEngineKey } from "../paymentCalculationEngine";
import { calculateSattaDeduction } from "../sattaCalculation";
import { computeDashboardMetrics, computeInspectionMetrics } from "../dashboardCalculationService";
import {
  ReportTransactionLine,
  AllPoSummary,
  AllPoRecord,
  SystemReportDataset,
  PaymentOperationsVoucher,
  MillInspectionQualityRecord,
  FinalArrivalMrRef,
  TemporaryArrivalRecord,
  ShortExcessSummaryItem,
  AdvanceEligibleMrRecord,
  ApmcDetailRecord,
  DeliveryClaimRecord,
  SettlementRegisterRecord,
  AuditExceptionItem,
  BrokerGroupAssociation,
  DataCompletenessStatus,
  PoItemLine,
  DashboardPipelineSummary,
  ArrivalReportMrGroup,
  MoistureReportMrGroup,
  ArrCumInspReportRow
} from "../../types/systemReport.types";
import {
  normalizeToISODate,
  getYearMonth,
  getFinancialYear,
  isInvalidAgency,
  isInvalidArea
} from "./systemReportSanitizers";
import {
  computeShortExcessFromTables,
  getSeasonalMoistureLimit,
  ActiveMoistureRule
} from "./shortExcessCalculator";
import { createBrokerGroupResolver } from "./brokerGroupResolver";
import { calculateWeightTolerance } from "../../lib/weightTolerance";
import { buildArrivalReportMrGroups } from "./arrivalReportService";
import { buildMoistureReportMrGroups } from "./moistureReportService";
import { buildArrCumInspReportRows } from "./arrCumInspReportService";
import {
  aggregateFinalizedMrsForPo,
  evaluatePoAutoClosure,
  extractFinalArrivalNetWeightMt,
  extractInspectionNetWeightMt,
  extractPoClosureFlags,
  extractSettlementNetWeightMt,
  isValidFinalizedMrRecord,
  resolveClosureMrKey
} from "../../lib/poAutoClosure";
import {
  extractFinalArrivalMrNo,
  extractInspectionMrNo,
  extractRecordMrNo,
  normalizeFinalMrNo
} from "../../lib/mrNumberUtils";

export interface LoadedSystemReportData {
  allTransactions: ReportTransactionLine[];
  allPoSummary: AllPoSummary;
  paymentOperations: PaymentOperationsVoucher[];
  millInspections: MillInspectionQualityRecord[];
  finalArrivalMrs: FinalArrivalMrRef[];
  temporaryArrivals: TemporaryArrivalRecord[];
  shortExcessItems: ShortExcessSummaryItem[];
  advanceEligibleMrs: AdvanceEligibleMrRecord[];
  apmcDetails: ApmcDetailRecord[];
  deliveryClaims: DeliveryClaimRecord[];
  settlementRegister: SettlementRegisterRecord[];
  auditExceptions: AuditExceptionItem[];
  arrivalReportMrs: ArrivalReportMrGroup[];
  moistureReportMrs: MoistureReportMrGroup[];
  arrCumInspRows: ArrCumInspReportRow[];
  brokerGroupMap: Record<string, BrokerGroupAssociation>;
  dataStatus: DataCompletenessStatus;
  dashboardPipeline: DashboardPipelineSummary;
  brokerSettlementMap?: SystemReportDataset['brokerSettlementMap'];
  masterLists: SystemReportDataset['masterLists'];
}

let cachedReportResult: {
  data: LoadedSystemReportData;
  timestamp: number;
} | null = null;

let inFlightReportPromise: Promise<LoadedSystemReportData> | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('app-data-updated', () => {
    cachedReportResult = null;
  });
}

export async function loadAndProcessSystemReportData(forceRefresh = false): Promise<LoadedSystemReportData> {
  const now = Date.now();
  if (!forceRefresh && cachedReportResult && (now - cachedReportResult.timestamp) < 30000) {
    return cachedReportResult.data;
  }

  if (inFlightReportPromise) {
    return inFlightReportPromise;
  }

  inFlightReportPromise = (async () => {
    try {
      const failedTables: string[] = [];
      const safeFetch = async (tableName: string): Promise<any[]> => {
        try {
          const rows = await dbModule.fetchAll(tableName);
          return Array.isArray(rows) ? rows : [];
        } catch {
          failedTables.push(tableName);
          return [];
        }
      };

      const [
        pos,
        poDetails,
        scps,
        scpDetails,
        amad,
        finals,
        rawMatInspections,
        rawMatInspectionDetails,
        rawMillInspMasters,
        rawMillInspDetails,
        rawMatInspectionDeductions,
        rawMillInspDeductions,
        payments,
        paymentDetails,
        sattaRates,
        sattaDiffs,
        brokers,
        suppliers,
        agencies,
        areas,
        grades,
        markas,
        saudas,
        saudaQualityList,
        settlements,
        mrSettMaster,
        mrSettDetail,
        mRSetts,
        scpDeductions,
        materialMismatches,
        sattaMismatches,
        moistureLogicRows,
        rawBrokerGropuRows,
        rawBrokerGroupRows,
        returnLorries,
        returnLorryDetails
      ] = await Promise.all([
        safeFetch('purchase_master'),
        safeFetch('purchase_detail_master'),
        safeFetch('sauda_check_point'),
        safeFetch('sauda_check_point_details'),
        safeFetch('temporary_material_received'),
        safeFetch('final_arrival'),
        safeFetch('material_inspection'),
        safeFetch('material_inspection_details'),
        safeFetch('mill_inspection_master'),
        safeFetch('mill_inspection_detail'),
        safeFetch('material_inspection_deductions'),
        safeFetch('mill_inspection_deduction'),
        safeFetch('payment_master'),
        safeFetch('payment_details'),
        safeFetch('satta_base_rates'),
        safeFetch('satta_differentials'),
        safeFetch('broker_master'),
        safeFetch('supply_master'),
        safeFetch('agency_master'),
        safeFetch('area_master'),
        safeFetch('grade_master'),
        safeFetch('marka_master'),
        safeFetch('sauda_master'),
        safeFetch('sauda_quality_details'),
        safeFetch('settlement_master'),
        safeFetch('mr_settlement_master'),
        safeFetch('mr_settlement_detail'),
        safeFetch('m_r_settlement'),
        safeFetch('sauda_check_point_deductions'),
        safeFetch('material_mismatch'),
        safeFetch('satta_mismatch'),
        safeFetch('moisture_logic'),
        dbModule.fetchAll('broker_gropu').catch(() => []),
        dbModule.fetchAll('broker_group').catch(() => []),
        dbModule.fetchAll('return_lorry').catch(() => []),
        dbModule.fetchAll('return_lorry_details').catch(() => [])
      ]);

      const brokerGroupRows =
        Array.isArray(rawBrokerGropuRows) && rawBrokerGropuRows.length > 0
          ? rawBrokerGropuRows
          : Array.isArray(rawBrokerGroupRows)
            ? rawBrokerGroupRows
            : [];

      const dataStatus: DataCompletenessStatus = {
        status: failedTables.length === 0 ? 'complete' : failedTables.length >= 10 ? 'unavailable' : 'partial',
        failedTables,
        loadedAt: new Date().toISOString()
      };

    const inspections = [...(rawMatInspections || []), ...(rawMillInspMasters || [])].filter((r: any) => {
      const st = String(r?.status || '').trim().toUpperCase();
      return st !== 'CANCELLED' && st !== 'VOID' && st !== 'DELETED' && st !== 'REJECTED';
    });
    const inspectionDetails = [...(rawMatInspectionDetails || []), ...(rawMillInspDetails || [])];

    // Build early broker and entity lookups to properly resolve settlement brokers
    const brokerMap = new Map<string, string>();
    (brokers || []).forEach((b: any) => {
      const bCode = String(b.brok_code || b.broker_code || b.code || '').trim().toUpperCase();
      const bName = String(b.brok_name || b.broker_name || b.name || '').trim();
      if (bCode && bName) {
        brokerMap.set(bCode, bName);
        brokerMap.set(bName.toUpperCase(), bName);
      } else if (bName) {
        brokerMap.set(bName.toUpperCase(), bName);
      }
    });

    const brokerGroupResolver = createBrokerGroupResolver(brokerGroupRows || []);
    const resolveIndividualBroker = (rawBroker?: any, defaultValue: string = 'Direct'): string => {
      const cleanRaw = String(rawBroker || '').trim();
      if (!cleanRaw || cleanRaw === '-' || cleanRaw === '—' || /^n\/?a$/i.test(cleanRaw)) {
        return defaultValue;
      }
      return brokerMap.get(cleanRaw.toUpperCase()) || cleanRaw;
    };
    const resolveGroupedBroker = (rawBroker?: any, rawSupplier?: any, defaultValue: string = 'Direct'): string => {
      const cleanRaw = String(rawBroker || '').trim();
      const masterResolved = cleanRaw ? (brokerMap.get(cleanRaw.toUpperCase()) || cleanRaw) : '';
      return brokerGroupResolver.resolveBroker(masterResolved, rawSupplier, defaultValue);
    };

    const mrToMasterMap = new Map<string, any>();
    const poToBrokerMap = new Map<string, string>();
    const poToIndBrokerMap = new Map<string, string>();
    const mrToBrokerMap = new Map<string, string>();
    const mrToIndBrokerMap = new Map<string, string>();
    const poToSaudaMap = new Map<string, string>();
    const saudaToBrokerMap = new Map<string, string>();
    const saudaToIndBrokerMap = new Map<string, string>();

    (mrSettMaster || []).forEach((m: any) => {
      const mrNo = String(m.mr_no || '').trim().toUpperCase();
      const supp = String(m.supplier || m.supplier_name || '').trim();
      if (mrNo) {
        mrToMasterMap.set(mrNo, m);
        const brk = String(m.broker || '').trim();
        if (brk && brk !== '-' && brk !== '—') {
          mrToBrokerMap.set(mrNo, resolveGroupedBroker(brk, supp, 'Direct'));
          mrToIndBrokerMap.set(mrNo, resolveIndividualBroker(brk, 'Direct'));
        }
      }
      const pNo = String(m.po_no || '').trim().toUpperCase();
      const brk = String(m.broker || '').trim();
      if (pNo && brk && brk !== '-' && brk !== '—') {
        poToBrokerMap.set(pNo, resolveGroupedBroker(brk, supp, 'Direct'));
        poToIndBrokerMap.set(pNo, resolveIndividualBroker(brk, 'Direct'));
      }
    });

    (pos || []).forEach((p: any) => {
      const pNo = String(p.po_no || '').trim().toUpperCase();
      const brk = String(p.broker || '').trim();
      const supp = String(p.supplier || p.challan_supplier || p.party_name || '').trim();
      const sNo = String(p.sauda_no || '').trim();
      if (pNo) {
        if (brk && brk !== '-' && brk !== '—') {
          poToBrokerMap.set(pNo, resolveGroupedBroker(brk, supp, 'Direct'));
          poToIndBrokerMap.set(pNo, resolveIndividualBroker(brk, 'Direct'));
        }
        if (sNo) poToSaudaMap.set(pNo, sNo);
      }
    });

    (scps || []).forEach((s: any) => {
      const pNo = String(s.po_no || '').trim().toUpperCase();
      const sNo = String(s.sauda_no || '').trim();
      const brk = String(s.broker || '').trim();
      const supp = String(s.supplier || s.challan_supplier || s.party_name || '').trim();
      if (pNo) {
        if (brk && brk !== '-' && brk !== '—') {
          poToBrokerMap.set(pNo, resolveGroupedBroker(brk, supp, 'Direct'));
          poToIndBrokerMap.set(pNo, resolveIndividualBroker(brk, 'Direct'));
        }
        if (sNo) poToSaudaMap.set(pNo, sNo);
      }
    });

    (saudas || []).forEach((s: any) => {
      const sNo = String(s.sauda_no || '').trim().toUpperCase();
      const brk = String(s.broker || '').trim();
      const supp = String(s.supplier || s.challan_supplier || '').trim();
      if (sNo && brk && brk !== '-' && brk !== '—') {
        saudaToBrokerMap.set(sNo, resolveGroupedBroker(brk, supp, 'Direct'));
        saudaToIndBrokerMap.set(sNo, resolveIndividualBroker(brk, 'Direct'));
      }
    });

    // Group details by mr_no for reliable joining
    const detailsByMr = new Map<string, any[]>();
    (mrSettDetail || []).forEach((d: any) => {
      const mr = String(d.mr_no || '').trim().toUpperCase();
      if (!detailsByMr.has(mr)) detailsByMr.set(mr, []);
      detailsByMr.get(mr)!.push(d);
    });

    const brokerSettlementMap: SystemReportDataset['brokerSettlementMap'] = {};

    const addDeductionTypeToEntry = (entry: any, rawType: any) => {
      if (!rawType) return;
      if (typeof rawType === 'object') {
        rawType = rawType.deduction_type || rawType.adjust_type || rawType.type || rawType.name || '';
      }
      const str = String(rawType || '').trim();
      if (!str || str === '-' || str === '—' || str.toLowerCase() === 'none' || str === '[object Object]') return;
      str.split(/[\n,;/]+/).forEach(t => {
        const clean = t.trim();
        if (clean && clean !== '[object Object]' && !entry.deductionTypes.includes(clean)) {
          entry.deductionTypes.push(clean);
        }
      });
    };

    const getBrokerEntry = (name: string, supplierName?: string) => {
      const cleanName = resolveGroupedBroker(name, supplierName, 'Direct');
      const upper = cleanName.toUpperCase();
      if (!brokerSettlementMap[upper]) {
        brokerSettlementMap[upper] = {
          moistureClaim: 0,
          moistureSett: 0,
          dustClaim: 0,
          dustSett: 0,
          gradedownClaim: 0,
          gradedownSett: 0,
          moistCount: 0,
          dustCount: 0,
          gdCount: 0,
          shortExcess: 0,
          otherDeductionAmount: 0,
          deductionTypes: [],
          allDeductionValue: 0,
          inspMoistSum: 0,
          inspMoistCount: 0,
          inspDustSum: 0,
          inspDustCount: 0,
          inspGdSum: 0,
          inspGdCount: 0,
          moistureSettAvg: 0,
          dustSettAvg: 0,
          gradedownSettAvg: 0,
          details: []
        };
      }
      return { entry: brokerSettlementMap[upper], cleanName };
    };

    const processedMrKeySet = new Set<string>();

    const processSettlementRow = (s: any, src: string = 'settlement') => {
      const mrNo = String(s.mr_no || s.arrival_no || '').trim().toUpperCase();
      if (mrNo) processedMrKeySet.add(mrNo);
      let rawBrk = String(s.broker || '').trim();
      const poNo = String(s.po_no || '').trim().toUpperCase();
      const saudaNo = String(s.sauda_no || (poNo ? poToSaudaMap.get(poNo) : '') || '').trim().toUpperCase();

      if (!rawBrk && mrNo) rawBrk = mrToBrokerMap.get(mrNo) || '';
      if (!rawBrk && poNo) rawBrk = poToBrokerMap.get(poNo) || '';
      if (!rawBrk && saudaNo) rawBrk = saudaToBrokerMap.get(saudaNo) || '';

      const { entry, cleanName } = getBrokerEntry(rawBrk, String(s.supplier || s.supplier_name || '').trim());

      const moistClaim = Number(s.moist_claim ?? s.claim_moisture ?? s.summary_delivery_claim ?? 0);
      const moistSett = Number(s.moist_sett ?? 0);
      const dustClaim = Number(s.dust_claim ?? s.claim_dust ?? s.summary_rate_wt_claim ?? 0);
      const dustSett = Number(s.dust_sett ?? 0);
      const gdClaim = Number(s.gd_claim ?? s.claim_grade_down ?? s.summary_misc_less ?? 0);
      const gdSett = Number(s.gd_sett ?? 0);
      const short = Number(s.val_ex_short || s.short_excess || 0);
      
      const rawDedType = s.summary_deduction_type || s.deduction_type || s.adjust_type || '';
      addDeductionTypeToEntry(entry, rawDedType);

      const specificOtherDed = Number(s.summary_deduction_amount || s.val_less_amt || s.val_less_amount || s.deduction_amount || 0);
      const totalDedAmt = Number(s.val_less_amt || s.val_less_amount || s.summary_deduction_amount || s.summary_less_amount || s.claim_settlement || s.deduction_amount || (short + specificOtherDed) || 0);

      if (moistClaim > 0 || moistSett > 0) {
        entry.moistureClaim += moistClaim;
        entry.moistureSett += moistSett;
        entry.moistCount = (entry.moistCount || 0) + 1;
      }
      if (dustClaim > 0 || dustSett > 0) {
        entry.dustClaim += dustClaim;
        entry.dustSett += dustSett;
        entry.dustCount = (entry.dustCount || 0) + 1;
      }
      if (gdClaim > 0 || gdSett > 0) {
        entry.gradedownClaim += gdClaim;
        entry.gradedownSett += gdSett;
        entry.gdCount = (entry.gdCount || 0) + 1;
      }
      entry.shortExcess += short;
      entry.otherDeductionAmount = (entry.otherDeductionAmount || 0) + specificOtherDed;
      entry.allDeductionValue += (totalDedAmt > 0 ? totalDedAmt : (short + specificOtherDed));

      entry.details.push({
        broker: cleanName,
        mr_no: mrNo || '-',
        po_no: poNo || '-',
        moist_claim: moistClaim,
        moist_sett: moistSett,
        dust_claim: dustClaim,
        dust_sett: dustSett,
        gd_claim: gdClaim,
        gd_sett: gdSett,
        summary_delivery_claim: moistClaim || moistSett,
        summary_rate_wt_claim: dustClaim || dustSett,
        summary_misc_less: gdClaim || gdSett,
        summary_less_amount: totalDedAmt,
        val_less_amt: Number(s.val_less_amt || 0),
        val_less_amount: Number(s.val_less_amount || 0),
        val_ex_short: short,
        summary_deduction_type: rawDedType || '-',
        summary_deduction_rate: Number(s.summary_deduction_rate || 0),
        summary_deduction_qty: Number(s.summary_deduction_qty || 0),
        summary_deduction_amount: specificOtherDed,
        deductions: totalDedAmt > 0 ? totalDedAmt : (short + specificOtherDed),
        lorry_number: s.lorry_number || s.lorry_no || '-'
      });
    };

    // 1. Process mr_settlement_master with its child details
    (mrSettMaster || []).forEach((m: any) => {
      const mrNo = String(m.mr_no || '').trim().toUpperCase();
      processedMrKeySet.add(mrNo);
      let rawBrk = String(m.broker || '').trim();
      const poNo = String(m.po_no || '').trim().toUpperCase();
      const saudaNo = String(m.sauda_no || poToSaudaMap.get(poNo) || '').trim().toUpperCase();

      if (!rawBrk && mrNo) rawBrk = mrToBrokerMap.get(mrNo) || '';
      if (!rawBrk && poNo) rawBrk = poToBrokerMap.get(poNo) || '';
      if (!rawBrk && saudaNo) rawBrk = saudaToBrokerMap.get(saudaNo) || '';

      const { entry, cleanName } = getBrokerEntry(rawBrk, String(m.supplier || m.supplier_name || '').trim());

      const mrDetails = detailsByMr.get(mrNo) || [];
      let mrMoistClaim = 0;
      let mrMoistSett = 0;
      let mrDustClaim = 0;
      let mrDustSett = 0;
      let mrGdClaim = 0;
      let mrGdSett = 0;
      let mrClaimSett = 0;

      if (mrDetails.length > 0) {
        mrDetails.forEach(d => {
          mrMoistClaim += Number(d.moist_claim || 0);
          mrMoistSett += Number(d.moist_sett || 0);
          mrDustClaim += Number(d.dust_claim || 0);
          mrDustSett += Number(d.dust_sett || 0);
          mrGdClaim += Number(d.gd_claim || 0);
          mrGdSett += Number(d.gd_sett || 0);
          mrClaimSett += Number(d.claim_settlement || 0);
          addDeductionTypeToEntry(entry, d.adjust_type || d.deduction_type);
        });
      } else {
        mrMoistClaim = Number(m.moist_claim || m.summary_delivery_claim || 0);
        mrMoistSett = Number(m.moist_sett || 0);
        mrDustClaim = Number(m.dust_claim || m.summary_rate_wt_claim || 0);
        mrDustSett = Number(m.dust_sett || 0);
        mrGdClaim = Number(m.gd_claim || 0);
        mrGdSett = Number(m.gd_sett || 0);
      }

      const rawType = m.summary_deduction_type || '';
      addDeductionTypeToEntry(entry, rawType);
      if (Array.isArray(m.deductions)) {
        m.deductions.forEach((d: any) => addDeductionTypeToEntry(entry, d.deduction_type));
      }

      const short = Number(m.val_ex_short || 0);
      const specificOtherDed = Number(m.summary_deduction_amount || m.val_less_amt || m.val_less_amount || 0);
      const dedVal = Number(m.val_less_amt || m.val_less_amount || m.summary_deduction_amount || m.summary_less_amount || 0) || mrClaimSett;

      if (mrMoistClaim > 0 || mrMoistSett > 0) {
        entry.moistureClaim += mrMoistClaim;
        entry.moistureSett += mrMoistSett;
        entry.moistCount = (entry.moistCount || 0) + 1;
      }
      if (mrDustClaim > 0 || mrDustSett > 0) {
        entry.dustClaim += mrDustClaim;
        entry.dustSett += mrDustSett;
        entry.dustCount = (entry.dustCount || 0) + 1;
      }
      if (mrGdClaim > 0 || mrGdSett > 0) {
        entry.gradedownClaim += mrGdClaim;
        entry.gradedownSett += mrGdSett;
        entry.gdCount = (entry.gdCount || 0) + 1;
      }
      entry.shortExcess += short;
      entry.otherDeductionAmount = (entry.otherDeductionAmount || 0) + specificOtherDed;
      entry.allDeductionValue += (dedVal > 0 ? dedVal : (short + specificOtherDed));

      if (mrDetails.length > 0) {
        mrDetails.forEach(d => {
          entry.details.push({
            broker: cleanName,
            mr_no: m.mr_no || d.mr_no || '-',
            po_no: m.po_no || d.po_no || '-',
            moist_claim: Number(d.moist_claim || 0),
            moist_sett: Number(d.moist_sett || 0),
            dust_claim: Number(d.dust_claim || 0),
            dust_sett: Number(d.dust_sett || 0),
            gd_claim: Number(d.gd_claim || 0),
            gd_sett: Number(d.gd_sett || 0),
            summary_delivery_claim: Number(d.moist_claim || d.moist_sett || m.summary_delivery_claim || 0),
            summary_rate_wt_claim: Number(d.dust_claim || d.dust_sett || m.summary_rate_wt_claim || 0),
            summary_misc_less: Number(d.gd_claim || d.gd_sett || m.summary_misc_less || 0),
            summary_less_amount: Number(m.summary_less_amount || d.claim_settlement || 0),
            val_less_amt: Number(m.val_less_amt || 0),
            val_less_amount: Number(m.val_less_amount || 0),
            val_ex_short: short,
            summary_deduction_type: d.adjust_type || m.summary_deduction_type || '-',
            summary_deduction_rate: Number(m.summary_deduction_rate || d.rate_value || 0),
            summary_deduction_qty: Number(d.quantity || m.summary_deduction_qty || 0),
            summary_deduction_amount: Number(d.claim_settlement || m.summary_deduction_amount || 0),
            deductions: Number(d.claim_settlement || m.summary_deduction_amount || dedVal || 0),
            lorry_number: m.lorry_number || m.lorry_no || '-'
          });
        });
      } else {
        entry.details.push({
          broker: cleanName,
          mr_no: m.mr_no || '-',
          po_no: m.po_no || '-',
          moist_claim: mrMoistClaim,
          moist_sett: mrMoistSett,
          dust_claim: mrDustClaim,
          dust_sett: mrDustSett,
          gd_claim: mrGdClaim,
          gd_sett: mrGdSett,
          summary_delivery_claim: mrMoistClaim || mrMoistSett,
          summary_rate_wt_claim: mrDustClaim || mrDustSett,
          summary_misc_less: mrGdClaim || mrGdSett,
          summary_less_amount: Number(m.summary_less_amount || 0),
          val_less_amt: Number(m.val_less_amt || 0),
          val_less_amount: Number(m.val_less_amount || 0),
          val_ex_short: short,
          summary_deduction_type: m.summary_deduction_type || '-',
          summary_deduction_rate: Number(m.summary_deduction_rate || 0),
          summary_deduction_qty: Number(m.summary_deduction_qty || 0),
          summary_deduction_amount: Number(m.summary_deduction_amount || 0),
          deductions: dedVal > 0 ? dedVal : (short + specificOtherDed),
          lorry_number: m.lorry_number || m.lorry_no || '-'
        });
      }
    });

    // 2. Process any mr_settlement_detail with no master
    (mrSettDetail || []).forEach((d: any) => {
      const mrNo = String(d.mr_no || '').trim().toUpperCase();
      if (!processedMrKeySet.has(mrNo)) {
        processedMrKeySet.add(mrNo);
        let rawBrk = String(d.broker || '').trim();
        if (!rawBrk && mrNo) rawBrk = mrToBrokerMap.get(mrNo) || '';
        const { entry, cleanName } = getBrokerEntry(rawBrk, String(d.supplier || d.supplier_name || '').trim());

        const moistClaim = Number(d.moist_claim || 0);
        const moistSett = Number(d.moist_sett || 0);
        const dustClaim = Number(d.dust_claim || 0);
        const dustSett = Number(d.dust_sett || 0);
        const gdClaim = Number(d.gd_claim || 0);
        const gdSett = Number(d.gd_sett || 0);
        const claimSett = Number(d.claim_settlement || 0);
        addDeductionTypeToEntry(entry, d.adjust_type || d.deduction_type);

        if (moistClaim > 0 || moistSett > 0) {
          entry.moistureClaim += moistClaim;
          entry.moistureSett += moistSett;
          entry.moistCount = (entry.moistCount || 0) + 1;
        }
        if (dustClaim > 0 || dustSett > 0) {
          entry.dustClaim += dustClaim;
          entry.dustSett += dustSett;
          entry.dustCount = (entry.dustCount || 0) + 1;
        }
        if (gdClaim > 0 || gdSett > 0) {
          entry.gradedownClaim += gdClaim;
          entry.gradedownSett += gdSett;
          entry.gdCount = (entry.gdCount || 0) + 1;
        }
        entry.otherDeductionAmount = (entry.otherDeductionAmount || 0) + claimSett;
        entry.allDeductionValue += claimSett;

        entry.details.push({
          broker: cleanName,
          mr_no: d.mr_no || '-',
          po_no: d.po_no || '-',
          moist_claim: moistClaim,
          moist_sett: moistSett,
          dust_claim: dustClaim,
          dust_sett: dustSett,
          gd_claim: gdClaim,
          gd_sett: gdSett,
          summary_delivery_claim: moistClaim || moistSett,
          summary_rate_wt_claim: dustClaim || dustSett,
          summary_misc_less: gdClaim || gdSett,
          summary_less_amount: claimSett,
          val_less_amt: 0,
          val_less_amount: 0,
          val_ex_short: 0,
          summary_deduction_type: d.adjust_type || '-',
          summary_deduction_rate: Number(d.rate_value || 0),
          summary_deduction_qty: Number(d.quantity || 0),
          summary_deduction_amount: claimSett,
          deductions: claimSett,
          lorry_number: '-'
        });
      }
    });

    // 3. Process m_r_settlement table
    (mRSetts || []).forEach(m => {
      const mrNo = String(m.mr_no || '').trim().toUpperCase();
      if (!processedMrKeySet.has(mrNo)) {
        let rawBrk = String(m.broker || '').trim();
        if (!rawBrk && mrNo) rawBrk = mrToBrokerMap.get(mrNo) || '';
        const { entry, cleanName } = getBrokerEntry(rawBrk, String(m.supplier || m.supplier_name || '').trim());
        const moistClaim = Number(m.moist_claim || 0);
        const moistSett = Number(m.moist_sett || 0);
        const dustClaim = Number(m.dust_claim || 0);
        const dustSett = Number(m.dust_sett || 0);
        const gdClaim = Number(m.gd_claim || 0);
        const gdSett = Number(m.gd_sett || 0);
        const short = Number(m.val_ex_short || m.short_excess || 0);
        const ded = Number(m.claim_settlement || m.deductions || (short) || 0);

        if (moistClaim > 0 || moistSett > 0) {
          entry.moistureClaim += moistClaim;
          entry.moistureSett += moistSett;
          entry.moistCount = (entry.moistCount || 0) + 1;
        }
        if (dustClaim > 0 || dustSett > 0) {
          entry.dustClaim += dustClaim;
          entry.dustSett += dustSett;
          entry.dustCount = (entry.dustCount || 0) + 1;
        }
        if (gdClaim > 0 || gdSett > 0) {
          entry.gradedownClaim += gdClaim;
          entry.gradedownSett += gdSett;
          entry.gdCount = (entry.gdCount || 0) + 1;
        }
        entry.shortExcess += short;
        entry.allDeductionValue += ded;

        entry.details.push({
          broker: cleanName,
          mr_no: m.mr_no || '-',
          po_no: m.po_no || '-',
          moist_claim: moistClaim,
          moist_sett: moistSett,
          dust_claim: dustClaim,
          dust_sett: dustSett,
          gd_claim: gdClaim,
          gd_sett: gdSett,
          summary_delivery_claim: moistClaim || moistSett,
          summary_rate_wt_claim: dustClaim || dustSett,
          summary_misc_less: gdClaim || gdSett,
          summary_less_amount: ded,
          val_less_amt: 0,
          val_less_amount: 0,
          val_ex_short: short,
          summary_deduction_type: '-',
          summary_deduction_rate: 0,
          summary_deduction_qty: 0,
          summary_deduction_amount: ded,
          deductions: ded,
          lorry_number: m.lorry_number || '-'
        });
      }
    });

    // 4. Process settlements
    (settlements || []).forEach(s => processSettlementRow(s, 'settlement'));

    // 5. Dedicated calculation for Broker Wise Deductions from material_inspection:
    // Moisture Sett (%): claim_moisture
    // Dust Sett (%): claim_dust
    // Gradedown Sett (%): claim_grade_down
    // Formula: SUM(field_value) / COUNT(rows where field_value > 0)
    // Rows where value is 0 or non-positive are strictly ignored and excluded from the count.
    (inspections || []).forEach((insp: any) => {
      let rawBrk = String(insp.broker_name || insp.broker || '').trim();
      const mrNo = String(insp.mr_no || insp.arrival_no || '').trim().toUpperCase();
      const poNo = String(insp.po_no || '').trim().toUpperCase();
      const saudaNo = String(insp.sauda_no || (poNo ? poToSaudaMap.get(poNo) : '') || '').trim().toUpperCase();

      if (!rawBrk && mrNo) rawBrk = mrToBrokerMap.get(mrNo) || '';
      if (!rawBrk && poNo) rawBrk = poToBrokerMap.get(poNo) || '';
      if (!rawBrk && saudaNo) rawBrk = saudaToBrokerMap.get(saudaNo) || '';

      const { entry, cleanName } = getBrokerEntry(rawBrk, String(insp.supplier_name || insp.supplier || insp.party_name || '').trim());

      // Extract values strictly from the specified database mappings:
      // Moisture Sett (%): claim_moisture
      // Dust Sett (%): claim_dust
      // Gradedown Sett (%): claim_grade_down
      let claimMoist = Number(insp.claim_moisture ?? insp.moisture_claim ?? 0);
      let claimDust = Number(insp.claim_dust ?? insp.dust_claim ?? 0);
      let claimGd = Number(insp.claim_grade_down ?? insp.grade_down_claim ?? 0);
      let settMoist = Number(insp.settlement_moisture ?? 0);
      let settDust = Number(insp.settlement_dust ?? 0);
      let settGd = Number(insp.settlement_grade_down ?? 0);

      const rawGrid = insp.grid_details || insp.details;
      if (rawGrid) {
        try {
          const arr = typeof rawGrid === 'string' ? JSON.parse(rawGrid) : rawGrid;
          if (Array.isArray(arr) && arr.length > 0) {
            if (claimMoist === 0) {
              const f = arr.find((x: any) => Number(x.claim_moisture || x.moisture_claim || 0) > 0);
              if (f) claimMoist = Number(f.claim_moisture || f.moisture_claim || 0);
            }
            if (claimDust === 0) {
              const f = arr.find((x: any) => Number(x.claim_dust || x.dust_claim || 0) > 0);
              if (f) claimDust = Number(f.claim_dust || f.dust_claim || 0);
            }
            if (claimGd === 0) {
              const f = arr.find((x: any) => Number(x.claim_grade_down || x.grade_down_claim || 0) > 0);
              if (f) claimGd = Number(f.claim_grade_down || f.grade_down_claim || 0);
            }
            if (settMoist === 0) {
              const f = arr.find((x: any) => Number(x.settlement_moisture || 0) > 0);
              if (f) settMoist = Number(f.settlement_moisture || 0);
            }
            if (settDust === 0) {
              const f = arr.find((x: any) => Number(x.settlement_dust || 0) > 0);
              if (f) settDust = Number(f.settlement_dust || 0);
            }
            if (settGd === 0) {
              const f = arr.find((x: any) => Number(x.settlement_grade_down || 0) > 0);
              if (f) settGd = Number(f.settlement_grade_down || 0);
            }
          }
        } catch (e) {
          // ignore
        }
      }

      // SUM(field_value) / COUNT(rows where field_value > 0). Values <= 0 are strictly excluded.
      if (!isNaN(claimMoist) && claimMoist > 0) {
        entry.inspMoistSum = (entry.inspMoistSum || 0) + claimMoist;
        entry.inspMoistCount = (entry.inspMoistCount || 0) + 1;
      }

      if (!isNaN(claimDust) && claimDust > 0) {
        entry.inspDustSum = (entry.inspDustSum || 0) + claimDust;
        entry.inspDustCount = (entry.inspDustCount || 0) + 1;
      }

      if (!isNaN(claimGd) && claimGd > 0) {
        entry.inspGdSum = (entry.inspGdSum || 0) + claimGd;
        entry.inspGdCount = (entry.inspGdCount || 0) + 1;
      }

      const short = Number(insp.short_excess || insp.val_ex_short || 0);
      const dedAmt = Number(insp.deduction_amount || 0);
      const dedType = insp.deduction_type || insp.deduction_types || insp.summary_deduction_type || '';
      addDeductionTypeToEntry(entry, dedType);

      if (mrNo && !processedMrKeySet.has(mrNo)) {
        processedMrKeySet.add(mrNo);
        entry.shortExcess += short;
        entry.otherDeductionAmount = (entry.otherDeductionAmount || 0) + dedAmt;
        entry.allDeductionValue += (dedAmt > 0 ? dedAmt : short);
      }

      // Populate details array for modal drill-down
      const existingDetail = entry.details.find((d: any) => d.mr_no && mrNo && String(d.mr_no).trim().toUpperCase() === mrNo);
      if (existingDetail) {
        if ((!existingDetail.moist_claim || existingDetail.moist_claim === 0) && claimMoist > 0) existingDetail.moist_claim = claimMoist;
        if ((!existingDetail.moist_sett || existingDetail.moist_sett === 0) && settMoist > 0) existingDetail.moist_sett = settMoist;
        if ((!existingDetail.dust_claim || existingDetail.dust_claim === 0) && claimDust > 0) existingDetail.dust_claim = claimDust;
        if ((!existingDetail.dust_sett || existingDetail.dust_sett === 0) && settDust > 0) existingDetail.dust_sett = settDust;
        if ((!existingDetail.gd_claim || existingDetail.gd_claim === 0) && claimGd > 0) existingDetail.gd_claim = claimGd;
        if ((!existingDetail.gd_sett || existingDetail.gd_sett === 0) && settGd > 0) existingDetail.gd_sett = settGd;
        if (!existingDetail.lorry_number || existingDetail.lorry_number === '-') {
          existingDetail.lorry_number = insp.lorry_number || insp.lorry_no || '-';
        }
      } else {
        entry.details.push({
          broker: cleanName,
          mr_no: mrNo || '-',
          po_no: poNo || '-',
          moist_claim: claimMoist,
          moist_sett: settMoist,
          dust_claim: claimDust,
          dust_sett: settDust,
          gd_claim: claimGd,
          gd_sett: settGd,
          summary_delivery_claim: claimMoist,
          summary_rate_wt_claim: claimDust,
          summary_misc_less: claimGd,
          summary_less_amount: dedAmt,
          val_less_amt: 0,
          val_less_amount: 0,
          val_ex_short: short,
          summary_deduction_type: dedType || '-',
          summary_deduction_rate: Number(insp.deduction_rate || 0),
          summary_deduction_qty: Number(insp.deduction_qty || 0),
          summary_deduction_amount: dedAmt,
          deductions: dedAmt || short,
          lorry_number: insp.lorry_number || insp.lorry_no || '-'
        });
      }
    });

    // Finalize averages for all broker entries strictly using material_inspection formula:
    // SUM(field_value) / COUNT(rows where field_value > 0)
    // Any broker with count 0 gets 0 (displays as '—'), never falling back to unrelated fields.
    Object.values(brokerSettlementMap).forEach(entry => {
      // 1. Moisture Sett (%): SUM(claim_moisture) / COUNT(claim_moisture > 0)
      const moistCount = (entry.inspMoistCount || 0);
      const moistSum = (entry.inspMoistSum || 0);
      entry.moistureSettAvg = moistCount > 0 ? (moistSum / moistCount) : 0;
      entry.moistureClaim = moistSum;
      entry.moistCount = moistCount;

      // 2. Dust Sett (%): SUM(claim_dust) / COUNT(claim_dust > 0)
      const dustCount = (entry.inspDustCount || 0);
      const dustSum = (entry.inspDustSum || 0);
      entry.dustSettAvg = dustCount > 0 ? (dustSum / dustCount) : 0;
      entry.dustClaim = dustSum;
      entry.dustCount = dustCount;

      // 3. Gradedown Sett (%): SUM(claim_grade_down) / COUNT(claim_grade_down > 0)
      const gdCount = (entry.inspGdCount || 0);
      const gdSum = (entry.inspGdSum || 0);
      entry.gradedownSettAvg = gdCount > 0 ? (gdSum / gdCount) : 0;
      entry.gradedownClaim = gdSum;
      entry.gdCount = gdCount;
    });

    // Build Master Lookup Maps
    const gradeMap = new Map<string, string>();
    (grades || []).forEach((g: any) => {
      const gCode = String(g.grade_code || '').trim().toUpperCase();
      const gName = String(g.grade_name || g.name || '').trim().toUpperCase();
      if (gCode && gName) {
        gradeMap.set(gCode, gName);
        gradeMap.set(gName, gName);
      } else if (gName) {
        gradeMap.set(gName, gName);
      }
    });

    const markaSet = new Set<string>();
    (markas || []).forEach((m: any) => {
      if (m.marka_code) markaSet.add(String(m.marka_code).trim().toUpperCase());
      if (m.marka_name) markaSet.add(String(m.marka_name).trim().toUpperCase());
      if (m.name) markaSet.add(String(m.name).trim().toUpperCase());
    });
    // Common trade markas that might not be in db
    ['AJAY', 'BALAJI', 'TULSI/H', 'TULSI', 'AA', 'NO MARK', 'BTR', 'SUPERIOR', 'NORMAL'].forEach(m => markaSet.add(m));

    const INVALID_GRADE_SET = new Set([
      'NORMAL', 'NORMAL GRADE', 'STANDARD', 'STANDARD GRADE', 'PO_TYPE', 'UNASSIGNED', 'DIRECT', 'N/A', '-', '', 'BALES',
      ...Array.from(markaSet)
    ]);

    // Build Sauda Master & Sauda Quality Maps for reliable grade resolution
    const saudaMasterMap = new Map<string, any>();
    (saudas || []).forEach((s: any) => {
      const sNo = String(s.sauda_no || '').trim().toUpperCase();
      if (sNo) saudaMasterMap.set(sNo, s);
      if (s.id) saudaMasterMap.set(String(s.id), s);
      if (s.sauda_id) saudaMasterMap.set(String(s.sauda_id), s);
    });

    const saudaQualityMap = new Map<string, any[]>();
    (saudaQualityList || []).forEach((sq: any) => {
      const sId = String(sq.sauda_id || sq.sauda_no || '').trim().toUpperCase();
      if (sId) {
        const list = saudaQualityMap.get(sId) || [];
        list.push(sq);
        saudaQualityMap.set(sId, list);
      }
    });

    const resolveGradeName = (rawName?: string, rawCode?: string, saudaNo?: string, poNo?: string): string => {
      const cleanName = String(rawName || '').trim();
      const cleanCode = String(rawCode || '').trim();
      const sNoClean = String(saudaNo || '').trim().toUpperCase();
      const pNoClean = String(poNo || '').trim().toUpperCase();

      // Check grade_master match by name or code
      if (cleanName && gradeMap.has(cleanName.toUpperCase())) {
        return gradeMap.get(cleanName.toUpperCase())!;
      }
      if (cleanCode && gradeMap.has(cleanCode.toUpperCase())) {
        return gradeMap.get(cleanCode.toUpperCase())!;
      }

      if (cleanName && !INVALID_GRADE_SET.has(cleanName.toUpperCase()) && !markaSet.has(cleanName.toUpperCase())) {
        return cleanName;
      }
      if (cleanCode && !INVALID_GRADE_SET.has(cleanCode.toUpperCase()) && !markaSet.has(cleanCode.toUpperCase())) {
        return cleanCode;
      }

      // Check sauda quality details (quality/grade)
      const qList = (sNoClean ? saudaQualityMap.get(sNoClean) : undefined) || (pNoClean ? saudaQualityMap.get(pNoClean) : undefined);
      if (qList && qList.length > 0) {
        for (const q of qList) {
          const qVal = String(q.quality || q.grade_name || q.grade_code || q.grade || '').trim();
          if (qVal && gradeMap.has(qVal.toUpperCase())) {
            return gradeMap.get(qVal.toUpperCase())!;
          }
          if (qVal && !INVALID_GRADE_SET.has(qVal.toUpperCase()) && !markaSet.has(qVal.toUpperCase())) {
            return qVal;
          }
        }
      }

      // Check sauda master quality
      const saudaRow = (sNoClean ? saudaMasterMap.get(sNoClean) : undefined) || (pNoClean ? saudaMasterMap.get(pNoClean) : undefined);
      if (saudaRow) {
        const sVal = String(saudaRow.quality || saudaRow.grade || '').trim();
        if (sVal && gradeMap.has(sVal.toUpperCase())) {
          return gradeMap.get(sVal.toUpperCase())!;
        }
        if (sVal && !INVALID_GRADE_SET.has(sVal.toUpperCase()) && !markaSet.has(sVal.toUpperCase())) {
          return sVal;
        }
        if (Array.isArray(saudaRow.quality_details)) {
          for (const q of saudaRow.quality_details) {
            const qVal = String(q.quality || q.grade || '').trim();
            if (qVal && gradeMap.has(qVal.toUpperCase())) {
              return gradeMap.get(qVal.toUpperCase())!;
            }
            if (qVal && !INVALID_GRADE_SET.has(qVal.toUpperCase()) && !markaSet.has(qVal.toUpperCase())) {
              return qVal;
            }
          }
        }
      }

      return 'TD5';
    };

    const agencyMap = new Map<string, string>();
    (agencies || []).forEach((a: any) => {
      const aCode = String(a.agency_code || '').trim().toUpperCase();
      const aName = String(a.agency_name || a.name || '').trim().toUpperCase();
      if (aCode && aName) {
        agencyMap.set(aCode, aName);
        agencyMap.set(aName, aName);
      } else if (aName) {
        agencyMap.set(aName, aName);
      }
    });

    const areaMap = new Map<string, string>();
    (areas || []).forEach((ar: any) => {
      const arCode = String(ar.area_code || '').trim().toUpperCase();
      const arName = String(ar.area_name || ar.name || '').trim().toUpperCase();
      if (arCode && arName) {
        areaMap.set(arCode, arName);
        areaMap.set(arName, arName);
      } else if (arName) {
        areaMap.set(arName, arName);
      }
    });

    const supplyMap = new Map<string, string>();
    (suppliers || []).forEach((s: any) => {
      const sCode = String(s.supp_code || s.supply_code || s.supplier_code || s.code || '').trim().toUpperCase();
      const sName = String(s.supp_name || s.supply_name || s.supplier_name || s.name || '').trim();
      if (sCode && sName) {
        supplyMap.set(sCode, sName);
        supplyMap.set(sName.toUpperCase(), sName);
      } else if (sName) {
        supplyMap.set(sName.toUpperCase(), sName);
      }
    });

    // Satta Base Rates (sorted descending so we always find latest effective rate <= contract date)
    const sortedSattaRates = (sattaRates || [])
      .map((r: any) => ({
        date: normalizeToISODate(r.start_date || r.date || r.effective_date || ''),
        rate: Number(r.base_rate || r.td5_rate || r.rate || 0)
      }))
      .filter(r => r.date && r.rate > 0)
      .sort((a, b) => b.date.localeCompare(a.date));

    const defaultLatestBaseRate = sortedSattaRates.length > 0 ? sortedSattaRates[0].rate : 0;

    const getEffectiveBaseRate = (targetDate: string): number => {
      const iso = normalizeToISODate(targetDate);
      if (iso) {
        const match = sortedSattaRates.find(r => r.date <= iso);
        if (match) return match.rate;
      }
      return defaultLatestBaseRate;
    };

    const normKey = (v: any): string =>
      String(v || '')
        .trim()
        .replace(/^#+/, '')
        .replace(/\(PTF\)/gi, '')
        .trim()
        .toUpperCase();

    const canonicalMrKey = (v: any): string => {
      const s = String(v || '').trim().toUpperCase();
      if (!s || s === '-' || s === 'N/A' || s.startsWith('AR')) return '';
      const seq = s.match(/(\d+)$/);
      return seq ? `MR_${parseInt(seq[1], 10)}` : s;
    };

    const toMtSafe = (raw: any): number => {
      const n = Number(raw || 0);
      if (!Number.isFinite(n) || n <= 0) return 0;
      if (n >= 500) return n / 1000; // Stored in kg
      if (n > 50 && n < 500) return n / 10; // Stored in quintals
      return n; // Stored in MT
    };

    const getFinalArrivalWeightMt = (f: any): number => {
      if (!f) return 0;
      if (Number(f.final_weight_mt) > 0) return toMtSafe(f.final_weight_mt);
      if (Number(f.received_weight_mt) > 0) return toMtSafe(f.received_weight_mt);
      if (Number(f.weight_qtl) > 0) return Number(f.weight_qtl) / 10;
      if (Number(f.electronic_net_weight) > 0) return toMtSafe(f.electronic_net_weight);
      if (Number(f.supplier_net_weight) > 0) return toMtSafe(f.supplier_net_weight);
      if (Number(f.challan_material_weight) > 0) return toMtSafe(f.challan_material_weight);
      if (Number(f.weight_reduced) > 0) return toMtSafe(f.weight_reduced);
      if (Number(f.final_receipt_wt) > 0) return toMtSafe(f.final_receipt_wt);
      if (Number(f.net_weight) > 0) return toMtSafe(f.net_weight);
      if (Number(f.weight) > 0) return toMtSafe(f.weight);
      return 0;
    };

    // Index material_inspection_details by canonical MR key so row-level weights & quality are always captured
    const inspDetailsByMr = new Map<string, any[]>();
    (inspectionDetails || []).forEach((d: any) => {
      const mk = canonicalMrKey(d.mr_no || d.arrival_no);
      if (!mk) return;
      const list = inspDetailsByMr.get(mk) || [];
      list.push(d);
      inspDetailsByMr.set(mk, list);
    });

    const getInspectionWeightMt = (insp: any, mk: string): number => {
      if (!insp) return 0;
      let rows: any[] = [];
      const rawGrid = insp.grid_details || insp.details;
      if (rawGrid) {
        try {
          const parsed = typeof rawGrid === 'string' ? JSON.parse(rawGrid) : rawGrid;
          if (Array.isArray(parsed) && parsed.length > 0) rows = parsed;
        } catch {
          // ignore
        }
      }
      if (rows.length === 0 && mk) {
        rows = inspDetailsByMr.get(mk) || [];
      }
      if (rows.length > 0) {
        const seenSrl = new Set<string>();
        const sum = rows.reduce((acc: number, it: any, itIdx: number) => {
          if (!it || typeof it !== 'object') return acc;
          const itMr = String(it.mr_no || '').trim();
          if (itMr && mk) {
            const itMk = canonicalMrKey(itMr);
            if (itMk && itMk !== mk) return acc;
          }
          const wt = toMtSafe(
            it.final_receipt_wt ||
            it.reduced_weight ||
            it.netto_pnto ||
            it.receipt_gross_wt ||
            it.challan_gross_wt ||
            it.gross_weight ||
            0
          );
          if (wt <= 0) return acc;
          const srlKey =
            it.srl_no !== undefined && it.srl_no !== null && String(it.srl_no).trim() !== ''
              ? `SRL_${String(it.srl_no).trim()}`
              : `ROW_${itIdx}_${wt.toFixed(3)}`;
          if (seenSrl.has(srlKey)) return acc;
          seenSrl.add(srlKey);
          return acc + wt;
        }, 0);
        if (sum > 0) return Math.round(sum * 1000) / 1000;
      }
      return toMtSafe(
        insp.final_receipt_wt ||
        insp.total_final_receipt_wt ||
        insp.reduced_weight ||
        insp.weight_reduced ||
        insp.receipt_gross_wt ||
        insp.challan_gross_wt ||
        insp.gross_weight ||
        insp.net_weight ||
        0
      );
    };

    // Build authoritative MR -> PO lookup across final_arrival, material_inspection, mr_settlement_master, payment_master
    const mrToPoExactMap = new Map<string, string>();
    const registerMrPo = (mrRaw: any, poRaw: any) => {
      const m = normKey(mrRaw);
      const mk = canonicalMrKey(mrRaw);
      const p = normKey(poRaw);
      if (p && m && !m.startsWith('AR') && m !== '-' && m !== 'N/A') {
        if (!mrToPoExactMap.has(m)) mrToPoExactMap.set(m, p);
        if (mk && !mrToPoExactMap.has(mk)) mrToPoExactMap.set(mk, p);
      }
    };
    (finals || []).forEach((f: any) => registerMrPo(extractFinalArrivalMrNo(f), f.po_no || f.contract_no || f.contract_po_no || f.sauda_no));
    (inspections || []).forEach((i: any) => registerMrPo(extractInspectionMrNo(i), i.po_no || i.mill_po_no || i.contract_no || i.contract_po_no || i.sauda_no));
    (mrSettMaster || []).forEach((s: any) => registerMrPo(extractRecordMrNo(s), s.po_no || s.contract_po_no || s.sauda_no));
    (payments || []).forEach((p: any) => registerMrPo(extractRecordMrNo(p), p.po_no || p.sauda_no));

    // Arrival by PO (deduplicated per canonical MR key across final_arrival + material_inspection + mr_settlement_master)
    const poMrWeightMap = new Map<string, Map<string, number>>();
    const finalArrivalSet = new Set<string>();

    const recordPoMrWeight = (poKey: string, mrKey: string, wtMt: number) => {
      if (!poKey) return;
      if (!poMrWeightMap.has(poKey)) poMrWeightMap.set(poKey, new Map());
      const mMap = poMrWeightMap.get(poKey)!;
      const existing = mMap.get(mrKey) || 0;
      if (wtMt > existing) mMap.set(mrKey, wtMt);
    };

    // Strict NET-received weight maps for centralized PO Auto-Closure (excludes cancelled/deleted/rejected/void MRs & gross weights)
    const closureInspNetByPo = new Map<string, Map<string, number>>();
    const closureSettNetByPo = new Map<string, Map<string, number>>();
    const closureFaNetByPo = new Map<string, Map<string, number>>();
    const closureMrKeysByPo = new Map<string, Set<string>>();
    const recordClosureMrWeight = (target: Map<string, Map<string, number>>, poKey: string, mrKey: string, netMt: number) => {
      if (!poKey || !mrKey) return;
      if (!closureMrKeysByPo.has(poKey)) closureMrKeysByPo.set(poKey, new Set());
      closureMrKeysByPo.get(poKey)!.add(mrKey);
      if (netMt <= 0) return;
      if (!target.has(poKey)) target.set(poKey, new Map());
      const mMap = target.get(poKey)!;
      const existing = mMap.get(mrKey) || 0;
      if (netMt > existing) mMap.set(mrKey, netMt);
    };

    (finals || []).forEach((f: any) => {
      if (!isValidFinalizedMrRecord(f)) return;
      const finalMrNo = extractFinalArrivalMrNo(f);
      const mrKey = finalMrNo ? resolveClosureMrKey(finalMrNo) : '';
      if (!mrKey) return;
      const wt = getFinalArrivalWeightMt(f);
      const netWt = extractFinalArrivalNetWeightMt(f);
      const rowKeys = new Set<string>(
        [f.po_no, f.contract_no, f.contract_po_no, f.sauda_no, f.ptf_no]
          .map(normKey)
          .filter(Boolean)
      );
      rowKeys.forEach(k => {
        recordPoMrWeight(k, mrKey, wt);
        recordClosureMrWeight(closureFaNetByPo, k, mrKey, netWt);
        finalArrivalSet.add(k);
      });
      if (mrKey) finalArrivalSet.add(mrKey);
      const tempTok = normKey(f.temporary_arrival_no);
      if (tempTok) finalArrivalSet.add(tempTok);
    });

    // Dedicated Mill Inspection arrival map by PO (strictly from material_inspection / mill_inspection_master + details)
    const millInspPoMrWeightMap = new Map<string, Map<string, number>>();
    const millInspectedPoSet = new Set<string>();
    const millInspectedMrSet = new Set<string>();
    const recordMillInspPoMrWeight = (poKey: string, mrKey: string, wtMt: number) => {
      if (!poKey) return;
      if (!millInspPoMrWeightMap.has(poKey)) millInspPoMrWeightMap.set(poKey, new Map());
      const mMap = millInspPoMrWeightMap.get(poKey)!;
      const existing = mMap.get(mrKey) || 0;
      if (wtMt > existing) mMap.set(mrKey, wtMt);
    };

    // Inspection deductions, quality & weight backfill (matching Sauda Check Point & Club PO-MR)
    const inspectionDeductionByPo = new Map<string, { deduction: number; moisture: number; moistureClaim: number; gradeDown: number; hasInspection: boolean; mrSet: Set<string> }>();
    const inspectionSet = new Set<string>();
    (inspections || []).forEach((i: any, idx: number) => {
      const mrRaw = extractInspectionMrNo(i);
      const mk = canonicalMrKey(mrRaw);
      const explicitInspPoKeys = [i.po_no, i.mill_po_no, i.contract_no, i.contract_po_no, i.sauda_no]
        .map(normKey)
        .filter(Boolean);
      const poKeys = new Set<string>(
        explicitInspPoKeys.length > 0
          ? explicitInspPoKeys
          : [mrRaw ? mrToPoExactMap.get(mrRaw) : '', mk ? mrToPoExactMap.get(mk) : '']
              .map(normKey)
              .filter(Boolean)
      );
      if (mrRaw) {
        inspectionSet.add(mrRaw);
        millInspectedMrSet.add(mrRaw);
        millInspectedMrSet.add(mrRaw.replace(/[\s\-_]/g, ''));
      }
      if (mk) millInspectedMrSet.add(mk);
      const inspFinalRef = normKey(i.final_arrival_no || i.arrival_no || i.temporary_arrival_no);
      if (inspFinalRef) {
        millInspectedMrSet.add(inspFinalRef);
        millInspectedMrSet.add(inspFinalRef.replace(/[\s\-_]/g, ''));
      }
      const inspWt = getInspectionWeightMt(i, mk);
      const ded = Number(i.deduction_amount || 0);
      const moistActual = Number(i.actual_moisture || 0);
      const moistClaim = Number(i.claim_moisture || i.settlement_moisture || 0);
      const detailRows = mk ? (inspDetailsByMr.get(mk) || []) : [];
      const detailGdMax = detailRows.reduce((m: number, r: any) => Math.max(m, Number(r.settlement_grade_down || r.grade_down_claim || r.claim_grade_down || r.grade_down_act || r.actual_grade_down || 0)), 0);
      const gd = Math.max(Number(i.settlement_grade_down || i.claim_grade_down || i.actual_grade_down || i.grade_down_qty || 0), detailGdMax);

      const inspNetWt = extractInspectionNetWeightMt(i, detailRows);
      const inspClosureMk = resolveClosureMrKey(i.mr_no, i.final_arrival_no, i.arrival_no) || `INSP_${i.id || idx}`;

      poKeys.forEach(poKey => {
        inspectionSet.add(poKey);
        millInspectedPoSet.add(poKey);
        if (inspWt > 0) {
          recordPoMrWeight(poKey, mk || `INSP_${i.id || idx}`, inspWt);
          recordMillInspPoMrWeight(poKey, mk || `INSP_${i.id || idx}`, inspWt);
        }
        if (isValidFinalizedMrRecord(i)) {
          recordClosureMrWeight(closureInspNetByPo, poKey, inspClosureMk, inspNetWt);
        }
        const prev = inspectionDeductionByPo.get(poKey) || { deduction: 0, moisture: 0, moistureClaim: 0, gradeDown: 0, hasInspection: false, mrSet: new Set<string>() };
        if (mrRaw && mrRaw.startsWith('MR')) prev.mrSet.add(mrRaw);
        inspectionDeductionByPo.set(poKey, {
          deduction: prev.deduction + ded,
          moisture: Math.max(prev.moisture, moistActual),
          moistureClaim: Math.max(prev.moistureClaim, moistClaim),
          gradeDown: Math.max(prev.gradeDown, gd),
          hasInspection: true,
          mrSet: prev.mrSet
        });
      });
    });

    const millInspectionArrivalByPo = new Map<string, number>();
    const millInspectionMrCountByPo = new Map<string, number>();
    millInspPoMrWeightMap.forEach((mMap, poKey) => {
      let sum = 0;
      mMap.forEach(w => { sum += w; });
      millInspectionArrivalByPo.set(poKey, Number(sum.toFixed(3)));
      millInspectionMrCountByPo.set(poKey, mMap.size);
    });

    // Backfill arrived weight from settled MRs (mr_settlement_master) when inspection/arrival weight was blank
    (mrSettMaster || []).forEach((s: any) => {
      if (!isValidFinalizedMrRecord(s)) return;
      const mk = resolveClosureMrKey(s.mr_no, s.final_arrival_no, s.arrival_no);
      if (!mk) return;
      const settWt = extractSettlementNetWeightMt(s);
      if (settWt <= 0) return;
      const explicitSettPoKeys = [s.po_no, s.contract_po_no, s.sauda_no]
        .map(normKey)
        .filter(Boolean);
      const poKeys = new Set<string>(
        explicitSettPoKeys.length > 0
          ? explicitSettPoKeys
          : [mrToPoExactMap.get(mk) || ''].map(normKey).filter(Boolean)
      );
      poKeys.forEach(pk => {
        recordPoMrWeight(pk, mk, settWt);
        recordClosureMrWeight(closureSettNetByPo, pk, mk, settWt);
      });
    });

    // Dedicated PO Auto-Closure Indices mirroring Sauda Check Point (usePurchaseOrderData.ts)
    // so Lorry Status (OPEN vs CLOSED) matches 1-to-1 across Sauda Check Point & Reports.
    const isBlankClosurePo = (v: any): boolean => {
      const s = String(v || '').trim().toUpperCase();
      return !s || s === 'NO' || s === 'N/A' || s === 'NONE' || s === 'NULL';
    };
    const CLOSURE_NON_PO_TOKENS = new Set([
      '', '20262027', '20252026', '202627', '202526', 'normal', 'special',
      'pending', 'temp', 'final', 'finalpo', 'direct', 'no', 'yes', 'mr', 'bales', 'loose',
      'na', 'none', 'null', 'undefined'
    ]);
    const cleanClosureToken = (v: any): string =>
      String(v || '').trim().replace(/[^a-z0-9]/gi, '').toLowerCase();
    const getClosurePoMatchKeys = (candidates: any[]): string[] => {
      const keys = new Set<string>();
      for (const cand of candidates) {
        const raw = String(cand || '').trim().replace(/^#+/, '').trim().toUpperCase();
        if (!raw || raw === 'N/A' || raw === 'UNDEFINED') continue;
        const clean = cleanClosureToken(raw);
        if (!clean || CLOSURE_NON_PO_TOKENS.has(clean)) continue;
        keys.add(`R:${raw}`);
        keys.add(`C:${clean}`);
        const hasTrailingPtfTag = /\s*\(\s*PTF\s*\)\s*$/i.test(raw);
        const noPtf = raw.replace(/\s*\(\s*PTF\s*\)\s*$/i, '').trim();
        if (noPtf && noPtf !== raw) {
          keys.add(`R:${noPtf}`);
          const cleanNoPtf = cleanClosureToken(noPtf);
          if (cleanNoPtf && !CLOSURE_NON_PO_TOKENS.has(cleanNoPtf)) {
            keys.add(`C:${cleanNoPtf}`);
          }
        }
        const isStandalonePtf = !hasTrailingPtfTag && /^PTF[-/\s]/i.test(noPtf);
        const fyMatch = noPtf.match(/(20\d{2})[-/](20\d{2})/);
        const fyTag = fyMatch ? `${fyMatch[1]}_${fyMatch[2]}` : '';
        const withoutPrefix = noPtf
          .replace(/^BJCL\//i, '')
          .replace(/^BJC\//i, '')
          .replace(/^BJC/i, '')
          .replace(/^PO[-/]/i, '')
          .replace(/^PTF[-/]/i, '')
          .replace(/\(PTF\)/gi, '');
        const withoutYear = withoutPrefix
          .replace(/20\d{2}-20\d{2}/g, '')
          .replace(/20\d{2}\/20\d{2}/g, '')
          .replace(/20\d{2}20\d{2}/g, '')
          .replace(/\/\d{2}-\d{2}$/g, '')
          .replace(/^\d{2}-\d{2}\//g, '')
          .replace(/[^0-9A-Z]/g, '');
        const strippedZeros = withoutYear.replace(/^0+/, '') || '';
        if (strippedZeros && !CLOSURE_NON_PO_TOKENS.has(strippedZeros.toLowerCase())) {
          const core = isStandalonePtf ? `PTF_${strippedZeros}` : strippedZeros;
          keys.add(fyTag ? `S:${fyTag}:${core}` : `S:${core}`);
        }
      }
      return Array.from(keys);
    };
    const buildClosureIndex = (records: any[]): Map<string, any[]> => {
      const idx = new Map<string, any[]>();
      for (const rec of (records || [])) {
        if (!rec) continue;
        const recKeys = getClosurePoMatchKeys([
          rec.po_no,
          rec.mill_po_no,
          rec.contract_po_no,
          rec.sauda_no,
          rec.po_contract,
          rec.contract_no,
          rec.ptf_no
        ]);
        for (const k of recKeys) {
          const bucket = idx.get(k);
          if (!bucket) idx.set(k, [rec]);
          else if (!bucket.includes(rec)) bucket.push(rec);
        }
      }
      return idx;
    };
    const queryClosureIndex = (idx: Map<string, any[]>, keys: string[]): any[] => {
      if (keys.length === 0 || idx.size === 0) return [];
      const seen = new Set<any>();
      const out: any[] = [];
      for (const k of keys) {
        const bucket = idx.get(k);
        if (!bucket) continue;
        for (const item of bucket) {
          if (!seen.has(item)) {
            seen.add(item);
            out.push(item);
          }
        }
      }
      return out;
    };

    const closureFaPoByFinalMr = new Map<string, string>();
    (finals || []).forEach((fa: any) => {
      if (!isBlankClosurePo(fa?.po_no)) {
        const finalMr = extractFinalArrivalMrNo(fa);
        if (finalMr && !closureFaPoByFinalMr.has(finalMr)) {
          closureFaPoByFinalMr.set(finalMr, String(fa.po_no).trim());
        }
      }
    });
    const closureMatInspNormalized = (rawMatInspections || []).map((insp: any) => {
      if (insp && isBlankClosurePo(insp.po_no) && isBlankClosurePo(insp.mill_po_no)) {
        const mr = extractInspectionMrNo(insp);
        const boundPo = mr ? closureFaPoByFinalMr.get(mr) : undefined;
        if (boundPo) return { ...insp, po_no: boundPo };
      }
      return insp;
    });
    const closureFinalsIndex = buildClosureIndex(finals || []);
    const closureMatInspIndex = buildClosureIndex(closureMatInspNormalized);
    const closureSettIndex = buildClosureIndex([...(mrSettMaster || []), ...(mRSetts || [])]);

    const arrivalByPo = new Map<string, number>();
    const mrCountByPo = new Map<string, number>();
    poMrWeightMap.forEach((mMap, poKey) => {
      let sum = 0;
      mMap.forEach(w => { sum += w; });
      arrivalByPo.set(poKey, Number(sum.toFixed(3)));
      mrCountByPo.set(poKey, mMap.size);
    });

    // Unpromoted temporary arrivals = In-Transit MT
    const amadSet = new Set<string>();
    const inTransitByPo = new Map<string, number>();
    (amad || []).forEach((a: any) => {
      const poKey = normKey(a.po_no || a.contract_no || a.contract_po_no || a.sauda_no);
      const tempNo = normKey(a.temporary_arrival_no || a.amad_no);
      if (poKey) amadSet.add(poKey);
      if (tempNo) amadSet.add(tempNo);
      const isPromoted = Boolean(
        a.final_arrival_no ||
        String(a.status || '').toUpperCase() === 'FINALIZED' ||
        String(a.status || '').toUpperCase() === 'PROMOTED' ||
        (tempNo && finalArrivalSet.has(tempNo))
      );
      if (poKey && !isPromoted) {
        const wt = getFinalArrivalWeightMt(a);
        if (wt > 0) {
          inTransitByPo.set(poKey, (inTransitByPo.get(poKey) || 0) + wt);
        }
      }
    });

    // Payments by PO (exact uppercase PO key, plus MR->PO fallback)
    const paymentByPo = new Map<string, number>();
    const seenPayIds = new Set<string>();
    (payments || []).forEach((p: any, idx: number) => {
      const amt = Number(p.paid_amount ?? p.payable_amt ?? p.amount_paid ?? p.net_payable ?? 0);
      if (amt <= 0) return;
      const pId = String(p.id || p.voucher_no || `PAY_${idx}`);
      if (seenPayIds.has(pId)) return;
      seenPayIds.add(pId);

      const mrKey = normKey(p.mr_no);
      const pKeys = new Set<string>(
        [p.po_no, p.contract_po_no, p.sauda_no, mrKey ? mrToPoExactMap.get(mrKey) : '']
          .map(normKey)
          .filter(Boolean)
      );
      pKeys.forEach(k => {
        paymentByPo.set(k, (paymentByPo.get(k) || 0) + amt);
      });
    });

    (paymentDetails || []).forEach((pd: any) => {
      const amt = Number(pd.amount || pd.net_amt || (pd.sett_rate && pd.quantity_qtl ? pd.sett_rate * pd.quantity_qtl : 0) || 0);
      if (amt > 0) {
        const mrKey = normKey(pd.mr_no);
        const pKeys = new Set<string>(
          [pd.po_no, pd.sauda_no, mrKey ? mrToPoExactMap.get(mrKey) : '']
            .map(normKey)
            .filter(Boolean)
        );
        pKeys.forEach(k => {
          if (!paymentByPo.has(k)) {
            paymentByPo.set(k, amt);
          }
        });
      }
    });

    // Settlements & real deductions by PO from mr_settlement_master, m_r_settlement, settlement_master, sauda_check_point_deductions
    const settlementByPo = new Map<string, { settledValue: number; deductionAmt: number; claimAmt: number; hasSettled: boolean; settledMrs: Set<string> }>();
    const addSettlementForPo = (poKey: string, mrKey: string, valAmt: number, dedAmt: number, claimAmt: number) => {
      if (!poKey) return;
      const cur = settlementByPo.get(poKey) || { settledValue: 0, deductionAmt: 0, claimAmt: 0, hasSettled: false, settledMrs: new Set<string>() };
      if (mrKey && cur.settledMrs.has(mrKey)) return; // Prevent double counting same MR
      if (mrKey) cur.settledMrs.add(mrKey);
      cur.settledValue += valAmt;
      cur.deductionAmt += dedAmt;
      cur.claimAmt += claimAmt;
      cur.hasSettled = true;
      settlementByPo.set(poKey, cur);
    };

    (mrSettMaster || []).forEach((s: any) => {
      const mrKey = normKey(s.mr_no);
      // Skip ghost blank-MR settlement rows with ₹0 material value
      const valAmt = Number(s.value_amt || s.val_material_value || s.summary_material_value || 0);
      const dedAmt = Number(s.val_less_amt || s.val_less_amount || s.summary_deduction_amount || s.summary_less_amount || 0) + Math.abs(Number(s.val_ex_short || 0));
      const claimAmt = Number(s.summary_delivery_claim || 0) + Number(s.summary_rate_wt_claim || 0) + Number(s.val_less_amt || 0);
      if (!mrKey && valAmt <= 0 && dedAmt <= 0) return;

      const pKeys = new Set<string>(
        [s.po_no, s.contract_po_no, s.sauda_no, mrKey ? mrToPoExactMap.get(mrKey) : '']
          .map(normKey)
          .filter(Boolean)
      );
      pKeys.forEach(k => addSettlementForPo(k, mrKey, valAmt, dedAmt, claimAmt));
    });

    (mRSetts || []).forEach((s: any) => {
      const mrKey = normKey(s.mr_no);
      const valAmt = Number(s.value_amt || s.val_material_value || s.net_payable || 0);
      const dedAmt = Number(s.claim_settlement || s.deductions || 0) + Math.abs(Number(s.val_ex_short || s.short_excess || 0));
      if (!mrKey && valAmt <= 0 && dedAmt <= 0) return;
      const pKeys = new Set<string>(
        [s.po_no, s.sauda_no, mrKey ? mrToPoExactMap.get(mrKey) : '']
          .map(normKey)
          .filter(Boolean)
      );
      pKeys.forEach(k => addSettlementForPo(k, mrKey, valAmt, dedAmt, dedAmt));
    });

    (settlements || []).forEach((s: any) => {
      const mrKey = normKey(extractRecordMrNo(s));
      const valAmt = Number(s.value_amt || s.val_material_value || s.payable_amt || 0);
      const dedAmt = Number(s.val_less_amt || s.summary_deduction_amount || s.deduction_amount || 0);
      if (!mrKey && valAmt <= 0 && dedAmt <= 0) return;
      const pKeys = new Set<string>(
        [s.po_no, s.contract_po_no, s.sauda_no, mrKey ? mrToPoExactMap.get(mrKey) : '']
          .map(normKey)
          .filter(Boolean)
      );
      pKeys.forEach(k => addSettlementForPo(k, mrKey, valAmt, dedAmt, dedAmt));
    });

    // Short & Excess saved deductions per PO
    const scpDedByPo = new Map<string, number>();
    (scpDeductions || []).forEach((d: any) => {
      const amt = Number(d.deduction_amount || 0);
      if (amt <= 0) return;
      [d.po_no, d.sauda_no].map(normKey).filter(Boolean).forEach(k => {
        scpDedByPo.set(k, Math.max(scpDedByPo.get(k) || 0, amt));
      });
    });

    // Active unresolved mismatches from material_mismatch & satta_mismatch
    const mismatchByPo = new Map<string, string[]>();
    const addMismatchReason = (poKey: string, reason: string) => {
      if (!poKey) return;
      const list = mismatchByPo.get(poKey) || [];
      if (!list.includes(reason)) list.push(reason);
      mismatchByPo.set(poKey, list);
    };
    const isResolvedStatus = (st: any) => {
      const s = String(st || '').trim().toUpperCase();
      return s === 'APPROVED' || s === 'RESOLVED' || s === 'CLEARED' || s === 'FIXED' || s === 'COMPLETED' || s === 'CLOSED';
    };
    (materialMismatches || []).forEach((m: any) => {
      if (isResolvedStatus(m.status || m.resolution_status || m.approval_status)) return;
      const mrKey = normKey(m.mr_no || m.arrival_no);
      const keys = new Set<string>([m.po_no, m.contract_po_no, m.sauda_no, mrKey ? mrToPoExactMap.get(mrKey) : ''].map(normKey).filter(Boolean));
      const reason = `Material Mismatch (${m.mismatch_type || m.field_name || 'Inspection'})`;
      keys.forEach(k => addMismatchReason(k, reason));
    });
    (sattaMismatches || []).forEach((m: any) => {
      if (isResolvedStatus(m.status || m.resolution_status || m.approval_status)) return;
      const keys = new Set<string>([m.po_no, m.sauda_no].map(normKey).filter(Boolean));
      const reason = `Satta Rate Mismatch`;
      keys.forEach(k => addMismatchReason(k, reason));
    });

    const pendingpaymentByPo = new Map<string, number>();
    (settlements || []).forEach((p: any) => {
      const pndngamt = Number(p.payable_amt || 0);
      const poK = normKey(p.po_no);
      if (poK) pendingpaymentByPo.set(poK, (pendingpaymentByPo.get(poK) || 0) + pndngamt);
    });

    // Helper to generate exact uppercase keys for PO detail linking (no loose digit collisions across years)
    const getPoKeys = (raw: string | number | undefined | null): string[] => {
      if (!raw) return [];
      const s = String(raw).trim().toUpperCase();
      if (!s || s === '-') return [];
      return [s];
    };

    // Group PO details by all alias variations (sauda_check_point_details first, then purchase_detail_master)
    const poDetailsMap = new Map<string, any[]>();
    [...(scpDetails || []), ...(poDetails || [])].forEach((item: any) => {
      const keys = [
        ...getPoKeys(item.po_no),
        ...getPoKeys(item.ptf_no),
        ...getPoKeys(item.sauda_no),
        ...getPoKeys(item.contract_po_no),
        ...(item.po_id ? [`ID_${String(item.po_id).trim().toUpperCase()}`] : [])
      ];
      keys.forEach(k => {
        const list = poDetailsMap.get(k) || [];
        const isDuplicate = list.some(existing =>
          existing.srl_no === item.srl_no &&
          (existing.grade_name === item.grade_name || existing.grade_code === item.grade_code) &&
          (existing.agency_name === item.agency_name || existing.agency_code === item.agency_code) &&
          (existing.rate_qntl === item.rate_qntl || existing.rate === item.rate)
        );
        if (!isDuplicate) {
          list.push(item);
        }
        poDetailsMap.set(k, list);
      });
    });

    const findPoDetails = (poNo: string, saudaNo: string, poId?: any): any[] => {
      const candidateKeys = [
        ...getPoKeys(poNo),
        ...getPoKeys(saudaNo),
        ...(poId ? [`ID_${String(poId).trim().toUpperCase()}`] : [])
      ];
      for (const k of candidateKeys) {
        const found = poDetailsMap.get(k);
        if (found && found.length > 0) return found;
      }
      return [];
    };

    // Helper to extract numbers or valid explicit premium values
    const parseExplicitNum = (val: any): number => {
      if (val === undefined || val === null) return 0;
      if (typeof val === 'number') return isNaN(val) ? 0 : val;
      const s = String(val).trim();
      if (!s || s === '-' || /^(no|false)$/i.test(s)) return 0;
      const num = parseFloat(s.replace(/[^0-9.]/g, ''));
      return isNaN(num) ? 0 : num;
    };

    // Premium lookup map across all entity alias variations (Settlement, Payment, SCP, PO)
    const premiumLookupMap = new Map<string, { rate: number; amount: number; source: string }>();
    const recordPremiumEntry = (rawKey: any, rate: number, amount: number, src: string, refObj?: any) => {
      let validRate = rate > 0 && rate < 2000 ? rate : 0;
      let validAmt = amount > 0 ? amount : 0;

      // Guard against total invoice or payment amounts (e.g. 115,700) passed into val_premium_amt or summary_premium_amount
      if (refObj) {
        const totalInvoiceAmt = parseExplicitNum(refObj.total_amount || refObj.paid_amount || refObj.payable_amt || refObj.val_material_value);
        if (totalInvoiceAmt > 0 && Math.abs(validAmt - totalInvoiceAmt) < 1) {
          validAmt = 0;
        }
      }

      if (validRate === 0 && validAmt === 0) return;

      const keys = getPoKeys(rawKey);
      keys.forEach(k => {
        const existing = premiumLookupMap.get(k) || { rate: 0, amount: 0, source: '' };
        premiumLookupMap.set(k, {
          rate: Math.max(existing.rate, validRate),
          amount: Math.max(existing.amount, validAmt),
          source: existing.source || src
        });
      });
    };

    // 1. Process payment_master + payment_details using the authoritative unified calculation engine
    const unifiedPremiums = aggregatePremiumsFromTables(payments, paymentDetails);

    // Register all unified MR premiums under their PO, MR, and Voucher aliases
    unifiedPremiums.mrsWithPremium.forEach(pm => {
      const keys = [
        ...getPoKeys(pm.poNo),
        ...getPoKeys(pm.mrNo),
        ...getPoKeys(pm.voucherNo)
      ];
      keys.forEach(k => {
        const existing = premiumLookupMap.get(k) || { rate: 0, amount: 0, source: '' };
        premiumLookupMap.set(k, {
          rate: Math.max(existing.rate, pm.avgPremiumRatePerQtl),
          amount: existing.amount + pm.totalPremiumAmount,
          source: 'PaymentOperations'
        });
      });
    });

    (settlements || []).forEach((st: any) => {
      const premAmt = parseExplicitNum(st.val_premium_amt || st.summary_premium_amount);
      const premRate = parseExplicitNum(st.summary_premium_rate || st.premium_rate);
      if (premAmt > 0 || premRate > 0) {
        if (st.po_no) recordPremiumEntry(st.po_no, premRate, premAmt, 'Settlement', st);
        if (st.sauda_no) recordPremiumEntry(st.sauda_no, premRate, premAmt, 'Settlement', st);
        if (st.contract_po_no) recordPremiumEntry(st.contract_po_no, premRate, premAmt, 'Settlement', st);
      }
    });

    (scps || []).forEach((sc: any) => {
      const premAmt = parseExplicitNum(sc.val_premium_amt || sc.summary_premium_amount);
      const premRate = parseExplicitNum(sc.premium);
      if (premAmt > 0 || premRate > 0) {
        if (sc.po_no) recordPremiumEntry(sc.po_no, premRate, premAmt, 'SCP');
        if (sc.sauda_no) recordPremiumEntry(sc.sauda_no, premRate, premAmt, 'SCP');
      }
    });

    (pos || []).forEach((p: any) => {
      const premAmt = parseExplicitNum(p.summary_premium_amount || p.val_premium_amt);
      const premRate = parseExplicitNum(p.premium);
      if (premAmt > 0 || premRate > 0) {
        if (p.po_no) recordPremiumEntry(p.po_no, premRate, premAmt, 'PO');
        if (p.sauda_no) recordPremiumEntry(p.sauda_no, premRate, premAmt, 'PO');
      }
    });

    // Merge Sauda Check Point & Purchase Master records
    const allPosMap = new Map<string, any>();
    const seenCanonKeys = new Set<string>();

    const getAllRecordKeys = (item: any): string[] => {
      if (!item) return [];
      const keys: string[] = [];
      const add = (val: any) => {
        if (!val) return;
        const str = String(val).trim();
        if (!str || /^n\/?a$/i.test(str) || /^undefined$/i.test(str) || /^null$/i.test(str) || str === '-') return;
        
        const clean = str.replace(/^p\.?o\.?\s*[:\-]?\s*/i, '').trim().toUpperCase();
        if (clean) {
          keys.push(clean);
          const parts = clean.split('/');
          const suffix = parts[parts.length - 1].trim();
          const numOnly = suffix.replace(/[^0-9]/g, '');
          if (numOnly) {
            keys.push(numOnly);
            keys.push(numOnly.padStart(4, '0'));
          }
        }
      };

      add(item.po_no);
      add(item.contract_po_no);
      add(item.sauda_no);
      add(item.ptf_no);
      add(item.reference_no);
      add(item.bill_challan_no);
      if (item.id) {
        add(`SCP-${item.id}`);
        add(`PO-${item.id}`);
      }
      return Array.from(new Set(keys));
    };

    const saudaToAgencyLookup = new Map<string, string>();
    const getCleanNumberKey = (str?: string | null): string => {
      if (!str) return '';
      const clean = String(str).trim().toUpperCase();
      const numOnly = clean.replace(/[^0-9]/g, '');
      return numOnly ? String(parseInt(numOnly, 10)) : clean;
    };

    (saudas || []).forEach((s: any) => {
      let ag = String(s.agency || '').trim();
      if (isInvalidAgency(ag)) ag = '';
      if (!ag && Array.isArray(s.quality_details)) {
        for (const q of s.quality_details) {
          if (q.agency && !isInvalidAgency(q.agency)) {
            ag = String(q.agency).trim();
            break;
          }
        }
      }
      if (ag) {
        const resolved = agencyMap.get(ag.toUpperCase()) || ag;
        if (s.sauda_no) {
          saudaToAgencyLookup.set(String(s.sauda_no).trim().toUpperCase(), resolved);
          const numKey = getCleanNumberKey(s.sauda_no);
          if (numKey) saudaToAgencyLookup.set(numKey, resolved);
        }
        if (s.po_no) {
          saudaToAgencyLookup.set(String(s.po_no).trim().toUpperCase(), resolved);
          const numKey = getCleanNumberKey(s.po_no);
          if (numKey) saudaToAgencyLookup.set(numKey, resolved);
        }
      }
    });

    const resolvePoAgency = (item: any): string => {
      let rawAgency = String(item.agency || item.purchase_unit_name || '').trim();
      if (isInvalidAgency(rawAgency)) rawAgency = '';

      const sNoCandidate = item.sauda_no || item.po_no || item.contract_po_no;
      if (!rawAgency && sNoCandidate) {
        const k1 = String(sNoCandidate).trim().toUpperCase();
        const k2 = getCleanNumberKey(sNoCandidate);
        rawAgency = saudaToAgencyLookup.get(k1) || saudaToAgencyLookup.get(k2) || '';
      }

      if (rawAgency && !isInvalidAgency(rawAgency)) {
        return agencyMap.get(rawAgency.toUpperCase()) || rawAgency;
      }
      return 'Direct Purchase / Head Office';
    };

    // Compute exact Short & Excess Deductions from Sauda Check Point (matching Report 11)
    const computedShortExcess = computeShortExcessFromTables({
      saudaCheckPoints: scps || [],
      purchaseOrders: [],
      millInspections: inspections || [],
      millInspectionDetails: inspectionDetails || [],
      savedScpDeductions: scpDeductions || [],
      sattaBaseRates: sattaRates || []
    });

    const shortExcessByPo = new Map<string, number>();
    const shortExcessItems: ShortExcessSummaryItem[] = computedShortExcess.map(item => {
      const pk = normKey(item.poNo);
      if (pk && item.deductionAmount > 0) {
        shortExcessByPo.set(pk, Math.max(shortExcessByPo.get(pk) || 0, item.deductionAmount));
      }
      const resolvedSup = supplyMap.get(item.supplier.toUpperCase()) || item.supplier || 'Direct Supplier';
      const resolvedBrk = resolveGroupedBroker(item.broker, resolvedSup, 'Direct');
      const resolvedIndBrk = resolveIndividualBroker(item.broker, 'Direct');
      const resolvedAg = item.agency && !isInvalidAgency(item.agency) ? (agencyMap.get(item.agency.toUpperCase()) || item.agency) : 'Direct Purchase / Head Office';
      const resolvedAr = item.area && !isInvalidArea(item.area) ? (areaMap.get(item.area.toUpperCase()) || item.area) : 'Unassigned Area';
      const isoDate = normalizeToISODate(item.saudaDate);
      const isRateDriven = item.variationType === 'excess' && item.deductionAmount > 0;
      const weightDeductionAmt = isRateDriven ? 0 : item.deductionAmount;
      const rateDeductionAmt = isRateDriven ? item.deductionAmount : 0;
      return {
        poNo: item.poNo,
        saudaNo: (pk ? poToSaudaMap.get(pk) : '') || item.poNo,
        date: isoDate,
        month: getYearMonth(isoDate),
        financialYear: getFinancialYear(isoDate),
        broker: resolvedBrk,
        individualBroker: resolvedIndBrk,
        supplier: resolvedSup,
        agency: resolvedAg,
        area: resolvedAr,
        variationType: item.variationType,
        contractMt: item.contractMt,
        totalReceivedMt: item.totalReceivedMt,
        deductionQtyMt: item.deductionQtyMt,
        saudaRate: item.saudaRate,
        lastMrRate: item.lastMrRate,
        weightDeductionAmt,
        rateDeductionAmt,
        deductionAmount: item.deductionAmount,
        policyLabel: item.policyLabel,
        isLocked: item.isLocked
      };
    });

    // Primary transactionLines strictly from Sauda Check Point (sauda_check_point ONLY)
    // Contracted Volume, Suppliers, Brokers, Agencies, Areas, Grades & Report 2 (SCP -> Mill Inspection) are sourced cleanly here.
    const uniquePosMap = new Map<string, any>();

    const isVoidContractStatus = (st: any): boolean => {
      const s = String(st || '').trim().toUpperCase();
      return s === 'CANCELLED' || s === 'VOID' || s === 'REJECTED' || s === 'DELETED';
    };

    (scps || []).forEach((sc: any) => {
      if (!sc || isVoidContractStatus(sc.status || sc.approval_status)) return;
      const rawPo = normKey(sc.po_no || sc.contract_po_no || sc.ptf_no);
      const rawSauda = normKey(sc.sauda_no || sc.po_contract);
      const resolvedKey = rawPo || rawSauda || normKey(sc.session || sc.po_id || sc.id);
      if (!resolvedKey) return;

      const normalizedScp = {
        ...sc,
        po_no: sc.po_no || sc.contract_po_no || sc.sauda_no,
        sauda_no: sc.sauda_no || sc.po_no || sc.contract_po_no,
        contract_date: normalizeToISODate(sc.po_date || sc.contract_date || sc.date || sc.created_at),
        supplier: sc.supplier || sc.challan_supplier || sc.party_name,
        broker: sc.broker,
        agency: resolvePoAgency(sc),
        area: sc.area,
        grade: sc.grade || sc.quality,
        total_contract_mt: Number(sc.total_contract_mt || sc.contract_weight_mt || sc.total_wt_in_ton || sc.quantity || 0),
        b_rate: Number(sc.b_rate || sc.rate || sc.rate_per_qtl || 0),
        status: sc.status || 'Active',
        id: sc.po_id || sc.id
      };

      const existing = uniquePosMap.get(resolvedKey);
      if (!existing) {
        uniquePosMap.set(resolvedKey, normalizedScp);
      } else {
        uniquePosMap.set(resolvedKey, {
          ...existing,
          ...normalizedScp,
          total_contract_mt: Number(normalizedScp.total_contract_mt) > 0 ? Number(normalizedScp.total_contract_mt) : Number(existing.total_contract_mt || 0),
          b_rate: Number(normalizedScp.b_rate) > 0 ? Number(normalizedScp.b_rate) : Number(existing.b_rate || 0)
        });
      }
    });

    const uniquePosList: any[] = Array.from(uniquePosMap.values());

    // Build lookup by PO/Sauda from SCP for enriching Mill Inspection, Final Arrival & Payment Operations
    const scpMetaByKey = new Map<string, { broker: string; individualBroker: string; supplier: string; agency: string; area: string; grade: string; rate: number; saudaNo: string; poNo: string; deliveryTo: string; deliveryPenaltyRate: number; graceDays: number }>();

    const transactionLines: ReportTransactionLine[] = [];
    let txnCounter = 1;

    uniquePosList.forEach((po: any) => {
      const poNo = String(po.po_no || po.contract_po_no || po.ptf_no || po.sauda_no || (po.id ? `PO-${po.id}` : '')).trim();
      if (!poNo) return;
      const saudaNo = String(po.sauda_no || po.contract_po_no || po.po_contract || poNo).trim();
      const date = po.contract_date || po.po_date || po.date || po.s_date || po.b_date || po.created_at?.split('T')[0] || '';

      const rawSup = String(po.supplier || po.party_name || po.challan_supplier || '').trim();
      const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';

      const rawBrk = String(po.broker || '').trim();
      const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
      const individualBroker = resolveIndividualBroker(rawBrk, 'Direct');

      const details = findPoDetails(poNo, saudaNo, po.po_id || po.id);

      // Extract unique Agency Name values strictly from Purchase Order Details (Items Table Matrix)
      const detailAgencySet = new Set<string>();
      details.forEach((d: any) => {
        const rawName = String(d.agency_name || '').trim();
        const rawCode = String(d.agency_code || d.agency || '').trim();
        let resolved = '';
        if (rawName && !isInvalidAgency(rawName)) {
          resolved = agencyMap.get(rawName.toUpperCase()) || rawName;
        } else if (rawCode && !isInvalidAgency(rawCode)) {
          resolved = agencyMap.get(rawCode.toUpperCase()) || rawCode;
        }
        if (resolved && !isInvalidAgency(resolved)) {
          detailAgencySet.add(resolved);
        }
      });
      const detailAgencies = Array.from(detailAgencySet);
      const agency = detailAgencies.length > 0 ? detailAgencies.join(', ') : resolvePoAgency(po);

      const rawArea = String(po.area || '').trim();
      const area = areaMap.get(rawArea.toUpperCase()) || (rawArea && rawArea !== '-' ? rawArea : 'Unassigned Area');

      let grade = po.grade || po.quality || '-';
      let purchaseRate = Number(po.b_rate || 0);
      let quantityMT = Number(po.total_contract_mt || po.quantity || 0);

      if (details.length > 0) {
        const gradeNames = details.map(d => resolveGradeName(String(d.grade_name || d.grade || '').trim(), String(d.grade_code || d.quality || '').trim(), saudaNo, poNo)).filter(Boolean);
        if (gradeNames.length > 0) {
          grade = Array.from(new Set(gradeNames)).join(', ');
        }

        const detailsTotalMt = details.reduce((acc: number, d: any) => acc + (Number(d.weight_mt) || 0), 0);
        if (quantityMT === 0 && detailsTotalMt > 0) quantityMT = detailsTotalMt;

        let rateWeightSum = 0;
        let rateValueSum = 0;
        let simpleRateSum = 0;
        let simpleRateCount = 0;
        details.forEach((d: any) => {
          let r = Number(d.rate_qntl || d.rate || 0);
          if (r <= 0) return;
          if (r > 25000) r = r / 10;
          simpleRateSum += r;
          simpleRateCount += 1;
          const wMt = Number(d.weight_mt || 0);
          if (wMt > 0) {
            rateWeightSum += wMt;
            rateValueSum += wMt * r;
          }
        });
        if (rateWeightSum > 0) {
          purchaseRate = Number((rateValueSum / rateWeightSum).toFixed(2));
        } else if (simpleRateCount > 0) {
          purchaseRate = Number((simpleRateSum / simpleRateCount).toFixed(2));
        }
      } else {
        const rawGName = String(po.grade_name || po.grade || po.quality || '').trim();
        const rawGCode = String(po.grade_code || (po.quality_details && po.quality_details[0]?.quality) || '').trim();
        grade = resolveGradeName(rawGName, rawGCode, saudaNo, poNo);
      }

      if (purchaseRate > 25000) purchaseRate = Number((purchaseRate / 10).toFixed(2));
      if (quantityMT === 0) quantityMT = Number(po.total_wt_in_ton || po.wt_per_lorry || 0);

      const poKeyUpper = normKey(poNo);
      const saudaKeyUpper = normKey(saudaNo);

      const deliveryTo = normalizeToISODate(po.delivery_to || po.delivery_gt_to || po.shipment_date || po.delivery_to_date || '');
      const deliveryPenaltyRate = Number(po.delivery_penalty || po.shipment_penalty || 0);
      const graceDays = Number(po.grace_days || 0);
      const metaObj = { broker, individualBroker, supplier, agency, area, grade, rate: purchaseRate, saudaNo, poNo, deliveryTo, deliveryPenaltyRate, graceDays };
      if (poKeyUpper) scpMetaByKey.set(poKeyUpper, metaObj);
      if (saudaKeyUpper) scpMetaByKey.set(saudaKeyUpper, metaObj);

      const baseRate = getEffectiveBaseRate(date) || Number(po.b_rate || purchaseRate);
      const rateVariance = purchaseRate - baseRate;
      const rateVariancePct = baseRate > 0 ? (rateVariance / baseRate) * 100 : 0;
      const grossPurchaseValue = quantityMT * purchaseRate * 10;
      const baseRateValue = quantityMT * baseRate * 10;

      const cleanPoKey = poKeyUpper.replace(/[^A-Z0-9]/g, '');
      const matchedMrs = unifiedPremiums.byPoMap.get(cleanPoKey) || [];
      const poTotalPremium = matchedMrs.reduce((s, m) => s + m.totalPremiumAmount, 0);
      const poAvgRate = matchedMrs.length > 0 ? (matchedMrs[0].avgPremiumRatePerQtl || 0) : 0;

      let premiumRate = 0;
      let premiumAmount = 0;

      if (poTotalPremium > 0) {
        premiumAmount = poTotalPremium;
        premiumRate = poAvgRate;
      }
      if (premiumRate === 0 && premiumAmount > 0 && quantityMT > 0) {
        premiumRate = premiumAmount / (quantityMT * 10);
      }
      const premiumPct = grossPurchaseValue > 0 ? (premiumAmount / grossPurchaseValue) * 100 : 0;

      const inspInfo = inspectionDeductionByPo.get(poKeyUpper) || (saudaKeyUpper !== poKeyUpper ? inspectionDeductionByPo.get(saudaKeyUpper) : undefined) || { deduction: 0, moisture: 0, moistureClaim: 0, gradeDown: 0, hasInspection: false, mrSet: new Set<string>() };
      const settInfo = settlementByPo.get(poKeyUpper) || (saudaKeyUpper !== poKeyUpper ? settlementByPo.get(saudaKeyUpper) : undefined);
      const shortExcessDedAmt = shortExcessByPo.get(poKeyUpper) || (saudaKeyUpper !== poKeyUpper ? shortExcessByPo.get(saudaKeyUpper) : 0) || 0;

      // Deduction amount strictly reflects Sauda Check Point Extra & Short Weight & Rate Settlement
      const deductionAmount = shortExcessDedAmt;
      const deductionPct = grossPurchaseValue > 0 ? (deductionAmount / grossPurchaseValue) * 100 : 0;
      const moisturePct = inspInfo.moisture;
      const gradeDownQty = inspInfo.gradeDown;

      const effectiveCost = grossPurchaseValue + premiumAmount - deductionAmount;
      const realizationRate = Number(po.realization_rate || baseRate || purchaseRate);
      const realizationValue = quantityMT * realizationRate * 10;
      const grossProfit = realizationValue - effectiveCost;
      const profitPct = effectiveCost > 0 ? (grossProfit / effectiveCost) * 100 : 0;

      let profitStatus: ReportTransactionLine['profitStatus'] = 'PROFITABLE';
      if (grossProfit < -100) profitStatus = 'LOSS';
      else if (Math.abs(grossProfit) <= 100) profitStatus = 'BREAK-EVEN';
      else if (profitPct < 1.0) profitStatus = 'NON-PROFITABLE';

      // Received MT strictly from Mill Inspection section (Report 2: Sauda Check Point -> Mill Inspection)
      const arrivedWeightMT =
        millInspectionArrivalByPo.get(poKeyUpper) ||
        (saudaKeyUpper !== poKeyUpper ? millInspectionArrivalByPo.get(saudaKeyUpper) : 0) ||
        0;
      const inTransitWeightMT = inTransitByPo.get(poKeyUpper) || (saudaKeyUpper !== poKeyUpper ? inTransitByPo.get(saudaKeyUpper) : 0) || 0;
      const pendingWeightMT = Math.max(0, Number((quantityMT - arrivedWeightMT).toFixed(3)));
      const paidAmount = paymentByPo.get(poKeyUpper) || (saudaKeyUpper !== poKeyUpper ? paymentByPo.get(saudaKeyUpper) : 0) || 0;
      const settledAmount = settInfo?.settledValue || 0;
      const isPresentInMillInspection = Boolean(
        millInspectedPoSet.has(poKeyUpper) ||
        (saudaKeyUpper && millInspectedPoSet.has(saudaKeyUpper)) ||
        inspInfo.hasInspection
      );
      const isSettled = Boolean(settInfo?.hasSettled);
      const pendingPayable = isSettled ? 0 : Math.max(0, effectiveCost - paidAmount);

      // Centralized PO Auto-Closure Evaluation (single source of truth matching Sauda Check Point)
      const {
        isCancelled: isCancelledPo,
        isExplicitlyReopened: isExplicitReopened,
        isManuallyClosed: isExplicitClosed
      } = extractPoClosureFlags(po);
      const contractLorries = Math.max(1, parseInt(String(po.total_lorries || po.total_no_of_lorries || po.no_of_lorries || po.lorries || 1), 10) || 1);
      const poClosureKeys = getClosurePoMatchKeys([
        po.po_no,
        po.contract_po_no,
        po.ptf_no,
        po.sauda_no,
        po.po_contract,
        po.contract_no
      ]);
      const finalizedAgg = aggregateFinalizedMrsForPo({
        finals: queryClosureIndex(closureFinalsIndex, poClosureKeys),
        inspections: queryClosureIndex(closureMatInspIndex, poClosureKeys),
        inspectionDetailsByMr: inspDetailsByMr,
        settlements: queryClosureIndex(closureSettIndex, poClosureKeys)
      });
      const receivedLorries = finalizedAgg.receivedLorries;
      const closureNetReceivedMt = finalizedAgg.netReceivedQtyMt;

      const closureResult = evaluatePoAutoClosure({
        contractQtyMt: quantityMT,
        contractLorries,
        receivedLorries,
        netReceivedQtyMt: closureNetReceivedMt,
        isManuallyClosed: isExplicitClosed,
        isExplicitlyReopened: isExplicitReopened,
        isCancelled: isCancelledPo
      });

      const isContractClosed = closureResult.isClosed;
      const poBRate = Number(po.b_rate || 0);

      const deliveryToDate = po.delivery_to;
      let deliveryDelayDays = 0;
      if (deliveryToDate && !isContractClosed && pendingWeightMT > 0.5) {
        const dueMs = new Date(normalizeToISODate(deliveryToDate)).getTime();
        const nowMs = Date.now();
        if (!Number.isNaN(dueMs) && nowMs > dueMs) {
          deliveryDelayDays = Math.floor((nowMs - dueMs) / (1000 * 60 * 60 * 24));
        }
      }
      const isDelayed = deliveryDelayDays > 0;

      const { limitPct: seasonalLimit } = getSeasonalMoistureLimit(date, area, moistureLogicRows as ActiveMoistureRule[]);
      const activeMismatches = mismatchByPo.get(poKeyUpper) || (saudaKeyUpper !== poKeyUpper ? mismatchByPo.get(saudaKeyUpper) : undefined) || [];
      const abnormalReasons: string[] = [...activeMismatches];
      if (moisturePct > seasonalLimit) abnormalReasons.push(`Excess Moisture (${moisturePct.toFixed(1)}% vs ${seasonalLimit}% limit)`);
      if (premiumRate > 100) abnormalReasons.push(`High Premium (+₹${premiumRate.toFixed(0)}/Qtl)`);
      if (deductionPct > 3) abnormalReasons.push(`High Short/Excess Deduction (${deductionPct.toFixed(1)}%)`);
      if (isDelayed) abnormalReasons.push(`Overdue Delivery (${deliveryDelayDays}d, ${pendingWeightMT.toFixed(2)} MT pending)`);
      if (gradeDownQty > 0) abnormalReasons.push(`Grade Down (${gradeDownQty.toFixed(1)}%)`);

      const mrSetCombined = new Set<string>([
        ...matchedMrs.map(m => normalizeFinalMrNo(m.mrNo)).filter(Boolean),
        ...Array.from(inspInfo.mrSet || []).map(m => normalizeFinalMrNo(m)).filter(Boolean),
        ...Array.from(settInfo?.settledMrs || []).map(m => normalizeFinalMrNo(m)).filter(Boolean)
      ]);
      const matchedMrNo = Array.from(mrSetCombined).join(', ') || undefined;
      const matchedVoucherNo = matchedMrs.map(m => m.voucherNo).filter(Boolean).join(', ') || undefined;
      const totalMrCount = millInspectionMrCountByPo.get(poKeyUpper) || mrSetCombined.size;

      const claimAmount = Math.max(settInfo?.claimAmt || 0, shortExcessDedAmt);
      const claimSettled = isSettled ? claimAmount : 0;

      const items: PoItemLine[] = details.map((d: any, idx: number) => {
        const itemMt = Number(d.weight_mt || d.quantity_mt || d.quantity || 0);
        let itemRate = Number(d.rate_qntl || d.rate || 0);
        if (itemRate > 25000) itemRate = Number((itemRate / 10).toFixed(2));
        return {
          srlNo: Number(d.srl_no || idx + 1),
          grade: resolveGradeName(String(d.grade_name || d.grade || '').trim(), String(d.grade_code || d.quality || '').trim(), saudaNo, poNo),
          agency: String(d.agency_name || d.agency_code || d.agency || agency).trim(),
          quantityMT: itemMt,
          rate: itemRate,
          grossValue: itemMt * itemRate * 10
        };
      });

      transactionLines.push({
        txnId: `TXN-${String(txnCounter++).padStart(5, '0')}`,
        saudaNo,
        poNo,
        mrNo: matchedMrNo,
        voucherNo: matchedVoucherNo,
        date,
        month: getYearMonth(date),
        financialYear: getFinancialYear(date),
        supplier,
        broker,
        individualBroker,
        agency,
        area,
        grade,
        quantityMT,
        purchaseRate,
        baseRate,
        rateVariance,
        rateVariancePct,
        grossPurchaseValue,
        baseRateValue,
        premiumRate,
        premiumAmount,
        premiumPct,
        deductionAmount,
        deductionPct,
        moisturePct,
        gradeDownQty,
        effectiveCost,
        realizationRate,
        realizationValue,
        grossProfit,
        profitPct,
        profitStatus,
        saudaStatus: isContractClosed ? 'COMPLETED' : (isDelayed ? 'DELAYED' : 'IN_PROGRESS'),
        arrivalStatus: isPresentInMillInspection && arrivedWeightMT >= quantityMT * 0.95 ? 'COMPLETED' : (isPresentInMillInspection || arrivedWeightMT > 0 || inTransitWeightMT > 0 ? 'IN_TRANSIT' : 'PENDING'),
        inspectionStatus: isPresentInMillInspection ? 'COMPLETED' : 'PENDING',
        paymentStatus: (paidAmount >= effectiveCost * 0.98 && effectiveCost > 0) ? 'PAID' : (paidAmount > 0 ? 'PARTIAL' : 'PENDING'),
        settlementStatus: isSettled ? 'SETTLED' : 'PENDING',
        arrivedWeightMT,
        inTransitWeightMT,
        pendingWeightMT: closureResult.pendingQtyMt,
        paidAmount,
        settledAmount,
        pendingPayable,
        claimAmount,
        claimSettled,
        isDelayed,
        deliveryDelayDays,
        deliveryDueDate: deliveryTo || normalizeToISODate(deliveryToDate) || '',
        hasMismatch: activeMismatches.length > 0,
        mismatchCount: activeMismatches.length,
        mrCount: totalMrCount,
        isAbnormal: abnormalReasons.length > 0,
        abnormalReasons,
        hasAmadArrival: Boolean(isPresentInMillInspection || arrivedWeightMT > 0 || inTransitWeightMT > 0 || amadSet.has(poKeyUpper) || amadSet.has(saudaKeyUpper)),
        hasFinalArrival: Boolean(isPresentInMillInspection || finalArrivalSet.has(poKeyUpper) || finalArrivalSet.has(saudaKeyUpper)),
        hasInspection: isPresentInMillInspection,
        detailAgencies,
        items,
        isClosed: isContractClosed,
        isAutoClosed: closureResult.isAutoClosed,
        closureRule: closureResult.closureRule,
        closureReason: closureResult.reason,
        autoClosedAt: closureResult.isAutoClosed ? (po.auto_closed_at || closureResult.evaluatedAt) : (po.auto_closed_at || undefined),
        poBRate,
        contractLorries,
        receivedLorries
      });
    });

    // =========================================================================
    // Build Authoritative Mill Inspection Quality Dataset (Reports 1, 2, 3, 5, 6)
    // =========================================================================
    const settledMrKeySet = new Set<string>();
    const settledPoKeySet = new Set<string>();
    const settDeliveryClaimByMr = new Map<string, { detentionDays: number; savedClaim: number }>();
    const mrSettAmtMap = new Map<string, {
      moistAmt: number;
      gdAmt: number;
      dustAmt: number;
      ncvAmt: number;
      otherAmt: number;
      totalAmt: number;
    }>();

    [...(mrSettMaster || []), ...(mRSetts || []), ...(settlements || [])].forEach((s: any) => {
      const st = String(s?.status || '').trim().toUpperCase();
      if (st === 'CANCELLED' || st === 'VOID' || st === 'DELETED' || st === 'REJECTED') return;
      const mk = canonicalMrKey(s.mr_no || s.arrival_no);
      const mrRaw = normKey(s.mr_no || s.arrival_no);
      if (mk) {
        settledMrKeySet.add(mk);
        const rawSavedClaim = Number(s.summary_delivery_claim || 0);
        const validSavedClaim = rawSavedClaim > 0 && rawSavedClaim !== 5550 ? rawSavedClaim : 0;
        const detDays = Number(s.detention_days || 0);
        const prevD = settDeliveryClaimByMr.get(mk) || { detentionDays: 0, savedClaim: 0 };
        settDeliveryClaimByMr.set(mk, {
          detentionDays: Math.max(prevD.detentionDays, detDays),
          savedClaim: Math.max(prevD.savedClaim, validSavedClaim)
        });

        const totalLess = Number(s.val_less_amt || s.val_less_amount || s.summary_less_amount || s.summary_deduction_amount || s.claim_settlement || s.deduction_amount || 0);
        const moistAmt = Number(s.moisture_deduction_amt || s.moist_ded_amt || 0);
        const gdAmt = Number(s.gd_deduction_amt || s.grade_down_deduction_amt || 0);
        const dustAmt = Number(s.dust_deduction_amt || s.summary_rate_wt_claim || 0);
        const ncvAmt = Number(s.ncv_deduction_amt || 0);
        const otherAmt = Math.max(0, totalLess - moistAmt - gdAmt - dustAmt - ncvAmt);
        const prevA = mrSettAmtMap.get(mk) || { moistAmt: 0, gdAmt: 0, dustAmt: 0, ncvAmt: 0, otherAmt: 0, totalAmt: 0 };
        if (totalLess > prevA.totalAmt) {
          mrSettAmtMap.set(mk, { moistAmt, gdAmt, dustAmt, ncvAmt, otherAmt, totalAmt: totalLess });
        }
      }
      if (mrRaw) settledMrKeySet.add(mrRaw);
      [s.po_no, s.contract_po_no, s.sauda_no, mk ? mrToPoExactMap.get(mk) : ''].map(normKey).filter(Boolean).forEach(pk => settledPoKeySet.add(pk));
    });

    const tempArrivalDateByKey = new Map<string, string>();
    (amad || []).forEach((a: any) => {
      const dt = normalizeToISODate(a.date || a.arrival_date || a.created_at || '');
      if (!dt) return;
      [a.temporary_arrival_no, a.amad_no, a.arrival_no, a.mr_no, a.final_arrival_no].forEach((tok: any) => {
        const k = normKey(tok);
        const ck = canonicalMrKey(tok);
        if (k && !tempArrivalDateByKey.has(k)) tempArrivalDateByKey.set(k, dt);
        if (ck && !tempArrivalDateByKey.has(ck)) tempArrivalDateByKey.set(ck, dt);
      });
    });
    (finals || []).forEach((f: any) => {
      const dt = normalizeToISODate(f.date || f.arrival_date || f.final_arrival_date || '');
      if (!dt) return;
      [f.temporary_arrival_no, f.arrival_no, f.mr_no, f.final_arrival_no].forEach((tok: any) => {
        const k = normKey(tok);
        const ck = canonicalMrKey(tok);
        if (k && !tempArrivalDateByKey.has(k)) tempArrivalDateByKey.set(k, dt);
        if (ck && !tempArrivalDateByKey.has(ck)) tempArrivalDateByKey.set(ck, dt);
      });
    });

    const dedupedInspMap = new Map<string, any>();
    (inspections || []).forEach((insp: any, idx: number) => {
      const rawMr = extractInspectionMrNo(insp) || String(insp.mr_no || '').trim();
      const mk = canonicalMrKey(rawMr) || `INSP_ROW_${insp.id || idx}`;
      const existing = dedupedInspMap.get(mk);
      const hasGrid = Boolean(insp.grid_details || insp.details);
      const existingHasGrid = Boolean(existing?.grid_details || existing?.details);
      if (!existing || (!existingHasGrid && hasGrid)) {
        dedupedInspMap.set(mk, insp);
      }
    });

    // =========================================================================
    // Precompute Authoritative Payment Operations Grade Down Deductions
    // Matches Payment Operations (usePaymentData + calculateSattaDeduction):
    //   Grade Down Amt = sum over columns of (GradeDownRate(₹/Qtl) × Qty(Qtl))
    // =========================================================================
    const extractPaymentColQtl = (det: any): number => {
      if (!det || typeof det !== 'object') return 0;
      const rawWt = Number(det.arr_qty_wt ?? det.wt_quantity ?? det.weight_mt ?? 0);
      let qtlFromWt = 0;
      if (Number.isFinite(rawWt) && rawWt > 0) {
        qtlFromWt = rawWt >= 500 ? Number((rawWt / 100).toFixed(3)) : Number((rawWt * 10).toFixed(3));
      }
      const rawQtl = Number(det.quantity_qtl ?? det.wt_qtl ?? det.weight_qtl ?? 0);
      if (Number.isFinite(rawQtl) && rawQtl > 0) {
        if (
          qtlFromWt > 0 &&
          rawQtl > qtlFromWt * 2 &&
          Math.abs(rawQtl / 10 - qtlFromWt) <= Math.max(1, qtlFromWt * 0.25)
        ) {
          return qtlFromWt;
        }
        return rawQtl;
      }
      return qtlFromWt;
    };

    const pdmByPoKey = new Map<string, any[]>();
    const scpByPoKey = new Map<string, any[]>();
    const rlByPoKey = new Map<string, any[]>();
    const sqdBySaudaKey = new Map<string, any[]>();
    const returnLorryRefMap = new Map<string, string>();

    const indexMatrixRows = (targetMap: Map<string, any[]>, rawKey: any, row: any) => {
      const k = normKey(rawKey);
      if (!k) return;
      const arr = targetMap.get(k) || [];
      arr.push(row);
      targetMap.set(k, arr);
    };

    (poDetails || []).forEach((item: any) => {
      [item.po_no, item.ptf_no, item.sauda_no, item.contract_po_no].forEach(rk => indexMatrixRows(pdmByPoKey, rk, item));
    });
    (scpDetails || []).forEach((item: any) => {
      [item.po_no, item.ptf_no, item.sauda_no, item.contract_po_no].forEach(rk => indexMatrixRows(scpByPoKey, rk, item));
    });
    (returnLorries || []).forEach((rl: any) => {
      const newK = normKey(rl.new_po_no || rl.po_no);
      const refPo = String(rl.reference_po_no || rl.po_no || '').trim();
      if (newK && refPo) returnLorryRefMap.set(newK, refPo);
    });
    (returnLorryDetails || []).forEach((item: any) => {
      [item.return_po_no, item.po_no, item.reference_po_no].forEach(rk => indexMatrixRows(rlByPoKey, rk, item));
    });
    (saudas || []).forEach((s: any) => {
      const sId = String(s.sauda_id || s.id || '').trim().toUpperCase();
      const sRows = sId ? (saudaQualityMap.get(sId) || []) : [];
      if (sRows.length > 0) {
        const mapped = sRows.map((it: any, i: number) => ({
          ...it,
          srl_no: it.srl_no || i + 1,
          grade_code: it.quality || it.grade_code,
          grade_name: it.quality || it.grade_name,
          rate_qntl: Number(it.rs || it.rate || 0),
          rate: Number(it.rs || it.rate || 0)
        }));
        [s.sauda_no, s.po_no, s.session].forEach(rk => {
          const k = normKey(rk);
          if (k && !sqdBySaudaKey.has(k)) sqdBySaudaKey.set(k, mapped);
        });
      }
    });

    const hasPositiveMatrixRates = (rows: any[]): boolean =>
      Array.isArray(rows) && rows.some(it => Number(it?.rate_qntl || it?.rate_per_mt || it?.rate_mt || it?.rate || it?.rs || it?.b_rate || 0) > 0);

    const getPoItemsForGd = (poNo: string, saudaNo?: string): any[] => {
      const keys = Array.from(
        new Set(
          [
            normKey(poNo),
            normKey(saudaNo),
            poNo ? normKey(poToSaudaMap.get(normKey(poNo))) : '',
            poNo ? normKey(returnLorryRefMap.get(normKey(poNo))) : ''
          ].filter(Boolean)
        )
      );
      if (keys.length === 0) return [];

      let chosen: any[] = [];
      for (const k of keys) {
        const rlRows = rlByPoKey.get(k) || [];
        if (rlRows.length > 0) {
          chosen = rlRows;
          break;
        }
      }

      if (chosen.length === 0) {
        let pdmRows: any[] = [];
        let scpRows: any[] = [];
        for (const k of keys) {
          if (pdmRows.length === 0 && pdmByPoKey.has(k)) pdmRows = pdmByPoKey.get(k)!;
          if (scpRows.length === 0 && scpByPoKey.has(k)) scpRows = scpByPoKey.get(k)!;
        }
        const isPtf = String(poNo || '').toUpperCase().includes('(PTF)');
        if (isPtf && scpRows.length > 0 && (hasPositiveMatrixRates(scpRows) || !hasPositiveMatrixRates(pdmRows))) {
          chosen = scpRows;
        } else if (pdmRows.length > 0 && (hasPositiveMatrixRates(pdmRows) || !hasPositiveMatrixRates(scpRows))) {
          chosen = pdmRows;
        } else if (scpRows.length > 0) {
          chosen = scpRows;
        } else if (pdmRows.length > 0) {
          chosen = pdmRows;
        }
      }

      if (chosen.length === 0) {
        for (const k of keys) {
          const sqRows = sqdBySaudaKey.get(k) || [];
          if (sqRows.length > 0) {
            chosen = sqRows;
            break;
          }
        }
      }

      if (chosen.length === 0) return [];
      return [...chosen]
        .map(it => {
          const rawGName = it.grade_name || (it.grade_code ? (gradeMap.get(String(it.grade_code).trim().toUpperCase()) || it.grade_code) : '');
          const rawAgName = it.agency_name || (it.agency_code ? (agencyMap.get(String(it.agency_code).trim().toUpperCase()) || it.agency_code) : '');
          return {
            ...it,
            grade_name: rawGName || it.grade || '',
            agency_name: rawAgName || it.agency || '',
            rate_qntl: Number(it.rate_qntl || it.rate_per_mt || it.rate_mt || it.rate || it.rs || it.b_rate || 0)
          };
        })
        .sort((a, b) => Number(a.srl_no || a.srl || 0) - Number(b.srl_no || b.srl || 0));
    };

    const isCancelledPayStatus = (st: any): boolean => {
      const s = String(st || '').trim().toUpperCase();
      return s === 'CANCELLED' || s === 'VOID' || s === 'REJECTED' || s === 'DELETED';
    };

    const cancelledVoucherKeys = new Set<string>();
    const cancelledPayIdKeys = new Set<string>();
    const activePayByVoucher = new Map<string, any>();
    const activePayById = new Map<string, any>();
    const activePayByMr = new Map<string, any>();

    (payments || []).forEach((p: any) => {
      const st = p.status || p.payment_status;
      const vKey = normalizePayEngineKey(p.voucher_no || p.payment_voucher_no);
      const pidKey = normalizePayEngineKey(p.payment_id || p.master_id);
      const idKey = normalizePayEngineKey(p.id);
      const mrKey = normalizePayEngineKey(p.mr_no || p.arrival_no);
      if (isCancelledPayStatus(st)) {
        if (vKey) cancelledVoucherKeys.add(vKey);
        if (pidKey) cancelledPayIdKeys.add(pidKey);
        if (idKey) cancelledPayIdKeys.add(idKey);
        return;
      }
      if (vKey && !activePayByVoucher.has(vKey)) activePayByVoucher.set(vKey, p);
      if (pidKey && !activePayById.has(pidKey)) activePayById.set(pidKey, p);
      if (idKey && !activePayById.has(idKey)) activePayById.set(idKey, p);
      if (mrKey && !activePayByMr.has(mrKey)) activePayByMr.set(mrKey, p);
    });

    interface GdVoucherGroup {
      groupKey: string;
      voucherNo: string;
      cleanVoucher: string;
      paymentId: string;
      cleanPayId: string;
      mrNo: string;
      cleanMr: string;
      canonMr: string;
      poNo: string;
      date: string;
      supplier: string;
      broker: string;
      paymentRow?: any;
      cols: any[];
      seenColKeys: Set<string>;
    }

    const gdGroupMap = new Map<string, GdVoucherGroup>();
    const addGdGroupCol = (det: any, linkedPay?: any) => {
      if (!det || typeof det !== 'object') return;
      const detVKey = normalizePayEngineKey(det.voucher_no || linkedPay?.voucher_no || linkedPay?.payment_voucher_no);
      const detPidKey = normalizePayEngineKey(det.payment_id || det.master_id || linkedPay?.payment_id || linkedPay?.id);
      if (detVKey && cancelledVoucherKeys.has(detVKey) && !activePayByVoucher.has(detVKey)) return;
      if (!detVKey && detPidKey && cancelledPayIdKeys.has(detPidKey) && !activePayById.has(detPidKey)) return;

      const resolvedPay =
        linkedPay ||
        (detVKey ? activePayByVoucher.get(detVKey) : undefined) ||
        (detPidKey ? activePayById.get(detPidKey) : undefined) ||
        (det.mr_no ? activePayByMr.get(normalizePayEngineKey(det.mr_no)) : undefined);

      const voucherNoStr = String(resolvedPay?.voucher_no || resolvedPay?.payment_voucher_no || det.voucher_no || '').trim();
      const cleanVoucher = normalizePayEngineKey(voucherNoStr);
      const paymentIdStr = String(resolvedPay?.payment_id || resolvedPay?.id || det.payment_id || det.master_id || '').trim();
      const cleanPayId = normalizePayEngineKey(paymentIdStr);
      const mrNoStr = extractRecordMrNo(resolvedPay) || extractRecordMrNo(det) || String(resolvedPay?.mr_no || det.mr_no || '').trim().toUpperCase();
      const cleanMr = normalizePayEngineKey(mrNoStr);
      const canonMr = canonicalMrKey(mrNoStr);

      const groupKey = cleanVoucher
        ? `V_${cleanVoucher}`
        : cleanPayId
          ? `P_${cleanPayId}`
          : cleanMr
            ? `M_${cleanMr}`
            : '';
      if (!groupKey) return;

      if (!gdGroupMap.has(groupKey)) {
        gdGroupMap.set(groupKey, {
          groupKey,
          voucherNo: voucherNoStr,
          cleanVoucher,
          paymentId: paymentIdStr,
          cleanPayId,
          mrNo: mrNoStr,
          cleanMr,
          canonMr,
          poNo: String(resolvedPay?.po_no || resolvedPay?.contract_po_no || resolvedPay?.sauda_no || det.po_no || (mrNoStr ? mrToPoExactMap.get(normKey(mrNoStr)) : '') || (canonMr ? mrToPoExactMap.get(canonMr) : '') || '').trim(),
          date: normalizeToISODate(resolvedPay?.payment_date || resolvedPay?.payable_bill_date || resolvedPay?.sett_date || resolvedPay?.date || det.payment_date || det.date || resolvedPay?.created_at || det.created_at || ''),
          supplier: String(resolvedPay?.supplier || resolvedPay?.supplier_name || resolvedPay?.party_name || det.supplier || det.party_name || '').trim(),
          broker: String(resolvedPay?.broker || resolvedPay?.broker_name || det.broker || '').trim(),
          paymentRow: resolvedPay,
          cols: [],
          seenColKeys: new Set<string>()
        });
      }

      const grp = gdGroupMap.get(groupKey)!;
      if (!grp.poNo) {
        grp.poNo = String(det.po_no || det.sauda_no || '').trim();
      }
      const qtl = extractPaymentColQtl(det);
      const colIdx = String(det.col_index ?? '').trim();
      const colDedupKey = det.detail_id
        ? `DID_${det.detail_id}`
        : det.id && !det._embedded
          ? `ROW_${det.id}`
          : `${colIdx}_${String(det.grade || '').trim().toUpperCase()}_${qtl}_${Number(det.rate_value || 0)}_${Number(det.sett_pct ?? det.gd_claim ?? det.gd_sett ?? 0)}`;
      if (grp.seenColKeys.has(colDedupKey)) return;
      grp.seenColKeys.add(colDedupKey);
      grp.cols.push(det);
    };

    (paymentDetails || []).forEach((det: any) => addGdGroupCol(det));
    (payments || []).forEach((p: any) => {
      if (isCancelledPayStatus(p.status || p.payment_status)) return;
      const vKey = normalizePayEngineKey(p.voucher_no || p.payment_voucher_no);
      const pidKey = normalizePayEngineKey(p.payment_id || p.id);
      const mrKey = normalizePayEngineKey(p.mr_no || p.arrival_no);
      const hasExisting =
        (vKey && gdGroupMap.has(`V_${vKey}`)) ||
        (pidKey && gdGroupMap.has(`P_${pidKey}`)) ||
        (mrKey && gdGroupMap.has(`M_${mrKey}`));
      if (hasExisting) return;
      const embedded = p.details || p.payment_details || p.grid_details;
      let embeddedArr: any[] = [];
      if (Array.isArray(embedded)) embeddedArr = embedded;
      else if (typeof embedded === 'string' && embedded.trim().startsWith('[')) {
        try { embeddedArr = JSON.parse(embedded); } catch (_) {}
      }
      embeddedArr.forEach(det => addGdGroupCol({ ...det, _embedded: true }, p));
    });

    const gdByVoucher = new Map<string, number>();
    const gdByPaymentId = new Map<string, number>();
    const gdByCleanMr = new Map<string, number>();
    const gdByCanonMr = new Map<string, number>();
    const gdEvaluatedGroups: Array<GdVoucherGroup & { gdAmt: number; totalQtl: number; gradeSummary: string }> = [];

    gdGroupMap.forEach((grp) => {
      const poKey = normKey(grp.poNo);
      const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
      const saudaNo = String(grp.paymentRow?.sauda_no || scpMeta?.saudaNo || (poKey ? poToSaudaMap.get(poKey) : '') || '').trim();
      const poItems = getPoItemsForGd(grp.poNo, saudaNo);
      const defaultArea = String(grp.paymentRow?.area || scpMeta?.area || '').trim();
      const defaultAgency = String(grp.paymentRow?.agency || scpMeta?.agency || '').trim();

      const normCols = grp.cols.map((d: any) => {
        const settPct =
          d.sett_pct !== undefined &&
          d.sett_pct !== null &&
          String(d.sett_pct).trim() !== '' &&
          !isNaN(Number(d.sett_pct)) &&
          Number(d.sett_pct) >= 0
            ? Number(d.sett_pct)
            : Number(d.gd_claim) > 0
              ? Number(d.gd_claim)
              : Number(d.gd_sett || 0);
        const origRate = Number(d.rate_value || d.rate || 0) || 0;
        const savedDed = Number(d.deduction_rate ?? 0);
        const qtl = extractPaymentColQtl(d);
        return {
          ...d,
          grade: String(d.grade || d.grade_name || d.grade_code || '').trim(),
          area: String(d.area || defaultArea).trim(),
          agency: String(d.agency || defaultAgency).trim(),
          rate_value: origRate,
          premium: Number(d.premium || 0) || 0,
          sett_pct: Number.isFinite(settPct) && settPct > 0 ? settPct : 0,
          saved_deduction_rate: Number.isFinite(savedDed) && savedDed > 0 ? savedDed : 0,
          saved_sett_rate: Number(d.sett_rate || 0) || 0,
          qtl
        };
      });

      let voucherGdAmt = 0;
      let totalQtl = 0;
      const gradeNames: string[] = [];

      normCols.forEach((c: any) => {
        if (c.grade) gradeNames.push(c.grade);
        if (c.qtl > 0) totalQtl += c.qtl;
        if (c.qtl <= 0) return;

        const settPct = c.sett_pct;
        const savedDed = c.saved_deduction_rate;
        const origRate = c.rate_value;
        const prem = c.premium;
        const savedSettRate = c.saved_sett_rate;

        let dedRate = 0;
        if (settPct > 0) {
          const sattaRes = calculateSattaDeduction(
            {
              ...c,
              deduction_rate: 0,
              po_items: poItems,
              all_cols: normCols
            },
            sattaDiffs || [],
            undefined,
            poItems
          );
          if (sattaRes.deduction > 0) {
            dedRate = sattaRes.deduction;
          } else if (savedDed > 0) {
            const legacyPctBug =
              origRate > 1000 &&
              settPct >= 5 &&
              Math.abs(savedDed - Number(((origRate * settPct) / 100).toFixed(2))) < 2;
            if (!legacyPctBug) {
              dedRate = savedDed;
            } else if (savedSettRate > 0 && origRate > 0) {
              const implied = Number((origRate + prem - savedSettRate).toFixed(2));
              if (implied > 0 && Math.abs(implied - savedDed) >= 2 && implied < origRate * 0.5) {
                dedRate = implied;
              }
            }
          }
        } else if (savedDed > 0) {
          dedRate = savedDed;
        }

        if (dedRate > 0) {
          voucherGdAmt += Number((dedRate * c.qtl).toFixed(2));
        }
      });

      voucherGdAmt = Number(voucherGdAmt.toFixed(2));
      if (voucherGdAmt > 0) {
        if (grp.cleanVoucher) gdByVoucher.set(grp.cleanVoucher, Number(((gdByVoucher.get(grp.cleanVoucher) || 0) + voucherGdAmt).toFixed(2)));
        if (grp.cleanPayId) gdByPaymentId.set(grp.cleanPayId, Number(((gdByPaymentId.get(grp.cleanPayId) || 0) + voucherGdAmt).toFixed(2)));
        if (grp.cleanMr) gdByCleanMr.set(grp.cleanMr, Number(((gdByCleanMr.get(grp.cleanMr) || 0) + voucherGdAmt).toFixed(2)));
        if (grp.canonMr) gdByCanonMr.set(grp.canonMr, Number(((gdByCanonMr.get(grp.canonMr) || 0) + voucherGdAmt).toFixed(2)));
        gdEvaluatedGroups.push({
          ...grp,
          gdAmt: voucherGdAmt,
          totalQtl: Number(totalQtl.toFixed(3)),
          gradeSummary: Array.from(new Set(gradeNames)).join(', ') || '-'
        });
      }
    });

    const mrQualityMetaMap = new Map<string, { broker: string; individualBroker: string; supplier: string; agency: string; area: string; grade: string; poNo: string }>();
    const millInspectionRecords: MillInspectionQualityRecord[] = [];

    dedupedInspMap.forEach((insp: any, mk: string) => {
      const mrNo = extractInspectionMrNo(insp);
      const rawPo = String(insp.po_no || insp.mill_po_no || insp.contract_no || insp.contract_po_no || insp.sauda_no || (mrNo ? mrToPoExactMap.get(normKey(mrNo)) : '') || mrToPoExactMap.get(mk) || '').trim();
      const poKey = normKey(rawPo);
      const saudaNo = String(insp.sauda_no || (poKey ? poToSaudaMap.get(poKey) : '') || rawPo).trim();
      const scpMeta = (poKey ? scpMetaByKey.get(poKey) : undefined) || (saudaNo ? scpMetaByKey.get(normKey(saudaNo)) : undefined);

      const rawSup = String(insp.supplier_name || insp.supplier || insp.party_name || scpMeta?.supplier || '').trim();
      const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';

      const pickValidBrokerCandidate = (...vals: any[]): string => {
        for (const v of vals) {
          const s = String(v || '').trim();
          if (s && s !== '-' && s !== '—' && !/^n\/?a$/i.test(s)) return s;
        }
        return '';
      };
      const rawBrkForInd = pickValidBrokerCandidate(
        insp.broker_name,
        insp.broker,
        scpMeta?.individualBroker,
        poKey ? poToIndBrokerMap.get(poKey) : '',
        mrNo ? mrToIndBrokerMap.get(normKey(mrNo)) : ''
      );
      const rawBrk = pickValidBrokerCandidate(
        insp.broker_name,
        insp.broker,
        scpMeta?.broker,
        poKey ? poToBrokerMap.get(poKey) : '',
        mrNo ? mrToBrokerMap.get(normKey(mrNo)) : ''
      );
      let broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
      if (brokerGroupResolver.hasGroups && !brokerGroupResolver.isMainBroker(broker)) {
        const contractCandidate = scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || (saudaNo ? saudaToBrokerMap.get(normKey(saudaNo)) : '');
        if (contractCandidate && brokerGroupResolver.isMainBroker(contractCandidate)) {
          broker = contractCandidate;
        }
      }
      const individualBroker = resolveIndividualBroker(rawBrkForInd, 'Direct');

      const rawAg = String(insp.agency || scpMeta?.agency || '').trim();
      const agency = rawAg && !isInvalidAgency(rawAg) ? (agencyMap.get(rawAg.toUpperCase()) || rawAg) : (scpMeta?.agency || 'Direct Purchase / Head Office');

      const rawArea = String(insp.area || insp.operating_area || scpMeta?.area || '').trim();
      const area = areaMap.get(rawArea.toUpperCase()) || (rawArea && !isInvalidArea(rawArea) ? rawArea : 'Unassigned Area');

      const arrivalGradeRaw = String(insp.challan_grade_name || insp.arrival_grade || scpMeta?.grade || '').trim();
      const inspGradeRaw = String(insp.receipt_grade_name || insp.inspection_grade || insp.grade || insp.grading || arrivalGradeRaw).trim();
      const grade = resolveGradeName(inspGradeRaw, '', saudaNo, rawPo);
      const arrivalGrade = arrivalGradeRaw ? resolveGradeName(arrivalGradeRaw, '', saudaNo, rawPo) : grade;
      const inspectionGrade = grade;

      const date = normalizeToISODate(insp.arrival_date || insp.mr_date || insp.inspection_date || insp.date || insp.unloading_date || insp.created_at || '');
      const { limitPct: moistureLimit, isDaisee, seasonLabel } = getSeasonalMoistureLimit(date, area, moistureLogicRows as ActiveMoistureRule[]);

      // Parse embedded grid_details / details or joined material_inspection_details rows
      let rows: any[] = [];
      const rawGrid = insp.grid_details || insp.details;
      if (rawGrid) {
        try {
          const parsed = typeof rawGrid === 'string' ? JSON.parse(rawGrid) : rawGrid;
          if (Array.isArray(parsed) && parsed.length > 0) rows = parsed;
        } catch (_) {}
      }
      if (rows.length === 0 && mk) {
        rows = inspDetailsByMr.get(mk) || [];
      }

      const avgPositiveOrMax = (topVal: number, fieldNames: string[]): number => {
        const vals: number[] = [];
        rows.forEach((r: any) => {
          if (!r || typeof r !== 'object') return;
          for (const fn of fieldNames) {
            const v = Number(r[fn]);
            if (Number.isFinite(v) && v > 0) {
              vals.push(v);
              break;
            }
          }
        });
        if (vals.length > 0) {
          return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
        }
        return Number.isFinite(topVal) && topVal > 0 ? Number(topVal.toFixed(2)) : 0;
      };

      const sumDetailField = (topVal: number, fieldNames: string[]): number => {
        let sum = 0;
        rows.forEach((r: any) => {
          if (!r || typeof r !== 'object') return;
          for (const fn of fieldNames) {
            const v = Number(r[fn]);
            if (Number.isFinite(v) && v > 0) {
              sum += v;
              break;
            }
          }
        });
        if (sum > 0) return Number(sum.toFixed(2));
        return Number.isFinite(topVal) && topVal > 0 ? Number(topVal.toFixed(2)) : 0;
      };

      const actualMoisture = avgPositiveOrMax(
        Number(insp.actual_moisture || insp.moisture_act || insp.claim_moisture || insp.moisture_claim || 0),
        ['moisture_act', 'actual_moisture', 'moisture_claim', 'claim_moisture', 'settlement_moisture']
      );
      const excessMoisture = Math.max(0, Number((actualMoisture - moistureLimit).toFixed(2)));

      const gradeDownPct = avgPositiveOrMax(
        Number(insp.actual_grade_down || insp.grade_down_act || insp.claim_grade_down || insp.grade_down_claim || insp.settlement_grade_down || 0),
        ['grade_down_act', 'actual_grade_down', 'grade_down_claim', 'claim_grade_down', 'settlement_grade_down']
      );
      const dustPct = avgPositiveOrMax(
        Number(insp.actual_dust || insp.dust_act || insp.claim_dust || insp.dust_claim || insp.settlement_dust || 0),
        ['dust_act', 'actual_dust', 'dust_claim', 'claim_dust', 'settlement_dust']
      );
      const ncvPct = avgPositiveOrMax(
        Number(insp.actual_ncv || insp.ncv_act || insp.claim_ncv || insp.ncv_claim || insp.settlement_ncv || 0),
        ['ncv_act', 'actual_ncv', 'ncv_claim', 'claim_ncv', 'settlement_ncv']
      );

      const chottaKg = sumDetailField(
        Number(insp.chotta_weight || insp.chotta_tot_wt_grd || 0),
        ['chotta_weight', 'chotta_tot_wt_grd']
      );
      const ropesKg = sumDetailField(
        Number(insp.ropes_weight || insp.ropes_tot_wt_grd || 0),
        ['ropes_weight', 'ropes_tot_wt_grd']
      );
      const habijabiKg = sumDetailField(
        Number(insp.habijabi_weight || insp.habi_jabi_weight || 0),
        ['habijabi_weight', 'habi_jabi_weight', 'habijabi_tot_wt_grd']
      );
      const habijabiChattaRopeKg = Number((chottaKg + ropesKg + habijabiKg).toFixed(2));

      const receivedMt = getInspectionWeightMt(insp, mk);
      const grossMt = Math.max(
        receivedMt,
        toMtSafe(insp.challan_gross_wt || insp.receipt_gross_wt || insp.gross_weight || 0)
      );
      const receivedKg = receivedMt * 1000;
      const ctPct = receivedKg > 0 ? Number(((habijabiChattaRopeKg / receivedKg) * 100).toFixed(2)) : 0;

      const unitRate = scpMeta?.rate || getEffectiveBaseRate(date) || 0;
      const estimatedValue =
        Number(insp.settlement_amount || insp.material_value || 0) > 0
          ? Number(insp.settlement_amount || insp.material_value)
          : Math.round(receivedMt * 10 * unitRate);

      // Monetary quality deductions: prefer explicit settlement amounts, else derive proportionally from estimatedValue and recorded defect %
      const settAmtInfo = mk ? mrSettAmtMap.get(mk) : undefined;
      const rawInspDed = Number(insp.deduction_amount || 0);
      const moistureDeductionAmt =
        settAmtInfo && settAmtInfo.moistAmt > 0
          ? settAmtInfo.moistAmt
          : (excessMoisture > 0 && estimatedValue > 0 ? Math.round((estimatedValue * excessMoisture) / 100) : 0);
      const payGdAmt =
        (mk ? (gdByCanonMr.get(mk) || 0) : 0) ||
        (mrNo ? (gdByCleanMr.get(normalizePayEngineKey(mrNo)) || 0) : 0);
      const gradeDownAmt =
        payGdAmt > 0
          ? payGdAmt
          : (settAmtInfo && settAmtInfo.gdAmt > 0 ? settAmtInfo.gdAmt : 0);
      const dustDeductionAmt =
        settAmtInfo && settAmtInfo.dustAmt > 0
          ? settAmtInfo.dustAmt
          : (dustPct > 0 && estimatedValue > 0 ? Math.round((estimatedValue * dustPct) / 100) : 0);
      const ncvDeductionAmt =
        settAmtInfo && settAmtInfo.ncvAmt > 0
          ? settAmtInfo.ncvAmt
          : (ncvPct > 0 && estimatedValue > 0 ? Math.round((estimatedValue * ncvPct) / 100) : 0);
      const ratePerKg = unitRate > 0 ? unitRate / 100 : 0;
      const habijabiDeductionAmt = habijabiKg > 0 && ratePerKg > 0 ? Math.round(habijabiKg * ratePerKg) : 0;
      const chattaDeductionAmt = chottaKg > 0 && ratePerKg > 0 ? Math.round(chottaKg * ratePerKg) : 0;
      const ropeDeductionAmt = ropesKg > 0 && ratePerKg > 0 ? Math.round(ropesKg * ratePerKg) : 0;
      const ctDeductionAmt = 0;
      const otherDeductionAmt = settAmtInfo ? settAmtInfo.otherAmt : Math.max(0, rawInspDed - moistureDeductionAmt - gradeDownAmt - dustDeductionAmt - ncvDeductionAmt);
      const sumQualityDeds =
        moistureDeductionAmt +
        gradeDownAmt +
        dustDeductionAmt +
        ncvDeductionAmt +
        habijabiDeductionAmt +
        chattaDeductionAmt +
        ropeDeductionAmt +
        ctDeductionAmt +
        otherDeductionAmt;
      const totalDeductionAmt = Math.max(settAmtInfo?.totalAmt || 0, rawInspDed, sumQualityDeds);

      const hasSettlement = Boolean(
        (mk && settledMrKeySet.has(mk)) ||
        (mrNo && settledMrKeySet.has(normKey(mrNo))) ||
        (poKey && settledPoKeySet.has(poKey))
      );
      const hasMismatch = Boolean(
        (poKey && (mismatchByPo.get(poKey)?.length || 0) > 0)
      );

      // Compute Delivery Delay Days & Delivery Penalty Amount (matching MR Wise Delivery Claim logic)
      const arrivalIso =
        (insp.arrival_no ? tempArrivalDateByKey.get(normKey(insp.arrival_no)) : '') ||
        (mrNo ? tempArrivalDateByKey.get(normKey(mrNo)) : '') ||
        (mk ? tempArrivalDateByKey.get(mk) : '') ||
        normalizeToISODate(insp.arrival_date || insp.date || '');
      const dueIso = scpMeta?.deliveryTo || normalizeToISODate(insp.delivery_to || '');
      const penaltyRate = scpMeta?.deliveryPenaltyRate || 0;
      const settDelInfo = mk ? settDeliveryClaimByMr.get(mk) : undefined;
      let deliveryDelayDays = 0;
      if (dueIso && arrivalIso) {
        const dueMs = new Date(dueIso).getTime();
        const arrMs = new Date(arrivalIso).getTime();
        if (!Number.isNaN(dueMs) && !Number.isNaN(arrMs) && arrMs > dueMs) {
          deliveryDelayDays = Math.floor((arrMs - dueMs) / (1000 * 60 * 60 * 24));
        }
      } else if (settDelInfo?.detentionDays) {
        deliveryDelayDays = settDelInfo.detentionDays;
      } else if (Number(insp.detention_days || 0) > 0) {
        deliveryDelayDays = Number(insp.detention_days || 0);
      }
      const weightQtl = receivedMt * 10;
      const calcPenaltyAmt = (deliveryDelayDays > 0 && penaltyRate > 0 && weightQtl > 0)
        ? Math.round(weightQtl * penaltyRate * deliveryDelayDays)
        : 0;
      const deliveryPenaltyAmount = calcPenaltyAmt > 0
        ? calcPenaltyAmt
        : (deliveryDelayDays > 0 ? (settDelInfo?.savedClaim || 0) : 0);

      if (mrNo) {
        const meta = { broker, individualBroker, supplier, agency, area, grade, poNo: rawPo };
        mrQualityMetaMap.set(normKey(mrNo), meta);
        mrQualityMetaMap.set(mk, meta);
      }

      millInspectionRecords.push({
        id: String(insp.id || mk),
        mrNo: mrNo || mk,
        poNo: rawPo || '-',
        saudaNo: saudaNo || '-',
        date,
        month: getYearMonth(date),
        financialYear: getFinancialYear(date),
        broker,
        individualBroker,
        supplier,
        agency,
        area,
        grade,
        arrivalGrade,
        inspectionGrade,
        isDaisee,
        seasonLabel,
        receivedMt,
        grossMt,
        estimatedValue,
        actualMoisture,
        moistureLimit,
        excessMoisture,
        gradeDownPct,
        dustPct,
        ncvPct,
        habijabiKg,
        chottaKg,
        ropesKg,
        habijabiChattaRopeKg,
        ctPct,
        moistureDeductionAmt,
        gradeDownAmt,
        dustDeductionAmt,
        ncvDeductionAmt,
        habijabiDeductionAmt,
        chattaDeductionAmt,
        ropeDeductionAmt,
        ctDeductionAmt,
        otherDeductionAmt,
        totalDeductionAmt,
        hasSettlement,
        hasMismatch,
        deliveryDelayDays,
        deliveryPenaltyRate: penaltyRate,
        deliveryPenaltyAmount
      });
    });

    // =========================================================================
    // Build Authoritative Payment Operations Dataset (Reports 1 & 4)
    // =========================================================================
    const premByCleanMr = new Map<string, { premiumAmount: number; premiumRatePerQtl: number; qtyQtl: number; broker: string; supplier: string; poNo: string; mrNo: string; voucherNo: string; date: string }>();
    unifiedPremiums.mrsWithPremium.forEach(pm => {
      premByCleanMr.set(pm.cleanMr, {
        premiumAmount: pm.totalPremiumAmount,
        premiumRatePerQtl: pm.avgPremiumRatePerQtl,
        qtyQtl: pm.totalQuantityQtl,
        broker: pm.broker || '',
        supplier: pm.supplier || pm.partyName || '',
        poNo: pm.poNo || '',
        mrNo: pm.mrNo || '',
        voucherNo: pm.voucherNo || '',
        date: pm.paymentDate || ''
      });
    });

    const consumedPremCleanMrs = new Set<string>();
    const consumedGdVouchers = new Set<string>();
    const consumedGdPayIds = new Set<string>();
    const consumedGdMrs = new Set<string>();
    const paymentOperations: PaymentOperationsVoucher[] = [];

    (payments || []).forEach((p: any, idx: number) => {
      const st = String(p.status || p.payment_status || '').trim().toUpperCase();
      if (st === 'CANCELLED' || st === 'VOID' || st === 'REJECTED' || st === 'DELETED') return;

      const mrNo = extractRecordMrNo(p);
      const cleanMr = mrNo.replace(/[^A-Z0-9]/g, '');
      const mk = canonicalMrKey(mrNo);
      const poNo = String(p.po_no || p.contract_po_no || p.sauda_no || (mrNo ? mrToPoExactMap.get(normKey(mrNo)) : '') || (mk ? mrToPoExactMap.get(mk) : '') || '').trim();
      const poKey = normKey(poNo);

      const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
      const inspMeta = (mrNo ? mrQualityMetaMap.get(normKey(mrNo)) : undefined) || (mk ? mrQualityMetaMap.get(mk) : undefined);

      const rawSup = String(p.supplier || p.supplier_name || p.party_name || inspMeta?.supplier || scpMeta?.supplier || '').trim();
      const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';

      const rawBrkInd = String(p.broker || p.broker_name || inspMeta?.individualBroker || scpMeta?.individualBroker || (poKey ? poToIndBrokerMap.get(poKey) : '') || (mrNo ? mrToIndBrokerMap.get(normKey(mrNo)) : '') || '').trim();
      const rawBrk = String(p.broker || p.broker_name || inspMeta?.broker || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || (mrNo ? mrToBrokerMap.get(normKey(mrNo)) : '') || '').trim();
      const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
      const individualBroker = resolveIndividualBroker(rawBrkInd, 'Direct');

      const agency = inspMeta?.agency || scpMeta?.agency || 'Direct Purchase / Head Office';
      const area = inspMeta?.area || scpMeta?.area || 'Unassigned Area';
      const grade = inspMeta?.grade || scpMeta?.grade || '-';

      const date = normalizeToISODate(p.payment_date || p.payable_bill_date || p.sett_date || p.payment_settlementdate || p.date || p.created_at || '');
      const payableAmount = Number(p.payable_amt ?? p.total_amount ?? 0) || 0;
      const advancePaidAmt = Number(p.advance_amount ?? p.on_account_advance_amount ?? 0) || 0;
      const paidAmount = Number(p.paid_amount ?? 0) || 0;
      const deductionAmount = Number(p.deduction_amount ?? p.less_amount ?? p.total_deduction ?? 0) || 0;

      let premiumAmount = 0;
      let premiumRatePerQtl = 0;
      let quantityQtl = Number(p.quantity_qtl || p.qty_qtl || 0) || 0;

      if (cleanMr && premByCleanMr.has(cleanMr) && !consumedPremCleanMrs.has(cleanMr)) {
        consumedPremCleanMrs.add(cleanMr);
        const pm = premByCleanMr.get(cleanMr)!;
        premiumAmount = pm.premiumAmount;
        premiumRatePerQtl = pm.premiumRatePerQtl;
        if (pm.qtyQtl > 0) quantityQtl = pm.qtyQtl;
      }

      const voucherNoStr = String(p.voucher_no || p.payment_voucher_no || `VCH-${idx + 1}`).trim();
      const cleanVoucher = normalizePayEngineKey(voucherNoStr);
      const cleanPayId = normalizePayEngineKey(p.payment_id || p.id);

      let gradeDownDeductionAmt = 0;
      if (cleanVoucher && gdByVoucher.has(cleanVoucher) && !consumedGdVouchers.has(cleanVoucher)) {
        consumedGdVouchers.add(cleanVoucher);
        if (cleanPayId) consumedGdPayIds.add(cleanPayId);
        if (cleanMr) consumedGdMrs.add(cleanMr);
        gradeDownDeductionAmt = Number((gdByVoucher.get(cleanVoucher) || 0).toFixed(2));
      } else if (cleanPayId && gdByPaymentId.has(cleanPayId) && !consumedGdPayIds.has(cleanPayId)) {
        consumedGdPayIds.add(cleanPayId);
        if (cleanMr) consumedGdMrs.add(cleanMr);
        gradeDownDeductionAmt = Number((gdByPaymentId.get(cleanPayId) || 0).toFixed(2));
      } else if (cleanMr && gdByCleanMr.has(cleanMr) && !consumedGdMrs.has(cleanMr)) {
        consumedGdMrs.add(cleanMr);
        gradeDownDeductionAmt = Number((gdByCleanMr.get(cleanMr) || 0).toFixed(2));
      }

      paymentOperations.push({
        id: String(p.id || p.voucher_no || `PAY_${idx}`),
        voucherNo: voucherNoStr,
        mrNo: mrNo || '-',
        poNo: poNo || '-',
        date,
        month: getYearMonth(date),
        financialYear: getFinancialYear(date),
        broker,
        individualBroker,
        supplier,
        agency,
        area,
        grade,
        payableAmount,
        advancePaidAmt,
        paidAmount,
        deductionAmount,
        gradeDownDeductionAmt,
        premiumAmount,
        premiumRatePerQtl,
        quantityQtl,
        status: String(p.status || 'Active')
      });
    });

    // Include any premium MR from payment_details not matched on a payment_master row
    unifiedPremiums.mrsWithPremium.forEach((pm, idx) => {
      if (consumedPremCleanMrs.has(pm.cleanMr)) return;
      consumedPremCleanMrs.add(pm.cleanMr);
      const poKey = normKey(pm.poNo);
      const mk = canonicalMrKey(pm.mrNo);
      const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
      const inspMeta = (pm.mrNo ? mrQualityMetaMap.get(normKey(pm.mrNo)) : undefined) || (mk ? mrQualityMetaMap.get(mk) : undefined);

      const rawSup = String(pm.supplier || pm.partyName || inspMeta?.supplier || scpMeta?.supplier || '').trim();
      const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
      const rawBrkInd = String(pm.broker || inspMeta?.individualBroker || scpMeta?.individualBroker || (poKey ? poToIndBrokerMap.get(poKey) : '') || '').trim();
      const rawBrk = String(pm.broker || inspMeta?.broker || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || '').trim();
      const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
      const individualBroker = resolveIndividualBroker(rawBrkInd, 'Direct');
      const date = normalizeToISODate(pm.paymentDate || '');

      const cleanV = normalizePayEngineKey(pm.voucherNo);
      let gdAmtUnmatched = 0;
      if (cleanV && gdByVoucher.has(cleanV) && !consumedGdVouchers.has(cleanV)) {
        consumedGdVouchers.add(cleanV);
        if (pm.cleanMr) consumedGdMrs.add(pm.cleanMr);
        gdAmtUnmatched = Number((gdByVoucher.get(cleanV) || 0).toFixed(2));
      } else if (pm.cleanMr && !consumedGdMrs.has(pm.cleanMr) && gdByCleanMr.has(pm.cleanMr)) {
        consumedGdMrs.add(pm.cleanMr);
        gdAmtUnmatched = Number((gdByCleanMr.get(pm.cleanMr) || 0).toFixed(2));
      }

      paymentOperations.push({
        id: `PAY_PREM_${pm.cleanMr || idx}`,
        voucherNo: pm.voucherNo || '-',
        mrNo: pm.mrNo || '-',
        poNo: pm.poNo || '-',
        date,
        month: getYearMonth(date),
        financialYear: getFinancialYear(date),
        broker,
        individualBroker,
        supplier,
        agency: inspMeta?.agency || scpMeta?.agency || 'Direct Purchase / Head Office',
        area: inspMeta?.area || scpMeta?.area || 'Unassigned Area',
        grade: pm.grades?.map(g => g.grade).filter(Boolean).join(', ') || inspMeta?.grade || scpMeta?.grade || '-',
        payableAmount: 0,
        advancePaidAmt: 0,
        paidAmount: 0,
        deductionAmount: 0,
        gradeDownDeductionAmt: gdAmtUnmatched,
        premiumAmount: pm.totalPremiumAmount,
        premiumRatePerQtl: pm.avgPremiumRatePerQtl,
        quantityQtl: pm.totalQuantityQtl,
        status: 'Premium'
      });
    });

    // Include any Grade Down MR/voucher from payment_details not already represented in paymentOperations
    gdEvaluatedGroups.forEach((grp, idx) => {
      if (grp.gdAmt <= 0) return;
      if (grp.cleanVoucher && consumedGdVouchers.has(grp.cleanVoucher)) return;
      if (grp.cleanPayId && consumedGdPayIds.has(grp.cleanPayId)) return;
      if (grp.cleanMr && consumedGdMrs.has(grp.cleanMr)) return;

      if (grp.cleanVoucher) consumedGdVouchers.add(grp.cleanVoucher);
      if (grp.cleanPayId) consumedGdPayIds.add(grp.cleanPayId);
      if (grp.cleanMr) consumedGdMrs.add(grp.cleanMr);

      const poKey = normKey(grp.poNo);
      const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
      const inspMeta = (grp.mrNo ? mrQualityMetaMap.get(normKey(grp.mrNo)) : undefined) || (grp.canonMr ? mrQualityMetaMap.get(grp.canonMr) : undefined);

      const rawSup = String(grp.supplier || inspMeta?.supplier || scpMeta?.supplier || '').trim();
      const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
      const rawBrkInd = String(grp.broker || inspMeta?.individualBroker || scpMeta?.individualBroker || (poKey ? poToIndBrokerMap.get(poKey) : '') || '').trim();
      const rawBrk = String(grp.broker || inspMeta?.broker || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || '').trim();
      const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
      const individualBroker = resolveIndividualBroker(rawBrkInd, 'Direct');
      const date = grp.date || '';

      paymentOperations.push({
        id: `PAY_GD_${grp.groupKey}_${idx}`,
        voucherNo: grp.voucherNo || '-',
        mrNo: grp.mrNo || '-',
        poNo: grp.poNo || '-',
        date,
        month: getYearMonth(date),
        financialYear: getFinancialYear(date),
        broker,
        individualBroker,
        supplier,
        agency: inspMeta?.agency || scpMeta?.agency || 'Direct Purchase / Head Office',
        area: inspMeta?.area || scpMeta?.area || 'Unassigned Area',
        grade: grp.gradeSummary !== '-' ? grp.gradeSummary : (inspMeta?.grade || scpMeta?.grade || '-'),
        payableAmount: 0,
        advancePaidAmt: 0,
        paidAmount: 0,
        deductionAmount: 0,
        gradeDownDeductionAmt: grp.gdAmt,
        premiumAmount: 0,
        premiumRatePerQtl: 0,
        quantityQtl: grp.totalQtl,
        status: 'Active'
      });
    });

    // =========================================================================
    // Build Authoritative Final Arrival MR Reference List (Report 1: Inspection Pending)
    // Deduplicated by Final Arrival No (matching Main Dashboard Final Arrival count)
    // =========================================================================
    const finalArrivalMrMap = new Map<string, FinalArrivalMrRef>();
    const finalByTempNo = new Map<string, string>();
    const finalRawByMrKey = new Map<string, any>();

    (finals || []).forEach((f: any) => {
      if (!f || f.archived_at) return;
      const st = String(f?.status || '').trim().toUpperCase();
      if (st === 'CANCELLED' || st === 'VOID' || st === 'DELETED' || st === 'REJECTED') return;
      const rawFinalNo = extractFinalArrivalMrNo(f);
      if (!rawFinalNo) return;
      const dedupeKey = rawFinalNo.replace(/[\s\-_]/g, '');
      const tempNoRaw = String(f.temporary_arrival_no || '').trim().toUpperCase();
      if (tempNoRaw) finalByTempNo.set(normKey(tempNoRaw), rawFinalNo);
      const fMk = canonicalMrKey(rawFinalNo);
      if (fMk && !finalRawByMrKey.has(fMk)) finalRawByMrKey.set(fMk, f);
      if (!finalRawByMrKey.has(normKey(rawFinalNo))) finalRawByMrKey.set(normKey(rawFinalNo), f);

      if (finalArrivalMrMap.has(dedupeKey)) return;

      const poNo = String(f.po_no || f.contract_no || f.contract_po_no || f.sauda_no || '').trim();
      const poKey = normKey(poNo);
      const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
      const rawSup = String(f.supplier || f.supplier_name || f.challan_supplier || scpMeta?.supplier || '').trim();
      const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
      const rawBrkInd = String(f.broker || f.broker_name || scpMeta?.individualBroker || (poKey ? poToIndBrokerMap.get(poKey) : '') || '').trim();
      const rawBrk = String(f.broker || f.broker_name || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || '').trim();
      const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
      const individualBroker = resolveIndividualBroker(rawBrkInd, 'Direct');
      const date = normalizeToISODate(f.date || f.arrival_date || f.final_arrival_date || f.created_at || '');
      const receivedMt = getFinalArrivalWeightMt(f);
      const lorryNo = String(f.lorry_number || f.lorry_no || f.vehicle_no || '-').trim().toUpperCase();

      const candidateKeys = [
        f.final_arrival_no,
        f.mr_no,
        f.arrival_no,
        f.temporary_arrival_no
      ]
        .map(v => normKey(v))
        .filter(Boolean);

      const hasMillInspection = candidateKeys.some(k => {
        const ck = canonicalMrKey(k);
        return (
          millInspectedMrSet.has(k) ||
          millInspectedMrSet.has(k.replace(/[\s\-_]/g, '')) ||
          (ck ? millInspectedMrSet.has(ck) : false)
        );
      });

      finalArrivalMrMap.set(dedupeKey, {
        mrNo: rawFinalNo,
        tempArrivalNo: tempNoRaw || undefined,
        poNo: poNo || '-',
        date,
        month: getYearMonth(date),
        financialYear: getFinancialYear(date),
        broker,
        individualBroker,
        supplier,
        agency: scpMeta?.agency || 'Direct Purchase / Head Office',
        area: scpMeta?.area || (f.area ? (areaMap.get(String(f.area).trim().toUpperCase()) || String(f.area).trim()) : 'Unassigned Area'),
        grade: scpMeta?.grade || '-',
        receivedMt,
        lorryNo,
        hasMillInspection
      });
    });
    const finalArrivalMrs = Array.from(finalArrivalMrMap.values());

    // =========================================================================
    // Build 6 Enterprise Operational & Audit Datasets (All Master-Broker Grouped)
    // =========================================================================

    // 1. Temporary Arrivals (Gate / Amad)
    const temporaryArrivals: TemporaryArrivalRecord[] = [];
    (amad || []).forEach((a: any, idx: number) => {
      if (!a || a.archived_at) return;
      const st = String(a?.status || '').trim().toUpperCase();
      if (st === 'CANCELLED' || st === 'VOID' || st === 'DELETED' || st === 'REJECTED') return;
      const tempNo = String(a.temporary_arrival_no || a.amad_no || a.arrival_no || `TEMP-${a.id || idx + 1}`).trim().toUpperCase();
      const tempKey = normKey(tempNo);
      const poNo = String(a.po_no || a.contract_no || a.contract_po_no || a.sauda_no || '').trim();
      const poKey = normKey(poNo);
      const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
      const rawSup = String(a.supplier || a.supplier_name || a.challan_supplier || scpMeta?.supplier || '').trim();
      const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
      const rawBrkInd = String(a.broker || a.broker_name || scpMeta?.individualBroker || (poKey ? poToIndBrokerMap.get(poKey) : '') || '').trim();
      const rawBrk = String(a.broker || a.broker_name || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || '').trim();
      const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
      const individualBroker = resolveIndividualBroker(rawBrkInd, 'Direct');
      const date = normalizeToISODate(a.date || a.arrival_date || a.created_at || '');
      const linkedFinal = String(a.final_arrival_no || (tempKey ? finalByTempNo.get(tempKey) : '') || '').trim().toUpperCase();
      const isPromoted = Boolean(
        linkedFinal ||
        st === 'FINALIZED' ||
        st === 'PROMOTED' ||
        (tempKey && finalArrivalSet.has(tempKey))
      );

      temporaryArrivals.push({
        id: String(a.id || `TEMP_${idx}`),
        tempNo,
        finalArrivalNo: linkedFinal || undefined,
        poNo: poNo || '-',
        saudaNo: scpMeta?.saudaNo || String(a.sauda_no || poNo || '-').trim(),
        date,
        month: getYearMonth(date),
        financialYear: getFinancialYear(date),
        broker,
        individualBroker,
        supplier,
        agency: scpMeta?.agency || 'Direct Purchase / Head Office',
        area: scpMeta?.area || (a.area ? (areaMap.get(String(a.area).trim().toUpperCase()) || String(a.area).trim()) : 'Unassigned Area'),
        grade: scpMeta?.grade || '-',
        weightMt: getFinalArrivalWeightMt(a),
        lorryNo: String(a.lorry_number || a.lorry_no || a.vehicle_no || '-').trim().toUpperCase(),
        isPromoted,
        status: isPromoted ? 'PROMOTED' : (a.status || 'IN-TRANSIT / GATE')
      });
    });

    // 2. Advance Eligible MRs (Inspected MRs with valid PO, no unresolved mismatch, and no payment voucher yet)
    const paidMrKeySet = new Set<string>();
    (payments || []).forEach((p: any) => {
      const st = String(p.status || p.payment_status || '').trim().toUpperCase();
      if (st === 'CANCELLED' || st === 'VOID' || st === 'REJECTED' || st === 'DELETED') return;
      const mrK = normKey(p.mr_no || p.arrival_no);
      const mrCk = canonicalMrKey(p.mr_no || p.arrival_no);
      if (mrK) paidMrKeySet.add(mrK);
      if (mrCk) paidMrKeySet.add(mrCk);
    });

    const settAdvanceByMr = new Map<string, number>();
    [...(mrSettMaster || []), ...(mRSetts || []), ...(settlements || [])].forEach((s: any) => {
      const adv = Number(s.final_on_ac_adv || s.less_advance_amount || 0);
      if (adv <= 0) return;
      const mrK = normKey(s.mr_no || s.arrival_no);
      const mrCk = canonicalMrKey(s.mr_no || s.arrival_no);
      if (mrK) settAdvanceByMr.set(mrK, Math.max(settAdvanceByMr.get(mrK) || 0, adv));
      if (mrCk) settAdvanceByMr.set(mrCk, Math.max(settAdvanceByMr.get(mrCk) || 0, adv));
    });

    const isInvalidPoVal = (val?: string): boolean => {
      const s = String(val || '').trim().toUpperCase();
      return !s || s === '-' || s === '--' || s === 'N/A' || s === 'NA' || s === 'NONE' || s === 'WITHOUT PO' || s === 'PENDING' || s === 'PENDING P.O.';
    };

    const advanceEligibleMrs: AdvanceEligibleMrRecord[] = [];
    millInspectionRecords.forEach(m => {
      if (!m.mrNo || m.mrNo.toUpperCase().startsWith('AR')) return;
      if (isInvalidPoVal(m.poNo)) return;
      if (m.hasMismatch) return;
      const mk = canonicalMrKey(m.mrNo);
      const mrK = normKey(m.mrNo);
      if ((mk && paidMrKeySet.has(mk)) || (mrK && paidMrKeySet.has(mrK))) return;
      const paidAdv = Math.max(mk ? (settAdvanceByMr.get(mk) || 0) : 0, mrK ? (settAdvanceByMr.get(mrK) || 0) : 0);
      if (paidAdv > 0) return;

      const rawFa = (mk ? finalRawByMrKey.get(mk) : undefined) || (mrK ? finalRawByMrKey.get(mrK) : undefined);
      const rawInsp = dedupedInspMap.get(mk);
      const inspAdv = Number(rawInsp?.advance_amount || rawInsp?.on_account_advance_amount || 0);
      if (inspAdv > 0) return;

      const eligibleAdvancePct = 90;
      const eligibleAdvanceAmt = Math.round((m.estimatedValue * eligibleAdvancePct) / 100);
      const lorryNo = String(rawInsp?.lorry_number || rawInsp?.lorry_no || rawFa?.lorry_number || rawFa?.lorry_no || '-').trim().toUpperCase();

      advanceEligibleMrs.push({
        id: `ADV_${m.id}`,
        mrNo: m.mrNo,
        poNo: m.poNo,
        saudaNo: m.saudaNo,
        date: m.date,
        month: m.month,
        financialYear: m.financialYear,
        broker: m.broker,
        individualBroker: m.individualBroker,
        supplier: m.supplier,
        agency: m.agency,
        area: m.area,
        grade: m.grade,
        lorryNo,
        arrWtMt: m.receivedMt,
        materialValue: m.estimatedValue,
        eligibleAdvancePct,
        eligibleAdvanceAmt,
        paidAdvanceAmt: 0,
        pendingAdvanceAmt: eligibleAdvanceAmt,
        mismatchStatus: 'No Mismatch',
        advanceStatus: 'ELIGIBLE (ADVANCE UNPAID)'
      });
    });

    // 3. MR Wise APMC Details & 5. Settlement Register (Deduplicated across mr_settlement_master, m_r_settlement, settlement_master)
    const apmcDetails: ApmcDetailRecord[] = [];
    const settlementRegister: SettlementRegisterRecord[] = [];
    const seenSettRegMr = new Set<string>();

    [...(mrSettMaster || []), ...(mRSetts || []), ...(settlements || [])].forEach((s: any, idx: number) => {
      if (!s) return;
      const st = String(s.status || '').trim().toUpperCase();
      if (st === 'CANCELLED' || st === 'VOID' || st === 'DELETED' || st === 'REJECTED') return;
      const rawMr = extractRecordMrNo(s) || String(s.mr_no || '').trim().toUpperCase();
      if (!rawMr || rawMr === '-' || rawMr === 'N/A') return;
      const mk = canonicalMrKey(rawMr) || rawMr;
      if (seenSettRegMr.has(mk)) return;
      seenSettRegMr.add(mk);

      const mrK = normKey(rawMr);
      const fa = (mk ? finalRawByMrKey.get(mk) : undefined) || (mrK ? finalRawByMrKey.get(mrK) : undefined);
      const inspMeta = (mrK ? mrQualityMetaMap.get(mrK) : undefined) || (mk ? mrQualityMetaMap.get(mk) : undefined);
      const poNo = String(s.po_no || s.contract_po_no || fa?.po_no || inspMeta?.poNo || mrToPoExactMap.get(mk) || '-').trim();
      const poKey = normKey(poNo);
      const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;

      const rawSup = String(s.supplier || s.supplier_name || fa?.supplier || inspMeta?.supplier || scpMeta?.supplier || '').trim();
      const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
      const rawBrkInd = String(s.broker || s.broker_name || fa?.broker || inspMeta?.individualBroker || scpMeta?.individualBroker || (poKey ? poToIndBrokerMap.get(poKey) : '') || '').trim();
      const rawBrk = String(s.broker || s.broker_name || fa?.broker || inspMeta?.broker || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || '').trim();
      const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
      const individualBroker = resolveIndividualBroker(rawBrkInd, 'Direct');

      const agency = inspMeta?.agency || scpMeta?.agency || 'Direct Purchase / Head Office';
      const area = inspMeta?.area || scpMeta?.area || 'Unassigned Area';
      const grade = inspMeta?.grade || scpMeta?.grade || '-';
      const date = normalizeToISODate(s.sett_date || s.mr_date || s.date || s.created_at || '');
      const weightMt =
        toMtSafe(s.final_weight || s.final_weight_mt || s.settled_weight || s.net_weight || s.weight_mt || (Number(s.total_weight_qtl) > 0 ? Number(s.total_weight_qtl) / 10 : 0)) ||
        getFinalArrivalWeightMt(fa);
      const materialValue = Number(s.value_amt || s.val_material_value || s.summary_material_value || s.net_payable || 0);

      // APMC entry (MR series)
      if (rawMr.startsWith('MR')) {
        const challanApmc = Number(s.arival_apmc_fees) || Number(fa?.arival_apmc_fees) || Number(fa?.apmc_fees) || 0;
        const actualApmc = Number(s.actual_apmc_fees) > 0 ? Number(s.actual_apmc_fees) : Math.round(materialValue * 0.01);
        const apmcDiff = Number(s.final_apmc_fees) > 0 ? Number(s.final_apmc_fees) : Math.max(0, actualApmc - challanApmc);
        apmcDetails.push({
          id: `APMC_${s.id || mk}`,
          mrNo: rawMr,
          poNo,
          saudaNo: scpMeta?.saudaNo || String(s.sauda_no || poNo).trim(),
          date,
          month: getYearMonth(date),
          financialYear: getFinancialYear(date),
          broker,
          individualBroker,
          supplier,
          agency,
          area,
          grade,
          weightMt,
          materialValue,
          challanApmc,
          actualApmc,
          apmcDiff,
          status: Math.abs(apmcDiff) > 0.5 ? 'PENDING VARIANCE' : 'MATCHED'
        });
      }

      // Settlement Register entry
      const mrDetList = detailsByMr.get(rawMr) || [];
      const moistureSett = mrDetList.length > 0
        ? mrDetList.reduce((acc, d) => acc + Number(d.moist_sett || d.moist_claim || 0), 0)
        : Number(s.moist_sett || s.moist_claim || 0);
      const gdSett = mrDetList.length > 0
        ? mrDetList.reduce((acc, d) => acc + Number(d.gd_sett || d.gd_claim || 0), 0)
        : Number(s.gd_sett || s.gd_claim || 0);
      const dustSett = mrDetList.length > 0
        ? mrDetList.reduce((acc, d) => acc + Number(d.dust_sett || d.dust_claim || 0), 0)
        : Number(s.dust_sett || s.dust_claim || 0);
      const rawDelClaim = Number(s.summary_delivery_claim ?? s.delivery_claim ?? 0);
      const deliveryClaimAmt =
        Number.isFinite(rawDelClaim) && rawDelClaim > 0 && rawDelClaim !== 5550 ? rawDelClaim : 0;
      const shortExcessAmt = Number(s.val_ex_short || s.short_excess || 0);
      const totalDeductionAmt =
        Number(s.val_less_amt || s.val_less_amount || s.summary_deduction_amount || s.summary_less_amount || s.claim_settlement || s.deductions || 0) +
        Math.abs(shortExcessAmt);
      const netPayableAmt =
        Number(s.net_payable || s.payable_amt || s.final_payable_amt || 0) ||
        Math.max(0, materialValue - totalDeductionAmt);
      const deductionType = String(s.summary_deduction_type || s.deduction_type || s.adjust_type || '').trim();

      settlementRegister.push({
        id: `SETT_${s.id || idx}_${mk}`,
        mrNo: rawMr,
        poNo,
        saudaNo: scpMeta?.saudaNo || String(s.sauda_no || poNo).trim(),
        date,
        month: getYearMonth(date),
        financialYear: getFinancialYear(date),
        broker,
        individualBroker,
        supplier,
        agency,
        area,
        grade,
        weightMt,
        materialValue,
        moistureSett,
        gdSett,
        dustSett,
        deliveryClaimAmt,
        shortExcessAmt,
        totalDeductionAmt,
        netPayableAmt,
        deductionType: deductionType || undefined,
        status: String(s.status || 'SETTLED')
      });
    });

    // 4. MR Wise Delivery Claims (All evaluated deliveries with on-time vs delayed classification)
    const deliveryClaims: DeliveryClaimRecord[] = [];
    const seenDelClaimMr = new Set<string>();
    millInspectionRecords.forEach(m => {
      const mk = canonicalMrKey(m.mrNo) || normKey(m.mrNo);
      if (!mk || seenDelClaimMr.has(mk)) return;
      seenDelClaimMr.add(mk);
      const poKey = normKey(m.poNo);
      const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
      const rawFa = finalRawByMrKey.get(mk) || finalRawByMrKey.get(normKey(m.mrNo));
      const dueIso = scpMeta?.deliveryTo || '';
      const arrivalIso =
        tempArrivalDateByKey.get(normKey(m.mrNo)) ||
        tempArrivalDateByKey.get(mk) ||
        m.date;
      const graceDays = scpMeta?.graceDays || 0;
      const rawDelay = Number(m.deliveryDelayDays || 0);
      const effectiveDelay = Math.max(0, rawDelay - graceDays);
      const penaltyRate = Number(m.deliveryPenaltyRate || scpMeta?.deliveryPenaltyRate || 0);
      const claimAmt = effectiveDelay > 0 ? Number(m.deliveryPenaltyAmount || 0) : 0;
      const isDelayed = effectiveDelay > 0;
      const weightQtl = Number((m.receivedMt * 10).toFixed(2));
      const remarks = isDelayed
        ? `Due: ${dueIso || '-'} → Arr: ${arrivalIso || '-'} (${weightQtl} Qtl × ${effectiveDelay}d${penaltyRate > 0 ? ` × ₹${penaltyRate}` : ''})`
        : dueIso
          ? `On-Time (Due: ${dueIso}, Arr: ${arrivalIso || '-'})`
          : 'On-Time';

      deliveryClaims.push({
        id: `DEL_${m.id}`,
        mrNo: m.mrNo,
        tempArrivalNo: String(rawFa?.temporary_arrival_no || '').trim().toUpperCase() || undefined,
        poNo: m.poNo,
        saudaNo: m.saudaNo,
        date: arrivalIso || m.date,
        month: getYearMonth(arrivalIso || m.date),
        financialYear: getFinancialYear(arrivalIso || m.date),
        broker: m.broker,
        individualBroker: m.individualBroker,
        supplier: m.supplier,
        agency: m.agency,
        area: m.area,
        grade: m.grade,
        deliveryDueDate: dueIso || '-',
        arrivalDate: arrivalIso || '-',
        graceDays,
        detentionDays: effectiveDelay,
        weightMt: m.receivedMt,
        penaltyRate,
        claimAmt,
        isDelayed,
        remarks
      });
    });

    // 6. Audit Exceptions & Anomalies (Categorized across all 8 AuditExceptionCategory values)
    const auditExceptions: AuditExceptionItem[] = [];
    let excCounter = 1;

    // 6a. Rate Mismatches (unresolved satta_mismatch)
    (sattaMismatches || []).forEach((sm: any) => {
      if (isResolvedStatus(sm.status || sm.resolution_status || sm.approval_status)) return;
      const poNo = String(sm.po_no || sm.sauda_no || '-').trim();
      const poKey = normKey(poNo);
      const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
      const date = normalizeToISODate(sm.date || sm.created_at || '');
      const supplier = scpMeta?.supplier || String(sm.supplier || 'Direct Supplier').trim();
      const broker = resolveGroupedBroker(sm.broker || scpMeta?.broker, supplier, 'Direct');
      const individualBroker = resolveIndividualBroker(sm.broker || scpMeta?.individualBroker, 'Direct');
      auditExceptions.push({
        id: `EXC-${excCounter++}`,
        category: 'rate_mismatch',
        recordRef: poNo,
        poNo,
        mrNo: '-',
        date,
        month: getYearMonth(date),
        financialYear: getFinancialYear(date),
        broker,
        individualBroker,
        supplier,
        agency: scpMeta?.agency,
        area: scpMeta?.area,
        grade: scpMeta?.grade,
        amount: Math.abs(Number(sm.rate_diff || sm.variance_amt || 0)),
        description: String(sm.remarks || sm.reason || 'Satta base rate mismatch awaiting approval'),
        status: String(sm.status || 'OPEN')
      });
    });

    // 6b. Quantity / Material Mismatches (unresolved material_mismatch + heavy short/excess)
    (materialMismatches || []).forEach((mm: any) => {
      if (isResolvedStatus(mm.status || mm.resolution_status || mm.approval_status)) return;
      const poNo = String(mm.po_no || mm.contract_po_no || mm.sauda_no || '-').trim();
      const mrNo = extractRecordMrNo(mm) || '-';
      const poKey = normKey(poNo);
      const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
      const date = normalizeToISODate(mm.date || mm.created_at || '');
      const supplier = scpMeta?.supplier || String(mm.supplier || 'Direct Supplier').trim();
      const broker = resolveGroupedBroker(mm.broker || scpMeta?.broker, supplier, 'Direct');
      const individualBroker = resolveIndividualBroker(mm.broker || scpMeta?.individualBroker, 'Direct');
      auditExceptions.push({
        id: `EXC-${excCounter++}`,
        category: 'qty_mismatch',
        recordRef: mrNo !== '-' ? mrNo : poNo,
        poNo,
        mrNo,
        date,
        month: getYearMonth(date),
        financialYear: getFinancialYear(date),
        broker,
        individualBroker,
        supplier,
        agency: scpMeta?.agency,
        area: scpMeta?.area,
        grade: scpMeta?.grade,
        amount: Math.abs(Number(mm.variance_amt || mm.deduction_amount || 0)),
        description: `Material mismatch (${mm.mismatch_type || mm.field_name || 'Inspection variance'})`,
        status: String(mm.status || 'OPEN')
      });
    });

    // 6c. Payment Mismatches (Paid exceeds Payable by > ₹100 or negative payable)
    paymentOperations.forEach(p => {
      const overpaid = p.paidAmount - p.payableAmount;
      if (p.payableAmount > 0 && overpaid > 100) {
        auditExceptions.push({
          id: `EXC-${excCounter++}`,
          category: 'payment_mismatch',
          recordRef: p.voucherNo,
          poNo: p.poNo,
          mrNo: p.mrNo,
          date: p.date,
          month: p.month,
          financialYear: p.financialYear,
          broker: p.broker,
          individualBroker: p.individualBroker,
          supplier: p.supplier,
          agency: p.agency,
          area: p.area,
          grade: p.grade,
          amount: overpaid,
          description: `Paid amount exceeds payable by ₹${Math.round(overpaid).toLocaleString('en-IN')}`,
          status: 'OVERPAID'
        });
      }
    });

    // 6d. Settlement Mismatches (Inspected MRs pending settlement)
    millInspectionRecords.forEach(m => {
      if (!m.hasSettlement && m.receivedMt > 0) {
        auditExceptions.push({
          id: `EXC-${excCounter++}`,
          category: 'settlement_mismatch',
          recordRef: m.mrNo,
          poNo: m.poNo,
          mrNo: m.mrNo,
          date: m.date,
          month: m.month,
          financialYear: m.financialYear,
          broker: m.broker,
          individualBroker: m.individualBroker,
          supplier: m.supplier,
          agency: m.agency,
          area: m.area,
          grade: m.grade,
          amount: m.estimatedValue,
          description: 'Mill Inspection completed without Settlement entry',
          status: 'UNSETTLED'
        });
      }
    });

    // 6e. Duplicate Transactions (Duplicate MR numbers in raw inspections)
    const mrOccCount = new Map<string, number>();
    (inspections || []).forEach((insp: any) => {
      const mk = canonicalMrKey(insp.mr_no || insp.arrival_no);
      if (mk) mrOccCount.set(mk, (mrOccCount.get(mk) || 0) + 1);
    });
    mrOccCount.forEach((cnt, mk) => {
      if (cnt > 1) {
        const rec = millInspectionRecords.find(r => canonicalMrKey(r.mrNo) === mk);
        if (rec) {
          auditExceptions.push({
            id: `EXC-${excCounter++}`,
            category: 'duplicate_txn',
            recordRef: rec.mrNo,
            poNo: rec.poNo,
            mrNo: rec.mrNo,
            date: rec.date,
            month: rec.month,
            financialYear: rec.financialYear,
            broker: rec.broker,
            individualBroker: rec.individualBroker,
            supplier: rec.supplier,
            agency: rec.agency,
            area: rec.area,
            grade: rec.grade,
            amount: rec.estimatedValue,
            description: `MR appears ${cnt} times across inspection records`,
            status: 'DUPLICATE'
          });
        }
      }
    });

    // 6f. Missing Transactions (Final Arrivals missing Mill Inspection)
    finalArrivalMrs.forEach(f => {
      if (!f.hasMillInspection) {
        auditExceptions.push({
          id: `EXC-${excCounter++}`,
          category: 'missing_txn',
          recordRef: f.mrNo,
          poNo: f.poNo,
          mrNo: f.mrNo,
          date: f.date,
          month: f.month,
          financialYear: f.financialYear,
          broker: f.broker,
          individualBroker: f.individualBroker,
          supplier: f.supplier,
          agency: f.agency,
          area: f.area,
          grade: f.grade,
          amount: 0,
          description: 'Final Arrival recorded without Mill Inspection',
          status: 'PENDING INSPECTION'
        });
      }
    });

    // 6g. Unlinked POs (Overdue POs with zero arrival) & 6h. Unlinked MRs (Inspected MRs without valid PO)
    transactionLines.forEach(t => {
      if (t.isDelayed && t.arrivedWeightMT <= 0.01) {
        auditExceptions.push({
          id: `EXC-${excCounter++}`,
          category: 'unlinked_po',
          recordRef: t.poNo,
          poNo: t.poNo,
          mrNo: '-',
          date: t.date,
          month: t.month,
          financialYear: t.financialYear,
          broker: t.broker,
          individualBroker: t.individualBroker,
          supplier: t.supplier,
          agency: t.agency,
          area: t.area,
          grade: t.grade,
          amount: t.grossPurchaseValue,
          description: `Overdue PO (${t.deliveryDelayDays || 0}d) with no linked arrival MR`,
          status: 'NO ARRIVAL'
        });
      }
    });

    millInspectionRecords.forEach(m => {
      if (isInvalidPoVal(m.poNo)) {
        auditExceptions.push({
          id: `EXC-${excCounter++}`,
          category: 'unlinked_mr',
          recordRef: m.mrNo,
          poNo: '-',
          mrNo: m.mrNo,
          date: m.date,
          month: m.month,
          financialYear: m.financialYear,
          broker: m.broker,
          individualBroker: m.individualBroker,
          supplier: m.supplier,
          agency: m.agency,
          area: m.area,
          grade: m.grade,
          amount: m.estimatedValue,
          description: 'Mill Inspection MR is not linked to a Purchase Order',
          status: 'UNLINKED MR'
        });
      }
    });

    // =========================================================================
    // Build Exact Main Dashboard Pipeline Summary (Report 5: PO Lifecycle Conversion Funnel)
    // Uses the exact computeDashboardMetrics + computeInspectionMetrics engine from Main Dashboard
    // =========================================================================
    const mainDbMetrics = computeDashboardMetrics({
      saudaCheckPoints: scps || [],
      saudaCheckPointDetails: scpDetails || [],
      purchaseOrders: pos || [],
      temporaryArrivals: amad || [],
      finalArrivals: finals || [],
      paymentRecords: payments || [],
      openingStocks: [],
      millIssueMasters: [],
      millIssueDetails: []
    });

    const firstInspPass = computeInspectionMetrics({
      inspections: [],
      inspectionDetails: inspectionDetails || [],
      materialInspections: rawMatInspections || [],
      millInspections: rawMillInspMasters || [],
      arrivals: amad || [],
      finalArrivals: finals || [],
      saudaCheckPoints: scps || [],
      saudaCheckPointDetails: scpDetails || [],
      paymentRecords: payments || [],
      paymentDetails: paymentDetails || [],
      pos: pos || [],
      settlements: [...(mrSettMaster || []), ...(mRSetts || []), ...(settlements || [])]
    });

    let totalTempArrDash = 0;
    let totalFinalArrDash = 0;
    let totalMillInspDash = 0;
    let totalPayDash = 0;
    let totalSettDash = 0;
    let totalPendFmrDash = 0;
    let totalPendInspDash = 0;
    let totalPendPayDash = 0;
    let totalPendSettDash = 0;

    const availYears = firstInspPass.availableYears.length > 0 ? firstInspPass.availableYears : [firstInspPass.selectedYear];
    availYears.forEach(yr => {
      const yrRes = yr === firstInspPass.selectedYear
        ? firstInspPass
        : computeInspectionMetrics({
            inspections: [],
            inspectionDetails: inspectionDetails || [],
            materialInspections: rawMatInspections || [],
            millInspections: rawMillInspMasters || [],
            arrivals: amad || [],
            finalArrivals: finals || [],
            saudaCheckPoints: scps || [],
            saudaCheckPointDetails: scpDetails || [],
            paymentRecords: payments || [],
            paymentDetails: paymentDetails || [],
            pos: pos || [],
            settlements: [...(mrSettMaster || []), ...(mRSetts || []), ...(settlements || [])],
            selectedYear: yr
          });
      totalTempArrDash += yrRes.totalYearTemporaryArrivalsCount;
      totalFinalArrDash += yrRes.totalYearFinalArrivalsCount;
      totalMillInspDash += yrRes.totalYearInspectionsCount;
      totalPayDash += yrRes.totalYearPaymentsCount;
      totalSettDash += yrRes.totalYearSettlementsCount;
      totalPendFmrDash += yrRes.totalYearPendingFmrCount;
      totalPendInspDash += yrRes.allYearPendingInspectionList.length;
      totalPendPayDash += yrRes.allYearPendingPaymentList.length;
      totalPendSettDash += yrRes.allYearPendingSettlementList.length;
    });

    const dashboardPipeline: DashboardPipelineSummary = {
      saudaCheckPointContracts: mainDbMetrics.totalContractsCount,
      temporaryArrivalsCount: totalTempArrDash,
      finalArrivalsCount: totalFinalArrDash,
      millInspectionCount: totalMillInspDash,
      paymentVouchersCount: totalPayDash,
      settlementCount: totalSettDash,
      pendingFmrCount: totalPendFmrDash,
      pendingInspectionCount: totalPendInspDash,
      pendingPaymentCount: totalPendPayDash,
      pendingSettlementCount: totalPendSettDash
    };

    // Populate master lists for dropdowns and totals
    const brokerSetMap = new Map<string, string>();
    const addMasterBroker = (name?: string) => {
      const clean = String(name || '').trim();
      if (!clean || clean === '-' || clean.toUpperCase() === 'DIRECT') return;
      const upper = clean.toUpperCase();
      if (!brokerSetMap.has(upper)) brokerSetMap.set(upper, clean);
    };
    const indBrokerSetMap = new Map<string, string>();
    const addIndividualBroker = (name?: string) => {
      const clean = String(name || '').trim();
      if (!clean || clean === '-' || clean.toUpperCase() === 'DIRECT') return;
      const upper = clean.toUpperCase();
      if (!indBrokerSetMap.has(upper)) indBrokerSetMap.set(upper, clean);
    };
    const supplierSet = new Set<string>();
    const agencySet = new Set<string>();
    const areaSet = new Set<string>();
    const gradeSet = new Set<string>();
    const monthSet = new Set<string>();
    const fySet = new Set<string>();
    const saudaSet = new Set<string>();
    const poSet = new Set<string>();

    const brokerGroupMap = brokerGroupResolver.getGroupAssociations();
    brokerGroupResolver.mainBrokers.forEach(mb => addMasterBroker(mb));
    Object.values(brokerGroupMap).forEach(assoc => {
      assoc.subBrokers.forEach(sb => addIndividualBroker(sb));
    });
    (brokers || []).forEach((b: any) => {
      const name = String(b.brok_name || b.broker_name || b.name || '').trim();
      if (name && name.toUpperCase() !== 'DIRECT' && name !== '-') {
        if (!brokerGroupResolver.hasGroups) {
          addMasterBroker(resolveGroupedBroker(name, '', ''));
        }
        addIndividualBroker(name);
      }
    });
    (suppliers || []).forEach((s: any) => {
      const name = String(s.supp_name || s.supply_name || s.supplier_name || s.name || '').trim();
      if (name && name !== '-') supplierSet.add(name);
    });
    (agencies || []).forEach((a: any) => {
      const name = String(a.agency_name || a.name || '').trim();
      if (name && !isInvalidAgency(name)) agencySet.add(name);
    });
    (areas || []).forEach((ar: any) => {
      const name = String(ar.area_name || ar.name || '').trim();
      if (name && name !== '-') areaSet.add(name);
    });
    (grades || []).forEach((g: any) => {
      const name = String(g.grade_name || g.name || '').trim();
      if (name && name !== '-') gradeSet.add(name);
    });

    transactionLines.forEach(t => {
      if (!brokerGroupResolver.hasGroups && t.broker && t.broker !== 'Direct') addMasterBroker(t.broker);
      if (t.individualBroker && t.individualBroker !== 'Direct') addIndividualBroker(t.individualBroker);
      if (t.supplier && t.supplier !== 'Unassigned Supplier' && t.supplier !== 'Direct Supplier') supplierSet.add(t.supplier);
      if (Array.isArray(t.detailAgencies) && t.detailAgencies.length > 0) {
        t.detailAgencies.forEach(ag => {
          if (ag && !isInvalidAgency(ag)) agencySet.add(ag);
        });
      } else if (t.agency && !isInvalidAgency(t.agency)) {
        t.agency.split(',').forEach(part => {
          const clean = part.trim();
          if (clean && !isInvalidAgency(clean)) agencySet.add(clean);
        });
      }
      if (t.area && t.area !== '-') areaSet.add(t.area);
      if (t.grade && t.grade !== '-') gradeSet.add(t.grade);
      if (t.month) monthSet.add(t.month);
      if (t.financialYear) fySet.add(t.financialYear);
      if (t.saudaNo) saudaSet.add(t.saudaNo);
      if (t.poNo && t.poNo !== 'Pending P.O.') poSet.add(t.poNo);
    });
    millInspectionRecords.forEach(m => {
      if (!brokerGroupResolver.hasGroups && m.broker && m.broker !== 'Direct') addMasterBroker(m.broker);
      if (m.individualBroker && m.individualBroker !== 'Direct') addIndividualBroker(m.individualBroker);
    });
    paymentOperations.forEach(p => {
      if (!brokerGroupResolver.hasGroups && p.broker && p.broker !== 'Direct') addMasterBroker(p.broker);
      if (p.individualBroker && p.individualBroker !== 'Direct') addIndividualBroker(p.individualBroker);
    });
    const brokerSet = new Set<string>(brokerSetMap.values());
    const individualBrokerSet = new Set<string>(indBrokerSetMap.values());

    // Build Consolidated ALL PO Summary across Sauda Desk, Sauda Check Point, and Final PO
    const resolveSupplierName = (raw?: string) => {
      const c = String(raw || '').trim();
      if (!c) return 'Unassigned Supplier';
      return supplyMap.get(c.toUpperCase()) || c;
    };
    const resolveBrokerName = (raw?: string, supplier?: string) => {
      return resolveGroupedBroker(raw, supplier, 'Direct');
    };
    const resolveAgencyName = (raw?: string) => {
      const c = String(raw || '').trim();
      if (!c) return '-';
      return agencyMap.get(c.toUpperCase()) || c;
    };
    const resolveAreaName = (raw?: string) => {
      const c = String(raw || '').trim();
      if (!c || isInvalidArea(c)) return '';
      return areaMap.get(c.toUpperCase()) || c;
    };

    const allPoRecords: AllPoRecord[] = [];
    const seenAllPoKeys = new Set<string>();

    let saudaDeskCount = 0;
    let saudaDeskMT = 0;
    let checkPointCount = 0;
    let checkPointMT = 0;

    // 1. Sauda Desk (saudas)
    (saudas || []).forEach((s: any) => {
      const sNo = String(s.sauda_no || '').trim();
      const idKey = `SAUDA_DESK_${s.sauda_id || s.id || sNo}`;
      const dedupeKey = sNo ? `SAUDA_${sNo.toUpperCase()}` : idKey;
      const mt = Number(s.total_wt_in_ton) || 0;
      const rate = Number(s.b_rate) || 0;

      saudaDeskCount++;
      saudaDeskMT += mt;

      if (!seenAllPoKeys.has(dedupeKey)) {
        seenAllPoKeys.add(dedupeKey);
        const supName = resolveSupplierName(s.supplier || s.challan_supplier);
        allPoRecords.push({
          id: idKey,
          sourceSection: 'Sauda Desk',
          poNo: s.po_no || sNo || 'DESK',
          saudaNo: sNo || 'DESK',
          date: normalizeToISODate(s.date || s.b_date || s.created_at),
          month: getYearMonth(s.date || s.b_date || s.created_at),
          financialYear: getFinancialYear(s.date || s.b_date || s.created_at),
          supplier: supName,
          broker: resolveBrokerName(s.broker, supName),
          individualBroker: resolveIndividualBroker(s.broker, 'Direct'),
          agency: resolveAgencyName(s.agency),
          area: resolveAreaName(s.area),
          grade: resolveGradeName(s.quality || s.grade, '', sNo, s.po_no),
          quantityMT: mt,
          rate: rate,
          grossValue: (mt * 10) * rate,
          status: s.approval_status || s.status || 'Active',
          raw: s
        });
      }
    });

    // 2. Sauda Check Point (scps)
    (scps || []).forEach((scp: any) => {
      const pNo = String(scp.po_no || scp.contract_po_no || '').trim();
      const sNo = String(scp.sauda_no || '').trim();
      const idKey = `CHECKPOINT_${scp.po_id || scp.id || pNo || sNo}`;
      const dedupeKey = pNo ? `PO_${pNo.toUpperCase()}` : (sNo ? `SAUDA_${sNo.toUpperCase()}` : idKey);
      const mt = Number(scp.total_contract_mt) || 0;
      const rate = Number(scp.b_rate) || 0;

      checkPointCount++;
      checkPointMT += mt;

      if (!seenAllPoKeys.has(dedupeKey)) {
        seenAllPoKeys.add(dedupeKey);
        const supName = resolveSupplierName(scp.supplier || scp.challan_supplier);
        allPoRecords.push({
          id: idKey,
          sourceSection: 'Sauda Check Point',
          poNo: pNo || sNo || 'CHECKPOINT',
          saudaNo: sNo || pNo || 'CHECKPOINT',
          date: normalizeToISODate(scp.po_date || scp.contract_date || scp.created_at),
          month: getYearMonth(scp.po_date || scp.contract_date || scp.created_at),
          financialYear: getFinancialYear(scp.po_date || scp.contract_date || scp.created_at),
          supplier: supName,
          broker: resolveBrokerName(scp.broker, supName),
          individualBroker: resolveIndividualBroker(scp.broker, 'Direct'),
          agency: resolveAgencyName(scp.agency),
          area: resolveAreaName(scp.area),
          grade: resolveGradeName(scp.grade, '', sNo, pNo),
          quantityMT: mt,
          rate: rate,
          grossValue: (mt * 10) * rate,
          status: scp.status || 'Active',
          raw: scp
        });
      }
    });

    // 3. Final PO (purchase_master) is intentionally excluded per user specification.
    const uniqueAllPoRecords = Array.from(
      allPoRecords.reduce((map, record) => {
        const poNo = String(record.poNo || '').trim().toUpperCase();
        const saudaNo = String(record.saudaNo || '').trim().toUpperCase();

        const key = poNo && poNo !== 'DESK' &&
                    poNo !== 'CHECKPOINT' &&
                    poNo !== 'FINAL_PO'
          ? `PO_${poNo}`
          : saudaNo && !['DESK', 'CHECKPOINT', 'FINAL_PO'].includes(saudaNo)
            ? `SAUDA_${saudaNo}`
            : `ID_${String(record.id || '').trim().toUpperCase()}`;

        if (!map.has(key)) {
          map.set(key, record);
        }

        return map;
      }, new Map<string, (typeof allPoRecords)[number]>()).values()
    );

    const allPoSummary: AllPoSummary = {
      records: uniqueAllPoRecords,
      totalCount: uniqueAllPoRecords.length,
      totalQuantityMT: uniqueAllPoRecords.reduce(
        (sum, r) => sum + (Number(r.quantityMT) || 0), 0
      ),
      totalGrossValue: uniqueAllPoRecords.reduce(
        (sum, r) => sum + (Number(r.grossValue) || 0), 0
      ),
      saudaDeskCount,
      saudaDeskMT,
      checkPointCount,
      checkPointMT,
      finalPoCount: 0,
      finalPoMT: 0
    };

    // Deduplicate mirrored detail tables per canonical MR:
    // Mill Inspection writes identical lines to both material_inspection_details and mill_inspection_detail.
    // Prefer material_inspection_details per MR (preserving ALL genuine rows inside it) and fallback to mill_inspection_detail.
    const mergedInspDetailsForReports = (() => {
      const matByMr = new Map<string, any[]>();
      const matKeys = new Set<string>();
      const getMrDetailKey = (d: any) =>
        canonicalMrKey(d?.mr_no || d?.arrival_no) || normKey(d?.mr_no || d?.arrival_no);

      (rawMatInspectionDetails || []).forEach((d: any) => {
        const mk = getMrDetailKey(d);
        if (!mk) return;
        matKeys.add(mk);
        const list = matByMr.get(mk) || [];
        list.push(d);
        matByMr.set(mk, list);
      });

      const millByMr = new Map<string, any[]>();
      (rawMillInspDetails || []).forEach((d: any) => {
        const mk = getMrDetailKey(d);
        if (!mk || matKeys.has(mk)) return;
        const list = millByMr.get(mk) || [];
        list.push(d);
        millByMr.set(mk, list);
      });

      return [
        ...Array.from(matByMr.values()).flat(),
        ...Array.from(millByMr.values()).flat()
      ];
    })();

    const arrivalReportMrs = buildArrivalReportMrGroups({
      inspections: inspections || [],
      inspectionDetails: mergedInspDetailsForReports,
      amad: amad || [],
      finals: finals || [],
      scps: scps || [],
      pos: pos || [],
      brokerGroupRows: brokerGroupRows || [],
      brokers: brokers || [],
      suppliers: suppliers || [],
      agencies: agencies || [],
      grades: grades || [],
      markas: markas || []
    });

    const moistureReportMrs = buildMoistureReportMrGroups({
      inspections: inspections || [],
      inspectionDetails: mergedInspDetailsForReports,
      amad: amad || [],
      finals: finals || [],
      scps: scps || [],
      pos: pos || [],
      brokerGroupRows: brokerGroupRows || [],
      brokers: brokers || [],
      suppliers: suppliers || [],
      areas: areas || [],
      grades: grades || []
    });

    // Deduplicate mirrored deduction tables per canonical MR:
    // Mill Inspection writes identical deduction rows to both material_inspection_deductions and mill_inspection_deduction.
    const mergedInspDeductionsForReports = (() => {
      const matByMr = new Map<string, any[]>();
      const matKeys = new Set<string>();
      const getMrDedKey = (d: any) =>
        canonicalMrKey(d?.mr_no || d?.arrival_no) || normKey(d?.mr_no || d?.arrival_no);

      (rawMatInspectionDeductions || []).forEach((d: any) => {
        const mk = getMrDedKey(d);
        if (!mk) return;
        matKeys.add(mk);
        const list = matByMr.get(mk) || [];
        list.push(d);
        matByMr.set(mk, list);
      });

      const millByMr = new Map<string, any[]>();
      (rawMillInspDeductions || []).forEach((d: any) => {
        const mk = getMrDedKey(d);
        if (!mk || matKeys.has(mk)) return;
        const list = millByMr.get(mk) || [];
        list.push(d);
        millByMr.set(mk, list);
      });

      return [
        ...Array.from(matByMr.values()).flat(),
        ...Array.from(millByMr.values()).flat()
      ];
    })();

    const arrCumInspRows = buildArrCumInspReportRows({
      inspections: inspections || [],
      inspectionDetails: mergedInspDetailsForReports,
      inspectionDeductions: mergedInspDeductionsForReports,
      amad: amad || [],
      finals: finals || [],
      scps: scps || [],
      pos: pos || [],
      brokerGroupRows: brokerGroupRows || [],
      brokers: brokers || [],
      suppliers: suppliers || [],
      areas: areas || [],
      agencies: agencies || [],
      grades: grades || [],
      markas: markas || []
    });

    const result: LoadedSystemReportData = {
      allTransactions: transactionLines,
      allPoSummary,
      paymentOperations,
      millInspections: millInspectionRecords,
      finalArrivalMrs,
      temporaryArrivals,
      shortExcessItems,
      advanceEligibleMrs,
      apmcDetails,
      deliveryClaims,
      settlementRegister,
      auditExceptions,
      arrivalReportMrs,
      moistureReportMrs,
      arrCumInspRows,
      brokerGroupMap,
      dataStatus,
      dashboardPipeline,
      brokerSettlementMap,
      masterLists: {
        brokers: Array.from(brokerSet).sort(),
        individualBrokers: Array.from(individualBrokerSet).sort(),
        suppliers: Array.from(supplierSet).sort(),
        agencies: Array.from(agencySet).sort(),
        areas: Array.from(areaSet).sort(),
        grades: Array.from(gradeSet).sort(),
        months: Array.from(monthSet).sort().reverse(),
        financialYears: Array.from(fySet).sort().reverse(),
        saudas: Array.from(saudaSet).sort(),
        pos: Array.from(poSet).sort()
      }
    };
    cachedReportResult = { data: result, timestamp: Date.now() };
    return result;
  } catch (error) {
    console.error('Failed to load system report data:', error);
    return {
      allTransactions: [],
      allPoSummary: {
        records: [],
        totalCount: 0,
        totalQuantityMT: 0,
        totalGrossValue: 0,
        saudaDeskCount: 0,
        saudaDeskMT: 0,
        checkPointCount: 0,
        checkPointMT: 0,
        finalPoCount: 0,
        finalPoMT: 0
      },
      paymentOperations: [],
      millInspections: [],
      finalArrivalMrs: [],
      temporaryArrivals: [],
      shortExcessItems: [],
      advanceEligibleMrs: [],
      apmcDetails: [],
      deliveryClaims: [],
      settlementRegister: [],
      auditExceptions: [],
      arrivalReportMrs: [],
      moistureReportMrs: [],
      arrCumInspRows: [],
      brokerGroupMap: {},
      dataStatus: {
        status: 'unavailable',
        failedTables: ['system_report_loader'],
        loadedAt: new Date().toISOString()
      },
      dashboardPipeline: {
        saudaCheckPointContracts: 0,
        temporaryArrivalsCount: 0,
        finalArrivalsCount: 0,
        millInspectionCount: 0,
        paymentVouchersCount: 0,
        settlementCount: 0,
        pendingFmrCount: 0,
        pendingInspectionCount: 0,
        pendingPaymentCount: 0,
        pendingSettlementCount: 0
      },
      masterLists: {
        brokers: [],
        individualBrokers: [],
        suppliers: [],
        agencies: [],
        areas: [],
        grades: [],
        months: [],
        financialYears: [],
        saudas: [],
        pos: []
      },
      brokerSettlementMap: {}
    };
  } finally {
    inFlightReportPromise = null;
  }
  })();
  return inFlightReportPromise;
}
