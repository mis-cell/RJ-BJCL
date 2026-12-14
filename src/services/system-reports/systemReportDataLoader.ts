import { dbModule } from "../dbModule";
import { aggregatePremiumsFromTables } from "../paymentCalculationEngine";
import { computeDashboardMetrics, computeInspectionMetrics } from "../dashboardCalculationService";
import {
  ReportTransactionLine,
  PoItemLine,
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
  DataCompletenessStatus,
  DashboardPipelineSummary
} from "../../types/systemReport.types";
import {
  parseOptionalISODate,
  normalizeToISODate,
  getTodayISODate,
  parseJsonItems,
  getFinancialYear,
  getYearMonth,
  isInvalidAgency,
  isInvalidArea
} from "./systemReportSanitizers";
import {
  computeShortExcessFromTables,
  getSeasonalMoistureLimit,
  ActiveMoistureRule
} from "./shortExcessCalculator";
import { createBrokerGroupResolver } from "./brokerGroupResolver";
import { arePoNumbersExactMatch } from "../../lib/contractRelationshipEngine";
import { extractInspectionMrNo, extractFinalArrivalMrNo } from "../../lib/mrNumberUtils";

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
  brokerGroupMap?: SystemReportDataset['brokerGroupMap'];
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

function emptyDataset(failedTables: string[] = [], status: DataCompletenessStatus['status'] = 'unavailable'): LoadedSystemReportData {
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
    brokerGroupMap: {},
    dataStatus: {
      status,
      failedTables,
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
    const failedTables: string[] = [];

    const fetchTable = async (tableName: string, optional = false): Promise<any[]> => {
      try {
        const res = await dbModule.fetchAll(tableName);
        return Array.isArray(res) ? res : [];
      } catch (err) {
        if (!optional) {
          failedTables.push(tableName);
        }
        return [];
      }
    };

    try {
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
        payments,
        paymentDetails,
        sattaRates,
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
        brokerGroupRows
      ] = await Promise.all([
        fetchTable('purchase_master'),
        fetchTable('purchase_detail_master'),
        fetchTable('sauda_check_point'),
        fetchTable('sauda_check_point_details'),
        fetchTable('temporary_material_received'),
        fetchTable('final_arrival'),
        fetchTable('material_inspection'),
        fetchTable('material_inspection_details'),
        fetchTable('mill_inspection_master', true),
        fetchTable('mill_inspection_detail', true),
        fetchTable('payment_master'),
        fetchTable('payment_details'),
        fetchTable('satta_base_rates'),
        fetchTable('broker_master'),
        fetchTable('supply_master'),
        fetchTable('agency_master'),
        fetchTable('area_master'),
        fetchTable('grade_master'),
        fetchTable('marka_master'),
        fetchTable('sauda_master'),
        fetchTable('sauda_quality_details'),
        fetchTable('settlement_master', true),
        fetchTable('mr_settlement_master'),
        fetchTable('mr_settlement_detail', true),
        fetchTable('m_r_settlement', true),
        fetchTable('sauda_check_point_deductions'),
        fetchTable('material_mismatch'),
        fetchTable('satta_mismatch'),
        fetchTable('moisture_logic'),
        fetchTable('broker_gropu')
      ]);

      const inspections = [...(rawMatInspections || []), ...(rawMillInspMasters || [])].filter((r: any) => {
        const st = String(r?.status || '').trim().toUpperCase();
        return st !== 'CANCELLED' && st !== 'VOID' && st !== 'DELETED' && st !== 'REJECTED';
      });
      const inspectionDetails = [...(rawMatInspectionDetails || []), ...(rawMillInspDetails || [])];

      // Build early broker and entity lookups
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

      const resolveIndividualBroker = (rawBroker?: any, defaultValue: string = 'Direct'): string => {
        const cleanRaw = String(rawBroker || '').trim();
        if (!cleanRaw || cleanRaw === '-' || /^direct$/i.test(cleanRaw) || /^n\/?a$/i.test(cleanRaw)) {
          return defaultValue;
        }
        return brokerMap.get(cleanRaw.toUpperCase()) || cleanRaw;
      };

      const brokerGroupResolver = createBrokerGroupResolver(brokerGroupRows || []);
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

      (pos || []).forEach((p: any) => {
        const pNo = String(p.po_no || '').trim().toUpperCase();
        const brk = String(p.broker || '').trim();
        const supp = String(p.supplier || p.challan_supplier || p.party_name || '').trim();
        const sNo = String(p.sauda_no || '').trim();
        if (pNo) {
          if (brk) {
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
          if (brk) {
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
        if (sNo && brk) {
          saudaToBrokerMap.set(sNo, resolveGroupedBroker(brk, supp, 'Direct'));
        }
      });

      (mrSettMaster || []).forEach((m: any) => {
        const mrNo = String(m.mr_no || '').trim().toUpperCase();
        const supp = String(m.supplier || m.supplier_name || '').trim();
        if (mrNo) {
          mrToMasterMap.set(mrNo, m);
          const brk = String(m.broker || '').trim();
          if (brk) {
            mrToBrokerMap.set(mrNo, resolveGroupedBroker(brk, supp, 'Direct'));
            mrToIndBrokerMap.set(mrNo, resolveIndividualBroker(brk, 'Direct'));
          }
        }
        const pNo = String(m.po_no || '').trim().toUpperCase();
        const brk = String(m.broker || '').trim();
        if (pNo && brk) {
          poToBrokerMap.set(pNo, resolveGroupedBroker(brk, supp, 'Direct'));
          poToIndBrokerMap.set(pNo, resolveIndividualBroker(brk, 'Direct'));
        }
      });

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

      const processSettlementRow = (s: any) => {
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

      // 1. mr_settlement_master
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

      // 2. mr_settlement_detail with no master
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

      // 3. m_r_settlement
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
          const ded = Number(m.claim_settlement || m.deductions || short || 0);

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

      // 4. settlement_master
      (settlements || []).forEach(s => processSettlementRow(s));

      // 5. Broker Wise Deductions from material_inspection (SUM / COUNT(>0))
      (inspections || []).forEach((insp: any) => {
        let rawBrk = String(insp.broker_name || insp.broker || '').trim();
        const mrNo = String(insp.mr_no || insp.arrival_no || '').trim().toUpperCase();
        const poNo = String(insp.po_no || '').trim().toUpperCase();
        const saudaNo = String(insp.sauda_no || (poNo ? poToSaudaMap.get(poNo) : '') || '').trim().toUpperCase();

        if (!rawBrk && mrNo) rawBrk = mrToBrokerMap.get(mrNo) || '';
        if (!rawBrk && poNo) rawBrk = poToBrokerMap.get(poNo) || '';
        if (!rawBrk && saudaNo) rawBrk = saudaToBrokerMap.get(saudaNo) || '';

        const { entry, cleanName } = getBrokerEntry(rawBrk, String(insp.supplier_name || insp.supplier || insp.party_name || '').trim());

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
          } catch {
            // ignore
          }
        }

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

      Object.values(brokerSettlementMap).forEach(entry => {
        const moistCount = entry.inspMoistCount || 0;
        const moistSum = entry.inspMoistSum || 0;
        entry.moistureSettAvg = moistCount > 0 ? moistSum / moistCount : 0;
        entry.moistureClaim = moistSum;
        entry.moistCount = moistCount;

        const dustCount = entry.inspDustCount || 0;
        const dustSum = entry.inspDustSum || 0;
        entry.dustSettAvg = dustCount > 0 ? dustSum / dustCount : 0;
        entry.dustClaim = dustSum;
        entry.dustCount = dustCount;

        const gdCount = entry.inspGdCount || 0;
        const gdSum = entry.inspGdSum || 0;
        entry.gradedownSettAvg = gdCount > 0 ? gdSum / gdCount : 0;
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
      ['AJAY', 'BALAJI', 'TULSI/H', 'TULSI', 'AA', 'NO MARK', 'BTR', 'SUPERIOR', 'NORMAL'].forEach(m => markaSet.add(m));

      const INVALID_GRADE_SET = new Set([
        'NORMAL', 'NORMAL GRADE', 'STANDARD', 'STANDARD GRADE', 'PO_TYPE', 'UNASSIGNED', 'DIRECT', 'N/A', '-', '', 'BALES',
        ...Array.from(markaSet)
      ]);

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

        if (cleanName && gradeMap.has(cleanName.toUpperCase())) return gradeMap.get(cleanName.toUpperCase())!;
        if (cleanCode && gradeMap.has(cleanCode.toUpperCase())) return gradeMap.get(cleanCode.toUpperCase())!;
        if (cleanName && !INVALID_GRADE_SET.has(cleanName.toUpperCase()) && !markaSet.has(cleanName.toUpperCase())) return cleanName;
        if (cleanCode && !INVALID_GRADE_SET.has(cleanCode.toUpperCase()) && !markaSet.has(cleanCode.toUpperCase())) return cleanCode;

        const qList = (sNoClean ? saudaQualityMap.get(sNoClean) : undefined) || (pNoClean ? saudaQualityMap.get(pNoClean) : undefined);
        if (qList && qList.length > 0) {
          for (const q of qList) {
            const qVal = String(q.quality || q.grade_name || q.grade_code || q.grade || '').trim();
            if (qVal && gradeMap.has(qVal.toUpperCase())) return gradeMap.get(qVal.toUpperCase())!;
            if (qVal && !INVALID_GRADE_SET.has(qVal.toUpperCase()) && !markaSet.has(qVal.toUpperCase())) return qVal;
          }
        }

        const saudaRow = (sNoClean ? saudaMasterMap.get(sNoClean) : undefined) || (pNoClean ? saudaMasterMap.get(pNoClean) : undefined);
        if (saudaRow) {
          const sVal = String(saudaRow.quality || saudaRow.grade || '').trim();
          if (sVal && gradeMap.has(sVal.toUpperCase())) return gradeMap.get(sVal.toUpperCase())!;
          if (sVal && !INVALID_GRADE_SET.has(sVal.toUpperCase()) && !markaSet.has(sVal.toUpperCase())) return sVal;
          if (Array.isArray(saudaRow.quality_details)) {
            for (const q of saudaRow.quality_details) {
              const qVal = String(q.quality || q.grade || '').trim();
              if (qVal && gradeMap.has(qVal.toUpperCase())) return gradeMap.get(qVal.toUpperCase())!;
              if (qVal && !INVALID_GRADE_SET.has(qVal.toUpperCase()) && !markaSet.has(qVal.toUpperCase())) return qVal;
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

      // Satta Base Rates
      const sortedSattaRates = (sattaRates || [])
        .map((r: any) => ({
          date: parseOptionalISODate(r.start_date || r.date || r.effective_date || ''),
          rate: Number(r.base_rate || r.td5_rate || r.rate || 0)
        }))
        .filter(r => r.date && r.rate > 0)
        .sort((a, b) => b.date.localeCompare(a.date));

      const defaultLatestBaseRate = sortedSattaRates.length > 0 ? sortedSattaRates[0].rate : 0;

      const getEffectiveBaseRate = (targetDate: string): number => {
        const iso = parseOptionalISODate(targetDate);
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

      const extractCoreDigits = (v: any): string => {
        const s = String(v || '').trim();
        const m = s.match(/(\d+)$/);
        return m ? String(parseInt(m[1], 10)) : '';
      };

      const toMtSafe = (raw: any): number => {
        const n = Number(raw || 0);
        if (!Number.isFinite(n) || n <= 0) return 0;
        if (n >= 500) return n / 1000;
        if (n > 50 && n < 500) return n / 10;
        return n;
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
          const sum = rows.reduce((acc: number, it: any) => {
            if (!it || typeof it !== 'object') return acc;
            return acc + toMtSafe(
              it.final_receipt_wt ||
              it.reduced_weight ||
              it.netto_pnto ||
              it.receipt_gross_wt ||
              it.challan_gross_wt ||
              it.gross_weight ||
              0
            );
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
      (finals || []).forEach((f: any) => registerMrPo(f.mr_no || f.final_arrival_no || f.arrival_no, f.po_no || f.contract_no || f.contract_po_no || f.sauda_no));
      (inspections || []).forEach((i: any) => registerMrPo(i.mr_no || i.arrival_no, i.po_no || i.mill_po_no || i.contract_no || i.contract_po_no || i.sauda_no));
      (mrSettMaster || []).forEach((s: any) => registerMrPo(s.mr_no, s.po_no || s.contract_po_no || s.sauda_no));
      (payments || []).forEach((p: any) => registerMrPo(p.mr_no, p.po_no || p.sauda_no));

      const poMrWeightMap = new Map<string, Map<string, number>>();
      const finalArrivalSet = new Set<string>();

      const recordPoMrWeight = (poKey: string, mrKey: string, wtMt: number) => {
        if (!poKey) return;
        if (!poMrWeightMap.has(poKey)) poMrWeightMap.set(poKey, new Map());
        const mMap = poMrWeightMap.get(poKey)!;
        const existing = mMap.get(mrKey) || 0;
        if (wtMt > existing) mMap.set(mrKey, wtMt);
      };

      (finals || []).forEach((f: any, idx: number) => {
        const wt = getFinalArrivalWeightMt(f);
        const mrKey = canonicalMrKey(f.mr_no || f.final_arrival_no || f.arrival_no) || `FA_${f.id || idx}`;
        const rowKeys = new Set<string>(
          [f.po_no, f.contract_no, f.contract_po_no, f.sauda_no, f.ptf_no]
            .map(normKey)
            .filter(Boolean)
        );
        rowKeys.forEach(k => {
          recordPoMrWeight(k, mrKey, wt);
          finalArrivalSet.add(k);
        });
        if (mrKey) finalArrivalSet.add(mrKey);
        const tempTok = normKey(f.temporary_arrival_no);
        if (tempTok) finalArrivalSet.add(tempTok);
      });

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

      const inspectionDeductionByPo = new Map<string, { deduction: number; moisture: number; moistureClaim: number; gradeDown: number; hasInspection: boolean; mrSet: Set<string> }>();
      const inspectionSet = new Set<string>();
      (inspections || []).forEach((i: any, idx: number) => {
        const mrRaw = normKey(i.mr_no || i.arrival_no);
        const mk = canonicalMrKey(i.mr_no || i.arrival_no);
        const poKeys = new Set<string>(
          [i.po_no, i.mill_po_no, i.contract_no, i.contract_po_no, i.sauda_no, mrRaw ? mrToPoExactMap.get(mrRaw) : '', mk ? mrToPoExactMap.get(mk) : '']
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

        poKeys.forEach(poKey => {
          inspectionSet.add(poKey);
          millInspectedPoSet.add(poKey);
          if (inspWt > 0) {
            recordPoMrWeight(poKey, mk || `INSP_${i.id || idx}`, inspWt);
            recordMillInspPoMrWeight(poKey, mk || `INSP_${i.id || idx}`, inspWt);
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

      (mrSettMaster || []).forEach((s: any) => {
        const mk = canonicalMrKey(s.mr_no);
        if (!mk) return;
        const settWt = toMtSafe(
          s.final_weight ||
          s.final_weight_mt ||
          s.settled_weight ||
          s.net_weight ||
          s.weight_mt ||
          (Number(s.total_weight_qtl) > 0 ? Number(s.total_weight_qtl) / 10 : 0) ||
          0
        );
        if (settWt <= 0) return;
        const poKeys = new Set<string>(
          [s.po_no, s.contract_po_no, s.sauda_no, mrToPoExactMap.get(mk) || '']
            .map(normKey)
            .filter(Boolean)
        );
        poKeys.forEach(pk => recordPoMrWeight(pk, mk, settWt));
      });

      const arrivalByPo = new Map<string, number>();
      const mrCountByPo = new Map<string, number>();
      poMrWeightMap.forEach((mMap, poKey) => {
        let sum = 0;
        mMap.forEach(w => { sum += w; });
        arrivalByPo.set(poKey, Number(sum.toFixed(3)));
        mrCountByPo.set(poKey, mMap.size);
      });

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

      // Payments by PO
      const paymentByPo = new Map<string, number>();
      const seenPayIds = new Set<string>();
      (payments || []).forEach((p: any, idx: number) => {
        const st = String(p.status || p.payment_status || '').trim().toUpperCase();
        if (st === 'CANCELLED' || st === 'VOID' || st === 'REJECTED' || st === 'DELETED') return;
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

      // Settlements by PO
      const settlementByPo = new Map<string, { settledValue: number; deductionAmt: number; claimAmt: number; hasSettled: boolean; settledMrs: Set<string> }>();
      const addSettlementForPo = (poKey: string, mrKey: string, valAmt: number, dedAmt: number, claimAmt: number) => {
        if (!poKey) return;
        const cur = settlementByPo.get(poKey) || { settledValue: 0, deductionAmt: 0, claimAmt: 0, hasSettled: false, settledMrs: new Set<string>() };
        if (mrKey && cur.settledMrs.has(mrKey)) return;
        if (mrKey) cur.settledMrs.add(mrKey);
        cur.settledValue += valAmt;
        cur.deductionAmt += dedAmt;
        cur.claimAmt += claimAmt;
        cur.hasSettled = true;
        settlementByPo.set(poKey, cur);
      };

      (mrSettMaster || []).forEach((s: any) => {
        const st = String(s?.status || '').trim().toUpperCase();
        if (st === 'CANCELLED' || st === 'VOID' || st === 'DELETED' || st === 'REJECTED') return;
        const mrKey = normKey(s.mr_no);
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
        const mrKey = normKey(s.mr_no || s.arrival_no);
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

      const scpDedByPo = new Map<string, number>();
      (scpDeductions || []).forEach((d: any) => {
        const amt = Number(d.deduction_amount || 0);
        if (amt <= 0) return;
        [d.po_no, d.sauda_no].map(normKey).filter(Boolean).forEach(k => {
          scpDedByPo.set(k, Math.max(scpDedByPo.get(k) || 0, amt));
        });
      });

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

      const getPoKeys = (raw: string | number | undefined | null): string[] => {
        if (!raw) return [];
        const s = String(raw).trim().toUpperCase();
        if (!s || s === '-') return [];
        return [s];
      };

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
          if (!isDuplicate) list.push(item);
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

      const parseExplicitNum = (val: any): number => {
        if (val === undefined || val === null) return 0;
        if (typeof val === 'number') return isNaN(val) ? 0 : val;
        const s = String(val).trim();
        if (!s || s === '-' || /^(no|false)$/i.test(s)) return 0;
        const num = parseFloat(s.replace(/[^0-9.]/g, ''));
        return isNaN(num) ? 0 : num;
      };

      const premiumLookupMap = new Map<string, { rate: number; amount: number; source: string }>();
      const recordPremiumEntry = (rawKey: any, rate: number, amount: number, src: string, refObj?: any) => {
        let validRate = rate > 0 && rate < 2000 ? rate : 0;
        let validAmt = amount > 0 ? amount : 0;

        if (refObj) {
          const totalInvoiceAmt = parseExplicitNum(refObj.total_amount || refObj.paid_amount || refObj.payable_amt || refObj.val_material_value);
          if (totalInvoiceAmt > 0 && Math.abs(validAmt - totalInvoiceAmt) < 1) {
            validAmt = 0;
          }
        }
        if (validRate === 0 && validAmt === 0) return;

        getPoKeys(rawKey).forEach(k => {
          const existing = premiumLookupMap.get(k) || { rate: 0, amount: 0, source: '' };
          premiumLookupMap.set(k, {
            rate: Math.max(existing.rate, validRate),
            amount: Math.max(existing.amount, validAmt),
            source: existing.source || src
          });
        });
      };

      const unifiedPremiums = aggregatePremiumsFromTables(payments, paymentDetails);
      unifiedPremiums.mrsWithPremium.forEach(pm => {
        [...getPoKeys(pm.poNo), ...getPoKeys(pm.mrNo), ...getPoKeys(pm.voucherNo)].forEach(k => {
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

      // Compute Short & Excess Deductions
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
        const isoDate = parseOptionalISODate(item.saudaDate);
        return {
          poNo: item.poNo,
          saudaNo: item.poNo,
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
          rateDiff: item.rateDiff,
          deductionAmount: item.deductionAmount,
          policyLabel: item.policyLabel,
          isLocked: item.isLocked
        };
      });

      // Primary transactionLines from Sauda Check Point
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
          contract_date: parseOptionalISODate(sc.po_date || sc.contract_date || sc.date || sc.s_date || sc.b_date || sc.created_at),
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
            contract_date: normalizedScp.contract_date || existing.contract_date || '',
            total_contract_mt: Number(normalizedScp.total_contract_mt) > 0 ? Number(normalizedScp.total_contract_mt) : Number(existing.total_contract_mt || 0),
            b_rate: Number(normalizedScp.b_rate) > 0 ? Number(normalizedScp.b_rate) : Number(existing.b_rate || 0)
          });
        }
      });

      const uniquePosList: any[] = Array.from(uniquePosMap.values());
      const scpMetaByKey = new Map<string, { broker: string; individualBroker: string; supplier: string; agency: string; area: string; grade: string; rate: number; saudaNo: string; poNo: string; deliveryTo: string; deliveryPenalty: number; poDate: string }>();

      const transactionLines: ReportTransactionLine[] = [];
      let txnCounter = 1;

      uniquePosList.forEach((po: any) => {
        const poNo = String(po.po_no || po.contract_po_no || po.ptf_no || po.sauda_no || (po.id ? `PO-${po.id}` : '')).trim();
        if (!poNo) return;
        const saudaNo = String(po.sauda_no || po.contract_po_no || po.po_contract || poNo).trim();
        const date = parseOptionalISODate(po.contract_date || po.po_date || po.date || po.s_date || po.b_date || po.created_at);
        const hasMissingDate = !date;

        const rawSup = String(po.supplier || po.party_name || po.challan_supplier || '').trim();
        const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';

        const rawBrk = String(po.broker || '').trim();
        const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
        const individualBroker = resolveIndividualBroker(rawBrk, 'Direct');

        const details = findPoDetails(poNo, saudaNo, po.po_id || po.id);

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
          if (resolved && !isInvalidAgency(resolved)) detailAgencySet.add(resolved);
        });
        const detailAgencies = Array.from(detailAgencySet);
        const agency = detailAgencies.length > 0 ? detailAgencies.join(', ') : resolvePoAgency(po);

        const rawArea = String(po.area || '').trim();
        const area = areaMap.get(rawArea.toUpperCase()) || (rawArea && !isInvalidArea(rawArea) ? rawArea : 'Unassigned Area');

        let grade = po.grade || po.quality || '-';
        let purchaseRate = Number(po.b_rate || 0);
        let quantityMT = Number(po.total_contract_mt || po.quantity || 0);
        const poItemLines: PoItemLine[] = [];

        if (details.length > 0) {
          const gradeNames = details.map(d => resolveGradeName(String(d.grade_name || d.grade || '').trim(), String(d.grade_code || d.quality || '').trim(), saudaNo, poNo)).filter(Boolean);
          if (gradeNames.length > 0) grade = Array.from(new Set(gradeNames)).join(', ');

          const detailsTotalMt = details.reduce((acc: number, d: any) => acc + (Number(d.weight_mt) || 0), 0);
          if (quantityMT === 0 && detailsTotalMt > 0) quantityMT = detailsTotalMt;

          let rateWeightSum = 0;
          let rateValueSum = 0;
          let simpleRateSum = 0;
          let simpleRateCount = 0;

          details.forEach((d: any, dIdx: number) => {
            let r = Number(d.rate_qntl || d.rate || 0);
            if (r > 25000) r = r / 10;
            if (r > 0) {
              simpleRateSum += r;
              simpleRateCount += 1;
            }
            const wMt = Number(d.weight_mt || 0);
            if (wMt > 0 && r > 0) {
              rateWeightSum += wMt;
              rateValueSum += wMt * r;
            }
            const itemAgencyRaw = String(d.agency_name || d.agency_code || d.agency || '').trim();
            const itemAgency = itemAgencyRaw && !isInvalidAgency(itemAgencyRaw)
              ? (agencyMap.get(itemAgencyRaw.toUpperCase()) || itemAgencyRaw)
              : (detailAgencies[0] || agency);
            const itemGrade = resolveGradeName(String(d.grade_name || d.grade || '').trim(), String(d.grade_code || d.quality || '').trim(), saudaNo, poNo);
            const itemAreaRaw = String(d.area || '').trim();
            const itemArea = itemAreaRaw && !isInvalidArea(itemAreaRaw) ? (areaMap.get(itemAreaRaw.toUpperCase()) || itemAreaRaw) : area;
            const effRate = r > 0 ? r : purchaseRate;
            const effMt = wMt > 0 ? wMt : (details.length === 1 ? quantityMT : 0);
            if (effMt > 0) {
              poItemLines.push({
                srlNo: d.srl_no ?? dIdx + 1,
                agency: itemAgency,
                area: itemArea,
                grade: itemGrade,
                quantityMT: effMt,
                rate: effRate,
                value: effMt * effRate * 10
              });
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

        if (poItemLines.length === 0 && quantityMT > 0) {
          poItemLines.push({
            srlNo: 1,
            agency,
            area,
            grade,
            quantityMT,
            rate: purchaseRate,
            value: quantityMT * purchaseRate * 10
          });
        }

        const poKeyUpper = normKey(poNo);
        const saudaKeyUpper = normKey(saudaNo);
        const deliveryToDate = parseOptionalISODate(po.delivery_to || po.delivery_gt_to || po.shipment_date || po.delivery_to_date || '');
        const deliveryPenaltyRate = Number(po.delivery_penalty || po.shipment_penalty || 0);

        const metaObj = {
          broker,
          individualBroker,
          supplier,
          agency,
          area,
          grade,
          rate: purchaseRate,
          saudaNo,
          poNo,
          deliveryTo: deliveryToDate,
          deliveryPenalty: deliveryPenaltyRate,
          poDate: date
        };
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

        const poStatusUpper = String(po.status || '').trim().toUpperCase();
        const isContractClosed = poStatusUpper === 'CLOSED' || poStatusUpper === 'COMPLETED' || (quantityMT > 0 && arrivedWeightMT >= quantityMT * 0.95);

        let deliveryDelayDays = 0;
        if (deliveryToDate && !isContractClosed && pendingWeightMT > 0.5) {
          const dueMs = new Date(deliveryToDate).getTime();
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
        if (hasMissingDate) abnormalReasons.push(`Missing Contract Date`);

        const mrSetCombined = new Set<string>([
          ...matchedMrs.map(m => m.mrNo).filter(Boolean),
          ...Array.from(inspInfo.mrSet || []),
          ...Array.from(settInfo?.settledMrs || [])
        ]);
        const matchedMrNo = Array.from(mrSetCombined).join(', ') || undefined;
        const matchedVoucherNo = matchedMrs.map(m => m.voucherNo).filter(Boolean).join(', ') || undefined;
        const totalMrCount = millInspectionMrCountByPo.get(poKeyUpper) || mrSetCombined.size;

        const claimAmount = Math.max(settInfo?.claimAmt || 0, shortExcessDedAmt);
        const claimSettled = isSettled ? claimAmount : 0;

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
          saudaStatus: isContractClosed || pendingWeightMT <= 0.5 ? 'COMPLETED' : (isDelayed ? 'DELAYED' : 'IN_PROGRESS'),
          arrivalStatus: isPresentInMillInspection && arrivedWeightMT >= quantityMT * 0.95 ? 'COMPLETED' : (isPresentInMillInspection || arrivedWeightMT > 0 || inTransitWeightMT > 0 ? 'IN_TRANSIT' : 'PENDING'),
          inspectionStatus: isPresentInMillInspection ? 'COMPLETED' : 'PENDING',
          paymentStatus: (paidAmount >= effectiveCost * 0.98 && effectiveCost > 0) ? 'PAID' : (paidAmount > 0 ? 'PARTIAL' : 'PENDING'),
          settlementStatus: isSettled ? 'SETTLED' : 'PENDING',
          arrivedWeightMT,
          inTransitWeightMT,
          pendingWeightMT,
          paidAmount,
          settledAmount,
          pendingPayable,
          claimAmount,
          claimSettled,
          isDelayed,
          deliveryDelayDays,
          deliveryDueDate: deliveryToDate || undefined,
          hasMismatch: activeMismatches.length > 0,
          mismatchCount: activeMismatches.length,
          mrCount: totalMrCount,
          isAbnormal: abnormalReasons.length > 0,
          abnormalReasons,
          hasAmadArrival: Boolean(isPresentInMillInspection || arrivedWeightMT > 0 || inTransitWeightMT > 0 || amadSet.has(poKeyUpper) || amadSet.has(saudaKeyUpper)),
          hasFinalArrival: Boolean(isPresentInMillInspection || finalArrivalSet.has(poKeyUpper) || finalArrivalSet.has(saudaKeyUpper)),
          hasInspection: isPresentInMillInspection,
          detailAgencies,
          poItemLines,
          hasMissingDate
        });
      });

      // =========================================================================
      // Build Authoritative Mill Inspection Quality Dataset
      // =========================================================================
      const settledMrKeySet = new Set<string>();
      const settBreakdownByMr = new Map<string, {
        moistureAmt: number;
        dustAmt: number;
        gdAmt: number;
        shortAmt: number;
        otherAmt: number;
        totalAmt: number;
        dedTypes: string[];
      }>();

      [...(mrSettMaster || []), ...(mRSetts || []), ...(settlements || [])].forEach((s: any) => {
        const st = String(s?.status || '').trim().toUpperCase();
        if (st === 'CANCELLED' || st === 'VOID' || st === 'DELETED' || st === 'REJECTED') return;
        const mk = canonicalMrKey(s.mr_no || s.arrival_no);
        const mrRaw = normKey(s.mr_no || s.arrival_no);
        if (mk) settledMrKeySet.add(mk);
        if (mrRaw) settledMrKeySet.add(mrRaw);

        const key = mk || mrRaw;
        if (key) {
          const mAmt = Number(s.moist_sett || s.moist_claim || s.claim_moisture || s.summary_delivery_claim || 0);
          const dAmt = Number(s.dust_sett || s.dust_claim || s.claim_dust || s.summary_rate_wt_claim || 0);
          const gAmt = Number(s.gd_sett || s.gd_claim || s.claim_grade_down || s.summary_misc_less || 0);
          const shAmt = Math.abs(Number(s.val_ex_short || s.short_excess || 0));
          const othAmt = Number(s.summary_deduction_amount || s.val_less_amt || s.val_less_amount || s.deduction_amount || 0);
          const totAmt = Number(s.val_less_amt || s.val_less_amount || s.summary_less_amount || s.claim_settlement || 0) || (mAmt + dAmt + gAmt + shAmt + othAmt);
          const dt = String(s.summary_deduction_type || s.deduction_type || '').trim();
          const prev = settBreakdownByMr.get(key) || { moistureAmt: 0, dustAmt: 0, gdAmt: 0, shortAmt: 0, otherAmt: 0, totalAmt: 0, dedTypes: [] };
          if (dt && dt !== '-' && !prev.dedTypes.includes(dt)) prev.dedTypes.push(dt);
          settBreakdownByMr.set(key, {
            moistureAmt: Math.max(prev.moistureAmt, mAmt),
            dustAmt: Math.max(prev.dustAmt, dAmt),
            gdAmt: Math.max(prev.gdAmt, gAmt),
            shortAmt: Math.max(prev.shortAmt, shAmt),
            otherAmt: Math.max(prev.otherAmt, othAmt),
            totalAmt: Math.max(prev.totalAmt, totAmt),
            dedTypes: prev.dedTypes
          });
        }
      });

      const dedupedInspMap = new Map<string, any>();
      (inspections || []).forEach((insp: any, idx: number) => {
        const rawMr = String(insp.mr_no || insp.arrival_no || '').trim();
        const mk = canonicalMrKey(rawMr) || `INSP_ROW_${insp.id || idx}`;
        const existing = dedupedInspMap.get(mk);
        const hasGrid = Boolean(insp.grid_details || insp.details);
        const existingHasGrid = Boolean(existing?.grid_details || existing?.details);
        if (!existing || (!existingHasGrid && hasGrid)) {
          dedupedInspMap.set(mk, insp);
        }
      });

      const mrQualityMetaMap = new Map<string, { broker: string; individualBroker: string; supplier: string; agency: string; area: string; grade: string; poNo: string }>();
      const millInspectionRecords: MillInspectionQualityRecord[] = [];

      dedupedInspMap.forEach((insp: any, mk: string) => {
        const mrNo = String(insp.mr_no || insp.arrival_no || '').trim().toUpperCase();
        const rawPo = String(insp.po_no || insp.mill_po_no || insp.contract_no || insp.contract_po_no || insp.sauda_no || (mrNo ? mrToPoExactMap.get(normKey(mrNo)) : '') || mrToPoExactMap.get(mk) || '').trim();
        const poKey = normKey(rawPo);
        const saudaNo = String(insp.sauda_no || (poKey ? poToSaudaMap.get(poKey) : '') || rawPo).trim();
        const scpMeta = (poKey ? scpMetaByKey.get(poKey) : undefined) || (saudaNo ? scpMetaByKey.get(normKey(saudaNo)) : undefined);

        const rawSup = String(insp.supplier_name || insp.supplier || insp.party_name || scpMeta?.supplier || '').trim();
        const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';

        const rawBrk = String(insp.broker_name || insp.broker || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || '').trim();
        const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
        const individualBroker = resolveIndividualBroker(insp.broker_name || insp.broker || scpMeta?.individualBroker || (poKey ? poToIndBrokerMap.get(poKey) : ''), 'Direct');

        const rawAg = String(insp.agency || scpMeta?.agency || '').trim();
        const agency = rawAg && !isInvalidAgency(rawAg) ? (agencyMap.get(rawAg.toUpperCase()) || rawAg) : (scpMeta?.agency || 'Direct Purchase / Head Office');

        const rawArea = String(insp.area || insp.operating_area || scpMeta?.area || '').trim();
        const area = areaMap.get(rawArea.toUpperCase()) || (rawArea && !isInvalidArea(rawArea) ? rawArea : 'Unassigned Area');

        const arrivalGrade = resolveGradeName(
          String(insp.challan_grade_name || insp.arrival_grade || insp.grade || insp.grading || scpMeta?.grade || '').trim(),
          '',
          saudaNo,
          rawPo
        );
        const inspectionGrade = resolveGradeName(
          String(insp.receipt_grade_name || insp.stock_grade_name || insp.grade || arrivalGrade).trim(),
          '',
          saudaNo,
          rawPo
        );
        const grade = inspectionGrade || arrivalGrade;

        const date = parseOptionalISODate(insp.arrival_date || insp.mr_date || insp.inspection_date || insp.date || insp.unloading_date || insp.created_at || '');
        const hasMissingDate = !date;
        const { limitPct: moistureLimit, isDaisee, seasonLabel } = getSeasonalMoistureLimit(date, area, moistureLogicRows as ActiveMoistureRule[]);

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
          if (vals.length > 0) return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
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

        // STRICTLY per-MR settlement check (never mark whole PO settled when only one MR settled)
        const hasSettlement = Boolean(
          (mk && settledMrKeySet.has(mk)) ||
          (mrNo && settledMrKeySet.has(normKey(mrNo)))
        );
        const hasMismatch = Boolean(poKey && (mismatchByPo.get(poKey)?.length || 0) > 0);

        const settBd = (mk ? settBreakdownByMr.get(mk) : undefined) || (mrNo ? settBreakdownByMr.get(normKey(mrNo)) : undefined);
        const moistureDeductionAmt = settBd?.moistureAmt || 0;
        const gradeDownAmt = settBd?.gdAmt || 0;
        const dustDeductionAmt = settBd?.dustAmt || 0;
        const ncvDeductionAmt = Number(insp.ncv_deduction || 0);
        const totalDeductionAmt = Math.max(Number(insp.deduction_amount || 0), settBd?.totalAmt || 0);
        const lorryNo = String(insp.lorry_number || insp.lorry_no || '-').trim().toUpperCase();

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
          stockGrade: String(rows[0]?.stock_grade_name || grade).trim(),
          lorryNo,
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
          habijabiDeductionAmt: 0,
          chattaDeductionAmt: 0,
          ropeDeductionAmt: 0,
          ctDeductionAmt: 0,
          otherDeductionAmt: settBd?.otherAmt || 0,
          totalDeductionAmt,
          deductionTypes: settBd?.dedTypes || [],
          hasSettlement,
          hasMismatch,
          hasMissingDate
        });
      });

      // =========================================================================
      // Build Authoritative Payment Operations Dataset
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
      const paymentOperations: PaymentOperationsVoucher[] = [];

      (payments || []).forEach((p: any, idx: number) => {
        const st = String(p.status || p.payment_status || '').trim().toUpperCase();
        if (st === 'CANCELLED' || st === 'VOID' || st === 'REJECTED' || st === 'DELETED') return;

        const mrNo = String(p.mr_no || p.arrival_no || '').trim().toUpperCase();
        const cleanMr = mrNo.replace(/[^A-Z0-9]/g, '');
        const mk = canonicalMrKey(mrNo);
        const poNo = String(p.po_no || p.contract_po_no || p.sauda_no || (mrNo ? mrToPoExactMap.get(normKey(mrNo)) : '') || (mk ? mrToPoExactMap.get(mk) : '') || '').trim();
        const poKey = normKey(poNo);
        const saudaNo = String(p.sauda_no || (poKey ? poToSaudaMap.get(poKey) : '') || poNo).trim();

        const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
        const inspMeta = (mrNo ? mrQualityMetaMap.get(normKey(mrNo)) : undefined) || (mk ? mrQualityMetaMap.get(mk) : undefined);

        const rawSup = String(p.supplier || p.supplier_name || p.party_name || inspMeta?.supplier || scpMeta?.supplier || '').trim();
        const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';

        const rawBrk = String(p.broker || p.broker_name || inspMeta?.broker || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || (mrNo ? mrToBrokerMap.get(normKey(mrNo)) : '') || '').trim();
        const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
        const individualBroker = resolveIndividualBroker(p.broker || p.broker_name || inspMeta?.individualBroker || scpMeta?.individualBroker || (poKey ? poToIndBrokerMap.get(poKey) : '') || (mrNo ? mrToIndBrokerMap.get(normKey(mrNo)) : ''), 'Direct');

        const agency = inspMeta?.agency || scpMeta?.agency || 'Direct Purchase / Head Office';
        const area = inspMeta?.area || scpMeta?.area || 'Unassigned Area';
        const grade = inspMeta?.grade || scpMeta?.grade || '-';

        const date = parseOptionalISODate(p.payment_date || p.payable_bill_date || p.sett_date || p.payment_settlementdate || p.date || p.created_at || '');
        const payableAmount = Number(p.payable_amt ?? p.total_amount ?? 0) || 0;
        const paidAmount = Number(p.paid_amount ?? 0) || 0;
        const advancePaidAmt = Number(p.advance_amount ?? p.on_account_advance_amount ?? p.advance_paid ?? 0) || 0;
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

        paymentOperations.push({
          id: String(p.id || p.voucher_no || `PAY_${idx}`),
          voucherNo: String(p.voucher_no || p.payment_voucher_no || `VCH-${idx + 1}`).trim(),
          mrNo: mrNo || '-',
          poNo: poNo || '-',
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
          payableAmount,
          paidAmount,
          advancePaidAmt,
          deductionAmount,
          premiumAmount,
          premiumRatePerQtl,
          quantityQtl,
          status: String(p.status || 'Active'),
          hasMissingDate: !date
        });
      });

      unifiedPremiums.mrsWithPremium.forEach((pm, idx) => {
        if (consumedPremCleanMrs.has(pm.cleanMr)) return;
        consumedPremCleanMrs.add(pm.cleanMr);
        const poKey = normKey(pm.poNo);
        const mk = canonicalMrKey(pm.mrNo);
        const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
        const inspMeta = (pm.mrNo ? mrQualityMetaMap.get(normKey(pm.mrNo)) : undefined) || (mk ? mrQualityMetaMap.get(mk) : undefined);

        const rawSup = String(pm.supplier || pm.partyName || inspMeta?.supplier || scpMeta?.supplier || '').trim();
        const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
        const rawBrk = String(pm.broker || inspMeta?.broker || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || '').trim();
        const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
        const individualBroker = resolveIndividualBroker(pm.broker || inspMeta?.individualBroker || scpMeta?.individualBroker, 'Direct');
        const date = parseOptionalISODate(pm.paymentDate || '');

        paymentOperations.push({
          id: `PAY_PREM_${pm.cleanMr || idx}`,
          voucherNo: pm.voucherNo || '-',
          mrNo: pm.mrNo || '-',
          poNo: pm.poNo || '-',
          saudaNo: scpMeta?.saudaNo || pm.poNo || '-',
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
          paidAmount: 0,
          advancePaidAmt: 0,
          deductionAmount: 0,
          premiumAmount: pm.totalPremiumAmount,
          premiumRatePerQtl: pm.avgPremiumRatePerQtl,
          quantityQtl: pm.totalQuantityQtl,
          status: 'Premium',
          hasMissingDate: !date
        });
      });

      // =========================================================================
      // Build Authoritative Final Arrival MR Reference List & Temporary Arrivals
      // =========================================================================
      const finalArrivalMrMap = new Map<string, FinalArrivalMrRef>();
      (finals || []).forEach((f: any) => {
        if (!f || f.archived_at) return;
        const st = String(f?.status || '').trim().toUpperCase();
        if (st === 'CANCELLED' || st === 'VOID' || st === 'DELETED' || st === 'REJECTED') return;
        const rawFinalNo = String(f.final_arrival_no || f.mr_no || f.arrival_no || '').trim().toUpperCase();
        if (!rawFinalNo || rawFinalNo === '-' || rawFinalNo === 'N/A' || rawFinalNo === 'NA') return;
        const dedupeKey = rawFinalNo.replace(/[\s\-_]/g, '');
        if (finalArrivalMrMap.has(dedupeKey)) return;

        const poNo = String(f.po_no || f.contract_no || f.contract_po_no || f.sauda_no || '').trim();
        const poKey = normKey(poNo);
        const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
        const rawSup = String(f.supplier || f.supplier_name || f.challan_supplier || scpMeta?.supplier || '').trim();
        const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
        const rawBrk = String(f.broker || f.broker_name || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || '').trim();
        const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
        const individualBroker = resolveIndividualBroker(f.broker || f.broker_name || scpMeta?.individualBroker, 'Direct');
        const date = parseOptionalISODate(f.date || f.arrival_date || f.final_arrival_date || f.created_at || '');

        const candidateKeys = [f.final_arrival_no, f.mr_no, f.arrival_no, f.temporary_arrival_no].map(v => normKey(v)).filter(Boolean);
        const hasMillInspection = candidateKeys.some(k => {
          const ck = canonicalMrKey(k);
          return millInspectedMrSet.has(k) || millInspectedMrSet.has(k.replace(/[\s\-_]/g, '')) || (ck ? millInspectedMrSet.has(ck) : false);
        });

        finalArrivalMrMap.set(dedupeKey, {
          mrNo: rawFinalNo,
          tempArrivalNo: String(f.temporary_arrival_no || '').trim() || undefined,
          poNo: poNo || '-',
          saudaNo: scpMeta?.saudaNo || String(f.sauda_no || poNo || '-').trim(),
          date,
          month: getYearMonth(date),
          financialYear: getFinancialYear(date),
          broker,
          individualBroker,
          supplier,
          agency: scpMeta?.agency || 'Direct Purchase / Head Office',
          area: scpMeta?.area || (f.area ? (areaMap.get(String(f.area).trim().toUpperCase()) || String(f.area).trim()) : 'Unassigned Area'),
          grade: scpMeta?.grade || '-',
          receivedMt: getFinalArrivalWeightMt(f),
          lorryNo: String(f.lorry_number || f.lorry_no || '-').trim().toUpperCase(),
          hasMillInspection,
          hasMissingDate: !date
        });
      });
      const finalArrivalMrs = Array.from(finalArrivalMrMap.values());

      const temporaryArrivals: TemporaryArrivalRecord[] = (amad || [])
        .filter((a: any) => {
          const st = String(a?.status || '').trim().toUpperCase();
          return st !== 'CANCELLED' && st !== 'VOID' && st !== 'DELETED' && st !== 'REJECTED';
        })
        .map((a: any, idx: number) => {
          const tempNo = String(a.temporary_arrival_no || a.amad_no || a.arrival_no || `TA-${idx + 1}`).trim().toUpperCase();
          const poNo = String(a.po_no || a.contract_no || a.contract_po_no || a.sauda_no || '-').trim();
          const poKey = normKey(poNo);
          const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
          const rawSup = String(a.supplier || a.supplier_name || a.challan_supplier || scpMeta?.supplier || '').trim();
          const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
          const rawBrk = String(a.broker || a.broker_name || scpMeta?.broker || '').trim();
          const broker = resolveGroupedBroker(rawBrk, supplier, 'Direct');
          const individualBroker = resolveIndividualBroker(a.broker || a.broker_name || scpMeta?.individualBroker, 'Direct');
          const date = parseOptionalISODate(a.date || a.arrival_date || a.created_at || '');
          const tempTok = normKey(tempNo);
          const isPromoted = Boolean(
            a.final_arrival_no ||
            String(a.status || '').toUpperCase() === 'FINALIZED' ||
            String(a.status || '').toUpperCase() === 'PROMOTED' ||
            (tempTok && finalArrivalSet.has(tempTok))
          );

          return {
            id: String(a.id || tempNo || idx),
            tempNo,
            finalArrivalNo: a.final_arrival_no ? String(a.final_arrival_no).trim().toUpperCase() : undefined,
            poNo,
            saudaNo: scpMeta?.saudaNo || String(a.sauda_no || poNo || '-').trim(),
            date,
            month: getYearMonth(date),
            financialYear: getFinancialYear(date),
            broker,
            individualBroker,
            supplier,
            agency: scpMeta?.agency || 'Direct Purchase / Head Office',
            area: scpMeta?.area || 'Unassigned Area',
            grade: scpMeta?.grade || '-',
            weightMt: getFinalArrivalWeightMt(a),
            lorryNo: String(a.lorry_number || a.lorry_no || '-').trim().toUpperCase(),
            isPromoted,
            hasMissingDate: !date
          };
        });

      // =========================================================================
      // Build Advance Eligible MRs, APMC Details, Delivery Claims & Settlement Register
      // =========================================================================
      const cleanPoKey = (v: any) => normKey(v);
      const allPoLookup = new Map<string, any>();
      [...pos, ...scps].forEach((p: any) => {
        const k = cleanPoKey(p.po_no || p.po_number || p.contract_po_no || p.sauda_no);
        if (k) {
          const existing = allPoLookup.get(k) || {};
          allPoLookup.set(k, { ...existing, ...p });
          const suffix = k.split('/').pop()?.trim() || '';
          if (suffix.length >= 3 && !allPoLookup.has(`SUFFIX_${suffix}`)) {
            allPoLookup.set(`SUFFIX_${suffix}`, { ...existing, ...p });
          }
        }
      });

      const isInvalidPoValue = (val: any): boolean => {
        const s = String(val || '').trim().toUpperCase();
        return !s || s === '-' || s === '--' || s === 'N/A' || s === 'NA' || s === 'NO' || s === 'NONE' || s === 'NULL' || s === 'UNDEFINED' || s === 'WITHOUT PO' || s === 'PENDING';
      };

      const isRowCleared = (m: any) => {
        const st = String(m.status || m.resolution_status || '').toLowerCase().trim();
        return (
          st === 'resolved' ||
          st === 'approved' ||
          st === 'cleared' ||
          Boolean(m.approved_by) ||
          String(m.remarks || '').toLowerCase().includes('approved') ||
          String(m.remarks || '').toLowerCase().includes('resolved')
        );
      };

      const inspDetailWtByMr = new Map<string, number>();
      inspectionDetails.forEach((d: any) => {
        const mrKey = String(d.mr_no || '').trim().toUpperCase();
        if (!mrKey) return;
        const wtMt = toMtSafe(d.final_receipt_wt || d.receipt_gross_wt || d.challan_gross_wt || d.weight_mt || 0);
        if (wtMt > 0) inspDetailWtByMr.set(mrKey, (inspDetailWtByMr.get(mrKey) || 0) + wtMt);
      });

      const advanceEligibleMrs: AdvanceEligibleMrRecord[] = [];
      const seenAdvKeys = new Set<string>();
      (rawMatInspections || []).forEach((insp: any) => {
        const st = String(insp.status || '').toLowerCase().trim();
        if (st === 'cancelled' || st === 'void' || st === 'rejected' || st === 'draft' || st === 'pending') return;
        const rawMr = String(insp.mr_no || '').trim().toUpperCase();
        if (!rawMr || rawMr === '-' || rawMr === 'N/A' || rawMr.startsWith('AR')) return;
        const core = extractCoreDigits(rawMr);
        const key = core ? `CORE_${core}` : rawMr;
        if (seenAdvKeys.has(key)) return;
        seenAdvKeys.add(key);

        const matchedFa = (finals || []).find((f: any) => {
          if (String(f.mr_no || '').trim().toUpperCase() === rawMr) return true;
          if (insp.arrival_no && String(f.final_arrival_no || f.arrival_no || f.temporary_arrival_no || '').trim().toUpperCase() === String(insp.arrival_no).trim().toUpperCase()) return true;
          if (core && extractCoreDigits(f.mr_no || f.final_arrival_no || f.arrival_no) === core) return true;
          return false;
        });

        const matchedSett = (mrSettMaster || []).find((s: any) => {
          const sMr = String(s.mr_no || s.arrival_no || '').trim().toUpperCase();
          if (!sMr) return false;
          return sMr === rawMr || (Boolean(core) && extractCoreDigits(sMr) === core);
        });

        const validRawPo = [insp.po_no, insp.mill_po_no, insp.contract_po_no, insp.sauda_no, matchedFa?.po_no, matchedFa?.sauda_no, matchedSett?.po_no].find(v => !isInvalidPoValue(v));
        const rawPoNo = String(validRawPo || '').trim();
        const poKey = cleanPoKey(rawPoNo);
        const poSuffix = poKey.split('/').pop()?.trim() || '';
        const poRec = (poKey ? allPoLookup.get(poKey) : undefined) || (poSuffix.length >= 3 ? allPoLookup.get(`SUFFIX_${poSuffix}`) : undefined);
        const resolvedPoNo = String(rawPoNo || poRec?.po_no || poRec?.po_number || '').trim();
        const resolvedSaudaNo = String(insp.sauda_no || poRec?.sauda_no || matchedFa?.sauda_no || '').trim();
        if (isInvalidPoValue(resolvedPoNo) || !poKey) return;

        const matchedMatMm = (materialMismatches || []).filter((m: any) => {
          const mInsp = String(m.inspection_no || m.mr_no || m.arrival_no || '').trim().toUpperCase();
          if (resolvedPoNo && m.po_no && arePoNumbersExactMatch(m.po_no, resolvedPoNo)) return true;
          if (resolvedSaudaNo && (m.sauda_no || m.po_no) && arePoNumbersExactMatch(m.sauda_no || m.po_no, resolvedSaudaNo)) return true;
          if (mInsp && (mInsp === rawMr || (core && extractCoreDigits(mInsp) === core))) return true;
          return false;
        });

        const matchedSattaMm = (sattaMismatches || []).filter((sm: any) => {
          const smPoRaw = sm.po_no || sm.sauda_no;
          if (resolvedPoNo && smPoRaw && arePoNumbersExactMatch(smPoRaw, resolvedPoNo)) return true;
          if (resolvedSaudaNo && smPoRaw && arePoNumbersExactMatch(smPoRaw, resolvedSaudaNo)) return true;
          return false;
        });

        const poExplicitCleared = Boolean(
          poRec?.mismatch_cleared === true ||
          String(poRec?.mismatch_cleared) === 'true' ||
          poRec?.satta_dispute_approved === true ||
          String(poRec?.satta_dispute_approved) === 'true'
        );

        const hasAnyMismatchRecord = matchedMatMm.length > 0 || matchedSattaMm.length > 0 ||
          String(poRec?.pass_status || poRec?.pass_mismatch || '').toLowerCase() === 'mismatch' ||
          String(poRec?.status || '').toLowerCase() === 'mismatch';

        const hasUnresolvedMatMm = matchedMatMm.some((m: any) => !isRowCleared(m) && !poExplicitCleared);
        const hasUnresolvedSattaMm = matchedSattaMm.some((sm: any) => !isRowCleared(sm) && !poExplicitCleared);
        const hasUnresolvedPoFlag = !poExplicitCleared && matchedMatMm.length === 0 && matchedSattaMm.length === 0 &&
          (String(poRec?.pass_status || poRec?.pass_mismatch || '').toLowerCase() === 'mismatch' || String(poRec?.status || '').toLowerCase() === 'mismatch');

        if (hasUnresolvedMatMm || hasUnresolvedSattaMm || hasUnresolvedPoFlag) return;

        const matchedPayment = (payments || []).find((p: any) => {
          const pStatus = String(p.status || '').toLowerCase().trim();
          if (pStatus === 'cancelled' || pStatus === 'void' || pStatus === 'rejected') return false;
          const pMr = String(p.mr_no || p.arrival_no || '').trim().toUpperCase();
          if (!pMr) return false;
          if (pMr === rawMr) return true;
          if (insp.arrival_no && pMr === String(insp.arrival_no).trim().toUpperCase()) return true;
          if (core && extractCoreDigits(pMr) === core) return true;
          return false;
        });
        if (matchedPayment) return;

        const paidFromSett = matchedSett ? (Number(matchedSett.final_on_ac_adv) || Number(matchedSett.less_advance_amount) || 0) : 0;
        const paidFromInsp = Number(insp.advance_amount) || Number(insp.on_account_advance_amount) || 0;
        if (paidFromSett + paidFromInsp > 0) return;

        const arrWtMt = Number((inspDetailWtByMr.get(rawMr) || getFinalArrivalWeightMt(matchedFa) || getInspectionWeightMt(insp, canonicalMrKey(rawMr))).toFixed(3));
        const arrWtQtl = Number((arrWtMt * 10).toFixed(2));
        const scpMeta = scpMetaByKey.get(poKey);
        const rawRate = Number(poRec?.b_rate) || Number(poRec?.rate_qntl) || Number(poRec?.rate) || Number(matchedFa?.rate_value) || scpMeta?.rate || defaultLatestBaseRate || 12000;
        const rateQtl = rawRate > 50000 ? rawRate / 10 : rawRate;
        const materialValue = Number(insp.settlement_amount) > 0 ? Number(insp.settlement_amount) : Math.round(arrWtQtl * rateQtl);
        const eligibleAdvancePct = 90;
        const eligibleAdvanceAmt = Math.round((materialValue * eligibleAdvancePct) / 100);

        const rawSup = String(insp.supplier_name || insp.supplier || matchedFa?.supplier || poRec?.supplier || '').trim();
        const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
        const rawBrk = String(insp.broker_name || insp.broker || matchedFa?.broker || poRec?.broker || '').trim();
        const date = parseOptionalISODate(insp.mr_date || insp.arrival_date || insp.unloading_date || matchedFa?.date || insp.created_at || '');

        advanceEligibleMrs.push({
          mrNo: rawMr,
          poNo: resolvedPoNo,
          saudaNo: resolvedSaudaNo || resolvedPoNo,
          date,
          month: getYearMonth(date),
          financialYear: getFinancialYear(date),
          broker: resolveGroupedBroker(rawBrk, supplier, 'Direct'),
          individualBroker: resolveIndividualBroker(rawBrk, 'Direct'),
          supplier,
          agency: scpMeta?.agency || 'Direct Purchase / Head Office',
          area: scpMeta?.area || 'Unassigned Area',
          grade: scpMeta?.grade || '-',
          lorryNo: String(insp.lorry_number || insp.lorry_no || matchedFa?.lorry_number || '-').trim().toUpperCase(),
          arrWtMt,
          arrWtQtl,
          materialValue,
          eligibleAdvancePct,
          eligibleAdvanceAmt,
          paidAdvanceAmt: 0,
          pendingAdvanceAmt: eligibleAdvanceAmt,
          mismatchStatus: hasAnyMismatchRecord ? 'Mismatch Cleared (Level 4)' : 'No Mismatch',
          advanceStatus: 'ELIGIBLE (ADVANCE UNPAID)'
        });
      });

      // APMC Details
      const apmcDetails: ApmcDetailRecord[] = [];
      (mrSettMaster || []).forEach((s: any) => {
        const rawMr = String(s.mr_no || '').trim();
        if (!rawMr || !rawMr.toUpperCase().startsWith('MR')) return;
        const mrNo = rawMr.toUpperCase();
        const fa = (finals || []).find((f: any) => String(f.mr_no || '').trim().toUpperCase() === mrNo || String(f.final_arrival_no || '').trim().toUpperCase() === mrNo) || {};
        const poNo = String(s.po_no || fa.po_no || '-').trim();
        const poKey = normKey(poNo);
        const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
        const matVal = Number(s.value_amt || s.val_material_value || s.summary_material_value) || 0;
        const challanApmc = Number(s.arival_apmc_fees) || Number(fa.arival_apmc_fees) || Number(fa.apmc_fees) || 0;
        const actualApmc = Number(s.actual_apmc_fees) > 0 ? Number(s.actual_apmc_fees) : Math.round(matVal * 0.01);
        const apmcDiff = Number(s.final_apmc_fees) > 0 ? Number(s.final_apmc_fees) : Math.max(0, actualApmc - challanApmc);
        const rawSup = String(s.supplier || fa.supplier || scpMeta?.supplier || '').trim();
        const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
        const rawBrk = String(s.broker || fa.broker || scpMeta?.broker || '').trim();
        const date = parseOptionalISODate(s.sett_date || s.mr_date || s.arrival_date || s.created_at || '');
        const weightMt = toMtSafe(s.final_weight || s.final_weight_mt || s.weight_mt || 0);

        apmcDetails.push({
          mrNo,
          poNo,
          saudaNo: scpMeta?.saudaNo || String(s.sauda_no || poNo),
          date,
          month: getYearMonth(date),
          financialYear: getFinancialYear(date),
          broker: resolveGroupedBroker(rawBrk, supplier, 'Direct'),
          individualBroker: resolveIndividualBroker(rawBrk, 'Direct'),
          supplier,
          agency: scpMeta?.agency || 'Direct Purchase / Head Office',
          area: scpMeta?.area || 'Unassigned Area',
          grade: scpMeta?.grade || '-',
          weightMt,
          materialValue: matVal,
          challanApmc,
          actualApmc,
          apmcDiff,
          status: apmcDiff > 0 ? 'Difference Pending' : 'Matched'
        });
      });

      // Delivery Claims (Temp Arrival date vs PO delivery_to, material_inspection.final_receipt_wt * delivery_penalty * detentionDays)
      const poDeliveryMap = new Map<string, { poNo: string; poDate: string; deliveryTo: string; graceDays: number; deliveryPenaltyRate: number; supplier: string; broker: string; individualBroker: string; area: string; agency: string; grade: string; saudaNo: string }>();
      const extractPoSuffixKeys = (val: any): string[] => {
        const s = String(val || '').trim();
        const m = s.match(/(?:^|[\/\-_\s])0*(\d{1,5})$/);
        if (!m || !m[1]) return [];
        const shortNum = m[1];
        const paddedNum = shortNum.padStart(4, '0');
        return [`SUFFIX_${paddedNum}`, `SUFFIX_${shortNum}`];
      };

      [...(pos || []), ...(scps || [])].forEach((cp: any) => {
        const k = cleanPoKey(cp.po_no || cp.po_number || cp.contract_po_no || cp.ptf_no || cp.sauda_no);
        if (!k) return;
        const poNo = String(cp.po_no || cp.po_number || cp.contract_po_no || k).trim();
        const scpMeta = scpMetaByKey.get(k);
        const existing = poDeliveryMap.get(k);
        const rawSup = String(cp.supplier || cp.supplier_name || existing?.supplier || scpMeta?.supplier || '').trim();
        const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
        const rawBrk = String(cp.broker || cp.broker_name || existing?.broker || scpMeta?.broker || '').trim();
        const entry = {
          poNo,
          saudaNo: scpMeta?.saudaNo || String(cp.sauda_no || poNo),
          poDate: parseOptionalISODate(cp.po_date || cp.date || cp.s_date || existing?.poDate || ''),
          deliveryTo: parseOptionalISODate(cp.delivery_to || cp.delivery_gt_to || cp.shipment_date || cp.delivery_to_date || existing?.deliveryTo || ''),
          graceDays: Number(cp.grace_days ?? existing?.graceDays ?? 0),
          deliveryPenaltyRate: Number(cp.delivery_penalty || cp.shipment_penalty || existing?.deliveryPenaltyRate || 0),
          supplier,
          broker: resolveGroupedBroker(rawBrk, supplier, 'Direct'),
          individualBroker: resolveIndividualBroker(rawBrk, 'Direct'),
          area: scpMeta?.area || 'Unassigned Area',
          agency: scpMeta?.agency || 'Direct Purchase / Head Office',
          grade: scpMeta?.grade || '-'
        };
        poDeliveryMap.set(k, entry);
        extractPoSuffixKeys(poNo).forEach(sk => { if (!poDeliveryMap.has(sk)) poDeliveryMap.set(sk, entry); });
      });

      const toQtlFromRawWt = (val: any): number => {
        const w = Number(val || 0);
        if (!Number.isFinite(w) || w <= 0) return 0;
        if (w > 500) return Number((w / 100).toFixed(2));
        if (w <= 50) return Number((w * 10).toFixed(2));
        return Number(w.toFixed(2));
      };

      const deliveryClaims: DeliveryClaimRecord[] = [];
      const seenDeliveryKeys = new Set<string>();
      const inspByCoreDigits = new Map<string, any>();
      (rawMatInspections || []).forEach((m: any) => {
        const c = extractCoreDigits(m.mr_no || m.arrival_no);
        if (c && !inspByCoreDigits.has(c)) inspByCoreDigits.set(c, m);
      });
      const faByCoreDigits = new Map<string, any>();
      (finals || []).forEach((f: any) => {
        const c = extractCoreDigits(f.mr_no || f.final_arrival_no || f.arrival_no);
        if (c && !faByCoreDigits.has(c)) faByCoreDigits.set(c, f);
      });
      const settByCoreDigits = new Map<string, any>();
      (mrSettMaster || []).forEach((s: any) => {
        const c = extractCoreDigits(s.mr_no || s.arrival_no);
        if (c && !settByCoreDigits.has(c)) settByCoreDigits.set(c, s);
      });

      const registerDeliveryCandidate = (params: { tmr?: any; fa?: any; mi?: any; sett?: any }) => {
        const { tmr, fa, mi, sett } = params;
        const isMrSeries = (v: any) => Boolean(v && String(v).trim().toUpperCase().startsWith('MR'));
        const tempArrivalNo = String(tmr?.temporary_arrival_no || tmr?.amad_no || tmr?.arrival_no || fa?.temporary_arrival_no || fa?.arrival_no || mi?.arrival_no || '').trim();
        const rawCandidates = [extractInspectionMrNo(mi), sett?.mr_no, extractFinalArrivalMrNo(fa), fa?.final_arrival_no, fa?.mr_no, tmr?.mr_no];
        let resolvedMrNo = String(rawCandidates.find(isMrSeries) || extractInspectionMrNo(mi) || extractFinalArrivalMrNo(fa) || sett?.mr_no || fa?.final_arrival_no || tempArrivalNo || '').trim();
        if (!resolvedMrNo) return;

        const core = extractCoreDigits(resolvedMrNo);
        const resolvedMi = mi || (core ? inspByCoreDigits.get(core) : undefined);
        const resolvedSett = sett || (core ? settByCoreDigits.get(core) : undefined);
        if (!isMrSeries(resolvedMrNo) && resolvedMi?.mr_no) resolvedMrNo = String(resolvedMi.mr_no).trim();
        else if (!isMrSeries(resolvedMrNo) && resolvedSett?.mr_no) resolvedMrNo = String(resolvedSett.mr_no).trim();
        resolvedMrNo = resolvedMrNo.toUpperCase();

        const dedupKey = core ? `CORE_${core}` : resolvedMrNo;
        if (seenDeliveryKeys.has(dedupKey)) return;

        const rawPoNo = String(tmr?.po_no || fa?.po_no || resolvedMi?.po_no || resolvedSett?.po_no || '').trim();
        const poKey = cleanPoKey(rawPoNo);
        const poInfo = (poKey ? poDeliveryMap.get(poKey) : undefined) || extractPoSuffixKeys(rawPoNo).map(sk => poDeliveryMap.get(sk)).find(Boolean);

        const arrivalDate = parseOptionalISODate(tmr?.date || tmr?.arrival_date || fa?.date || fa?.arrival_date || resolvedMi?.arrival_date || resolvedSett?.arrival_date || resolvedSett?.mr_date || '');
        const deliveryDueDate = parseOptionalISODate(poInfo?.deliveryTo || fa?.delivery_to || resolvedMi?.delivery_to || '');
        const poDate = parseOptionalISODate(poInfo?.poDate || fa?.po_date || resolvedMi?.po_date || resolvedSett?.po_date || '');

        let detentionDays = 0;
        if (deliveryDueDate && arrivalDate) {
          const dDue = new Date(deliveryDueDate).getTime();
          const dArr = new Date(arrivalDate).getTime();
          if (!Number.isNaN(dDue) && !Number.isNaN(dArr) && dArr > dDue) {
            detentionDays = Math.floor((dArr - dDue) / (1000 * 60 * 60 * 24));
          }
        }
        if (detentionDays === 0 && !deliveryDueDate) {
          detentionDays = Number(resolvedSett?.detention_days || fa?.detention_days || resolvedMi?.detention_days || 0);
        }

        const penaltyRate = Number(poInfo?.deliveryPenaltyRate || 0);
        const weightQtl = resolvedMi
          ? (toQtlFromRawWt(resolvedMi.final_receipt_wt ?? resolvedMi.total_final_receipt_wt) || Number((getInspectionWeightMt(resolvedMi, canonicalMrKey(resolvedMrNo)) * 10).toFixed(2)))
          : toQtlFromRawWt(fa?.final_receipt_wt || tmr?.weight_qtl || 0);

        const calculatedClaimAmt = detentionDays > 0 && penaltyRate > 0 && weightQtl > 0 ? Math.round(weightQtl * penaltyRate * detentionDays) : 0;
        const explicitSavedClaim = (resolvedSett?.summary_delivery_claim && Number(resolvedSett.summary_delivery_claim) > 0 && Number(resolvedSett.summary_delivery_claim) !== 5550)
          ? Number(resolvedSett.summary_delivery_claim)
          : 0;
        const claimAmt = calculatedClaimAmt > 0 ? calculatedClaimAmt : (detentionDays > 0 ? explicitSavedClaim : 0);

        if (detentionDays > 0 || claimAmt > 0) {
          seenDeliveryKeys.add(dedupKey);
          const supplierName = supplyMap.get(String(poInfo?.supplier || tmr?.supplier || fa?.supplier || resolvedMi?.supplier_name || resolvedSett?.supplier || '').toUpperCase())
            || poInfo?.supplier || 'Direct Supplier';
          const rawBrk = poInfo?.broker || tmr?.broker || fa?.broker || resolvedMi?.broker_name || resolvedSett?.broker || '';
          const date = arrivalDate || poDate;

          deliveryClaims.push({
            mrNo: resolvedMrNo,
            tempArrivalNo: tempArrivalNo || resolvedMrNo,
            poNo: poInfo?.poNo || rawPoNo || '-',
            saudaNo: poInfo?.saudaNo || rawPoNo || '-',
            date,
            month: getYearMonth(date),
            financialYear: getFinancialYear(date),
            poDate,
            deliveryDueDate,
            arrivalDate,
            graceDays: poInfo?.graceDays || 0,
            broker: resolveGroupedBroker(rawBrk, supplierName, 'Direct'),
            individualBroker: resolveIndividualBroker(poInfo?.individualBroker || rawBrk, 'Direct'),
            supplier: supplierName,
            agency: poInfo?.agency || 'Direct Purchase / Head Office',
            area: poInfo?.area || 'Unassigned Area',
            grade: poInfo?.grade || '-',
            weightQtl,
            weightMt: Number((weightQtl / 10).toFixed(3)),
            penaltyRate,
            detentionDays,
            claimAmt,
            isDelayed: detentionDays > 0,
            remarks: weightQtl > 0 && penaltyRate > 0
              ? `Due: ${deliveryDueDate || '-'} -> Arr: ${arrivalDate || '-'} (${weightQtl} Qtl x ${detentionDays}d x Rs.${penaltyRate})`
              : `Due: ${deliveryDueDate || '-'} -> Arr: ${arrivalDate || '-'}`
          });
        }
      };

      (amad || []).forEach((tmr: any) => {
        const tempNo = String(tmr.temporary_arrival_no || tmr.amad_no || tmr.arrival_no || '').trim();
        const dig = extractCoreDigits(tempNo || tmr.mr_no);
        registerDeliveryCandidate({
          tmr,
          fa: dig ? faByCoreDigits.get(dig) : undefined,
          mi: dig ? inspByCoreDigits.get(dig) : undefined,
          sett: dig ? settByCoreDigits.get(dig) : undefined
        });
      });
      (finals || []).forEach((fa: any) => {
        const dig = extractCoreDigits(extractFinalArrivalMrNo(fa) || fa.final_arrival_no || fa.mr_no || fa.arrival_no);
        registerDeliveryCandidate({
          fa,
          mi: dig ? inspByCoreDigits.get(dig) : undefined,
          sett: dig ? settByCoreDigits.get(dig) : undefined
        });
      });
      (mrSettMaster || []).forEach((sett: any) => registerDeliveryCandidate({ sett }));

      // Settlement Register
      const settlementRegister: SettlementRegisterRecord[] = [];
      const seenSettRegKeys = new Set<string>();
      const registerSettRecord = (s: any, idx: number) => {
        const st = String(s?.status || '').trim().toUpperCase();
        if (st === 'CANCELLED' || st === 'VOID' || st === 'DELETED' || st === 'REJECTED') return;
        const mrNo = String(s.mr_no || s.arrival_no || '').trim().toUpperCase();
        const key = canonicalMrKey(mrNo) || `SETT_${s.id || idx}`;
        if (seenSettRegKeys.has(key)) return;
        seenSettRegKeys.add(key);

        const poNo = String(s.po_no || s.contract_po_no || mrToPoExactMap.get(normKey(mrNo)) || '-').trim();
        const poKey = normKey(poNo);
        const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
        const inspMeta = mrQualityMetaMap.get(key) || (mrNo ? mrQualityMetaMap.get(normKey(mrNo)) : undefined);
        const rawSup = String(s.supplier || s.supplier_name || inspMeta?.supplier || scpMeta?.supplier || '').trim();
        const supplier = supplyMap.get(rawSup.toUpperCase()) || rawSup || 'Direct Supplier';
        const rawBrk = String(s.broker || inspMeta?.broker || scpMeta?.broker || (poKey ? poToBrokerMap.get(poKey) : '') || '').trim();
        const date = parseOptionalISODate(s.sett_date || s.arrival_date || s.mr_date || s.date || s.created_at || '');
        const weightMt = toMtSafe(s.final_weight || s.final_weight_mt || s.settled_weight || s.weight_mt || (Number(s.total_weight_qtl) > 0 ? Number(s.total_weight_qtl) / 10 : 0) || 0);
        const materialValue = Number(s.value_amt || s.val_material_value || s.summary_material_value || s.payable_amt || 0);
        const moistureClaim = Number(s.moist_claim || s.claim_moisture || s.summary_delivery_claim || 0);
        const moistureSett = Number(s.moist_sett || 0);
        const dustClaim = Number(s.dust_claim || s.claim_dust || s.summary_rate_wt_claim || 0);
        const dustSett = Number(s.dust_sett || 0);
        const gdClaim = Number(s.gd_claim || s.claim_grade_down || s.summary_misc_less || 0);
        const gdSett = Number(s.gd_sett || 0);
        const shortExcessAmt = Number(s.val_ex_short || s.short_excess || 0);
        const otherDeductionAmt = Number(s.summary_deduction_amount || s.val_less_amt || s.val_less_amount || s.deduction_amount || 0);
        const totalDeductionAmt = Number(s.val_less_amt || s.val_less_amount || s.summary_less_amount || s.claim_settlement || 0) || (Math.abs(shortExcessAmt) + otherDeductionAmt);
        const netPayableAmt = Number(s.net_payable || s.payable_amt || Math.max(0, materialValue - totalDeductionAmt));

        settlementRegister.push({
          mrNo: mrNo || key,
          poNo,
          saudaNo: scpMeta?.saudaNo || String(s.sauda_no || poNo),
          date,
          month: getYearMonth(date),
          financialYear: getFinancialYear(date),
          broker: resolveGroupedBroker(rawBrk, supplier, 'Direct'),
          individualBroker: resolveIndividualBroker(s.broker || inspMeta?.individualBroker || scpMeta?.individualBroker, 'Direct'),
          supplier,
          agency: inspMeta?.agency || scpMeta?.agency || 'Direct Purchase / Head Office',
          area: inspMeta?.area || scpMeta?.area || 'Unassigned Area',
          grade: inspMeta?.grade || scpMeta?.grade || '-',
          weightMt,
          materialValue,
          moistureClaim,
          moistureSett,
          dustClaim,
          dustSett,
          gdClaim,
          gdSett,
          shortExcessAmt,
          otherDeductionAmt,
          totalDeductionAmt,
          netPayableAmt,
          deductionType: String(s.summary_deduction_type || s.deduction_type || '-'),
          lorryNo: String(s.lorry_number || s.lorry_no || '-').toUpperCase(),
          status: String(s.status || 'Settled')
        });
      };
      (mrSettMaster || []).forEach(registerSettRecord);
      (mRSetts || []).forEach(registerSettRecord);
      (settlements || []).forEach(registerSettRecord);

      // =========================================================================
      // Build Categorized Audit & Exception Register (Category 10 Reports)
      // =========================================================================
      const auditExceptions: AuditExceptionItem[] = [];
      let excCounter = 1;

      // 1. Satta Rate Mismatches + Large Rate Variance
      (sattaMismatches || []).forEach((m: any) => {
        if (isResolvedStatus(m.status || m.resolution_status || m.approval_status)) return;
        const poNo = String(m.po_no || m.sauda_no || '-').trim();
        const poKey = normKey(poNo);
        const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
        const date = parseOptionalISODate(m.created_at || m.date || scpMeta?.poDate || '');
        auditExceptions.push({
          id: `EXC-${excCounter++}`,
          category: 'rate_mismatch',
          recordRef: poNo,
          poNo,
          mrNo: '-',
          saudaNo: scpMeta?.saudaNo || String(m.sauda_no || poNo),
          date,
          month: getYearMonth(date),
          financialYear: getFinancialYear(date),
          broker: scpMeta?.broker || resolveGroupedBroker(m.broker, m.supplier, 'Direct'),
          individualBroker: scpMeta?.individualBroker || resolveIndividualBroker(m.broker, 'Direct'),
          supplier: scpMeta?.supplier || String(m.supplier || 'Direct Supplier'),
          agency: scpMeta?.agency || 'Direct Purchase / Head Office',
          area: scpMeta?.area || 'Unassigned Area',
          grade: scpMeta?.grade || '-',
          amount: Number(m.rate_diff || m.amount || 0),
          description: `Satta rate mismatch flagged (${m.remarks || m.reason || 'Rate variance'})`,
          status: String(m.status || 'Open')
        });
      });

      transactionLines.forEach(t => {
        if (Math.abs(t.rateVariancePct) > 5) {
          auditExceptions.push({
            id: `EXC-${excCounter++}`,
            category: 'rate_mismatch',
            recordRef: t.poNo,
            poNo: t.poNo,
            mrNo: t.mrNo || '-',
            saudaNo: t.saudaNo,
            date: t.date,
            month: t.month,
            financialYear: t.financialYear,
            broker: t.broker,
            individualBroker: t.individualBroker,
            supplier: t.supplier,
            agency: t.agency,
            area: t.area,
            grade: t.grade,
            amount: Math.abs(t.rateVariance) * t.quantityMT * 10,
            description: `Contract rate ${t.purchaseRate} varies ${t.rateVariancePct.toFixed(1)}% vs base rate ${t.baseRate}`,
            status: 'Review'
          });
        }
        if (t.hasMissingDate) {
          auditExceptions.push({
            id: `EXC-${excCounter++}`,
            category: 'missing_txn',
            recordRef: t.poNo,
            poNo: t.poNo,
            mrNo: t.mrNo || '-',
            saudaNo: t.saudaNo,
            date: '',
            month: '',
            financialYear: '',
            broker: t.broker,
            individualBroker: t.individualBroker,
            supplier: t.supplier,
            agency: t.agency,
            area: t.area,
            grade: t.grade,
            amount: t.grossPurchaseValue,
            description: `Contract record missing valid contract date`,
            status: 'Data Incomplete'
          });
        }
      });

      // 2. Material / Qty Mismatches & Short/Excess
      (materialMismatches || []).forEach((m: any) => {
        if (isResolvedStatus(m.status || m.resolution_status || m.approval_status)) return;
        const poNo = String(m.po_no || m.contract_po_no || m.sauda_no || '-').trim();
        const mrNo = String(m.mr_no || m.arrival_no || m.inspection_no || '-').trim();
        const poKey = normKey(poNo);
        const scpMeta = poKey ? scpMetaByKey.get(poKey) : undefined;
        const date = parseOptionalISODate(m.created_at || m.date || scpMeta?.poDate || '');
        auditExceptions.push({
          id: `EXC-${excCounter++}`,
          category: 'qty_mismatch',
          recordRef: mrNo !== '-' ? mrNo : poNo,
          poNo,
          mrNo,
          saudaNo: scpMeta?.saudaNo || String(m.sauda_no || poNo),
          date,
          month: getYearMonth(date),
          financialYear: getFinancialYear(date),
          broker: scpMeta?.broker || resolveGroupedBroker(m.broker, m.supplier, 'Direct'),
          individualBroker: scpMeta?.individualBroker || resolveIndividualBroker(m.broker, 'Direct'),
          supplier: scpMeta?.supplier || String(m.supplier || 'Direct Supplier'),
          agency: scpMeta?.agency || 'Direct Purchase / Head Office',
          area: scpMeta?.area || 'Unassigned Area',
          grade: scpMeta?.grade || '-',
          amount: Number(m.diff_amount || m.amount || 0),
          description: `${m.mismatch_type || 'Material'} mismatch (${m.field_name || 'Quantity / Weight'})`,
          status: String(m.status || 'Open')
        });
      });

      shortExcessItems.filter(s => s.deductionAmount > 0).forEach(s => {
        auditExceptions.push({
          id: `EXC-${excCounter++}`,
          category: 'qty_mismatch',
          recordRef: s.poNo,
          poNo: s.poNo,
          mrNo: '-',
          saudaNo: s.saudaNo || s.poNo,
          date: s.date,
          month: s.month,
          financialYear: s.financialYear,
          broker: s.broker,
          individualBroker: s.individualBroker,
          supplier: s.supplier,
          agency: s.agency,
          area: s.area,
          grade: '-',
          amount: s.deductionAmount,
          description: `${s.variationType === 'short' ? 'Shortage' : 'Excess'} ${s.deductionQtyMt.toFixed(3)} MT (${s.policyLabel})`,
          status: s.isLocked ? 'Locked' : 'Open'
        });
      });

      // 3. Payment Mismatches & Unlinked PO / MR
      const seenVoucherDupMap = new Map<string, number>();
      paymentOperations.forEach(p => {
        const vk = p.mrNo && p.mrNo !== '-' ? `${p.mrNo}_${Math.round(p.paidAmount)}` : '';
        if (vk) {
          seenVoucherDupMap.set(vk, (seenVoucherDupMap.get(vk) || 0) + 1);
          if (seenVoucherDupMap.get(vk)! > 1) {
            auditExceptions.push({
              id: `EXC-${excCounter++}`,
              category: 'duplicate_txn',
              recordRef: p.voucherNo,
              poNo: p.poNo,
              mrNo: p.mrNo,
              saudaNo: p.saudaNo || p.poNo,
              date: p.date,
              month: p.month,
              financialYear: p.financialYear,
              broker: p.broker,
              individualBroker: p.individualBroker,
              supplier: p.supplier,
              agency: p.agency,
              area: p.area,
              grade: p.grade,
              amount: p.paidAmount,
              description: `Possible duplicate payment voucher for ${p.mrNo}`,
              status: 'Duplicate Check'
            });
          }
        }
        if (p.paidAmount > p.payableAmount + 100 && p.payableAmount > 0) {
          auditExceptions.push({
            id: `EXC-${excCounter++}`,
            category: 'payment_mismatch',
            recordRef: p.voucherNo,
            poNo: p.poNo,
            mrNo: p.mrNo,
            saudaNo: p.saudaNo || p.poNo,
            date: p.date,
            month: p.month,
            financialYear: p.financialYear,
            broker: p.broker,
            individualBroker: p.individualBroker,
            supplier: p.supplier,
            agency: p.agency,
            area: p.area,
            grade: p.grade,
            amount: p.paidAmount - p.payableAmount,
            description: `Paid exceeds payable by Rs.${Math.round(p.paidAmount - p.payableAmount).toLocaleString('en-IN')}`,
            status: 'Overpaid'
          });
        }
        if (isInvalidPoValue(p.poNo)) {
          auditExceptions.push({
            id: `EXC-${excCounter++}`,
            category: 'unlinked_po',
            recordRef: p.voucherNo,
            poNo: '-',
            mrNo: p.mrNo,
            saudaNo: '-',
            date: p.date,
            month: p.month,
            financialYear: p.financialYear,
            broker: p.broker,
            individualBroker: p.individualBroker,
            supplier: p.supplier,
            agency: p.agency,
            area: p.area,
            grade: p.grade,
            amount: p.paidAmount || p.payableAmount,
            description: `Payment voucher missing linked PO reference`,
            status: 'Unlinked PO'
          });
        }
      });

      // 4. Settlement Mismatches & Unlinked MRs
      settlementRegister.forEach(sr => {
        if (sr.materialValue <= 0 && sr.totalDeductionAmt > 0) {
          auditExceptions.push({
            id: `EXC-${excCounter++}`,
            category: 'settlement_mismatch',
            recordRef: sr.mrNo,
            poNo: sr.poNo,
            mrNo: sr.mrNo,
            saudaNo: sr.saudaNo,
            date: sr.date,
            month: sr.month,
            financialYear: sr.financialYear,
            broker: sr.broker,
            individualBroker: sr.individualBroker,
            supplier: sr.supplier,
            agency: sr.agency,
            area: sr.area,
            grade: sr.grade,
            amount: sr.totalDeductionAmt,
            description: `Settlement carries deductions without material value`,
            status: 'Mismatch'
          });
        }
        if (!sr.mrNo || sr.mrNo === '-' || sr.mrNo.startsWith('SETT_')) {
          auditExceptions.push({
            id: `EXC-${excCounter++}`,
            category: 'unlinked_mr',
            recordRef: sr.poNo,
            poNo: sr.poNo,
            mrNo: sr.mrNo,
            saudaNo: sr.saudaNo,
            date: sr.date,
            month: sr.month,
            financialYear: sr.financialYear,
            broker: sr.broker,
            individualBroker: sr.individualBroker,
            supplier: sr.supplier,
            agency: sr.agency,
            area: sr.area,
            grade: sr.grade,
            amount: sr.netPayableAmt,
            description: `Settlement missing linked MR reference`,
            status: 'Unlinked MR'
          });
        }
      });

      millInspectionRecords.forEach(mi => {
        if (isInvalidPoValue(mi.poNo)) {
          auditExceptions.push({
            id: `EXC-${excCounter++}`,
            category: 'unlinked_po',
            recordRef: mi.mrNo,
            poNo: '-',
            mrNo: mi.mrNo,
            saudaNo: mi.saudaNo,
            date: mi.date,
            month: mi.month,
            financialYear: mi.financialYear,
            broker: mi.broker,
            individualBroker: mi.individualBroker,
            supplier: mi.supplier,
            agency: mi.agency,
            area: mi.area,
            grade: mi.grade,
            amount: mi.estimatedValue,
            description: `Mill Inspection lot has no linked PO contract`,
            status: 'Without PO'
          });
        }
      });

      // =========================================================================
      // Pipeline Summary (Main Dashboard Engine)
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

      // Populate masterLists
      const brokerSetMap = new Map<string, string>();
      const addMasterBroker = (name?: string) => {
        const clean = String(name || '').trim();
        if (!clean || clean === '-' || clean.toUpperCase() === 'DIRECT') return;
        const upper = clean.toUpperCase();
        if (!brokerSetMap.has(upper)) brokerSetMap.set(upper, clean);
      };
      const indBrokerSet = new Set<string>();
      const supplierSet = new Set<string>();
      const agencySet = new Set<string>();
      const areaSet = new Set<string>();
      const gradeSet = new Set<string>();
      const monthSet = new Set<string>();
      const fySet = new Set<string>();
      const saudaSet = new Set<string>();
      const poSet = new Set<string>();

      brokerGroupResolver.mainBrokers.forEach(mb => addMasterBroker(mb));
      (brokers || []).forEach((b: any) => {
        const name = String(b.brok_name || b.broker_name || b.name || '').trim();
        if (name && name.toUpperCase() !== 'DIRECT' && name !== '-') {
          indBrokerSet.add(name);
          addMasterBroker(resolveGroupedBroker(name, '', ''));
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
        if (t.broker && t.broker !== 'Direct') addMasterBroker(t.broker);
        if (t.individualBroker && t.individualBroker !== 'Direct') indBrokerSet.add(t.individualBroker);
        if (t.supplier && t.supplier !== 'Unassigned Supplier' && t.supplier !== 'Direct Supplier') supplierSet.add(t.supplier);
        if (Array.isArray(t.detailAgencies) && t.detailAgencies.length > 0) {
          t.detailAgencies.forEach(ag => { if (ag && !isInvalidAgency(ag)) agencySet.add(ag); });
        } else if (t.agency && !isInvalidAgency(t.agency)) {
          t.agency.split(',').forEach(part => {
            const clean = part.trim();
            if (clean && !isInvalidAgency(clean)) agencySet.add(clean);
          });
        }
        if (t.area && t.area !== '-') areaSet.add(t.area);
        if (t.grade && t.grade !== '-') {
          t.grade.split(',').forEach(g => {
            const cg = g.trim();
            if (cg && cg !== '-') gradeSet.add(cg);
          });
        }
        if (t.month) monthSet.add(t.month);
        if (t.financialYear) fySet.add(t.financialYear);
        if (t.saudaNo) saudaSet.add(t.saudaNo);
        if (t.poNo && t.poNo !== 'Pending P.O.') poSet.add(t.poNo);
      });
      millInspectionRecords.forEach(m => {
        if (m.broker && m.broker !== 'Direct') addMasterBroker(m.broker);
        if (m.individualBroker && m.individualBroker !== 'Direct') indBrokerSet.add(m.individualBroker);
        if (m.month) monthSet.add(m.month);
        if (m.financialYear) fySet.add(m.financialYear);
      });
      paymentOperations.forEach(p => {
        if (p.broker && p.broker !== 'Direct') addMasterBroker(p.broker);
        if (p.month) monthSet.add(p.month);
        if (p.financialYear) fySet.add(p.financialYear);
      });
      const brokerSet = new Set<string>(brokerSetMap.values());

      // Build Consolidated ALL PO Summary
      const resolveSupplierName = (raw?: string) => {
        const c = String(raw || '').trim();
        if (!c) return 'Unassigned Supplier';
        return supplyMap.get(c.toUpperCase()) || c;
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
          const iso = parseOptionalISODate(s.date || s.b_date || s.created_at);
          const sup = resolveSupplierName(s.supplier || s.challan_supplier);
          allPoRecords.push({
            id: idKey,
            sourceSection: 'Sauda Desk',
            poNo: s.po_no || sNo || 'DESK',
            saudaNo: sNo || 'DESK',
            date: iso,
            month: getYearMonth(iso),
            financialYear: getFinancialYear(iso),
            supplier: sup,
            broker: resolveGroupedBroker(s.broker, sup, 'Direct'),
            individualBroker: resolveIndividualBroker(s.broker, 'Direct'),
            agency: resolveAgencyName(s.agency),
            area: resolveAreaName(s.area),
            grade: resolveGradeName(s.quality || s.grade, '', sNo, s.po_no),
            quantityMT: mt,
            rate,
            grossValue: (mt * 10) * rate,
            status: s.approval_status || s.status || 'Active',
            raw: s
          });
        }
      });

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
          const iso = parseOptionalISODate(scp.po_date || scp.contract_date || scp.created_at);
          const sup = resolveSupplierName(scp.supplier || scp.challan_supplier);
          allPoRecords.push({
            id: idKey,
            sourceSection: 'Sauda Check Point',
            poNo: pNo || sNo || 'CHECKPOINT',
            saudaNo: sNo || pNo || 'CHECKPOINT',
            date: iso,
            month: getYearMonth(iso),
            financialYear: getFinancialYear(iso),
            supplier: sup,
            broker: resolveGroupedBroker(scp.broker, sup, 'Direct'),
            individualBroker: resolveIndividualBroker(scp.broker, 'Direct'),
            agency: resolveAgencyName(scp.agency),
            area: resolveAreaName(scp.area),
            grade: resolveGradeName(scp.grade, '', sNo, pNo),
            quantityMT: mt,
            rate,
            grossValue: (mt * 10) * rate,
            status: scp.status || 'Active',
            raw: scp
          });
        }
      });

      const uniqueAllPoRecords = Array.from(
        allPoRecords.reduce((map, record) => {
          const poNo = String(record.poNo || '').trim().toUpperCase();
          const saudaNo = String(record.saudaNo || '').trim().toUpperCase();
          const key = poNo && poNo !== 'DESK' && poNo !== 'CHECKPOINT' && poNo !== 'FINAL_PO'
            ? `PO_${poNo}`
            : saudaNo && !['DESK', 'CHECKPOINT', 'FINAL_PO'].includes(saudaNo)
              ? `SAUDA_${saudaNo}`
              : `ID_${String(record.id || '').trim().toUpperCase()}`;
          if (!map.has(key)) map.set(key, record);
          return map;
        }, new Map<string, AllPoRecord>()).values()
      );

      const allPoSummary: AllPoSummary = {
        records: uniqueAllPoRecords,
        totalCount: uniqueAllPoRecords.length,
        totalQuantityMT: uniqueAllPoRecords.reduce((sum, r) => sum + (Number(r.quantityMT) || 0), 0),
        totalGrossValue: uniqueAllPoRecords.reduce((sum, r) => sum + (Number(r.grossValue) || 0), 0),
        saudaDeskCount,
        saudaDeskMT,
        checkPointCount,
        checkPointMT,
        finalPoCount: 0,
        finalPoMT: 0
      };

      const dataStatus: DataCompletenessStatus = {
        status: failedTables.length === 0 ? 'complete' : (transactionLines.length > 0 || millInspectionRecords.length > 0 ? 'partial' : 'unavailable'),
        failedTables,
        loadedAt: new Date().toISOString()
      };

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
        brokerGroupMap: brokerGroupResolver.getGroupAssociations(),
        dataStatus,
        dashboardPipeline,
        brokerSettlementMap,
        masterLists: {
          brokers: Array.from(brokerSet).sort(),
          individualBrokers: Array.from(indBrokerSet).sort(),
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
      return emptyDataset(failedTables, 'unavailable');
    } finally {
      inFlightReportPromise = null;
    }
  })();

  return inFlightReportPromise;
}
