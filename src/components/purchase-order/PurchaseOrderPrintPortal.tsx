
import React from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import PoPrintSlip from '../PoPrintSlip';
import { generatePoHtmlEmail } from './PoPrintSlipHelper';
import { downloadPoPdfFile } from '../../utils/purchaseOrderPdfGenerator';

interface PurchaseOrderPrintPortalProps {
  printingPo: any | null;
  isSaudaCheckPoint?: boolean;
  onClose: () => void;
  onDownloadPdf?: (po: any) => void;
}

export const PurchaseOrderPrintPortal: React.FC<PurchaseOrderPrintPortalProps> = ({
  printingPo,
  isSaudaCheckPoint,
  onClose,
  onDownloadPdf
}) => {
  if (!printingPo) return null;

  const isScp = Boolean(isSaudaCheckPoint || printingPo?.is_sauda_checkpoint);

  const handleDownload = () => {
    const payload = isScp ? { ...printingPo, is_sauda_checkpoint: true } : printingPo;
    if (Array.isArray(payload?.items)) {
      downloadPoPdfFile(payload);
    } else if (onDownloadPdf) {
      onDownloadPdf(payload);
    } else {
      downloadPoPdfFile(payload);
    }
  };

  const portalModal = (
    <div className="fixed inset-0 z-[200] bg-[#525659] flex flex-col print:bg-white print:static print:z-auto print-modal">

      <style>{`
        .sauda-slip-print-wrapper table.clean-print-table {
          border-collapse: collapse !important;
          width: 100%;
          background-color: #ffffff;
        }
        .sauda-slip-print-wrapper table.clean-print-table th {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        @media print {

          /* Hide everything initially */
          body * {
            visibility: hidden !important;
          }

          /* Show only the print modal and its contents */
          .print-modal,
          .print-modal * {
            visibility: visible !important;
          }

          /* Hide toolbar and buttons */
          .no-print {
            display: none !important;
            visibility: hidden !important;
          }

          html,
          body {
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            overflow: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
          }

          /* Print modal */
          .print-modal {
            position: absolute !important;
            top: 0 !important;
            left: 0 !important;
            display: block !important;
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            background: white !important;
            box-shadow: none !important;
            border: none !important;
          }

          /* Remove viewer spacing */
          .print-content {
            display: block !important;
            width: 100% !important;
            height: auto !important;
            overflow: visible !important;
            padding: 0 !important;
            margin: 0 !important;
          }

          @page {
            size: ${isScp ? 'A4 portrait' : 'A5 portrait'};
            margin: ${isScp ? '8mm' : '0'};
          }
        }
      `}</style>

      {/* Viewer Toolbar */}
      <div className="flex-none bg-[#323639] shadow-md px-6 py-3 flex justify-between items-center no-print text-white text-xs">
        <div className="flex items-center gap-4">
          <button
            onClick={onClose}
            className="p-2 text-gray-300 hover:bg-white/10 rounded-full transition cursor-pointer"
            title="Back to Register"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <span className="font-bold tracking-wider uppercase">
            Purchase_Order_#{printingPo.ptf_no || printingPo.no}.pdf
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isScp && (
            <button
              onClick={handleDownload}
              className="bg-emerald-600 hover:bg-emerald-500 text-white px-5 py-2 rounded shadow flex items-center gap-2 font-bold transition cursor-pointer"
              title="Download official PDF Document"
            >
              <Download className="w-4 h-4" />
              Download PDF Slip
            </button>
          )}

          <button
            onClick={() => window.print()}
            className="bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2 rounded shadow flex items-center gap-2 font-bold transition cursor-pointer"
            title="Print Document"
          >
            <Printer className="w-4 h-4" />
            {isScp ? 'Print Document' : 'Print Document (A4 Half Vertical)'}
          </button>
        </div>
      </div>

      {/* Only this section will print */}
      <div className="flex-1 overflow-y-auto p-4 flex justify-center print-content print:p-0 print:overflow-visible">
        {isScp ? (
          <div
            className="sauda-slip-print-wrapper w-full max-w-[820px] bg-white shadow-2xl p-4 print:shadow-none print:p-0 print:max-w-none"
            dangerouslySetInnerHTML={{
              __html: generatePoHtmlEmail({ ...printingPo, is_sauda_checkpoint: true }).replace(
                /<table(?![^>]*clean-print-table)/gi,
                '<table class="clean-print-table" '
              )
            }}
          />
        ) : (
          <PoPrintSlip po={printingPo} />
        )}
      </div>

    </div>
  );

  return createPortal(portalModal, document.body);
};
