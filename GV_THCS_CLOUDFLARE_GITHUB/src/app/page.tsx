"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

import { ConnectionSplash } from "@/components/connection-splash";
import { dashboardPathForRole } from "@/features/auth/auth-provider";
import { useAuth } from "@/features/auth/use-auth";

const SPLASH_HOLD_MS = 2200;

export default function HomePage() {
  const router = useRouter();
  const { loading, user, role, claims } = useAuth();
  const navigatedRef = useRef(false);

  const destination =
    !loading && !user
      ? "/login"
      : !loading && user && role
        ? dashboardPathForRole(role, claims)
        : "/dashboard";

  const goToDestination = useCallback(() => {
    if (navigatedRef.current) return;
    navigatedRef.current = true;
    router.replace(destination);
  }, [destination, router]);

  useEffect(() => {
    if (loading) return;
    const timer = window.setTimeout(goToDestination, SPLASH_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [loading, goToDestination]);

  return (
    <ConnectionSplash
      statusText={
        loading
          ? "Đang kết nối đến hệ thống…"
          : user
            ? "Kết nối thành công — Đang vào hệ thống…"
            : "Đang chuyển đến trang đăng nhập…"
      }
      onContinue={loading ? undefined : goToDestination}
      continueLabel={user ? "Vào hệ thống ngay" : "Đến trang đăng nhập"}
    />
  );
}
