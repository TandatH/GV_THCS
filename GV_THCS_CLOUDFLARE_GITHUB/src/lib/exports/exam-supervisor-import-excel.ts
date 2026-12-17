import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import type {
  ExamRoom,
  ExamSession,
  ExamSlot,
  ExamSubject,
  ExamSupervisorAssignment,
} from "@school/shared";

export type SupervisorTeacherOption = {
  id: string;
  fullName?: string;
  teacherCode?: string;
  code?: string;
  specialization?: string;
  isActive?: boolean;
  status?: string;
  [key: string]: unknown;
};

export type ExamSupervisorTemplateParams = {
  session: ExamSession;
  slots: ExamSlot[];
  subjects: ExamSubject[];
  rooms: ExamRoom[];
  supervisors: ExamSupervisorAssignment[];
  teachers: SupervisorTeacherOption[];
};

export type ExamSupervisorParseContext = {
  session: ExamSession | null;
  slots: ExamSlot[];
  subjects: ExamSubject[];
  rooms: ExamRoom[];
  supervisors: ExamSupervisorAssignment[];
  teachers: SupervisorTeacherOption[];
  replaceAllBeforeImport?: boolean;
  allowClearEmptyRooms?: boolean;
};

export type ParsedSupervisorRoomRow = {
  rowNumbers: number[];
  rawDate: string;
  rawShift: string;
  rawRoomCode: string;
  rawPhysicalRoom: string;
  rawChief: string;
  rawAssistant: string;
  rawHall: string;
  matchedRoom: ExamRoom | null;
  matchedSlot: ExamSlot | null;
  matchedSubject: ExamSubject | null;
  chiefTeacher: SupervisorTeacherOption | null;
  assistantTeacher: SupervisorTeacherOption | null;
  hallTeacher: SupervisorTeacherOption | null;
  status: "valid" | "unchanged" | "error";
  errors: string[];
  warnings: string[];
};

export type ExamSupervisorParseResult = {
  sheetName: string;
  format: "by_room" | "by_assignment";
  rows: ParsedSupervisorRoomRow[];
  validCount: number;
  unchangedCount: number;
  errorCount: number;
};

const FONT_NAME = "Arial";

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

function textValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value).trim();
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value).trim();
}

export function normalizeLookupKey(value: unknown): string {
  return textValue(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]/g, "");
}

function isEmptyPlaceholder(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/^[-—–_]+$/.test(trimmed)) return true;
  const norm = normalizeLookupKey(trimmed);
  return norm === "khong" || norm === "khongco" || norm === "chuaxep" || norm === "chuaphancong" || norm === "none";
}

function parseExcelDate(value: unknown): string {
  if (value == null || value === "") return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 20000 && value < 90000) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
    }
  }
  const str = textValue(value);
  if (!str) return "";
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(str);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
  }
  const dmyMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(str);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, "0")}-${dmyMatch[1].padStart(2, "0")}`;
  }
  return str;
}

function parseShiftNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 20) {
    return value;
  }
  const str = textValue(value);
  if (!str) return null;
  const direct = /^\d{1,2}$/.exec(str);
  if (direct) return Number(direct[0]);
  const match = /(?:ca|shift|s)\s*0?(\d{1,2})/i.exec(
    str.normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
  );
  if (match) return Number(match[1]);
  return null;
}

function parseRole(value: unknown): "chief" | "assistant" | "hall" | null {
  const norm = normalizeLookupKey(value);
  if (!norm) return null;
  if (
    norm.includes("hanhlang") ||
    norm === "hl" ||
    norm === "hall" ||
    norm.includes("giamsat")
  ) {
    return "hall";
  }
  if (
    norm.includes("giamthi2") ||
    norm === "gt2" ||
    norm === "assistant" ||
    norm.includes("phu") ||
    norm.includes("coithi2") ||
    norm === "2"
  ) {
    return "assistant";
  }
  if (
    norm.includes("giamthi1") ||
    norm === "gt1" ||
    norm === "chief" ||
    norm.includes("chinh") ||
    norm.includes("coithi1") ||
    norm === "1"
  ) {
    return "chief";
  }
  return null;
}

function teacherCodeOf(t: SupervisorTeacherOption): string {
  return textValue(t.teacherCode || t.code);
}

function teacherNameOf(t: SupervisorTeacherOption): string {
  return textValue(t.fullName) || teacherCodeOf(t) || t.id;
}

export function formatTeacherDisplay(t: SupervisorTeacherOption): string {
  const name = teacherNameOf(t);
  const code = teacherCodeOf(t);
  return code ? `${name} (${code})` : name;
}

function matchTeacher(
  raw: string,
  teachers: SupervisorTeacherOption[],
): { teacher: SupervisorTeacherOption | null; error?: string } {
  if (isEmptyPlaceholder(raw)) return { teacher: null };
  const trimmed = raw.trim();
  const normRaw = normalizeLookupKey(trimmed);

  // 1. Exact ID match
  const byId = teachers.find((t) => t.id === trimmed);
  if (byId) return { teacher: byId };

  // 2. Extract code inside parentheses, e.g. "Nguyễn Văn A (GV001)"
  const parenMatch = /\(([^()]+)\)\s*$/.exec(trimmed);
  if (parenMatch) {
    const innerCode = normalizeLookupKey(parenMatch[1]);
    const namePart = normalizeLookupKey(trimmed.slice(0, parenMatch.index));
    const codeMatches = teachers.filter((t) => {
      const code = normalizeLookupKey(teacherCodeOf(t));
      return code && code === innerCode;
    });
    if (codeMatches.length === 1) return { teacher: codeMatches[0] };
    if (codeMatches.length > 1 && namePart) {
      const exact = codeMatches.find((t) => normalizeLookupKey(teacherNameOf(t)) === namePart);
      if (exact) return { teacher: exact };
    }
  }

  // 3. Extract leading or trailing code separated by "-" or "–", e.g. "GV001 - Nguyễn Văn A"
  const dashParts = trimmed.split(/\s*[-–|]\s*/).map((p) => p.trim()).filter(Boolean);
  if (dashParts.length >= 2) {
    for (const part of dashParts) {
      const partNorm = normalizeLookupKey(part);
      const codeMatches = teachers.filter((t) => {
        const code = normalizeLookupKey(teacherCodeOf(t));
        return code && code === partNorm;
      });
      if (codeMatches.length === 1) return { teacher: codeMatches[0] };
    }
  }

  // 4. Exact normalized teacherCode match
  const exactCode = teachers.filter((t) => {
    const code = normalizeLookupKey(teacherCodeOf(t));
    return code && code === normRaw;
  });
  if (exactCode.length === 1) return { teacher: exactCode[0] };

  // 5. Exact normalized fullName match
  const exactName = teachers.filter((t) => normalizeLookupKey(teacherNameOf(t)) === normRaw);
  if (exactName.length === 1) return { teacher: exactName[0] };
  if (exactName.length > 1) {
    const codes = exactName.map((t) => teacherCodeOf(t) || t.id).join(", ");
    return {
      teacher: null,
      error: `Có ${exactName.length} giáo viên trùng tên "${trimmed}". Vui lòng ghi kèm Mã GV (${codes}).`,
    };
  }

  // 6. Match against formatted "fullName (code)" or "code fullName"
  const byCombined = teachers.filter((t) => {
    const nameCode = normalizeLookupKey(`${teacherNameOf(t)}${teacherCodeOf(t)}`);
    const codeName = normalizeLookupKey(`${teacherCodeOf(t)}${teacherNameOf(t)}`);
    return (nameCode && nameCode === normRaw) || (codeName && codeName === normRaw);
  });
  if (byCombined.length === 1) return { teacher: byCombined[0] };

  return {
    teacher: null,
    error: `Không tìm thấy giáo viên "${trimmed}" trong danh sách GV đang hoạt động.`,
  };
}

function matchRoom(
  params: {
    rawDate: string;
    rawShift: string;
    rawRoomCode: string;
    rawPhysicalRoom: string;
  },
  rooms: ExamRoom[],
  slotsById: Map<string, ExamSlot>,
): { room: ExamRoom | null; slot: ExamSlot | null; error?: string } {
  const parsedDate = parseExcelDate(params.rawDate);
  const parsedShift = parseShiftNumber(params.rawShift);
  const normCode = normalizeLookupKey(params.rawRoomCode);
  const normPhys = normalizeLookupKey(params.rawPhysicalRoom);

  if (!normCode && !normPhys) {
    return { room: null, slot: null, error: "Thiếu Mã phòng thi hoặc tên Phòng học." };
  }

  const roomMatchesName = (r: ExamRoom): boolean => {
    const rCode = normalizeLookupKey(r.roomCode);
    const rPhys = normalizeLookupKey(r.physicalRoomName);
    const rLabel = normalizeLookupKey(`${r.roomCode}${r.physicalRoomName}`);
    if (normCode) {
      if (r.id === params.rawRoomCode.trim()) return true;
      if (rCode && rCode === normCode) return true;
      if (!normPhys && rPhys && rPhys === normCode) return true;
      if (rLabel && rLabel === normCode) return true;
      // Handle "P01 (Phòng 101)" format
      const beforeParen = normalizeLookupKey(params.rawRoomCode.split("(")[0]);
      if (beforeParen && (rCode === beforeParen || rPhys === beforeParen)) return true;
    }
    if (normPhys) {
      if (rPhys && rPhys === normPhys) return true;
      if (!normCode && rCode && rCode === normPhys) return true;
    }
    return false;
  };

  let candidates = rooms.filter(roomMatchesName);
  if (candidates.length === 0 && normCode && normPhys) {
    // Relax: match either roomCode or physicalRoomName if one had minor formatting differences
    candidates = rooms.filter((r) => {
      const rCode = normalizeLookupKey(r.roomCode);
      const rPhys = normalizeLookupKey(r.physicalRoomName);
      return (rCode && rCode === normCode) || (rPhys && rPhys === normPhys);
    });
  }

  if (candidates.length === 0) {
    const label = params.rawRoomCode || params.rawPhysicalRoom;
    return { room: null, slot: null, error: `Không tìm thấy phòng thi "${label}" trong đợt thi này.` };
  }

  // Filter by date and/or shift if provided
  if (parsedDate) {
    const byDate = candidates.filter((r) => slotsById.get(r.slotId)?.date === parsedDate);
    if (byDate.length === 0) {
      return {
        room: null,
        slot: null,
        error: `Phòng "${params.rawRoomCode || params.rawPhysicalRoom}" không có lịch thi vào ngày ${parsedDate}.`,
      };
    }
    candidates = byDate;
  }

  if (parsedShift !== null) {
    const byShift = candidates.filter((r) => Number(slotsById.get(r.slotId)?.shiftNumber) === parsedShift);
    if (byShift.length === 0) {
      return {
        room: null,
        slot: null,
        error: `Phòng "${params.rawRoomCode || params.rawPhysicalRoom}" không có ở Ca ${parsedShift}${parsedDate ? ` ngày ${parsedDate}` : ""}.`,
      };
    }
    candidates = byShift;
  }

  if (candidates.length > 1 && normCode && normPhys) {
    const both = candidates.filter(
      (r) =>
        normalizeLookupKey(r.roomCode) === normCode &&
        normalizeLookupKey(r.physicalRoomName) === normPhys,
    );
    if (both.length === 1) candidates = both;
  }

  if (candidates.length === 1) {
    const matched = candidates[0];
    return { room: matched, slot: slotsById.get(matched.slotId) || null };
  }

  return {
    room: null,
    slot: null,
    error: `Phòng "${params.rawRoomCode || params.rawPhysicalRoom}" khớp ${candidates.length} ca thi khác nhau. Vui lòng điền rõ cột Ngày thi và Ca thi.`,
  };
}

type DetectedHeaders = {
  headerRowIdx: number;
  format: "by_room" | "by_assignment";
  colDate: number;
  colShift: number;
  colRoomCode: number;
  colPhysicalRoom: number;
  colChief: number;
  colAssistant: number;
  colHall: number;
  // Format B (row-per-duty)
  colTeacherName: number;
  colTeacherCode: number;
  colRole: number;
};

function detectHeaders(matrix: unknown[][]): DetectedHeaders | null {
  const maxScan = Math.min(matrix.length, 15);
  for (let r = 0; r < maxScan; r++) {
    const row = matrix[r];
    if (!Array.isArray(row) || row.length < 2) continue;
    const norms = row.map((cell) => normalizeLookupKey(cell));

    let colDate = -1;
    let colShift = -1;
    let colRoomCode = -1;
    let colPhysicalRoom = -1;
    let colChief = -1;
    let colAssistant = -1;
    let colHall = -1;
    let colTeacherName = -1;
    let colTeacherCode = -1;
    let colRole = -1;

    norms.forEach((n, idx) => {
      if (!n) return;
      if (colDate === -1 && (n.includes("ngaythi") || n === "ngay" || n === "date")) {
        colDate = idx;
      } else if (colShift === -1 && (n.includes("cathi") || n === "ca" || n === "shift")) {
        colShift = idx;
      } else if (
        colChief === -1 &&
        (n.includes("giamthi1") || n === "gt1" || n.includes("gt1chinh") || n.includes("coithi1") || n === "chief")
      ) {
        colChief = idx;
      } else if (
        colAssistant === -1 &&
        (n.includes("giamthi2") || n === "gt2" || n.includes("gt2phu") || n.includes("coithi2") || n === "assistant")
      ) {
        colAssistant = idx;
      } else if (
        colHall === -1 &&
        (n.includes("hanhlang") || n === "gthl" || n === "hall" || n.includes("giamsat"))
      ) {
        colHall = idx;
      } else if (
        colRoomCode === -1 &&
        (n.includes("maphong") || n === "phongthi" || n === "roomcode")
      ) {
        colRoomCode = idx;
      } else if (
        colPhysicalRoom === -1 &&
        (n.includes("phonghoc") || n.includes("diadiem") || n === "phong" || n === "physicalroom")
      ) {
        colPhysicalRoom = idx;
      } else if (
        colTeacherCode === -1 &&
        (n === "magv" || n.includes("magiaovien") || n === "teachercode")
      ) {
        colTeacherCode = idx;
      } else if (
        colTeacherName === -1 &&
        (n.includes("hotengiamthi") ||
          n.includes("hotengv") ||
          n.includes("tengiamthi") ||
          n.includes("tengiaovien") ||
          n === "giaovien" ||
          n === "giamthi")
      ) {
        colTeacherName = idx;
      } else if (
        colRole === -1 &&
        (n.includes("vitri") || n.includes("nhiemvu") || n.includes("vaitro") || n === "role")
      ) {
        colRole = idx;
      }
    });

    const hasRoomCol = colRoomCode !== -1 || colPhysicalRoom !== -1;
    if (hasRoomCol && (colChief !== -1 || colAssistant !== -1 || colHall !== -1)) {
      return {
        headerRowIdx: r,
        format: "by_room",
        colDate,
        colShift,
        colRoomCode,
        colPhysicalRoom,
        colChief,
        colAssistant,
        colHall,
        colTeacherName,
        colTeacherCode,
        colRole,
      };
    }

    if (hasRoomCol && (colTeacherName !== -1 || colTeacherCode !== -1) && colRole !== -1) {
      return {
        headerRowIdx: r,
        format: "by_assignment",
        colDate,
        colShift,
        colRoomCode,
        colPhysicalRoom,
        colChief,
        colAssistant,
        colHall,
        colTeacherName,
        colTeacherCode,
        colRole,
      };
    }
  }
  return null;
}

export function parseExamSupervisorWorkbookBuffer(
  buffer: ArrayBuffer,
  ctx: ExamSupervisorParseContext,
): ExamSupervisorParseResult {
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) {
    throw new Error("File Excel không có sheet dữ liệu nào.");
  }

  // Prefer sheet named Phan_Cong_Giam_Thi or containing "giam_thi" / "phan_cong"
  const preferredOrder = [...sheetNames].sort((a, b) => {
    const score = (name: string) => {
      const n = normalizeLookupKey(name);
      if (n.includes("phanconggiamthi") || n.includes("giamthi")) return 0;
      if (n.includes("huongdan") || n.includes("danhsachgiaovien") || n.includes("thamkhao")) return 2;
      return 1;
    };
    return score(a) - score(b);
  });

  let chosenSheet = "";
  let chosenMatrix: unknown[][] = [];
  let headers: DetectedHeaders | null = null;

  for (const name of preferredOrder) {
    const ws = workbook.Sheets[name];
    if (!ws) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: "",
      blankrows: false,
    });
    const detected = detectHeaders(matrix);
    if (detected) {
      chosenSheet = name;
      chosenMatrix = matrix;
      headers = detected;
      break;
    }
  }

  if (!headers) {
    throw new Error(
      "Không nhận diện được cột dữ liệu phân công giám thị. Vui lòng dùng file mẫu (.xlsx) với các cột: Mã phòng thi (hoặc Phòng học), Giám thị 1, Giám thị 2, Giám thị hành lang — hoặc sheet Phan_Cong_Giam_Thi xuất từ hệ thống.",
    );
  }

  const activeTeachers = ctx.teachers.filter(
    (t) => t.isActive !== false && t.status !== "inactive" && t.status !== "archived",
  );
  const slotsById = new Map(ctx.slots.map((s) => [s.id, s]));
  const subjectsById = new Map(ctx.subjects.map((s) => [s.id, s]));

  // Map existing supervisors by room
  const existingByRoom = new Map<
    string,
    {
      chief?: ExamSupervisorAssignment;
      assistant?: ExamSupervisorAssignment;
      hall?: ExamSupervisorAssignment;
      hasPayrollRecorded: boolean;
    }
  >();
  for (const sup of ctx.supervisors) {
    if (sup.isActive === false) continue;
    const entry = existingByRoom.get(sup.examRoomId) || { hasPayrollRecorded: false };
    if (sup.role === "chief") entry.chief = sup;
    else if (sup.role === "assistant") entry.assistant = sup;
    else if (sup.role === "hall") entry.hall = sup;
    if (sup.payrollRecorded) entry.hasPayrollRecorded = true;
    existingByRoom.set(sup.examRoomId, entry);
  }

  const cellAt = (row: unknown[], col: number): unknown => (col >= 0 && col < row.length ? row[col] : "");
  const rows: ParsedSupervisorRoomRow[] = [];

  if (headers.format === "by_room") {
    for (let r = headers.headerRowIdx + 1; r < chosenMatrix.length; r++) {
      const rawRow = chosenMatrix[r];
      if (!Array.isArray(rawRow)) continue;

      const rawDate = parseExcelDate(cellAt(rawRow, headers.colDate));
      const rawShift = textValue(cellAt(rawRow, headers.colShift));
      const rawRoomCode = textValue(cellAt(rawRow, headers.colRoomCode));
      const rawPhysicalRoom = textValue(cellAt(rawRow, headers.colPhysicalRoom));
      const rawChief = textValue(cellAt(rawRow, headers.colChief));
      const rawAssistant = textValue(cellAt(rawRow, headers.colAssistant));
      const rawHall = textValue(cellAt(rawRow, headers.colHall));

      // Skip completely blank rows
      if (!rawDate && !rawShift && !rawRoomCode && !rawPhysicalRoom && !rawChief && !rawAssistant && !rawHall) {
        continue;
      }

      const errors: string[] = [];
      const warnings: string[] = [];

      const roomMatch = matchRoom({ rawDate, rawShift, rawRoomCode, rawPhysicalRoom }, ctx.rooms, slotsById);
      if (roomMatch.error) errors.push(roomMatch.error);

      const chiefMatch = matchTeacher(rawChief, activeTeachers);
      if (chiefMatch.error) errors.push(`GT 1: ${chiefMatch.error}`);

      const assistantMatch = matchTeacher(rawAssistant, activeTeachers);
      if (assistantMatch.error) errors.push(`GT 2: ${assistantMatch.error}`);

      const hallMatch = matchTeacher(rawHall, activeTeachers);
      if (hallMatch.error) errors.push(`Hành lang: ${hallMatch.error}`);

      // If all supervisor columns are empty and user does NOT allow clearing empty rooms, skip silently unless room already mismatched
      const allSupEmpty =
        isEmptyPlaceholder(rawChief) && isEmptyPlaceholder(rawAssistant) && isEmptyPlaceholder(rawHall);
      if (allSupEmpty && !ctx.allowClearEmptyRooms && !roomMatch.error) {
        // Still record as unchanged if room has no supervisors; otherwise mark unchanged with warning
        const existing = roomMatch.room ? existingByRoom.get(roomMatch.room.id) : undefined;
        const hasAnyExisting = Boolean(existing?.chief || existing?.assistant || existing?.hall);
        rows.push({
          rowNumbers: [r + 1],
          rawDate: rawDate || roomMatch.slot?.date || "",
          rawShift: rawShift || (roomMatch.slot ? `Ca ${roomMatch.slot.shiftNumber}` : ""),
          rawRoomCode: rawRoomCode || roomMatch.room?.roomCode || "",
          rawPhysicalRoom: rawPhysicalRoom || roomMatch.room?.physicalRoomName || "",
          rawChief,
          rawAssistant,
          rawHall,
          matchedRoom: roomMatch.room,
          matchedSlot: roomMatch.slot,
          matchedSubject: roomMatch.room ? subjectsById.get(roomMatch.room.examSubjectId) || null : null,
          chiefTeacher: null,
          assistantTeacher: null,
          hallTeacher: null,
          status: "unchanged",
          errors: [],
          warnings: hasAnyExisting
            ? ["Các ô giám thị đang để trống — bỏ qua (bật tùy chọn xóa phòng trống nếu muốn xóa giám thị phòng này)."]
            : ["Chưa điền giám thị cho phòng này."],
        });
        continue;
      }

      rows.push({
        rowNumbers: [r + 1],
        rawDate: rawDate || roomMatch.slot?.date || "",
        rawShift: rawShift || (roomMatch.slot ? `Ca ${roomMatch.slot.shiftNumber}` : ""),
        rawRoomCode: rawRoomCode || roomMatch.room?.roomCode || "",
        rawPhysicalRoom: rawPhysicalRoom || roomMatch.room?.physicalRoomName || "",
        rawChief,
        rawAssistant,
        rawHall,
        matchedRoom: roomMatch.room,
        matchedSlot: roomMatch.slot,
        matchedSubject: roomMatch.room ? subjectsById.get(roomMatch.room.examSubjectId) || null : null,
        chiefTeacher: chiefMatch.teacher,
        assistantTeacher: assistantMatch.teacher,
        hallTeacher: hallMatch.teacher,
        status: errors.length > 0 ? "error" : "valid",
        errors,
        warnings,
      });
    }
  } else {
    // Format B: Row-per-duty (compatible with exported Phan_Cong_Giam_Thi sheet)
    const groupedByRoomId = new Map<string, ParsedSupervisorRoomRow>();

    for (let r = headers.headerRowIdx + 1; r < chosenMatrix.length; r++) {
      const rawRow = chosenMatrix[r];
      if (!Array.isArray(rawRow)) continue;

      const rawDate = parseExcelDate(cellAt(rawRow, headers.colDate));
      const rawShift = textValue(cellAt(rawRow, headers.colShift));
      const rawRoomCode = textValue(cellAt(rawRow, headers.colRoomCode));
      const rawPhysicalRoom = textValue(cellAt(rawRow, headers.colPhysicalRoom));
      const rawTeacherName = textValue(cellAt(rawRow, headers.colTeacherName));
      const rawTeacherCode = textValue(cellAt(rawRow, headers.colTeacherCode));
      const rawRole = textValue(cellAt(rawRow, headers.colRole));

      if (!rawDate && !rawShift && !rawRoomCode && !rawPhysicalRoom && !rawTeacherName && !rawTeacherCode) {
        continue;
      }

      const teacherInput =
        rawTeacherName && rawTeacherCode && !isEmptyPlaceholder(rawTeacherCode)
          ? `${rawTeacherName} (${rawTeacherCode})`
          : rawTeacherCode && !isEmptyPlaceholder(rawTeacherCode)
            ? rawTeacherCode
            : rawTeacherName;

      const roomMatch = matchRoom({ rawDate, rawShift, rawRoomCode, rawPhysicalRoom }, ctx.rooms, slotsById);
      const role = parseRole(rawRole);
      const teacherMatch = matchTeacher(teacherInput, activeTeachers);

      if (!roomMatch.room) {
        const rowErrors: string[] = [];
        if (roomMatch.error) rowErrors.push(roomMatch.error);
        if (!role) rowErrors.push(`Không xác định được vị trí phân công "${rawRole}" (chấp nhận: Giám thị 1, Giám thị 2, Hành lang).`);
        if (teacherMatch.error) rowErrors.push(teacherMatch.error);
        rows.push({
          rowNumbers: [r + 1],
          rawDate,
          rawShift,
          rawRoomCode,
          rawPhysicalRoom,
          rawChief: role === "chief" ? teacherInput : "",
          rawAssistant: role === "assistant" ? teacherInput : "",
          rawHall: role === "hall" ? teacherInput : "",
          matchedRoom: null,
          matchedSlot: null,
          matchedSubject: null,
          chiefTeacher: role === "chief" ? teacherMatch.teacher : null,
          assistantTeacher: role === "assistant" ? teacherMatch.teacher : null,
          hallTeacher: role === "hall" ? teacherMatch.teacher : null,
          status: "error",
          errors: rowErrors,
          warnings: [],
        });
        continue;
      }

      let group = groupedByRoomId.get(roomMatch.room.id);
      if (!group) {
        group = {
          rowNumbers: [],
          rawDate: rawDate || roomMatch.slot?.date || "",
          rawShift: rawShift || (roomMatch.slot ? `Ca ${roomMatch.slot.shiftNumber}` : ""),
          rawRoomCode: roomMatch.room.roomCode,
          rawPhysicalRoom: roomMatch.room.physicalRoomName,
          rawChief: "",
          rawAssistant: "",
          rawHall: "",
          matchedRoom: roomMatch.room,
          matchedSlot: roomMatch.slot,
          matchedSubject: subjectsById.get(roomMatch.room.examSubjectId) || null,
          chiefTeacher: null,
          assistantTeacher: null,
          hallTeacher: null,
          status: "valid",
          errors: [],
          warnings: [],
        };
        groupedByRoomId.set(roomMatch.room.id, group);
        rows.push(group);
      }

      group.rowNumbers.push(r + 1);
      if (!role) {
        group.errors.push(`Dòng ${r + 1}: Vị trí "${rawRole}" không hợp lệ (cần Giám thị 1, Giám thị 2 hoặc Hành lang).`);
      } else if (teacherMatch.error) {
        group.errors.push(`Dòng ${r + 1}: ${teacherMatch.error}`);
      } else if (role === "chief") {
        if (group.chiefTeacher && teacherMatch.teacher && group.chiefTeacher.id !== teacherMatch.teacher.id) {
          group.errors.push(`Dòng ${r + 1}: Phòng ${roomMatch.room.roomCode} bị khai báo trùng Giám thị 1.`);
        }
        group.rawChief = teacherInput;
        group.chiefTeacher = teacherMatch.teacher;
      } else if (role === "assistant") {
        if (group.assistantTeacher && teacherMatch.teacher && group.assistantTeacher.id !== teacherMatch.teacher.id) {
          group.errors.push(`Dòng ${r + 1}: Phòng ${roomMatch.room.roomCode} bị khai báo trùng Giám thị 2.`);
        }
        group.rawAssistant = teacherInput;
        group.assistantTeacher = teacherMatch.teacher;
      } else if (role === "hall") {
        if (group.hallTeacher && teacherMatch.teacher && group.hallTeacher.id !== teacherMatch.teacher.id) {
          group.errors.push(`Dòng ${r + 1}: Phòng ${roomMatch.room.roomCode} bị khai báo trùng Giám thị hành lang.`);
        }
        group.rawHall = teacherInput;
        group.hallTeacher = teacherMatch.teacher;
      }
    }
  }

  // Second-pass validation across rooms:
  // 1. Duplicate room rows in file (for by_room)
  // 2. Duplicate teacher within the same room
  // 3. Payroll locked room check
  // 4. Same-slot teacher conflict (within file & against untouched existing rooms)
  // 5. Unchanged detection
  const seenRoomIds = new Map<string, number>();
  const importedRoomIds = new Set<string>();

  for (const row of rows) {
    if (row.matchedRoom) {
      const prevRow = seenRoomIds.get(row.matchedRoom.id);
      if (prevRow !== undefined) {
        row.errors.push(
          `Phòng ${row.matchedRoom.roomCode} (${row.rawDate} ${row.rawShift}) bị lặp lại với dòng ${prevRow}.`,
        );
      } else {
        seenRoomIds.set(row.matchedRoom.id, row.rowNumbers[0]);
      }

      const existing = existingByRoom.get(row.matchedRoom.id);
      if (existing?.hasPayrollRecorded && row.status !== "unchanged") {
        row.errors.push("Phòng này đã có giám thị được chốt lương, không thể ghi đè.");
      }

      if (ctx.session?.status === "locked" || ctx.session?.status === "completed") {
        row.errors.push("Đợt kiểm tra đã khóa hoặc kết thúc, không thể thay đổi giám thị.");
      }

      // Check same teacher across roles in this room
      const ids = [row.chiefTeacher?.id, row.assistantTeacher?.id, row.hallTeacher?.id].filter(Boolean) as string[];
      if (new Set(ids).size < ids.length) {
        row.errors.push("Một giáo viên không thể đảm nhiệm nhiều vị trí trong cùng một phòng thi.");
      }

      if (row.errors.length === 0 && row.status !== "unchanged") {
        importedRoomIds.add(row.matchedRoom.id);
      }
    }
  }

  // Build map of slotId -> teacherId -> roomLabel for untouched existing rooms
  const untouchedSlotOccupancy = new Map<string, Map<string, string>>();
  if (!ctx.replaceAllBeforeImport) {
    for (const sup of ctx.supervisors) {
      if (sup.isActive === false) continue;
      if (importedRoomIds.has(sup.examRoomId)) continue; // will be overwritten by this import
      const room = ctx.rooms.find((r) => r.id === sup.examRoomId);
      const roomLabel = room ? `${room.roomCode} (${room.physicalRoomName})` : sup.examRoomId;
      let slotMap = untouchedSlotOccupancy.get(sup.slotId);
      if (!slotMap) {
        slotMap = new Map();
        untouchedSlotOccupancy.set(sup.slotId, slotMap);
      }
      slotMap.set(sup.teacherId, roomLabel);
    }
  }

  // Check teacher conflicts within the same slot across imported rows and untouched rooms
  const fileSlotOccupancy = new Map<string, Map<string, { roomCode: string; rowNum: number }>>();
  for (const row of rows) {
    if (!row.matchedRoom || row.status === "unchanged") continue;
    const slotId = row.matchedRoom.slotId;
    const assigned = [
      { label: "GT 1", teacher: row.chiefTeacher },
      { label: "GT 2", teacher: row.assistantTeacher },
      { label: "Hành lang", teacher: row.hallTeacher },
    ].filter((x): x is { label: string; teacher: SupervisorTeacherOption } => Boolean(x.teacher));

    let slotFileMap = fileSlotOccupancy.get(slotId);
    if (!slotFileMap) {
      slotFileMap = new Map();
      fileSlotOccupancy.set(slotId, slotFileMap);
    }
    const untouchedMap = untouchedSlotOccupancy.get(slotId);

    for (const { label, teacher } of assigned) {
      const existingInFile = slotFileMap.get(teacher.id);
      if (existingInFile) {
        row.errors.push(
          `${label} (${teacherNameOf(teacher)}) bị trùng ca thi với phòng ${existingInFile.roomCode} ở dòng ${existingInFile.rowNum} trong file.`,
        );
      } else {
        slotFileMap.set(teacher.id, { roomCode: row.matchedRoom.roomCode, rowNum: row.rowNumbers[0] });
      }

      const existingUntouched = untouchedMap?.get(teacher.id);
      if (existingUntouched) {
        row.errors.push(
          `${label} (${teacherNameOf(teacher)}) đang được phân công ở phòng ${existingUntouched} trong cùng ca thi (không có trong file nhập).`,
        );
      }
    }
  }

  // Finalize statuses & detect unchanged rows
  for (const row of rows) {
    if (row.errors.length > 0) {
      row.status = "error";
      continue;
    }
    if (row.status === "unchanged") continue;

    if (row.matchedRoom && !ctx.replaceAllBeforeImport) {
      const existing = existingByRoom.get(row.matchedRoom.id);
      const curChief = existing?.chief?.teacherId || "";
      const curAssistant = existing?.assistant?.teacherId || "";
      const curHall = existing?.hall?.teacherId || "";
      const nextChief = row.chiefTeacher?.id || "";
      const nextAssistant = row.assistantTeacher?.id || "";
      const nextHall = row.hallTeacher?.id || "";

      if (curChief === nextChief && curAssistant === nextAssistant && curHall === nextHall) {
        row.status = "unchanged";
        row.warnings.push("Giám thị giống phân công hiện tại, không cần cập nhật.");
        continue;
      }
    }
    row.status = "valid";
  }

  return {
    sheetName: chosenSheet,
    format: headers.format,
    rows,
    validCount: rows.filter((r) => r.status === "valid").length,
    unchangedCount: rows.filter((r) => r.status === "unchanged").length,
    errorCount: rows.filter((r) => r.status === "error").length,
  };
}

export async function parseExamSupervisorImportFile(
  file: File,
  ctx: ExamSupervisorParseContext,
): Promise<ExamSupervisorParseResult> {
  const buffer = await file.arrayBuffer();
  return parseExamSupervisorWorkbookBuffer(buffer, ctx);
}

export async function buildExamSupervisorTemplateWorkbook(
  params: ExamSupervisorTemplateParams,
): Promise<ExcelJS.Workbook> {
  const { session, slots, subjects, rooms, supervisors, teachers } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Phần mềm Quản lý Giáo viên & Khảo thí THCS";
  wb.created = new Date();
  wb.modified = new Date();

  const slotsById = new Map(slots.map((s) => [s.id, s]));
  const subjectsById = new Map(subjects.map((s) => [s.id, s]));
  const teachersById = new Map(teachers.map((t) => [t.id, t]));

  // --- SHEET 1: PHAN_CONG_GIAM_THI ---
  const ws = wb.addWorksheet("Phan_Cong_Giam_Thi");
  ws.views = [{ state: "frozen", ySplit: 4 }];
  ws.columns = [
    { key: "stt", width: 6 },
    { key: "ngay", width: 14 },
    { key: "ca", width: 12 },
    { key: "khoi", width: 10 },
    { key: "mon", width: 22 },
    { key: "maPhong", width: 15 },
    { key: "phongHoc", width: 20 },
    { key: "gt1", width: 30 },
    { key: "gt2", width: 30 },
    { key: "hl", width: 28 },
  ];

  const r1 = ws.addRow([
    `MẪU NHẬP PHÂN CÔNG GIÁM THỊ — ${session.name.toUpperCase()}`,
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
  r1.height = 28;
  ws.mergeCells("A1:J1");
  ws.getCell("A1").font = { name: FONT_NAME, size: 13, bold: true, color: { argb: "FF0F172A" } };
  ws.getCell("A1").alignment = { vertical: "middle", horizontal: "center" };

  const r2 = ws.addRow([
    "Điền Họ tên hoặc Mã GV (khuyên dùng định dạng: Họ và tên (Mã GV) từ sheet Danh_Sach_Giao_Vien) vào 3 cột Giám thị. Không đổi Mã phòng thi, Ngày thi, Ca thi.",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
  r2.height = 20;
  ws.mergeCells("A2:J2");
  ws.getCell("A2").font = { name: FONT_NAME, size: 10, italic: true, color: { argb: "FF1E40AF" } };
  ws.getCell("A2").alignment = { vertical: "middle", horizontal: "center" };

  ws.addRow([]).height = 6;

  const headers = [
    "STT",
    "Ngày thi",
    "Ca thi",
    "Khối",
    "Môn thi",
    "Mã phòng thi",
    "Phòng học",
    "Giám thị 1 (Chính)",
    "Giám thị 2 (Phụ)",
    "Giám thị hành lang",
  ];
  const headerRow = ws.addRow(headers);
  headerRow.height = 28;
  for (let c = 1; c <= headers.length; c++) {
    const cell = headerRow.getCell(c);
    const isEditable = c >= 8;
    cell.font = {
      name: FONT_NAME,
      size: 10.5,
      bold: true,
      color: { argb: isEditable ? "FF1E3A8A" : "FF0F172A" },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: isEditable ? "FFDBEAFE" : "FFE2E8F0" },
    };
    cell.border = thinBorder;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  }

  const sortedRooms = [...rooms].sort((a, b) => {
    const sA = slotsById.get(a.slotId);
    const sB = slotsById.get(b.slotId);
    return (
      (sA?.date || "").localeCompare(sB?.date || "") ||
      (sA?.shiftNumber || 0) - (sB?.shiftNumber || 0) ||
      a.roomNumber - b.roomNumber
    );
  });

  sortedRooms.forEach((room, idx) => {
    const slot = slotsById.get(room.slotId);
    const sub = subjectsById.get(room.examSubjectId);
    const roomSups = supervisors.filter((s) => s.examRoomId === room.id && s.isActive !== false);
    const formatSup = (role: "chief" | "assistant" | "hall") => {
      const found = roomSups.find((s) => s.role === role);
      if (!found) return "";
      const t = teachersById.get(found.teacherId);
      if (t) return formatTeacherDisplay(t);
      return found.teacherCode ? `${found.teacherName} (${found.teacherCode})` : found.teacherName;
    };

    const row = ws.addRow([
      idx + 1,
      slot?.date || "",
      slot ? `Ca ${slot.shiftNumber}` : "",
      `Khối ${room.gradeLevel}`,
      sub?.subjectName || "",
      room.roomCode,
      room.physicalRoomName,
      formatSup("chief"),
      formatSup("assistant"),
      formatSup("hall"),
    ]);
    row.height = 23;
    const bg = idx % 2 === 0 ? "FFFFFFFF" : "FFF8FAFC";
    for (let c = 1; c <= 10; c++) {
      const cell = row.getCell(c);
      cell.font = {
        name: FONT_NAME,
        size: 10,
        bold: c === 6,
        color: { argb: "FF0F172A" },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: c >= 8 ? "FFFEFCE8" : bg },
      };
      cell.border = thinBorder;
      cell.alignment = {
        vertical: "middle",
        horizontal: c === 5 || c === 7 || c >= 8 ? "left" : "center",
      };
    }
  });

  // --- SHEET 2: DANH_SACH_GIAO_VIEN ---
  const wsTeachers = wb.addWorksheet("Danh_Sach_Giao_Vien");
  wsTeachers.views = [{ state: "frozen", ySplit: 2 }];
  wsTeachers.columns = [
    { key: "stt", width: 6 },
    { key: "maGv", width: 16 },
    { key: "hoTen", width: 28 },
    { key: "copyText", width: 36 },
    { key: "chuyenMon", width: 24 },
  ];

  const tR1 = wsTeachers.addRow(["DANH SÁCH GIÁO VIÊN ĐANG HOẠT ĐỘNG (THAM KHẢO COPY)", "", "", "", ""]);
  tR1.height = 24;
  wsTeachers.mergeCells("A1:E1");
  wsTeachers.getCell("A1").font = { name: FONT_NAME, size: 12, bold: true, color: { argb: "FF0F172A" } };
  wsTeachers.getCell("A1").alignment = { vertical: "middle", horizontal: "center" };

  const tHeaders = ["STT", "Mã GV", "Họ và tên", "Giá trị khuyên dùng (Copy)", "Chuyên môn"];
  const tHeadRow = wsTeachers.addRow(tHeaders);
  tHeadRow.height = 24;
  for (let c = 1; c <= tHeaders.length; c++) {
    const cell = tHeadRow.getCell(c);
    cell.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: "FF0F172A" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    cell.border = thinBorder;
    cell.alignment = { vertical: "middle", horizontal: "center" };
  }

  const activeTeachers = teachers
    .filter((t) => t.isActive !== false && t.status !== "inactive" && t.status !== "archived")
    .sort((a, b) => teacherNameOf(a).localeCompare(teacherNameOf(b), "vi"));

  activeTeachers.forEach((t, idx) => {
    const row = wsTeachers.addRow([
      idx + 1,
      teacherCodeOf(t) || "—",
      teacherNameOf(t),
      formatTeacherDisplay(t),
      textValue(t.specialization) || "—",
    ]);
    row.height = 21;
    for (let c = 1; c <= 5; c++) {
      const cell = row.getCell(c);
      cell.font = { name: FONT_NAME, size: 10, bold: c === 4, color: { argb: "FF0F172A" } };
      cell.border = thinBorder;
      cell.alignment = { vertical: "middle", horizontal: c === 1 || c === 2 ? "center" : "left" };
    }
  });

  // --- SHEET 3: HUONG_DAN ---
  const wsGuide = wb.addWorksheet("Huong_Dan");
  wsGuide.columns = [{ width: 28 }, { width: 90 }];
  const guideRows: Array<[string, string]> = [
    ["HƯỚNG DẪN NHẬP PHÂN CÔNG GIÁM THỊ TỪ EXCEL", ""],
    ["1. Cách điền file mẫu", "Ở sheet Phan_Cong_Giam_Thi, hệ thống đã điền sẵn toàn bộ phòng thi của đợt kiểm tra. Bạn chỉ cần điền giáo viên vào 3 cột màu vàng: Giám thị 1 (Chính), Giám thị 2 (Phụ), Giám thị hành lang."],
    ["2. Cách nhập tên giáo viên", "Có thể nhập: Họ và tên (Mã GV) [khuyên dùng — copy ở cột D sheet Danh_Sach_Giao_Vien], hoặc chỉ Mã GV, hoặc chỉ Họ và tên (nếu không trùng tên)."],
    ["3. Hỗ trợ 2 định dạng file", "Hệ thống tự nhận diện cả file mẫu này (mỗi dòng 1 phòng) VÀ sheet Phan_Cong_Giam_Thi từ file 'Excel Tổng Hợp' đã xuất ra từ phần mềm."],
    ["4. Quy tắc kiểm tra tự động", "Một giáo viên không được coi 2 vị trí trong cùng 1 phòng hoặc coi 2 phòng khác nhau trong cùng 1 ca thi. Phòng đã chốt công lương sẽ được bảo vệ, không bị ghi đè."],
    ["5. Lưu ý khi hoán đổi GV", "Nếu bạn đổi chéo Giám thị giữa 2 phòng trong cùng ca thi, hệ thống sẽ tự động xử lý tránh báo trùng ca giả."],
  ];

  guideRows.forEach(([title, desc], idx) => {
    const row = wsGuide.addRow([title, desc]);
    row.height = idx === 0 ? 28 : 34;
    if (idx === 0) {
      wsGuide.mergeCells("A1:B1");
      wsGuide.getCell("A1").font = { name: FONT_NAME, size: 13, bold: true, color: { argb: "FF1E3A8A" } };
      wsGuide.getCell("A1").alignment = { vertical: "middle", horizontal: "left" };
    } else {
      row.getCell(1).font = { name: FONT_NAME, size: 10.5, bold: true, color: { argb: "FF0F172A" } };
      row.getCell(2).font = { name: FONT_NAME, size: 10.5, color: { argb: "FF334155" } };
      row.getCell(1).alignment = { vertical: "top", horizontal: "left", wrapText: true };
      row.getCell(2).alignment = { vertical: "top", horizontal: "left", wrapText: true };
      row.getCell(1).border = thinBorder;
      row.getCell(2).border = thinBorder;
    }
  });

  return wb;
}

export async function downloadExamSupervisorImportTemplate(params: ExamSupervisorTemplateParams) {
  const wb = await buildExamSupervisorTemplateWorkbook(params);
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safeCode = (params.session.code || "DOT_THI").replace(/[^a-zA-Z0-9_-]/g, "_");
  a.download = `MAU_NHAP_GIAM_THI_${safeCode}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
