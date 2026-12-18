import jsPDF from 'jspdf';
import {
  ArrCumInspFilterCriteria,
  ArrCumInspReportRow
} from '../../types/systemReport.types';
import {
  ArrCumInspSummaryTotals,
  calculateArrCumInspTotals
} from './arrCumInspReportService';
import { formatCount, formatDisplayDate, formatQuantityMT } from './systemReportSanitizers';
import { formatPrintTimestampIST } from './arrivalReportExportService';
import { getAuthenticatedUserFullName, initUserMap } from '../../lib/userResolver';

export interface ArrCumInspPdfOptions {
  filters: ArrCumInspFilterCriteria;
  totals?: ArrCumInspSummaryTotals;
  printedBy?: string;
  printedOn?: Date;
}

const DEFAULT_COMPANY = 'BALLY JUTE COMPANY LTD.';

const escapeXml = (s: any): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export function formatArrCumInspPeriodHeading(filters: ArrCumInspFilterCriteria): string {
  const fromIso = String(filters.dateFrom || '').trim();
  const toIso = String(filters.dateTo || '').trim();
  const fyPart = filters.financialYear ? `   |   FY ${filters.financialYear}` : '';

  if (fromIso && toIso) {
    if (fromIso === toIso) {
      return `ARR CUM INSP REPORT AS ON ${formatDisplayDate(fromIso)}${fyPart}`;
    }
    return `ARR CUM INSP REPORT (${formatDisplayDate(fromIso)} TO ${formatDisplayDate(toIso)})${fyPart}`;
  }
  if (fromIso) {
    return `ARR CUM INSP REPORT FROM ${formatDisplayDate(fromIso)}${fyPart}`;
  }
  if (toIso) {
    return `ARR CUM INSP REPORT UP TO ${formatDisplayDate(toIso)}${fyPart}`;
  }
  return `ARR CUM INSP REPORT${fyPart}`;
}

export function buildArrCumInspAppliedFiltersLabel(filters: ArrCumInspFilterCriteria): string {
  const parts: string[] = [];
  if (filters.mrNo) parts.push(`MR No: ${filters.mrNo}`);
  if (filters.lorryNo) parts.push(`Lorry No: ${filters.lorryNo}`);
  if (filters.supplier) parts.push(`Seller: ${filters.supplier}`);
  if (filters.broker) parts.push(`Broker: ${filters.broker}`);
  if (filters.area) parts.push(`Area: ${filters.area}`);
  if (filters.grade) parts.push(`Grade: ${filters.grade}`);
  if (filters.searchQuery) parts.push(`Search: "${filters.searchQuery}"`);
  return parts.join(' | ');
}

// A4 Landscape dimensions: 297mm x 210mm
const PDF_MARGIN_L = 6;
const PDF_MARGIN_R = 6;
const PDF_PAGE_W = 297;
const PDF_PAGE_H = 210;
const PDF_PRINTABLE_W = PDF_PAGE_W - PDF_MARGIN_L - PDF_MARGIN_R; // 285mm

interface PdfColSpec {
  x: number;
  w: number;
}

const COLS: Record<
  | 'date'
  | 'mrNo'
  | 'lorryNo'
  | 'area'
  | 'agency'
  | 'marks'
  | 'quantity'
  | 'unit'
  | 'grade'
  | 'seller'
  | 'report'
  | 'inspReading'
  | 'spikeReading'
  | 'claim'
  | 'habiJabi'
  | 'wtTons',
  PdfColSpec
> = {
  date: { x: 6, w: 16 },
  mrNo: { x: 22, w: 15 },
  lorryNo: { x: 37, w: 18 },
  area: { x: 55, w: 18 },
  agency: { x: 73, w: 18 },
  marks: { x: 91, w: 16 },
  quantity: { x: 107, w: 12 },
  unit: { x: 119, w: 12 },
  grade: { x: 131, w: 15 },
  seller: { x: 146, w: 35 },
  report: { x: 181, w: 32 },
  inspReading: { x: 213, w: 15 },
  spikeReading: { x: 228, w: 15 },
  claim: { x: 243, w: 11 },
  habiJabi: { x: 254, w: 17 },
  wtTons: { x: 271, w: 20 } // ends cleanly at 291mm
};

const TABLE_HEADER_Y = 25;
const TABLE_HEADER_H = 9.5;
const CONTENT_TOP_Y = TABLE_HEADER_Y + TABLE_HEADER_H + 1.5; // 36mm
const CONTENT_BOTTOM_Y = PDF_PAGE_H - 14; // 196mm

const formatNum2 = (val: number | null): string => {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '';
  return val.toFixed(2);
};

const formatQtyDisplay = (val: number | null): string => {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '';
  return Number.isInteger(val) ? formatCount(val) : val.toFixed(2);
};

export function buildArrCumInspReportPdfDocument(
  rows: ArrCumInspReportRow[],
  options: ArrCumInspPdfOptions
): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const totals = options.totals || calculateArrCumInspTotals(rows);
  const reportHeading = formatArrCumInspPeriodHeading(options.filters);
  const printedBy = (options.printedBy || getAuthenticatedUserFullName() || 'User').trim();
  const printedOn = formatPrintTimestampIST(options.printedOn || new Date());
  const filtersLine = buildArrCumInspAppliedFiltersLabel(options.filters);

  const drawPageChromeHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(75, 85, 99);
    doc.text(DEFAULT_COMPANY, PDF_MARGIN_L, 10.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(17, 24, 39);
    doc.text(reportHeading, PDF_MARGIN_L, 16);

    if (filtersLine) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(107, 114, 128);
      const clipped = doc.splitTextToSize(`Filters: ${filtersLine}`, PDF_PRINTABLE_W - 32)[0] || '';
      doc.text(clipped, PDF_MARGIN_L, 21);
    }

    doc.setFillColor(237, 237, 237);
    doc.rect(PDF_MARGIN_L, TABLE_HEADER_Y, PDF_PRINTABLE_W, TABLE_HEADER_H, 'F');
    doc.setDrawColor(156, 163, 175);
    doc.setLineWidth(0.3);
    doc.line(PDF_MARGIN_L, TABLE_HEADER_Y, PDF_PAGE_W - PDF_MARGIN_R, TABLE_HEADER_Y);
    doc.line(
      PDF_MARGIN_L,
      TABLE_HEADER_Y + TABLE_HEADER_H,
      PDF_PAGE_W - PDF_MARGIN_R,
      TABLE_HEADER_Y + TABLE_HEADER_H
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.setTextColor(17, 24, 39);

    const hLine1Y = TABLE_HEADER_Y + 3.8;
    const hLine2Y = TABLE_HEADER_Y + 7.6;
    const hMidY = TABLE_HEADER_Y + 5.8;

    doc.text('DATE', COLS.date.x + 1, hMidY);
    doc.text('MR NO.', COLS.mrNo.x + 1, hMidY);
    doc.text('LORRY NO.', COLS.lorryNo.x + 1, hMidY);
    doc.text('AREA', COLS.area.x + 1, hMidY);
    doc.text('Agency', COLS.agency.x + 1, hMidY);
    doc.text('MARKS', COLS.marks.x + 1, hMidY);
    doc.text('Quantity', COLS.quantity.x + COLS.quantity.w - 1, hMidY, { align: 'right' });
    doc.text('Unit', COLS.unit.x + 1, hMidY);
    doc.text('GRADE', COLS.grade.x + 1, hMidY);
    doc.text('SELLER NAME', COLS.seller.x + 1, hMidY);
    doc.text('REPORT', COLS.report.x + 1, hMidY);

    doc.text('SPIKE', COLS.inspReading.x + COLS.inspReading.w - 1, hLine1Y, { align: 'right' });
    doc.text('READING', COLS.inspReading.x + COLS.inspReading.w - 1, hLine2Y, { align: 'right' });

    doc.text('INSP', COLS.spikeReading.x + COLS.spikeReading.w - 1, hLine1Y, { align: 'right' });
    doc.text('READING', COLS.spikeReading.x + COLS.spikeReading.w - 1, hLine2Y, { align: 'right' });

    doc.text('Claim', COLS.claim.x + COLS.claim.w - 1, hMidY, { align: 'right' });
    doc.text('HABI JABI', COLS.habiJabi.x + COLS.habiJabi.w - 1, hMidY, { align: 'right' });
    doc.text('WT Tons.', COLS.wtTons.x + COLS.wtTons.w - 1, hMidY, { align: 'right' });
  };

  drawPageChromeHeader();
  let cursorY = CONTENT_TOP_Y;
  const lineH = 3.3;

  if (rows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(107, 114, 128);
    doc.text('No Mill Inspection records match the applied filters.', PDF_PAGE_W / 2, cursorY + 12, {
      align: 'center'
    });
  } else {
    rows.forEach((row, idx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);

      const areaLines = doc.splitTextToSize(row.areaDisplay || '—', COLS.area.w - 1.5);
      const agencyLines = doc.splitTextToSize(row.agencyDisplay || '—', COLS.agency.w - 1.5);
      const marksLines = doc.splitTextToSize(row.marksDisplay || '—', COLS.marks.w - 1.5);
      const unitLines = doc.splitTextToSize(row.unitDisplay || '—', COLS.unit.w - 1.5);
      const gradeLines = doc.splitTextToSize(row.gradeDisplay || '—', COLS.grade.w - 1.5);
      const sellerLines = doc.splitTextToSize(row.sellerName || '—', COLS.seller.w - 1.5);
      const reportLines = doc.splitTextToSize(row.reportBreakdown || '—', COLS.report.w - 1.5);

      const maxLines = Math.max(
        1,
        areaLines.length,
        agencyLines.length,
        marksLines.length,
        unitLines.length,
        gradeLines.length,
        sellerLines.length,
        reportLines.length
      );
      const rowH = Math.max(5.0, maxLines * lineH + 1.7);

      if (cursorY + rowH > CONTENT_BOTTOM_Y && cursorY > CONTENT_TOP_Y + 1) {
        doc.addPage();
        drawPageChromeHeader();
        cursorY = CONTENT_TOP_Y;
      }

      if (idx % 2 === 1) {
        doc.setFillColor(253, 250, 249);
        doc.rect(PDF_MARGIN_L, cursorY, PDF_PRINTABLE_W, rowH, 'F');
      }

      const textY = cursorY + 3.4;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(55, 65, 81);
      doc.text(row.arrivalDateDisplay || '—', COLS.date.x + 1, textY);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(17, 24, 39);
      doc.text(row.mrNoDisplay || '—', COLS.mrNo.x + 1, textY);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(55, 65, 81);
      const lorryClipped = doc.splitTextToSize(row.lorryNo || '—', COLS.lorryNo.w - 1.5)[0] || '—';
      doc.text(lorryClipped, COLS.lorryNo.x + 1, textY);

      const drawLines = (lines: string[], x: number) => {
        let ly = textY;
        lines.forEach((ln: string) => {
          doc.text(ln, x, ly);
          ly += lineH;
        });
      };

      drawLines(areaLines, COLS.area.x + 1);
      drawLines(agencyLines, COLS.agency.x + 1);
      drawLines(marksLines, COLS.marks.x + 1);

      const qtyStr = formatQtyDisplay(row.quantity);
      if (qtyStr) {
        doc.text(qtyStr, COLS.quantity.x + COLS.quantity.w - 1, textY, { align: 'right' });
      }

      drawLines(unitLines, COLS.unit.x + 1);
      drawLines(gradeLines, COLS.grade.x + 1);

      doc.setTextColor(17, 24, 39);
      drawLines(sellerLines, COLS.seller.x + 1);
      drawLines(reportLines, COLS.report.x + 1);

      const inspStr = formatNum2(row.inspReading);
      const spikeStr = formatNum2(row.spikeReading);
      const claimStr = formatNum2(row.claimMoisture);
      const habiJabiStr = formatNum2(row.habiJabiQtl);

      if (inspStr) {
        doc.text(inspStr, COLS.inspReading.x + COLS.inspReading.w - 1, textY, { align: 'right' });
      }
      if (spikeStr) {
        doc.text(spikeStr, COLS.spikeReading.x + COLS.spikeReading.w - 1, textY, { align: 'right' });
      }
      if (claimStr) {
        doc.text(claimStr, COLS.claim.x + COLS.claim.w - 1, textY, { align: 'right' });
      }
      if (habiJabiStr) {
        doc.text(habiJabiStr, COLS.habiJabi.x + COLS.habiJabi.w - 1, textY, { align: 'right' });
      }

      doc.setFont('helvetica', 'bold');
      doc.text(formatQuantityMT(row.wtTons), COLS.wtTons.x + COLS.wtTons.w - 1, textY, { align: 'right' });

      cursorY += rowH;
      doc.setDrawColor(229, 231, 235);
      doc.setLineWidth(0.2);
      doc.line(PDF_MARGIN_L, cursorY, PDF_PAGE_W - PDF_MARGIN_R, cursorY);
    });

    // Grand Total strip
    const grandH = 8.5;
    if (cursorY + grandH > CONTENT_BOTTOM_Y) {
      doc.addPage();
      drawPageChromeHeader();
      cursorY = CONTENT_TOP_Y;
    }

    doc.setFillColor(253, 231, 230);
    doc.rect(PDF_MARGIN_L, cursorY, PDF_PRINTABLE_W, grandH, 'F');
    doc.setDrawColor(217, 75, 90);
    doc.setLineWidth(0.45);
    doc.line(PDF_MARGIN_L, cursorY, PDF_PAGE_W - PDF_MARGIN_R, cursorY);
    doc.line(PDF_MARGIN_L, cursorY + grandH, PDF_PAGE_W - PDF_MARGIN_R, cursorY + grandH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.7);
    doc.setTextColor(16, 42, 67);
    doc.text(`GRAND TOTAL (${formatCount(totals.totalMrs)} MRs)`, PDF_MARGIN_L + 1.5, cursorY + 5.3);

    if (totals.totalQuantity > 0) {
      doc.text(
        formatQtyDisplay(totals.totalQuantity),
        COLS.quantity.x + COLS.quantity.w - 1,
        cursorY + 5.3,
        { align: 'right' }
      );
    }

    if (totals.avgInspReading !== null) {
      doc.text(
        totals.avgInspReading.toFixed(2),
        COLS.inspReading.x + COLS.inspReading.w - 1,
        cursorY + 5.3,
        { align: 'right' }
      );
    }
    if (totals.avgSpikeReading !== null) {
      doc.text(
        totals.avgSpikeReading.toFixed(2),
        COLS.spikeReading.x + COLS.spikeReading.w - 1,
        cursorY + 5.3,
        { align: 'right' }
      );
    }
    if (totals.avgClaimMoisture !== null) {
      doc.text(
        totals.avgClaimMoisture.toFixed(2),
        COLS.claim.x + COLS.claim.w - 1,
        cursorY + 5.3,
        { align: 'right' }
      );
    }
    if (totals.totalHabiJabiQtl > 0) {
      doc.text(
        totals.totalHabiJabiQtl.toFixed(2),
        COLS.habiJabi.x + COLS.habiJabi.w - 1,
        cursorY + 5.3,
        { align: 'right' }
      );
    }
    doc.text(
      formatQuantityMT(totals.totalFinalWtMt),
      COLS.wtTons.x + COLS.wtTons.w - 1,
      cursorY + 5.3,
      { align: 'right' }
    );
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text(`Page ${p} of ${totalPages}`, PDF_PAGE_W - PDF_MARGIN_R, 10.5, { align: 'right' });

    const footerRuleY = PDF_PAGE_H - 11.5;
    const footerTextY = PDF_PAGE_H - 7;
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

export async function downloadArrCumInspReportPDF(
  rows: ArrCumInspReportRow[],
  options: ArrCumInspPdfOptions
): Promise<void> {
  await initUserMap().catch(() => {});
  const doc = buildArrCumInspReportPdfDocument(rows, {
    ...options,
    printedBy: options.printedBy || getAuthenticatedUserFullName()
  });
  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`ARR_Cum_INSP_Report_${stamp}.pdf`);
}

export async function createArrCumInspReportPdfBlobUrl(
  rows: ArrCumInspReportRow[],
  options: ArrCumInspPdfOptions
): Promise<string> {
  await initUserMap().catch(() => {});
  const doc = buildArrCumInspReportPdfDocument(rows, {
    ...options,
    printedBy: options.printedBy || getAuthenticatedUserFullName()
  });
  const blob = doc.output('blob');
  return URL.createObjectURL(blob);
}

export async function exportArrCumInspReportToExcel(
  rows: ArrCumInspReportRow[],
  options: ArrCumInspPdfOptions
): Promise<void> {
  await initUserMap().catch(() => {});
  const totals = options.totals || calculateArrCumInspTotals(rows);
  const heading = formatArrCumInspPeriodHeading(options.filters);
  const filtersText = buildArrCumInspAppliedFiltersLabel(options.filters) || 'None';
  const exportedBy = (options.printedBy || getAuthenticatedUserFullName() || 'User').trim();
  const exportedOn = formatPrintTimestampIST(options.printedOn || new Date());

  const headers = [
    'DATE',
    'MR NO.',
    'LORRY NO.',
    'AREA',
    'Agency',
    'MARKS',
    'Quantity',
    'Unit',
    'GRADE',
    'SELLER NAME',
    'REPORT',
    'SPIKE READING',
    'INSP READING',
    'Claim',
    'HABI JABI',
    'WT Tons.'
  ];
  const columnsCount = headers.length;
  const colWidths = [74, 72, 84, 88, 88, 86, 66, 60, 72, 165, 145, 76, 78, 66, 76, 80];
  const colsXml = colWidths.map(w => `<Column ss:AutoFitWidth="0" ss:Width="${w}"/>`).join('');

  const metaRowsXml = [
    `<Row ss:Height="24"><Cell ss:MergeAcross="${columnsCount - 1}" ss:StyleID="CompanyTitle"><Data ss:Type="String">${escapeXml(DEFAULT_COMPANY)}</Data></Cell></Row>`,
    `<Row ss:Height="20"><Cell ss:MergeAcross="${columnsCount - 1}" ss:StyleID="ReportTitle"><Data ss:Type="String">${escapeXml(heading)}</Data></Cell></Row>`,
    `<Row ss:Height="17"><Cell ss:MergeAcross="${columnsCount - 1}" ss:StyleID="MetaLine"><Data ss:Type="String">Filters: ${escapeXml(filtersText)}</Data></Cell></Row>`,
    `<Row ss:Height="17"><Cell ss:MergeAcross="${columnsCount - 1}" ss:StyleID="MetaLine"><Data ss:Type="String">Exported By: ${escapeXml(exportedBy)}   |   Exported On: ${escapeXml(exportedOn)}</Data></Cell></Row>`
  ].join('');

  const headerRowXml =
    `<Row ss:Height="24">` +
    headers.map(h => `<Cell ss:StyleID="TableHeader"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`).join('') +
    `</Row>`;

  const numOrBlankCell = (val: number | null, styleId = 'Num2') =>
    val !== null && val > 0
      ? `<Cell ss:StyleID="${styleId}"><Data ss:Type="Number">${Number(val.toFixed(2))}</Data></Cell>`
      : `<Cell ss:StyleID="TextRight"><Data ss:Type="String"></Data></Cell>`;

  const dataRowsXml = rows
    .map(r => {
      return (
        `<Row ss:Height="19">` +
        `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(r.arrivalDateDisplay)}</Data></Cell>` +
        `<Cell ss:StyleID="TextLeftBold"><Data ss:Type="String">${escapeXml(r.mrNoDisplay)}</Data></Cell>` +
        `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(r.lorryNo)}</Data></Cell>` +
        `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(r.areaDisplay)}</Data></Cell>` +
        `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(r.agencyDisplay)}</Data></Cell>` +
        `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(r.marksDisplay)}</Data></Cell>` +
        numOrBlankCell(r.quantity, 'NumQty') +
        `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(r.unitDisplay)}</Data></Cell>` +
        `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(r.gradeDisplay)}</Data></Cell>` +
        `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(r.sellerName)}</Data></Cell>` +
        `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(r.reportBreakdown)}</Data></Cell>` +
        numOrBlankCell(r.inspReading) +
        numOrBlankCell(r.spikeReading) +
        numOrBlankCell(r.claimMoisture) +
        numOrBlankCell(r.habiJabiQtl) +
        `<Cell ss:StyleID="NumMt"><Data ss:Type="Number">${Number(r.wtTons.toFixed(3))}</Data></Cell>` +
        `</Row>`
      );
    })
    .join('');

  const grandTotalRowXml =
    `<Row ss:Height="24">` +
    `<Cell ss:StyleID="TotalLabel" ss:MergeAcross="5"><Data ss:Type="String">GRAND TOTAL (${totals.totalMrs} MRs)</Data></Cell>` +
    `<Cell ss:StyleID="TotalNumQty">${
      totals.totalQuantity > 0
        ? `<Data ss:Type="Number">${Number(totals.totalQuantity.toFixed(2))}</Data>`
        : `<Data ss:Type="String"></Data>`
    }</Cell>` +
    `<Cell ss:StyleID="TotalLabel" ss:MergeAcross="3"><Data ss:Type="String"></Data></Cell>` +
    `<Cell ss:StyleID="TotalNum2">${
      totals.avgInspReading !== null
        ? `<Data ss:Type="Number">${Number(totals.avgInspReading.toFixed(2))}</Data>`
        : `<Data ss:Type="String"></Data>`
    }</Cell>` +
    `<Cell ss:StyleID="TotalNum2">${
      totals.avgSpikeReading !== null
        ? `<Data ss:Type="Number">${Number(totals.avgSpikeReading.toFixed(2))}</Data>`
        : `<Data ss:Type="String"></Data>`
    }</Cell>` +
    `<Cell ss:StyleID="TotalNum2">${
      totals.avgClaimMoisture !== null
        ? `<Data ss:Type="Number">${Number(totals.avgClaimMoisture.toFixed(2))}</Data>`
        : `<Data ss:Type="String"></Data>`
    }</Cell>` +
    `<Cell ss:StyleID="TotalNum2">${
      totals.totalHabiJabiQtl > 0
        ? `<Data ss:Type="Number">${Number(totals.totalHabiJabiQtl.toFixed(2))}</Data>`
        : `<Data ss:Type="String"></Data>`
    }</Cell>` +
    `<Cell ss:StyleID="TotalNumMt"><Data ss:Type="Number">${Number(totals.totalFinalWtMt.toFixed(3))}</Data></Cell>` +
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
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/></Borders>
    </Style>
    <Style ss:ID="TextLeft"><Alignment ss:Horizontal="Left" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5"/></Style>
    <Style ss:ID="TextLeftBold"><Alignment ss:Horizontal="Left" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1"/></Style>
    <Style ss:ID="TextRight"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5"/></Style>
    <Style ss:ID="NumQty"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5"/><NumberFormat ss:Format="#,##0.##"/></Style>
    <Style ss:ID="Num2"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5"/><NumberFormat ss:Format="0.00"/></Style>
    <Style ss:ID="NumMt"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1"/><NumberFormat ss:Format="#,##0.000"/></Style>
    <Style ss:ID="TotalLabel">
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <Interior ss:Color="#FDE7E6" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalNumQty">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <Interior ss:Color="#FDE7E6" ss:Pattern="Solid"/>
      <NumberFormat ss:Format="#,##0.##"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalNum2">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <Interior ss:Color="#FDE7E6" ss:Pattern="Solid"/>
      <NumberFormat ss:Format="0.00"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalNumMt">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <Interior ss:Color="#FDE7E6" ss:Pattern="Solid"/>
      <NumberFormat ss:Format="#,##0.000"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
  </Styles>
  <Worksheet ss:Name="ARR Cum INSP">
    <Table>
      ${colsXml}
      ${metaRowsXml}
      ${headerRowXml}
      ${dataRowsXml}
      ${grandTotalRowXml}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([workbookXml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ARR_Cum_INSP_Report_${new Date().toISOString().slice(0, 10)}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
