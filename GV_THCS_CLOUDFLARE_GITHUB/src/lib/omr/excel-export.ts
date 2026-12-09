import ExcelJS from "exceljs";

import type { OmrExam, OmrGradedResult } from "./types";

const FONT_NAME = "Times New Roman";
const SCHOOL_NAME = "TRƯỜNG PHỔ CẬP TAM HÀ";

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FF334155" } },
  left: { style: "thin", color: { argb: "FF334155" } },
  bottom: { style: "thin", color: { argb: "FF334155" } },
  right: { style: "thin", color: { argb: "FF334155" } },
};

function sanitizeFileName(input: string): string {
  return (
    input
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "OMR"
  );
}

export async function exportOmrResultsExcel(
  exam: OmrExam,
  results: OmrGradedResult[],
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = SCHOOL_NAME;
  wb.created = new Date();

  // Sheet 1: Bảng điểm học sinh
  const ws = wb.addWorksheet("Bảng điểm trắc nghiệm", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1 },
  });

  ws.columns = [
    { width: 6 },
    { width: 12 },
    { width: 26 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 11 },
    { width: 11 },
    { width: 18 },
  ];

  // Title header
  ws.mergeCells("A1:J1");
  ws.getCell("A1").value = SCHOOL_NAME;
  ws.getCell("A1").font = { name: FONT_NAME, size: 12, bold: true };
  ws.getCell("A1").alignment = { horizontal: "left", vertical: "middle" };

  ws.mergeCells("A2:J2");
  ws.getCell("A2").value = `BẢNG ĐIỂM CHẤM TRẮC NGHIỆM - ${exam.title.toUpperCase()}`;
  ws.getCell("A2").font = { name: FONT_NAME, size: 14, bold: true, color: { argb: "FF1D4ED8" } };
  ws.getCell("A2").alignment = { horizontal: "center", vertical: "middle" };

  ws.mergeCells("A3:J3");
  ws.getCell("A3").value = `Môn thi: ${exam.subjectName}  |  Mẫu phiếu: ${exam.templateId} câu  |  Thang điểm: ${exam.maxScore}  |  Tổng số bài: ${results.length}`;
  ws.getCell("A3").font = { name: FONT_NAME, size: 11, italic: true };
  ws.getCell("A3").alignment = { horizontal: "center", vertical: "middle" };

  // Table header
  const headerRow = ws.getRow(5);
  const headers = [
    "STT",
    "SBD",
    "Họ và tên",
    "Lớp",
    "Mã đề",
    "Đúng",
    "Sai",
    "Trống/Đúp",
    "Điểm số",
    "Thời gian chấm",
  ];
  headerRow.values = headers;
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = thinBorder;
  });

  // Data rows
  results.forEach((r, idx) => {
    const row = ws.getRow(6 + idx);
    row.values = [
      idx + 1,
      r.studentCode || "",
      r.studentName || `Học sinh #${idx + 1}`,
      r.className || exam.className || "",
      r.examCode,
      r.correctCount,
      r.wrongCount,
      r.blankCount + r.multipleCount,
      r.score,
      new Date(r.scannedAt).toLocaleString("vi-VN"),
    ];
    row.height = 21;
    row.eachCell((cell, colNumber) => {
      cell.font = {
        name: FONT_NAME,
        size: 11,
        bold: colNumber === 9,
        color: colNumber === 9 && r.score < exam.maxScore / 2 ? { argb: "FFDC2626" } : undefined,
      };
      cell.border = thinBorder;
      cell.alignment = {
        horizontal: colNumber === 3 ? "left" : "center",
        vertical: "middle",
      };
      if (colNumber === 9) {
        cell.numFmt = "0.00";
      }
    });
  });

  // Summary row
  if (results.length > 0) {
    const avg = results.reduce((sum, r) => sum + r.score, 0) / results.length;
    const max = Math.max(...results.map((r) => r.score));
    const min = Math.min(...results.map((r) => r.score));
    const passCount = results.filter((r) => r.score >= exam.maxScore / 2).length;
    const summaryIdx = 7 + results.length;

    ws.mergeCells(`A${summaryIdx}:J${summaryIdx}`);
    const sCell = ws.getCell(`A${summaryIdx}`);
    sCell.value = `Thống kê: Điểm TB = ${avg.toFixed(2)}  |  Cao nhất = ${max.toFixed(2)}  |  Thấp nhất = ${min.toFixed(2)}  |  Đạt (≥${exam.maxScore / 2}đ) = ${passCount}/${results.length} (${Math.round((passCount / results.length) * 100)}%)`;
    sCell.font = { name: FONT_NAME, size: 11, bold: true };
    sCell.alignment = { horizontal: "left", vertical: "middle" };
  }

  // Sheet 2: Thống kê tỷ lệ đúng theo từng câu
  const wsStats = wb.addWorksheet("Thống kê từng câu");
  wsStats.columns = [
    { width: 10 },
    { width: 14 },
    { width: 14 },
    { width: 16 },
    { width: 14 },
  ];

  wsStats.mergeCells("A1:E1");
  wsStats.getCell("A1").value = `PHÂN TÍCH TỶ LỆ ĐÚNG THEO TỪNG CÂU - ${exam.subjectName.toUpperCase()}`;
  wsStats.getCell("A1").font = { name: FONT_NAME, size: 13, bold: true, color: { argb: "FF1D4ED8" } };
  wsStats.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };

  const statHeader = wsStats.getRow(3);
  statHeader.values = ["Câu", "Số HS đúng", "Số HS sai", "Trống / Tô đúp", "Tỷ lệ đúng (%)"];
  statHeader.height = 24;
  statHeader.eachCell((cell) => {
    cell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = thinBorder;
  });

  const qCount = Number(exam.templateId);
  for (let q = 1; q <= qCount; q++) {
    let cRight = 0;
    let cWrong = 0;
    let cOther = 0;
    for (const r of results) {
      const d = r.details.find((item) => item.question === q);
      if (!d) continue;
      if (d.status === "correct") cRight++;
      else if (d.status === "wrong") cWrong++;
      else cOther++;
    }
    const pct = results.length > 0 ? Math.round((cRight / results.length) * 100) : 0;
    const row = wsStats.getRow(3 + q);
    row.values = [`Câu ${q}`, cRight, cWrong, cOther, `${pct}%`];
    row.eachCell((cell) => {
      cell.font = { name: FONT_NAME, size: 11 };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = thinBorder;
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Bang_Diem_Trac_Nghiem_${sanitizeFileName(exam.subjectName)}_${sanitizeFileName(exam.title)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
