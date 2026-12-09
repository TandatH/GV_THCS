"use client";

import jsQR from "jsqr";
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  MapPin,
  QrCode,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Badge, Button, Modal } from "@/components/ui";
import {
  firebaseErrorMessage,
  teacherQrGpsCheckin,
  type TeacherQrGpsCheckinResult,
} from "@/lib/firebase/callables";

type TeacherQrCheckinModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  todayPendingCount: number;
  todayTotalPeriods: number;
  locationName?: string;
  radiusMeters?: number;
};

type GpsState =
  | { status: "idle" }
  | { status: "locating" }
  | { status: "ready"; latitude: number; longitude: number; accuracy: number }
  | { status: "error"; message: string };

type CameraState = "idle" | "starting" | "active" | "error";

export function TeacherQrCheckinModal({
  open,
  onOpenChange,
  todayPendingCount,
  todayTotalPeriods,
  locationName,
  radiusMeters,
}: TeacherQrCheckinModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const lastScanTimeRef = useRef<number>(0);
  const scanningLockRef = useRef<boolean>(false);

  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [cameraError, setCameraError] = useState("");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [gps, setGps] = useState<GpsState>({ status: "idle" });
  const gpsRef = useRef<GpsState>({ status: "idle" });

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [result, setResult] = useState<TeacherQrGpsCheckinResult | null>(null);

  useEffect(() => {
    gpsRef.current = gps;
  }, [gps]);

  const stopCamera = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraState("idle");
  }, []);

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const requestGpsOnce = useCallback((): Promise<{ latitude: number; longitude: number; accuracy: number }> => {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("Trình duyệt không hỗ trợ định vị GPS."));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const next = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy),
          };
          setGps({ status: "ready", ...next });
          resolve(next);
        },
        (err) => {
          const msg =
            err.code === 1
              ? "Bạn chưa cấp quyền truy cập vị trí (GPS). Vui lòng bật quyền vị trí cho trình duyệt."
              : err.code === 3
                ? "Hết thời gian chờ tín hiệu GPS. Vui lòng di chuyển ra nơi thoáng hơn và thử lại."
                : "Không thể xác định vị trí GPS. Vui lòng bật định vị trên điện thoại.";
          setGps({ status: "error", message: msg });
          reject(new Error(msg));
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
      );
    });
  }, []);

  const startGpsWatch = useCallback(() => {
    stopGpsWatch();
    if (!navigator.geolocation) {
      setGps({ status: "error", message: "Thiết bị không hỗ trợ định vị GPS." });
      return;
    }
    setGps({ status: "locating" });
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setGps({
          status: "ready",
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        });
      },
      (err) => {
        const msg =
          err.code === 1
            ? "Bạn chưa cấp quyền truy cập vị trí (GPS). Vui lòng cho phép định vị để chấm công."
            : "Đang gặp lỗi tín hiệu GPS. Vui lòng bật Dịch vụ vị trí trên thiết bị.";
        setGps({ status: "error", message: msg });
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    );
  }, [stopGpsWatch]);

  const handleQrDetected = useCallback(
    async (decodedText: string) => {
      if (scanningLockRef.current) return;
      scanningLockRef.current = true;
      stopCamera();
      setSubmitting(true);
      setSubmitError("");
      setResult(null);

      try {
        let coords: { latitude: number; longitude: number; accuracy: number };
        const currentGps = gpsRef.current;
        if (currentGps.status === "ready") {
          coords = {
            latitude: currentGps.latitude,
            longitude: currentGps.longitude,
            accuracy: currentGps.accuracy,
          };
        } else {
          coords = await requestGpsOnce();
        }

        const res = await teacherQrGpsCheckin({
          qrCode: decodedText.trim(),
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
        });

        setResult(res);
        if (res.confirmedCount > 0) {
          toast.success(res.message);
        } else {
          toast.info(res.message);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : firebaseErrorMessage(err);
        // Prefer firebaseErrorMessage when it's a Firebase Functions error
        const displayMsg = firebaseErrorMessage(err) || msg;
        setSubmitError(displayMsg);
      } finally {
        setSubmitting(false);
      }
    },
    [requestGpsOnce, stopCamera],
  );

  const startCamera = useCallback(
    async (preferredFacing: "environment" | "user") => {
      stopCamera();
      scanningLockRef.current = false;
      setCameraError("");
      setSubmitError("");
      setResult(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraState("error");
        setCameraError("Trình duyệt không hỗ trợ mở camera (cần truy cập qua HTTPS).");
        return;
      }

      setCameraState("starting");
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: preferredFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Fallback to any available camera (e.g., laptop webcam)
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        video.srcObject = stream;
        video.setAttribute("playsinline", "true");
        await video.play();
        setCameraState("active");

        const scanFrame = (timestamp: number) => {
          if (!streamRef.current || scanningLockRef.current) return;
          if (timestamp - lastScanTimeRef.current >= 160) {
            lastScanTimeRef.current = timestamp;
            const v = videoRef.current;
            const c = canvasRef.current;
            if (v && c && v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0 && v.videoHeight > 0) {
              const targetW = Math.min(v.videoWidth, 640);
              const scale = targetW / v.videoWidth;
              const targetH = Math.round(v.videoHeight * scale);
              c.width = targetW;
              c.height = targetH;
              const ctx = c.getContext("2d", { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, targetW, targetH);
                const imgData = ctx.getImageData(0, 0, targetW, targetH);
                const code = jsQR(imgData.data, targetW, targetH, { inversionAttempts: "dontInvert" });
                if (code?.data) {
                  void handleQrDetected(code.data);
                  return;
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch (err) {
        setCameraState("error");
        const domErr = err as { name?: string };
        if (domErr?.name === "NotAllowedError" || domErr?.name === "PermissionDeniedError") {
          setCameraError("Bạn chưa cấp quyền mở Camera cho trình duyệt. Vui lòng cấp quyền Camera và bấm Thử lại.");
        } else if (domErr?.name === "NotFoundError") {
          setCameraError("Không tìm thấy camera trên thiết bị này.");
        } else {
          setCameraError("Không thể khởi động camera. Vui lòng đóng các ứng dụng khác đang dùng camera và thử lại.");
        }
      }
    },
    [handleQrDetected, stopCamera],
  );

  useEffect(() => {
    if (open) {
      startGpsWatch();
      void startCamera(facingMode);
    } else {
      stopCamera();
      stopGpsWatch();
      setResult(null);
      setSubmitError("");
      setCameraError("");
    }
    return () => {
      stopCamera();
      stopGpsWatch();
    };
  }, [open, facingMode, startCamera, startGpsWatch, stopCamera, stopGpsWatch]);

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
      title="Quét mã QR Chấm công GPS"
      description="Đưa mã QR chấm công cố định tại trường vào khung camera. Hệ thống sẽ xác thực GPS và tự động duyệt toàn bộ tiết dạy hôm nay của bạn."
      footer={(
        <div className="flex w-full items-center justify-between gap-2">
          <div className="text-xs text-muted-foreground">
            Hôm nay: <strong>{todayTotalPeriods}</strong> tiết ({todayPendingCount} chưa duyệt)
          </div>
          <div className="flex items-center gap-2">
            {(result || submitError || cameraState === "error") && !submitting ? (
              <Button
                variant="secondary"
                onClick={() => void startCamera(facingMode)}
                className="gap-1.5"
              >
                <RefreshCw className="h-4 w-4" />
                Quét lại
              </Button>
            ) : null}
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={submitting}>
              Đóng
            </Button>
          </div>
        </div>
      )}
    >
      <div className="space-y-4">
        {/* GPS Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-slate-50 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <MapPin
              className={`h-4 w-4 shrink-0 ${
                gps.status === "ready"
                  ? "text-emerald-600"
                  : gps.status === "error"
                    ? "text-rose-600"
                    : "text-blue-600"
              }`}
            />
            {gps.status === "ready" ? (
              <span className="font-medium text-emerald-800">
                GPS đã sẵn sàng (sai số ±{gps.accuracy}m)
                {locationName ? ` · Điểm: ${locationName}${radiusMeters ? ` (${radiusMeters}m)` : ""}` : ""}
              </span>
            ) : gps.status === "error" ? (
              <span className="font-medium text-rose-700">{gps.message}</span>
            ) : (
              <span className="flex items-center gap-1.5 font-medium text-blue-800">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Đang lấy tọa độ GPS...
              </span>
            )}
          </div>
          {gps.status === "error" ? (
            <button
              type="button"
              onClick={startGpsWatch}
              className="font-semibold text-blue-700 hover:underline"
            >
              Thử lại GPS
            </button>
          ) : null}
        </div>

        {/* Camera Scanner Area */}
        {!result && !submitting ? (
          <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950">
            <video
              ref={videoRef}
              className="aspect-[4/3] w-full object-cover"
              playsInline
              muted
              autoPlay
            />
            <canvas ref={canvasRef} className="hidden" />

            {/* Scanning Overlay */}
            {cameraState === "active" ? (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <div className="relative h-52 w-52 rounded-2xl border-2 border-white/40 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]">
                  <span className="absolute -left-0.5 -top-0.5 h-7 w-7 rounded-tl-xl border-l-4 border-t-4 border-emerald-400" />
                  <span className="absolute -right-0.5 -top-0.5 h-7 w-7 rounded-tr-xl border-r-4 border-t-4 border-emerald-400" />
                  <span className="absolute -bottom-0.5 -left-0.5 h-7 w-7 rounded-bl-xl border-b-4 border-l-4 border-emerald-400" />
                  <span className="absolute -bottom-0.5 -right-0.5 h-7 w-7 rounded-br-xl border-b-4 border-r-4 border-emerald-400" />
                </div>
                <span className="mt-4 rounded-full bg-slate-900/80 px-3 py-1 text-xs font-medium text-white backdrop-blur">
                  Đưa mã QR vào giữa khung hình
                </span>
              </div>
            ) : null}

            {/* Starting State */}
            {cameraState === "starting" ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 text-white">
                <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
                <p className="text-sm font-medium">Đang mở camera...</p>
              </div>
            ) : null}

            {/* Camera Error State */}
            {cameraState === "error" ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/95 p-6 text-center text-white">
                <CameraOff className="h-10 w-10 text-rose-400" />
                <p className="max-w-sm text-sm text-slate-200">{cameraError}</p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void startCamera(facingMode)}
                  className="gap-1.5"
                >
                  <RefreshCw className="h-4 w-4" />
                  Mở lại camera
                </Button>
              </div>
            ) : null}

            {/* Switch Camera Button */}
            {cameraState === "active" ? (
              <button
                type="button"
                onClick={() => setFacingMode((prev) => (prev === "environment" ? "user" : "environment"))}
                className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-slate-900/75 px-3 py-1.5 text-xs font-medium text-white backdrop-blur hover:bg-slate-900"
              >
                <Camera className="h-3.5 w-3.5" />
                Đổi camera
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Submitting Verification */}
        {submitting ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 py-12 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-blue-950">Đang xác thực mã QR &amp; vị trí GPS...</p>
              <p className="text-xs text-blue-800/80">Hệ thống đang kiểm tra lịch dạy hôm nay và tự động duyệt tiết.</p>
            </div>
          </div>
        ) : null}

        {/* Error Result */}
        {submitError ? (
          <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div className="space-y-1">
              <p className="font-bold text-rose-900">Chấm công chưa thành công</p>
              <p className="text-xs leading-relaxed">{submitError}</p>
            </div>
          </div>
        ) : null}

        {/* Success / Info Result */}
        {result ? (
          <div
            className={`space-y-3 rounded-2xl border p-4 ${
              result.confirmedCount > 0
                ? "border-emerald-200 bg-emerald-50/70"
                : "border-blue-200 bg-blue-50/70"
            }`}
          >
            <div className="flex items-start gap-3">
              {result.confirmedCount > 0 ? (
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
              ) : (
                <Info className="mt-0.5 h-6 w-6 shrink-0 text-blue-600" />
              )}
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900">{result.message}</p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {result.timeLabel} · {result.date}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {result.locationName} (cách {result.distanceMeters}m)
                  </span>
                </div>
              </div>
            </div>

            {result.confirmedSchedules.length > 0 ? (
              <div className="space-y-1.5 rounded-xl border border-emerald-200/80 bg-white p-3">
                <p className="text-xs font-semibold text-emerald-900">
                  Các tiết dạy đã được tự động duyệt hôm nay:
                </p>
                <div className="divide-y divide-slate-100">
                  {result.confirmedSchedules.map((item) => (
                    <div
                      key={item.scheduleId}
                      className="flex items-center justify-between gap-2 py-1.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">{item.subjectName}</span>
                        <span className="text-slate-500"> · {item.className} · {item.periodLabel}</span>
                      </div>
                      <Badge tone="success">{item.periodCount} tiết</Badge>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Helper Hint */}
        {!result && !submitting ? (
          <div className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-muted-foreground">
            <QrCode className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
            <span>
              Chỉ cần quét <strong>1 lần trong ngày đi dạy</strong>, hệ thống sẽ tự động duyệt toàn bộ tiết dạy hôm nay của thầy/cô vào bảng chấm công &amp; tính lương.
            </span>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
