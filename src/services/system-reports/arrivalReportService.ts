import {
  ArrivalReportDetailLine,
  ArrivalReportFilterCriteria,
  ArrivalReportMrGroup
} from '../../types/systemReport.types';
import {
  formatCount,
  formatDisplayDate,
  getFinancialYear,
  getYearMonth,
  isInvalidAgency,
  normalizeToISODate
} from './systemReportSanitizers';
import { BrokerGroupRow, createBrokerGroupResolver, isDirectBrokerName } from './brokerGroupResolver';
import { extractFinalArrivalMrNo, extractInspectionMrNo } from '../../lib/mrNumberUtils';

export interface ArrivalReportBuildInput {
  inspections: any[];
  inspectionDetails: any[];
  amad: any[];
  finals: any[];
  scps: any[];
  pos: any[];
  brokerGroupRows: BrokerGroupRow[];
  brokers: any[];
  suppliers: any[];
  agencies: any[];
  grades: any[];
  markas: any[];
}

export interface ArrivalReportSummaryTotals {
  totalArrivals: number;
  totalLorries: number;
  totalWeightMt: number;
  totalBalesQty: number;
  looseWeightMt: number;
  unitTotals: Record<string, number>;
  grandTotalQtyDisplay: string;
}

export interface ArrivalReportFilterOptions {
  financialYears: string[];
  brokers: string[];
  suppliers: string[];
  agencies: string[];
  marks: string[];
  grades: string[];
  units: string[];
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

const cleanPoNumber = (...candidates: any[]): string => {
  for (const cand of candidates) {
    const s = cleanString(cand);
    if (!s) continue;
    const upper = s.toUpperCase();
    if (upper === 'DIRECT' || upper === 'PENDING P.O.' || upper === 'PENDING PO') continue;
    return s;
  }
  return '';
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

const formatArrivalNoDisplay = (rawMr: string): { display: string; numericSort: number } => {
  const clean = String(rawMr || '').trim().toUpperCase();
  if (!clean) return { display: '—', numericSort: Number.MAX_SAFE_INTEGER };
  const base = clean.split('/')[0];
  const trailingNum = base.match(/(\d+)$/);
  return {
    display: clean,
    numericSort: trailingNum ? parseInt(trailingNum[1], 10) : Number.MAX_SAFE_INTEGER
  };
};

const toMtSafe = (raw: any): number => {
  const n = Number(raw || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n >= 500) return n / 1000; // kg -> MT
  if (n > 50 && n < 500) return n / 10; // qtl -> MT
  return n; // already MT
};

const normalizePartyCompare = (s: string): string =>
  String(s || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

const isLooseUnit = (unit: string): boolean => String(unit || '').trim().toUpperCase() === 'LOOSE';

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

const formatSubtotalQuantityDisplay = (
  details: ArrivalReportDetailLine[],
  unitTotals: Record<string, number>
): string => {
  const unitsPresent = Array.from(new Set(details.map(d => d.unit).filter(Boolean)));
  if (unitsPresent.length === 0) return '0';

  if (unitsPresent.length === 1) {
    const u = unitsPresent[0];
    const sum = unitTotals[u] || 0;
    if (isLooseUnit(u)) {
      return sum > 0 ? formatCount(sum) : '0';
    }
    return formatCount(sum);
  }

  // Mixed units inside same MR: never sum incompatible units blindly
  const nonZeroUnits = unitsPresent.filter(u => (unitTotals[u] || 0) > 0);
  if (nonZeroUnits.length === 0) return '0';
  if (nonZeroUnits.length === 1) {
    return `${formatCount(unitTotals[nonZeroUnits[0]] || 0)} ${nonZeroUnits[0]}`;
  }
  return nonZeroUnits.map(u => `${formatCount(unitTotals[u] || 0)} ${u}`).join(' / ');
};

export function buildArrivalReportMrGroups(input: ArrivalReportBuildInput): ArrivalReportMrGroup[] {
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
    agencies = [],
    grades = [],
    markas = []
  } = input;

  // Lookup maps from master tables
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

  // PO metadata lookup (SCP + purchase_master)
  const poMetaMap = new Map<string, { broker: string; supplier: string; agency: string; grade: string }>();
  const registerPoMeta = (row: any) => {
    if (!row) return;
    const keys = [row.po_no, row.contract_po_no, row.sauda_no, row.ptf_no].map(normKey).filter(Boolean);
    if (keys.length === 0) return;
    const broker = cleanString(row.broker || row.broker_name);
    const supplier = cleanString(row.supplier || row.challan_supplier || row.party_name);
    const agRaw = cleanString(row.agency || row.agency_name);
    const agency = agRaw && !isInvalidAgency(agRaw) ? (agencyMap.get(agRaw.toUpperCase()) || agRaw.toUpperCase()) : '';
    const grade = cleanString(row.grade || row.quality);
    keys.forEach(k => {
      const prev = poMetaMap.get(k) || { broker: '', supplier: '', agency: '', grade: '' };
      poMetaMap.set(k, {
        broker: prev.broker || broker,
        supplier: prev.supplier || supplier,
        agency: prev.agency || agency,
        grade: prev.grade || grade
      });
    });
  };
  scps.forEach(registerPoMeta);
  pos.forEach(registerPoMeta);

  // Temporary Arrival lookup (primary authoritative source for Temporary Arrival Date)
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

  // Final Arrival lookup (links MR -> temporary_arrival_no & stores temporary_arrival_date)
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

  // Child inspection details indexed by canonical MR key
  const detailsByMr = new Map<string, any[]>();
  inspectionDetails.forEach((d: any) => {
    const mk = canonicalMrKey(d?.mr_no || d?.arrival_no) || normKey(d?.mr_no || d?.arrival_no);
    if (!mk) return;
    const list = detailsByMr.get(mk) || [];
    list.push(d);
    detailsByMr.set(mk, list);
  });

  // Deduplicate Mill Inspection headers strictly per unique MR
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
        po_no: cleanPoNumber(winner.po_no, winner.mill_po_no, fallback.po_no, fallback.mill_po_no),
        lorry_number: cleanString(winner.lorry_number) || cleanString(fallback.lorry_number),
        broker_name: cleanString(winner.broker_name) || cleanString(fallback.broker_name),
        supplier_name: cleanString(winner.supplier_name) || cleanString(fallback.supplier_name),
        remarks: cleanString(winner.remarks) || cleanString(fallback.remarks),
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

  const resolveAgencyLabel = (raw: any): string => {
    const c = cleanString(raw);
    if (!c || isInvalidAgency(c)) return '';
    return agencyMap.get(c.toUpperCase()) || c.toUpperCase();
  };

  const resolveMarksLabel = (raw: any): string => {
    const c = cleanString(raw);
    if (!c) return '';
    return markaMap.get(c.toUpperCase()) || c.toUpperCase();
  };

  const resolveStockGrade = (raw: any): string => {
    const c = cleanString(raw);
    if (!c) return '';
    return gradeMap.get(c.toUpperCase()) || c.toUpperCase();
  };

  const groups: ArrivalReportMrGroup[] = [];

  dedupedMasters.forEach((insp: any, mk: string) => {
    const mrNoRaw = String(insp.mr_no || insp.arrival_no || '').trim().toUpperCase();
    if (!mrNoRaw || SENTINEL_UPPER.has(mrNoRaw)) return;

    const mrNorm = normKey(mrNoRaw);
    const arrNorm = normKey(insp.arrival_no);

    const matchedFa =
      finalByToken.get(mk) ||
      finalByToken.get(mrNorm) ||
      (arrNorm ? finalByToken.get(arrNorm) : undefined);

    const canonicalMrNo = extractInspectionMrNo(insp) || extractFinalArrivalMrNo(matchedFa);
    const { display: arrivalNoDisplay, numericSort: mrNumericSort } = formatArrivalNoDisplay(canonicalMrNo || mrNoRaw);

    const arrCandidates = [
      cleanString(matchedFa?.temporary_arrival_no),
      cleanString(matchedFa?.amad_no),
      cleanString(matchedFa?.temp_arrival_no),
      cleanString(insp.temporary_arrival_no),
      cleanString(insp.arrival_no)
    ];
    const tempNoBeforeAmad =
      arrCandidates.find(c => c && c.toUpperCase() !== mrNoRaw && !c.toUpperCase().startsWith('MR')) ||
      arrCandidates.find(c => c && c.toUpperCase() !== mrNoRaw) ||
      '';

    const matchedAmad =
      (tempNoBeforeAmad ? amadByToken.get(normKey(tempNoBeforeAmad)) : undefined) ||
      (arrNorm ? amadByToken.get(arrNorm) : undefined) ||
      amadByToken.get(mrNorm) ||
      amadByToken.get(mk);

    const tempNoCandidate = (
      tempNoBeforeAmad ||
      cleanString(matchedAmad?.temporary_arrival_no) ||
      cleanString(matchedAmad?.amad_no) ||
      ''
    ).toUpperCase();

    // AUTHORITATIVE MILL INSPECTION ARRIVAL DATE (never record created_at / modified_at)
    const rawTempArrivalDate =
      cleanString(insp.arrival_date) ||
      cleanString(insp.mr_date) ||
      cleanString(insp.date) ||
      cleanString(matchedFa?.arrival_date) ||
      cleanString(matchedFa?.temporary_arrival_date) ||
      cleanString(matchedFa?.date) ||
      cleanString(matchedAmad?.date) ||
      cleanString(matchedAmad?.temporary_arrival_date) ||
      cleanString(matchedAmad?.arrival_date) ||
      cleanString(matchedAmad?.amad_date);

    const tempArrivalDate = normalizeToISODate(rawTempArrivalDate);
    const tempArrivalDateDisplay = tempArrivalDate ? formatDisplayDate(tempArrivalDate) : '—';
    const millInspectionDate = normalizeToISODate(
      insp.arrival_date || insp.mr_date || insp.date || insp.unloading_date || tempArrivalDate
    );

    const poNo = cleanPoNumber(
      insp.po_no,
      insp.mill_po_no,
      insp.contract_po_no,
      insp.sauda_no,
      matchedFa?.po_no,
      matchedAmad?.po_no
    );
    const poMeta = poNo ? poMetaMap.get(normKey(poNo)) : undefined;

    const lorryNo =
      cleanString(
        insp.lorry_number ||
          insp.lorry_no ||
          insp.vehicle_no ||
          matchedFa?.lorry_number ||
          matchedFa?.lorry_no ||
          matchedAmad?.lorry_number ||
          matchedAmad?.lorry_no
      ).toUpperCase() || '—';

    // Broker & Supplier conditional formatting (§7.4)
    const rawBrokerCand =
      cleanString(insp.broker_name) ||
      cleanString(insp.broker) ||
      cleanString(matchedFa?.broker) ||
      cleanString(matchedAmad?.broker) ||
      cleanString(poMeta?.broker);

    const rawSupplierCand =
      cleanString(insp.supplier_name) ||
      cleanString(insp.supplier) ||
      cleanString(insp.party_name) ||
      cleanString(insp.challan_supplier) ||
      cleanString(matchedFa?.supplier) ||
      cleanString(matchedFa?.challan_supplier) ||
      cleanString(matchedAmad?.supplier) ||
      cleanString(matchedAmad?.challan_supplier) ||
      cleanString(poMeta?.supplier);

    const resolvedSupplier = resolveSupplierDisplay(rawSupplierCand);
    const resolvedBrokerRaw = resolveBrokerDisplay(rawBrokerCand);
    const effectiveBrokerName =
      resolvedBrokerRaw && !isDirectBrokerName(resolvedBrokerRaw)
        ? resolvedBrokerRaw
        : '';

    const brokerSupplierLines: string[] = [];
    if (effectiveBrokerName && resolvedSupplier) {
      if (normalizePartyCompare(effectiveBrokerName) === normalizePartyCompare(resolvedSupplier)) {
        brokerSupplierLines.push(effectiveBrokerName);
      } else {
        brokerSupplierLines.push(effectiveBrokerName, resolvedSupplier);
      }
    } else if (effectiveBrokerName) {
      brokerSupplierLines.push(effectiveBrokerName);
    } else if (resolvedSupplier) {
      brokerSupplierLines.push(resolvedSupplier);
    } else if (resolvedBrokerRaw) {
      brokerSupplierLines.push(resolvedBrokerRaw);
    }

    // Master Broker resolution via broker_gropu for group-wise filtering
    const individualBroker = resolvedBrokerRaw || (resolvedSupplier ? 'Direct' : '');
    const masterBroker = brokerGroupResolver.hasGroups
      ? brokerGroupResolver.resolveBroker(effectiveBrokerName || resolvedBrokerRaw, resolvedSupplier, resolvedSupplier ? 'Direct' : 'Direct')
      : (effectiveBrokerName || resolvedSupplier || 'Direct');

    // Extract detail lines cleanly (child table rows enriched by grid_details, or grid_details, or master fallback)
    const gridRows = parseGridArray(insp.grid_details || insp.details);
    const childRows = (detailsByMr.get(mk) || detailsByMr.get(mrNorm) || [])
      .slice()
      .sort((a: any, b: any) => (Number(a.srl_no) || 0) - (Number(b.srl_no) || 0));

    const sourceRows: any[] = childRows.length > 0 ? childRows : gridRows;
    const defaultHeaderUnit = cleanString(insp.unit_name || insp.unit || matchedAmad?.unit_name || matchedFa?.unit_name || 'BALES').toUpperCase();
    const defaultHeaderAgency = resolveAgencyLabel(insp.agency || insp.agency_name || matchedFa?.agency_name || matchedAmad?.agency_name || poMeta?.agency);

    const detailLines: ArrivalReportDetailLine[] = [];

    if (sourceRows.length > 0) {
      sourceRows.forEach((row: any, idx: number) => {
        if (!row || typeof row !== 'object') return;
        const gridSibling = childRows.length > 0 && gridRows[idx] ? gridRows[idx] : undefined;

        const rowUnit = cleanString(
          row.unit || row.unit_name || gridSibling?.unit || gridSibling?.unit_name || defaultHeaderUnit
        ).toUpperCase() || 'BALES';

        const rawWt =
          Number(row.final_receipt_wt) > 0
            ? row.final_receipt_wt
            : Number(gridSibling?.final_receipt_wt) > 0
              ? gridSibling.final_receipt_wt
              : Number(row.reduced_weight) > 0
                ? row.reduced_weight
                : Number(row.netto_pnto) > 0
                  ? row.netto_pnto
                  : Number(row.receipt_gross_wt) > 0
                    ? row.receipt_gross_wt
                    : Number(row.challan_gross_wt) > 0
                      ? row.challan_gross_wt
                      : Number(row.weight_mt || row.weight || 0);

        const finalReceiptWtMt = Number(toMtSafe(rawWt).toFixed(3));

        const rawQtyCandidate =
          row.quantity ??
          row.quantity_rcpt ??
          row.bales ??
          row.packets ??
          gridSibling?.quantity ??
          gridSibling?.quantity_rcpt;

        const parsedQty =
          rawQtyCandidate !== null && rawQtyCandidate !== undefined && String(rawQtyCandidate).trim() !== ''
            ? Number(rawQtyCandidate)
            : null;
        const quantity =
          parsedQty !== null && Number.isFinite(parsedQty)
            ? parsedQty
            : (isLooseUnit(rowUnit) ? 0 : 0);

        const rowAgency =
          resolveAgencyLabel(row.agency || row.agency_name || row.agency_code) ||
          resolveAgencyLabel(gridSibling?.agency || gridSibling?.agency_name) ||
          defaultHeaderAgency;

        const rowMarks =
          resolveMarksLabel(row.marks || row.marka || row.challan_marka_name || row.marka_name) ||
          resolveMarksLabel(gridSibling?.marks || gridSibling?.marka) ||
          resolveMarksLabel(insp.marks || insp.marka);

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
          resolveStockGrade(insp.grade || poMeta?.grade);

        const arrivalGrade =
          resolveStockGrade(row.arrival_grade || row.challan_grade_name || rowGrade) || rowGrade;

        // Skip completely empty placeholder trailing rows
        if (!rowGrade && !rowMarks && finalReceiptWtMt <= 0 && (!quantity || quantity <= 0)) {
          return;
        }

        detailLines.push({
          srlNo: Number(row.srl_no) || idx + 1,
          agency: rowAgency,
          marks: rowMarks || '—',
          stockGradeName: rowGrade || '—',
          arrivalGrade: arrivalGrade || '—',
          finalReceiptWtMt,
          quantity: isLooseUnit(rowUnit) && (parsedQty === null || !Number.isFinite(parsedQty)) ? null : quantity,
          unit: rowUnit
        });
      });
    }

    if (detailLines.length === 0) {
      const fallbackWt = Number(
        toMtSafe(
          insp.final_receipt_wt ||
            insp.total_final_receipt_wt ||
            insp.reduced_weight ||
            insp.receipt_gross_wt ||
            insp.challan_gross_wt ||
            insp.net_weight ||
            insp.gross_weight ||
            0
        ).toFixed(3)
      );
      const fallbackQty = insp.quantity !== undefined && insp.quantity !== null && String(insp.quantity).trim() !== ''
        ? Number(insp.quantity)
        : 0;
      detailLines.push({
        srlNo: 1,
        agency: defaultHeaderAgency,
        marks: resolveMarksLabel(insp.marks || insp.marka) || '—',
        stockGradeName: resolveStockGrade(insp.grade || insp.quality || poMeta?.grade) || '—',
        arrivalGrade: resolveStockGrade(insp.arrival_grade || insp.grade || poMeta?.grade) || '—',
        finalReceiptWtMt: fallbackWt,
        quantity: Number.isFinite(fallbackQty) ? fallbackQty : 0,
        unit: defaultHeaderUnit || 'BALES'
      });
    }

    // Agency grouping check per MR (§7.5 & §18)
    const nonEmptyAgencies = Array.from(new Set(detailLines.map(d => d.agency).filter(Boolean)));
    const hasCommonAgency = nonEmptyAgencies.length <= 1;
    const commonAgency = nonEmptyAgencies.length === 1 ? nonEmptyAgencies[0] : (nonEmptyAgencies.length === 0 ? '—' : '');

    // Subtotals per MR
    const totalWeightMt = Number(
      detailLines.reduce((sum, d) => sum + (Number(d.finalReceiptWtMt) || 0), 0).toFixed(3)
    );
    const unitTotals: Record<string, number> = {};
    let totalBalesQty = 0;
    let looseWeightMt = 0;

    detailLines.forEach(d => {
      const u = d.unit || 'BALES';
      const q = Number(d.quantity || 0);
      unitTotals[u] = (unitTotals[u] || 0) + (Number.isFinite(q) ? q : 0);
      if (u === 'BALES') {
        totalBalesQty += Number.isFinite(q) ? q : 0;
      }
      if (isLooseUnit(u)) {
        looseWeightMt = Number((looseWeightMt + (Number(d.finalReceiptWtMt) || 0)).toFixed(3));
      }
    });

    const subtotalQtyDisplay = formatSubtotalQuantityDisplay(detailLines, unitTotals);

    const remarks =
      cleanString(insp.remarks) ||
      cleanString(insp.arrival_remarks) ||
      cleanString(matchedFa?.remarks) ||
      cleanString(matchedAmad?.remarks);

    const uniqueMarks = Array.from(new Set(detailLines.map(d => d.marks).filter(m => m && m !== '—')));
    const uniqueGrades = Array.from(new Set(detailLines.map(d => d.stockGradeName).filter(g => g && g !== '—')));
    const uniqueUnits = Array.from(new Set(detailLines.map(d => d.unit).filter(Boolean)));

    const month = getYearMonth(tempArrivalDate || millInspectionDate);
    const financialYear = getFinancialYear(tempArrivalDate || millInspectionDate);

    const searchBlob = [
      arrivalNoDisplay,
      mrNoRaw,
      tempNoCandidate,
      lorryNo,
      tempArrivalDateDisplay,
      poNo,
      effectiveBrokerName,
      resolvedSupplier,
      masterBroker,
      ...nonEmptyAgencies,
      ...uniqueMarks,
      ...uniqueGrades,
      ...uniqueUnits,
      remarks
    ]
      .filter(Boolean)
      .join(' ')
      .toUpperCase();

    groups.push({
      mrKey: mk,
      mrNoRaw,
      arrivalNoDisplay,
      mrNumericSort,
      lorryNo,
      tempArrivalDate,
      tempArrivalDateDisplay,
      tempArrivalNo: tempNoCandidate || undefined,
      millInspectionDate,
      month,
      financialYear,
      poNo: poNo || '—',
      masterBroker,
      individualBroker,
      brokerName: effectiveBrokerName,
      supplierName: resolvedSupplier,
      brokerSupplierLines,
      hasCommonAgency,
      commonAgency,
      uniqueAgencies: nonEmptyAgencies,
      uniqueMarks,
      uniqueGrades,
      uniqueUnits,
      details: detailLines,
      totalWeightMt,
      totalBalesQty,
      looseWeightMt,
      unitTotals,
      subtotalQtyDisplay,
      remarks,
      searchBlob
    });
  });

  // Default deterministic sort: Arrival Date descending, then MR No ascending within date (matching Mill Inspection)
  return groups.sort((a, b) => {
    const da = a.tempArrivalDate || '0000-00-00';
    const db = b.tempArrivalDate || '0000-00-00';
    if (da !== db) return db.localeCompare(da);
    if (a.mrNumericSort !== b.mrNumericSort) return a.mrNumericSort - b.mrNumericSort;
    return a.arrivalNoDisplay.localeCompare(b.arrivalNoDisplay);
  });
}

export function extractArrivalFilterOptions(groups: ArrivalReportMrGroup[]): ArrivalReportFilterOptions {
  const fySet = new Set<string>();
  const brokerSet = new Set<string>();
  const supplierSet = new Set<string>();
  const agencySet = new Set<string>();
  const marksSet = new Set<string>();
  const gradeSet = new Set<string>();
  const unitSet = new Set<string>();

  groups.forEach(g => {
    if (g.financialYear) fySet.add(g.financialYear);
    if (g.masterBroker && g.masterBroker !== 'Direct') brokerSet.add(g.masterBroker);
    if (g.supplierName) supplierSet.add(g.supplierName);
    g.uniqueAgencies.forEach(a => agencySet.add(a));
    g.uniqueMarks.forEach(m => marksSet.add(m));
    g.uniqueGrades.forEach(gr => gradeSet.add(gr));
    g.uniqueUnits.forEach(u => unitSet.add(u));
  });

  return {
    financialYears: Array.from(fySet).sort().reverse(),
    brokers: Array.from(brokerSet).sort(),
    suppliers: Array.from(supplierSet).sort(),
    agencies: Array.from(agencySet).sort(),
    marks: Array.from(marksSet).sort(),
    grades: Array.from(gradeSet).sort(),
    units: Array.from(unitSet).sort()
  };
}

export function filterAndSortArrivalReportMrs(
  groups: ArrivalReportMrGroup[],
  filters: ArrivalReportFilterCriteria
): ArrivalReportMrGroup[] {
  const q = String(filters.searchQuery || '').trim().toUpperCase();
  const mrFilter = String(filters.mrNo || '').trim().toUpperCase();
  const lorryFilter = String(filters.lorryNo || '').trim().toUpperCase();
  const poFilter = String(filters.poNo || '').trim().toUpperCase();
  const brokerFilter = String(filters.broker || '').trim().toUpperCase();
  const supplierFilter = String(filters.supplier || '').trim().toUpperCase();
  const agencyFilter = String(filters.agency || '').trim().toUpperCase();
  const marksFilter = String(filters.marks || '').trim().toUpperCase();
  const gradeFilter = String(filters.grade || '').trim().toUpperCase();
  const unitFilter = String(filters.unit || '').trim().toUpperCase();
  const fyFilter = String(filters.financialYear || '').trim().toUpperCase();
  const dateFrom = normalizeToISODate(filters.dateFrom || '');
  const dateTo = normalizeToISODate(filters.dateTo || '');

  const filtered = groups.filter(g => {
    if (fyFilter && String(g.financialYear || '').toUpperCase() !== fyFilter) return false;

    // Strict inclusive filtering on Temporary Arrival Date
    if (dateFrom || dateTo) {
      if (!g.tempArrivalDate) return false;
      if (dateFrom && g.tempArrivalDate < dateFrom) return false;
      if (dateTo && g.tempArrivalDate > dateTo) return false;
    }

    if (mrFilter) {
      const m1 = g.arrivalNoDisplay.toUpperCase();
      const m2 = g.mrNoRaw.toUpperCase();
      const m3 = String(g.tempArrivalNo || '').toUpperCase();
      if (!m1.includes(mrFilter) && !m2.includes(mrFilter) && !m3.includes(mrFilter)) return false;
    }

    if (lorryFilter && !g.lorryNo.toUpperCase().includes(lorryFilter)) return false;

    if (poFilter && !g.poNo.toUpperCase().includes(poFilter)) return false;

    if (brokerFilter) {
      const matchMaster = g.masterBroker.toUpperCase() === brokerFilter;
      const matchInd = g.individualBroker.toUpperCase() === brokerFilter;
      const matchDisp = g.brokerName.toUpperCase() === brokerFilter;
      if (!matchMaster && !matchInd && !matchDisp) return false;
    }

    if (supplierFilter && g.supplierName.toUpperCase() !== supplierFilter) return false;

    if (agencyFilter && !g.uniqueAgencies.some(a => a.toUpperCase() === agencyFilter)) return false;

    if (marksFilter && !g.uniqueMarks.some(m => m.toUpperCase().includes(marksFilter))) return false;

    if (gradeFilter && !g.uniqueGrades.some(gr => gr.toUpperCase() === gradeFilter)) return false;

    if (unitFilter && !g.uniqueUnits.some(u => u.toUpperCase() === unitFilter)) return false;

    if (q && !g.searchBlob.includes(q)) return false;

    return true;
  });

  const sortBy = filters.sortBy || 'date_desc';
  return filtered.slice().sort((a, b) => {
    if (sortBy === 'date_asc') {
      const da = a.tempArrivalDate || '9999-99-99';
      const db = b.tempArrivalDate || '9999-99-99';
      if (da !== db) return da.localeCompare(db);
      if (a.mrNumericSort !== b.mrNumericSort) return a.mrNumericSort - b.mrNumericSort;
      return a.arrivalNoDisplay.localeCompare(b.arrivalNoDisplay);
    }
    if (sortBy === 'mr_asc') {
      if (a.mrNumericSort !== b.mrNumericSort) return a.mrNumericSort - b.mrNumericSort;
      return a.arrivalNoDisplay.localeCompare(b.arrivalNoDisplay);
    }
    if (sortBy === 'mr_desc') {
      if (a.mrNumericSort !== b.mrNumericSort) return b.mrNumericSort - a.mrNumericSort;
      return b.arrivalNoDisplay.localeCompare(a.arrivalNoDisplay);
    }
    if (sortBy === 'wt_desc') {
      if (b.totalWeightMt !== a.totalWeightMt) return b.totalWeightMt - a.totalWeightMt;
      return a.mrNumericSort - b.mrNumericSort;
    }
    // default 'date_desc': latest Arrival Date first, MR ascending within date
    const da = a.tempArrivalDate || '0000-00-00';
    const db = b.tempArrivalDate || '0000-00-00';
    if (da !== db) return db.localeCompare(da);
    if (a.mrNumericSort !== b.mrNumericSort) return a.mrNumericSort - b.mrNumericSort;
    return a.arrivalNoDisplay.localeCompare(b.arrivalNoDisplay);
  });
}

export function calculateArrivalReportTotals(groups: ArrivalReportMrGroup[]): ArrivalReportSummaryTotals {
  const uniqueLorries = new Set<string>();
  let totalWeightMt = 0;
  let totalBalesQty = 0;
  let looseWeightMt = 0;
  const unitTotals: Record<string, number> = {};

  groups.forEach(g => {
    if (g.lorryNo && g.lorryNo !== '—') {
      uniqueLorries.add(g.lorryNo.replace(/[\s.-]+/g, '').toUpperCase());
    }
    totalWeightMt += Number(g.totalWeightMt) || 0;
    totalBalesQty += Number(g.totalBalesQty) || 0;
    looseWeightMt += Number(g.looseWeightMt) || 0;
    Object.entries(g.unitTotals || {}).forEach(([u, qty]) => {
      unitTotals[u] = (unitTotals[u] || 0) + (Number(qty) || 0);
    });
  });

  const nonZeroCountUnits = Object.entries(unitTotals)
    .filter(([, q]) => q > 0)
    .sort(([a], [b]) => (a === 'BALES' ? -1 : b === 'BALES' ? 1 : a.localeCompare(b)));

  let grandTotalQtyDisplay = '0';
  if (nonZeroCountUnits.length === 1) {
    grandTotalQtyDisplay = formatCount(nonZeroCountUnits[0][1]);
  } else if (nonZeroCountUnits.length > 1) {
    grandTotalQtyDisplay = nonZeroCountUnits.map(([u, q]) => `${formatCount(q)} ${u}`).join(' + ');
  }

  return {
    totalArrivals: groups.length,
    totalLorries: uniqueLorries.size,
    totalWeightMt: Number(totalWeightMt.toFixed(3)),
    totalBalesQty,
    looseWeightMt: Number(looseWeightMt.toFixed(3)),
    unitTotals,
    grandTotalQtyDisplay
  };
}
