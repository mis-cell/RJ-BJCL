import {
  MoistureReportDetailLine,
  MoistureReportFilterCriteria,
  MoistureReportMrGroup
} from '../../types/systemReport.types';
import {
  formatDisplayDate,
  getFinancialYear,
  getYearMonth,
  isInvalidArea,
  normalizeToISODate
} from './systemReportSanitizers';
import { BrokerGroupRow, createBrokerGroupResolver } from './brokerGroupResolver';
import { extractFinalArrivalMrNo, extractInspectionMrNo } from '../../lib/mrNumberUtils';

export interface MoistureReportBuildInput {
  inspections: any[];
  inspectionDetails: any[];
  amad: any[];
  finals: any[];
  scps: any[];
  pos: any[];
  brokerGroupRows: BrokerGroupRow[];
  brokers: any[];
  suppliers: any[];
  areas: any[];
  grades: any[];
}

export interface MoistureReportSummaryTotals {
  totalMrs: number;
  totalLines: number;
  totalGrossWtMt: number;
  totalFinalWtMt: number;
  avgLorryMoisture: number | null;
  avgInspMoisture: number | null;
}

export interface MoistureReportFilterOptions {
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

export function buildMoistureReportMrGroups(input: MoistureReportBuildInput): MoistureReportMrGroup[] {
  const {
    inspections = [],
    inspectionDetails = [],
    amad = [],
    finals = [],
    scps = [],
    pos = [],
    brokerGroupRows = [],
    brokers = [],
    suppliers = [],
    areas = [],
    grades = []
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

  const gradeMap = new Map<string, string>();
  grades.forEach((g: any) => {
    const code = normKey(g.grade_code || g.code);
    const name = cleanString(g.grade_name || g.name);
    if (code && name) gradeMap.set(code, name.toUpperCase());
    if (name) gradeMap.set(name.toUpperCase(), name.toUpperCase());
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

  // Temporary Arrival lookup (for ARRIVAL NO. & Temporary Arrival Date)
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

  const resolveStockGrade = (raw: any): string => {
    const c = cleanString(raw);
    if (!c) return '';
    return gradeMap.get(c.toUpperCase()) || c.toUpperCase();
  };

  const groups: MoistureReportMrGroup[] = [];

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

    const arrivalNoDisplay =
      (
        tempNoCandidate ||
        cleanString(matchedAmad?.temporary_arrival_no) ||
        cleanString(matchedAmad?.amad_no) ||
        ''
      ).toUpperCase() || '—';

    // MR Date (never created_at)
    const mrDate = normalizeToISODate(
      cleanString(insp.mr_date) ||
        cleanString(insp.date) ||
        cleanString(insp.arrival_date) ||
        cleanString(matchedFa?.arrival_date) ||
        cleanString(matchedFa?.date) ||
        cleanString(insp.unloading_date)
    );
    const mrDateDisplay = mrDate ? formatDisplayDate(mrDate) : '—';

    // Authoritative Mill Inspection Arrival Date (never created_at)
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

    const supplierName = resolveSupplierDisplay(rawSupplierCand) || '—';

    const rawBrokerCand =
      cleanString(insp.broker_name) ||
      cleanString(insp.broker) ||
      cleanString(matchedFa?.broker) ||
      cleanString(matchedAmad?.broker) ||
      cleanString(poMeta?.broker);
    const resolvedBroker = resolveBrokerDisplay(rawBrokerCand);
    const masterBroker = brokerGroupResolver.hasGroups
      ? brokerGroupResolver.resolveBroker(resolvedBroker, supplierName === '—' ? '' : supplierName, 'Direct')
      : (resolvedBroker || 'Direct');

    const gridRows = parseGridArray(insp.grid_details || insp.details);
    const childRows = (detailsByMr.get(mk) || detailsByMr.get(mrNorm) || [])
      .slice()
      .sort((a: any, b: any) => (Number(a.srl_no) || 0) - (Number(b.srl_no) || 0));

    const sourceRows: any[] = childRows.length > 0 ? childRows : gridRows;
    const defaultHeaderArea = resolveAreaLabel(
      insp.arrival_area_name || insp.arrival_area || insp.area || matchedFa?.area || matchedAmad?.area || poMeta?.area
    );

    const detailLines: MoistureReportDetailLine[] = [];

    if (sourceRows.length > 0) {
      sourceRows.forEach((row: any, idx: number) => {
        if (!row || typeof row !== 'object') return;
        const gridSibling = childRows.length > 0 && gridRows[idx] ? gridRows[idx] : undefined;

        const rowArea =
          resolveAreaLabel(row.area || row.arrival_area || row.arrival_area_name) ||
          resolveAreaLabel(gridSibling?.area || gridSibling?.arrival_area) ||
          defaultHeaderArea ||
          '—';

        const rowGrade =
          resolveStockGrade(
            row.stock_grade_name ||
              row.arrival_grade ||
              row.receipt_grade_name ||
              row.grade_name ||
              row.stock_grade_code ||
              gridSibling?.stock_grade_name ||
              gridSibling?.arrival_grade
          ) ||
          resolveStockGrade(insp.grade || poMeta?.grade) ||
          '—';

        const rawGrossWt =
          Number(row.challan_gross_wt) > 0
            ? row.challan_gross_wt
            : Number(gridSibling?.challan_gross_wt) > 0
              ? gridSibling.challan_gross_wt
              : Number(row.receipt_gross_wt) > 0
                ? row.receipt_gross_wt
                : Number(row.gross_weight_batch) > 0
                  ? row.gross_weight_batch
                  : Number(row.weight_mt || row.weight || 0);

        const rawFinalWt =
          Number(row.final_receipt_wt) > 0
            ? row.final_receipt_wt
            : Number(gridSibling?.final_receipt_wt) > 0
              ? gridSibling.final_receipt_wt
              : Number(row.reduced_weight) > 0
                ? row.reduced_weight
                : Number(row.receipt_gross_wt) > 0
                  ? row.receipt_gross_wt
                  : rawGrossWt;

        const grossWtMt = Number(toMtSafe(rawGrossWt).toFixed(3));
        const finalWtMt = Number(toMtSafe(rawFinalWt).toFixed(3));

        // Lorry Moisture Read (%) Avg
        const lMin = toPositiveNum(
          row.lorry_read_min ?? row.lorry_moisture_min ?? gridSibling?.lorry_read_min ?? gridSibling?.lorry_moisture_min
        );
        const lMax = toPositiveNum(
          row.lorry_read_max ?? row.lorry_moisture_max ?? gridSibling?.lorry_read_max ?? gridSibling?.lorry_moisture_max
        );
        const lAvgDirect = toPositiveNum(
          row.lorry_read_avg ?? gridSibling?.lorry_read_avg ?? row.lorry_moisture_avg
        );
        const lorryAvgMoisture =
          lAvgDirect !== null
            ? Number(lAvgDirect.toFixed(2))
            : lMin !== null && lMax !== null
              ? Number(((lMin + lMax) / 2).toFixed(2))
              : lMin ?? lMax ?? null;

        // Insp. Moisture Read (%) Avg
        const iMin = toPositiveNum(
          row.insp_read_min ?? row.insp_moisture_min ?? gridSibling?.insp_read_min ?? gridSibling?.insp_moisture_min
        );
        const iMax = toPositiveNum(
          row.insp_read_max ?? row.insp_moisture_max ?? gridSibling?.insp_read_max ?? gridSibling?.insp_moisture_max
        );
        const iAvgDirect = toPositiveNum(
          row.insp_read_avg ?? gridSibling?.insp_read_avg ?? row.insp_moisture_avg
        );
        const inspAvgMoisture =
          iAvgDirect !== null
            ? Number(iAvgDirect.toFixed(2))
            : iMin !== null && iMax !== null
              ? Number(((iMin + iMax) / 2).toFixed(2))
              : iMin ?? iMax ?? toPositiveNum(row.moisture_act ?? row.actual_moisture ?? insp.actual_moisture);

        if (
          rowArea === '—' &&
          rowGrade === '—' &&
          grossWtMt <= 0 &&
          finalWtMt <= 0 &&
          lorryAvgMoisture === null &&
          inspAvgMoisture === null
        ) {
          return;
        }

        detailLines.push({
          srlNo: Number(row.srl_no) || idx + 1,
          area: rowArea,
          grade: rowGrade,
          grossWtMt,
          finalWtMt,
          lorryAvgMoisture: lorryAvgMoisture !== null ? Number(lorryAvgMoisture.toFixed(2)) : null,
          inspAvgMoisture: inspAvgMoisture !== null ? Number(inspAvgMoisture.toFixed(2)) : null
        });
      });
    }

    if (detailLines.length === 0) {
      const fallbackGross = Number(
        toMtSafe(
          insp.challan_gross_wt ||
            insp.total_challan_gross_wt ||
            insp.receipt_gross_wt ||
            insp.gross_weight ||
            0
        ).toFixed(3)
      );
      const fallbackFinal = Number(
        toMtSafe(
          insp.final_receipt_wt ||
            insp.total_final_receipt_wt ||
            insp.reduced_weight ||
            insp.receipt_gross_wt ||
            fallbackGross
        ).toFixed(3)
      );
      const fallbackInsp = toPositiveNum(insp.insp_read_avg ?? insp.actual_moisture);
      const fallbackLorry = toPositiveNum(insp.lorry_read_avg);

      detailLines.push({
        srlNo: 1,
        area: defaultHeaderArea || '—',
        grade: resolveStockGrade(insp.grade || insp.quality || poMeta?.grade) || '—',
        grossWtMt: fallbackGross,
        finalWtMt: fallbackFinal,
        lorryAvgMoisture: fallbackLorry !== null ? Number(fallbackLorry.toFixed(2)) : null,
        inspAvgMoisture: fallbackInsp !== null ? Number(fallbackInsp.toFixed(2)) : null
      });
    }

    const totalGrossWtMt = Number(
      detailLines.reduce((s, d) => s + (Number(d.grossWtMt) || 0), 0).toFixed(3)
    );
    const totalFinalWtMt = Number(
      detailLines.reduce((s, d) => s + (Number(d.finalWtMt) || 0), 0).toFixed(3)
    );

    const validLorry = detailLines.map(d => d.lorryAvgMoisture).filter((v): v is number => v !== null && v > 0);
    const validInsp = detailLines.map(d => d.inspAvgMoisture).filter((v): v is number => v !== null && v > 0);

    const avgLorryMoisture =
      validLorry.length > 0
        ? Number((validLorry.reduce((s, v) => s + v, 0) / validLorry.length).toFixed(2))
        : null;
    const avgInspMoisture =
      validInsp.length > 0
        ? Number((validInsp.reduce((s, v) => s + v, 0) / validInsp.length).toFixed(2))
        : null;

    const uniqueAreas = Array.from(new Set(detailLines.map(d => d.area).filter(a => a && a !== '—')));
    const uniqueGrades = Array.from(new Set(detailLines.map(d => d.grade).filter(g => g && g !== '—')));

    const effectiveDate = arrivalDate || mrDate;
    const month = getYearMonth(effectiveDate);
    const financialYear = getFinancialYear(effectiveDate);

    const searchBlob = [
      mrNoDisplay,
      mrDateDisplay,
      arrivalNoDisplay,
      arrivalDateDisplay,
      supplierName,
      masterBroker,
      poNo,
      ...uniqueAreas,
      ...uniqueGrades
    ]
      .filter(Boolean)
      .join(' ')
      .toUpperCase();

    groups.push({
      mrKey: mk,
      mrNoRaw,
      mrNoDisplay,
      mrNumericSort,
      mrDate,
      mrDateDisplay,
      arrivalNoDisplay,
      arrivalDate,
      arrivalDateDisplay,
      supplierName,
      masterBroker,
      poNo: poNo || '—',
      month,
      financialYear,
      uniqueAreas,
      uniqueGrades,
      details: detailLines,
      totalGrossWtMt,
      totalFinalWtMt,
      avgLorryMoisture,
      avgInspMoisture,
      searchBlob
    });
  });

  // Default chronological order: newest Arrival Date first, then MR No ascending within date
  return groups.sort((a, b) => {
    const da = a.arrivalDate || a.mrDate || '0000-00-00';
    const db = b.arrivalDate || b.mrDate || '0000-00-00';
    if (da !== db) return db.localeCompare(da);
    if (a.mrNumericSort !== b.mrNumericSort) return a.mrNumericSort - b.mrNumericSort;
    return a.mrNoDisplay.localeCompare(b.mrNoDisplay);
  });
}

export function extractMoistureFilterOptions(groups: MoistureReportMrGroup[]): MoistureReportFilterOptions {
  const fySet = new Set<string>();
  const supplierSet = new Set<string>();
  const brokerSet = new Set<string>();
  const areaSet = new Set<string>();
  const gradeSet = new Set<string>();

  groups.forEach(g => {
    if (g.financialYear) fySet.add(g.financialYear);
    if (g.supplierName && g.supplierName !== '—') supplierSet.add(g.supplierName);
    if (g.masterBroker && g.masterBroker !== 'Direct') brokerSet.add(g.masterBroker);
    g.uniqueAreas.forEach(a => areaSet.add(a));
    g.uniqueGrades.forEach(gr => gradeSet.add(gr));
  });

  return {
    financialYears: Array.from(fySet).sort().reverse(),
    suppliers: Array.from(supplierSet).sort(),
    brokers: Array.from(brokerSet).sort(),
    areas: Array.from(areaSet).sort(),
    grades: Array.from(gradeSet).sort()
  };
}

export function filterAndSortMoistureReportMrs(
  groups: MoistureReportMrGroup[],
  filters: MoistureReportFilterCriteria
): MoistureReportMrGroup[] {
  const q = String(filters.searchQuery || '').trim().toUpperCase();
  const fyFilter = String(filters.financialYear || '').trim().toUpperCase();
  const mrFilter = String(filters.mrNo || '').trim().toUpperCase();
  const arrFilter = String(filters.arrivalNo || '').trim().toUpperCase();
  const supplierFilter = String(filters.supplier || '').trim().toUpperCase();
  const brokerFilter = String(filters.broker || '').trim().toUpperCase();
  const areaFilter = String(filters.area || '').trim().toUpperCase();
  const gradeFilter = String(filters.grade || '').trim().toUpperCase();
  const dateBy = filters.dateBy === 'mr' ? 'mr' : 'arrival';
  const dateFrom = normalizeToISODate(filters.dateFrom || '');
  const dateTo = normalizeToISODate(filters.dateTo || '');

  const filtered = groups.filter(g => {
    if (fyFilter && String(g.financialYear || '').toUpperCase() !== fyFilter) return false;

    if (dateFrom || dateTo) {
      const targetDate = dateBy === 'arrival' ? (g.arrivalDate || g.mrDate) : (g.mrDate || g.arrivalDate);
      if (!targetDate) return false;
      if (dateFrom && targetDate < dateFrom) return false;
      if (dateTo && targetDate > dateTo) return false;
    }

    if (mrFilter && !g.mrNoDisplay.toUpperCase().includes(mrFilter)) return false;
    if (arrFilter && !g.arrivalNoDisplay.toUpperCase().includes(arrFilter)) return false;
    if (supplierFilter && g.supplierName.toUpperCase() !== supplierFilter) return false;
    if (brokerFilter && g.masterBroker.toUpperCase() !== brokerFilter) return false;
    if (areaFilter && !g.uniqueAreas.some(a => a.toUpperCase() === areaFilter)) return false;
    if (gradeFilter && !g.uniqueGrades.some(gr => gr.toUpperCase() === gradeFilter)) return false;
    if (q && !g.searchBlob.includes(q)) return false;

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
    if (sortBy === 'lorry_desc') {
      const va = a.avgLorryMoisture ?? -1;
      const vb = b.avgLorryMoisture ?? -1;
      if (vb !== va) return vb - va;
      return a.mrNumericSort - b.mrNumericSort;
    }
    if (sortBy === 'insp_desc') {
      const va = a.avgInspMoisture ?? -1;
      const vb = b.avgInspMoisture ?? -1;
      if (vb !== va) return vb - va;
      return a.mrNumericSort - b.mrNumericSort;
    }
    if (sortBy === 'wt_desc') {
      if (b.totalFinalWtMt !== a.totalFinalWtMt) return b.totalFinalWtMt - a.totalFinalWtMt;
      return a.mrNumericSort - b.mrNumericSort;
    }
    // default date_desc (Arrival Date descending, MR ascending within date)
    const da = a.arrivalDate || a.mrDate || '0000-00-00';
    const db = b.arrivalDate || b.mrDate || '0000-00-00';
    if (da !== db) return db.localeCompare(da);
    return a.mrNumericSort - b.mrNumericSort;
  });
}

export function calculateMoistureReportTotals(groups: MoistureReportMrGroup[]): MoistureReportSummaryTotals {
  let totalLines = 0;
  let totalGrossWtMt = 0;
  let totalFinalWtMt = 0;
  let lorrySum = 0;
  let lorryCount = 0;
  let inspSum = 0;
  let inspCount = 0;

  groups.forEach(g => {
    totalGrossWtMt += Number(g.totalGrossWtMt) || 0;
    totalFinalWtMt += Number(g.totalFinalWtMt) || 0;
    g.details.forEach(d => {
      totalLines++;
      if (d.lorryAvgMoisture !== null && d.lorryAvgMoisture > 0) {
        lorrySum += d.lorryAvgMoisture;
        lorryCount++;
      }
      if (d.inspAvgMoisture !== null && d.inspAvgMoisture > 0) {
        inspSum += d.inspAvgMoisture;
        inspCount++;
      }
    });
  });

  return {
    totalMrs: groups.length,
    totalLines,
    totalGrossWtMt: Number(totalGrossWtMt.toFixed(3)),
    totalFinalWtMt: Number(totalFinalWtMt.toFixed(3)),
    avgLorryMoisture: lorryCount > 0 ? Number((lorrySum / lorryCount).toFixed(2)) : null,
    avgInspMoisture: inspCount > 0 ? Number((inspSum / inspCount).toFixed(2)) : null
  };
}
