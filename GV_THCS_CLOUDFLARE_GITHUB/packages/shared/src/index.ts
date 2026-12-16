import { z } from "zod";

export const roles = ["admin", "bgh", "totruong", "giaovien"] as const;
export const teacherTypes = ["co_huu", "thinh_giang"] as const;
export const activityStatuses = ["active", "inactive"] as const;
export const schoolLevels = ["primary", "secondary"] as const;
// Bật thành true khi nhà trường chính thức đưa Cấp 1 vào quy trình thi đua.
export const PRIMARY_DISCIPLINE_ENABLED = false;
export const CURRENT_DISCIPLINE_WEEK = 7;
export const teachingRoles = ["chu_nhiem", "bo_mon", "ca_hai"] as const;
export const bghPositions = ["hieutruong", "phohieutruong"] as const;

export type Role = (typeof roles)[number];
export type TeacherType = (typeof teacherTypes)[number];
export type ActivityStatus = (typeof activityStatuses)[number];
export type SchoolLevel = (typeof schoolLevels)[number];
export type TeachingRole = (typeof teachingRoles)[number];
export type BghPosition = (typeof bghPositions)[number];

export interface AuditFields {
  createdAt?: unknown;
  createdBy: string;
  updatedAt?: unknown;
  updatedBy: string;
  isActive: boolean;
}

export interface AppUser extends AuditFields {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  departmentId?: string;
  teacherId?: string;
  bghPosition?: BghPosition;
  schoolLevel?: SchoolLevel | "all";
}

export const roleSchema = z.enum(roles);
export const teacherTypeSchema = z.enum(teacherTypes);
export const schoolLevelSchema = z.enum(schoolLevels);
export const teachingRoleSchema = z.enum(teachingRoles);
export const bghPositionSchema = z.enum(bghPositions);
export const teachingAssignmentSchema = z.object({
  subjectId: z.string().trim().min(1),
  gradeLevels: z.array(z.number().int().min(1).max(9)).min(1, "Chọn ít nhất một khối").max(9),
});
const optionalText = z.string().trim().max(500).optional().default("");

export const teacherSchema = z.object({
  id: z.string().optional(),
  teacherCode: z.string().trim().max(30).optional().default(""),
  userId: z.string().trim().optional().default(""),
  fullName: z.string().trim().min(2, "Họ tên phải có ít nhất 2 ký tự").max(120),
  email: z.email("Email không hợp lệ"),
  phone: z.string().trim().regex(/^[0-9+ ()-]{8,20}$/, "Số điện thoại không hợp lệ"),
  address: z.string().trim().max(300).optional().default(""),
  dob: z.string().trim().max(30).optional().default(""),
  religion: z.string().trim().max(50).optional().default(""),
  positionTitle: z.string().trim().max(100).optional().default(""),
  bankAccountNumber: z.string().trim().max(50).optional().default(""),
  bankName: z.string().trim().max(100).optional().default(""),
  departmentId: z.string().trim().min(1, "Vui lòng chọn bộ môn"),
  homeroomDepartmentId: z.string().trim().optional().default(""),
  secondaryDepartmentIds: z.array(z.string().trim().min(1)).max(20).optional().default([]),
  subjectIds: z.array(z.string()).min(1, "Chọn ít nhất một môn"),
  schoolLevels: z.array(schoolLevelSchema).min(1, "Chọn ít nhất một cấp học").max(2).default(["secondary"]),
  teachingRole: teachingRoleSchema.default("bo_mon"),
  teachingAssignments: z.array(teachingAssignmentSchema).max(100).default([]),
  specialization: z.string().trim().min(2).max(200),
  degree: z.string().trim().min(2).max(100),
  startDate: z.string().date(),
  teacherType: teacherTypeSchema,
  standardPeriodsPerWeek: z.number().int().min(0).max(60).nullable(),
  ratePerPeriod: z.number().min(0).nullable(),
  campusId: z.string().trim().min(1),
  status: z.enum(activityStatuses),
  avatarUrl: z.url().or(z.literal("")).default(""),
  contract: z.object({ type: optionalText, number: optionalText, expiresAt: z.string().optional().default("") }),
}).superRefine((value, ctx) => {
  if (value.teacherType === "co_huu" && !value.standardPeriodsPerWeek) {
    ctx.addIssue({ code: "custom", path: ["standardPeriodsPerWeek"], message: "Giáo viên cơ hữu cần số tiết chuẩn" });
  }
  if (value.teacherType === "thinh_giang" && !value.ratePerPeriod) {
    ctx.addIssue({ code: "custom", path: ["ratePerPeriod"], message: "Giáo viên thỉnh giảng cần đơn giá" });
  }

  const assignmentSubjectIds = new Set<string>();
  for (const assignment of value.teachingAssignments) {
    if (assignmentSubjectIds.has(assignment.subjectId)) {
      ctx.addIssue({ code: "custom", path: ["teachingAssignments"], message: "Mỗi môn chỉ nên có một dòng phân công khối." });
      continue;
    }
    assignmentSubjectIds.add(assignment.subjectId);
    if (!value.subjectIds.includes(assignment.subjectId)) {
      ctx.addIssue({ code: "custom", path: ["teachingAssignments"], message: "Phân công khối chứa môn chưa được chọn." });
    }
    for (const grade of assignment.gradeLevels) {
      const level = grade <= 5 ? "primary" : "secondary";
      if (!value.schoolLevels.includes(level)) {
        ctx.addIssue({
          code: "custom",
          path: ["teachingAssignments"],
          message: `Khối ${grade} không thuộc cấp học giáo viên đang phụ trách.`,
        });
      }
    }
  }
  for (const subjectId of value.subjectIds) {
    if (!assignmentSubjectIds.has(subjectId)) {
      ctx.addIssue({ code: "custom", path: ["teachingAssignments"], message: "Mỗi môn đã chọn cần có ít nhất một khối giảng dạy." });
    }
  }
});

export type TeacherInput = z.infer<typeof teacherSchema>;
export interface Teacher extends TeacherInput, AuditFields { id: string; averageRating?: number }

export const catalogCollections = ["schoolYears", "departments", "subjects", "classes", "rooms", "campuses", "semesters", "timeSlots"] as const;
export type CatalogCollection = (typeof catalogCollections)[number];
export const catalogSchema = z.object({
  code: z.string().trim().min(1).max(30).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(150),
  schoolYearId: z.string().trim().optional().default(""),
  departmentId: z.string().trim().optional().default(""),
  campusId: z.string().trim().optional().default(""),
  isActive: z.boolean().default(true),
});
export type CatalogInput = z.infer<typeof catalogSchema>;

export const availabilitySchema = z.object({
  teacherId: z.string().min(1),
  teacherType: z.literal("thinh_giang").optional(),
  semesterId: z.string().min(1),
  schoolYearId: z.string().optional().default(""),
  slots: z.array(z.string().regex(/^[2-7]:[1-9][0-9]?$/)).max(100),
  approvedSlots: z.array(z.string().regex(/^[2-7]:[1-9][0-9]?$/)).max(100).optional(),
  status: z.enum(["draft", "submitted"]),
});
export type AvailabilityInput = z.infer<typeof availabilitySchema>;

export const scheduleSchema = z.object({
  id: z.string().optional(),
  teacherId: z.string().min(1),
  subjectId: z.string().min(1),
  classId: z.string().min(1),
  roomId: z.string().min(1),
  campusId: z.string().min(1),
  departmentId: z.string().min(1),
  semesterId: z.string().min(1),
  schoolYearId: z.string().optional().default(""),
  weekStart: z.string().date(),
  dayOfWeek: z.number().int().min(2).max(7),
  startPeriod: z.number().int().min(1).max(20),
  // Chuẩn lưu trữ: endPeriod là mốc sau tiết cuối (tiết 1–2 lưu 1–3).
  periodRangeConvention: z.literal("exclusive").optional(),
  endPeriod: z.number().int().min(2).max(21),
  status: z.enum(["scheduled", "needs_attention", "cancelled"]).default("scheduled"),
  confirmationDeadline: z.string().datetime().nullish(),
  cancellationReason: z.string().trim().max(500).optional().default(""),
}).refine((v) => v.startPeriod < v.endPeriod, { path: ["endPeriod"], message: "Tiết kết thúc phải lớn hơn tiết bắt đầu" });
export type ScheduleInput = z.infer<typeof scheduleSchema>;

export const setUserRoleSchema = z.object({
  uid: z.string().trim().optional(),
  email: z.string().trim().email().optional(),
  role: roleSchema,
  departmentId: z.string().trim().optional(),
  bghPosition: bghPositionSchema.optional(),
  schoolLevel: z.enum(["primary", "secondary", "all"]).optional(),
  teacherId: z.string().trim().nullable().optional(),
}).refine((value) => Boolean(value.uid || value.email), {
  message: "Cần cung cấp UID hoặc email người dùng.",
  path: ["email"],
});
export type SetUserRoleInput = z.infer<typeof setUserRoleSchema>;

export const scheduleResponseSchema = z.object({
  scheduleId: z.string().min(1),
  response: z.enum(["xac_nhan", "tu_choi"]),
  reason: z.preprocess(
    (value) => value == null || value === "" ? undefined : value,
    z.string().trim().max(500).optional(),
  ),
});

export const leaveRequestSchema = z.object({
  teacherId: z.string().min(1),
  scheduleIds: z.array(z.string().min(1)).min(1),
  reason: z.string().trim().min(5).max(1000),
  attachmentPaths: z.array(z.string()).max(5).default([]),
  status: z.enum(["nhap", "cho_duyet"]).default("nhap"),
});

export const substitutionDecisionSchema = z.object({
  scheduleId: z.string().min(1),
  substituteTeacherId: z.string().min(1),
  substituteSubjectId: z.preprocess(
    (value) => value == null || value === "" ? undefined : value,
    z.string().optional(),
  ),
});

export const approveLeaveSchema = z.object({
  leaveRequestId: z.string().min(1),
  decision: z.enum(["da_duyet", "tu_choi"]),
  note: z.preprocess(
    (value) => value == null || value === "" ? undefined : value,
    z.string().trim().max(1000).optional(),
  ),
  /** Legacy compatibility: apply one substitute to every affected schedule. */
  substituteTeacherId: z.preprocess(
    (value) => value == null || value === "" ? undefined : value,
    z.string().optional(),
  ),
  /** Preferred: one substitute decision per affected schedule. */
  substitutions: z.preprocess(
    (value) => value == null ? undefined : value,
    z.array(substitutionDecisionSchema).max(50).optional(),
  ),
}).superRefine((value, ctx) => {
  if (value.decision === "da_duyet" && !value.substituteTeacherId && (!value.substitutions || value.substitutions.length === 0)) {
    ctx.addIssue({ code: "custom", path: ["substitutions"], message: "Cần chọn giáo viên dạy thay trước khi duyệt" });
  }
});
export type ApproveLeaveInput = z.infer<typeof approveLeaveSchema>;

export const payrollSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  schoolYearId: z.string().trim().optional().default(""),
  teachingWeeks: z.number().min(0).max(6).optional(),
});
export const suggestionSchema = z.object({ scheduleId: z.string().min(1) });

export const evaluationSchema = z.object({ id: z.string().optional(), teacherId: z.string().min(1), periodId: z.string().min(1), criteria: z.array(z.object({ name: z.string().trim().min(2).max(100), score: z.number().min(0).max(10), weight: z.number().min(1).max(100) })).min(1).max(20), notes: z.string().trim().max(2000).default(""), status: z.enum(["draft", "published"]) });
export const attendanceSchema = z.object({
  scheduleId: z.string().min(1),
  status: z.enum(["confirmed", "absent", "adjusted"]),
  actualTeacherId: z.string().min(1).optional(),
  periodCount: z.number().int().min(0).max(20).optional(),
  payablePeriods: z.number().int().min(0).max(20).optional(),
  payable: z.boolean().optional(),
  note: z.string().trim().max(500).optional(),
});

export type ScheduleConflictCode =
  | "TEACHER_BUSY" | "CLASS_BUSY" | "ROOM_BUSY" | "OUTSIDE_AVAILABILITY"
  | "OVERLOAD" | "TRAVEL_TIME" | "INACTIVE_RESOURCE" | "INVALID_PERIOD";

export interface SubstituteCandidate {
  teacherId: string;
  teacherName: string;
  score: number;
  reasons: string[];
  weeklyPeriods: number;
  departmentId?: string;
  departmentName?: string;
  primarySubjectId?: string;
  primarySubjectName?: string;
  subjectNames?: string[];
  isSameSubject?: boolean;
}

export function periodsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return aStart < bEnd && bStart < aEnd;
}

export function scheduleResourceSlotKeys(
  input: Pick<ScheduleInput, "semesterId" | "weekStart" | "dayOfWeek" | "startPeriod" | "endPeriod" | "classId" | "roomId">,
  teacherId: string,
) {
  const keys: string[] = [];
  for (let period = input.startPeriod; period < input.endPeriod; period += 1) {
    const base = `${input.semesterId}_${input.weekStart}_${input.dayOfWeek}_${period}`;
    if (teacherId) keys.push(`teacher_${teacherId}_${base}`);
    keys.push(`class_${input.classId}_${base}`, `room_${input.roomId}_${base}`);
  }
  return keys;
}

export function scheduleSlotKeys(input: ScheduleInput) {
  return scheduleResourceSlotKeys(input, input.teacherId);
}
// ==========================================
// LOGIC CHẤM CÔNG & BẢNG LƯƠNG DÙNG CHUNG
// ==========================================
export type PayrollRecord = Record<string, unknown>;
export type PayrollSchoolLevel = "PRIMARY" | "SECONDARY";
export type TeachingAttendanceStatus = "confirmed" | "adjusted" | "absent" | "pending" | "cancelled";

export function finiteNumber(value: unknown, fallback = 0): number {
  if (value === undefined || value === null || value === "") return fallback;
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function id(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function payrollScheduleDate(schedule: PayrollRecord): string {
  if (typeof schedule.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(schedule.date)) return schedule.date;
  const weekStart = id(schedule.weekStart).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return "";
  // Tính ngày bằng UTC để server và trình duyệt không lệch tháng do múi giờ.
  const date = new Date(`${weekStart}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return "";
  date.setUTCDate(date.getUTCDate() + finiteNumber(schedule.dayOfWeek, 2) - 2);
  return date.toISOString().slice(0, 10);
}

export type PeriodRangeConvention = "exclusive" | "inclusive";

export function resolveSchedulePeriodRange(schedule: PayrollRecord) {
  const start = finiteNumber(schedule.startPeriod);
  const rawEnd = finiteNumber(schedule.endPeriod);
  const storedCount = finiteNumber(schedule.periodCount);
  const validStart = Number.isInteger(start) && start > 0;
  const validEnd = Number.isInteger(rawEnd) && rawEnd > 0;
  const validStoredCount = Number.isInteger(storedCount) && storedCount > 0;
  // Lịch hiện tại lưu mốc kết thúc loại trừ: chọn tiết 1–2 => start=1, end=3.
  // Chỉ dùng quy ước bao gồm tiết cuối khi có cờ rõ ràng hoặc số tiết lịch cũ xác nhận.
  // Không thể suy ra ý định nhập tay chỉ từ cặp 1,2; mặc định giữ quy ước hệ thống.
  const convention: PeriodRangeConvention = schedule.periodRangeConvention === "inclusive"
    || (schedule.periodRangeConvention !== "exclusive" && validStart && validEnd
      && validStoredCount && storedCount === rawEnd - start + 1) ? "inclusive" : "exclusive";
  if (validStart && validEnd) {
    const end = rawEnd + (convention === "inclusive" ? 1 : 0);
    const count = Math.max(0, end - start);
    return { start, end, last: count > 0 ? end - 1 : null, count, convention };
  }
  // Không hồi sinh khoảng tiết đảo ngược/thập phân bằng periodCount cũ.
  const malformedRange = (schedule.startPeriod != null && schedule.startPeriod !== "" && !validStart)
    || (schedule.endPeriod != null && schedule.endPeriod !== "" && !validEnd);
  const count = !malformedRange && validStoredCount ? storedCount : 0;
  return { start: validStart ? start : null, end: validStart && count > 0 ? start + count : null,
    last: validStart && count > 0 ? start + count - 1 : null, count, convention };
}

export function scheduledPeriodCount(schedule: PayrollRecord): number {
  return resolveSchedulePeriodRange(schedule).count;
}

export function normalizeSchedulePeriodRange<T extends PayrollRecord>(schedule: T): T {
  const range = resolveSchedulePeriodRange(schedule);
  // Chuẩn hóa bản đọc trong bộ nhớ cho lịch/bảng in; không tự ghi đổi dữ liệu Firestore.
  if (range.count <= 0 || range.start === null || range.end === null) return schedule;
  return { ...schedule, startPeriod: range.start, endPeriod: range.end,
    periodCount: range.count, periodRangeConvention: "exclusive" };
}

// Một hàm cho cả nhãn tiết và số tiết, tránh giao diện ghi 1 tiết nhưng lương tính 0.
export function formatPeriodDisplay(startOrSchedule: unknown, endPeriod?: unknown, metadata: PayrollRecord = {}) {
  const schedule = typeof startOrSchedule === "object" && startOrSchedule !== null
    ? startOrSchedule as PayrollRecord : { ...metadata, startPeriod: startOrSchedule, endPeriod };
  const range = resolveSchedulePeriodRange(schedule);
  const label = range.count > 0 && range.start !== null && range.last !== null
    ? range.start === range.last ? `Tiết ${range.start}` : `Tiết ${range.start}–${range.last}`
    : range.count > 0 ? "Chưa rõ khoảng tiết" : "Khoảng tiết không hợp lệ";
  return { ...range, label, display: `${label} (${range.count} tiết)` };
}

export function payrollSchoolLevel(schedule: PayrollRecord, classDoc?: PayrollRecord): PayrollSchoolLevel {
  for (const level of [schedule.schoolLevel, classDoc?.schoolLevel]) {
    if (level === "primary" || level === "PRIMARY") return "PRIMARY";
    if (level === "secondary" || level === "SECONDARY") return "SECONDARY";
  }
  const grade = finiteNumber(classDoc?.grade ?? classDoc?.gradeLevel);
  if (grade >= 1 && grade <= 5) return "PRIMARY";
  if (grade >= 6 && grade <= 9) return "SECONDARY";
  const match = String(classDoc?.name || classDoc?.code || schedule.className || "").match(/^([1-9])/);
  return match && Number(match[1]) <= 5 ? "PRIMARY" : "SECONDARY";
}

function updateTime(record: PayrollRecord): number {
  const timestamp = record.updatedAt as { toMillis?: () => number; seconds?: number } | undefined;
  if (typeof timestamp?.toMillis === "function") return timestamp.toMillis();
  return finiteNumber(timestamp?.seconds) * 1000;
}

export function indexMonthlyCheckins(checkins: PayrollRecord[], month: string): Map<string, PayrollRecord> {
  const result = new Map<string, PayrollRecord>();
  for (const checkin of checkins) {
    const scheduleId = id(checkin.scheduleId);
    if (!scheduleId || checkin.month !== month || checkin.isActive === false) continue;
    const previous = result.get(scheduleId);
    // Mỗi lịch chỉ có một bản ghi hiệu lực: ưu tiên bản mới nhất, rồi ID chuẩn.
    const comparison = previous ? updateTime(checkin) - updateTime(previous) : 1;
    const canonicalId = `${month}_${scheduleId}`;
    if (!previous || comparison > 0 || (comparison === 0 && (
      checkin.id === canonicalId || (previous.id !== canonicalId && id(checkin.id) > id(previous.id))
    ))) result.set(scheduleId, checkin);
  }
  return result;
}

export interface ResolvedTeachingAttendance {
  originalTeacherId: string;
  effectiveTeacherId: string;
  isSubstituted: boolean;
  originalTeacherAbsent: boolean;
  status: TeachingAttendanceStatus;
  periodCount: number;
  payablePeriods: number;
  schoolLevel: PayrollSchoolLevel;
}

export function resolveTeachingAttendance(
  schedule: PayrollRecord, checkin?: PayrollRecord, classDoc?: PayrollRecord,
): ResolvedTeachingAttendance {
  const originalTeacherId = id(schedule.originalTeacherId) || id(checkin?.originalTeacherId) || id(schedule.teacherId);
  const assignedTeacherId = id(schedule.actualTeacherId) || id(schedule.effectiveTeacherId) || id(schedule.teacherId);
  const recordedTeacherId = id(checkin?.actualTeacherId) || id(checkin?.effectiveTeacherId) || id(checkin?.teacherId);
  let effectiveTeacherId = recordedTeacherId || assignedTeacherId;
  const scheduledPeriods = scheduledPeriodCount(schedule);
  const periodCount = Math.max(0, finiteNumber(checkin?.periodCount, scheduledPeriods));
  const rawStatus = checkin ? checkin.status : (schedule.attendanceStatus ?? schedule.status);
  let status: TeachingAttendanceStatus = "pending";
  if (rawStatus === "confirmed" || rawStatus === "adjusted" || rawStatus === "absent") status = rawStatus;
  // Lịch hủy/vắng luôn chặn trả tiền, kể cả còn bản chấm công cũ đã xác nhận.
  if (schedule.status === "absent" || schedule.attendanceStatus === "absent") status = "absent";
  if (schedule.status === "cancelled" || schedule.isActive === false) status = "cancelled";
  const staleAssignment = checkin && (
    (id(checkin.assignedTeacherId) && id(checkin.assignedTeacherId) !== assignedTeacherId)
    || (rawStatus === "confirmed" && recordedTeacherId && recordedTeacherId !== assignedTeacherId)
    || (recordedTeacherId === originalTeacherId && assignedTeacherId !== originalTeacherId)
  );
  if (staleAssignment) effectiveTeacherId = assignedTeacherId;
  if (status !== "cancelled" && status !== "absent" && (staleAssignment || schedule.teacherUnassigned === true)) status = "pending";
  const payable = (status === "confirmed" || status === "adjusted") && Boolean(effectiveTeacherId);
  return {
    originalTeacherId,
    effectiveTeacherId,
    isSubstituted: Boolean(originalTeacherId && effectiveTeacherId && originalTeacherId !== effectiveTeacherId),
    originalTeacherAbsent: Boolean(originalTeacherId && (
      (effectiveTeacherId && originalTeacherId !== effectiveTeacherId) || status === "absent" || schedule.teacherUnassigned === true)),
    status,
    periodCount: scheduledPeriods,
    payablePeriods: payable ? Math.min(scheduledPeriods, periodCount, Math.max(0, finiteNumber(checkin?.payablePeriods, periodCount))) : 0,
    schoolLevel: payrollSchoolLevel(schedule, classDoc),
  };
}

export function teacherAttendanceTotals(teacherId: string, records: ResolvedTeachingAttendance[]) {
  let primaryActual = 0;
  let secondaryActual = 0;
  let substituteCount = 0;
  let absentCount = 0;
  for (const record of records) {
    if (record.status === "cancelled") continue;
    // Bù–trừ tuyệt đối: chỉ người thực dạy hưởng tiết; người gốc không được cộng lại.
    if (record.effectiveTeacherId === teacherId) {
      if (record.schoolLevel === "PRIMARY") primaryActual += record.payablePeriods;
      else secondaryActual += record.payablePeriods;
      if (record.isSubstituted) substituteCount += record.payablePeriods;
    }
    // Người gốc được ghi nhận vắng khi bàn giao; người thay vắng cũng không hưởng tiền.
    if ((record.originalTeacherId === teacherId && record.originalTeacherAbsent)
      || (record.effectiveTeacherId === teacherId && record.status === "absent")) absentCount += record.periodCount;
  }
  return { primaryActual, secondaryActual, actualPeriods: primaryActual + secondaryActual, substituteCount, absentCount };
}

export function teacherPayrollAmounts(
  teacher: PayrollRecord,
  totals: ReturnType<typeof teacherAttendanceTotals>,
  payroll: PayrollRecord = {},
  settings: PayrollRecord = {},
) {
  const primaryRate = Math.max(0, finiteNumber(payroll.overridePrimaryRate,
    finiteNumber(teacher.primaryRatePerPeriod, finiteNumber(teacher.ratePerPeriod, finiteNumber(settings.primaryDefaultRate, 120000)))));
  const secondaryRate = Math.max(0, finiteNumber(payroll.overrideSecondaryRate,
    finiteNumber(teacher.secondaryRatePerPeriod, finiteNumber(teacher.ratePerPeriod, finiteNumber(settings.secondaryDefaultRate, 150000)))));
  // Có tiết có tiền cho cả cơ hữu và thỉnh giảng. Định mức chỉ dùng để đối chiếu.
  // Không dùng override số tiết hoặc amount cũ để hồi sinh tiết đã vắng/chuyển người.
  const primaryAmount = totals.primaryActual * primaryRate;
  const secondaryAmount = totals.secondaryActual * secondaryRate;
  const adjustmentAmount = finiteNumber(payroll.adjustmentAmount);
  return { primaryRate, secondaryRate, primaryAmount, secondaryAmount, adjustmentAmount,
    totalAmount: primaryAmount + secondaryAmount + adjustmentAmount };
}

export function teacherPayrollStandards(teacher: PayrollRecord, primaryActual: number, secondaryActual: number, weeks = 4) {
  const levels = Array.isArray(teacher.schoolLevels) ? teacher.schoolLevels : [teacher.schoolLevel];
  const both = levels.includes("all") || levels.includes("both")
    || (levels.includes("primary") && levels.includes("secondary")) || (primaryActual > 0 && secondaryActual > 0);
  const primary = levels.includes("primary") || (primaryActual > 0 && secondaryActual === 0);
  let primaryStandard: number | null = null;
  let secondaryStandard: number | null = null;
  if (teacher.teacherType !== "thinh_giang") {
    const weekly = Math.max(0, finiteNumber(teacher.standardPeriodsPerWeek, primary || both ? 20 : 19));
    const standard = Math.round(weekly * weeks * 100) / 100;
    if (both) { primaryStandard = Math.round(standard / 2 * 100) / 100; secondaryStandard = standard - primaryStandard; }
    else if (primary) primaryStandard = standard;
    else secondaryStandard = standard;
  }
  return { primaryStandard, secondaryStandard,
    standardPeriods: primaryStandard === null && secondaryStandard === null ? null : (primaryStandard ?? 0) + (secondaryStandard ?? 0),
    overtimePeriods: (primaryStandard === null ? 0 : Math.max(0, primaryActual - primaryStandard))
      + (secondaryStandard === null ? 0 : Math.max(0, secondaryActual - secondaryStandard)) };
}

export interface PayrollSummaryInput {
  primaryActual: number;
  secondaryActual: number;
  substituteCount: number;
  absentCount: number;
  totalAmount: number;
  pendingPastPeriods?: number;
  status: string;
}

export function summarizePayrollRows(rows: PayrollSummaryInput[]) {
  // KPI và chân bảng cùng cộng các dòng sau lọc, không cộng/trừ lại chỉ số đối soát.
  return rows.reduce((total, row) => {
    total.totalTeachers += 1;
    total.primaryPeriods += row.primaryActual;
    total.secondaryPeriods += row.secondaryActual;
    total.totalPeriods += row.primaryActual + row.secondaryActual;
    total.substitutePeriods += row.substituteCount;
    total.absentPeriods += row.absentCount;
    total.pendingPastPeriods += row.pendingPastPeriods ?? 0;
    total.totalEstimatedPayroll += row.totalAmount;
    if (row.status === "draft" || row.status === "pending_approval") total.pendingApprovalTeachers += 1;
    if (["approved", "locked", "paid"].includes(row.status)) total.approvedTeachers += 1;
    if (row.status === "review_required") total.reviewRequiredTeachers += 1;
    return total;
  }, { totalTeachers: 0, primaryPeriods: 0, secondaryPeriods: 0, totalPeriods: 0, substitutePeriods: 0,
    absentPeriods: 0, pendingPastPeriods: 0, totalEstimatedPayroll: 0, pendingApprovalTeachers: 0,
    approvedTeachers: 0, reviewRequiredTeachers: 0 });
}

// ==========================================
// MODULE KỶ LUẬT & THI ĐUA (DISCIPLINE)
// ==========================================

// ============================================================================
// 1. CÁC HẰNG SỐ & ENUM CƠ BẢN
// ============================================================================

export const disciplineCategories = ["ky_luat", "hoc_tap", "ghi_chu"] as const;
export type DisciplineCategory = (typeof disciplineCategories)[number];

export const disciplineCategoryLabels: Record<DisciplineCategory, string> = {
  ky_luat: "Kỷ luật",
  hoc_tap: "Học tập",
  ghi_chu: "Ghi chú",
};

export const disciplineUnitTypes = ["per_student", "per_occurrence", "per_unit"] as const;
export type DisciplineUnitType = (typeof disciplineUnitTypes)[number];

export const disciplineUnitTypeLabels: Record<DisciplineUnitType, string> = {
  per_student: "/ mỗi bạn",
  per_occurrence: "/ lần",
  per_unit: "/ cái",
};

export const disciplineEntryStatuses = ["pending", "approved", "returned", "rejected", "voided"] as const;
export type DisciplineEntryStatus = (typeof disciplineEntryStatuses)[number];

export const disciplineEntryStatusLabels: Record<DisciplineEntryStatus, string> = {
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  returned: "Trả lại",
  rejected: "Từ chối",
  voided: "Đã hủy",
};

export const disciplineApprovalStatuses = ["draft", "signed", "locked", "superseded"] as const;
export type DisciplineApprovalStatus = (typeof disciplineApprovalStatuses)[number];

export const disciplineApprovalStatusLabels: Record<DisciplineApprovalStatus, string> = {
  draft: "Bản nháp",
  signed: "Đã ký xác nhận",
  locked: "Đã khóa sổ",
  superseded: "Đã thay thế",
};

export const DEFAULT_WEEKLY_BASE_SCORE = 600;

export const disciplineRoleTypes = [
  "discipline_committee",
  "competition_committee",
  "discipline_head",
  "competition_head",
  "discipline_and_competition_head",
] as const;
export type DisciplineRoleType = (typeof disciplineRoleTypes)[number];

export const disciplineRoleTypeLabels: Record<DisciplineRoleType, string> = {
  discipline_committee: "Ban Kỷ luật (Ghi nhận vi phạm)",
  competition_committee: "Ban Thi đua (Duyệt & Tổng kết)",
  discipline_head: "Trưởng ban Kỷ luật (Cài đặt & Quản trị kỷ luật)",
  competition_head: "Trưởng ban Thi đua (Cài đặt & Quản trị thi đua)",
  discipline_and_competition_head: "Trưởng ban Kỷ luật & Thi đua (Toàn quyền điều hành)",
};

export const disciplineAppealStatuses = ["pending", "approved", "rejected"] as const;
export type DisciplineAppealStatus = (typeof disciplineAppealStatuses)[number];

export const studentStatuses = ["studying", "transferred", "graduated", "suspended"] as const;
export type StudentStatus = (typeof studentStatuses)[number];

// ============================================================================
// 2. SCHEMA & TYPES: HỌC SINH (STUDENT)
// ============================================================================

export const studentSchema = z.object({
  id: z.string().optional(),
  studentCode: z.string().trim().min(1, "Mã học sinh không được để trống").max(30).transform((v) => v.toUpperCase()),
  fullName: z.string().trim().min(2, "Họ tên phải có ít nhất 2 ký tự").max(120),
  classId: z.string().trim().min(1, "Vui lòng chọn lớp"),
  className: z.string().trim().min(1, "Tên lớp không được để trống"),
  schoolYearId: z.string().trim().min(1, "Vui lòng chọn năm học"),
  gender: z.enum(["male", "female"]),
  dateOfBirth: z.string().date().optional().or(z.literal("")),
  status: z.enum(studentStatuses).default("studying"),
  parentPhone: z.string().trim().regex(/^[0-9+ ()-]{8,20}$/, "Số điện thoại không hợp lệ").optional().or(z.literal("")),
  parentName: z.string().trim().max(120).optional().default(""),
});

export type StudentInput = z.infer<typeof studentSchema>;
export interface Student extends StudentInput {
  id: string;
  createdAt?: unknown;
  createdBy: string;
  updatedAt?: unknown;
  updatedBy: string;
  isActive: boolean;
}

// ============================================================================
// 3. SCHEMA & TYPES: TIÊU CHÍ THI ĐUA (DISCIPLINE CRITERION)
// ============================================================================

export const disciplineCriterionSchema = z.object({
  id: z.string().optional(),
  code: z.string().trim().min(1, "Mã tiêu chí không được để trống").max(30).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2, "Tên tiêu chí phải có ít nhất 2 ký tự").max(250),
  category: z.enum(disciplineCategories),
  unitType: z.enum(disciplineUnitTypes),
  type: z.enum(["minus", "plus"]),
  defaultPoints: z.number().int(),
  displayUnitText: z.string().trim().max(50),
  scope: z.enum(["student", "class", "both"]).default("both"),
  applicableGrades: z.array(z.number().int().min(1).max(9)).default([6, 7, 8, 9]),
  description: z.string().trim().max(500).optional().default(""),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

export type DisciplineCriterionInput = z.infer<typeof disciplineCriterionSchema>;
export type DisciplineCriterionRawInput = z.input<typeof disciplineCriterionSchema>;
export interface DisciplineCriterion extends DisciplineCriterionInput {
  id: string;
  createdAt?: unknown;
  createdBy: string;
  updatedAt?: unknown;
  updatedBy: string;
}

// ============================================================================
// 4. DANH MỤC 33 TIÊU CHÍ THI ĐUA CHUẨN CỦA TRƯỜNG (SEED DATA)
// ============================================================================

export type DefaultDisciplineCriterion = Omit<DisciplineCriterionRawInput, "id">;

export const DEFAULT_DISCIPLINE_CRITERIA: DefaultDisciplineCriterion[] = [

  // --- NHÓM 1: KỶ LUẬT (19 tiêu chí) ---
  {
    code: "KL-01",
    name: "Đồng phục (áo, quần, giày – đen, cặp)",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -5,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 1,
    isActive: true,
  },
  {
    code: "KL-02",
    name: "Nói chuyện, làm việc riêng trong lớp",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -5,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 2,
    isActive: true,
  },
  {
    code: "KL-03",
    name: "Ra ngoài quá 2 lần/buổi",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -5,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 3,
    isActive: true,
  },
  {
    code: "KL-04",
    name: "Ồn ào khi không có thầy cô",
    category: "ky_luat",
    unitType: "per_occurrence",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ lần",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 4,
    isActive: true,
  },
  {
    code: "KL-05",
    name: "Đi lấy nước ngoài giờ quy định",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -5,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 5,
    isActive: true,
  },
  {
    code: "KL-06",
    name: "Đi trễ",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -20,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 6,
    isActive: true,
  },
  {
    code: "KL-07",
    name: "Xếp hàng chậm và nói chuyện",
    category: "ky_luat",
    unitType: "per_occurrence",
    type: "minus",
    defaultPoints: -20,
    displayUnitText: "/ lần",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 7,
    isActive: true,
  },
  {
    code: "KL-08",
    name: "Đổi chỗ",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -5,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 8,
    isActive: true,
  },
  {
    code: "KL-09",
    name: "Di chuyển lên cầu thang: ồn ào trên đường di chuyển từ cầu thang về lớp",
    category: "ky_luat",
    unitType: "per_occurrence",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ lần",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 9,
    isActive: true,
  },
  {
    code: "KL-10",
    name: "Chửi thề",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -20,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 10,
    isActive: true,
  },
  {
    code: "KL-11",
    name: "Trốn học – cúp tiết",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -30,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 11,
    isActive: true,
  },
  {
    code: "KL-12",
    name: "Hành vi không lịch sự",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 12,
    isActive: true,
  },
  {
    code: "KL-13",
    name: "Vi phạm kỷ luật nặng như: đánh nhau, hút thuốc, ăn cắp",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -50,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 13,
    isActive: true,
  },
  {
    code: "KL-14",
    name: "Thiệt hại tài sản nhà trường",
    category: "ky_luat",
    unitType: "per_occurrence",
    type: "minus",
    defaultPoints: -30,
    displayUnitText: "/ lần",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 14,
    isActive: true,
  },
  {
    code: "KL-15",
    name: "Tụ tập trước cổng trường",
    category: "ky_luat",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 15,
    isActive: true,
  },
  {
    code: "KL-16",
    name: "Không cất đồ chơi",
    category: "ky_luat",
    unitType: "per_occurrence",
    type: "minus",
    defaultPoints: -50,
    displayUnitText: "/ lần",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 16,
    isActive: true,
  },
  {
    code: "KL-17",
    name: "Làm bẩn lớp, vứt rác",
    category: "ky_luat",
    unitType: "per_occurrence",
    type: "minus",
    defaultPoints: -5,
    displayUnitText: "/ lần",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 17,
    isActive: true,
  },
  {
    code: "KL-18",
    name: "Xếp dép lộn xộn",
    category: "ky_luat",
    unitType: "per_occurrence",
    type: "minus",
    defaultPoints: -5,
    displayUnitText: "/ lần",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 18,
    isActive: true,
  },
  {
    code: "KL-19",
    name: "Không tắt đèn quạt khi ra ngoài",
    category: "ky_luat",
    unitType: "per_unit",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ cái",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 19,
    isActive: true,
  },

  // --- NHÓM 2: HỌC TẬP (11 tiêu chí) ---
  {
    code: "HT-01",
    name: "Không chép bài/không mang sách, vở,...",
    category: "hoc_tap",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6],
    displayOrder: 20,
    isActive: true,
  },
  {
    code: "HT-02",
    name: "Không chép bài/không mang sách, vở, không làm bài, thuộc bài,....",
    category: "hoc_tap",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [7, 8, 9],
    displayOrder: 21,
    isActive: true,
  },
  {
    code: "HT-03",
    name: "Chưa chuẩn bị lớp",
    category: "hoc_tap",
    unitType: "per_occurrence",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ lần",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 22,
    isActive: true,
  },
  {
    code: "HT-04",
    name: "Sử dụng tài liệu khi làm bài kiểm tra",
    category: "hoc_tap",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -50,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 23,
    isActive: true,
  },
  {
    code: "HT-05",
    name: "Chép bài của nhau",
    category: "hoc_tap",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -5,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 24,
    isActive: true,
  },
  {
    code: "HT-06",
    name: "Hành lang có rác",
    category: "hoc_tap",
    unitType: "per_occurrence",
    type: "minus",
    defaultPoints: -5,
    displayUnitText: "/ lần",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 25,
    isActive: true,
  },
  {
    code: "HT-07",
    name: "Không thuộc bài/không làm bài",
    category: "hoc_tap",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 26,
    isActive: true,
  },
  {
    code: "HT-08",
    name: "Vô lễ với thầy cô",
    category: "hoc_tap",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -50,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 27,
    isActive: true,
  },
  {
    code: "HT-09",
    name: "Bị phạt ra khỏi lớp",
    category: "hoc_tap",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 28,
    isActive: true,
  },
  {
    code: "HT-10",
    name: "Điểm dưới 5",
    category: "hoc_tap",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 29,
    isActive: true,
  },
  {
    code: "HT-11",
    name: "Điểm tốt (8, 9, 10, điểm cộng trong sổ đầu bài)",
    category: "hoc_tap",
    unitType: "per_occurrence",
    type: "plus",
    defaultPoints: 10,
    displayUnitText: "/ lượt",
    scope: "both",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 30,
    isActive: true,
  },

  // --- NHÓM 3: GHI CHÚ / NỀ NẾP KHÁC (3 tiêu chí) ---
  {
    code: "GC-01",
    name: "Số buổi vắng ít nhất",
    category: "ghi_chu",
    unitType: "per_occurrence",
    type: "plus",
    defaultPoints: 20,
    displayUnitText: "/ tuần",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 31,
    isActive: true,
  },
  {
    code: "GC-02",
    name: "Nghỉ học không phép",
    category: "ghi_chu",
    unitType: "per_student",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ mỗi bạn",
    scope: "student",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 32,
    isActive: true,
  },
  {
    code: "GC-03",
    name: "GV không ký tên hoặc không chấm điểm tiết dạy",
    category: "ghi_chu",
    unitType: "per_occurrence",
    type: "minus",
    defaultPoints: -10,
    displayUnitText: "/ tiết",
    scope: "class",
    applicableGrades: [6, 7, 8, 9],
    displayOrder: 33,
    isActive: true,
  },
];

// ============================================================================
// 5. SCHEMA & TYPES: PHÂN CÔNG NHIỆM VỤ (ASSIGNMENT)
// ============================================================================

export const disciplineAssignmentSchema = z.object({
  id: z.string().optional(),
  userUid: z.string().trim().min(1, "UID người dùng không được để trống"),
  userEmail: z.string().trim().email("Email không hợp lệ"),
  userFullName: z.string().trim().min(2, "Họ tên không được để trống"),
  roleType: z.enum(disciplineRoleTypes),
  assignedClassIds: z.array(z.string().trim()).default([]), // rỗng = toàn trường
  schoolYearId: z.string().trim().min(1, "Năm học không được để trống"),
  isSaoDo: z.boolean().optional(),
  studentClassId: z.string().trim().optional().nullable(),
  studentClassName: z.string().trim().optional(),
  isActive: z.boolean().default(true),
});

export type DisciplineAssignmentInput = z.infer<typeof disciplineAssignmentSchema>;
export interface DisciplineAssignment extends DisciplineAssignmentInput {
  id: string;
  assignedByUid: string;
  assignedByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// ============================================================================
// 5.1. SCHEMA & TYPES: QUẢN LÝ TÀI KHOẢN SAO ĐỎ (ĐỘI CÁN SỰ SAO ĐỎ)
// ============================================================================

const nullishString = (schema: z.ZodString) =>
  z.preprocess(
    (value) => (value === null || value === "" ? undefined : value),
    schema.optional(),
  );

export const createSaoDoAccountSchema = z.object({
  fullName: z.string().trim().min(2, "Họ và tên học sinh phải có ít nhất 2 ký tự").max(120),
  username: z
    .string()
    .trim()
    .min(3, "Tên đăng nhập phải có ít nhất 3 ký tự")
    .max(50)
    .regex(/^[a-zA-Z0-9._@-]+$/, "Tên đăng nhập chỉ gồm chữ cái không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang"),
  password: nullishString(z.string().min(6, "Mật khẩu phải có ít nhất 6 ký tự").max(128)),
  studentClassId: nullishString(z.string().trim()),
  studentClassName: nullishString(z.string().trim()),
  assignedClassIds: z.array(z.string().trim()).default([]),
  schoolYearId: z.string().trim().min(1, "Năm học không được để trống"),
  schoolLevel: schoolLevelSchema.default("secondary"),
  note: nullishString(z.string().trim().max(500)),
});
export type CreateSaoDoAccountInput = z.infer<typeof createSaoDoAccountSchema>;

export const updateSaoDoAccountSchema = z.object({
  uid: z.string().trim().min(1, "UID không được để trống"),
  fullName: z.string().trim().min(2, "Họ và tên phải có ít nhất 2 ký tự").max(120).optional(),
  studentClassId: nullishString(z.string().trim()),
  studentClassName: nullishString(z.string().trim()),
  assignedClassIds: z.array(z.string().trim()),
  schoolYearId: z.string().trim().min(1, "Năm học không được để trống"),
  schoolLevel: schoolLevelSchema.optional(),
  isActive: z.boolean().optional(),
  note: nullishString(z.string().trim().max(500)),
});
export type UpdateSaoDoAccountInput = z.infer<typeof updateSaoDoAccountSchema>;

export const resetSaoDoPasswordSchema = z.object({
  uid: z.string().trim().min(1, "UID không được để trống"),
  password: z.string().min(6, "Mật khẩu phải có ít nhất 6 ký tự").max(128).optional(),
});
export type ResetSaoDoPasswordInput = z.infer<typeof resetSaoDoPasswordSchema>;

export const deleteSaoDoAccountSchema = z.object({
  uid: z.string().trim().min(1, "UID không được để trống"),
});
export type DeleteSaoDoAccountInput = z.infer<typeof deleteSaoDoAccountSchema>;

// Bổ sung Yêu cầu 1: Phân công người tổng kết ký xác nhận theo từng lớp và từng tuần
export const disciplineWeeklySignerAssignmentSchema = z.object({
  id: z.string().optional(), // `${weekId}_${classId}`
  weekId: z.string().trim().min(1, "Tuần thi đua không được để trống"),
  weekNumber: z.number().int().min(1).max(52),
  classId: z.string().trim().min(1, "Lớp học không được để trống"),
  className: z.string().trim().min(1),
  schoolYearId: z.string().trim().min(1),
  assignedSignerUid: z.string().trim().min(1, "UID người ký không được để trống"),
  assignedSignerName: z.string().trim().min(2, "Tên người ký không được để trống"),
  assignedSignerEmail: z.string().trim().email("Email không hợp lệ"),
  notes: z.string().trim().max(500).optional().default(""),
  isActive: z.boolean().default(true),
});

export type DisciplineWeeklySignerAssignmentInput = z.infer<typeof disciplineWeeklySignerAssignmentSchema>;
export interface DisciplineWeeklySignerAssignment extends DisciplineWeeklySignerAssignmentInput {
  id: string;
  assignedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// ============================================================================
// 6. SCHEMA & TYPES: PHIẾU GHI NHẬN VI PHẠM (DISCIPLINE ENTRY)
// ============================================================================

export const disciplineEntrySchema = z.object({
  id: z.string().optional(),
  weekId: z.string().trim().min(1, "Vui lòng chọn tuần"),
  schoolYearId: z.string().trim().min(1, "Vui lòng chọn năm học"),
  classId: z.string().trim().min(1, "Vui lòng chọn lớp"),
  className: z.string().trim().min(1),
  criterionId: z.string().trim().min(1, "Vui lòng chọn tiêu chí"),
  criterionCode: z.string().trim().min(1),
  criterionName: z.string().trim().min(1),
  category: z.enum(disciplineCategories),
  unitType: z.enum(disciplineUnitTypes),
  unitPoints: z.number().int(),
  quantity: z.number().int().min(1, "Số lượng/số lần phải lớn hơn hoặc bằng 1").default(1),
  timesPerStudent: z.number().int().min(1).default(1),
  studentCount: z.number().int().min(0).default(0),
  totalPoints: z.number().int(),
  scope: z.enum(["student", "class"]),
  studentIds: z.array(z.string().trim()).default([]),
  studentNamesText: z.string().trim().default(""),
  occurredDate: z.string().date("Ngày vi phạm không đúng định dạng YYYY-MM-DD"),
  period: z.number().int().min(1).max(10).optional(),
  note: z.string().trim().max(1000).optional().default(""),
  attachmentUrls: z.array(z.string()).max(10).default([]),
  status: z.enum(disciplineEntryStatuses).default("pending"),
  reportedByUid: z.string().trim().min(1),
  reportedByName: z.string().trim().min(1),
  reporterRole: z.enum(["discipline_committee", "competition_committee", "teacher", "admin"]),
  reviewedByUid: z.string().trim().optional(),
  reviewedByName: z.string().trim().optional(),
  reviewedAt: z.unknown().optional(),
  reviewNote: z.string().trim().max(500).optional().default(""),
});

export type DisciplineEntryInput = z.infer<typeof disciplineEntrySchema>;
export interface DisciplineEntry extends DisciplineEntryInput {
  id: string;
  createdAt?: unknown;
  createdBy: string;
  updatedAt?: unknown;
  updatedBy: string;
}

// Bổ sung Yêu cầu 2: Ràng buộc duyệt - Chặn người ghi nhận tự duyệt phiếu của chính mình
export const reviewDisciplineEntrySchema = z.object({
  entryId: z.string().trim().min(1, "Mã phiếu vi phạm không được để trống"),
  decision: z.enum(["approved", "returned", "rejected"]),
  reviewerUid: z.string().trim().min(1, "UID người duyệt không được để trống"),
  reviewerName: z.string().trim().min(1, "Tên người duyệt không được để trống"),
  reportedByUid: z.string().trim().min(1, "UID người lập phiếu không được để trống"),
  reviewNote: z.string().trim().max(500).optional().default(""),
}).superRefine((data, ctx) => {
  if (data.reviewerUid === data.reportedByUid) {
    ctx.addIssue({
      code: "custom",
      path: ["reviewerUid"],
      message: "Người ghi nhận không được phép tự duyệt phiếu vi phạm của chính mình (No Self-Approval).",
    });
  }
});

export type ReviewDisciplineEntryInput = z.infer<typeof reviewDisciplineEntrySchema>;

// Helper kiểm tra thẩm quyền duyệt
export function canReviewDisciplineEntry(reportedByUid: string, reviewerUid: string): boolean {
  if (!reportedByUid || !reviewerUid) return false;
  return reportedByUid !== reviewerUid;
}

// ============================================================================
// 7. SCHEMA & TYPES: KHIẾU NẠI CỦA GVCN (APPEAL)
// ============================================================================

export const disciplineAppealSchema = z.object({
  id: z.string().optional(),
  entryId: z.string().trim().min(1, "Vui lòng chọn phiếu vi phạm khiếu nại"),
  classId: z.string().trim().min(1),
  className: z.string().trim().min(1),
  teacherId: z.string().trim().min(1),
  teacherName: z.string().trim().min(2),
  reason: z.string().trim().min(5, "Lý do khiếu nại phải có ít nhất 5 ký tự").max(1000),
  evidenceUrls: z.array(z.string()).max(5).default([]),
  status: z.enum(disciplineAppealStatuses).default("pending"),
  resolutionNote: z.string().trim().max(500).optional().default(""),
  resolvedByUid: z.string().trim().optional(),
  resolvedByName: z.string().trim().optional(),
  resolvedAt: z.unknown().optional(),
});

export type DisciplineAppealInput = z.infer<typeof disciplineAppealSchema>;
export interface DisciplineAppeal extends DisciplineAppealInput {
  id: string;
  createdAt?: unknown;
  createdBy: string;
  updatedAt?: unknown;
  updatedBy: string;
}

// ============================================================================
// 8. SCHEMA & TYPES: BẢN SNAPSHOT & KÝ XÁC NHẬN (WEEKLY APPROVAL & SIGNATURE)
// ============================================================================

export const disciplineWeeklySnapshotCriteriaRowSchema = z.object({
  criterionId: z.string(),
  criterionCode: z.string(),
  criterionName: z.string(),
  category: z.enum(disciplineCategories),
  unitType: z.enum(disciplineUnitTypes),
  unitPoints: z.number().int(),
  quantity: z.number().int().min(0),
  totalPoints: z.number().int(),
  studentNamesText: z.string(),
});

export type DisciplineWeeklySnapshotCriteriaRow = z.infer<typeof disciplineWeeklySnapshotCriteriaRowSchema>;

export const disciplineWeeklySnapshotSchema = z.object({
  weekId: z.string().trim().min(1),
  weekNumber: z.number().int().min(1).max(52),
  classId: z.string().trim().min(1),
  className: z.string().trim().min(1),
  schoolYearId: z.string().trim().min(1),
  basePoints: z.literal(DEFAULT_WEEKLY_BASE_SCORE).default(DEFAULT_WEEKLY_BASE_SCORE),
  totalPlus: z.number().int().min(0).default(0),
  totalMinus: z.number().int().min(0).default(0), // Lưu giá trị dương tuyệt đối
  finalScore: z.number().int(),
  approvedEntryIds: z.array(z.string()).default([]),
  criteriaRows: z.array(disciplineWeeklySnapshotCriteriaRowSchema).default([]),
  pendingEntriesCount: z.number().int().default(0),
  unresolvedAppealsCount: z.number().int().default(0),
});

export type DisciplineWeeklySnapshot = z.infer<typeof disciplineWeeklySnapshotSchema>;

export const disciplineWeeklyApprovalSchema = z.object({
  id: z.string(), // `${weekId}_${classId}_v${version}`
  weekId: z.string().trim().min(1),
  classId: z.string().trim().min(1),
  className: z.string().trim().min(1),
  schoolYearId: z.string().trim().min(1),
  version: z.number().int().min(1).default(1),
  status: z.enum(disciplineApprovalStatuses).default("draft"),
  snapshot: disciplineWeeklySnapshotSchema,
  contentHashSha256: z.string().trim().length(64, "Mã băm SHA-256 phải đúng 64 ký tự hex"),
  signerUid: z.string().trim().min(1),
  signerName: z.string().trim().min(1),
  signerEmail: z.string().trim().email(),
  signedAt: z.unknown().optional(),
  lockedByUid: z.string().trim().optional(),
  lockedByName: z.string().trim().optional(),
  lockedAt: z.unknown().optional(),
  supersededById: z.string().trim().optional(),
  reopenReason: z.string().trim().max(1000).optional(),
  createdAt: z.unknown().optional(),
});

export type DisciplineWeeklyApproval = z.infer<typeof disciplineWeeklyApprovalSchema>;

// ============================================================================
// 9. SCHEMA & TYPES: NHẬT KÝ KIỂM TOÁN (AUDIT TRAIL)
// ============================================================================

export const disciplineAuditActionSchema = z.enum([
  "create_violation",
  "review_violation",
  "sign_weekly_score",
  "lock_week",
  "reopen_week",
  "file_appeal",
  "resolve_appeal",
  "assign_role",
  "export_excel",
]);

export type DisciplineAuditAction = z.infer<typeof disciplineAuditActionSchema>;

export const disciplineAuditEventSchema = z.object({
  id: z.string().optional(),
  actorUid: z.string().trim().min(1),
  actorName: z.string().trim().min(1),
  action: disciplineAuditActionSchema,
  entityType: z.enum(["entry", "weekly_approval", "appeal", "criteria", "student", "assignment"]),
  entityId: z.string().trim().min(1),
  timestamp: z.unknown().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
  beforeHash: z.string().optional(),
  afterHash: z.string().optional(),
  reason: z.string().trim().max(1000).optional(),
});

export type DisciplineAuditEvent = z.infer<typeof disciplineAuditEventSchema>;

// ============================================================================
// 10. PHÂN BIỆT ĐỊNH DẠNG EXCEL (YÊU CẦU 6)
// ============================================================================

export type ExcelExportStatus = "draft" | "official";

export interface ExcelExportMetadata {
  exportType: ExcelExportStatus;
  watermarkText: string;
  isSignedAndLocked: boolean;
  signerName?: string;
  signedAtFormatted?: string;
  versionLabel: string;
  contentHashSha256?: string;
  hashVerificationNote: string;
}

export function getExcelExportMetadata(approval?: DisciplineWeeklyApproval | null): ExcelExportMetadata {
  if (approval && approval.status === "locked") {
    return {
      exportType: "official",
      watermarkText: "BẢN CHÍNH THỨC — ĐÃ KÝ & ĐÃ KHÓA SỔ",
      isSignedAndLocked: true,
      signerName: approval.signerName,
      signedAtFormatted: approval.signedAt ? String(approval.signedAt) : "",
      versionLabel: `Phiên bản v${approval.version}`,
      contentHashSha256: approval.contentHashSha256,
      hashVerificationNote: "Bản chính thức có mã SHA-256 bảo chứng tính toàn vẹn. Đối chiếu trực tiếp với máy chủ.",
    };
  }

  return {
    exportType: "draft",
    watermarkText: "BẢN TẠM TÍNH — CHƯA XÁC NHẬN CHÍNH THỨC",
    isSignedAndLocked: false,
    versionLabel: approval ? `Bản nháp v${approval.version}` : "Bản nháp tạm tính",
    contentHashSha256: approval?.contentHashSha256,
    hashVerificationNote: "Bản tạm tính dùng để đối soát nội bộ. Không có giá trị tổng kết chính thức.",
  };
}

// ============================================================================
// 11. CANONICAL SERIALIZATION & HASHING HELPER (YÊU CẦU 3 & 4)
// ============================================================================

/**
 * Chuẩn hóa đối tượng thành chuỗi JSON duy nhất (Canonical JSON)
 * Sắp xếp toàn bộ keys theo thứ tự alphabet đệ quy để đảm bảo cùng 1 dữ liệu
 * luôn sinh ra chuỗi ký tự giống nhau 100% bất kể thứ tự thuộc tính khi khởi tạo.
 */
export function canonicalJsonStringify(data: unknown): string {
  if (data === null || data === undefined) return "null";
  if (typeof data !== "object") return JSON.stringify(data);

  if (Array.isArray(data)) {
    const serializedElements = data.map((item) => canonicalJsonStringify(item));
    return `[${serializedElements.join(",")}]`;
  }

  const obj = data as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  const serializedEntries = sortedKeys.map((key) => {
    return `${JSON.stringify(key)}:${canonicalJsonStringify(obj[key])}`;
  });

  return `{${serializedEntries.join(",")}}`;
}

/**
 * Tạo mã SHA-256 (64 hex characters) tương thích chuẩn Web Crypto API
 * Hoạt động thống nhất trên Trình duyệt, Cloudflare Workers và Node.js 18+.
 */
export async function computeSha256(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Tạo mã băm SHA-256 từ snapshot tổng kết lớp
 */
export async function computeSnapshotHash(snapshot: DisciplineWeeklySnapshot): Promise<string> {
  const canonicalString = canonicalJsonStringify({
    weekId: snapshot.weekId,
    classId: snapshot.classId,
    schoolYearId: snapshot.schoolYearId,
    basePoints: snapshot.basePoints,
    totalPlus: snapshot.totalPlus,
    totalMinus: snapshot.totalMinus,
    finalScore: snapshot.finalScore,
    approvedEntryIds: [...snapshot.approvedEntryIds].sort(),
    criteriaRows: snapshot.criteriaRows.map((row) => ({
      criterionId: row.criterionId,
      criterionCode: row.criterionCode,
      unitPoints: row.unitPoints,
      quantity: row.quantity,
      totalPoints: row.totalPoints,
      studentNamesText: row.studentNamesText,
    })).sort((a, b) => a.criterionCode.localeCompare(b.criterionCode)),
  });

  return computeSha256(canonicalString);
}

/**
 * Xác minh tính toàn vẹn của snapshot so với mã băm SHA-256 mong đợi
 */
export async function verifySnapshotHash(
  snapshot: DisciplineWeeklySnapshot,
  expectedHash: string,
): Promise<{ isValid: boolean; computedHash: string }> {
  const computedHash = await computeSnapshotHash(snapshot);
  return {
    isValid: computedHash.toLowerCase() === expectedHash.toLowerCase(),
    computedHash,
  };
}

/**
 * Phân định cấp học (primary / secondary) của lớp học hoặc dữ liệu liên quan
 */
export function disciplineSchoolLevel(data: Record<string, unknown>): "primary" | "secondary" {
  if (data.schoolLevel === "primary" || data.schoolLevel === "secondary") {
    return data.schoolLevel as "primary" | "secondary";
  }
  const rawGrade = data.grade ?? data.gradeLevel ?? String(data.name || data.code || "").match(/\d+/)?.[0];
  const grade = Number(rawGrade);
  return Number.isFinite(grade) && grade >= 1 && grade <= 5 ? "primary" : "secondary";
}

// =============================================================
// MODULE XẾP LỊCH KIỂM TRA & THI (EXAM SCHEDULING SYSTEM)
// =============================================================

export const examSessionStatuses = [
  "draft",
  "scheduled",
  "published",
  "in_progress",
  "completed",
  "locked",
] as const;
export type ExamSessionStatus = (typeof examSessionStatuses)[number];

export const seatingArrangementTypes = [
  "by_class",
  "mixed_grade_abc",
  "by_average_score_desc",
  "by_average_score_asc",
  "balanced_by_average_score",
] as const;
export type SeatingArrangementType = (typeof seatingArrangementTypes)[number];

export const seatingArrangementLabels: Record<SeatingArrangementType, string> = {
  mixed_grade_abc: "Trộn ABC toàn khối",
  by_class: "Theo danh sách lớp học",
  by_average_score_desc: "Theo ĐTB khối (Cao → Thấp)",
  by_average_score_asc: "Theo ĐTB khối (Thấp → Cao)",
  balanced_by_average_score: "Cân bằng ĐTB giữa các phòng",
};

export function isScoreBasedSeating(type?: string | null): boolean {
  return (
    type === "by_average_score_desc" ||
    type === "by_average_score_asc" ||
    type === "balanced_by_average_score"
  );
}

export const examSupervisorRoles = [
  "chief",      // Giám thị 1
  "assistant",  // Giám thị 2
  "hall",       // Giám thị hành lang
] as const;
export type ExamSupervisorRole = (typeof examSupervisorRoles)[number];

export const examCheckinStatuses = [
  "not_started",
  "present",
  "late",
  "absent",
] as const;
export type ExamCheckinStatus = (typeof examCheckinStatuses)[number];

export const examSwapStatuses = [
  "pending",
  "approved",
  "rejected",
  "cancelled",
] as const;
export type ExamSwapStatus = (typeof examSwapStatuses)[number];

export const examStudentAttendanceStatuses = [
  "present",
  "absent_with_reason",
  "absent_without_reason",
] as const;
export type ExamStudentAttendanceStatus = (typeof examStudentAttendanceStatuses)[number];

export const manualRoomGroupSchema = z.object({
  roomLabel: z.string().trim().min(1).max(60),
  physicalRoomId: z.preprocess((val) => (val === null || val === undefined ? "" : String(val)), z.string().trim().optional().default("")),
  studentIds: z.array(z.string().trim().min(1)).default([]),
});
export type ManualRoomGroup = z.infer<typeof manualRoomGroupSchema>;

export const manualGradeRoomPlanSchema = z.object({
  gradeLevel: z.number().int().min(1).max(9),
  rooms: z.array(manualRoomGroupSchema).default([]),
  updatedAt: z.string().optional(),
});
export type ManualGradeRoomPlan = z.infer<typeof manualGradeRoomPlanSchema>;

export const examAllocationModes = ["manual", "auto"] as const;
export type ExamAllocationMode = (typeof examAllocationModes)[number];

export const examSessionSchema = z.object({
  id: z.preprocess((val) => (val === null || val === "" ? undefined : val), z.string().optional()),
  code: z.string().trim().min(2, "Mã đợt thi tối thiểu 2 ký tự").max(30),
  name: z.string().trim().min(3, "Tên đợt kiểm tra tối thiểu 3 ký tự").max(150),
  schoolYearId: z.string().trim().min(1, "Vui lòng chọn năm học"),
  semesterId: z.string().trim().min(1, "Vui lòng chọn học kỳ"),
  schoolLevels: z.array(z.enum(["primary", "secondary"])).min(1, "Chọn ít nhất 1 cấp học").default(["secondary"]),
  gradeLevels: z.array(z.number().int().min(1).max(9)).min(1, "Chọn ít nhất 1 khối").default([6, 7, 8, 9]),
  startDate: z.string().date(),
  endDate: z.string().date(),
  status: z.enum(examSessionStatuses).default("draft"),
  seatingArrangementType: z.enum(seatingArrangementTypes).default("mixed_grade_abc"),
  gradePeriodId: z.preprocess((val) => (val === null || val === undefined ? "" : String(val)), z.string().trim().optional().default("")),
  gradePeriodName: z.preprocess((val) => (val === null || val === undefined ? "" : String(val)), z.string().trim().optional().default("")),
  maxStudentsPerRoom: z.preprocess((val) => (val === null || val === "" || val === undefined ? 24 : Number(val)), z.number().int().min(10, "Sĩ số tối thiểu là 10").max(500, "Sĩ số tối đa là 500").default(24)),
  mergeRemainderStudents: z.preprocess((val) => Boolean(val), z.boolean().default(false)),
  supervisorsPerRoom: z.preprocess((val) => (val === null || val === "" || val === undefined ? 2 : Number(val)), z.number().int().min(1, "Số giám thị mỗi phòng tối thiểu là 1").max(3, "Số giám thị mỗi phòng tối đa là 3").default(2)),
  description: z.preprocess((val) => (val === null ? "" : val), z.string().trim().max(500).optional().default("")),
  createdAt: z.unknown().optional(),
  createdBy: z.string().optional().default(""),
  updatedAt: z.unknown().optional(),
  updatedBy: z.string().optional().default(""),
  isActive: z.boolean().default(true),
}).refine((value) => value.startDate <= value.endDate, { path: ["endDate"], message: "Ngày kết thúc phải từ ngày bắt đầu trở đi" });
export type ExamSessionInput = z.input<typeof examSessionSchema>;
export interface ExamSession extends z.infer<typeof examSessionSchema>, AuditFields {
  id: string;
  requiresReallocation?: boolean;
  supervisorWarnings?: string[];
  manualGradeRoomPlans?: Record<string, ManualGradeRoomPlan>;
  operation?: { kind: string; status: string };
}

export const examSlotSchema = z.object({
  id: z.preprocess((val) => (val === null || val === "" ? undefined : val), z.string().optional()),
  sessionId: z.string().trim().min(1),
  name: z.string().trim().min(1).max(100),
  date: z.string().date(),
  shiftNumber: z.number().int().min(1).max(10),
  startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Định dạng giờ HH:mm"),
  endTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Định dạng giờ HH:mm"),
  durationMinutes: z.number().int().min(15).max(180),
  createdAt: z.unknown().optional(),
  createdBy: z.string().optional().default(""),
  updatedAt: z.unknown().optional(),
  updatedBy: z.string().optional().default(""),
  isActive: z.boolean().default(true),
}).superRefine((value, ctx) => {
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  if (value.startTime >= value.endTime || minutes(value.endTime) - minutes(value.startTime) !== value.durationMinutes) {
    ctx.addIssue({ code: "custom", path: ["endTime"], message: "Giờ kết thúc và thời lượng ca thi không khớp" });
  }
});
export type ExamSlotInput = z.input<typeof examSlotSchema>;
export interface ExamSlot extends z.infer<typeof examSlotSchema>, AuditFields {
  id: string;
}

export const examSubjectSchema = z.object({
  id: z.preprocess((val) => (val === null || val === "" ? undefined : val), z.string().optional()),
  sessionId: z.string().trim().min(1),
  subjectId: z.string().trim().min(1),
  subjectName: z.string().trim().min(1),
  subjectCode: z.string().trim().optional().default(""),
  gradeLevel: z.number().int().min(1).max(9),
  slotId: z.string().trim().min(1),
  durationMinutes: z.number().int().min(15).max(180).default(45),
  paperFormat: z.string().trim().max(50).default("Trắc nghiệm + Tự luận"),
  roomTypeRequired: z.string().trim().default("normal"),
  expectedStudentCount: z.number().int().min(0).default(0),
  createdAt: z.unknown().optional(),
  createdBy: z.string().optional().default(""),
  updatedAt: z.unknown().optional(),
  updatedBy: z.string().optional().default(""),
  isActive: z.boolean().default(true),
});
export type ExamSubjectInput = z.input<typeof examSubjectSchema>;
export interface ExamSubject extends z.infer<typeof examSubjectSchema>, AuditFields {
  id: string;
}

export const examRoomSchema = z.object({
  id: z.preprocess((val) => (val === null || val === "" ? undefined : val), z.string().optional()),
  sessionId: z.string().trim().min(1),
  slotId: z.string().trim().min(1),
  examSubjectId: z.string().trim().min(1),
  roomNumber: z.number().int().min(1),
  roomCode: z.string().trim().min(1),
  physicalRoomId: z.string().trim().min(1),
  physicalRoomName: z.string().trim().min(1),
  gradeLevel: z.number().int().min(1).max(9),
  studentCount: z.number().int().min(0).default(0),
  allocationMode: z.enum(examAllocationModes).optional().default("auto"),
  roomOrderInGrade: z.number().int().min(1).optional(),
  manualRoomLabel: z.string().trim().max(60).optional().default(""),
  averageScoreMin: z.number().min(0).max(10).nullable().optional(),
  averageScoreMax: z.number().min(0).max(10).nullable().optional(),
  averageScoreAvg: z.number().min(0).max(10).nullable().optional(),
  scoredStudentCount: z.number().int().min(0).optional(),
  supervisorIds: z.array(z.string()).default([]),
  hallSupervisorId: z.string().trim().optional().default(""),
  status: z.enum(["ready", "in_progress", "completed"]).default("ready"),
  createdAt: z.unknown().optional(),
  createdBy: z.string().optional().default(""),
  updatedAt: z.unknown().optional(),
  updatedBy: z.string().optional().default(""),
  isActive: z.boolean().default(true),
});
export type ExamRoomInput = z.input<typeof examRoomSchema>;
export interface ExamRoom extends z.infer<typeof examRoomSchema>, AuditFields {
  id: string;
}

export const examStudentAssignmentSchema = z.object({
  id: z.preprocess((val) => (val === null || val === "" ? undefined : val), z.string().optional()),
  sessionId: z.string().trim().min(1),
  examRoomId: z.string().trim().min(1),
  slotId: z.string().trim().min(1),
  examSubjectId: z.string().trim().min(1),
  studentId: z.string().trim().min(1),
  studentName: z.string().trim().min(1),
  studentCode: z.string().trim().optional().default(""),
  classId: z.string().trim().min(1),
  className: z.string().trim().min(1),
  gradeLevel: z.number().int().min(1).max(9),
  candidateNumber: z.string().trim().min(1),
  deskNumber: z.number().int().min(1),
  averageScore: z.number().min(0).max(10).nullable().optional(),
  attendance: z.enum(examStudentAttendanceStatuses).default("present"),
  paperCount: z.number().int().min(0).default(1),
  note: z.string().trim().max(200).optional().default(""),
  createdAt: z.unknown().optional(),
  createdBy: z.string().optional().default(""),
  updatedAt: z.unknown().optional(),
  updatedBy: z.string().optional().default(""),
  isActive: z.boolean().default(true),
});
export type ExamStudentAssignmentInput = z.input<typeof examStudentAssignmentSchema>;
export interface ExamStudentAssignment extends z.infer<typeof examStudentAssignmentSchema>, AuditFields {
  id: string;
}

export const examSupervisorAssignmentSchema = z.object({
  id: z.preprocess((val) => (val === null || val === "" ? undefined : val), z.string().optional()),
  sessionId: z.string().trim().min(1),
  slotId: z.string().trim().min(1),
  examRoomId: z.string().trim().min(1),
  teacherId: z.string().trim().min(1),
  teacherName: z.string().trim().min(1),
  teacherCode: z.string().trim().optional().default(""),
  role: z.enum(examSupervisorRoles).default("chief"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shiftNumber: z.number().int().min(1),
  checkinStatus: z.enum(examCheckinStatuses).default("not_started"),
  payrollRecorded: z.boolean().default(false),
  createdAt: z.unknown().optional(),
  createdBy: z.string().optional().default(""),
  updatedAt: z.unknown().optional(),
  updatedBy: z.string().optional().default(""),
  isActive: z.boolean().default(true),
});
export type ExamSupervisorAssignmentInput = z.input<typeof examSupervisorAssignmentSchema>;
export interface ExamSupervisorAssignment extends z.infer<typeof examSupervisorAssignmentSchema>, AuditFields {
  id: string;
}

export const examSwapRequestSchema = z.object({
  id: z.preprocess((val) => (val === null || val === "" ? undefined : val), z.string().optional()),
  sessionId: z.string().trim().min(1),
  requesterTeacherId: z.string().trim().min(1),
  requesterTeacherName: z.string().trim().min(1),
  requesterAssignmentId: z.string().trim().min(1),
  targetTeacherId: z.string().trim().min(1),
  targetTeacherName: z.string().trim().min(1),
  targetAssignmentId: z.string().trim().min(1),
  reason: z.string().trim().min(3, "Lý do xin đổi ca tối thiểu 3 ký tự").max(300),
  status: z.enum(examSwapStatuses).default("pending"),
  reviewedBy: z.string().trim().optional().default(""),
  reviewedAt: z.string().optional().default(""),
  reviewNote: z.string().trim().max(300).optional().default(""),
  createdAt: z.unknown().optional(),
  createdBy: z.string().optional().default(""),
  updatedAt: z.unknown().optional(),
  updatedBy: z.string().optional().default(""),
  isActive: z.boolean().default(true),
});
export type ExamSwapRequestInput = z.input<typeof examSwapRequestSchema>;
export interface ExamSwapRequest extends z.infer<typeof examSwapRequestSchema>, AuditFields {
  id: string;
}

export function formatCandidateNumber(gradeLevel: number, orderIndex: number, padLength: number = 3): string {
  const gradePrefix = String(gradeLevel).padStart(2, "0");
  const order = String(orderIndex).padStart(padLength, "0");
  return `${gradePrefix}${order}`;
}

export function parseVietnameseName(fullName: string): {
  firstName: string;
  lastName: string;
  middleName: string;
} {
  const parts = fullName.normalize("NFC").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "", middleName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: "", middleName: "" };
  const firstName = parts[parts.length - 1];
  const lastName = parts[0];
  const middleName = parts.slice(1, parts.length - 1).join(" ");
  return { firstName, lastName, middleName };
}

export function compareVietnameseNames(nameA: string, nameB: string): number {
  const parsedA = parseVietnameseName(nameA);
  const parsedB = parseVietnameseName(nameB);

  const cmpFirst = parsedA.firstName.localeCompare(parsedB.firstName, "vi", { sensitivity: "base" });
  if (cmpFirst !== 0) return cmpFirst;

  const cmpLast = parsedA.lastName.localeCompare(parsedB.lastName, "vi", { sensitivity: "base" });
  if (cmpLast !== 0) return cmpLast;

  return parsedA.middleName.localeCompare(parsedB.middleName, "vi", { sensitivity: "base" });
}

export function computeStudentAverageScore(summary?: {
  averageScore?: number | null;
  subjectScores?: Record<string, { score?: number | null }>;
} | null): number | null {
  if (!summary) return null;
  if (typeof summary.averageScore === "number" && Number.isFinite(summary.averageScore)) {
    const clamped = Math.max(0, Math.min(10, summary.averageScore));
    return Math.round(clamped * 100) / 100;
  }
  if (summary.subjectScores && typeof summary.subjectScores === "object") {
    let total = 0;
    let count = 0;
    for (const entry of Object.values(summary.subjectScores)) {
      if (entry && typeof entry.score === "number" && Number.isFinite(entry.score)) {
        total += entry.score;
        count++;
      }
    }
    if (count > 0) {
      return Math.round((total / count) * 100) / 100;
    }
  }
  return null;
}

export interface ExamStudentSortable {
  id: string;
  fullName?: string;
  classId: string;
  className?: string;
  averageScore?: number | null;
}

export function sortExamStudentsByArrangement<T extends ExamStudentSortable>(
  students: T[],
  arrangementType: SeatingArrangementType,
): T[] {
  const list = [...students];
  if (arrangementType === "by_class") {
    return list.sort((a, b) =>
      String(a.className ?? "").localeCompare(String(b.className ?? ""), "vi", { numeric: true })
      || a.classId.localeCompare(b.classId)
      || compareVietnameseNames(String(a.fullName ?? ""), String(b.fullName ?? ""))
      || a.id.localeCompare(b.id),
    );
  }
  if (arrangementType === "by_average_score_desc" || arrangementType === "balanced_by_average_score") {
    return list.sort((a, b) => {
      const hasA = typeof a.averageScore === "number" && Number.isFinite(a.averageScore);
      const hasB = typeof b.averageScore === "number" && Number.isFinite(b.averageScore);
      if (hasA !== hasB) return hasA ? -1 : 1;
      if (hasA && hasB && a.averageScore !== b.averageScore) {
        return (b.averageScore as number) - (a.averageScore as number);
      }
      return compareVietnameseNames(String(a.fullName ?? ""), String(b.fullName ?? "")) || a.id.localeCompare(b.id);
    });
  }
  if (arrangementType === "by_average_score_asc") {
    return list.sort((a, b) => {
      const hasA = typeof a.averageScore === "number" && Number.isFinite(a.averageScore);
      const hasB = typeof b.averageScore === "number" && Number.isFinite(b.averageScore);
      if (hasA !== hasB) return hasA ? -1 : 1;
      if (hasA && hasB && a.averageScore !== b.averageScore) {
        return (a.averageScore as number) - (b.averageScore as number);
      }
      return compareVietnameseNames(String(a.fullName ?? ""), String(b.fullName ?? "")) || a.id.localeCompare(b.id);
    });
  }
  return list.sort((a, b) =>
    compareVietnameseNames(String(a.fullName ?? ""), String(b.fullName ?? "")) || a.id.localeCompare(b.id),
  );
}

export function splitExamStudents<T extends { classId: string }>(students: T[], maxPerRoom: number, byClass = false, mergeRemainder = false): T[][] {
  if (!Number.isInteger(maxPerRoom) || maxPerRoom < 1) throw new Error("Sĩ số phòng thi không hợp lệ");
  const groups = new Map<string, T[]>();
  for (const student of students) {
    const key = byClass ? student.classId : "all";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(student);
  }
  return [...groups.values()].flatMap((group) => {
    let roomCount = Math.ceil(group.length / maxPerRoom);
    const remainder = group.length % maxPerRoom;
    const merge = mergeRemainder && roomCount > 1 && remainder > 0 && remainder < 6
      && Math.ceil(group.length / (roomCount - 1)) <= 28;
    if (merge) roomCount--;
    const result: T[][] = [];
    let offset = 0;
    for (let i = 0; i < roomCount; i++) {
      const size = merge ? Math.ceil((group.length - offset) / (roomCount - i)) : maxPerRoom;
      result.push(group.slice(offset, offset + size));
      offset += size;
    }
    return result;
  });
}

export function allocateExamStudentsToRooms<T extends ExamStudentSortable>(
  students: T[],
  maxPerRoom: number,
  arrangementType: SeatingArrangementType,
  mergeRemainder = false,
): T[][] {
  if (!Number.isInteger(maxPerRoom) || maxPerRoom < 1) throw new Error("Sĩ số phòng thi không hợp lệ");
  if (students.length === 0) return [];
  const sorted = sortExamStudentsByArrangement(students, arrangementType);

  if (arrangementType !== "balanced_by_average_score") {
    return splitExamStudents(sorted, maxPerRoom, arrangementType === "by_class", mergeRemainder);
  }

  // Balanced zig-zag distribution by average score across rooms of the grade
  let roomCount = Math.ceil(sorted.length / maxPerRoom);
  const remainder = sorted.length % maxPerRoom;
  const merge = mergeRemainder && roomCount > 1 && remainder > 0 && remainder < 6
    && Math.ceil(sorted.length / (roomCount - 1)) <= 28;
  if (merge) roomCount--;

  const buckets: T[][] = Array.from({ length: roomCount }, () => []);
  const targets: number[] = [];
  let remaining = sorted.length;
  for (let i = 0; i < roomCount; i++) {
    const cap = Math.ceil(remaining / (roomCount - i));
    targets.push(cap);
    remaining -= cap;
  }

  let direction = 1;
  let cursor = 0;
  for (const student of sorted) {
    // Advance to next room with available capacity in snake order
    let placed = false;
    for (let attempt = 0; attempt < roomCount * 2; attempt++) {
      if (buckets[cursor].length < targets[cursor]) {
        buckets[cursor].push(student);
        placed = true;
        break;
      }
      if (direction === 1) {
        if (cursor + 1 < roomCount) cursor++;
        else direction = -1;
      } else {
        if (cursor - 1 >= 0) cursor--;
        else direction = 1;
      }
    }
    if (!placed) {
      const fallbackIdx = buckets.findIndex((b, idx) => b.length < targets[idx]);
      buckets[fallbackIdx >= 0 ? fallbackIdx : 0].push(student);
    }
    // Move snake cursor for next student
    if (roomCount > 1) {
      if (direction === 1) {
        if (cursor + 1 < roomCount) cursor++;
        else direction = -1;
      } else {
        if (cursor - 1 >= 0) cursor--;
        else direction = 1;
      }
    }
  }

  // Sort inside each balanced room by Vietnamese name ABC for easy attendance & desk numbering
  return buckets.map((room) =>
    room.sort((a, b) => compareVietnameseNames(String(a.fullName ?? ""), String(b.fullName ?? "")) || a.id.localeCompare(b.id)),
  );
}

export interface ResolvedExamRoomChunk<T extends ExamStudentSortable> {
  students: T[];
  allocationMode: ExamAllocationMode;
  roomOrderInGrade: number;
  roomLabel: string;
  preferredPhysicalRoomId: string;
}

/**
 * Priority room allocation for a single grade level:
 * 1. Manual rooms are preserved FIRST in their exact defined order (and preferred physical room).
 * 2. Remaining unassigned students are divided automatically in strict sequential order
 *    according to `arrangementType` (ABC / Class / ĐTB desc / ĐTB asc / Balanced ĐTB).
 */
export function resolveGradeExamRoomsWithPriority<T extends ExamStudentSortable>(params: {
  students: T[];
  maxPerRoom: number;
  arrangementType: SeatingArrangementType;
  mergeRemainder?: boolean;
  manualPlan?: ManualGradeRoomPlan | null;
  respectManualPlan?: boolean;
}): ResolvedExamRoomChunk<T>[] {
  const {
    students,
    maxPerRoom,
    arrangementType,
    mergeRemainder = false,
    manualPlan,
    respectManualPlan = true,
  } = params;

  const studentById = new Map<string, T>(students.map((s) => [s.id, s]));
  const assignedIds = new Set<string>();
  const resolved: ResolvedExamRoomChunk<T>[] = [];

  // 1. Prioritize manual rooms in their exact user-defined order
  if (respectManualPlan && manualPlan && Array.isArray(manualPlan.rooms) && manualPlan.rooms.length > 0) {
    for (const group of manualPlan.rooms) {
      const groupStudents: T[] = [];
      for (const sid of group.studentIds ?? []) {
        if (assignedIds.has(sid)) continue;
        const st = studentById.get(sid);
        if (!st) continue;
        assignedIds.add(sid);
        groupStudents.push(st);
      }
      if (groupStudents.length > 0) {
        resolved.push({
          students: groupStudents,
          allocationMode: "manual",
          roomOrderInGrade: resolved.length + 1,
          roomLabel: group.roomLabel?.trim() || `Phòng ${resolved.length + 1}`,
          preferredPhysicalRoomId: group.physicalRoomId?.trim() || "",
        });
      }
    }
  }

  // 2. Automatically divide remaining students in strict sequential order
  const remaining = students.filter((s) => !assignedIds.has(s.id));
  if (remaining.length > 0) {
    const autoChunks = allocateExamStudentsToRooms(remaining, maxPerRoom, arrangementType, mergeRemainder);
    for (const chunk of autoChunks) {
      resolved.push({
        students: chunk,
        allocationMode: "auto",
        roomOrderInGrade: resolved.length + 1,
        roomLabel: `Phòng ${resolved.length + 1}`,
        preferredPhysicalRoomId: "",
      });
    }
  }

  return resolved;
}

export function summarizeRoomScores(students: Array<{ averageScore?: number | null }>): {
  averageScoreMin: number | null;
  averageScoreMax: number | null;
  averageScoreAvg: number | null;
  scoredStudentCount: number;
} {
  const scores = students
    .map((s) => s.averageScore)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (scores.length === 0) {
    return { averageScoreMin: null, averageScoreMax: null, averageScoreAvg: null, scoredStudentCount: 0 };
  }
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  const avg = Math.round((scores.reduce((sum, x) => sum + x, 0) / scores.length) * 100) / 100;
  return {
    averageScoreMin: Math.round(min * 100) / 100,
    averageScoreMax: Math.round(max * 100) / 100,
    averageScoreAvg: avg,
    scoredStudentCount: scores.length,
  };
}

export function summarizeExamPayroll(teacherId: string, month: string, checkins: Record<string, any>[], rates: Record<string, unknown> = {}) {
  const seen = new Set<string>();
  let examDutyCount = 0;
  let examSupervisionAmount = 0;
  let requiresExamRateReview = false;
  for (const record of checkins) {
    if (record.teacherId !== teacherId || record.type !== "exam_supervision" || record.isActive === false
      || record.status !== "confirmed" || !String(record.date ?? "").startsWith(`${month}-`)) continue;
    const key = String(record.assignmentId || record.id || "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    examDutyCount++;
    const rate = record.ratePerDuty ?? rates[String(record.role)];
    if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0) requiresExamRateReview = true;
    else examSupervisionAmount += rate;
  }
  return { examDutyCount, examSupervisionAmount, requiresExamRateReview };
}

export function validateSupervisorEligibility(params: {
  teacherId: string;
  teacherSubjectIds: string[];
  teacherGradeLevels: number[];
  homeroomClassId?: string;
  examSubjectId: string;
  examGradeLevel: number;
  examClassId?: string;
}): { eligible: boolean; reason?: string } {
  const {
    teacherSubjectIds,
    teacherGradeLevels,
    homeroomClassId,
    examSubjectId,
    examGradeLevel,
    examClassId,
  } = params;

  const teachesExamSubject = teacherSubjectIds.includes(examSubjectId);
  const teachesExamGrade = teacherGradeLevels.includes(examGradeLevel);
  if (teachesExamSubject && teachesExamGrade) {
    return {
      eligible: false,
      reason: `Giáo viên đang trực tiếp giảng dạy môn thi ở khối ${examGradeLevel}`,
    };
  }

  if (homeroomClassId && examClassId && homeroomClassId === examClassId) {
    return {
      eligible: false,
      reason: "Giáo viên là giáo viên chủ nhiệm của lớp trong phòng thi này",
    };
  }

  return { eligible: true };
}

// ============================================================================
// 10. SCHEMA & TYPES: QUẢN LÝ ĐIỂM SỐ & CẢNH BÁO HỌC SINH YẾU (GRADES & WARNINGS)
// ============================================================================

export const gradePeriodTypes = ["regular", "midterm", "final", "monthly"] as const;
export type GradePeriodType = (typeof gradePeriodTypes)[number];

export const gradePeriodStatuses = ["draft", "published", "locked"] as const;
export type GradePeriodStatus = (typeof gradePeriodStatuses)[number];

export const gradePeriodSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Tên đợt điểm phải có ít nhất 2 ký tự").max(150),
  schoolYearId: z.string().trim().min(1, "Vui lòng chọn năm học"),
  semesterId: z.string().trim().min(1, "Vui lòng chọn học kỳ"),
  periodType: z.enum(gradePeriodTypes).default("midterm"),
  schoolLevel: z.enum(["primary", "secondary", "all"]).default("secondary"),
  status: z.enum(gradePeriodStatuses).default("published"),
  startDate: z.string().date().optional().or(z.literal("")),
  endDate: z.string().date().optional().or(z.literal("")),
  notes: z.string().trim().max(1000).optional().default(""),
});
export type GradePeriodInput = z.infer<typeof gradePeriodSchema>;
export interface GradePeriod extends GradePeriodInput, AuditFields {
  id: string;
}

export const evaluationTypes = ["score", "comment"] as const;
export type EvaluationType = (typeof evaluationTypes)[number];

export const commentGrades = ["pass", "fail"] as const;
export type CommentGrade = (typeof commentGrades)[number];

export const studentGradeSchema = z.object({
  id: z.string().optional(),
  periodId: z.string().trim().min(1, "Vui lòng chọn đợt điểm"),
  schoolYearId: z.string().trim().min(1),
  semesterId: z.string().trim().min(1),
  classId: z.string().trim().min(1, "Vui lòng chọn lớp"),
  className: z.string().trim().min(1),
  studentId: z.string().trim().min(1, "Thiếu ID học sinh"),
  studentCode: z.string().trim().min(1, "Thiếu mã học sinh").toUpperCase(),
  studentName: z.string().trim().min(1, "Thiếu họ tên học sinh"),
  subjectId: z.string().trim().min(1, "Vui lòng chọn môn học"),
  subjectCode: z.string().trim().min(1).toUpperCase(),
  subjectName: z.string().trim().min(1),
  score: z.number().min(0, "Điểm không được nhỏ hơn 0").max(10, "Điểm không được lớn hơn 10").nullish(),
  evaluationType: z.enum(evaluationTypes).default("score"),
  commentGrade: z.enum(commentGrades).optional(),
  isWeak: z.boolean().default(false),
  note: z.string().trim().max(500).optional().default(""),
});
export type StudentGradeInput = z.infer<typeof studentGradeSchema>;
export interface StudentGrade extends StudentGradeInput {
  id: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export const studentPeriodSummarySchema = z.object({
  id: z.string().optional(),
  periodId: z.string().trim().min(1),
  schoolYearId: z.string().trim().min(1),
  semesterId: z.string().trim().min(1),
  classId: z.string().trim().min(1),
  className: z.string().trim().min(1),
  studentId: z.string().trim().min(1),
  studentCode: z.string().trim().min(1).toUpperCase(),
  studentName: z.string().trim().min(1),
  subjectScores: z.record(
    z.string(),
    z.object({
      subjectId: z.string(),
      subjectCode: z.string(),
      subjectName: z.string(),
      score: z.number().nullable().optional(),
      commentGrade: z.enum(commentGrades).optional(),
      isWeak: z.boolean(),
    })
  ),
  averageScore: z.number().min(0).max(10).nullable().optional(),
  weakSubjectCount: z.number().int().min(0).default(0),
  weakSubjectNames: z.array(z.string()).default([]),
  hasWeakSubjects: z.boolean().default(false),
});
export type StudentPeriodSummaryInput = z.infer<typeof studentPeriodSummarySchema>;
export interface StudentPeriodSummary extends StudentPeriodSummaryInput {
  id: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export const reminderStatuses = ["pending", "reminded", "parent_contacted", "resolved"] as const;
export type ReminderStatus = (typeof reminderStatuses)[number];

export const gradeReminderSchema = z.object({
  id: z.string().optional(),
  periodId: z.string().trim().min(1),
  classId: z.string().trim().min(1),
  studentId: z.string().trim().min(1),
  studentCode: z.string().trim().min(1).toUpperCase(),
  studentName: z.string().trim().min(1),
  homeroomTeacherId: z.string().trim().min(1),
  weakSubjects: z.array(
    z.object({
      subjectName: z.string(),
      score: z.union([z.number(), z.string()]),
    })
  ).default([]),
  reminderContent: z.string().trim().min(1, "Nội dung nhắc nhở không được để trống").max(2000),
  status: z.enum(reminderStatuses).default("pending"),
  parentPhone: z.string().trim().optional().default(""),
  parentFeedback: z.string().trim().max(1000).optional().default(""),
});
export type GradeReminderInput = z.infer<typeof gradeReminderSchema>;
export interface GradeReminder extends GradeReminderInput {
  id: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function isGradeWeak(score?: number | null, commentGrade?: CommentGrade): boolean {
  if (commentGrade === "fail") return true;
  if (typeof score === "number" && !isNaN(score)) {
    return score < 5.0;
  }
  return false;
}

export function generateZaloReminderMessage(params: {
  studentName: string;
  className: string;
  periodName: string;
  weakSubjects: Array<{ subjectName: string; score: number | string }>;
}): string {
  const { studentName, className, periodName, weakSubjects } = params;
  const list = weakSubjects.map((s) => `- ${s.subjectName}: ${s.score} điểm`).join("\n");
  return `Kính gửi Quý Phụ huynh em ${studentName} (Lớp ${className}),

Giáo viên chủ nhiệm xin thông báo kết quả học tập của em trong đợt "${periodName}". Hiện tại em đang gặp khó khăn ở một số môn học sau:
${list}

Kính mong Quý Phụ huynh cùng phối hợp với nhà trường động viên, nhắc nhở và đôn đốc em ôn tập thêm để cải thiện kết quả học tập trong thời gian tới.
Trân trọng cảm ơn Quý Phụ huynh!`;
}

export function getClassGrade(classItem?: { name?: string; code?: string; grade?: unknown; gradeLevel?: unknown; [key: string]: any } | null): number {
  if (!classItem) return 0;
  const explicit = Number(classItem.grade ?? classItem.gradeLevel);
  if (Number.isInteger(explicit) && explicit >= 1 && explicit <= 9) return explicit;
  const match = String(classItem.name || classItem.code || "").match(/(?:lớp\s*|k)?([1-9])/i);
  return match ? Number(match[1]) : 0;
}

export function isHomeroomOrNonGradedSubject(name: string, code?: string): boolean {
  const normName = (name || "").toLowerCase().trim();
  const normCode = (code || "").toLowerCase().trim();
  const keywords = [
    "sinh hoạt lớp", "sinh hoat lop", "shl", "tiết sinh hoạt", "tiet sinh hoat",
    "chào cờ", "chao co", "cc", "hoạt động tập thể", "hoat dong tap the",
  ];
  return keywords.some((k) => normName.includes(k) || normCode === k);
}

export function getSubjectGrade(subject: {
  name?: string;
  code?: string;
  grade?: unknown;
  gradeLevel?: unknown;
  applicableGrades?: number[];
  [key: string]: any;
}): number | number[] | null {
  if (Array.isArray(subject.applicableGrades) && subject.applicableGrades.length > 0) {
    return subject.applicableGrades;
  }
  const explicit = Number(subject.grade ?? subject.gradeLevel);
  if (Number.isInteger(explicit) && explicit >= 1 && explicit <= 9) return explicit;

  // Trích xuất số khối từ tên hoặc mã môn, ví dụ: "Toán 6" -> 6, "Tin học 6" -> 6, "Khoa Học Tự Nhiên 6" -> 6, "KHTN-HÓA 8" -> 8
  const match = String(subject.name || subject.code || "").match(/(?:^|\s|-|_)([1-9])(?:\s|$)/);
  if (match) return Number(match[1]);
  return null;
}

export function isSubjectMatchingClassGrade(
  subject: {
    name?: string;
    code?: string;
    grade?: unknown;
    gradeLevel?: unknown;
    applicableGrades?: number[];
    isActive?: boolean;
    [key: string]: any;
  },
  targetGrade: number
): boolean {
  if (subject.isActive === false) return false;
  if (isHomeroomOrNonGradedSubject(subject.name || "", subject.code)) return false;

  if (targetGrade <= 0) return true;

  const subjGrade = getSubjectGrade(subject);
  if (subjGrade === null) {
    return true; // Môn chung không gắn số khối cụ thể
  }
  if (Array.isArray(subjGrade)) {
    return subjGrade.includes(targetGrade);
  }
  return subjGrade === targetGrade;
}

export function getSubjectPriority(name: string): number {
  const n = (name || "").toLowerCase();
  if (n.includes("toán") || n.includes("toan")) return 1;
  if (n.includes("ngữ văn") || n.includes("ngu van") || n.includes("văn")) return 2;
  if (n.includes("tiếng anh") || n.includes("tieng anh") || n.includes("ngoại ngữ")) return 3;
  if (n.includes("khoa học tự nhiên") || n.includes("khtn")) return 4;
  if (n.includes("vật lí") || n.includes("vật lý") || n.includes("hóa") || n.includes("sinh học")) return 4.5;
  if (n.includes("lịch sử") || n.includes("địa lí") || n.includes("địa lý") || n.includes("lsđl")) return 5;
  if (n.includes("giáo dục công dân") || n.includes("gdcd")) return 6;
  if (n.includes("tin học") || n.includes("tin")) return 7;
  if (n.includes("công nghệ")) return 8;
  if (n.includes("thể chất") || n.includes("gdtc") || n.includes("thể dục")) return 9;
  if (n.includes("âm nhạc") || n.includes("mỹ thuật") || n.includes("mĩ thuật") || n.includes("nghệ thuật")) return 10;
  if (n.includes("hđtn") || n.includes("trải nghiệm") || n.includes("hướng nghiệp")) return 11;
  if (n.includes("gdđp") || n.includes("địa phương")) return 12;
  return 99;
}

// ============================================================================
// 10. SCHEMA & TYPES: SỔ SINH HOẠT GVCN (HOMEROOM WEEKLY REPORT)
// ============================================================================

export const homeroomSubmissionTypes = ["form_only", "photo_only", "hybrid"] as const;
export type HomeroomSubmissionType = (typeof homeroomSubmissionTypes)[number];

export const homeroomReportStatuses = ["draft", "submitted", "reviewed"] as const;
export type HomeroomReportStatus = (typeof homeroomReportStatuses)[number];

export const homeroomPrincipalRatings = [
  "excellent",
  "good",
  "satisfactory",
  "needs_improvement",
] as const;
export type HomeroomPrincipalRating = (typeof homeroomPrincipalRatings)[number];

export const homeroomPrincipalRatingLabels: Record<HomeroomPrincipalRating, string> = {
  excellent: "Tốt / Xuất sắc",
  good: "Khá",
  satisfactory: "Đạt yêu cầu",
  needs_improvement: "Cần chấn chỉnh",
};

export const homeroomReportFormSchema = z.object({
  meetingDate: z.string().trim().max(30).optional().default(""),
  totalStudents: z.number().int().min(0).max(100).default(0),
  presentCount: z.number().int().min(0).max(100).default(0),
  absentWithPermission: z.string().trim().max(1000).optional().default(""),
  absentWithoutPermission: z.string().trim().max(1000).optional().default(""),
  tardyCount: z.number().int().min(0).max(500).default(0),
  disciplineOverview: z.string().trim().max(3000).optional().default(""),
  disciplineRankOrScore: z.string().trim().max(120).optional().default(""),
  notableViolations: z.string().trim().max(3000).optional().default(""),
  academicOverview: z.string().trim().max(3000).optional().default(""),
  goodSessionsCount: z.number().int().min(0).max(100).default(0),
  badSessionsCount: z.number().int().min(0).max(100).default(0),
  commendations: z.string().trim().max(2500).optional().default(""),
  parentCoordination: z.string().trim().max(2500).optional().default(""),
  movementActivities: z.string().trim().max(2500).optional().default(""),
  nextWeekPlan: z.string().trim().max(3000).optional().default(""),
  teacherRecommendations: z.string().trim().max(2500).optional().default(""),
});

export type HomeroomReportFormData = z.infer<typeof homeroomReportFormSchema>;

export const homeroomReportPhotoSchema = z.object({
  photoId: z.string().trim().min(1),
  url: z.string().trim().min(1),
  storagePath: z.string().trim().min(1),
  fileName: z.string().trim().min(1),
  caption: z.string().trim().max(300).optional().default(""),
  pageOrder: z.number().int().min(1).max(20),
  uploadedAt: z.string().trim().min(1),
  sizeBytes: z.number().int().min(0),
});

export type HomeroomReportPhoto = z.infer<typeof homeroomReportPhotoSchema>;

export const homeroomPrincipalFeedbackSchema = z.object({
  reviewedByUid: z.string().trim().min(1),
  reviewedByName: z.string().trim().min(1),
  reviewedAt: z.unknown().optional(),
  feedbackContent: z.string().trim().max(3000),
  rating: z.enum(homeroomPrincipalRatings).optional(),
  isAcknowledgedByTeacher: z.boolean().optional().default(false),
  acknowledgedAt: z.unknown().optional(),
});

export type HomeroomPrincipalFeedback = z.infer<typeof homeroomPrincipalFeedbackSchema>;

export interface HomeroomWeeklyReport {
  id: string; // `${schoolYearId}_w${weekNumber}_${classId}`
  schoolYearId: string;
  weekKey: string; // `${schoolYearId}_w${weekNumber}`
  weekId?: string; // Optional link to disciplineWeeks doc id
  weekNumber: number;
  classId: string;
  className: string;
  grade: number;
  teacherId: string;
  teacherName: string;
  submissionType: HomeroomSubmissionType;
  status: HomeroomReportStatus;
  formData?: HomeroomReportFormData;
  photos?: HomeroomReportPhoto[];
  photoNote?: string;
  principalFeedback?: HomeroomPrincipalFeedback;
  submittedAt?: unknown;
  createdAt?: unknown;
  createdBy?: string;
  updatedAt?: unknown;
  updatedBy?: string;
}





