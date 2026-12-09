export type AnswerChoice = "A" | "B" | "C" | "D";

export const ANSWER_CHOICES: AnswerChoice[] = ["A", "B", "C", "D"];

export type OmrTemplateId = "10" | "20" | "30" | "40" | "50";

export type OmrTemplateSpec = {
  id: OmrTemplateId;
  label: string;
  questionCount: number;
  columns: number;
  rowsPerColumn: number;
  description: string;
};

export type OmrExamCodeKey = {
  code: string; // e.g., "101", "102", "A", "01"
  answers: Record<number, AnswerChoice>; // 1-based question number -> A|B|C|D
  updatedAt: string;
};

export type OmrExam = {
  id: string;
  title: string; // e.g., "Kiểm tra giữa kỳ I"
  subjectName: string; // e.g., "Toán học"
  className: string; // optional default class e.g., "8A1"
  templateId: OmrTemplateId;
  maxScore: number; // default 10
  examCodes: OmrExamCodeKey[];
  createdAt: string;
  updatedAt: string;
};

export type QuestionScanDetail = {
  question: number;
  detected: AnswerChoice | null; // null if blank or multiple
  detectedChoices: AnswerChoice[]; // all choices that passed threshold
  status: "correct" | "wrong" | "blank" | "multiple" | "no_key";
  correctAnswer: AnswerChoice | null;
  scores: Record<AnswerChoice, number>; // darkness ratio 0..1 for debugging/tuning
};

export type OmrGradedResult = {
  id: string;
  examId: string;
  examTitle: string;
  subjectName: string;
  templateId: OmrTemplateId;
  examCode: string;
  studentName: string;
  studentCode: string; // SBD
  className: string;
  score: number;
  maxScore: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  multipleCount: number;
  totalQuestions: number;
  details: QuestionScanDetail[];
  annotatedImageDataUrl?: string; // compressed JPEG thumbnail of graded sheet
  scannedAt: string;
};

export type NormalizedPoint = {
  x: number; // 0..1 relative to the 4-corner fiducial frame
  y: number; // 0..1 relative to the 4-corner fiducial frame
};

export type BubbleGeometry = {
  question: number; // 1..N
  choice: AnswerChoice;
  cx: number; // 0..1 in fiducial frame
  cy: number; // 0..1 in fiducial frame
  r: number; // radius relative to fiducial frame width
};

export type DigitBubbleGeometry = {
  column: number; // 0-based digit column (left to right)
  digit: number; // 0..9
  cx: number; // 0..1 in fiducial frame
  cy: number; // 0..1 in fiducial frame
  r: number; // radius relative to fiducial frame width
};

export type SheetLayoutGeometry = {
  template: OmrTemplateSpec;
  // Canonical sheet dimensions in pixels (A4 aspect ratio 1 : 1.4142)
  pageWidth: number;
  pageHeight: number;
  // Fiducial markers (6 black squares: 4 corners + 2 middle anchors) centers in page coordinates
  fiducials: {
    tl: { x: number; y: number };
    tr: { x: number; y: number };
    mr: { x: number; y: number };
    br: { x: number; y: number };
    bl: { x: number; y: number };
    ml: { x: number; y: number };
    size: number; // side length of each black square in page pixels
  };
  // Width and height of the fiducial frame (distance between TL and TR / TL and BL)
  frameWidth: number;
  frameHeight: number;
  // 4-digit Student ID (SBD) bubble grid inside top-left of fiducial frame
  sbdDigits: number;
  sbdBubbles: DigitBubbleGeometry[];
  // 3-digit Exam Code (Mã đề) bubble grid inside top-right of fiducial frame
  examCodeDigits: number;
  examCodeBubbles: DigitBubbleGeometry[];
  // Horizontal divider Y (normalized 0..1) separating SBD/Mã đề from Answer grid
  dividerY: number;
  // All answer bubbles in normalized [0..1] coordinates inside the fiducial frame
  bubbles: BubbleGeometry[];
};
