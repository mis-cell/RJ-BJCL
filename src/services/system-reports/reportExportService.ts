// Branded Excel (SpreadsheetML), PDF (jsPDF + autoTable), and Clean A4 Print Export Service
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { FinancialUnit } from '../../types/systemReport.types';
import {
  formatCurrencyINR,
  formatQuantityMT,
  formatQuantityQTL,
  formatRateINR,
  formatPercent,
  formatScore,
  formatCount,
  formatDisplayDate,
  getUnitLabel,
  convertAmountByUnit
} from './systemReportSanitizers';

export type ExportColumnType =
  | 'text'
  | 'date'
  | 'count'
  | 'mt'
  | 'qtl'
  | 'currency'
  | 'rate'
  | 'percent'
  | 'score'
  | 'badge';

export interface ReportExportColumn<T = any> {
  key: string;
  label: string;
  align?: 'left' | 'center' | 'right';
  type?: ExportColumnType;
  getValue: (row: T, index: number) => string | number | null | undefined;
  /** Optional explicit formatted display override */
  formatDisplay?: (val: any, row: T, unit: FinancialUnit) => string;
  /** Whether to include in Grand Total row (never for Rank, Score, Rating, Dates, IDs) */
  totalMode?: 'sum' | 'weighted_avg' | 'avg' | 'none';
  /** Formula key or weighted average value from explicit grandTotalValue */
  grandTotalValue?: string | number;
}

export interface ReportExportMetadata {
  companyName?: string;
  reportName: string;
  selectedEntity?: string;
  selectedMetric?: string;
  reportingPeriod?: string;
  appliedFilters?: string;
  financialUnit?: FinancialUnit;
  orientation?: 'portrait' | 'landscape';
  extraSheets?: Array<{
    sheetName: string;
    columns: ReportExportColumn<any>[];
    rows: any[];
  }>;
}

const DEFAULT_COMPANY = 'BALLY JUTE COMPANY LIMITED';

const escapeXml = (s: any): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const sanitizeSheetName = (name: string): string => {
  const clean = String(name || 'Report')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31);
  return clean || 'Report';
};

export function formatCellForDisplay<T>(
  col: ReportExportColumn<T>,
  row: T,
  index: number,
  unit: FinancialUnit = 'INR'
): string {
  const raw = col.getValue(row, index);
  if (col.formatDisplay) return col.formatDisplay(raw, row, unit);
  if (raw === null || raw === undefined || raw === '') return '—';
  const num = Number(raw);
  switch (col.type) {
    case 'date':
      return formatDisplayDate(String(raw));
    case 'count':
      return Number.isFinite(num) ? formatCount(num) : String(raw);
    case 'mt':
      return Number.isFinite(num) ? formatQuantityMT(num) : String(raw);
    case 'qtl':
      return Number.isFinite(num) ? formatQuantityQTL(num) : String(raw);
    case 'currency':
      return Number.isFinite(num) ? formatCurrencyINR(num, unit) : String(raw);
    case 'rate':
      return Number.isFinite(num) ? formatRateINR(num) : String(raw);
    case 'percent':
      return Number.isFinite(num) ? formatPercent(num) : String(raw);
    case 'score':
      return Number.isFinite(num) ? formatScore(num) : String(raw);
    default:
      return String(raw);
  }
}

export function computeGrandTotalCellDisplay<T>(
  col: ReportExportColumn<T>,
  rows: T[],
  unit: FinancialUnit = 'INR'
): string {
  if (col.grandTotalValue !== undefined) {
    const val = col.grandTotalValue;
    if (typeof val === 'string') return val;
    switch (col.type) {
      case 'count':
        return formatCount(val);
      case 'mt':
        return formatQuantityMT(val);
      case 'qtl':
        return formatQuantityQTL(val);
      case 'currency':
        return formatCurrencyINR(val, unit);
      case 'rate':
        return formatRateINR(val);
      case 'percent':
        return formatPercent(val);
      case 'score':
        return formatScore(val);
      default:
        return String(val);
    }
  }
  if (!col.totalMode || col.totalMode === 'none') return '';
  if (col.totalMode === 'sum') {
    const sum = rows.reduce((acc, r, i) => {
      const n = Number(col.getValue(r, i));
      return Number.isFinite(n) ? acc + n : acc;
    }, 0);
    switch (col.type) {
      case 'count':
        return formatCount(sum);
      case 'mt':
        return formatQuantityMT(sum);
      case 'qtl':
        return formatQuantityQTL(sum);
      case 'currency':
        return formatCurrencyINR(sum, unit);
      case 'percent':
        return formatPercent(sum);
      default:
        return formatIndianNumberSafe(sum);
    }
  }
  return '';
}

function formatIndianNumberSafe(n: number): string {
  return Number.isFinite(n) ? n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '0';
}

function buildWorksheetXml<T>(
  sheetName: string,
  meta: ReportExportMetadata,
  columns: ReportExportColumn<T>[],
  rows: T[],
  unit: FinancialUnit
): string {
  const safeName = sanitizeSheetName(sheetName);
  const generatedAt = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

  const colWidthsXml = columns
    .map(col => {
      let width = Math.max(85, col.label.length * 8 + 24);
      if (col.type === 'currency') width = Math.max(width, 130);
      else if (col.type === 'date') width = Math.max(width, 95);
      else if (col.key.toLowerCase().includes('name') || col.key === 'broker' || col.key === 'supplier') {
        width = Math.max(width, 195);
      }
      return `<Column ss:AutoFitWidth="1" ss:Width="${width}"/>`;
    })
    .join('');

  const metaRows = [
    [meta.companyName || DEFAULT_COMPANY],
    [meta.reportName + (meta.selectedEntity ? ` — ${meta.selectedEntity}` : '')],
    [
      `Reporting Period: ${meta.reportingPeriod || 'All Dates'} | Unit: ${getUnitLabel(unit)} | Generated: ${generatedAt}` +
        (meta.selectedMetric ? ` | Metric: ${meta.selectedMetric}` : '')
    ],
    [meta.appliedFilters ? `Applied Filters: ${meta.appliedFilters}` : 'Applied Filters: None']
  ];

  const metaRowsXml = metaRows
    .map((cells, idx) => {
      const styleId = idx === 0 ? 'CompanyTitle' : idx === 1 ? 'ReportTitle' : 'MetaLine';
      return `<Row ss:Height="${idx === 0 ? 24 : 18}"><Cell ss:MergeAcross="${Math.max(0, columns.length - 1)}" ss:StyleID="${styleId}"><Data ss:Type="String">${escapeXml(
        cells[0]
      )}</Data></Cell></Row>`;
    })
    .join('');

  const headerRowXml =
    `<Row ss:Height="24">` +
    columns
      .map(
        col =>
          `<Cell ss:StyleID="TableHeader"><Data ss:Type="String">${escapeXml(col.label)}</Data></Cell>`
      )
      .join('') +
    `</Row>`;

  const dataRowsXml = rows
    .map((row, rIdx) => {
      const cellsXml = columns
        .map(col => {
          const raw = col.getValue(row, rIdx);
          const num = Number(raw);
          const isNum =
            raw !== null &&
            raw !== undefined &&
            raw !== '' &&
            typeof raw !== 'boolean' &&
            Number.isFinite(num) &&
            ['count', 'mt', 'qtl', 'currency', 'rate', 'percent', 'score'].includes(col.type || '');

          if (isNum) {
            let excelVal = num;
            let style = 'NumInt';
            if (col.type === 'currency') {
              excelVal = convertAmountByUnit(num, unit);
              style = 'NumCurrency';
            } else if (col.type === 'rate') {
              style = 'NumCurrency';
            } else if (col.type === 'mt') {
              style = 'NumMt';
            } else if (col.type === 'qtl' || col.type === 'score') {
              style = 'NumDec2';
            } else if (col.type === 'percent') {
              excelVal = num / 100;
              style = 'NumPercent';
            }
            return `<Cell ss:StyleID="${style}"><Data ss:Type="Number">${excelVal}</Data></Cell>`;
          }

          const display = col.type === 'date' ? formatDisplayDate(String(raw ?? '')) : String(raw ?? '—');
          return `<Cell ss:StyleID="TextCell"><Data ss:Type="String">${escapeXml(display)}</Data></Cell>`;
        })
        .join('');
      return `<Row ss:Height="19">${cellsXml}</Row>`;
    })
    .join('');

  const hasAnyTotal = columns.some(c => c.totalMode === 'sum' || c.grandTotalValue !== undefined);
  let totalRowXml = '';
  if (hasAnyTotal && rows.length > 0) {
    totalRowXml =
      `<Row ss:Height="22">` +
      columns
        .map((col, cIdx) => {
          if (cIdx === 0 && (!col.totalMode || col.totalMode === 'none') && col.grandTotalValue === undefined) {
            return `<Cell ss:StyleID="TotalLabel"><Data ss:Type="String">GRAND TOTAL (${rows.length} Records)</Data></Cell>`;
          }
          if (col.grandTotalValue !== undefined) {
            const gVal = col.grandTotalValue;
            if (typeof gVal === 'number' && Number.isFinite(gVal)) {
              let numVal = gVal;
              let style = 'TotalNumInt';
              if (col.type === 'currency') {
                numVal = convertAmountByUnit(gVal, unit);
                style = 'TotalCurrency';
              } else if (col.type === 'rate') {
                style = 'TotalCurrency';
              } else if (col.type === 'mt') {
                style = 'TotalMt';
              } else if (col.type === 'qtl' || col.type === 'score') {
                style = 'TotalDec2';
              } else if (col.type === 'percent') {
                numVal = gVal / 100;
                style = 'TotalPercent';
              }
              return `<Cell ss:StyleID="${style}"><Data ss:Type="Number">${numVal}</Data></Cell>`;
            }
            return `<Cell ss:StyleID="TotalLabel"><Data ss:Type="String">${escapeXml(String(gVal))}</Data></Cell>`;
          }
          if (col.totalMode === 'sum') {
            const sum = rows.reduce((acc, r, i) => {
              const n = Number(col.getValue(r, i));
              return Number.isFinite(n) ? acc + n : acc;
            }, 0);
            let numVal = sum;
            let style = 'TotalNumInt';
            if (col.type === 'currency') {
              numVal = convertAmountByUnit(sum, unit);
              style = 'TotalCurrency';
            } else if (col.type === 'mt') {
              style = 'TotalMt';
            } else if (col.type === 'qtl') {
              style = 'TotalDec2';
            }
            return `<Cell ss:StyleID="${style}"><Data ss:Type="Number">${numVal}</Data></Cell>`;
          }
          return `<Cell ss:StyleID="TotalBlank"><Data ss:Type="String"></Data></Cell>`;
        })
        .join('') +
      `</Row>`;
  }

  return `<Worksheet ss:Name="${escapeXml(safeName)}">
    <Table>
      ${colWidthsXml}
      ${metaRowsXml}
      <Row ss:Height="8"/>
      ${headerRowXml}
      ${dataRowsXml}
      ${totalRowXml}
    </Table>
    <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
      <FreezePanes/>
      <FrozenNoSplit/>
      <SplitHorizontal>6</SplitHorizontal>
      <TopRowBottomPane>6</TopRowBottomPane>
      <ActivePane>2</ActivePane>
    </WorksheetOptions>
  </Worksheet>`;
}

export function exportReportToExcel<T>(
  filenameBase: string,
  meta: ReportExportMetadata,
  columns: ReportExportColumn<T>[],
  rows: T[]
): void {
  const unit: FinancialUnit = meta.financialUnit || 'INR';
  const mainSheet = buildWorksheetXml(meta.reportName, meta, columns, rows, unit);
  const extraSheetsXml = (meta.extraSheets || [])
    .map(es => buildWorksheetXml(es.sheetName, meta, es.columns, es.rows, unit))
    .join('\n');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Default" ss:Name="Normal">
      <Alignment ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#172B4D"/>
    </Style>
    <Style ss:ID="CompanyTitle">
      <Font ss:FontName="Calibri" ss:Size="14" ss:Bold="1" ss:Color="#102A43"/>
    </Style>
    <Style ss:ID="ReportTitle">
      <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#0F766E"/>
    </Style>
    <Style ss:ID="MetaLine">
      <Font ss:FontName="Calibri" ss:Size="9" ss:Color="#64748B"/>
    </Style>
    <Style ss:ID="TableHeader">
      <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#102A43" ss:Pattern="Solid"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#0F172A"/>
      </Borders>
    </Style>
    <Style ss:ID="TextCell">
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders>
    </Style>
    <Style ss:ID="NumInt">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <NumberFormat ss:Format="#,##0"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders>
    </Style>
    <Style ss:ID="NumDec2">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <NumberFormat ss:Format="#,##0.00"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders>
    </Style>
    <Style ss:ID="NumMt">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <NumberFormat ss:Format="#,##0.000"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders>
    </Style>
    <Style ss:ID="NumCurrency">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <NumberFormat ss:Format="&#8377;#,##0.00"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders>
    </Style>
    <Style ss:ID="NumPercent">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <NumberFormat ss:Format="0.00%"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders>
    </Style>
    <Style ss:ID="TotalLabel">
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <Interior ss:Color="#E8F5F3" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalBlank">
      <Interior ss:Color="#E8F5F3" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalNumInt">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <NumberFormat ss:Format="#,##0"/>
      <Interior ss:Color="#E8F5F3" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalDec2">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <NumberFormat ss:Format="#,##0.00"/>
      <Interior ss:Color="#E8F5F3" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalMt">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <NumberFormat ss:Format="#,##0.000"/>
      <Interior ss:Color="#E8F5F3" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalCurrency">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <NumberFormat ss:Format="&#8377;#,##0.00"/>
      <Interior ss:Color="#E8F5F3" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
    <Style ss:ID="TotalPercent">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#102A43"/>
      <NumberFormat ss:Format="0.00%"/>
      <Interior ss:Color="#E8F5F3" ss:Pattern="Solid"/>
      <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#102A43"/></Borders>
    </Style>
  </Styles>
  ${mainSheet}
  ${extraSheetsXml}
</Workbook>`;

  const blob = new Blob([workbookXml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeFile = filenameBase.replace(/[^a-zA-Z0-9_-]/g, '_');
  link.href = url;
  link.download = `${safeFile}_${new Date().toISOString().slice(0, 10)}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportReportToPDF<T>(
  filenameBase: string,
  meta: ReportExportMetadata,
  columns: ReportExportColumn<T>[],
  rows: T[]
): void {
  const unit: FinancialUnit = meta.financialUnit || 'INR';
  const orientation = meta.orientation || (columns.length > 8 ? 'landscape' : 'portrait');
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const generatedAt = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

  doc.setFillColor(16, 42, 67); // #102A43
  doc.rect(0, 0, pageWidth, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text(meta.companyName || DEFAULT_COMPANY, 12, 9.5);

  doc.setFontSize(9.5);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `${meta.reportName}${meta.selectedEntity ? ` — ${meta.selectedEntity}` : ''}`,
    12,
    16
  );

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Period: ${meta.reportingPeriod || 'All Dates'}   |   Unit: ${getUnitLabel(unit)}   |   Records: ${rows.length}   |   Generated: ${generatedAt}`,
    12,
    27
  );
  if (meta.appliedFilters) {
    doc.text(`Filters: ${meta.appliedFilters}`.slice(0, 130), 12, 31.5);
  }

  const head = [columns.map(c => c.label)];
  const body = rows.map((row, idx) =>
    columns.map(col => formatCellForDisplay(col, row, idx, unit))
  );

  const hasAnyTotal = columns.some(c => c.totalMode === 'sum' || c.grandTotalValue !== undefined);
  const foot =
    hasAnyTotal && rows.length > 0
      ? [
          columns.map((col, idx) => {
            if (idx === 0 && (!col.totalMode || col.totalMode === 'none') && col.grandTotalValue === undefined) {
              return `TOTAL (${rows.length})`;
            }
            return computeGrandTotalCellDisplay(col, rows, unit);
          })
        ]
      : undefined;

  const columnStyles: Record<number, any> = {};
  columns.forEach((col, idx) => {
    const align =
      col.align ||
      (['count', 'mt', 'qtl', 'currency', 'rate', 'percent', 'score'].includes(col.type || '')
        ? 'right'
        : 'left');
    columnStyles[idx] = { halign: align };
  });

  autoTable(doc, {
    startY: meta.appliedFilters ? 35 : 31,
    head,
    body,
    foot,
    showFoot: 'lastPage',
    styles: {
      fontSize: columns.length > 9 ? 7 : 8,
      cellPadding: 2.2,
      textColor: [23, 43, 77],
      lineColor: [226, 232, 240],
      lineWidth: 0.2
    },
    headStyles: {
      fillColor: [16, 42, 67],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center'
    },
    footStyles: {
      fillColor: [232, 245, 243],
      textColor: [16, 42, 67],
      fontStyle: 'bold'
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252]
    },
    columnStyles,
    margin: { left: 10, right: 10, bottom: 14 },
    didDrawPage: (data: any) => {
      const pageCount = (doc as any).internal.getNumberOfPages();
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${meta.companyName || DEFAULT_COMPANY} · ${meta.reportName}`,
        10,
        pageHeight - 6
      );
      doc.text(
        `Page ${data.pageNumber} of ${pageCount}`,
        pageWidth - 10,
        pageHeight - 6,
        { align: 'right' }
      );
    }
  });

  const safeFile = filenameBase.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`${safeFile}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function printReportTable<T>(
  meta: ReportExportMetadata,
  columns: ReportExportColumn<T>[],
  rows: T[]
): void {
  const unit: FinancialUnit = meta.financialUnit || 'INR';
  const generatedAt = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

  // Clean A4 print portal mounted temporarily in document.body without window.open (iframe-safe)
  const existing = document.getElementById('enterprise-report-print-portal');
  if (existing) existing.remove();

  const existingStyle = document.getElementById('enterprise-report-print-style');
  if (existingStyle) existingStyle.remove();

  const style = document.createElement('style');
  style.id = 'enterprise-report-print-style';
  style.textContent = `
    @media print {
      body > *:not(#enterprise-report-print-portal) { display: none !important; }
      #enterprise-report-print-portal { display: block !important; position: static !important; width: 100% !important; background: #fff !important; color: #172B4D !important; font-family: system-ui, -apple-system, sans-serif !important; }
      @page { size: A4 ${meta.orientation || (columns.length > 8 ? 'landscape' : 'portrait')}; margin: 10mm; }
      #enterprise-report-print-portal table { width: 100%; border-collapse: collapse; font-size: ${columns.length > 8 ? '9px' : '10.5px'}; }
      #enterprise-report-print-portal th { background: #102A43 !important; color: #ffffff !important; padding: 6px 8px; border: 1px solid #102A43; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      #enterprise-report-print-portal td { padding: 5px 8px; border: 1px solid #E2E8F0; color: #172B4D; }
      #enterprise-report-print-portal tr:nth-child(even) td { background: #F8FAFC !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      #enterprise-report-print-portal tfoot td { background: #E8F5F3 !important; font-weight: 700; border-top: 2px solid #102A43; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
    @media screen {
      #enterprise-report-print-portal { display: none; }
    }
  `;

  const container = document.createElement('div');
  container.id = 'enterprise-report-print-portal';

  const hasAnyTotal = columns.some(c => c.totalMode === 'sum' || c.grandTotalValue !== undefined);
  const theadHtml = `<tr>${columns.map(c => `<th style="text-align:${c.align || 'left'}">${escapeXml(c.label)}</th>`).join('')}</tr>`;
  const tbodyHtml = rows
    .map(
      (r, rIdx) =>
        `<tr>${columns
          .map(c => {
            const align =
              c.align ||
              (['count', 'mt', 'qtl', 'currency', 'rate', 'percent', 'score'].includes(c.type || '')
                ? 'right'
                : 'left');
            return `<td style="text-align:${align};font-variant-numeric:tabular-nums;">${escapeXml(
              formatCellForDisplay(c, r, rIdx, unit)
            )}</td>`;
          })
          .join('')}</tr>`
    )
    .join('');

  const tfootHtml =
    hasAnyTotal && rows.length > 0
      ? `<tfoot><tr>${columns
          .map((col, idx) => {
            const align =
              col.align ||
              (['count', 'mt', 'qtl', 'currency', 'rate', 'percent', 'score'].includes(col.type || '')
                ? 'right'
                : 'left');
            const text =
              idx === 0 && (!col.totalMode || col.totalMode === 'none') && col.grandTotalValue === undefined
                ? `GRAND TOTAL (${rows.length})`
                : computeGrandTotalCellDisplay(col, rows, unit);
            return `<td style="text-align:${align};font-variant-numeric:tabular-nums;">${escapeXml(text)}</td>`;
          })
          .join('')}</tr></tfoot>`
      : '';

  container.innerHTML = `
    <div style="border-bottom: 2px solid #102A43; padding-bottom: 8px; margin-bottom: 10px;">
      <div style="font-size: 15px; font-weight: 800; color: #102A43;">${escapeXml(meta.companyName || DEFAULT_COMPANY)}</div>
      <div style="font-size: 12px; font-weight: 700; color: #0F766E; margin-top: 2px;">${escapeXml(
        meta.reportName + (meta.selectedEntity ? ` — ${meta.selectedEntity}` : '')
      )}</div>
      <div style="font-size: 9.5px; color: #64748B; margin-top: 3px;">
        Period: ${escapeXml(meta.reportingPeriod || 'All Dates')} · Unit: ${escapeXml(getUnitLabel(unit))} · Records: ${rows.length} · Generated: ${escapeXml(generatedAt)}
        ${meta.appliedFilters ? ` · Filters: ${escapeXml(meta.appliedFilters)}` : ''}
      </div>
    </div>
    <table>
      <thead>${theadHtml}</thead>
      <tbody>${tbodyHtml}</tbody>
      ${tfootHtml}
    </table>
  `;

  document.head.appendChild(style);
  document.body.appendChild(container);

  const cleanup = () => {
    container.remove();
    style.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 3000);
}
