import {
  ANSWER_CHOICES,
  type BubbleGeometry,
  type DigitBubbleGeometry,
  type OmrTemplateId,
  type OmrTemplateSpec,
  type SheetLayoutGeometry,
} from "./types";

export const OMR_TEMPLATES: Record<OmrTemplateId, OmrTemplateSpec> = {
  "10": {
    id: "10",
    label: "Mẫu 10 câu",
    questionCount: 10,
    columns: 1,
    rowsPerColumn: 10,
    description: "Kiểm tra 15 phút / trắc nghiệm ngắn (1 cột × 10 câu + SBD & Mã đề)",
  },
  "20": {
    id: "20",
    label: "Mẫu 20 câu",
    questionCount: 20,
    columns: 2,
    rowsPerColumn: 10,
    description: "Kiểm tra thường xuyên / giữa kỳ (2 cột × 10 câu + SBD & Mã đề)",
  },
  "30": {
    id: "30",
    label: "Mẫu 30 câu",
    questionCount: 30,
    columns: 2,
    rowsPerColumn: 15,
    description: "Kiểm tra 45 phút / 1 tiết (2 cột × 15 câu + SBD & Mã đề)",
  },
  "40": {
    id: "40",
    label: "Mẫu 40 câu",
    questionCount: 40,
    columns: 2,
    rowsPerColumn: 20,
    description: "Thi học kỳ chuẩn THCS (2 cột × 20 câu + SBD & Mã đề)",
  },
  "50": {
    id: "50",
    label: "Mẫu 50 câu",
    questionCount: 50,
    columns: 2,
    rowsPerColumn: 25,
    description: "Đề thi tổng hợp / ôn thi (2 cột × 25 câu + SBD & Mã đề)",
  },
};

export const OMR_TEMPLATE_LIST: OmrTemplateSpec[] = [
  OMR_TEMPLATES["10"],
  OMR_TEMPLATES["20"],
  OMR_TEMPLATES["30"],
  OMR_TEMPLATES["40"],
  OMR_TEMPLATES["50"],
];

// A4 at 150 DPI: 1240 x 1754 px
const PAGE_WIDTH = 1240;
const PAGE_HEIGHT = 1754;

// 4 corner solid black registration squares frame BOTH:
// - Top OMR band: 4-digit SBD (left) + 3-digit Mã đề (right)
// - Bottom OMR band: Answer bubble grid (10/20/30/40/50 questions)
const FIDUCIAL_SIZE = 44;
const FIDUCIAL_LEFT_X = 96;
const FIDUCIAL_RIGHT_X = PAGE_WIDTH - 96; // 1144 -> frameWidth = 1048
const FIDUCIAL_TOP_Y = 350;
const FIDUCIAL_BOTTOM_Y = PAGE_HEIGHT - 90; // 1664 -> frameHeight = 1314

const SBD_DIGITS = 4;
const EXAM_CODE_DIGITS = 3;
const DIVIDER_Y = 0.375; // Normalized Y separating SBD/Mã đề from Answer grid

/**
 * Returns the exact geometry of the printable sheet, SBD bubbles, Exam Code bubbles,
 * and every Answer bubble. Shared 1:1 by Sheet Generator and OMR Computer Vision Engine.
 */
export function getSheetLayoutGeometry(templateId: OmrTemplateId): SheetLayoutGeometry {
  const template = OMR_TEMPLATES[templateId];
  const frameWidth = FIDUCIAL_RIGHT_X - FIDUCIAL_LEFT_X;
  const frameHeight = FIDUCIAL_BOTTOM_Y - FIDUCIAL_TOP_Y;

  // 1. SBD (4 columns × digits 0..9) & Mã đề (3 columns × digits 0..9)
  // Vertically spans y: 0.088 .. 0.352 (leaving top room for header + write-in digit boxes)
  const digitTopY = 0.095;
  const digitBottomY = 0.352;
  const digitRowStep = (digitBottomY - digitTopY) / 10;
  const digitRadius = 0.0115; // ~12px radius on 1048px frameWidth

  const sbdBubbles: DigitBubbleGeometry[] = [];
  const sbdStartX = 0.165;
  const digitColSpacing = 0.068;

  for (let col = 0; col < SBD_DIGITS; col++) {
    const cx = sbdStartX + col * digitColSpacing;
    for (let digit = 0; digit <= 9; digit++) {
      const cy = digitTopY + (digit + 0.5) * digitRowStep;
      sbdBubbles.push({ column: col, digit, cx, cy, r: digitRadius });
    }
  }

  const examCodeBubbles: DigitBubbleGeometry[] = [];
  const codeStartX = 0.65;

  for (let col = 0; col < EXAM_CODE_DIGITS; col++) {
    const cx = codeStartX + col * digitColSpacing;
    for (let digit = 0; digit <= 9; digit++) {
      const cy = digitTopY + (digit + 0.5) * digitRowStep;
      examCodeBubbles.push({ column: col, digit, cx, cy, r: digitRadius });
    }
  }

  // 2. Answer Bubbles inside bottom band (y: 0.435 .. 0.962)
  const bubbles: BubbleGeometry[] = [];
  const { columns, rowsPerColumn, questionCount } = template;

  const ansTopPad = 0.438;
  const ansBottomPad = 0.962;
  const usableHeight = ansBottomPad - ansTopPad;
  const rowStep = usableHeight / rowsPerColumn;

  const bubbleRadius =
    rowsPerColumn <= 10
      ? 0.0195
      : rowsPerColumn <= 15
        ? 0.0165
        : rowsPerColumn <= 20
          ? 0.0138
          : 0.0115;

  if (columns === 1) {
    const colStartX = 0.25;
    const labelOffset = 0.13;
    const choiceSpacing = 0.11;

    for (let row = 0; row < rowsPerColumn; row++) {
      const qNum = row + 1;
      if (qNum > questionCount) break;
      const cy = ansTopPad + (row + 0.5) * rowStep;

      ANSWER_CHOICES.forEach((choice, cIdx) => {
        const cx = colStartX + labelOffset + cIdx * choiceSpacing;
        bubbles.push({
          question: qNum,
          choice,
          cx,
          cy,
          r: bubbleRadius,
        });
      });
    }
  } else {
    const colStarts = [0.075, 0.54];
    const labelOffset = 0.105;
    const choiceSpacing = 0.082;

    for (let col = 0; col < 2; col++) {
      const colStartX = colStarts[col];
      for (let row = 0; row < rowsPerColumn; row++) {
        const qNum = col * rowsPerColumn + row + 1;
        if (qNum > questionCount) break;
        const cy = ansTopPad + (row + 0.5) * rowStep;

        ANSWER_CHOICES.forEach((choice, cIdx) => {
          const cx = colStartX + labelOffset + cIdx * choiceSpacing;
          bubbles.push({
            question: qNum,
            choice,
            cx,
            cy,
            r: bubbleRadius,
          });
        });
      }
    }
  }

  const midY = Math.round(FIDUCIAL_TOP_Y + DIVIDER_Y * frameHeight);

  return {
    template,
    pageWidth: PAGE_WIDTH,
    pageHeight: PAGE_HEIGHT,
    fiducials: {
      tl: { x: FIDUCIAL_LEFT_X, y: FIDUCIAL_TOP_Y },
      tr: { x: FIDUCIAL_RIGHT_X, y: FIDUCIAL_TOP_Y },
      mr: { x: FIDUCIAL_RIGHT_X, y: midY },
      br: { x: FIDUCIAL_RIGHT_X, y: FIDUCIAL_BOTTOM_Y },
      bl: { x: FIDUCIAL_LEFT_X, y: FIDUCIAL_BOTTOM_Y },
      ml: { x: FIDUCIAL_LEFT_X, y: midY },
      size: FIDUCIAL_SIZE,
    },
    frameWidth,
    frameHeight,
    sbdDigits: SBD_DIGITS,
    sbdBubbles,
    examCodeDigits: EXAM_CODE_DIGITS,
    examCodeBubbles,
    dividerY: DIVIDER_Y,
    bubbles,
  };
}

/**
 * Parse a quick answer string like "ABCDABCD" or "1A 2B 3C 4D" into an answers map.
 */
export function parseAnswerKeyString(
  raw: string,
  questionCount: number,
): Record<number, "A" | "B" | "C" | "D"> {
  const result: Record<number, "A" | "B" | "C" | "D"> = {};
  const upper = raw.toUpperCase().trim();
  if (!upper) return result;

  const pairMatches = [...upper.matchAll(/(\d+)\s*[.:=-]?\s*([ABCD])/g)];
  if (pairMatches.length >= 2) {
    for (const m of pairMatches) {
      const q = Number.parseInt(m[1], 10);
      const ans = m[2] as "A" | "B" | "C" | "D";
      if (q >= 1 && q <= questionCount) {
        result[q] = ans;
      }
    }
    return result;
  }

  const letters = upper.match(/[ABCD]/g) ?? [];
  letters.slice(0, questionCount).forEach((letter, idx) => {
    result[idx + 1] = letter as "A" | "B" | "C" | "D";
  });
  return result;
}
