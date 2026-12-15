"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { collection, onSnapshot, query, where, type DocumentData } from "firebase/firestore";
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  Hand,
  SlidersHorizontal,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import {
  computeStudentAverageScore,
  isScoreBasedSeating,
  seatingArrangementLabels,
  type ExamSession,
  type SeatingArrangementType,
} from "@school/shared";

import { Button, Card, Input, Label } from "@/components/ui";
import { firestore } from "@/lib/firebase/client";
import { createOrUpdateExamSession } from "@/lib/firebase/callables";

const ARRANGEMENT_OPTIONS: Array<{
  value: SeatingArrangementType;
  label: string;
  desc: string;
  scoreBased?: boolean;
}> = [
  {
    value: "mixed_grade_abc",
    label: seatingArrangementLabels.mixed_grade_abc,
    desc: "Trộn học sinh toàn khối theo thứ tự tên A–Z.",
  },
  {
    value: "by_class",
    label: seatingArrangementLabels.by_class,
    desc: "Giữ nguyên từng lớp học, không trộn chéo lớp.",
  },
  {
    value: "by_average_score_desc",
    label: seatingArrangementLabels.by_average_score_desc,
    desc: "Xếp theo điểm trung bình của khối từ cao đến thấp (Phòng 1 top đầu).",
    scoreBased: true,
  },
  {
    value: "by_average_score_asc",
    label: seatingArrangementLabels.by_average_score_asc,
    desc: "Xếp theo điểm trung bình của khối từ thấp đến cao.",
    scoreBased: true,
  },
  {
    value: "balanced_by_average_score",
    label: seatingArrangementLabels.balanced_by_average_score,
    desc: "Phân bổ ziczac theo ĐTB khối để mọi phòng có lực học đồng đều.",
    scoreBased: true,
  },
];

export function SeatingConfigPanel({
  session,
  physicalRoomsCount,
  hasSubjects,
  allocating,
  assigningSup,
  onAllocateRooms,
  onOneClickAllocateAndAssign,
  onSwitchToManual,
}: {
  session: ExamSession | null;
  physicalRoomsCount: number;
  hasSubjects: boolean;
  allocating: boolean;
  assigningSup: boolean;
  onAllocateRooms: (options?: { respectManualPlans?: boolean }) => Promise<void>;
  onOneClickAllocateAndAssign: (options?: { respectManualPlans?: boolean }) => Promise<void>;
  onSwitchToManual?: () => void;
}) {
  const [gradePeriods, setGradePeriods] = useState<DocumentData[]>([]);
  const [students, setStudents] = useState<DocumentData[]>([]);
  const [classes, setClasses] = useState<DocumentData[]>([]);
  const [summaries, setSummaries] = useState<DocumentData[]>([]);

  // Local editable config synced with session
  const [arrangementType, setArrangementType] = useState<SeatingArrangementType>("mixed_grade_abc");
  const [gradePeriodId, setGradePeriodId] = useState("");
  const [maxStudents, setMaxStudents] = useState(24);
  const [mergeRemainder, setMergeRemainder] = useState(false);
  const [supervisorsPerRoom, setSupervisorsPerRoom] = useState(2);
  const [respectManualPlans, setRespectManualPlans] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);

  const manualGradesSummary = useMemo(() => {
    const plans = session?.manualGradeRoomPlans;
    if (!plans) return [];
    return Object.values(plans)
      .filter((p) => p && Array.isArray(p.rooms) && p.rooms.length > 0)
      .sort((a, b) => a.gradeLevel - b.gradeLevel);
  }, [session?.manualGradeRoomPlans]);

  useEffect(() => {
    if (!session) return;
    setArrangementType((session.seatingArrangementType || "mixed_grade_abc") as SeatingArrangementType);
    setGradePeriodId(session.gradePeriodId || "");
    setMaxStudents(session.maxStudentsPerRoom || 24);
    setMergeRemainder(Boolean(session.mergeRemainderStudents));
    setSupervisorsPerRoom(session.supervisorsPerRoom || 2);
  }, [
    session?.id,
    session?.seatingArrangementType,
    session?.gradePeriodId,
    session?.maxStudentsPerRoom,
    session?.mergeRemainderStudents,
    session?.supervisorsPerRoom,
  ]);

  useEffect(() => {
    const unsubPeriods = onSnapshot(collection(firestore, "gradePeriods"), (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as DocumentData))
        .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setGradePeriods(list);
    });
    const unsubStudents = onSnapshot(collection(firestore, "students"), (snap) => {
      setStudents(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    const unsubClasses = onSnapshot(collection(firestore, "classes"), (snap) => {
      setClasses(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return () => {
      unsubPeriods();
      unsubStudents();
      unsubClasses();
    };
  }, []);

  const effectivePeriod = useMemo(() => {
    if (gradePeriodId) return gradePeriods.find((p) => p.id === gradePeriodId) || null;
    if (!session) return gradePeriods[0] || null;
    return (
      gradePeriods.find((p) => session.semesterId && p.semesterId === session.semesterId) ||
      gradePeriods.find((p) => session.schoolYearId && p.schoolYearId === session.schoolYearId) ||
      gradePeriods[0] ||
      null
    );
  }, [gradePeriodId, gradePeriods, session]);

  const usesScore = isScoreBasedSeating(arrangementType);

  useEffect(() => {
    if (!usesScore || !effectivePeriod?.id) {
      setSummaries([]);
      return;
    }
    const q = query(collection(firestore, "studentPeriodSummaries"), where("periodId", "==", effectivePeriod.id));
    const unsub = onSnapshot(q, (snap) => {
      setSummaries(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, [usesScore, effectivePeriod?.id]);

  // Compute live grade stats (student counts, estimated rooms, ĐTB coverage)
  const gradeStats = useMemo(() => {
    if (!session) return [];
    const grades = session.gradeLevels ?? [6, 7, 8, 9];
    const classMap = new Map<string, DocumentData>(classes.map((c) => [c.id, c]));
    const scoreMap = new Map<string, number>();
    summaries.forEach((s) => {
      const avg = computeStudentAverageScore(s);
      if (s.studentId && avg !== null) scoreMap.set(String(s.studentId), avg);
    });

    const eligibleStudents: Array<DocumentData & { id: string; gradeLevel: number; classActive: boolean; yearId: string }> = students
      .map((s) => {
        const cls = classMap.get(String(s.classId || ""));
        const grade = Number(cls?.gradeLevel ?? cls?.grade ?? s.gradeLevel ?? s.grade);
        const yearId = String(s.schoolYearId ?? cls?.schoolYearId ?? "").trim();
        return {
          ...s,
          id: String(s.id || ""),
          gradeLevel: grade,
          classActive: cls ? cls.isActive !== false : true,
          yearId,
        } as DocumentData & { id: string; gradeLevel: number; classActive: boolean; yearId: string };
      })
      .filter((s) => {
        const isStudying = s.status === undefined || s.status === "" || s.status === "studying" || s.status === "active";
        const isActive = s.isActive !== false && s.classActive;
        const matchesYear = !session.schoolYearId || !s.yearId || s.yearId === session.schoolYearId;
        return grades.includes(s.gradeLevel) && isStudying && isActive && matchesYear;
      });

    return grades.map((g) => {
      const list = eligibleStudents.filter((s) => s.gradeLevel === g);
      const scored = list.filter((s) => scoreMap.has(s.id));
      const avgOfGrade =
        scored.length > 0
          ? Math.round((scored.reduce((acc, s) => acc + (scoreMap.get(s.id) || 0), 0) / scored.length) * 10) / 10
          : null;
      const safeMax = Math.max(10, Number(maxStudents) || 24);
      let estRooms = Math.ceil(list.length / safeMax);
      const rem = list.length % safeMax;
      if (mergeRemainder && estRooms > 1 && rem > 0 && rem < 6 && Math.ceil(list.length / (estRooms - 1)) <= 28) {
        estRooms--;
      }
      return {
        grade: g,
        total: list.length,
        scored: scored.length,
        avgOfGrade,
        estRooms,
      };
    });
  }, [session, students, classes, summaries, maxStudents, mergeRemainder]);

  const totalStudents = gradeStats.reduce((s, g) => s + g.total, 0);
  const totalScored = gradeStats.reduce((s, g) => s + g.scored, 0);
  const totalEstRoomsAllGrades = gradeStats.reduce((s, g) => s + g.estRooms, 0);

  const isDirty = Boolean(
    session &&
      (arrangementType !== (session.seatingArrangementType || "mixed_grade_abc") ||
        (gradePeriodId || "") !== (session.gradePeriodId || "") ||
        Number(maxStudents) !== Number(session.maxStudentsPerRoom || 24) ||
        Boolean(mergeRemainder) !== Boolean(session.mergeRemainderStudents) ||
        Number(supervisorsPerRoom) !== Number(session.supervisorsPerRoom || 2)),
  );

  const persistIfDirty = async (): Promise<boolean> => {
    if (!session) return false;
    if (!isDirty) return true;
    setSavingConfig(true);
    try {
      await createOrUpdateExamSession({
        id: session.id,
        code: session.code,
        name: session.name,
        schoolYearId: session.schoolYearId,
        semesterId: session.semesterId,
        schoolLevels: session.schoolLevels || ["secondary"],
        gradeLevels: session.gradeLevels || [6, 7, 8, 9],
        startDate: session.startDate,
        endDate: session.endDate,
        status: session.status || "draft",
        seatingArrangementType: arrangementType,
        gradePeriodId: usesScore ? gradePeriodId : "",
        gradePeriodName: usesScore && effectivePeriod ? String(effectivePeriod.name || "") : "",
        maxStudentsPerRoom: Math.max(10, Math.min(500, Number(maxStudents) || 24)),
        mergeRemainderStudents: mergeRemainder,
        supervisorsPerRoom: Math.max(1, Math.min(3, Number(supervisorsPerRoom) || 2)),
        description: session.description || "",
        isActive: true,
      });
      return true;
    } catch (err: any) {
      toast.error(err?.message || "Không thể lưu cấu hình chia phòng.");
      return false;
    } finally {
      setSavingConfig(false);
    }
  };

  const handleApplyAndAllocate = async () => {
    if (!respectManualPlans && manualGradesSummary.length > 0) {
      if (!confirm("Bạn đang bỏ chọn 'Ưu tiên giữ phòng thủ công'. Toàn bộ cấu hình chia phòng thủ công sẽ bị ghi đè bởi chia tự động. Tiếp tục?")) {
        return;
      }
    }
    const ok = await persistIfDirty();
    if (!ok) return;
    await onAllocateRooms({ respectManualPlans });
  };

  const handleApplyAllocateAndAssign = async () => {
    if (!respectManualPlans && manualGradesSummary.length > 0) {
      if (!confirm("Bạn đang bỏ chọn 'Ưu tiên giữ phòng thủ công'. Toàn bộ cấu hình chia phòng thủ công sẽ bị ghi đè bởi chia tự động. Tiếp tục?")) {
        return;
      }
    }
    const ok = await persistIfDirty();
    if (!ok) return;
    await onOneClickAllocateAndAssign({ respectManualPlans });
  };

  if (!session) return null;

  return (
    <Card className="p-5 space-y-4 border-primary/20 bg-gradient-to-br from-card to-primary/[0.02]">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
            <SlidersHorizontal className="h-4 w-4 text-primary" />
            Chia Phòng Tự Động Theo Logic Thứ Tự (Ngày → Ca → Khối → Phòng → SBD)
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Tự động chia học sinh theo thứ tự chuẩn (ABC, Lớp, hoặc ĐTB khối). Các phòng đã chia thủ công luôn được ưu tiên giữ nguyên ở đầu danh sách.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={handleApplyAndAllocate}
            loading={savingConfig || allocating}
            disabled={!hasSubjects || assigningSup}
          >
            <Sparkles className="h-4 w-4 text-amber-500" />
            {isDirty ? "Lưu & Chia Tự Động" : "Chia Tự Động Theo Thứ Tự"}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={handleApplyAllocateAndAssign}
            loading={savingConfig || allocating || assigningSup}
            disabled={!hasSubjects}
            title="Lưu cấu hình, chia phòng & SBD theo thứ tự và tự động phân công giám thị trong 1 bước"
          >
            <UsersRound className="h-4 w-4" />
            Chia Phòng + Phân Giám Thị (1 Bước)
          </Button>
        </div>
      </div>

      {/* Manual Priority Protection Banner */}
      {manualGradesSummary.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900">
          <div className="flex flex-wrap items-center gap-2">
            <Hand className="h-4 w-4 shrink-0 text-indigo-600" />
            <span>
              Đang có cấu hình <strong>chia thủ công ưu tiên</strong> cho:{" "}
              {manualGradesSummary.map((p) => `Khối ${p.gradeLevel} (${p.rooms.length} phòng)`).join(", ")}.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={respectManualPlans}
                onChange={(e) => setRespectManualPlans(e.target.checked)}
                className="h-4 w-4 rounded accent-indigo-600"
              />
              Ưu tiên giữ nguyên phòng thủ công
            </label>
            {onSwitchToManual && (
              <button
                type="button"
                onClick={onSwitchToManual}
                className="font-bold text-indigo-700 underline hover:text-indigo-900"
              >
                Mở Chia Thủ Công
              </button>
            )}
          </div>
        </div>
      )}

      {/* Arrangement Type Selector Cards */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {ARRANGEMENT_OPTIONS.map((opt) => {
          const active = arrangementType === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setArrangementType(opt.value)}
              className={`rounded-xl border p-3 text-left transition ${
                active
                  ? "border-primary bg-primary/10 ring-1 ring-primary/30"
                  : "border-border bg-background hover:bg-muted/50"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className={`text-xs font-bold ${active ? "text-primary" : "text-foreground"}`}>
                  {opt.label}
                </span>
                {opt.scoreBased && (
                  <Award className={`h-3.5 w-3.5 shrink-0 ${active ? "text-primary" : "text-emerald-600"}`} />
                )}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{opt.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Controls Row */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 items-end">
        {usesScore && (
          <div className="md:col-span-5">
            <Label className="text-xs">Nguồn đợt điểm lấy Điểm trung bình (Quản lý điểm)</Label>
            <select
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-medium"
              value={gradePeriodId}
              onChange={(e) => setGradePeriodId(e.target.value)}
            >
              <option value="">
                Tự động chọn mới nhất{effectivePeriod && !gradePeriodId ? ` (${effectivePeriod.name})` : ""}
              </option>
              {gradePeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.periodType === "midterm" ? "Giữa kỳ" : p.periodType === "final" ? "Cuối kỳ" : p.periodType === "monthly" ? "Tháng" : "Thường xuyên"})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className={usesScore ? "md:col-span-3" : "md:col-span-4"}>
          <Label className="text-xs">Sĩ số tối đa / phòng</Label>
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              min={10}
              max={500}
              value={maxStudents}
              onChange={(e) => setMaxStudents(Number(e.target.value))}
              className="h-10 text-xs"
            />
            {[24, 28, 30].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setMaxStudents(preset)}
                className={`h-10 rounded-lg border px-2 text-xs font-semibold transition ${
                  maxStudents === preset
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className={usesScore ? "md:col-span-2" : "md:col-span-3"}>
          <Label className="text-xs">Giám thị / phòng</Label>
          <select
            className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-medium"
            value={supervisorsPerRoom}
            onChange={(e) => setSupervisorsPerRoom(Number(e.target.value))}
          >
            <option value={1}>1 giám thị</option>
            <option value={2}>2 giám thị</option>
            <option value={3}>3 giám thị (có hành lang)</option>
          </select>
        </div>

        <div className={usesScore ? "md:col-span-2" : "md:col-span-5"}>
          <label className="flex h-10 items-center gap-2 rounded-xl border border-border bg-background px-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={mergeRemainder}
              onChange={(e) => setMergeRemainder(e.target.checked)}
              className="h-4 w-4 rounded accent-primary"
            />
            <span className="truncate" title="Dồn phòng cuối dưới 6 HS vào các phòng trước (tối đa 28 HS/phòng)">
              Dồn phòng lẻ &lt;6 HS
            </span>
          </label>
        </div>
      </div>

      {/* Live Preview Bar: ĐTB Coverage & Physical Room Check */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/30 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {usesScore ? (
            totalScored > 0 ? (
              <span className="flex items-center gap-1.5 font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Đợt điểm &quot;{effectivePeriod?.name || "—"}&quot;: đã có ĐTB{" "}
                <strong>
                  {totalScored}/{totalStudents} HS
                </strong>
              </span>
            ) : (
              <span className="flex items-center gap-1.5 font-semibold text-amber-700">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Chưa có dữ liệu ĐTB trong đợt điểm này ({totalScored}/{totalStudents} HS).
                <Link href="/bgh/grades" className="inline-flex items-center gap-0.5 text-primary underline">
                  Nhập điểm ngay <ExternalLink className="h-3 w-3" />
                </Link>
              </span>
            )
          ) : (
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <BarChart3 className="h-4 w-4 text-primary" />
              Tổng học sinh dự kiến: <strong className="text-foreground">{totalStudents} HS</strong>
            </span>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {gradeStats.map((g) => (
              <span
                key={g.grade}
                className="rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground"
              >
                <strong className="text-foreground">K{g.grade}:</strong> {g.total} HS (~{g.estRooms}P)
                {usesScore && g.avgOfGrade !== null ? (
                  <span className="ml-1 text-emerald-700 font-semibold">• ĐTB {g.avgOfGrade}</span>
                ) : usesScore ? (
                  <span className="ml-1 text-amber-600">• {g.scored}/{g.total} có điểm</span>
                ) : null}
              </span>
            ))}
          </div>
        </div>

        <div className="text-[11px] text-muted-foreground">
          Phòng học khả dụng:{" "}
          <strong className={totalEstRoomsAllGrades > physicalRoomsCount ? "text-amber-700" : "text-foreground"}>
            {physicalRoomsCount} phòng
          </strong>
        </div>
      </div>
    </Card>
  );
}
