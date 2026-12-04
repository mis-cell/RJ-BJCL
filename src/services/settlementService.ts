import { supabase } from '../lib/supabase';
import { dbModule } from './dbModule';
import { 
  SettlementDetailColumn, 
  emptyDetailColumn 
} from '../types/settlement.types';
import { findMatchedPoItem, parseGridOrItems, getColSettRate } from '../utils/paymentCalculations';
import { getCachedSattaDiffs } from './sattaCalculation';


import { resolveGradeName, resolveAgencyName, resolveMarkaName, resolveAreaName } from './settlement/settlementResolvers';
export { resolveGradeName, resolveAgencyName, resolveMarkaName, resolveAreaName };
import { extractRecordMrNo, isValidFinalMrNo } from '../lib/mrNumberUtils';

export const buildSettlementCol = (
  idx: number,
  item: any,
  pDet: any,
  faMaster: any,
  inspMaster: any,
  poData: any,
  gList?: any[],
  agList?: any[],
  mList?: any[],
  arList?: any[],
  inspItem?: any,
  payDetailItem?: any,
  options?: { allowHeaderPremiumFallback?: boolean; allowHeaderClaimFallback?: boolean }
): SettlementDetailColumn => {
  const col = emptyDetailColumn(idx);
  if (!item && !pDet && !inspItem && !payDetailItem) return col;

  // 1. Grade
  const poGrade = pDet?.grade_name || pDet?.quality || (pDet?.grade_code ? resolveGradeName(pDet.grade_code, gList) : '') || pDet?.grade || '';
  const arrivalGrade = 
    inspItem?.stock_grade_name || inspItem?.arrival_grade || inspItem?.grade || inspItem?.grade_name || 
    inspItem?.stock_grade_code || inspItem?.grade_code ||
    item?.stock_grade_name || item?.arrival_grade || item?.grade || item?.grade_name || item?.receipt_grade_name || 
    item?.grade_code || item?.stock_grade_code || item?.receipt_grade_code || item?.challan_grade_name || 
    item?.quality || item?.stock_grade ||
    payDetailItem?.grade || payDetailItem?.grade_name || payDetailItem?.grade_code || '';
  
  const rawGrade = arrivalGrade || poGrade;
  col.grade = resolveGradeName(rawGrade, gList) || rawGrade || '';

  // 2. Area
  const rawArea = 
    inspItem?.area || inspMaster?.arrival_area_name || 
    item?.area || item?.arrival_area_name || faMaster?.arrival_area_name || 
    payDetailItem?.area ||
    pDet?.area || poData?.area || '';
  
  col.area = resolveAreaName(rawArea, arList) || rawArea || '';

  // 3. Agency
  const rawAgency = 
    inspItem?.agency_name || inspItem?.agency || inspItem?.agency_code || 
    item?.agency_name || item?.agency || item?.agency_code || 
    payDetailItem?.agency || payDetailItem?.agency_name ||
    pDet?.agency_name || pDet?.agency_code || pDet?.agency || 
    faMaster?.agency_name || faMaster?.agency || faMaster?.grid_details?.[0]?.agency_name || 
    inspMaster?.agency_name || poData?.agency || '';
  
  col.agency = resolveAgencyName(rawAgency, agList) || rawAgency || '';

  // 4. Marka / Crop
  const rawMarka = 
    inspItem?.marka_name || inspItem?.marka || inspItem?.marka_code || 
    item?.marka_name || item?.challan_marka_name || item?.marka || item?.marka_code || item?.challan_marka_code || 
    payDetailItem?.marka_crop || payDetailItem?.marka || payDetailItem?.marka_name ||
    pDet?.marka_name || pDet?.marka_code || pDet?.marka || 
    faMaster?.marka || faMaster?.grid_details?.[0]?.challan_marka_name || inspMaster?.marka || poData?.marks || '';
  const resolvedMarka = resolveMarkaName(rawMarka, mList) || rawMarka || '';

  const rawCrop = 
    inspItem?.crop_year || inspItem?.crop || inspMaster?.crop_year || faMaster?.crop_year || 
    item?.crop_year || item?.crop || pDet?.crop_year || poData?.crop_year || faMaster?.grid_details?.[0]?.crop_year || '2026-27';

  col.marka_crop = resolvedMarka && resolvedMarka.includes('/')
    ? resolvedMarka
    : (resolvedMarka ? resolvedMarka : '') + 
      (rawCrop ? (resolvedMarka ? ` / ${rawCrop}` : rawCrop) : '');

  // 5. Quantity (Bales)
  const rawQty = (inspItem || item || payDetailItem) ? (
    payDetailItem?.quantity ||
    inspItem?.quantity || inspItem?.bales ||
    item?.quantity || item?.quantity_rcpt || item?.quantity_chln || item?.qty || item?.packets || item?.total_packets || item?.bales || 0
  ) : 0;
  
  col.quantity = Number(rawQty) || 0;

  // 6. Arrival Quantity / Weight
  let rawWt = 0;
  if (payDetailItem?.arr_qty_wt !== undefined && payDetailItem?.arr_qty_wt !== null && Number(payDetailItem.arr_qty_wt) > 0) {
    rawWt = Number(payDetailItem.arr_qty_wt);
  } else if (inspItem || item) {
    if (inspItem?.final_receipt_wt !== undefined && inspItem?.final_receipt_wt !== null && Number(inspItem.final_receipt_wt) > 0) {
      rawWt = Number(inspItem.final_receipt_wt);
    } else if (item?.final_receipt_wt !== undefined && item?.final_receipt_wt !== null && Number(item.final_receipt_wt) > 0) {
      rawWt = Number(item.final_receipt_wt);
    } else if (inspItem?.receipt_gross_wt && Number(inspItem.receipt_gross_wt) > 0) {
      rawWt = Number(inspItem.receipt_gross_wt);
    } else if (inspItem?.challan_gross_wt && Number(inspItem.challan_gross_wt) > 0) {
      rawWt = Number(inspItem.challan_gross_wt);
    } else if (item?.receipt_gross_wt && Number(item.receipt_gross_wt) > 0) {
      rawWt = Number(item.receipt_gross_wt);
    } else if (item?.weight && Number(item.weight) > 0) {
      rawWt = Number(item.weight);
    } else if (item?.arr_qty_wt && Number(item.arr_qty_wt) > 0) {
      rawWt = Number(item.arr_qty_wt);
    } else if (inspItem?.weight && Number(inspItem.weight) > 0) {
      rawWt = Number(inspItem.weight);
    }
  }
  
  col.arr_qty_wt = col.quantity > 0 || rawWt > 0 ? (Number(rawWt) || 0) : 0;
  col.min_qty_wt = col.arr_qty_wt > 0 ? Number((col.arr_qty_wt * 0.97).toFixed(3)) : 0;

  // 7. Rate (Original PO Rate) & Premium
  const rawRate =
    (payDetailItem?.rate_value && Number(payDetailItem.rate_value) > 0 ? Number(payDetailItem.rate_value) : 0) ||
    pDet?.rate_qntl || pDet?.rate_per_mt || pDet?.rate || pDet?.rate_mt ||
    poData?.rate_qntl || poData?.rate_mt || poData?.b_rate ||
    inspItem?.rate || inspItem?.rate_qntl ||
    item?.rate_value || item?.rate || item?.rate_qntl || item?.recon_rate_mt || 0;

  col.rate_value = Number(rawRate) || 0;
  if (!col.rate_value || col.rate_value === 0) {
    const fallbackRate = Number(poData?.b_rate || poData?.rate_qntl || poData?.rate_mt || 0);
    if (fallbackRate > 0) {
      col.rate_value = fallbackRate;
    }
  }

  // Helper to extract clean numeric premium rate from various column or master aliases
  const hasExplicitPremKey = (obj: any, keys: string[]): boolean => {
    if (!obj) return false;
    return keys.some((k) => {
      const raw = obj[k];
      if (raw === undefined || raw === null) return false;
      const str = String(raw).trim();
      return str !== '' && str !== '-';
    });
  };

  const parsePremValue = (raw: any): number => {
    if (raw === undefined || raw === null) return 0;
    if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
    const str = String(raw).trim();
    if (!str || str === '-' || /^(no|false)$/i.test(str)) return 0;
    const num = parseFloat(str.replace(/[^0-9.]/g, ''));
    return isNaN(num) ? 0 : num;
  };

  const allowHeaderPremiumFallback = options?.allowHeaderPremiumFallback !== false;

  let linePremium = 0;
  if (hasExplicitPremKey(payDetailItem, ['premium', 'premium_rate', 'premium_amount', 'prem'])) {
    linePremium = parsePremValue(payDetailItem.premium ?? payDetailItem.premium_rate ?? payDetailItem.premium_amount ?? payDetailItem.prem);
  } else if (parsePremValue(inspItem?.premium) > 0 || parsePremValue(inspItem?.premium_rate) > 0) {
    linePremium = parsePremValue(inspItem?.premium) || parsePremValue(inspItem?.premium_rate);
  } else if (parsePremValue(item?.premium) > 0) {
    linePremium = parsePremValue(item?.premium);
  } else if (hasExplicitPremKey(pDet, ['premium', 'premium_amount', 'prem'])) {
    linePremium = parsePremValue(pDet?.premium ?? pDet?.premium_amount ?? pDet?.prem);
  } else if (allowHeaderPremiumFallback) {
    linePremium =
      parsePremValue(inspMaster?.summary_premium_amount) ||
      parsePremValue(inspMaster?.premium) ||
      parsePremValue(faMaster?.premium) ||
      parsePremValue(poData?.premium) ||
      parsePremValue(poData?.summary_premium_amount) ||
      0;
  }

  col.premium = linePremium;

  col.unit = String(inspItem?.unit || item?.unit || faMaster?.unit_name || pDet?.unit || 'BALES').trim().toUpperCase();

  // 8. Wt/Quantity
  const rawWtKg = col.arr_qty_wt > 0 ? (col.arr_qty_wt <= 50 ? col.arr_qty_wt * 1000 : col.arr_qty_wt) : 0;
  col.wt_quantity = col.quantity > 0 && rawWtKg > 0 ? Math.round(rawWtKg / col.quantity) : (Number(inspItem?.marks_phota || item?.marks_phota) || 0);
  col.wt_phota = col.wt_quantity;

  // 9. Deductions / Claims Mappings
  const allowHeaderClaimFallback = options?.allowHeaderClaimFallback !== false;

  const extractExplicitClaim = (rowVals: any[], masterVals: any[]): number => {
    let sawExplicitZero = false;
    for (const v of rowVals) {
      if (v !== undefined && v !== null && String(v).trim() !== '' && !isNaN(Number(v))) {
        const num = Number(v);
        if (num > 0) return num;
        if (num === 0) sawExplicitZero = true;
      }
    }
    if (sawExplicitZero || !allowHeaderClaimFallback) return 0;
    for (const v of masterVals) {
      if (v !== undefined && v !== null && String(v).trim() !== '' && !isNaN(Number(v))) {
        const num = Number(v);
        if (num > 0) return num;
      }
    }
    return 0;
  };

  const rawGdSett =
    payDetailItem?.gd_sett ??
    inspItem?.settlement_grade_down ?? item?.settlement_grade_down ?? 
    inspItem?.grade_down_sett ?? item?.grade_down_sett ?? 
    inspItem?.gd_sett ?? item?.gd_sett ?? 
    inspItem?.sett_grade_down ?? item?.sett_grade_down;
  if (rawGdSett != null) col.gd_sett = Number(rawGdSett);

  col.gd_claim = extractExplicitClaim(
    [
      payDetailItem?.gd_claim,
      inspItem?.claim_grade_down, inspItem?.grade_down_claim, inspItem?.gd_claim,
      item?.claim_grade_down, item?.grade_down_claim, item?.gd_claim
    ],
    [inspMaster?.claim_grade_down, inspMaster?.grade_down_claim]
  );

  const rawMoistSett =
    payDetailItem?.moist_sett ?? payDetailItem?.moisture_sett ?? payDetailItem?.settlement_moisture ??
    inspItem?.settlement_moisture ?? item?.settlement_moisture ?? 
    inspItem?.moisture_sett ?? item?.moisture_sett ?? 
    inspItem?.moist_sett ?? item?.moist_sett ?? 
    inspItem?.sett_moisture ?? item?.sett_moisture ??
    (allowHeaderClaimFallback ? inspMaster?.settlement_moisture : undefined);
  if (rawMoistSett != null) col.moist_sett = Number(rawMoistSett);

  col.moist_claim = extractExplicitClaim(
    [
      payDetailItem?.moist, payDetailItem?.moist_claim, payDetailItem?.moisture_claim, payDetailItem?.claim_moisture,
      inspItem?.claim_moisture, inspItem?.moisture_claim, inspItem?.moist_claim,
      item?.claim_moisture, item?.moisture_claim, item?.moist_claim
    ],
    [inspMaster?.claim_moisture, inspMaster?.moisture_claim]
  );

  const rawDustSett = inspItem?.settlement_dust ?? item?.settlement_dust ?? 
    inspItem?.dust_sett ?? item?.dust_sett ?? 
    inspItem?.sett_dust ?? item?.sett_dust;
  if (rawDustSett != null) col.dust_sett = Number(rawDustSett);

  col.dust_claim = extractExplicitClaim(
    [
      inspItem?.claim_dust, inspItem?.dust_claim,
      item?.claim_dust, item?.dust_claim
    ],
    [inspMaster?.claim_dust, inspMaster?.dust_claim]
  );

  const rawNcvSett = inspItem?.settlement_ncv ?? item?.settlement_ncv ?? 
    inspItem?.ncv_sett ?? item?.ncv_sett ?? 
    inspItem?.sett_ncv ?? item?.sett_ncv;
  if (rawNcvSett != null) col.ncv_sett = Number(rawNcvSett);

  col.ncv_claim = extractExplicitClaim(
    [
      inspItem?.claim_ncv, inspItem?.ncv_claim,
      item?.claim_ncv, item?.ncv_claim
    ],
    [inspMaster?.claim_ncv, inspMaster?.ncv_claim]
  );

  const rawPoGradeSett = inspItem?.po_grade_sett ?? item?.po_grade_sett;
  if (rawPoGradeSett != null) col.po_grade_sett = Number(rawPoGradeSett);

  const rawPoGradeClaim = inspItem?.po_grade_claim ?? item?.po_grade_claim ?? 
    inspItem?.delivery_claim ?? item?.delivery_claim;
  if (rawPoGradeClaim != null) col.po_grade_claim = Number(rawPoGradeClaim);
  else if (inspMaster?.delivery_claim != null) col.po_grade_claim = Number(inspMaster.delivery_claim);

  const gdVal = Number(col.gd_sett) > 0 ? Number(col.gd_sett) : Number(col.gd_claim || 0);
  const mVal = Number(col.moist_sett) > 0 ? Number(col.moist_sett) : Number(col.moist_claim || 0);
  const dVal = Number(col.dust_sett) > 0 ? Number(col.dust_sett) : Number(col.dust_claim || 0);
  const nVal = Number(col.ncv_sett) > 0 ? Number(col.ncv_sett) : Number(col.ncv_claim || 0);
  col.claim_settlement = Number((gdVal + mVal + dVal + nVal).toFixed(2));

  return col;
};

export const deduplicateArrivalItems = (
  items: any[],
  gList: any[] = [],
  expectedLorryMt: number = 0,
  expectedTotalBales: number = 0
): any[] => {
  if (!Array.isArray(items) || items.length === 0) return [];

  const getNormWtMt = (it: any): number => {
    const raw = Number(
      it?.final_receipt_wt ||
      it?.receipt_gross_wt ||
      it?.challan_gross_wt ||
      it?.arr_qty_wt ||
      it?.weight_mt ||
      it?.weight ||
      (Number(it?.weight_qtl) > 0 ? Number(it.weight_qtl) / 10 : 0) ||
      (Number(it?.quantity_qtl) > 0 ? Number(it.quantity_qtl) / 10 : 0) ||
      0
    );
    if (raw <= 0) return 0;
    if (raw > 500) return Number((raw / 1000).toFixed(3));
    if (raw > 50) return Number((raw / 10).toFixed(3));
    return Number(raw.toFixed(3));
  };

  const getNormQty = (it: any): number =>
    Number(it?.bales || it?.quantity || it?.quantity_rcpt || it?.quantity_chln || it?.packets || 0);

  const getNormGrade = (it: any): string => {
    const rawG =
      it?.stock_grade_name ||
      it?.arrival_grade ||
      it?.receipt_grade_name ||
      it?.challan_grade_name ||
      it?.grade_name ||
      it?.grade ||
      it?.quality ||
      it?.stock_grade_code ||
      it?.grade_code ||
      '';
    return (resolveGradeName(rawG, gList) || String(rawG || '')).trim().toUpperCase();
  };

  const valid = items.filter((it) => {
    if (!it) return false;
    const wt = getNormWtMt(it);
    const qty = getNormQty(it);
    const gr = getNormGrade(it);
    return wt > 0 || qty > 0 || Boolean(gr);
  });

  if (valid.length <= 1) return valid;

  const result: any[] = [];
  const seenRowIds = new Set<string>();
  const seenPositionalKeys = new Set<string>();
  const seenSignatureMap = new Map<string, number>();
  let runningWtMt = 0;
  let runningBales = 0;

  for (const it of valid) {
    const rowId = String(it?.id || it?.detail_id || '').trim();
    if (rowId && seenRowIds.has(rowId)) {
      continue;
    }

    const gr = getNormGrade(it);
    const qty = getNormQty(it);
    const wt = getNormWtMt(it);
    const area = String(it?.area || it?.area_name || '').trim().toUpperCase();
    const agency = String(it?.agency || it?.agency_name || '').trim().toUpperCase();
    const marka = String(it?.marka_name || it?.marka || it?.marka_code || it?.marka_crop || it?.challan_marka_name || '').trim().toUpperCase();
    const lot = String(it?.lot || it?.lot_no || '').trim().toUpperCase();
    const gdClaim = Number(it?.claim_grade_down ?? it?.grade_down_claim ?? it?.gd_claim ?? it?.sett_pct ?? 0) || 0;
    const moistClaim = Number(it?.claim_moisture ?? it?.moisture_claim ?? it?.moist_claim ?? it?.moist ?? 0) || 0;
    const dustClaim = Number(it?.claim_dust ?? it?.dust_claim ?? 0) || 0;
    const ncvClaim = Number(it?.claim_ncv ?? it?.ncv_claim ?? 0) || 0;
    const rateVal = Number(it?.rate_value ?? it?.rate_qntl ?? it?.rate ?? 0) || 0;
    const premVal = Number(it?.premium ?? it?.premium_rate ?? 0) || 0;
    const posIndexRaw = it?.col_index ?? it?.srl_no ?? '';
    const posIndex = posIndexRaw !== '' && posIndexRaw !== null && posIndexRaw !== undefined ? String(posIndexRaw).trim() : '';

    const baseSig = `${gr}|${area}|${agency}|${qty}|${wt.toFixed(3)}|${lot}`;
    const fullSig = `${baseSig}|${marka}|${gdClaim}|${moistClaim}|${dustClaim}|${ncvClaim}|${rateVal}|${premVal}`;
    const posKey = posIndex !== '' ? `${posIndex}|${baseSig}` : '';

    // 1. Exact same srl_no / col_index and identical core specification/weight -> duplicate DB record
    if (posKey && seenPositionalKeys.has(posKey)) {
      continue;
    }

    // 2. Identical full specification (including marka & claims) -> only deduplicate true clones
    //    NEVER drop a distinct row (different srl_no/col_index or different marka/claim) merely because lot is empty!
    if (seenSignatureMap.has(fullSig) && wt > 0) {
      const wouldExceedLorryWt =
        expectedLorryMt > 0 &&
        runningWtMt >= expectedLorryMt * 0.9 &&
        runningWtMt + wt > expectedLorryMt * 1.08;
      const wouldExceedLorryBales =
        expectedTotalBales > 0 &&
        runningBales >= expectedTotalBales &&
        runningBales + qty > expectedTotalBales;

      const prevIdx = seenSignatureMap.get(fullSig);
      const prevItem = prevIdx !== undefined ? result[prevIdx] : null;
      const prevPosRaw = prevItem ? (prevItem.col_index ?? prevItem.srl_no ?? '') : '';
      const prevPos = prevPosRaw !== '' && prevPosRaw !== null && prevPosRaw !== undefined ? String(prevPosRaw).trim() : '';
      const sameIdOrCol = Boolean(posIndex && prevPos && posIndex === prevPos);
      const neitherHasDistinctPos = !posIndex || !prevPos;

      if (wouldExceedLorryWt || wouldExceedLorryBales || sameIdOrCol || (neitherHasDistinctPos && !lot)) {
        continue;
      }
    }

    if (rowId) seenRowIds.add(rowId);
    if (posKey) seenPositionalKeys.add(posKey);
    seenSignatureMap.set(fullSig, result.length);
    result.push(it);
    runningWtMt += wt;
    runningBales += qty;
  }

  return result;
};

export const buildAlignedSettlementColumns = (
  poDetails: any[],
  inspDetails: any[],
  faGridArr: any[],
  faMaster: any,
  inspMaster: any,
  poData: any,
  gList: any[],
  agList: any[],
  mList: any[],
  arList: any[],
  payDetails: any[] = []
): SettlementDetailColumn[] => {
  const toHeaderMt = (val: any): number => {
    const n = Number(val) || 0;
    if (n <= 0) return 0;
    if (n > 500) return Number((n / 1000).toFixed(3));
    if (n > 50) return Number((n / 10).toFixed(3));
    return Number(n.toFixed(3));
  };

  const expectedLorryMt =
    toHeaderMt(inspMaster?.electronic_net_weight) ||
    toHeaderMt(inspMaster?.challan_material_weight) ||
    toHeaderMt(inspMaster?.supplier_net_weight) ||
    toHeaderMt(faMaster?.electronic_net_weight) ||
    toHeaderMt(faMaster?.challan_material_weight) ||
    toHeaderMt(faMaster?.supplier_net_weight) ||
    (Number(inspMaster?.weight_qtl || faMaster?.weight_qtl) > 0
      ? Number(((Number(inspMaster?.weight_qtl || faMaster?.weight_qtl)) / 10).toFixed(3))
      : 0);

  const expectedTotalBales = Number(
    inspMaster?.total_bales ||
    inspMaster?.bales ||
    inspMaster?.total_packets ||
    faMaster?.total_packets ||
    faMaster?.bales ||
    0
  );

  // Deduplicate each source independently
  const cleanInspDetails = deduplicateArrivalItems(inspDetails || [], gList, expectedLorryMt, expectedTotalBales);
  const cleanFaGrid = deduplicateArrivalItems(faGridArr || [], gList, expectedLorryMt, expectedTotalBales);

  // Deduplicate payDetails by explicit col_index first (preserving distinct Col 1..4 slots even when grades repeat)
  const payByColMap = new Map<number, any>();
  const rawUnindexedPay: any[] = [];
  for (const pd of (payDetails || [])) {
    if (!pd) continue;
    const cIdx = Number(pd?.col_index || 0);
    if (cIdx >= 1 && cIdx <= 4) {
      if (!payByColMap.has(cIdx)) {
        payByColMap.set(cIdx, pd);
      }
    } else {
      rawUnindexedPay.push(pd);
    }
  }
  const unindexedPay = deduplicateArrivalItems(rawUnindexedPay, gList, expectedLorryMt, expectedTotalBales);
  const cleanPayDetails = [
    ...Array.from(payByColMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map((e) => e[1]),
    ...unindexedPay
  ];

  // Strict Single-Source Priority for Arrival Rows:
  // 1. Mill Inspection (cleanInspDetails) is the authoritative source of truth when present.
  // 2. Only if Mill Inspection has no rows, fall back to Final Arrival (cleanFaGrid).
  // 3. Only if both have no rows, fall back to Payment Details (cleanPayDetails).
  // 4. If Payment Details contains extra active grade columns missing from Inspection whose combined weight still fits lorry capacity, preserve them so Settlement never drops Payment Operation rows.
  const arrivalRows: Array<{ inspItem: any; faItem: any; paySeed?: any; rawGrade: string; gradeName: string; gradeCode: string; hasData: boolean }> = [];

  if (cleanInspDetails.length > 0) {
    for (let i = 0; i < cleanInspDetails.length; i++) {
      const inspItem = cleanInspDetails[i];
      const faItem = cleanFaGrid[i] || null;
      const rawG =
        inspItem?.stock_grade_name || inspItem?.arrival_grade || inspItem?.grade || inspItem?.grade_name ||
        inspItem?.stock_grade_code || inspItem?.grade_code ||
        faItem?.receipt_grade_name || faItem?.challan_grade_name || faItem?.stock_grade_name || faItem?.arrival_grade ||
        faItem?.grade || faItem?.grade_name || faItem?.quality || '';
      const codeG = String(
        inspItem?.stock_grade_code || inspItem?.grade_code ||
        faItem?.receipt_grade_code || faItem?.grade_code || ''
      ).trim();
      const nameG = (resolveGradeName(rawG || codeG, gList) || rawG || '').trim().toUpperCase();

      const wt = Number(
        inspItem?.final_receipt_wt || inspItem?.receipt_gross_wt || inspItem?.challan_gross_wt ||
        inspItem?.weight_qtl || inspItem?.arr_qty_wt || inspItem?.weight || 0
      );
      const qty = Number(inspItem?.bales || inspItem?.quantity || 0);
      const hasData = wt > 0 || qty > 0 || Boolean(nameG);

      if (hasData) {
        arrivalRows.push({
          inspItem,
          faItem,
          rawGrade: rawG,
          gradeName: nameG,
          gradeCode: codeG,
          hasData
        });
      }
    }
  } else if (cleanFaGrid.length > 0) {
    for (let i = 0; i < cleanFaGrid.length; i++) {
      const faItem = cleanFaGrid[i];
      const rawG =
        faItem?.receipt_grade_name || faItem?.challan_grade_name || faItem?.stock_grade_name || faItem?.arrival_grade ||
        faItem?.grade || faItem?.grade_name || faItem?.quality || '';
      const codeG = String(faItem?.receipt_grade_code || faItem?.grade_code || '').trim();
      const nameG = (resolveGradeName(rawG || codeG, gList) || rawG || '').trim().toUpperCase();

      const wt = Number(
        faItem?.netto_pnto || faItem?.weight_mt || faItem?.weight_qtl || faItem?.arr_qty_wt ||
        faItem?.receipt_gross_wt || faItem?.challan_gross_wt || faItem?.weight || 0
      );
      const qty = Number(faItem?.bales || faItem?.quantity || faItem?.quantity_rcpt || faItem?.quantity_chln || 0);
      const hasData = wt > 0 || qty > 0 || Boolean(nameG);

      if (hasData) {
        arrivalRows.push({
          inspItem: null,
          faItem,
          rawGrade: rawG,
          gradeName: nameG,
          gradeCode: codeG,
          hasData
        });
      }
    }
  } else if (cleanPayDetails.length > 0) {
    for (let i = 0; i < cleanPayDetails.length; i++) {
      const payItem = cleanPayDetails[i];
      const rawG = payItem?.grade || '';
      const codeG = String(payItem?.grade_code || '').trim();
      const nameG = (resolveGradeName(rawG || codeG, gList) || rawG || '').trim().toUpperCase();
      const wt = Number(payItem?.arr_qty_wt || payItem?.weight || 0);
      const qty = Number(payItem?.quantity || 0);
      const hasData = wt > 0 || qty > 0 || Boolean(nameG);

      if (hasData) {
        arrivalRows.push({
          inspItem: null,
          faItem: null,
          paySeed: payItem,
          rawGrade: rawG,
          gradeName: nameG,
          gradeCode: codeG,
          hasData
        });
      }
    }
  }

  // If Payment Operation recorded more active grade rows than Inspection/FA (and total payment weight fits within lorry capacity),
  // append any unrepresented active payment detail columns up to 4 columns.
  if (arrivalRows.length > 0 && arrivalRows.length < 4 && cleanPayDetails.length > arrivalRows.length) {
    const activePayRows = cleanPayDetails.filter((pd: any) =>
      (Number(pd?.arr_qty_wt || pd?.weight || 0) > 0) || (Number(pd?.quantity || 0) > 0)
    );
    if (activePayRows.length > arrivalRows.length) {
      const totalPayWtMt = activePayRows.reduce((s: number, pd: any) => s + toHeaderMt(pd?.arr_qty_wt || pd?.weight || 0), 0);
      const totalArrWtMt = arrivalRows.reduce((s: number, r) => {
        const src = r.inspItem || r.faItem || r.paySeed;
        return s + toHeaderMt(src?.final_receipt_wt || src?.receipt_gross_wt || src?.challan_gross_wt || src?.arr_qty_wt || src?.weight_mt || src?.weight || 0);
      }, 0);
      const fitsLorry = expectedLorryMt <= 0 || totalPayWtMt <= expectedLorryMt * 1.08;
      if (fitsLorry && totalPayWtMt > totalArrWtMt + 0.005) {
        for (let pIdx = arrivalRows.length; pIdx < Math.min(activePayRows.length, 4); pIdx++) {
          const payItem = activePayRows[pIdx];
          const rawG = payItem?.grade || '';
          const codeG = String(payItem?.grade_code || '').trim();
          const nameG = (resolveGradeName(rawG || codeG, gList) || rawG || '').trim().toUpperCase();
          arrivalRows.push({
            inspItem: null,
            faItem: null,
            paySeed: payItem,
            rawGrade: rawG,
            gradeName: nameG,
            gradeCode: codeG,
            hasData: true
          });
        }
      }
    }
  }

  const matchedPoIndices = new Set<number>();
  const matchedPayIndices = new Set<number>();

  const findUnusedPayDetail = (colIdx: number, targetGradeStr: string, markaHint?: string, gdClaimHint?: number): any => {
    const normTarget = (resolveGradeName(targetGradeStr, gList) || String(targetGradeStr || '')).trim().toUpperCase();
    const normMarka = String(markaHint || '').trim().toUpperCase();

    // 1. Prioritize matching by Grade first (with col_index, then marka/claim tie-breaker when duplicate grades exist)
    //    so swapped columns (e.g. TD6 in Col 1 of Inspection vs TD5 in Col 1 of Payment) NEVER cross-contaminate.
    if (normTarget) {
      let bestMarkaOrClaimIdx = -1;
      let bestGradeIdx = -1;
      for (let pIdx = 0; pIdx < cleanPayDetails.length; pIdx++) {
        if (matchedPayIndices.has(pIdx)) continue;
        const pd = cleanPayDetails[pIdx];
        const pdGrade = (resolveGradeName(pd?.grade, gList) || String(pd?.grade || '')).trim().toUpperCase();
        if (pdGrade && pdGrade === normTarget) {
          if (Number(pd?.col_index) === colIdx) {
            matchedPayIndices.add(pIdx);
            return pd;
          }
          if (bestMarkaOrClaimIdx === -1) {
            const pdMarka = String(pd?.marka_crop || pd?.marka || '').trim().toUpperCase();
            const pdClaim = Number(pd?.sett_pct ?? pd?.gd_claim ?? -1);
            const markaMatches = Boolean(normMarka && pdMarka && (pdMarka === normMarka || pdMarka.startsWith(`${normMarka} /`) || normMarka.startsWith(`${pdMarka} /`)));
            const claimMatches = gdClaimHint !== undefined && pdClaim >= 0 && Number(gdClaimHint) === pdClaim;
            if (markaMatches || claimMatches) {
              bestMarkaOrClaimIdx = pIdx;
            }
          }
          if (bestGradeIdx === -1) bestGradeIdx = pIdx;
        }
      }
      if (bestMarkaOrClaimIdx !== -1) {
        matchedPayIndices.add(bestMarkaOrClaimIdx);
        return cleanPayDetails[bestMarkaOrClaimIdx];
      }
      if (bestGradeIdx !== -1) {
        matchedPayIndices.add(bestGradeIdx);
        return cleanPayDetails[bestGradeIdx];
      }
    }

    // 2. Positional col_index fallback ONLY when neither side conflicts on resolved grade name
    for (let pIdx = 0; pIdx < cleanPayDetails.length; pIdx++) {
      if (matchedPayIndices.has(pIdx)) continue;
      const pd = cleanPayDetails[pIdx];
      if (Number(pd?.col_index) === colIdx) {
        const pdGrade = (resolveGradeName(pd?.grade, gList) || String(pd?.grade || '')).trim().toUpperCase();
        if (!normTarget || !pdGrade || pdGrade === normTarget) {
          matchedPayIndices.add(pIdx);
          return pd;
        }
      }
    }
    return null;
  };

  const hasExplicitPremValue = (obj: any, keys: string[]): boolean => {
    if (!obj) return false;
    return keys.some((k) => {
      const raw = obj[k];
      if (raw === undefined || raw === null) return false;
      const str = String(raw).trim();
      return str !== '' && str !== '-';
    });
  };

  const parsePremDirect = (raw: any): number => {
    if (raw === undefined || raw === null) return 0;
    if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
    const str = String(raw).trim();
    if (!str || str === '-' || /^(no|false)$/i.test(str)) return 0;
    const num = parseFloat(str.replace(/[^0-9.]/g, ''));
    return isNaN(num) ? 0 : num;
  };

  const anyPayDetailHasExplicitPrem = cleanPayDetails.some((pd: any) =>
    hasExplicitPremValue(pd, ['premium', 'premium_rate', 'premium_amount', 'prem']) &&
    parsePremDirect(pd?.premium ?? pd?.premium_rate ?? pd?.premium_amount ?? pd?.prem) > 0
  );
  const anyPoOrInspHasPrem =
    (poDetails || []).some((d: any) => parsePremDirect(d?.premium ?? d?.premium_amount ?? d?.prem) > 0) ||
    cleanInspDetails.some((d: any) => parsePremDirect(d?.premium ?? d?.premium_rate) > 0);
  const isMultiArrivalCols = arrivalRows.length > 1 || (arrivalRows.length === 0 && (poDetails?.length || 0) > 1);
  const allowHeaderPremiumFallback = !isMultiArrivalCols && !anyPayDetailHasExplicitPrem && !anyPoOrInspHasPrem;

  const applyPaymentSettRates = (
    cols: SettlementDetailColumn[],
    rawItemsByCol: Array<{ inspItem?: any; faItem?: any; pDet?: any; payDetail?: any }>
  ): SettlementDetailColumn[] => {
    const diffs = getCachedSattaDiffs();
    const colsWithOrigRates = cols.map((c, i) => {
      const meta = rawItemsByCol[i] || {};
      const pd = meta.payDetail;
      const pDet = meta.pDet;
      const inspItem = meta.inspItem;
      const item = meta.faItem || meta.inspItem;

      // Always prefer PO rate or payment_details rate_value as the base contract Rate (₹/Qtl)
      const poRate = Number(
        pDet?.rate_qntl ||
        pDet?.rate_per_mt ||
        pDet?.rate ||
        pDet?.rate_mt ||
        0
      );
      const pdOrigRate = Number(pd?.rate_value) || 0;
      const origRate =
        poRate > 0
          ? poRate
          : pdOrigRate > 0
          ? pdOrigRate
          : Number(
              poData?.rate_qntl ||
              poData?.rate_mt ||
              poData?.b_rate ||
              inspItem?.rate ||
              inspItem?.rate_qntl ||
              item?.rate_value ||
              item?.rate ||
              item?.rate_qntl ||
              item?.recon_rate_mt ||
              c.rate_value ||
              0
            );
      return {
        ...c,
        rate_value: origRate
      };
    });

    const computedCols = cols.map((col, i) => {
      const meta = rawItemsByCol[i] || {};
      const pd = meta.payDetail;
      const pDet = meta.pDet;
      const inspItem = meta.inspItem;
      const item = meta.faItem || meta.inspItem;
      const origRate = colsWithOrigRates[i].rate_value;

      // If pd has specs or values, backfill them into col ONLY if this column is an active arrival row (or if no inspection/FA exists)
      const isArrivalBackedCol = Boolean(inspItem || item || col.grade || Number(col.quantity) > 0 || Number(col.arr_qty_wt) > 0 || arrivalRows.length === 0);
      if (pd && isArrivalBackedCol) {
        if (!col.grade && pd.grade) col.grade = resolveGradeName(pd.grade, gList) || pd.grade;
        if (!col.area && pd.area) col.area = resolveAreaName(pd.area, arList) || pd.area;
        if (!col.agency && pd.agency) col.agency = resolveAgencyName(pd.agency, agList) || pd.agency;
        if (!col.marka_crop && pd.marka_crop) col.marka_crop = pd.marka_crop;
        if (Number(pd.quantity) > 0 && (!col.quantity || col.quantity === 0)) col.quantity = Number(pd.quantity);
        if (Number(pd.arr_qty_wt) > 0 && (!col.arr_qty_wt || col.arr_qty_wt === 0)) col.arr_qty_wt = Number(pd.arr_qty_wt);
        const pdMoistClaim = pd.moist ?? pd.moist_claim ?? pd.moisture_claim ?? pd.claim_moisture;
        if (pdMoistClaim !== undefined && pdMoistClaim !== null && !isNaN(Number(pdMoistClaim))) {
          col.moist_claim = Number(pdMoistClaim);
        }
        const pdMoistSett = pd.moist_sett ?? pd.moisture_sett ?? pd.settlement_moisture;
        if (pdMoistSett !== undefined && pdMoistSett !== null && !isNaN(Number(pdMoistSett))) {
          col.moist_sett = Number(pdMoistSett);
        }
      }

      const hasData = Boolean(col.grade || Number(col.quantity) > 0 || Number(col.arr_qty_wt) > 0);
      if (!hasData) return { ...col, po_items: poDetails || [], all_cols: colsWithOrigRates };

      const parsePrem = (raw: any): number => {
        if (raw === undefined || raw === null) return 0;
        if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
        const str = String(raw).trim();
        if (!str || str === '-' || /^(no|false)$/i.test(str)) return 0;
        const num = parseFloat(str.replace(/[^0-9.]/g, ''));
        return isNaN(num) ? 0 : num;
      };

      let premium = 0;
      if (hasExplicitPremValue(pd, ['premium', 'premium_rate', 'premium_amount', 'prem'])) {
        premium = parsePrem(pd.premium ?? pd.premium_rate ?? pd.premium_amount ?? pd.prem);
      } else if (parsePrem(inspItem?.premium) > 0 || parsePrem(inspItem?.premium_rate) > 0) {
        premium = parsePrem(inspItem?.premium) || parsePrem(inspItem?.premium_rate);
      } else if (parsePrem(item?.premium) > 0) {
        premium = parsePrem(item?.premium);
      } else if (hasExplicitPremValue(pDet, ['premium', 'premium_amount', 'prem'])) {
        premium = parsePrem(pDet?.premium ?? pDet?.premium_amount ?? pDet?.prem);
      } else if (allowHeaderPremiumFallback) {
        premium =
          parsePrem(inspMaster?.summary_premium_amount) ||
          parsePrem(inspMaster?.premium) ||
          parsePrem(faMaster?.premium) ||
          parsePrem(poData?.premium) ||
          parsePrem(poData?.summary_premium_amount) ||
          parsePrem(col.premium) ||
          0;
      }

      // Extract Grade Down Claim / Sett % using the exact same fields as Payment Operations (mapItemsToDetailCols)
      const payGdClaim = Number(
        pd?.gd_claim ??
        inspItem?.gd_claim ?? item?.gd_claim ??
        inspItem?.grade_down_claim ?? item?.grade_down_claim ??
        inspItem?.claim_grade_down ?? item?.claim_grade_down ??
        inspItem?.claim_gr_down ?? item?.claim_gr_down ??
        inspItem?.grade_down_act ?? item?.grade_down_act ??
        inspItem?.actual_grade_down ?? item?.actual_grade_down ??
        col.gd_claim ?? 0
      );
      const payGdSett = Number(
        pd?.gd_sett ??
        inspItem?.gd_sett ?? item?.gd_sett ??
        inspItem?.settlement_grade_down ?? item?.settlement_grade_down ??
        inspItem?.grade_down_sett ?? item?.grade_down_sett ??
        inspItem?.mill_sett_gr_down ?? item?.mill_sett_gr_down ??
        col.gd_sett ?? 0
      );

      let settPct = 0;
      if (pd && pd.sett_pct !== undefined && pd.sett_pct !== null && String(pd.sett_pct).trim() !== '' && !isNaN(Number(pd.sett_pct))) {
        settPct = Number(pd.sett_pct);
      } else if (payGdClaim > 0) {
        settPct = payGdClaim;
      } else if (payGdSett > 0) {
        settPct = payGdSett;
      }

      const colForPaymentCalc: any = {
        ...col,
        rate_value: origRate,
        premium,
        sett_pct: settPct,
        gd_claim: payGdClaim,
        gd_sett: payGdSett,
        po_items: poDetails || [],
        all_cols: colsWithOrigRates
      };

      const calculatedPaymentSettRate = getColSettRate(colForPaymentCalc, diffs, poDetails || []);
      const calcDedRate = Math.max(0, Number((origRate + premium - calculatedPaymentSettRate).toFixed(2)));
      const pdDedRate = (pd && pd.deduction_rate !== undefined && pd.deduction_rate !== null && !isNaN(Number(pd.deduction_rate)))
        ? Number(pd.deduction_rate)
        : calcDedRate;
      const pdSettRate = (pd && pd.sett_rate !== undefined && pd.sett_rate !== null && Number(pd.sett_rate) > 0)
        ? Number(pd.sett_rate)
        : Math.max(0, Number((origRate + premium - pdDedRate).toFixed(2)));
      
      const wtMt = Number(col.arr_qty_wt) > 0 ? Number(col.arr_qty_wt) : (Number(pd?.arr_qty_wt) || 0);
      const qtyQtl = Number(pd?.quantity_qtl) > 0 ? Number(pd.quantity_qtl) : Number((wtMt * 10).toFixed(3));
      const pdAmt = pd && pd.amount !== undefined && pd.amount !== null && Number(pd.amount) > 0 ? Number(pd.amount) : 0;
      const rowAmount = pdAmt > 0 ? pdAmt : Number((qtyQtl * pdSettRate).toFixed(2));

      return {
        ...col,
        rate_value: origRate,
        premium,
        sett_pct: settPct,
        gd_claim: payGdClaim,
        gd_sett: payGdSett || payGdClaim,
        deduction_rate: pdDedRate,
        sett_rate: pdSettRate,
        quantity_qtl: qtyQtl,
        amount: rowAmount,
        po_items: poDetails || [],
        all_cols: colsWithOrigRates
      };
    });

    return computedCols.map(c => ({ ...c, all_cols: computedCols }));
  };

  const allowHeaderClaimFallback = !isMultiArrivalCols;

  if (arrivalRows.length > 0) {
    const rawItemsByCol: Array<{ inspItem?: any; faItem?: any; pDet?: any; payDetail?: any }> = [];
    const builtCols = [1, 2, 3, 4].map(idx => {
      const arr = arrivalRows[idx - 1] || null;
      if (arr) {
        const rawMarkaHint =
          arr.inspItem?.marka_name || arr.inspItem?.marka || arr.inspItem?.marka_code ||
          arr.faItem?.marka_name || arr.faItem?.challan_marka_name || arr.faItem?.marka || arr.faItem?.marka_code ||
          arr.paySeed?.marka_crop || arr.paySeed?.marka || '';
        const rawGdClaimHint =
          arr.inspItem?.claim_grade_down ?? arr.inspItem?.grade_down_claim ?? arr.inspItem?.gd_claim ??
          arr.faItem?.claim_grade_down ?? arr.faItem?.grade_down_claim ?? arr.faItem?.gd_claim ??
          arr.paySeed?.sett_pct ?? arr.paySeed?.gd_claim;

        let matchedPoItem: any = null;
        let matchedPoIdx = -1;
        if (poDetails && poDetails.length > 0) {
          const availablePoItems = poDetails.filter((_, pIdx) => !matchedPoIndices.has(pIdx));
          const colSpec = {
            grade: arr.gradeName || arr.rawGrade,
            stock_grade_code: arr.gradeCode,
            agency: arr.inspItem?.agency_name || arr.inspItem?.agency || arr.faItem?.agency_name || arr.faItem?.agency || arr.paySeed?.agency || '',
            area: arr.inspItem?.area || arr.faItem?.area || arr.paySeed?.area || '',
            marka: rawMarkaHint,
            marka_name: arr.inspItem?.marka_name || arr.faItem?.marka_name || arr.paySeed?.marka_crop || '',
            marka_code: arr.inspItem?.marka_code || arr.faItem?.marka_code || ''
          };
          const matched = findMatchedPoItem(colSpec, availablePoItems, { gradeMasters: gList, agencyMasters: agList, markaMasters: mList });
          if (matched) {
            matchedPoItem = matched;
            matchedPoIdx = poDetails.indexOf(matched);
          } else {
            for (let pIdx = 0; pIdx < poDetails.length; pIdx++) {
              if (matchedPoIndices.has(pIdx)) continue;
              const pDet = poDetails[pIdx];
              const poRawG = pDet.grade_name || pDet.quality || pDet.grade || '';
              const poCodeG = String(pDet.grade_code || '').trim();
              const poNameG = (resolveGradeName(poRawG || poCodeG, gList) || poRawG || '').trim().toUpperCase();

              const isNameMatch = Boolean(poNameG && arr.gradeName && poNameG === arr.gradeName);
              const isCodeMatch = Boolean(poCodeG && arr.gradeCode && poCodeG === arr.gradeCode);
              const isCrossCodeNameMatch = Boolean(
                (poCodeG && arr.gradeName && resolveGradeName(poCodeG, gList)?.trim().toUpperCase() === arr.gradeName) ||
                (arr.gradeCode && poNameG && resolveGradeName(arr.gradeCode, gList)?.trim().toUpperCase() === poNameG)
              );

              if (isNameMatch || isCodeMatch || isCrossCodeNameMatch) {
                matchedPoItem = pDet;
                matchedPoIdx = pIdx;
                break;
              }
            }
          }
        }
        if (matchedPoIdx !== -1) {
          matchedPoIndices.add(matchedPoIdx);
        }

        const matchedPayDetail =
          arr.paySeed ||
          findUnusedPayDetail(
            idx,
            arr.gradeName || arr.rawGrade,
            rawMarkaHint,
            rawGdClaimHint !== undefined && rawGdClaimHint !== null && rawGdClaimHint !== '' ? Number(rawGdClaimHint) : undefined
          );

        rawItemsByCol.push({
          inspItem: arr.inspItem,
          faItem: arr.faItem,
          pDet: matchedPoItem,
          payDetail: matchedPayDetail
        });

        return buildSettlementCol(
          idx,
          arr.inspItem || arr.faItem || arr.paySeed,
          matchedPoItem,
          faMaster,
          inspMaster,
          poData,
          gList,
          agList,
          mList,
          arList,
          arr.inspItem,
          matchedPayDetail,
          { allowHeaderPremiumFallback, allowHeaderClaimFallback }
        );
      } else {
        rawItemsByCol.push({});
        return emptyDetailColumn(idx);
      }
    });

    return applyPaymentSettRates(builtCols, rawItemsByCol);
  }

  if (poDetails && poDetails.length > 0) {
    const rawItemsByCol: Array<{ inspItem?: any; faItem?: any; pDet?: any; payDetail?: any }> = [];
    const builtCols = [1, 2, 3, 4].map(idx => {
      const pDet = poDetails[idx - 1] || null;
      if (pDet) {
        const poGrade = pDet.grade_name || pDet.quality || pDet.grade || '';
        const matchedPayDetail = findUnusedPayDetail(idx, poGrade);

        rawItemsByCol.push({
          pDet,
          payDetail: matchedPayDetail
        });

        return buildSettlementCol(
          idx,
          null,
          pDet,
          faMaster,
          inspMaster,
          poData,
          gList,
          agList,
          mList,
          arList,
          null,
          matchedPayDetail,
          { allowHeaderPremiumFallback }
        );
      }
      rawItemsByCol.push({});
      return emptyDetailColumn(idx);
    });

    return applyPaymentSettRates(builtCols, rawItemsByCol);
  }

  return [1, 2, 3, 4].map(idx => emptyDetailColumn(idx));
};


export { fetchPoAndItemDetails, fetchSaudaCheckpointDeduction } from './settlement/settlementDataFetchers';

export const getPoContractLorryCount = (poData?: any): number => {
  if (!poData) return 0;
  const cands = [
    poData.total_lorries,
    poData.total_no_of_lorries,
    poData.no_of_lorries,
    poData.no_of_lorry,
    poData.lorries,
    poData.contract_lorries
  ];
  let maxLorries = 0;
  for (const c of cands) {
    const n = parseInt(String(c ?? ''), 10);
    if (!isNaN(n) && n > maxLorries) {
      maxLorries = n;
    }
  }
  if (poData.lorry_status) {
    const m = String(poData.lorry_status).match(/(\d+)\s*\/\s*(\d+)/);
    if (m && m[2]) {
      const parsedTotal = parseInt(m[2], 10);
      if (!isNaN(parsedTotal) && parsedTotal > maxLorries) {
        maxLorries = parsedTotal;
      }
    }
  }

  const mtCands = [
    poData.total_contract_mt,
    poData.contract_weight_mt,
    poData.sauda_contract_mt,
    poData.total_wt_in_ton,
    poData.weight_mt
  ];
  let contractMt = 0;
  for (const mc of mtCands) {
    const val = parseFloat(String(mc ?? ''));
    if (!isNaN(val) && val > contractMt) {
      contractMt = val;
    }
  }
  if (contractMt === 0 && poData.quantity) {
    const qVal = parseFloat(String(poData.quantity));
    const uStr = String(poData.unit || poData.unit_type || poData.purchase_unit_name || '').toUpperCase();
    if (!isNaN(qVal) && qVal > 0 && (uStr.includes('TON') || uStr === 'MT' || qVal <= 60)) {
      contractMt = qVal;
    }
  }

  const wtPerLorry = parseFloat(poData.weight_per_lorry || poData.wt_per_lorry || 0);
  let inferredByWt = 1;
  if (contractMt > 0 && wtPerLorry > 0 && contractMt > wtPerLorry * 1.3) {
    inferredByWt = Math.max(1, Math.round(contractMt / wtPerLorry));
  } else if (contractMt >= 15) {
    inferredByWt = Math.max(1, Math.round(contractMt / 10));
  }

  return Math.max(1, maxLorries, inferredByWt);
};

export const getUniquePoLorryGroups = (
  poNo: string,
  inspections: any[],
  selectedPoData?: any
): Array<{ primaryMr: string; allIds: Set<string>; dateStr: string; lorryNo: string }> => {
  if (!poNo) return [];
  const normPo = (s: any) =>
    String(s || '')
      .trim()
      .replace(/^#+/, '')
      .replace(/\(PTF\)/gi, '')
      .trim()
      .toUpperCase();

  const cleanTargetPo = normPo(poNo);
  const cleanAlphaTargetPo = cleanTargetPo.replace(/[^A-Z0-9]/g, '');

  const matched = (inspections || []).filter((insp: any) => {
    const mrVal = extractRecordMrNo(insp);
    if (!mrVal) return false;

    const inspPoCands = [
      insp.po_no,
      insp.mill_po_no,
      insp.contract_po_no,
      insp.contract_no,
      insp.sauda_no,
      insp.po_contract,
      insp.return_po_no
    ]
      .map(normPo)
      .filter(Boolean);

    for (const c of inspPoCands) {
      const cAlpha = c.replace(/[^A-Z0-9]/g, '');
      if (c === cleanTargetPo || (cleanAlphaTargetPo && cAlpha === cleanAlphaTargetPo)) {
        return true;
      }
    }

    return Boolean(
      (selectedPoData?.id && insp.po_id === selectedPoData.id) ||
      (selectedPoData?.purchase_order_id &&
        (insp.po_id === selectedPoData.purchase_order_id ||
          insp.purchase_order_id === selectedPoData.purchase_order_id))
    );
  });

  const groups: Array<{ primaryMr: string; allIds: Set<string>; dateStr: string; lorryNo: string }> = [];

  const getNum = (s: string) => {
    const m = s.match(/\d+/g);
    return m ? Number(m[m.length - 1]) : 0;
  };

  for (const insp of matched) {
    const canonicalMr = extractRecordMrNo(insp);
    const idCandidates = Array.from(
      new Set(
        [canonicalMr, insp.final_arrival_no, insp.mr_no]
          .map((v: any) => String(v || '').trim().toUpperCase())
          .filter((v: string) => isValidFinalMrNo(v))
      )
    );

    if (idCandidates.length === 0) continue;

    const normLorry = String(insp.lorry_number || insp.lorry_no || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const rawDate = String(insp.arrival_date || insp.date || insp.mr_date || insp.created_at || '')
      .trim()
      .slice(0, 10);

    const existingGroup = groups.find((g) => {
      for (const id of idCandidates) {
        if (g.allIds.has(id)) return true;
      }
      if (normLorry && g.lorryNo && normLorry === g.lorryNo && (!rawDate || !g.dateStr || rawDate === g.dateStr)) {
        return true;
      }
      return false;
    });

    if (existingGroup) {
      idCandidates.forEach((id) => existingGroup.allIds.add(id));
      const bestCandidate = idCandidates[0];
      if (getNum(bestCandidate) > getNum(existingGroup.primaryMr)) {
        existingGroup.primaryMr = bestCandidate;
      }
      if (!existingGroup.dateStr && rawDate) existingGroup.dateStr = rawDate;
      if (!existingGroup.lorryNo && normLorry) existingGroup.lorryNo = normLorry;
    } else {
      groups.push({
        primaryMr: idCandidates[0],
        allIds: new Set(idCandidates),
        dateStr: rawDate,
        lorryNo: normLorry
      });
    }
  }

  return groups;
};

export const isLastMrForPo = (targetMrNo: string, poNo: string, inspections: any[], selectedPoData?: any): boolean => {
  if (!targetMrNo || !poNo || !selectedPoData) return false;
  const cleanTargetPo = poNo.trim().replace(/^#/, '').toUpperCase();
  const cleanTargetMr = targetMrNo.trim().toUpperCase();

  const contractLorries = getPoContractLorryCount(selectedPoData);
  const groups = getUniquePoLorryGroups(poNo, inspections, selectedPoData);

  // Ensure targetMrNo is represented in groups if not already matched
  const isTargetInGroups = groups.some(
    (g) => g.allIds.has(cleanTargetMr) || g.primaryMr.toUpperCase() === cleanTargetMr
  );
  if (!isTargetInGroups) {
    groups.push({
      primaryMr: cleanTargetMr,
      allIds: new Set([cleanTargetMr]),
      dateStr: '',
      lorryNo: ''
    });
  }

  const statusLower = String(selectedPoData?.status || '').trim().toLowerCase();
  const isReopened = Boolean(
    selectedPoData?.is_reopened === true ||
    selectedPoData?.reopened === true ||
    statusLower === 'open'
  );
  const isExplicitForceClosed =
    !isReopened &&
    Boolean(
      selectedPoData?.is_closed === true ||
      selectedPoData?.sauda_closed === true ||
      statusLower === 'closed'
    );

  const receivedLorries = groups.length;
  const allLorriesReceived = contractLorries > 0 && receivedLorries >= contractLorries;

  // Short / Excess deduction MUST ONLY be implemented on the Last Lorry of the contract.
  // If more lorries are still pending arrival (e.g., 3 received out of 6 Lorry Sauda), return false.
  if (!allLorriesReceived && !isExplicitForceClosed) {
    return false;
  }

  if (groups.length === 0) return false;

  const getSuffix = (val: string) => {
    const m = val.match(/\d+/g);
    return m ? Number(m[m.length - 1]) : 0;
  };

  groups.sort((a, b) => {
    const suffA = getSuffix(a.primaryMr);
    const suffB = getSuffix(b.primaryMr);
    if (suffA !== suffB) return suffB - suffA;
    if (a.dateStr && b.dateStr && a.dateStr !== b.dateStr) {
      return b.dateStr.localeCompare(a.dateStr);
    }
    return b.primaryMr.localeCompare(a.primaryMr);
  });

  const lastGroup = groups[0];
  return lastGroup.allIds.has(cleanTargetMr) || lastGroup.primaryMr.toUpperCase() === cleanTargetMr;
};