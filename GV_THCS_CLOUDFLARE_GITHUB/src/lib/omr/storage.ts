import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from "firebase/firestore";

import { firestore } from "@/lib/firebase/client";
import type { OmrExam, OmrGradedResult } from "./types";

const EXAMS_PREFIX = "gv_thcs_omr_exams_v1_";
const RESULTS_PREFIX = "gv_thcs_omr_results_v1_";

export type OmrSyncState = "connecting" | "synced" | "local_only";

function safeKey(prefix: string, uid: string): string {
  return `${prefix}${uid || "anonymous"}`;
}

/**
 * Extracts the 4-digit SBD (XXXX) from a school student code such as "HS0125", "hs1234", "HS45", or "0125".
 */
export function extractSbdFromStudentCode(studentCode: string): string {
  const trimmed = (studentCode || "").trim();
  if (!trimmed) return "";
  // Prefer explicit HSXXXX pattern first
  const hsMatch = trimmed.match(/^HS[\s_-]*(\d+)$/i);
  const digits = hsMatch ? hsMatch[1] : trimmed.replace(/\D/g, "");
  if (!digits) return "";
  return digits.slice(-4).padStart(4, "0");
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

// ============================================================================
// Firestore Real-time Sync (PC <-> Phone) for Teacher's OMR Exams & Results
// ============================================================================

export function subscribeOmrExamsCloud(
  uid: string,
  onData: (exams: OmrExam[]) => void,
  onState?: (state: OmrSyncState) => void,
): () => void {
  if (!uid || uid === "guest") {
    onState?.("local_only");
    return () => {};
  }

  onState?.("connecting");
  const q = query(collection(firestore, "omrExams"), where("ownerUid", "==", uid));
  return onSnapshot(
    q,
    (snap) => {
      const cloudExams: OmrExam[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            title: String(data.title || ""),
            subjectName: String(data.subjectName || ""),
            className: String(data.className || ""),
            templateId: (data.templateId || "20") as OmrExam["templateId"],
            maxScore: Number(data.maxScore) || 10,
            examCodes: Array.isArray(data.examCodes) ? data.examCodes : [],
            createdAt: String(data.createdAt || ""),
            updatedAt: String(data.updatedAt || ""),
          };
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

      saveOmrExams(uid, cloudExams);
      onData(cloudExams);
      onState?.("synced");
    },
    () => {
      // Fallback to localStorage if offline or rules not yet deployed
      onState?.("local_only");
    },
  );
}

export function subscribeOmrResultsCloud(
  uid: string,
  onData: (results: OmrGradedResult[]) => void,
  onState?: (state: OmrSyncState) => void,
): () => void {
  if (!uid || uid === "guest") {
    onState?.("local_only");
    return () => {};
  }

  const q = query(collection(firestore, "omrResults"), where("ownerUid", "==", uid));
  return onSnapshot(
    q,
    (snap) => {
      const cloudResults: OmrGradedResult[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            examId: String(data.examId || ""),
            examTitle: String(data.examTitle || ""),
            subjectName: String(data.subjectName || ""),
            templateId: (data.templateId || "20") as OmrGradedResult["templateId"],
            examCode: String(data.examCode || ""),
            studentName: String(data.studentName || ""),
            studentCode: String(data.studentCode || ""),
            className: String(data.className || ""),
            score: Number(data.score) || 0,
            maxScore: Number(data.maxScore) || 10,
            correctCount: Number(data.correctCount) || 0,
            wrongCount: Number(data.wrongCount) || 0,
            blankCount: Number(data.blankCount) || 0,
            multipleCount: Number(data.multipleCount) || 0,
            totalQuestions: Number(data.totalQuestions) || 0,
            details: Array.isArray(data.details) ? data.details : [],
            annotatedImageDataUrl:
              typeof data.annotatedImageDataUrl === "string"
                ? data.annotatedImageDataUrl
                : undefined,
            scannedAt: String(data.scannedAt || ""),
          };
        })
        .sort((a, b) => b.scannedAt.localeCompare(a.scannedAt));

      saveOmrResults(uid, cloudResults);
      onData(cloudResults);
      onState?.("synced");
    },
    () => {
      onState?.("local_only");
    },
  );
}

export async function upsertOmrExamCloud(uid: string, exam: OmrExam): Promise<boolean> {
  if (!uid || uid === "guest") return false;
  try {
    await setDoc(doc(firestore, "omrExams", exam.id), {
      id: exam.id,
      ownerUid: uid,
      title: exam.title,
      subjectName: exam.subjectName,
      className: exam.className || "",
      templateId: exam.templateId,
      maxScore: exam.maxScore,
      examCodes: exam.examCodes,
      createdAt: exam.createdAt,
      updatedAt: exam.updatedAt,
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteOmrExamCloud(
  uid: string,
  examId: string,
  relatedResultIds: string[],
): Promise<boolean> {
  if (!uid || uid === "guest") return false;
  try {
    const batch = writeBatch(firestore);
    batch.delete(doc(firestore, "omrExams", examId));
    for (const rid of relatedResultIds.slice(0, 450)) {
      batch.delete(doc(firestore, "omrResults", rid));
    }
    await batch.commit();
    return true;
  } catch {
    return false;
  }
}

export async function saveOmrResultCloud(uid: string, result: OmrGradedResult): Promise<boolean> {
  if (!uid || uid === "guest") return false;
  try {
    // Keep image payload safely under Firestore rule limit (350k chars)
    const safeImage =
      result.annotatedImageDataUrl && result.annotatedImageDataUrl.length <= 340_000
        ? result.annotatedImageDataUrl
        : null;

    await setDoc(doc(firestore, "omrResults", result.id), {
      id: result.id,
      ownerUid: uid,
      examId: result.examId,
      examTitle: result.examTitle || "",
      subjectName: result.subjectName || "",
      templateId: result.templateId,
      examCode: result.examCode,
      studentName: result.studentName || "",
      studentCode: result.studentCode || "",
      className: result.className || "",
      score: result.score,
      maxScore: result.maxScore,
      correctCount: result.correctCount,
      wrongCount: result.wrongCount,
      blankCount: result.blankCount,
      multipleCount: result.multipleCount,
      totalQuestions: result.totalQuestions,
      details: result.details,
      annotatedImageDataUrl: safeImage,
      scannedAt: result.scannedAt,
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteOmrResultCloud(uid: string, resultId: string): Promise<boolean> {
  if (!uid || uid === "guest") return false;
  try {
    await deleteDoc(doc(firestore, "omrResults", resultId));
    return true;
  } catch {
    return false;
  }
}
