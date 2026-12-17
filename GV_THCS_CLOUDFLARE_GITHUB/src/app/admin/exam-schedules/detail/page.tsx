"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  where,
  type DocumentData,
} from "firebase/firestore";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  DoorOpen,
  Download,
  FileSpreadsheet,
  GraduationCap,
  Hand,
  LayoutGrid,
  MoveRight,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
  UsersRound,
  Wand2,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  getSubjectPriority,
  isScoreBasedSeating,
  isSubjectMatchingClassGrade,
  seatingArrangementLabels,
  type ExamRoom,
  type ExamSession,
  type ExamSlot,
  type ExamStudentAssignment,
  type ExamSubject,
  type ExamSupervisorAssignment,
  type SeatingArrangementType,
} from "@school/shared";

import { PageHeader } from "@/components/page-header";
import { Shell } from "@/components/shell";
import {
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  Modal,
} from "@/components/ui";
import {
  BatchSubjectAssignModal,
  QuickSlotGeneratorModal,
  computeDurationMinutes,
  minutesToTime,
  timeToMinutes,
} from "@/components/exam-schedules/quick-schedule-modals";
import { ManualRoomBuilder } from "@/components/exam-schedules/manual-room-builder";
import { SeatingConfigPanel } from "@/components/exam-schedules/seating-config-panel";
import { ExamSupervisorImportModal } from "@/components/exam-schedules/supervisor-import-modal";
import { RoleGuard } from "@/features/auth/role-guard";
import {
  assignExamSupervisorManual,
  assignExamSupervisors,
  createOrUpdateExamSlot,
  createOrUpdateExamSubject,
  deleteExamSlot,
  deleteExamSubject,
  deleteExamSupervisorAssignment,
  finalizeExamDutyToPayroll,
  firebaseErrorMessage,
  generateExamRoomsAndSeating,
  moveExamStudentAssignment,
  recordExamDutyAttendance,
  updateExamRoomManual,
} from "@/lib/firebase/callables";
import { firestore } from "@/lib/firebase/client";
import {
  exportExamMasterScheduleExcel,
  exportExamRoomRosterExcel,
  exportAllExamRoomsExcel,
} from "@/lib/exports/exam-excel";

function scoreBadgeClass(score?: number | null): string {
  if (typeof score !== "number" || !Number.isFinite(score)) {
    return "bg-slate-100 text-slate-500";
  }
  if (score >= 8.0) return "bg-emerald-100 text-emerald-800";
  if (score >= 6.5) return "bg-blue-100 text-blue-800";
  if (score >= 5.0) return "bg-amber-100 text-amber-800";
  return "bg-rose-100 text-rose-800";
}

function ExamSessionDetailContent() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("sessionId") || "";

  const [session, setSession] = useState<ExamSession | null>(null);
  const [slots, setSlots] = useState<ExamSlot[]>([]);
  const [examSubjects, setExamSubjects] = useState<ExamSubject[]>([]);
  const [rooms, setRooms] = useState<ExamRoom[]>([]);
  const [supervisors, setSupervisors] = useState<ExamSupervisorAssignment[]>([]);
  const [catalogSubjects, setCatalogSubjects] = useState<DocumentData[]>([]);
  const [physicalRooms, setPhysicalRooms] = useState<DocumentData[]>([]);
  const [teachers, setTeachers] = useState<DocumentData[]>([]);

  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"slots" | "rooms" | "supervisors">("slots");
  const [roomDivisionMode, setRoomDivisionMode] = useState<"manual" | "auto">("manual");

  // Action Loading
  const [allocating, setAllocating] = useState(false);
  const [assigningSup, setAssigningSup] = useState(false);
  const [finalizingPayroll, setFinalizingPayroll] = useState(false);

  // Quick Modals
  const [quickSlotModalOpen, setQuickSlotModalOpen] = useState(false);
  const [batchSubjectModalOpen, setBatchSubjectModalOpen] = useState(false);
  const [batchInitialSlotId, setBatchInitialSlotId] = useState<string | undefined>(undefined);

  // Modal: Create/Edit Slot
  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [slotDate, setSlotDate] = useState("");
  const [slotShiftNumber, setSlotShiftNumber] = useState(1);
  const [slotStartTime, setSlotStartTime] = useState("07:30");
  const [slotEndTime, setSlotEndTime] = useState("09:00");
  const [slotDuration, setSlotDuration] = useState(90);
  const [slotName, setSlotName] = useState("Ca 1");
  const [savingSlot, setSavingSlot] = useState(false);

  // Modal: Create/Edit ExamSubject
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [subSubjectId, setSubSubjectId] = useState("");
  const [subGradeLevel, setSubGradeLevel] = useState<number>(9);
  const [subSlotId, setSubSlotId] = useState("");
  const [subDuration, setSubDuration] = useState(60);
  const [subPaperFormat, setSubPaperFormat] = useState("Trắc nghiệm + Tự luận");
  const [savingSubject, setSavingSubject] = useState(false);

  // Modal: Room Students Detail
  const [roomDetailModalOpen, setRoomDetailModalOpen] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<ExamRoom | null>(null);
  const [roomStudents, setRoomStudents] = useState<ExamStudentAssignment[]>([]);
  const [roomStudentSearch, setRoomStudentSearch] = useState("");
  const [loadingRoomStudents, setLoadingRoomStudents] = useState(false);

  // Modal: Edit Physical Room
  const [editPhysicalModalOpen, setEditPhysicalModalOpen] = useState(false);
  const [roomToEditPhysical, setRoomToEditPhysical] = useState<ExamRoom | null>(null);
  const [selectedPhysicalRoomId, setSelectedPhysicalRoomId] = useState("");
  const [savingPhysicalRoom, setSavingPhysicalRoom] = useState(false);

  // Modal: Manual Supervisor Assignment for a room
  const [assignSupModalOpen, setAssignSupModalOpen] = useState(false);
  const [roomToAssignSup, setRoomToAssignSup] = useState<ExamRoom | null>(null);
  const [chiefTeacherId, setChiefTeacherId] = useState("");
  const [assistantTeacherId, setAssistantTeacherId] = useState("");
  const [hallTeacherId, setHallTeacherId] = useState("");
  const [savingSupModal, setSavingSupModal] = useState(false);

  // Modal: Move Student to another room
  const [moveStudentModalOpen, setMoveStudentModalOpen] = useState(false);
  const [studentToMove, setStudentToMove] = useState<ExamStudentAssignment | null>(null);
  const [targetExamRoomId, setTargetExamRoomId] = useState("");
  const [savingMoveStudent, setSavingMoveStudent] = useState(false);

  // Exporting states
  const [exportingMaster, setExportingMaster] = useState(false);
  const [exportingAllRooms, setExportingAllRooms] = useState(false);

  // Filters
  const [roomSearchQuery, setRoomSearchQuery] = useState("");
  const [roomGradeFilter, setRoomGradeFilter] = useState<string>("all");
  const [roomSlotFilter, setRoomSlotFilter] = useState<string>("all");
  const [supSearchQuery, setSupSearchQuery] = useState("");
  const [supDateFilter, setSupDateFilter] = useState<string>("all");

  // Supervisor bulk delete & Excel import states
  const [selectedSupIds, setSelectedSupIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteModalOpen, setBulkDeleteModalOpen] = useState(false);
  const [bulkDeleteScope, setBulkDeleteScope] = useState<"selected" | "filtered" | "all">("selected");
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteProgress, setBulkDeleteProgress] = useState<{ done: number; total: number } | null>(null);
  const [supImportModalOpen, setSupImportModalOpen] = useState(false);
  const selectAllSupRef = useRef<HTMLInputElement>(null);

  // 1. Listen to Session Doc
  useEffect(() => {
    if (!sessionId) return;
    const unsub = onSnapshot(doc(firestore, "examSessions", sessionId), (docSnap) => {
      if (docSnap.exists()) {
        setSession({ id: docSnap.id, ...(docSnap.data() as any) });
      }
    });
    return () => unsub();
  }, [sessionId]);

  // 2. Listen to Slots, Subjects, Rooms, Supervisors
  useEffect(() => {
    if (!sessionId) return;
    const qSlots = query(collection(firestore, "examSlots"), where("sessionId", "==", sessionId));
    const unsubSlots = onSnapshot(qSlots, (snap) => {
      const data: ExamSlot[] = snap.docs
        .filter((d) => d.data().isActive !== false)
        .map((d) => ({ id: d.id, ...(d.data() as any) }));
      data.sort((a, b) => a.date.localeCompare(b.date) || a.shiftNumber - b.shiftNumber);
      setSlots(data);
    });

    const qSubs = query(collection(firestore, "examSubjects"), where("sessionId", "==", sessionId));
    const unsubSubs = onSnapshot(qSubs, (snap) => {
      const data: ExamSubject[] = snap.docs
        .filter((d) => d.data().isActive !== false)
        .map((d) => ({ id: d.id, ...(d.data() as any) }));
      data.sort((a, b) => a.gradeLevel - b.gradeLevel);
      setExamSubjects(data);
    });

    const qRooms = query(collection(firestore, "examRooms"), where("sessionId", "==", sessionId));
    const unsubRooms = onSnapshot(qRooms, (snap) => {
      const data: ExamRoom[] = snap.docs
        .filter((d) => d.data().isActive !== false)
        .map((d) => ({ id: d.id, ...(d.data() as any) }));
      data.sort((a, b) => a.roomNumber - b.roomNumber);
      setRooms(data);
    });

    const qSups = query(collection(firestore, "examSupervisorAssignments"), where("sessionId", "==", sessionId));
    const unsubSups = onSnapshot(qSups, (snap) => {
      const data: ExamSupervisorAssignment[] = snap.docs
        .filter((d) => d.data().isActive !== false)
        .map((d) => ({ id: d.id, ...(d.data() as any) }));
      setSupervisors(data);
      setLoading(false);
    });

    const unsubCatalogSubs = onSnapshot(collection(firestore, "subjects"), (snap) => {
      setCatalogSubjects(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const unsubRoomsCatalog = onSnapshot(collection(firestore, "rooms"), (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((r: any) => r.isActive !== false)
        .sort((a: any, b: any) =>
          String(a.name || a.code || a.id).localeCompare(String(b.name || b.code || b.id), "vi", { numeric: true }),
        );
      setPhysicalRooms(list);
    });

    const unsubTeachers = onSnapshot(collection(firestore, "teachers"), (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((t: any) => t.isActive !== false && t.status !== "inactive" && t.status !== "archived")
        .sort((a: any, b: any) => String(a.fullName || "").localeCompare(String(b.fullName || ""), "vi"));
      setTeachers(list);
    });

    return () => {
      unsubSlots();
      unsubSubs();
      unsubRooms();
      unsubSups();
      unsubCatalogSubs();
      unsubRoomsCatalog();
      unsubTeachers();
    };
  }, [sessionId]);

  const grades = useMemo(() => session?.gradeLevels || [6, 7, 8, 9], [session?.gradeLevels]);

  // Catalog subjects filtered nicely for the currently selected grade in single subject modal
  const matchingCatalogSubjects = useMemo(() => {
    const filtered = catalogSubjects
      .filter((s) => isSubjectMatchingClassGrade(s, subGradeLevel))
      .sort((a, b) => {
        const pA = getSubjectPriority(String(a.name || ""));
        const pB = getSubjectPriority(String(b.name || ""));
        if (pA !== pB) return pA - pB;
        return String(a.name || "").localeCompare(String(b.name || ""), "vi");
      });
    return filtered.length > 0 ? filtered : catalogSubjects.filter((s) => s.isActive !== false);
  }, [catalogSubjects, subGradeLevel]);

  // Slot Modal Helpers (auto-sync time <-> duration!)
  const handleSlotStartChange = (nextStart: string) => {
    setSlotStartTime(nextStart);
    const dur = computeDurationMinutes(nextStart, slotEndTime);
    if (dur >= 15 && dur <= 180) {
      setSlotDuration(dur);
    } else if (slotDuration >= 15 && slotDuration <= 180) {
      setSlotEndTime(minutesToTime(timeToMinutes(nextStart) + slotDuration));
    }
  };

  const handleSlotEndChange = (nextEnd: string) => {
    setSlotEndTime(nextEnd);
    const dur = computeDurationMinutes(slotStartTime, nextEnd);
    if (dur > 0) setSlotDuration(dur);
  };

  const handleSlotDurationChange = (nextDuration: number) => {
    setSlotDuration(nextDuration);
    if (nextDuration >= 15 && nextDuration <= 180 && slotStartTime) {
      setSlotEndTime(minutesToTime(timeToMinutes(slotStartTime) + nextDuration));
    }
  };

  const handleOpenCreateSlot = () => {
    setEditingSlotId(null);
    const defaultDate = slots.length > 0 ? slots[slots.length - 1].date : session?.startDate || new Date().toISOString().slice(0, 10);
    const sameDaySlots = slots.filter((s) => s.date === defaultDate);
    const nextShift = sameDaySlots.length > 0 ? Math.max(...sameDaySlots.map((s) => s.shiftNumber)) + 1 : 1;
    const defaultStart = nextShift === 1 ? "07:30" : nextShift === 2 ? "09:15" : nextShift === 3 ? "13:30" : "15:15";
    setSlotDate(defaultDate);
    setSlotShiftNumber(Math.min(10, nextShift));
    setSlotStartTime(defaultStart);
    setSlotEndTime(minutesToTime(timeToMinutes(defaultStart) + 90));
    setSlotDuration(90);
    setSlotName(`Ca ${nextShift} (${nextShift <= 2 ? "Sáng" : "Chiều"})`);
    setSlotModalOpen(true);
  };

  const handleOpenEditSlot = (slot: ExamSlot) => {
    setEditingSlotId(slot.id);
    setSlotDate(slot.date);
    setSlotShiftNumber(slot.shiftNumber);
    setSlotStartTime(slot.startTime);
    setSlotEndTime(slot.endTime);
    setSlotDuration(slot.durationMinutes);
    setSlotName(slot.name);
    setSlotModalOpen(true);
  };

  const handleSaveSlot = async () => {
    if (!slotDate || !slotStartTime || !slotEndTime) {
      toast.error("Vui lòng nhập đầy đủ ngày và khung giờ thi.");
      return;
    }
    const exactDur = computeDurationMinutes(slotStartTime, slotEndTime);
    if (exactDur < 15 || exactDur > 180) {
      toast.error("Khung giờ ca thi không hợp lệ (thời lượng phải từ 15 đến 180 phút).");
      return;
    }
    setSavingSlot(true);
    try {
      await createOrUpdateExamSlot({
        id: editingSlotId || undefined,
        sessionId,
        name: slotName.trim() || `Ca ${slotShiftNumber}`,
        date: slotDate,
        shiftNumber: Number(slotShiftNumber),
        startTime: slotStartTime,
        endTime: slotEndTime,
        durationMinutes: exactDur,
        createdBy: "",
        updatedBy: "",
        isActive: true,
      });
      toast.success(editingSlotId ? "Cập nhật ca thi thành công!" : "Tạo ca thi mới thành công!");
      setSlotModalOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Không thể lưu ca thi.");
    } finally {
      setSavingSlot(false);
    }
  };

  const handleDeleteSlot = async (slotId: string) => {
    if (!confirm("Bạn có chắc muốn xóa ca thi này? Các môn và phòng thi thuộc ca sẽ bị xóa theo.")) return;
    try {
      await deleteExamSlot(slotId);
      toast.success("Đã xóa ca thi.");
    } catch (err: any) {
      toast.error(err?.message || "Không thể xóa ca thi.");
    }
  };

  const handleOpenCreateSubject = (presetGrade?: number, presetSlotId?: string) => {
    const targetGrade = presetGrade ?? grades[0] ?? 9;
    const targetSlot = slots.find((s) => s.id === (presetSlotId || slots[0]?.id));
    const filteredForGrade = catalogSubjects.filter((s) => isSubjectMatchingClassGrade(s, targetGrade));
    setEditingSubjectId(null);
    setSubGradeLevel(targetGrade);
    setSubSlotId(targetSlot?.id || "");
    setSubSubjectId((filteredForGrade[0] || catalogSubjects[0])?.id || "");
    setSubDuration(Math.min(60, targetSlot?.durationMinutes || 60));
    setSubPaperFormat("Trắc nghiệm + Tự luận");
    setSubjectModalOpen(true);
  };

  const handleOpenEditSubject = (sub: ExamSubject) => {
    setEditingSubjectId(sub.id);
    setSubGradeLevel(sub.gradeLevel);
    setSubSlotId(sub.slotId);
    setSubSubjectId(sub.subjectId);
    setSubDuration(sub.durationMinutes);
    setSubPaperFormat(sub.paperFormat || "Trắc nghiệm + Tự luận");
    setSubjectModalOpen(true);
  };

  const handleSaveSubject = async () => {
    if (!subSubjectId || !subSlotId) {
      toast.error("Vui lòng chọn môn học và ca thi.");
      return;
    }
    const catSub = catalogSubjects.find((s) => s.id === subSubjectId);
    setSavingSubject(true);
    try {
      await createOrUpdateExamSubject({
        id: editingSubjectId || undefined,
        sessionId,
        subjectId: subSubjectId,
        subjectName: catSub?.name || "Môn thi",
        subjectCode: catSub?.code || "",
        gradeLevel: Number(subGradeLevel),
        slotId: subSlotId,
        durationMinutes: Number(subDuration),
        paperFormat: subPaperFormat,
        roomTypeRequired: "normal",
        expectedStudentCount: 0,
        createdBy: "",
        updatedBy: "",
        isActive: true,
      });
      toast.success(editingSubjectId ? "Cập nhật môn thi thành công!" : "Thêm môn thi thành công!");
      setSubjectModalOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Không thể lưu môn thi.");
    } finally {
      setSavingSubject(false);
    }
  };

  const handleDeleteSubject = async (subId: string) => {
    if (!confirm("Bạn có chắc muốn xóa môn thi này khỏi đợt thi?")) return;
    try {
      await deleteExamSubject(subId);
      toast.success("Đã xóa môn thi.");
    } catch (err: any) {
      toast.error(err?.message || "Không thể xóa môn thi.");
    }
  };

  const handleAllocateSeating = async (options?: { respectManualPlans?: boolean }) => {
    const respectManualPlans = options?.respectManualPlans ?? true;
    setAllocating(true);
    try {
      const res = await generateExamRoomsAndSeating({ sessionId, clearExisting: true, respectManualPlans });
      const scoreSuffix =
        isScoreBasedSeating(res.seatingArrangementType) && res.gradePeriodName
          ? ` • Theo ĐTB "${res.gradePeriodName}" (${res.studentsWithScoreCount ?? 0} HS có điểm)`
          : "";
      const modeSuffix =
        (res.manualRoomCount ?? 0) > 0
          ? ` (${res.manualRoomCount} phòng thủ công ưu tiên + ${res.autoRoomCount ?? 0} phòng tự động)`
          : "";
      toast.success(`Đã chia ${res.totalRooms} phòng thi${modeSuffix} cho ${res.totalStudentsAssigned} lượt thí sinh${scoreSuffix}!`);
      if (isScoreBasedSeating(res.seatingArrangementType) && (res.studentsWithoutScoreCount ?? 0) > 0) {
        toast.warning(`Có ${res.studentsWithoutScoreCount} học sinh chưa có điểm TB trong đợt điểm này (đã xếp cuối theo tên ABC).`);
      }
      setActiveTab("rooms");
    } catch (err: any) {
      toast.error(err?.message || "Có lỗi khi phân chia phòng thi.");
    } finally {
      setAllocating(false);
    }
  };

  const handleAssignSupervisors = async () => {
    setAssigningSup(true);
    try {
      const res = await assignExamSupervisors({ sessionId, clearExisting: true });
      toast.success(`Đã phân công ${res.totalSupervisorsAssigned} lượt giám thị cho ${res.totalRoomsCovered} phòng thi!`);
      if (res.warnings?.length) toast.warning(`Có ${res.warnings.length} phòng thiếu giám thị. Vui lòng kiểm tra ma trận phân công.`);
    } catch (err: any) {
      toast.error(err?.message || "Có lỗi khi phân công giám thị.");
    } finally {
      setAssigningSup(false);
    }
  };

  const handleOneClickAllocateAndAssign = async (options?: { respectManualPlans?: boolean }) => {
    const respectManualPlans = options?.respectManualPlans ?? true;
    setAllocating(true);
    try {
      const seatRes = await generateExamRoomsAndSeating({ sessionId, clearExisting: true, respectManualPlans });
      setAllocating(false);
      setAssigningSup(true);
      const supRes = await assignExamSupervisors({ sessionId, clearExisting: true });
      const scoreSuffix =
        isScoreBasedSeating(seatRes.seatingArrangementType) && seatRes.gradePeriodName
          ? ` (ĐTB: ${seatRes.gradePeriodName})`
          : "";
      const modeSuffix =
        (seatRes.manualRoomCount ?? 0) > 0
          ? ` [${seatRes.manualRoomCount}P thủ công ưu tiên + ${seatRes.autoRoomCount ?? 0}P tự động]`
          : "";
      toast.success(
        `Hoàn tất 1 bước: ${seatRes.totalRooms} phòng thi${modeSuffix}${scoreSuffix} & ${supRes.totalSupervisorsAssigned} lượt giám thị!`,
      );
      if (supRes.warnings?.length) {
        toast.warning(`Có ${supRes.warnings.length} phòng thiếu giám thị. Vui lòng kiểm tra lại.`);
      }
      setActiveTab("rooms");
    } catch (err: any) {
      toast.error(err?.message || "Có lỗi khi thực hiện chia phòng & phân giám thị.");
    } finally {
      setAllocating(false);
      setAssigningSup(false);
    }
  };

  const handleFinalizePayroll = async () => {
    if (!confirm("Bạn có chắc muốn chốt đợt kiểm tra và kết chuyển số ca coi thi sang Bảng chấm công & Lương?")) return;
    setFinalizingPayroll(true);
    try {
      const res = await finalizeExamDutyToPayroll(sessionId);
      toast.success(res.message);
    } catch (err: any) {
      toast.error(err?.message || "Có lỗi khi chốt công coi thi.");
    } finally {
      setFinalizingPayroll(false);
    }
  };

  const handleViewRoomStudents = async (room: ExamRoom) => {
    setSelectedRoom(room);
    setRoomStudentSearch("");
    setLoadingRoomStudents(true);
    setRoomDetailModalOpen(true);
    try {
      const q = query(collection(firestore, "examStudentAssignments"), where("examRoomId", "==", room.id));
      const snap = await getDocs(q);
      const list: ExamStudentAssignment[] = snap.docs
        .filter((d) => d.data().isActive !== false)
        .map((d) => ({ id: d.id, ...(d.data() as any) }));
      list.sort((a, b) => (a.deskNumber || 0) - (b.deskNumber || 0) || a.candidateNumber.localeCompare(b.candidateNumber));
      setRoomStudents(list);
    } catch {
      toast.error("Không thể tải danh sách học sinh phòng thi.");
    } finally {
      setLoadingRoomStudents(false);
    }
  };

  const handleExportMasterExcel = async () => {
    if (!session) return;
    setExportingMaster(true);
    try {
      await exportExamMasterScheduleExcel({
        session,
        slots,
        subjects: examSubjects,
        rooms,
        supervisors,
      });
      toast.success("Đã xuất file Excel tổng hợp lịch thi!");
    } catch {
      toast.error("Không thể xuất file Excel tổng hợp.");
    } finally {
      setExportingMaster(false);
    }
  };

  const handleExportAllRooms = async () => {
    if (!session || rooms.length === 0) {
      toast.error("Chưa có phòng thi nào để xuất.");
      return;
    }
    setExportingAllRooms(true);
    try {
      const q = query(
        collection(firestore, "examStudentAssignments"),
        where("sessionId", "==", sessionId)
      );
      const snap = await getDocs(q);
      const allStudents: ExamStudentAssignment[] = snap.docs
        .filter((d) => d.data().isActive !== false)
        .map((d) => ({
          id: d.id,
          ...(d.data() as any),
        }));

      await exportAllExamRoomsExcel({
        session,
        rooms,
        subjects: examSubjects,
        slots,
        supervisors,
        allStudents,
      });
      toast.success(`Đã xuất toàn bộ ${rooms.length} phòng thi ra file Excel (mỗi phòng 1 Sheet chuẩn in A4)!`);
    } catch {
      toast.error("Không thể xuất file Excel toàn bộ phòng thi.");
    } finally {
      setExportingAllRooms(false);
    }
  };

  const handleExportSingleRoom = async (room: ExamRoom) => {
    if (!session) return;
    try {
      const q = query(collection(firestore, "examStudentAssignments"), where("examRoomId", "==", room.id));
      const snap = await getDocs(q);
      const list: ExamStudentAssignment[] = snap.docs
        .filter((d) => d.data().isActive !== false)
        .map((d) => ({ id: d.id, ...(d.data() as any) }));

      const sub = examSubjects.find((s) => s.id === room.examSubjectId);
      const slot = slots.find((s) => s.id === room.slotId);

      const roomSupervisors = supervisors
        .filter((sup) => sup.examRoomId === room.id)
        .map((sup) => `${sup.teacherName} (${sup.role === "chief" ? "Giám thị 1" : "Giám thị 2"})`)
        .join(", ");

      await exportExamRoomRosterExcel({
        session,
        room,
        subjectName: sub?.subjectName || "Môn thi",
        slotInfo: slot
          ? {
              date: slot.date,
              shiftNumber: slot.shiftNumber,
              startTime: slot.startTime,
              endTime: slot.endTime,
            }
          : undefined,
        students: list,
        supervisorsText: roomSupervisors,
      });

      toast.success(`Đã xuất danh sách phòng thi ${room.roomCode} (chuẩn in A4)!`);
    } catch {
      toast.error("Không thể xuất file Excel phòng thi.");
    }
  };

  // Mở modal Đổi phòng học vật lý
  const handleOpenEditPhysicalRoom = (room: ExamRoom) => {
    setRoomToEditPhysical(room);
    setSelectedPhysicalRoomId(room.physicalRoomId || physicalRooms[0]?.id || "");
    setEditPhysicalModalOpen(true);
  };

  const handleSavePhysicalRoom = async () => {
    if (!roomToEditPhysical || !selectedPhysicalRoomId) {
      toast.error("Vui lòng chọn phòng học.");
      return;
    }
    setSavingPhysicalRoom(true);
    try {
      await updateExamRoomManual({
        sessionId,
        examRoomId: roomToEditPhysical.id,
        physicalRoomId: selectedPhysicalRoomId,
      });
      toast.success("Đã đổi phòng học thành công!");
      setEditPhysicalModalOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Không thể đổi phòng học.");
    } finally {
      setSavingPhysicalRoom(false);
    }
  };

  // Mở modal Phân công giám thị thủ công
  const handleOpenAssignSup = (room: ExamRoom) => {
    setRoomToAssignSup(room);
    const chief = supervisors.find((s) => s.examRoomId === room.id && s.role === "chief");
    const assistant = supervisors.find((s) => s.examRoomId === room.id && s.role === "assistant");
    const hall = supervisors.find((s) => s.examRoomId === room.id && s.role === "hall");
    setChiefTeacherId(chief?.teacherId || "");
    setAssistantTeacherId(assistant?.teacherId || "");
    setHallTeacherId(hall?.teacherId || room.hallSupervisorId || "");
    setAssignSupModalOpen(true);
  };

  const handleSaveSupervisorAssignment = async () => {
    if (!roomToAssignSup) return;
    const chief = chiefTeacherId.trim();
    const assistant = assistantTeacherId.trim();
    const hall = hallTeacherId.trim();

    if (chief && assistant && chief === assistant) {
      toast.error("Giám thị 1 và Giám thị 2 không được là cùng một giáo viên.");
      return;
    }
    if (chief && hall && chief === hall) {
      toast.error("Giám thị 1 và Giám thị hành lang không được là cùng một giáo viên.");
      return;
    }
    if (assistant && hall && assistant === hall) {
      toast.error("Giám thị 2 và Giám thị hành lang không được là cùng một giáo viên.");
      return;
    }

    setSavingSupModal(true);
    try {
      await assignExamSupervisorManual({
        sessionId,
        examRoomId: roomToAssignSup.id,
        chiefTeacherId: chief || undefined,
        assistantTeacherId: assistant || undefined,
        hallTeacherId: hall || undefined,
      });
      toast.success("Cập nhật giám thị thành công!");
      setAssignSupModalOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Không thể phân công giám thị.");
    } finally {
      setSavingSupModal(false);
    }
  };

  const handleDeleteSupervisorDuty = async (assignmentId: string) => {
    if (!confirm("Bạn có chắc muốn xóa lượt phân công giám thị này?")) return;
    try {
      await deleteExamSupervisorAssignment({ sessionId, assignmentId });
      setSelectedSupIds((prev) => {
        if (!prev.has(assignmentId)) return prev;
        const next = new Set(prev);
        next.delete(assignmentId);
        return next;
      });
      toast.success("Đã xóa lượt phân công giám thị.");
    } catch (err: any) {
      toast.error(err?.message || "Không thể xóa phân công giám thị.");
    }
  };

  const sessionLocked = session?.status === "locked" || session?.status === "completed";

  const deletableAllSupervisors = useMemo(
    () => (sessionLocked ? [] : supervisors.filter((s) => !s.payrollRecorded)),
    [supervisors, sessionLocked],
  );

  // Keep selectedSupIds clean when supervisors change
  useEffect(() => {
    const validIds = new Set(deletableAllSupervisors.map((s) => s.id));
    setSelectedSupIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [deletableAllSupervisors]);

  const toggleSelectSupervisor = (assignmentId: string) => {
    setSelectedSupIds((prev) => {
      const next = new Set(prev);
      if (next.has(assignmentId)) next.delete(assignmentId);
      else next.add(assignmentId);
      return next;
    });
  };

  const handleOpenBulkDeleteModal = () => {
    if (sessionLocked) {
      toast.error("Đợt kiểm tra đã khóa hoặc đã kết thúc, không thể xóa giám thị.");
      return;
    }
    if (deletableAllSupervisors.length === 0) {
      toast.warning("Không có lượt phân công nào có thể xóa (tất cả đã chốt lương).");
      return;
    }
    setBulkDeleteScope(selectedSupIds.size > 0 ? "selected" : supDateFilter !== "all" || supSearchQuery.trim() ? "filtered" : "all");
    setBulkDeleteModalOpen(true);
  };

  const handleConfirmBulkDeleteSupervisors = async (targets: ExamSupervisorAssignment[]) => {
    if (!sessionId || targets.length === 0) return;
    setBulkDeleting(true);
    setBulkDeleteProgress({ done: 0, total: targets.length });

    let deletedCount = 0;
    const failedMessages: string[] = [];

    try {
      // Group target duties by examRoomId to avoid concurrent write races on examRooms
      const targetByRoom = new Map<string, ExamSupervisorAssignment[]>();
      const noRoomTargets: ExamSupervisorAssignment[] = [];
      for (const duty of targets) {
        if (duty.examRoomId) {
          const list = targetByRoom.get(duty.examRoomId) || [];
          list.push(duty);
          targetByRoom.set(duty.examRoomId, list);
        } else {
          noRoomTargets.push(duty);
        }
      }

      // Map all active duties per room to check if an entire room is being cleared
      const allByRoom = new Map<string, ExamSupervisorAssignment[]>();
      for (const sup of supervisors) {
        if (!sup.examRoomId) continue;
        const list = allByRoom.get(sup.examRoomId) || [];
        list.push(sup);
        allByRoom.set(sup.examRoomId, list);
      }

      const roomJobs = [...targetByRoom.entries()];
      let cursor = 0;
      let done = 0;

      const worker = async () => {
        while (cursor < roomJobs.length) {
          const idx = cursor++;
          const [examRoomId, roomTargets] = roomJobs[idx];
          const allRoomDuties = allByRoom.get(examRoomId) || [];
          const deletingEntireRoom =
            allRoomDuties.length > 0 &&
            roomTargets.length >= allRoomDuties.length &&
            allRoomDuties.every((d) => !d.payrollRecorded);

          if (deletingEntireRoom) {
            try {
              await assignExamSupervisorManual({ sessionId, examRoomId });
              deletedCount += roomTargets.length;
            } catch (err) {
              failedMessages.push(firebaseErrorMessage(err));
            }
            done += roomTargets.length;
            setBulkDeleteProgress({ done, total: targets.length });
          } else {
            for (const duty of roomTargets) {
              try {
                await deleteExamSupervisorAssignment({ sessionId, assignmentId: duty.id });
                deletedCount += 1;
              } catch (err) {
                failedMessages.push(`${duty.teacherName}: ${firebaseErrorMessage(err)}`);
              }
              done += 1;
              setBulkDeleteProgress({ done, total: targets.length });
            }
          }
        }
      };

      const concurrency = Math.min(4, Math.max(1, roomJobs.length));
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      for (const duty of noRoomTargets) {
        try {
          await deleteExamSupervisorAssignment({ sessionId, assignmentId: duty.id });
          deletedCount += 1;
        } catch (err) {
          failedMessages.push(`${duty.teacherName}: ${firebaseErrorMessage(err)}`);
        }
        done += 1;
        setBulkDeleteProgress({ done, total: targets.length });
      }

      setSelectedSupIds(new Set());
      setBulkDeleteModalOpen(false);

      if (deletedCount > 0 && failedMessages.length === 0) {
        toast.success(`Đã xóa thành công ${deletedCount} lượt phân công giám thị.`);
      } else if (deletedCount > 0) {
        toast.warning(`Đã xóa ${deletedCount}/${targets.length} lượt giám thị (${failedMessages.length} lượt lỗi).`);
      } else {
        toast.error(failedMessages[0] || "Không thể xóa phân công giám thị.");
      }
    } finally {
      setBulkDeleting(false);
      setBulkDeleteProgress(null);
    }
  };

  // Chuyển thí sinh sang phòng thi khác
  const handleOpenMoveStudent = (student: ExamStudentAssignment) => {
    setStudentToMove(student);
    const candidateRooms = rooms.filter(
      (r) => r.id !== student.examRoomId && r.slotId === student.slotId && Number(r.gradeLevel) === Number(student.gradeLevel)
    );
    setTargetExamRoomId(candidateRooms[0]?.id || "");
    setMoveStudentModalOpen(true);
  };

  const handleSaveMoveStudent = async () => {
    if (!studentToMove || !targetExamRoomId) {
      toast.error("Vui lòng chọn phòng thi đích.");
      return;
    }
    setSavingMoveStudent(true);
    try {
      await moveExamStudentAssignment({
        sessionId,
        assignmentId: studentToMove.id,
        targetExamRoomId,
      });
      toast.success("Đã chuyển phòng thi cho thí sinh!");
      setMoveStudentModalOpen(false);
      if (selectedRoom) {
        handleViewRoomStudents(selectedRoom);
      }
    } catch (err: any) {
      toast.error(err?.message || "Không thể chuyển phòng thi.");
    } finally {
      setSavingMoveStudent(false);
    }
  };

  const filteredRooms = useMemo(() => {
    const q = roomSearchQuery.trim().toLowerCase();
    return rooms.filter((r) => {
      if (roomGradeFilter !== "all" && String(r.gradeLevel) !== roomGradeFilter) return false;
      if (roomSlotFilter !== "all" && r.slotId !== roomSlotFilter) return false;
      if (!q) return true;
      const sub = examSubjects.find((s) => s.id === r.examSubjectId);
      return (
        r.roomCode.toLowerCase().includes(q) ||
        r.physicalRoomName.toLowerCase().includes(q) ||
        (sub?.subjectName || "").toLowerCase().includes(q)
      );
    });
  }, [rooms, examSubjects, roomSearchQuery, roomGradeFilter, roomSlotFilter]);

  const filteredRoomStudents = useMemo(() => {
    const q = roomStudentSearch.trim().toLowerCase();
    if (!q) return roomStudents;
    return roomStudents.filter(
      (st) =>
        st.studentName.toLowerCase().includes(q) ||
        st.candidateNumber.toLowerCase().includes(q) ||
        st.className.toLowerCase().includes(q),
    );
  }, [roomStudents, roomStudentSearch]);

  const hasAnyStudentScore = useMemo(
    () => roomStudents.some((st) => typeof st.averageScore === "number" && Number.isFinite(st.averageScore)),
    [roomStudents],
  );

  const uniqueSupDates = useMemo(
    () => [...new Set(supervisors.map((s) => s.date))].sort(),
    [supervisors],
  );

  const filteredSupervisors = useMemo(() => {
    const q = supSearchQuery.trim().toLowerCase();
    return supervisors
      .filter((sup) => {
        if (supDateFilter !== "all" && sup.date !== supDateFilter) return false;
        if (!q) return true;
        return (
          sup.teacherName.toLowerCase().includes(q) ||
          (sup.teacherCode || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.shiftNumber - b.shiftNumber || a.teacherName.localeCompare(b.teacherName, "vi"));
  }, [supervisors, supSearchQuery, supDateFilter]);

  const deletableFilteredSupervisors = useMemo(
    () => (sessionLocked ? [] : filteredSupervisors.filter((s) => !s.payrollRecorded)),
    [filteredSupervisors, sessionLocked],
  );

  const selectedFilteredCount = useMemo(
    () => deletableFilteredSupervisors.filter((s) => selectedSupIds.has(s.id)).length,
    [deletableFilteredSupervisors, selectedSupIds],
  );

  const allFilteredSelected =
    deletableFilteredSupervisors.length > 0 && selectedFilteredCount === deletableFilteredSupervisors.length;
  const someFilteredSelected =
    selectedFilteredCount > 0 && selectedFilteredCount < deletableFilteredSupervisors.length;

  useEffect(() => {
    if (selectAllSupRef.current) {
      selectAllSupRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const toggleSelectAllFilteredSupervisors = () => {
    if (deletableFilteredSupervisors.length === 0) return;
    setSelectedSupIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        deletableFilteredSupervisors.forEach((s) => next.delete(s.id));
      } else {
        deletableFilteredSupervisors.forEach((s) => next.add(s.id));
      }
      return next;
    });
  };

  const bulkDeleteTargets = useMemo(() => {
    if (bulkDeleteScope === "selected") {
      return deletableAllSupervisors.filter((s) => selectedSupIds.has(s.id));
    }
    if (bulkDeleteScope === "filtered") {
      return deletableFilteredSupervisors;
    }
    return deletableAllSupervisors;
  }, [bulkDeleteScope, deletableAllSupervisors, deletableFilteredSupervisors, selectedSupIds]);

  const supervisorWorkloadSummary = useMemo(() => {
    const counts = new Map<string, number>();
    supervisors.forEach((s) => counts.set(s.teacherId, (counts.get(s.teacherId) ?? 0) + 1));
    const values = [...counts.values()];
    if (values.length === 0) return null;
    const avg = Math.round((supervisors.length / values.length) * 10) / 10;
    return {
      teacherCount: values.length,
      min: Math.min(...values),
      max: Math.max(...values),
      avg,
    };
  }, [supervisors]);

  const seatingType = (session?.seatingArrangementType || "mixed_grade_abc") as SeatingArrangementType;

  // Guided 4-step workflow status
  const workflowSteps = [
    {
      num: 1,
      title: "Tạo Ca Thi",
      detail: slots.length > 0 ? `${slots.length} ca thi` : "Bấm khởi tạo nhanh",
      done: slots.length > 0,
      onClick: () => {
        setActiveTab("slots");
        if (slots.length === 0) setQuickSlotModalOpen(true);
      },
    },
    {
      num: 2,
      title: "Xếp Môn Thi",
      detail: examSubjects.length > 0 ? `${examSubjects.length} môn đã xếp` : "Điền trên lưới khối × ca",
      done: examSubjects.length > 0,
      onClick: () => {
        setActiveTab("slots");
        if (slots.length > 0 && examSubjects.length === 0) {
          setBatchInitialSlotId(undefined);
          setBatchSubjectModalOpen(true);
        }
      },
    },
    {
      num: 3,
      title: "Chia Phòng & SBD",
      detail: rooms.length > 0 ? `${rooms.length} phòng thi` : seatingArrangementLabels[seatingType],
      done: rooms.length > 0 && !session?.requiresReallocation,
      onClick: () => setActiveTab("rooms"),
    },
    {
      num: 4,
      title: "Giám Thị & Xuất Hồ Sơ",
      detail: supervisors.length > 0 ? `${supervisors.length} lượt coi thi` : "Tự động cân bằng tải",
      done: supervisors.length > 0 && rooms.length > 0 && !session?.requiresReallocation,
      onClick: () => setActiveTab("supervisors"),
    },
  ];

  if (!sessionId) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        Không tìm thấy thông tin đợt kiểm tra. Vui lòng quay lại danh sách đợt thi.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link
          href="/admin/exam-schedules"
          className="flex items-center gap-1 hover:text-foreground transition"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Quay lại danh sách đợt thi
        </Link>
      </div>

      <PageHeader
        eyebrow={session?.code}
        title={session?.name || "Chi Tiết Đợt Kiểm Tra"}
        description={`Thời gian thi: ${session?.startDate || "—"} đến ${session?.endDate || "—"} | Khối: ${grades.join(", ")} | Quy cách: ${seatingArrangementLabels[seatingType] || seatingType}${isScoreBasedSeating(seatingType) && session?.gradePeriodName ? ` (${session.gradePeriodName})` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/admin/exam-schedules/matrix?sessionId=${sessionId}`}>
              <Button variant="secondary" size="sm">
                <LayoutGrid className="h-4 w-4" />
                Ma Trận
              </Button>
            </Link>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleOneClickAllocateAndAssign()}
              loading={allocating || assigningSup}
              disabled={examSubjects.length === 0}
              title="Tự động chia phòng (ưu tiên giữ phòng thủ công, tự động theo thứ tự), cấp SBD và phân công giám thị trong 1 bước"
            >
              <Sparkles className="h-4 w-4 text-amber-500" />
              Chia Phòng + Giám Thị (1 Bước)
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportMasterExcel}
              loading={exportingMaster}
              disabled={slots.length === 0}
            >
              <Download className="h-4 w-4 text-emerald-600" />
              Excel Tổng Hợp
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportAllRooms}
              loading={exportingAllRooms}
              disabled={rooms.length === 0}
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              In Tất Cả Phòng
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={handleFinalizePayroll}
              loading={finalizingPayroll}
              disabled={supervisors.length === 0}
            >
              <CheckCircle2 className="h-4 w-4" />
              Chốt Công Lương
            </Button>
          </div>
        }
      />

      {/* 4-Step Guided Workflow Bar */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {workflowSteps.map((st) => (
          <button
            key={st.num}
            type="button"
            onClick={st.onClick}
            className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition hover:shadow-sm ${
              st.done
                ? "border-emerald-200 bg-emerald-50/60 dark:bg-emerald-950/20"
                : "border-border bg-card hover:border-primary/40"
            }`}
          >
            <div
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold ${
                st.done ? "bg-emerald-600 text-white" : "bg-primary/10 text-primary"
              }`}
            >
              {st.done ? <Check className="h-4 w-4" /> : st.num}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground truncate">{st.title}</p>
              <p className="text-[11px] text-muted-foreground truncate">{st.detail}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Warning Banners */}
      {session?.requiresReallocation ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            Cấu hình lịch thi hoặc quy cách chia phòng đã thay đổi. Hãy chia lại phòng và phân công giám thị để đồng bộ dữ liệu.
          </span>
          <Button size="sm" onClick={() => handleOneClickAllocateAndAssign()} loading={allocating || assigningSup}>
            <Sparkles className="h-3.5 w-3.5" /> Đồng Bộ Ngay (1 Bước)
          </Button>
        </div>
      ) : null}
      {session?.operation ? (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          {session.operation.status === "failed"
            ? "Thao tác trước bị gián đoạn. Vui lòng chạy lại cùng thao tác để hoàn tất dữ liệu."
            : "Hệ thống đang xử lý dữ liệu đợt thi."}
        </p>
      ) : null}

      {/* Tab Selector */}
      <div className="flex overflow-x-auto border-b border-border">
        <button
          onClick={() => setActiveTab("slots")}
          className={`flex shrink-0 items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition ${
            activeTab === "slots"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Clock className="h-4 w-4" />
          1. Lịch Ca Thi & Môn Thi ({slots.length} ca, {examSubjects.length} môn)
        </button>

        <button
          onClick={() => setActiveTab("rooms")}
          className={`flex shrink-0 items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition ${
            activeTab === "rooms"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <DoorOpen className="h-4 w-4" />
          2. Chia Phòng Thi & SBD ({rooms.length} phòng)
        </button>

        <button
          onClick={() => setActiveTab("supervisors")}
          className={`flex shrink-0 items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition ${
            activeTab === "supervisors"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <UsersRound className="h-4 w-4" />
          3. Phân Công Giám Thị ({supervisors.length} lượt)
        </button>
      </div>

      {/* TAB 1: SLOTS & INTERACTIVE SCHEDULE BUILDER */}
      {activeTab === "slots" && (
        <div className="space-y-6">
          {/* Section 1: Slots */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-foreground">Bước 1: Thiết Lập Các Ca Thi</h3>
                <p className="text-xs text-muted-foreground">
                  Dùng &quot;Khởi Tạo Nhanh Ca Thi&quot; để sinh tự động toàn bộ ca Sáng/Chiều cho nhiều ngày chỉ trong 1 lần bấm.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="primary" onClick={() => setQuickSlotModalOpen(true)}>
                  <Sparkles className="h-4 w-4" /> Khởi Tạo Nhanh Ca Thi
                </Button>
                <Button size="sm" variant="secondary" onClick={handleOpenCreateSlot}>
                  <Plus className="h-4 w-4" /> Thêm 1 Ca
                </Button>
              </div>
            </div>

            {slots.length === 0 ? (
              <Card className="p-8 text-center space-y-3">
                <p className="text-sm text-muted-foreground">
                  Chưa có ca thi nào được tạo. Hãy bấm nút bên dưới để tự động tạo nhanh các ca thi theo ngày của đợt kiểm tra.
                </p>
                <div className="flex justify-center gap-2">
                  <Button size="sm" onClick={() => setQuickSlotModalOpen(true)}>
                    <Sparkles className="h-4 w-4" /> Khởi Tạo Nhanh Ca Thi
                  </Button>
                  <Button size="sm" variant="secondary" onClick={handleOpenCreateSlot}>
                    <Plus className="h-4 w-4" /> Thêm Thủ Công
                  </Button>
                </div>
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {slots.map((slot) => {
                  const subCount = examSubjects.filter((es) => es.slotId === slot.id).length;
                  return (
                    <Card key={slot.id} className="p-4 space-y-2 hover:shadow-sm transition">
                      <div className="flex items-center justify-between">
                        <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
                          Ca {slot.shiftNumber} • {slot.durationMinutes}p
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEditSlot(slot)}
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                            title="Sửa ca thi"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSlot(slot.id)}
                            className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            title="Xóa ca thi"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <h4 className="font-bold text-sm">{slot.name}</h4>
                      <div className="text-xs text-muted-foreground space-y-0.5">
                        <p className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          <strong>{slot.date}</strong>
                        </p>
                        <p className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          <strong>
                            {slot.startTime} – {slot.endTime}
                          </strong>
                        </p>
                        <p className="text-[11px] text-primary font-medium pt-0.5">
                          Đã xếp: {subCount}/{grades.length} khối
                        </p>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 2: Interactive Schedule Builder Grid (Khối × Ca Thi) */}
          <div className="space-y-3 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Bước 2: Lưới Xếp Lịch Môn Thi Trực Quan (Khối × Ca Thi)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Bấm trực tiếp vào bất kỳ ô nào trên lưới để xếp/sửa môn thi, hoặc bấm &quot;Xếp Nhanh Nhiều Khối / Tự Động&quot;.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  disabled={slots.length === 0}
                  onClick={() => {
                    setBatchInitialSlotId(undefined);
                    setBatchSubjectModalOpen(true);
                  }}
                >
                  <Wand2 className="h-4 w-4" /> Xếp Nhanh Nhiều Khối / Tự Động
                </Button>
                <Button size="sm" variant="secondary" onClick={() => handleOpenCreateSubject()} disabled={slots.length === 0}>
                  <Plus className="h-4 w-4" /> Thêm 1 Môn
                </Button>
              </div>
            </div>

            {slots.length === 0 ? (
              <Card className="p-8 text-center text-sm text-muted-foreground">
                Hãy tạo ít nhất 1 ca thi ở Bước 1 để mở lưới xếp lịch môn thi.
              </Card>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border bg-muted/60 text-xs font-bold text-muted-foreground">
                      <th className="sticky left-0 z-10 w-28 border-r border-border bg-muted/85 p-3.5 uppercase">
                        Khối Lớp
                      </th>
                      {slots.map((slot) => (
                        <th key={slot.id} className="min-w-[200px] border-r border-border p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="inline-block rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-bold text-primary">
                                {slot.name}
                              </span>
                              <p className="mt-1 text-xs font-bold text-foreground">{slot.date}</p>
                              <p className="text-[11px] font-mono text-muted-foreground">
                                {slot.startTime}–{slot.endTime} ({slot.durationMinutes}p)
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setBatchInitialSlotId(slot.id);
                                setBatchSubjectModalOpen(true);
                              }}
                              className="rounded-lg border border-primary/25 bg-primary/5 px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/15"
                              title="Xếp cùng 1 môn cho nhiều khối trong ca này"
                            >
                              + Cả khối
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-sm">
                    {grades.map((grade) => (
                      <tr key={grade} className="hover:bg-muted/10">
                        <td className="sticky left-0 z-10 border-r border-border bg-muted/35 p-3.5 font-bold text-foreground">
                          <div className="flex items-center gap-1.5">
                            <GraduationCap className="h-4 w-4 text-primary" />
                            <span>Khối {grade}</span>
                          </div>
                        </td>
                        {slots.map((slot) => {
                          const cellSub = examSubjects.find(
                            (es) => es.slotId === slot.id && Number(es.gradeLevel) === Number(grade),
                          );
                          return (
                            <td key={slot.id} className="border-r border-border p-2.5 align-top">
                              {cellSub ? (
                                <div className="group rounded-xl border border-primary/25 bg-primary/[0.04] p-2.5 space-y-1.5 transition hover:border-primary">
                                  <div className="flex items-start justify-between gap-1">
                                    <span className="text-xs font-bold text-foreground leading-snug">
                                      {cellSub.subjectName}
                                    </span>
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => handleOpenEditSubject(cellSub)}
                                        className="rounded p-1 text-muted-foreground hover:bg-background hover:text-primary"
                                        title="Sửa môn thi"
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteSubject(cellSub.id)}
                                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                        title="Xóa môn thi"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                    <span className="rounded bg-primary/15 px-1.5 py-0.5 font-semibold text-primary">
                                      {cellSub.durationMinutes}p
                                    </span>
                                    <span className="truncate">{cellSub.paperFormat}</span>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleOpenCreateSubject(grade, slot.id)}
                                  className="flex h-16 w-full items-center justify-center gap-1 rounded-xl border border-dashed border-border text-xs font-medium text-muted-foreground transition hover:border-primary hover:bg-primary/5 hover:text-primary"
                                >
                                  <Plus className="h-3.5 w-3.5" /> Xếp môn
                                </button>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {examSubjects.length > 0 && (
              <div className="flex justify-end pt-2">
                <Button onClick={() => setActiveTab("rooms")}>
                  Tiếp Theo: Chọn Cách Chia Phòng (ABC / ĐTB Khối) →
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ROOMS & STUDENTS (MANUAL PRIORITY + STRICT-ORDER AUTO) */}
      {activeTab === "rooms" && (
        <div className="space-y-5">
          {/* Manual-First Mode Switcher */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 rounded-2xl border border-border bg-muted/40 p-1.5">
            <button
              type="button"
              onClick={() => setRoomDivisionMode("manual")}
              className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                roomDivisionMode === "manual"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-foreground hover:bg-background/80"
              }`}
            >
              <Hand className="h-4 w-4" />
              <span>Chia Phòng Thủ Công</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  roomDivisionMode === "manual" ? "bg-white/20 text-white" : "bg-indigo-100 text-indigo-700"
                }`}
              >
                Ưu tiên
              </span>
            </button>

            <button
              type="button"
              onClick={() => setRoomDivisionMode("auto")}
              className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                roomDivisionMode === "auto"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-foreground hover:bg-background/80"
              }`}
            >
              <Sparkles className="h-4 w-4" />
              <span>Chia Phòng Tự Động (Theo Thứ Tự)</span>
            </button>
          </div>

          {roomDivisionMode === "manual" ? (
            <ManualRoomBuilder
              session={session}
              physicalRooms={physicalRooms}
              existingRooms={rooms}
              hasSubjects={examSubjects.length > 0}
            />
          ) : (
            <SeatingConfigPanel
              session={session}
              physicalRoomsCount={physicalRooms.length}
              hasSubjects={examSubjects.length > 0}
              allocating={allocating}
              assigningSup={assigningSup}
              onAllocateRooms={handleAllocateSeating}
              onOneClickAllocateAndAssign={handleOneClickAllocateAndAssign}
              onSwitchToManual={() => setRoomDivisionMode("manual")}
            />
          )}

          {rooms.length === 0 ? (
            <EmptyState
              title="Chưa có phòng thi nào"
              description="Bạn có thể tự chia phòng thủ công ở bảng ưu tiên phía trên hoặc chuyển sang Chia Tự Động (theo ABC, Lớp, hoặc ĐTB khối) theo đúng logic thứ tự."
              action={
                <Button onClick={() => handleAllocateSeating()} loading={allocating} disabled={examSubjects.length === 0}>
                  <Sparkles className="h-4 w-4 text-amber-500" /> Chia Phòng & SBD Theo Thứ Tự
                </Button>
              }
            />
          ) : (
            <div className="space-y-4">
              {/* Smart Room Filters */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Tìm mã phòng, phòng học, môn..."
                      className="pl-9 h-10 text-xs"
                      value={roomSearchQuery}
                      onChange={(e) => setRoomSearchQuery(e.target.value)}
                    />
                  </div>
                  <select
                    className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium"
                    value={roomGradeFilter}
                    onChange={(e) => setRoomGradeFilter(e.target.value)}
                  >
                    <option value="all">Tất cả khối</option>
                    {grades.map((g) => (
                      <option key={g} value={String(g)}>
                        Khối {g}
                      </option>
                    ))}
                  </select>
                  <select
                    className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium"
                    value={roomSlotFilter}
                    onChange={(e) => setRoomSlotFilter(e.target.value)}
                  >
                    <option value="all">Tất cả ca thi</option>
                    {slots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.date})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="text-xs text-muted-foreground">
                  Hiển thị <strong>{filteredRooms.length} / {rooms.length}</strong> phòng thi
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredRooms.map((room) => {
                  const sub = examSubjects.find((s) => s.id === room.examSubjectId);
                  const slot = slots.find((s) => s.id === room.slotId);
                  const roomSups = supervisors.filter((s) => s.examRoomId === room.id);
                  const hasScoreStats = typeof room.averageScoreAvg === "number" && Number.isFinite(room.averageScoreAvg);
                  const missingSup = roomSups.length < (session?.supervisorsPerRoom || 2);

                  return (
                    <Card key={room.id} className="p-5 space-y-3 transition hover:shadow-md">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground">
                            {room.roomCode}
                          </span>
                          <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold text-foreground">
                            Khối {room.gradeLevel}
                          </span>
                          {room.allocationMode === "manual" ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                              <Hand className="h-3 w-3" />
                              {room.manualRoomLabel ? `Thủ công • ${room.manualRoomLabel}` : "Thủ công"}
                            </span>
                          ) : (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              Tự động
                            </span>
                          )}
                        </div>
                        {hasScoreStats && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"
                            title={`Phạm vi ĐTB: ${room.averageScoreMin} – ${room.averageScoreMax} (${room.scoredStudentCount || 0} HS có điểm)`}
                          >
                            <Award className="h-3 w-3" />
                            ĐTB {room.averageScoreMin}–{room.averageScoreMax} (TB {room.averageScoreAvg})
                          </span>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <h4 className="text-base font-bold flex items-center gap-1.5 text-foreground">
                            <DoorOpen className="h-4 w-4 text-primary" />
                            {room.physicalRoomName}
                          </h4>
                          <Button
                            variant="secondary"
                            size="sm"
                            className="h-7 px-2 text-xs text-primary hover:bg-primary/10 border-primary/20"
                            onClick={() => handleOpenEditPhysicalRoom(room)}
                            title="Chọn phòng khác từ Danh mục Phòng học"
                          >
                            <Pencil className="h-3 w-3 mr-1" /> Đổi phòng
                          </Button>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Môn: <strong>{sub?.subjectName || "—"}</strong> | {slot?.date} (Ca {slot?.shiftNumber}: {slot?.startTime}–{slot?.endTime})
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Sĩ số: <strong className="text-foreground">{room.studentCount} thí sinh</strong>
                        </p>
                      </div>

                      {/* Giám thị coi thi */}
                      <div
                        className={`rounded-xl border p-2.5 text-xs space-y-1.5 ${
                          missingSup ? "border-amber-200 bg-amber-50/40" : "border-border/60 bg-muted/30"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-muted-foreground flex items-center gap-1">
                            <UsersRound className="h-3.5 w-3.5 text-indigo-500" /> Giám thị:
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-1.5 text-xs text-indigo-600 hover:bg-indigo-50"
                            onClick={() => handleOpenAssignSup(room)}
                            title="Xếp giám thị thủ công cho phòng này"
                          >
                            <Pencil className="h-2.5 w-2.5 mr-0.5" /> Xếp giám thị
                          </Button>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground">GT 1 (Chính):</span>
                            <span className="font-medium text-foreground">
                              {roomSups.find((s) => s.role === "chief")?.teacherName || (
                                <span className="text-amber-600 font-normal italic">Chưa xếp</span>
                              )}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground">GT 2 (Phụ):</span>
                            <span className="font-medium text-foreground">
                              {roomSups.find((s) => s.role === "assistant")?.teacherName || (
                                <span className="text-muted-foreground font-normal italic">—</span>
                              )}
                            </span>
                          </div>
                          {roomSups.some((s) => s.role === "hall") && (
                            <div className="flex items-center justify-between">
                              <span className="text-muted-foreground">Hành lang:</span>
                              <span className="font-medium text-foreground">
                                {roomSups.find((s) => s.role === "hall")?.teacherName}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-border">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="flex-1"
                          onClick={() => handleViewRoomStudents(room)}
                        >
                          <Users className="h-3.5 w-3.5" /> Xem Thí Sinh
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleExportSingleRoom(room)}
                          title="Xuất phiếu thu bài & danh sách thi"
                        >
                          <Download className="h-4 w-4 text-emerald-600" />
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SUPERVISORS */}
      {activeTab === "supervisors" && (
        <div className="space-y-4">
          {supervisors.length === 0 ? (
            <EmptyState
              title="Chưa phân công giám thị"
              description="Bấm 'Phân Giám Thị Tự Động' để chạy thuật toán phân bổ giáo viên, hoặc 'Nhập Từ Excel' để tải danh sách giám thị có sẵn."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button onClick={handleAssignSupervisors} loading={assigningSup} disabled={rooms.length === 0 || sessionLocked}>
                    <UsersRound className="h-4 w-4" /> Phân Giám Thị Tự Động
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => setSupImportModalOpen(true)}
                    disabled={rooms.length === 0 || sessionLocked}
                  >
                    <Upload className="h-4 w-4 text-emerald-600" /> Nhập Từ Excel
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="space-y-3">
              {/* Workload Summary & Toolbar */}
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-60">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Tìm tên / mã giáo viên..."
                      className="pl-9 h-10 text-xs"
                      value={supSearchQuery}
                      onChange={(e) => setSupSearchQuery(e.target.value)}
                    />
                  </div>
                  <select
                    className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium"
                    value={supDateFilter}
                    onChange={(e) => setSupDateFilter(e.target.value)}
                  >
                    <option value="all">Tất cả ngày thi</option>
                    {uniqueSupDates.map((d) => (
                      <option key={d} value={d}>
                        Ngày {d}
                      </option>
                    ))}
                  </select>
                  {supervisorWorkloadSummary && (
                    <span className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                      <strong>{supervisorWorkloadSummary.teacherCount} GV</strong> • TB{" "}
                      <strong>{supervisorWorkloadSummary.avg} ca/GV</strong> (ít nhất{" "}
                      {supervisorWorkloadSummary.min}, nhiều nhất {supervisorWorkloadSummary.max})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setSupImportModalOpen(true)}
                    disabled={rooms.length === 0 || sessionLocked}
                    title="Tải mẫu Excel và nhập phân công giám thị hàng loạt"
                  >
                    <Upload className="h-3.5 w-3.5 text-emerald-600" /> Nhập Excel
                  </Button>
                  <Button
                    size="sm"
                    variant={selectedSupIds.size > 0 ? "danger" : "secondary"}
                    className={
                      selectedSupIds.size === 0
                        ? "border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                        : undefined
                    }
                    onClick={handleOpenBulkDeleteModal}
                    disabled={sessionLocked || deletableAllSupervisors.length === 0}
                    title="Chọn và xóa hàng loạt lượt phân công giám thị chưa chốt lương"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {selectedSupIds.size > 0
                      ? `Xóa đã chọn (${selectedSupIds.size})`
                      : "Chọn Xóa Hàng Loạt"}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={handleAssignSupervisors}
                    loading={assigningSup}
                    disabled={sessionLocked}
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Phân Lại Tự Động
                  </Button>
                  {rooms.length > 0 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleOpenAssignSup(rooms[0])}
                      disabled={sessionLocked}
                    >
                      <Plus className="h-4 w-4" /> Xếp Theo Phòng
                    </Button>
                  )}
                </div>
              </div>

              {/* Active Selection Bulk Action Bar */}
              {selectedSupIds.size > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-rose-900">
                    <span className="font-bold">
                      Đã chọn {selectedSupIds.size} lượt phân công giám thị
                    </span>
                    {!allFilteredSelected && deletableFilteredSupervisors.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleSelectAllFilteredSupervisors}
                        className="font-semibold text-primary hover:underline"
                      >
                        Chọn tất cả {deletableFilteredSupervisors.length} dòng đang lọc
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedSupIds(new Set())}
                      className="font-medium text-muted-foreground hover:text-foreground hover:underline"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={handleOpenBulkDeleteModal}
                    disabled={bulkDeleting || sessionLocked}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Xóa {selectedSupIds.size} lượt đã chọn
                  </Button>
                </div>
              )}

              <Card className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase text-muted-foreground">
                    <tr>
                      <th className="w-10 p-3 text-center">
                        <input
                          ref={selectAllSupRef}
                          type="checkbox"
                          aria-label="Chọn tất cả giám thị đang hiển thị"
                          className="h-4 w-4 cursor-pointer rounded border-border text-primary focus:ring-primary disabled:cursor-not-allowed disabled:opacity-40"
                          checked={allFilteredSelected}
                          disabled={deletableFilteredSupervisors.length === 0}
                          onChange={toggleSelectAllFilteredSupervisors}
                        />
                      </th>
                      <th className="p-3">Giáo viên</th>
                      <th className="p-3">Mã GV</th>
                      <th className="p-3">Ngày thi</th>
                      <th className="p-3">Ca thi</th>
                      <th className="p-3">Phòng thi</th>
                      <th className="p-3">Nhiệm vụ</th>
                      <th className="p-3">Trạng thái</th>
                      <th className="p-3">Điểm danh</th>
                      <th className="p-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredSupervisors.map((sup) => {
                      const room = rooms.find((r) => r.id === sup.examRoomId);
                      const isLockedDuty = Boolean(sup.payrollRecorded || sessionLocked);
                      const isSelected = selectedSupIds.has(sup.id);

                      return (
                        <tr
                          key={sup.id}
                          className={`hover:bg-muted/30 ${isSelected ? "bg-rose-50/40" : ""}`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              aria-label={`Chọn ${sup.teacherName} - ${sup.date} Ca ${sup.shiftNumber}`}
                              className="h-4 w-4 cursor-pointer rounded border-border text-primary focus:ring-primary disabled:cursor-not-allowed disabled:opacity-35"
                              checked={isSelected}
                              disabled={isLockedDuty}
                              title={
                                isLockedDuty
                                  ? "Đã chốt lương hoặc khóa đợt thi, không thể xóa"
                                  : "Chọn để xóa hàng loạt"
                              }
                              onChange={() => toggleSelectSupervisor(sup.id)}
                            />
                          </td>
                          <td className="p-3 font-semibold">{sup.teacherName}</td>
                          <td className="p-3 font-mono text-xs">{sup.teacherCode || "—"}</td>
                          <td className="p-3">{sup.date}</td>
                          <td className="p-3">Ca {sup.shiftNumber}</td>
                          <td className="p-3 font-medium">{room?.physicalRoomName || room?.roomCode || "—"}</td>
                          <td className="p-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                                sup.role === "chief"
                                  ? "bg-blue-100 text-blue-800"
                                  : sup.role === "assistant"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {sup.role === "chief"
                                ? "Giám thị 1"
                                : sup.role === "assistant"
                                ? "Giám thị 2"
                                : "Hành lang"}
                            </span>
                          </td>
                          <td className="p-3 text-xs">
                            {sup.payrollRecorded ? (
                              <span className="text-emerald-600 font-semibold flex items-center gap-1">
                                <Check className="h-3.5 w-3.5" /> Đã chốt lương
                              </span>
                            ) : (
                              <span className="text-amber-600">Chưa chốt lương</span>
                            )}
                          </td>
                          <td className="p-3">
                            <select
                              aria-label={`Điểm danh ${sup.teacherName}`}
                              className="rounded border border-border bg-background p-2 text-xs"
                              value={sup.checkinStatus}
                              disabled={sup.payrollRecorded || session?.status === "locked" || session?.status === "completed"}
                              onChange={async (event) => {
                                try {
                                  await recordExamDutyAttendance(sup.id, event.target.value as typeof sup.checkinStatus);
                                } catch (error: any) {
                                  toast.error(error?.message || "Không thể lưu điểm danh.");
                                }
                              }}
                            >
                              <option value="not_started">Chưa xác nhận</option>
                              <option value="present">Có mặt</option>
                              <option value="late">Đi trễ</option>
                              <option value="absent">Vắng</option>
                            </select>
                          </td>
                          <td className="p-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {room && (
                                <button
                                  onClick={() => handleOpenAssignSup(room)}
                                  disabled={sessionLocked}
                                  className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                                  title="Chỉnh sửa giám thị phòng này"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                onClick={() => handleDeleteSupervisorDuty(sup.id)}
                                disabled={isLockedDuty}
                                className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
                                title="Xóa phân công này"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            </div>
          )}
        </div>
      )}

      {/* Quick Modals */}
      <QuickSlotGeneratorModal
        open={quickSlotModalOpen}
        onOpenChange={setQuickSlotModalOpen}
        session={session}
        existingSlots={slots}
      />
      <BatchSubjectAssignModal
        open={batchSubjectModalOpen}
        onOpenChange={setBatchSubjectModalOpen}
        session={session}
        slots={slots}
        examSubjects={examSubjects}
        catalogSubjects={catalogSubjects}
        initialSlotId={batchInitialSlotId}
      />
      <ExamSupervisorImportModal
        open={supImportModalOpen}
        onOpenChange={setSupImportModalOpen}
        session={session}
        slots={slots}
        subjects={examSubjects}
        rooms={rooms}
        supervisors={supervisors}
        teachers={teachers as any}
      />

      {/* Modal Xóa Hàng Loạt Giám Thị */}
      <Modal
        open={bulkDeleteModalOpen}
        onOpenChange={(next) => {
          if (!bulkDeleting) setBulkDeleteModalOpen(next);
        }}
        title="Xóa Hàng Loạt Phân Công Giám Thị"
        description="Chọn phạm vi lượt phân công giám thị cần xóa. Các lượt đã chốt lương sẽ tự động được giữ lại."
      >
        <div className="space-y-4">
          <div className="space-y-2">
            {selectedSupIds.size > 0 && (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm hover:bg-muted/30">
                <input
                  type="radio"
                  name="bulk-delete-scope"
                  className="mt-1 h-4 w-4 text-primary"
                  checked={bulkDeleteScope === "selected"}
                  disabled={bulkDeleting}
                  onChange={() => setBulkDeleteScope("selected")}
                />
                <div>
                  <p className="font-semibold text-foreground">
                    Xóa các dòng đã tích chọn ({selectedSupIds.size} lượt)
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Chỉ xóa đúng những lượt giám thị bạn đã đánh dấu ở bảng.
                  </p>
                </div>
              </label>
            )}

            {(supDateFilter !== "all" || supSearchQuery.trim() !== "") && (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm hover:bg-muted/30">
                <input
                  type="radio"
                  name="bulk-delete-scope"
                  className="mt-1 h-4 w-4 text-primary"
                  checked={bulkDeleteScope === "filtered"}
                  disabled={bulkDeleting}
                  onChange={() => setBulkDeleteScope("filtered")}
                />
                <div>
                  <p className="font-semibold text-foreground">
                    Xóa theo bộ lọc đang hiển thị ({deletableFilteredSupervisors.length} lượt)
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {supDateFilter !== "all" ? `Ngày ${supDateFilter}` : "Tất cả ngày"}
                    {supSearchQuery.trim() ? ` • Từ khóa "${supSearchQuery.trim()}"` : ""}
                  </p>
                </div>
              </label>
            )}

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm hover:bg-muted/30">
              <input
                type="radio"
                name="bulk-delete-scope"
                className="mt-1 h-4 w-4 text-primary"
                checked={bulkDeleteScope === "all"}
                disabled={bulkDeleting}
                onChange={() => setBulkDeleteScope("all")}
              />
              <div>
                <p className="font-semibold text-foreground">
                  Xóa toàn bộ giám thị chưa chốt lương ({deletableAllSupervisors.length} lượt)
                </p>
                <p className="text-xs text-muted-foreground">
                  Làm trống danh sách giám thị đợt này để phân lại tự động hoặc nhập mới từ Excel.
                </p>
              </div>
            </label>
          </div>

          {supervisors.length > deletableAllSupervisors.length && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Có {supervisors.length - deletableAllSupervisors.length} lượt đã chốt công lương sẽ được bảo vệ và không bị xóa.
              </span>
            </div>
          )}

          {bulkDeleteProgress && (
            <div className="space-y-1.5 rounded-xl border border-rose-200 bg-rose-50/70 p-3">
              <div className="flex items-center justify-between text-xs font-semibold text-rose-900">
                <span>
                  Đang xóa ({bulkDeleteProgress.done}/{bulkDeleteProgress.total} lượt)...
                </span>
                <span>{Math.round((bulkDeleteProgress.done / bulkDeleteProgress.total) * 100)}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-rose-200">
                <div
                  className="h-full rounded-full bg-rose-600 transition-all duration-200"
                  style={{
                    width: `${Math.round((bulkDeleteProgress.done / bulkDeleteProgress.total) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              onClick={() => setBulkDeleteModalOpen(false)}
              disabled={bulkDeleting}
            >
              Hủy
            </Button>
            <Button
              variant="danger"
              loading={bulkDeleting}
              disabled={bulkDeleteTargets.length === 0}
              onClick={() => handleConfirmBulkDeleteSupervisors(bulkDeleteTargets)}
            >
              <Trash2 className="h-4 w-4" />
              Xác Nhận Xóa {bulkDeleteTargets.length} Lượt
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Tạo/Sửa 1 Ca thi (Auto-sync time & duration) */}
      <Modal
        open={slotModalOpen}
        onOpenChange={setSlotModalOpen}
        title={editingSlotId ? "Chỉnh Sửa Ca Thi" : "Thêm Ca Thi Mới"}
      >
        <div className="space-y-4">
          <div>
            <Label>Tên ca thi *</Label>
            <Input
              placeholder="VD: Ca 1 - Sáng Thứ Hai"
              value={slotName}
              onChange={(e) => setSlotName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Ngày thi *</Label>
              <Input type="date" value={slotDate} onChange={(e) => setSlotDate(e.target.value)} />
            </div>
            <div>
              <Label>Số thứ tự ca (1, 2, 3...)</Label>
              <Input
                type="number"
                min={1}
                max={10}
                value={slotShiftNumber}
                onChange={(e) => setSlotShiftNumber(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <Label>Giờ bắt đầu *</Label>
              <Input type="time" value={slotStartTime} onChange={(e) => handleSlotStartChange(e.target.value)} />
            </div>
            <div>
              <Label>Giờ kết thúc *</Label>
              <Input type="time" value={slotEndTime} onChange={(e) => handleSlotEndChange(e.target.value)} />
            </div>
            <div>
              <Label>Thời lượng (phút)</Label>
              <Input
                type="number"
                min={15}
                max={180}
                value={slotDuration}
                onChange={(e) => handleSlotDurationChange(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">Chọn nhanh thời lượng:</span>
            {[45, 60, 90, 120].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleSlotDurationChange(d)}
                className={`rounded-lg border px-2.5 py-1 font-semibold transition ${
                  slotDuration === d
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                {d} phút
              </button>
            ))}
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button variant="secondary" onClick={() => setSlotModalOpen(false)}>
              Hủy
            </Button>
            <Button onClick={handleSaveSlot} loading={savingSlot}>
              Lưu Ca Thi
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Tạo/Sửa 1 Môn thi */}
      <Modal
        open={subjectModalOpen}
        onOpenChange={setSubjectModalOpen}
        title={editingSubjectId ? "Chỉnh Sửa Môn Thi" : "Xếp Môn Thi Vào Ca"}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Khối lớp *</Label>
              <select
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                value={subGradeLevel}
                onChange={(e) => setSubGradeLevel(Number(e.target.value))}
              >
                {grades.map((g) => (
                  <option key={g} value={g}>
                    Khối {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Gán vào Ca thi *</Label>
              <select
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                value={subSlotId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSubSlotId(nextId);
                  const found = slots.find((s) => s.id === nextId);
                  if (found && subDuration > found.durationMinutes) setSubDuration(found.durationMinutes);
                }}
              >
                <option value="">-- Chọn ca thi --</option>
                {slots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.date}, {s.durationMinutes}p)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <Label>Môn học (tự lọc theo Khối {subGradeLevel}) *</Label>
            <select
              className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              value={subSubjectId}
              onChange={(e) => setSubSubjectId(e.target.value)}
            >
              <option value="">-- Chọn môn học --</option>
              {matchingCatalogSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} {s.code ? `(${s.code})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Thời lượng làm bài (phút)</Label>
              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  min={15}
                  max={slots.find((s) => s.id === subSlotId)?.durationMinutes || 180}
                  value={subDuration}
                  onChange={(e) => setSubDuration(Number(e.target.value))}
                />
                {[45, 60, 90].map((d) => {
                  const maxAllowed = slots.find((s) => s.id === subSlotId)?.durationMinutes || 180;
                  return (
                    <Button
                      key={d}
                      type="button"
                      size="sm"
                      variant={subDuration === d ? "primary" : "secondary"}
                      disabled={d > maxAllowed}
                      onClick={() => setSubDuration(d)}
                    >
                      {d}p
                    </Button>
                  );
                })}
              </div>
            </div>
            <div>
              <Label>Hình thức thi</Label>
              <select
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                value={subPaperFormat}
                onChange={(e) => setSubPaperFormat(e.target.value)}
              >
                <option value="Trắc nghiệm + Tự luận">Trắc nghiệm + Tự luận</option>
                <option value="100% Trắc nghiệm">100% Trắc nghiệm</option>
                <option value="100% Tự luận">100% Tự luận</option>
                <option value="Thực hành">Thực hành</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button variant="secondary" onClick={() => setSubjectModalOpen(false)}>
              Hủy
            </Button>
            <Button onClick={handleSaveSubject} loading={savingSubject}>
              Lưu Môn Thi
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Xem Thí Sinh Phòng Thi (có cột ĐTB & tìm kiếm nhanh) */}
      <Modal
        open={roomDetailModalOpen}
        onOpenChange={setRoomDetailModalOpen}
        wide
        title={`Danh Sách Thí Sinh — ${selectedRoom?.roomCode} (${selectedRoom?.physicalRoomName})`}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Tổng số: <strong className="text-foreground">{roomStudents.length} học sinh</strong> | Khối:{" "}
                <strong className="text-foreground">{selectedRoom?.gradeLevel}</strong>
              </span>
              {typeof selectedRoom?.averageScoreAvg === "number" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-800">
                  <Award className="h-3.5 w-3.5" />
                  ĐTB phòng: {selectedRoom.averageScoreAvg} (từ {selectedRoom.averageScoreMin} đến {selectedRoom.averageScoreMax})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative w-48">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Tìm SBD, họ tên, lớp..."
                  className="h-8 pl-8 text-xs"
                  value={roomStudentSearch}
                  onChange={(e) => setRoomStudentSearch(e.target.value)}
                />
              </div>
              {selectedRoom && (
                <Button size="sm" variant="secondary" onClick={() => handleExportSingleRoom(selectedRoom)}>
                  <Download className="h-3.5 w-3.5 text-emerald-600" /> Xuất Excel
                </Button>
              )}
            </div>
          </div>

          {loadingRoomStudents ? (
            <div className="flex items-center justify-center p-8">
              <RefreshCw className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : (
            <div className="max-h-[26rem] overflow-y-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/60 font-semibold uppercase text-muted-foreground sticky top-0">
                  <tr>
                    <th className="p-2.5">STT</th>
                    <th className="p-2.5">SBD</th>
                    <th className="p-2.5">Họ và tên</th>
                    <th className="p-2.5">Lớp</th>
                    {hasAnyStudentScore && <th className="p-2.5 text-center">ĐTB Khối</th>}
                    <th className="p-2.5 text-center">Số bàn</th>
                    <th className="p-2.5 text-right">Chuyển phòng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredRoomStudents.map((st, idx) => (
                    <tr key={st.id} className="hover:bg-muted/30">
                      <td className="p-2.5">{idx + 1}</td>
                      <td className="p-2.5 font-mono font-bold text-primary">{st.candidateNumber}</td>
                      <td className="p-2.5 font-medium">{st.studentName}</td>
                      <td className="p-2.5">{st.className}</td>
                      {hasAnyStudentScore && (
                        <td className="p-2.5 text-center">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${scoreBadgeClass(st.averageScore)}`}>
                            {typeof st.averageScore === "number" ? st.averageScore.toFixed(1) : "Chưa có"}
                          </span>
                        </td>
                      )}
                      <td className="p-2.5 text-center font-semibold">{st.deskNumber}</td>
                      <td className="p-2.5 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-1.5 text-xs text-primary hover:bg-primary/10"
                          onClick={() => handleOpenMoveStudent(st)}
                          title="Chuyển thí sinh sang phòng khác cùng ca"
                        >
                          <MoveRight className="h-3 w-3 mr-1" /> Chuyển
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      {/* Modal 1: Đổi Phòng Học Vật Lý */}
      <Modal
        open={editPhysicalModalOpen}
        onOpenChange={setEditPhysicalModalOpen}
        title={`Đổi Phòng Học — ${roomToEditPhysical?.roomCode}`}
      >
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Chọn phòng học từ danh mục cơ sở vật chất của trường để gán cho phòng thi này.
          </p>

          <div>
            <Label>Phòng học từ danh mục của trường *</Label>
            <select
              className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              value={selectedPhysicalRoomId}
              onChange={(e) => setSelectedPhysicalRoomId(e.target.value)}
            >
              <option value="">-- Chọn phòng học --</option>
              {physicalRooms.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.name || pr.code} {pr.capacity ? `(Sức chứa: ${pr.capacity})` : ""} {pr.roomType ? `— [${pr.roomType}]` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button variant="secondary" onClick={() => setEditPhysicalModalOpen(false)}>
              Hủy
            </Button>
            <Button onClick={handleSavePhysicalRoom} loading={savingPhysicalRoom}>
              Lưu Thay Đổi
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal 2: Phân Công Giám Thị Thủ Công */}
      <Modal
        open={assignSupModalOpen}
        onOpenChange={setAssignSupModalOpen}
        title={`Phân Công Giám Thị — ${roomToAssignSup?.roomCode} (${roomToAssignSup?.physicalRoomName})`}
      >
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Chỉ định trực tiếp giáo viên coi thi cho phòng này. Hệ thống sẽ tự động kiểm tra trùng giờ, trùng ca thi.
          </p>

          <div>
            <Label>Giám thị 1 (Chính) *</Label>
            <select
              className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              value={chiefTeacherId}
              onChange={(e) => setChiefTeacherId(e.target.value)}
            >
              <option value="">-- Chưa chỉ định GT1 --</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName} {t.teacherCode ? `(${t.teacherCode})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <Label>Giám thị 2 (Phụ)</Label>
            <select
              className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              value={assistantTeacherId}
              onChange={(e) => setAssistantTeacherId(e.target.value)}
            >
              <option value="">-- Không có / Chưa xếp --</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName} {t.teacherCode ? `(${t.teacherCode})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <Label>Giám thị hành lang (nếu có)</Label>
            <select
              className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              value={hallTeacherId}
              onChange={(e) => setHallTeacherId(e.target.value)}
            >
              <option value="">-- Không có / Chưa xếp --</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName} {t.teacherCode ? `(${t.teacherCode})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button variant="secondary" onClick={() => setAssignSupModalOpen(false)}>
              Hủy
            </Button>
            <Button onClick={handleSaveSupervisorAssignment} loading={savingSupModal}>
              Lưu Phân Công
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal 3: Chuyển Phòng Thi Cho Thí Sinh */}
      <Modal
        open={moveStudentModalOpen}
        onOpenChange={setMoveStudentModalOpen}
        title="Chuyển Phòng Thi Cho Thí Sinh"
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-muted/40 p-3 text-xs space-y-1">
            <p>
              Thí sinh: <strong>{studentToMove?.studentName}</strong> (SBD: <strong>{studentToMove?.candidateNumber}</strong>)
            </p>
            <p>
              Lớp: <strong>{studentToMove?.className}</strong>
              {typeof studentToMove?.averageScore === "number" ? (
                <span> • ĐTB: <strong>{studentToMove.averageScore.toFixed(1)}</strong></span>
              ) : null}
            </p>
            <p>
              Phòng hiện tại:{" "}
              <strong>
                {rooms.find((r) => r.id === studentToMove?.examRoomId)?.roomCode} (
                {rooms.find((r) => r.id === studentToMove?.examRoomId)?.physicalRoomName})
              </strong>
            </p>
          </div>

          <div>
            <Label>Chọn phòng thi chuyển đến (cùng ca và khối) *</Label>
            <select
              className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              value={targetExamRoomId}
              onChange={(e) => setTargetExamRoomId(e.target.value)}
            >
              <option value="">-- Chọn phòng thi đích --</option>
              {rooms
                .filter(
                  (r) =>
                    r.id !== studentToMove?.examRoomId &&
                    r.slotId === studentToMove?.slotId &&
                    Number(r.gradeLevel) === Number(studentToMove?.gradeLevel)
                )
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.roomCode} — {r.physicalRoomName} (Hiện có: {r.studentCount} HS
                    {typeof r.averageScoreAvg === "number" ? `, ĐTB ${r.averageScoreAvg}` : ""})
                  </option>
                ))}
            </select>
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button variant="secondary" onClick={() => setMoveStudentModalOpen(false)}>
              Hủy
            </Button>
            <Button onClick={handleSaveMoveStudent} loading={savingMoveStudent}>
              Xác Nhận Chuyển Phòng
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default function ExamSessionDetailPage() {
  return (
    <RoleGuard allowedRoles={["admin", "bgh"]}>
      <Shell>
        <Suspense
          fallback={
            <div className="flex items-center justify-center p-16">
              <RefreshCw className="h-8 w-8 animate-spin text-primary" />
            </div>
          }
        >
          <ExamSessionDetailContent />
        </Suspense>
      </Shell>
    </RoleGuard>
  );
}
