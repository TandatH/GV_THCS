import QRCode from "qrcode";

import { getSheetLayoutGeometry } from "./templates";
import {
  ANSWER_CHOICES,
  type AnswerChoice,
  type DigitBubbleGeometry,
  type OmrTemplateId,
} from "./types";

export type SheetRenderOptions = {
  schoolName?: string;
  examTitle: string;
  subjectName: string;
  examCode: string;
  examId?: string;
  templateId: OmrTemplateId;
  className?: string;
  // Optional: fill bubbles to create a realistic test sheet
  simulatedAnswers?: Record<number, AnswerChoice>;
  simulatedSbd?: string; // e.g., "0125"
  simulatedExamCode?: string; // e.g., "101"
  simulatedStudentName?: string;
};

export type OmrQrPayload = {
  t: "omr";
  e?: string; // examId
  c: string; // examCode
  q: OmrTemplateId;
};

export function encodeOmrQrPayload(payload: OmrQrPayload): string {
  return JSON.stringify(payload);
}

export function decodeOmrQrPayload(raw: string): OmrQrPayload | null {
  try {
    const parsed = JSON.parse(raw) as Partial<OmrQrPayload>;
    if (parsed && parsed.t === "omr" && typeof parsed.c === "string" && typeof parsed.q === "string") {
      if (["10", "20", "30", "40", "50"].includes(parsed.q)) {
        return {
          t: "omr",
          e: typeof parsed.e === "string" ? parsed.e : undefined,
          c: parsed.c,
          q: parsed.q as OmrTemplateId,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Renders the standardized A4 OMR Answer Sheet onto a high-res HTMLCanvasElement (1240 x 1754)
 * including 4-digit SBD bubble grid, 3-digit Mã đề bubble grid, and 10–50 answer bubbles.
 */
export async function renderAnswerSheetCanvas(
  options: SheetRenderOptions,
): Promise<HTMLCanvasElement> {
  const geom = getSheetLayoutGeometry(options.templateId);
  const canvas = document.createElement("canvas");
  canvas.width = geom.pageWidth;
  canvas.height = geom.pageHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Không thể khởi tạo canvas để tạo phiếu trắc nghiệm.");
  }

  // 1. Pure white A4 background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, geom.pageWidth, geom.pageHeight);

  const schoolName = (options.schoolName || "TRƯỜNG PHỔ CẬP TAM HÀ").toUpperCase();
  const examTitle = (options.examTitle || "BÀI KIỂM TRA TRẮC NGHIỆM").toUpperCase();
  const subjectName = options.subjectName || "....................";
  const examCode = options.examCode || "101";

  // 2. Compact Top Header Section (y: 38 .. 308)
  ctx.fillStyle = "#0f172a";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = "bold 22px Arial, sans-serif";
  ctx.fillText(schoolName, 84, 72);

  ctx.font = "bold 32px Arial, sans-serif";
  ctx.fillText("PHIẾU TRẢ LỜI TRẮC NGHIỆM", 84, 114);

  ctx.font = "600 20px Arial, sans-serif";
  ctx.fillStyle = "#334155";
  ctx.fillText(examTitle, 84, 146);

  // Student & Subject Info Box
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 2;
  ctx.fillStyle = "#f8fafc";
  roundRect(ctx, 84, 162, 740, 112, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 20px Arial, sans-serif";
  ctx.fillText(`Môn thi: ${subjectName}`, 106, 196);

  ctx.fillStyle = "#1d4ed8";
  ctx.font = "bold 20px Arial, sans-serif";
  ctx.fillText(`Mẫu ${geom.template.questionCount} câu`, 560, 196);

  ctx.fillStyle = "#0f172a";
  ctx.font = "19px Arial, sans-serif";
  const studentLine = options.simulatedStudentName
    ? `Họ và tên: ${options.simulatedStudentName}`
    : "Họ và tên: ...............................................................";
  ctx.fillText(studentLine, 106, 230);

  const classLine = options.className
    ? `Lớp: ${options.className}          Ngày thi: ....../....../202....`
    : "Lớp: ...............          Ngày thi: ....../....../202....";
  ctx.fillText(classLine, 106, 260);

  // Score Box + QR Code on top-right
  const qrSize = 128;
  const qrX = geom.pageWidth - 84 - qrSize;
  const qrY = 50;

  try {
    const qrPayload = encodeOmrQrPayload({
      t: "omr",
      e: options.examId,
      c: examCode,
      q: options.templateId,
    });
    const qrCanvas = document.createElement("canvas");
    await QRCode.toCanvas(qrCanvas, qrPayload, {
      width: qrSize,
      margin: 1,
      color: { dark: "#000000", light: "#ffffff" },
    });
    ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
  } catch {
    ctx.strokeStyle = "#94a3b8";
    ctx.strokeRect(qrX, qrY, qrSize, qrSize);
  }

  // Score Box to the left of QR
  const scoreBoxW = 160;
  const scoreBoxX = qrX - scoreBoxW - 18;
  const scoreBoxY = 162;
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2.5;
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, scoreBoxX, scoreBoxY, scoreBoxW, 112, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#475569";
  ctx.font = "bold 17px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("ĐIỂM SỐ", scoreBoxX + scoreBoxW / 2, scoreBoxY + 26);

  // QR caption
  ctx.fillStyle = "#475569";
  ctx.font = "bold 15px Arial, sans-serif";
  ctx.fillText(`Mã đề: ${examCode}`, qrX + qrSize / 2, qrY + qrSize + 20);

  // Instructions bar
  ctx.textAlign = "left";
  ctx.fillStyle = "#334155";
  ctx.font = "16px Arial, sans-serif";
  ctx.fillText(
    "Lưu ý: Tô kín, đậm ô tròn bằng bút chì/mực đen. Số báo danh: tô 4 số cuối mã HS (VD: HS0125 → tô 0125). Không làm bẩn 6 ô vuông đen định vị.",
    84,
    302,
  );

  // 3. OMR Fiducial Frame (6 solid black squares: 4 corners + 2 middle anchors)
  const { fiducials, frameWidth, frameHeight } = geom;
  const halfF = fiducials.size / 2;

  // Light dashed inner border (padded safely inside the 6 anchors so every anchor has a crisp white quiet zone)
  ctx.save();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 8]);
  ctx.strokeRect(
    fiducials.tl.x + halfF + 16,
    fiducials.tl.y + halfF + 8,
    frameWidth - fiducials.size - 32,
    frameHeight - fiducials.size - 16,
  );
  ctx.restore();

  // Draw all 6 solid black registration squares (4 corners + 2 middle anchors)
  const anchors = [
    fiducials.tl,
    fiducials.tr,
    fiducials.mr,
    fiducials.br,
    fiducials.bl,
    fiducials.ml,
  ];
  ctx.fillStyle = "#000000";
  for (const pt of anchors) {
    ctx.fillRect(pt.x - halfF, pt.y - halfF, fiducials.size, fiducials.size);
  }

  // 4. TOP OMR BAND: 4-Digit SBD (left) + 3-Digit Mã đề (right)
  drawDigitGridSection(ctx, {
    title: "SỐ BÁO DANH (4 CHỮ SỐ)",
    digitsCount: geom.sbdDigits,
    bubbles: geom.sbdBubbles,
    frameLeft: fiducials.tl.x,
    frameTop: fiducials.tl.y,
    frameWidth,
    frameHeight,
    simulatedValue: options.simulatedSbd,
  });

  drawDigitGridSection(ctx, {
    title: "MÃ ĐỀ THI (3 CHỮ SỐ)",
    digitsCount: geom.examCodeDigits,
    bubbles: geom.examCodeBubbles,
    frameLeft: fiducials.tl.x,
    frameTop: fiducials.tl.y,
    frameWidth,
    frameHeight,
    simulatedValue: options.simulatedExamCode,
  });

  // Vertical separator between SBD and Mã đề
  const topSepX = fiducials.tl.x + frameWidth * 0.51;
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(topSepX, fiducials.tl.y + 18);
  ctx.lineTo(topSepX, fiducials.tl.y + geom.dividerY * frameHeight - 12);
  ctx.stroke();

  // Horizontal divider between SBD/Mã đề and Answer Grid (stops well clear of ML/MR anchors)
  const dividerAbsY = fiducials.tl.y + geom.dividerY * frameHeight;
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(fiducials.ml.x + halfF + 26, dividerAbsY);
  ctx.lineTo(fiducials.mr.x - halfF - 26, dividerAbsY);
  ctx.stroke();

  // 5. BOTTOM OMR BAND: Answer Grid Header & Bubbles
  const { columns, rowsPerColumn } = geom.template;
  const headerY = dividerAbsY + 0.036 * frameHeight;

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 20px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let col = 0; col < columns; col++) {
    const firstQuestionInCol = col * rowsPerColumn + 1;
    const rowBubbles = geom.bubbles.filter((b) => b.question === firstQuestionInCol);
    if (rowBubbles.length === 0) continue;

    const firstBubbleX = fiducials.tl.x + rowBubbles[0].cx * frameWidth;
    const labelX = firstBubbleX - (columns === 1 ? 0.1 : 0.075) * frameWidth;

    ctx.fillStyle = "#334155";
    ctx.fillText("Câu", labelX, headerY);

    for (const b of rowBubbles) {
      const bx = fiducials.tl.x + b.cx * frameWidth;
      ctx.fillText(b.choice, bx, headerY);
    }

    const lastBubbleX = fiducials.tl.x + rowBubbles[rowBubbles.length - 1].cx * frameWidth;
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(labelX - 26, headerY + 18);
    ctx.lineTo(lastBubbleX + 24, headerY + 18);
    ctx.stroke();
  }

  if (columns === 2) {
    const midX = fiducials.tl.x + frameWidth * 0.5;
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(midX, dividerAbsY + 16);
    ctx.lineTo(midX, fiducials.bl.y - 36);
    ctx.stroke();
  }

  // Draw Question Numbers & Answer Bubbles
  for (let q = 1; q <= geom.template.questionCount; q++) {
    const qBubbles = geom.bubbles.filter((b) => b.question === q);
    if (qBubbles.length === 0) continue;

    const first = qBubbles[0];
    const py = fiducials.tl.y + first.cy * frameHeight;
    const firstBx = fiducials.tl.x + first.cx * frameWidth;
    const labelX = firstBx - (columns === 1 ? 0.1 : 0.075) * frameWidth;

    if (Math.floor((q - 1) / 5) % 2 === 1) {
      const lastBx = fiducials.tl.x + qBubbles[qBubbles.length - 1].cx * frameWidth;
      const rPx = first.r * frameWidth;
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(labelX - 28, py - rPx - 2, lastBx - labelX + 56, (rPx + 2) * 2);
    }

    ctx.fillStyle = "#0f172a";
    ctx.font = rowsPerColumn >= 25 ? "bold 16px Arial, sans-serif" : "bold 19px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(q).padStart(2, "0"), labelX, py);

    const simulatedChoice = options.simulatedAnswers?.[q];

    for (const b of qBubbles) {
      const bx = fiducials.tl.x + b.cx * frameWidth;
      const by = fiducials.tl.y + b.cy * frameHeight;
      const rPx = b.r * frameWidth;

      if (simulatedChoice === b.choice) {
        ctx.beginPath();
        ctx.arc(bx, by, rPx * 0.92, 0, Math.PI * 2);
        ctx.fillStyle = "#111827";
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(bx, by, rPx, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#475569";
        ctx.stroke();

        ctx.fillStyle = "#94a3b8";
        ctx.font =
          rowsPerColumn >= 25
            ? "600 12px Arial, sans-serif"
            : rowsPerColumn >= 20
              ? "600 14px Arial, sans-serif"
              : "600 15px Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(b.choice, bx, by + 1);
      }
    }
  }

  // 6. Footer text
  ctx.fillStyle = "#64748b";
  ctx.font = "15px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(
    `Phiếu trắc nghiệm OMR chuẩn (SBD + Mã đề + ${geom.template.questionCount} câu) • ${schoolName} • Môn: ${subjectName}`,
    geom.pageWidth / 2,
    geom.pageHeight - 28,
  );

  return canvas;
}

function drawDigitGridSection(
  ctx: CanvasRenderingContext2D,
  params: {
    title: string;
    digitsCount: number;
    bubbles: DigitBubbleGeometry[];
    frameLeft: number;
    frameTop: number;
    frameWidth: number;
    frameHeight: number;
    simulatedValue?: string;
  },
) {
  const { title, digitsCount, bubbles, frameLeft, frameTop, frameWidth, frameHeight, simulatedValue } =
    params;
  if (bubbles.length === 0) return;

  const firstColBubbles = bubbles.filter((b) => b.column === 0);
  const lastColBubbles = bubbles.filter((b) => b.column === digitsCount - 1);
  const leftX = frameLeft + firstColBubbles[0].cx * frameWidth;
  const rightX = frameLeft + lastColBubbles[0].cx * frameWidth;
  const centerX = (leftX + rightX) / 2;

  // Section title
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 17px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(title, centerX, frameTop + 0.026 * frameHeight);

  // Normalize simulated digit string to match digitsCount (pad left with 0)
  const cleanSim = simulatedValue
    ? simulatedValue.replace(/\D/g, "").slice(-digitsCount).padStart(digitsCount, "0")
    : "";

  // Write-in digit boxes above each column
  const boxSize = 34;
  const boxY = frameTop + 0.044 * frameHeight;
  for (let col = 0; col < digitsCount; col++) {
    const colB = bubbles.find((b) => b.column === col);
    if (!colB) continue;
    const cx = frameLeft + colB.cx * frameWidth;
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(cx - boxSize / 2, boxY, boxSize, boxSize);
    ctx.strokeRect(cx - boxSize / 2, boxY, boxSize, boxSize);

    if (cleanSim) {
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 20px Arial, sans-serif";
      ctx.fillText(cleanSim[col], cx, boxY + boxSize / 2 + 1);
    }
  }

  // Row digit labels (0..9) on the left of the first column
  const labelX = leftX - 42;
  ctx.fillStyle = "#475569";
  ctx.font = "bold 15px Arial, sans-serif";
  for (let digit = 0; digit <= 9; digit++) {
    const refB = firstColBubbles.find((b) => b.digit === digit);
    if (!refB) continue;
    const py = frameTop + refB.cy * frameHeight;
    ctx.fillText(String(digit), labelX, py);
  }

  // Draw bubbles 0..9 for each column
  for (const b of bubbles) {
    const bx = frameLeft + b.cx * frameWidth;
    const by = frameTop + b.cy * frameHeight;
    const rPx = b.r * frameWidth;
    const isFilled = cleanSim ? Number(cleanSim[b.column]) === b.digit : false;

    if (isFilled) {
      ctx.beginPath();
      ctx.arc(bx, by, rPx * 0.92, 0, Math.PI * 2);
      ctx.fillStyle = "#111827";
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(bx, by, rPx, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = "#475569";
      ctx.stroke();

      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 12px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(b.digit), bx, by + 1);
    }
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function sanitizeFileSegment(input: string): string {
  return (
    input
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "OMR"
  );
}

export async function downloadAnswerSheetPng(
  options: SheetRenderOptions,
  filePrefix = "Phieu_Trac_Nghiem",
): Promise<void> {
  const canvas = await renderAnswerSheetCanvas(options);
  const dataUrl = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = `${filePrefix}_${sanitizeFileSegment(options.subjectName)}_MaDe_${sanitizeFileSegment(options.examCode)}_${options.templateId}Cau.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function printAnswerSheetPdf(options: SheetRenderOptions): Promise<void> {
  const canvas = await renderAnswerSheetCanvas(options);
  const dataUrl = canvas.toDataURL("image/png");

  const printWin = window.open("", "_blank", "width=900,height=1100");
  if (!printWin) {
    throw new Error("Trình duyệt đang chặn cửa sổ in (popup). Vui lòng cho phép popup để in/xuất PDF.");
  }

  const title = `Phiếu trắc nghiệm - ${options.subjectName} - Mã đề ${options.examCode} (${options.templateId} câu)`;
  printWin.document.open();
  printWin.document.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 210mm;
      height: 297mm;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    img {
      width: 210mm;
      height: 297mm;
      object-fit: contain;
      display: block;
    }
    @media screen {
      body {
        width: 100%;
        height: auto;
        min-height: 100vh;
        background: #f1f5f9;
        padding: 16px;
        box-sizing: border-box;
      }
      img {
        width: auto;
        max-width: 100%;
        height: auto;
        max-height: 94vh;
        box-shadow: 0 10px 30px rgba(15, 23, 42, 0.16);
      }
    }
  </style>
</head>
<body>
  <img src="${dataUrl}" alt="${escapeHtml(title)}" />
  <script>
    window.addEventListener("load", function() {
      setTimeout(function() { window.print(); }, 250);
    });
  </script>
</body>
</html>`);
  printWin.document.close();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function generateSimulatedStudentAnswers(
  questionCount: number,
  answerKey?: Record<number, AnswerChoice>,
): Record<number, AnswerChoice> {
  const result: Record<number, AnswerChoice> = {};
  for (let q = 1; q <= questionCount; q++) {
    const keyChoice = answerKey?.[q];
    if (keyChoice && Math.random() < 0.78) {
      result[q] = keyChoice;
    } else {
      result[q] = ANSWER_CHOICES[Math.floor(Math.random() * ANSWER_CHOICES.length)];
    }
  }
  return result;
}
