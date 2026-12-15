import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { EnrichedLorryRecord } from "../../types/lorryDispatch.types";
import { formatIstTime12h, getIstTodayYmd } from "./gateDateTime";

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeXml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportGateRecordsCsv(records: EnrichedLorryRecord[], label = "gate_movements"): void {
  const headers = [
    "Serial No",
    "Lorry No",
    "Gate Pass No",
    "Material Category",
    "Material Description",
    "Party / Broker",
    "Challan No",
    "Entry Date",
    "Entry Time",
    "Exit Date",
    "Exit Time",
    "Current Stage",
    "Operational Status",
    "Classification",
    "Time Inside Mill",
    "Next Required Action",
    "Mill Gross (KG)",
    "Mill Tare (KG)",
    "Electric Gross (KG)",
    "Electric Tare (KG)",
    "Final Net (KG)",
  ];

  const rows = records.map((r, idx) => [
    idx + 1,
    r.lorryNo,
    r.gatePassNo,
    r.materialCategory,
    r.normalizedDescription,
    r.partyDisplay,
    r.chalanNo || "",
    r.entryDateDisplay,
    r.entryTimeDisplay,
    r.exitDateDisplay,
    r.exitTimeDisplay,
    r.currentStageLabel,
    r.waitingReason,
    r.classificationLabel,
    r.durationInsideText,
    r.nextRequiredAction,
    r.millGrossWeight || 0,
    r.millTareWeight || 0,
    r.electricGrossWeight || 0,
    r.electricTareWeight || 0,
    r.finalNetWeight || 0,
  ]);

  const csvLines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(","));
  const bom = "\uFEFF";
  const blob = new Blob([bom + csvLines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `bally_gate_${label}_${getIstTodayYmd()}.csv`);
}

export function exportGateRecordsExcel(records: EnrichedLorryRecord[], label = "gate_movements"): void {
  const headers = [
    "Serial No",
    "Lorry No",
    "Gate Pass No",
    "Material Category",
    "Party / Broker",
    "Challan No",
    "Entry Date & Time",
    "Exit Date & Time",
    "Current Stage",
    "Time Inside Mill",
    "Next Required Action",
    "Vehicle Status",
    "Classification",
    "Mill Gross (KG)",
    "Mill Tare (KG)",
    "Electric Gross (KG)",
    "Electric Tare (KG)",
    "Final Net (KG)",
  ];

  const headerCells = headers
    .map(
      (h) =>
        `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`
    )
    .join("");

  const dataRows = records
    .map((r, idx) => {
      const cells = [
        { type: "Number", val: idx + 1 },
        { type: "String", val: r.lorryNo },
        { type: "String", val: r.gatePassNo },
        { type: "String", val: r.materialCategory },
        { type: "String", val: r.partyDisplay },
        { type: "String", val: r.chalanNo || "-" },
        { type: "String", val: `${r.entryDateDisplay} ${r.entryTimeDisplay}` },
        { type: "String", val: `${r.exitDateDisplay} ${r.exitTimeDisplay}` },
        { type: "String", val: r.currentStageLabel },
        { type: "String", val: r.durationInsideText },
        { type: "String", val: r.nextRequiredAction },
        { type: "String", val: r.waitingReason },
        { type: "String", val: r.classificationLabel },
        { type: "Number", val: r.millGrossWeight || 0 },
        { type: "Number", val: r.millTareWeight || 0 },
        { type: "Number", val: r.electricGrossWeight || 0 },
        { type: "Number", val: r.electricTareWeight || 0 },
        { type: "Number", val: r.finalNetWeight || 0 },
      ];
      return `<Row>${cells
        .map((c) => `<Cell><Data ss:Type="${c.type}">${escapeXml(c.val)}</Data></Cell>`)
        .join("")}</Row>`;
    })
    .join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Header">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#D94B5A" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Gate Vehicle Tracking">
  <Table>
   <Row>${headerCells}</Row>
   ${dataRows}
  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8;" });
  triggerDownload(blob, `bally_gate_${label}_${getIstTodayYmd()}.xls`);
}

export function exportGateRecordsPdf(
  records: EnrichedLorryRecord[],
  reportTitle: string = "Bally Jute Mill — Gate Vehicle Movement Report"
): void {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const nowMs = Date.now();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(217, 75, 90);
  doc.text("BALLY JUTE COMPANY LIMITED", 14, 14);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(30, 30, 30);
  doc.text(reportTitle, 14, 20);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(90, 90, 90);
  doc.text(
    `Generated: ${getIstTodayYmd(nowMs)} ${formatIstTime12h(nowMs)} IST | Records Exported: ${records.length}`,
    14,
    25
  );

  autoTable(doc, {
    startY: 29,
    head: [
      [
        "#",
        "Lorry No",
        "Gate Pass",
        "Category",
        "Party / Broker",
        "Entry (IST)",
        "Current Stage",
        "Time Inside",
        "Status / Waiting Reason",
        "Net (KG)",
      ],
    ],
    body: records.map((r, idx) => [
      idx + 1,
      r.lorryNo,
      r.gatePassNo,
      r.materialCategory,
      r.partyDisplay,
      `${r.entryDateDisplay}\n${r.entryTimeDisplay}`,
      r.currentStageLabel,
      r.durationInsideText,
      r.waitingReason,
      r.finalNetWeight && r.finalNetWeight > 0 ? r.finalNetWeight.toLocaleString() : "-",
    ]),
    styles: { fontSize: 7, cellPadding: 2 },
    headStyles: { fillColor: [217, 75, 90], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [253, 245, 245] },
    margin: { left: 10, right: 10 },
  });

  doc.save(`bally_gate_report_${getIstTodayYmd(nowMs)}.pdf`);
}
