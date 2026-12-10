"use client";

import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  FlipHorizontal2,
  Focus,
  ImageUp,
  RotateCcw,
  Save,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Badge, Button, Card, Input, Label } from "@/components/ui";
import {
  detectFiducialCorners,
  recalculateGradingDetails,
  scanAndGradeSheet,
  type AlignmentStatus,
  type OmrScanOutput,
  type QuadCorners,
} from "@/lib/omr/omr-engine";
import {
  generateSimulatedStudentAnswers,
  renderAnswerSheetCanvas,
} from "@/lib/omr/sheet-generator";
import { extractSbdFromStudentCode } from "@/lib/omr/storage";
import {
  ANSWER_CHOICES,
  type AnswerChoice,
  type OmrExam,
  type OmrGradedResult,
  type QuestionScanDetail,
} from "@/lib/omr/types";

export type OmrStudentRef = {
  id: string;
  studentCode: string;
  fullName: string;
  className: string;
};

type OmrCameraScannerProps = {
  exam: OmrExam;
  selectedExamCode: string;
  onSelectExamCode: (code: string) => void;
  onSaveResult: (result: OmrGradedResult) => void;
  students?: OmrStudentRef[];
};

function matchStudentBySbd(
  sbd: string,
  students: OmrStudentRef[],
  preferredClass?: string,
): OmrStudentRef | null {
  const targetSbd = extractSbdFromStudentCode(sbd);
  if (!targetSbd) return null;
  const numVal = Number.parseInt(targetSbd, 10);
  const pref = (preferredClass || "").trim().toLowerCase();

  // Prioritize students in the exam's class
  const ordered = pref
    ? [
        ...students.filter((s) => s.className.trim().toLowerCase() === pref),
        ...students.filter((s) => s.className.trim().toLowerCase() !== pref),
      ]
    : students;

  // 1. Exact HSXXXX -> XXXX match (primary rule: HS0125 -> 0125)
  const byHsSbd = ordered.find((s) => extractSbdFromStudentCode(s.studentCode) === targetSbd);
  if (byHsSbd) return byHsSbd;

  // 2. Numeric match fallback (e.g. "0012" === "12")
  if (!Number.isNaN(numVal)) {
    const byNum = ordered.find((s) => {
      const sSbd = extractSbdFromStudentCode(s.studentCode);
      return sSbd.length > 0 && Number.parseInt(sSbd, 10) === numVal;
    });
    if (byNum) return byNum;
  }

  return null;
}

function matchExamCode(
  detectedCode: string,
  examCodes: OmrExam["examCodes"],
): OmrExam["examCodes"][number] | null {
  const clean = detectedCode.replace(/\?/g, "").trim();
  if (!clean) return null;
  const exact = examCodes.find((ec) => ec.code.trim().toLowerCase() === clean.toLowerCase());
  if (exact) return exact;

  const num = Number.parseInt(clean.replace(/\D/g, ""), 10);
  if (!Number.isNaN(num)) {
    return (
      examCodes.find((ec) => {
        const d = ec.code.replace(/\D/g, "");
        return d.length > 0 && Number.parseInt(d, 10) === num;
      }) ?? null
    );
  }
  return null;
}

type CameraState = "idle" | "starting" | "active" | "error";

export function OmrCameraScanner({
  exam,
  selectedExamCode,
  onSelectExamCode,
  onSaveResult,
  students = [],
}: OmrCameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stableLockCountRef = useRef<number>(0);
  const lastCapturedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastManualCornersRef = useRef<QuadCorners | null>(null);

  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [cameraError, setCameraError] = useState("");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [autoCapture, setAutoCapture] = useState(true);
  const [requireFullSbd, setRequireFullSbd] = useState(true);
  const [lockedAnchorCount, setLockedAnchorCount] = useState<0 | 4 | 6>(0);
  const [alignmentStatus, setAlignmentStatus] = useState<AlignmentStatus>("searching");
  const [alignmentMessage, setAlignmentMessage] = useState(
    "Đưa đầy đủ 4 góc ô vuông đen của phiếu vào khung hình",
  );
  const lastStraightCornersRef = useRef<QuadCorners | null>(null);

  // Grading review state
  const [sensitivity, setSensitivity] = useState(0.5);
  const [scanResult, setScanResult] = useState<OmrScanOutput | null>(null);
  const [editedDetails, setEditedDetails] = useState<QuestionScanDetail[]>([]);
  const [studentName, setStudentName] = useState("");
  const [studentCode, setStudentCode] = useState("");
  const [className, setClassName] = useState(exam.className || "");
  const [matchedStudentLabel, setMatchedStudentLabel] = useState("");

  useEffect(() => {
    setClassName(exam.className || "");
  }, [exam.className]);

  const activeCodeObj = useMemo(
    () => exam.examCodes.find((c) => c.code === selectedExamCode) ?? exam.examCodes[0],
    [exam.examCodes, selectedExamCode],
  );

  const activeAnswerKey = useMemo(
    () => activeCodeObj?.answers ?? {},
    [activeCodeObj],
  );

  const effectiveExamCode = activeCodeObj?.code ?? selectedExamCode ?? "";

  const stopCamera = useCallback(() => {
    if (detectTimerRef.current != null) {
      window.clearInterval(detectTimerRef.current);
      detectTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    stableLockCountRef.current = 0;
    lastStraightCornersRef.current = null;
    setLockedAnchorCount(0);
    setAlignmentStatus("searching");
    setAlignmentMessage("Đưa đầy đủ 4 góc ô vuông đen của phiếu vào khung hình");
    setCameraState("idle");
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const processCanvasForGrading = useCallback(
    (sourceCanvas: HTMLCanvasElement, manualCorners: QuadCorners | null = null, sens = sensitivity) => {
      lastCapturedCanvasRef.current = sourceCanvas;
      lastManualCornersRef.current = manualCorners;

      // Run initial scan with current key (also reads QR if present)
      let output = scanAndGradeSheet({
        source: sourceCanvas,
        templateId: exam.templateId,
        answerKey: activeAnswerKey,
        maxScore: exam.maxScore,
        sensitivity: sens,
        manualCorners,
      });

      // Auto-switch exam code from bubbled Mã đề (3 digits) OR QR code
      const rawDetectedCode = output.detectedExamCode || output.detectedQr?.c || "";
      if (output.success && rawDetectedCode) {
        const matchedCode = matchExamCode(rawDetectedCode, exam.examCodes);
        if (matchedCode && matchedCode.code !== effectiveExamCode) {
          onSelectExamCode(matchedCode.code);
          output = scanAndGradeSheet({
            source: sourceCanvas,
            templateId: exam.templateId,
            answerKey: matchedCode.answers,
            maxScore: exam.maxScore,
            sensitivity: sens,
            manualCorners: output.corners,
          });
          toast.info(`Tự động nhận diện Mã đề ${matchedCode.code}`);
        }
      }

      if (!output.success) {
        toast.error(output.error || "Không thể chấm phiếu từ ảnh này.");
        return;
      }

      // Auto-fill SBD & match student from school roster (HSXXXX -> XXXX)
      if (output.detectedSbd) {
        const cleanSbd = output.detectedSbd.replace(/\?/g, "");
        const matched = matchStudentBySbd(cleanSbd, students, exam.className);
        if (matched) {
          setStudentCode(matched.studentCode);
          setStudentName(matched.fullName);
          setClassName(matched.className || exam.className || "");
          setMatchedStudentLabel(
            `${matched.fullName} (${matched.studentCode} • Lớp ${matched.className || "—"})`,
          );
        } else {
          setStudentCode(output.detectedSbd);
          setMatchedStudentLabel("");
        }
      } else {
        setMatchedStudentLabel("");
      }

      setScanResult(output);
      setEditedDetails(output.details);
      stopCamera();

      if (output.usedFallbackFrame) {
        toast.warning(
          "Không bắt rõ đủ 4 ô vuông góc — hệ thống đã chấm theo khung căn giữa. Bạn có thể kiểm tra và chạm sửa câu nếu cần.",
        );
      } else {
        const sbdNote = output.detectedSbd ? ` • SBD: ${output.detectedSbd}` : "";
        toast.success(
          `Đã chấm xong! Điểm: ${output.score}/${output.maxScore} (${output.correctCount}/${output.totalQuestions} câu đúng${sbdNote})`,
        );
      }
    },
    [
      activeAnswerKey,
      effectiveExamCode,
      exam.className,
      exam.examCodes,
      exam.maxScore,
      exam.templateId,
      onSelectExamCode,
      sensitivity,
      stopCamera,
      students,
    ],
  );

  const captureFromVideo = useCallback(
    (lockedCorners: QuadCorners | null = null) => {
      const video = videoRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) return;
      const snap = document.createElement("canvas");
      snap.width = video.videoWidth;
      snap.height = video.videoHeight;
      const ctx = snap.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, snap.width, snap.height);
      processCanvasForGrading(snap, lockedCorners);
    },
    [processCanvasForGrading],
  );

  const startCamera = useCallback(
    async (mode: "environment" | "user" = facingMode) => {
      stopCamera();
      setScanResult(null);
      setCameraError("");
      setCameraState("starting");

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState("error");
        setCameraError("Trình duyệt không hỗ trợ mở camera. Bạn vẫn có thể dùng nút Tải ảnh phiếu.");
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraState("active");

        // Real-time fiducial detection loop (~4.5 fps)
        detectTimerRef.current = window.setInterval(() => {
          const video = videoRef.current;
          const overlay = overlayRef.current;
          if (!video || !overlay || video.readyState < 2 || !video.videoWidth) return;

          if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
            overlay.width = video.videoWidth;
            overlay.height = video.videoHeight;
          }
          const oCtx = overlay.getContext("2d");
          if (!oCtx) return;
          oCtx.clearRect(0, 0, overlay.width, overlay.height);

          const det = detectFiducialCorners(video);
          setAlignmentStatus(det.alignmentStatus);
          setAlignmentMessage(det.alignmentMessage);

          if (det.found && det.corners) {
            setLockedAnchorCount(det.anchorCount);

            // Draw green polygon if strictly straight & ready, amber if tilted/too far/clipped
            const isReady = det.isStraight;
            const strokeColor = isReady ? "#10b981" : "#f59e0b";
            const fillColor = isReady ? "rgba(16, 185, 129, 0.12)" : "rgba(245, 158, 11, 0.10)";

            const { tl, tr, br, bl, ml, mr } = det.corners;
            oCtx.strokeStyle = strokeColor;
            oCtx.lineWidth = Math.max(4, overlay.width * 0.005);
            oCtx.fillStyle = fillColor;
            oCtx.beginPath();
            oCtx.moveTo(tl.x, tl.y);
            oCtx.lineTo(tr.x, tr.y);
            if (mr) oCtx.lineTo(mr.x, mr.y);
            oCtx.lineTo(br.x, br.y);
            oCtx.lineTo(bl.x, bl.y);
            if (ml) oCtx.lineTo(ml.x, ml.y);
            oCtx.closePath();
            oCtx.fill();
            oCtx.stroke();

            if (ml && mr) {
              oCtx.beginPath();
              oCtx.moveTo(ml.x, ml.y);
              oCtx.lineTo(mr.x, mr.y);
              oCtx.stroke();
            }

            oCtx.fillStyle = strokeColor;
            const pts = ml && mr ? [tl, tr, mr, br, bl, ml] : [tl, tr, br, bl];
            for (const pt of pts) {
              oCtx.beginPath();
              oCtx.arc(pt.x, pt.y, Math.max(8, overlay.width * 0.01), 0, Math.PI * 2);
              oCtx.fill();
            }

            if (isReady) {
              lastStraightCornersRef.current = det.corners;
              stableLockCountRef.current += 1;

              // Only auto-capture once 4 corners are straight & steady for 3 frames AND full info is readable
              if (autoCapture && stableLockCountRef.current >= 3) {
                const snap = document.createElement("canvas");
                snap.width = video.videoWidth;
                snap.height = video.videoHeight;
                const sCtx = snap.getContext("2d");
                if (sCtx) {
                  sCtx.drawImage(video, 0, 0, snap.width, snap.height);
                  const preCheck = scanAndGradeSheet({
                    source: snap,
                    templateId: exam.templateId,
                    answerKey: activeAnswerKey,
                    maxScore: exam.maxScore,
                    sensitivity,
                    manualCorners: det.corners,
                  });

                  const hasFullSbd = /^\d{4}$/.test(preCheck.detectedSbd);
                  const hasAnyAnswer = preCheck.details.some(
                    (d) => d.detected !== null || d.detectedChoices.length > 0,
                  );

                  if (!requireFullSbd || (hasFullSbd && hasAnyAnswer)) {
                    stableLockCountRef.current = 0;
                    processCanvasForGrading(snap, det.corners);
                  } else if (!hasFullSbd) {
                    setAlignmentMessage(
                      "4 góc đã thẳng — giữ yên để camera đọc đủ 4 chữ số SBD...",
                    );
                  } else {
                    setAlignmentMessage(
                      "4 góc đã thẳng — đang đọc đầy đủ thông tin đáp án...",
                    );
                  }
                }
              }
            } else {
              lastStraightCornersRef.current = null;
              stableLockCountRef.current = 0;
            }
          } else {
            lastStraightCornersRef.current = null;
            stableLockCountRef.current = 0;
            setLockedAnchorCount(0);
          }
        }, 240);
      } catch (err) {
        setCameraState("error");
        const msg =
          err instanceof Error && err.name === "NotAllowedError"
            ? "Bạn chưa cấp quyền Camera cho trình duyệt. Vui lòng bật quyền Camera hoặc tải ảnh phiếu từ máy."
            : "Không thể truy cập camera trên thiết bị này. Bạn có thể chọn Tải ảnh phiếu để chấm.";
        setCameraError(msg);
      }
    },
    [
      activeAnswerKey,
      autoCapture,
      exam.maxScore,
      exam.templateId,
      facingMode,
      processCanvasForGrading,
      requireFullSbd,
      sensitivity,
      stopCamera,
    ],
  );

  // Handle file upload (photo of answer sheet)
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        processCanvasForGrading(canvas, null);
      };
      img.onerror = () => toast.error("Tệp ảnh không hợp lệ.");
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  // Instant demo/test scan with a simulated filled sheet (SBD + Mã đề + Đáp án)
  const handleSimulatedTestScan = async () => {
    try {
      const qCount = Number(exam.templateId);
      const simAnswers = generateSimulatedStudentAnswers(qCount, activeAnswerKey);
      const sampleStudent = students[0];
      const simSbd = sampleStudent
        ? extractSbdFromStudentCode(sampleStudent.studentCode) || "0125"
        : "0125";
      const simCode = effectiveExamCode || "101";

      const canvas = await renderAnswerSheetCanvas({
        examId: exam.id,
        examTitle: exam.title,
        subjectName: exam.subjectName,
        examCode: simCode,
        templateId: exam.templateId,
        className: sampleStudent?.className || exam.className || "8A1",
        simulatedAnswers: simAnswers,
        simulatedSbd: simSbd,
        simulatedExamCode: simCode,
        simulatedStudentName: sampleStudent?.fullName || "Nguyễn Minh Anh (Phiếu mẫu)",
      });
      if (!sampleStudent) {
        setStudentName("Nguyễn Minh Anh (Mẫu)");
      }
      processCanvasForGrading(canvas, null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể chạy quét thử.");
    }
  };

  // Re-run grading with updated sensitivity on the same captured image
  const handleSensitivityChange = (nextSens: number) => {
    setSensitivity(nextSens);
    if (lastCapturedCanvasRef.current) {
      const reOutput = scanAndGradeSheet({
        source: lastCapturedCanvasRef.current,
        templateId: exam.templateId,
        answerKey: activeAnswerKey,
        maxScore: exam.maxScore,
        sensitivity: nextSens,
        manualCorners: lastManualCornersRef.current,
      });
      if (reOutput.success) {
        setScanResult(reOutput);
        setEditedDetails(reOutput.details);
      }
    }
  };

  // Manual override for a single question
  const handleManualOverride = (question: number, nextChoice: AnswerChoice | null) => {
    const nextDetails = editedDetails.map((d) =>
      d.question === question
        ? {
            ...d,
            detected: nextChoice,
            detectedChoices: nextChoice ? [nextChoice] : [],
            status: nextChoice ? ("wrong" as const) : ("blank" as const),
          }
        : d,
    );
    const recalc = recalculateGradingDetails(nextDetails, activeAnswerKey, exam.maxScore);
    setEditedDetails(recalc.details);
    setScanResult((prev) =>
      prev
        ? {
            ...prev,
            details: recalc.details,
            score: recalc.score,
            correctCount: recalc.correctCount,
            wrongCount: recalc.wrongCount,
            blankCount: recalc.blankCount,
            multipleCount: recalc.multipleCount,
          }
        : prev,
    );
  };

  const handleSaveGradedSheet = () => {
    if (!scanResult) return;
    const record: OmrGradedResult = {
      id: `omr_res_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      examId: exam.id,
      examTitle: exam.title,
      subjectName: exam.subjectName,
      templateId: exam.templateId,
      examCode: effectiveExamCode,
      studentName: studentName.trim() || "Chưa nhập tên",
      studentCode: studentCode.trim(),
      className: className.trim() || exam.className || "",
      score: scanResult.score,
      maxScore: scanResult.maxScore,
      correctCount: scanResult.correctCount,
      wrongCount: scanResult.wrongCount,
      blankCount: scanResult.blankCount,
      multipleCount: scanResult.multipleCount,
      totalQuestions: scanResult.totalQuestions,
      details: editedDetails,
      annotatedImageDataUrl: scanResult.annotatedImageDataUrl,
      scannedAt: new Date().toISOString(),
    };
    onSaveResult(record);
    toast.success(`Đã lưu điểm ${record.score}/${record.maxScore} cho ${record.studentName}`);
    setScanResult(null);
    setEditedDetails([]);
    setStudentName("");
    setStudentCode("");
    setMatchedStudentLabel("");
  };

  const keyFilledCount = Object.keys(activeAnswerKey).length;
  const totalQ = Number(exam.templateId);

  return (
    <div className="space-y-5">
      {/* Top control bar */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Đang chấm bài
              </p>
              <p className="text-base font-bold text-foreground">
                {exam.subjectName} — {exam.title}
              </p>
            </div>
            <Badge tone="info">Mẫu {exam.templateId} câu</Badge>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">Mã đề:</span>
              <select
                value={effectiveExamCode}
                onChange={(e) => onSelectExamCode(e.target.value)}
                className="h-9 rounded-xl border border-border bg-background px-3 text-sm font-semibold text-foreground outline-none focus:border-primary"
              >
                {exam.examCodes.map((ec) => (
                  <option key={ec.code} value={ec.code}>
                    Mã đề {ec.code} ({Object.keys(ec.answers).length}/{totalQ} đáp án)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileUpload}
              className="hidden"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <ImageUp className="h-4 w-4" />
              Tải ảnh phiếu
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleSimulatedTestScan}
            >
              <Sparkles className="h-4 w-4" />
              Quét thử phiếu mẫu
            </Button>
            {cameraState === "active" ? (
              <Button variant="danger" size="sm" onClick={stopCamera}>
                <CameraOff className="h-4 w-4" />
                Tắt camera
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={() => startCamera()}>
                <Camera className="h-4 w-4" />
                Mở camera quét
              </Button>
            )}
          </div>
        </div>

        {keyFilledCount < totalQ ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Mã đề <strong>{effectiveExamCode}</strong> mới nhập{" "}
              <strong>
                {keyFilledCount}/{totalQ}
              </strong>{" "}
              đáp án. Các câu chưa có đáp án sẽ không được cộng điểm.
            </span>
          </div>
        ) : null}
      </Card>

      {/* Live Camera View OR Scan Result Review */}
      {!scanResult ? (
        <Card className="overflow-hidden p-4 sm:p-6">
          <div className="relative mx-auto max-w-2xl overflow-hidden rounded-2xl bg-slate-950 shadow-inner">
            <div className="relative aspect-[3/4] max-h-[65vh] w-full sm:aspect-[4/3]">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              <canvas
                ref={overlayRef}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />

              {/* Alignment guide overlay when camera is active */}
              {cameraState === "active" ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                  <div
                    className={`relative h-[82%] w-[78%] rounded-xl border-2 border-dashed transition-colors ${
                      alignmentStatus === "ready"
                        ? "border-emerald-400 bg-emerald-500/5"
                        : lockedAnchorCount > 0
                          ? "border-amber-400 bg-amber-500/5"
                          : "border-white/75"
                    }`}
                  >
                    {/* 4 Corner + 2 Middle Alignment Markers */}
                    <span className="absolute -left-1 -top-1 h-7 w-7 border-l-4 border-t-4 border-white" />
                    <span className="absolute -right-1 -top-1 h-7 w-7 border-r-4 border-t-4 border-white" />
                    <span className="absolute -left-1 top-[37.5%] h-4 w-2 -translate-y-1/2 bg-white/90" />
                    <span className="absolute -right-1 top-[37.5%] h-4 w-2 -translate-y-1/2 bg-white/90" />
                    <span className="absolute -bottom-1 -left-1 h-7 w-7 border-b-4 border-l-4 border-white" />
                    <span className="absolute -bottom-1 -right-1 h-7 w-7 border-b-4 border-r-4 border-white" />

                    <div className="absolute inset-x-0 -bottom-10 flex justify-center px-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold shadow ${
                          alignmentStatus === "ready"
                            ? "bg-emerald-600 text-white"
                            : lockedAnchorCount > 0
                              ? "bg-amber-600 text-white"
                              : "bg-slate-900/85 text-white"
                        }`}
                      >
                        <Focus className="h-3.5 w-3.5 shrink-0" />
                        {alignmentStatus === "ready"
                          ? `${lockedAnchorCount === 6 ? "6/6" : "4/4"} góc thẳng ✓ — ${alignmentMessage}`
                          : alignmentMessage}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Idle / Error placeholder */}
              {cameraState !== "active" ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/95 p-6 text-center text-white">
                  {cameraState === "error" ? (
                    <>
                      <AlertCircle className="mb-3 h-10 w-10 text-rose-400" />
                      <p className="max-w-md text-sm font-medium text-rose-200">{cameraError}</p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        <Button variant="primary" size="sm" onClick={() => startCamera()}>
                          Thử mở lại camera
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <ImageUp className="h-4 w-4" />
                          Chọn ảnh từ thiết bị
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-primary/20 text-blue-300">
                        <ScanLine className="h-8 w-8" />
                      </div>
                      <h3 className="text-base font-bold">Sẵn sàng quét phiếu trắc nghiệm</h3>
                      <p className="mt-1.5 max-w-md text-xs leading-5 text-slate-300">
                        Bấm <strong>Mở camera quét</strong> để soi trực tiếp vào phiếu làm bài học sinh, hoặc chọn{" "}
                        <strong>Tải ảnh phiếu</strong> / <strong>Quét thử phiếu mẫu</strong> để trải nghiệm ngay.
                      </p>
                      <div className="mt-5 flex flex-wrap justify-center gap-2">
                        <Button variant="primary" onClick={() => startCamera()}>
                          <Camera className="h-4 w-4" />
                          Mở camera ngay
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={handleSimulatedTestScan}
                        >
                          <Sparkles className="h-4 w-4" />
                          Quét thử phiếu mẫu
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              ) : null}
            </div>

            {/* Camera Controls Bar */}
            {cameraState === "active" ? (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 px-4 py-3 text-white">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-200">
                    <input
                      type="checkbox"
                      checked={autoCapture}
                      onChange={(e) => setAutoCapture(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-600 text-primary focus:ring-primary"
                    />
                    Tự chụp khi 4 góc thẳng
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-200">
                    <input
                      type="checkbox"
                      checked={requireFullSbd}
                      onChange={(e) => setRequireFullSbd(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-600 text-primary focus:ring-primary"
                    />
                    Chỉ tự chụp khi đọc đủ 4 số SBD
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const next = facingMode === "environment" ? "user" : "environment";
                      setFacingMode(next);
                      startCamera(next);
                    }}
                  >
                    <FlipHorizontal2 className="h-4 w-4" />
                    Đổi camera
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={alignmentStatus !== "ready"}
                    title={
                      alignmentStatus !== "ready"
                        ? "Hãy căn 4 góc thẳng khung xanh trước khi chụp"
                        : "Chụp & Chấm ngay"
                    }
                    onClick={() => captureFromVideo(lastStraightCornersRef.current)}
                  >
                    <Camera className="h-4 w-4" />
                    {alignmentStatus === "ready" ? "Chụp & Chấm ngay" : "Đang căn 4 góc thẳng..."}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </Card>
      ) : (
        /* Grading Result Verification & Save Panel */
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: Annotated Sheet Image */}
          <Card className="p-4 lg:col-span-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">Ảnh chấm trực quan</h3>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Đúng
                </span>
                <span className="inline-flex items-center gap-1 text-rose-700">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Sai
                </span>
                <span className="inline-flex items-center gap-1 text-blue-700">
                  <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Đáp án
                </span>
              </div>
            </div>
            <div className="overflow-hidden rounded-xl border border-border bg-slate-100">
              {scanResult.annotatedImageDataUrl ? (
                <img
                  src={scanResult.annotatedImageDataUrl}
                  alt="Kết quả chấm phiếu"
                  className="mx-auto max-h-[540px] w-full object-contain"
                />
              ) : null}
            </div>

            {/* Sensitivity Tuner */}
            <div className="mt-4 rounded-xl border border-border bg-muted/40 p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium">
                <span className="inline-flex items-center gap-1.5 text-foreground">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
                  Độ nhạy nhận diện nét tô
                </span>
                <span className="font-bold text-primary">{Math.round(sensitivity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.15}
                max={0.85}
                step={0.05}
                value={sensitivity}
                onChange={(e) => handleSensitivityChange(Number(e.target.value))}
                className="w-full accent-primary"
              />
              <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
                <span>Chặt (nét đậm)</span>
                <span>Nhạy (bút chì nhạt)</span>
              </div>
            </div>
          </Card>

          {/* Right: Score Summary, Student Info & Quick Override */}
          <Card className="flex flex-col justify-between p-5 lg:col-span-7">
            <div className="space-y-5">
              {/* Score banner */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/20 bg-primary/5 p-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                    Điểm số tự động
                  </p>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-4xl font-extrabold text-primary">
                      {scanResult.score}
                    </span>
                    <span className="text-sm font-semibold text-muted-foreground">
                      / {scanResult.maxScore} điểm
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge tone="success">Đúng: {scanResult.correctCount}</Badge>
                  <Badge tone="danger">Sai: {scanResult.wrongCount}</Badge>
                  <Badge tone="warning">
                    Trống/Đúp: {scanResult.blankCount + scanResult.multipleCount}
                  </Badge>
                </div>
              </div>

              {/* Auto-detected SBD, Exam Code & Anchor count status */}
              {(scanResult.detectedSbd || scanResult.detectedExamCode || matchedStudentLabel || scanResult.anchorCount > 0) ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50/70 px-3.5 py-2.5 text-xs text-cyan-950">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-cyan-600" />
                  <span>
                    {scanResult.anchorCount === 6 ? (
                      <strong className="text-emerald-700">6/6 neo (2 vùng độc lập) • </strong>
                    ) : scanResult.anchorCount === 4 ? (
                      <strong>4 góc • </strong>
                    ) : null}
                    OMR tự đọc:{" "}
                    <strong>SBD {scanResult.detectedSbd || "—"}</strong> •{" "}
                    <strong>Mã đề {scanResult.detectedExamCode || effectiveExamCode}</strong>
                    {matchedStudentLabel ? (
                      <>
                        {" "}→ Đã khớp học sinh:{" "}
                        <strong className="text-emerald-700">{matchedStudentLabel}</strong>
                      </>
                    ) : null}
                  </span>
                </div>
              ) : null}

              {/* Student metadata inputs */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-1">
                  <Label htmlFor="omr-student-code">Số báo danh (SBD)</Label>
                  <Input
                    id="omr-student-code"
                    placeholder="VD: 0125"
                    value={studentCode}
                    onChange={(e) => {
                      const val = e.target.value;
                      setStudentCode(val);
                      const matched = matchStudentBySbd(val, students, exam.className);
                      if (matched) {
                        setStudentName(matched.fullName);
                        setClassName(matched.className || exam.className || "");
                        setMatchedStudentLabel(`${matched.fullName} (${matched.className || "—"})`);
                      } else {
                        setMatchedStudentLabel("");
                      }
                    }}
                  />
                </div>
                <div className="sm:col-span-1">
                  <Label htmlFor="omr-student-name">Họ và tên học sinh</Label>
                  <Input
                    id="omr-student-name"
                    placeholder="Nhập tên học sinh..."
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-1">
                  <Label htmlFor="omr-student-class">Lớp</Label>
                  <Input
                    id="omr-student-class"
                    placeholder="VD: 8A1"
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                  />
                </div>
              </div>

              {students.length > 0 ? (
                <div>
                  <Label htmlFor="omr-student-picker">Hoặc chọn nhanh học sinh từ danh sách trường</Label>
                  <select
                    id="omr-student-picker"
                    value=""
                    onChange={(e) => {
                      const st = students.find((s) => s.id === e.target.value);
                      if (!st) return;
                      setStudentCode(st.studentCode);
                      setStudentName(st.fullName);
                      setClassName(st.className || exam.className || "");
                      setMatchedStudentLabel(`${st.fullName} (${st.className || "—"})`);
                    }}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                  >
                    <option value="">-- Chọn học sinh nếu em quên tô SBD --</option>
                    {students.map((st) => {
                      const sbd4 = extractSbdFromStudentCode(st.studentCode);
                      return (
                        <option key={st.id} value={st.id}>
                          [SBD: {sbd4 || "—"} | {st.studentCode}] {st.fullName}{" "}
                          {st.className ? `— Lớp ${st.className}` : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : null}

              {/* Per-question detail & tap-to-correct grid */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-bold text-foreground">
                    Chi tiết từng câu (chạm để sửa nhanh nếu học sinh tô lem)
                  </p>
                  <span className="text-xs text-muted-foreground">
                    Mã đề {effectiveExamCode}
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto rounded-xl border border-border p-2.5">
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {editedDetails.map((d) => (
                      <div
                        key={d.question}
                        className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs ${
                          d.status === "correct"
                            ? "border-emerald-200 bg-emerald-50/60"
                            : d.status === "wrong"
                              ? "border-rose-200 bg-rose-50/60"
                              : "border-amber-200 bg-amber-50/60"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="w-6 font-bold text-foreground">
                            {String(d.question).padStart(2, "0")}.
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            ĐA: <strong className="text-foreground">{d.correctAnswer ?? "?"}</strong>
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          {ANSWER_CHOICES.map((ch) => {
                            const selected = d.detected === ch;
                            return (
                              <button
                                key={ch}
                                type="button"
                                onClick={() =>
                                  handleManualOverride(d.question, selected ? null : ch)
                                }
                                className={`grid h-6 w-6 place-items-center rounded-md font-bold transition ${
                                  selected
                                    ? d.correctAnswer === ch
                                      ? "bg-emerald-600 text-white"
                                      : "bg-rose-600 text-white"
                                    : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                                }`}
                              >
                                {ch}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Footer actions */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              <Button
                variant="secondary"
                onClick={() => {
                  setScanResult(null);
                  setEditedDetails([]);
                  startCamera();
                }}
              >
                <RotateCcw className="h-4 w-4" />
                Quét lại bài khác
              </Button>
              <Button variant="primary" onClick={handleSaveGradedSheet}>
                <Save className="h-4 w-4" />
                Lưu điểm vào bảng điểm
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
