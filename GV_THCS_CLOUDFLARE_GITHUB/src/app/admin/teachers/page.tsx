"use client";

/* eslint-disable @next/next/no-img-element */

import type { Role, SchoolLevel, TeacherInput, TeachingRole } from "@school/shared";
import { CirclePlus, Copy, Download, FileSpreadsheet, ImagePlus, KeyRound, PencilLine, RotateCcw, Search, ShieldCheck, Trash2, Upload, UsersRound } from "lucide-react";
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, type DocumentData } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { type FormEvent, useEffect, useMemo, useState } from "react";

import { PageHeader } from "@/components/page-header";
import { Shell } from "@/components/shell";
import { Badge, Button, Card, EmptyState, Input, Label, Modal, Skeleton } from "@/components/ui";
import { RoleGuard } from "@/features/auth/role-guard";
import { useAuth } from "@/features/auth/use-auth";
import { createTeacherAccount, firebaseErrorMessage, setUserRole } from "@/lib/firebase/callables";
import { resetTeacherPassword } from "@/lib/firebase/password-callables";
import { deleteTeacherAccount } from "@/lib/firebase/teacher-admin-callables";
import { firebaseStorage, firestore } from "@/lib/firebase/client";
import { firebaseDataErrorMessage } from "@/lib/firebase/errors";
import { todayDateOnly } from "@/lib/date-only";
import { cn, formatCurrency, initials } from "@/lib/utils";
import { exportTeachersToExcel, exportTeachersToXml, formatDob, getTeacherHomeroomClassNames, getTeacherSubjectNames } from "@/lib/exports/teacher-export";
import { teacherDepartmentIds as getTeacherDepartmentIds, teacherSecondaryDepartmentIds } from "@/lib/teaching-assignments";
import { toast } from "sonner";

type TeacherRow = DocumentData & { id: string };
type CatalogRow = DocumentData & { id: string };

type TeachingAssignmentForm = {
  subjectId: string;
  gradeLevels: number[];
};

type FormState = {
  teacherCode: string;
  fullName: string;
  email: string;
  phone: string;
  address: string;
  dob: string;
  religion: string;
  positionTitle: string;
  bankAccountNumber: string;
  bankName: string;
  departmentId: string;
  homeroomDepartmentId: string;
  secondaryDepartmentIds: string[];
  subjectIds: string[];
  schoolLevels: SchoolLevel[];
  teachingRole: TeachingRole;
  teachingAssignments: TeachingAssignmentForm[];
  specialization: string;
  degree: string;
  startDate: string;
  teacherType: "co_huu" | "thinh_giang";
  standardPeriodsPerWeek: string;
  ratePerPeriod: string;
  campusId: string;
  contractType: string;
  contractNumber: string;
  contractExpiresAt: string;
  avatarUrl: string;
  status: "active" | "inactive";
  password: string;
  accountRole: Role;
  accountBghPosition: "hieutruong" | "phohieutruong";
  accountBghLevel: "primary" | "secondary" | "all";
  isTeaching: boolean;
};

const initialForm: FormState = {
  teacherCode: "",
  fullName: "",
  email: "",
  phone: "",
  address: "",
  dob: "",
  religion: "",
  positionTitle: "",
  bankAccountNumber: "",
  bankName: "",
  departmentId: "",
  homeroomDepartmentId: "",
  secondaryDepartmentIds: [],
  subjectIds: [],
  schoolLevels: ["secondary"],
  teachingRole: "bo_mon",
  teachingAssignments: [],
  specialization: "",
  degree: "Đại học",
  startDate: todayDateOnly(),
  teacherType: "co_huu",
  standardPeriodsPerWeek: "20",
  ratePerPeriod: "",
  campusId: "",
  contractType: "",
  contractNumber: "",
  contractExpiresAt: "",
  avatarUrl: "",
  status: "active",
  password: "",
  accountRole: "giaovien",
  accountBghPosition: "phohieutruong",
  accountBghLevel: "secondary",
  isTeaching: true,
};

function teacherStatus(value: unknown) {
  return value === "inactive" ? { label: "Ngừng hoạt động", tone: "danger" as const } : { label: "Đang hoạt động", tone: "success" as const };
}

function textValue(value: unknown) {
  return typeof value === "string" ? value : "";
}

function catalogName(rows: CatalogRow[], id: unknown) {
  const value = textValue(id);
  if (!value) return "";
  const row = rows.find((item) => item.id === value);
  return textValue(row?.name) || textValue(row?.code) || value;
}

function activeCatalogRows(rows: CatalogRow[]) {
  return rows
    .filter((row) => row.isActive !== false && row.status !== "inactive" && row.status !== "archived")
    .sort((first, second) => catalogName([first], first.id).localeCompare(catalogName([second], second.id), "vi"));
}

function schoolLevelForGrade(grade: number): SchoolLevel | "" {
  if (grade >= 1 && grade <= 5) return "primary";
  if (grade >= 6 && grade <= 9) return "secondary";
  return "";
}

function gradeOfSubject(subject: CatalogRow | undefined) {
  const grade = Number(subject?.grade ?? subject?.gradeLevel ?? 0);
  return Number.isInteger(grade) && grade >= 1 && grade <= 9 ? grade : 0;
}

function normalizeSchoolLevels(value: unknown): SchoolLevel[] {
  if (Array.isArray(value)) {
    const levels = value.filter((item): item is SchoolLevel => item === "primary" || item === "secondary");
    if (levels.length > 0) return [...new Set(levels)];
  }
  return ["secondary"];
}

function gradesForSchoolLevels(levels: SchoolLevel[]) {
  const grades: number[] = [];
  if (levels.includes("primary")) grades.push(1, 2, 3, 4, 5);
  if (levels.includes("secondary")) grades.push(6, 7, 8, 9);
  return grades;
}

function subjectMatchesSchoolLevels(subject: CatalogRow, levels: SchoolLevel[]) {
  const explicitLevel = textValue(subject.schoolLevel);
  if (explicitLevel === "both") return true;
  if (explicitLevel === "primary" || explicitLevel === "secondary") return levels.includes(explicitLevel);
  const grade = gradeOfSubject(subject);
  const inferred = schoolLevelForGrade(grade);
  return !inferred || levels.includes(inferred);
}

function eligibleGradesForSubject(subject: CatalogRow, levels: SchoolLevel[]) {
  const grade = gradeOfSubject(subject);
  if (grade) return levels.includes(schoolLevelForGrade(grade) as SchoolLevel) ? [grade] : [];
  return gradesForSchoolLevels(levels);
}

function departmentMatchesSchoolLevels(department: CatalogRow, levels: SchoolLevel[]) {
  const level = textValue(department.schoolLevel);
  if (!level) return true; // Bộ môn cũ chưa gắn cấp học: giữ tương thích dữ liệu hiện hữu.
  if (level === "both") return true;
  if (levels.length === 2) return false; // GV dạy cả hai cấp phải thuộc tổ dùng chung hai cấp.
  return levels.includes(level as SchoolLevel);
}

function schoolLevelLabel(value: unknown) {
  const levels = normalizeSchoolLevels(value);
  if (levels.length === 2) return "Tiểu học + THCS";
  return levels[0] === "primary" ? "Tiểu học" : "THCS";
}

function teachingRoleLabel(value: unknown) {
  if (value === "chu_nhiem") return "Chủ nhiệm";
  if (value === "ca_hai") return "Chủ nhiệm + bộ môn";
  return "Bộ môn";
}

function generateTemporaryPassword() {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%";
  const all = `${upper}${lower}${digits}${symbols}`;
  const pick = (source: string) => source[crypto.getRandomValues(new Uint32Array(1))[0] % source.length];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 12) chars.push(pick(all));
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swapIndex = crypto.getRandomValues(new Uint32Array(1))[0] % (index + 1);
    [chars[index], chars[swapIndex]] = [chars[swapIndex], chars[index]];
  }
  return chars.join("");
}

type CredentialResult = {
  teacherId: string;
  fullName: string;
  email: string;
  temporaryPassword: string;
};

function formFromTeacher(row: TeacherRow, subjects: CatalogRow[]): FormState {
  const contract = typeof row.contract === "object" && row.contract ? row.contract as Record<string, unknown> : {};
  const schoolLevels = normalizeSchoolLevels(row.schoolLevels);
  const subjectIds = Array.isArray(row.subjectIds) ? row.subjectIds.map(String) : textValue(row.subjectIds).split(",").map((value) => value.trim()).filter(Boolean);
  const storedAssignments = Array.isArray(row.teachingAssignments) ? row.teachingAssignments : [];
  const teachingAssignments: TeachingAssignmentForm[] = storedAssignments.length > 0
    ? storedAssignments.map((assignment) => {
        const item = assignment as Record<string, unknown>;
        return {
          subjectId: textValue(item.subjectId),
          gradeLevels: Array.isArray(item.gradeLevels) ? item.gradeLevels.map(Number).filter((grade) => Number.isInteger(grade) && grade >= 1 && grade <= 9) : [],
        };
      }).filter((assignment) => assignment.subjectId && assignment.gradeLevels.length > 0)
    : subjectIds.map((subjectId) => {
        const subject = subjects.find((item) => item.id === subjectId);
        const eligible = subject ? eligibleGradesForSubject(subject, schoolLevels) : gradesForSchoolLevels(schoolLevels);
        return { subjectId, gradeLevels: eligible };
      });
  return {
    teacherCode: textValue(row.teacherCode),
    fullName: textValue(row.fullName),
    email: textValue(row.email),
    phone: textValue(row.phone),
    address: textValue(row.address),
    dob: textValue(row.dob),
    religion: textValue(row.religion),
    positionTitle: textValue(row.positionTitle),
    bankAccountNumber: textValue(row.bankAccountNumber),
    bankName: textValue(row.bankName),
    departmentId: textValue(row.departmentId),
    homeroomDepartmentId: textValue(row.homeroomDepartmentId),
    secondaryDepartmentIds: teacherSecondaryDepartmentIds(row),
    subjectIds,
    schoolLevels,
    teachingRole: row.teachingRole === "chu_nhiem" || row.teachingRole === "ca_hai" ? row.teachingRole : "bo_mon",
    teachingAssignments,
    specialization: textValue(row.specialization),
    degree: textValue(row.degree) || "Đại học",
    startDate: textValue(row.startDate) || todayDateOnly(),
    teacherType: row.teacherType === "thinh_giang" ? "thinh_giang" : "co_huu",
    standardPeriodsPerWeek: row.standardPeriodsPerWeek === null || row.standardPeriodsPerWeek === undefined ? "" : String(row.standardPeriodsPerWeek),
    ratePerPeriod: row.ratePerPeriod === null || row.ratePerPeriod === undefined ? "" : String(row.ratePerPeriod),
    campusId: textValue(row.campusId),
    contractType: textValue(contract.type),
    contractNumber: textValue(contract.number),
    contractExpiresAt: textValue(contract.expiresAt),
    avatarUrl: textValue(row.avatarUrl),
    status: row.status === "inactive" ? "inactive" : "active",
    password: "",
    accountRole: "giaovien",
    accountBghPosition: "phohieutruong",
    accountBghLevel: "secondary",
    isTeaching: true,
  };
}

export default function TeachersPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<TeacherRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [levelFilter, setLevelFilter] = useState("all");
  const [open, setOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<TeacherRow | null>(null);
  const [form, setForm] = useState<FormState>(initialForm);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [roleForm, setRoleForm] = useState<{
    email: string;
    role: Role;
    departmentId: string;
    bghPosition?: "hieutruong" | "phohieutruong";
    schoolLevel?: "primary" | "secondary" | "all";
    teacherId: string;
  }>({
    email: "",
    role: "giaovien",
    departmentId: "",
    bghPosition: "phohieutruong",
    schoolLevel: "secondary",
    teacherId: "",
  });
  const [roleSubmitting, setRoleSubmitting] = useState(false);
  const [roleMessage, setRoleMessage] = useState("");
  const [roleError, setRoleError] = useState("");
  const [avatarTarget, setAvatarTarget] = useState<TeacherRow | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarSubmitting, setAvatarSubmitting] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [departments, setDepartments] = useState<CatalogRow[]>([]);
  const [subjects, setSubjects] = useState<CatalogRow[]>([]);
  const [campuses, setCampuses] = useState<CatalogRow[]>([]);
  const [classes, setClasses] = useState<CatalogRow[]>([]);
  const [schoolYears, setSchoolYears] = useState<CatalogRow[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [temporaryPasswords, setTemporaryPasswords] = useState<Record<string, string>>({});
  const [resettingTeacherId, setResettingTeacherId] = useState("");
  const [deletingTeacherId, setDeletingTeacherId] = useState("");
  const [credentialResult, setCredentialResult] = useState<CredentialResult | null>(null);

  useEffect(() => {
    const teachersQuery = query(collection(firestore, "teachers"), orderBy("fullName"), limit(200));
    return onSnapshot(
      teachersQuery,
      (snapshot) => {
        setRows(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })));
        setLoading(false);
      },
      () => {
        setError("Không thể tải danh sách giáo viên. Hãy kiểm tra Firestore Rules và dữ liệu.");
        setLoading(false);
      },
    );
  }, []);

  useEffect(() => {
    setCatalogError("");
    const watch = (collectionName: string, setter: (rows: CatalogRow[]) => void) => onSnapshot(
      query(collection(firestore, collectionName), limit(500)),
      (snapshot) => setter(activeCatalogRows(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })))),
      (snapshotError) => setCatalogError(firebaseDataErrorMessage(snapshotError)),
    );
    const unsubscribers = [
      watch("departments", setDepartments),
      watch("subjects", setSubjects),
      watch("campuses", setCampuses),
      watch("classes", setClasses),
      watch("schoolYears", setSchoolYears),
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, []);

  const homeroomClassesByTeacherId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of classes) {
      if (c.homeroomTeacherId) {
        const list = map.get(c.homeroomTeacherId) || [];
        list.push(c.name || c.code || c.id);
        map.set(c.homeroomTeacherId, list);
      }
    }
    return map;
  }, [classes]);

  const countPrimary = useMemo(
    () => rows.filter((r) => normalizeSchoolLevels(r.schoolLevels).includes("primary")).length,
    [rows],
  );
  const countSecondary = useMemo(
    () => rows.filter((r) => normalizeSchoolLevels(r.schoolLevels).includes("secondary")).length,
    [rows],
  );

  const activeSchoolYearName = useMemo(() => {
    const active = schoolYears.find((y) => y.isActive) || schoolYears[0];
    return active ? (textValue(active.name) || textValue(active.code) || "2025 - 2026") : "2025 - 2026";
  }, [schoolYears]);

  const filteredRows = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase("vi");
    return rows.filter((row) => {
      const homerooms = homeroomClassesByTeacherId.get(row.id)?.join(" ") || "";
      const subjectsStr = getTeacherSubjectNames(row, subjects);
      const deptNames = getTeacherDepartmentIds(row).map((id) => catalogName(departments, id)).join(" ");
      const matchesKeyword = !keyword || [
        row.fullName,
        row.teacherCode,
        row.email,
        row.phone,
        row.address,
        row.dob,
        row.religion,
        row.positionTitle,
        row.degree,
        row.bankAccountNumber,
        row.bankName,
        row.departmentId,
        deptNames,
        row.specialization,
        homerooms,
        subjectsStr,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLocaleLowerCase("vi").includes(keyword));
      const matchesType = typeFilter === "all" || row.teacherType === typeFilter;
      const levels = normalizeSchoolLevels(row.schoolLevels);
      const matchesLevel = levelFilter === "all" || levels.includes(levelFilter as SchoolLevel);
      return matchesKeyword && matchesType && matchesLevel;
    });
  }, [departments, homeroomClassesByTeacherId, levelFilter, rows, search, subjects, typeFilter]);

  const availableDepartments = useMemo(
    () => departments.filter((department) => departmentMatchesSchoolLevels(department, form.schoolLevels)),
    [departments, form.schoolLevels],
  );

  const teacherDepartmentIds = useMemo(() => {
    return [...new Set([form.departmentId, ...form.secondaryDepartmentIds, form.homeroomDepartmentId].filter(Boolean))];
  }, [form.departmentId, form.secondaryDepartmentIds, form.homeroomDepartmentId]);

  const availableSubjects = useMemo(
    () => subjects
      .filter((subject) => {
        const matchesDept = teacherDepartmentIds.length === 0 || teacherDepartmentIds.includes(subject.departmentId);
        return matchesDept && subjectMatchesSchoolLevels(subject, form.schoolLevels);
      })
      .sort((a, b) => {
        const deptCompare = catalogName(departments, a.departmentId).localeCompare(catalogName(departments, b.departmentId), "vi");
        if (deptCompare !== 0) return deptCompare;
        return catalogName(subjects, a.id).localeCompare(catalogName(subjects, b.id), "vi");
      }),
    [departments, teacherDepartmentIds, form.schoolLevels, subjects],
  );

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function toggleSchoolLevel(level: SchoolLevel, checked: boolean) {
    setForm((current) => {
      const nextLevels = checked
        ? [...new Set([...current.schoolLevels, level])]
        : current.schoolLevels.filter((item) => item !== level);
      if (nextLevels.length === 0) return current;
      const currentDepartment = departments.find((item) => item.id === current.departmentId);
      const departmentId = currentDepartment && departmentMatchesSchoolLevels(currentDepartment, nextLevels) ? current.departmentId : "";
      const nextSecondaryDepartmentIds = current.secondaryDepartmentIds.filter((id) => {
        if (id === departmentId) return false;
        const dept = departments.find((item) => item.id === id);
        return dept ? departmentMatchesSchoolLevels(dept, nextLevels) : false;
      });
      const homeroomDept = departments.find((item) => item.id === current.homeroomDepartmentId);
      const homeroomDepartmentId = homeroomDept && nextLevels.includes("secondary") ? current.homeroomDepartmentId : "";
      const activeDeptIds = [...new Set([departmentId, ...nextSecondaryDepartmentIds, homeroomDepartmentId].filter(Boolean))];
      const nextAssignments = current.teachingAssignments
        .map((assignment) => {
          const subject = subjects.find((item) => item.id === assignment.subjectId);
          if (!subject) return null;
          if (activeDeptIds.length > 0 && !activeDeptIds.includes(subject.departmentId)) return null;
          const allowed = eligibleGradesForSubject(subject, nextLevels);
          return { ...assignment, gradeLevels: assignment.gradeLevels.filter((grade) => allowed.includes(grade)) };
        })
        .filter((assignment): assignment is TeachingAssignmentForm => Boolean(assignment && assignment.gradeLevels.length > 0));
      const nextSubjectIds = current.subjectIds.filter((subjectId) => nextAssignments.some((assignment) => assignment.subjectId === subjectId));
      return {
        ...current,
        schoolLevels: nextLevels,
        departmentId,
        secondaryDepartmentIds: nextSecondaryDepartmentIds,
        homeroomDepartmentId,
        subjectIds: departmentId ? nextSubjectIds : [],
        teachingAssignments: departmentId ? nextAssignments : [],
      };
    });
  }

  function selectDepartment(departmentId: string) {
    setForm((current) => {
      const nextSecondaryDepartmentIds = current.secondaryDepartmentIds.filter((id) => id !== departmentId);
      const activeDeptIds = [...new Set([departmentId, ...nextSecondaryDepartmentIds, current.homeroomDepartmentId].filter(Boolean))];
      const remainingSubjectIds = current.subjectIds.filter((id) => {
        const sub = subjects.find((s) => s.id === id);
        return sub && (activeDeptIds.length === 0 || activeDeptIds.includes(sub.departmentId));
      });
      const remainingAssignments = current.teachingAssignments.filter((a) => remainingSubjectIds.includes(a.subjectId));
      return {
        ...current,
        departmentId,
        secondaryDepartmentIds: nextSecondaryDepartmentIds,
        subjectIds: remainingSubjectIds,
        teachingAssignments: remainingAssignments,
      };
    });
  }

  function toggleSecondaryDepartment(departmentId: string, checked: boolean) {
    setForm((current) => {
      if (departmentId === current.departmentId) return current;
      const nextSecondaryDepartmentIds = checked
        ? [...new Set([...current.secondaryDepartmentIds, departmentId])]
        : current.secondaryDepartmentIds.filter((id) => id !== departmentId);
      const activeDeptIds = [...new Set([current.departmentId, ...nextSecondaryDepartmentIds, current.homeroomDepartmentId].filter(Boolean))];
      const remainingSubjectIds = current.subjectIds.filter((id) => {
        const sub = subjects.find((s) => s.id === id);
        return sub && (activeDeptIds.length === 0 || activeDeptIds.includes(sub.departmentId));
      });
      const remainingAssignments = current.teachingAssignments.filter((a) => remainingSubjectIds.includes(a.subjectId));
      return {
        ...current,
        secondaryDepartmentIds: nextSecondaryDepartmentIds,
        subjectIds: remainingSubjectIds,
        teachingAssignments: remainingAssignments,
      };
    });
  }

  function selectHomeroomDepartment(homeroomDepartmentId: string) {
    setForm((current) => {
      const activeDeptIds = [...new Set([current.departmentId, ...current.secondaryDepartmentIds, homeroomDepartmentId].filter(Boolean))];
      const remainingSubjectIds = current.subjectIds.filter((id) => {
        const sub = subjects.find((s) => s.id === id);
        return sub && (activeDeptIds.length === 0 || activeDeptIds.includes(sub.departmentId));
      });
      const remainingAssignments = current.teachingAssignments.filter((a) => remainingSubjectIds.includes(a.subjectId));
      return {
        ...current,
        homeroomDepartmentId,
        subjectIds: remainingSubjectIds,
        teachingAssignments: remainingAssignments,
      };
    });
  }

  function toggleSubject(subject: CatalogRow, checked: boolean) {
    setForm((current) => {
      if (!checked) {
        return {
          ...current,
          subjectIds: current.subjectIds.filter((id) => id !== subject.id),
          teachingAssignments: current.teachingAssignments.filter((assignment) => assignment.subjectId !== subject.id),
        };
      }
      const gradeLevels = eligibleGradesForSubject(subject, current.schoolLevels);
      if (gradeLevels.length === 0) return current;
      return {
        ...current,
        subjectIds: [...new Set([...current.subjectIds, subject.id])],
        teachingAssignments: [
          ...current.teachingAssignments.filter((assignment) => assignment.subjectId !== subject.id),
          { subjectId: subject.id, gradeLevels },
        ],
      };
    });
  }

  function toggleAssignmentGrade(subjectId: string, grade: number, checked: boolean) {
    setForm((current) => {
      const assignment = current.teachingAssignments.find((item) => item.subjectId === subjectId);
      if (!assignment) return current;
      const gradeLevels = checked
        ? [...new Set([...assignment.gradeLevels, grade])].sort((a, b) => a - b)
        : assignment.gradeLevels.filter((item) => item !== grade);
      if (gradeLevels.length === 0) {
        return {
          ...current,
          subjectIds: current.subjectIds.filter((id) => id !== subjectId),
          teachingAssignments: current.teachingAssignments.filter((item) => item.subjectId !== subjectId),
        };
      }
      return {
        ...current,
        teachingAssignments: current.teachingAssignments.map((item) => item.subjectId === subjectId ? { ...item, gradeLevels } : item),
      };
    });
  }

  function openCreate() {
    setEditingTeacher(null);
    setForm({ ...initialForm, password: generateTemporaryPassword() });
    setFormError("");
    setSuccessMessage("");
    setOpen(true);
  }

  function openEdit(row: TeacherRow) {
    setEditingTeacher(row);
    setForm(formFromTeacher(row, subjects));
    setFormError("");
    setSuccessMessage("");
    setOpen(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setFormError("");
    setSuccessMessage("");
    try {
      if (!user) {
        throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
      }
      if (form.isTeaching || editingTeacher) {
        if (!form.departmentId) {
          throw new Error("Vui lòng chọn bộ môn / tổ chuyên môn.");
        }
        if (form.schoolLevels.length === 0) {
          throw new Error("Vui lòng chọn ít nhất một cấp học phụ trách.");
        }
        if (form.subjectIds.length === 0) {
          throw new Error("Vui lòng chọn ít nhất một môn giảng dạy.");
        }
        if (form.teachingAssignments.length !== form.subjectIds.length || form.teachingAssignments.some((assignment) => assignment.gradeLevels.length === 0)) {
          throw new Error("Mỗi môn giảng dạy cần có ít nhất một khối phụ trách.");
        }
      }
      const teacher: TeacherInput & { homeroomDepartmentId?: string; secondaryDepartmentIds?: string[] } = {
        teacherCode: form.isTeaching ? form.teacherCode.trim() : "",
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        dob: form.dob.trim(),
        religion: form.religion.trim(),
        positionTitle: form.positionTitle.trim(),
        bankAccountNumber: form.bankAccountNumber.trim(),
        bankName: form.bankName.trim(),
        departmentId: form.isTeaching ? form.departmentId : (availableDepartments[0]?.id || "dept_general"),
        homeroomDepartmentId: (form.isTeaching && form.schoolLevels.includes("secondary")) ? form.homeroomDepartmentId : "",
        secondaryDepartmentIds: form.isTeaching
          ? [...new Set(form.secondaryDepartmentIds.filter((id) => id && id !== form.departmentId))]
          : [],
        subjectIds: form.isTeaching ? form.subjectIds : [],
        schoolLevels: form.isTeaching ? form.schoolLevels : [form.accountBghLevel === "primary" ? "primary" : "secondary"],
        teachingRole: form.isTeaching ? form.teachingRole : "bo_mon",
        teachingAssignments: form.isTeaching ? form.teachingAssignments : [],
        specialization: form.isTeaching ? form.specialization.trim() : (form.accountRole === "bgh" ? "Ban Giám Hiệu" : "Quản trị"),
        degree: form.isTeaching ? form.degree.trim() : "Đại học",
        startDate: form.isTeaching ? form.startDate : todayDateOnly(),
        teacherType: form.isTeaching ? form.teacherType : "co_huu",
        standardPeriodsPerWeek: form.isTeaching && form.teacherType === "co_huu" ? Number(form.standardPeriodsPerWeek) : null,
        ratePerPeriod: form.isTeaching && form.teacherType === "thinh_giang" ? Number(form.ratePerPeriod) : null,
        campusId: form.isTeaching ? form.campusId : (campuses[0]?.id || ""),
        status: form.status,
        avatarUrl: form.avatarUrl.trim(),
        contract: {
          type: form.isTeaching ? form.contractType : "",
          number: form.isTeaching ? form.contractNumber : "",
          expiresAt: form.isTeaching ? form.contractExpiresAt : "",
        },
        userId: editingTeacher ? textValue(editingTeacher.userId) : "",
      };
      if (editingTeacher) {
        await setDoc(doc(firestore, "teachers", editingTeacher.id), {
          ...teacher,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
          isActive: teacher.status === "active",
        }, { merge: true });
        setSuccessMessage("Đã cập nhật hồ sơ giáo viên.");
        toast.success("Đã cập nhật hồ sơ giáo viên.");
      } else {
        const payload: {
          teacher: TeacherInput;
          password?: string;
          role?: Role;
          bghPosition?: "hieutruong" | "phohieutruong";
          schoolLevel?: "primary" | "secondary" | "all";
          isTeaching?: boolean;
        } = {
          teacher,
          password: form.password || undefined,
          role: form.accountRole,
          isTeaching: form.isTeaching,
        };
        if (form.accountRole === "bgh") {
          payload.bghPosition = form.accountBghPosition;
          payload.schoolLevel = form.accountBghLevel;
        }
        const result = await createTeacherAccount(payload);
        const temporaryPassword = form.password || "";
        if (temporaryPassword) {
          const id = result.teacherId || result.uid || "account";
          setTemporaryPasswords((current) => ({ ...current, [id]: temporaryPassword }));
          setCredentialResult({
            teacherId: id,
            fullName: teacher.fullName,
            email: teacher.email,
            temporaryPassword,
          });
        }
        setSuccessMessage(form.isTeaching ? "Đã tạo tài khoản và hồ sơ giáo viên thành công." : "Đã tạo tài khoản cán bộ quản trị thành công.");
        toast.success(form.isTeaching ? "Đã tạo tài khoản và hồ sơ giáo viên thành công." : "Đã tạo tài khoản cán bộ quản trị thành công.");
        setForm(initialForm);
        setOpen(false);
      }
      if (editingTeacher) setTimeout(() => setOpen(false), 700);
    } catch (submitError) {
      setFormError(editingTeacher ? firebaseDataErrorMessage(submitError) : firebaseErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  }

  async function submitRoleAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRoleSubmitting(true);
    setRoleMessage("");
    setRoleError("");
    try {
      await setUserRole({
        email: roleForm.email.trim(),
        role: roleForm.role,
        departmentId: roleForm.role === "totruong" ? roleForm.departmentId.trim() : roleForm.departmentId.trim() || undefined,
        bghPosition: roleForm.role === "bgh" ? roleForm.bghPosition : undefined,
        schoolLevel: roleForm.role === "bgh" ? roleForm.schoolLevel : undefined,
        teacherId: roleForm.teacherId ? roleForm.teacherId.trim() : null,
      });
      setRoleMessage("Đã cập nhật phân quyền và liên kết hồ sơ giảng dạy. Người dùng cần đăng nhập lại để nhận Custom Claims mới.");
    } catch (submitError) {
      setRoleError(firebaseErrorMessage(submitError));
    } finally {
      setRoleSubmitting(false);
    }
  }

  async function copyTeacherId(teacherId: string) {
    try {
      await navigator.clipboard.writeText(teacherId);
      toast.success("Đã copy mã giáo viên.");
    } catch {
      toast.error("Không thể copy tự động. Bạn có thể bôi đen mã để copy thủ công.");
    }
  }

  async function copyTemporaryPassword(password: string) {
    try {
      await navigator.clipboard.writeText(password);
      toast.success("Đã copy mật khẩu tạm.");
    } catch {
      toast.error("Không thể copy tự động. Hãy copy thủ công.");
    }
  }

  async function deleteTeacher(row: TeacherRow) {
    const name = textValue(row.fullName) || textValue(row.email) || row.id;
    const confirmation = window.prompt(
      `Xóa vĩnh viễn giáo viên “${name}”?\nNếu giáo viên còn lớp chủ nhiệm, TKB, đánh giá, chấm công, lương... backend sẽ chặn.\nNhập XOA GIAO VIEN để xác nhận.`,
      "",
    );
    if (confirmation !== "XOA GIAO VIEN") return;

    setDeletingTeacherId(row.id);
    try {
      await deleteTeacherAccount(row.id);
      setTemporaryPasswords((current) => { const next = { ...current }; delete next[row.id]; return next; });
      toast.success("Đã xóa giáo viên và tài khoản đăng nhập liên quan.");
    } catch (deleteError) {
      toast.error(firebaseErrorMessage(deleteError));
    } finally {
      setDeletingTeacherId("");
    }
  }

  async function resetPasswordForTeacher(row: TeacherRow) {
    const teacherName = textValue(row.fullName) || textValue(row.email) || row.id;
    const confirmed = window.confirm(`Reset mật khẩu cho ${teacherName}? Giáo viên sẽ bị thu hồi phiên đăng nhập cũ và phải đổi mật khẩu tạm sau khi đăng nhập lại.`);
    if (!confirmed) return;

    setResettingTeacherId(row.id);
    try {
      const result = await resetTeacherPassword(row.id);
      setTemporaryPasswords((current) => ({ ...current, [row.id]: result.temporaryPassword }));
      setCredentialResult({
        teacherId: row.id,
        fullName: teacherName,
        email: textValue(row.email),
        temporaryPassword: result.temporaryPassword,
      });
      toast.success("Đã reset mật khẩu giáo viên.");
    } catch (resetError) {
      toast.error(firebaseErrorMessage(resetError));
    } finally {
      setResettingTeacherId("");
    }
  }

  async function uploadTeacherAvatar() {
    if (!user || !avatarTarget || !avatarFile) return;
    setAvatarSubmitting(true);
    setAvatarError("");
    try {
      const ownerId = textValue(avatarTarget.userId) || avatarTarget.id;
      const extension = avatarFile.name.split(".").pop() || "jpg";
      const storagePath = `avatars/${ownerId}/${avatarTarget.id}-${Date.now()}.${extension}`;
      const storageRef = ref(firebaseStorage, storagePath);
      await uploadBytes(storageRef, avatarFile, { contentType: avatarFile.type });
      const avatarUrl = await getDownloadURL(storageRef);
      await setDoc(doc(firestore, "teachers", avatarTarget.id), {
        avatarUrl,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }, { merge: true });
      toast.success("Đã cập nhật hình giáo viên.");
      setAvatarTarget(null);
      setAvatarFile(null);
    } catch (uploadError) {
      setAvatarError(firebaseDataErrorMessage(uploadError));
    } finally {
      setAvatarSubmitting(false);
    }
  }

  return (
    <RoleGuard allowedRoles={["admin"]}>
      <Shell>
        <PageHeader
          eyebrow="Quản trị nhân sự"
          title="Quản lý giáo viên"
          description="Quản lý giáo viên Tiểu học và THCS trong cùng hệ thống, gồm cấp học, vai trò, môn và khối được phép giảng dạy."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => exportTeachersToExcel(rows, classes, subjects, departments, activeSchoolYearName)}
                className="gap-1.5"
                title="Xuất danh sách giáo viên ra file Excel mẫu chuẩn Tam Hà (gồm Tiểu học, THCS và chi tiết)"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                Xuất Excel (.xlsx)
              </Button>
              <Button
                variant="secondary"
                onClick={() => exportTeachersToXml(rows, classes, subjects, departments, activeSchoolYearName)}
                className="gap-1.5"
                title="Xuất danh sách giáo viên ra file XML chuẩn Tam Hà"
              >
                <Download className="h-4 w-4 text-blue-600" />
                Xuất XML
              </Button>
              <Button onClick={openCreate} className="gap-1.5">
                <CirclePlus className="h-4 w-4" />
                Thêm giáo viên
              </Button>
            </div>
          }
        />

        {error ? <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}
        {catalogError ? <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Không thể tải đầy đủ danh mục: {catalogError}</div> : null}

        <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4 border bg-card">
            <p className="text-xs font-semibold text-muted-foreground uppercase">Tổng giáo viên</p>
            <p className="mt-1.5 text-2xl font-black text-foreground">{rows.length}</p>
            <p className="text-xs text-muted-foreground mt-0.5">Toàn trường (Cả 2 cấp)</p>
          </Card>
          <Card className="p-4 border bg-sky-500/5 border-sky-500/20">
            <p className="text-xs font-semibold text-sky-700 dark:text-sky-300 uppercase">Cấp 1 - Tiểu học</p>
            <p className="mt-1.5 text-2xl font-black text-sky-700 dark:text-sky-300">{countPrimary}</p>
            <p className="text-xs text-sky-600/80 mt-0.5">Giáo viên phụ trách khối 1–5</p>
          </Card>
          <Card className="p-4 border bg-purple-500/5 border-purple-500/20">
            <p className="text-xs font-semibold text-purple-700 dark:text-purple-300 uppercase">Cấp 2 - THCS</p>
            <p className="mt-1.5 text-2xl font-black text-purple-700 dark:text-purple-300">{countSecondary}</p>
            <p className="text-xs text-purple-600/80 mt-0.5">Giáo viên phụ trách khối 6–9</p>
          </Card>
          <Card className="p-4 border bg-emerald-500/5 border-emerald-500/20">
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 uppercase">GV Chủ nhiệm</p>
            <p className="mt-1.5 text-2xl font-black text-emerald-700 dark:text-emerald-300">{classes.filter((c) => Boolean(c.homeroomTeacherId)).length}</p>
            <p className="text-xs text-emerald-600/80 mt-0.5">Lớp đã có GVCN phụ trách</p>
          </Card>
        </div>

        <Card className="mb-5 p-5">
          <div className="mb-4 flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-bold">Phân quyền</h2>
              <p className="mt-1 text-sm text-muted-foreground">Phân công vai trò quản trị viên, Ban Giám Hiệu, tổ trưởng bộ môn hoặc giáo viên.</p>
            </div>
          </div>
          <form className="space-y-4" onSubmit={submitRoleAssignment}>
            <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr_1fr_1fr_auto] lg:items-end">
              <div>
                <Label>Email đăng nhập</Label>
                <Input
                  required
                  type="email"
                  value={roleForm.email}
                  onChange={(event) => {
                    const nextEmail = event.target.value;
                    setRoleForm((current) => {
                      const matched = rows.find(
                        (t) => typeof t.email === "string" && t.email.trim().toLowerCase() === nextEmail.trim().toLowerCase(),
                      );
                      return {
                        ...current,
                        email: nextEmail,
                        teacherId: matched ? matched.id : current.teacherId,
                      };
                    });
                  }}
                  placeholder="giaovien@truong.edu.vn"
                />
              </div>
              <div>
                <Label>Vai trò</Label>
                <select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" value={roleForm.role} onChange={(event) => setRoleForm((current) => ({ ...current, role: event.target.value as Role }))}>
                  <option value="admin">Quản trị viên</option>
                  <option value="bgh">Ban Giám Hiệu</option>
                  <option value="totruong">Tổ trưởng bộ môn</option>
                  <option value="giaovien">Giáo viên</option>
                </select>
              </div>
              {roleForm.role === "bgh" ? (
                <>
                  <div>
                    <Label>Chức vụ BGH</Label>
                    <select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" value={roleForm.bghPosition} onChange={(event) => setRoleForm((current) => ({ ...current, bghPosition: event.target.value as "hieutruong" | "phohieutruong" }))}>
                      <option value="hieutruong">Hiệu trưởng</option>
                      <option value="phohieutruong">Phó hiệu trưởng</option>
                    </select>
                  </div>
                  <div>
                    <Label>Cấp học phụ trách</Label>
                    <select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" value={roleForm.schoolLevel} onChange={(event) => setRoleForm((current) => ({ ...current, schoolLevel: event.target.value as "primary" | "secondary" | "all" }))}>
                      <option value="secondary">THCS (Khối 6–9)</option>
                      <option value="primary">Tiểu học (Khối 1–5)</option>
                      <option value="all">Toàn trường (Cả 2 cấp)</option>
                    </select>
                  </div>
                </>
              ) : (
                <div className="lg:col-span-2">
                  <Label>Bộ môn phụ trách</Label>
                  <select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" required={roleForm.role === "totruong"} value={roleForm.departmentId} onChange={(event) => setRoleForm((current) => ({ ...current, departmentId: event.target.value }))}>
                    <option value="">{roleForm.role === "totruong" ? "Chọn bộ môn" : "Không bắt buộc"}</option>
                    {departments.map((row) => <option key={row.id} value={row.id}>{catalogName(departments, row.id)}</option>)}
                  </select>
                </div>
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-[2fr_auto] lg:items-end pt-2 border-t border-border/60">
              <div>
                <Label>Hồ sơ giáo viên kiêm nhiệm giảng dạy</Label>
                <select
                  className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  value={roleForm.teacherId}
                  onChange={(event) => setRoleForm((current) => ({ ...current, teacherId: event.target.value }))}
                  required={roleForm.role === "giaovien"}
                >
                  <option value="">
                    {roleForm.role === "giaovien"
                      ? "Bắt buộc chọn giáo viên"
                      : "— Không tham gia giảng dạy (chỉ quản lý thuần túy) —"}
                  </option>
                  {rows.map((teacher) => (
                    <option key={teacher.id} value={teacher.id}>
                      {teacher.fullName} ({textValue(teacher.teacherCode) || teacher.id.slice(0, 8)}) - {catalogName(departments, teacher.departmentId) || "Chưa có tổ"}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-muted-foreground">
                  Nếu tài khoản quản lý có kiêm nhiệm giảng dạy: Chọn hồ sơ giáo viên để phân công thời khóa biểu, chấm công và gửi đơn nghỉ phép.
                </p>
              </div>
              <Button loading={roleSubmitting} type="submit">Phân quyền</Button>
            </div>
          </form>
          {roleError ? <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{roleError}</div> : null}
          {roleMessage ? <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{roleMessage}</div> : null}
        </Card>

        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          <span className="font-semibold">Lưu ý mật khẩu:</span> Bảng bên dưới chỉ hiển thị mật khẩu tạm vừa tạo trong phiên làm việc hiện tại. Sau khi giáo viên đổi mật khẩu lần đầu, quản trị viên có thể sử dụng nút <span className="font-semibold">Cấp lại MK</span> khi cần thiết.
        </div>

        <Card className="overflow-hidden">
          {/* TAB CHUYỂN NHANH CẤP 1 VÀ CẤP 2 */}
          <div className="flex border-b border-border bg-muted/20 px-4 pt-2 gap-2 overflow-x-auto">
            <button
              type="button"
              onClick={() => setLevelFilter("all")}
              className={cn(
                "px-4 py-2.5 font-bold text-xs sm:text-sm border-b-2 transition-all flex items-center gap-2 whitespace-nowrap",
                levelFilter === "all"
                  ? "border-blue-600 text-blue-600 dark:text-blue-400 bg-background/80 rounded-t-lg shadow-sm"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <span>Toàn trường (Tất cả)</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{rows.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setLevelFilter("primary")}
              className={cn(
                "px-4 py-2.5 font-bold text-xs sm:text-sm border-b-2 transition-all flex items-center gap-2 whitespace-nowrap",
                levelFilter === "primary"
                  ? "border-sky-600 text-sky-600 dark:text-sky-400 bg-background/80 rounded-t-lg shadow-sm"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <span>Cấp 1 - Tiểu học</span>
              <span className="rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300 px-2 py-0.5 text-xs font-semibold">{countPrimary}</span>
            </button>
            <button
              type="button"
              onClick={() => setLevelFilter("secondary")}
              className={cn(
                "px-4 py-2.5 font-bold text-xs sm:text-sm border-b-2 transition-all flex items-center gap-2 whitespace-nowrap",
                levelFilter === "secondary"
                  ? "border-purple-600 text-purple-600 dark:text-purple-400 bg-background/80 rounded-t-lg shadow-sm"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <span>Cấp 2 - THCS</span>
              <span className="rounded-full bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300 px-2 py-0.5 text-xs font-semibold">{countSecondary}</span>
            </button>
          </div>

          <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo tên, email, lớp CN, môn dạy, địa chỉ, STK..." />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select className="h-11 rounded-xl border border-border bg-background px-3 text-sm" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
                <option value="all">Tất cả loại giáo viên</option>
                <option value="co_huu">Giáo viên cơ hữu</option>
                <option value="thinh_giang">Giáo viên thỉnh giảng</option>
              </select>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => exportTeachersToExcel(filteredRows, classes, subjects, departments, activeSchoolYearName)}
                className="h-11 gap-1.5 text-xs font-semibold"
                title="Xuất file Excel cho danh sách đang hiển thị"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                Xuất Excel
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => exportTeachersToXml(filteredRows, classes, subjects, departments, activeSchoolYearName)}
                className="h-11 gap-1.5 text-xs font-semibold"
                title="Xuất file XML cho danh sách đang hiển thị"
              >
                <Download className="h-4 w-4 text-blue-600" />
                Xuất XML
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3 p-5">{Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-16" />)}</div>
          ) : filteredRows.length === 0 ? (
            <EmptyState icon={<UsersRound className="h-6 w-6" />} title="Chưa có giáo viên" description="Thêm giáo viên đầu tiên hoặc thay đổi điều kiện tìm kiếm." action={<Button onClick={openCreate}>Thêm giáo viên</Button>} />
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table min-w-[1780px]">
                <thead>
                  <tr>
                    <th>Mã giáo viên</th>
                    <th>Giáo viên</th>
                    <th>Cấp học</th>
                    <th>Bộ môn / Tổ</th>
                    <th>Môn giảng dạy (GVBM)</th>
                    <th>Lớp chủ nhiệm (GVCN)</th>
                    <th>Địa chỉ nhà</th>
                    <th>Số TK &amp; Ngân hàng</th>
                    <th>Bằng cấp</th>
                    <th>Vai trò</th>
                    <th>Loại</th>
                    <th>Chuyên môn</th>
                    <th>Định mức / đơn giá</th>
                    <th>Mật khẩu tạm</th>
                    <th>Đổi MK</th>
                    <th>Trạng thái</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const status = teacherStatus(row.status);
                    const teacherDisplayCode = row.teacherCode ? String(row.teacherCode).trim() : row.id;
                    const homerooms = homeroomClassesByTeacherId.get(row.id) || [];
                    const subjectNames = getTeacherSubjectNames(row, subjects);
                    return (
                      <tr key={row.id}>
                        {/* 1. Mã giáo viên */}
                        <td>
                          <div className="flex items-center gap-2">
                            <code
                              className="rounded-lg bg-blue-50 px-2 py-1 text-xs font-bold text-blue-800 border border-blue-200"
                              title={`Mã: ${row.teacherCode || "Chưa đặt"}\nID Firestore: ${row.id}`}
                            >
                              {teacherDisplayCode}
                            </code>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => copyTeacherId(teacherDisplayCode)}
                              aria-label="Sao chép mã giáo viên"
                              title="Sao chép mã giáo viên"
                            >
                              <Copy className="h-4 w-4" />
                            </Button>
                          </div>
                        </td>

                        {/* 2. Thông tin giáo viên */}
                        <td>
                          <div className="flex items-center gap-3">
                            {row.avatarUrl ? (
                              <img
                                alt={row.fullName || "GV"}
                                className="h-10 w-10 rounded-full object-cover ring-1 ring-border shrink-0"
                                src={String(row.avatarUrl)}
                              />
                            ) : (
                              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-blue-50 text-sm font-bold text-blue-700">
                                {initials(row.fullName)}
                              </div>
                            )}
                            <div>
                              <p className="font-bold text-foreground">{row.fullName || "—"}</p>
                              <p className="text-xs text-muted-foreground">{row.email || "—"}</p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                {row.phone ? <span className="text-xs text-muted-foreground">{row.phone}</span> : null}
                                {row.dob ? <span className="text-[11px] text-muted-foreground bg-muted/60 px-1.5 py-0.2 rounded font-mono">NS: {formatDob(row.dob)}</span> : null}
                                {row.religion && row.religion !== "Không" ? <span className="text-[11px] text-purple-700 bg-purple-50 px-1.5 py-0.2 rounded border border-purple-200">TG: {row.religion}</span> : null}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 3. Cấp học */}
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {(Array.isArray(row.schoolLevels) ? row.schoolLevels : []).map((lvl: string) => (
                              <Badge key={lvl} tone={lvl === "primary" ? "info" : "neutral"}>
                                {lvl === "primary" ? "Tiểu học" : "THCS"}
                              </Badge>
                            ))}
                          </div>
                        </td>

                        {/* 4. Bộ môn */}
                        <td>
                          <div className="space-y-1">
                            <p className="font-semibold">{catalogName(departments, row.departmentId) || "—"}</p>
                            {teacherSecondaryDepartmentIds(row).length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {teacherSecondaryDepartmentIds(row).map((deptId) => (
                                  <span key={deptId} className="inline-block rounded-md bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 border border-blue-200">
                                    Kiêm nhiệm: {catalogName(departments, deptId) || deptId}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                            {row.homeroomDepartmentId ? (
                              <span className="inline-block mt-0.5 rounded-md bg-purple-50 px-2 py-0.5 text-xs font-semibold text-purple-700 border border-purple-200">
                                GVCN: {catalogName(departments, row.homeroomDepartmentId) || row.homeroomDepartmentId}
                              </span>
                            ) : null}
                          </div>
                        </td>

                        {/* 5. Môn giảng dạy (GVBM) */}
                        <td>
                          <p className="font-semibold text-xs text-foreground max-w-48 whitespace-normal">
                            {subjectNames}
                          </p>
                        </td>

                        {/* 6. Lớp chủ nhiệm (GVCN) */}
                        <td>
                          {homerooms.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {homerooms.map((cName) => (
                                <Badge key={cName} tone="success" className="font-bold">
                                  Lớp {cName}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>

                        {/* 7. Địa chỉ nhà */}
                        <td>
                          <p className="text-xs max-w-44 truncate" title={row.address || "Chưa cập nhật"}>
                            {row.address || <span className="text-muted-foreground">—</span>}
                          </p>
                        </td>

                        {/* 8. Số TK & Ngân hàng */}
                        <td>
                          {row.bankAccountNumber ? (
                            <div className="text-xs">
                              <code className="font-mono font-bold text-foreground">{row.bankAccountNumber}</code>
                              {row.bankName && <p className="text-[11px] text-muted-foreground truncate max-w-36">{row.bankName}</p>}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>

                        {/* 9. Trình độ / Bằng cấp */}
                        <td>
                          <span className="inline-block rounded-md bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800 border border-amber-200">
                            {row.degree || "Đại học"}
                          </span>
                        </td>

                        {/* 10. Vai trò */}
                        <td>{teachingRoleLabel(row.teachingRole)}</td>

                        {/* 10. Loại giáo viên */}
                        <td>
                          <Badge tone={row.teacherType === "co_huu" ? "info" : "warning"}>
                            {row.teacherType === "co_huu" ? "Cơ hữu" : "Thỉnh giảng"}
                          </Badge>
                        </td>

                        {/* 11. Chuyên môn */}
                        <td>
                          <p className="max-w-48 truncate">{row.specialization || "—"}</p>
                          <p className="text-xs text-muted-foreground">{row.degree || ""}</p>
                        </td>

                        {/* 12. Định mức / đơn giá */}
                        <td>
                          {row.teacherType === "co_huu"
                            ? `${row.standardPeriodsPerWeek ?? 0} tiết/tuần`
                            : `${formatCurrency(Number(row.ratePerPeriod || 0))}/tiết`}
                        </td>

                        {/* 13. Mật khẩu tạm */}
                        <td>
                          {temporaryPasswords[row.id] ? (
                            <div className="flex items-center gap-1">
                              <code className="rounded-lg bg-amber-50 px-2 py-1 text-xs font-bold text-amber-800">
                                {temporaryPasswords[row.id]}
                              </code>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => copyTemporaryPassword(temporaryPasswords[row.id])}
                                aria-label="Sao chép mật khẩu tạm"
                              >
                                <Copy className="h-4 w-4" />
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>

                        {/* 10. Trạng thái đổi MK */}
                        <td>
                          <Badge tone={row.mustChangePassword === true ? "warning" : "success"}>
                            {row.mustChangePassword === true ? "Chưa đổi MK" : "Bình thường"}
                          </Badge>
                        </td>

                        {/* 11. Trạng thái hoạt động */}
                        <td>
                          <Badge tone={status.tone}>{status.label}</Badge>
                        </td>

                        {/* 12. Thao tác */}
                        <td>
                          <div className="flex flex-wrap gap-2">
                            <Button size="sm" variant="secondary" onClick={() => openEdit(row)}>
                              <PencilLine className="h-4 w-4" />
                              Sửa
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              loading={deletingTeacherId === row.id}
                              onClick={() => void deleteTeacher(row)}
                            >
                              <Trash2 className="h-4 w-4" />
                              Xóa
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={resettingTeacherId === row.id}
                              onClick={() => resetPasswordForTeacher(row)}
                            >
                              <RotateCcw className="h-4 w-4" />
                              Cấp lại MK
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setAvatarTarget(row);
                                setAvatarFile(null);
                                setAvatarError("");
                              }}
                            >
                              <ImagePlus className="h-4 w-4" />
                              Ảnh
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Modal
          open={open}
          onOpenChange={setOpen}
          title={editingTeacher ? "Sửa thông tin giáo viên" : (form.isTeaching ? "Thêm giáo viên" : "Tạo tài khoản cán bộ / BGH")}
          description={editingTeacher ? "Cập nhật hồ sơ giáo viên trong Cloud Firestore. Nếu thay đổi phân quyền, dùng mục Phân quyền ở phía trên." : (form.isTeaching ? "Cloud Function sẽ tạo Firebase Auth user, Custom Claims và hồ sơ Firestore trong một quy trình an toàn." : "Tạo tài khoản cán bộ quản trị / Ban Giám Hiệu phục vụ đăng nhập quản lý, không lập hồ sơ giảng dạy.")}
          wide
          footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Hủy</Button><Button loading={submitting} form="teacher-form" type="submit">{editingTeacher ? "Lưu thay đổi" : (form.isTeaching ? "Tạo giáo viên" : "Tạo tài khoản")}</Button></div>}
        >
          <form id="teacher-form" className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
            {!editingTeacher ? (
              <div className="sm:col-span-2 rounded-xl border-2 border-blue-200 bg-blue-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-blue-900">Phân quyền tài khoản khi cấp</h4>
                  <span className="text-xs text-blue-700">Tự động gán Custom Claims ngay khi tạo</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <Label>Vai trò</Label>
                    <select
                      className="h-10 w-full rounded-xl border border-blue-200 bg-white px-3 text-sm"
                      value={form.accountRole}
                      onChange={(e) => {
                        const newRole = e.target.value as Role;
                        setField("accountRole", newRole);
                        if (newRole === "bgh" || newRole === "admin") {
                          setField("isTeaching", false);
                        } else {
                          setField("isTeaching", true);
                        }
                      }}
                    >
                      <option value="giaovien">Giáo viên</option>
                      <option value="bgh">Ban Giám Hiệu</option>
                      <option value="totruong">Tổ trưởng bộ môn</option>
                      <option value="admin">Quản trị viên</option>
                    </select>
                  </div>
                  {form.accountRole === "bgh" ? (
                    <>
                      <div>
                        <Label>Chức vụ BGH</Label>
                        <select
                          className="h-10 w-full rounded-xl border border-blue-200 bg-white px-3 text-sm"
                          value={form.accountBghPosition}
                          onChange={(e) => setField("accountBghPosition", e.target.value as "hieutruong" | "phohieutruong")}
                        >
                          <option value="hieutruong">Hiệu trưởng</option>
                          <option value="phohieutruong">Phó hiệu trưởng</option>
                        </select>
                      </div>
                      <div>
                        <Label>Cấp học phụ trách</Label>
                        <select
                          className="h-10 w-full rounded-xl border border-blue-200 bg-white px-3 text-sm"
                          value={form.accountBghLevel}
                          onChange={(e) => setField("accountBghLevel", e.target.value as "primary" | "secondary" | "all")}
                        >
                          <option value="secondary">THCS (Khối 6–9)</option>
                          <option value="primary">Tiểu học (Khối 1–5)</option>
                          <option value="all">Toàn trường (Cả 2 cấp)</option>
                        </select>
                      </div>
                    </>
                  ) : null}
                </div>
                <div className="pt-2 border-t border-blue-200/70">
                  <label className="flex items-center gap-2 text-sm font-semibold text-blue-950 cursor-pointer">
                    <input
                      type="checkbox"
                      className="rounded text-blue-600 focus:ring-blue-500"
                      checked={form.isTeaching}
                      onChange={(e) => setField("isTeaching", e.target.checked)}
                    />
                    <span>Tài khoản kiêm nhiệm giảng dạy</span>
                  </label>
                  <p className="mt-1 text-xs text-blue-800">
                    {form.isTeaching
                      ? "Hồ sơ giáo viên sẽ được tạo và liên kết trực tiếp với tài khoản; có thể phân công thời khóa biểu, đối soát chấm công và xem lịch giảng dạy."
                      : "Chỉ tạo tài khoản người dùng phục vụ công tác quản lý, không tạo hồ sơ giáo viên và không tham gia phân công giảng dạy."}
                  </p>
                </div>
              </div>
            ) : null}
            <div><Label>Họ và tên</Label><Input required value={form.fullName} onChange={(e) => setField("fullName", e.target.value)} /></div>
            <div><Label>Email</Label><Input required type="email" value={form.email} onChange={(e) => setField("email", e.target.value)} /></div>
            <div><Label>Số điện thoại</Label><Input required value={form.phone} onChange={(e) => setField("phone", e.target.value)} /></div>
            <div><Label>Trạng thái</Label><select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" value={form.status} onChange={(e) => setField("status", e.target.value as FormState["status"])}><option value="active">Đang hoạt động</option><option value="inactive">Ngừng hoạt động</option></select></div>
            <div><Label>Ngày sinh</Label><Input type="date" value={form.dob} onChange={(e) => setField("dob", e.target.value)} /></div>
            <div><Label>Tôn giáo</Label><Input value={form.religion} onChange={(e) => setField("religion", e.target.value)} placeholder="VD: Không, Công giáo, Phật giáo..." /></div>
            <div className="sm:col-span-2"><Label>Địa chỉ nhà</Label><Input value={form.address} onChange={(e) => setField("address", e.target.value)} placeholder="Số nhà, tên đường, phường/xã, quận/huyện, tỉnh/thành..." /></div>
            <div><Label>Tên ngân hàng</Label><Input value={form.bankName} onChange={(e) => setField("bankName", e.target.value)} placeholder="VD: Vietcombank, BIDV, Agribank, MB Bank..." /></div>
            <div><Label>Số tài khoản ngân hàng (STK)</Label><Input value={form.bankAccountNumber} onChange={(e) => setField("bankAccountNumber", e.target.value)} placeholder="VD: 0123456789" /></div>
            <div>
              <Label>Trình độ / Bằng cấp</Label>
              <Input
                list="degree-datalist"
                value={form.degree}
                onChange={(e) => setField("degree", e.target.value)}
                placeholder="VD: Đại học, Thạc sĩ, Cử nhân Sư phạm..."
              />
              <datalist id="degree-datalist">
                <option value="Đại học" />
                <option value="Thạc sĩ" />
                <option value="Tiến sĩ" />
                <option value="Cử nhân Sư phạm" />
                <option value="Cao đẳng Sư phạm" />
                <option value="Cao đẳng" />
                <option value="Trung cấp" />
              </datalist>
            </div>
            <div>
              <Label>Chức vụ (Tùy chọn ghi đè)</Label>
              <Input
                value={form.positionTitle}
                onChange={(e) => setField("positionTitle", e.target.value)}
                placeholder="Để trống để tự động ghép GVCN / GVBM"
              />
            </div>
            <div><Label>Đường dẫn ảnh đại diện</Label><Input type="url" value={form.avatarUrl} onChange={(e) => setField("avatarUrl", e.target.value)} placeholder="https://..." /></div>
            {!editingTeacher ? <div><Label>Mật khẩu tạm ban đầu</Label><div className="flex gap-2"><Input minLength={8} type="text" value={form.password} onChange={(e) => setField("password", e.target.value)} /><Button type="button" variant="secondary" onClick={() => setField("password", generateTemporaryPassword())} aria-label="Tạo mật khẩu tạm mới"><KeyRound className="h-4 w-4" /></Button></div><p className="mt-1 text-xs text-muted-foreground">Người dùng sẽ phải đổi mật khẩu này sau khi đăng nhập lần đầu.</p></div> : null}

            {(form.isTeaching || editingTeacher) ? (
              <>
                <div className="sm:col-span-2 pt-2 border-t border-border">
                  <h4 className="text-sm font-bold text-foreground">Cấu hình hồ sơ chuyên môn &amp; Giảng dạy</h4>
                  <p className="text-xs text-muted-foreground">Phân công tổ bộ môn, môn/khối giảng dạy và định mức tiết cho giáo viên</p>
                </div>
                <div><Label>Mã giáo viên</Label><Input value={form.teacherCode} onChange={(e) => setField("teacherCode", e.target.value.toUpperCase())} placeholder="Để trống để hệ thống tự tạo" /></div>
                <div><Label>Cơ sở chính</Label><select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" required={form.isTeaching || Boolean(editingTeacher)} value={form.campusId} onChange={(e) => setField("campusId", e.target.value)}><option value="">Chọn cơ sở</option>{campuses.map((row) => <option key={row.id} value={row.id}>{catalogName(campuses, row.id)}</option>)}</select></div>
                <div><Label>Bộ môn / tổ chuyên môn chính</Label><select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" required={form.isTeaching || Boolean(editingTeacher)} value={form.departmentId} onChange={(e) => selectDepartment(e.target.value)}><option value="">Chọn bộ môn</option>{availableDepartments.map((row) => <option key={row.id} value={row.id}>{catalogName(departments, row.id)}</option>)}</select></div>
                <div><Label>Vai trò giảng dạy</Label><select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" value={form.teachingRole} onChange={(e) => setField("teachingRole", e.target.value as TeachingRole)}><option value="chu_nhiem">Giáo viên chủ nhiệm</option><option value="bo_mon">Giáo viên bộ môn</option><option value="ca_hai">Chủ nhiệm + bộ môn</option></select></div>
                <div className="sm:col-span-2 rounded-xl border border-blue-200 bg-blue-50/50 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label>Bộ môn kiêm nhiệm (Có thể chọn nhiều, VD: 3–4 bộ môn)</Label>
                    <span className="text-xs font-semibold text-blue-700 bg-blue-100 rounded px-2 py-0.5">
                      {form.secondaryDepartmentIds.length > 0 ? `Đang kiêm nhiệm ${form.secondaryDepartmentIds.length} bộ môn` : "Tùy chọn"}
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 max-h-44 overflow-y-auto pr-1">
                    {availableDepartments.map((dept) => {
                      const isPrimary = dept.id === form.departmentId;
                      const checked = isPrimary || form.secondaryDepartmentIds.includes(dept.id);
                      return (
                        <label
                          key={dept.id}
                          className={cn(
                            "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors",
                            isPrimary
                              ? "border-blue-300 bg-blue-100/70 text-blue-900 cursor-not-allowed"
                              : checked
                                ? "border-blue-400 bg-white text-foreground shadow-sm"
                                : "border-border bg-white/80 text-foreground hover:bg-white",
                          )}
                        >
                          <input
                            type="checkbox"
                            disabled={isPrimary}
                            checked={checked}
                            onChange={(event) => toggleSecondaryDepartment(dept.id, event.target.checked)}
                          />
                          <span className="truncate">{catalogName(departments, dept.id)}</span>
                          {isPrimary ? <span className="ml-auto text-[10px] font-bold text-blue-700">(Chính)</span> : null}
                        </label>
                      );
                    })}
                    {availableDepartments.length === 0 ? <p className="text-xs text-muted-foreground sm:col-span-2">Chưa có bộ môn phù hợp với cấp học đã chọn.</p> : null}
                  </div>
                  <p className="text-xs text-blue-800">
                    Chọn thêm các bộ môn thầy/cô kiêm nhiệm giảng dạy (không giới hạn số lượng). Môn học thuộc tất cả bộ môn đã chọn sẽ hiển thị ở danh sách bên dưới.
                  </p>
                </div>
                {form.schoolLevels.includes("secondary") ? (
                  <div className="sm:col-span-2 rounded-xl border-2 border-purple-200 bg-purple-50/60 p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label>Tổ GVCN kiêm nhiệm (Cấp 2 - Dành cho tiết chủ nhiệm / SHL)</Label>
                      <span className="text-xs font-semibold text-purple-700 bg-purple-100 rounded px-2 py-0.5">Tùy chọn</span>
                    </div>
                    <select
                      className="h-11 w-full rounded-xl border border-purple-200 bg-white px-3 text-sm font-medium"
                      value={form.homeroomDepartmentId}
                      onChange={(e) => selectHomeroomDepartment(e.target.value)}
                    >
                      <option value="">— Không chọn (Chỉ thuộc tổ bộ môn chính) —</option>
                      {departments.map((row) => (
                        <option key={row.id} value={row.id}>
                          {catalogName(departments, row.id)}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-purple-800">
                      Khi chọn tổ GVCN, thầy/cô có thể chọn thêm các môn thuộc tổ GVCN (Sinh hoạt lớp, HĐTN...) bên dưới để phân công và xếp thời khóa biểu.
                    </p>
                  </div>
                ) : null}
                <div className="sm:col-span-2">
                  <Label>Cấp học phân công giảng dạy</Label>
                  <div className="mt-1 flex flex-wrap gap-3 rounded-xl border border-border p-3">
                    <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={form.schoolLevels.includes("primary")} onChange={(event) => toggleSchoolLevel("primary", event.target.checked)} />Tiểu học (khối 1–5)</label>
                    <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={form.schoolLevels.includes("secondary")} onChange={(event) => toggleSchoolLevel("secondary", event.target.checked)} />THCS (khối 6–9)</label>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">Một giáo viên có thể phụ trách một hoặc cả hai cấp học.</p>
                </div>
                <div className="sm:col-span-2">
                  <Label>Môn và khối được phân công</Label>
                  <div className="mt-1 max-h-72 space-y-2 overflow-y-auto rounded-xl border border-border p-3">
                    {availableSubjects.map((subject) => {
                      const checked = form.subjectIds.includes(subject.id);
                      const eligibleGrades = eligibleGradesForSubject(subject, form.schoolLevels);
                      const assignedGrades = form.teachingAssignments.find((assignment) => assignment.subjectId === subject.id)?.gradeLevels ?? [];
                      return <div className="rounded-lg border border-border/70 px-3 py-2" key={subject.id}>
                        <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                          <input type="checkbox" checked={checked} onChange={(event) => toggleSubject(subject, event.target.checked)} />
                          <span>{catalogName(subjects, subject.id)}</span>
                          {subject.departmentId ? (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                              {catalogName(departments, subject.departmentId)}
                            </span>
                          ) : null}
                        </label>
                        {checked ? <div className="mt-2 flex flex-wrap gap-2 pl-6">{eligibleGrades.map((grade) => <label key={grade} className="flex items-center gap-1.5 rounded-lg bg-muted px-2 py-1 text-xs"><input type="checkbox" checked={assignedGrades.includes(grade)} onChange={(event) => toggleAssignmentGrade(subject.id, grade, event.target.checked)} />Khối {grade}</label>)}</div> : null}
                      </div>;
                    })}
                    {availableSubjects.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có môn phù hợp với cấp học và bộ môn đã chọn.</p> : null}
                  </div>
                  {form.subjectIds.length === 0 ? <p className="mt-1 text-xs text-amber-700">Chọn ít nhất một môn và khối giảng dạy.</p> : null}
                </div>
                <div><Label>Chuyên môn</Label><Input required={form.isTeaching || Boolean(editingTeacher)} value={form.specialization} onChange={(e) => setField("specialization", e.target.value)} /></div>
                <div><Label>Trình độ</Label><Input required={form.isTeaching || Boolean(editingTeacher)} value={form.degree} onChange={(e) => setField("degree", e.target.value)} /></div>
                <div><Label>Ngày vào làm</Label><Input required={form.isTeaching || Boolean(editingTeacher)} type="date" value={form.startDate} onChange={(e) => setField("startDate", e.target.value)} /></div>
                <div><Label>Loại giáo viên</Label><select className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" value={form.teacherType} onChange={(e) => setField("teacherType", e.target.value as FormState["teacherType"])}><option value="co_huu">Cơ hữu</option><option value="thinh_giang">Thỉnh giảng</option></select></div>
                {form.teacherType === "co_huu" ? <div><Label>Số tiết chuẩn/tuần</Label><Input required min="1" type="number" value={form.standardPeriodsPerWeek} onChange={(e) => setField("standardPeriodsPerWeek", e.target.value)} /></div> : <div><Label>Đơn giá/tiết</Label><Input required min="1" type="number" value={form.ratePerPeriod} onChange={(e) => setField("ratePerPeriod", e.target.value)} /></div>}
                <div><Label>Loại hợp đồng</Label><Input value={form.contractType} onChange={(e) => setField("contractType", e.target.value)} /></div>
                <div><Label>Số hợp đồng</Label><Input value={form.contractNumber} onChange={(e) => setField("contractNumber", e.target.value)} /></div>
                <div><Label>Ngày hết hạn</Label><Input type="date" value={form.contractExpiresAt} onChange={(e) => setField("contractExpiresAt", e.target.value)} /></div>
              </>
            ) : null}
            {formError ? <div className="sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{formError}</div> : null}
            {successMessage ? <div className="sm:col-span-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{successMessage}</div> : null}
          </form>
        </Modal>

        <Modal
          open={Boolean(credentialResult)}
          onOpenChange={(next) => { if (!next) setCredentialResult(null); }}
          title="Mật khẩu tạm của giáo viên"
          description="Vui lòng bàn giao mật khẩu này an toàn cho giáo viên. Mật khẩu chỉ hiển thị một lần."
          footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setCredentialResult(null)}>Đóng</Button>{credentialResult ? <Button onClick={() => copyTemporaryPassword(credentialResult.temporaryPassword)}><Copy className="h-4 w-4" />Sao chép mật khẩu</Button> : null}</div>}
        >
          {credentialResult ? <div className="space-y-4">
            <div className="rounded-xl border border-border p-4">
              <p className="font-semibold">{credentialResult.fullName}</p>
              <p className="mt-1 text-sm text-muted-foreground">{credentialResult.email || credentialResult.teacherId}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Mật khẩu tạm</p>
              <div className="mt-2 flex items-center gap-2"><code className="text-xl font-extrabold tracking-wide text-amber-950">{credentialResult.temporaryPassword}</code><Button size="sm" variant="secondary" onClick={() => copyTemporaryPassword(credentialResult.temporaryPassword)}><Copy className="h-4 w-4" /></Button></div>
              <p className="mt-2 text-xs text-amber-800">Tài khoản đang ở trạng thái phải đổi mật khẩu.</p>
            </div>
          </div> : null}
        </Modal>

        <Modal
          open={Boolean(avatarTarget)}
          onOpenChange={(next) => { if (!next) { setAvatarTarget(null); setAvatarFile(null); setAvatarError(""); } }}
          title="Cập nhật ảnh đại diện"
          description="Hỗ trợ định dạng JPEG, PNG hoặc WebP để cập nhật vào hồ sơ giáo viên."
          footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setAvatarTarget(null)}>Hủy</Button><Button loading={avatarSubmitting} disabled={!avatarFile} onClick={uploadTeacherAvatar}><Upload className="h-4 w-4" />Tải ảnh lên</Button></div>}
        >
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-border p-3">
              {avatarTarget?.avatarUrl ? <img alt={avatarTarget.fullName || "Giáo viên"} className="h-14 w-14 rounded-full object-cover" src={String(avatarTarget.avatarUrl)} /> : <div className="grid h-14 w-14 rounded-full bg-blue-50 text-sm font-bold text-blue-700 place-items-center">{initials(avatarTarget?.fullName)}</div>}
              <div>
                <p className="font-semibold">{avatarTarget?.fullName || "Giáo viên"}</p>
                <p className="text-xs text-muted-foreground">ID: {avatarTarget?.id || "—"}</p>
              </div>
            </div>
            <div>
              <Label>Tệp hình ảnh</Label>
              <Input accept="image/jpeg,image/png,image/webp" type="file" onChange={(event) => setAvatarFile(event.target.files?.[0] ?? null)} />
            </div>
            {avatarError ? <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{avatarError}</div> : null}
          </div>
        </Modal>
      </Shell>
    </RoleGuard>
  );
}
