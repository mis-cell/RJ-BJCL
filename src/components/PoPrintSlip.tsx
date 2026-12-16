
import React from 'react';

interface PoDetailItem {
  srl: number;
  crop: string;
  grade_code: string;
  grade_name: string;
  agency_code: string;
  agency_name: string;
  marka_code: string;
  marka_name: string;
  qty: number;
  weight: number;
  rate: number;
}

interface PurchaseOrderData {
  no: string;
  ptf_no: string;
  is_ptf: boolean;
  date: string;
  broker: string;
  supplier: string;
  challan_supplier: string;
  area: string;
  trans_paid_by: string;
  weight_unit_kgs: string;
  against_cancellation: string;
  purchase_unit_name: string;
  total_no_of_lorries: string;
  units_per_lorry: string;
  total_units: string;
  weight_per_lorry: string;
  total_contract_mt: string;
  marka_type: string;
  marka_penalty: string;
  qty_penalty: string;
  delivery_from: string;
  delivery_to: string;
  grace_days: string;
  delivery_penalty: string;
  contract_po_no: string;
  contract_date: string;
  rate_detail: string;
  delivery_schedule: string;
  terms_condition: string;
  remarks: string;
  po_identification: string;
  b_rate: string;
  s_date: string;
  jc_registration_no?: string;
  items: PoDetailItem[];
}

interface Props {
  po: PurchaseOrderData;
}

const numberToWords = (num: number): string => {
  const ones = [
    '', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE',
    'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN',
    'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN',
    'FIFTEEN', 'SIXTEEN', 'SEVENTEEN',
    'EIGHTEEN', 'NINETEEN'
  ];

  const tens = [
    '', '', 'TWENTY', 'THIRTY', 'FORTY',
    'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'
  ];

  if (num === 0) return 'ZERO';
  if (num < 20) return ones[num];

  const tenPart = tens[Math.floor(num / 10)];
  const onePart = ones[num % 10];

  return `${tenPart}${onePart ? ' ' + onePart : ''}`;
};

export default function PoPrintSlip({ po }: Props) {

  const detailRows = po.items || [];

  // DATE FORMAT
  const formatDateDotMatrix = (dateStr: string) => {
    if (!dateStr) return '';

    try {
      const d = new Date(dateStr);

      if (isNaN(d.getTime())) return dateStr;

      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();

      return `${day}/${month}/${year}`;
    } catch {
      return dateStr;
    }
  };

  // QUALITY FORMAT
  const formatQualityName = (name: string) => {
    if (!name) return '';

    const trimmed = name.trim();

    return trimmed.endsWith('.') ? trimmed : `${trimmed}.`;
  };

  // REMOVE DUPLICATE VALUES, IGNORING CASE AND EXTRA SPACES
  const getUniqueNames = (values: (string | undefined)[]) => {
    const seen = new Set<string>();

    return values
      .map(value => (value || '').trim())
      .filter(value => {
        if (!value) return false;

        const normalized = value.toUpperCase();

        if (seen.has(normalized)) return false;

        seen.add(normalized);

        return true;
      });
  };

  // UNIQUE QUALITY ROWS
  // First occurrence is retained, including its quantity and rate.
  const qualityRows = (() => {
    const seen = new Set<string>();

    return detailRows.filter((item) => {
      const grade = (item.grade_name || '').trim();

      if (!grade) return true;

      const key = grade.toUpperCase();

      if (seen.has(key)) return false;

      seen.add(key);

      return true;
    });
  })();

  // Keep at least one row for an empty PO.
  const displayRows = qualityRows.length > 0
    ? qualityRows
    : [null];

  // UNIQUE AGENCY NAMES
  const uniqueAgencies = getUniqueNames(
    detailRows.map(item => item.agency_name)
  );

  // UNIQUE MARKA NAMES
  const uniqueMarkas = getUniqueNames(
    detailRows.map(item => item.marka_name)
  );

  // CROP YEAR
  const cropYear =
    getUniqueNames(detailRows.map(item => item.crop))[0] || '2025-26';

  // AGENCY DISPLAY
  const agencyDisplay =
    uniqueAgencies.join(', ') || po.area || '';

  // MARKA DISPLAY
  const markaDisplay =
    uniqueMarkas.join(', ') || 'NO MARK';

  const poDisplayNo = po.is_ptf
    ? po.ptf_no
    : po.no || 'BJCL-MANUAL';

  return (

    <div className="po-print-wrapper w-full min-h-screen bg-slate-100 print:bg-white p-4 print:p-0 flex justify-center overflow-x-auto">

      {/* A4 LANDSCAPE PRINT SHEET */}
      <div className="print-full-sheet relative w-[297mm] min-w-[297mm] h-[210mm] bg-white border border-black print:border-0 shadow-xl print:shadow-none overflow-hidden">

        <div className="po-content h-full px-[10mm] py-[7mm] flex flex-col font-mono text-black text-[10px]">

          {/* HEADER */}
          <header className="border-b border-black pb-2">

            <div className="grid grid-cols-[35%_30%_35%] items-center">

              <div className="text-left leading-relaxed">

                <div className="font-bold text-[12px]">
                  BALLY JUTE COMPANY LTD.
                </div>

                <div>
                  5, SREE CHARAN SARANI, BALLY,
                </div>

                <div>
                  DISTRICT HOWRAH, PIN : 711201
                </div>

              </div>

              <div className="text-center">

                <div className="font-bold text-[16px] tracking-wider">
                  RAW JUTE
                </div>

                <div className="font-bold text-[13px]">
                  PURCHASE ORDER
                </div>

              </div>

              <div className="text-right leading-relaxed">

                <div>
                  Order No : <strong>{poDisplayNo}</strong>
                </div>

                <div>
                  Date : <strong>{formatDateDotMatrix(po.date)}</strong>
                </div>

              </div>

            </div>

          </header>

          {/* PARTY DETAILS */}
          <section className="mt-3 border-b border-dashed border-black pb-2">

            <div className="grid grid-cols-[1fr_1fr] gap-x-6 gap-y-1">

              <div className="flex gap-2">
                <span className="shrink-0">Broker's Name :</span>

                <strong className="uppercase">
                  {po.broker || 'N/A'}
                </strong>
              </div>

              <div className="flex gap-2">
                <span className="shrink-0">Supplier Name :</span>

                <strong className="uppercase">
                  {po.supplier || 'N/A'}
                </strong>
              </div>

              <div className="flex gap-2">
                <span className="shrink-0">
                  Challan Supplier Name :
                </span>

                <strong className="uppercase">
                  {po.challan_supplier || po.supplier || 'N/A'}
                </strong>
              </div>

              <div className="flex gap-2">
                <span className="shrink-0">
                  JC Registration No :
                </span>

                <strong>
                  {po.jc_registration_no || ''}
                </strong>
              </div>

            </div>

          </section>

          {/* MAIN QUALITY TABLE */}
          <section className="mt-2">

            <table className="po-quality-table w-full table-fixed border-collapse">

              <colgroup>
                <col style={{ width: '7%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '19%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '15%' }} />
                <col style={{ width: '17%' }} />
              </colgroup>

              <thead>

                <tr className="border-y border-dashed border-black font-bold">

                  <th className="text-left py-1 pr-1">
                    Lorries
                  </th>

                  <th className="text-left py-1 pr-1">
                    Crop Year
                  </th>

                  <th className="text-left py-1 pr-1">
                    Agency
                  </th>

                  <th className="text-left py-1 pr-1">
                    Marka
                  </th>

                  <th className="text-left py-1 pr-1">
                    Quality
                  </th>

                  <th className="text-right py-1 pr-1">
                    Grade/Qty
                  </th>

                  <th className="text-right py-1">
                    Rate/Quntl
                  </th>

                </tr>

              </thead>

              <tbody>

                {displayRows.map((item, idx) => {

                  const isFirstRow = idx === 0;

                  return (

                    <tr
                      key={item ? `${item.grade_code}-${idx}` : 'empty'}
                      className="po-quality-row border-b border-dotted border-black"
                    >

                      {isFirstRow && (
                        <td
                          rowSpan={displayRows.length}
                          className="align-top text-left pr-1 pt-2"
                        >
                          <strong>
                            {po.total_no_of_lorries || '1'}
                          </strong>
                        </td>
                      )}

                      {isFirstRow && (
                        <td
                          rowSpan={displayRows.length}
                          className="align-top text-left pr-1 pt-2"
                        >
                          {cropYear}
                        </td>
                      )}

                      {isFirstRow && (
                        <td
                          rowSpan={displayRows.length}
                          className="align-top text-left pr-1 pt-2 whitespace-normal break-words"
                        >
                          {agencyDisplay}
                        </td>
                      )}

                      {isFirstRow && (
                        <td
                          rowSpan={displayRows.length}
                          className="align-top text-left pr-1 pt-2 whitespace-normal break-words"
                        >
                          {markaDisplay}
                        </td>
                      )}

                      <td className="align-top text-left pr-1 pt-2 font-bold break-words">
                        {item ? formatQualityName(item.grade_name) : ''}
                      </td>

                      <td className="align-top text-right pr-1 pt-2 font-bold">
                        {item?.qty ? item.qty : ''}
                      </td>

                      <td className="align-top text-right pt-2 font-bold">
                        {item?.rate
                          ? Number(item.rate).toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2
                            })
                          : ''}
                      </td>

                    </tr>

                  );

                })}

              </tbody>

            </table>

          </section>

          {/* SUMMARY */}
          <section className="mt-auto border-t border-dashed border-black pt-2">

            <div className="grid grid-cols-[22%_23%_27%_28%] gap-1">

              <div>
                Unit : <strong>{po.purchase_unit_name || 'DRUMS'}</strong>
              </div>

              <div>
                Units / Lorry :
                <strong>{po.units_per_lorry || '200'}</strong>
              </div>

              <div>
                Total Weight :
                <strong>{po.total_contract_mt || po.weight_per_lorry || '10.000'} M.Ton</strong>
              </div>

              <div className="text-left">
                Wt/Lvy (Mt.Ton) :
                <strong>
                  {Number(po.weight_per_lorry || '10.000').toFixed(3)}
                </strong>
              </div>

            </div>

            <div className="grid grid-cols-[22%_23%_27%_28%] gap-1 mt-1">

              <div>
                Area : <strong>{po.area || 'DAISSE'}</strong>
              </div>

              <div>
                Total No. of Lorries :
                <strong>{po.total_no_of_lorries || '1'}</strong>
              </div>

              <div>
                At [ <strong>{numberToWords(
                  Number(po.total_no_of_lorries) || 1
                )}</strong> ]
              </div>

              <div>
                Total Units :
                <strong>{po.total_units || '200'}</strong>
              </div>

            </div>

          </section>

          {/* DELIVERY / PENALTY */}
          <section className="mt-2 border-y border-dashed border-black py-2">

            <div className="grid grid-cols-[50%_20%_30%]">

              <div>
                Delivery Schedule :
                <strong>
                  {formatDateDotMatrix(po.delivery_from)} To{' '}
                  {formatDateDotMatrix(po.delivery_to)}
                </strong>
              </div>

              <div>
                Grace Days :
                <strong>{po.grace_days || '0'}</strong>
              </div>

              <div className="text-right">
                Delivery Penalty :
                <strong>{po.delivery_penalty || '5'}</strong>
              </div>

            </div>

            <div className="grid grid-cols-[50%_20%_30%] mt-1">

              <div>
                P.O Marka Type :
                <strong>{po.marka_type || 'Normal'}</strong>
              </div>

              <div>
                Marka Penalty :
                <strong>{po.marka_penalty || '0'}</strong>
              </div>

              <div className="text-right">
                Quantity Penalty :
                <strong>{po.qty_penalty || '0'}</strong>
              </div>

            </div>

          </section>

          {/* TERMS + SIGNATORY */}
          <section className="mt-2 grid grid-cols-[58%_42%] gap-2 items-end">

            <div className="min-w-0">

              <div className="flex gap-2">

                <div className="shrink-0 font-bold">
                  Terms & Condition :
                </div>

                <div className="flex-1 uppercase whitespace-pre-line leading-relaxed">
                  {po.terms_condition ||
                    'PENALTY RS.5/-PER DAY, AREA,\nAGENCY, GRADE, GRADE DIFFERENTIAL\nCAN CHANGE AS PER MARKET.'}
                </div>

              </div>

              {po.remarks && (

                <div className="flex gap-2 mt-1">

                  <div className="shrink-0 font-bold">
                    Remarks :
                  </div>

                  <div className="flex-1 uppercase whitespace-pre-line">
                    {po.remarks}
                  </div>

                </div>

              )}

            </div>

            <div className="flex justify-end pr-4">

              <div className="w-[65mm] text-center font-bold">

                <div>
                  For : BALLY JUTE COMPANY LTD.
                </div>

                <div className="h-[17mm]"></div>

                <div>
                  ( Authorised Signatory )
                </div>

              </div>

            </div>

          </section>

        </div>

      </div>

      {/* PRINT CSS */}
      <style>{`

        .po-quality-table {
          width: 100%;
          table-layout: fixed;
          border-spacing: 0;
        }

        .po-quality-table th,
        .po-quality-table td {
          overflow-wrap: break-word;
          word-break: normal;
          box-sizing: border-box;
        }

        .po-quality-table th {
          font-size: 9px;
          white-space: nowrap;
        }

        .po-quality-row {
          min-height: 22px;
          height: 22px;
        }

        @media print {

          @page {
            size: A4 landscape;
            margin: 5mm;
          }

          html,
          body,
          #root {
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
            overflow: visible !important;
          }

          body {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .po-print-wrapper {
            width: 100% !important;
            max-width: none !important;
            min-width: 0 !important;
            height: auto !important;
            min-height: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            overflow: visible !important;
            background: white !important;
          }

          .print-full-sheet {
            width: 100% !important;
            min-width: 0 !important;
            max-width: none !important;
            height: 200mm !important;
            min-height: 0 !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            box-shadow: none !important;
            overflow: visible !important;
            box-sizing: border-box !important;
            page-break-after: avoid !important;
            break-after: avoid !important;
          }

          /*
            INCREASE NON-TABLE TEXT SIZE.
            Previous scale: 85%.
            New scale: 95%.
            Width remains unchanged.
          */
          .po-content {
            width: 100% !important;
            height: 105.27% !important;
            min-height: 0 !important;
            padding: 1.5mm 3mm !important;
            box-sizing: border-box !important;
            overflow: visible !important;
            transform: scaleY(0.95) !important;
            transform-origin: top left !important;
            font-size: 10px !important;
            line-height: 1.2 !important;
          }

          /* HEADER */
          .po-content header {
            padding-bottom: 1.5mm !important;
            line-height: 1.2 !important;
            font-size: 10px !important;
          }

          .po-content header .text-\\[16px\\] {
            font-size: 15px !important;
          }

          .po-content header .text-\\[13px\\] {
            font-size: 12px !important;
          }

          .po-content header .text-\\[12px\\] {
            font-size: 11px !important;
          }

          /* PARTY DETAILS */
          .po-content > section:first-of-type {
            font-size: 10px !important;
            line-height: 1.25 !important;
          }

          /* SECTION SPACING */
          .po-content section {
            margin-top: 1.5mm !important;
            padding-top: 1mm !important;
            padding-bottom: 1mm !important;
          }

          /* QUALITY TABLE - KEEP EXISTING SIZE */
          .po-quality-table {
            width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
          }

          .po-quality-table th,
          .po-quality-table td {
            font-size: 8px !important;
            padding-top: 0.5mm !important;
            padding-bottom: 0.5mm !important;
            padding-left: 1mm !important;
            padding-right: 1mm !important;
            line-height: 1.05 !important;
            box-sizing: border-box !important;
          }

          .po-quality-table th {
            white-space: nowrap !important;
          }

          .po-quality-row {
            height: 15px !important;
            min-height: 15px !important;
          }

          /* SUMMARY - LARGER TEXT */
          .po-content section .grid {
            row-gap: 0 !important;
            line-height: 1.25 !important;
          }

          .po-content section .grid > div {
            font-size: 10px !important;
          }

          /* DELIVERY / PENALTY */
          .po-content section .mt-1 {
            margin-top: 1mm !important;
          }

          /* TERMS AND REMARKS */
          .po-content .leading-relaxed {
            line-height: 1.2 !important;
          }

          .po-content section:last-child {
            font-size: 10px !important;
            line-height: 1.2 !important;
          }

          /* SIGNATORY */
          .po-content .h-\\[17mm\\] {
            height: 12mm !important;
          }

          /* PREVENT UNWANTED BREAKS */
          .po-content,
          .po-content header,
          .po-content section,
          .po-quality-table {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }

        }

      `}</style>

    </div>

  );
}
