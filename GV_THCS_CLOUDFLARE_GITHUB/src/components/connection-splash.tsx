"use client";

import { ArrowRight, BookOpen, Quote, RefreshCw, Shuffle, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { AppLogo } from "@/components/app-logo";
import { SAINTS_INSPIRATION } from "@/data/saints-inspiration";

export const SPLASH_HOLD_SECONDS = 10;
export const SPLASH_SEEN_KEY = "fma_splash_seen";

type ConnectionSplashProps = {
  /** Thông báo trạng thái kết nối hiện tại */
  statusText?: string;
  /** Hiển thị nút vào hệ thống ngay */
  onContinue?: () => void;
  /** Nhãn nút tiếp tục */
  continueLabel?: string;
  /** Số giây đếm ngược còn lại trước khi tự động vào hệ thống */
  countdownSeconds?: number | null;
  /** Tự động chuyển đổi câu trích dẫn nếu chờ lâu (ms), 0 để tắt */
  autoRotateMs?: number;
};

export function ConnectionSplash({
  statusText = "Đang kết nối hệ thống…",
  onContinue,
  continueLabel = "Vào hệ thống ngay",
  countdownSeconds = null,
  autoRotateMs = 8000,
}: ConnectionSplashProps) {
  // Khởi tạo mặc định là Thánh Gioan Bosco (index 0) để tránh hydration mismatch
  const [saintIndex, setSaintIndex] = useState(0);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [scriptureIndex, setScriptureIndex] = useState(0);

  const saint = SAINTS_INSPIRATION[saintIndex] ?? SAINTS_INSPIRATION[0];
  const quote = saint.quotes[quoteIndex % saint.quotes.length] ?? saint.quotes[0];
  const scripture = saint.scriptures[scriptureIndex % saint.scriptures.length] ?? saint.scriptures[0];

  // Chọn ngẫu nhiên vị Thánh, câu Lời Chúa & lời dạy sau khi mount (ưu tiên Thánh Gioan Bosco)
  useEffect(() => {
    const roll = Math.random();
    const initialSaint =
      roll < 0.35
        ? 0 // Thánh Gioan Bosco
        : Math.floor(Math.random() * SAINTS_INSPIRATION.length);
    const chosen = SAINTS_INSPIRATION[initialSaint] ?? SAINTS_INSPIRATION[0];
    setSaintIndex(initialSaint);
    setQuoteIndex(Math.floor(Math.random() * chosen.quotes.length));
    setScriptureIndex(Math.floor(Math.random() * chosen.scriptures.length));
  }, []);

  const handleSelectSaint = useCallback((index: number) => {
    const nextSaint = SAINTS_INSPIRATION[index] ?? SAINTS_INSPIRATION[0];
    setSaintIndex(index);
    setQuoteIndex(Math.floor(Math.random() * nextSaint.quotes.length));
    setScriptureIndex(Math.floor(Math.random() * nextSaint.scriptures.length));
  }, []);

  const handleNextScripture = useCallback(() => {
    setScriptureIndex((prev) => (prev + 1) % saint.scriptures.length);
  }, [saint.scriptures.length]);

  const handleNextQuote = useCallback(() => {
    setQuoteIndex((prev) => (prev + 1) % saint.quotes.length);
  }, [saint.quotes.length]);

  const handleNextInspiration = useCallback(() => {
    setSaintIndex((prev) => {
      const next = (prev + 1) % SAINTS_INSPIRATION.length;
      const nextSaint = SAINTS_INSPIRATION[next] ?? SAINTS_INSPIRATION[0];
      setQuoteIndex((q) => (q + 1) % nextSaint.quotes.length);
      setScriptureIndex((s) => (s + 1) % nextSaint.scriptures.length);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!autoRotateMs || autoRotateMs <= 0) return;
    const timer = window.setInterval(handleNextInspiration, autoRotateMs);
    return () => window.clearInterval(timer);
  }, [autoRotateMs, handleNextInspiration]);

  const badgeText =
    countdownSeconds !== null && countdownSeconds > 0
      ? `${statusText} (${countdownSeconds}s)`
      : statusText;

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-slate-950 via-[#0f1f3d] to-[#1a2b4c] px-4 py-6 text-slate-100 sm:px-6 sm:py-8">
      {/* Ánh sáng nền nhẹ nhàng gợi không gian tĩnh lặng */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -top-32 left-1/2 h-[420px] w-[680px] -translate-x-1/2 rounded-full bg-amber-400/12 blur-3xl" />
        <div className="absolute -bottom-40 right-0 h-[360px] w-[520px] rounded-full bg-sky-500/12 blur-3xl" />
      </div>

      <div className="relative z-10 flex w-full max-w-5xl flex-col gap-4 sm:gap-5">
        {/* Thanh đầu trang: Logo trường + Trạng thái kết nối */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur-md sm:px-5">
          <div className="flex items-center gap-3">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-md">
              <AppLogo className="h-full w-full object-contain" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-white sm:text-base">
                St. Mary&apos;s House — FMA VN
              </p>
              <p className="text-xs text-slate-300">
                Hệ thống Quản lý Giáo viên &amp; Giáo dục Salêdiêng
              </p>
            </div>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-2.5 rounded-full border border-amber-300/25 bg-amber-500/10 px-3.5 py-1.5 text-xs font-medium text-amber-100 sm:text-sm"
          >
            <progress
              aria-label={badgeText}
              className="loading-spinner"
            />
            <span>{badgeText}</span>
          </div>
        </header>

        {/* Thẻ nội dung chính: Chân dung Thánh + Lời Chúa + Lời các Ngài dạy */}
        <section className="overflow-hidden rounded-[26px] border border-amber-200/20 bg-white/[0.97] text-slate-900 shadow-2xl shadow-slate-950/50">
          <div className="grid md:grid-cols-[0.88fr_1.12fr]">
            {/* Cột trái: Chân dung vị Thánh */}
            <figure className="relative flex flex-col items-center justify-center bg-gradient-to-b from-amber-50/90 via-orange-50/40 to-slate-100/80 p-6 text-center sm:p-8">
              <div className="relative">
                <div
                  aria-hidden="true"
                  className="absolute -inset-2 rounded-[26px] bg-gradient-to-tr from-amber-400/45 via-yellow-200/50 to-sky-400/35 blur-md"
                />
                <div className="relative h-56 w-56 overflow-hidden rounded-2xl border-2 border-amber-300/70 bg-slate-900 shadow-xl sm:h-64 sm:w-64">
                  <img
                    key={saint.id}
                    src={saint.image.src}
                    alt={`Chân dung ${saint.name}`}
                    width={512}
                    height={512}
                    fetchPriority="high"
                    className="h-full w-full object-cover object-top transition-opacity duration-300"
                  />
                </div>
              </div>

              <figcaption className="mt-5 max-w-xs">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-amber-900">
                  <Sparkles className="h-3 w-3 text-amber-600" />
                  {saint.feastDay}
                </span>
                <h1 className="mt-2.5 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                  {saint.name}
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 sm:text-sm">
                  {saint.title}
                </p>
              </figcaption>
            </figure>

            {/* Cột phải: Lời Chúa và Lời các Thánh dạy */}
            <div className="flex flex-col justify-between gap-4 p-6 sm:p-8">
              <div className="space-y-4">
                {/* Khối Lời Chúa */}
                <div className="rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50/90 to-orange-50/40 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-amber-800">
                      <BookOpen className="h-4 w-4 text-amber-600" />
                      Lời Chúa
                      {scripture.theme ? (
                        <span className="hidden font-medium normal-case tracking-normal text-amber-700/80 sm:inline">
                          · {scripture.theme}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-amber-900 shadow-sm ring-1 ring-amber-200/70">
                        {scripture.reference}
                      </span>
                      <button
                        type="button"
                        onClick={handleNextScripture}
                        title="Đổi câu Lời Chúa khác"
                        aria-label="Đổi câu Lời Chúa khác"
                        className="rounded-full p-1 text-amber-700 transition hover:bg-amber-200/60 hover:text-amber-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                      >
                        <Shuffle className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <blockquote className="mt-3 text-base italic leading-relaxed text-slate-800 sm:text-[17px]">
                    “{scripture.text}”
                  </blockquote>
                </div>

                {/* Khối Lời dạy của các Thánh */}
                <div className="rounded-2xl border border-blue-100 bg-gradient-to-br from-slate-50 to-blue-50/45 p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-blue-800">
                      <Quote className="h-4 w-4 text-blue-600" />
                      Lời {saint.shortName} dạy
                    </div>
                    <button
                      type="button"
                      onClick={handleNextQuote}
                      title="Đổi lời dạy khác"
                      aria-label="Đổi lời dạy khác"
                      className="rounded-full p-1 text-blue-700 transition hover:bg-blue-100 hover:text-blue-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <blockquote className="mt-3 text-base font-semibold leading-relaxed text-slate-900 sm:text-lg">
                    “{quote.text}”
                  </blockquote>
                  {quote.context ? (
                    <p className="mt-2.5 text-xs font-medium text-slate-500">
                      — {quote.context}
                    </p>
                  ) : null}
                </div>
              </div>

              {/* Thanh tác vụ nhẹ: Đổi lời nhắn hoặc Vào hệ thống ngay */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-4">
                <button
                  type="button"
                  onClick={handleNextInspiration}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Xem vị Thánh tiếp theo ({saintIndex + 1}/{SAINTS_INSPIRATION.length})
                </button>

                {onContinue ? (
                  <button
                    type="button"
                    onClick={onContinue}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 sm:text-sm"
                  >
                    <span>
                      {continueLabel}
                      {countdownSeconds !== null && countdownSeconds > 0
                        ? ` (${countdownSeconds}s)`
                        : ""}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {/* Bộ sưu tập 10 vị Thánh — hiển thị lưới sinh động trên máy tính, cuộn mượt trên điện thoại */}
        <nav
          aria-label="Các Thánh đồng hành cùng nhà trường"
          className="scrollbar-thin flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-5 sm:overflow-visible sm:pb-0"
        >
          {SAINTS_INSPIRATION.map((item, idx) => {
            const active = idx === saintIndex;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSaint(idx)}
                aria-pressed={active}
                className={`group flex min-w-[160px] shrink-0 items-center gap-2.5 rounded-2xl border px-2.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 sm:min-w-0 ${
                  active
                    ? "border-amber-300/80 bg-white/15 text-white shadow-lg shadow-amber-950/20"
                    : "border-white/10 bg-white/[0.05] text-slate-300 hover:border-white/25 hover:bg-white/10 hover:text-white"
                }`}
              >
                <img
                  src={item.image.src}
                  alt={item.name}
                  width={40}
                  height={40}
                  className={`h-9 w-9 shrink-0 rounded-full object-cover object-top ring-2 transition ${
                    active
                      ? "ring-amber-300"
                      : "ring-white/20 group-hover:ring-white/40"
                  }`}
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold">{item.shortName}</p>
                  <p className="truncate text-[11px] text-slate-400">
                    {item.feastDay.replace(/^Lễ [^:]+:\s*/, "")}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>
      </div>
    </main>
  );
}
