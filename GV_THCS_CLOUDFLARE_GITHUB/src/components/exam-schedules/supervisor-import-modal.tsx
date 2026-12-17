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
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type {
  ExamRoom,
  ExamSession,
  ExamSlot,
  ExamSubject,
  ExamSupervisorAssignment,
} from "@school/shared";

import { Badge, Button, Label, Modal } from "@/components/ui";
import {
  downloadExamSupervisorImportTemplate,
  formatTeacherDisplay,
  parseExamSupervisorImportFile,
  type ExamSupervisorParseResult,
  type ParsedSupervisorRoomRow,
  type SupervisorTeacherOption,
} from "@/lib/exports/exam-supervisor-import-excel";
import {
  assignExamSupervisorManual,
  deleteExamSupervisorAssignment,
  firebaseErrorMessage,
} from "@/lib/firebase/callables";
import { cn } from "@/lib/utils";

type ExamSupervisorImportModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: ExamSession | null;
  slots: ExamSlot[];
  subjects: ExamSubject[];
  rooms: ExamRoom[];
  supervisors: ExamSupervisorAssignment[];
  teachers: SupervisorTeacherOption[];
};

type FilterTab = "all" | "valid" | "unchanged" | "error";

type ImportResultSummary = {
  succeeded: number;
  failed: Array<{ rowLabel: string; roomLabel: string; reason: string }>;
  skippedUnchanged: number;
};

export function ExamSupervisorImportModal({
  open,
  onOpenChange,
  session,
  slots,
  subjects,
  rooms,
  supervisors,
  teachers,
}: ExamSupervisorImportModalProps) {
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [replaceAllBeforeImport, setReplaceAllBeforeImport] = useState(false);
  const [allowClearEmptyRooms, setAllowClearEmptyRooms] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState("");
  const [parseResult, setParseResult] = useState<ExamSupervisorParseResult | null>(null);
  const [filterTab, setFilterTab] = useState<FilterTab>("all");

  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    current: number;
    total: number;
    message: string;
  } | null>(null);
  const [importSummary, setImportSummary] = useState<ImportResultSummary | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const sessionLocked = session?.status === "locked" || session?.status === "completed";

  useEffect(() => {
    if (open) {
      setParseError("");
      setImportSummary(null);
    }
  }, [open]);

  async function runParse(
    file: File,
    opts?: { replaceAll?: boolean; allowClearEmpty?: boolean },
  ) {
    setParsing(true);
    setParseError("");
    setImportSummary(null);
    try {
      const result = await parseExamSupervisorImportFile(file, {
        session,
        slots,
        subjects,
        rooms,
        supervisors,
        teachers,
        replaceAllBeforeImport: opts?.replaceAll ?? replaceAllBeforeImport,
        allowClearEmptyRooms: opts?.allowClearEmpty ?? allowClearEmptyRooms,
      });

      if (result.rows.length === 0) {
        setParseResult(null);
        setParseError(`Sheet "${result.sheetName}" không có dòng dữ liệu phòng thi nào để nhập.`);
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
    if (!session) return;
    if (rooms.length === 0) {
      toast.error("Cần chia phòng thi trước khi tải file mẫu phân công giám thị.");
      return;
    }
    setDownloadingTemplate(true);
    try {
      await downloadExamSupervisorImportTemplate({
        session,
        slots,
        subjects,
        rooms,
        supervisors,
        teachers,
      });
      toast.success("Đã tải file mẫu nhập phân công giám thị (.xlsx).");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể tạo file mẫu Excel.");
    } finally {
      setDownloadingTemplate(false);
    }
  }

  function handleFileSelected(file: File | null | undefined) {
    if (!file) return;
    setSelectedFile(file);
    void runParse(file);
  }

  function handleResetFile() {
    setSelectedFile(null);
    setParseResult(null);
    setParseError("");
    setImportSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleConfirmImport() {
    if (!session?.id || !parseResult) return;
    if (sessionLocked) {
      toast.error("Đợt kiểm tra đã khóa hoặc kết thúc, không thể nhập giám thị.");
      return;
    }

    const validRows = parseResult.rows.filter((r) => r.status === "valid" && r.matchedRoom);
    if (validRows.length === 0) {
      toast.error("Không có dòng hợp lệ nào để nhập.");
      return;
    }

    setImporting(true);
    setImportSummary(null);

    const sessionId = session.id;
    const failed: ImportResultSummary["failed"] = [];
    let succeeded = 0;

    try {
      // Phase 1: Pre-clear rooms if needed to prevent same-slot swap conflicts or when user chose replaceAll
      const activeSups = supervisors.filter((s) => s.isActive !== false);
      const validRoomIds = new Set(validRows.map((r) => r.matchedRoom!.id));

      // Group existing assignments by examRoomId
      const existingByRoom = new Map<string, ExamSupervisorAssignment[]>();
      for (const sup of activeSups) {
        const list = existingByRoom.get(sup.examRoomId) || [];
        list.push(sup);
        existingByRoom.set(sup.examRoomId, list);
      }

      const roomsToPreClear = new Set<string>();
      const individualDutiesToDelete: ExamSupervisorAssignment[] = [];

      if (replaceAllBeforeImport) {
        // Clear all existing unlocked duties in the session
        for (const [roomId, duties] of existingByRoom.entries()) {
          if (duties.some((d) => d.payrollRecorded)) {
            duties.filter((d) => !d.payrollRecorded).forEach((d) => individualDutiesToDelete.push(d));
          } else {
            roomsToPreClear.add(roomId);
          }
        }
      } else {
        // Detect any swap/overlap: an incoming teacher for room A is currently in room B (same slot)
        // where room B is also in validRoomIds. Clear room B first so assignExamSupervisorManual won't reject A.
        for (const row of validRows) {
          const room = row.matchedRoom!;
          const incomingTeacherIds = [
            row.chiefTeacher?.id,
            row.assistantTeacher?.id,
            row.hallTeacher?.id,
          ].filter(Boolean) as string[];

          for (const sup of activeSups) {
            if (
              sup.slotId === room.slotId &&
              sup.examRoomId !== room.id &&
              incomingTeacherIds.includes(sup.teacherId) &&
              validRoomIds.has(sup.examRoomId) &&
              !sup.payrollRecorded
            ) {
              roomsToPreClear.add(sup.examRoomId);
            }
          }
        }
      }

      const preClearRoomList = [...roomsToPreClear];
      const totalSteps = preClearRoomList.length + individualDutiesToDelete.length + validRows.length;
      let doneSteps = 0;

      for (const roomId of preClearRoomList) {
        doneSteps += 1;
        const rInfo = rooms.find((r) => r.id === roomId);
        setImportProgress({
          current: doneSteps,
          total: totalSteps,
          message: `Đang dọn phân công cũ phòng ${rInfo?.roomCode || roomId} để tránh trùng ca...`,
        });
        try {
          await assignExamSupervisorManual({ sessionId, examRoomId: roomId });
        } catch (err) {
          console.warn("Pre-clear room warning:", roomId, err);
        }
      }

      for (const duty of individualDutiesToDelete) {
        doneSteps += 1;
        setImportProgress({
          current: doneSteps,
          total: totalSteps,
          message: `Đang xóa lượt cũ của ${duty.teacherName}...`,
        });
        try {
          await deleteExamSupervisorAssignment({ sessionId, assignmentId: duty.id });
        } catch (err) {
          console.warn("Pre-delete duty warning:", duty.id, err);
        }
      }

      // Phase 2: Apply each valid room assignment (sequentially to keep progress accurate and guarantee no race)
      for (const row of validRows) {
        const room = row.matchedRoom!;
        doneSteps += 1;
        setImportProgress({
          current: doneSteps,
          total: totalSteps,
          message: `Đang nhập (${doneSteps}/${totalSteps}): Phòng ${room.roomCode} (${room.physicalRoomName}) · ${row.rawDate} ${row.rawShift}`,
        });

        try {
          await assignExamSupervisorManual({
            sessionId,
            examRoomId: room.id,
            chiefTeacherId: row.chiefTeacher?.id || undefined,
            assistantTeacherId: row.assistantTeacher?.id || undefined,
            hallTeacherId: row.hallTeacher?.id || undefined,
          });
          succeeded += 1;
        } catch (err) {
          failed.push({
            rowLabel: `Dòng ${row.rowNumbers.join(", ")}`,
            roomLabel: `${room.roomCode} (${room.physicalRoomName})`,
            reason: firebaseErrorMessage(err),
          });
        }
      }

      const summary: ImportResultSummary = {
        succeeded,
        failed,
        skippedUnchanged: parseResult.unchangedCount,
      };
      setImportSummary(summary);

      if (succeeded > 0) {
        toast.success(
          `Đã nhập phân công giám thị cho ${succeeded}/${validRows.length} phòng thi.${
            failed.length > 0 ? ` (${failed.length} phòng lỗi)` : ""
          }`,
        );
      } else {
        toast.error("Không nhập được phòng thi nào. Vui lòng kiểm tra chi tiết lỗi.");
      }
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  }

  const filteredRows: ParsedSupervisorRoomRow[] = useMemo(() => {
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
      title="Nhập Phân Công Giám Thị Từ Excel"
      description="Tải file mẫu đã điền sẵn danh sách phòng thi của đợt kiểm tra, nhập tên hoặc mã giáo viên rồi tải lên để áp dụng hàng loạt."
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-muted-foreground">
            {parseResult && !importSummary ? (
              <span>
                Sẽ cập nhật <strong className="text-emerald-700">{parseResult.validCount}</strong> phòng hợp lệ
                {parseResult.unchangedCount > 0 ? ` · bỏ qua ${parseResult.unchangedCount} phòng không đổi/trống` : ""}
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
                disabled={importing || parsing || sessionLocked || !parseResult || parseResult.validCount === 0}
                loading={importing}
                className="gap-1.5"
              >
                <Upload className="h-4 w-4" />
                Nhập {parseResult?.validCount ? `${parseResult.validCount} phòng hợp lệ` : "từ Excel"}
              </Button>
            ) : null}
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {sessionLocked ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>Đợt kiểm tra đã khóa hoặc đã kết thúc, không thể thay đổi phân công giám thị.</span>
          </div>
        ) : null}

        {rooms.length === 0 ? (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>Chưa có phòng thi nào trong đợt kiểm tra này. Hãy chia phòng thi ở Tab 2 trước khi nhập giám thị từ Excel.</span>
          </div>
        ) : null}

        {/* Step 1: Download Template */}
        <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-blue-950">
                <FileSpreadsheet className="h-4 w-4 text-blue-600" />
                Bước 1: Tải mẫu Excel chuẩn (đã điền sẵn {rooms.length} phòng thi)
              </div>
              <p className="text-xs text-blue-900/75">
                File mẫu gồm 3 sheet: <strong>Phan_Cong_Giam_Thi</strong> (điền GT1, GT2, Hành lang cho từng phòng),{" "}
                <strong>Danh_Sach_Giao_Vien</strong> (danh sách GV đang hoạt động để copy tránh sai tên) và{" "}
                <strong>Huong_Dan</strong>. Hệ thống cũng đọc được trực tiếp sheet <strong>Phan_Cong_Giam_Thi</strong>{" "}
                từ file <em>Excel Tổng Hợp</em> đã xuất ra.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={handleDownloadTemplate}
              loading={downloadingTemplate}
              disabled={rooms.length === 0}
              className="shrink-0 gap-1.5 border-blue-300 bg-white text-blue-800 hover:bg-blue-100"
            >
              <Download className="h-4 w-4" />
              Tải mẫu Excel (.xlsx)
            </Button>
          </div>
        </div>

        {/* Options */}
        <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-border bg-muted/25 p-3.5 text-xs sm:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary"
              checked={replaceAllBeforeImport}
              disabled={importing}
              onChange={(e) => {
                const next = e.target.checked;
                setReplaceAllBeforeImport(next);
                if (selectedFile) void runParse(selectedFile, { replaceAll: next });
              }}
            />
            <span>
              <strong className="block text-foreground">Xóa toàn bộ phân công cũ trước khi nhập</strong>
              <span className="text-muted-foreground">
                Xóa các lượt chưa chốt lương trước khi áp dụng file Excel mới (giúp tránh vướng phân công cũ).
              </span>
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary"
              checked={allowClearEmptyRooms}
              disabled={importing}
              onChange={(e) => {
                const next = e.target.checked;
                setAllowClearEmptyRooms(next);
                if (selectedFile) void runParse(selectedFile, { allowClearEmpty: next });
              }}
            />
            <span>
              <strong className="block text-foreground">Cho phép xóa giám thị nếu để trống cả 3 cột</strong>
              <span className="text-muted-foreground">
                Nếu không bật, các dòng để trống cả GT1/GT2/Hành lang sẽ được bỏ qua an toàn.
              </span>
            </span>
          </label>
        </div>

        {/* Step 2: File Picker */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Bước 2: Chọn file Excel đã điền phân công giám thị</Label>
            {selectedFile ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void runParse(selectedFile)}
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
              (importing || rooms.length === 0) && "pointer-events-none opacity-60",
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
                  Nhấn vào đây để chọn file khác (.xlsx, .xls, .csv)
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <Upload className="mx-auto h-7 w-7 text-slate-400" />
                <div className="text-sm font-medium text-slate-700">
                  Nhấn để chọn file Excel phân công giám thị (.xlsx, .xls, .csv)
                </div>
                <p className="text-xs text-muted-foreground">
                  Hệ thống sẽ tự đối chiếu phòng thi, giáo viên, kiểm tra trùng ca và phòng đã chốt lương trước khi lưu.
                </p>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              disabled={importing || rooms.length === 0}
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
                style={{
                  width: `${Math.round((importProgress.current / importProgress.total) * 100)}%`,
                }}
              />
            </div>
          </div>
        ) : null}

        {/* Final Import Result Summary */}
        {importSummary ? (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Hoàn tất nhập phân công giám thị
            </div>
            <div className="flex flex-wrap gap-3 text-xs">
              <Badge tone="success">Thành công: {importSummary.succeeded} phòng</Badge>
              {importSummary.skippedUnchanged > 0 ? (
                <Badge tone="neutral">Không đổi / bỏ qua: {importSummary.skippedUnchanged} phòng</Badge>
              ) : null}
              {importSummary.failed.length > 0 ? (
                <Badge tone="danger">Lỗi từ hệ thống: {importSummary.failed.length} phòng</Badge>
              ) : null}
            </div>
            {importSummary.failed.length > 0 ? (
              <div className="max-h-40 overflow-y-auto rounded-lg border border-rose-200 bg-white p-2.5 text-xs">
                <p className="mb-1.5 font-semibold text-rose-800">Chi tiết các phòng không thể lưu:</p>
                <ul className="space-y-1 text-rose-700">
                  {importSummary.failed.map((f, idx) => (
                    <li key={`${f.roomLabel}-${idx}`}>
                      <strong>{f.rowLabel}</strong> ({f.roomLabel}): {f.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Preview Table */}
        {parseResult && !importSummary ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-muted-foreground">
                Sheet: <strong className="text-foreground">{parseResult.sheetName}</strong> • Định dạng:{" "}
                <strong className="text-foreground">
                  {parseResult.format === "by_room" ? "Theo từng phòng (mẫu chuẩn)" : "Theo từng lượt giám thị"}
                </strong>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "all", label: `Tất cả (${parseResult.rows.length})` },
                    { key: "valid", label: `Hợp lệ (${parseResult.validCount})` },
                    { key: "unchanged", label: `Không đổi (${parseResult.unchangedCount})` },
                    { key: "error", label: `Lỗi (${parseResult.errorCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilterTab(tab.key)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-xs font-semibold transition",
                      filterTab === tab.key
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-72 overflow-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-border bg-muted/85 text-[11px] font-semibold uppercase text-muted-foreground backdrop-blur">
                  <tr>
                    <th className="p-2.5">Dòng</th>
                    <th className="p-2.5">Ngày / Ca</th>
                    <th className="p-2.5">Phòng thi</th>
                    <th className="p-2.5">Giám thị 1</th>
                    <th className="p-2.5">Giám thị 2</th>
                    <th className="p-2.5">Hành lang</th>
                    <th className="p-2.5">Kiểm tra</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-muted-foreground">
                        Không có dòng nào trong mục lọc này.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row, idx) => (
                      <tr
                        key={`${row.rowNumbers.join("-")}-${idx}`}
                        className={cn(
                          row.status === "error" && "bg-rose-50/60",
                          row.status === "unchanged" && "bg-slate-50/60 text-muted-foreground",
                        )}
                      >
                        <td className="p-2.5 font-mono text-[11px]">{row.rowNumbers.join(", ")}</td>
                        <td className="p-2.5 whitespace-nowrap">
                          <div className="font-medium text-foreground">{row.rawDate || "—"}</div>
                          <div className="text-[11px] text-muted-foreground">{row.rawShift || "—"}</div>
                        </td>
                        <td className="p-2.5">
                          <div className="font-semibold text-foreground">
                            {row.matchedRoom ? row.matchedRoom.roomCode : row.rawRoomCode || "—"}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {row.matchedRoom ? row.matchedRoom.physicalRoomName : row.rawPhysicalRoom || "—"}
                          </div>
                        </td>
                        <td className="p-2.5">
                          {row.chiefTeacher ? (
                            <span className="font-medium text-foreground">
                              {formatTeacherDisplay(row.chiefTeacher)}
                            </span>
                          ) : row.rawChief ? (
                            <span className="text-rose-600">{row.rawChief}</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="p-2.5">
                          {row.assistantTeacher ? (
                            <span className="font-medium text-foreground">
                              {formatTeacherDisplay(row.assistantTeacher)}
                            </span>
                          ) : row.rawAssistant ? (
                            <span className="text-rose-600">{row.rawAssistant}</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="p-2.5">
                          {row.hallTeacher ? (
                            <span className="font-medium text-foreground">
                              {formatTeacherDisplay(row.hallTeacher)}
                            </span>
                          ) : row.rawHall ? (
                            <span className="text-rose-600">{row.rawHall}</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="p-2.5 max-w-[240px]">
                          {row.status === "valid" ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              Hợp lệ
                            </span>
                          ) : row.status === "unchanged" ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                                Không đổi
                              </span>
                              {row.warnings.map((w, i) => (
                                <p key={i} className="text-[11px] text-muted-foreground">
                                  {w}
                                </p>
                              ))}
                            </div>
                          ) : (
                            <div className="space-y-0.5 text-rose-700">
                              <span className="inline-flex items-center gap-1 font-semibold">
                                <XCircle className="h-3.5 w-3.5 shrink-0" />
                                Lỗi
                              </span>
                              {row.errors.map((e, i) => (
                                <p key={i} className="text-[11px] leading-snug">
                                  • {e}
                                </p>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
