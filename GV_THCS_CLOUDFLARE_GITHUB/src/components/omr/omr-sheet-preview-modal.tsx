"use client";

import { Download, FileCheck2, Loader2, Printer, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge, Button, Modal } from "@/components/ui";
import {
  downloadAnswerSheetPng,
  generateSimulatedStudentAnswers,
  printAnswerSheetPdf,
  renderAnswerSheetCanvas,
} from "@/lib/omr/sheet-generator";
import { OMR_TEMPLATES } from "@/lib/omr/templates";
import type { OmrExam } from "@/lib/omr/types";

type OmrSheetPreviewModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exam: OmrExam | null;
  examCode: string;
};

export function OmrSheetPreviewModal({
  open,
  onOpenChange,
  exam,
  examCode,
}: OmrSheetPreviewModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [rendering, setRendering] = useState(false);
  const [exporting, setExporting] = useState(false);

  const selectedCodeObj = exam?.examCodes.find((c) => c.code === examCode) ?? exam?.examCodes[0];
  const effectiveCode = selectedCodeObj?.code || examCode || "101";

  useEffect(() => {
    if (!open || !exam) {
      setPreviewUrl("");
      return;
    }

    let cancelled = false;
    setRendering(true);
    renderAnswerSheetCanvas({
      examId: exam.id,
      examTitle: exam.title,
      subjectName: exam.subjectName,
      examCode: effectiveCode,
      templateId: exam.templateId,
      className: exam.className,
    })
      .then((canvas) => {
        if (!cancelled) {
          setPreviewUrl(canvas.toDataURL("image/png"));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : "Không thể tạo bản xem trước phiếu.");
        }
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, exam, effectiveCode]);

  if (!exam) return null;

  const template = OMR_TEMPLATES[exam.templateId];

  const handlePrintPdf = async () => {
    setExporting(true);
    try {
      await printAnswerSheetPdf({
        examId: exam.id,
        examTitle: exam.title,
        subjectName: exam.subjectName,
        examCode: effectiveCode,
        templateId: exam.templateId,
        className: exam.className,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể mở cửa sổ in.");
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadPng = async () => {
    setExporting(true);
    try {
      await downloadAnswerSheetPng({
        examId: exam.id,
        examTitle: exam.title,
        subjectName: exam.subjectName,
        examCode: effectiveCode,
        templateId: exam.templateId,
        className: exam.className,
      });
      toast.success("Đã tải file mẫu phiếu trắc nghiệm (PNG độ phân giải cao).");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể tải ảnh phiếu.");
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadSimulatedSheet = async () => {
    setExporting(true);
    try {
      const simulated = generateSimulatedStudentAnswers(
        template.questionCount,
        selectedCodeObj?.answers,
      );
      await downloadAnswerSheetPng(
        {
          examId: exam.id,
          examTitle: exam.title,
          subjectName: exam.subjectName,
          examCode: effectiveCode,
          templateId: exam.templateId,
          className: exam.className || "8A1",
          simulatedAnswers: simulated,
          simulatedSbd: "0125",
          simulatedExamCode: effectiveCode,
          simulatedStudentName: "Nguyễn Văn Mẫu (Test)",
        },
        "Phieu_To_Thu",
      );
      toast.success("Đã tải ảnh phiếu tô thử. Bạn có thể mở tab Quét chấm bài -> Tải ảnh để test!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể tạo phiếu tô thử.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Xuất mẫu phiếu làm bài trắc nghiệm"
      description={`${exam.subjectName} • Mã đề ${effectiveCode} • ${template.label} (Chuẩn A4 có khung tô SBD 4 số, Mã đề 3 số & QR)`}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleDownloadSimulatedSheet}
            disabled={exporting || rendering}
          >
            <Sparkles className="h-4 w-4" />
            Tải phiếu tô mẫu (để test quét)
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleDownloadPng}
              disabled={exporting || rendering}
            >
              <Download className="h-4 w-4" />
              Tải ảnh PNG (in/chèn Word)
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handlePrintPdf}
              loading={exporting}
              disabled={rendering}
            >
              <Printer className="h-4 w-4" />
              In phiếu / Lưu PDF (A4)
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
          <FileCheck2 className="h-4 w-4 shrink-0 text-blue-600" />
          <span>
            Phiếu đã tích hợp sẵn <strong>6 ô vuông đen định vị (4 góc + 2 neo giữa chống lệch khi giấy cong)</strong> và <strong>mã QR nhận diện mã đề {effectiveCode}</strong>.
            Khi in khổ giấy A4, giữ tỷ lệ <strong>100% (Fit to page)</strong> để camera chấm chính xác nhất.
          </span>
        </div>

        <div className="flex items-center justify-center rounded-2xl border border-border bg-slate-100/80 p-4">
          {rendering ? (
            <div className="flex h-[520px] flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
              <Loader2 className="h-7 w-7 animate-spin text-primary" />
              Đang dựng mẫu phiếu trắc nghiệm chuẩn A4...
            </div>
          ) : previewUrl ? (
            <div className="relative max-h-[60vh] overflow-auto rounded-xl bg-white shadow-lg ring-1 ring-slate-200">
              <img
                src={previewUrl}
                alt={`Mẫu phiếu ${template.label} - Mã đề ${effectiveCode}`}
                className="mx-auto max-h-[58vh] w-auto object-contain"
              />
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <Badge tone="info">{template.label}</Badge>
            <Badge tone="neutral">Môn: {exam.subjectName}</Badge>
            <Badge tone="success">Mã đề: {effectiveCode}</Badge>
          </div>
          <span>Độ phân giải xuất: 1240 × 1754 px (Chuẩn A4)</span>
        </div>
      </div>
    </Modal>
  );
}
