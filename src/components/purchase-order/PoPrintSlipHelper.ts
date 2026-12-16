const formatDateDDMMYYYY = (dateStr?: string): string => {
  if (!dateStr) return '';
  const clean = String(dateStr).trim();
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  try {
    const d = new Date(clean);
    if (isNaN(d.getTime())) return clean;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return clean;
  }
};

const escapeHtml = (val: any): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export interface PreparedSaudaSlipData {
  poNo: string;
  poDateDisplay: string;
  broker: string;
  supplier: string;
  challanSupplier: string;
  area: string;
  totalLorriesDisplay: string;
  unitsPerLorryDisplay: string;
  totalUnitsDisplay: string;
  wtPerLorryDisplay: string;
  transPaidBy: string;
  totalWtMtDisplay: string;
  unitLabel: string;
  agencyDisplay: string;
  markaDisplay: string;
  rows: Array<{
    sl: number;
    crop: string;
    grade: string;
    qty: number;
    weight: number;
    premium: number;
    rate: number;
    total: number;
  }>;
  deliveryFrom: string;
  deliveryTo: string;
  graceDaysDisplay: string;
  deliveryPenaltyDisplay: string;
  contractDate: string;
  identification: string;
  termsCondition: string;
  remarks: string;
  slipTitle: string;
}

export const prepareSaudaCheckPointSlipData = (po: any): PreparedSaudaSlipData => {
  const rawItems: any[] = Array.isArray(po?.items) ? po.items : [];

  const getUniqueNames = (vals: any[]): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const v of vals) {
      const s = String(v || '').trim();
      if (!s) continue;
      const key = s.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(s);
    }
    return out;
  };

  const uniqueAgencies = getUniqueNames(rawItems.map((it) => it.agency_name));
  const uniqueMarkas = getUniqueNames(rawItems.map((it) => it.marka_name));

  const gradeMap = new Map<
    string,
    {
      crop: string;
      grade: string;
      qty: number;
      weight: number;
      premium: number;
      rate: number;
    }
  >();

  rawItems.forEach((it, idx) => {
    const grade = String(it?.grade_name || it?.grade_code || '').trim();
    const key = grade ? grade.toUpperCase() : `__ROW_${idx}`;
    const qtyVal = Number(it?.qty ?? it?.quantity ?? 0) || 0;
    const wtVal = Number(it?.weight ?? it?.weight_mt ?? 0) || 0;
    const premVal = Number(it?.premium ?? 0) || 0;
    const rateVal = Number(it?.rate ?? it?.rate_qntl ?? 0) || 0;
    const cropVal = String(it?.crop || it?.crop_year || '2026-27').trim();

    const existing = gradeMap.get(key);
    if (!existing) {
      gradeMap.set(key, {
        crop: cropVal,
        grade: grade || '—',
        qty: qtyVal,
        weight: wtVal,
        premium: premVal,
        rate: rateVal
      });
    } else {
      existing.qty += qtyVal;
      existing.weight = Number((existing.weight + wtVal).toFixed(3));
      if (!existing.rate && rateVal) existing.rate = rateVal;
      if (!existing.premium && premVal) existing.premium = premVal;
    }
  });

  const rows = Array.from(gradeMap.values()).map((r, idx) => ({
    sl: idx + 1,
    crop: r.crop,
    grade: r.grade,
    qty: r.qty,
    weight: r.weight,
    premium: r.premium,
    rate: r.rate,
    total: r.rate + r.premium
  }));

  const lorriesNum = Number(po?.total_no_of_lorries ?? po?.total_lorries ?? 0) || 0;
  const unitsPerLorryNum = Number(po?.units_per_lorry ?? 0) || 0;
  const wtPerLorryNum = Number(po?.weight_per_lorry ?? 0) || 0;

  const rawHeaderTotalUnits = Number(po?.total_units ?? 0) || 0;
  const sumRowQty = rows.reduce((s, r) => s + r.qty, 0);
  const resolvedTotalUnits =
    rawHeaderTotalUnits > 0
      ? rawHeaderTotalUnits
      : sumRowQty > 0
        ? sumRowQty
        : lorriesNum > 0 && unitsPerLorryNum > 0
          ? Math.round(lorriesNum * unitsPerLorryNum)
          : 0;

  const rawHeaderTotalMt = Number(po?.total_contract_mt ?? 0) || 0;
  const sumRowWt = rows.reduce((s, r) => s + r.weight, 0);
  const resolvedTotalMt =
    rawHeaderTotalMt > 0
      ? rawHeaderTotalMt
      : sumRowWt > 0
        ? sumRowWt
        : lorriesNum > 0 && wtPerLorryNum > 0
          ? lorriesNum * wtPerLorryNum
          : 0;

  return {
    poNo: String(po?.is_ptf ? po?.ptf_no || po?.no || '' : po?.no || po?.po_no || '').trim(),
    poDateDisplay: formatDateDDMMYYYY(po?.date || po?.po_date || ''),
    broker: String(po?.broker || '').trim(),
    supplier: String(po?.supplier || '').trim(),
    challanSupplier: String(po?.challan_supplier || po?.supplier || '').trim(),
    area: String(po?.area || '').trim(),
    totalLorriesDisplay: lorriesNum.toFixed(2),
    unitsPerLorryDisplay: unitsPerLorryNum.toFixed(2),
    totalUnitsDisplay: Number.isInteger(resolvedTotalUnits)
      ? resolvedTotalUnits.toLocaleString('en-IN')
      : resolvedTotalUnits.toFixed(2),
    wtPerLorryDisplay: wtPerLorryNum.toFixed(3),
    transPaidBy: String(po?.trans_paid_by || 'PARTY').trim().toUpperCase(),
    totalWtMtDisplay: resolvedTotalMt.toFixed(3),
    unitLabel: String(po?.purchase_unit_name || 'BALES').trim().toUpperCase() || 'BALES',
    agencyDisplay: uniqueAgencies.join(', ') || String(po?.area || '').trim() || '—',
    markaDisplay: uniqueMarkas.join(', ') || 'NO MARK',
    rows,
    deliveryFrom: String(po?.delivery_from || '').trim(),
    deliveryTo: String(po?.delivery_to || '').trim(),
    graceDaysDisplay: `${Number(po?.grace_days || 0)} Days`,
    deliveryPenaltyDisplay: Number(po?.delivery_penalty || 0).toFixed(2),
    contractDate: String(po?.contract_date || '').trim(),
    identification: String(po?.po_identification || '').trim(),
    termsCondition: String(
      po?.terms_condition || 'AREA, AGENCY, GRADE, GRADE DIFFERENTIAL CAN CHANGE AS PER MARKET.'
    ).trim(),
    remarks: String(po?.remarks || 'No specific remarks recorded.').trim(),
    slipTitle: po?.is_ptf ? 'PTF COMPILER SLIP' : 'PURCHASE ORDER SLIP'
  };
};

// Unified Sauda Check Point Slip HTML (used by Email Body Preview AND Print Preview)
export const generateSaudaCheckPointHtmlSlip = (po: any): string => {
  const s = prepareSaudaCheckPointSlipData(po);
  const rowCount = Math.max(1, s.rows.length);

  const detailRowsHtml =
    s.rows.length === 0
      ? `
        <tr style="height: 26px; background-color: #ffffff;">
          <td style="border: 1px solid #000; text-align: center; padding: 4px; font-size: 11px;">1</td>
          <td style="border: 1px solid #000; padding: 4px; font-size: 11px; white-space: nowrap;">2026-27</td>
          <td style="border: 1px solid #000; padding: 4px; font-size: 11px;">${escapeHtml(s.agencyDisplay)}</td>
          <td style="border: 1px solid #000; padding: 4px; font-size: 11px;">${escapeHtml(s.markaDisplay)}</td>
          <td style="border: 1px solid #000; padding: 4px; font-size: 11px; font-weight: bold;">—</td>
          <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; white-space: nowrap;">0</td>
          <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; white-space: nowrap;">0.00 MT</td>
          <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; white-space: nowrap;">&#8377;0</td>
          <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; white-space: nowrap;">&#8377;0</td>
          <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; font-weight: bold; white-space: nowrap;">&#8377;0</td>
        </tr>
      `
      : s.rows
          .map((q, idx) => {
            const isFirst = idx === 0;
            const agencyCell = isFirst
              ? `<td rowspan="${rowCount}" style="border: 1px solid #000; padding: 5px 4px; font-size: 11px; vertical-align: top;">${escapeHtml(s.agencyDisplay)}</td>`
              : '';
            const markaCell = isFirst
              ? `<td rowspan="${rowCount}" style="border: 1px solid #000; padding: 5px 4px; font-size: 11px; vertical-align: top;">${escapeHtml(s.markaDisplay)}</td>`
              : '';

            return `
              <tr style="height: 26px; background-color: #ffffff;">
                <td style="border: 1px solid #000; text-align: center; padding: 4px; font-size: 11px;">${q.sl}</td>
                <td style="border: 1px solid #000; padding: 4px; font-size: 11px; white-space: nowrap;">${escapeHtml(q.crop)}</td>
                ${agencyCell}
                ${markaCell}
                <td style="border: 1px solid #000; padding: 4px; font-size: 11px; font-weight: bold;">${escapeHtml(q.grade)}</td>
                <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; white-space: nowrap;">${q.qty.toLocaleString('en-IN')}</td>
                <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; white-space: nowrap;">${q.weight.toFixed(2)} MT</td>
                <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; white-space: nowrap;">&#8377;${q.premium.toLocaleString('en-IN')}</td>
                <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; white-space: nowrap;">&#8377;${q.rate.toLocaleString('en-IN')}</td>
                <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; font-weight: bold; white-space: nowrap;">&#8377;${q.total.toLocaleString('en-IN')}</td>
              </tr>
            `;
          })
          .join('');

  return `
    <div style="font-family: 'Courier New', Courier, monospace; max-width: 780px; width: 100%; margin: 0 auto; border: 2px solid #000; padding: 20px; background-color: #ffffff; color: #111; box-sizing: border-box;">
      <div style="font-size: 18px; font-weight: bold; text-align: center; text-transform: uppercase; color: #024a68;">BALLY JUTE COMPANY LIMITED</div>
      <div style="font-size: 11px; text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 14px; font-weight: bold; color: #555;">
        REGISTERED OFFICE: 5, SREE CHARAN SARANI, BALLY, HOWRAH - 711201
      </div>

      <div style="text-align: center; font-size: 14px; font-weight: bold; text-decoration: underline; margin-bottom: 12px; color: #024a68; text-transform: uppercase;">
        ${escapeHtml(s.slipTitle)}
      </div>

      <table class="clean-print-table" style="width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 12px;">
        <tr>
          <td style="padding: 2px 0;"><strong>P.O. NO:</strong> <span style="border-bottom: 1px dotted #000; display: inline-block; min-width: 165px;">&nbsp;${escapeHtml(s.poNo)}</span></td>
        </tr>
        <tr>
          <td style="padding: 2px 0;"><strong>P.O. DATE:</strong> <span style="border-bottom: 1px dotted #000; display: inline-block; min-width: 165px;">&nbsp;${escapeHtml(s.poDateDisplay)}</span></td>
        </tr>
      </table>

      <table class="clean-print-table" style="width: 100%; border-collapse: collapse; border-top: 1px solid #000; border-bottom: 1px solid #000; margin-bottom: 12px; font-size: 12px;">
        <tr>
          <td style="width: 165px; padding: 4px 8px 4px 0; white-space: nowrap;"><strong>BROKER / VYAPARI:</strong></td>
          <td style="padding: 4px 0;"><span style="border-bottom: 1px dotted #000; display: block; width: 100%;">&nbsp;${escapeHtml(s.broker)}</span></td>
        </tr>
        <tr>
          <td style="padding: 4px 8px 4px 0; white-space: nowrap;"><strong>SUPPLIER:</strong></td>
          <td style="padding: 4px 0;"><span style="border-bottom: 1px dotted #000; display: block; width: 100%;">&nbsp;${escapeHtml(s.supplier)}</span></td>
        </tr>
        <tr>
          <td style="padding: 4px 8px 4px 0; white-space: nowrap;"><strong>CHALLAN SUPPLIER:</strong></td>
          <td style="padding: 4px 0;"><span style="border-bottom: 1px dotted #000; display: block; width: 100%;">&nbsp;${escapeHtml(s.challanSupplier)}</span></td>
        </tr>
        <tr>
          <td style="padding: 4px 8px 4px 0; white-space: nowrap;"><strong>AREA / CENTER:</strong></td>
          <td style="padding: 4px 0;"><span style="border-bottom: 1px dotted #000; display: block; width: 100%;">&nbsp;${escapeHtml(s.area)}</span></td>
        </tr>
      </table>

      <table class="clean-print-table" style="width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 12px;">
        <tr>
          <td style="width: 33%; padding: 4px 0;"><strong>TOTAL LORRIES:</strong> <span style="border-bottom: 1px dotted #000;">&nbsp;${escapeHtml(s.totalLorriesDisplay)}&nbsp;</span></td>
          <td style="width: 33%; padding: 4px 0;"><strong>UNITS/LORRY:</strong> <span style="border-bottom: 1px dotted #000;">&nbsp;${escapeHtml(s.unitsPerLorryDisplay)}&nbsp;</span></td>
          <td style="width: 34%; padding: 4px 0;"><strong>TOTAL UNITS:</strong> <span style="border-bottom: 1px dotted #000; font-weight: bold;">&nbsp;${escapeHtml(s.totalUnitsDisplay)}&nbsp;</span></td>
        </tr>
        <tr>
          <td style="padding: 4px 0;"><strong>WT/LORRY (MT):</strong> <span style="border-bottom: 1px dotted #000;">&nbsp;${escapeHtml(s.wtPerLorryDisplay)}&nbsp;</span></td>
          <td style="padding: 4px 0;"><strong>TRANS PAID BY:</strong> <span style="border-bottom: 1px dotted #000;">&nbsp;${escapeHtml(s.transPaidBy)}&nbsp;</span></td>
          <td style="padding: 4px 0;"><strong>TOTAL WT (MT):</strong> <span style="border-bottom: 1px dotted #000; font-weight: bold;">&nbsp;${escapeHtml(s.totalWtMtDisplay)}&nbsp;</span></td>
        </tr>
      </table>

      <div style="font-size: 12px; font-weight: bold; margin-bottom: 6px; text-decoration: underline; color: #024a68;">PURCHASE SPECIFICATION &amp; RATE DETAILS:</div>
      <table class="clean-print-table" style="width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 11px;">
        <thead>
          <tr style="background-color: #f2f2f2;">
            <th style="border: 1px solid #000; padding: 4px; text-align: center; width: 30px; background-color: #f2f2f2;">SL.</th>
            <th style="border: 1px solid #000; padding: 4px; text-align: left; width: 58px; background-color: #f2f2f2;">CROP YEAR</th>
            <th style="border: 1px solid #000; padding: 4px; text-align: left; width: 96px; background-color: #f2f2f2;">AGENCY</th>
            <th style="border: 1px solid #000; padding: 4px; text-align: left; width: 86px; background-color: #f2f2f2;">MARKA</th>
            <th style="border: 1px solid #000; padding: 4px; text-align: left; background-color: #f2f2f2;">GRADE/QUALITY</th>
            <th style="border: 1px solid #000; padding: 4px; text-align: right; width: 64px; background-color: #f2f2f2;">QTY (${escapeHtml(s.unitLabel)})</th>
            <th style="border: 1px solid #000; padding: 4px; text-align: right; width: 68px; background-color: #f2f2f2;">WT (MT)</th>
            <th style="border: 1px solid #000; padding: 4px; text-align: right; width: 60px; background-color: #f2f2f2;">PREMIUM</th>
            <th style="border: 1px solid #000; padding: 4px; text-align: right; width: 72px; background-color: #f2f2f2;">RATE (&#8377;/Qtl)</th>
            <th style="border: 1px solid #000; padding: 4px; text-align: right; width: 72px; background-color: #f2f2f2;">TOTAL</th>
          </tr>
        </thead>
        <tbody>
          ${detailRowsHtml}
        </tbody>
      </table>

      <table class="clean-print-table" style="width: 100%; border-collapse: collapse; border-top: 1px solid #000; padding-top: 8px; margin-bottom: 12px; font-size: 11px;">
        <tr>
          <td style="width: 50%; padding: 4px 0;"><strong>DELIVERY FROM:</strong> <span style="border-bottom: 1px dotted #000;">&nbsp;${escapeHtml(s.deliveryFrom)}&nbsp;</span></td>
          <td style="width: 50%; padding: 4px 0;"><strong>DELIVERY TO:</strong> <span style="border-bottom: 1px dotted #000;">&nbsp;${escapeHtml(s.deliveryTo)}&nbsp;</span></td>
        </tr>
        <tr>
          <td style="padding: 4px 0;"><strong>GRACE DAYS:</strong> <span style="border-bottom: 1px dotted #000;">&nbsp;${escapeHtml(s.graceDaysDisplay)}&nbsp;</span></td>
          <td style="padding: 4px 0;"><strong>DELIVERY PENALTY:</strong> <span style="border-bottom: 1px dotted #000;">&nbsp;&#8377;${escapeHtml(s.deliveryPenaltyDisplay)}&nbsp;</span></td>
        </tr>
        <tr>
          <td style="padding: 4px 0;"><strong>CONTRACT DATE:</strong> <span style="border-bottom: 1px dotted #000;">&nbsp;${escapeHtml(s.contractDate)}&nbsp;</span></td>
          <td style="padding: 4px 0;"><strong>IDENTIFICATION:</strong> <span style="border-bottom: 1px dotted #000;">&nbsp;${escapeHtml(s.identification)}&nbsp;</span></td>
        </tr>
      </table>

      <div style="font-size: 11px; margin-top: 10px;">
        <strong>TERMS &amp; CONDITIONS:</strong><br/>
        <div style="border: 1px dashed #555; padding: 6px; min-height: 35px; margin-top: 4px; font-size: 10px; line-height: 1.3; background-color: #fafafa; margin-bottom: 8px;">
          ${escapeHtml(s.termsCondition)}
        </div>

        <strong>REMARKS:</strong><br/>
        <div style="border: 1px dashed #555; padding: 6px; min-height: 35px; margin-top: 4px; font-size: 10px; line-height: 1.3; background-color: #fafafa;">
          ${escapeHtml(s.remarks)}
        </div>
      </div>
    </div>
  `;
};

// Helper to generate a high-fidelity retro HTML email representation of a Purchase Order
export const generatePoHtmlEmail = (po: any): string => {
  if (po?.is_sauda_checkpoint) {
    return generateSaudaCheckPointHtmlSlip(po);
  }
  const allItems = po.items || [];

  // Remove duplicate values, ignoring case and extra spaces.
  const getUniqueNames = (values: any[]): string[] => {
    const seen = new Set<string>();

    return values
      .map(value => String(value || '').trim())
      .filter(value => {
        if (!value) return false;

        const normalized = value.toUpperCase();

        if (seen.has(normalized)) return false;

        seen.add(normalized);
        return true;
      });
  };

  // Keep only the first occurrence of each unique quality.
  const seenQualities = new Set<string>();

  const uniqueQualityItems = allItems.filter((item: any) => {
    const quality = String(item.grade_name || '').trim();

    if (!quality) return true;

    const normalized = quality.toUpperCase();

    if (seenQualities.has(normalized)) return false;

    seenQualities.add(normalized);
    return true;
  });

  // Keep at least one row for an empty PO.
  const displayItems = uniqueQualityItems.length > 0
    ? uniqueQualityItems
    : [null];

  // Unique agency and marka names.
  const uniqueAgencies = getUniqueNames(
    allItems.map((item: any) => item.agency_name)
  );

  const uniqueMarkas = getUniqueNames(
    allItems.map((item: any) => item.marka_name)
  );

  const agencyDisplay = uniqueAgencies.join(', ');
  const markaDisplay = uniqueMarkas.join(', ');

  // Generate specification rows.
  const detailRowsHtml = displayItems.map((q: any, idx: number) => {
    const isFirstRow = idx === 0;

    const rate = Number(q?.rate) || 0;
    const premium = Number(q?.premium) || 0;
    const totalRate = rate + premium;

    return `
      <tr style="height: 24px;">

        <td style="border: 1px solid #000; text-align: center; padding: 4px; font-size: 11px;">
          ${idx + 1}
        </td>

        <td style="border: 1px solid #000; padding: 4px; font-size: 11px; font-weight: bold;">
          ${q?.crop || ''}
        </td>

        ${
          isFirstRow
            ? `
              <td rowspan="${displayItems.length}" style="border: 1px solid #000; padding: 4px; font-size: 11px; vertical-align: top;">
                ${agencyDisplay}
              </td>

              <td rowspan="${displayItems.length}" style="border: 1px solid #000; padding: 4px; font-size: 11px; vertical-align: top;">
                ${markaDisplay}
              </td>
            `
            : ''
        }

        <td style="border: 1px solid #000; padding: 4px; font-size: 11px; font-weight: bold;">
          ${q?.grade_name || ''}
        </td>

        <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; font-weight: bold;">
          ${(q?.qty || 0).toLocaleString()}
        </td>

        <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; font-weight: bold;">
          ${(q?.weight || 0).toFixed(2)} MT
        </td>

        <!-- PREMIUM -->
        <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; font-weight: bold;">
          &#8377;${premium.toLocaleString()}
        </td>

        <!-- RATE -->
        <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; font-weight: bold;">
          &#8377;${rate.toLocaleString()}
        </td>

        <!-- TOTAL RATE + PREMIUM -->
        <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; font-weight: bold;">
          &#8377;${totalRate.toLocaleString()}
        </td>

      </tr>
    `;
  }).join('');

  return `
    <div style="font-family: 'Courier New', Courier, monospace; max-width: 750px; border: 2px solid #000; padding: 20px; background-color: #ffffff; color: #111;">

      <div style="font-size: 18px; font-weight: bold; text-align: center; text-transform: uppercase; color: #024a68;">
        Bally Jute Company Limited
      </div>

      <div style="font-size: 11px; text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 15px; font-weight: bold; color: #555;">
        REGISTERED OFFICE: 5, SREE CHARAN SARANI, BALLY, HOWRAH - 711201
      </div>

      <div style="text-align: center; font-size: 14px; font-weight: bold; text-decoration: underline; margin-bottom: 12px; color: #024a68; text-transform: uppercase;">
        ${po.is_ptf ? "PTF COMPILER SLIP" : "PURCHASE ORDER SLIP"}
      </div>

      <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 12px;">
        <tr>
          <td style="width: 50%;">
            <strong>P.O. NO:</strong>
            <span style="border-bottom: 1px dotted #000; display: inline-block; width: 150px;">
              &nbsp;${po.no || ''}
            </span>
          </td>

          <td style="width: 50%; text-align: right;">
            ${po.ptf_no ? `
              <strong>PTF NO:</strong>
              <span style="border-bottom: 1px dotted #000; display: inline-block; width: 150px; text-align: left;">
                &nbsp;${po.ptf_no}
              </span>
            ` : ''}
          </td>
        </tr>

        <tr>
          <td>
            <strong>P.O. DATE:</strong>
            <span style="border-bottom: 1px dotted #000; display: inline-block; width: 150px;">
              &nbsp;${po.date ? new Date(po.date).toLocaleDateString('en-GB') : ''}
            </span>
          </td>

          <td style="text-align: right;"></td>
        </tr>
      </table>

      <table style="width: 100%; border-collapse: collapse; border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 6px 0; margin-bottom: 12px; font-size: 12px;">

        <tr>
          <td style="width: 130px; padding: 4px 0;">
            <strong>BROKER / VYAPARI:</strong>
          </td>
          <td style="padding: 4px 0;">
            <span style="border-bottom: 1px dotted #000; display: block; width: 100%;">
              &nbsp;${po.broker || ''}
            </span>
          </td>
        </tr>

        <tr>
          <td style="padding: 4px 0;"><strong>SUPPLIER:</strong></td>
          <td style="padding: 4px 0;">
            <span style="border-bottom: 1px dotted #000; display: block; width: 100%;">
              &nbsp;${po.supplier || ''}
            </span>
          </td>
        </tr>

        <tr>
          <td style="padding: 4px 0;"><strong>CHALLAN SUPPLIER:</strong></td>
          <td style="padding: 4px 0;">
            <span style="border-bottom: 1px dotted #000; display: block; width: 100%;">
              &nbsp;${po.challan_supplier || ''}
            </span>
          </td>
        </tr>

        <tr>
          <td style="padding: 4px 0;"><strong>AREA / CENTER:</strong></td>
          <td style="padding: 4px 0;">
            <span style="border-bottom: 1px dotted #000; display: block; width: 100%;">
              &nbsp;${po.area || ''}
            </span>
          </td>
        </tr>

      </table>

      <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 12px;">

        <tr>
          <td style="width: 33%; padding: 4px 0;">
            <strong>TOTAL LORRIES:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${po.total_no_of_lorries || 0}</span>
          </td>

          <td style="width: 33%; padding: 4px 0;">
            <strong>UNITS/LORRY:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${po.units_per_lorry || 'BALES'}</span>
          </td>

          <td style="width: 34%; padding: 4px 0;">
            <strong>TOTAL UNITS:</strong>
            <span style="border-bottom: 1px dotted #000; font-weight: bold;">&nbsp;${po.total_units || 0}</span>
          </td>
        </tr>

        <tr>
          <td style="padding: 4px 0;">
            <strong>WT/LORRY (MT):</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${po.weight_per_lorry || 10.28}</span>
          </td>

          <td style="padding: 4px 0;">
            <strong>TRANS PAID BY:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${po.trans_paid_by || 'PARTY'}</span>
          </td>

          <td style="padding: 4px 0;">
            <strong>TOTAL WT (MT):</strong>
            <span style="border-bottom: 1px dotted #000; font-weight: bold;">&nbsp;${po.total_contract_mt || 0}</span>
          </td>
        </tr>

      </table>

      <div style="font-size: 12px; font-weight: bold; margin-bottom: 6px; text-decoration: underline; color: #024a68;">
        PURCHASE SPECIFICATION & RATE DETAILS:
      </div>

      <table style="width: 100%; border-collapse: collapse; margin-bottom: 15px; font-size: 11px;">

        <thead>
          <tr style="background-color: #f2f2f2;">

            <th style="border: 1px solid #000; padding: 4px; text-align: center; width: 35px;">
              SL.
            </th>

            <th style="border: 1px solid #000; padding: 4px; text-align: left;">
              CROP YEAR
            </th>

            <th style="border: 1px solid #000; padding: 4px; text-align: left; width: 100px;">
              AGENCY
            </th>

            <th style="border: 1px solid #000; padding: 4px; text-align: left; width: 100px;">
              MARKA
            </th>

            <th style="border: 1px solid #000; padding: 4px; text-align: left;">
              GRADE/QUALITY
            </th>

            <th style="border: 1px solid #000; padding: 4px; text-align: right; width: 65px;">
              QTY (BALES)
            </th>

            <th style="border: 1px solid #000; padding: 4px; text-align: right; width: 65px;">
              WT (MT)
            </th>

            <th style="border: 1px solid #000; padding: 4px; text-align: right; width: 65px;">
              PREMIUM
            </th>

            <th style="border: 1px solid #000; padding: 4px; text-align: right; width: 75px;">
              RATE (&#8377;/Qtl)
            </th>

            <th style="border: 1px solid #000; padding: 4px; text-align: right; width: 75px;">
              TOTAL
            </th>

          </tr>
        </thead>

        <tbody>
          ${detailRowsHtml}
        </tbody>

      </table>

      <table style="width: 100%; border-collapse: collapse; border-top: 1px solid #000; padding-top: 8px; margin-bottom: 12px; font-size: 11px;">

        <tr>
          <td style="width: 50%; padding: 4px 0;">
            <strong>DELIVERY FROM:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${po.delivery_from || ''}</span>
          </td>

          <td style="width: 50%; padding: 4px 0;">
            <strong>DELIVERY TO:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${po.delivery_to || ''}</span>
          </td>
        </tr>

        <tr>
          <td style="padding: 4px 0;">
            <strong>GRACE DAYS:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${po.grace_days || 0} Days</span>
          </td>

          <td style="padding: 4px 0;">
            <strong>DELIVERY PENALTY:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;&#8377;${po.delivery_penalty || 0}</span>
          </td>
        </tr>

        <tr>
          <td style="padding: 4px 0;">
            <strong>CONTRACT DATE:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${po.contract_date || ''}</span>
          </td>

          <td style="padding: 4px 0;">
            <strong>IDENTIFICATION:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${po.po_identification || ''}</span>
          </td>
        </tr>

      </table>

      <div style="font-size: 11px; margin-top: 10px;">

        <strong>TERMS & CONDITIONS:</strong><br/>

        <div style="border: 1px dashed #555; padding: 6px; min-height: 35px; margin-top: 4px; font-size: 10px; line-height: 1.3; background-color: #fafafa; margin-bottom: 8px;">
          ${po.terms_condition || 'AREA, AGENCY, GRADE, GRADE DIFFERENTIAL CAN CHANGE AS PER MARKET.'}
        </div>

        <strong>REMARKS:</strong><br/>

        <div style="border: 1px dashed #555; padding: 6px; min-height: 35px; margin-top: 4px; font-size: 10px; line-height: 1.3; background-color: #fafafa;">
          ${po.remarks || 'No specific remarks recorded.'}
        </div>

      </div>

    </div>
  `;
};

export const compareGradeAlphaNumeric = (a: string, b: string): number => {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  const PREDEFINED_RANKS: Record<string, number> = {
    'TD1': 10, 'TD2': 20, 'TD3': 30, 'TD4': 40, 'TD5': 50, 'TD6': 60, 'TD7': 70, 'TD8': 80,
    'W1': 110, 'W2': 120, 'W3': 130, 'W4': 140, 'W5': 150, 'W6': 160, 'W7': 170, 'W8': 180,
    'M1': 210, 'M2': 220, 'M3': 230, 'M4': 240, 'M5': 250, 'M6': 260, 'M7': 270, 'M8': 280,
    'BTC': 310, 'BTR': 320,
    'STANDARD GRADE': 1000, 'NORMAL GRADE': 1010
  };

  const rankA = PREDEFINED_RANKS[a];
  const rankB = PREDEFINED_RANKS[b];

  if (rankA !== undefined && rankB !== undefined) {
    return rankA - rankB;
  }

  if (rankA !== undefined) return -1;
  if (rankB !== undefined) return 1;

  const regex = /^([A-Z]+)(\d+)(.*)$/;
  const matchA = a.match(regex);
  const matchB = b.match(regex);

  if (matchA && matchB) {
    const prefixA = matchA[1];
    const numA = parseInt(matchA[2], 10);
    const prefixB = matchB[1];
    const numB = parseInt(matchB[2], 10);

    if (prefixA === prefixB) {
      return numA - numB;
    }

    return prefixA.localeCompare(prefixB);
  }

  return a.localeCompare(b);
};
