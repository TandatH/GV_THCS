"use client";

import type { Role } from "@school/shared";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { AppLogo } from "@/components/app-logo";
import {
  ConnectionSplash,
  SPLASH_HOLD_SECONDS,
  SPLASH_SEEN_KEY,
} from "@/components/connection-splash";
import { Button, Card } from "@/components/ui";

import { useAuth } from "./use-auth";

export function RoleGuard({
  allowedRoles,
  children,
}: {
  allowedRoles: readonly Role[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { loading, role, user, authError, signOutUser } = useAuth();
  const allowed = role !== null && allowedRoles.includes(role);

  const [splashDone, setSplashDone] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(SPLASH_HOLD_SECONDS);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(SPLASH_SEEN_KEY) === "1") {
        setSplashDone(true);
        setSecondsLeft(0);
      }
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage
    }
  }, []);

  const completeSplash = useCallback(() => {
    try {
      window.sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage
    }
    setSecondsLeft(0);
    setSplashDone(true);
  }, []);

  useEffect(() => {
    if (splashDone) return;
    if (secondsLeft <= 0) {
      if (!loading) completeSplash();
      return;
    }
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [splashDone, secondsLeft, loading, completeSplash]);

  useEffect(() => {
    if (splashDone && !loading && !user) router.replace("/login");
  }, [splashDone, loading, router, user]);

  useEffect(() => {
    if (splashDone && !loading && user && role && !allowed) router.replace("/unauthorized");
  }, [splashDone, allowed, loading, role, router, user]);

  if (!splashDone || loading || !user) {
    return (
      <ConnectionSplash
        statusText={
          loading
            ? "Đang kiểm tra phiên làm việc…"
            : user
              ? "Kết nối thành công — Chuẩn bị vào hệ thống"
              : "Đang chuyển đến trang đăng nhập"
        }
        countdownSeconds={!splashDone ? secondsLeft : null}
        onContinue={!loading ? completeSplash : undefined}
        continueLabel={user ? "Vào hệ thống ngay" : "Đến trang đăng nhập"}
      />
    );
  }

  if (!role || authError) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6">
        <Card className="w-full max-w-lg p-8 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-white p-1 shadow-sm border border-slate-100">
            <AppLogo className="h-full w-full object-contain" />
          </div>
          <h1 className="mt-5 text-xl font-bold">Tài khoản chưa được phân quyền</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Tài khoản đã đăng nhập thành công nhưng chưa được phân quyền vai trò trong hệ thống. Vui lòng liên hệ quản trị viên để được kích hoạt tài khoản.
          </p>
          <Button
            className="mt-6"
            variant="secondary"
            onClick={async () => {
              await signOutUser();
              router.replace("/login");
            }}
          >
            <LogOut className="h-4 w-4" />
            Đăng xuất
          </Button>
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Phát triển bởi <span className="font-semibold text-slate-800">TanDat_HCMUTE</span>
          </p>
        </Card>
      </main>
    );
  }

  if (!allowed) return null;

  return <>{children}</>;
}
