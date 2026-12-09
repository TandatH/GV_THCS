"use client";

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Upload,
  XCircle,
} from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Badge, Button, Input, Label, Modal } from "@/components/ui";
import { normalizeWeekStartDateOnly } from "@/lib/date-only";
import {
  downloadScheduleImportTemplate,
  parseScheduleImportFile,
  type CatalogItem,
  type ParsedScheduleImportRow,
  type ScheduleImportScope,
  type ScheduleItem,
  type ScheduleParseResult,
} from "@/lib/exports/schedule-import-excel";
import { createOrUpdateSchedule, firebaseErrorMessage } from "@/lib/firebase/callables";
import { firestore } from "@/lib/firebase/client";
import { cn } from "@/lib/utils";

type ScheduleImportModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultWeekStart: string;
  semesters: CatalogItem[];
  classes: CatalogItem[];
  subjects: CatalogItem[];
  teachers: CatalogItem[];
  rooms: CatalogItem[];
  campuses: CatalogItem[];
  departments: CatalogItem[];
  timeSlots: CatalogItem[];
  scope: ScheduleImportScope;
  onImported?: (weekStart: string) => void;
};

type FilterTab = "all" | "valid" | "duplicate" | "error";

type ImportResultSummary = {
  succeeded: number;
  failed: Array<{ rowNumber: number; label: string; reason: string }>;
  skippedDuplicates: number;
};

function itemLabel(row: CatalogItem | null | undefined, fallback = ""): string {
  if (!row) return fallback;
  const fullName = typeof row.fullName === "string" ? row.fullName.trim() : "";
  const name = typeof row.name === "string" ? row.name.trim() : "";
  const code = typeof row.code === "string" ? row.code.trim() : "";
  return fullName || name || code || row.id || fallback;
}

export function ScheduleImportModal({
  open,
  onOpenChange,
  defaultWeekStart,
  semesters,
  classes,
  subjects,
  teachers,
  rooms,
  campuses,
  departments,
  timeSlots,
  scope,
  onImported,
}: ScheduleImportModalProps) {
  const activeSemesters = useMemo(
    () => semesters.filter((s) => s.isActive !== false && s.status !== "inactive" && s.status !== "archived"),
    [semesters],
  );

  const defaultSemesterId = useMemo(() => {
    const current = activeSemesters.find((s) => s.isCurrent === true) || activeSemesters[0];
    return current?.id || "";
  }, [activeSemesters]);

  const [semesterId, setSemesterId] = useState(defaultSemesterId);
  const [weekStart, setWeekStart] = useState(defaultWeekStart);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState("");
  const [parseResult, setParseResult] = useState<ScheduleParseResult | null>(null);
  const [filterTab, setFilterTab] = useState<FilterTab>("all");

  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ current: number; total: number; message: string } | null>(null);
  const [importSummary, setImportSummary] = useState<ImportResultSummary | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync defaults when modal opens
  useEffect(() => {
    if (open) {
      setWeekStart(normalizeWeekStartDateOnly(defaultWeekStart));
      if (!semesterId && defaultSemesterId) {
        setSemesterId(defaultSemesterId);
      }
      setParseError("");
      setImportSummary(null);
    }
  }, [open, defaultWeekStart, defaultSemesterId, semesterId]);

  const selectedSemester = useMemo(
    () => activeSemesters.find((s) => s.id === semesterId) || null,
    [activeSemesters, semesterId],
  );

  async function runParse(file: File, targetSemesterId: string, targetWeekStart: string) {
    setParsing(true);
    setParseError("");
    setImportSummary(null);
    try {
      const normalizedWeek = normalizeWeekStartDateOnly(targetWeekStart);
      let existingWeekSchedules: ScheduleItem[] = [];
      try {
        const snap = await getDocs(
          query(collection(firestore, "schedules"), where("weekStart", "==", normalizedWeek)),
        );
        existingWeekSchedules = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Record<string, unknown>),
        }));
      } catch (fetchErr) {
        console.warn("Không thể tải lịch hiện có của tuần để đối chiếu:", fetchErr);
      }

      const result = await parseScheduleImportFile(file, {
        semesterId: targetSemesterId,
        weekStart: normalizedWeek,
        semesters: activeSemesters,
        classes,
        subjects,
        teachers,
        rooms,
        campuses,
        departments,
        timeSlots,
        existingWeekSchedules,
        scope,
      });

      if (result.rows.length === 0) {
        setParseResult(null);
        setParseError(`Sheet "${result.sheetName}" không có dòng dữ liệu nào để nhập.`);
        return;
      }

      setParseResult(result);
      setFilterTab(result.errorCount > 0 ? "error" : "all");
    } catch (err) {
      setParseResult(null);
      setParseError(err instanceof Error ? err.message : "Không thể đọc file Excel.");
    } finally {
      setParsing(false);
    }
  }

  async function handleDownloadTemplate() {
    setDownloadingTemplate(true);
    try {
      const schoolTitle =
        scope.role === "bgh" && scope.bghSchoolLevel === "primary"
          ? "Trường Tiểu học"
          : scope.role === "bgh" && scope.bghSchoolLevel === "secondary"
            ? "Trường THCS"
            : "Trường Phổ thông";

      await downloadScheduleImportTemplate({
        schoolName: schoolTitle,
        semesterName: itemLabel(selectedSemester),
        weekStart,
        classes,
        subjects,
        teachers,
        rooms,
        campuses,
        departments,
        timeSlots,
        scope,
      });
      toast.success("Đã tải file mẫu nhập thời khóa biểu (.xlsx).");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể tạo file mẫu Excel.");
    } finally {
      setDownloadingTemplate(false);
    }
  }

  function handleFileSelected(file: File | null | undefined) {
    if (!file) return;
    setSelectedFile(file);
    void runParse(file, semesterId, weekStart);
  }

  function handleResetFile() {
    setSelectedFile(null);
    setParseResult(null);
    setParseError("");
    setImportSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleConfirmImport() {
    if (!parseResult) return;
    const validRows = parseResult.rows.filter((r) => r.status === "valid" && r.payload);
    if (validRows.length === 0) {
      toast.error("Không có dòng hợp lệ nào để nhập.");
      return;
    }

    setImporting(true);
    setImportSummary(null);
    const failed: ImportResultSummary["failed"] = [];
    let succeeded = 0;

    try {
      for (let i = 0; i < validRows.length; i += 1) {
        const row = validRows[i];
        const clsLabel = itemLabel(row.matchedClass, row.rawClass);
        const subjLabel = itemLabel(row.matchedSubject, row.rawSubject);
        const periodText =
          row.startPeriod === row.lastPeriod
            ? `Tiết ${row.startPeriod}`
            : `Tiết ${row.startPeriod}-${row.lastPeriod}`;

        setImportProgress({
          current: i + 1,
          total: validRows.length,
          message: `Đang nhập (${i + 1}/${validRows.length}): ${clsLabel} · ${subjLabel} (Thứ ${row.dayOfWeek}, ${periodText})`,
        });

        try {
          await createOrUpdateSchedule(row.payload!);
          succeeded += 1;
        } catch (err) {
          failed.push({
            rowNumber: row.rowNumber,
            label: `${clsLabel} · ${subjLabel} (Thứ ${row.dayOfWeek}, ${periodText})`,
            reason: firebaseErrorMessage(err),
          });
        }
      }

      const summary: ImportResultSummary = {
        succeeded,
        failed,
        skippedDuplicates: parseResult.duplicateCount,
      };
      setImportSummary(summary);

      if (succeeded > 0) {
        toast.success(
          `Đã nhập thành công ${succeeded}/${validRows.length} tiết học vào tuần ${weekStart}.${
            failed.length > 0 ? ` (${failed.length} dòng lỗi từ hệ thống)` : ""
          }`,
        );
        onImported?.(weekStart);
      } else {
        toast.error("Không nhập được tiết học nào. Vui lòng kiểm tra chi tiết lỗi.");
      }
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  }

  const filteredRows: ParsedScheduleImportRow[] = useMemo(() => {
    if (!parseResult) return [];
    if (filterTab === "all") return parseResult.rows;
    return parseResult.rows.filter((r) => r.status === filterTab);
  }, [parseResult, filterTab]);

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!importing) onOpenChange(next);
      }}
      wide
      title="Nhập Thời khóa biểu từ Excel"
      description="Tải file mẫu kèm danh mục lớp/môn/giáo viên/phòng hiện có của trường, điền dữ liệu vào sheet Nhap_TKB rồi tải lên để kiểm tra và nhập hàng loạt."
      footer={(
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-muted-foreground">
            {parseResult && !importSummary ? (
              <span>
                Sẽ nhập <strong className="text-emerald-700">{parseResult.validCount}</strong> dòng hợp lệ
                {parseResult.duplicateCount > 0 ? ` · bỏ qua ${parseResult.duplicateCount} dòng trùng lịch` : ""}
                {parseResult.errorCount > 0 ? ` · bỏ qua ${parseResult.errorCount} dòng lỗi` : ""}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={importing}>
              {importSummary ? "Đóng" : "Hủy"}
            </Button>
            {!importSummary ? (
              <Button
                onClick={handleConfirmImport}
                disabled={importing || parsing || !parseResult || parseResult.validCount === 0}
                loading={importing}
                className="gap-1.5"
              >
                <Upload className="h-4 w-4" />
                Nhập {parseResult?.validCount ? `${parseResult.validCount} tiết hợp lệ` : "từ Excel"}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    >
      <div className="space-y-5">
        {/* Step 1: Configuration & Template Download */}
        <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-blue-950">
                <FileSpreadsheet className="h-4 w-4 text-blue-600" />
                Bước 1: Tải mẫu Excel chuẩn của hệ thống
              </div>
              <p className="text-xs text-blue-900/75">
                File mẫu gồm 3 sheet: <strong>Nhap_TKB</strong> (bảng nhập liệu có sẵn dòng mẫu),{" "}
                <strong>Huong_Dan</strong> và <strong>Danh_Muc_Tham_Khao</strong> (danh sách Lớp, Môn, Giáo viên, Phòng học đang hoạt động để copy tránh sai tên).
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={handleDownloadTemplate}
              loading={downloadingTemplate}
              className="shrink-0 gap-1.5 border-blue-300 bg-white text-blue-800 hover:bg-blue-100"
            >
              <Download className="h-4 w-4" />
              Tải mẫu Excel (.xlsx)
            </Button>
          </div>
        </div>

        {/* Step 2: Semester & Target Week */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="import-semester">Học kỳ áp dụng</Label>
            <select
              id="import-semester"
              value={semesterId}
              disabled={importing}
              onChange={(e) => {
                const nextSem = e.target.value;
                setSemesterId(nextSem);
                if (selectedFile) void runParse(selectedFile, nextSem, weekStart);
              }}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
            >
              <option value="">-- Chọn học kỳ --</option>
              {activeSemesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {itemLabel(s)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="import-week">Tuần bắt đầu (Thứ 2)</Label>
            <Input
              id="import-week"
              type="date"
              value={weekStart}
              disabled={importing}
              onChange={(e) => {
                if (!e.target.value) return;
                const normalized = normalizeWeekStartDateOnly(e.target.value);
                setWeekStart(normalized);
                if (selectedFile) void runParse(selectedFile, semesterId, normalized);
              }}
            />
          </div>
        </div>

        {/* Step 3: File Picker */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Bước 2: Chọn file Excel đã điền dữ liệu</Label>
            {selectedFile ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runParse(selectedFile, semesterId, weekStart)}
                  disabled={parsing || importing}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Kiểm tra lại
                </button>
                <button
                  type="button"
                  onClick={handleResetFile}
                  disabled={parsing || importing}
                  className="text-xs font-medium text-rose-600 hover:underline disabled:opacity-50"
                >
                  Chọn file khác
                </button>
              </div>
            ) : null}
          </div>

          <label
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors",
              selectedFile
                ? "border-emerald-300 bg-emerald-50/40"
                : "border-slate-300 bg-slate-50/60 hover:border-blue-400 hover:bg-blue-50/30",
              importing && "pointer-events-none opacity-60",
            )}
          >
            {parsing ? (
              <div className="flex items-center gap-2 text-sm font-medium text-blue-700">
                <Loader2 className="h-5 w-5 animate-spin" />
                Đang đọc và kiểm tra dữ liệu file Excel...
              </div>
            ) : selectedFile ? (
              <div className="space-y-1">
                <div className="flex items-center justify-center gap-2 text-sm font-semibold text-emerald-800">
                  <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                  {selectedFile.name}
                </div>
                <p className="text-xs text-muted-foreground">
                  Nhấn vào đây nếu muốn thay đổi file khác (.xlsx, .xls, .csv)
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <Upload className="mx-auto h-7 w-7 text-slate-400" />
                <div className="text-sm font-medium text-slate-700">
                  Nhấn để chọn file Excel thời khóa biểu (.xlsx, .xls, .csv)
                </div>
                <p className="text-xs text-muted-foreground">
                  Hệ thống sẽ tự kiểm tra lớp, môn, giáo viên, phòng học và xung đột trước khi lưu.
                </p>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              disabled={importing}
              onChange={(e) => handleFileSelected(e.target.files?.[0])}
            />
          </label>

          {parseError ? (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{parseError}</span>
            </div>
          ) : null}
        </div>

        {/* Progress Bar */}
        {importProgress ? (
          <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/70 p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-blue-900">
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                {importProgress.message}
              </span>
              <span>{Math.round((importProgress.current / importProgress.total) * 100)}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200/80">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-200"
                style={{ width: `${Math.round((importProgress.current / importProgress.total) * 100)}%` }}
              />
            </div>
          </div>
        ) : null}

        {/* Final Import Result Summary */}
        {importSummary ? (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Hoàn tất nhập thời khóa biểu tuần {weekStart}
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge tone="success">Thành công: {importSummary.succeeded} tiết</Badge>
              {importSummary.skippedDuplicates > 0 ? (
                <Badge tone="warning">Bỏ qua trùng lịch: {importSummary.skippedDuplicates}</Badge>
              ) : null}
              {importSummary.failed.length > 0 ? (
                <Badge tone="danger">Lỗi từ máy chủ: {importSummary.failed.length}</Badge>
              ) : null}
            </div>
            {importSummary.failed.length > 0 ? (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-rose-200 bg-white p-2.5 text-xs">
                {importSummary.failed.map((f, idx) => (
                  <div key={idx} className="flex items-start gap-1.5 text-rose-800">
                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                    <span>
                      <strong>Dòng {f.rowNumber}</strong> ({f.label}): {f.reason}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Step 4: Preview & Validation Table */}
        {parseResult && !importSummary ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFilterTab("all")}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                    filterTab === "all"
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200",
                  )}
                >
                  Tất cả ({parseResult.rows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterTab("valid")}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                    filterTab === "valid"
                      ? "bg-emerald-600 text-white"
                      : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
                  )}
                >
                  Hợp lệ ({parseResult.validCount})
                </button>
                {parseResult.duplicateCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setFilterTab("duplicate")}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                      filterTab === "duplicate"
                        ? "bg-amber-600 text-white"
                        : "bg-amber-50 text-amber-800 hover:bg-amber-100",
                    )}
                  >
                    Trùng lịch ({parseResult.duplicateCount})
                  </button>
                ) : null}
                {parseResult.errorCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setFilterTab("error")}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                      filterTab === "error"
                        ? "bg-rose-600 text-white"
                        : "bg-rose-50 text-rose-800 hover:bg-rose-100",
                    )}
                  >
                    Có lỗi ({parseResult.errorCount})
                  </button>
                ) : null}
              </div>
              <span className="text-xs text-muted-foreground">Sheet: {parseResult.sheetName}</span>
            </div>

            <div className="max-h-72 overflow-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700">
                  <tr>
                    <th className="px-2.5 py-2 font-semibold">Dòng</th>
                    <th className="px-2.5 py-2 font-semibold">Thứ / Tiết</th>
                    <th className="px-2.5 py-2 font-semibold">Lớp</th>
                    <th className="px-2.5 py-2 font-semibold">Môn học</th>
                    <th className="px-2.5 py-2 font-semibold">Giáo viên</th>
                    <th className="px-2.5 py-2 font-semibold">Phòng</th>
                    <th className="px-2.5 py-2 font-semibold">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-white">
                  {filteredRows.map((row) => {
                    const periodStr =
                      row.startPeriod && row.lastPeriod
                        ? row.startPeriod === row.lastPeriod
                          ? `T${row.startPeriod}`
                          : `T${row.startPeriod}-${row.lastPeriod}`
                        : row.rawStartPeriod || "—";
                    return (
                      <tr
                        key={row.rowNumber}
                        className={cn(
                          row.status === "error" && "bg-rose-50/50",
                          row.status === "duplicate" && "bg-amber-50/40",
                        )}
                      >
                        <td className="whitespace-nowrap px-2.5 py-2 font-mono text-slate-500">
                          {row.rowNumber}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 font-medium">
                          {row.dayOfWeek ? `Thứ ${row.dayOfWeek}` : row.rawDay || "—"} · {periodStr}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 font-medium">
                          {row.matchedClass ? itemLabel(row.matchedClass) : row.rawClass || "—"}
                        </td>
                        <td className="px-2.5 py-2">
                          {row.matchedSubject ? itemLabel(row.matchedSubject) : row.rawSubject || "—"}
                        </td>
                        <td className="px-2.5 py-2">
                          {row.matchedTeacher ? itemLabel(row.matchedTeacher) : row.rawTeacher || "—"}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2">
                          {row.matchedRoom ? itemLabel(row.matchedRoom) : row.rawRoom || "—"}
                        </td>
                        <td className="px-2.5 py-2">
                          {row.status === "valid" ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Hợp lệ
                              </span>
                              {row.warnings.map((w, i) => (
                                <div key={i} className="text-[11px] text-slate-500">
                                  {w}
                                </div>
                              ))}
                            </div>
                          ) : row.status === "duplicate" ? (
                            <div className="space-y-0.5 text-amber-800">
                              <span className="inline-flex items-center gap-1 font-semibold">
                                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                                Trùng lịch (sẽ bỏ qua)
                              </span>
                              {row.warnings.map((w, i) => (
                                <div key={i} className="text-[11px]">
                                  {w}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="space-y-0.5 text-rose-700">
                              {row.errors.map((e, i) => (
                                <div key={i} className="flex items-start gap-1">
                                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                  <span>{e}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
