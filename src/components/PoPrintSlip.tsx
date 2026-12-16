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
  items: PoDetailItem[];
}

interface Props {
  po: PurchaseOrderData;
}

// Helper to convert small integer number of lorries to descriptive word format (e.g., 1 -> ONE, 2 -> TWO)
const numberToWords = (num: number): string => {
  const ones = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
  const tens = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];
  if (num === 0) return 'ZERO';
  if (num < 20) return ones[num];
  const tenPart = tens[Math.floor(num / 10)];
  const onePart = ones[num % 10];
  return `${tenPart}${onePart ? ' ' + onePart : ''}`;
};

export default function PoPrintSlip({ po }: Props) {
  const detailRows = po.items || [];
  
  // Format dates strictly into exact 2-digit typewriter style: DD/MM/YYYY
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

  const poDisplayNo = po.is_ptf ? po.ptf_no : po.no || 'BJCL-MANUAL';

  // Align details nicely with clean spacer lines
  const paddedItems = [...detailRows];
  while (paddedItems.length < 5) {
    paddedItems.push({
      srl: paddedItems.length + 1,
      crop: '',
      grade_code: '',
      grade_name: '',
      agency_code: '',
      agency_name: '',
      marka_code: '',
      marka_name: '',
      qty: 0,
      weight: 0,
      rate: 0
    });
  }

  // Pre-generate 14 continuous paper sprocket feedback holes for portrait presentation
  const sprocketHoles = Array.from({ length: 13 });

  // Ensure trailing dot on Quality descriptor just like in the scanned physical copy
  const formatQualityName = (name: string) => {
    if (!name) return '';
    const trimmed = name.trim();
    if (trimmed.endsWith('.')) return trimmed;
    return `${trimmed}.`;
  };

  return ( 
  <div className="w-full min-h-screen bg-slate-100 print:bg-white p-4 print:p-0 flex justify-center overflow-x-auto">

    {/* PRINT SHEET - A4 LANDSCAPE */}
    <div className="print-full-sheet relative w-[297mm] min-w-[297mm] h-[210mm] bg-white overflow-hidden border border-black print:border-0 shadow-xl print:shadow-none">

      <div className="h-full px-[10mm] py-[7mm] flex flex-col font-mono text-black text-[10px]">

        {/* HEADER */}
        <header className="border-b border-black pb-2">

          <div className="grid grid-cols-3 items-center">

            <div className="text-left leading-relaxed">
              <div className="font-bold text-[12px]">
                BALLY JUTE COMPANY LTD.
              </div>
              <div>5, SREE CHARAN SARANI, BALLY,</div>
              <div>DISTRICT HOWRAH, PIN : 711201</div>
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

          <div className="grid grid-cols-2 gap-x-8 gap-y-1">

            <div>
              Broker's Name :
              <strong className="ml-2 uppercase">
                {(po.broker || 'N/A').toUpperCase()}
              </strong>
            </div>

            <div>
              Supplier Name :
              <strong className="ml-2 uppercase">
                {(po.supplier || 'N/A').toUpperCase()}
              </strong>
            </div>

            <div>
              Challan Supplier Name :
              <strong className="ml-2 uppercase">
                {(po.challan_supplier || po.supplier || 'N/A').toUpperCase()}
              </strong>
            </div>

            <div>
              JC Registration No :
              <strong className="ml-2">
              </strong>
            </div>

          </div>

        </section>

        {/* CROP / MARKA / QUALITY INFORMATION */}
        <section className="mt-2">

          <div className="grid grid-cols-[35%_25%_40%] border-b border-black pb-1 font-bold">

            <div>
              <span>Crop Year / Agency</span>
            </div>

            <div>
              <span>Marka</span>
            </div>

            <div className="grid grid-cols-3 text-right">
              <span>Quality</span>
              <span>Grade/Qty</span>
              <span>Rate/Quntl</span>
            </div>

          </div>

          <table className="w-full table-fixed border-collapse text-[10px]">

            <colgroup>
              <col className="w-[8%]" />
              <col className="w-[12%]" />
              <col className="w-[15%]" />
              <col className="w-[15%]" />
              <col className="w-[16%]" />
              <col className="w-[16%]" />
              <col className="w-[18%]" />
            </colgroup>

            <tbody>

              {paddedItems.map((item, idx) => {

                const isFirstRow = idx === 0;

                return (

                  <tr
                    key={idx}
                    className="h-6 border-b border-dotted border-black"
                  >

                    {isFirstRow && (
                      <>

                        <td
                          rowSpan={paddedItems.length}
                          className="py-1 text-left align-top font-bold"
                        >
                          {po.total_no_of_lorries || '1'}
                        </td>

                        <td
                          rowSpan={paddedItems.length}
                          className="py-1 text-left align-top"
                        >
                          {item.crop || '2025-26'}
                        </td>

                        <td
                          rowSpan={paddedItems.length}
                          className="py-1 text-left align-top uppercase"
                        >
                          {item.agency_name || po.area || ''}
                        </td>

                        <td
                          rowSpan={paddedItems.length}
                          className="py-1 text-left align-top uppercase"
                        >
                          {item.marka_name || 'NO MARK'}
                        </td>

                      </>
                    )}

                    <td className="py-1 text-left uppercase font-bold">
                      {formatQualityName(item.grade_name)}
                    </td>

                    <td className="py-1 text-right font-bold">
                      {item.qty ? item.qty : ''}
                    </td>

                    <td className="py-1 text-right font-bold">
                      {item.rate
                        ? Number(item.rate).toLocaleString(undefined, {
                            minimumFractionDigits: 2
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
        <section className="mt-3 border-t border-black pt-2">

          <div className="grid grid-cols-4 gap-3">

            <div>
              Unit : <strong>{po.purchase_unit_name || 'DRUMS'}</strong>
            </div>

            <div>
              Units / Lorry :
              <strong>{po.units_per_lorry || '200'}</strong>
            </div>

            <div>
              Total Units :
              <strong>{po.total_units || '200'}</strong>
            </div>

            <div className="text-right">
              Total Weight :
              <strong>
                {Number(po.weight_per_lorry || '10.000').toFixed(3)} M.Ton
              </strong>
            </div>

          </div>

          <div className="grid grid-cols-[25%_1fr] mt-2 gap-3">

            <div>
              AREA : <strong>{po.area || 'DAISSE'}</strong>
            </div>

            <div>
              Total No. of Lorries :
              <strong>{po.total_no_of_lorries || '1'}</strong>
              ({numberToWords(Number(po.total_no_of_lorries) || 1)})
            </div>

          </div>

        </section>

        {/* DELIVERY AND PENALTY */}
        <section className="mt-2 border-y border-black py-2">

          <div className="grid grid-cols-[50%_25%_25%]">

            <div>
              <div className="font-bold">DELIVERY SCHEDULE</div>
              <div>
                {formatDateDotMatrix(po.delivery_from)} To{' '}
                {formatDateDotMatrix(po.delivery_to)}
              </div>
            </div>

            <div>
              <div className="font-bold">GRACE DAYS</div>
              <div>{po.grace_days || '0'}</div>
            </div>

            <div className="text-right">
              <div className="font-bold">DELIVERY PENALTY</div>
              <div>{po.delivery_penalty || '5'}</div>
            </div>

          </div>

          <div className="grid grid-cols-[50%_25%_25%] mt-2">

            <div>
              <div className="font-bold">P.O MARKA TYPE</div>
              <div>{po.marka_type || 'Normal'}</div>
            </div>

            <div>
              <div className="font-bold">MARKA PENALTY</div>
              <div>{po.marka_penalty || '0'}</div>
            </div>

            <div className="text-right">
              <div className="font-bold">QUANTITY PENALTY</div>
              <div>{po.qty_penalty || '0'}</div>
            </div>

          </div>

        </section>

        {/* TERMS AND CONDITIONS */}
        <section className="mt-2">

          <div className="flex gap-3">

            <div className="shrink-0 font-bold">
              Terms & Condition :
            </div>

            <div className="flex-1 uppercase whitespace-pre-line leading-relaxed">
              {po.terms_condition ||
                'AREA, AGENCY,\nGRADE, GRADE DIFFERENTIAL CAN\nCHANGE AS PER MARKET.'}
            </div>

          </div>

          {po.remarks && (

            <div className="flex gap-3 mt-2">

              <div className="shrink-0 font-bold">
                Remarks :
              </div>

              <div className="flex-1 uppercase whitespace-pre-line">
                {po.remarks}
              </div>

            </div>

          )}

        </section>

        {/* AUTHORISED SIGNATORY */}
        <section className="mt-auto flex justify-end pr-5 pb-2">

          <div className="w-[65mm] text-center font-bold">

            <div>
              For : BALLY JUTE COMPANY LTD.
            </div>

            <div className="h-[20mm]"></div>

            <div>
              ( Authorised Signatory )
            </div>

          </div>

        </section>

      </div>

    </div>

    <style>{`

      @media print {

        @page {
          size: A4 landscape;
          margin: 0;
        }

        html, body {
          width: 297mm;
          height: 210mm;
          margin: 0 !important;
          padding: 0 !important;
          background: white !important;
        }

        body {
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }

        .print-full-sheet {
          width: 297mm !important;
          min-width: 297mm !important;
          height: 210mm !important;
          min-height: 210mm !important;
          max-height: 210mm !important;
          margin: 0 !important;
          padding: 0 !important;
          border: none !important;
          box-shadow: none !important;
          overflow: hidden !important;
          page-break-after: avoid !important;
          break-after: avoid !important;
        }

      }

    `}</style>

  </div>
  );
}
