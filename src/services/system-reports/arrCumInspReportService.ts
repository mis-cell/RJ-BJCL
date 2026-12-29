import {
  ArrCumInspFilterCriteria,
  ArrCumInspReportRow
} from '../../types/systemReport.types';
import {
  formatDisplayDate,
  getFinancialYear,
  getYearMonth,
  isInvalidAgency,
  isInvalidArea,
  normalizeToISODate
} from './systemReportSanitizers';
import { BrokerGroupRow, createBrokerGroupResolver } from './brokerGroupResolver';
import { formatRoundedGradeComposition } from '../../utils/gradePercentageRounding';
import { extractFinalArrivalMrNo, extractInspectionMrNo } from '../../lib/mrNumberUtils';

export interface ArrCumInspBuildInput {
  inspections: any[];
  inspectionDetails: any[];
  inspectionDeductions: any[];
  amad: any[];
  finals: any[];
  scps: any[];
  pos: any[];
  brokerGroupRows: BrokerGroupRow[];
  brokers: any[];
  suppliers: any[];
  areas: any[];
  agencies?: any[];
  grades: any[];
  markas?: any[];
}

export interface ArrCumInspSummaryTotals {
  totalMrs: number;
  totalQuantity: number;
  totalFinalWtMt: number;
  avgInspReading: number | null;
  avgSpikeReading: number | null;
  avgClaimMoisture: number | null;
  totalHabiJabiQtl: number;
}

export interface ArrCumInspFilterOptions {
  financialYears: string[];
  suppliers: string[];
  brokers: string[];
  areas: string[];
  grades: string[];
}

const SENTINEL_UPPER = new Set([
  '',
  '-',
  '--',
  '—',
  'NA',
  'N/A',
  'NONE',
  'NIL',
  'NULL',
  'UNDEFINED',
  'DIRECT REGISTER',
  'NO',
  'WITHOUT P.O.',
  'WITHOUT PO'
]);

const VOID_STATUSES = new Set(['CANCELLED', 'VOID', 'DELETED', 'REJECTED']);

const HABI_JABI_REGEX = /habijabi|habi[\s_-]*jabi|chatta|chotta|rope/i;

const cleanString = (val: any): string => {
  if (val === null || val === undefined) return '';
  const s = String(val).replace(/\s+/g, ' ').trim();
  if (SENTINEL_UPPER.has(s.toUpperCase())) return '';
  return s;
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
  const base = s.split('/')[0];
  const seq = base.match(/(\d+)$/);
  return seq ? `MR_${parseInt(seq[1], 10)}` : s;
};

const extractNumericSort = (rawMr: string): number => {
  const clean = String(rawMr || '').trim().toUpperCase();
  const base = clean.split('/')[0];
  const m = base.match(/(\d+)$/);
  return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
};

const toMtSafe = (raw: any): number => {
  const n = Number(raw || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n >= 500) return n / 1000;
  if (n > 50 && n < 500) return n / 10;
  return n;
};

const toPositiveNum = (v: any): number | null => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const parseGridArray = (raw: any): any[] => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

export function buildArrCumInspReportRows(input: ArrCumInspBuildInput): ArrCumInspReportRow[] {
  const {
    inspections = [],
    inspectionDetails = [],
    inspectionDeductions = [],
    amad = [],
    finals = [],
    scps = [],
    pos = [],
    brokerGroupRows = [],
    brokers = [],
    suppliers = [],
    areas = [],
    agencies = [],
    grades = [],
    markas = []
  } = input;

  const brokerMap = new Map<string, string>();
  brokers.forEach((b: any) => {
    const code = normKey(b.brok_code || b.broker_code || b.code);
    const name = cleanString(b.brok_name || b.broker_name || b.name);
    if (code && name) brokerMap.set(code, name);
    if (name) brokerMap.set(name.toUpperCase(), name);
  });

  const supplyMap = new Map<string, string>();
  suppliers.forEach((s: any) => {
    const code = normKey(s.supp_code || s.supply_code || s.supplier_code || s.code);
    const name = cleanString(s.supp_name || s.supply_name || s.supplier_name || s.name);
    if (code && name) supplyMap.set(code, name);
    if (name) supplyMap.set(name.toUpperCase(), name);
  });

  const areaMap = new Map<string, string>();
  areas.forEach((a: any) => {
    const code = normKey(a.area_code || a.code);
    const name = cleanString(a.area_name || a.name);
    if (code && name && !isInvalidArea(name)) areaMap.set(code, name.toUpperCase());
    if (name && !isInvalidArea(name)) areaMap.set(name.toUpperCase(), name.toUpperCase());
  });

  const agencyMap = new Map<string, string>();
  agencies.forEach((a: any) => {
    const code = normKey(a.agency_code || a.code);
    const name = cleanString(a.agency_name || a.name);
    if (code && name && !isInvalidAgency(name)) agencyMap.set(code, name.toUpperCase());
    if (name && !isInvalidAgency(name)) agencyMap.set(name.toUpperCase(), name.toUpperCase());
  });

  const gradeMap = new Map<string, string>();
  grades.forEach((g: any) => {
    const code = normKey(g.grade_code || g.code);
    const name = cleanString(g.grade_name || g.name);
    if (code && name) gradeMap.set(code, name.toUpperCase());
    if (name) gradeMap.set(name.toUpperCase(), name.toUpperCase());
  });

  const markaMap = new Map<string, string>();
  markas.forEach((m: any) => {
    const code = normKey(m.marka_code || m.code);
    const name = cleanString(m.marka_name || m.name);
    if (code && name) markaMap.set(code, name.toUpperCase());
    if (name) markaMap.set(name.toUpperCase(), name.toUpperCase());
  });

  const brokerGroupResolver = createBrokerGroupResolver(brokerGroupRows);

  const poMetaMap = new Map<string, { broker: string; supplier: string; area: string; grade: string }>();
  const registerPoMeta = (row: any) => {
    if (!row) return;
    const keys = [row.po_no, row.contract_po_no, row.sauda_no, row.ptf_no].map(normKey).filter(Boolean);
    if (keys.length === 0) return;
    const broker = cleanString(row.broker || row.broker_name);
    const supplier = cleanString(row.supplier || row.challan_supplier || row.party_name);
    const arRaw = cleanString(row.area || row.area_name);
    const area = arRaw && !isInvalidArea(arRaw) ? (areaMap.get(arRaw.toUpperCase()) || arRaw.toUpperCase()) : '';
    const grade = cleanString(row.grade || row.quality);
    keys.forEach(k => {
      const prev = poMetaMap.get(k) || { broker: '', supplier: '', area: '', grade: '' };
      poMetaMap.set(k, {
        broker: prev.broker || broker,
        supplier: prev.supplier || supplier,
        area: prev.area || area,
        grade: prev.grade || grade
      });
    });
  };
  scps.forEach(registerPoMeta);
  pos.forEach(registerPoMeta);

  // Temporary Arrival lookup (for lorry fallback)
  const amadByToken = new Map<string, any>();
  amad.forEach((a: any) => {
    if (!a || a.archived_at) return;
    if (VOID_STATUSES.has(String(a.status || '').trim().toUpperCase())) return;
    [a.temporary_arrival_no, a.amad_no, a.arrival_no, a.mr_no, a.final_arrival_no].forEach(tok => {
      const nk = normKey(tok);
      const ck = canonicalMrKey(tok);
      if (nk && !amadByToken.has(nk)) amadByToken.set(nk, a);
      if (ck && !amadByToken.has(ck)) amadByToken.set(ck, a);
    });
  });

  // Final Arrival lookup
  const finalByToken = new Map<string, any>();
  finals.forEach((f: any) => {
    if (!f || f.archived_at) return;
    if (VOID_STATUSES.has(String(f.status || '').trim().toUpperCase())) return;
    [f.final_arrival_no, f.mr_no, f.arrival_no, f.temporary_arrival_no].forEach(tok => {
      const nk = normKey(tok);
      const ck = canonicalMrKey(tok);
      if (nk && !finalByToken.has(nk)) finalByToken.set(nk, f);
      if (ck && !finalByToken.has(ck)) finalByToken.set(ck, f);
    });
  });

  // Child details indexed by MR
  const detailsByMr = new Map<string, any[]>();
  inspectionDetails.forEach((d: any) => {
    const mk = canonicalMrKey(d?.mr_no || d?.arrival_no) || normKey(d?.mr_no || d?.arrival_no);
    if (!mk) return;
    const list = detailsByMr.get(mk) || [];
    list.push(d);
    detailsByMr.set(mk, list);
  });

  // Deductions indexed by MR (Habi Jabi / Chatta / Rope QTL from DEDUCTION DETAILS & PENALTIES)
  const deductionsByMr = new Map<string, any[]>();
  inspectionDeductions.forEach((d: any) => {
    const mk = canonicalMrKey(d?.mr_no || d?.arrival_no) || normKey(d?.mr_no || d?.arrival_no);
    if (!mk) return;
    const list = deductionsByMr.get(mk) || [];
    list.push(d);
    deductionsByMr.set(mk, list);
  });

  // Deduplicate Mill Inspection masters per unique MR
  const dedupedMasters = new Map<string, any>();
  inspections.forEach((insp: any, idx: number) => {
    if (!insp) return;
    const st = String(insp.status || '').trim().toUpperCase();
    if (VOID_STATUSES.has(st)) return;

    const rawMr = String(insp.mr_no || insp.arrival_no || '').trim();
    const mk = canonicalMrKey(rawMr) || normKey(rawMr) || `INSP_${insp.id || idx}`;
    const existing = dedupedMasters.get(mk);

    const hasGrid = parseGridArray(insp.grid_details || insp.details).length > 0;
    const existingHasGrid = parseGridArray(existing?.grid_details || existing?.details).length > 0;

    if (!existing) {
      dedupedMasters.set(mk, { ...insp });
    } else {
      const winner = !existingHasGrid && hasGrid ? insp : existing;
      const fallback = winner === insp ? existing : insp;
      dedupedMasters.set(mk, {
        ...fallback,
        ...winner,
        mr_date: cleanString(winner.mr_date) || cleanString(fallback.mr_date) || cleanString(winner.date) || cleanString(fallback.date),
        arrival_no: cleanString(winner.arrival_no) || cleanString(fallback.arrival_no),
        arrival_date: cleanString(winner.arrival_date) || cleanString(fallback.arrival_date),
        lorry_number: cleanString(winner.lorry_number || winner.lorry_no) || cleanString(fallback.lorry_number || fallback.lorry_no),
        supplier_name: cleanString(winner.supplier_name) || cleanString(fallback.supplier_name),
        broker_name: cleanString(winner.broker_name) || cleanString(fallback.broker_name),
        grid_details: hasGrid ? (insp.grid_details || insp.details) : (existing.grid_details || existing.details)
      });
    }
  });

  const resolveBrokerDisplay = (raw: string): string => {
    const c = cleanString(raw);
    if (!c) return '';
    return brokerMap.get(c.toUpperCase()) || c;
  };

  const resolveSupplierDisplay = (raw: string): string => {
    const c = cleanString(raw);
    if (!c) return '';
    return supplyMap.get(c.toUpperCase()) || c;
  };

  const resolveAreaLabel = (raw: any): string => {
    const c = cleanString(raw);
    if (!c || isInvalidArea(c)) return '';
    return areaMap.get(c.toUpperCase()) || c.toUpperCase();
  };

  const resolveAgencyLabel = (raw: any): string => {
    const c = cleanString(raw);
    if (!c || isInvalidAgency(c)) return '';
    return agencyMap.get(c.toUpperCase()) || c.toUpperCase();
  };

  const resolveStockGrade = (raw: any): string => {
    const c = cleanString(raw);
    if (!c) return '';
    return gradeMap.get(c.toUpperCase()) || c.toUpperCase();
  };

  const resolveMarksLabel = (raw: any): string => {
    const c = cleanString(raw);
    if (!c) return '';
    return markaMap.get(c.toUpperCase()) || c.toUpperCase();
  };

  const rows: ArrCumInspReportRow[] = [];

  dedupedMasters.forEach((insp: any, mk: string) => {
    const mrNoRaw = String(insp.mr_no || insp.arrival_no || '').trim().toUpperCase();
    if (!mrNoRaw || SENTINEL_UPPER.has(mrNoRaw)) return;

    const mrNorm = normKey(mrNoRaw);
    const arrNorm = normKey(insp.arrival_no);

    const matchedFa =
      finalByToken.get(mk) ||
      finalByToken.get(mrNorm) ||
      (arrNorm ? finalByToken.get(arrNorm) : undefined);

    const mrNoDisplay = extractInspectionMrNo(insp) || extractFinalArrivalMrNo(matchedFa) || mrNoRaw;
    const mrNumericSort = extractNumericSort(mrNoDisplay);

    const arrCandidates = [
      cleanString(matchedFa?.temporary_arrival_no),
      cleanString(matchedFa?.amad_no),
      cleanString(matchedFa?.temp_arrival_no),
      cleanString(insp.temporary_arrival_no),
      cleanString(insp.arrival_no)
    ];
    const tempNoCandidate =
      arrCandidates.find(c => c && c.toUpperCase() !== mrNoRaw && !c.toUpperCase().startsWith('MR')) ||
      arrCandidates.find(c => c && c.toUpperCase() !== mrNoRaw) ||
      '';

    const matchedAmad =
      (tempNoCandidate ? amadByToken.get(normKey(tempNoCandidate)) : undefined) ||
      (arrNorm ? amadByToken.get(arrNorm) : undefined) ||
      amadByToken.get(mrNorm) ||
      amadByToken.get(mk);

    const mrDate = normalizeToISODate(
      cleanString(insp.mr_date) ||
        cleanString(insp.date) ||
        cleanString(insp.arrival_date) ||
        cleanString(matchedFa?.arrival_date) ||
        cleanString(matchedFa?.date) ||
        cleanString(insp.unloading_date)
    );
    const mrDateDisplay = mrDate ? formatDisplayDate(mrDate) : '—';

    const arrivalDate = normalizeToISODate(
      cleanString(insp.arrival_date) ||
        cleanString(insp.mr_date) ||
        cleanString(insp.date) ||
        cleanString(matchedFa?.arrival_date) ||
        cleanString(matchedFa?.temporary_arrival_date) ||
        cleanString(matchedFa?.date) ||
        cleanString(matchedAmad?.date) ||
        cleanString(matchedAmad?.temporary_arrival_date) ||
        cleanString(matchedAmad?.arrival_date)
    );
    const arrivalDateDisplay = arrivalDate ? formatDisplayDate(arrivalDate) : mrDateDisplay;

    const lorryNo =
      (
        cleanString(insp.lorry_number) ||
        cleanString(insp.lorry_no) ||
        cleanString(matchedFa?.lorry_no) ||
        cleanString(matchedFa?.lorry_number) ||
        cleanString(matchedAmad?.lorry_number) ||
        cleanString(matchedAmad?.lorry_no) ||
        cleanString(matchedAmad?.vehicle_no)
      ).toUpperCase() || '—';

    const poNo = cleanString(
      insp.po_no || insp.mill_po_no || insp.contract_po_no || matchedFa?.po_no || matchedAmad?.po_no
    );
    const poMeta = poNo ? poMetaMap.get(normKey(poNo)) : undefined;

    const rawSupplierCand =
      cleanString(insp.supplier_name) ||
      cleanString(insp.supplier) ||
      cleanString(insp.party_name) ||
      cleanString(insp.challan_supplier) ||
      cleanString(matchedFa?.supplier) ||
      cleanString(matchedFa?.challan_supplier) ||
      cleanString(matchedAmad?.supplier) ||
      cleanString(matchedAmad?.challan_supplier) ||
      cleanString(poMeta?.supplier) ||
      cleanString(insp.broker_name);

    const sellerName = resolveSupplierDisplay(rawSupplierCand) || '—';

    const rawBrokerCand =
      cleanString(insp.broker_name) ||
      cleanString(insp.broker) ||
      cleanString(matchedFa?.broker) ||
      cleanString(matchedAmad?.broker) ||
      cleanString(poMeta?.broker);
    const resolvedBroker = resolveBrokerDisplay(rawBrokerCand);
    const masterBroker = brokerGroupResolver.hasGroups
      ? brokerGroupResolver.resolveBroker(resolvedBroker, sellerName === '—' ? '' : sellerName, 'Direct')
      : (resolvedBroker || 'Direct');

    const gridRows = parseGridArray(insp.grid_details || insp.details);
    const childRows = (detailsByMr.get(mk) || detailsByMr.get(mrNorm) || [])
      .slice()
      .sort((a: any, b: any) => (Number(a.srl_no) || 0) - (Number(b.srl_no) || 0));

    const sourceRows: any[] = childRows.length > 0 ? childRows : gridRows;
    const defaultHeaderArea = resolveAreaLabel(
      insp.arrival_area_name || insp.arrival_area || insp.area || matchedFa?.area || matchedAmad?.area || poMeta?.area
    );
    const defaultHeaderAgency = resolveAgencyLabel(
      insp.agency || insp.agency_name || insp.agency_code
    );

    const areaSet = new Set<string>();
    const agencySet = new Set<string>();
    const marksSet = new Set<string>();
    const unitSet = new Set<string>();
    const gradeSet = new Set<string>();
    const wtByGrade = new Map<string, number>();
    const inspReadings: number[] = [];
    const spikeReadings: number[] = [];
    const claimMoistures: number[] = [];
    let totalQuantitySum = 0;
    let totalFinalWtMt = 0;

    const defaultHeaderUnit = cleanString(
      insp.unit || insp.unit_name || matchedFa?.unit_name || matchedAmad?.unit_name
    ).toUpperCase();
    const defaultHeaderMarks = resolveMarksLabel(insp.marks || insp.marka);

    if (sourceRows.length > 0) {
      sourceRows.forEach((row: any, idx: number) => {
        if (!row || typeof row !== 'object') return;
        const gridSibling = childRows.length > 0 && gridRows[idx] ? gridRows[idx] : undefined;

        const rowArea =
          resolveAreaLabel(row.area || row.arrival_area || row.arrival_area_name) ||
          resolveAreaLabel(gridSibling?.area || gridSibling?.arrival_area) ||
          defaultHeaderArea;
        if (rowArea) areaSet.add(rowArea);

        const rowAgency =
          resolveAgencyLabel(row.agency || row.agency_name || row.agency_code) ||
          resolveAgencyLabel(gridSibling?.agency || gridSibling?.agency_name || gridSibling?.agency_code) ||
          defaultHeaderAgency;
        if (rowAgency) agencySet.add(rowAgency);

        const rowMarks =
          resolveMarksLabel(row.marks || row.marka || row.challan_marka_name || row.marka_name) ||
          resolveMarksLabel(gridSibling?.marks || gridSibling?.marka || gridSibling?.challan_marka_name || gridSibling?.marka_name) ||
          defaultHeaderMarks;
        if (rowMarks) marksSet.add(rowMarks);

        const rawQty =
          row.quantity ??
          row.quantity_rcpt ??
          row.bales ??
          row.packets ??
          gridSibling?.quantity ??
          gridSibling?.quantity_rcpt;
        const parsedQty =
          rawQty !== null && rawQty !== undefined && String(rawQty).trim() !== ''
            ? Number(rawQty)
            : 0;
        if (Number.isFinite(parsedQty) && parsedQty > 0) {
          totalQuantitySum += parsedQty;
        }

        const rowUnit =
          cleanString(
            row.unit || row.unit_name || gridSibling?.unit || gridSibling?.unit_name || defaultHeaderUnit
          ).toUpperCase();
        if (rowUnit) unitSet.add(rowUnit);

        const rowGrade =
          resolveStockGrade(
            row.stock_grade_name ||
              gridSibling?.stock_grade_name ||
              row.arrival_grade ||
              row.receipt_grade_name ||
              row.grade_name ||
              row.stock_grade_code ||
              gridSibling?.arrival_grade
          ) || resolveStockGrade(insp.grade || poMeta?.grade);
        if (rowGrade) gradeSet.add(rowGrade);

        const rawFinalWt =
          Number(row.final_receipt_wt) > 0
            ? row.final_receipt_wt
            : Number(gridSibling?.final_receipt_wt) > 0
              ? gridSibling.final_receipt_wt
              : Number(row.reduced_weight) > 0
                ? row.reduced_weight
                : Number(row.receipt_gross_wt) > 0
                  ? row.receipt_gross_wt
                  : Number(row.challan_gross_wt || row.weight_mt || row.weight || 0);

        const finalWtMt = Number(toMtSafe(rawFinalWt).toFixed(3));
        totalFinalWtMt += finalWtMt;
        if (rowGrade && finalWtMt > 0) {
          wtByGrade.set(rowGrade, (wtByGrade.get(rowGrade) || 0) + finalWtMt);
        }

        // Insp. Moisture Read (%) Avg
        const iMin = toPositiveNum(
          row.insp_read_min ?? row.insp_moisture_min ?? gridSibling?.insp_read_min ?? gridSibling?.insp_moisture_min
        );
        const iMax = toPositiveNum(
          row.insp_read_max ?? row.insp_moisture_max ?? gridSibling?.insp_read_max ?? gridSibling?.insp_moisture_max
        );
        const iAvgDirect = toPositiveNum(
          row.insp_read_avg ?? row.insp_moisture_avg ?? gridSibling?.insp_read_avg ?? gridSibling?.insp_moisture_avg
        );
        const inspVal =
          iAvgDirect !== null
            ? iAvgDirect
            : iMin !== null && iMax !== null
              ? (iMin + iMax) / 2
              : iMin ?? iMax;
        if (inspVal !== null && inspVal > 0) inspReadings.push(inspVal);

        // Lorry Moisture Read (%) Avg (Spike Reading)
        const lMin = toPositiveNum(
          row.lorry_read_min ?? row.lorry_moisture_min ?? gridSibling?.lorry_read_min ?? gridSibling?.lorry_moisture_min
        );
        const lMax = toPositiveNum(
          row.lorry_read_max ?? row.lorry_moisture_max ?? gridSibling?.lorry_read_max ?? gridSibling?.lorry_moisture_max
        );
        const lAvgDirect = toPositiveNum(
          row.lorry_read_avg ?? row.lorry_moisture_avg ?? gridSibling?.lorry_read_avg ?? gridSibling?.lorry_moisture_avg
        );
        const spikeVal =
          lAvgDirect !== null
            ? lAvgDirect
            : lMin !== null && lMax !== null
              ? (lMin + lMax) / 2
              : lMin ?? lMax;
        if (spikeVal !== null && spikeVal > 0) spikeReadings.push(spikeVal);

        // Claim Moisture %
        const rowClaim = toPositiveNum(
          row.claim_moisture ?? row.moisture_claim ?? gridSibling?.claim_moisture ?? gridSibling?.moisture_claim
        );
        if (rowClaim !== null && rowClaim > 0) claimMoistures.push(rowClaim);
      });
    }

    if (totalFinalWtMt <= 0) {
      totalFinalWtMt = Number(
        toMtSafe(
          insp.final_receipt_wt ||
            insp.total_final_receipt_wt ||
            insp.reduced_weight ||
            insp.receipt_gross_wt ||
            insp.challan_gross_wt ||
            0
        ).toFixed(3)
      );
      const fallbackGrade = resolveStockGrade(insp.grade || insp.quality || poMeta?.grade);
      if (fallbackGrade) {
        gradeSet.add(fallbackGrade);
        if (totalFinalWtMt > 0) wtByGrade.set(fallbackGrade, totalFinalWtMt);
      }
    } else {
      totalFinalWtMt = Number(totalFinalWtMt.toFixed(3));
    }

    if (areaSet.size === 0 && defaultHeaderArea) areaSet.add(defaultHeaderArea);
    if (agencySet.size === 0 && defaultHeaderAgency) agencySet.add(defaultHeaderAgency);

    if (inspReadings.length === 0) {
      const headerInsp = toPositiveNum(insp.insp_read_avg ?? insp.insp_moisture_avg);
      if (headerInsp !== null) inspReadings.push(headerInsp);
    }
    if (spikeReadings.length === 0) {
      const headerSpike = toPositiveNum(insp.lorry_read_avg ?? insp.lorry_moisture_avg);
      if (headerSpike !== null) spikeReadings.push(headerSpike);
    }
    if (claimMoistures.length === 0) {
      const headerClaim = toPositiveNum(insp.claim_moisture ?? insp.moisture_claim);
      if (headerClaim !== null) claimMoistures.push(headerClaim);
    }

    const inspReading =
      inspReadings.length > 0
        ? Number((inspReadings.reduce((s, v) => s + v, 0) / inspReadings.length).toFixed(2))
        : null;
    const spikeReading =
      spikeReadings.length > 0
        ? Number((spikeReadings.reduce((s, v) => s + v, 0) / spikeReadings.length).toFixed(2))
        : null;
    const claimMoisture =
      claimMoistures.length > 0
        ? Number((claimMoistures.reduce((s, v) => s + v, 0) / claimMoistures.length).toFixed(2))
        : null;

    // REPORT column: Final Receipt Wt. (Claim) percentage per Stock Grade Name rounded to nearest 10% (e.g. "TD6 40%, TD7 60%")
    let reportBreakdown = '—';
    if (totalFinalWtMt > 0 && wtByGrade.size > 0) {
      const gradeEntries = Array.from(wtByGrade.entries()).map(([grade, value]) => ({
        grade,
        value
      }));
      reportBreakdown = formatRoundedGradeComposition(gradeEntries, { omitZero: true });
    }

    // HABI JABI column: CT FOR HABIJABI / CHATTA / ROPE (QTL) from DEDUCTION DETAILS & PENALTIES
    const dedRows = deductionsByMr.get(mk) || deductionsByMr.get(mrNorm) || [];
    let habiJabiSum = 0;
    dedRows.forEach((dr: any) => {
      const dtype = String(dr?.deduction_type || '').trim();
      if (HABI_JABI_REGEX.test(dtype)) {
        const qty = Number(dr?.deduction_qty || 0);
        if (Number.isFinite(qty) && qty > 0) habiJabiSum += qty;
      }
    });
    if (habiJabiSum <= 0 && HABI_JABI_REGEX.test(String(insp.deduction_type || ''))) {
      const hdrQty = Number(insp.deduction_qty || 0);
      if (Number.isFinite(hdrQty) && hdrQty > 0) habiJabiSum = hdrQty;
    }
    const habiJabiQtl = habiJabiSum > 0 ? Number(habiJabiSum.toFixed(2)) : null;

    const uniqueAreas = Array.from(areaSet);
    const uniqueAgencies = Array.from(agencySet);
    const uniqueMarks = Array.from(marksSet);
    const uniqueUnits = Array.from(unitSet);
    const uniqueGrades = Array.from(gradeSet);
    const areaDisplay = uniqueAreas.length > 0 ? uniqueAreas.join(', ') : '—';
    const agencyDisplay = uniqueAgencies.length > 0 ? uniqueAgencies.join(', ') : '—';
    const marksDisplay = uniqueMarks.length > 0 ? uniqueMarks.join(', ') : '—';
    const unitDisplay = uniqueUnits.length > 0 ? uniqueUnits.join(', ') : '—';
    const quantity = totalQuantitySum > 0 ? Number(totalQuantitySum.toFixed(2)) : null;
    const gradeDisplay = uniqueGrades.length > 0 ? uniqueGrades.join(', ') : '—';

    const effectiveDate = arrivalDate || mrDate;
    const month = getYearMonth(effectiveDate);
    const financialYear = getFinancialYear(effectiveDate);

    const searchBlob = [
      mrNoDisplay,
      arrivalDateDisplay,
      mrDateDisplay,
      lorryNo,
      areaDisplay,
      agencyDisplay,
      marksDisplay,
      unitDisplay,
      gradeDisplay,
      sellerName,
      masterBroker,
      reportBreakdown,
      poNo
    ]
      .filter(Boolean)
      .join(' ')
      .toUpperCase();

    rows.push({
      mrKey: mk,
      mrNoRaw,
      mrNoDisplay,
      mrNumericSort,
      arrivalDate,
      arrivalDateDisplay,
      mrDate,
      mrDateDisplay,
      lorryNo,
      areaDisplay,
      uniqueAreas,
      agencyDisplay,
      uniqueAgencies,
      marksDisplay,
      uniqueMarks,
      quantity,
      unitDisplay,
      gradeDisplay,
      uniqueGrades,
      sellerName,
      masterBroker,
      poNo: poNo || '—',
      reportBreakdown,
      inspReading,
      spikeReading,
      claimMoisture,
      habiJabiQtl,
      wtTons: totalFinalWtMt,
      month,
      financialYear,
      searchBlob
    });
  });

  // Default order: newest Arrival Date first, then MR No ascending within date
  return rows.sort((a, b) => {
    const da = a.arrivalDate || a.mrDate || '0000-00-00';
    const db = b.arrivalDate || b.mrDate || '0000-00-00';
    if (da !== db) return db.localeCompare(da);
    if (a.mrNumericSort !== b.mrNumericSort) return a.mrNumericSort - b.mrNumericSort;
    return a.mrNoDisplay.localeCompare(b.mrNoDisplay);
  });
}

export function extractArrCumInspFilterOptions(rows: ArrCumInspReportRow[]): ArrCumInspFilterOptions {
  const fySet = new Set<string>();
  const supplierSet = new Set<string>();
  const brokerSet = new Set<string>();
  const areaSet = new Set<string>();
  const gradeSet = new Set<string>();

  rows.forEach(r => {
    if (r.financialYear) fySet.add(r.financialYear);
    if (r.sellerName && r.sellerName !== '—') supplierSet.add(r.sellerName);
    if (r.masterBroker && r.masterBroker !== 'Direct') brokerSet.add(r.masterBroker);
    r.uniqueAreas.forEach(a => areaSet.add(a));
    r.uniqueGrades.forEach(g => gradeSet.add(g));
  });

  return {
    financialYears: Array.from(fySet).sort().reverse(),
    suppliers: Array.from(supplierSet).sort(),
    brokers: Array.from(brokerSet).sort(),
    areas: Array.from(areaSet).sort(),
    grades: Array.from(gradeSet).sort()
  };
}

export function filterAndSortArrCumInspRows(
  rows: ArrCumInspReportRow[],
  filters: ArrCumInspFilterCriteria
): ArrCumInspReportRow[] {
  const q = String(filters.searchQuery || '').trim().toUpperCase();
  const fyFilter = String(filters.financialYear || '').trim().toUpperCase();
  const mrFilter = String(filters.mrNo || '').trim().toUpperCase();
  const lorryFilter = String(filters.lorryNo || '').trim().toUpperCase();
  const supplierFilter = String(filters.supplier || '').trim().toUpperCase();
  const brokerFilter = String(filters.broker || '').trim().toUpperCase();
  const areaFilter = String(filters.area || '').trim().toUpperCase();
  const gradeFilter = String(filters.grade || '').trim().toUpperCase();
  const dateBy = filters.dateBy === 'mr' ? 'mr' : 'arrival';
  const dateFrom = normalizeToISODate(filters.dateFrom || '');
  const dateTo = normalizeToISODate(filters.dateTo || '');

  const filtered = rows.filter(r => {
    if (fyFilter && String(r.financialYear || '').toUpperCase() !== fyFilter) return false;

    if (dateFrom || dateTo) {
      const targetDate = dateBy === 'arrival' ? (r.arrivalDate || r.mrDate) : (r.mrDate || r.arrivalDate);
      if (!targetDate) return false;
      if (dateFrom && targetDate < dateFrom) return false;
      if (dateTo && targetDate > dateTo) return false;
    }

    if (mrFilter && !r.mrNoDisplay.toUpperCase().includes(mrFilter)) return false;
    if (lorryFilter && !r.lorryNo.toUpperCase().includes(lorryFilter)) return false;
    if (supplierFilter && r.sellerName.toUpperCase() !== supplierFilter) return false;
    if (brokerFilter && r.masterBroker.toUpperCase() !== brokerFilter) return false;
    if (areaFilter && !r.uniqueAreas.some(a => a.toUpperCase() === areaFilter)) return false;
    if (gradeFilter && !r.uniqueGrades.some(gr => gr.toUpperCase() === gradeFilter)) return false;
    if (q && !r.searchBlob.includes(q)) return false;

    return true;
  });

  const sortBy = filters.sortBy || 'date_desc';
  return filtered.slice().sort((a, b) => {
    if (sortBy === 'date_asc') {
      const da = a.arrivalDate || a.mrDate || '9999-99-99';
      const db = b.arrivalDate || b.mrDate || '9999-99-99';
      if (da !== db) return da.localeCompare(db);
      return a.mrNumericSort - b.mrNumericSort;
    }
    if (sortBy === 'mr_asc') {
      if (a.mrNumericSort !== b.mrNumericSort) return a.mrNumericSort - b.mrNumericSort;
      return a.mrNoDisplay.localeCompare(b.mrNoDisplay);
    }
    if (sortBy === 'mr_desc') {
      if (a.mrNumericSort !== b.mrNumericSort) return b.mrNumericSort - a.mrNumericSort;
      return b.mrNoDisplay.localeCompare(a.mrNoDisplay);
    }
    if (sortBy === 'insp_desc') {
      const va = a.inspReading ?? -1;
      const vb = b.inspReading ?? -1;
      if (vb !== va) return vb - va;
      return a.mrNumericSort - b.mrNumericSort;
    }
    if (sortBy === 'spike_desc') {
      const va = a.spikeReading ?? -1;
      const vb = b.spikeReading ?? -1;
      if (vb !== va) return vb - va;
      return a.mrNumericSort - b.mrNumericSort;
    }
    if (sortBy === 'wt_desc') {
      if (b.wtTons !== a.wtTons) return b.wtTons - a.wtTons;
      return a.mrNumericSort - b.mrNumericSort;
    }
    const da = a.arrivalDate || a.mrDate || '0000-00-00';
    const db = b.arrivalDate || b.mrDate || '0000-00-00';
    if (da !== db) return db.localeCompare(da);
    return a.mrNumericSort - b.mrNumericSort;
  });
}

export function calculateArrCumInspTotals(rows: ArrCumInspReportRow[]): ArrCumInspSummaryTotals {
  let totalQuantity = 0;
  let totalFinalWtMt = 0;
  let inspSum = 0;
  let inspCount = 0;
  let spikeSum = 0;
  let spikeCount = 0;
  let claimSum = 0;
  let claimCount = 0;
  let totalHabiJabiQtl = 0;

  rows.forEach(r => {
    if (r.quantity !== null && r.quantity > 0) {
      totalQuantity += r.quantity;
    }
    totalFinalWtMt += Number(r.wtTons) || 0;
    if (r.inspReading !== null && r.inspReading > 0) {
      inspSum += r.inspReading;
      inspCount++;
    }
    if (r.spikeReading !== null && r.spikeReading > 0) {
      spikeSum += r.spikeReading;
      spikeCount++;
    }
    if (r.claimMoisture !== null && r.claimMoisture > 0) {
      claimSum += r.claimMoisture;
      claimCount++;
    }
    if (r.habiJabiQtl !== null && r.habiJabiQtl > 0) {
      totalHabiJabiQtl += r.habiJabiQtl;
    }
  });

  return {
    totalMrs: rows.length,
    totalQuantity: Number(totalQuantity.toFixed(2)),
    totalFinalWtMt: Number(totalFinalWtMt.toFixed(3)),
    avgInspReading: inspCount > 0 ? Number((inspSum / inspCount).toFixed(2)) : null,
    avgSpikeReading: spikeCount > 0 ? Number((spikeSum / spikeCount).toFixed(2)) : null,
    avgClaimMoisture: claimCount > 0 ? Number((claimSum / claimCount).toFixed(2)) : null,
    totalHabiJabiQtl: Number(totalHabiJabiQtl.toFixed(2))
  };
}
