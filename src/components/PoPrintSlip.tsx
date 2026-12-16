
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

  const formatQualityName = (name: string) => {
    if (!name) return '';

    const trimmed = name.trim();

    return trimmed.endsWith('.') ? trimmed : `${trimmed}.`;
  };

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

  const displayRows = qualityRows.length > 0
    ? qualityRows
    : [null];

  const uniqueAgencies = getUniqueNames(
    detailRows.map(item => item.agency_name)
  );

  const uniqueMarkas = getUniqueNames(
    detailRows.map(item => item.marka_name)
  );

  const cropYear =
    getUniqueNames(detailRows.map(item => item.crop))[0] || '2025-26';

  const agencyDisplay =
    uniqueAgencies.join(', ') || po.area || '';

  const markaDisplay =
    uniqueMarkas.join(', ') || 'NO MARK';

  const poDisplayNo = po.is_ptf
    ? po.ptf_no
    : po.no || 'BJCL-MANUAL';

  return (
    <div className="po-print-wrapper w-full bg-slate-100 print:bg-white p-4 print:p-0 flex justify-center overflow-x-auto">

      {/* HALF A4 VERTICAL SLIP */}
      <div className="print-full-sheet relative w-[148.5mm] min-w-[148.5mm] min-h-[210mm] bg-white border border-black print:border-0 shadow-xl print:shadow-none">

        <div className="po-content min-h-full px-[5mm] py-[5mm] flex flex-col font-mono text-black text-[8px]">

          {/* HEADER */}
          <header className="border-b border-black pb-2">

            <div className="grid grid-cols-[55%_45%] items-center">

              <div className="text-left leading-relaxed">

                <div className="font-bold text-[10px]">
                  BALLY JUTE COMPANY LTD.
                </div>

                <div>
                  5, SREE CHARAN SARANI, BALLY,
                </div>

                <div>
                  DISTRICT HOWRAH, PIN : 711201
                </div>

              </div>

              <div className="text-right">

                <div className="font-bold text-[13px] tracking-wider">
                  RAW JUTE
                </div>

                <div className="font-bold text-[10px]">
                  PURCHASE ORDER
                </div>

                <div className="mt-1">
                  Order No : <strong>{poDisplayNo}</strong>
                </div>

                <div>
                  Date : <strong>{formatDateDotMatrix(po.date)}</strong>
                </div>

              </div>

            </div>

          </header>

          {/* PARTY DETAILS */}
          <section className="mt-2 border-b border-dashed border-black pb-2">

            <div className="grid grid-cols-1 gap-y-1">

              <div className="flex gap-1">
                <span className="shrink-0">Broker's Name :</span>
                <strong className="uppercase break-words">
                  {po.broker || 'N/A'}
                </strong>
              </div>

              <div className="flex gap-1">
                <span className="shrink-0">Supplier Name :</span>
                <strong className="uppercase break-words">
                  {po.supplier || 'N/A'}
                </strong>
              </div>

              <div className="flex gap-1">
                <span className="shrink-0">
                  Challan Supplier Name :
                </span>
                <strong className="uppercase break-words">
                  {po.challan_supplier || po.supplier || 'N/A'}
                </strong>
              </div>

              <div className="flex gap-1">
                <span className="shrink-0">
                  JC Registration No :
                </span>
                <strong className="break-words">
                  {po.jc_registration_no || ''}
                </strong>
              </div>

            </div>

          </section>

          {/* MAIN QUALITY TABLE */}
          <section className="mt-2">

            <table className="po-quality-table w-full table-fixed border-collapse">

              <colgroup>
                <col style={{ width: '11%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '22%' }} />
                <col style={{ width: '17%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '9%' }} />
                <col style={{ width: '8%' }} />
              </colgroup>

              <thead>

                <tr className="border-y border-dashed border-black font-bold">

                  <th className="text-left py-1 pr-1">
                    Lorry
                  </th>

                  <th className="text-left py-1 pr-1">
                    Crop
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
                    Qty
                  </th>

                  <th className="text-right py-1">
                    Rate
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
          <section className="mt-2 border-t border-dashed border-black pt-2">

            <div className="grid grid-cols-2 gap-y-2">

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

              <div>
                Wt/Lvy (Mt.Ton) :
                <strong>
                  {Number(po.weight_per_lorry || '10.000').toFixed(3)}
                </strong>
              </div>

            </div>

            <div className="grid grid-cols-2 gap-y-2 mt-2">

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

            <div className="grid grid-cols-1 gap-y-2">

              <div>
                Delivery Schedule :
                <strong>
                  {formatDateDotMatrix(po.delivery_from)} To{' '}
                  {formatDateDotMatrix(po.delivery_to)}
                </strong>
              </div>

              <div className="grid grid-cols-2 gap-y-2">

                <div>
                  Grace Days :
                  <strong>{po.grace_days || '0'}</strong>
                </div>

                <div>
                  Delivery Penalty :
                  <strong>{po.delivery_penalty || '5'}</strong>
                </div>

                <div>
                  P.O Marka Type :
                  <strong>{po.marka_type || 'Normal'}</strong>
                </div>

                <div>
                  Marka Penalty :
                  <strong>{po.marka_penalty || '0'}</strong>
                </div>

                <div>
                  Quantity Penalty :
                  <strong>{po.qty_penalty || '0'}</strong>
                </div>

              </div>

            </div>

          </section>

          {/* TERMS + SIGNATORY */}
          <section className="mt-2 grid grid-cols-1 gap-3">

            <div className="min-w-0">

              <div className="flex gap-2">

                <div className="shrink-0 font-bold">
                  Terms & Condition :
                </div>

                <div className="flex-1 uppercase whitespace-pre-line leading-relaxed break-words">
                  {po.terms_condition ||
                    'PENALTY RS.5/-PER DAY, AREA,\nAGENCY, GRADE, GRADE DIFFERENTIAL\nCAN CHANGE AS PER MARKET.'}
                </div>

              </div>

              {po.remarks && (

                <div className="flex gap-2 mt-2">

                  <div className="shrink-0 font-bold">
                    Remarks :
                  </div>

                  <div className="flex-1 uppercase whitespace-pre-line leading-relaxed break-words">
                    {po.remarks}
                  </div>

                </div>

              )}

            </div>

            <div className="flex justify-end pr-1">

              <div className="w-full text-right font-bold">

                <div>
                  For : BALLY JUTE COMPANY LTD.
                </div>

                <div className="h-[12mm]"></div>

                <div>
                  ( Authorised Signatory )
                </div>

              </div>

            </div>

          </section>

        </div>

      </div>

      {/* PRINT STYLES */}
      <style>{`

        .po-quality-table {
          width: 100%;
          table-layout: fixed;
          border-spacing: 0;
        }

        .po-quality-table th,
        .po-quality-table td {
          overflow-wrap: anywhere;
          word-break: normal;
          box-sizing: border-box;
        }

        .po-quality-table th {
          font-size: 8px;
          white-space: normal;
        }

        .po-quality-row {
          min-height: 20px;
          height: 20px;
        }

        @media print {

          @page {
            size: A4 landscape;
            margin: 0;
          }

          html,
          body,
          #root {
            width: 297mm !important;
            height: 210mm !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
          }

          body {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .po-print-wrapper {
            width: 148.5mm !important;
            min-width: 148.5mm !important;
            max-width: 148.5mm !important;
            height: 210mm !important;
            min-height: 210mm !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            overflow: visible !important;
            background: white !important;
          }

          .print-full-sheet {
            width: 148.5mm !important;
            min-width: 148.5mm !important;
            max-width: 148.5mm !important;
            height: 210mm !important;
            min-height: 210mm !important;
            max-height: 210mm !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            box-shadow: none !important;
            overflow: visible !important;
            page-break-after: avoid !important;
            break-after: avoid !important;
          }

          .po-content {
            width: 100% !important;
            height: 100% !important;
            min-height: 0 !important;
            padding: 5mm !important;
            box-sizing: border-box !important;
            overflow: visible !important;
            font-size: 7px !important;
          }

          .po-quality-table {
            width: 100% !important;
            table-layout: fixed !important;
          }

          .po-quality-table th,
          .po-quality-table td {
            font-size: 7px !important;
            padding-left: 0.5mm !important;
            padding-right: 0.5mm !important;
          }

          .po-quality-table th {
            white-space: normal !important;
          }

          .po-quality-row {
            height: 17px !important;
          }

          .po-content section,
          .po-content header {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }

          .po-content > section:last-child {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }

        }

      `}</style>

    </div>
  );
}
