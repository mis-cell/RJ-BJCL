
export interface PreparedSaudaSlipRow {
  sl: number;
  crop: string;
  grade: string;
  premium: number;
  rate: number;
  total: number;
}

export interface PreparedSaudaSlipData {
  slipTitle: string;
  poNo: string;
  ptfNo: string;
  poDateDisplay: string;
  broker: string;
  supplier: string;
  jcRegisNo: string;
  challanSupplier: string;
  area: string;
  totalLorriesDisplay: string;
  unitsPerLorryDisplay: string;
  totalUnitsDisplay: string;
  wtPerLorryDisplay: string;
  transPaidBy: string;
  totalWtMtDisplay: string;
  unitDisplay: string;
  agencyDisplay: string;
  markaDisplay: string;
  rows: PreparedSaudaSlipRow[];
  deliveryFrom: string;
  deliveryTo: string;
  graceDaysDisplay: string;
  deliveryPenaltyDisplay: string;
  termsText: string;
}

const formatDateDdMmYyyy = (val: any): string => {
  if (!val) return '';
  const str = String(val).trim();
  if (!str) return '';
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const slashMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (slashMatch) {
    return `${slashMatch[1]}/${slashMatch[2]}/${slashMatch[3]}`;
  }
  const d = new Date(str);
  if (isNaN(d.getTime())) return str;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

export const prepareSaudaCheckPointSlipData = (po: any): PreparedSaudaSlipData => {
  const allItems = po?.items || [];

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

  const seenQualities = new Set<string>();
  const uniqueQualityItems = allItems.filter((item: any) => {
    const quality = String(item?.grade_name || '').trim();
    if (!quality) return true;
    const normalized = quality.toUpperCase();
    if (seenQualities.has(normalized)) return false;
    seenQualities.add(normalized);
    return true;
  });

  const displayItems = uniqueQualityItems.length > 0 ? uniqueQualityItems : [null];
  const uniqueAgencies = getUniqueNames(allItems.map((item: any) => item?.agency_name));
  const uniqueMarkas = getUniqueNames(
    allItems.map((item: any) => {
      const m = String(item?.marka_name || '').trim();
      if (po?.is_sauda_checkpoint && m.toUpperCase() === 'NORMAL GRADE') return '';
      return m;
    })
  );

  const rows: PreparedSaudaSlipRow[] = displayItems.map((q: any, idx: number) => {
    const rate = Number(q?.rate) || 0;
    const premium = Number(q?.premium) || 0;
    return {
      sl: idx + 1,
      crop: String(q?.crop || ''),
      grade: String(q?.grade_name || ''),
      premium,
      rate,
      total: rate + premium
    };
  });

  return {
    slipTitle: po?.is_ptf ? 'PTF COMPILER SLIP' : 'PURCHASE ORDER SLIP',
    poNo: String(po?.no || ''),
    ptfNo: String(po?.ptf_no || ''),
    poDateDisplay: formatDateDdMmYyyy(po?.date),
    broker: String(po?.broker || ''),
    supplier: String(po?.supplier || ''),
    jcRegisNo: String(po?.jc_regis_no || '').trim(),
    challanSupplier: String(po?.challan_supplier || ''),
    area: String(po?.area || ''),
    totalLorriesDisplay: String(po?.total_no_of_lorries || 0),
    unitsPerLorryDisplay: String(po?.units_per_lorry || 'BALES'),
    totalUnitsDisplay: String(po?.total_units || 0),
    wtPerLorryDisplay: String(po?.weight_per_lorry || 10.28),
    transPaidBy: String(po?.trans_paid_by || 'PARTY'),
    totalWtMtDisplay: String(po?.total_contract_mt || 0),
    unitDisplay: String(po?.purchase_unit_name || 'BALES'),
    agencyDisplay: uniqueAgencies.join(', '),
    markaDisplay: uniqueMarkas.length > 0 ? uniqueMarkas.join(', ') : 'NO MARKA',
    rows,
    deliveryFrom: formatDateDdMmYyyy(po?.delivery_from),
    deliveryTo: formatDateDdMmYyyy(po?.delivery_to),
    graceDaysDisplay: `${po?.grace_days || 0} Days`,
    deliveryPenaltyDisplay: String(po?.delivery_penalty || 0),
    termsText: String(po?.remarks || 'AREA, AGENCY, GRADE, GRADE DIFFERENTIAL CAN CHANGE AS PER MARKET.')
  };
};

// Helper to generate a high-fidelity retro HTML email representation of a Purchase Order
export const generatePoHtmlEmail = (po: any): string => {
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
    allItems.map((item: any) => {
      const m = String(item?.marka_name || '').trim();
      if (po?.is_sauda_checkpoint && m.toUpperCase() === 'NORMAL GRADE') return '';
      return m;
    })
  );
  const uniqueCropYr = getUniqueNames(
    allItems.map((item: any) => {
      const cp = String(item?.crop || '').trim();
      return cp;
    })
  );

  const agencyDisplay = uniqueAgencies.join(', ');
  const markaDisplay = uniqueMarkas.length > 0 ? uniqueMarkas.join(', ') : 'NO MARKA';
  const crpoYrDisplay = uniqueCropYr.length > 0 ? uniqueCropYr.join(', ') : '';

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

        

        ${
          isFirstRow
            ? `
              <td rowspan="${displayItems.length}" style="border: 1px solid #000; padding: 4px; font-size: 11px; vertical-align: top;">
                ${crpoYrDisplay}
              </td>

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

        <!-- PREMIUM -->
        <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; font-weight: bold; white-space: nowrap;">
          &#8377;${premium.toLocaleString()}
        </td>

        <!-- RATE -->
        <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; font-weight: bold; white-space: nowrap;">
          &#8377;${rate.toLocaleString()}
        </td>

        <!-- TOTAL RATE + PREMIUM -->
        <td style="border: 1px solid #000; text-align: right; padding: 4px; font-size: 11px; font-weight: bold; white-space: nowrap;">
          &#8377;${totalRate.toLocaleString()}
        </td>

      </tr>
    `;
  }).join('');

  return `
    <div style="font-family: 'Courier New', Courier, monospace; max-width: 750px; border: 2px solid #000; padding: 20px; background-color: #ffffff; color: #111; margin: 0 auto;">

      <div style="font-size: 18px; font-weight: bold; text-align: center; text-transform: uppercase; color: #024a68;">
        Bally Jute Company Limited
      </div>

      <div style="font-size: 11px; text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 15px; font-weight: bold; color: #555;">
        REGISTERED OFFICE: 5, SREE CHARAN SARANI, BALLY, HOWRAH - 711201
      </div>

      <div style="text-align: center; font-size: 14px; font-weight: bold; text-decoration: underline; margin-bottom: 12px; color: #024a68; text-transform: uppercase;">
        ${po.is_ptf ? "PTF COMPILER SLIP" : "PURCHASE ORDER SLIP"}
      </div>

      <table class="clean-print-table" style="width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 12px;">
        <tr>
          <td style="width: 50%;">
            <strong>ORDER NO:</strong>
            <span style="border-bottom: 1px dotted #000; display: inline-block; width: 150px;">
              &nbsp;${po.no ? po.no.replace(/^BJCL\/(\d{4})-(\d{4})\/(\d+)$/, (_, startYear, endYear, serial) =>`BJC${serial}/${startYear.slice(-2)}-${endYear.slice(-2)}`) : ''}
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
            <strong>DATE:</strong>
            <span style="border-bottom: 1px dotted #000; display: inline-block; width: 150px;">
              &nbsp;${formatDateDdMmYyyy(po.date)}
            </span>
          </td>

          <td style="text-align: right;"></td>
        </tr>
      </table>

      <table class="clean-print-table" style="width: 100%; border-collapse: collapse; border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 6px 0; margin-bottom: 12px; font-size: 12px;">

        <tr>
          <td style="width: 135px; padding: 4px 0; white-space: nowrap;">
            <strong>BROKER :</strong>
          </td>
          <td style="padding: 4px 0;">
            <span style="border-bottom: 1px dotted #000; display: block; width: 100%;">
              &nbsp;${po.broker || ''}
            </span>
          </td>
        </tr>

        <tr>
          <td style="padding: 4px 0; white-space: nowrap;"><strong>SUPPLIER:</strong></td>
          <td style="padding: 4px 0;">
            <table class="clean-print-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
              <tr>
                <td style="padding: 0; border-bottom: 1px dotted #000;">
                  &nbsp;${po.supplier || ''}
                </td>
                <td style="padding: 0 6px 0 16px; white-space: nowrap; width: 1%;">
                  <strong>JCI Reg. No. :</strong>
                </td>
                <td style="padding: 0; border-bottom: 1px dotted #000; width: 185px; white-space: nowrap;">
                  &nbsp;${po.jc_regis_no || ''}
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <tr>
          <td style="padding: 4px 0; white-space: nowrap;"><strong>CHALLAN SUPPLIER:</strong></td>
          <td style="padding: 4px 0;">
            <span style="border-bottom: 1px dotted #000; display: block; width: 100%;">
              &nbsp;${po.challan_supplier || ''}
            </span>
          </td>
        </tr>

        <tr>
          <td style="padding: 4px 0; white-space: nowrap;"><strong>AREA / CENTER:</strong></td>
          <td style="padding: 4px 0;">
            <span style="border-bottom: 1px dotted #000; display: block; width: 100%;">
              &nbsp;${po.area || ''}
            </span>
          </td>
        </tr>

      </table>

      <table class="clean-print-table" style="width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 12px;">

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

        <tr>
          <td style="padding: 4px 0;">
            <strong>Unit:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${po.purchase_unit_name || 'BALES'}</span>
          </td>

          <td style="padding: 4px 0;">
          </td>

          <td style="padding: 4px 0;">
          </td>
        </tr>

      </table>

      <div style="font-size: 12px; font-weight: bold; margin-bottom: 6px; text-decoration: underline; color: #024a68;">
        PURCHASE SPECIFICATION & RATE DETAILS:
      </div>

      <table class="clean-print-table" style="width: 100%; border-collapse: collapse; margin-bottom: 15px; font-size: 11px;">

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

      <table class="clean-print-table" style="width: 100%; border-collapse: collapse; border-top: 1px solid #000; padding-top: 8px; margin-bottom: 12px; font-size: 11px;">

        <tr>
          <td style="width: 50%; padding: 4px 0;">
            <strong>DELIVERY FROM:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${formatDateDdMmYyyy(po.delivery_from)}</span>
          </td>

          <td style="width: 50%; padding: 4px 0;">
            <strong>DELIVERY TO:</strong>
            <span style="border-bottom: 1px dotted #000;">&nbsp;${formatDateDdMmYyyy(po.delivery_to)}</span>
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

      </table>

      <div style="font-size: 11px; margin-top: 10px;">

        <strong>TERMS & CONDITIONS:</strong><br/>

        <div style="border: 1px dashed #555; padding: 6px; min-height: 35px; margin-top: 4px; font-size: 10px; line-height: 1.3; background-color: #fafafa; margin-bottom: 8px;">
          ${po.remarks || 'AREA, AGENCY, GRADE, GRADE DIFFERENTIAL CAN CHANGE AS PER MARKET.'}
        </div>

        

      </div>

    </div>
  `;
};

export const generateSaudaCheckPointHtmlSlip = (po: any): string => {
  return generatePoHtmlEmail(po);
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
