import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import type { ScheduleInput } from "@school/shared";
import { teacherDepartmentIds as getTeacherDepartmentIds } from "@/lib/teaching-assignments";

export type CatalogItem = Record<string, unknown> & { id: string };
export type ScheduleItem = Record<string, unknown> & { id: string };

export type ScheduleImportScope = {
  role: string | null | undefined;
  bghSchoolLevel?: string;
  managerDepartmentId?: string;
};

export type ScheduleTemplateInput = {
  schoolName?: string;
  semesterName?: string;
  weekStart?: string;
  classes: CatalogItem[];
  subjects: CatalogItem[];
  teachers: CatalogItem[];
  rooms: CatalogItem[];
  campuses: CatalogItem[];
  departments: CatalogItem[];
  timeSlots: CatalogItem[];
  scope: ScheduleImportScope;
};

export type ScheduleParseContext = {
  semesterId: string;
  weekStart: string;
  semesters: CatalogItem[];
  classes: CatalogItem[];
  subjects: CatalogItem[];
  teachers: CatalogItem[];
  rooms: CatalogItem[];
  campuses: CatalogItem[];
  departments: CatalogItem[];
  timeSlots: CatalogItem[];
  existingWeekSchedules: ScheduleItem[];
  scope: ScheduleImportScope;
};

export type ParsedScheduleImportRow = {
  rowNumber: number;
  rawDay: string;
  rawStartPeriod: string;
  rawEndPeriod: string;
  rawClass: string;
  rawSubject: string;
  rawTeacher: string;
  rawRoom: string;
  note: string;
  dayOfWeek: number | null;
  startPeriod: number | null;
  lastPeriod: number | null; // inclusive
  matchedClass: CatalogItem | null;
  matchedSubject: CatalogItem | null;
  matchedTeacher: CatalogItem | null;
  matchedRoom: CatalogItem | null;
  status: "valid" | "error" | "duplicate";
  errors: string[];
  warnings: string[];
  payload: ScheduleInput | null;
};

export type ScheduleParseResult = {
  sheetName: string;
  rows: ParsedScheduleImportRow[];
  validCount: number;
  errorCount: number;
  duplicateCount: number;
};

const FONT_NAME = "Arial";

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

function textValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
}

function normalizeKey(value: unknown): string {
  return textValue(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]/g, "");
}

function catalogLabel(row: CatalogItem | null | undefined): string {
  if (!row) return "";
  return textValue(row.fullName) || textValue(row.name) || textValue(row.displayName) || textValue(row.code) || row.id;
}

function isActiveRow(row: CatalogItem): boolean {
  return row.isActive !== false && row.status !== "inactive" && row.status !== "archived";
}

function numericGrade(value: unknown): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 9 ? n : 0;
}

function inferGradeFromName(name: unknown): number {
  const str = textValue(name);
  const match = /(?:khối|khoi|lớp|lop|g|cls[_-]\d{4}[_-]g)?\s*0?([1-9])(?:[.\-_a-z/]|\b)/i.exec(str);
  return match ? Number(match[1]) : 0;
}

function schoolLevelForGrade(grade: number): "primary" | "secondary" | "" {
  if (grade >= 1 && grade <= 5) return "primary";
  if (grade >= 6 && grade <= 9) return "secondary";
  return "";
}

function catalogSchoolLevel(row: CatalogItem | null | undefined): "primary" | "secondary" | "" {
  if (!row) return "";
  if (row.schoolLevel === "primary" || row.schoolLevel === "secondary") return row.schoolLevel;
  const g = numericGrade(row.grade ?? row.gradeLevel) || inferGradeFromName(row.name ?? row.code);
  return schoolLevelForGrade(g);
}

function timeSlotSchoolLevel(slot: CatalogItem): "primary" | "secondary" {
  return slot.schoolLevel === "primary" ? "primary" : "secondary";
}

function periodNumber(slot: CatalogItem): number {
  return Number(slot.periodNumber ?? slot.order ?? slot.period ?? 0);
}

function teacherSchoolLevels(teacher: CatalogItem): string[] {
  if (Array.isArray(teacher.schoolLevels)) {
    const levels = teacher.schoolLevels.filter((v): v is string => v === "primary" || v === "secondary");
    if (levels.length > 0) return levels;
  }
  return ["secondary"];
}

function isPhorGdtc(subject: CatalogItem | null | undefined): boolean {
  if (!subject) return false;
  return [normalizeKey(subject.name), normalizeKey(subject.code), normalizeKey(subject.id)].some(
    (n) => n.includes("theduc") || n.includes("gdtc") || n.includes("thechat") || n === "td",
  );
}

function isPlaygroundOrYard(room: CatalogItem | null | undefined): boolean {
  if (!room) return false;
  if (room.roomType === "playground" || room.roomType === "multi_function") return true;
  const norm = normalizeKey(room.name || room.code || "");
  return norm.includes("san") || norm.includes("baitap") || norm.includes("theduc") || norm.includes("thechat") || norm.includes("vandong");
}

function subjectMatchesClass(subject: CatalogItem, schoolClass: CatalogItem): boolean {
  const classGrade = numericGrade(schoolClass.grade ?? schoolClass.gradeLevel) || inferGradeFromName(schoolClass.name ?? schoolClass.code);
  const classLevel = catalogSchoolLevel(schoolClass);
  const subjectGrade = numericGrade(subject.grade ?? subject.gradeLevel);
  const subjectLevel = catalogSchoolLevel(subject);

  if (classGrade && subjectGrade && classGrade !== subjectGrade) return false;
  if (classLevel && subjectLevel && classLevel !== subjectLevel) return false;
  return true;
}

function teacherCanTeachSubjectAtClass(teacher: CatalogItem, subject: CatalogItem, schoolClass: CatalogItem): string | null {
  const classLevel = catalogSchoolLevel(schoolClass);
  if (classLevel && !teacherSchoolLevels(teacher).includes(classLevel)) {
    return classLevel === "primary"
      ? "GV chưa được phân công dạy cấp Tiểu học"
      : "GV chưa được phân công dạy cấp THCS";
  }

  const subjectIds = Array.isArray(teacher.subjectIds) ? teacher.subjectIds.map(String) : [];
  if (!subjectIds.includes(subject.id)) {
    return "GV chưa được phân công dạy môn này";
  }

  const assignments = Array.isArray(teacher.teachingAssignments) ? teacher.teachingAssignments : [];
  if (assignments.length > 0) {
    const assignment = assignments.find(
      (item) => item && typeof item === "object" && String((item as Record<string, unknown>).subjectId ?? "") === subject.id,
    ) as Record<string, unknown> | undefined;
    if (!assignment) {
      return "GV chưa được phân công môn học này";
    }
    const classGrade = numericGrade(schoolClass.grade ?? schoolClass.gradeLevel) || inferGradeFromName(schoolClass.name ?? schoolClass.code);
    if (classGrade) {
      const grades = Array.isArray(assignment.gradeLevels) ? assignment.gradeLevels.map(Number) : [];
      if (grades.length > 0 && !grades.includes(classGrade)) {
        return `GV chưa được phân công dạy môn này ở khối ${classGrade}`;
      }
    }
  }
  return null;
}

function dateOnly(value: unknown): string {
  if (typeof value === "string") return value.slice(0, 10);
  if (value && typeof value === "object" && "toDate" in value && typeof (value as { toDate: () => Date }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
  }
  return "";
}

function parseDayOfWeek(raw: string): number | null {
  const cleaned = normalizeKey(raw);
  if (!cleaned) return null;
  if (/^[2-7]$/.test(cleaned)) return Number(cleaned);
  const match = /^(?:thu|t)([2-7])$/.exec(cleaned);
  if (match) return Number(match[1]);
  if (cleaned === "monday" || cleaned === "mon") return 2;
  if (cleaned === "tuesday" || cleaned === "tue") return 3;
  if (cleaned === "wednesday" || cleaned === "wed") return 4;
  if (cleaned === "thursday" || cleaned === "thu") return 5;
  if (cleaned === "friday" || cleaned === "fri") return 6;
  if (cleaned === "saturday" || cleaned === "sat") return 7;
  return null;
}

function parsePeriod(raw: string): number | null {
  const cleaned = normalizeKey(raw);
  if (!cleaned) return null;
  const match = /^(?:tiet|t)?(\d{1,2})$/.exec(cleaned);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isInteger(num) && num >= 1 && num <= 20 ? num : null;
}

function matchClass(raw: string, classes: CatalogItem[]): CatalogItem | null {
  const norm = normalizeKey(raw);
  if (!norm) return null;
  const stripped = norm.replace(/^lop/, "");
  return (
    classes.find((c) => c.id === raw.trim()) ||
    classes.find((c) => normalizeKey(c.code) === norm || normalizeKey(c.name) === norm) ||
    classes.find((c) => {
      const codeNorm = normalizeKey(c.code).replace(/^lop/, "");
      const nameNorm = normalizeKey(c.name).replace(/^lop/, "");
      return (codeNorm && codeNorm === stripped) || (nameNorm && nameNorm === stripped);
    }) ||
    null
  );
}

function matchSubject(raw: string, subjects: CatalogItem[], matchedClass: CatalogItem | null): CatalogItem | null {
  const norm = normalizeKey(raw);
  if (!norm) return null;

  const exactId = subjects.find((s) => s.id === raw.trim());
  if (exactId) return exactId;

  // Prefer subjects that match the class's grade/level when disambiguating
  const pool = matchedClass ? subjects.filter((s) => subjectMatchesClass(s, matchedClass)) : subjects;

  const findIn = (list: CatalogItem[]) =>
    list.find((s) => normalizeKey(s.code) === norm || normalizeKey(s.name) === norm) ||
    list.find((s) => {
      const nameNorm = normalizeKey(s.name);
      return nameNorm && (nameNorm.startsWith(norm) || norm.startsWith(nameNorm));
    }) ||
    null;

  return findIn(pool) || findIn(subjects);
}

function matchTeacher(raw: string, teachers: CatalogItem[]): CatalogItem | null {
  const norm = normalizeKey(raw);
  if (!norm) return null;
  return (
    teachers.find((t) => t.id === raw.trim()) ||
    teachers.find(
      (t) =>
        normalizeKey(t.code) === norm ||
        normalizeKey(t.teacherCode) === norm ||
        normalizeKey(t.fullName) === norm ||
        normalizeKey(t.name) === norm ||
        normalizeKey(t.email) === norm,
    ) ||
    null
  );
}

function matchRoom(raw: string, rooms: CatalogItem[], preferredCampusId?: string): CatalogItem | null {
  const norm = normalizeKey(raw);
  if (!norm) return null;
  const exactId = rooms.find((r) => r.id === raw.trim());
  if (exactId) return exactId;

  const stripped = norm.replace(/^phong/, "");
  const campusPool = preferredCampusId ? rooms.filter((r) => !r.campusId || r.campusId === preferredCampusId) : rooms;

  const findIn = (list: CatalogItem[]) =>
    list.find((r) => normalizeKey(r.code) === norm || normalizeKey(r.name) === norm) ||
    list.find((r) => {
      const codeNorm = normalizeKey(r.code).replace(/^phong/, "");
      const nameNorm = normalizeKey(r.name).replace(/^phong/, "");
      return (codeNorm && codeNorm === stripped) || (nameNorm && nameNorm === stripped);
    }) ||
    null;

  return findIn(campusPool) || findIn(rooms);
}

function pickDefaultRoomForClass(schoolClass: CatalogItem, rooms: CatalogItem[]): CatalogItem | null {
  const directRoomId = textValue(schoolClass.roomId) || textValue(schoolClass.defaultRoomId) || textValue(schoolClass.homeroomId);
  if (directRoomId) {
    const found = rooms.find((r) => r.id === directRoomId);
    if (found) return found;
  }
  const classNorm = normalizeKey(schoolClass.name || schoolClass.code).replace(/^lop/, "");
  if (!classNorm) return null;
  const campusId = textValue(schoolClass.campusId);
  const pool = campusId ? rooms.filter((r) => !r.campusId || r.campusId === campusId) : rooms;
  return (
    pool.find((r) => {
      const rName = normalizeKey(r.name).replace(/^phong/, "");
      const rCode = normalizeKey(r.code).replace(/^phong/, "");
      return rName === classNorm || rCode === classNorm;
    }) || null
  );
}

function filterByScope<T extends CatalogItem>(
  items: T[],
  kind: "class" | "subject" | "teacher",
  scope: ScheduleImportScope,
): T[] {
  const active = items.filter(isActiveRow);
  if (scope.role === "bgh" && scope.bghSchoolLevel && scope.bghSchoolLevel !== "all") {
    if (kind === "class" || kind === "subject") {
      return active.filter((item) => {
        const lvl = catalogSchoolLevel(item);
        return !lvl || lvl === scope.bghSchoolLevel;
      });
    }
    if (kind === "teacher") {
      return active.filter((item) => teacherSchoolLevels(item).includes(scope.bghSchoolLevel!));
    }
  }
  if (scope.role === "totruong" && scope.managerDepartmentId) {
    if (kind === "subject") {
      return active.filter((item) => !item.departmentId || item.departmentId === scope.managerDepartmentId);
    }
    if (kind === "teacher") {
      return active.filter((item) => getTeacherDepartmentIds(item).includes(scope.managerDepartmentId!));
    }
  }
  return active;
}

/**
 * Build and download a styled `.xlsx` import template with 3 sheets:
 * 1. `Nhap_TKB`: Main input table with 2-3 realistic sample rows from live catalogs.
 * 2. `Huong_Dan`: Clear Vietnamese instructions.
 * 3. `Danh_Muc_Tham_Khao`: Live reference lists of Classes, Subjects, Teachers, Rooms, and TimeSlots.
 */
export async function downloadScheduleImportTemplate(input: ScheduleTemplateInput): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Hệ thống Quản lý Thời khóa biểu";
  wb.created = new Date();

  const scopedClasses = filterByScope(input.classes, "class", input.scope).sort((a, b) =>
    catalogLabel(a).localeCompare(catalogLabel(b), "vi"),
  );
  const scopedSubjects = filterByScope(input.subjects, "subject", input.scope).sort((a, b) =>
    catalogLabel(a).localeCompare(catalogLabel(b), "vi"),
  );
  const scopedTeachers = filterByScope(input.teachers, "teacher", input.scope).sort((a, b) =>
    catalogLabel(a).localeCompare(catalogLabel(b), "vi"),
  );
  const activeRooms = input.rooms.filter(isActiveRow).sort((a, b) =>
    catalogLabel(a).localeCompare(catalogLabel(b), "vi"),
  );
  const activeTimeSlots = input.timeSlots
    .filter((s) => isActiveRow(s) && periodNumber(s) > 0)
    .sort((a, b) => {
      const lvlCmp = timeSlotSchoolLevel(a).localeCompare(timeSlotSchoolLevel(b));
      return lvlCmp !== 0 ? lvlCmp : periodNumber(a) - periodNumber(b);
    });

  // =========================================================================
  // SHEET 1: Nhap_TKB
  // =========================================================================
  const ws = wb.addWorksheet("Nhap_TKB", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  const columns = [
    { header: "Thứ", key: "day", width: 12 },
    { header: "Tiết bắt đầu", key: "startPeriod", width: 15 },
    { header: "Tiết kết thúc", key: "endPeriod", width: 15 },
    { header: "Lớp", key: "className", width: 16 },
    { header: "Môn học", key: "subjectName", width: 26 },
    { header: "Giáo viên", key: "teacherName", width: 28 },
    { header: "Phòng học", key: "roomName", width: 20 },
    { header: "Ghi chú", key: "note", width: 28 },
  ];
  ws.columns = columns;

  const headerRow = ws.getRow(1);
  headerRow.height = 30;
  headerRow.eachCell((cell) => {
    cell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = thinBorder;
  });

  // Build up to 2 valid sample rows from real school catalogs if available
  const sampleRows: Array<Record<string, string | number>> = [];
  for (const cls of scopedClasses) {
    if (sampleRows.length >= 2) break;
    const matchedSubj = scopedSubjects.find((s) => {
      if (!subjectMatchesClass(s, cls)) return false;
      return scopedTeachers.some((t) => teacherCanTeachSubjectAtClass(t, s, cls) === null);
    });
    if (!matchedSubj) continue;
    const matchedTch = scopedTeachers.find((t) => teacherCanTeachSubjectAtClass(t, matchedSubj, cls) === null);
    if (!matchedTch) continue;
    const clsCampusId = textValue(cls.campusId);
    const matchedRm =
      pickDefaultRoomForClass(cls, activeRooms) ||
      activeRooms.find((r) => !clsCampusId || !r.campusId || r.campusId === clsCampusId) ||
      activeRooms[0];

    const idx = sampleRows.length;
    sampleRows.push({
      day: idx === 0 ? 2 : 3,
      startPeriod: idx === 0 ? 1 : 3,
      endPeriod: idx === 0 ? 2 : 3,
      className: catalogLabel(cls),
      subjectName: catalogLabel(matchedSubj),
      teacherName: catalogLabel(matchedTch),
      roomName: matchedRm ? catalogLabel(matchedRm) : "P101",
      note: idx === 0 ? "Ví dụ tiết đôi (Tiết 1-2) - có thể xóa dòng mẫu này" : "Ví dụ tiết đơn - có thể xóa dòng mẫu này",
    });
  }

  if (sampleRows.length === 0) {
    sampleRows.push(
      {
        day: 2,
        startPeriod: 1,
        endPeriod: 2,
        className: "6A1",
        subjectName: "Toán 6",
        teacherName: "Nguyễn Văn A",
        roomName: "P101",
        note: "Dòng mẫu minh họa (xóa trước khi nhập thật)",
      },
      {
        day: 3,
        startPeriod: 3,
        endPeriod: 3,
        className: "6A1",
        subjectName: "Ngữ văn 6",
        teacherName: "Trần Thị B",
        roomName: "P101",
        note: "Dòng mẫu minh họa (xóa trước khi nhập thật)",
      },
    );
  }

  sampleRows.forEach((sample) => {
    const row = ws.addRow(sample);
    row.height = 22;
    row.eachCell((cell, colNumber) => {
      cell.font = { name: FONT_NAME, size: 10, italic: colNumber === 8, color: { argb: colNumber === 8 ? "FF64748B" : "FF0F172A" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
      cell.alignment = {
        vertical: "middle",
        horizontal: colNumber <= 3 ? "center" : "left",
      };
      cell.border = thinBorder;
    });
  });

  // Add 30 formatted empty rows ready for data entry
  for (let i = 0; i < 30; i += 1) {
    const emptyRow = ws.addRow({});
    emptyRow.height = 22;
    for (let col = 1; col <= 8; col += 1) {
      const cell = emptyRow.getCell(col);
      cell.font = { name: FONT_NAME, size: 10, color: { argb: "FF0F172A" } };
      cell.alignment = { vertical: "middle", horizontal: col <= 3 ? "center" : "left" };
      cell.border = thinBorder;
    }
  }

  // Add Excel data validation for Thứ (2..7)
  for (let r = 2; r <= 200; r += 1) {
    ws.getCell(`A${r}`).dataValidation = {
      type: "whole",
      operator: "between",
      allowBlank: true,
      formulae: [2, 7],
      showErrorMessage: true,
      errorTitle: "Thứ không hợp lệ",
      error: "Vui lòng nhập số từ 2 đến 7 (tương ứng Thứ 2 đến Thứ 7).",
    };
  }

  // =========================================================================
  // SHEET 2: Huong_Dan
  // =========================================================================
  const guide = wb.addWorksheet("Huong_Dan");
  guide.columns = [
    { header: "Mục / Cột", key: "col", width: 24 },
    { header: "Bắt buộc", key: "req", width: 14 },
    { header: "Hướng dẫn nhập liệu", key: "desc", width: 78 },
  ];

  const guideTitle = guide.getRow(1);
  guideTitle.height = 28;
  guideTitle.eachCell((cell) => {
    cell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = thinBorder;
  });

  const guideRows = [
    ["Sheet nhập liệu", "Quan trọng", "Nhập dữ liệu vào sheet 'Nhap_TKB'. Không đổi tên các cột ở dòng 1. Nên xóa các dòng mẫu trước khi tải lên."],
    ["Học kỳ & Tuần áp dụng", "Chọn trên web", "Học kỳ và Tuần áp dụng được chọn trực tiếp trong hộp thoại Nhập Excel trên hệ thống (không cần lặp lại trong từng dòng Excel)."],
    ["Thứ", "Bắt buộc", "Nhập số từ 2 đến 7 (2 = Thứ 2, 3 = Thứ 3, ..., 7 = Thứ 7). Hệ thống cũng hiểu định dạng 'Thứ 2', 'T2'."],
    ["Tiết bắt đầu", "Bắt buộc", "Nhập số tiết bắt đầu theo cấu hình khung giờ của cấp học (ví dụ: 1, 2, 3, 4, 5, 6, 7, 8...)."],
    ["Tiết kết thúc", "Không bắt buộc", "Nhập số tiết cuối cùng (bao gồm tiết này). Ví dụ: dạy tiết 1 và tiết 2 thì nhập Tiết bắt đầu = 1, Tiết kết thúc = 2. Nếu để trống sẽ tự hiểu là dạy 1 tiết (= Tiết bắt đầu)."],
    ["Lớp", "Bắt buộc", "Nhập đúng Tên lớp hoặc Mã lớp (xem sheet 'Danh_Muc_Tham_Khao'). Ví dụ: '6A1' hoặc 'Lớp 6A1'."],
    ["Môn học", "Bắt buộc", "Nhập Tên môn hoặc Mã môn (xem sheet 'Danh_Muc_Tham_Khao'). Môn học phải phù hợp cấp học/khối của lớp."],
    ["Giáo viên", "Bắt buộc", "Nhập Họ tên, Mã GV hoặc Email giáo viên (xem sheet 'Danh_Muc_Tham_Khao'). Giáo viên phải được phân công dạy môn và khối của lớp."],
    ["Phòng học", "Khuyến nghị", "Nhập Tên phòng hoặc Mã phòng thuộc cùng cơ sở với lớp. Nếu để trống, hệ thống sẽ thử tự lấy phòng mặc định của lớp (nếu lớp có gắn phòng)."],
    ["Ghi chú", "Không bắt buộc", "Chỉ dùng để ghi chú nội bộ trên file Excel, hệ thống không lưu trường này."],
    ["Ghép lớp Thể dục (GDTC)", "Lưu ý", "Môn Thể dục / GDTC cho phép tối đa 2 lớp ghép cùng 1 giáo viên và cùng sân tập trong cùng khung giờ."],
  ];

  guideRows.forEach(([col, req, desc]) => {
    const r = guide.addRow({ col, req, desc });
    r.height = 28;
    r.eachCell((cell, colNumber) => {
      cell.font = { name: FONT_NAME, size: 10, bold: colNumber === 1, color: { argb: "FF0F172A" } };
      cell.alignment = { vertical: "middle", horizontal: colNumber === 2 ? "center" : "left", wrapText: true };
      cell.border = thinBorder;
    });
  });

  // =========================================================================
  // SHEET 3: Danh_Muc_Tham_Khao
  // =========================================================================
  const ref = wb.addWorksheet("Danh_Muc_Tham_Khao", {
    views: [{ state: "frozen", ySplit: 2 }],
  });

  ref.columns = [
    { width: 16 }, // A: Lớp
    { width: 12 }, // B: Cấp lớp
    { width: 4 },  // C: spacer
    { width: 26 }, // D: Môn học
    { width: 14 }, // E: Mã môn
    { width: 12 }, // F: Khối/Cấp
    { width: 4 },  // G: spacer
    { width: 26 }, // H: Giáo viên
    { width: 14 }, // I: Mã GV
    { width: 32 }, // J: Môn được phân công
    { width: 4 },  // K: spacer
    { width: 20 }, // L: Phòng học
    { width: 14 }, // M: Mã phòng
    { width: 18 }, // N: Cơ sở
    { width: 4 },  // O: spacer
    { width: 12 }, // P: Cấp (Tiết)
    { width: 10 }, // Q: Tiết
    { width: 16 }, // R: Giờ học
  ];

  const metaLine = `DANH MỤC THAM KHẢO HỆ THỐNG${input.schoolName ? ` — ${input.schoolName.toUpperCase()}` : ""}${
    input.semesterName ? ` · ${input.semesterName}` : ""
  } (Copy đúng tên hoặc mã sang sheet Nhap_TKB)`;
  ref.mergeCells("A1:R1");
  const titleCell = ref.getCell("A1");
  titleCell.value = metaLine;
  titleCell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: "FF1E3A8A" } };
  titleCell.alignment = { vertical: "middle", horizontal: "left" };
  ref.getRow(1).height = 26;

  const subHeaders: Array<[string, string, string]> = [
    ["A2", "Tên lớp", "FF1D4ED8"],
    ["B2", "Cấp / Khối", "FF1D4ED8"],
    ["D2", "Tên môn học", "FF0F766E"],
    ["E2", "Mã môn", "FF0F766E"],
    ["F2", "Khối / Cấp", "FF0F766E"],
    ["H2", "Họ tên giáo viên", "FF6D28D9"],
    ["I2", "Mã GV", "FF6D28D9"],
    ["J2", "Môn phân công", "FF6D28D9"],
    ["L2", "Tên phòng học", "FFB45309"],
    ["M2", "Mã phòng", "FFB45309"],
    ["N2", "Cơ sở", "FFB45309"],
    ["P2", "Cấp học", "FF334155"],
    ["Q2", "Tiết", "FF334155"],
    ["R2", "Khung giờ", "FF334155"],
  ];

  ref.getRow(2).height = 24;
  for (const [addr, label, bg] of subHeaders) {
    const cell = ref.getCell(addr);
    cell.value = label;
    cell.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = thinBorder;
  }

  const subjectMap = new Map(input.subjects.map((s) => [s.id, catalogLabel(s)]));
  const campusMap = new Map(input.campuses.map((c) => [c.id, catalogLabel(c)]));

  const maxLen = Math.max(
    scopedClasses.length,
    scopedSubjects.length,
    scopedTeachers.length,
    activeRooms.length,
    activeTimeSlots.length,
  );

  for (let i = 0; i < maxLen; i += 1) {
    const rowIdx = i + 3;
    const r = ref.getRow(rowIdx);
    r.height = 20;

    const cls = scopedClasses[i];
    if (cls) {
      const grade = numericGrade(cls.grade ?? cls.gradeLevel) || inferGradeFromName(cls.name ?? cls.code);
      const lvl = catalogSchoolLevel(cls);
      const lvlText = lvl === "primary" ? "Tiểu học" : lvl === "secondary" ? "THCS" : "";
      r.getCell("A").value = catalogLabel(cls);
      r.getCell("B").value = grade ? `Khối ${grade}${lvlText ? ` (${lvlText})` : ""}` : lvlText;
      [r.getCell("A"), r.getCell("B")].forEach((c) => {
        c.font = { name: FONT_NAME, size: 10 };
        c.border = thinBorder;
      });
    }

    const subj = scopedSubjects[i];
    if (subj) {
      const grade = numericGrade(subj.grade ?? subj.gradeLevel);
      const lvl = catalogSchoolLevel(subj);
      const lvlText = lvl === "primary" ? "Tiểu học" : lvl === "secondary" ? "THCS" : "";
      r.getCell("D").value = catalogLabel(subj);
      r.getCell("E").value = textValue(subj.code);
      r.getCell("F").value = grade ? `Khối ${grade}` : lvlText || "Chung";
      [r.getCell("D"), r.getCell("E"), r.getCell("F")].forEach((c) => {
        c.font = { name: FONT_NAME, size: 10 };
        c.border = thinBorder;
      });
    }

    const tch = scopedTeachers[i];
    if (tch) {
      const subjNames = Array.isArray(tch.subjectIds)
        ? tch.subjectIds
            .map((id) => subjectMap.get(String(id)) || "")
            .filter(Boolean)
            .join(", ")
        : "";
      r.getCell("H").value = catalogLabel(tch);
      r.getCell("I").value = textValue(tch.code) || textValue(tch.teacherCode);
      r.getCell("J").value = subjNames;
      [r.getCell("H"), r.getCell("I"), r.getCell("J")].forEach((c) => {
        c.font = { name: FONT_NAME, size: 10 };
        c.border = thinBorder;
      });
    }

    const rm = activeRooms[i];
    if (rm) {
      r.getCell("L").value = catalogLabel(rm);
      r.getCell("M").value = textValue(rm.code);
      r.getCell("N").value = campusMap.get(textValue(rm.campusId)) || "";
      [r.getCell("L"), r.getCell("M"), r.getCell("N")].forEach((c) => {
        c.font = { name: FONT_NAME, size: 10 };
        c.border = thinBorder;
      });
    }

    const slot = activeTimeSlots[i];
    if (slot) {
      const lvl = timeSlotSchoolLevel(slot) === "primary" ? "Tiểu học" : "THCS";
      const start = textValue(slot.startTime);
      const end = textValue(slot.endTime);
      r.getCell("P").value = lvl;
      r.getCell("Q").value = periodNumber(slot);
      r.getCell("R").value = start && end ? `${start} - ${end}` : "";
      [r.getCell("P"), r.getCell("Q"), r.getCell("R")].forEach((c) => {
        c.font = { name: FONT_NAME, size: 10 };
        c.alignment = { vertical: "middle", horizontal: "center" };
        c.border = thinBorder;
      });
    }
  }

  // Trigger browser download
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const dateSuffix = input.weekStart ? `_${input.weekStart}` : "";
  link.href = url;
  link.download = `Mau_Import_Thoi_Khoa_Bieu${dateSuffix}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function readCellByAliases(row: Record<string, unknown>, aliases: string[]): string {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const aliasNorm = normalizeKey(alias);
    const found = entries.find(([k]) => normalizeKey(k) === aliasNorm);
    if (found && textValue(found[1])) return textValue(found[1]);
  }
  return "";
}

/**
 * Parse and validate an uploaded `.xlsx` / `.xls` / `.csv` timetable file.
 */
export async function parseScheduleImportFile(
  file: File,
  context: ScheduleParseContext,
): Promise<ScheduleParseResult> {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: "array" });

  const sheetName =
    workbook.SheetNames.find((n) => normalizeKey(n) === "nhaptkb") ||
    workbook.SheetNames.find((n) => !["huongdan", "danhmucthamkhao"].includes(normalizeKey(n))) ||
    workbook.SheetNames[0];

  if (!sheetName) {
    throw new Error("File Excel không có sheet dữ liệu nào.");
  }

  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

  const activeClasses = context.classes.filter(isActiveRow);
  const activeSubjects = context.subjects.filter(isActiveRow);
  const activeTeachers = context.teachers.filter(isActiveRow);
  const activeRooms = context.rooms.filter(isActiveRow);
  const activeCampuses = context.campuses.filter(isActiveRow);
  const activeTimeSlots = context.timeSlots.filter((s) => isActiveRow(s) && periodNumber(s) > 0);

  const selectedSemester = context.semesters.find((s) => s.id === context.semesterId) || null;
  const schoolYearId = textValue(selectedSemester?.schoolYearId);
  const semesterStart = dateOnly(selectedSemester?.startDate);
  const semesterEnd = dateOnly(selectedSemester?.endDate);

  // Track occupied slots (existing week + already-validated rows in this file)
  // Key format: `${day}:${period}` -> array of { classId, teacherId, roomId, isGdtc, isPlayground, source }
  type SlotOccupancy = {
    classId: string;
    teacherId: string;
    roomId: string;
    isGdtc: boolean;
    isPlayground: boolean;
    source: "existing" | "file";
    rowNumber?: number;
  };

  const occupiedMap = new Map<string, SlotOccupancy[]>();
  const addOccupancy = (day: number, startP: number, lastP: number, occ: SlotOccupancy) => {
    for (let p = startP; p <= lastP; p += 1) {
      const key = `${day}:${p}`;
      const list = occupiedMap.get(key) || [];
      list.push(occ);
      occupiedMap.set(key, list);
    }
  };

  for (const sch of context.existingWeekSchedules) {
    if (sch.status === "cancelled") continue;
    const day = Number(sch.dayOfWeek);
    const startP = Number(sch.startPeriod);
    const endP = Number(sch.endPeriod);
    if (!Number.isInteger(day) || !Number.isInteger(startP) || !Number.isInteger(endP) || endP <= startP) continue;
    const subj = context.subjects.find((s) => s.id === textValue(sch.subjectId));
    const rm = context.rooms.find((r) => r.id === textValue(sch.roomId));
    addOccupancy(day, startP, endP - 1, {
      classId: textValue(sch.classId),
      teacherId: textValue(sch.actualTeacherId) || textValue(sch.teacherId),
      roomId: textValue(sch.roomId),
      isGdtc: isPhorGdtc(subj),
      isPlayground: isPlaygroundOrYard(rm),
      source: "existing",
    });
  }

  const parsedRows: ParsedScheduleImportRow[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2; // Row 1 is header
    const rawDay = readCellByAliases(raw, ["Thứ", "Thu", "Day", "DayOfWeek"]);
    const rawStartPeriod = readCellByAliases(raw, ["Tiết bắt đầu", "Tiet bat dau", "Tiết", "Tiet", "StartPeriod"]);
    const rawEndPeriod = readCellByAliases(raw, ["Tiết kết thúc", "Tiet ket thuc", "Tiết cuối", "EndPeriod"]);
    const rawClass = readCellByAliases(raw, ["Lớp", "Lop", "Lớp học", "Class", "ClassName"]);
    const rawSubject = readCellByAliases(raw, ["Môn học", "Mon hoc", "Môn", "Mon", "Subject"]);
    const rawTeacher = readCellByAliases(raw, ["Giáo viên", "Giao vien", "GV", "Teacher"]);
    const rawRoom = readCellByAliases(raw, ["Phòng học", "Phong hoc", "Phòng", "Phong", "Room"]);
    const note = readCellByAliases(raw, ["Ghi chú", "Ghi chu", "Note"]);

    // Completely blank row -> skip
    if (!rawDay && !rawStartPeriod && !rawEndPeriod && !rawClass && !rawSubject && !rawTeacher && !rawRoom) {
      return;
    }

    const errors: string[] = [];
    const warnings: string[] = [];

    if (!selectedSemester) {
      errors.push("Chưa chọn học kỳ hợp lệ.");
    } else {
      if (!schoolYearId) errors.push("Học kỳ chưa liên kết với năm học.");
      if ((semesterStart && context.weekStart < semesterStart) || (semesterEnd && context.weekStart > semesterEnd)) {
        errors.push(`Tuần ${context.weekStart} nằm ngoài thời gian học kỳ.`);
      }
    }

    const dayOfWeek = parseDayOfWeek(rawDay);
    if (!dayOfWeek) errors.push("Thứ không hợp lệ (cần nhập 2 đến 7).");

    const startPeriod = parsePeriod(rawStartPeriod);
    if (!startPeriod) errors.push("Tiết bắt đầu không hợp lệ.");

    const lastPeriod = rawEndPeriod ? parsePeriod(rawEndPeriod) : startPeriod;
    if (rawEndPeriod && !lastPeriod) {
      errors.push("Tiết kết thúc không hợp lệ.");
    } else if (startPeriod && lastPeriod && lastPeriod < startPeriod) {
      errors.push("Tiết kết thúc không được nhỏ hơn tiết bắt đầu.");
    }

    const matchedClass = matchClass(rawClass, activeClasses);
    if (!rawClass) errors.push("Thiếu thông tin Lớp.");
    else if (!matchedClass) errors.push(`Không tìm thấy lớp "${rawClass}".`);

    const matchedSubject = matchSubject(rawSubject, activeSubjects, matchedClass);
    if (!rawSubject) errors.push("Thiếu thông tin Môn học.");
    else if (!matchedSubject) errors.push(`Không tìm thấy môn "${rawSubject}".`);

    const matchedTeacher = matchTeacher(rawTeacher, activeTeachers);
    if (!rawTeacher) errors.push("Thiếu thông tin Giáo viên.");
    else if (!matchedTeacher) errors.push(`Không tìm thấy giáo viên "${rawTeacher}".`);

    const classCampusId = textValue(matchedClass?.campusId);
    let matchedRoom: CatalogItem | null = null;
    if (rawRoom) {
      matchedRoom = matchRoom(rawRoom, activeRooms, classCampusId);
      if (!matchedRoom) errors.push(`Không tìm thấy phòng "${rawRoom}".`);
    } else if (matchedClass) {
      matchedRoom = pickDefaultRoomForClass(matchedClass, activeRooms);
      if (matchedRoom) {
        warnings.push(`Tự chọn phòng ${catalogLabel(matchedRoom)}`);
      } else {
        errors.push("Thiếu Phòng học (lớp chưa có phòng mặc định).");
      }
    } else {
      errors.push("Thiếu thông tin Phòng học.");
    }

    // Derive campusId & departmentId & validate relations
    let campusId = classCampusId || textValue(matchedRoom?.campusId) || activeCampuses[0]?.id || "";
    let departmentId = "";

    if (matchedClass && matchedRoom) {
      const roomCampusId = textValue(matchedRoom.campusId);
      if (classCampusId && roomCampusId && classCampusId !== roomCampusId) {
        errors.push("Phòng học không thuộc cùng cơ sở với lớp.");
      }
      if (!campusId) campusId = roomCampusId || classCampusId;
    }
    if (!campusId) {
      errors.push("Không xác định được cơ sở (campus).");
    }

    if (matchedClass && selectedSemester) {
      const classSemId = textValue(matchedClass.semesterId);
      if (classSemId && classSemId !== selectedSemester.id) {
        errors.push("Lớp học không thuộc học kỳ đã chọn.");
      }
    }

    // Role scope checks
    const classLevel = catalogSchoolLevel(matchedClass);
    if (context.scope.role === "bgh" && context.scope.bghSchoolLevel && context.scope.bghSchoolLevel !== "all") {
      if (classLevel && classLevel !== context.scope.bghSchoolLevel) {
        errors.push(
          `BGH chỉ được nhập lịch cấp ${context.scope.bghSchoolLevel === "primary" ? "Tiểu học" : "THCS"}.`,
        );
      }
    }

    // Check configured time slots for classLevel
    if (matchedClass && startPeriod && lastPeriod && lastPeriod >= startPeriod) {
      const effectiveLevel = classLevel || "secondary";
      const configuredPeriods = new Set(
        activeTimeSlots.filter((s) => timeSlotSchoolLevel(s) === effectiveLevel).map(periodNumber),
      );
      if (configuredPeriods.size > 0) {
        for (let p = startPeriod; p <= lastPeriod; p += 1) {
          if (!configuredPeriods.has(p)) {
            errors.push(`Tiết ${p} chưa cấu hình cho cấp ${effectiveLevel === "primary" ? "Tiểu học" : "THCS"}.`);
            break;
          }
        }
      }
    }

    // Subject & Teacher relation checks
    if (matchedSubject && matchedClass) {
      if (!subjectMatchesClass(matchedSubject, matchedClass)) {
        errors.push("Môn học không phù hợp khối/cấp của lớp.");
      }
    }

    if (matchedTeacher && matchedSubject && matchedClass) {
      const teachIssue = teacherCanTeachSubjectAtClass(matchedTeacher, matchedSubject, matchedClass);
      if (teachIssue) errors.push(teachIssue);

      const teacherDeptIds = getTeacherDepartmentIds(matchedTeacher);
      const subjectDeptId = textValue(matchedSubject.departmentId);
      if (subjectDeptId) {
        if (!teacherDeptIds.includes(subjectDeptId)) {
          errors.push("GV không thuộc tổ chuyên môn của môn học.");
        } else {
          departmentId = subjectDeptId;
        }
      } else {
        departmentId = teacherDeptIds[0] || "";
      }

      if (!departmentId) {
        errors.push("Hồ sơ giáo viên chưa có tổ chuyên môn.");
      } else if (
        context.scope.role === "totruong" &&
        context.scope.managerDepartmentId &&
        departmentId !== context.scope.managerDepartmentId
      ) {
        errors.push("Tổ trưởng chỉ được nhập lịch thuộc tổ chuyên môn phụ trách.");
      }
    }

    // Conflict / Duplicate checks
    let isExistingDuplicate = false;
    if (errors.length === 0 && dayOfWeek && startPeriod && lastPeriod && matchedClass && matchedTeacher && matchedRoom && matchedSubject) {
      const currentGdtc = isPhorGdtc(matchedSubject);
      const currentPlayground = isPlaygroundOrYard(matchedRoom);

      for (let p = startPeriod; p <= lastPeriod; p += 1) {
        const key = `${dayOfWeek}:${p}`;
        const existingList = occupiedMap.get(key) || [];

        const classConflict = existingList.find((o) => o.classId === matchedClass.id);
        if (classConflict) {
          if (classConflict.source === "existing") {
            isExistingDuplicate = true;
            warnings.push(`Lớp đã có lịch ở Thứ ${dayOfWeek} Tiết ${p} trong tuần này.`);
          } else {
            errors.push(`Trùng lịch lớp với dòng ${classConflict.rowNumber} (Thứ ${dayOfWeek}, Tiết ${p}).`);
          }
          break;
        }

        const teacherConflicts = existingList.filter((o) => o.teacherId === matchedTeacher.id);
        if (teacherConflicts.length > 0) {
          const canCombine = currentGdtc && teacherConflicts.every((o) => o.isGdtc) && teacherConflicts.length < 2;
          if (!canCombine) {
            const first = teacherConflicts[0];
            if (first.source === "existing") {
              errors.push(`Trùng lịch giáo viên với lịch đã có (Thứ ${dayOfWeek}, Tiết ${p}).`);
            } else {
              errors.push(`Trùng lịch giáo viên với dòng ${first.rowNumber} (Thứ ${dayOfWeek}, Tiết ${p}).`);
            }
            break;
          }
        }

        const roomConflicts = existingList.filter((o) => o.roomId === matchedRoom.id);
        if (roomConflicts.length > 0) {
          const canCombine =
            currentGdtc &&
            currentPlayground &&
            roomConflicts.every((o) => o.isGdtc && o.isPlayground) &&
            roomConflicts.length < 2;
          if (!canCombine) {
            const first = roomConflicts[0];
            if (first.source === "existing") {
              errors.push(`Trùng phòng học với lịch đã có (Thứ ${dayOfWeek}, Tiết ${p}).`);
            } else {
              errors.push(`Trùng phòng học với dòng ${first.rowNumber} (Thứ ${dayOfWeek}, Tiết ${p}).`);
            }
            break;
          }
        }
      }
    }

    const isAdjunct = textValue(matchedTeacher?.teacherType) === "thinh_giang";
    let status: ParsedScheduleImportRow["status"] = "valid";
    if (errors.length > 0) status = "error";
    else if (isExistingDuplicate) status = "duplicate";

    let payload: ScheduleInput | null = null;
    if (
      status === "valid" &&
      dayOfWeek &&
      startPeriod &&
      lastPeriod &&
      matchedClass &&
      matchedSubject &&
      matchedTeacher &&
      matchedRoom &&
      selectedSemester &&
      departmentId &&
      campusId
    ) {
      payload = {
        teacherId: matchedTeacher.id,
        subjectId: matchedSubject.id,
        classId: matchedClass.id,
        roomId: matchedRoom.id,
        campusId,
        departmentId,
        semesterId: selectedSemester.id,
        schoolYearId,
        weekStart: context.weekStart,
        dayOfWeek,
        startPeriod,
        endPeriod: lastPeriod + 1,
        status: "scheduled",
        cancellationReason: "",
        ...(isAdjunct ? { confirmationDeadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString() } : {}),
      };

      addOccupancy(dayOfWeek, startPeriod, lastPeriod, {
        classId: matchedClass.id,
        teacherId: matchedTeacher.id,
        roomId: matchedRoom.id,
        isGdtc: isPhorGdtc(matchedSubject),
        isPlayground: isPlaygroundOrYard(matchedRoom),
        source: "file",
        rowNumber,
      });
    }

    parsedRows.push({
      rowNumber,
      rawDay,
      rawStartPeriod,
      rawEndPeriod,
      rawClass,
      rawSubject,
      rawTeacher,
      rawRoom,
      note,
      dayOfWeek,
      startPeriod,
      lastPeriod,
      matchedClass,
      matchedSubject,
      matchedTeacher,
      matchedRoom,
      status,
      errors,
      warnings,
      payload,
    });
  });

  return {
    sheetName,
    rows: parsedRows,
    validCount: parsedRows.filter((r) => r.status === "valid").length,
    errorCount: parsedRows.filter((r) => r.status === "error").length,
    duplicateCount: parsedRows.filter((r) => r.status === "duplicate").length,
  };
}
