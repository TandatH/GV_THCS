"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import type { ScheduleInput } from "@school/shared";
import { normalizeSchedulePeriodRange } from "@school/shared";
import { addDays, addMinutes, format, isValid, parseISO } from "date-fns";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  BookOpen,
  CalendarClock,
  CalendarPlus,
  CalendarSync,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CopyCheck,
  FileSpreadsheet,
  GraduationCap,
  Info,
  LayoutGrid,
  ListChecks,
  Loader2,
  Lock,
  MapPin,
  PencilLine,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Table2,
  Trash2,
  Unlock,
  Upload,
  User,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { collection, doc, getDocs, limit, onSnapshot, query, serverTimestamp, setDoc, where, type DocumentData } from "firebase/firestore";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { ScheduleImportModal } from "@/components/schedules/schedule-import-modal";
import { Shell } from "@/components/shell";
import { Badge, Button, Card, EmptyState, Input, Label, Modal, Skeleton } from "@/components/ui";
import { RoleGuard } from "@/features/auth/role-guard";
import { useAuth } from "@/features/auth/use-auth";
import { createOrUpdateSchedule, firebaseErrorMessage, reviewTeacherAvailability } from "@/lib/firebase/callables";
import { firestore } from "@/lib/firebase/client";
import { firebaseDataErrorMessage } from "@/lib/firebase/errors";
import { addDaysDateOnly, currentWeekStartDateOnly, normalizeWeekStartDateOnly } from "@/lib/date-only";
import { buildStudentTimetableWorkbook, downloadStudentTimetableWorkbook } from "@/lib/exports/student-timetable";
import { buildMasterTimetableWorkbook, downloadMasterTimetableWorkbook } from "@/lib/exports/master-timetable";
import { teacherDepartmentIds as getTeacherDepartmentIds } from "@/lib/teaching-assignments";
import { cn } from "@/lib/utils";

const fallbackPeriodStartHour = 7;
const fallbackPeriodMinutes = 50;
const WEEKDAYS = [2, 3, 4, 5, 6] as const;

type ScheduleRow = DocumentData & { id: string };
type CatalogRow = DocumentData & { id: string };
type AvailabilityRow = DocumentData & { id: string };

type ViewScope = "class" | "teacher" | "room" | "all";
type LayoutMode = "matrix" | "teacher_grid" | "calendar";

type FormState = {
  teacherId: string;
  subjectId: string;
  classId: string;
  roomId: string;
  campusId: string;
  departmentId: string;
  semesterId: string;
  weekStart: string;
  dayOfWeek: string;
  startPeriod: string;
  endPeriod: string; // Last period shown to the user (inclusive).
  confirmationDeadline: string;
};

type CatalogFieldKey = "teacherId" | "subjectId" | "classId" | "roomId" | "campusId" | "departmentId" | "semesterId";

// Modern distinct color theme per subject
type SubjectTheme = {
  bg: string;
  border: string;
  text: string;
  badgeBg: string;
  accent: string;
  dot: string;
  tagBg: string;
};

const SUBJECT_COLOR_PRESETS: Record<string, SubjectTheme> = {
  toan: {
    bg: "bg-gradient-to-br from-blue-50/95 to-indigo-50/70 hover:from-blue-100/90 hover:to-indigo-100/80",
    border: "border-blue-200 hover:border-blue-400",
    text: "text-blue-950",
    badgeBg: "bg-blue-100 text-blue-800",
    accent: "border-l-4 border-l-blue-600",
    dot: "bg-blue-600",
    tagBg: "bg-blue-600/10 text-blue-800",
  },
  van: {
    bg: "bg-gradient-to-br from-emerald-50/95 to-teal-50/70 hover:from-emerald-100/90 hover:to-teal-100/80",
    border: "border-emerald-200 hover:border-emerald-400",
    text: "text-emerald-950",
    badgeBg: "bg-emerald-100 text-emerald-800",
    accent: "border-l-4 border-l-emerald-600",
    dot: "bg-emerald-600",
    tagBg: "bg-emerald-600/10 text-emerald-800",
  },
  tiengviet: {
    bg: "bg-gradient-to-br from-teal-50/95 to-emerald-50/70 hover:from-teal-100/90 hover:to-emerald-100/80",
    border: "border-teal-200 hover:border-teal-400",
    text: "text-teal-950",
    badgeBg: "bg-teal-100 text-teal-800",
    accent: "border-l-4 border-l-teal-600",
    dot: "bg-teal-600",
    tagBg: "bg-teal-600/10 text-teal-800",
  },
  tienganh: {
    bg: "bg-gradient-to-br from-violet-50/95 to-purple-50/70 hover:from-violet-100/90 hover:to-purple-100/80",
    border: "border-violet-200 hover:border-violet-400",
    text: "text-violet-950",
    badgeBg: "bg-violet-100 text-violet-800",
    accent: "border-l-4 border-l-violet-600",
    dot: "bg-violet-600",
    tagBg: "bg-violet-600/10 text-violet-800",
  },
  khoahoc: {
    bg: "bg-gradient-to-br from-amber-50/95 to-orange-50/70 hover:from-amber-100/90 hover:to-orange-100/80",
    border: "border-amber-200 hover:border-amber-400",
    text: "text-amber-950",
    badgeBg: "bg-amber-100 text-amber-800",
    accent: "border-l-4 border-l-amber-600",
    dot: "bg-amber-600",
    tagBg: "bg-amber-600/10 text-amber-800",
  },
  lichsu: {
    bg: "bg-gradient-to-br from-rose-50/95 to-red-50/70 hover:from-rose-100/90 hover:to-red-100/80",
    border: "border-rose-200 hover:border-rose-400",
    text: "text-rose-950",
    badgeBg: "bg-rose-100 text-rose-800",
    accent: "border-l-4 border-l-rose-600",
    dot: "bg-rose-600",
    tagBg: "bg-rose-600/10 text-rose-800",
  },
  tinhoc: {
    bg: "bg-gradient-to-br from-cyan-50/95 to-sky-50/70 hover:from-cyan-100/90 hover:to-sky-100/80",
    border: "border-cyan-200 hover:border-cyan-400",
    text: "text-cyan-950",
    badgeBg: "bg-cyan-100 text-cyan-800",
    accent: "border-l-4 border-l-cyan-600",
    dot: "bg-cyan-600",
    tagBg: "bg-cyan-600/10 text-cyan-800",
  },
  mythuat: {
    bg: "bg-gradient-to-br from-fuchsia-50/95 to-pink-50/70 hover:from-fuchsia-100/90 hover:to-pink-100/80",
    border: "border-fuchsia-200 hover:border-fuchsia-400",
    text: "text-fuchsia-950",
    badgeBg: "bg-fuchsia-100 text-fuchsia-800",
    accent: "border-l-4 border-l-fuchsia-600",
    dot: "bg-fuchsia-600",
    tagBg: "bg-fuchsia-600/10 text-fuchsia-800",
  },
  theduc: {
    bg: "bg-gradient-to-br from-lime-50/95 to-green-50/70 hover:from-lime-100/90 hover:to-green-100/80",
    border: "border-lime-200 hover:border-lime-400",
    text: "text-lime-950",
    badgeBg: "bg-lime-100 text-lime-800",
    accent: "border-l-4 border-l-lime-600",
    dot: "bg-lime-600",
    tagBg: "bg-lime-600/10 text-lime-800",
  },
  gdcd: {
    bg: "bg-gradient-to-br from-yellow-50/95 to-amber-50/70 hover:from-yellow-100/90 hover:to-amber-100/80",
    border: "border-yellow-200 hover:border-yellow-400",
    text: "text-yellow-950",
    badgeBg: "bg-yellow-100 text-yellow-800",
    accent: "border-l-4 border-l-yellow-600",
    dot: "bg-yellow-600",
    tagBg: "bg-yellow-600/10 text-yellow-800",
  },
};

const DYNAMIC_PALETTES: SubjectTheme[] = [
  {
    bg: "bg-gradient-to-br from-sky-50/95 to-blue-50/70 hover:from-sky-100/90 hover:to-blue-100/80",
    border: "border-sky-200 hover:border-sky-400",
    text: "text-sky-950",
    badgeBg: "bg-sky-100 text-sky-800",
    accent: "border-l-4 border-l-sky-500",
    dot: "bg-sky-500",
    tagBg: "bg-sky-600/10 text-sky-800",
  },
  {
    bg: "bg-gradient-to-br from-purple-50/95 to-indigo-50/70 hover:from-purple-100/90 hover:to-indigo-100/80",
    border: "border-purple-200 hover:border-purple-400",
    text: "text-purple-950",
    badgeBg: "bg-purple-100 text-purple-800",
    accent: "border-l-4 border-l-purple-500",
    dot: "bg-purple-500",
    tagBg: "bg-purple-600/10 text-purple-800",
  },
  {
    bg: "bg-gradient-to-br from-pink-50/95 to-rose-50/70 hover:from-pink-100/90 hover:to-rose-100/80",
    border: "border-pink-200 hover:border-pink-400",
    text: "text-pink-950",
    badgeBg: "bg-pink-100 text-pink-800",
    accent: "border-l-4 border-l-pink-500",
    dot: "bg-pink-500",
    tagBg: "bg-pink-600/10 text-pink-800",
  },
  {
    bg: "bg-gradient-to-br from-amber-50/95 to-yellow-50/70 hover:from-amber-100/90 hover:to-yellow-100/80",
    border: "border-amber-200 hover:border-amber-400",
    text: "text-amber-950",
    badgeBg: "bg-amber-100 text-amber-800",
    accent: "border-l-4 border-l-amber-500",
    dot: "bg-amber-500",
    tagBg: "bg-amber-600/10 text-amber-800",
  },
  {
    bg: "bg-gradient-to-br from-teal-50/95 to-cyan-50/70 hover:from-teal-100/90 hover:to-cyan-100/80",
    border: "border-teal-200 hover:border-teal-400",
    text: "text-teal-950",
    badgeBg: "bg-teal-100 text-teal-800",
    accent: "border-l-4 border-l-teal-500",
    dot: "bg-teal-500",
    tagBg: "bg-teal-600/10 text-teal-800",
  },
  {
    bg: "bg-gradient-to-br from-indigo-50/95 to-blue-50/70 hover:from-indigo-100/90 hover:to-blue-100/80",
    border: "border-indigo-200 hover:border-indigo-400",
    text: "text-indigo-950",
    badgeBg: "bg-indigo-100 text-indigo-800",
    accent: "border-l-4 border-l-indigo-500",
    dot: "bg-indigo-500",
    tagBg: "bg-indigo-600/10 text-indigo-800",
  },
];

function getSubjectTheme(subjectName: string, subjectId: string): SubjectTheme {
  const norm = (subjectName || subjectId || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]/g, "");

  if (norm.includes("toan")) return SUBJECT_COLOR_PRESETS.toan;
  if (norm.includes("tiengviet")) return SUBJECT_COLOR_PRESETS.tiengviet;
  if (norm.includes("van") || norm.includes("nguvan")) return SUBJECT_COLOR_PRESETS.van;
  if (norm.includes("anh") || norm.includes("tienganh") || norm.includes("english")) return SUBJECT_COLOR_PRESETS.tienganh;
  if (norm.includes("khoahoc") || norm.includes("khtn") || norm.includes("ly") || norm.includes("vatly") || norm.includes("hoa") || norm.includes("hoahoc") || norm.includes("sinh") || norm.includes("sinhhoc")) return SUBJECT_COLOR_PRESETS.khoahoc;
  if (norm.includes("su") || norm.includes("lichsu") || norm.includes("dia") || norm.includes("dialy") || norm.includes("khxh")) return SUBJECT_COLOR_PRESETS.lichsu;
  if (norm.includes("tin") || norm.includes("tinhoc") || norm.includes("congnghe")) return SUBJECT_COLOR_PRESETS.tinhoc;
  if (norm.includes("nhac") || norm.includes("amnhac") || norm.includes("my") || norm.includes("mythuat") || norm.includes("nghethuat")) return SUBJECT_COLOR_PRESETS.mythuat;
  if (norm.includes("theduc") || norm.includes("gdtc") || norm.includes("thechat")) return SUBJECT_COLOR_PRESETS.theduc;
  if (norm.includes("gdcd") || norm.includes("daoduc") || norm.includes("trainghiem") || norm.includes("hdtn")) return SUBJECT_COLOR_PRESETS.gdcd;

  let hash = 0;
  const str = subjectName || subjectId || "subject";
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % DYNAMIC_PALETTES.length;
  return DYNAMIC_PALETTES[index];
}

function getSubjectHexColor(subjectName: string, subjectId: string): string {
  const norm = (subjectName || subjectId || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]/g, "");
  if (norm.includes("toan")) return "#2563eb";
  if (norm.includes("tiengviet")) return "#0d9488";
  if (norm.includes("van") || norm.includes("nguvan")) return "#059669";
  if (norm.includes("anh") || norm.includes("tienganh") || norm.includes("english")) return "#7c3aed";
  if (norm.includes("khoahoc") || norm.includes("khtn") || norm.includes("ly") || norm.includes("hoa") || norm.includes("sinh")) return "#d97706";
  if (norm.includes("su") || norm.includes("lichsu") || norm.includes("dia") || norm.includes("dialy")) return "#e11d48";
  if (norm.includes("tin") || norm.includes("tinhoc") || norm.includes("congnghe")) return "#0891b2";
  if (norm.includes("nhac") || norm.includes("amnhac") || norm.includes("mythuat")) return "#c026d3";
  if (norm.includes("theduc") || norm.includes("gdtc")) return "#65a30d";
  if (norm.includes("gdcd") || norm.includes("daoduc") || norm.includes("trainghiem")) return "#ca8a04";

  const hexes = ["#0284c7", "#9333ea", "#db2777", "#ea580c", "#0f766e", "#4f46e5"];
  let hash = 0;
  const str = subjectName || subjectId || "subject";
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hexes[Math.abs(hash) % hexes.length];
}

function currentMonday() {
  return currentWeekStartDateOnly();
}

const initialForm: FormState = {
  teacherId: "",
  subjectId: "",
  classId: "",
  roomId: "",
  campusId: "",
  departmentId: "",
  semesterId: "",
  weekStart: currentMonday(),
  dayOfWeek: "2",
  startPeriod: "1",
  endPeriod: "1",
  confirmationDeadline: "",
};

function dateForSchedule(row: ScheduleRow) {
  const base = parseISO(String(row.weekStart));
  return addDays(base, Number(row.dayOfWeek || 2) - 2);
}

function textValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function primaryCatalogName(row: CatalogRow) {
  return textValue(row.fullName)
    || textValue(row.name)
    || textValue(row.displayName)
    || textValue(row.email)
    || textValue(row.code)
    || row.id;
}

function catalogOptionLabel(row: CatalogRow) {
  const name = primaryCatalogName(row);
  const details = [textValue(row.code), textValue(row.email), textValue(row.departmentId), textValue(row.campusId)]
    .filter((value, index, values) => value && values.indexOf(value) === index && value !== name && value !== row.id)
    .join(" · ");
  return details ? `${name} · ${details}` : name;
}

function catalogName(rows: CatalogRow[], id: unknown) {
  const value = textValue(id);
  if (!value) return "";
  const row = rows.find((item) => item.id === value);
  return row ? primaryCatalogName(row) : "";
}

function selectedCatalogRow(rows: CatalogRow[], id: unknown) {
  const value = textValue(id);
  return value ? rows.find((item) => item.id === value) ?? null : null;
}

function dateTimeLocalValue(value: unknown) {
  if (!value) return "";
  const date = typeof value === "object" && value !== null && "toDate" in value
    ? (value as { toDate(): Date }).toDate()
    : new Date(String(value));
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

function formFromSchedule(row: ScheduleRow): FormState {
  return {
    teacherId: textValue(row.actualTeacherId) || textValue(row.teacherId),
    subjectId: textValue(row.subjectId),
    classId: textValue(row.classId),
    roomId: textValue(row.roomId),
    campusId: textValue(row.campusId),
    departmentId: textValue(row.departmentId),
    semesterId: textValue(row.semesterId),
    weekStart: textValue(row.weekStart) || currentMonday(),
    dayOfWeek: row.dayOfWeek ? String(row.dayOfWeek) : "2",
    startPeriod: row.startPeriod ? String(row.startPeriod) : "1",
    endPeriod: row.endPeriod ? String(Math.max(Number(row.startPeriod || 1), Number(row.endPeriod) - 1)) : "1",
    confirmationDeadline: dateTimeLocalValue(row.confirmationDeadline),
  };
}

function activeCatalogRows(rows: CatalogRow[]) {
  return rows
    .filter((row) => row.isActive !== false && row.status !== "inactive" && row.status !== "archived")
    .sort((first, second) => primaryCatalogName(first).localeCompare(primaryCatalogName(second), "vi"));
}

function numericGrade(value: unknown) {
  const grade = Number(value);
  return Number.isInteger(grade) && grade >= 1 && grade <= 9 ? grade : 0;
}

function schoolLevelForGrade(grade: number) {
  if (grade >= 1 && grade <= 5) return "primary";
  if (grade >= 6 && grade <= 9) return "secondary";
  return "";
}

function inferGradeFromName(name: unknown): number {
  const str = String(name ?? "").trim();
  const match = /(?:khối|khoi|lớp|lop|g|cls[_-]\d{4}[_-]g)?\s*0?([1-9])(?:[.\-_a-z]|\b)/i.exec(str);
  if (match) return Number(match[1]);
  return 0;
}

function catalogSchoolLevel(row: CatalogRow | null | undefined) {
  const explicit = textValue(row?.schoolLevel);
  if (explicit === "primary" || explicit === "secondary") return explicit;
  const grade = numericGrade(row?.grade ?? row?.gradeLevel) || inferGradeFromName(row?.name ?? row?.code);
  return schoolLevelForGrade(grade);
}

function timeSlotSchoolLevel(row: CatalogRow | null | undefined) {
  const explicit = textValue(row?.schoolLevel);
  return explicit === "primary" || explicit === "secondary" ? explicit : "secondary";
}

function timeSlotsForLevel(rows: CatalogRow[], level: string) {
  if (level !== "primary" && level !== "secondary") return [] as CatalogRow[];
  return rows.filter((row) => timeSlotSchoolLevel(row) === level);
}

function teacherSchoolLevels(teacher: CatalogRow | null | undefined) {
  if (Array.isArray(teacher?.schoolLevels)) {
    const levels = teacher.schoolLevels.map(String).filter((level) => level === "primary" || level === "secondary");
    if (levels.length > 0) return levels;
  }
  if (teacher?.schoolLevel === "primary" || teacher?.schoolLevel === "secondary") {
    return [teacher.schoolLevel];
  }
  return ["secondary"];
}

function subjectMatchesClass(subject: CatalogRow | null | undefined, schoolClass: CatalogRow | null | undefined) {
  if (!subject || !schoolClass) return true;
  const subjectGrade = numericGrade(subject.grade ?? subject.gradeLevel);
  const classGrade = numericGrade(schoolClass.grade ?? schoolClass.gradeLevel);
  if (subjectGrade && classGrade && subjectGrade !== classGrade) return false;
  const subjectLevel = catalogSchoolLevel(subject);
  const classLevel = catalogSchoolLevel(schoolClass);
  return !subjectLevel || !classLevel || subjectLevel === classLevel;
}

function teacherMatchesClass(teacher: CatalogRow | null | undefined, schoolClass: CatalogRow | null | undefined) {
  if (!teacher || !schoolClass) return true;
  const classLevel = catalogSchoolLevel(schoolClass);
  return !classLevel || teacherSchoolLevels(teacher).includes(classLevel);
}

function teacherCanTeachSubjectAtClass(teacher: CatalogRow | null | undefined, subject: CatalogRow | null | undefined, schoolClass: CatalogRow | null | undefined) {
  if (!teacher || !subject) return true;
  const subjectIds = Array.isArray(teacher.subjectIds) ? teacher.subjectIds.map(String) : [];
  if (subjectIds.length > 0 && !subjectIds.includes(subject.id)) return false;
  const assignments = Array.isArray(teacher.teachingAssignments) ? teacher.teachingAssignments : [];
  if (assignments.length === 0) return true;
  const assignment = assignments.find((item) => item && typeof item === "object" && String((item as Record<string, unknown>).subjectId ?? "") === subject.id) as Record<string, unknown> | undefined;
  if (!assignment) return false;
  const classGrade = numericGrade(schoolClass?.grade ?? schoolClass?.gradeLevel);
  if (!classGrade) return true;
  const grades = Array.isArray(assignment.gradeLevels) ? assignment.gradeLevels.map(Number) : [];
  return grades.includes(classGrade);
}

function periodNumber(row: CatalogRow) {
  return Number(row.periodNumber ?? row.order ?? row.period ?? 0);
}

function activeTimeSlotRows(rows: CatalogRow[]) {
  return rows
    .filter((row) => row.isActive !== false && periodNumber(row) > 0)
    .sort((first, second) => periodNumber(first) - periodNumber(second));
}

function timeAtBoundary(row: ScheduleRow, slots: CatalogRow[], classes: CatalogRow[], boundary: "start" | "end") {
  const date = dateForSchedule(row);
  const period = boundary === "start" ? Number(row.startPeriod || 1) : Math.max(1, Number(row.endPeriod || 2) - 1);
  const schoolClass = classes.find((item) => item.id === textValue(row.classId));
  const level = textValue(row.schoolLevel) || catalogSchoolLevel(schoolClass) || "secondary";
  const slot = slots.find((item) => timeSlotSchoolLevel(item) === level && periodNumber(item) === period);
  const configured = textValue(boundary === "start" ? slot?.startTime : slot?.endTime);
  const match = /^(\d{1,2}):(\d{2})/.exec(configured);
  if (match) {
    date.setHours(Number(match[1]), Number(match[2]), 0, 0);
    return date;
  }
  const minutes = fallbackPeriodStartHour * 60 + (boundary === "start" ? period - 1 : period) * fallbackPeriodMinutes;
  return addMinutes(date, minutes);
}

function periodDisplay(row: ScheduleRow) {
  const start = Number(row.startPeriod || 0);
  const last = Math.max(start, Number(row.endPeriod || start + 1) - 1);
  return start === last ? `Tiết ${start}` : `Tiết ${start}–${last}`;
}

function resolveAvailabilitySlot(slot: unknown, timeSlots: CatalogRow[]) {
  const value = String(slot ?? "");
  const scoped = /^(primary|secondary):([2-7]):([^:]+)$/.exec(value);
  if (scoped) {
    const schoolLevel = scoped[1] as "primary" | "secondary";
    const dayOfWeek = Number(scoped[2]);
    const token = scoped[3];
    const byId = timeSlots.find((row) => row.id === token && timeSlotSchoolLevel(row) === schoolLevel);
    if (byId) return { schoolLevel, dayOfWeek, period: periodNumber(byId), timeSlot: byId };
    if (/^\d+$/.test(token)) {
      const byPeriod = timeSlots.find((row) => timeSlotSchoolLevel(row) === schoolLevel && periodNumber(row) === Number(token));
      if (byPeriod) return { schoolLevel, dayOfWeek, period: periodNumber(byPeriod), timeSlot: byPeriod };
    }
    return null;
  }
  const legacy = /^([2-7]):([1-9][0-9]?)$/.exec(value);
  if (!legacy) return null;
  const dayOfWeek = Number(legacy[1]);
  const period = Number(legacy[2]);
  const timeSlot = timeSlots.find((row) => timeSlotSchoolLevel(row) === "secondary" && periodNumber(row) === period) ?? null;
  return { schoolLevel: "secondary" as const, dayOfWeek, period, timeSlot };
}

function availabilitySlotLabel(slot: unknown, timeSlots: CatalogRow[] = []) {
  const parsed = resolveAvailabilitySlot(slot, timeSlots);
  if (!parsed) return String(slot);
  const level = parsed.schoolLevel === "primary" ? "Tiểu học" : "THCS";
  const start = textValue(parsed.timeSlot?.startTime);
  const end = textValue(parsed.timeSlot?.endTime);
  const clock = start && end ? ` · ${start}–${end}` : "";
  return `${level} · Thứ ${parsed.dayOfWeek} · Tiết ${parsed.period}${clock}`;
}

function approvedAvailabilitySlots(row: AvailabilityRow | null) {
  if (!row) return [] as string[];
  if (Array.isArray(row.approvedSlots) && row.approvedSlots.length > 0) return row.approvedSlots.map(String);
  return Array.isArray(row.slots) ? row.slots.map(String) : [];
}

function availabilityCoversSelection(
  row: AvailabilityRow | null,
  schoolLevel: string,
  dayOfWeek: number,
  startPeriod: number,
  lastPeriod: number,
  timeSlots: CatalogRow[],
) {
  if (schoolLevel !== "primary" && schoolLevel !== "secondary") return false;
  const approvedSlots = approvedAvailabilitySlots(row);
  if (approvedSlots.length === 0) return false;
  for (let period = startPeriod; period <= lastPeriod; period += 1) {
    const configured = timeSlots.find((slot) => timeSlotSchoolLevel(slot) === schoolLevel && periodNumber(slot) === period && slot.isActive !== false);
    if (!configured) return false;
    const scoped = `${schoolLevel}:${dayOfWeek}:${configured.id}`;
    const legacy = `${dayOfWeek}:${period}`;
    if (!approvedSlots.includes(scoped) && !(schoolLevel === "secondary" && approvedSlots.includes(legacy))) return false;
  }
  return true;
}

type AvailabilityReviewStatus = "pending" | "approved" | "rejected" | "not_submitted";

function reviewStatusOf(row: AvailabilityRow): AvailabilityReviewStatus {
  const reviewStatus = textValue(row.reviewStatus);
  if (reviewStatus === "approved") return "approved";
  if (reviewStatus === "rejected") return "rejected";
  return textValue(row.status) === "submitted" ? "pending" : "not_submitted";
}

function formatDayHeader(weekStart: string, dayOfWeek: number) {
  const base = parseISO(weekStart);
  if (!isValid(base)) return { dayName: `Thứ ${dayOfWeek}`, dateStr: "", fullDate: new Date() };
  const dayDate = addDays(base, dayOfWeek - 2);
  const dayStr = String(dayDate.getDate()).padStart(2, "0");
  const monthStr = String(dayDate.getMonth() + 1).padStart(2, "0");
  return {
    dayName: `Thứ ${dayOfWeek}`,
    dateStr: `${dayStr}/${monthStr}`,
    fullDate: dayDate,
  };
}

function formatWeekRange(weekStart: string) {
  const base = parseISO(weekStart);
  if (!isValid(base)) return weekStart;
  const friday = addDays(base, 4);
  return `${format(base, "dd/MM/yyyy")} — ${format(friday, "dd/MM/yyyy")}`;
}

export default function SchedulesPage() {
  const { user, role, claims, loading: authLoading } = useAuth();
  const managerDepartmentId = typeof claims?.departmentId === "string" ? claims.departmentId : "";
  const bghSchoolLevel = typeof claims?.schoolLevel === "string" ? claims.schoolLevel : "secondary";

  // Data states
  const [rows, setRows] = useState<ScheduleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [teachers, setTeachers] = useState<CatalogRow[]>([]);
  const [subjects, setSubjects] = useState<CatalogRow[]>([]);
  const [classes, setClasses] = useState<CatalogRow[]>([]);
  const [rooms, setRooms] = useState<CatalogRow[]>([]);
  const [campuses, setCampuses] = useState<CatalogRow[]>([]);
  const [departments, setDepartments] = useState<CatalogRow[]>([]);
  const [semesters, setSemesters] = useState<CatalogRow[]>([]);
  const [timeSlots, setTimeSlots] = useState<CatalogRow[]>([]);

  // Navigation & Filter states
  const [selectedWeek, setSelectedWeek] = useState(currentMonday());
  const [viewScope, setViewScope] = useState<ViewScope>("class");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedTeacherId, setSelectedTeacherId] = useState("");
  const [selectedRoomId, setSelectedRoomId] = useState("");
  const [selectedSchoolLevel, setSelectedSchoolLevel] = useState<string>("");
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("matrix");

  // Modals & form states
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<ScheduleRow | null>(null);
  const [editingSchedule, setEditingSchedule] = useState<ScheduleRow | null>(null);
  const [form, setForm] = useState<FormState>(initialForm);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [formError, setFormError] = useState("");

  // Multi-select bulk cancel states
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedScheduleIds, setSelectedScheduleIds] = useState<string[]>([]);
  const [bulkCancelModalOpen, setBulkCancelModalOpen] = useState(false);
  const [bulkCancelReason, setBulkCancelReason] = useState("Điều chỉnh thời khóa biểu");
  const [bulkCancelling, setBulkCancelling] = useState(false);
  const [bulkCancelProgress, setBulkCancelProgress] = useState<{ current: number; total: number } | null>(null);
  const [bulkCancelError, setBulkCancelError] = useState("");

  // Availability states
  const [availabilityRows, setAvailabilityRows] = useState<AvailabilityRow[]>([]);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [reviewingAvailabilityId, setReviewingAvailabilityId] = useState("");
  const [showAvailabilitySection, setShowAvailabilitySection] = useState(true);

  // Export states
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportWeekStart, setExportWeekStart] = useState(currentMonday());
  const [exportClassId, setExportClassId] = useState("");
  const [exportSchoolName, setExportSchoolName] = useState("TRƯỜNG THCS");
  const [exportSchoolLevel, setExportSchoolLevel] = useState<string>(""); // "primary" | "secondary" | ""
  const [exportOnlyReady, setExportOnlyReady] = useState(true);
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [masterExporting, setMasterExporting] = useState<string>("");
  const [exportExtraRows, setExportExtraRows] = useState<ScheduleRow[]>([]);

  // Replicate / Apply Timetable to Next Weeks states
  const [applyModalOpen, setApplyModalOpen] = useState(false);
  const [applySchoolLevel, setApplySchoolLevel] = useState<string>(""); // "primary" | "secondary" | "all"
  const [applyScope, setApplyScope] = useState<"level" | "all" | "class" | "teacher">("level");
  const [applySourceWeek, setApplySourceWeek] = useState(currentMonday());
  const [applyTargetMode, setApplyTargetMode] = useState<"single" | "multiple">("single");
  const [applyTargetWeek, setApplyTargetWeek] = useState(addDaysDateOnly(currentMonday(), 7));
  const [applyWeeksCount, setApplyWeeksCount] = useState<number>(1);
  const [applying, setApplying] = useState(false);
  const [applyProgress, setApplyProgress] = useState<{ current: number; total: number; message: string } | null>(null);
  const [applyError, setApplyError] = useState("");
  const [applySourceExtraRows, setApplySourceExtraRows] = useState<ScheduleRow[]>([]);
  const [loadingApplySource, setLoadingApplySource] = useState(false);

  // Lock Teacher Schedule states
  const [scheduleConfig, setScheduleConfig] = useState<{
    isLocked?: boolean;
    lockedAt?: string | null;
    lockedByUid?: string | null;
    lockedByName?: string | null;
    lockReason?: string;
  } | null>(null);
  const [toggleLockModalOpen, setToggleLockModalOpen] = useState(false);
  const [lockingSchedule, setLockingSchedule] = useState(false);
  const [lockReasonInput, setLockReasonInput] = useState("");

  // Sync school level for bgh
  useEffect(() => {
    if (role === "bgh" && bghSchoolLevel && bghSchoolLevel !== "all") {
      setSelectedSchoolLevel(bghSchoolLevel);
      setExportSchoolName(bghSchoolLevel === "primary" ? "TRƯỜNG TIỂU HỌC" : "TRƯỜNG THCS");
    }
  }, [role, bghSchoolLevel]);

  // Sync manager department for totruong
  useEffect(() => {
    if (role === "totruong" && managerDepartmentId) {
      setSelectedDepartmentId(managerDepartmentId);
    } else {
      setSelectedDepartmentId("");
    }
  }, [role, managerDepartmentId]);

  // Query schedules for selected week
  useEffect(() => {
    if (authLoading || !role) return;
    if (role === "totruong" && !managerDepartmentId) {
      setError("Tài khoản tổ trưởng chưa được gán bộ môn phụ trách.");
      setLoading(false);
      return;
    }
    setLoading(true);
    const schedulesQuery = role === "totruong"
      ? query(
          collection(firestore, "schedules"),
          where("departmentId", "==", managerDepartmentId),
          where("weekStart", "==", selectedWeek),
        )
      : query(
          collection(firestore, "schedules"),
          where("weekStart", "==", selectedWeek),
        );
    return onSnapshot(
      schedulesQuery,
      (snapshot) => {
        setRows(snapshot.docs.map((document) => normalizeSchedulePeriodRange({ ...document.data(), id: document.id })));
        setLoading(false);
      },
      (snapshotError) => {
        setError(`Không thể tải thời khóa biểu: ${firebaseDataErrorMessage(snapshotError)}`);
        setLoading(false);
      },
    );
  }, [authLoading, managerDepartmentId, role, selectedWeek]);

  // Fetch extra schedules when exporting a week other than selectedWeek
  useEffect(() => {
    if (!exportOpen) return;
    if (exportWeekStart === selectedWeek) {
      setExportExtraRows([]);
      return;
    }
    let active = true;
    const fetchExportSchedules = async () => {
      try {
        const q = role === "totruong"
          ? query(collection(firestore, "schedules"), where("departmentId", "==", managerDepartmentId), where("weekStart", "==", exportWeekStart))
          : query(collection(firestore, "schedules"), where("weekStart", "==", exportWeekStart));
        const snap = await getDocs(q);
        if (active) {
          setExportExtraRows(snap.docs.map((doc) => normalizeSchedulePeriodRange({ ...doc.data(), id: doc.id })));
        }
      } catch (err) {
        console.warn("Lỗi tải lịch tuần xuất:", err);
      }
    };
    fetchExportSchedules();
    return () => { active = false; };
  }, [exportOpen, exportWeekStart, managerDepartmentId, role, selectedWeek]);

  // Fetch extra schedules when applying from a week other than selectedWeek
  useEffect(() => {
    if (!applyModalOpen) return;
    if (applySourceWeek === selectedWeek) {
      setApplySourceExtraRows([]);
      return;
    }
    let active = true;
    setLoadingApplySource(true);
    const fetchApplySourceSchedules = async () => {
      try {
        const q = role === "totruong"
          ? query(collection(firestore, "schedules"), where("departmentId", "==", managerDepartmentId), where("weekStart", "==", applySourceWeek))
          : query(collection(firestore, "schedules"), where("weekStart", "==", applySourceWeek));
        const snap = await getDocs(q);
        if (active) {
          setApplySourceExtraRows(snap.docs.map((doc) => normalizeSchedulePeriodRange({ ...doc.data(), id: doc.id })));
        }
      } catch (err) {
        console.warn("Lỗi tải lịch tuần nguồn đồng bộ:", err);
      } finally {
        if (active) setLoadingApplySource(false);
      }
    };
    fetchApplySourceSchedules();
    return () => { active = false; };
  }, [applyModalOpen, applySourceWeek, managerDepartmentId, role, selectedWeek]);

  // Listen to Schedule Lock Config
  useEffect(() => {
    const unsub = onSnapshot(
      doc(firestore, "publicSettings", "scheduleConfig"),
      (snapshot) => {
        if (snapshot.exists()) {
          setScheduleConfig(snapshot.data() as any);
        } else {
          setScheduleConfig(null);
        }
      },
      (err) => {
        console.warn("Không thể tải cấu hình khóa lịch:", err);
      }
    );
    return () => unsub();
  }, []);

  // Query catalogs
  useEffect(() => {
    if (authLoading || !role) return;
    setCatalogError("");
    const watchTeachersForDepartment = () => {
      let primaryDocs: CatalogRow[] = [];
      let secondaryDocs: CatalogRow[] = [];
      const syncMerged = () => {
        const merged = new Map<string, CatalogRow>();
        [...primaryDocs, ...secondaryDocs].forEach((row) => merged.set(row.id, row));
        setTeachers(activeCatalogRows(Array.from(merged.values())));
      };
      const unsubPrimary = onSnapshot(
        query(collection(firestore, "teachers"), where("departmentId", "==", managerDepartmentId), limit(500)),
        (snapshot) => {
          primaryDocs = snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
          syncMerged();
        },
        (snapshotError) => setCatalogError(`Không thể tải dữ liệu teachers: ${firebaseDataErrorMessage(snapshotError)}`),
      );
      const unsubSecondary = onSnapshot(
        query(collection(firestore, "teachers"), where("secondaryDepartmentIds", "array-contains", managerDepartmentId), limit(500)),
        (snapshot) => {
          secondaryDocs = snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
          syncMerged();
        },
        (snapshotError) => setCatalogError(`Không thể tải dữ liệu teachers: ${firebaseDataErrorMessage(snapshotError)}`),
      );
      return () => {
        unsubPrimary();
        unsubSecondary();
      };
    };
    const watchCatalog = (collectionName: string, setter: (rows: CatalogRow[]) => void, timeSlot = false) => {
      const scopedQuery = query(collection(firestore, collectionName), limit(500));
      return onSnapshot(
        scopedQuery,
        (snapshot) => {
          let catalogRows: CatalogRow[] = snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
          if (role === "totruong" && collectionName === "subjects") {
            catalogRows = catalogRows.filter((row) => row.departmentId === managerDepartmentId);
          }
          setter(timeSlot ? activeTimeSlotRows(catalogRows) : activeCatalogRows(catalogRows));
        },
        (snapshotError) => setCatalogError(`Không thể tải dữ liệu ${collectionName}: ${firebaseDataErrorMessage(snapshotError)}`),
      );
    };
    const unsubscribers = [
      role === "totruong" ? watchTeachersForDepartment() : watchCatalog("teachers", setTeachers),
      watchCatalog("subjects", setSubjects),
      watchCatalog("classes", setClasses),
      watchCatalog("rooms", setRooms),
      watchCatalog("campuses", setCampuses),
      watchCatalog("departments", setDepartments),
      watchCatalog("semesters", setSemesters),
      watchCatalog("timeSlots", setTimeSlots, true),
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [authLoading, managerDepartmentId, role]);

  // Filtered lists based on secondary filters
  const filteredCatalogClasses = useMemo(() => {
    return classes.filter((cls) => {
      if (selectedSchoolLevel && catalogSchoolLevel(cls) !== selectedSchoolLevel) return false;
      return true;
    });
  }, [classes, selectedSchoolLevel]);

  const filteredCatalogTeachers = useMemo(() => {
    return teachers.filter((teacher) => {
      if (selectedDepartmentId && !getTeacherDepartmentIds(teacher).includes(selectedDepartmentId)) return false;
      if (selectedSchoolLevel && !teacherSchoolLevels(teacher).includes(selectedSchoolLevel)) return false;
      return true;
    });
  }, [teachers, selectedDepartmentId, selectedSchoolLevel]);

  // Auto select default class/teacher when catalogs load
  useEffect(() => {
    const list = filteredCatalogClasses.length > 0 ? filteredCatalogClasses : classes;
    if (list.length > 0 && (!selectedClassId || !list.some((c) => c.id === selectedClassId))) {
      setSelectedClassId(list[0].id);
    }
  }, [classes, filteredCatalogClasses, selectedClassId]);

  useEffect(() => {
    const list = filteredCatalogTeachers.length > 0 ? filteredCatalogTeachers : teachers;
    if (list.length > 0 && (!selectedTeacherId || !list.some((t) => t.id === selectedTeacherId))) {
      setSelectedTeacherId(list[0].id);
    }
  }, [teachers, filteredCatalogTeachers, selectedTeacherId]);

  useEffect(() => {
    if (!selectedRoomId && rooms.length > 0) {
      setSelectedRoomId(rooms[0].id);
    }
  }, [rooms, selectedRoomId]);

  // Query availability for admin
  useEffect(() => {
    if (authLoading || role !== "admin") {
      setAvailabilityRows([]);
      setAvailabilityLoading(false);
      return;
    }
    setAvailabilityLoading(true);
    setAvailabilityError("");
    const availabilityQuery = query(
      collection(firestore, "teacherAvailability"),
      where("status", "==", "submitted"),
      limit(500),
    );
    return onSnapshot(
      availabilityQuery,
      (snapshot) => {
        setAvailabilityRows(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })));
        setAvailabilityLoading(false);
      },
      (snapshotError) => {
        setAvailabilityError(`Không thể tải đăng ký khung giờ trống: ${firebaseDataErrorMessage(snapshotError)}`);
        setAvailabilityLoading(false);
      },
    );
  }, [authLoading, role]);

  // Filter schedules for the current active view
  const currentWeekSchedules = useMemo(() => {
    return rows.filter((row) => {
      if (row.status === "cancelled") return false;
      if (textValue(row.weekStart) !== selectedWeek) return false;
      const day = Number(row.dayOfWeek || 0);
      if (day < 2 || day > 6) return false; // Chỉ hiển thị Thứ 2 - Thứ 6

      // Filter by Scope
      if (viewScope === "class" && selectedClassId && row.classId !== selectedClassId) return false;
      if (viewScope === "teacher" && selectedTeacherId && (row.actualTeacherId || row.teacherId) !== selectedTeacherId) return false;
      if (viewScope === "room" && selectedRoomId && row.roomId !== selectedRoomId) return false;

      // Filter by Level
      if (selectedSchoolLevel) {
        const cls = classes.find((c) => c.id === row.classId);
        const lvl = row.schoolLevel || catalogSchoolLevel(cls);
        if (lvl && lvl !== selectedSchoolLevel) return false;
      }

      // Filter by Department
      if (selectedDepartmentId && row.departmentId !== selectedDepartmentId) return false;

      // Filter by search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const teacherName = (catalogName(teachers, row.actualTeacherId || row.teacherId) || "").toLowerCase();
        const className = (catalogName(classes, row.classId) || "").toLowerCase();
        const subjectName = (catalogName(subjects, row.subjectId) || "").toLowerCase();
        const roomName = (catalogName(rooms, row.roomId) || "").toLowerCase();
        if (!teacherName.includes(q) && !className.includes(q) && !subjectName.includes(q) && !roomName.includes(q)) {
          return false;
        }
      }

      return true;
    });
  }, [classes, rows, rooms, searchQuery, selectedClassId, selectedDepartmentId, selectedRoomId, selectedSchoolLevel, selectedTeacherId, selectedWeek, subjects, teachers, viewScope]);

  // Period matrix structure
  const activeLevelForSlots = useMemo(() => {
    if (viewScope === "class" && selectedClassId) {
      const cls = classes.find((c) => c.id === selectedClassId);
      return catalogSchoolLevel(cls) || "secondary";
    }
    return selectedSchoolLevel || "secondary";
  }, [classes, selectedClassId, selectedSchoolLevel, viewScope]);

  const levelTimeSlots = useMemo(() => {
    const slots = timeSlotsForLevel(timeSlots, activeLevelForSlots);
    if (slots.length > 0) return slots;
    return timeSlots;
  }, [activeLevelForSlots, timeSlots]);

  // Standard Vietnam school periods (Sáng 1-5, Chiều 6-10)
  const morningPeriods = useMemo(() => {
    const configured = levelTimeSlots.filter((slot) => periodNumber(slot) <= 5);
    if (configured.length > 0) return configured;
    return [
      { id: "slot-1", periodNumber: 1, name: "Tiết 1", startTime: "07:00", endTime: "07:45" },
      { id: "slot-2", periodNumber: 2, name: "Tiết 2", startTime: "07:50", endTime: "08:35" },
      { id: "slot-3", periodNumber: 3, name: "Tiết 3", startTime: "08:55", endTime: "09:40" },
      { id: "slot-4", periodNumber: 4, name: "Tiết 4", startTime: "09:45", endTime: "10:30" },
      { id: "slot-5", periodNumber: 5, name: "Tiết 5", startTime: "10:35", endTime: "11:20" },
    ] as CatalogRow[];
  }, [levelTimeSlots]);

  const afternoonPeriods = useMemo(() => {
    const configured = levelTimeSlots.filter((slot) => periodNumber(slot) > 5 && periodNumber(slot) <= 10);
    if (configured.length > 0) return configured;
    return [
      { id: "slot-6", periodNumber: 6, name: "Tiết 6", startTime: "13:00", endTime: "13:45" },
      { id: "slot-7", periodNumber: 7, name: "Tiết 7", startTime: "13:50", endTime: "14:35" },
      { id: "slot-8", periodNumber: 8, name: "Tiết 8", startTime: "14:50", endTime: "15:35" },
      { id: "slot-9", periodNumber: 9, name: "Tiết 9", startTime: "15:40", endTime: "16:25" },
      { id: "slot-10", periodNumber: 10, name: "Tiết 10", startTime: "16:30", endTime: "17:15" },
    ] as CatalogRow[];
  }, [levelTimeSlots]);

  // Statistics for the selected entity (Class / Teacher / Room)
  const currentEntityStats = useMemo(() => {
    const totalPeriodsCount = currentWeekSchedules.reduce((acc, curr) => {
      const start = Number(curr.startPeriod || 0);
      const end = Number(curr.endPeriod || start + 1);
      return acc + Math.max(1, end - start);
    }, 0);

    const morningCount = currentWeekSchedules.reduce((acc, curr) => {
      const start = Number(curr.startPeriod || 0);
      const end = Number(curr.endPeriod || start + 1);
      let count = 0;
      for (let p = start; p < end; p++) {
        if (p <= 5) count++;
      }
      return acc + count;
    }, 0);

    const afternoonCount = totalPeriodsCount - morningCount;

    // Check for period conflicts in the currently filtered view
    const slotSchedulesMap = new Map<string, ScheduleRow[]>();
    currentWeekSchedules.forEach((curr) => {
      const day = Number(curr.dayOfWeek || 0);
      const start = Number(curr.startPeriod || 0);
      const end = Number(curr.endPeriod || start + 1);
      for (let p = start; p < end; p++) {
        const key = `${day}-${p}`;
        const list = slotSchedulesMap.get(key) || [];
        list.push(curr);
        slotSchedulesMap.set(key, list);
      }
    });

    let hasConflict = false;
    for (const [, schedules] of slotSchedulesMap.entries()) {
      if (schedules.length <= 1) continue;
      // Allow combined GDTC classes (max 2, both are GDTC, different classes)
      const isAllowedGdtcCombine = schedules.length === 2 && schedules.every((sch) => {
        const subjectName = catalogName(subjects, sch.subjectId) || sch.subjectName || "";
        const norm = subjectName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/\s+/g, "");
        return norm.includes("theduc") || norm.includes("gdtc") || norm.includes("thechat") || norm === "td";
      }) && schedules[0].classId !== schedules[1].classId && (
        viewScope === "teacher" ||
        viewScope === "room" ||
        (schedules[0].actualTeacherId || schedules[0].teacherId) === (schedules[1].actualTeacherId || schedules[1].teacherId)
      );

      if (!isAllowedGdtcCombine) {
        hasConflict = true;
        break;
      }
    }

    const activeDaysCount = new Set(currentWeekSchedules.map((r) => Number(r.dayOfWeek))).size;

    return {
      totalPeriods: totalPeriodsCount,
      morningPeriods: morningCount,
      afternoonPeriods: afternoonCount,
      activeDays: activeDaysCount,
      hasConflict,
    };
  }, [currentWeekSchedules, subjects, viewScope]);

  // Teacher availability slots for quick visual scheduling
  const selectedTeacherAvailabilitySlots = useMemo(() => {
    if (viewScope !== "teacher" || !selectedTeacherId) return new Set<string>();
    const avail = availabilityRows.find((row) => row.teacherId === selectedTeacherId);
    if (!avail) return new Set<string>();
    const approved = approvedAvailabilitySlots(avail);
    const set = new Set<string>();
    approved.forEach((slotStr) => {
      const parsed = resolveAvailabilitySlot(slotStr, timeSlots);
      if (parsed) {
        set.add(`${parsed.dayOfWeek}-${parsed.period}`);
      }
    });
    return set;
  }, [availabilityRows, selectedTeacherId, timeSlots, viewScope]);

  const selectedScheduleSet = useMemo(() => new Set(selectedScheduleIds), [selectedScheduleIds]);

  const canManageScheduleRow = (row: ScheduleRow) => {
    if (role === "admin") return true;
    if (role === "totruong") return row.departmentId === managerDepartmentId;
    if (role === "bgh") {
      if (!bghSchoolLevel || bghSchoolLevel === "all") return true;
      const lvl = row.schoolLevel || catalogSchoolLevel(classes.find((c) => c.id === row.classId));
      return lvl === bghSchoolLevel;
    }
    return false;
  };

  const manageableCurrentSchedules = useMemo(
    () => currentWeekSchedules.filter((row) => {
      if (role === "admin") return true;
      if (role === "totruong") return row.departmentId === managerDepartmentId;
      if (role === "bgh") {
        if (!bghSchoolLevel || bghSchoolLevel === "all") return true;
        const lvl = row.schoolLevel || catalogSchoolLevel(classes.find((c) => c.id === row.classId));
        return lvl === bghSchoolLevel;
      }
      return false;
    }),
    [bghSchoolLevel, classes, currentWeekSchedules, managerDepartmentId, role],
  );

  useEffect(() => {
    const validIds = new Set(manageableCurrentSchedules.map((row) => row.id));
    setSelectedScheduleIds((current) => {
      const next = current.filter((id) => validIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [manageableCurrentSchedules]);

  // FullCalendar events with distinct subject colors
  const calendarEvents = useMemo(() => {
    return currentWeekSchedules.map((row) => {
      const subjectTitle = row.subjectName || catalogName(subjects, row.subjectId) || row.subjectId || "Môn học";
      const hex = getSubjectHexColor(subjectTitle, row.subjectId);
      const isSelected = selectionMode && selectedScheduleSet.has(row.id);
      return {
        id: row.id,
        title: `${isSelected ? "✓ " : ""}${subjectTitle} · ${row.className || catalogName(classes, row.classId) || row.classId || "Lớp"}`,
        start: timeAtBoundary(row, timeSlots, classes, "start"),
        end: timeAtBoundary(row, timeSlots, classes, "end"),
        backgroundColor: isSelected ? "#e11d48" : hex,
        borderColor: isSelected ? "#881337" : "transparent",
        extendedProps: { row },
      };
    });
  }, [classes, currentWeekSchedules, selectedScheduleSet, selectionMode, subjects, timeSlots]);

  const calendarStart = textValue(timeSlots[0]?.startTime) || "06:30:00";
  const calendarEnd = textValue(timeSlots[timeSlots.length - 1]?.endTime) || "19:00:00";

  // Form helpers & dependencies
  const selectedTeacher = useMemo(() => selectedCatalogRow(teachers, form.teacherId), [form.teacherId, teachers]);
  const teacherDepartmentId = textValue(selectedTeacher?.departmentId);
  const teacherDepartmentIds = useMemo(() => getTeacherDepartmentIds(selectedTeacher), [selectedTeacher]);
  const selectedSubject = useMemo(() => selectedCatalogRow(subjects, form.subjectId), [form.subjectId, subjects]);
  const subjectDepartmentId = textValue(selectedSubject?.departmentId);
  const selectedClass = useMemo(() => selectedCatalogRow(classes, form.classId), [classes, form.classId]);
  const selectedClassLevel = catalogSchoolLevel(selectedClass);
  const selectedFormTimeSlots = useMemo(
    () => timeSlotsForLevel(timeSlots, selectedClassLevel),
    [selectedClassLevel, timeSlots],
  );
  const selectedSemester = useMemo(() => selectedCatalogRow(semesters, form.semesterId), [form.semesterId, semesters]);

  const filteredFormTeachers = useMemo(() => teachers.filter((teacher) => {
    if (role === "bgh" && bghSchoolLevel && bghSchoolLevel !== "all") {
      if (!teacherSchoolLevels(teacher).includes(bghSchoolLevel)) return false;
    }
    return teacher.id === form.teacherId || (
      teacherMatchesClass(teacher, selectedClass)
      && teacherCanTeachSubjectAtClass(teacher, selectedSubject, selectedClass)
    );
  }), [bghSchoolLevel, form.teacherId, role, selectedClass, selectedSubject, teachers]);

  const filteredFormSubjects = useMemo(() => subjects.filter((subject) => {
    if (role === "bgh" && bghSchoolLevel && bghSchoolLevel !== "all") {
      const subjectLevel = catalogSchoolLevel(subject);
      if (subjectLevel && subjectLevel !== bghSchoolLevel) return false;
    }
    return subject.id === form.subjectId || (
      subjectMatchesClass(subject, selectedClass)
      && teacherCanTeachSubjectAtClass(selectedTeacher, subject, selectedClass)
    );
  }), [bghSchoolLevel, form.subjectId, role, selectedClass, selectedTeacher, subjects]);

  const filteredFormClasses = useMemo(() => classes.filter((schoolClass) => {
    if (role === "bgh" && bghSchoolLevel && bghSchoolLevel !== "all") {
      if (catalogSchoolLevel(schoolClass) !== bghSchoolLevel) return false;
    }
    return schoolClass.id === form.classId || (
      subjectMatchesClass(selectedSubject, schoolClass)
      && teacherMatchesClass(selectedTeacher, schoolClass)
      && teacherCanTeachSubjectAtClass(selectedTeacher, selectedSubject, schoolClass)
    );
  }), [bghSchoolLevel, classes, form.classId, role, selectedSubject, selectedTeacher]);

  const catalogFields: { key: Exclude<CatalogFieldKey, "departmentId">; label: string; options: CatalogRow[] }[] = [
    { key: "teacherId", label: "Giáo viên", options: filteredFormTeachers },
    { key: "subjectId", label: "Môn học", options: filteredFormSubjects },
    { key: "classId", label: "Lớp học", options: filteredFormClasses },
    { key: "roomId", label: "Phòng học", options: rooms },
    { key: "campusId", label: "Cơ sở", options: campuses },
    { key: "semesterId", label: "Học kỳ", options: semesters },
  ];

  const adjunctAvailabilityRows = useMemo(
    () => availabilityRows.filter((row) => teachers.find((teacher) => teacher.id === row.teacherId)?.teacherType === "thinh_giang"),
    [availabilityRows, teachers],
  );
  const selectedAvailability = useMemo(
    () => adjunctAvailabilityRows.find((row) => row.teacherId === form.teacherId && row.semesterId === form.semesterId) ?? null,
    [adjunctAvailabilityRows, form.semesterId, form.teacherId],
  );
  const selectedTeacherIsAdjunct = selectedTeacher?.teacherType === "thinh_giang";
  const selectedAvailabilityReviewStatus = selectedAvailability ? reviewStatusOf(selectedAvailability) : "not_submitted";
  const selectedAvailabilityCovers = !selectedTeacherIsAdjunct || availabilityCoversSelection(
    selectedAvailability,
    selectedClassLevel,
    Number(form.dayOfWeek),
    Number(form.startPeriod),
    Number(form.endPeriod),
    timeSlots,
  );
  const selectedAvailabilityIssue = selectedTeacherIsAdjunct
    ? !selectedAvailability
      ? "Giáo viên chưa gửi đăng ký khung giờ trống cho học kỳ này."
      : selectedAvailabilityReviewStatus === "pending"
        ? "Đăng ký khung giờ trống đang chờ duyệt."
        : selectedAvailabilityReviewStatus === "rejected"
          ? `Đăng ký khung giờ trống chưa được duyệt${selectedAvailability.reviewNote ? `: ${selectedAvailability.reviewNote}` : "."}`
          : !selectedAvailabilityCovers
            ? "Thứ và tiết đang chọn không nằm trong khung giờ đã được duyệt của giáo viên."
            : ""
    : "";
  const sortedAvailabilityRows = useMemo(
    () => [...adjunctAvailabilityRows].sort((first, second) => {
      const order = { pending: 0, approved: 1, rejected: 2, not_submitted: 3 } as const;
      const statusDiff = order[reviewStatusOf(first)] - order[reviewStatusOf(second)];
      if (statusDiff !== 0) return statusDiff;
      const firstTeacher = teachers.find((row) => row.id === first.teacherId);
      const secondTeacher = teachers.find((row) => row.id === second.teacherId);
      return primaryCatalogName(firstTeacher ?? first).localeCompare(primaryCatalogName(secondTeacher ?? second), "vi");
    }),
    [adjunctAvailabilityRows, teachers],
  );

  const exportSourceRows = exportWeekStart === selectedWeek ? rows : exportExtraRows;

  const exportFilteredClasses = useMemo(() => {
    return classes.filter((cls) => {
      if (exportSchoolLevel && catalogSchoolLevel(cls) !== exportSchoolLevel) return false;
      return true;
    });
  }, [classes, exportSchoolLevel]);

  const exportCandidateRows = useMemo(
    () => exportSourceRows.filter((row) => {
      if (row.status === "cancelled") return false;
      if (textValue(row.weekStart) !== exportWeekStart) return false;
      if (exportClassId && textValue(row.classId) !== exportClassId) return false;
      const cls = classes.find((c) => c.id === row.classId);
      const lvl = row.schoolLevel || catalogSchoolLevel(cls);
      if (exportSchoolLevel && lvl && lvl !== exportSchoolLevel) return false;
      if (role === "bgh" && bghSchoolLevel && bghSchoolLevel !== "all" && lvl !== bghSchoolLevel) return false;
      if (!exportOnlyReady) return true;
      const confirmationStatus = textValue(row.confirmationStatus);
      return row.status !== "needs_attention"
        && !["cho_xac_nhan", "tu_choi", "qua_han", "da_huy"].includes(confirmationStatus);
    }),
    [bghSchoolLevel, classes, exportClassId, exportOnlyReady, exportSchoolLevel, exportSourceRows, exportWeekStart, role],
  );

  const exportClassCount = useMemo(
    () => new Set(exportCandidateRows.map((row) => textValue(row.classId)).filter(Boolean)).size,
    [exportCandidateRows],
  );

  const departmentSummary = teacherDepartmentIds.length > 0
    ? teacherDepartmentIds.map((id) => catalogName(departments, id) || id).join(" / ")
    : form.teacherId
      ? "Hồ sơ giáo viên chưa có bộ môn. Vui lòng cập nhật ở trang Giáo viên."
      : "Chọn giáo viên trước, hệ thống sẽ tự lấy bộ môn từ hồ sơ giáo viên.";
  const isSubjectDeptMatch = !subjectDepartmentId || teacherDepartmentIds.length === 0 || teacherDepartmentIds.includes(subjectDepartmentId);
  const subjectDepartmentWarning = form.teacherId && subjectDepartmentId && !isSubjectDeptMatch
    ? `Môn học đang thuộc bộ môn ${catalogName(departments, subjectDepartmentId) || subjectDepartmentId}, khác bộ môn của giáo viên (${departmentSummary}).`
    : "";

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function openCreate(prefill?: Partial<FormState>) {
    setEditingSchedule(null);
    setForm({
      ...initialForm,
      weekStart: selectedWeek,
      semesterId: semesters[0]?.id || "",
      ...(viewScope === "class" && selectedClassId ? { classId: selectedClassId } : {}),
      ...(viewScope === "teacher" && selectedTeacherId ? {
        teacherId: selectedTeacherId,
        departmentId: textValue(teachers.find((t) => t.id === selectedTeacherId)?.departmentId),
      } : {}),
      ...(viewScope === "room" && selectedRoomId ? { roomId: selectedRoomId } : {}),
      ...prefill,
    });
    setFormError("");
    setOpen(true);
  }

  function openEdit(row: ScheduleRow) {
    setEditingSchedule(row);
    setForm(formFromSchedule(row));
    setFormError("");
    setDetail(null);
    setOpen(true);
  }

  function setCatalogField(key: CatalogFieldKey, value: string) {
    setForm((current) => {
      const next: FormState = { ...current, [key]: value };
      if (key === "teacherId") {
        const teacher = teachers.find((row) => row.id === value);
        const tDept = textValue(teacher?.departmentId);
        const tDeptIds = getTeacherDepartmentIds(teacher);
        const currentSub = subjects.find((row) => row.id === next.subjectId);
        const subDept = textValue(currentSub?.departmentId);
        if (subDept && tDeptIds.includes(subDept)) {
          next.departmentId = subDept;
        } else {
          next.departmentId = tDept;
        }
        if (textValue(teacher?.campusId)) next.campusId = textValue(teacher?.campusId);
        if (teacher?.teacherType !== "thinh_giang") next.confirmationDeadline = "";
      }
      if (key === "subjectId") {
        const subject = subjects.find((row) => row.id === value);
        const subDept = textValue(subject?.departmentId);
        const teacher = teachers.find((row) => row.id === next.teacherId);
        const tDeptIds = getTeacherDepartmentIds(teacher);
        if (subDept && tDeptIds.includes(subDept)) {
          next.departmentId = subDept;
        } else if (subDept && !next.teacherId && !next.departmentId) {
          next.departmentId = subDept;
        }
      }
      if (key === "classId") {
        const schoolClass = classes.find((row) => row.id === value);
        const level = catalogSchoolLevel(schoolClass);
        const levelSlots = timeSlotsForLevel(timeSlots, level);
        const firstPeriod = String(periodNumber(levelSlots[0]) || 1);
        next.startPeriod = firstPeriod;
        next.endPeriod = firstPeriod;
      }
      if (key === "roomId") {
        const room = rooms.find((row) => row.id === value);
        if (textValue(room?.campusId)) next.campusId = textValue(room?.campusId);
      }
      return next;
    });
  }

  function openCreateFromAvailability(row: AvailabilityRow, slot: unknown) {
    const parsed = resolveAvailabilitySlot(slot, timeSlots);
    if (!parsed) return;
    const teacher = teachers.find((item) => item.id === row.teacherId);
    const firstPeriod = String(parsed.period);
    setEditingSchedule(null);
    setForm({
      ...initialForm,
      teacherId: String(row.teacherId ?? ""),
      departmentId: textValue(teacher?.departmentId),
      campusId: textValue(teacher?.campusId),
      semesterId: String(row.semesterId ?? ""),
      weekStart: selectedWeek,
      dayOfWeek: String(parsed.dayOfWeek),
      startPeriod: firstPeriod,
      endPeriod: firstPeriod,
      confirmationDeadline: dateTimeLocalValue(new Date(Date.now() + 24 * 60 * 60 * 1000)),
    });
    setFormError("");
    setOpen(true);
  }

  async function reviewAvailability(row: AvailabilityRow, decision: "approved" | "rejected") {
    const note = decision === "rejected"
      ? window.prompt("Nhập lý do từ chối để giáo viên điều chỉnh:")?.trim()
      : "";
    if (decision === "rejected" && !note) return;
    setReviewingAvailabilityId(row.id);
    setAvailabilityError("");
    try {
      await reviewTeacherAvailability({ availabilityId: row.id, decision, note });
      toast.success(decision === "approved" ? "Đã duyệt khung giờ trống." : "Đã từ chối đăng ký và gửi lý do cho giáo viên.");
    } catch (reviewError) {
      setAvailabilityError(firebaseErrorMessage(reviewError));
    } finally {
      setReviewingAvailabilityId("");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setFormError("");
    try {
      const scheduleDepartmentId = (subjectDepartmentId && teacherDepartmentIds.includes(subjectDepartmentId))
        ? subjectDepartmentId
        : (teacherDepartmentId || form.departmentId);
      if (!scheduleDepartmentId) throw new Error("Hồ sơ giáo viên chưa có bộ môn. Vui lòng cập nhật bộ môn trước khi tạo lịch.");
      if (subjectDepartmentWarning) throw new Error(subjectDepartmentWarning);
      if (!subjectMatchesClass(selectedSubject, selectedClass)) throw new Error("Môn học không phù hợp với cấp học/khối của lớp đã chọn.");
      if (!teacherMatchesClass(selectedTeacher, selectedClass)) throw new Error("Giáo viên chưa được phân công phụ trách cấp học của lớp đã chọn.");
      if (!teacherCanTeachSubjectAtClass(selectedTeacher, selectedSubject, selectedClass)) throw new Error("Giáo viên chưa được phân công dạy môn này ở khối của lớp đã chọn.");
      if (!selectedClassLevel) throw new Error("Lớp chưa được cấu hình cấp học/khối hợp lệ.");
      if (selectedFormTimeSlots.length === 0) throw new Error(selectedClassLevel === "primary"
        ? "Chưa cấu hình tiết học dành cho Tiểu học."
        : "Chưa cấu hình tiết học dành cho THCS.");
      const lastPeriod = Number(form.endPeriod);
      const startPeriod = Number(form.startPeriod);
      if (lastPeriod < startPeriod) throw new Error("Tiết cuối không được nhỏ hơn tiết bắt đầu.");
      const configuredPeriods = new Set(selectedFormTimeSlots.map(periodNumber));
      for (let period = startPeriod; period <= lastPeriod; period += 1) {
        if (!configuredPeriods.has(period)) throw new Error(`Tiết ${period} chưa được cấu hình cho ${selectedClassLevel === "primary" ? "Tiểu học" : "THCS"}.`);
      }
      const schoolYearId = textValue(selectedSemester?.schoolYearId);
      if (!schoolYearId) throw new Error("Học kỳ chưa được liên kết với năm học. Vui lòng cập nhật học kỳ trước.");
      if (selectedTeacherIsAdjunct) {
        if (selectedAvailabilityIssue) throw new Error(selectedAvailabilityIssue);
        if (!form.confirmationDeadline) throw new Error("Cần đặt hạn xác nhận cho giáo viên thỉnh giảng.");
        if (new Date(form.confirmationDeadline).getTime() <= Date.now()) throw new Error("Hạn xác nhận phải là thời điểm trong tương lai.");
      }

      const payload: ScheduleInput = {
        ...(editingSchedule ? { id: editingSchedule.id } : {}),
        teacherId: form.teacherId,
        subjectId: form.subjectId,
        classId: form.classId,
        roomId: form.roomId,
        campusId: form.campusId,
        departmentId: scheduleDepartmentId,
        semesterId: form.semesterId,
        schoolYearId,
        weekStart: form.weekStart,
        dayOfWeek: Number(form.dayOfWeek),
        startPeriod,
        endPeriod: lastPeriod + 1,
        status: "scheduled",
        cancellationReason: "",
        ...(selectedTeacherIsAdjunct
          ? { confirmationDeadline: new Date(form.confirmationDeadline).toISOString() }
          : {}),
      };
      await createOrUpdateSchedule(payload);
      toast.success(editingSchedule ? "Đã cập nhật lịch dạy." : "Đã tạo lịch dạy.");
      setOpen(false);
      setEditingSchedule(null);
      setForm(initialForm);
    } catch (submitError) {
      setFormError(firebaseErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  }

  function openExport(level?: "primary" | "secondary" | "all") {
    setExportError("");
    const targetLevel = level === "all" ? "" : (level ?? (bghSchoolLevel !== "all" ? bghSchoolLevel : ""));
    setExportSchoolLevel(targetLevel);
    if (targetLevel === "primary") {
      setExportSchoolName("TRƯỜNG TIỂU HỌC");
    } else if (targetLevel === "secondary") {
      setExportSchoolName("TRƯỜNG THCS");
    } else {
      setExportSchoolName("TRƯỜNG PHỔ THÔNG LIÊN CẤP");
    }
    setExportClassId("");
    setExportOpen(true);
  }

  function openApply(level?: "primary" | "secondary" | "all") {
    setApplyError("");
    const targetLevel = level ?? (bghSchoolLevel !== "all" ? bghSchoolLevel : "all");
    setApplySchoolLevel(targetLevel);
    setApplyScope(targetLevel === "all" ? "all" : "level");
    setApplySourceWeek(selectedWeek);
    setApplyTargetMode("single");
    setApplyTargetWeek(addDaysDateOnly(selectedWeek, 7));
    setApplyWeeksCount(1);
    setApplyModalOpen(true);
  }

  function exportStudentTimetable() {
    setExportError("");
    setExporting(true);
    try {
      if (!exportWeekStart) throw new Error("Vui lòng chọn tuần cần xuất.");
      if (exportCandidateRows.length === 0) {
        throw new Error(exportOnlyReady
          ? "Không có lịch đã sẵn sàng để xuất trong tuần và lớp đã chọn."
          : "Không có lịch trong tuần và lớp đã chọn.");
      }

      const workbook = buildStudentTimetableWorkbook({
        schoolName: exportSchoolName,
        weekStart: exportWeekStart,
        classId: exportClassId || undefined,
        schedules: exportCandidateRows,
        classes,
        subjects,
        teachers,
        rooms,
        timeSlots,
      });
      downloadStudentTimetableWorkbook(workbook);
      toast.success(`Đã xuất thời khóa biểu ${workbook.worksheetCount} lớp, ${workbook.scheduleCount} lịch.`);
      setExportOpen(false);
    } catch (exportFailure) {
      setExportError(exportFailure instanceof Error ? exportFailure.message : "Không thể xuất thời khóa biểu.");
    } finally {
      setExporting(false);
    }
  }

  function exportMasterTimetable(level: "primary" | "secondary" | "all") {
    setMasterExporting(level);
    try {
      const targetWeek = exportOpen ? exportWeekStart : selectedWeek;
      if (!targetWeek) {
        toast.error("Vui lòng chọn tuần cần xuất.");
        return;
      }

      const sourceRows = exportOpen && exportWeekStart !== selectedWeek && exportExtraRows.length > 0 ? exportExtraRows : rows;
      const targetSchedules = sourceRows.filter((r) => {
        if (r.status === "cancelled") return false;
        if (textValue(r.weekStart) !== targetWeek) return false;
        if (exportOpen && exportOnlyReady && (r.status === "needs_attention" || r.status === "pending_confirmation")) {
          return false;
        }
        if (role === "totruong" && r.departmentId !== managerDepartmentId) return false;
        const cls = classes.find((c) => c.id === r.classId);
        const lvl = r.schoolLevel || catalogSchoolLevel(cls) || "secondary";
        if (level !== "all" && lvl !== level) return false;
        return true;
      });

      if (targetSchedules.length === 0) {
        toast.error(`Không tìm thấy lịch ${level === "primary" ? "Cấp 1" : level === "secondary" ? "Cấp 2" : "toàn trường"} trong tuần ${targetWeek}.`);
        return;
      }

      const schoolTitle = exportSchoolName || (level === "primary" ? "TRƯỜNG TIỂU HỌC" : level === "secondary" ? "TRƯỜNG THCS" : "TRƯỜNG PHỔ THÔNG LIÊN CẤP");

      const workbook = buildMasterTimetableWorkbook({
        schoolName: schoolTitle,
        weekStart: targetWeek,
        schoolLevel: level,
        schedules: targetSchedules,
        classes,
        subjects,
        teachers,
        rooms,
        timeSlots,
      });

      downloadMasterTimetableWorkbook(workbook);
      toast.success(`Đã xuất TKB tổng thể ${workbook.levelName} (${workbook.classCount} lớp, ${workbook.scheduleCount} lịch).`);
      if (exportOpen) {
        setExportOpen(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể xuất thời khóa biểu tổng thể.");
    } finally {
      setMasterExporting("");
    }
  }

  async function cancelSelectedSchedule(row: ScheduleRow) {
    const reason = window.prompt("Nhập lý do hủy lịch. Lịch đã hủy vẫn được giữ trong lịch sử:")?.trim();
    if (!reason) return;
    setCancelling(true);
    setError("");
    try {
      await createOrUpdateSchedule({
        id: row.id,
        teacherId: textValue(row.actualTeacherId) || textValue(row.teacherId),
        subjectId: textValue(row.subjectId),
        classId: textValue(row.classId),
        roomId: textValue(row.roomId),
        campusId: textValue(row.campusId),
        departmentId: textValue(row.departmentId),
        semesterId: textValue(row.semesterId),
        schoolYearId: textValue(row.schoolYearId),
        weekStart: textValue(row.weekStart),
        dayOfWeek: Number(row.dayOfWeek),
        startPeriod: Number(row.startPeriod),
        endPeriod: Number(row.endPeriod),
        status: "cancelled",
        cancellationReason: reason,
      });
      setDetail(null);
      toast.success("Đã hủy lịch và giải phóng giáo viên, lớp, phòng.");
    } catch (cancelError) {
      setError(firebaseErrorMessage(cancelError));
    } finally {
      setCancelling(false);
    }
  }

  function toggleScheduleSelection(row: ScheduleRow) {
    if (!canManageScheduleRow(row)) return;
    setSelectedScheduleIds((current) => (
      current.includes(row.id)
        ? current.filter((id) => id !== row.id)
        : [...current, row.id]
    ));
  }

  function toggleGroupSelection(groupRows: ScheduleRow[]) {
    const manageableIds = [...new Set(groupRows.filter(canManageScheduleRow).map((row) => row.id))];
    if (manageableIds.length === 0) return;
    setSelectedScheduleIds((current) => {
      const currentSet = new Set(current);
      const allSelected = manageableIds.every((id) => currentSet.has(id));
      if (allSelected) {
        return current.filter((id) => !manageableIds.includes(id));
      }
      return [...new Set([...current, ...manageableIds])];
    });
  }

  function selectAllVisibleSchedules() {
    setSelectedScheduleIds(manageableCurrentSchedules.map((row) => row.id));
  }

  function clearSelectedSchedules() {
    setSelectedScheduleIds([]);
  }

  function exitSelectionMode() {
    setSelectionMode(false);
    setSelectedScheduleIds([]);
    setBulkCancelError("");
  }

  function openBulkCancelModal() {
    if (selectedScheduleIds.length === 0) return;
    setBulkCancelError("");
    setBulkCancelModalOpen(true);
  }

  async function handleBulkCancelSchedules() {
    const reason = bulkCancelReason.trim();
    if (!reason) {
      setBulkCancelError("Vui lòng nhập lý do hủy lịch.");
      return;
    }
    const targetRows = manageableCurrentSchedules.filter((row) => selectedScheduleSet.has(row.id));
    if (targetRows.length === 0) {
      setBulkCancelError("Không có lịch hợp lệ nào được chọn.");
      return;
    }

    setBulkCancelling(true);
    setBulkCancelError("");
    setBulkCancelProgress({ current: 0, total: targetRows.length });

    let successCount = 0;
    let failCount = 0;
    const failedIds: string[] = [];
    let lastError = "";

    try {
      for (let index = 0; index < targetRows.length; index += 1) {
        const row = targetRows[index];
        setBulkCancelProgress({ current: index + 1, total: targetRows.length });
        try {
          await createOrUpdateSchedule({
            id: row.id,
            teacherId: textValue(row.actualTeacherId) || textValue(row.teacherId),
            subjectId: textValue(row.subjectId),
            classId: textValue(row.classId),
            roomId: textValue(row.roomId),
            campusId: textValue(row.campusId),
            departmentId: textValue(row.departmentId),
            semesterId: textValue(row.semesterId),
            schoolYearId: textValue(row.schoolYearId),
            weekStart: textValue(row.weekStart),
            dayOfWeek: Number(row.dayOfWeek),
            startPeriod: Number(row.startPeriod),
            endPeriod: Number(row.endPeriod),
            status: "cancelled",
            cancellationReason: reason,
          });
          successCount += 1;
        } catch (err) {
          failCount += 1;
          failedIds.push(row.id);
          lastError = firebaseErrorMessage(err);
        }
      }

      if (successCount > 0 && failCount === 0) {
        toast.success(`Đã hủy ${successCount} lịch và giải phóng giáo viên, lớp, phòng.`);
        setBulkCancelModalOpen(false);
        setSelectedScheduleIds([]);
        setSelectionMode(false);
      } else if (successCount > 0) {
        toast.warning(`Đã hủy ${successCount}/${targetRows.length} lịch (${failCount} lịch gặp lỗi).`);
        setSelectedScheduleIds(failedIds);
        setBulkCancelError(lastError || "Một số lịch không thể hủy.");
      } else {
        setBulkCancelError(lastError || "Không thể hủy các lịch đã chọn.");
      }
    } finally {
      setBulkCancelling(false);
      setBulkCancelProgress(null);
    }
  }

  // Handle Replicate / Apply Timetable to Next Weeks
  async function handleApplyToNextWeeks() {
    setApplying(true);
    setApplyError("");
    try {
      // Determine target weeks
      const targetWeeks: string[] = [];
      if (applyTargetMode === "single") {
        if (!applyTargetWeek) throw new Error("Vui lòng chọn tuần hướng đến để đồng bộ.");
        targetWeeks.push(applyTargetWeek);
      } else {
        for (let w = 1; w <= applyWeeksCount; w++) {
          targetWeeks.push(addDaysDateOnly(applySourceWeek, w * 7));
        }
      }

      if (targetWeeks.length === 0) {
        throw new Error("Vui lòng chọn ít nhất một tuần đích hướng đến.");
      }

      if (targetWeeks.includes(applySourceWeek)) {
        throw new Error(`Tuần hướng đến không được trùng với tuần nguồn sao chép (${formatWeekRange(applySourceWeek)}).`);
      }

      // Filter candidate schedules to copy from applySourceRows
      const sourceRows = applySourceWeek === selectedWeek ? rows : applySourceExtraRows;
      const candidateSchedules = sourceRows.filter((row) => {
        if (row.status === "cancelled") return false;
        if (textValue(row.weekStart) !== applySourceWeek) return false;
        const cls = classes.find((c) => c.id === row.classId);
        const lvl = row.schoolLevel || catalogSchoolLevel(cls) || "secondary";

        if (applySchoolLevel && applySchoolLevel !== "all" && lvl !== applySchoolLevel) return false;
        if (applyScope === "class" && selectedClassId && row.classId !== selectedClassId) return false;
        if (applyScope === "teacher" && selectedTeacherId && (row.actualTeacherId || row.teacherId) !== selectedTeacherId) return false;
        if (role === "totruong" && row.departmentId !== managerDepartmentId) return false;
        if (role === "bgh" && bghSchoolLevel && bghSchoolLevel !== "all" && lvl !== bghSchoolLevel) return false;
        return true;
      });

      if (candidateSchedules.length === 0) {
        const levelText = applySchoolLevel === "primary" ? "Tiểu học" : applySchoolLevel === "secondary" ? "THCS" : "";
        throw new Error(`Không có tiết học nào${levelText ? ` thuộc cấp ${levelText}` : ""} trong tuần nguồn (${formatWeekRange(applySourceWeek)}) để áp dụng.`);
      }

      let totalCopied = 0;
      let totalSkipped = 0;
      const totalTasks = candidateSchedules.length * targetWeeks.length;
      let currentTask = 0;

      for (const targetW of targetWeeks) {
        // Query target week existing schedules from database to ensure fresh check
        let existingInTarget: Array<Record<string, any>> = [];
        try {
          const targetSnap = await getDocs(
            query(collection(firestore, "schedules"), where("weekStart", "==", targetW))
          );
          existingInTarget = targetSnap.docs
            .map((doc) => ({ id: doc.id, ...(doc.data() as Record<string, any>) }))
            .filter((r: any) => r.status !== "cancelled");
        } catch (fetchErr) {
          console.warn("Không thể tải lịch tuần đích trước khi sao chép:", fetchErr);
        }

        for (const schedule of candidateSchedules) {
          currentTask++;
          const subjName = catalogName(subjects, schedule.subjectId) || schedule.subjectId || "Môn";
          const clsName = catalogName(classes, schedule.classId) || schedule.classId || "Lớp";
          setApplyProgress({
            current: currentTask,
            total: totalTasks,
            message: `Đang sao chép (${currentTask}/${totalTasks}): ${clsName} - ${subjName} (Thứ ${schedule.dayOfWeek})...`,
          });

          // Check if same class + day + startPeriod already exists in target week
          const isAlreadyPresent = existingInTarget.some((r) =>
            r.classId === schedule.classId &&
            Number(r.dayOfWeek) === Number(schedule.dayOfWeek) &&
            Number(r.startPeriod) === Number(schedule.startPeriod),
          );

          if (isAlreadyPresent) {
            totalSkipped++;
            continue;
          }

          const payload: ScheduleInput = {
            teacherId: textValue(schedule.actualTeacherId) || textValue(schedule.teacherId),
            subjectId: textValue(schedule.subjectId),
            classId: textValue(schedule.classId),
            roomId: textValue(schedule.roomId),
            campusId: textValue(schedule.campusId),
            departmentId: textValue(schedule.departmentId),
            semesterId: textValue(schedule.semesterId),
            schoolYearId: textValue(schedule.schoolYearId),
            weekStart: targetW,
            dayOfWeek: Number(schedule.dayOfWeek),
            startPeriod: Number(schedule.startPeriod),
            endPeriod: Number(schedule.endPeriod),
            status: "scheduled",
            cancellationReason: "",
            ...(schedule.teacherType === "thinh_giang"
              ? { confirmationDeadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString() }
              : {}),
          };

          try {
            await createOrUpdateSchedule(payload);
            totalCopied++;
            existingInTarget.push({
              id: `temp-${Date.now()}-${currentTask}`,
              classId: payload.classId,
              dayOfWeek: payload.dayOfWeek,
              startPeriod: payload.startPeriod,
              teacherId: payload.teacherId,
              status: "scheduled",
            });
          } catch (itemErr) {
            totalSkipped++;
            console.warn(`Bỏ qua tiết (${clsName} - ${subjName}):`, itemErr);
          }
        }
      }

      const levelLabel = applySchoolLevel === "primary" ? "Cấp 1 (Tiểu học)" : applySchoolLevel === "secondary" ? "Cấp 2 (THCS)" : "";
      toast.success(
        `Đã đồng bộ thành công ${totalCopied} tiết học ${levelLabel} từ tuần (${formatWeekRange(applySourceWeek)}) sang ${targetWeeks.length} tuần đích!${
          totalSkipped > 0 ? ` (Bỏ qua ${totalSkipped} tiết đã có sẵn hoặc bị xung đột)` : ""
        }`
      );
      setApplyModalOpen(false);
      // Automatically switch to the newly scheduled target week
      setSelectedWeek(targetWeeks[0]);
    } catch (err) {
      setApplyError(firebaseErrorMessage(err));
    } finally {
      setApplying(false);
      setApplyProgress(null);
    }
  }

  // Week navigation actions
  function handlePrevWeek() {
    setSelectedWeek((current) => addDaysDateOnly(current, -7));
  }
  function handleNextWeek() {
    setSelectedWeek((current) => addDaysDateOnly(current, 7));
  }
  function handleThisWeek() {
    setSelectedWeek(currentMonday());
  }

  // Find schedules for a given day and period
  function getSchedulesForSlot(day: number, period: number) {
    return currentWeekSchedules.filter((row) => {
      const d = Number(row.dayOfWeek || 0);
      const start = Number(row.startPeriod || 0);
      const end = Number(row.endPeriod || start + 1);
      return d === day && start <= period && period < end;
    });
  }

  const applySourceRows = applySourceWeek === selectedWeek ? rows : applySourceExtraRows;

  const applyCandidateCount = useMemo(() => {
    return applySourceRows.filter((row) => {
      if (row.status === "cancelled") return false;
      if (textValue(row.weekStart) !== applySourceWeek) return false;
      const cls = classes.find((c) => c.id === row.classId);
      const lvl = row.schoolLevel || catalogSchoolLevel(cls) || "secondary";

      if (applySchoolLevel && applySchoolLevel !== "all" && lvl !== applySchoolLevel) return false;
      if (applyScope === "class" && selectedClassId && row.classId !== selectedClassId) return false;
      if (applyScope === "teacher" && selectedTeacherId && (row.actualTeacherId || row.teacherId) !== selectedTeacherId) return false;
      if (role === "totruong" && row.departmentId !== managerDepartmentId) return false;
      if (role === "bgh" && bghSchoolLevel && bghSchoolLevel !== "all" && lvl !== bghSchoolLevel) return false;
      return true;
    }).length;
  }, [applySchoolLevel, applyScope, applySourceRows, applySourceWeek, bghSchoolLevel, classes, managerDepartmentId, role, selectedClassId, selectedTeacherId]);

  // Lock Teacher Schedule actions
  function openToggleLockModal() {
    setLockReasonInput(scheduleConfig?.lockReason || "Thời khóa biểu đang được xếp lại và điều chỉnh. Vui lòng quay lại sau!");
    setToggleLockModalOpen(true);
  }

  async function handleToggleScheduleLock() {
    if (!user) return;
    setLockingSchedule(true);
    try {
      const willLock = !scheduleConfig?.isLocked;
      await setDoc(doc(firestore, "publicSettings", "scheduleConfig"), {
        isLocked: willLock,
        lockedAt: willLock ? new Date().toISOString() : null,
        lockedByUid: willLock ? user.uid : null,
        lockedByName: willLock ? (user.displayName || user.email || "Quản trị viên") : null,
        lockReason: willLock ? (lockReasonInput.trim() || "Thời khóa biểu đang được xếp lại và điều chỉnh. Vui lòng quay lại sau!") : "",
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }, { merge: true });

      toast.success(willLock ? "Đã khóa lịch dạy bên giáo viên thành công!" : "Đã mở khóa lịch dạy, giáo viên hiện có thể xem lịch!");
      setToggleLockModalOpen(false);
    } catch (err) {
      toast.error("Không thể thay đổi trạng thái khóa lịch: " + firebaseErrorMessage(err));
    } finally {
      setLockingSchedule(false);
    }
  }

  function renderMatrixScheduleCard(schedule: ScheduleRow, p: number) {
    const subjectName = catalogName(subjects, schedule.subjectId) || schedule.subjectName || schedule.subjectId || "Môn học";
    const teacherName = catalogName(teachers, schedule.actualTeacherId || schedule.teacherId) || schedule.actualTeacherId || schedule.teacherId || "Giáo viên";
    const className = catalogName(classes, schedule.classId) || schedule.className || schedule.classId || "Lớp";
    const roomName = catalogName(rooms, schedule.roomId) || schedule.roomCode || schedule.roomId || "Phòng";
    const isSubstitute = textValue(schedule.originalTeacherId) && schedule.originalTeacherId !== (schedule.actualTeacherId || schedule.teacherId);
    const isAdjunct = schedule.teacherType === "thinh_giang";
    const theme = getSubjectTheme(subjectName, schedule.subjectId);
    const startPeriodNum = Number(schedule.startPeriod || 1);
    const isContinuation = p > startPeriodNum;
    const isSelected = selectionMode && selectedScheduleSet.has(schedule.id);
    const manageable = canManageScheduleRow(schedule);

    return (
      <div
        key={schedule.id}
        onClick={() => {
          if (selectionMode) {
            toggleScheduleSelection(schedule);
          } else {
            setDetail(schedule);
          }
        }}
        className={cn(
          "group relative rounded-xl border p-2.5 shadow-xs transition-all duration-200",
          selectionMode && !manageable ? "cursor-not-allowed opacity-55" : "cursor-pointer hover:-translate-y-0.5 hover:shadow-md",
          theme.bg,
          theme.border,
          theme.accent,
          isContinuation && "border-t-dashed opacity-95",
          isSelected && "ring-2 ring-rose-500 border-rose-500 bg-rose-50/70",
        )}
      >
        <div className="flex items-start justify-between gap-1">
          <div className="flex items-start gap-1.5 min-w-0">
            {selectionMode ? (
              <span className={cn("mt-0.5 shrink-0", isSelected ? "text-rose-600" : manageable ? "text-slate-400" : "text-slate-300")}>
                {isSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
              </span>
            ) : null}
            <span className={cn("font-extrabold text-xs tracking-tight truncate", theme.text)}>
              {isContinuation ? `↳ ${subjectName}` : subjectName}
            </span>
          </div>
          <span className={cn("text-[10px] font-extrabold px-1.5 py-0.5 rounded-full shadow-2xs shrink-0", theme.badgeBg)}>
            {periodDisplay(schedule)}
          </span>
        </div>

        <div className="mt-1.5 flex flex-col gap-0.5 text-[11px] opacity-95">
          {viewScope !== "class" ? (
            <div className="flex items-center gap-1 font-bold text-slate-800">
              <GraduationCap className="h-3.5 w-3.5 text-slate-500 shrink-0" />
              <span>{className}</span>
            </div>
          ) : null}
          {viewScope !== "teacher" ? (
            <div className="flex items-center gap-1 font-semibold text-slate-700 truncate">
              <User className="h-3 w-3 text-slate-400 shrink-0" />
              <span className="truncate">{teacherName}</span>
            </div>
          ) : null}
          {viewScope !== "room" && roomName ? (
            <div className="flex items-center gap-1 text-[10px] text-slate-500">
              <MapPin className="h-3 w-3 shrink-0" />
              <span>{roomName}</span>
            </div>
          ) : null}
        </div>

        {/* Tag indicator for special schedules */}
        <div className="mt-1.5 flex flex-wrap gap-1">
          {isSubstitute ? (
            <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.2 text-[9px] font-bold text-amber-800 border border-amber-300">
              Dạy thay
            </span>
          ) : isAdjunct ? (
            <span className="inline-flex items-center rounded bg-violet-100 px-1.5 py-0.2 text-[9px] font-bold text-violet-800 border border-violet-300">
              Thỉnh giảng
            </span>
          ) : null}
          {schedule.status === "needs_attention" ? (
            <span className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.2 text-[9px] font-bold text-rose-800 border border-rose-300">
              <AlertCircle className="h-2.5 w-2.5" /> Chú ý
            </span>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <RoleGuard allowedRoles={["admin", "totruong", "bgh"]}>
      <Shell>
        <PageHeader
          eyebrow={role === "bgh" ? "Ban Giám Hiệu quản lý" : role === "totruong" ? "Điều phối trong tổ" : "Điều phối giảng dạy"}
          title={role === "bgh" ? `Thời khóa biểu ${bghSchoolLevel === "primary" ? "Tiểu học" : bghSchoolLevel === "secondary" ? "THCS" : "Toàn trường"}` : role === "totruong" ? "Thời khóa biểu bộ môn" : "Quản lý Thời khóa biểu"}
          description={role === "bgh" ? `Quản lý và xếp thời khóa biểu dành cho Ban Giám Hiệu cấp ${bghSchoolLevel === "primary" ? "Tiểu học" : bghSchoolLevel === "secondary" ? "THCS" : "toàn trường"}.` : "Bố cục ma trận thời khóa biểu khoa học, phân tách Sáng/Chiều rõ ràng, hỗ trợ theo dõi tải tiết học, nhân bản tuần tiếp theo và xếp lịch 1-chạm."}
          actions={(
            <div className="flex flex-wrap items-center gap-2">
              {/* Menu Đồng bộ & Công cụ */}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="gap-1.5 border-blue-200 bg-blue-50/80 text-blue-900 hover:bg-blue-100 font-semibold shadow-xs"
                  >
                    <CalendarSync className="h-4 w-4 text-blue-600" />
                    Đồng bộ &amp; AI
                    <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                  </Button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={6}
                    className="z-50 min-w-[210px] rounded-xl border border-border bg-card p-1.5 shadow-lg"
                  >
                    <DropdownMenu.Label className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Đồng bộ sang tuần khác
                    </DropdownMenu.Label>
                    {role !== "bgh" || bghSchoolLevel === "all" || bghSchoolLevel === "primary" ? (
                      <DropdownMenu.Item
                        onSelect={() => openApply("primary")}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground outline-none hover:bg-blue-50 hover:text-blue-900"
                      >
                        <CalendarSync className="h-4 w-4 text-blue-600" />
                        Đồng bộ Cấp 1
                      </DropdownMenu.Item>
                    ) : null}
                    {role !== "bgh" || bghSchoolLevel === "all" || bghSchoolLevel === "secondary" ? (
                      <DropdownMenu.Item
                        onSelect={() => openApply("secondary")}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground outline-none hover:bg-indigo-50 hover:text-indigo-900"
                      >
                        <CalendarSync className="h-4 w-4 text-indigo-600" />
                        Đồng bộ Cấp 2
                      </DropdownMenu.Item>
                    ) : null}
                    {role === "admin" ? (
                      <>
                        <DropdownMenu.Separator className="my-1 h-px bg-border" />
                        <DropdownMenu.Item asChild>
                          <a
                            href="/admin/ai-scheduler/"
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground outline-none hover:bg-amber-50 hover:text-amber-900"
                          >
                            <Sparkles className="h-4 w-4 text-amber-500" />
                            AI xếp lịch tự động
                          </a>
                        </DropdownMenu.Item>
                      </>
                    ) : null}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>

              {/* Menu Excel & In ấn */}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={Boolean(masterExporting)}
                    className="gap-1.5 border-emerald-200 bg-emerald-50/80 text-emerald-900 hover:bg-emerald-100 font-semibold shadow-xs"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                    Excel &amp; In ấn
                    <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                  </Button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={6}
                    className="z-50 min-w-[235px] rounded-xl border border-border bg-card p-1.5 shadow-lg"
                  >
                    <DropdownMenu.Label className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Nhập dữ liệu
                    </DropdownMenu.Label>
                    <DropdownMenu.Item
                      onSelect={() => setImportModalOpen(true)}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-emerald-900 outline-none hover:bg-emerald-50"
                    >
                      <Upload className="h-4 w-4 text-emerald-600" />
                      Nhập từ Excel (.xlsx)
                    </DropdownMenu.Item>

                    {(role === "admin" || role === "bgh") && (
                      <>
                        <DropdownMenu.Separator className="my-1 h-px bg-border" />
                        <DropdownMenu.Label className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          In TKB Học sinh (theo lớp)
                        </DropdownMenu.Label>
                        {role !== "bgh" || bghSchoolLevel === "all" || bghSchoolLevel === "primary" ? (
                          <DropdownMenu.Item
                            onSelect={() => openExport("primary")}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground outline-none hover:bg-teal-50 hover:text-teal-900"
                          >
                            <FileSpreadsheet className="h-4 w-4 text-teal-600" />
                            In TKB Cấp 1
                          </DropdownMenu.Item>
                        ) : null}
                        {role !== "bgh" || bghSchoolLevel === "all" || bghSchoolLevel === "secondary" ? (
                          <DropdownMenu.Item
                            onSelect={() => openExport("secondary")}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground outline-none hover:bg-emerald-50 hover:text-emerald-900"
                          >
                            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                            In TKB Cấp 2
                          </DropdownMenu.Item>
                        ) : null}

                        <DropdownMenu.Separator className="my-1 h-px bg-border" />
                        <DropdownMenu.Label className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Xuất TKB Tổng thể (Ma trận)
                        </DropdownMenu.Label>
                        {role !== "bgh" || bghSchoolLevel === "all" || bghSchoolLevel === "primary" ? (
                          <DropdownMenu.Item
                            onSelect={() => exportMasterTimetable("primary")}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground outline-none hover:bg-amber-50 hover:text-amber-900"
                          >
                            <FileSpreadsheet className="h-4 w-4 text-amber-600" />
                            Xuất tổng thể Cấp 1
                          </DropdownMenu.Item>
                        ) : null}
                        {role !== "bgh" || bghSchoolLevel === "all" || bghSchoolLevel === "secondary" ? (
                          <DropdownMenu.Item
                            onSelect={() => exportMasterTimetable("secondary")}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground outline-none hover:bg-purple-50 hover:text-purple-900"
                          >
                            <FileSpreadsheet className="h-4 w-4 text-purple-600" />
                            Xuất tổng thể Cấp 2
                          </DropdownMenu.Item>
                        ) : null}
                      </>
                    )}

                    <DropdownMenu.Separator className="my-1 h-px bg-border" />
                    <DropdownMenu.Item
                      onSelect={() => window.print()}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground outline-none hover:bg-slate-100"
                    >
                      <Printer className="h-4 w-4 text-slate-600" />
                      In nhanh trang hiện tại
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>

              {/* Nút Khóa / Mở lịch dạy Giáo viên (gọn) */}
              {(role === "admin" || role === "bgh") && (
                <Button
                  size="sm"
                  variant={scheduleConfig?.isLocked ? "danger" : "secondary"}
                  onClick={openToggleLockModal}
                  className={cn(
                    "font-semibold gap-1.5 shadow-xs transition-all",
                    scheduleConfig?.isLocked
                      ? "bg-rose-600 hover:bg-rose-700 text-white border-rose-700 ring-2 ring-rose-500/30 animate-pulse"
                      : "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  )}
                  title={scheduleConfig?.isLocked ? "Lịch dạy bên giáo viên đang bị KHÓA. Bấm để mở lại." : "Bấm để KHÓA lịch dạy bên giáo viên (tránh GV xem lịch cũ khi chưa xếp xong)"}
                >
                  {scheduleConfig?.isLocked ? (
                    <>
                      <Lock className="h-4 w-4 text-white" />
                      Đang khóa lịch
                    </>
                  ) : (
                    <>
                      <Unlock className="h-4 w-4 text-amber-700" />
                      Khóa lịch GV
                    </>
                  )}
                </Button>
              )}

              <Button size="sm" onClick={() => openCreate()} className="gap-1.5 font-semibold shadow-xs">
                <CalendarPlus className="h-4 w-4" />
                Tạo lịch dạy
              </Button>
            </div>
          )}
        />

        {/* BANNER CẢNH BÁO LỊCH ĐANG BỊ KHÓA ĐỐI VỚI GIÁO VIÊN */}
        {scheduleConfig?.isLocked && (role === "admin" || role === "bgh") ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-rose-300 bg-rose-50 p-4 shadow-sm text-rose-950">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-rose-600 p-2 text-white shrink-0 mt-0.5 shadow-xs">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="font-extrabold text-sm text-rose-900">
                    LỊCH DẠY BÊN GIÁO VIÊN ĐANG BỊ KHÓA
                  </h4>
                  <Badge tone="danger" className="text-[10px] px-2 py-0.5 font-bold">Giáo viên không vào được</Badge>
                </div>
                <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                  Giáo viên hiện bị chặn truy cập xem lịch để tránh xem nhầm lịch cũ trong lúc bạn đang xếp hoặc đồng bộ thời khóa biểu mới.
                  {scheduleConfig.lockedByName ? ` (Người khóa: ${scheduleConfig.lockedByName})` : ""}
                </p>
                {scheduleConfig.lockReason ? (
                  <p className="text-[11px] font-medium text-rose-700 mt-1 italic">
                    Lời nhắn hiển thị cho GV: "{scheduleConfig.lockReason}"
                  </p>
                ) : null}
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={openToggleLockModal}
              className="bg-white hover:bg-rose-100 text-rose-800 border-rose-300 font-bold shrink-0 shadow-xs"
            >
              <Unlock className="h-4 w-4 text-rose-600" />
              Mở khóa lịch dạy ngay
            </Button>
          </div>
        ) : null}

        {/* Modern Subject Color Palette Quick Legend */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <span className="text-muted-foreground font-semibold">Màu nhận diện môn:</span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-blue-800 font-semibold border border-blue-200">
              <span className="h-2 w-2 rounded-full bg-blue-600" /> Toán
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-1 text-teal-800 font-semibold border border-teal-200">
              <span className="h-2 w-2 rounded-full bg-teal-600" /> Tiếng Việt / Văn
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-1 text-violet-800 font-semibold border border-violet-200">
              <span className="h-2 w-2 rounded-full bg-violet-600" /> Tiếng Anh
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-amber-800 font-semibold border border-amber-200">
              <span className="h-2 w-2 rounded-full bg-amber-600" /> Khoa học / Tự nhiên
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-rose-800 font-semibold border border-rose-200">
              <span className="h-2 w-2 rounded-full bg-rose-600" /> Sử / Địa / Xã hội
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-50 px-2.5 py-1 text-cyan-800 font-semibold border border-cyan-200">
              <span className="h-2 w-2 rounded-full bg-cyan-600" /> Tin học / Công nghệ
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-fuchsia-50 px-2.5 py-1 text-fuchsia-800 font-semibold border border-fuchsia-200">
              <span className="h-2 w-2 rounded-full bg-fuchsia-600" /> Nghệ thuật / Âm nhạc
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lime-50 px-2.5 py-1 text-lime-800 font-semibold border border-lime-200">
              <span className="h-2 w-2 rounded-full bg-lime-600" /> Thể dục / GDTC
            </span>
          </div>
          {role === "admin" && adjunctAvailabilityRows.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowAvailabilitySection((prev) => !prev)}
              className="text-xs font-semibold text-primary hover:underline"
            >
              {showAvailabilitySection ? "Ẩn khung giờ trống" : `Xem ${adjunctAvailabilityRows.length} đăng ký giờ trống`}
            </button>
          ) : null}
        </div>

        {error ? <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}
        {catalogError ? <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">{catalogError}</div> : null}
        {timeSlots.length === 0 ? <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Chưa có tiết học đang hoạt động. Hãy cấu hình mục “Tiết học” trước khi tạo lịch.</div> : null}
        {availabilityError ? <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{availabilityError}</div> : null}

        {/* Availability review card for Admin */}
        {role === "admin" && showAvailabilitySection && adjunctAvailabilityRows.length > 0 ? (
          <Card className="mb-5 overflow-hidden border-indigo-100 bg-indigo-50/20">
            <div className="flex flex-col gap-2 border-b border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                  <CalendarClock className="h-5 w-5 text-indigo-600" />
                  Đăng ký khung giờ trống của giáo viên thỉnh giảng
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Duyệt đăng ký trước, sau đó bấm trực tiếp vào ô khung giờ đã duyệt để mở biểu mẫu xếp lịch nhanh.
                </p>
              </div>
              <Badge tone={sortedAvailabilityRows.some((row) => reviewStatusOf(row) === "pending") ? "warning" : "success"}>
                {sortedAvailabilityRows.filter((row) => reviewStatusOf(row) === "pending").length} chờ duyệt
              </Badge>
            </div>
            {availabilityLoading ? (
              <div className="p-4"><Skeleton className="h-28 w-full" /></div>
            ) : sortedAvailabilityRows.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">Chưa có đăng ký nào được gửi.</div>
            ) : (
              <div className="grid gap-3 p-4 md:grid-cols-2 lg:grid-cols-3">
                {sortedAvailabilityRows.map((availability) => {
                  const teacher = teachers.find((row) => row.id === availability.teacherId);
                  const semester = semesters.find((row) => row.id === availability.semesterId);
                  const reviewStatus = reviewStatusOf(availability);
                  const slots = approvedAvailabilitySlots(availability).sort((a, b) => String(a).localeCompare(String(b), "vi", { numeric: true }));
                  return (
                    <div key={availability.id} className="rounded-xl border border-border bg-card p-3.5 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-sm text-foreground">{teacher ? primaryCatalogName(teacher) : availability.teacherId}</p>
                          <p className="text-xs text-muted-foreground">{semester ? primaryCatalogName(semester) : availability.semesterId}</p>
                        </div>
                        <Badge tone={reviewStatus === "approved" ? "success" : reviewStatus === "rejected" ? "danger" : "warning"}>
                          {reviewStatus === "approved" ? "Đã duyệt" : reviewStatus === "rejected" ? "Đã từ chối" : "Chờ duyệt"}
                        </Badge>
                      </div>
                      {availability.reviewNote ? <p className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">Lý do: {availability.reviewNote}</p> : null}
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {slots.map((slot) => reviewStatus === "approved" ? (
                          <button
                            key={String(slot)}
                            type="button"
                            onClick={() => openCreateFromAvailability(availability, slot)}
                            className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                            title="Bấm để xếp lịch vào khung giờ này"
                          >
                            <Plus className="h-3 w-3" />
                            {availabilitySlotLabel(slot, timeSlots)}
                          </button>
                        ) : (
                          <span key={String(slot)} className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">{availabilitySlotLabel(slot, timeSlots)}</span>
                        ))}
                      </div>
                      <div className="mt-3 flex flex-wrap justify-end gap-1.5">
                        {reviewStatus !== "rejected" ? (
                          <Button size="sm" variant="danger" loading={reviewingAvailabilityId === availability.id} onClick={() => void reviewAvailability(availability, "rejected")}>
                            <XCircle className="h-3.5 w-3.5" />Từ chối
                          </Button>
                        ) : null}
                        {reviewStatus !== "approved" ? (
                          <Button size="sm" loading={reviewingAvailabilityId === availability.id} onClick={() => void reviewAvailability(availability, "approved")}>
                            <CheckCircle2 className="h-3.5 w-3.5" />Duyệt
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        ) : null}

        {/* Smart Control & Filter Bar */}
        <Card className="mb-4 p-4 sm:p-5 shadow-sm">
          <div className="flex flex-col gap-4">
            {/* Top row: Week Navigator & Layout Mode */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-4">
              {/* Week Navigation */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center rounded-xl border border-border bg-card p-1 shadow-xs">
                  <Button variant="ghost" size="sm" onClick={handlePrevWeek} title="Tuần trước" className="h-8 w-8 p-0">
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleThisWeek} className="h-8 px-2.5 text-xs font-medium">
                    Tuần này
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleNextWeek} title="Tuần sau" className="h-8 w-8 p-0">
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="date"
                    value={selectedWeek}
                    onChange={(e) => setSelectedWeek(normalizeWeekStartDateOnly(e.target.value))}
                    className="h-9 w-38 text-xs font-medium"
                  />
                  <span className="hidden text-xs text-muted-foreground lg:inline font-medium">
                    ({formatWeekRange(selectedWeek)})
                  </span>
                </div>
              </div>

              {/* Layout Mode Switcher */}
              <div className="flex items-center rounded-xl border border-border bg-muted/40 p-1">
                <button
                  type="button"
                  onClick={() => setLayoutMode("matrix")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition",
                    layoutMode === "matrix" ? "bg-card text-foreground shadow-xs font-bold" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Ma trận Tiết
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode("teacher_grid")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition",
                    layoutMode === "teacher_grid" ? "bg-card text-foreground shadow-xs font-bold" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Table2 className="h-3.5 w-3.5" />
                  Bảng Giáo viên
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode("calendar")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition",
                    layoutMode === "calendar" ? "bg-card text-foreground shadow-xs font-bold" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Lịch Tuần
                </button>
              </div>
            </div>

            {/* Middle row: View Scope Selection */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              {/* Scope buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-muted-foreground mr-1">Đối tượng xếp lịch:</span>
                <button
                  type="button"
                  onClick={() => setViewScope("class")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition",
                    viewScope === "class" ? "bg-primary text-primary-foreground shadow-xs" : "border border-border bg-card text-foreground hover:bg-muted",
                  )}
                >
                  <GraduationCap className="h-3.5 w-3.5" />
                  Theo Lớp học
                </button>
                <button
                  type="button"
                  onClick={() => setViewScope("teacher")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition",
                    viewScope === "teacher" ? "bg-primary text-primary-foreground shadow-xs" : "border border-border bg-card text-foreground hover:bg-muted",
                  )}
                >
                  <User className="h-3.5 w-3.5" />
                  Theo Giáo viên
                </button>
                <button
                  type="button"
                  onClick={() => setViewScope("room")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition",
                    viewScope === "room" ? "bg-primary text-primary-foreground shadow-xs" : "border border-border bg-card text-foreground hover:bg-muted",
                  )}
                >
                  <MapPin className="h-3.5 w-3.5" />
                  Theo Phòng học
                </button>
                <button
                  type="button"
                  onClick={() => setViewScope("all")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition",
                    viewScope === "all" ? "bg-primary text-primary-foreground shadow-xs" : "border border-border bg-card text-foreground hover:bg-muted",
                  )}
                >
                  <Building2 className="h-3.5 w-3.5" />
                  {role === "bgh" && bghSchoolLevel !== "all"
                    ? (bghSchoolLevel === "primary" ? "Toàn cấp Tiểu học" : "Toàn cấp THCS")
                    : "Toàn trường"}
                </button>
              </div>

              {/* Scope specific entity selector */}
              <div className="flex items-center gap-2 min-w-[260px]">
                {viewScope === "class" ? (
                  <div className="w-full">
                    <select
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground focus:border-primary focus:ring-1 focus:ring-primary/20"
                      value={selectedClassId}
                      onChange={(e) => setSelectedClassId(e.target.value)}
                    >
                      <option value="">-- Chọn lớp học --</option>
                      {filteredCatalogClasses.map((cls) => (
                        <option key={cls.id} value={cls.id}>
                          {catalogOptionLabel(cls)}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                {viewScope === "teacher" ? (
                  <div className="w-full">
                    <select
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground focus:border-primary focus:ring-1 focus:ring-primary/20"
                      value={selectedTeacherId}
                      onChange={(e) => setSelectedTeacherId(e.target.value)}
                    >
                      <option value="">-- Chọn giáo viên --</option>
                      {filteredCatalogTeachers.map((teacher) => (
                        <option key={teacher.id} value={teacher.id}>
                          {catalogOptionLabel(teacher)}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                {viewScope === "room" ? (
                  <div className="w-full">
                    <select
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground focus:border-primary focus:ring-1 focus:ring-primary/20"
                      value={selectedRoomId}
                      onChange={(e) => setSelectedRoomId(e.target.value)}
                    >
                      <option value="">-- Chọn phòng học --</option>
                      {rooms.map((room) => (
                        <option key={room.id} value={room.id}>
                          {catalogOptionLabel(room)}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Quick Entity Fast-Switch Pills Bar (1-Click Switch for Schedulers) */}
            {viewScope === "class" && filteredCatalogClasses.length > 0 ? (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-1 scrollbar-thin">
                <span className="text-[11px] font-bold text-muted-foreground whitespace-nowrap mr-1">Chuyển nhanh lớp:</span>
                {filteredCatalogClasses.map((cls) => (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => setSelectedClassId(cls.id)}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition",
                      selectedClassId === cls.id
                        ? "bg-primary text-primary-foreground shadow-xs font-bold"
                        : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {primaryCatalogName(cls)}
                  </button>
                ))}
              </div>
            ) : null}

            {viewScope === "teacher" && filteredCatalogTeachers.length > 0 ? (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-1 scrollbar-thin">
                <span className="text-[11px] font-bold text-muted-foreground whitespace-nowrap mr-1">Chuyển nhanh GV:</span>
                {filteredCatalogTeachers.slice(0, 15).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTeacherId(t.id)}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition",
                      selectedTeacherId === t.id
                        ? "bg-primary text-primary-foreground shadow-xs font-bold"
                        : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {primaryCatalogName(t)}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Bottom row: Secondary filters (Level, Department, Search) */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
              {/* School Level Filter */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">Cấp:</span>
                <select
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground font-semibold"
                  value={selectedSchoolLevel}
                  onChange={(e) => setSelectedSchoolLevel(e.target.value)}
                  disabled={role === "bgh" && bghSchoolLevel !== "all"}
                >
                  {role === "bgh" && bghSchoolLevel !== "all" ? (
                    <option value={bghSchoolLevel}>
                      {bghSchoolLevel === "primary" ? "Tiểu học (Theo thẩm quyền BGH)" : "THCS (Theo thẩm quyền BGH)"}
                    </option>
                  ) : (
                    <>
                      <option value="">Tất cả cấp</option>
                      <option value="primary">Tiểu học</option>
                      <option value="secondary">THCS</option>
                    </>
                  )}
                </select>
              </div>

              {/* Department Filter (Admin only, Totruong is locked) */}
              {role === "admin" ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">Tổ/Bộ môn:</span>
                  <select
                    className="h-9 max-w-[180px] rounded-lg border border-border bg-background px-2.5 text-xs text-foreground truncate"
                    value={selectedDepartmentId}
                    onChange={(e) => setSelectedDepartmentId(e.target.value)}
                  >
                    <option value="">Tất cả tổ bộ môn</option>
                    {departments.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {primaryCatalogName(dept)}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {/* Search query */}
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Tìm theo môn, lớp, giáo viên, phòng..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                />
              </div>

              {/* Reset filter button */}
              {(selectedSchoolLevel || (role === "admin" && selectedDepartmentId) || searchQuery) ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (role !== "bgh" || bghSchoolLevel === "all") {
                      setSelectedSchoolLevel("");
                    }
                    if (role === "admin") setSelectedDepartmentId("");
                    setSearchQuery("");
                  }}
                  className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Xóa lọc
                </Button>
              ) : null}

              {/* Bulk selection toggle */}
              <Button
                type="button"
                variant={selectionMode ? "danger" : "secondary"}
                size="sm"
                onClick={() => {
                  if (selectionMode) {
                    exitSelectionMode();
                  } else {
                    setSelectionMode(true);
                  }
                }}
                className={cn(
                  "h-9 gap-1.5 text-xs font-semibold",
                  !selectionMode && "border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100",
                )}
              >
                <ListChecks className="h-3.5 w-3.5" />
                {selectionMode ? "Thoát chọn nhiều" : "Chọn nhiều để hủy"}
              </Button>
            </div>
          </div>
        </Card>

        {selectionMode ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-rose-200 bg-rose-50/80 px-4 py-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-rose-600 text-white shadow-xs">
                <ListChecks className="h-4 w-4" />
              </span>
              <div>
                <p className="font-bold text-rose-950">
                  Chế độ chọn nhiều lịch để hủy ({selectedScheduleIds.length}/{manageableCurrentSchedules.length} lịch đang hiển thị)
                </p>
                <p className="text-xs text-rose-800">
                  Bấm trực tiếp vào các ô lịch (hoặc chọn nhanh theo ngày / giáo viên) để đánh dấu rồi bấm Hủy lịch đã chọn.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={manageableCurrentSchedules.length === 0 || selectedScheduleIds.length === manageableCurrentSchedules.length}
                onClick={selectAllVisibleSchedules}
                className="bg-white"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                Chọn tất cả ({manageableCurrentSchedules.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={selectedScheduleIds.length === 0}
                onClick={clearSelectedSchedules}
                className="bg-white"
              >
                Bỏ chọn
              </Button>
              <Button
                type="button"
                size="sm"
                variant="danger"
                disabled={selectedScheduleIds.length === 0 || bulkCancelling}
                onClick={openBulkCancelModal}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hủy {selectedScheduleIds.length} lịch đã chọn
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={exitSelectionMode}
              >
                <X className="h-4 w-4" />
                Đóng
              </Button>
            </div>
          </div>
        ) : null}

        {/* Scientific Scheduler HUD: Metric Bar for the Active Entity */}
        {layoutMode === "matrix" && (viewScope === "class" || viewScope === "teacher") ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
                {viewScope === "class" ? <GraduationCap className="h-5 w-5" /> : <User className="h-5 w-5" />}
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">
                  {viewScope === "class"
                    ? `Thời khóa biểu Lớp: ${catalogName(classes, selectedClassId) || "Đang chọn..."}`
                    : `Lịch dạy Giáo viên: ${catalogName(teachers, selectedTeacherId) || "Đang chọn..."}`}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {viewScope === "class"
                    ? `Cấp: ${activeLevelForSlots === "primary" ? "Tiểu học" : "THCS"}`
                    : `Bộ môn: ${getTeacherDepartmentIds(teachers.find((t) => t.id === selectedTeacherId)).map((id) => catalogName(departments, id) || id).join(", ") || "—"}`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="rounded-xl border border-border bg-card px-3 py-1.5 shadow-2xs">
                <span className="text-muted-foreground">Tổng tiết tuần: </span>
                <span className="font-extrabold text-foreground text-sm">{currentEntityStats.totalPeriods} tiết</span>
              </div>
              <div className="rounded-xl border border-border bg-card px-3 py-1.5 shadow-2xs">
                <span className="text-blue-700 font-medium">Sáng: <strong>{currentEntityStats.morningPeriods}</strong></span>
                <span className="text-muted-foreground mx-1.5">|</span>
                <span className="text-amber-700 font-medium">Chiều: <strong>{currentEntityStats.afternoonPeriods}</strong></span>
              </div>
              {currentEntityStats.hasConflict ? (
                <div className="flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700">
                  <AlertTriangle className="h-4 w-4 text-rose-600 animate-pulse" />
                  Cảnh báo trùng tiết!
                </div>
              ) : (
                <div className="flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Lịch hợp lệ
                </div>
              )}
            </div>
          </div>
        ) : null}

        {/* MAIN TIMETABLE DISPLAY */}
        {loading ? (
          <Card className="p-6">
            <Skeleton className="h-[600px] w-full" />
          </Card>
        ) : (
          <>
            {/* 1. SCIENTIFIC TIMETABLE MATRIX VIEW (Ma trận Tiết x Thứ 2-6) */}
            {layoutMode === "matrix" ? (
              <Card className="overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-border bg-muted/60 text-xs text-muted-foreground font-semibold">
                        <th className="w-32 p-3 text-center border-r border-border">Buổi / Tiết học</th>
                        {WEEKDAYS.map((day) => {
                          const { dayName, dateStr } = formatDayHeader(selectedWeek, day);
                          const daySchedules = currentWeekSchedules.filter((r) => Number(r.dayOfWeek) === day);
                          const dayManageable = daySchedules.filter(canManageScheduleRow);
                          const dayAllSelected = dayManageable.length > 0 && dayManageable.every((r) => selectedScheduleSet.has(r.id));
                          const dayPeriodsCount = daySchedules.reduce((acc, curr) => {
                            const start = Number(curr.startPeriod || 0);
                            const end = Number(curr.endPeriod || start + 1);
                            return acc + Math.max(1, end - start);
                          }, 0);

                          return (
                            <th key={day} className="min-w-[190px] p-3 text-center border-r border-border last:border-r-0">
                              <div className="text-sm font-extrabold text-foreground">{dayName}</div>
                              <div className="text-[11px] text-muted-foreground font-medium">{dateStr}</div>
                              {dayPeriodsCount > 0 ? (
                                <div className="mt-1 flex items-center justify-center gap-1.5">
                                  <span className="inline-flex rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                                    {dayPeriodsCount} tiết
                                  </span>
                                  {selectionMode && dayManageable.length > 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => toggleGroupSelection(dayManageable)}
                                      className={cn(
                                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border transition",
                                        dayAllSelected
                                          ? "bg-rose-600 text-white border-rose-600"
                                          : "bg-white text-rose-700 border-rose-300 hover:bg-rose-50",
                                      )}
                                    >
                                      {dayAllSelected ? "Bỏ chọn ngày" : "Chọn cả ngày"}
                                    </button>
                                  ) : null}
                                </div>
                              ) : null}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm">
                      {/* BUỔI SÁNG HEADER */}
                      <tr className="bg-gradient-to-r from-blue-50/80 via-blue-50/40 to-transparent font-bold text-xs text-blue-900 border-t-2 border-t-blue-200">
                        <td colSpan={6} className="px-4 py-2.5 uppercase tracking-wider">
                          <span className="inline-flex items-center gap-1.5 font-bold">
                            BUỔI SÁNG (Tiết 1 — 5)
                          </span>
                        </td>
                      </tr>
                      {morningPeriods.map((slot) => {
                        const p = periodNumber(slot);
                        return (
                          <tr key={`morning-${p}`} className="divide-x divide-border hover:bg-muted/10 transition">
                            <td className="p-2.5 text-center bg-muted/20 align-middle">
                              <div className="font-extrabold text-foreground text-xs">{primaryCatalogName(slot)}</div>
                              <div className="text-[11px] text-muted-foreground font-mono mt-0.5 font-medium">
                                {slot.startTime || "?"} – {slot.endTime || "?"}
                              </div>
                            </td>
                            {WEEKDAYS.map((day) => {
                              const matches = getSchedulesForSlot(day, p);
                              const isTeacherAvailable = selectedTeacherAvailabilitySlots.has(`${day}-${p}`);

                              return (
                                <td key={`slot-${day}-${p}`} className="p-2 align-top h-28">
                                  {matches.length > 0 ? (
                                    <div className="flex flex-col gap-1.5 h-full">
                                      {matches.length > 1 ? (
                                        <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-300 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800 shadow-2xs">
                                          <span>👥 Dạy ghép ({matches.length} lớp)</span>
                                          <span className="text-[9px] bg-emerald-200/80 px-1 rounded font-bold">
                                            {matches.map((m) => catalogName(classes, m.classId) || m.className || "").filter(Boolean).join(" & ")}
                                          </span>
                                        </div>
                                      ) : null}
                                      {matches.map((schedule) => renderMatrixScheduleCard(schedule, p))}
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openCreate({
                                        dayOfWeek: String(day),
                                        startPeriod: String(p),
                                        endPeriod: String(p),
                                      })}
                                      className={cn(
                                        "group flex h-full min-h-[5.5rem] w-full flex-col items-center justify-center rounded-xl border border-dashed transition",
                                        isTeacherAvailable
                                          ? "border-emerald-300 bg-emerald-50/40 text-emerald-700 hover:bg-emerald-100/60"
                                          : "border-border/60 bg-transparent text-muted-foreground/35 hover:border-primary/60 hover:bg-primary/5 hover:text-primary",
                                      )}
                                      title={isTeacherAvailable ? "Khung giờ trống đã duyệt của GV này. Bấm để xếp lịch." : "Bấm để xếp lịch vào tiết này"}
                                    >
                                      {isTeacherAvailable ? (
                                        <div className="flex flex-col items-center text-center px-1">
                                          <Zap className="h-3.5 w-3.5 text-emerald-600 mb-0.5" />
                                          <span className="text-[10px] font-bold text-emerald-700">Giờ trống đã duyệt</span>
                                          <span className="text-[9px] text-emerald-600 opacity-0 group-hover:opacity-100 transition">+ Xếp lịch</span>
                                        </div>
                                      ) : (
                                        <>
                                          <Plus className="h-4 w-4 opacity-0 transition group-hover:opacity-100" />
                                          <span className="text-[11px] font-medium opacity-0 transition group-hover:opacity-100">+ Xếp lịch</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}

                      {/* BUỔI CHIỀU HEADER */}
                      <tr className="bg-gradient-to-r from-amber-50/80 via-amber-50/40 to-transparent font-bold text-xs text-amber-900 border-t-2 border-t-amber-200">
                        <td colSpan={6} className="px-4 py-2.5 uppercase tracking-wider">
                          <span className="inline-flex items-center gap-1.5 font-bold">
                            BUỔI CHIỀU (Tiết 6 — 10)
                          </span>
                        </td>
                      </tr>
                      {afternoonPeriods.map((slot) => {
                        const p = periodNumber(slot);
                        return (
                          <tr key={`afternoon-${p}`} className="divide-x divide-border hover:bg-muted/10 transition">
                            <td className="p-2.5 text-center bg-muted/20 align-middle">
                              <div className="font-extrabold text-foreground text-xs">{primaryCatalogName(slot)}</div>
                              <div className="text-[11px] text-muted-foreground font-mono mt-0.5 font-medium">
                                {slot.startTime || "?"} – {slot.endTime || "?"}
                              </div>
                            </td>
                            {WEEKDAYS.map((day) => {
                              const matches = getSchedulesForSlot(day, p);
                              const isTeacherAvailable = selectedTeacherAvailabilitySlots.has(`${day}-${p}`);

                              return (
                                <td key={`slot-${day}-${p}`} className="p-2 align-top h-28">
                                  {matches.length > 0 ? (
                                    <div className="flex flex-col gap-1.5 h-full">
                                      {matches.length > 1 ? (
                                        <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-300 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800 shadow-2xs">
                                          <span>👥 Dạy ghép ({matches.length} lớp)</span>
                                          <span className="text-[9px] bg-emerald-200/80 px-1 rounded font-bold">
                                            {matches.map((m) => catalogName(classes, m.classId) || m.className || "").filter(Boolean).join(" & ")}
                                          </span>
                                        </div>
                                      ) : null}
                                      {matches.map((schedule) => renderMatrixScheduleCard(schedule, p))}
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openCreate({
                                        dayOfWeek: String(day),
                                        startPeriod: String(p),
                                        endPeriod: String(p),
                                      })}
                                      className={cn(
                                        "group flex h-full min-h-[5.5rem] w-full flex-col items-center justify-center rounded-xl border border-dashed transition",
                                        isTeacherAvailable
                                          ? "border-emerald-300 bg-emerald-50/40 text-emerald-700 hover:bg-emerald-100/60"
                                          : "border-border/60 bg-transparent text-muted-foreground/35 hover:border-primary/60 hover:bg-primary/5 hover:text-primary",
                                      )}
                                      title={isTeacherAvailable ? "Khung giờ trống đã duyệt của GV này. Bấm để xếp lịch." : "Bấm để xếp lịch vào tiết này"}
                                    >
                                      {isTeacherAvailable ? (
                                        <div className="flex flex-col items-center text-center px-1">
                                          <Zap className="h-3.5 w-3.5 text-emerald-600 mb-0.5" />
                                          <span className="text-[10px] font-bold text-emerald-700">Giờ trống đã duyệt</span>
                                          <span className="text-[9px] text-emerald-600 opacity-0 group-hover:opacity-100 transition">+ Xếp lịch</span>
                                        </div>
                                      ) : (
                                        <>
                                          <Plus className="h-4 w-4 opacity-0 transition group-hover:opacity-100" />
                                          <span className="text-[11px] font-medium opacity-0 transition group-hover:opacity-100">+ Xếp lịch</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : null}

            {/* 2. TEACHER OVERVIEW GRID VIEW (Bảng tổng hợp tất cả Giáo viên) */}
            {layoutMode === "teacher_grid" ? (
              <Card className="overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-border bg-muted/50 text-xs text-muted-foreground font-semibold">
                        <th className="w-56 p-3 border-r border-border">Giáo viên / Bộ môn</th>
                        {WEEKDAYS.map((day) => {
                          const { dayName, dateStr } = formatDayHeader(selectedWeek, day);
                          return (
                            <th key={day} className="min-w-[170px] p-3 text-center border-r border-border last:border-r-0">
                              <div className="text-sm font-bold text-foreground">{dayName}</div>
                              <div className="text-xs text-muted-foreground font-normal">{dateStr}</div>
                            </th>
                          );
                        })}
                        <th className="w-28 p-3 text-center">Tổng tiết</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-xs">
                      {filteredCatalogTeachers.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-muted-foreground">
                            Không tìm thấy giáo viên nào phù hợp điều kiện lọc.
                          </td>
                        </tr>
                      ) : (
                        filteredCatalogTeachers.map((teacher) => {
                          const teacherSchedules = currentWeekSchedules.filter((r) => (r.actualTeacherId || r.teacherId) === teacher.id);
                          const totalPeriods = teacherSchedules.reduce((acc, curr) => {
                            const start = Number(curr.startPeriod || 0);
                            const end = Number(curr.endPeriod || start + 1);
                            return acc + Math.max(1, end - start);
                          }, 0);

                          return (
                            <tr key={teacher.id} className="hover:bg-muted/10 transition">
                              <td className="p-3 border-r border-border align-top">
                                <div className="font-bold text-foreground text-sm">{primaryCatalogName(teacher)}</div>
                                <div className="text-xs text-muted-foreground mt-0.5">
                                  {getTeacherDepartmentIds(teacher).map((id) => catalogName(departments, id) || id).join(", ") || "Chưa có bộ môn"}
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <Badge tone={teacher.teacherType === "thinh_giang" ? "info" : "neutral"}>
                                    {teacher.teacherType === "thinh_giang" ? "Thỉnh giảng" : "Cơ hữu"}
                                  </Badge>
                                  {selectionMode && teacherSchedules.some(canManageScheduleRow) ? (() => {
                                    const teacherManageable = teacherSchedules.filter(canManageScheduleRow);
                                    const allSelected = teacherManageable.every((s) => selectedScheduleSet.has(s.id));
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => toggleGroupSelection(teacherManageable)}
                                        className={cn(
                                          "rounded-full border px-2 py-0.5 text-[10px] font-bold transition",
                                          allSelected
                                            ? "bg-rose-600 text-white border-rose-600"
                                            : "bg-white text-rose-700 border-rose-300 hover:bg-rose-50",
                                        )}
                                      >
                                        {allSelected ? "Bỏ chọn GV" : "Chọn cả tuần"}
                                      </button>
                                    );
                                  })() : null}
                                </div>
                              </td>

                              {WEEKDAYS.map((day) => {
                                const daySchedules = teacherSchedules
                                  .filter((r) => Number(r.dayOfWeek) === day)
                                  .sort((a, b) => Number(a.startPeriod) - Number(b.startPeriod));

                                return (
                                  <td key={day} className="p-2 border-r border-border last:border-r-0 align-top">
                                    {daySchedules.length > 0 ? (
                                      <div className="flex flex-col gap-1.5">
                                        {daySchedules.map((schedule) => {
                                          const subjectName = catalogName(subjects, schedule.subjectId) || schedule.subjectId;
                                          const className = catalogName(classes, schedule.classId) || schedule.classId;
                                          const roomName = catalogName(rooms, schedule.roomId) || schedule.roomId;
                                          const theme = getSubjectTheme(subjectName, schedule.subjectId);
                                          const isSelected = selectionMode && selectedScheduleSet.has(schedule.id);
                                          const manageable = canManageScheduleRow(schedule);

                                          return (
                                            <div
                                              key={schedule.id}
                                              onClick={() => {
                                                if (selectionMode) {
                                                  toggleScheduleSelection(schedule);
                                                } else {
                                                  setDetail(schedule);
                                                }
                                              }}
                                              className={cn(
                                                "rounded-lg border p-2 shadow-2xs transition",
                                                selectionMode && !manageable ? "cursor-not-allowed opacity-55" : "cursor-pointer hover:shadow-xs",
                                                theme.bg,
                                                theme.border,
                                                theme.accent,
                                                isSelected && "ring-2 ring-rose-500 border-rose-500 bg-rose-50/70",
                                              )}
                                            >
                                              <div className="flex items-center justify-between gap-1">
                                                <div className="flex items-center gap-1 min-w-0">
                                                  {selectionMode ? (
                                                    <span className={cn("shrink-0", isSelected ? "text-rose-600" : manageable ? "text-slate-400" : "text-slate-300")}>
                                                      {isSelected ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
                                                    </span>
                                                  ) : null}
                                                  <span className="font-bold text-xs">{periodDisplay(schedule)}</span>
                                                </div>
                                                <span className={cn("font-bold text-xs truncate", theme.text)}>{subjectName}</span>
                                              </div>
                                              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-600">
                                                <span className="font-semibold">Lớp {className}</span>
                                                {roomName ? <span>{roomName}</span> : null}
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    ) : role === "bgh" ? (
                                      <div className="h-full min-h-[4rem] w-full rounded-md border border-dashed border-border/30 bg-muted/5 flex items-center justify-center text-muted-foreground/30 text-xs">
                                        —
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => openCreate({
                                          teacherId: teacher.id,
                                          departmentId: textValue(teacher.departmentId),
                                          dayOfWeek: String(day),
                                        })}
                                        className="h-full min-h-[4rem] w-full rounded-md border border-dashed border-border/40 text-muted-foreground/30 hover:border-primary/50 hover:bg-primary/5 hover:text-primary flex items-center justify-center transition"
                                      >
                                        <Plus className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </td>
                                );
                              })}

                              <td className="p-3 text-center align-middle font-bold text-sm">
                                <span className={cn(
                                  "inline-flex items-center justify-center rounded-full px-2.5 py-1 text-xs font-bold",
                                  totalPeriods > 0 ? "bg-primary/10 text-primary" : "text-muted-foreground",
                                )}>
                                  {totalPeriods} tiết
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : null}

            {/* 3. CALENDAR VIEW (FullCalendar timeline) */}
            {layoutMode === "calendar" ? (
              <Card className="overflow-hidden p-3 sm:p-5 shadow-sm">
                {currentWeekSchedules.length === 0 ? (
                  <EmptyState
                    icon={<CalendarPlus className="h-6 w-6" />}
                    title="Chưa có lịch dạy trong tuần"
                    description="Bấm tạo lịch hoặc chọn tuần khác để xem thời khóa biểu."
                    action={<Button onClick={() => openCreate()}>Tạo lịch</Button>}
                  />
                ) : (
                  <div className="min-w-0 overflow-x-auto">
                    <div className="min-w-[780px]">
                      <FullCalendar
                        plugins={[timeGridPlugin, dayGridPlugin, interactionPlugin]}
                        initialView="timeGridWeek"
                        firstDay={1}
                        hiddenDays={[0, 6]} // Ẩn CN (0) và Thứ 7 (6)
                        allDaySlot={false}
                        slotMinTime={calendarStart.length === 5 ? `${calendarStart}:00` : calendarStart}
                        slotMaxTime={calendarEnd.length === 5 ? `${calendarEnd}:00` : calendarEnd}
                        slotDuration="00:15:00"
                        height="auto"
                        headerToolbar={{ left: "prev,next today", center: "title", right: "timeGridWeek,dayGridMonth" }}
                        buttonText={{ today: "Hôm nay", week: "Tuần", month: "Tháng" }}
                        events={calendarEvents}
                        eventClick={(argument) => {
                          const clickedRow = argument.event.extendedProps.row as ScheduleRow;
                          if (selectionMode) {
                            toggleScheduleSelection(clickedRow);
                          } else {
                            setDetail(clickedRow);
                          }
                        }}
                        nowIndicator
                      />
                    </div>
                  </div>
                )}
              </Card>
            ) : null}
          </>
        )}

        {/* Modal: Áp dụng Thời khóa biểu cho các tuần tiếp theo */}
        <Modal
          open={applyModalOpen}
          onOpenChange={(next) => {
            if (!applying) {
              setApplyModalOpen(next);
              if (!next) setApplyError("");
            }
          }}
          title={
            applySchoolLevel === "primary"
              ? "Đồng bộ thời khóa biểu Cấp 1 (Tiểu học)"
              : applySchoolLevel === "secondary"
                ? "Đồng bộ thời khóa biểu Cấp 2 (THCS)"
                : "Đồng bộ thời khóa biểu cho tuần tiếp theo"
          }
          description="Sao chép toàn bộ hoặc một phần thời khóa biểu của tuần hiện tại sang các tuần tiếp theo nếu kế hoạch giảng dạy không thay đổi."
          footer={(
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={applying} onClick={() => setApplyModalOpen(false)}>Hủy</Button>
              <Button loading={applying} onClick={handleApplyToNextWeeks} className="bg-indigo-600 hover:bg-indigo-700 text-white">
                <CopyCheck className="h-4 w-4" />
                {applying ? "Đang áp dụng..." : "Xác nhận áp dụng"}
              </Button>
            </div>
          )}
        >
          <div className="space-y-4">
            {/* Lựa chọn cấp học đồng bộ */}
            <div>
              <Label>Cấp học đồng bộ</Label>
              <div className="grid grid-cols-3 gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => setApplySchoolLevel("primary")}
                  className={cn(
                    "flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition",
                    applySchoolLevel === "primary" ? "border-blue-600 bg-blue-50 text-blue-900 font-bold ring-1 ring-blue-600" : "border-border hover:bg-muted text-foreground",
                  )}
                >
                  <span className="text-xs font-bold">Cấp 1 (Tiểu học)</span>
                  <span className="text-[10px] text-muted-foreground mt-0.5">Khối 1 – Khối 5</span>
                </button>
                <button
                  type="button"
                  onClick={() => setApplySchoolLevel("secondary")}
                  className={cn(
                    "flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition",
                    applySchoolLevel === "secondary" ? "border-indigo-600 bg-indigo-50 text-indigo-900 font-bold ring-1 ring-indigo-600" : "border-border hover:bg-muted text-foreground",
                  )}
                >
                  <span className="text-xs font-bold">Cấp 2 (THCS)</span>
                  <span className="text-[10px] text-muted-foreground mt-0.5">Khối 6 – Khối 9</span>
                </button>
                <button
                  type="button"
                  onClick={() => setApplySchoolLevel("all")}
                  disabled={role === "bgh" && bghSchoolLevel !== "all"}
                  className={cn(
                    "flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition disabled:opacity-50",
                    applySchoolLevel === "all" ? "border-primary bg-primary/5 text-primary font-bold ring-1 ring-primary" : "border-border hover:bg-muted text-foreground",
                  )}
                >
                  <span className="text-xs font-bold">Cả 2 cấp</span>
                  <span className="text-[10px] text-muted-foreground mt-0.5">Toàn trường</span>
                </button>
              </div>
            </div>

            {/* Source Week Box (Tuần nguồn sao chép) */}
            <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Tuần nguồn để đồng bộ (lấy dữ liệu)
                  </span>
                  <p className="text-sm font-bold text-foreground mt-0.5">
                    {formatWeekRange(applySourceWeek)}
                  </p>
                </div>
                {loadingApplySource ? (
                  <Badge tone="info" className="flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin text-blue-600" />
                    Đang tải lịch...
                  </Badge>
                ) : (
                  <Badge tone={applyCandidateCount > 0 ? "info" : "warning"}>
                    {applyCandidateCount} tiết học sẵn sàng
                  </Badge>
                )}
              </div>

              {/* Sổ lịch chọn ngày & phím điều hướng tuần nguồn */}
              <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-border/50">
                <div className="flex items-center rounded-lg border border-border bg-card p-0.5 shadow-2xs">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setApplySourceWeek((curr) => addDaysDateOnly(curr, -7))}
                    title="Tuần trước"
                    className="h-7 w-7 p-0"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setApplySourceWeek(currentMonday())}
                    className="h-7 px-2 text-[11px] font-medium"
                  >
                    Tuần này
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setApplySourceWeek((curr) => addDaysDateOnly(curr, 7))}
                    title="Tuần sau"
                    className="h-7 w-7 p-0"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <Input
                    type="date"
                    value={applySourceWeek}
                    onChange={(e) => setApplySourceWeek(normalizeWeekStartDateOnly(e.target.value))}
                    className="h-8 text-xs font-semibold bg-background"
                  />
                  <span className="text-[11px] text-muted-foreground font-medium hidden sm:inline">
                    (Thứ 2: {applySourceWeek})
                  </span>
                </div>
              </div>
            </div>

            {/* Scope selection */}
            <div>
              <Label>Phạm vi áp dụng</Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => setApplyScope(applySchoolLevel === "all" ? "all" : "level")}
                  className={cn(
                    "flex flex-col items-start p-3 rounded-xl border text-left transition",
                    (applyScope === "level" || applyScope === "all") ? "border-primary bg-primary/5 text-primary font-bold shadow-xs" : "border-border hover:bg-muted text-foreground",
                  )}
                >
                  <span className="text-xs font-bold">
                    {applySchoolLevel === "primary" ? "Toàn bộ Cấp 1" : applySchoolLevel === "secondary" ? "Toàn bộ Cấp 2" : "Toàn bộ trường"}
                  </span>
                  <span className="text-[11px] text-muted-foreground mt-0.5">Tất cả lớp thuộc phạm vi</span>
                </button>

                <button
                  type="button"
                  onClick={() => setApplyScope("class")}
                  disabled={!selectedClassId}
                  className={cn(
                    "flex flex-col items-start p-3 rounded-xl border text-left transition disabled:opacity-50",
                    applyScope === "class" ? "border-primary bg-primary/5 text-primary font-bold shadow-xs" : "border-border hover:bg-muted text-foreground",
                  )}
                >
                  <span className="text-xs font-bold">Lớp đang chọn</span>
                  <span className="text-[11px] text-muted-foreground mt-0.5 truncate w-full">
                    {selectedClassId ? (catalogName(classes, selectedClassId) || "Lớp đã chọn") : "Chưa chọn lớp"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setApplyScope("teacher")}
                  disabled={!selectedTeacherId}
                  className={cn(
                    "flex flex-col items-start p-3 rounded-xl border text-left transition disabled:opacity-50",
                    applyScope === "teacher" ? "border-primary bg-primary/5 text-primary font-bold shadow-xs" : "border-border hover:bg-muted text-foreground",
                  )}
                >
                  <span className="text-xs font-bold">Giáo viên đang chọn</span>
                  <span className="text-[11px] text-muted-foreground mt-0.5 truncate w-full">
                    {selectedTeacherId ? (catalogName(teachers, selectedTeacherId) || "GV đã chọn") : "Chưa chọn GV"}
                  </span>
                </button>
              </div>
            </div>

            {/* Target Weeks Selection (Tuần hướng đến) */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="font-bold text-foreground">Tuần hướng đến (nhận dữ liệu đồng bộ)</Label>
                <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setApplyTargetMode("single")}
                    className={cn(
                      "px-2.5 py-1 rounded-md font-semibold transition text-xs",
                      applyTargetMode === "single" ? "bg-card text-foreground shadow-2xs font-bold" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    1 tuần đích cụ thể
                  </button>
                  <button
                    type="button"
                    onClick={() => setApplyTargetMode("multiple")}
                    className={cn(
                      "px-2.5 py-1 rounded-md font-semibold transition text-xs",
                      applyTargetMode === "multiple" ? "bg-card text-foreground shadow-2xs font-bold" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Nhiều tuần liên tiếp
                  </button>
                </div>
              </div>

              {applyTargetMode === "single" ? (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2.5">
                  <div>
                    <span className="text-[11px] font-semibold text-indigo-900 block mb-1">
                      Mở sổ lịch để chọn tuần hướng đến:
                    </span>
                    <Input
                      type="date"
                      value={applyTargetWeek}
                      onChange={(e) => setApplyTargetWeek(normalizeWeekStartDateOnly(e.target.value))}
                      className="h-9 text-xs font-bold bg-white border-indigo-200 text-indigo-950"
                    />
                  </div>

                  {/* Phím tắt chọn nhanh tuần kế tiếp */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] font-medium text-indigo-800 mr-1">Chọn nhanh:</span>
                    {[
                      { label: "Tuần sau (+1)", days: 7 },
                      { label: "Sau 2 tuần (+2)", days: 14 },
                      { label: "Sau 3 tuần (+3)", days: 21 },
                      { label: "Sau 4 tuần (+4)", days: 28 },
                    ].map((btn) => {
                      const computedTarget = addDaysDateOnly(applySourceWeek, btn.days);
                      const isSelected = applyTargetWeek === computedTarget;
                      return (
                        <Button
                          key={btn.days}
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setApplyTargetWeek(computedTarget)}
                          className={cn(
                            "h-7 text-[11px] px-2.5 py-0 border-indigo-200 transition-all",
                            isSelected
                              ? "bg-indigo-600 text-white font-bold hover:bg-indigo-700 shadow-xs"
                              : "bg-white text-indigo-900 hover:bg-indigo-100"
                          )}
                        >
                          {btn.label}
                        </Button>
                      );
                    })}
                  </div>

                  <div className="rounded-lg bg-white/90 border border-indigo-200 p-2.5 text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
                    <div>
                      <span className="text-muted-foreground text-[10px] uppercase font-bold block">Tuần đích hướng đến:</span>
                      <span className="font-bold text-indigo-950 text-sm">{formatWeekRange(applyTargetWeek)}</span>
                    </div>
                    {applyTargetWeek === applySourceWeek ? (
                      <Badge tone="danger">Trùng tuần nguồn!</Badge>
                    ) : (
                      <Badge tone="success">Tuần đích hợp lệ</Badge>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { count: 1, label: "1 tuần kế tiếp", desc: "1 tuần" },
                      { count: 2, label: "2 tuần kế tiếp", desc: "2 tuần" },
                      { count: 3, label: "3 tuần kế tiếp", desc: "3 tuần" },
                      { count: 4, label: "4 tuần kế tiếp", desc: "1 tháng" },
                    ].map((item) => (
                      <button
                        key={item.count}
                        type="button"
                        onClick={() => setApplyWeeksCount(item.count)}
                        className={cn(
                          "flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition",
                          applyWeeksCount === item.count
                            ? "border-indigo-600 bg-indigo-50 text-indigo-900 font-bold ring-1 ring-indigo-600"
                            : "border-border hover:bg-muted text-foreground"
                        )}
                      >
                        <span className="text-xs font-bold">{item.label}</span>
                        <span className="text-[10px] text-muted-foreground mt-0.5">{item.desc}</span>
                      </button>
                    ))}
                  </div>

                  {/* Target weeks preview */}
                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 text-xs text-indigo-950 space-y-1.5">
                    <div className="font-bold flex items-center gap-1.5 text-indigo-900">
                      <ArrowRight className="h-4 w-4" />
                      Các tuần đích sẽ nhận lịch kể từ tuần nguồn ({formatWeekRange(applySourceWeek)}):
                    </div>
                    <ul className="list-disc list-inside space-y-0.5 pl-1 text-[11px] text-indigo-800">
                      {Array.from({ length: applyWeeksCount }).map((_, idx) => {
                        const targetMonday = addDaysDateOnly(applySourceWeek, (idx + 1) * 7);
                        return (
                          <li key={targetMonday} className="font-medium">
                            Tuần {idx + 1}: <strong>{formatWeekRange(targetMonday)}</strong>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              )}
              <p className="text-[11px] text-muted-foreground italic px-1">
                * Hệ thống sẽ tự động đối soát và bỏ qua các tiết học đã tồn tại ở tuần đích để tránh trùng lặp.
              </p>
            </div>

            {/* Live Progress Bar during execution */}
            {applying && applyProgress ? (
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 space-y-2">
                <div className="flex items-center justify-between font-bold">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    {applyProgress.message}
                  </span>
                  <span>{Math.round((applyProgress.current / applyProgress.total) * 100)}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200">
                  <div
                    className="h-full bg-blue-600 transition-all duration-150"
                    style={{ width: `${(applyProgress.current / applyProgress.total) * 100}%` }}
                  />
                </div>
              </div>
            ) : null}

            {applyError ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {applyError}
              </div>
            ) : null}
          </div>
        </Modal>

        {/* Modal: Khóa / Mở lịch dạy đối với Giáo viên */}
        <Modal
          open={toggleLockModalOpen}
          onOpenChange={(next) => {
            if (!lockingSchedule) {
              setToggleLockModalOpen(next);
            }
          }}
          title={scheduleConfig?.isLocked ? "Mở khóa lịch dạy cho Giáo viên" : "Khóa lịch dạy đối với Giáo viên"}
          description={
            scheduleConfig?.isLocked
              ? "Giáo viên sẽ có thể truy cập lại trang xem lịch dạy và xem thời khóa biểu mới nhất theo thời gian thực."
              : "Khóa quyền truy cập vào lịch dạy của giáo viên, phòng trường hợp bạn chưa xếp xong hoặc đang điều chỉnh để giáo viên không xem nhầm lịch cũ."
          }
          footer={(
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={lockingSchedule} onClick={() => setToggleLockModalOpen(false)}>
                Hủy
              </Button>
              <Button
                loading={lockingSchedule}
                onClick={handleToggleScheduleLock}
                className={scheduleConfig?.isLocked ? "bg-emerald-600 hover:bg-emerald-700 text-white font-bold" : "bg-rose-600 hover:bg-rose-700 text-white font-bold"}
              >
                {scheduleConfig?.isLocked ? (
                  <>
                    <Unlock className="h-4 w-4" />
                    Xác nhận Mở khóa
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" />
                    Xác nhận Khóa lịch dạy
                  </>
                )}
              </Button>
            </div>
          )}
        >
          <div className="space-y-4">
            <div className={cn(
              "rounded-xl border p-4 text-xs space-y-2",
              scheduleConfig?.isLocked
                ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                : "border-amber-200 bg-amber-50 text-amber-950"
            )}>
              <div className="font-bold flex items-center gap-1.5 text-sm">
                {scheduleConfig?.isLocked ? (
                  <>
                    <Unlock className="h-4 w-4 text-emerald-600" />
                    Hiện tại: Lịch dạy đang bị KHÓA
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4 text-amber-600" />
                    Hiện tại: Lịch dạy đang MỞ
                  </>
                )}
              </div>
              <p className="leading-relaxed">
                {scheduleConfig?.isLocked
                  ? "Khi bạn bấm 'Xác nhận Mở khóa', toàn bộ giáo viên trong trường sẽ ngay lập tức vào được lịch dạy và xem thời khóa biểu phân công mới."
                  : "Khi bạn bấm 'Xác nhận Khóa lịch dạy', toàn bộ giáo viên truy cập trang lịch dạy sẽ thấy màn hình thông báo tạm khóa và không xem được lịch cũ cho đến khi bạn mở lại."}
              </p>
              {scheduleConfig?.isLocked && scheduleConfig.lockedAt ? (
                <p className="text-[11px] text-muted-foreground pt-1 border-t border-emerald-200/60">
                  Thời điểm khóa: {format(parseISO(scheduleConfig.lockedAt), "dd/MM/yyyy HH:mm:ss")}
                  {scheduleConfig.lockedByName ? ` bởi ${scheduleConfig.lockedByName}` : ""}
                </p>
              ) : null}
            </div>

            {!scheduleConfig?.isLocked && (
              <div>
                <Label>Lời nhắn thông báo hiển thị cho Giáo viên (Tùy chọn)</Label>
                <Input
                  value={lockReasonInput}
                  onChange={(e) => setLockReasonInput(e.target.value)}
                  placeholder="Thời khóa biểu đang được xếp lại và điều chỉnh. Vui lòng quay lại sau!"
                  className="mt-1"
                />
                <span className="text-[11px] text-muted-foreground mt-1 block">
                  Lời nhắn này sẽ hiển thị trang trọng trên màn hình của giáo viên khi họ truy cập lịch dạy.
                </span>
              </div>
            )}
          </div>
        </Modal>

        {/* Export Timetable Modal */}
        <Modal
          open={exportOpen}
          onOpenChange={(next) => { setExportOpen(next); if (!next) setExportError(""); }}
          title={
            exportSchoolLevel === "primary"
              ? "In / Xuất thời khóa biểu Cấp 1 (Tiểu học)"
              : exportSchoolLevel === "secondary"
                ? "In / Xuất thời khóa biểu Cấp 2 (THCS)"
                : "In / Xuất thời khóa biểu cho học sinh"
          }
          description="Chọn tuần, cấp học và lớp. Bạn có thể in trực tiếp, xuất file Excel từng lớp hoặc xuất thời khóa biểu tổng thể (ma trận Sáng/Chiều dạng XML)."
          footer={(
            <div className="flex flex-wrap justify-between items-center w-full gap-2">
              <Button
                variant="secondary"
                onClick={() => window.print()}
                className="gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50 font-medium"
              >
                <Printer className="h-4 w-4 text-slate-600" />
                In trực tiếp
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={() => setExportOpen(false)}>Đóng</Button>
                <Button
                  variant="secondary"
                  loading={Boolean(masterExporting)}
                  onClick={() => exportMasterTimetable((exportSchoolLevel as "primary" | "secondary") || "all")}
                  className="border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold gap-1.5 shadow-xs"
                  title="Xuất thời khóa biểu tổng thể cả cấp dạng ma trận Sáng & Chiều (XML chuẩn)"
                >
                  <FileSpreadsheet className="h-4 w-4 text-amber-600" />
                  Xuất TKB tổng thể (XML)
                </Button>
                <Button loading={exporting} onClick={exportStudentTimetable} className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs">
                  <FileSpreadsheet className="h-4 w-4" />Xuất từng lớp (Excel)
                </Button>
              </div>
            </div>
          )}
        >
          <div className="space-y-4">
            {/* Lựa chọn cấp học xuất */}
            <div>
              <Label>Cấp học cần xuất / in</Label>
              <div className="grid grid-cols-3 gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => {
                    setExportSchoolLevel("primary");
                    setExportSchoolName("TRƯỜNG TIỂU HỌC");
                    setExportClassId("");
                  }}
                  className={cn(
                    "flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition",
                    exportSchoolLevel === "primary" ? "border-teal-600 bg-teal-50 text-teal-900 font-bold ring-1 ring-teal-600" : "border-border hover:bg-muted text-foreground",
                  )}
                >
                  <span className="text-xs font-bold">Cấp 1 (Tiểu học)</span>
                  <span className="text-[10px] text-muted-foreground mt-0.5">Khối 1 – Khối 5</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportSchoolLevel("secondary");
                    setExportSchoolName("TRƯỜNG THCS");
                    setExportClassId("");
                  }}
                  className={cn(
                    "flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition",
                    exportSchoolLevel === "secondary" ? "border-emerald-600 bg-emerald-50 text-emerald-900 font-bold ring-1 ring-emerald-600" : "border-border hover:bg-muted text-foreground",
                  )}
                >
                  <span className="text-xs font-bold">Cấp 2 (THCS)</span>
                  <span className="text-[10px] text-muted-foreground mt-0.5">Khối 6 – Khối 9</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportSchoolLevel("");
                    setExportSchoolName("TRƯỜNG PHỔ THÔNG LIÊN CẤP");
                    setExportClassId("");
                  }}
                  disabled={role === "bgh" && bghSchoolLevel !== "all"}
                  className={cn(
                    "flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition disabled:opacity-50",
                    !exportSchoolLevel ? "border-primary bg-primary/5 text-primary font-bold ring-1 ring-primary" : "border-border hover:bg-muted text-foreground",
                  )}
                >
                  <span className="text-xs font-bold">Tất cả cấp</span>
                  <span className="text-[10px] text-muted-foreground mt-0.5">Toàn trường</span>
                </button>
              </div>
            </div>

            <div>
              <Label>Tên trường hiển thị trên file</Label>
              <Input value={exportSchoolName} onChange={(event) => setExportSchoolName(event.target.value)} placeholder="TRƯỜNG THCS ..." />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>Tuần bắt đầu</Label>
                <Input type="date" value={exportWeekStart} onChange={(event) => setExportWeekStart(event.target.value)} />
              </div>
              <div>
                <Label>Lớp cần xuất</Label>
                <select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" value={exportClassId} onChange={(event) => setExportClassId(event.target.value)}>
                  <option value="">Tất cả lớp có lịch</option>
                  {exportFilteredClasses.map((row) => <option key={row.id} value={row.id}>{catalogOptionLabel(row)}</option>)}
                </select>
              </div>
            </div>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-muted/40 p-3">
              <input
                className="mt-1 h-4 w-4 rounded border-border"
                type="checkbox"
                checked={exportOnlyReady}
                onChange={(event) => setExportOnlyReady(event.target.checked)}
              />
              <span>
                <span className="block text-sm font-semibold">Chỉ xuất lịch đã sẵn sàng</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">Loại lịch đã hủy, cần xử lý, giáo viên thỉnh giảng chưa xác nhận, từ chối hoặc quá hạn.</span>
              </span>
            </label>
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
              Tuần đã chọn có <strong>{exportCandidateRows.length}</strong> lịch thuộc <strong>{exportClassCount}</strong> lớp phù hợp điều kiện xuất.
              <p className="mt-1 text-xs">Tệp có đuôi .xml và mở trực tiếp bằng Microsoft Excel; mỗi lớp là một sheet riêng (Thứ 2 đến Thứ 6).</p>
            </div>
            {exportError ? <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{exportError}</div> : null}
          </div>
        </Modal>

        {/* Create / Edit Schedule Modal */}
        <Modal
          open={open}
          onOpenChange={(next) => { setOpen(next); if (!next) setEditingSchedule(null); }}
          title={editingSchedule ? "Sửa lịch dạy" : "Tạo lịch dạy"}
          description="Chọn thông tin phân công giảng dạy. Tiết cuối được tính là tiết kết thúc của buổi học."
          wide
          footer={(
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOpen(false)}>Đóng</Button>
              <Button form="schedule-form" loading={submitting} type="submit" disabled={(Boolean(form.classId) && selectedFormTimeSlots.length === 0) || Boolean(selectedAvailabilityIssue)}>
                {editingSchedule ? "Lưu thay đổi" : "Kiểm tra và lưu"}
              </Button>
            </div>
          )}
        >
          <form id="schedule-form" className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
            {catalogFields.map(({ key, label, options }) => (
              <div key={key}>
                <Label>{label}</Label>
                <select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" required value={form[key]} onChange={(event) => setCatalogField(key, event.target.value)}>
                  <option value="">Chọn {label.toLocaleLowerCase("vi")}</option>
                  {options.map((row) => <option key={row.id} value={row.id}>{catalogOptionLabel(row)}</option>)}
                </select>
                {options.length === 0 ? <p className="mt-1 text-xs text-muted-foreground">Chưa có dữ liệu phù hợp.</p> : null}
              </div>
            ))}
            <div>
              <Label>Bộ môn của lịch</Label>
              <div className="flex min-h-11 items-center rounded-xl border border-border bg-muted px-3 py-2 text-sm font-semibold text-foreground">{departmentSummary}</div>
              {subjectDepartmentWarning ? <p className="mt-1 text-xs text-amber-700">{subjectDepartmentWarning}</p> : <p className="mt-1 text-xs text-muted-foreground">Bộ môn lấy theo hồ sơ giáo viên.</p>}
            </div>
            <div>
              <Label>Tuần bắt đầu</Label>
              <Input required type="date" value={form.weekStart} onChange={(event) => setField("weekStart", event.target.value)} />
            </div>
            <div>
              <Label>Thứ</Label>
              <select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" value={form.dayOfWeek} onChange={(event) => setField("dayOfWeek", event.target.value)}>
                {WEEKDAYS.map((day) => <option key={day} value={day}>Thứ {day}</option>)}
              </select>
            </div>
            <div>
              <Label>Tiết bắt đầu</Label>
              <select
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                required
                value={form.startPeriod}
                onChange={(event) => {
                  const nextStart = Number(event.target.value);
                  setForm((current) => ({ ...current, startPeriod: event.target.value, endPeriod: String(Math.max(nextStart, Number(current.endPeriod))) }));
                }}
              >
                {selectedFormTimeSlots.length === 0 ? <option value="">Chọn lớp để tải đúng bộ tiết</option> : null}
                {selectedFormTimeSlots.map((slot) => <option key={slot.id} value={periodNumber(slot)}>{primaryCatalogName(slot)} · {slot.startTime || "?"}–{slot.endTime || "?"}</option>)}
              </select>
            </div>
            <div>
              <Label>Tiết cuối cùng</Label>
              <select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" required value={form.endPeriod} onChange={(event) => setField("endPeriod", event.target.value)}>
                {selectedFormTimeSlots.filter((slot) => periodNumber(slot) >= Number(form.startPeriod)).map((slot) => <option key={slot.id} value={periodNumber(slot)}>{primaryCatalogName(slot)} · kết thúc {slot.endTime || "?"}</option>)}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">{selectedClassLevel ? `Đang dùng bộ tiết ${selectedClassLevel === "primary" ? "Tiểu học" : "THCS"}. ` : "Chọn lớp để xác định bộ tiết. "}Ví dụ học tiết 1 và 2: chọn bắt đầu 1, tiết cuối 2.</p>
            </div>
            {selectedTeacherIsAdjunct ? (
              <div className="sm:col-span-2">
                <Label>Hạn xác nhận <span className="text-rose-600">*</span></Label>
                <Input required type="datetime-local" value={form.confirmationDeadline} onChange={(event) => setField("confirmationDeadline", event.target.value)} />
                <p className="mt-1 text-xs text-muted-foreground">Chỉ áp dụng cho giáo viên thỉnh giảng.</p>
              </div>
            ) : null}
            {selectedTeacherIsAdjunct ? (
              <div className={`sm:col-span-2 rounded-xl border px-4 py-3 text-sm ${selectedAvailabilityIssue ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
                {selectedAvailabilityIssue || `Khung giờ hợp lệ. Giáo viên đã được duyệt cho Thứ ${form.dayOfWeek}, tiết ${form.startPeriod}${form.endPeriod !== form.startPeriod ? `–${form.endPeriod}` : ""}.`}
                {selectedAvailability && Array.isArray(selectedAvailability.slots) ? <p className="mt-1 text-xs">Các ô đã duyệt: {selectedAvailability.slots.map((slot: unknown) => availabilitySlotLabel(slot, timeSlots)).join(", ")}</p> : null}
              </div>
            ) : null}
            {formError ? <div className="sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{formError}</div> : null}
          </form>
        </Modal>

        {/* Schedule Detail Modal */}
        <Modal
          open={Boolean(detail)}
          onOpenChange={(next) => !next && setDetail(null)}
          title="Chi tiết lịch dạy"
          description="Thông tin chi tiết về buổi học, phân công giáo viên và phòng học."
          footer={detail && (
            role === "admin" ||
            (role === "totruong" && detail.departmentId === managerDepartmentId) ||
            (role === "bgh" && (!bghSchoolLevel || bghSchoolLevel === "all" || (detail.schoolLevel || catalogSchoolLevel(classes.find((c) => c.id === detail.classId))) === bghSchoolLevel))
          ) ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" loading={cancelling} onClick={() => void cancelSelectedSchedule(detail)}>
                <Trash2 className="h-4 w-4" />Hủy lịch
              </Button>
              <Button onClick={() => openEdit(detail)}>
                <PencilLine className="h-4 w-4" />Sửa lịch
              </Button>
            </div>
          ) : undefined}
        >
          {detail ? (
            <div className="space-y-3 text-sm">
              {[
                ["Giáo viên thực dạy", catalogName(teachers, detail.actualTeacherId || detail.teacherId) || detail.actualTeacherId || detail.teacherId],
                ["Giáo viên gốc", textValue(detail.originalTeacherId) && detail.originalTeacherId !== (detail.actualTeacherId || detail.teacherId) ? catalogName(teachers, detail.originalTeacherId) || detail.originalTeacherId : "—"],
                ["Môn học", catalogName(subjects, detail.subjectId) || detail.subjectId],
                ["Lớp", catalogName(classes, detail.classId) || detail.classId],
                ["Phòng", catalogName(rooms, detail.roomId) || detail.roomId],
                ["Cơ sở", catalogName(campuses, detail.campusId) || detail.campusId],
                ["Thời lượng", periodDisplay(detail)],
                ["Trạng thái", detail.status],
                ["Xác nhận", detail.confirmationStatus],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-4 border-b border-border pb-3">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="text-right font-semibold">{value || "—"}</span>
                </div>
              ))}
              <div className="flex items-start gap-2 rounded-xl bg-blue-50 p-3 text-blue-700">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <p>Hệ thống tự động kiểm tra trùng lịch giáo viên, lớp học và phòng học khi cập nhật.</p>
              </div>
            </div>
          ) : null}
        </Modal>

        {/* Bulk Cancel Schedules Modal */}
        <Modal
          open={bulkCancelModalOpen}
          onOpenChange={(next) => {
            if (!bulkCancelling) {
              setBulkCancelModalOpen(next);
              if (!next) setBulkCancelError("");
            }
          }}
          title={`Hủy ${selectedScheduleIds.length} lịch dạy đã chọn`}
          description="Tất cả lịch được chọn sẽ chuyển sang trạng thái đã hủy (vẫn lưu lịch sử) và giải phóng giáo viên, lớp học, phòng học."
          footer={(
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={bulkCancelling} onClick={() => setBulkCancelModalOpen(false)}>
                Đóng
              </Button>
              <Button variant="danger" loading={bulkCancelling} onClick={() => void handleBulkCancelSchedules()}>
                <Trash2 className="h-4 w-4" />
                Xác nhận hủy {selectedScheduleIds.length} lịch
              </Button>
            </div>
          )}
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900">
              <p className="font-bold">Danh sách lịch sẽ hủy ({selectedScheduleIds.length} lịch):</p>
              <div className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1">
                {manageableCurrentSchedules
                  .filter((row) => selectedScheduleSet.has(row.id))
                  .map((row) => {
                    const subj = catalogName(subjects, row.subjectId) || row.subjectName || row.subjectId;
                    const cls = catalogName(classes, row.classId) || row.className || row.classId;
                    const tch = catalogName(teachers, row.actualTeacherId || row.teacherId) || row.teacherId;
                    return (
                      <div key={row.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 border border-rose-100">
                        <span className="font-semibold truncate">{subj} · Lớp {cls} · {tch}</span>
                        <span className="shrink-0 font-mono text-[11px] text-rose-700">Thứ {row.dayOfWeek} ({periodDisplay(row)})</span>
                      </div>
                    );
                  })}
              </div>
            </div>

            <div>
              <Label>Lý do hủy lịch <span className="text-rose-600">*</span></Label>
              <Input
                value={bulkCancelReason}
                onChange={(e) => setBulkCancelReason(e.target.value)}
                placeholder="Nhập lý do hủy các lịch đã chọn..."
                disabled={bulkCancelling}
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[
                  "Điều chỉnh thời khóa biểu",
                  "Xếp nhầm lịch",
                  "Nghỉ lễ / đổi lịch dạy",
                  "Xếp lại lịch mới",
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={bulkCancelling}
                    onClick={() => setBulkCancelReason(preset)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs font-medium transition",
                      bulkCancelReason === preset
                        ? "border-rose-400 bg-rose-50 text-rose-800 font-semibold"
                        : "border-border bg-muted/40 text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {bulkCancelProgress ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-2">
                <div className="flex items-center justify-between font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Đang hủy lịch...
                  </span>
                  <span>{bulkCancelProgress.current} / {bulkCancelProgress.total}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-rose-200">
                  <div
                    className="h-full bg-rose-600 transition-all duration-200"
                    style={{ width: `${Math.round((bulkCancelProgress.current / bulkCancelProgress.total) * 100)}%` }}
                  />
                </div>
              </div>
            ) : null}

            {bulkCancelError ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {bulkCancelError}
              </div>
            ) : null}
          </div>
        </Modal>

        <ScheduleImportModal
          open={importModalOpen}
          onOpenChange={setImportModalOpen}
          defaultWeekStart={selectedWeek}
          semesters={semesters}
          classes={classes}
          subjects={subjects}
          teachers={teachers}
          rooms={rooms}
          campuses={campuses}
          departments={departments}
          timeSlots={timeSlots}
          scope={{
            role,
            bghSchoolLevel,
            managerDepartmentId,
          }}
          onImported={(importedWeek) => {
            if (importedWeek && importedWeek !== selectedWeek) {
              setSelectedWeek(importedWeek);
            }
          }}
        />
      </Shell>
    </RoleGuard>
  );
}
