"use client";

import {
  CheckCircle2,
  Crosshair,
  Download,
  ExternalLink,
  Loader2,
  MapPin,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
} from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge, Button, Input, Label, Modal } from "@/components/ui";
import {
  firebaseErrorMessage,
  getAttendanceQrConfig,
  saveAttendanceQrConfig,
} from "@/lib/firebase/callables";

type QrAttendanceConfigModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function randomQrToken() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `SCHOOL-ATT-${hex}`;
}

export function QrAttendanceConfigModal({ open, onOpenChange }: QrAttendanceConfigModalProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");

  const [enabled, setEnabled] = useState(true);
  const [qrCode, setQrCode] = useState("");
  const [locationName, setLocationName] = useState("Phổ Cập Tam Hà · Điểm chấm công");
  const [latitude, setLatitude] = useState("10.8628615");
  const [longitude, setLongitude] = useState("106.7481364");
  const [radiusMeters, setRadiusMeters] = useState("200");
  const [qrDataUrl, setQrDataUrl] = useState("");

  // Load config when opened
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError("");
    void getAttendanceQrConfig()
      .then((cfg) => {
        if (!active) return;
        setEnabled(cfg.configured ? cfg.enabled : true);
        setQrCode(cfg.qrCode || randomQrToken());
        setLocationName(cfg.locationName || "Phổ Cập Tam Hà · Điểm chấm công");
        setLatitude(cfg.latitude != null ? String(cfg.latitude) : "10.8628615");
        setLongitude(cfg.longitude != null ? String(cfg.longitude) : "106.7481364");
        setRadiusMeters(String(cfg.radiusMeters || 200));
      })
      .catch((err) => {
        if (active) setError(firebaseErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  // Render QR PNG whenever qrCode changes
  useEffect(() => {
    if (!qrCode.trim()) {
      setQrDataUrl("");
      return;
    }
    let active = true;
    void QRCode.toDataURL(qrCode.trim(), {
      width: 512,
      margin: 2,
      color: { dark: "#0F172A", light: "#FFFFFF" },
      errorCorrectionLevel: "H",
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [qrCode]);

  function handleGetCurrentLocation() {
    if (!navigator.geolocation) {
      toast.error("Trình duyệt không hỗ trợ định vị GPS.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        toast.success(`Đã lấy tọa độ GPS hiện tại (sai số ±${Math.round(pos.coords.accuracy)}m).`);
        setLocating(false);
      },
      (geoErr) => {
        const msg =
          geoErr.code === 1
            ? "Bạn chưa cấp quyền truy cập vị trí (GPS) cho trình duyệt."
            : "Không thể lấy tọa độ GPS. Vui lòng bật định vị hoặc nhập thủ công.";
        toast.error(msg);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  async function handleSave() {
    setError("");
    const lat = Number(latitude);
    const lng = Number(longitude);
    const radius = Number(radiusMeters);

    if (!locationName.trim()) {
      setError("Vui lòng nhập tên điểm chấm công.");
      return;
    }
    if (!latitude.trim() || !longitude.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      setError("Vui lòng nhập tọa độ Vĩ độ & Kinh độ hợp lệ (hoặc bấm 'Lấy vị trí hiện tại').");
      return;
    }
    if (!Number.isInteger(radius) || radius < 20 || radius > 2000) {
      setError("Bán kính cho phép phải từ 20m đến 2000m.");
      return;
    }
    if (!qrCode.trim() || qrCode.trim().length < 6) {
      setError("Mã QR phải có ít nhất 6 ký tự.");
      return;
    }

    setSaving(true);
    try {
      await saveAttendanceQrConfig({
        enabled,
        qrCode: qrCode.trim(),
        locationName: locationName.trim(),
        latitude: lat,
        longitude: lng,
        radiusMeters: radius,
      });
      toast.success("Đã lưu cấu hình mã QR & GPS chấm công thành công!");
    } catch (err) {
      setError(firebaseErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function handleDownloadPng() {
    if (!qrDataUrl) return;
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = `Ma_QR_Cham_Cong_${locationName.replace(/[^a-zA-Z0-9]/g, "_").slice(0, 30) || "Truong"}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function handlePrintPoster() {
    if (!qrDataUrl) return;
    const win = window.open("", "_blank", "width=800,height=950");
    if (!win) {
      toast.error("Trình duyệt đang chặn cửa sổ bật lên (popup). Vui lòng cho phép popup để in.");
      return;
    }
    const safeName = locationName.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    win.document.write(`
      <!doctype html>
      <html lang="vi">
        <head>
          <meta charset="utf-8" />
          <title>Mã QR Chấm Công Giáo Viên</title>
          <style>
            body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; padding: 36px; display: flex; justify-content: center; background: #fff; color: #0f172a; }
            .card { width: 100%; max-width: 560px; border: 3px solid #1e3a8a; border-radius: 24px; padding: 36px 32px; text-align: center; }
            .eyebrow { font-size: 13px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #1d4ed8; margin-bottom: 8px; }
            h1 { margin: 0 0 8px; font-size: 28px; color: #0f172a; }
            .loc { font-size: 16px; color: #334155; font-weight: 600; margin-bottom: 24px; }
            .qr-wrap { display: inline-block; padding: 18px; border: 2px dashed #94a3b8; border-radius: 20px; background: #fff; }
            .qr-wrap img { width: 320px; height: 320px; display: block; }
            .steps { margin-top: 24px; text-align: left; background: #f8fafc; border-radius: 14px; padding: 16px 20px; font-size: 14px; line-height: 1.7; color: #334155; }
            .steps strong { color: #0f172a; }
            .footer { margin-top: 18px; font-size: 12px; color: #64748b; }
            @media print { body { padding: 12px; } }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="eyebrow">Hệ thống Quản lý Giảng dạy</div>
            <h1>QUÉT MÃ QR CHẤM CÔNG</h1>
            <div class="loc">Điểm chấm công: ${safeName} (Bán kính GPS: ${radiusMeters}m)</div>
            <div class="qr-wrap">
              <img src="${qrDataUrl}" alt="QR Code Chấm Công" />
            </div>
            <div class="steps">
              <div><strong>Bước 1:</strong> Đăng nhập tài khoản Giáo viên trên điện thoại.</div>
              <div><strong>Bước 2:</strong> Vào mục <strong>Chấm công</strong> → bấm <strong>Quét QR Chấm công</strong>.</div>
              <div><strong>Bước 3:</strong> Cho phép <strong>Camera</strong> và <strong>Định vị GPS</strong>, sau đó đưa mã QR vào khung hình.</div>
              <div><strong>Kết quả:</strong> Hệ thống tự động duyệt toàn bộ tiết dạy trong ngày của thầy/cô.</div>
            </div>
            <div class="footer">Mã định danh cố định · Yêu cầu xác thực GPS tại trường</div>
          </div>
          <script>window.onload = () => { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  }

  const hasValidCoords =
    latitude.trim() !== "" &&
    longitude.trim() !== "" &&
    Number.isFinite(Number(latitude)) &&
    Number.isFinite(Number(longitude));

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
      wide
      title="Cấu hình Mã QR cố định & GPS Chấm công"
      description="Thiết lập tọa độ GPS trường học và in mã QR cố định. Khi giáo viên có lịch dạy trong ngày mở camera quét mã tại trường, hệ thống sẽ tự động duyệt tiết dạy."
      footer={(
        <div className="flex w-full items-center justify-between gap-2">
          <div className="text-xs text-muted-foreground">
            {enabled ? (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Đang bật chấm công QR + GPS
              </span>
            ) : (
              <span className="text-amber-700 font-medium">Đang tạm tắt chấm công QR</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
              Đóng
            </Button>
            <Button onClick={handleSave} loading={saving} disabled={loading} className="gap-1.5">
              <Save className="h-4 w-4" />
              Lưu cấu hình
            </Button>
          </div>
        </div>
      )}
    >
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Đang tải cấu hình QR & GPS...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_0.95fr]">
          {/* Left: GPS & Settings Form */}
          <div className="space-y-4">
            {error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
                {error}
              </div>
            ) : null}

            {/* Enable Toggle */}
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border bg-slate-50/80 p-3.5">
              <div>
                <p className="text-sm font-semibold text-foreground">Cho phép giáo viên quét QR tự chấm công</p>
                <p className="text-xs text-muted-foreground">
                  Tự động duyệt tất cả tiết dạy trong ngày khi giáo viên quét đúng mã trong bán kính GPS.
                </p>
              </div>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-5 w-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
            </label>

            {/* Location Name */}
            <div className="space-y-1.5">
              <Label htmlFor="qr-location-name">Tên điểm đặt mã QR</Label>
              <Input
                id="qr-location-name"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="VD: Phòng Hội đồng / Cổng trường THCS..."
              />
            </div>

            {/* GPS Coordinates */}
            <div className="space-y-2 rounded-xl border border-blue-200/70 bg-blue-50/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-blue-950">
                  <MapPin className="h-4 w-4 text-blue-600" />
                  Tọa độ GPS điểm chấm công
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={locating}
                  onClick={handleGetCurrentLocation}
                  className="gap-1.5 border-blue-300 bg-white text-blue-800 hover:bg-blue-100"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  Lấy vị trí hiện tại
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="qr-lat" className="text-xs">Vĩ độ (Latitude)</Label>
                  <Input
                    id="qr-lat"
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    placeholder="VD: 10.850123"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="qr-lng" className="text-xs">Kinh độ (Longitude)</Label>
                  <Input
                    id="qr-lng"
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    placeholder="VD: 106.751234"
                  />
                </div>
              </div>

              {hasValidCoords ? (
                <a
                  href={`https://www.google.com/maps?q=${encodeURIComponent(latitude)},${encodeURIComponent(longitude)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Kiểm tra tọa độ này trên Google Maps
                </a>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Mẹo: Đứng tại trường và bấm <strong>Lấy vị trí hiện tại</strong>, hoặc mở Google Maps chuột phải vào vị trí trường để copy tọa độ.
                </p>
              )}
            </div>

            {/* Allowed Radius */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="qr-radius">Bán kính GPS cho phép (mét)</Label>
                <div className="flex gap-1.5">
                  {[100, 150, 200, 300].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRadiusMeters(String(preset))}
                      className={`rounded-md px-2 py-0.5 text-xs font-medium transition ${
                        radiusMeters === String(preset)
                          ? "bg-blue-600 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {preset}m
                    </button>
                  ))}
                </div>
              </div>
              <Input
                id="qr-radius"
                type="number"
                min={20}
                max={2000}
                value={radiusMeters}
                onChange={(e) => setRadiusMeters(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Khuyến nghị <strong>100m – 200m</strong> để bù sai số GPS trong phòng học/tầng lầu.
              </p>
            </div>

            {/* Secret QR Token */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="qr-token">Mã định danh QR cố định</Label>
                <button
                  type="button"
                  onClick={() => setQrCode(randomQrToken())}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:underline"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Tạo mã QR mới
                </button>
              </div>
              <Input
                id="qr-token"
                value={qrCode}
                onChange={(e) => setQrCode(e.target.value)}
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                Nếu đổi mã QR mới, nhớ bấm <strong>Lưu cấu hình</strong> và in lại áp phích dán tại trường.
              </p>
            </div>
          </div>

          {/* Right: Fixed QR Code Preview & Print/Download */}
          <div className="flex flex-col items-center justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-5 text-center">
            <div className="space-y-1">
              <Badge tone="info" className="gap-1">
                <ShieldCheck className="h-3.5 w-3.5" />
                Mã QR cố định xác thực GPS
              </Badge>
              <h4 className="pt-1 text-sm font-bold text-slate-900">{locationName || "Điểm chấm công"}</h4>
            </div>

            <div className="my-4 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-4 shadow-xs">
              {qrDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qrDataUrl}
                  alt="Mã QR chấm công cố định"
                  className="h-56 w-56 object-contain"
                />
              ) : (
                <div className="flex h-56 w-56 items-center justify-center text-slate-400">
                  <QrCode className="h-12 w-12" />
                </div>
              )}
            </div>

            <div className="w-full space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleDownloadPng}
                  disabled={!qrDataUrl}
                  className="gap-1.5"
                >
                  <Download className="h-4 w-4" />
                  Tải PNG
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handlePrintPoster}
                  disabled={!qrDataUrl}
                  className="gap-1.5 border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100"
                >
                  <Printer className="h-4 w-4" />
                  In áp phích
                </Button>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                In áp phích QR dán cố định tại phòng Hội đồng / sảnh trường. Chỉ giáo viên có mặt trong bán kính{" "}
                <strong>{radiusMeters || 150}m</strong> mới quét chấm công được.
              </p>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
