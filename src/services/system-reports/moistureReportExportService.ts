import jsPDF from 'jspdf';
import {
  MoistureReportFilterCriteria,
  MoistureReportMrGroup
} from '../../types/systemReport.types';
import {
  MoistureReportSummaryTotals,
  calculateMoistureReportTotals
} from './moistureReportService';
import { formatCount, formatDisplayDate, formatQuantityMT } from './systemReportSanitizers';
import { formatPrintTimestampIST } from './arrivalReportExportService';
import { getAuthenticatedUserFullName, initUserMap } from '../../lib/userResolver';

export interface MoistureReportPdfOptions {
  filters: MoistureReportFilterCriteria;
  totals?: MoistureReportSummaryTotals;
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

export function formatMoisturePeriodHeading(filters: MoistureReportFilterCriteria): string {
  const fromIso = String(filters.dateFrom || '').trim();
  const toIso = String(filters.dateTo || '').trim();
  const fyPart = filters.financialYear ? `   |   FY ${filters.financialYear}` : '';

  if (fromIso && toIso) {
    if (fromIso === toIso) {
      return `RAW JUTE INSPECTION MOISTURE REPORT AS ON ${formatDisplayDate(fromIso)}${fyPart}`;
    }
    return `RAW JUTE INSPECTION MOISTURE REPORT (${formatDisplayDate(fromIso)} TO ${formatDisplayDate(toIso)})${fyPart}`;
  }
  if (fromIso) {
    return `RAW JUTE INSPECTION MOISTURE REPORT FROM ${formatDisplayDate(fromIso)}${fyPart}`;
  }
  if (toIso) {
    return `RAW JUTE INSPECTION MOISTURE REPORT UP TO ${formatDisplayDate(toIso)}${fyPart}`;
  }
  return `RAW JUTE INSPECTION MOISTURE REPORT${fyPart}`;
}

export function buildMoistureAppliedFiltersLabel(filters: MoistureReportFilterCriteria): string {
  const parts: string[] = [];
  if (filters.mrNo) parts.push(`MR No: ${filters.mrNo}`);
  if (filters.arrivalNo) parts.push(`Arrival No: ${filters.arrivalNo}`);
  if (filters.supplier) parts.push(`Supplier: ${filters.supplier}`);
  if (filters.broker) parts.push(`Broker: ${filters.broker}`);
  if (filters.area) parts.push(`Area: ${filters.area}`);
  if (filters.grade) parts.push(`Grade: ${filters.grade}`);
  if (filters.searchQuery) parts.push(`Search: "${filters.searchQuery}"`);
  return parts.join(' | ');
}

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
  'mrArea' | 'mrDateGrade' | 'arrNoGross' | 'arrDateFinal' | 'supplier' | 'lorryMoist' | 'inspMoist',
  PdfColSpec
> = {
  mrArea: { x: 9, w: 26 },
  mrDateGrade: { x: 35, w: 22 },
  arrNoGross: { x: 57, w: 26 },
  arrDateFinal: { x: 83, w: 23 },
  supplier: { x: 106, w: 59 },
  lorryMoist: { x: 165, w: 18 },
  inspMoist: { x: 183, w: 18 } // Ends cleanly at 201mm
};

const TABLE_HEADER_Y = 26;
const TABLE_HEADER_H = 11;
const CONTENT_TOP_Y = TABLE_HEADER_Y + TABLE_HEADER_H + 2.5; // 39.5mm
const CONTENT_BOTTOM_Y = PDF_PAGE_H - 16; // 281mm

const formatPct2 = (val: number | null): string => {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '';
  return val.toFixed(2);
};

export function buildMoistureReportPdfDocument(
  groups: MoistureReportMrGroup[],
  options: MoistureReportPdfOptions
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const totals = options.totals || calculateMoistureReportTotals(groups);
  const reportHeading = formatMoisturePeriodHeading(options.filters);
  const printedBy = (options.printedBy || getAuthenticatedUserFullName() || 'User').trim();
  const printedOn = formatPrintTimestampIST(options.printedOn || new Date());
  const filtersLine = buildMoistureAppliedFiltersLabel(options.filters);

  const drawPageChromeHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(75, 85, 99);
    doc.text(DEFAULT_COMPANY, PDF_MARGIN_L, 11.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(17, 24, 39);
    doc.text(reportHeading, PDF_MARGIN_L, 17);

    if (filtersLine) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(107, 114, 128);
      const clipped = doc.splitTextToSize(`Filters: ${filtersLine}`, PDF_PRINTABLE_W - 28)[0] || '';
      doc.text(clipped, PDF_MARGIN_L, 22);
    }

    // Two-line light grey header matching reference report cleanly
    doc.setFillColor(237, 237, 237);
    doc.rect(PDF_MARGIN_L, TABLE_HEADER_Y, PDF_PRINTABLE_W, TABLE_HEADER_H, 'F');
    doc.setDrawColor(156, 163, 175);
    doc.setLineWidth(0.3);
    doc.line(PDF_MARGIN_L, TABLE_HEADER_Y, PDF_PAGE_W - PDF_MARGIN_R, TABLE_HEADER_Y);
    doc.line(PDF_MARGIN_L, TABLE_HEADER_Y + TABLE_HEADER_H, PDF_PAGE_W - PDF_MARGIN_R, TABLE_HEADER_Y + TABLE_HEADER_H);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(17, 24, 39);

    const hLine1Y = TABLE_HEADER_Y + 4.2;
    const hLine2Y = TABLE_HEADER_Y + 8.6;

    doc.text('MR No', COLS.mrArea.x + 1, hLine1Y);
    doc.text('Area', COLS.mrArea.x + 1, hLine2Y);

    doc.text('MR Date', COLS.mrDateGrade.x + 1, hLine1Y);
    doc.text('Grade', COLS.mrDateGrade.x + 1, hLine2Y);

    doc.text('Arrival No', COLS.arrNoGross.x + 1, hLine1Y);
    doc.text('Gross Wt.', COLS.arrNoGross.x + COLS.arrNoGross.w - 1.5, hLine2Y, { align: 'right' });

    doc.text('Arrival Date', COLS.arrDateFinal.x + 1, hLine1Y);
    doc.text('Final Wt.', COLS.arrDateFinal.x + COLS.arrDateFinal.w - 1.5, hLine2Y, { align: 'right' });

    doc.text('Supplier Name', COLS.supplier.x + 1, hLine1Y);

    doc.text('Avg. Moisture %', COLS.lorryMoist.x + (COLS.lorryMoist.w + COLS.inspMoist.w) / 2, hLine1Y, {
      align: 'center'
    });
    doc.text('Lorry', COLS.lorryMoist.x + COLS.lorryMoist.w - 1.5, hLine2Y, { align: 'right' });
    doc.text('Insp.', COLS.inspMoist.x + COLS.inspMoist.w - 1.5, hLine2Y, { align: 'right' });
  };

  drawPageChromeHeader();
  let cursorY = CONTENT_TOP_Y;
  const lineH = 3.7;

  if (groups.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(107, 114, 128);
    doc.text('No Mill Inspection moisture records match the applied filters.', PDF_PAGE_W / 2, cursorY + 12, {
      align: 'center'
    });
  } else {
    groups.forEach((mr) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      const supplierLines = doc.splitTextToSize(mr.supplierName || '—', COLS.supplier.w - 2.5);
      const headerRowH = Math.max(4.4, supplierLines.length * lineH + 0.8);
      const detailsH = mr.details.length * 4.4;
      const totalRowH = 6.2;
      const dividerGap = 2.6;
      const blockH = headerRowH + detailsH + totalRowH + dividerGap;

      if (CONTENT_TOP_Y + blockH <= CONTENT_BOTTOM_Y && cursorY + blockH > CONTENT_BOTTOM_Y && cursorY > CONTENT_TOP_Y + 1) {
        doc.addPage();
        drawPageChromeHeader();
        cursorY = CONTENT_TOP_Y;
      }

      // Row 1: MR No | MR Date | Arrival No | Arrival Date | Supplier Name
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.3);
      doc.setTextColor(17, 24, 39);
      doc.text(mr.mrNoDisplay, COLS.mrArea.x + 1, cursorY + 3.2);

      doc.setFont('helvetica', 'normal');
      doc.text(mr.mrDateDisplay, COLS.mrDateGrade.x + 1, cursorY + 3.2);
      doc.text(mr.arrivalNoDisplay, COLS.arrNoGross.x + 1, cursorY + 3.2);
      doc.text(mr.arrivalDateDisplay, COLS.arrDateFinal.x + 1, cursorY + 3.2);

      let sy = cursorY + 3.2;
      supplierLines.forEach((ln: string) => {
        doc.text(ln, COLS.supplier.x + 1, sy);
        sy += lineH;
      });

      cursorY += headerRowH;

      // Row 2..N: Area | Grade | Gross Wt. | Final Wt. | Lorry Avg % | Insp. Avg %
      mr.details.forEach((d) => {
        if (cursorY + 4.4 + totalRowH > CONTENT_BOTTOM_Y) {
          doc.addPage();
          drawPageChromeHeader();
          cursorY = CONTENT_TOP_Y;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.2);
          doc.setTextColor(75, 85, 99);
          doc.text(`${mr.mrNoDisplay} (Contd.)`, COLS.mrArea.x + 1, cursorY + 3.2);
          cursorY += 4.5;
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(55, 65, 81);
        const areaText = doc.splitTextToSize(d.area || '—', COLS.mrArea.w - 2)[0] || '—';
        doc.text(areaText, COLS.mrArea.x + 1, cursorY + 3.1);

        doc.setTextColor(17, 24, 39);
        doc.text(d.grade || '—', COLS.mrDateGrade.x + 1, cursorY + 3.1);
        doc.text(formatQuantityMT(d.grossWtMt), COLS.arrNoGross.x + COLS.arrNoGross.w - 1.5, cursorY + 3.1, {
          align: 'right'
        });
        doc.text(formatQuantityMT(d.finalWtMt), COLS.arrDateFinal.x + COLS.arrDateFinal.w - 1.5, cursorY + 3.1, {
          align: 'right'
        });

        const lorryStr = formatPct2(d.lorryAvgMoisture);
        const inspStr = formatPct2(d.inspAvgMoisture);
        if (lorryStr) {
          doc.text(lorryStr, COLS.lorryMoist.x + COLS.lorryMoist.w - 1.5, cursorY + 3.1, { align: 'right' });
        }
        if (inspStr) {
          doc.text(inspStr, COLS.inspMoist.x + COLS.inspMoist.w - 1.5, cursorY + 3.1, { align: 'right' });
        }
        cursorY += 4.4;
      });

      // Subtotal row aligned cleanly under Gross Wt & Final Wt columns
      doc.setDrawColor(156, 163, 175);
      doc.setLineWidth(0.25);
      doc.line(COLS.arrDateFinal.x + 2, cursorY + 0.4, COLS.arrDateFinal.x + COLS.arrDateFinal.w - 1, cursorY + 0.4);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.3);
      doc.setTextColor(17, 24, 39);
      doc.text('Total:', COLS.arrNoGross.x + COLS.arrNoGross.w - 1.5, cursorY + 4, { align: 'right' });
      doc.text(formatQuantityMT(mr.totalFinalWtMt), COLS.arrDateFinal.x + COLS.arrDateFinal.w - 1.5, cursorY + 4, {
        align: 'right'
      });

      doc.line(COLS.arrDateFinal.x + 2, cursorY + 5.4, COLS.arrDateFinal.x + COLS.arrDateFinal.w - 1, cursorY + 5.4);
      cursorY += 6.2;

      // Crisp horizontal dashed/hairline separator between MRs
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.line(PDF_MARGIN_L, cursorY, PDF_PAGE_W - PDF_MARGIN_R, cursorY);
      cursorY += 2.2;
    });

    // Grand Total strip
    const grandH = 9;
    if (cursorY + grandH > CONTENT_BOTTOM_Y) {
      doc.addPage();
      drawPageChromeHeader();
      cursorY = CONTENT_TOP_Y;
    }

    doc.setFillColor(243, 244, 246);
    doc.rect(PDF_MARGIN_L, cursorY, PDF_PRINTABLE_W, grandH, 'F');
    doc.setDrawColor(17, 24, 39);
    doc.setLineWidth(0.45);
    doc.line(PDF_MARGIN_L, cursorY, PDF_PAGE_W - PDF_MARGIN_R, cursorY);
    doc.line(PDF_MARGIN_L, cursorY + grandH, PDF_PAGE_W - PDF_MARGIN_R, cursorY + grandH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(17, 24, 39);
    doc.text(
      `GRAND TOTAL (${formatCount(totals.totalMrs)} MRs  |  ${formatCount(totals.totalLines)} Lines)`,
      PDF_MARGIN_L + 1.5,
      cursorY + 5.6
    );
    doc.text(formatQuantityMT(totals.totalGrossWtMt), COLS.arrNoGross.x + COLS.arrNoGross.w - 1.5, cursorY + 5.6, {
      align: 'right'
    });
    doc.text(formatQuantityMT(totals.totalFinalWtMt), COLS.arrDateFinal.x + COLS.arrDateFinal.w - 1.5, cursorY + 5.6, {
      align: 'right'
    });
    if (totals.avgLorryMoisture !== null) {
      doc.text(`${totals.avgLorryMoisture.toFixed(2)}%`, COLS.lorryMoist.x + COLS.lorryMoist.w - 1.5, cursorY + 5.6, {
        align: 'right'
      });
    }
    if (totals.avgInspMoisture !== null) {
      doc.text(`${totals.avgInspMoisture.toFixed(2)}%`, COLS.inspMoist.x + COLS.inspMoist.w - 1.5, cursorY + 5.6, {
        align: 'right'
      });
    }
  }

  // Stamp exact Page X of Y + Printed By + Printed On on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(107, 114, 128);
    doc.text(`Page ${p} of ${totalPages}`, PDF_PAGE_W - PDF_MARGIN_R, 11.5, { align: 'right' });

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

export async function downloadMoistureReportPDF(
  groups: MoistureReportMrGroup[],
  options: MoistureReportPdfOptions
): Promise<void> {
  await initUserMap().catch(() => {});
  const doc = buildMoistureReportPdfDocument(groups, {
    ...options,
    printedBy: options.printedBy || getAuthenticatedUserFullName()
  });
  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`Raw_Jute_Moisture_Report_${stamp}.pdf`);
}

export async function createMoistureReportPdfBlobUrl(
  groups: MoistureReportMrGroup[],
  options: MoistureReportPdfOptions
): Promise<string> {
  await initUserMap().catch(() => {});
  const doc = buildMoistureReportPdfDocument(groups, {
    ...options,
    printedBy: options.printedBy || getAuthenticatedUserFullName()
  });
  const blob = doc.output('blob');
  return URL.createObjectURL(blob);
}

export async function exportMoistureReportToExcel(
  groups: MoistureReportMrGroup[],
  options: MoistureReportPdfOptions
): Promise<void> {
  await initUserMap().catch(() => {});
  const totals = options.totals || calculateMoistureReportTotals(groups);
  const heading = formatMoisturePeriodHeading(options.filters);
  const filtersText = buildMoistureAppliedFiltersLabel(options.filters) || 'None';
  const exportedBy = (options.printedBy || getAuthenticatedUserFullName() || 'User').trim();
  const exportedOn = formatPrintTimestampIST(options.printedOn || new Date());

  // Flat-compatible grouped columns so weights & moisture percentages export as real Excel Number cells
  const headers = [
    'MR No',
    'MR Date',
    'Arrival No',
    'Arrival Date',
    'Supplier Name',
    'Area',
    'Grade',
    'Gross Wt. (MT)',
    'Final Wt. (MT)',
    'AVG Moisture Lorry (%)',
    'AVG Moisture Insp (%)'
  ];
  const columnsCount = headers.length;
  const colWidths = [95, 78, 95, 78, 175, 95, 70, 82, 82, 95, 95];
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

  const mrRowsXml = groups
    .map(mr => {
      const detailXml = mr.details
        .map((d, dIdx) => {
          const isFirst = dIdx === 0;
          const lorryCell =
            d.lorryAvgMoisture !== null && d.lorryAvgMoisture > 0
              ? `<Cell ss:StyleID="NumPct"><Data ss:Type="Number">${Number(d.lorryAvgMoisture.toFixed(2))}</Data></Cell>`
              : `<Cell ss:StyleID="TextRight"><Data ss:Type="String"></Data></Cell>`;
          const inspCell =
            d.inspAvgMoisture !== null && d.inspAvgMoisture > 0
              ? `<Cell ss:StyleID="NumPct"><Data ss:Type="Number">${Number(d.inspAvgMoisture.toFixed(2))}</Data></Cell>`
              : `<Cell ss:StyleID="TextRight"><Data ss:Type="String"></Data></Cell>`;

          return (
            `<Row ss:Height="19">` +
            `<Cell ss:StyleID="TextLeftBold"><Data ss:Type="String">${escapeXml(isFirst ? mr.mrNoDisplay : '')}</Data></Cell>` +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(isFirst ? mr.mrDateDisplay : '')}</Data></Cell>` +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(isFirst ? mr.arrivalNoDisplay : '')}</Data></Cell>` +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(isFirst ? mr.arrivalDateDisplay : '')}</Data></Cell>` +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(isFirst ? mr.supplierName : '')}</Data></Cell>` +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(d.area)}</Data></Cell>` +
            `<Cell ss:StyleID="TextLeft"><Data ss:Type="String">${escapeXml(d.grade)}</Data></Cell>` +
            `<Cell ss:StyleID="NumMt"><Data ss:Type="Number">${Number(d.grossWtMt.toFixed(3))}</Data></Cell>` +
            `<Cell ss:StyleID="NumMt"><Data ss:Type="Number">${Number(d.finalWtMt.toFixed(3))}</Data></Cell>` +
            lorryCell +
            inspCell +
            `</Row>`
          );
        })
        .join('');

      const subtotalRowXml =
        `<Row ss:Height="20">` +
        `<Cell ss:StyleID="SubtotalLabel" ss:MergeAcross="6"><Data ss:Type="String">Total (${escapeXml(mr.mrNoDisplay)}):</Data></Cell>` +
        `<Cell ss:StyleID="SubtotalNumMt"><Data ss:Type="Number">${Number(mr.totalGrossWtMt.toFixed(3))}</Data></Cell>` +
        `<Cell ss:StyleID="SubtotalNumMt"><Data ss:Type="Number">${Number(mr.totalFinalWtMt.toFixed(3))}</Data></Cell>` +
        `<Cell ss:StyleID="SubtotalPct"><Data ss:Type="String">${mr.avgLorryMoisture !== null ? mr.avgLorryMoisture.toFixed(2) : ''}</Data></Cell>` +
        `<Cell ss:StyleID="SubtotalPct"><Data ss:Type="String">${mr.avgInspMoisture !== null ? mr.avgInspMoisture.toFixed(2) : ''}</Data></Cell>` +
        `</Row>`;

      return detailXml + subtotalRowXml;
    })
    .join('');

  const grandTotalRowXml =
    `<Row ss:Height="24">` +
    `<Cell ss:StyleID="TotalLabel" ss:MergeAcross="6"><Data ss:Type="String">GRAND TOTAL (${totals.totalMrs} MRs | ${totals.totalLines} Lines)</Data></Cell>` +
    `<Cell ss:StyleID="TotalNumMt"><Data ss:Type="Number">${Number(totals.totalGrossWtMt.toFixed(3))}</Data></Cell>` +
    `<Cell ss:StyleID="TotalNumMt"><Data ss:Type="Number">${Number(totals.totalFinalWtMt.toFixed(3))}</Data></Cell>` +
    `<Cell ss:StyleID="TotalPct"><Data ss:Type="String">${totals.avgLorryMoisture !== null ? totals.avgLorryMoisture.toFixed(2) : ''}</Data></Cell>` +
    `<Cell ss:StyleID="TotalPct"><Data ss:Type="String">${totals.avgInspMoisture !== null ? totals.avgInspMoisture.toFixed(2) : ''}</Data></Cell>` +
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
    <Style ss:ID="NumMt"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5"/><NumberFormat ss:Format="#,##0.000"/></Style>
    <Style ss:ID="NumPct"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5"/><NumberFormat ss:Format="0.00"/></Style>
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
    <Style ss:ID="SubtotalPct">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#111827"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders>
    </Style>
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
    <Style ss:ID="TotalPct">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <Interior ss:Color="#FDE7E6" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
  </Styles>
  <Worksheet ss:Name="Moisture Report">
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
  link.download = `Raw_Jute_Moisture_Report_${new Date().toISOString().slice(0, 10)}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
