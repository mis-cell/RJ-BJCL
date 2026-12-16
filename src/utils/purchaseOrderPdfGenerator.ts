import { jsPDF } from 'jspdf';
import { numberToWords } from './purchaseOrderCalculations';
import { prepareSaudaCheckPointSlipData } from '../components/purchase-order/PoPrintSlipHelper';

export const generateSaudaCheckPointPdf = (po: any): jsPDF => {
  const s = prepareSaudaCheckPointSlipData(po);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const PAGE_W = 210;
  const PAGE_H = 297;
  const OUTER_X = 10;
  const OUTER_Y = 10;
  const OUTER_W = PAGE_W - OUTER_X * 2; // 190mm
  const INNER_L = 15;
  const INNER_R = 195;
  const INNER_W = INNER_R - INNER_L; // 180mm

  let y = 18;

  // Company Header
  doc.setFont('courier', 'bold');
  doc.setFontSize(14.5);
  doc.setTextColor(2, 74, 104); // #024a68
  doc.text('BALLY JUTE COMPANY LIMITED', PAGE_W / 2, y, { align: 'center' });
  y += 5;

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(85, 85, 85);
  doc.text('REGISTERED OFFICE: 5, SREE CHARAN SARANI, BALLY, HOWRAH - 711201', PAGE_W / 2, y, {
    align: 'center'
  });
  y += 3;

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(INNER_L, y, INNER_R, y);
  y += 6.5;

  // Slip Title with underline
  doc.setFont('courier', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(2, 74, 104);
  doc.text(s.slipTitle, PAGE_W / 2, y, { align: 'center' });
  const titleW = doc.getTextWidth(s.slipTitle);
  doc.setDrawColor(2, 74, 104);
  doc.setLineWidth(0.35);
  doc.line(PAGE_W / 2 - titleW / 2, y + 1, PAGE_W / 2 + titleW / 2, y + 1);
  y += 7;

  // Helper to draw dotted-underline label-value line
  const drawDottedRow = (label: string, value: string, xStart: number, xEnd: number, curY: number, labelW: number) => {
    doc.setFont('courier', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(17, 17, 17);
    doc.text(label, xStart, curY);

    const valX = xStart + labelW;
    doc.setFont('courier', 'normal');
    const clipped = doc.splitTextToSize(value || '', Math.max(15, xEnd - valX - 2))[0] || '';
    doc.text(clipped, valX + 1.5, curY);

    doc.setDrawColor(40, 40, 40);
    doc.setLineWidth(0.2);
    doc.setLineDashPattern([0.6, 0.8], 0);
    doc.line(valX, curY + 1.2, xEnd, curY + 1.2);
    doc.setLineDashPattern([], 0);
  };

  drawDottedRow('P.O. NO:', s.poNo, INNER_L, INNER_L + 75, y, 22);
  y += 5.5;
  drawDottedRow('P.O. DATE:', s.poDateDisplay, INNER_L, INNER_L + 75, y, 22);
  y += 4.5;

  // Top border of Party block
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.line(INNER_L, y, INNER_R, y);
  y += 5;

  drawDottedRow('BROKER / VYAPARI:', s.broker, INNER_L, INNER_R, y, 42);
  y += 5.5;
  drawDottedRow('SUPPLIER:', s.supplier, INNER_L, INNER_R, y, 42);
  y += 5.5;
  drawDottedRow('CHALLAN SUPPLIER:', s.challanSupplier, INNER_L, INNER_R, y, 42);
  y += 5.5;
  drawDottedRow('AREA / CENTER:', s.area, INNER_L, INNER_R, y, 42);
  y += 3;

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.line(INNER_L, y, INNER_R, y);
  y += 6;

  // Metrics 3x2 grid
  const drawInlineMetric = (label: string, value: string, x: number, curY: number, boldVal = false) => {
    doc.setFont('courier', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(17, 17, 17);
    doc.text(label, x, curY);
    const lw = doc.getTextWidth(label);
    const vx = x + lw + 2;
    doc.setFont('courier', boldVal ? 'bold' : 'normal');
    doc.text(value || '', vx, curY);
    const vw = Math.max(12, doc.getTextWidth(value || '') + 3);
    doc.setLineWidth(0.2);
    doc.setLineDashPattern([0.6, 0.8], 0);
    doc.line(vx - 0.5, curY + 1.2, vx + vw, curY + 1.2);
    doc.setLineDashPattern([], 0);
  };

  drawInlineMetric('TOTAL LORRIES:', s.totalLorriesDisplay, INNER_L, y);
  drawInlineMetric('UNITS/LORRY:', s.unitsPerLorryDisplay, INNER_L + 60, y);
  drawInlineMetric('TOTAL UNITS:', s.totalUnitsDisplay, INNER_L + 122, y, true);
  y += 5.5;

  drawInlineMetric('WT/LORRY (MT):', s.wtPerLorryDisplay, INNER_L, y);
  drawInlineMetric('TRANS PAID BY:', s.transPaidBy, INNER_L + 60, y);
  drawInlineMetric('TOTAL WT (MT):', s.totalWtMtDisplay, INNER_L + 122, y, true);
  y += 7;

  // Specification & Rate Details Heading
  doc.setFont('courier', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(2, 74, 104);
  const specHeading = 'PURCHASE SPECIFICATION & RATE DETAILS:';
  doc.text(specHeading, INNER_L, y);
  const shW = doc.getTextWidth(specHeading);
  doc.setDrawColor(2, 74, 104);
  doc.setLineWidth(0.3);
  doc.line(INNER_L, y + 1, INNER_L + shW, y + 1);
  y += 3.5;

  // 10-column Table Geometry totaling 180mm (15..195)
  const cols = [
    { key: 'sl', w: 9, align: 'center' as const, h1: 'SL.', h2: '' },
    { key: 'crop', w: 15, align: 'left' as const, h1: 'CROP', h2: 'YEAR' },
    { key: 'agency', w: 26, align: 'left' as const, h1: 'AGENCY', h2: '' },
    { key: 'marka', w: 22, align: 'left' as const, h1: 'MARKA', h2: '' },
    { key: 'grade', w: 25, align: 'left' as const, h1: 'GRADE/', h2: 'QUALITY' },
    { key: 'qty', w: 16, align: 'right' as const, h1: 'QTY', h2: `(${s.unitLabel})` },
    { key: 'wt', w: 18, align: 'right' as const, h1: 'WT (MT)', h2: '' },
    { key: 'prem', w: 15, align: 'right' as const, h1: 'PREMIUM', h2: '' },
    { key: 'rate', w: 17, align: 'right' as const, h1: 'RATE', h2: '(Rs./Qtl)' },
    { key: 'total', w: 17, align: 'right' as const, h1: 'TOTAL', h2: '' }
  ];

  const colX: number[] = [];
  let accX = INNER_L;
  cols.forEach((c) => {
    colX.push(accX);
    accX += c.w;
  });

  // Table Header Bar
  const hdrH = 9.5;
  doc.setFillColor(242, 242, 242);
  doc.rect(INNER_L, y, INNER_W, hdrH, 'F');
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.28);
  doc.rect(INNER_L, y, INNER_W, hdrH);
  cols.forEach((c, idx) => {
    if (idx > 0) doc.line(colX[idx], y, colX[idx], y + hdrH);
  });

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(17, 17, 17);
  cols.forEach((c, idx) => {
    const x0 = colX[idx];
    const tx = c.align === 'center' ? x0 + c.w / 2 : c.align === 'right' ? x0 + c.w - 1.2 : x0 + 1.2;
    if (c.h2) {
      doc.text(c.h1, tx, y + 3.8, { align: c.align });
      doc.text(c.h2, tx, y + 7.4, { align: c.align });
    } else {
      doc.text(c.h1, tx, y + 5.6, { align: c.align });
    }
  });
  y += hdrH;

  // Table Rows with true rowSpan for AGENCY (col 2) & MARKA (col 3)
  const tableRows =
    s.rows.length > 0
      ? s.rows
      : [
          {
            sl: 1,
            crop: '2026-27',
            grade: '—',
            qty: 0,
            weight: 0,
            premium: 0,
            rate: 0,
            total: 0
          }
        ];

  doc.setFont('courier', 'normal');
  doc.setFontSize(7.5);
  const agencyLines = doc.splitTextToSize(s.agencyDisplay, cols[2].w - 2.4);
  const markaLines = doc.splitTextToSize(s.markaDisplay, cols[3].w - 2.4);
  const rowH = 7.5;
  const minSpanHeight = Math.max(agencyLines.length, markaLines.length) * 3.8 + 3;
  const effectiveRowH = Math.max(rowH, Math.ceil(minSpanHeight / tableRows.length));
  const tableBodyStartY = y;
  const totalBodyH = tableRows.length * effectiveRowH;

  tableRows.forEach((r, rIdx) => {
    const ry = tableBodyStartY + rIdx * effectiveRowH;
    const textY = ry + 4.8;

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(17, 17, 17);

    // SL
    doc.text(String(r.sl), colX[0] + cols[0].w / 2, textY, { align: 'center' });
    // CROP YEAR
    doc.text(r.crop, colX[1] + 1.2, textY);
    // GRADE/QUALITY
    doc.setFont('courier', 'bold');
    const gradeClipped = doc.splitTextToSize(r.grade, cols[4].w - 2)[0] || r.grade;
    doc.text(gradeClipped, colX[4] + 1.2, textY);
    doc.setFont('courier', 'normal');
    // QTY
    doc.text(r.qty.toLocaleString('en-IN'), colX[5] + cols[5].w - 1.2, textY, { align: 'right' });
    // WT
    doc.text(`${r.weight.toFixed(2)} MT`, colX[6] + cols[6].w - 1.2, textY, { align: 'right' });
    // PREMIUM
    doc.text(`Rs.${r.premium.toLocaleString('en-IN')}`, colX[7] + cols[7].w - 1.2, textY, { align: 'right' });
    // RATE
    doc.text(`Rs.${r.rate.toLocaleString('en-IN')}`, colX[8] + cols[8].w - 1.2, textY, { align: 'right' });
    // TOTAL
    doc.setFont('courier', 'bold');
    doc.text(`Rs.${r.total.toLocaleString('en-IN')}`, colX[9] + cols[9].w - 1.2, textY, { align: 'right' });

    // Row horizontal borders (skip across AGENCY col 2 & MARKA col 3 on internal rows so they look cleanly merged!)
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.22);
    const bottomY = ry + effectiveRowH;
    if (rIdx < tableRows.length - 1) {
      // Cols 0..1
      doc.line(colX[0], bottomY, colX[2], bottomY);
      // Cols 4..9
      doc.line(colX[4], bottomY, INNER_R, bottomY);
    }
  });

  // Outer border + all vertical column dividers for body
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.28);
  doc.rect(INNER_L, tableBodyStartY, INNER_W, totalBodyH);
  cols.forEach((c, idx) => {
    if (idx > 0) doc.line(colX[idx], tableBodyStartY, colX[idx], tableBodyStartY + totalBodyH);
  });

  // Draw merged AGENCY & MARKA text inside spanned cells
  doc.setFont('courier', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(17, 17, 17);
  let ay = tableBodyStartY + 4.5;
  agencyLines.forEach((ln: string) => {
    doc.text(ln, colX[2] + 1.2, ay);
    ay += 3.8;
  });
  let my = tableBodyStartY + 4.5;
  markaLines.forEach((ln: string) => {
    doc.text(ln, colX[3] + 1.2, my);
    my += 3.8;
  });

  y = tableBodyStartY + totalBodyH + 5;

  // Delivery & Contract Section
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.line(INNER_L, y, INNER_R, y);
  y += 5.5;

  drawInlineMetric('DELIVERY FROM:', s.deliveryFrom, INNER_L, y);
  drawInlineMetric('DELIVERY TO:', s.deliveryTo, INNER_L + 92, y);
  y += 5.5;

  drawInlineMetric('GRACE DAYS:', s.graceDaysDisplay, INNER_L, y);
  drawInlineMetric('DELIVERY PENALTY:', `Rs.${s.deliveryPenaltyDisplay}`, INNER_L + 92, y);
  y += 5.5;

  drawInlineMetric('CONTRACT DATE:', s.contractDate, INNER_L, y);
  drawInlineMetric('IDENTIFICATION:', s.identification, INNER_L + 92, y);
  y += 8;

  // TERMS & CONDITIONS dashed box
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(17, 17, 17);
  doc.text('TERMS & CONDITIONS:', INNER_L, y);
  y += 2;

  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  const termLines = doc.splitTextToSize(s.termsCondition, INNER_W - 6);
  const termsH = Math.max(13, termLines.length * 3.9 + 5);
  doc.setFillColor(250, 250, 250);
  doc.rect(INNER_L, y, INNER_W, termsH, 'F');
  doc.setDrawColor(85, 85, 85);
  doc.setLineWidth(0.25);
  doc.setLineDashPattern([1.2, 1.0], 0);
  doc.rect(INNER_L, y, INNER_W, termsH);
  doc.setLineDashPattern([], 0);
  doc.setTextColor(17, 17, 17);
  doc.text(termLines, INNER_L + 3, y + 4.8);
  y += termsH + 5;

  // REMARKS dashed box
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(17, 17, 17);
  doc.text('REMARKS:', INNER_L, y);
  y += 2;

  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  const remLines = doc.splitTextToSize(s.remarks, INNER_W - 6);
  const remH = Math.max(13, remLines.length * 3.9 + 5);
  doc.setFillColor(250, 250, 250);
  doc.rect(INNER_L, y, INNER_W, remH, 'F');
  doc.setDrawColor(85, 85, 85);
  doc.setLineWidth(0.25);
  doc.setLineDashPattern([1.2, 1.0], 0);
  doc.rect(INNER_L, y, INNER_W, remH);
  doc.setLineDashPattern([], 0);
  doc.setTextColor(17, 17, 17);
  doc.text(remLines, INNER_L + 3, y + 4.8);
  y += remH + 6;

  // Draw outer border snugly around slip content (matching Email & Print Preview)
  const boxHeight = Math.min(PAGE_H - OUTER_Y * 2, Math.max(120, y - OUTER_Y));
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.55);
  doc.rect(OUTER_X, OUTER_Y, OUTER_W, boxHeight);

  return doc;
};

export const generatePoPdf = (po: any): jsPDF => {
  if (po?.is_sauda_checkpoint) {
    return generateSaudaCheckPointPdf(po);
  }
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  // Title & Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(42, 48, 136); // Deep blue
  doc.text("Bally Jute Company Limited", 105, 15, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(85, 85, 85);
  doc.text("REGISTERED OFFICE: 5, SREE CHARAN SARANI, BALLY, HOWRAH - 711201", 105, 20, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(220, 38, 38); // Red accent for PO Header
  doc.text("RAW JUTE PURCHASE ORDER", 105, 26, { align: 'center' });

  // Draw divider line
  doc.setLineWidth(0.5);
  doc.setDrawColor(0, 0, 0);
  doc.line(15, 29, 195, 29);

  // Metadata Block
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  
  const poDisplayNo = po.is_ptf ? po.ptf_no : po.no || 'BJCL-MANUAL';
  
  // Format Date Helper
  const formatDateStr = (dateStr: string) => {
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

  doc.text("ORDER NO:", 15, 36);
  doc.setFont('helvetica', 'normal');
  doc.text(`  ${poDisplayNo}`, 40, 36);

  doc.setFont('helvetica', 'bold');
  doc.text("DATE:", 120, 36);
  doc.setFont('helvetica', 'normal');
  doc.text(`  ${formatDateStr(po.date)}`, 145, 36);

  doc.setFont('helvetica', 'bold');
  doc.text("PO IDENTIFICATION:", 15, 42);
  doc.setFont('helvetica', 'normal');
  doc.text(`  ${po.po_identification || 'DR/4-2'}`, 55, 42);

  doc.setFont('helvetica', 'bold');
  doc.text("JC REG NO:", 120, 42);
  doc.setFont('helvetica', 'normal');
  doc.text(`  WBK00S202201929`, 145, 42);

  // Parties Box
  doc.rect(15, 48, 180, 24);
  
  doc.setFont('helvetica', 'bold');
  doc.text("BROKER:", 18, 54);
  doc.setFont('helvetica', 'normal');
  doc.text(`  ${(po.broker || 'N/A').toUpperCase()}`, 55, 54);

  doc.setFont('helvetica', 'bold');
  doc.text("SUPPLIER:", 18, 60);
  doc.setFont('helvetica', 'normal');
  doc.text(`  ${(po.supplier || 'N/A').toUpperCase()}`, 55, 60);

  doc.setFont('helvetica', 'bold');
  doc.text("CHALLAN SUPPLIER:", 18, 66);
  doc.setFont('helvetica', 'normal');
  doc.text(`  ${(po.challan_supplier || po.supplier || 'N/A').toUpperCase()}`, 55, 66);

  // Items Table Header
  doc.setFillColor(240, 240, 240);
  doc.rect(15, 78, 180, 8, 'F');
  doc.rect(15, 78, 180, 8);
  
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text("Lorries", 17, 83);
  doc.text("Crop Year", 32, 83);
  doc.text("Agency", 52, 83);
  doc.text("Marka", 87, 83);
  doc.text("Quality / Grade", 122, 83);
  doc.text("Qty", 162, 83, { align: 'right' });
  doc.text("Rate / QUNTL", 192, 83, { align: 'right' });

  // Items Table Rows
  let currentY = 86;
  const items = po.items || [];
  
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);

  // pad items to at least 5 rows
  const padded = [...items];
  while (padded.length < 5) {
    padded.push({
      crop: '',
      agency_name: '',
      marka_name: '',
      grade_name: '',
      qty: '',
      rate: ''
    });
  }

  padded.forEach((item: any, idx: number) => {
    const isFirst = idx === 0;
    doc.rect(15, currentY, 180, 7);
    
    doc.setFont('helvetica', isFirst ? 'bold' : 'normal');
    if (isFirst) {
      doc.text(`${po.total_no_of_lorries || '1'}`, 17, currentY + 5);
      doc.text(`${item.crop || po.financial_year || '2026-27'}`, 32, currentY + 5);
      doc.text(`${(item.agency_name || po.area || '').toUpperCase()}`, 52, currentY + 5);
      doc.text(`${(item.marka_name || 'NO MARK').toUpperCase()}`, 87, currentY + 5);
    }
    
    doc.setFont('helvetica', 'bold');
    doc.text(`${(item.grade_name || '').toUpperCase()}`, 122, currentY + 5);
    
    doc.setFont('helvetica', 'normal');
    doc.text(`${item.qty ? Number(item.qty).toLocaleString() : ''}`, 162, currentY + 5, { align: 'right' });
    
    doc.setFont('helvetica', 'bold');
    const displayRate = item.rate ? Number(item.rate).toLocaleString(undefined, { minimumFractionDigits: 2 }) : '';
    doc.text(displayRate ? `Rs ${displayRate}` : '', 192, currentY + 5, { align: 'right' });
    
    currentY += 7;
  });

  // Unit Summary Block
  currentY += 3;
  doc.rect(15, currentY, 180, 18);
  
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text("UNIT PARAMETERS", 18, currentY + 5);
  
  const totalContractMtNum = Number(po.total_contract_mt || 0);
  const totalLorriesNum = Math.max(1, Number(po.total_no_of_lorries) || 1);
  const resolvedWtPerLorry =
    po.weight_per_lorry !== undefined && po.weight_per_lorry !== null && Number(po.weight_per_lorry) > 0
      ? Number(po.weight_per_lorry)
      : (totalContractMtNum > 0 ? totalContractMtNum / totalLorriesNum : 0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Unit: ${po.purchase_unit_name || 'BALES'}`, 18, currentY + 10);
  doc.text(`${po.purchase_unit_name || 'BALES'} / Lorry: ${po.units_per_lorry || '0'}`, 60, currentY + 10);
  doc.text(`Total ${po.purchase_unit_name || 'BALES'}: ${po.total_units || '0'}`, 110, currentY + 10);
  doc.text(`Weight/Lorry: ${resolvedWtPerLorry.toFixed(3)} m.T`, 155, currentY + 10);

  doc.text(`Area: ${po.area || 'N/A'}`, 18, currentY + 15);
  doc.text(`Total Lorries: ${po.total_no_of_lorries || '1'} (${numberToWords(totalLorriesNum)})`, 60, currentY + 15);
  doc.text(`Total Contract Wt: ${totalContractMtNum.toFixed(3)} m.T`, 155, currentY + 15);

  // Delivery & Penalties Block
  currentY += 21;
  doc.rect(15, currentY, 180, 18);
  
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text("DELIVERY & PENALTY RULES", 18, currentY + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Delivery: ${formatDateStr(po.delivery_from)} To ${formatDateStr(po.delivery_to)}`, 18, currentY + 10);
  doc.text(`Grace Days: ${po.grace_days || '0'}`, 100, currentY + 10);
  doc.text(`Delivery Penalty: Rs ${po.delivery_penalty || '5'}/day`, 145, currentY + 10);

  doc.text(`P.O Marka Type: ${po.marka_type || 'Normal'}`, 18, currentY + 15);
  doc.text(`Marka Penalty: Rs ${po.marka_penalty || '0'}/qntl`, 100, currentY + 15);
  doc.text(`Qty Penalty: Rs ${po.qty_penalty || '0'}/qntl`, 145, currentY + 15);

  // Terms and conditions
  currentY += 21;
  doc.rect(15, currentY, 180, 24);
  
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text("TERMS & CONDITIONS:", 18, currentY + 5);
  
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const termsText = po.terms_condition || '';
  const splitTerms = doc.splitTextToSize(termsText.toUpperCase(), 174);
  doc.text(splitTerms, 18, currentY + 10);

  if (po.remarks) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    doc.text(`Remarks: ${po.remarks}`, 18, currentY + 21);
  }

  // Signature Block
  currentY += 27;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text("For BALLY JUTE COMPANY LIMITED", 15, currentY + 5);
  doc.text("RECEIVED & ACCEPTED", 145, currentY + 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text("__________________________________", 15, currentY + 16);
  doc.text("__________________________________", 145, currentY + 16);
  doc.text("Authorized Signatory (Raw Jute Dept.)", 15, currentY + 21);
  doc.text("Signature of Supplier / Broker", 145, currentY + 21);

  return doc;
};

export const downloadPoPdfFile = (po: any) => {
  try {
    const doc = generatePoPdf(po);
    const filename = `Purchase_Order_${po.ptf_no || po.no || 'Draft'}.pdf`;
    doc.save(filename);
  } catch (err) {
    console.error("Failed to generate PDF:", err);
    alert("Could not generate PDF download file.");
  }
};
