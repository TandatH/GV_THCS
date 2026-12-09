"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  ConnectionSplash,
  SPLASH_HOLD_SECONDS,
  SPLASH_SEEN_KEY,
} from "@/components/connection-splash";
import { dashboardPathForRole } from "@/features/auth/auth-provider";
import { useAuth } from "@/features/auth/use-auth";

export default function HomePage() {
  const router = useRouter();
  const { loading, user, role, claims } = useAuth();
  const navigatedRef = useRef(false);
  const [secondsLeft, setSecondsLeft] = useState(SPLASH_HOLD_SECONDS);

  const destination =
    !loading && !user
      ? "/login"
      : !loading && user && role
        ? dashboardPathForRole(role, claims)
        : "/dashboard";

  const goToDestination = useCallback(() => {
    if (navigatedRef.current) return;
    navigatedRef.current = true;
    try {
      window.sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage
    }
    router.replace(destination);
  }, [destination, router]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [secondsLeft]);

  useEffect(() => {
    if (!loading && secondsLeft <= 0) {
      goToDestination();
    }
  }, [loading, secondsLeft, goToDestination]);

  return (
    <ConnectionSplash
      statusText={
        loading
          ? "Đang kết nối đến hệ thống…"
          : user
            ? "Sẵn sàng vào hệ thống"
            : "Sẵn sàng chuyển đến trang đăng nhập"
      }
      countdownSeconds={secondsLeft}
      onContinue={loading ? undefined : goToDestination}
      continueLabel={user ? "Vào hệ thống ngay" : "Đến trang đăng nhập"}
    />
  );
}
