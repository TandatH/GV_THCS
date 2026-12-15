"use client";

import { useEffect, useMemo, useState } from "react";
import type { DocumentData } from "firebase/firestore";
import { CalendarDays, Check, Clock, Layers, Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import {
  getSubjectPriority,
  isSubjectMatchingClassGrade,
  type ExamSession,
  type ExamSlot,
  type ExamSubject,
} from "@school/shared";

import { Button, Input, Label, Modal } from "@/components/ui";
import { batchCreateExamSlots, batchSaveExamSubjects } from "@/lib/firebase/callables";

// =========================================================================
// Helpers
// =========================================================================

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function computeDurationMinutes(startTime: string, endTime: string): number {
  const diff = timeToMinutes(endTime) - timeToMinutes(startTime);
  return diff > 0 ? diff : 0;
}

function getDateRange(startDate: string, endDate: string): Array<{ date: string; weekday: string; isSunday: boolean }> {
  if (!startDate || !endDate || startDate > endDate) return [];
  const days: Array<{ date: string; weekday: string; isSunday: boolean }> = [];
  const weekdayLabels = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
  const cur = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  let guard = 0;
  while (cur <= end && guard < 31) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const d = String(cur.getDate()).padStart(2, "0");
    const dow = cur.getDay();
    days.push({
      date: `${y}-${m}-${d}`,
      weekday: weekdayLabels[dow],
      isSunday: dow === 0,
    });
    cur.setDate(cur.getDate() + 1);
    guard++;
  }
  return days;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

/**
 * Strip trailing grade number (e.g. "Toán 6" -> "Toán", "KHTN 8" -> "KHTN")
 * to group grade-specific subjects when batch-assigning across grades.
 */
function normalizeSubjectFamily(name: string): string {
  return name.trim().replace(/\s*[-_]?\s*[1-9]\s*$/, "").trim();
}

function defaultDurationForSubject(name: string): number {
  const n = name.toLowerCase();
  if (n.includes("toán") || n.includes("toan") || n.includes("ngữ văn") || n.includes("ngu van") || n.includes("văn")) {
    return 90;
  }
  if (n.includes("tiếng anh") || n.includes("tieng anh") || n.includes("khoa học tự nhiên") || n.includes("khtn") || n.includes("lịch sử") || n.includes("địa lí")) {
    return 60;
  }
  return 45;
}

// =========================================================================
// 1. Quick Slot Generator Modal
// =========================================================================

type ShiftPreset = {
  shiftNumber: number;
  name: string;
  startTime: string;
  endTime: string;
  enabled: boolean;
};

const DEFAULT_PRESETS: ShiftPreset[] = [
  { shiftNumber: 1, name: "Ca 1 (Sáng)", startTime: "07:30", endTime: "09:00", enabled: true },
  { shiftNumber: 2, name: "Ca 2 (Sáng)", startTime: "09:15", endTime: "10:45", enabled: true },
  { shiftNumber: 3, name: "Ca 3 (Chiều)", startTime: "13:30", endTime: "15:00", enabled: false },
  { shiftNumber: 4, name: "Ca 4 (Chiều)", startTime: "15:15", endTime: "16:45", enabled: false },
];

export function QuickSlotGeneratorModal({
  open,
  onOpenChange,
  session,
  existingSlots,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: ExamSession | null;
  existingSlots: ExamSlot[];
}) {
  const dateRange = useMemo(
    () => getDateRange(session?.startDate || "", session?.endDate || ""),
    [session?.startDate, session?.endDate],
  );

  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [presets, setPresets] = useState<ShiftPreset[]>(DEFAULT_PRESETS);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setSelectedDates(dateRange.filter((d) => !d.isSunday).map((d) => d.date));
      setPresets(DEFAULT_PRESETS);
    }
  }, [open, dateRange]);

  const toggleDate = (date: string) => {
    setSelectedDates((prev) => (prev.includes(date) ? prev.filter((d) => d !== date) : [...prev, date].sort()));
  };

  const updatePreset = (index: number, patch: Partial<ShiftPreset>) => {
    setPresets((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const plannedSlots = useMemo(() => {
    const activePresets = presets.filter((p) => p.enabled);
    const items: Array<{
      name: string;
      date: string;
      shiftNumber: number;
      startTime: string;
      endTime: string;
      durationMinutes: number;
      alreadyExists: boolean;
    }> = [];
    for (const date of selectedDates) {
      for (const p of activePresets) {
        const dur = computeDurationMinutes(p.startTime, p.endTime);
        const exists = existingSlots.some(
          (ex) =>
            (ex.date === date && ex.shiftNumber === p.shiftNumber) ||
            (ex.date === date && ex.startTime < p.endTime && p.startTime < ex.endTime),
        );
        items.push({
          name: p.name.trim() || `Ca ${p.shiftNumber}`,
          date,
          shiftNumber: p.shiftNumber,
          startTime: p.startTime,
          endTime: p.endTime,
          durationMinutes: dur,
          alreadyExists: exists,
        });
      }
    }
    return items;
  }, [selectedDates, presets, existingSlots]);

  const newSlotCount = plannedSlots.filter((s) => !s.alreadyExists && s.durationMinutes >= 15 && s.durationMinutes <= 180).length;
  const invalidPreset = presets.some((p) => {
    if (!p.enabled) return false;
    const dur = computeDurationMinutes(p.startTime, p.endTime);
    return dur < 15 || dur > 180;
  });

  const handleGenerate = async () => {
    if (!session) return;
    if (selectedDates.length === 0) {
      toast.error("Vui lòng chọn ít nhất 1 ngày thi.");
      return;
    }
    if (invalidPreset) {
      toast.error("Khung giờ ca thi không hợp lệ (thời lượng phải từ 15 đến 180 phút).");
      return;
    }
    const payloadSlots = plannedSlots
      .filter((s) => !s.alreadyExists)
      .map(({ alreadyExists: _ex, ...rest }) => rest);
    if (payloadSlots.length === 0) {
      toast.info("Tất cả các ca thi đã chọn đều đã tồn tại.");
      return;
    }
    setSaving(true);
    try {
      const res = await batchCreateExamSlots({
        sessionId: session.id,
        skipDuplicates: true,
        slots: payloadSlots,
      });
      toast.success(
        `Đã khởi tạo nhanh ${res.createdCount} ca thi${res.skippedCount > 0 ? ` (bỏ qua ${res.skippedCount} ca trùng)` : ""}!`,
      );
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "Không thể khởi tạo nhanh ca thi.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Khởi Tạo Nhanh Ca Thi Theo Ngày"
      description="Chọn các ngày tổ chức thi và khung giờ mẫu để tạo toàn bộ ca thi chỉ với 1 lần bấm."
    >
      <div className="space-y-5">
        {/* Step 1: Select Dates */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="mb-0 flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4 text-primary" />
              1. Chọn các ngày thi ({selectedDates.length}/{dateRange.length} ngày)
            </Label>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                className="font-semibold text-primary hover:underline"
                onClick={() => setSelectedDates(dateRange.filter((d) => !d.isSunday).map((d) => d.date))}
              >
                Chọn T2–T7
              </button>
              <span className="text-muted-foreground">•</span>
              <button
                type="button"
                className="font-semibold text-muted-foreground hover:text-foreground"
                onClick={() => setSelectedDates(dateRange.map((d) => d.date))}
              >
                Chọn tất cả
              </button>
              <span className="text-muted-foreground">•</span>
              <button
                type="button"
                className="font-semibold text-muted-foreground hover:text-foreground"
                onClick={() => setSelectedDates([])}
              >
                Bỏ chọn
              </button>
            </div>
          </div>

          {dateRange.length === 0 ? (
            <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
              Khoảng ngày của đợt thi chưa hợp lệ. Vui lòng kiểm tra Ngày bắt đầu và Ngày kết thúc của đợt thi.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {dateRange.map((d) => {
                const active = selectedDates.includes(d.date);
                return (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => toggleDate(d.date)}
                    className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-sm"
                        : d.isSunday
                        ? "border-dashed border-border bg-muted/40 text-muted-foreground hover:bg-muted"
                        : "border-border bg-background text-foreground hover:bg-muted"
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                    <span>{d.weekday}</span>
                    <span className="font-mono">{formatShortDate(d.date)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Step 2: Shift Presets */}
        <div className="space-y-2">
          <Label className="mb-0 flex items-center gap-1.5">
            <Clock className="h-4 w-4 text-primary" />
            2. Chọn & điều chỉnh khung giờ ca thi mỗi ngày
          </Label>

          <div className="space-y-2">
            {presets.map((preset, idx) => {
              const dur = computeDurationMinutes(preset.startTime, preset.endTime);
              const valid = dur >= 15 && dur <= 180;
              return (
                <div
                  key={preset.shiftNumber}
                  className={`grid grid-cols-1 items-center gap-2 rounded-xl border p-3 transition sm:grid-cols-12 ${
                    preset.enabled
                      ? "border-primary/40 bg-primary/5"
                      : "border-border bg-muted/20 opacity-70"
                  }`}
                >
                  <label className="flex items-center gap-2 sm:col-span-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preset.enabled}
                      onChange={(e) => updatePreset(idx, { enabled: e.target.checked })}
                      className="h-4 w-4 rounded border-border accent-primary"
                    />
                    <Input
                      value={preset.name}
                      onChange={(e) => updatePreset(idx, { name: e.target.value })}
                      disabled={!preset.enabled}
                      className="h-9 text-xs font-semibold"
                    />
                  </label>
                  <div className="flex items-center gap-2 sm:col-span-5">
                    <Input
                      type="time"
                      value={preset.startTime}
                      onChange={(e) => updatePreset(idx, { startTime: e.target.value })}
                      disabled={!preset.enabled}
                      className="h-9 text-xs"
                    />
                    <span className="text-xs text-muted-foreground">→</span>
                    <Input
                      type="time"
                      value={preset.endTime}
                      onChange={(e) => updatePreset(idx, { endTime: e.target.value })}
                      disabled={!preset.enabled}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-1 sm:col-span-3">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        valid ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {valid ? `${dur} phút` : "Giờ lỗi"}
                    </span>
                    {[60, 90].map((quickDur) => (
                      <button
                        key={quickDur}
                        type="button"
                        disabled={!preset.enabled}
                        onClick={() =>
                          updatePreset(idx, {
                            endTime: minutesToTime(timeToMinutes(preset.startTime) + quickDur),
                          })
                        }
                        className="rounded-md border border-border bg-background px-1.5 py-1 text-[11px] font-medium text-muted-foreground hover:border-primary hover:text-primary disabled:opacity-40"
                        title={`Đặt thời lượng ${quickDur} phút`}
                      >
                        {quickDur}p
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Preview Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs">
          <div className="space-y-0.5">
            <p className="font-semibold text-foreground">
              Dự kiến tạo mới: <span className="text-primary">{newSlotCount} ca thi</span>
            </p>
            {plannedSlots.length - newSlotCount > 0 && (
              <p className="text-muted-foreground">
                Tự động bỏ qua {plannedSlots.length - newSlotCount} ca đã trùng giờ / số ca với lịch hiện có.
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Hủy
            </Button>
            <Button
              size="sm"
              onClick={handleGenerate}
              loading={saving}
              disabled={newSlotCount === 0 || invalidPreset}
            >
              <Sparkles className="h-4 w-4" />
              Tạo {newSlotCount} Ca Thi Ngay
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// =========================================================================
// 2. Batch Subject Assign & Auto-Fill Schedule Modal
// =========================================================================

type SubjectFamilyOption = {
  familyName: string;
  priority: number;
  defaultDuration: number;
  byGrade: Record<number, DocumentData>;
  fallbackSubject: DocumentData;
};

export function BatchSubjectAssignModal({
  open,
  onOpenChange,
  session,
  slots,
  examSubjects,
  catalogSubjects,
  initialSlotId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: ExamSession | null;
  slots: ExamSlot[];
  examSubjects: ExamSubject[];
  catalogSubjects: DocumentData[];
  initialSlotId?: string;
}) {
  const grades = useMemo(() => session?.gradeLevels ?? [6, 7, 8, 9], [session?.gradeLevels]);

  const [mode, setMode] = useState<"single_slot_multi_grade" | "auto_fill">("single_slot_multi_grade");
  const [saving, setSaving] = useState(false);

  // Group catalog subjects by family name so selecting "Toán" automatically picks "Toán 6" for grade 6, "Toán 7" for grade 7, etc.
  const subjectFamilies = useMemo<SubjectFamilyOption[]>(() => {
    const activeCatalog = catalogSubjects.filter((s) => s.isActive !== false);
    const map = new Map<string, DocumentData[]>();
    for (const sub of activeCatalog) {
      // Skip non-graded subjects like SHL / Chào cờ if matching helper rejects them
      if (!grades.some((g) => isSubjectMatchingClassGrade(sub, g))) continue;
      const family = normalizeSubjectFamily(String(sub.name || sub.code || "Môn học"));
      const key = family.toLowerCase();
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(sub);
    }

    const list: SubjectFamilyOption[] = [];
    for (const [, subs] of map.entries()) {
      const familyName = normalizeSubjectFamily(String(subs[0].name || subs[0].code || "Môn học"));
      const byGrade: Record<number, DocumentData> = {};
      for (const g of grades) {
        const exact = subs.find((s) => isSubjectMatchingClassGrade(s, g) && String(s.name || "").includes(String(g)));
        const matching = exact || subs.find((s) => isSubjectMatchingClassGrade(s, g));
        if (matching) byGrade[g] = matching;
      }
      list.push({
        familyName,
        priority: getSubjectPriority(familyName),
        defaultDuration: defaultDurationForSubject(familyName),
        byGrade,
        fallbackSubject: subs[0],
      });
    }
    return list.sort((a, b) => a.priority - b.priority || a.familyName.localeCompare(b.familyName, "vi"));
  }, [catalogSubjects, grades]);

  // Mode A state: 1 subject -> multiple grades in 1 slot
  const [selectedSlotId, setSelectedSlotId] = useState("");
  const [selectedFamilyName, setSelectedFamilyName] = useState("");
  const [selectedGrades, setSelectedGrades] = useState<number[]>(grades);
  const [duration, setDuration] = useState(60);
  const [paperFormat, setPaperFormat] = useState("Trắc nghiệm + Tự luận");
  const [replaceExisting, setReplaceExisting] = useState(true);

  // Mode B state: Auto-fill schedule across available slots
  const [autoGrades, setAutoGrades] = useState<number[]>(grades);
  const [autoSubjects, setAutoSubjects] = useState<Array<{ familyName: string; duration: number; paperFormat: string; enabled: boolean }>>([]);
  const [autoOverwrite, setAutoOverwrite] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedSlotId(initialSlotId || slots[0]?.id || "");
    setSelectedGrades(grades);
    setAutoGrades(grades);
    if (subjectFamilies.length > 0) {
      setSelectedFamilyName(subjectFamilies[0].familyName);
      setDuration(Math.min(subjectFamilies[0].defaultDuration, slots[0]?.durationMinutes || 90));
      setAutoSubjects(
        subjectFamilies.map((f) => ({
          familyName: f.familyName,
          duration: f.defaultDuration,
          paperFormat: "Trắc nghiệm + Tự luận",
          enabled: f.priority <= 6, // Pre-select core exam subjects (Toán, Văn, Anh, KHTN, LSĐL, GDCD)
        })),
      );
    }
  }, [open, initialSlotId, slots, grades, subjectFamilies]);

  const currentSlot = slots.find((s) => s.id === selectedSlotId);

  const handleFamilyChange = (familyName: string) => {
    setSelectedFamilyName(familyName);
    const fam = subjectFamilies.find((f) => f.familyName === familyName);
    if (fam) {
      const cap = currentSlot?.durationMinutes || 90;
      setDuration(Math.min(fam.defaultDuration, cap));
    }
  };

  // Preview for Mode B (Auto-fill)
  const autoPlan = useMemo(() => {
    const enabledSubs = autoSubjects.filter((s) => s.enabled);
    const planned: Array<{
      slotId: string;
      slotLabel: string;
      gradeLevel: number;
      subjectId: string;
      subjectName: string;
      subjectCode: string;
      durationMinutes: number;
      paperFormat: string;
    }> = [];

    const occupied = new Set<string>();
    if (!autoOverwrite) {
      examSubjects.forEach((es) => occupied.add(`${es.slotId}_${es.gradeLevel}`));
    }

    // Track already assigned subjects per grade so we don't duplicate
    const gradeHasFamily = new Map<number, Set<string>>();
    autoGrades.forEach((g) => gradeHasFamily.set(g, new Set()));
    if (!autoOverwrite) {
      examSubjects.forEach((es) => {
        const set = gradeHasFamily.get(Number(es.gradeLevel));
        if (set) set.add(normalizeSubjectFamily(es.subjectName).toLowerCase());
      });
    }

    for (const subConfig of enabledSubs) {
      const fam = subjectFamilies.find((f) => f.familyName === subConfig.familyName);
      if (!fam) continue;

      // Try to place all selected grades taking this subject into the SAME slot first (standard THCS practice)
      const neededGrades = autoGrades.filter(
        (g) => fam.byGrade[g] && !gradeHasFamily.get(g)?.has(fam.familyName.toLowerCase()),
      );
      if (neededGrades.length === 0) continue;

      const commonSlot = slots.find(
        (slot) =>
          slot.durationMinutes >= subConfig.duration &&
          neededGrades.every((g) => !occupied.has(`${slot.id}_${g}`)),
      );

      if (commonSlot) {
        for (const g of neededGrades) {
          const catSub = fam.byGrade[g] || fam.fallbackSubject;
          planned.push({
            slotId: commonSlot.id,
            slotLabel: `${commonSlot.name} (${formatShortDate(commonSlot.date)})`,
            gradeLevel: g,
            subjectId: catSub.id,
            subjectName: String(catSub.name || fam.familyName),
            subjectCode: String(catSub.code || ""),
            durationMinutes: Math.min(subConfig.duration, commonSlot.durationMinutes),
            paperFormat: subConfig.paperFormat,
          });
          occupied.add(`${commonSlot.id}_${g}`);
          gradeHasFamily.get(g)?.add(fam.familyName.toLowerCase());
        }
      } else {
        // Fallback: place each grade into its first available slot that fits duration
        for (const g of neededGrades) {
          const slot = slots.find(
            (s) => s.durationMinutes >= subConfig.duration && !occupied.has(`${s.id}_${g}`),
          );
          if (!slot) continue;
          const catSub = fam.byGrade[g] || fam.fallbackSubject;
          planned.push({
            slotId: slot.id,
            slotLabel: `${slot.name} (${formatShortDate(slot.date)})`,
            gradeLevel: g,
            subjectId: catSub.id,
            subjectName: String(catSub.name || fam.familyName),
            subjectCode: String(catSub.code || ""),
            durationMinutes: Math.min(subConfig.duration, slot.durationMinutes),
            paperFormat: subConfig.paperFormat,
          });
          occupied.add(`${slot.id}_${g}`);
          gradeHasFamily.get(g)?.add(fam.familyName.toLowerCase());
        }
      }
    }
    return planned;
  }, [autoSubjects, autoGrades, autoOverwrite, examSubjects, slots, subjectFamilies]);

  const handleSubmitModeA = async () => {
    if (!session || !selectedSlotId || !selectedFamilyName) {
      toast.error("Vui lòng chọn ca thi và môn học.");
      return;
    }
    if (selectedGrades.length === 0) {
      toast.error("Vui lòng chọn ít nhất một khối lớp.");
      return;
    }
    const fam = subjectFamilies.find((f) => f.familyName === selectedFamilyName);
    if (!fam) {
      toast.error("Không tìm thấy môn học hợp lệ trong danh mục.");
      return;
    }
    const maxSlotDur = currentSlot?.durationMinutes || 180;
    if (duration > maxSlotDur) {
      toast.error(`Thời lượng làm bài (${duration} phút) không được vượt quá thời lượng ca thi (${maxSlotDur} phút).`);
      return;
    }

    const items = selectedGrades.map((g) => {
      const catSub = fam.byGrade[g] || fam.fallbackSubject;
      return {
        slotId: selectedSlotId,
        gradeLevel: g,
        subjectId: catSub.id,
        subjectName: String(catSub.name || fam.familyName),
        subjectCode: String(catSub.code || ""),
        durationMinutes: Number(duration),
        paperFormat,
        roomTypeRequired: "normal",
      };
    });

    setSaving(true);
    try {
      const res = await batchSaveExamSubjects({
        sessionId: session.id,
        replaceExisting,
        items,
      });
      toast.success(
        `Đã xếp môn ${selectedFamilyName} cho ${res.createdCount + res.updatedCount} khối${
          res.skippedCount > 0 ? ` (giữ nguyên ${res.skippedCount} khối đã có môn)` : ""
        }!`,
      );
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "Không thể xếp môn thi hàng loạt.");
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitAutoFill = async () => {
    if (!session) return;
    if (autoPlan.length === 0) {
      toast.error("Không có môn thi mới nào có thể xếp vào các ca hiện có. Hãy kiểm tra thêm ca thi hoặc bật ghi đè.");
      return;
    }
    setSaving(true);
    try {
      const res = await batchSaveExamSubjects({
        sessionId: session.id,
        replaceExisting: autoOverwrite,
        items: autoPlan.map(({ slotLabel: _l, ...rest }) => ({
          ...rest,
          roomTypeRequired: "normal",
        })),
      });
      toast.success(`Đã tự động xếp ${res.createdCount + res.updatedCount} môn thi vào lịch!`);
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "Không thể tự động xếp lịch môn thi.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Xếp Nhanh Lịch Môn Thi"
      description="Xếp cùng lúc 1 môn cho nhiều khối hoặc tự động điền toàn bộ danh sách môn thi vào các ca trống."
    >
      <div className="space-y-4">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/50 p-1">
          <button
            type="button"
            onClick={() => setMode("single_slot_multi_grade")}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
              mode === "single_slot_multi_grade"
                ? "bg-card text-primary shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Layers className="h-4 w-4" />
            Xếp 1 Môn Cho Nhiều Khối
          </button>
          <button
            type="button"
            onClick={() => setMode("auto_fill")}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
              mode === "auto_fill"
                ? "bg-card text-primary shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Wand2 className="h-4 w-4" />
            Tự Động Điền Lịch Nhiều Môn
          </button>
        </div>

        {mode === "single_slot_multi_grade" ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label>Ca thi *</Label>
                <select
                  className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  value={selectedSlotId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedSlotId(nextId);
                    const nextSlot = slots.find((s) => s.id === nextId);
                    if (nextSlot && duration > nextSlot.durationMinutes) {
                      setDuration(nextSlot.durationMinutes);
                    }
                  }}
                >
                  {slots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {s.date} ({s.startTime}–{s.endTime}, {s.durationMinutes}p)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Môn thi *</Label>
                <select
                  className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  value={selectedFamilyName}
                  onChange={(e) => handleFamilyChange(e.target.value)}
                >
                  {subjectFamilies.map((f) => (
                    <option key={f.familyName} value={f.familyName}>
                      {f.familyName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <Label>Áp dụng cho các khối (tự khớp đúng mã môn từng khối) *</Label>
              <div className="flex flex-wrap gap-2">
                {grades.map((g) => {
                  const active = selectedGrades.includes(g);
                  const existingInCell = examSubjects.find(
                    (es) => es.slotId === selectedSlotId && Number(es.gradeLevel) === g,
                  );
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() =>
                        setSelectedGrades((prev) =>
                          prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g].sort(),
                        )
                      }
                      className={`flex flex-col items-start rounded-xl border px-3.5 py-2 text-left text-xs transition ${
                        active
                          ? "border-primary bg-primary/10 text-primary font-semibold"
                          : "border-border bg-background text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 font-bold">
                        {active && <Check className="h-3.5 w-3.5" />}
                        Khối {g}
                      </span>
                      {existingInCell && (
                        <span className="mt-0.5 text-[10px] text-amber-700">
                          Đang xếp: {existingInCell.subjectName}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label>
                  Thời lượng làm bài (phút){" "}
                  {currentSlot ? (
                    <span className="text-xs font-normal text-muted-foreground">
                      (tối đa {currentSlot.durationMinutes}p)
                    </span>
                  ) : null}
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={15}
                    max={currentSlot?.durationMinutes || 180}
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                  />
                  {[45, 60, 90].map((d) => (
                    <Button
                      key={d}
                      type="button"
                      variant={duration === d ? "primary" : "secondary"}
                      size="sm"
                      disabled={Boolean(currentSlot && d > currentSlot.durationMinutes)}
                      onClick={() => setDuration(d)}
                    >
                      {d}p
                    </Button>
                  ))}
                </div>
              </div>
              <div>
                <Label>Hình thức thi</Label>
                <select
                  className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  value={paperFormat}
                  onChange={(e) => setPaperFormat(e.target.value)}
                >
                  <option value="Trắc nghiệm + Tự luận">Trắc nghiệm + Tự luận</option>
                  <option value="100% Trắc nghiệm">100% Trắc nghiệm</option>
                  <option value="100% Tự luận">100% Tự luận</option>
                  <option value="Thực hành">Thực hành</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="h-4 w-4 rounded accent-primary"
              />
              Ghi đè nếu khối đã có môn thi trong ca này
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button variant="secondary" onClick={() => onOpenChange(false)}>
                Hủy
              </Button>
              <Button onClick={handleSubmitModeA} loading={saving}>
                <Sparkles className="h-4 w-4" />
                Xếp Cho {selectedGrades.length} Khối
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Khối áp dụng:</span>
                {grades.map((g) => {
                  const active = autoGrades.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() =>
                        setAutoGrades((prev) =>
                          prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g].sort(),
                        )
                      }
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground"
                      }`}
                    >
                      Khối {g}
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoOverwrite}
                  onChange={(e) => setAutoOverwrite(e.target.checked)}
                  className="h-4 w-4 rounded accent-primary"
                />
                Ghi đè các ô đã xếp
              </label>
            </div>

            <div className="max-h-56 overflow-y-auto rounded-xl border border-border divide-y divide-border">
              {autoSubjects.map((item, idx) => (
                <div key={item.familyName} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                  <label className="flex items-center gap-2 font-semibold cursor-pointer min-w-[160px]">
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(e) =>
                        setAutoSubjects((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x)),
                        )
                      }
                      className="h-4 w-4 rounded accent-primary"
                    />
                    {item.familyName}
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={item.duration}
                      disabled={!item.enabled}
                      onChange={(e) =>
                        setAutoSubjects((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, duration: Number(e.target.value) } : x)),
                        )
                      }
                      className="h-8 rounded-lg border border-border bg-background px-2 text-xs disabled:opacity-50"
                    >
                      <option value={45}>45 phút</option>
                      <option value={60}>60 phút</option>
                      <option value={90}>90 phút</option>
                      <option value={120}>120 phút</option>
                    </select>
                    <select
                      value={item.paperFormat}
                      disabled={!item.enabled}
                      onChange={(e) =>
                        setAutoSubjects((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, paperFormat: e.target.value } : x)),
                        )
                      }
                      className="h-8 rounded-lg border border-border bg-background px-2 text-xs disabled:opacity-50"
                    >
                      <option value="Trắc nghiệm + Tự luận">TN + Tự luận</option>
                      <option value="100% Trắc nghiệm">Trắc nghiệm</option>
                      <option value="100% Tự luận">Tự luận</option>
                      <option value="Thực hành">Thực hành</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs space-y-1">
              <p className="font-semibold text-primary">
                Hệ thống sẽ tự động xếp {autoPlan.length} môn thi (ưu tiên gom cùng môn cho tất cả khối trong cùng ca thi)
              </p>
              {autoPlan.length === 0 ? (
                <p className="text-amber-700">
                  Chưa đủ ca thi trống phù hợp với thời lượng các môn đã chọn. Hãy tạo thêm ca thi hoặc bật &quot;Ghi đè các ô đã xếp&quot;.
                </p>
              ) : (
                <p className="text-muted-foreground">
                  Ví dụ: {autoPlan.slice(0, 4).map((p) => `K${p.gradeLevel} ${p.subjectName} → ${p.slotLabel}`).join(" • ")}
                  {autoPlan.length > 4 ? ` ... (+${autoPlan.length - 4})` : ""}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button variant="secondary" onClick={() => onOpenChange(false)}>
                Hủy
              </Button>
              <Button onClick={handleSubmitAutoFill} loading={saving} disabled={autoPlan.length === 0}>
                <Wand2 className="h-4 w-4" />
                Áp Dụng Tự Động ({autoPlan.length} môn)
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
