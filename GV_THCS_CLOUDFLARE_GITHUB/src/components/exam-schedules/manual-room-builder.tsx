"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection,
  getDocs,
  onSnapshot,
  query,
  where,
  type DocumentData,
} from "firebase/firestore";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Award,
  Check,
  CheckSquare,
  DoorOpen,
  Download,
  Hand,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  allocateExamStudentsToRooms,
  compareVietnameseNames,
  computeStudentAverageScore,
  formatCandidateNumber,
  seatingArrangementLabels,
  sortExamStudentsByArrangement,
  summarizeRoomScores,
  type ExamRoom,
  type ExamSession,
  type ExamStudentAssignment,
  type SeatingArrangementType,
} from "@school/shared";

import { Button, Card, Input } from "@/components/ui";
import { firestore } from "@/lib/firebase/client";
import { saveManualExamRoomPlan } from "@/lib/firebase/callables";

type EnrichedStudent = {
  id: string;
  fullName: string;
  studentCode: string;
  classId: string;
  className: string;
  gradeLevel: number;
  averageScore: number | null;
};

type DraftRoom = {
  uid: string;
  roomLabel: string;
  physicalRoomId: string;
  studentIds: string[];
};

function uidGen() {
  return `mr_${Math.random().toString(36).slice(2, 9)}`;
}

export function ManualRoomBuilder({
  session,
  physicalRooms,
  existingRooms,
  hasSubjects,
  onSaved,
}: {
  session: ExamSession | null;
  physicalRooms: DocumentData[];
  existingRooms: ExamRoom[];
  hasSubjects: boolean;
  onSaved?: () => void;
}) {
  const grades = useMemo(
    () => [...(session?.gradeLevels ?? [6, 7, 8, 9])].map(Number).sort((a, b) => a - b),
    [session?.gradeLevels],
  );

  const [selectedGrade, setSelectedGrade] = useState<number>(grades[0] ?? 6);
  const [students, setStudents] = useState<DocumentData[]>([]);
  const [classes, setClasses] = useState<DocumentData[]>([]);
  const [gradePeriods, setGradePeriods] = useState<DocumentData[]>([]);
  const [summaries, setSummaries] = useState<DocumentData[]>([]);

  // Draft rooms for the active grade
  const [draftRooms, setDraftRooms] = useState<DraftRoom[]>([]);
  const [activeRoomUid, setActiveRoomUid] = useState<string>("");

  // Left pool filters & selection
  const [searchQuery, setSearchQuery] = useState("");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [poolSort, setPoolSort] = useState<SeatingArrangementType>("mixed_grade_abc");
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [quickPickCount, setQuickPickCount] = useState<number>(session?.maxStudentsPerRoom || 24);
  const [quickAutoOrder, setQuickAutoOrder] = useState<SeatingArrangementType>(
    (session?.seatingArrangementType || "mixed_grade_abc") as SeatingArrangementType,
  );

  const [saving, setSaving] = useState(false);
  const [loadingExisting, setLoadingExisting] = useState(false);

  useEffect(() => {
    if (!grades.includes(selectedGrade) && grades.length > 0) {
      setSelectedGrade(grades[0]);
    }
  }, [grades, selectedGrade]);

  useEffect(() => {
    setQuickPickCount(session?.maxStudentsPerRoom || 24);
    if (session?.seatingArrangementType) {
      setQuickAutoOrder(session.seatingArrangementType as SeatingArrangementType);
      setPoolSort(session.seatingArrangementType as SeatingArrangementType);
    }
  }, [session?.maxStudentsPerRoom, session?.seatingArrangementType]);

  // Subscribe to students, classes, gradePeriods
  useEffect(() => {
    const unsubStudents = onSnapshot(collection(firestore, "students"), (snap) => {
      setStudents(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    const unsubClasses = onSnapshot(collection(firestore, "classes"), (snap) => {
      setClasses(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    const unsubPeriods = onSnapshot(collection(firestore, "gradePeriods"), (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as DocumentData))
        .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setGradePeriods(list);
    });
    return () => {
      unsubStudents();
      unsubClasses();
      unsubPeriods();
    };
  }, []);

  // Resolve effective grade period for displaying ĐTB in manual builder
  const effectivePeriod = useMemo(() => {
    if (session?.gradePeriodId) return gradePeriods.find((p) => p.id === session.gradePeriodId) || null;
    if (!session) return gradePeriods[0] || null;
    return (
      gradePeriods.find((p) => session.semesterId && p.semesterId === session.semesterId) ||
      gradePeriods.find((p) => session.schoolYearId && p.schoolYearId === session.schoolYearId) ||
      gradePeriods[0] ||
      null
    );
  }, [session, gradePeriods]);

  useEffect(() => {
    if (!effectivePeriod?.id) {
      setSummaries([]);
      return;
    }
    const q = query(collection(firestore, "studentPeriodSummaries"), where("periodId", "==", effectivePeriod.id));
    const unsub = onSnapshot(q, (snap) => {
      setSummaries(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, [effectivePeriod?.id]);

  // All active students grouped by grade
  const studentsByGrade = useMemo(() => {
    const classMap = new Map<string, DocumentData>(classes.map((c) => [c.id, c]));
    const scoreMap = new Map<string, number | null>();
    summaries.forEach((s) => {
      if (s.studentId) scoreMap.set(String(s.studentId), computeStudentAverageScore(s));
    });

    const map = new Map<number, EnrichedStudent[]>();
    grades.forEach((g) => map.set(g, []));

    for (const s of students) {
      const cls = classMap.get(String(s.classId || ""));
      const grade = Number(cls?.gradeLevel ?? cls?.grade ?? s.gradeLevel ?? s.grade);
      if (!grades.includes(grade)) continue;
      const isStudying = s.status === undefined || s.status === "" || s.status === "studying" || s.status === "active";
      const isActive = s.isActive !== false && (cls ? cls.isActive !== false : true);
      const yearId = String(s.schoolYearId ?? cls?.schoolYearId ?? "").trim();
      const matchesYear = !session?.schoolYearId || !yearId || yearId === session.schoolYearId;
      if (!isStudying || !isActive || !matchesYear) continue;

      map.get(grade)!.push({
        id: String(s.id),
        fullName: String(s.fullName || ""),
        studentCode: String(s.studentCode || ""),
        classId: String(s.classId || ""),
        className: String(cls?.name ?? s.className ?? ""),
        gradeLevel: grade,
        averageScore: scoreMap.has(String(s.id)) ? (scoreMap.get(String(s.id)) ?? null) : null,
      });
    }
    return map;
  }, [students, classes, summaries, grades, session?.schoolYearId]);

  const gradeStudents = useMemo(
    () => studentsByGrade.get(selectedGrade) ?? [],
    [studentsByGrade, selectedGrade],
  );

  const studentMap = useMemo(
    () => new Map<string, EnrichedStudent>(gradeStudents.map((s) => [s.id, s])),
    [gradeStudents],
  );

  const gradeClasses = useMemo(() => {
    const set = new Map<string, string>();
    gradeStudents.forEach((s) => set.set(s.classId, s.className));
    return [...set.entries()].sort((a, b) => a[1].localeCompare(b[1], "vi", { numeric: true }));
  }, [gradeStudents]);

  // Sync draft rooms when selectedGrade or saved manualGradeRoomPlans changes
  const savedGradePlan = session?.manualGradeRoomPlans?.[String(selectedGrade)];
  useEffect(() => {
    setSelectedStudentIds([]);
    setClassFilter("all");
    setSearchQuery("");
    if (savedGradePlan && Array.isArray(savedGradePlan.rooms) && savedGradePlan.rooms.length > 0) {
      const loaded: DraftRoom[] = savedGradePlan.rooms.map((r, idx) => ({
        uid: uidGen(),
        roomLabel: r.roomLabel || `Phòng ${idx + 1}`,
        physicalRoomId: r.physicalRoomId || "",
        studentIds: [...(r.studentIds || [])],
      }));
      setDraftRooms(loaded);
      setActiveRoomUid(loaded[0]?.uid || "");
    } else {
      const initial: DraftRoom = {
        uid: uidGen(),
        roomLabel: "Phòng 1",
        physicalRoomId: "",
        studentIds: [],
      };
      setDraftRooms([initial]);
      setActiveRoomUid(initial.uid);
    }
  }, [selectedGrade, savedGradePlan]);

  // Set of assigned student IDs in current draft
  const assignedIdSet = useMemo(() => {
    const set = new Set<string>();
    draftRooms.forEach((r) => r.studentIds.forEach((id) => set.add(id)));
    return set;
  }, [draftRooms]);

  // Unassigned students filtered & sorted
  const unassignedStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const raw = gradeStudents.filter((s) => {
      if (assignedIdSet.has(s.id)) return false;
      if (classFilter !== "all" && s.classId !== classFilter) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q)
      );
    });
    return sortExamStudentsByArrangement(raw, poolSort);
  }, [gradeStudents, assignedIdSet, classFilter, searchQuery, poolSort]);

  const totalUnassignedInGrade = gradeStudents.length - assignedIdSet.size;

  // Projected SBD map following exact manual room order -> remaining students
  const projectedSbdMap = useMemo(() => {
    const map = new Map<string, string>();
    const orderedIds = draftRooms.flatMap((r) => r.studentIds.filter((id) => studentMap.has(id)));
    const width = Math.max(3, String(gradeStudents.length).length);
    orderedIds.forEach((id, idx) => {
      map.set(id, formatCandidateNumber(selectedGrade, idx + 1, width));
    });
    return map;
  }, [draftRooms, studentMap, gradeStudents.length, selectedGrade]);

  // Ensure activeRoomUid points to a valid room
  const effectiveActiveRoomUid = draftRooms.some((r) => r.uid === activeRoomUid)
    ? activeRoomUid
    : draftRooms[0]?.uid || "";

  // Room manipulation actions
  const handleAddRoom = () => {
    const nextNum = draftRooms.length + 1;
    const newRoom: DraftRoom = {
      uid: uidGen(),
      roomLabel: `Phòng ${nextNum}`,
      physicalRoomId: "",
      studentIds: [],
    };
    setDraftRooms((prev) => [...prev, newRoom]);
    setActiveRoomUid(newRoom.uid);
  };

  const handleRemoveRoom = (uid: string) => {
    setDraftRooms((prev) => prev.filter((r) => r.uid !== uid));
  };

  const handleMoveRoomOrder = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draftRooms.length) return;
    setDraftRooms((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleUpdateRoomMeta = (uid: string, patch: Partial<Pick<DraftRoom, "roomLabel" | "physicalRoomId">>) => {
    setDraftRooms((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  };

  const handleAssignStudentsToRoom = (studentIdsToAdd: string[], targetUid: string) => {
    if (!targetUid || studentIdsToAdd.length === 0) return;
    const addSet = new Set(studentIdsToAdd);
    setDraftRooms((prev) =>
      prev.map((r) => {
        if (r.uid !== targetUid) return r;
        const existing = new Set(r.studentIds);
        const merged = [...r.studentIds, ...studentIdsToAdd.filter((id) => !existing.has(id))];
        return { ...r, studentIds: merged };
      }),
    );
    setSelectedStudentIds((prev) => prev.filter((id) => !addSet.has(id)));
  };

  const handleRemoveStudentFromRoom = (roomUid: string, studentId: string) => {
    setDraftRooms((prev) =>
      prev.map((r) => (r.uid === roomUid ? { ...r, studentIds: r.studentIds.filter((id) => id !== studentId) } : r)),
    );
  };

  const handleMoveStudentBetweenRooms = (fromUid: string, toUid: string, studentId: string) => {
    if (!toUid || fromUid === toUid) return;
    setDraftRooms((prev) =>
      prev.map((r) => {
        if (r.uid === fromUid) {
          return { ...r, studentIds: r.studentIds.filter((id) => id !== studentId) };
        }
        if (r.uid === toUid && !r.studentIds.includes(studentId)) {
          return { ...r, studentIds: [...r.studentIds, studentId] };
        }
        return r;
      }),
    );
  };

  const handleSortStudentsInRoom = (roomUid: string, mode: "abc" | "score_desc" | "class") => {
    setDraftRooms((prev) =>
      prev.map((r) => {
        if (r.uid !== roomUid) return r;
        const list = r.studentIds.map((id) => studentMap.get(id)).filter((s): s is EnrichedStudent => Boolean(s));
        const sorted = sortExamStudentsByArrangement(
          list,
          mode === "abc" ? "mixed_grade_abc" : mode === "class" ? "by_class" : "by_average_score_desc",
        );
        return { ...r, studentIds: sorted.map((s) => s.id) };
      }),
    );
  };

  // Auto-fill remaining unassigned students in strict sequential order right inside the manual editor!
  const handleAutoFillRemaining = () => {
    const remaining = gradeStudents.filter((s) => !assignedIdSet.has(s.id));
    if (remaining.length === 0) {
      toast.info("Tất cả học sinh của khối đã được xếp phòng.");
      return;
    }
    const maxPerRoom = Math.max(10, Number(session?.maxStudentsPerRoom || 24));
    const chunks = allocateExamStudentsToRooms(
      remaining,
      maxPerRoom,
      quickAutoOrder,
      Boolean(session?.mergeRemainderStudents),
    );
    // Keep non-empty manual rooms first, then append strictly ordered auto rooms
    const keptManual = draftRooms.filter((r) => r.studentIds.length > 0);
    const appended: DraftRoom[] = chunks.map((chunk, idx) => ({
      uid: uidGen(),
      roomLabel: `Phòng ${keptManual.length + idx + 1}`,
      physicalRoomId: "",
      studentIds: chunk.map((s) => s.id),
    }));
    const next = [...keptManual, ...appended];
    setDraftRooms(next);
    setActiveRoomUid(next[next.length - 1]?.uid || "");
    setSelectedStudentIds([]);
    toast.success(
      `Đã tự động chia tiếp ${remaining.length} HS còn lại thành ${appended.length} phòng theo thứ tự "${seatingArrangementLabels[quickAutoOrder]}". Hãy kiểm tra và bấm Lưu!`,
    );
  };

  // Load current allocated rooms of this grade into manual editor
  const handleLoadFromExistingRooms = async () => {
    if (!session) return;
    const gradeExistingRooms = existingRooms
      .filter((r) => Number(r.gradeLevel) === selectedGrade)
      .sort((a, b) => a.roomNumber - b.roomNumber);
    if (gradeExistingRooms.length === 0) {
      toast.info(`Khối ${selectedGrade} chưa có phòng thi nào đã chia.`);
      return;
    }
    // Take rooms from the first slot of this grade (all slots share the same grade room structure)
    const firstSlotId = gradeExistingRooms[0].slotId;
    const slotRooms = gradeExistingRooms.filter((r) => r.slotId === firstSlotId);

    setLoadingExisting(true);
    try {
      const q = query(collection(firestore, "examStudentAssignments"), where("sessionId", "==", session.id));
      const snap = await getDocs(q);
      const assignmentsByRoom = new Map<string, ExamStudentAssignment[]>();
      snap.docs.forEach((d) => {
        const data = { id: d.id, ...(d.data() as any) } as ExamStudentAssignment;
        if (data.isActive === false) return;
        const arr = assignmentsByRoom.get(data.examRoomId) ?? [];
        arr.push(data);
        assignmentsByRoom.set(data.examRoomId, arr);
      });

      const loaded: DraftRoom[] = slotRooms.map((rm, idx) => {
        const list = (assignmentsByRoom.get(rm.id) ?? []).sort(
          (a, b) => (a.deskNumber || 0) - (b.deskNumber || 0) || a.candidateNumber.localeCompare(b.candidateNumber),
        );
        return {
          uid: uidGen(),
          roomLabel: rm.manualRoomLabel || `Phòng ${idx + 1}`,
          physicalRoomId: rm.physicalRoomId || "",
          studentIds: list.map((a) => a.studentId),
        };
      });
      setDraftRooms(loaded);
      setActiveRoomUid(loaded[0]?.uid || "");
      toast.success(`Đã nạp ${loaded.length} phòng hiện tại của Khối ${selectedGrade} vào trình chỉnh sửa thủ công.`);
    } catch {
      toast.error("Không thể tải dữ liệu phòng thi hiện tại.");
    } finally {
      setLoadingExisting(false);
    }
  };

  // Save manual plan to backend
  const handleSaveManualPlan = async () => {
    if (!session) return;
    const nonEmptyRooms = draftRooms.filter((r) => r.studentIds.length > 0);
    if (nonEmptyRooms.length === 0) {
      toast.error("Hãy xếp ít nhất 1 học sinh vào phòng trước khi lưu (hoặc dùng nút Bỏ Chia Thủ Công).");
      return;
    }
    setSaving(true);
    try {
      const res = await saveManualExamRoomPlan({
        sessionId: session.id,
        gradeLevel: selectedGrade,
        rooms: nonEmptyRooms.map((r, idx) => ({
          roomLabel: r.roomLabel.trim() || `Phòng ${idx + 1}`,
          physicalRoomId: r.physicalRoomId || "",
          studentIds: r.studentIds,
        })),
        applyImmediately: true,
      });
      if (res.savedPlanOnly) {
        toast.success(`Đã lưu cấu hình chia thủ công Khối ${selectedGrade} (${nonEmptyRooms.length} phòng). Hãy thêm môn thi để hệ thống tạo danh sách phòng thi.`);
      } else {
        toast.success(
          `Đã áp dụng chia thủ công Khối ${selectedGrade}! Tổng cộng ${res.totalRooms} phòng (${res.manualRoomCount ?? 0} phòng thủ công ưu tiên, ${res.autoRoomCount ?? 0} phòng tự động theo thứ tự).`,
        );
      }
      onSaved?.();
    } catch (err: any) {
      toast.error(err?.message || "Không thể lưu chia phòng thủ công.");
    } finally {
      setSaving(false);
    }
  };

  const handleClearManualForGrade = async () => {
    if (!session) return;
    if (!confirm(`Bỏ cấu hình chia thủ công cho Khối ${selectedGrade} và quay lại chia tự động theo thứ tự?`)) return;
    setSaving(true);
    try {
      await saveManualExamRoomPlan({
        sessionId: session.id,
        gradeLevel: selectedGrade,
        rooms: [],
        applyImmediately: hasSubjects,
      });
      toast.success(`Đã chuyển Khối ${selectedGrade} về chế độ chia tự động theo thứ tự.`);
      onSaved?.();
    } catch (err: any) {
      toast.error(err?.message || "Không thể xóa cấu hình thủ công.");
    } finally {
      setSaving(false);
    }
  };

  const toggleSelectStudent = (id: string) => {
    setSelectedStudentIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleQuickPickTopN = () => {
    const n = Math.max(1, Number(quickPickCount) || 24);
    const picked = unassignedStudents.slice(0, n).map((s) => s.id);
    setSelectedStudentIds(picked);
  };

  if (!session) return null;

  const usedPhysicalIds = new Set(draftRooms.map((r) => r.physicalRoomId).filter(Boolean));
  const nonEmptyRoomCount = draftRooms.filter((r) => r.studentIds.length > 0).length;

  return (
    <Card className="p-5 space-y-4 border-indigo-200 bg-gradient-to-br from-card to-indigo-50/20">
      {/* Header + Grade Tabs */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
            <Hand className="h-4 w-4 text-indigo-600" />
            Chia Phòng Thi Thủ Công Theo Khối (Được Ưu Tiên Số 1)
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Tự chọn học sinh, thứ tự phòng và phòng học vật lý cho từng khối. Các học sinh chưa xếp thủ công sẽ tự động được chia tiếp theo đúng logic thứ tự ở các phòng kế tiếp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {grades.map((g) => {
            const active = selectedGrade === g;
            const plan = session.manualGradeRoomPlans?.[String(g)];
            const hasManual = Boolean(plan && plan.rooms && plan.rooms.length > 0);
            const count = studentsByGrade.get(g)?.length ?? 0;
            return (
              <button
                key={g}
                type="button"
                onClick={() => setSelectedGrade(g)}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                    : "border-border bg-background text-foreground hover:bg-muted"
                }`}
              >
                <span>Khối {g}</span>
                <span className={`text-[10px] ${active ? "text-indigo-100" : "text-muted-foreground"}`}>({count})</span>
                {hasManual && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? "bg-white/20 text-white" : "bg-indigo-100 text-indigo-700"
                    }`}
                  >
                    Thủ công {plan!.rooms.length}P
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/80 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={handleAddRoom}>
            <Plus className="h-3.5 w-3.5 text-indigo-600" /> Thêm Phòng
          </Button>

          <div className="flex items-center gap-1.5 rounded-xl border border-border bg-muted/30 px-2 py-1">
            <select
              className="h-7 rounded-lg border-0 bg-transparent text-xs font-medium focus:outline-none"
              value={quickAutoOrder}
              onChange={(e) => setQuickAutoOrder(e.target.value as SeatingArrangementType)}
              title="Thứ tự chia nhanh phần học sinh còn lại"
            >
              <option value="mixed_grade_abc">Thứ tự: ABC toàn khối</option>
              <option value="by_class">Thứ tự: Theo lớp</option>
              <option value="by_average_score_desc">Thứ tự: ĐTB Cao → Thấp</option>
              <option value="by_average_score_asc">Thứ tự: ĐTB Thấp → Cao</option>
              <option value="balanced_by_average_score">Thứ tự: Cân bằng ĐTB</option>
            </select>
            <Button
              size="sm"
              variant="secondary"
              className="h-7 px-2.5 text-xs"
              onClick={handleAutoFillRemaining}
              disabled={totalUnassignedInGrade === 0}
              title="Giữ nguyên các phòng thủ công đã có và tự động chia tiếp học sinh chưa xếp theo đúng thứ tự"
            >
              <Sparkles className="h-3 w-3 text-amber-500" /> Chia Tiếp Phần Còn Lại ({totalUnassignedInGrade})
            </Button>
          </div>

          <Button
            size="sm"
            variant="ghost"
            onClick={handleLoadFromExistingRooms}
            loading={loadingExisting}
            disabled={!existingRooms.some((r) => Number(r.gradeLevel) === selectedGrade)}
            title="Nạp danh sách phòng đã chia hiện tại của khối này để chỉnh sửa thủ công"
          >
            <Download className="h-3.5 w-3.5" /> Nạp Phòng Hiện Tại
          </Button>

          {savedGradePlan && savedGradePlan.rooms.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
              onClick={handleClearManualForGrade}
              loading={saving}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Bỏ Thủ Công K{selectedGrade}
            </Button>
          )}
        </div>

        <Button
          size="sm"
          variant="primary"
          onClick={handleSaveManualPlan}
          loading={saving}
          disabled={nonEmptyRoomCount === 0}
        >
          <Save className="h-3.5 w-3.5" />
          Lưu & Áp Dụng Thủ Công K{selectedGrade} ({nonEmptyRoomCount} phòng)
        </Button>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT: Unassigned Student Pool */}
        <div className="lg:col-span-5 flex flex-col rounded-2xl border border-border bg-background overflow-hidden">
          <div className="border-b border-border bg-muted/40 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-primary" />
                Học sinh Khối {selectedGrade} chưa xếp ({totalUnassignedInGrade}/{gradeStudents.length})
              </span>
              {selectedStudentIds.length > 0 && (
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                  Đang chọn {selectedStudentIds.length} HS
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Tìm tên, mã HS..."
                  className="h-8 pl-8 text-xs"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <select
                className="h-8 rounded-xl border border-border bg-background px-2.5 text-xs"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
              >
                <option value="all">Tất cả lớp ({gradeClasses.length})</option>
                {gradeClasses.map(([id, name]) => (
                  <option key={id} value={id}>
                    Lớp {name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <select
                className="h-7 rounded-lg border border-border bg-background px-2 text-[11px] font-medium"
                value={poolSort}
                onChange={(e) => setPoolSort(e.target.value as SeatingArrangementType)}
              >
                <option value="mixed_grade_abc">Xếp theo: Tên ABC</option>
                <option value="by_class">Xếp theo: Lớp + ABC</option>
                <option value="by_average_score_desc">Xếp theo: ĐTB Cao → Thấp</option>
                <option value="by_average_score_asc">Xếp theo: ĐTB Thấp → Cao</option>
              </select>

              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={quickPickCount}
                  onChange={(e) => setQuickPickCount(Number(e.target.value))}
                  className="h-7 w-12 rounded-lg border border-border bg-background px-1.5 text-center text-[11px]"
                />
                <button
                  type="button"
                  onClick={handleQuickPickTopN}
                  disabled={unassignedStudents.length === 0}
                  className="h-7 rounded-lg border border-primary/30 bg-primary/10 px-2 font-semibold text-primary hover:bg-primary/20 disabled:opacity-40"
                >
                  Chọn {quickPickCount} HS đầu
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedStudentIds(
                      selectedStudentIds.length === unassignedStudents.length
                        ? []
                        : unassignedStudents.map((s) => s.id),
                    )
                  }
                  disabled={unassignedStudents.length === 0}
                  className="h-7 rounded-lg border border-border bg-background px-2 text-muted-foreground hover:text-foreground disabled:opacity-40"
                >
                  {selectedStudentIds.length > 0 && selectedStudentIds.length === unassignedStudents.length ? "Bỏ chọn" : "Tất cả"}
                </button>
              </div>
            </div>

            {/* Batch Move Bar */}
            {draftRooms.length > 0 && (
              <div className="flex items-center gap-1.5 pt-1">
                <select
                  className="h-8 flex-1 rounded-lg border border-indigo-200 bg-indigo-50/50 px-2 text-xs font-semibold text-indigo-900"
                  value={effectiveActiveRoomUid}
                  onChange={(e) => setActiveRoomUid(e.target.value)}
                >
                  {draftRooms.map((r, i) => (
                    <option key={r.uid} value={r.uid}>
                      Phòng đích: #{i + 1} {r.roomLabel} ({r.studentIds.length} HS)
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  className="h-8 px-3 text-xs"
                  disabled={selectedStudentIds.length === 0 || !effectiveActiveRoomUid}
                  onClick={() => handleAssignStudentsToRoom(selectedStudentIds, effectiveActiveRoomUid)}
                >
                  Đưa {selectedStudentIds.length} HS <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}
          </div>

          <div className="max-h-[26rem] overflow-y-auto divide-y divide-border">
            {unassignedStudents.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                {totalUnassignedInGrade === 0 ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                    <Check className="h-4 w-4" /> Đã xếp đủ 100% học sinh Khối {selectedGrade} vào phòng!
                  </span>
                ) : (
                  "Không có học sinh nào khớp bộ lọc."
                )}
              </div>
            ) : (
              unassignedStudents.map((st, idx) => {
                const checked = selectedStudentIds.includes(st.id);
                return (
                  <div
                    key={st.id}
                    onClick={() => toggleSelectStudent(st.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer transition ${
                      checked ? "bg-indigo-50/70" : "hover:bg-muted/40"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {}}
                        className="h-3.5 w-3.5 rounded accent-indigo-600 shrink-0"
                      />
                      <span className="w-5 text-[10px] text-muted-foreground shrink-0">{idx + 1}.</span>
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">{st.fullName}</p>
                        <p className="text-[10px] text-muted-foreground">
                          Lớp {st.className} {st.studentCode ? `• ${st.studentCode}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {typeof st.averageScore === "number" && (
                        <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          {st.averageScore.toFixed(1)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (effectiveActiveRoomUid) {
                            handleAssignStudentsToRoom([st.id], effectiveActiveRoomUid);
                          }
                        }}
                        disabled={!effectiveActiveRoomUid}
                        className="rounded-md border border-indigo-200 bg-indigo-50 p-1 text-indigo-700 hover:bg-indigo-600 hover:text-white transition"
                        title="Thêm nhanh vào phòng đích đang chọn"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT: Ordered Manual Rooms */}
        <div className="lg:col-span-7 space-y-3">
          {draftRooms.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-8 text-center space-y-2">
              <p className="text-xs text-muted-foreground">
                Chưa có phòng thủ công nào cho Khối {selectedGrade}.
              </p>
              <Button size="sm" variant="secondary" onClick={handleAddRoom}>
                <Plus className="h-3.5 w-3.5" /> Tạo Phòng Thủ Công Đầu Tiên
              </Button>
            </div>
          ) : (
            <div className="space-y-3 max-h-[34rem] overflow-y-auto pr-1">
              {draftRooms.map((room, roomIdx) => {
                const isTarget = room.uid === effectiveActiveRoomUid;
                const roomStudentObjs = room.studentIds
                  .map((id) => studentMap.get(id))
                  .filter((s): s is EnrichedStudent => Boolean(s));
                const scoreStats = summarizeRoomScores(roomStudentObjs);
                const firstSbd = roomStudentObjs.length > 0 ? projectedSbdMap.get(roomStudentObjs[0].id) : null;
                const lastSbd =
                  roomStudentObjs.length > 0
                    ? projectedSbdMap.get(roomStudentObjs[roomStudentObjs.length - 1].id)
                    : null;

                return (
                  <div
                    key={room.uid}
                    onClick={() => setActiveRoomUid(room.uid)}
                    className={`rounded-2xl border bg-background transition ${
                      isTarget ? "border-indigo-500 ring-1 ring-indigo-300 shadow-sm" : "border-border hover:border-indigo-300"
                    }`}
                  >
                    {/* Room Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-indigo-600 px-1.5 text-[11px] font-bold text-white">
                          #{roomIdx + 1}
                        </span>
                        <input
                          type="text"
                          value={room.roomLabel}
                          onChange={(e) => handleUpdateRoomMeta(room.uid, { roomLabel: e.target.value })}
                          onClick={(e) => e.stopPropagation()}
                          className="h-7 w-28 rounded-lg border border-border bg-background px-2 text-xs font-bold"
                        />
                        <select
                          value={room.physicalRoomId}
                          onChange={(e) => handleUpdateRoomMeta(room.uid, { physicalRoomId: e.target.value })}
                          onClick={(e) => e.stopPropagation()}
                          className="h-7 rounded-lg border border-border bg-background px-2 text-xs"
                          title="Chọn phòng học vật lý ưu tiên cho phòng thi này"
                        >
                          <option value="">Phòng vật lý: Tự động theo thứ tự</option>
                          {physicalRooms.map((pr) => {
                            const takenElsewhere = usedPhysicalIds.has(pr.id) && room.physicalRoomId !== pr.id;
                            return (
                              <option key={pr.id} value={pr.id} disabled={takenElsewhere}>
                                {pr.name || pr.code}
                                {pr.capacity ? ` (${pr.capacity} chỗ)` : ""}
                                {takenElsewhere ? " [đã chọn]" : ""}
                              </option>
                            );
                          })}
                        </select>
                        {isTarget && (
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                            Phòng đích
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={roomIdx === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMoveRoomOrder(roomIdx, -1);
                          }}
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                          title="Đưa phòng lên trước"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={roomIdx === draftRooms.length - 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMoveRoomOrder(roomIdx, 1);
                          }}
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                          title="Đưa phòng xuống sau"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveRoom(room.uid);
                          }}
                          className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          title="Xóa phòng (học sinh sẽ quay lại danh sách chưa xếp)"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Room Stats & Quick Sort */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px] text-muted-foreground border-b border-border/60 bg-muted/10">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>
                          Sĩ số: <strong className="text-foreground">{roomStudentObjs.length} HS</strong>
                        </span>
                        {firstSbd && lastSbd && (
                          <span className="font-mono text-primary font-semibold">
                            SBD dự kiến: {firstSbd}–{lastSbd}
                          </span>
                        )}
                        {typeof scoreStats.averageScoreAvg === "number" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                            <Award className="h-3 w-3" /> ĐTB {scoreStats.averageScoreMin}–{scoreStats.averageScoreMax} (TB {scoreStats.averageScoreAvg})
                          </span>
                        )}
                      </div>
                      {roomStudentObjs.length > 1 && (
                        <div className="flex items-center gap-1">
                          <span>Xếp lại:</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSortStudentsInRoom(room.uid, "abc");
                            }}
                            className="rounded border border-border bg-background px-1.5 py-0.5 hover:border-primary hover:text-primary"
                          >
                            ABC
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSortStudentsInRoom(room.uid, "class");
                            }}
                            className="rounded border border-border bg-background px-1.5 py-0.5 hover:border-primary hover:text-primary"
                          >
                            Lớp
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSortStudentsInRoom(room.uid, "score_desc");
                            }}
                            className="rounded border border-border bg-background px-1.5 py-0.5 hover:border-primary hover:text-primary"
                          >
                            ĐTB↓
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Students inside this room */}
                    {roomStudentObjs.length === 0 ? (
                      <div className="p-4 text-center text-xs text-muted-foreground">
                        Chưa có học sinh. Chọn học sinh ở cột bên trái và bấm <strong>+</strong> hoặc <strong>Đưa HS →</strong>.
                      </div>
                    ) : (
                      <div className="max-h-48 overflow-y-auto divide-y divide-border/60">
                        {roomStudentObjs.map((st, stIdx) => (
                          <div key={st.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-muted/20">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-5 text-[10px] text-muted-foreground">{stIdx + 1}</span>
                              <span className="font-mono text-[11px] font-bold text-primary">
                                {projectedSbdMap.get(st.id)}
                              </span>
                              <span className="font-medium text-foreground truncate">{st.fullName}</span>
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground shrink-0">
                                {st.className}
                              </span>
                              {typeof st.averageScore === "number" && (
                                <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 shrink-0">
                                  {st.averageScore.toFixed(1)}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                              {draftRooms.length > 1 && (
                                <select
                                  aria-label={`Chuyển ${st.fullName} sang phòng khác`}
                                  value=""
                                  onChange={(e) => {
                                    if (e.target.value) {
                                      handleMoveStudentBetweenRooms(room.uid, e.target.value, st.id);
                                    }
                                  }}
                                  className="h-6 rounded border border-border bg-background px-1 text-[10px] text-muted-foreground"
                                >
                                  <option value="">Chuyển...</option>
                                  {draftRooms
                                    .filter((other) => other.uid !== room.uid)
                                    .map((other, idx) => (
                                      <option key={other.uid} value={other.uid}>
                                        → {other.roomLabel || `Phòng ${idx + 1}`}
                                      </option>
                                    ))}
                                </select>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemoveStudentFromRoom(room.uid, st.id)}
                                className="rounded p-1 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                                title="Bỏ học sinh ra khỏi phòng"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Priority Info Footer */}
          {totalUnassignedInGrade > 0 && nonEmptyRoomCount > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
              Còn <strong>{totalUnassignedInGrade} học sinh</strong> Khối {selectedGrade} chưa xếp thủ công. Khi bấm{" "}
              <strong>Lưu & Áp Dụng</strong>, hệ thống sẽ <strong>ưu tiên giữ nguyên {nonEmptyRoomCount} phòng thủ công</strong> ở trên và tự động chia tiếp {totalUnassignedInGrade} học sinh còn lại theo đúng thứ tự vào các phòng kế tiếp.
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
