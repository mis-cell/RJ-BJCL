import jsPDF from 'jspdf';
import {
  ArrivalReportFilterCriteria,
  ArrivalReportMrGroup
} from '../../types/systemReport.types';
import {
  ArrivalReportSummaryTotals,
  calculateArrivalReportTotals
} from './arrivalReportService';
import { formatCount, formatDisplayDate, formatQuantityMT } from './systemReportSanitizers';
import { getAuthenticatedUserFullName, initUserMap } from '../../lib/userResolver';

export interface ArrivalReportPdfOptions {
  filters: ArrivalReportFilterCriteria;
  totals?: ArrivalReportSummaryTotals;
  printedBy?: string;
  printedOn?: Date;
}

const DEFAULT_COMPANY = 'BALLY JUTE COMPANY LIMITED';

const escapeXml = (s: any): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export function formatArrivalPeriodHeading(filters: ArrivalReportFilterCriteria): string {
  const fromIso = String(filters.dateFrom || '').trim();
  const toIso = String(filters.dateTo || '').trim();
  const fyPart = filters.financialYear ? `   |   FY ${filters.financialYear}` : '';

  if (fromIso && toIso) {
    if (fromIso === toIso) {
      return `Arrival Date: ${formatDisplayDate(fromIso)}${fyPart}`;
    }
    return `From: ${formatDisplayDate(fromIso)}   To: ${formatDisplayDate(toIso)}${fyPart}`;
  }
  if (fromIso) return `From: ${formatDisplayDate(fromIso)}${fyPart}`;
  if (toIso) return `Up To: ${formatDisplayDate(toIso)}${fyPart}`;
  return `Arrival Date: All Dates${fyPart}`;
}

export function formatPrintTimestampIST(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(date);
    const map: Record<string, string> = {};
    parts.forEach(p => {
      map[p.type] = p.value;
    });
    return `${map.day}-${map.month}-${map.year} ${map.hour}:${map.minute}:${map.second}`;
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }
}

export function buildAppliedFiltersLabel(filters: ArrivalReportFilterCriteria): string {
  const parts: string[] = [];
  if (filters.mrNo) parts.push(`Arrival/MR: ${filters.mrNo}`);
  if (filters.lorryNo) parts.push(`Lorry: ${filters.lorryNo}`);
  if (filters.poNo) parts.push(`PO: ${filters.poNo}`);
  if (filters.broker) parts.push(`Broker: ${filters.broker}`);
  if (filters.supplier) parts.push(`Supplier: ${filters.supplier}`);
  if (filters.agency) parts.push(`Agency: ${filters.agency}`);
  if (filters.marks) parts.push(`Marks: ${filters.marks}`);
  if (filters.grade) parts.push(`Grade: ${filters.grade}`);
  if (filters.unit) parts.push(`Unit: ${filters.unit}`);
  if (filters.searchQuery) parts.push(`Search: "${filters.searchQuery}"`);
  return parts.join(' | ');
}

// Column geometry for A4 Portrait (210mm width, 9mm left + 9mm right margins = 192mm printable width)
const PDF_MARGIN_L = 9;
const PDF_MARGIN_R = 9;
const PDF_PAGE_W = 210;
const PDF_PAGE_H = 297;
const PDF_PRINTABLE_W = PDF_PAGE_W - PDF_MARGIN_L - PDF_MARGIN_R; // 192mm

interface PdfColSpec {
  x: number;
  w: number;
}

const COLS: Record<
  'arrivalNo' | 'lorryDate' | 'poNo' | 'party' | 'agency' | 'marks' | 'gradeWt' | 'qty' | 'unit',
  PdfColSpec
> = {
  arrivalNo: { x: 9, w: 19 },
  lorryDate: { x: 28, w: 24 },
  poNo: { x: 52, w: 16 },
  party: { x: 68, w: 41 },
  agency: { x: 109, w: 23 },
  marks: { x: 132, w: 18 },
  gradeWt: { x: 150, w: 23 },
  qty: { x: 173, w: 11 },
  unit: { x: 184, w: 17 } // Ends cleanly at 201mm (9mm right margin) so BALES/LOOSE never clip
};

const TABLE_HEADER_Y = 28;
const TABLE_HEADER_H = 10.5;
const CONTENT_TOP_Y = TABLE_HEADER_Y + TABLE_HEADER_H + 2.5; // 41mm
const CONTENT_BOTTOM_Y = PDF_PAGE_H - 16; // 281mm

/**
 * Generates an A4 Portrait jsPDF document for the full filtered MR-wise Arrival Report.
 */
export function buildArrivalReportPdfDocument(
  groups: ArrivalReportMrGroup[],
  options: ArrivalReportPdfOptions
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const totals = options.totals || calculateArrivalReportTotals(groups);
  const periodHeading = formatArrivalPeriodHeading(options.filters);
  const printedBy = (options.printedBy || getAuthenticatedUserFullName() || 'User').trim();
  const printedOn = formatPrintTimestampIST(options.printedOn || new Date());
  const filtersLine = buildAppliedFiltersLabel(options.filters);

  const drawPageChromeHeader = (pageNumber: number) => {
    // Company Header (Top Left)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(75, 85, 99);
    doc.text(DEFAULT_COMPANY, PDF_MARGIN_L, 11.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(17, 24, 39);
    doc.text('RAW JUTE ARRIVAL REPORT', PDF_MARGIN_L, 17);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(75, 85, 99);
    doc.text(periodHeading, PDF_MARGIN_L, 22);

    if (filtersLine) {
      doc.setFontSize(6.8);
      doc.setTextColor(107, 114, 128);
      const clipped = doc.splitTextToSize(`Filters: ${filtersLine}`, PDF_PRINTABLE_W - 32)[0] || '';
      doc.text(clipped, PDF_MARGIN_L, 25.6);
    }

    // Top-right placeholder slot (stamped cleanly once total page count is known, reserve pageNumber here if needed)
    void pageNumber;

    // Light grey column header bar matching reference layout cleanly
    doc.setFillColor(237, 237, 237);
    doc.rect(PDF_MARGIN_L, TABLE_HEADER_Y, PDF_PRINTABLE_W, TABLE_HEADER_H, 'F');
    doc.setDrawColor(209, 213, 219);
    doc.setLineWidth(0.25);
    doc.line(PDF_MARGIN_L, TABLE_HEADER_Y, PDF_PAGE_W - PDF_MARGIN_R, TABLE_HEADER_Y);
    doc.line(PDF_MARGIN_L, TABLE_HEADER_Y + TABLE_HEADER_H, PDF_PAGE_W - PDF_MARGIN_R, TABLE_HEADER_Y + TABLE_HEADER_H);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(17, 24, 39);

    const hLine1Y = TABLE_HEADER_Y + 4;
    const hLine2Y = TABLE_HEADER_Y + 8.2;

    doc.text('Arrival No.', COLS.arrivalNo.x + 1, hLine1Y);

    doc.text('Lorry Number', COLS.lorryDate.x + 1, hLine1Y);
    doc.text('Arrival Date', COLS.lorryDate.x + 1, hLine2Y);

    doc.text('P.O. No.', COLS.poNo.x + 1, hLine1Y);

    doc.text('Broker Name', COLS.party.x + 1, hLine1Y);
    doc.text('Supplier Name', COLS.party.x + 1, hLine2Y);

    doc.text('Agency', COLS.agency.x + 1, hLine1Y);
    doc.text('Marks', COLS.marks.x + 1, hLine1Y);

    doc.text('Stock Grade', COLS.gradeWt.x + COLS.gradeWt.w - 1, hLine1Y, { align: 'right' });
    doc.text('Receipt Wt.', COLS.gradeWt.x + COLS.gradeWt.w - 1, hLine2Y, { align: 'right' });

    doc.text('Qty', COLS.qty.x + COLS.qty.w - 1.5, hLine1Y, { align: 'right' });
    doc.text('Unit', COLS.unit.x + 1.5, hLine1Y);
  };

  drawPageChromeHeader(1);
  let cursorY = CONTENT_TOP_Y;

  const lineH = 3.5;

  const measurePartyBlock = (mr: ArrivalReportMrGroup): string[][] => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    return mr.brokerSupplierLines.map(line =>
      doc.splitTextToSize(line, COLS.party.w - 2.5)
    );
  };

  const measureMrBlock = (mr: ArrivalReportMrGroup) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    const partyBlocks = measurePartyBlock(mr);
    const totalPartyLines = partyBlocks.reduce((s, arr) => s + arr.length, 0);
    const partyHeight = Math.max(lineH, totalPartyLines * lineH + 1);
    const leftMetaHeight = Math.max(lineH * 2 + 1, partyHeight);

    const detailLayouts = mr.details.map((d, dIdx) => {
      const agencyStr = mr.hasCommonAgency ? (dIdx === 0 ? mr.commonAgency : '') : (d.agency || '—');
      const agencyLines = agencyStr ? doc.splitTextToSize(agencyStr, COLS.agency.w - 2) : [];
      const marksLines = doc.splitTextToSize(d.marks || '—', COLS.marks.w - 2);
      const gradeLines = doc.splitTextToSize(d.stockGradeName || '—', COLS.gradeWt.w - 2);
      const gradeWtHeight = gradeLines.length * lineH + lineH; // grade lines + receipt wt line
      const rowHeight = Math.max(
        agencyLines.length * lineH,
        marksLines.length * lineH,
        gradeWtHeight
      ) + 1.6;
      return { d, agencyLines, marksLines, gradeLines, rowHeight };
    });

    const allDetailsHeight = detailLayouts.reduce((s, l) => s + l.rowHeight, 0);
    const bodyHeight = Math.max(leftMetaHeight, allDetailsHeight);
    const subtotalHeight = 6.2;

    const remarksLines = mr.remarks
      ? doc.splitTextToSize(`Remarks: ${mr.remarks}`, COLS.party.w + COLS.agency.w + COLS.marks.w + COLS.gradeWt.w + COLS.qty.w + COLS.unit.w - 4)
      : [];
    const remarksHeight = remarksLines.length > 0 ? remarksLines.length * 3.5 + 2.5 : 0;
    const dividerGap = 2.5;

    return {
      partyBlocks,
      leftMetaHeight,
      detailLayouts,
      bodyHeight,
      subtotalHeight,
      remarksLines,
      remarksHeight,
      totalHeight: bodyHeight + subtotalHeight + remarksHeight + dividerGap
    };
  };

  const drawMrGroupHeaderColumns = (mr: ArrivalReportMrGroup, startY: number, partyBlocks: string[][], isContinuation = false) => {
    doc.setFont('helvetica', isContinuation ? 'bold' : 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(17, 24, 39);
    doc.text(
      isContinuation ? `${mr.arrivalNoDisplay} (Contd.)` : mr.arrivalNoDisplay,
      COLS.arrivalNo.x + 1,
      startY + 3.2
    );

    if (!isContinuation) {
      doc.setFont('helvetica', 'normal');
      doc.text(mr.lorryNo || '—', COLS.lorryDate.x + 1, startY + 3.2);
      doc.setTextColor(75, 85, 99);
      doc.text(mr.tempArrivalDateDisplay || '—', COLS.lorryDate.x + 1, startY + 6.9);

      doc.setTextColor(17, 24, 39);
      const poText = doc.splitTextToSize(mr.poNo || '—', COLS.poNo.w - 1.5);
      doc.text(poText[0] || '—', COLS.poNo.x + 1, startY + 3.2);

      let py = startY + 3.2;
      partyBlocks.forEach((lines, bIdx) => {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(bIdx === 0 ? 17 : 75, bIdx === 0 ? 24 : 85, bIdx === 0 ? 39 : 99);
        lines.forEach(ln => {
          doc.text(ln, COLS.party.x + 1, py);
          py += lineH;
        });
      });
    }
  };

  const drawDetailRow = (
    layout: { d: ArrivalReportMrGroup['details'][number]; agencyLines: string[]; marksLines: string[]; gradeLines: string[]; rowHeight: number },
    y: number
  ) => {
    const { d, agencyLines, marksLines, gradeLines } = layout;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(17, 24, 39);

    let ay = y + 3.2;
    agencyLines.forEach(ln => {
      doc.text(ln, COLS.agency.x + 1, ay);
      ay += lineH;
    });

    let my = y + 3.2;
    marksLines.forEach(ln => {
      doc.text(ln, COLS.marks.x + 1, my);
      my += lineH;
    });

    let gy = y + 3.2;
    gradeLines.forEach(ln => {
      doc.text(ln, COLS.gradeWt.x + COLS.gradeWt.w - 1, gy, { align: 'right' });
      gy += lineH;
    });
    doc.setTextColor(55, 65, 81);
    doc.text(formatQuantityMT(d.finalReceiptWtMt), COLS.gradeWt.x + COLS.gradeWt.w - 1, gy, { align: 'right' });

    doc.setTextColor(17, 24, 39);
    const qtyStr = d.quantity === null || d.quantity === undefined ? '—' : formatCount(d.quantity);
    doc.text(qtyStr, COLS.qty.x + COLS.qty.w - 1.5, y + 3.2, { align: 'right' });

    doc.text(d.unit || 'BALES', COLS.unit.x + 1.5, y + 3.2);
  };

  if (groups.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(107, 114, 128);
    doc.text('No Mill Inspection arrival records match the applied filters.', PDF_PAGE_W / 2, cursorY + 12, { align: 'center' });
  } else {
    groups.forEach((mr) => {
      const measured = measureMrBlock(mr);
      const fitsOnSinglePage = CONTENT_TOP_Y + measured.totalHeight <= CONTENT_BOTTOM_Y;

      // Keep complete MR group together whenever possible
      if (fitsOnSinglePage && cursorY + measured.totalHeight > CONTENT_BOTTOM_Y && cursorY > CONTENT_TOP_Y + 1) {
        doc.addPage();
        drawPageChromeHeader(doc.getNumberOfPages());
        cursorY = CONTENT_TOP_Y;
      }

      const mrBlockStartY = cursorY;
      drawMrGroupHeaderColumns(mr, mrBlockStartY, measured.partyBlocks, false);

      let detailY = mrBlockStartY;
      let partyEndYOnPage = mrBlockStartY + measured.leftMetaHeight;

      measured.detailLayouts.forEach((layout) => {
        if (detailY + layout.rowHeight + measured.subtotalHeight > CONTENT_BOTTOM_Y && detailY > CONTENT_TOP_Y + 1) {
          doc.addPage();
          drawPageChromeHeader(doc.getNumberOfPages());
          detailY = CONTENT_TOP_Y;
          drawMrGroupHeaderColumns(mr, detailY, [], true);
          partyEndYOnPage = detailY + 6;
        }
        drawDetailRow(layout, detailY);
        detailY += layout.rowHeight;
      });

      let afterDetailsY = Math.max(detailY, partyEndYOnPage);

      // Subtotal block
      if (afterDetailsY + measured.subtotalHeight + measured.remarksHeight > CONTENT_BOTTOM_Y) {
        doc.addPage();
        drawPageChromeHeader(doc.getNumberOfPages());
        afterDetailsY = CONTENT_TOP_Y;
        drawMrGroupHeaderColumns(mr, afterDetailsY, [], true);
        afterDetailsY += 5;
      }

      // Top & bottom thin lines for MR Subtotal aligned cleanly from Marks/Agency through Unit
      const subRuleStartX = COLS.agency.x;
      doc.setDrawColor(156, 163, 175);
      doc.setLineWidth(0.25);
      doc.line(subRuleStartX, afterDetailsY + 0.3, PDF_PAGE_W - PDF_MARGIN_R, afterDetailsY + 0.3);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(17, 24, 39);
      doc.text('Total Arr. Wt. | Total Qty:', subRuleStartX, afterDetailsY + 4.2);
      doc.text(`${formatQuantityMT(mr.totalWeightMt)} MT`, COLS.gradeWt.x + COLS.gradeWt.w - 1, afterDetailsY + 4.2, { align: 'right' });
      doc.text(mr.subtotalQtyDisplay, COLS.qty.x + COLS.qty.w - 1.5, afterDetailsY + 4.2, { align: 'right' });

      doc.line(subRuleStartX, afterDetailsY + 5.8, PDF_PAGE_W - PDF_MARGIN_R, afterDetailsY + 5.8);

      cursorY = afterDetailsY + 6.5;

      // Remarks block if non-empty
      if (measured.remarksLines.length > 0) {
        if (cursorY + measured.remarksHeight > CONTENT_BOTTOM_Y) {
          doc.addPage();
          drawPageChromeHeader(doc.getNumberOfPages());
          cursorY = CONTENT_TOP_Y;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(55, 65, 81);
        let ry = cursorY + 3.2;
        measured.remarksLines.forEach((rLine: string, rIdx: number) => {
          doc.setFont('helvetica', rIdx === 0 ? 'bold' : 'normal');
          doc.text(rLine, COLS.party.x + 1, ry);
          ry += 3.5;
        });
        cursorY = ry + 1;
      }

      // Crisp horizontal MR group divider line across full printable table width
      doc.setDrawColor(107, 114, 128);
      doc.setLineWidth(0.35);
      doc.line(PDF_MARGIN_L, cursorY, PDF_PAGE_W - PDF_MARGIN_R, cursorY);
      cursorY += 2.6;
    });

    // GRAND TOTAL block
    const grandBlockH = totals.looseWeightMt > 0 ? 13 : 8.5;
    if (cursorY + grandBlockH > CONTENT_BOTTOM_Y) {
      doc.addPage();
      drawPageChromeHeader(doc.getNumberOfPages());
      cursorY = CONTENT_TOP_Y;
    }

    doc.setFillColor(243, 244, 246);
    doc.rect(PDF_MARGIN_L, cursorY, PDF_PRINTABLE_W, grandBlockH, 'F');
    doc.setDrawColor(17, 24, 39);
    doc.setLineWidth(0.45);
    doc.line(PDF_MARGIN_L, cursorY, PDF_PAGE_W - PDF_MARGIN_R, cursorY);
    doc.line(PDF_MARGIN_L, cursorY + grandBlockH, PDF_PAGE_W - PDF_MARGIN_R, cursorY + grandBlockH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(17, 24, 39);
    doc.text(
      `GRAND TOTAL (${formatCount(totals.totalArrivals)} MRs  |  ${formatCount(totals.totalLorries)} Lorries)`,
      PDF_MARGIN_L + 1.5,
      cursorY + 5.2
    );
    doc.text(
      `${formatQuantityMT(totals.totalWeightMt)} MT`,
      COLS.gradeWt.x + COLS.gradeWt.w - 1,
      cursorY + 5.2,
      { align: 'right' }
    );
    doc.text(
      totals.grandTotalQtyDisplay,
      COLS.qty.x + COLS.qty.w - 1.5,
      cursorY + 5.2,
      { align: 'right' }
    );

    if (totals.looseWeightMt > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      doc.setTextColor(55, 65, 81);
      doc.text(
        `Total Bales: ${formatCount(totals.totalBalesQty)}   |   Loose Material Weight: ${formatQuantityMT(totals.looseWeightMt)} MT`,
        PDF_MARGIN_L + 1.5,
        cursorY + 10.2
      );
    }
  }

  // Final pass: stamp exact "Page X of Y" in Top-Right Header AND Bottom Footer on EVERY page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);

    // Top-right Page X of Y
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(107, 114, 128);
    doc.text(`Page ${p} of ${totalPages}`, PDF_PAGE_W - PDF_MARGIN_R, 11.5, { align: 'right' });

    // Footer separator + Printed By / Printed On / Page: X of Y
    const footerRuleY = PDF_PAGE_H - 12.5;
    const footerTextY = PDF_PAGE_H - 8;
    doc.setDrawColor(209, 213, 219);
    doc.setLineWidth(0.25);
    doc.line(PDF_MARGIN_L, footerRuleY, PDF_PAGE_W - PDF_MARGIN_R, footerRuleY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(75, 85, 99);
    doc.text(`Printed By: ${printedBy}`, PDF_MARGIN_L, footerTextY);
    doc.text(`Printed On: ${printedOn}`, PDF_PAGE_W / 2, footerTextY, { align: 'center' });
    doc.text(`Page: ${p} of ${totalPages}`, PDF_PAGE_W - PDF_MARGIN_R, footerTextY, { align: 'right' });
  }

  return doc;
}

export async function downloadArrivalReportPDF(
  groups: ArrivalReportMrGroup[],
  options: ArrivalReportPdfOptions
): Promise<void> {
  await initUserMap().catch(() => {});
  const doc = buildArrivalReportPdfDocument(groups, {
    ...options,
    printedBy: options.printedBy || getAuthenticatedUserFullName()
  });
  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`Raw_Jute_Arrival_Report_${stamp}.pdf`);
}

export async function createArrivalReportPdfBlobUrl(
  groups: ArrivalReportMrGroup[],
  options: ArrivalReportPdfOptions
): Promise<string> {
  await initUserMap().catch(() => {});
  const doc = buildArrivalReportPdfDocument(groups, {
    ...options,
    printedBy: options.printedBy || getAuthenticatedUserFullName()
  });
  const blob = doc.output('blob');
  return URL.createObjectURL(blob);
}

/**
 * Generates an Excel (.xls SpreadsheetML) workbook preserving MR-wise grouped layout
 * with real numeric cells for weights & quantities, MR subtotals, remarks, and Grand Total.
 */
export async function exportArrivalReportToExcel(
  groups: ArrivalReportMrGroup[],
  options: ArrivalReportPdfOptions
): Promise<void> {
  await initUserMap().catch(() => {});
  const totals = options.totals || calculateArrivalReportTotals(groups);
  const periodHeading = formatArrivalPeriodHeading(options.filters);
  const filtersText = buildAppliedFiltersLabel(options.filters) || 'None';
  const exportedBy = (options.printedBy || getAuthenticatedUserFullName() || 'User').trim();
  const exportedOn = formatPrintTimestampIST(options.printedOn || new Date());

  const columnsCount = 10; // Arrival No, Lorry/Date, PO, Broker/Supplier, Agency, Marks, Stock Grade, Receipt Wt (MT), Qty, Unit
  const colWidths = [95, 105, 80, 185, 110, 95, 85, 90, 65, 70];
  const colsXml = colWidths.map(w => `<Column ss:AutoFitWidth="0" ss:Width="${w}"/>`).join('');

  const metaRowsXml = [
    `<Row ss:Height="24"><Cell ss:MergeAcross="${columnsCount - 1}" ss:StyleID="CompanyTitle"><Data ss:Type="String">${escapeXml(DEFAULT_COMPANY)}</Data></Cell></Row>`,
    `<Row ss:Height="20"><Cell ss:MergeAcross="${columnsCount - 1}" ss:StyleID="ReportTitle"><Data ss:Type="String">RAW JUTE ARRIVAL REPORT</Data></Cell></Row>`,
    `<Row ss:Height="17"><Cell ss:MergeAcross="${columnsCount - 1}" ss:StyleID="MetaLine"><Data ss:Type="String">${escapeXml(periodHeading)}   |   Filters: ${escapeXml(filtersText)}</Data></Cell></Row>`,
    `<Row ss:Height="17"><Cell ss:MergeAcross="${columnsCount - 1}" ss:StyleID="MetaLine"><Data ss:Type="String">Exported By: ${escapeXml(exportedBy)}   |   Exported On: ${escapeXml(exportedOn)}</Data></Cell></Row>`
  ].join('');

  const headers = [
    'Arrival No.',
    'Lorry Number / Arrival Date',
    'P.O. No.',
    'Broker Name / Supplier Name',
    'Agency',
    'Marks',
    'Stock Grade',
    'Receipt Wt. (MT)',
    'Qty',
    'Unit'
  ];
  const headerRowXml =
    `<Row ss:Height="24">` +
    headers.map(h => `<Cell ss:StyleID="TableHeader"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`).join('') +
    `</Row>`;

  const mrRowsXml = groups
    .map(mr => {
      const partyText = mr.brokerSupplierLines.join('&#10;');
      const lorryDateText = `${mr.lorryNo}&#10;${mr.tempArrivalDateDisplay}`;

      const detailXml = mr.details
        .map((d, dIdx) => {
          const isFirst = dIdx === 0;
          const agencyCell = mr.hasCommonAgency ? (isFirst ? mr.commonAgency : '') : d.agency;
          const qtyCellXml =
            d.quantity !== null && d.quantity !== undefined && Number.isFinite(Number(d.quantity))
              ? `<Cell ss:StyleID="NumInt"><Data ss:Type="Number">${Number(d.quantity)}</Data></Cell>`
              : `<Cell ss:StyleID="TextLeft"><Data ss:Type="String"></Data></Cell>`;

          return (
            `<Row ss:Height="${isFirst && (mr.brokerSupplierLines.length > 1) ? 28 : 19}">` +
            `<Cell ss:StyleID="TextLeftBold"><Data ss:Type="String">${escapeXml(isFirst ? mr.arrivalNoDisplay : '')}</Data></Cell>` +
            `<Cell ss:StyleID="TextWrap"><Data ss:Type="String">${isFirst ? `${escapeXml(mr.lorryNo)}&#10;${escapeXml(mr.tempArrivalDateDisplay)}` : ''}</Data></Cell>` +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(isFirst ? mr.poNo : '')}</Data></Cell>` +
            `<Cell ss:StyleID="TextWrap"><Data ss:Type="String">${isFirst ? escapeXml(mr.brokerSupplierLines.join('\n')).replace(/\n/g, '&#10;') : ''}</Data></Cell>` +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(agencyCell)}</Data></Cell>` +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(d.marks)}</Data></Cell>` +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(d.stockGradeName)}</Data></Cell>` +
            `<Cell ss:StyleID="NumMt"><Data ss:Type="Number">${Number(d.finalReceiptWtMt.toFixed(3))}</Data></Cell>` +
            qtyCellXml +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(d.unit)}</Data></Cell>` +
            `</Row>`
          );
        })
        .join('');

      void partyText;
      void lorryDateText;

      const sameQtySum = mr.uniqueUnits.length === 1 ? (mr.unitTotals[mr.uniqueUnits[0]] || 0) : null;
      const subtotalQtyCell =
        sameQtySum !== null
          ? `<Cell ss:StyleID="SubtotalNumInt"><Data ss:Type="Number">${Number(sameQtySum)}</Data></Cell>`
          : `<Cell ss:StyleID="SubtotalRight"><Data ss:Type="String">${escapeXml(mr.subtotalQtyDisplay)}</Data></Cell>`;

      const subtotalRowXml =
        `<Row ss:Height="20">` +
        `<Cell ss:StyleID="SubtotalLabel" ss:MergeAcross="6"><Data ss:Type="String">Total Arr. Wt. | Total Qty:</Data></Cell>` +
        `<Cell ss:StyleID="SubtotalNumMt"><Data ss:Type="Number">${Number(mr.totalWeightMt.toFixed(3))}</Data></Cell>` +
        subtotalQtyCell +
        `<Cell ss:StyleID="SubtotalBlank"><Data ss:Type="String"></Data></Cell>` +
        `</Row>`;

      const remarksRowXml = mr.remarks
        ? `<Row ss:Height="19"><Cell ss:StyleID="RemarksLabel" ss:MergeAcross="2"><Data ss:Type="String"></Data></Cell><Cell ss:StyleID="RemarksText" ss:MergeAcross="6"><Data ss:Type="String">Remarks: ${escapeXml(mr.remarks)}</Data></Cell></Row>`
        : '';

      const dividerRowXml = `<Row ss:Height="6"><Cell ss:StyleID="Divider" ss:MergeAcross="${columnsCount - 1}"><Data ss:Type="String"></Data></Cell></Row>`;

      return detailXml + subtotalRowXml + remarksRowXml + dividerRowXml;
    })
    .join('');

  const grandSingleQty =
    Object.entries(totals.unitTotals).filter(([, q]) => q > 0).length <= 1
      ? `<Cell ss:StyleID="TotalNumInt"><Data ss:Type="Number">${Number(totals.totalBalesQty)}</Data></Cell>`
      : `<Cell ss:StyleID="TotalRight"><Data ss:Type="String">${escapeXml(totals.grandTotalQtyDisplay)}</Data></Cell>`;

  const grandTotalRowXml =
    `<Row ss:Height="24">` +
    `<Cell ss:StyleID="TotalLabel" ss:MergeAcross="6"><Data ss:Type="String">GRAND TOTAL (${totals.totalArrivals} MRs | ${totals.totalLorries} Lorries | Loose Wt: ${formatQuantityMT(totals.looseWeightMt)} MT)</Data></Cell>` +
    `<Cell ss:StyleID="TotalNumMt"><Data ss:Type="Number">${Number(totals.totalWeightMt.toFixed(3))}</Data></Cell>` +
    grandSingleQty +
    `<Cell ss:StyleID="TotalBlank"><Data ss:Type="String"></Data></Cell>` +
    `</Row>`;

  const workbookXml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="CompanyTitle"><Font ss:FontName="Calibri" ss:Size="13" ss:Bold="1" ss:Color="#102A43"/><Alignment ss:Vertical="Center"/></Style>
    <Style ss:ID="ReportTitle"><Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#D94B5A"/><Alignment ss:Vertical="Center"/></Style>
    <Style ss:ID="MetaLine"><Font ss:FontName="Calibri" ss:Size="9" ss:Color="#475569"/><Alignment ss:Vertical="Center"/></Style>
    <Style ss:ID="TableHeader">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#111827"/>
      <Interior ss:Color="#EDEDED" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/>
      <Borders>
        <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/>
      </Borders>
    </Style>
    <Style ss:ID="TextLeft"><Alignment ss:Horizontal="Left" ss:Vertical="Top"/><Font ss:FontName="Calibri" ss:Size="9.5"/></Style>
    <Style ss:ID="TextLeftBold"><Alignment ss:Horizontal="Left" ss:Vertical="Top"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1"/></Style>
    <Style ss:ID="TextWrap"><Alignment ss:Horizontal="Left" ss:Vertical="Top" ss:WrapText="1"/><Font ss:FontName="Calibri" ss:Size="9.5"/></Style>
    <Style ss:ID="NumInt"><Alignment ss:Horizontal="Right" ss:Vertical="Top"/><Font ss:FontName="Calibri" ss:Size="9.5"/><NumberFormat ss:Format="#,##0"/></Style>
    <Style ss:ID="NumMt"><Alignment ss:Horizontal="Right" ss:Vertical="Top"/><Font ss:FontName="Calibri" ss:Size="9.5"/><NumberFormat ss:Format="#,##0.000"/></Style>
    <Style ss:ID="SubtotalLabel">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#111827"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders>
    </Style>
    <Style ss:ID="SubtotalNumMt">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#111827"/>
      <NumberFormat ss:Format="#,##0.000"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders>
    </Style>
    <Style ss:ID="SubtotalNumInt">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#111827"/>
      <NumberFormat ss:Format="#,##0"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders>
    </Style>
    <Style ss:ID="SubtotalRight">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#111827"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders>
    </Style>
    <Style ss:ID="SubtotalBlank">
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders>
    </Style>
    <Style ss:ID="RemarksLabel"><Font ss:FontName="Calibri" ss:Size="9" ss:Color="#475569"/></Style>
    <Style ss:ID="RemarksText"><Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/><Font ss:FontName="Calibri" ss:Size="9" ss:Italic="1" ss:Color="#334155"/></Style>
    <Style ss:ID="Divider"><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/></Borders></Style>
    <Style ss:ID="TotalLabel">
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <Interior ss:Color="#FDE7E6" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalNumMt">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <Interior ss:Color="#FDE7E6" ss:Pattern="Solid"/>
      <NumberFormat ss:Format="#,##0.000"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalNumInt">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <Interior ss:Color="#FDE7E6" ss:Pattern="Solid"/>
      <NumberFormat ss:Format="#,##0"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalRight">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <Interior ss:Color="#FDE7E6" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalBlank">
      <Interior ss:Color="#FDE7E6" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
  </Styles>
  <Worksheet ss:Name="Arrival Report">
    <Table>
      ${colsXml}
      ${metaRowsXml}
      ${headerRowXml}
      ${mrRowsXml}
      ${grandTotalRowXml}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([workbookXml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Raw_Jute_Arrival_Report_${new Date().toISOString().slice(0, 10)}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
