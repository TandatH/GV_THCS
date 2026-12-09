import type { OmrExam, OmrGradedResult } from "./types";

const EXAMS_PREFIX = "gv_thcs_omr_exams_v1_";
const RESULTS_PREFIX = "gv_thcs_omr_results_v1_";

function safeKey(prefix: string, uid: string): string {
  return `${prefix}${uid || "anonymous"}`;
}

export function loadOmrExams(uid: string): OmrExam[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(safeKey(EXAMS_PREFIX, uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OmrExam[]) : [];
  } catch {
    return [];
  }
}

export function saveOmrExams(uid: string, exams: OmrExam[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(safeKey(EXAMS_PREFIX, uid), JSON.stringify(exams));
  } catch {
    // ignore storage errors
  }
}

export function loadOmrResults(uid: string): OmrGradedResult[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(safeKey(RESULTS_PREFIX, uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OmrGradedResult[]) : [];
  } catch {
    return [];
  }
}

export function saveOmrResults(uid: string, results: OmrGradedResult[]): void {
  if (typeof window === "undefined") return;
  const key = safeKey(RESULTS_PREFIX, uid);
  try {
    window.localStorage.setItem(key, JSON.stringify(results));
  } catch {
    // Quota exceeded: strip oldest thumbnails to preserve all grade records
    const trimmed = results.map((item, idx) =>
      idx >= 15 ? { ...item, annotatedImageDataUrl: undefined } : item,
    );
    try {
      window.localStorage.setItem(key, JSON.stringify(trimmed));
    } catch {
      const strippedAll = results.map((item) => ({
        ...item,
        annotatedImageDataUrl: undefined,
      }));
      try {
        window.localStorage.setItem(key, JSON.stringify(strippedAll));
      } catch {
        // ignore
      }
    }
  }
}
