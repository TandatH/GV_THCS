"use client";

import type { Role } from "@school/shared";
import { collection, doc, limit, onSnapshot, query, serverTimestamp, setDoc, where, type DocumentData } from "firebase/firestore";
import {
  ArrowLeftRight,
  Bell,
  BellRing,
  BookOpen,
  BookOpenCheck,
  Building2,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleUserRound,
  ClipboardCheck,
  Clock3,
  DoorOpen,
  FileCheck,
  FileSpreadsheet,
  GraduationCap,
  History,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  MessageSquareText,
  PanelLeftClose,
  PanelLeftOpen,
  ScanLine,
  School,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trophy,
  UsersRound,
  WalletCards,
  X,
  Lock,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/features/auth/use-auth";
import { useFeatureLocks, type FeatureKey } from "@/lib/feature-locks";
import { firestore } from "@/lib/firebase/client";
import {
  getNotificationPermission,
  isNotificationSupported,
  listenForegroundMessages,
  registerPushNotification,
  showDesktopNotification,
} from "@/lib/firebase/messaging";
import { cn, formatDate, initials } from "@/lib/utils";

import { AppLogo } from "./app-logo";
import { Button } from "./ui";

type MenuItem = { href: string; label: string; icon: LucideIcon };
type MenuGroup = {
  type: "group";
  id: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
  children: MenuItem[];
};
type NavItem = MenuItem | MenuGroup;
type NotificationRow = DocumentData & { id: string };

function isMenuGroup(item: NavItem): item is MenuGroup {
  return "type" in item && item.type === "group";
}

const menuByRole: Record<Role, NavItem[]> = {
  admin: [
    { href: "/dashboard", label: "Tổng quan", icon: LayoutDashboard },
    { href: "/admin/setup", label: "Thiết lập hệ thống", icon: ListChecks },
    { href: "/admin/teachers", label: "Giáo viên", icon: UsersRound },
    { href: "/admin/admins", label: "Quản trị viên", icon: ShieldCheck },
    { href: "/admin/departments", label: "Bộ môn", icon: School },
    { href: "/admin/subjects", label: "Môn học", icon: BookOpen },
    { href: "/admin/classes", label: "Lớp học", icon: GraduationCap },
    { href: "/bgh/grades", label: "Quản lý Điểm số", icon: FileSpreadsheet },
    { href: "/bgh/homeroom-reports", label: "Kiểm tra SỔ SH GVCN", icon: ClipboardCheck },
    {
      type: "group",
      id: "discipline",
      label: "Ban Thi Đua - Kỷ Luật",
      icon: Trophy,
      children: [
        { href: "/discipline/record", label: "Ghi nhận vi phạm", icon: ShieldAlert },
        { href: "/discipline/my-records", label: "Lịch sử ghi nhận", icon: History },
        { href: "/competition/review", label: "Duyệt vi phạm", icon: FileCheck },
        { href: "/competition/weekly-finalize", label: "Tổng kết & Ký điểm", icon: FileSpreadsheet },
        { href: "/competition/leaderboard", label: "Bảng xếp hạng thi đua", icon: Trophy },
        { href: "/teacher/homeroom/discipline", label: "Lớp chủ nhiệm thi đua", icon: GraduationCap },
        { href: "/teacher/homeroom/grades", label: "Lớp chủ nhiệm điểm số", icon: FileSpreadsheet },
        { href: "/teacher/homeroom/activity-book", label: "SỔ SH GVCN", icon: BookOpenCheck },
        { href: "/bgh/discipline", label: "Tổng quan thi đua BGH", icon: ShieldCheck },
        { href: "/admin/discipline/criteria", label: "Tiêu chí thi đua", icon: ListChecks },
        { href: "/admin/discipline/assignments", label: "Phân công thi đua", icon: ShieldCheck },
        { href: "/admin/discipline/assignments?tab=saodo", label: "Tài khoản Sao Đỏ", icon: Star },
        { href: "/admin/discipline/students", label: "Học sinh", icon: UsersRound },
        { href: "/admin/discipline/audit-logs", label: "Nhật ký thi đua", icon: History },
      ],
    },
    { href: "/admin/rooms", label: "Phòng học", icon: DoorOpen },
    { href: "/admin/campuses", label: "Cơ sở", icon: Building2 },
    { href: "/admin/school-years", label: "Năm học", icon: CalendarDays },
    { href: "/admin/semesters", label: "Học kỳ", icon: CalendarClock },
    { href: "/admin/time-slots", label: "Tiết học", icon: Clock3 },
    { href: "/admin/schedules", label: "Thời khóa biểu", icon: CalendarDays },
    {
      type: "group",
      id: "exam-schedules",
      label: "Lịch Kiểm Tra & Thi",
      icon: CalendarClock,
      children: [
        { href: "/admin/exam-schedules", label: "Quản lý Đợt thi", icon: CalendarDays },
        { href: "/admin/exam-schedules/swap-requests", label: "Duyệt đổi ca coi thi", icon: ArrowLeftRight },
        { href: "/teacher/omr-grader", label: "Quét phiếu trắc nghiệm", icon: ScanLine },
      ],
    },
    { href: "/admin/leave-requests", label: "Đơn nghỉ phép", icon: CalendarClock },
    { href: "/admin/evaluations", label: "Đánh giá chuyên môn", icon: Star },
    { href: "/admin/payroll", label: "Chấm công & Lương", icon: WalletCards },
    { href: "/admin/settings", label: "Cài đặt", icon: Settings },
  ],
  bgh: [
    { href: "/bgh/dashboard", label: "Tổng quan", icon: LayoutDashboard },
    { href: "/bgh/schedules", label: "Thời khóa biểu", icon: CalendarDays },
    {
      type: "group",
      id: "bgh-exam-schedules",
      label: "Lịch Kiểm Tra & Thi",
      icon: CalendarClock,
      children: [
        { href: "/admin/exam-schedules", label: "Quản lý Đợt thi", icon: CalendarDays },
        { href: "/admin/exam-schedules/swap-requests", label: "Duyệt đổi ca coi thi", icon: ArrowLeftRight },
        { href: "/teacher/omr-grader", label: "Quét phiếu trắc nghiệm", icon: ScanLine },
      ],
    },
    { href: "/bgh/teachers", label: "Giáo viên", icon: UsersRound },
    { href: "/bgh/classes", label: "Lớp học", icon: GraduationCap },
    { href: "/bgh/subjects", label: "Môn học", icon: BookOpen },
    { href: "/bgh/grades", label: "Quản lý Điểm số", icon: FileSpreadsheet },
    { href: "/bgh/homeroom-reports", label: "Kiểm tra SỔ SH GVCN", icon: ClipboardCheck },
    {
      type: "group",
      id: "discipline",
      label: "Ban Thi Đua - Kỷ Luật",
      icon: Trophy,
      children: [
        { href: "/bgh/discipline", label: "Tổng quan thi đua BGH", icon: ShieldCheck },
        { href: "/competition/review", label: "Duyệt vi phạm", icon: FileCheck },
        { href: "/competition/weekly-finalize", label: "Tổng kết & Ký điểm", icon: FileSpreadsheet },
        { href: "/competition/leaderboard", label: "Bảng xếp hạng thi đua", icon: Trophy },
        { href: "/discipline/record", label: "Ghi nhận vi phạm", icon: ShieldAlert },
        { href: "/discipline/my-records", label: "Lịch sử ghi nhận", icon: History },
        { href: "/teacher/homeroom/discipline", label: "Lớp chủ nhiệm thi đua", icon: GraduationCap },
        { href: "/teacher/homeroom/grades", label: "Lớp chủ nhiệm điểm số", icon: FileSpreadsheet },
        { href: "/teacher/homeroom/activity-book", label: "SỔ SH GVCN", icon: BookOpenCheck },
        { href: "/admin/discipline/criteria", label: "Tiêu chí thi đua", icon: ListChecks },
        { href: "/admin/discipline/assignments", label: "Phân công thi đua", icon: ShieldCheck },
        { href: "/admin/discipline/assignments?tab=saodo", label: "Tài khoản Sao Đỏ", icon: Star },
        { href: "/admin/discipline/students", label: "Học sinh", icon: UsersRound },
        { href: "/admin/discipline/audit-logs", label: "Nhật ký thi đua", icon: History },
      ],
    },
    { href: "/bgh/rooms", label: "Phòng học", icon: DoorOpen },
    { href: "/bgh/leave-requests", label: "Đơn nghỉ phép", icon: CalendarClock },
    { href: "/bgh/evaluations", label: "Đánh giá chuyên môn", icon: Star },
    { href: "/bgh/payroll", label: "Chấm công & Lương", icon: WalletCards },
  ],
  totruong: [
    { href: "/totruong/dashboard", label: "Tổng quan", icon: LayoutDashboard },
    { href: "/totruong/teachers", label: "Giáo viên tổ bộ môn", icon: UsersRound },
    { href: "/totruong/schedules", label: "Thời khóa biểu", icon: CalendarDays },
    { href: "/teacher/homeroom/grades", label: "Điểm số lớp chủ nhiệm", icon: FileSpreadsheet },
    { href: "/teacher/homeroom/activity-book", label: "SỔ SH GVCN", icon: BookOpenCheck },
    { href: "/teacher/exam-duty", label: "Lịch coi thi của tôi", icon: CalendarClock },
    { href: "/teacher/omr-grader", label: "Quét phiếu trắc nghiệm", icon: ScanLine },
    { href: "/totruong/leave-requests", label: "Đơn nghỉ phép", icon: CalendarClock },
    { href: "/totruong/evaluations", label: "Đánh giá chuyên môn", icon: ClipboardCheck },
    {
      type: "group",
      id: "discipline",
      label: "Ban Thi Đua - Kỷ Luật",
      icon: Trophy,
      children: [
        { href: "/discipline/record", label: "Ghi nhận vi phạm", icon: ShieldAlert },
        { href: "/discipline/my-records", label: "Lịch sử ghi nhận", icon: History },
        { href: "/competition/review", label: "Duyệt vi phạm", icon: FileCheck },
        { href: "/competition/weekly-finalize", label: "Tổng kết & Ký điểm", icon: FileSpreadsheet },
        { href: "/competition/leaderboard", label: "Bảng xếp hạng thi đua", icon: Trophy },
        { href: "/teacher/homeroom/discipline", label: "Lớp chủ nhiệm thi đua", icon: GraduationCap },
        { href: "/teacher/homeroom/grades", label: "Lớp chủ nhiệm điểm số", icon: FileSpreadsheet },
        { href: "/admin/discipline/criteria", label: "Tiêu chí thi đua", icon: ListChecks },
        { href: "/admin/discipline/assignments", label: "Phân công thi đua", icon: ShieldCheck },
      ],
    },
    { href: "/teacher/notifications", label: "Thông báo", icon: MessageSquareText },
    { href: "/teacher/change-password", label: "Đổi mật khẩu", icon: KeyRound },
  ],
  giaovien: [
    { href: "/teacher/dashboard", label: "Tổng quan", icon: LayoutDashboard },
    { href: "/teacher/schedule", label: "Lịch dạy", icon: CalendarDays },
    { href: "/teacher/homeroom/grades", label: "Điểm số lớp chủ nhiệm", icon: FileSpreadsheet },
    { href: "/teacher/homeroom/activity-book", label: "SỔ SH GVCN", icon: BookOpenCheck },
    { href: "/teacher/exam-duty", label: "Lịch coi thi của tôi", icon: CalendarClock },
    { href: "/teacher/omr-grader", label: "Quét phiếu trắc nghiệm", icon: ScanLine },
    { href: "/teacher/availability", label: "Đăng ký giờ trống", icon: BookOpenCheck },
    { href: "/teacher/leave-requests", label: "Đơn nghỉ phép", icon: CalendarClock },
    { href: "/teacher/evaluations", label: "Kết quả đánh giá", icon: Star },
    { href: "/teacher/attendance", label: "Chấm công", icon: ClipboardCheck },
    { href: "/teacher/payroll", label: "Bảng thù lao", icon: WalletCards },
    {
      type: "group",
      id: "discipline",
      label: "Ban Thi Đua - Kỷ Luật",
      icon: Trophy,
      children: [
        { href: "/discipline/record", label: "Ghi nhận vi phạm", icon: ShieldAlert },
        { href: "/discipline/my-records", label: "Lịch sử ghi nhận", icon: History },
        { href: "/teacher/homeroom/discipline", label: "Lớp chủ nhiệm thi đua", icon: GraduationCap },
        { href: "/teacher/homeroom/grades", label: "Lớp chủ nhiệm điểm số", icon: FileSpreadsheet },
        { href: "/competition/review", label: "Duyệt vi phạm", icon: FileCheck },
        { href: "/competition/weekly-finalize", label: "Tổng kết & Ký điểm", icon: FileSpreadsheet },
        { href: "/competition/leaderboard", label: "Bảng xếp hạng thi đua", icon: Trophy },
        { href: "/admin/discipline/criteria", label: "Tiêu chí thi đua", icon: ListChecks },
        { href: "/admin/discipline/assignments", label: "Phân công thi đua", icon: ShieldCheck },
      ],
    },
    { href: "/teacher/notifications", label: "Thông báo", icon: MessageSquareText },
    { href: "/teacher/change-password", label: "Đổi mật khẩu", icon: KeyRound },
  ],
};

const hrefToFeatureKey: Record<string, FeatureKey> = {
  "/teacher/homeroom/discipline": "homeroom_discipline",
  "/teacher/homeroom/grades": "homeroom_grades",
  "/teacher/homeroom/activity-book": "homeroom_activity_book",
  "/competition/leaderboard": "competition_leaderboard",
  "/discipline/record": "discipline_record",
  "/competition/review": "competition_review",
  "/competition/weekly-finalize": "competition_weekly_finalize",
  "/teacher/schedule": "teacher_schedule",
  "/teacher/availability": "teacher_availability",
  "/teacher/leave-requests": "teacher_leave_requests",
  "/teacher/exam-duty": "teacher_exam_duty",
  "/teacher/attendance": "teacher_attendance",
  "/teacher/payroll": "teacher_payroll",
  "/teacher/evaluations": "teacher_evaluations",
  "/teacher/omr-grader": "teacher_omr_grader",
};

const roleLabel: Record<Role, string> = {
  admin: "Quản trị viên",
  bgh: "Ban Giám Hiệu",
  totruong: "Tổ trưởng bộ môn",
  giaovien: "Giáo viên",
};

function formatRoleLabel(role: Role | null, claims: Record<string, unknown> | null) {
  if (!role) return "Chưa cấp quyền";
  if (claims?.userType === "sao_do" || claims?.isSaoDo) {
    return "Đội Sao Đỏ";
  }
  const isTeaching = Boolean(claims?.teacherId);
  const teachingSuffix = isTeaching && role !== "giaovien" ? " • Kiêm giảng dạy" : "";

  if (claims?.disciplineRole === "discipline_and_competition_head") {
    return `${roleLabel[role]} • Trưởng ban Kỷ luật & Thi đua`;
  }
  if (claims?.isDisciplineHead || claims?.disciplineRole === "discipline_head") {
    return `${roleLabel[role]} • Trưởng ban Kỷ luật`;
  }
  if (claims?.isCompetitionHead || claims?.disciplineRole === "competition_head") {
    return `${roleLabel[role]} • Trưởng ban Thi đua`;
  }
  if (claims?.isCompetitionCommittee) {
    return `${roleLabel[role]} • Ban Thi đua`;
  }
  if (claims?.isDisciplineCommittee) {
    return `${roleLabel[role]} • Ban Kỷ luật`;
  }

  if (role === "bgh") {
    const position = claims?.bghPosition === "hieutruong" ? "Hiệu trưởng" : "Phó Hiệu trưởng";
    const level = claims?.schoolLevel === "primary"
      ? "Tiểu học"
      : claims?.schoolLevel === "secondary"
        ? "THCS"
        : "Toàn trường";
    return `${position} (${level})${teachingSuffix}`;
  }
  return `${roleLabel[role]}${teachingSuffix}`;
}

function getNavItemsForRole(role: Role | null, claims: Record<string, unknown> | null): NavItem[] {
  if (!role) return [];
  const base = menuByRole[role] || [];
  if (role === "bgh") {
    const isPrincipal = claims?.bghPosition === "hieutruong";
    return base
      .filter((item) => {
        // Phó Hiệu trưởng chỉ quản lý chuyên môn, không xem chấm công & lương
        if (!isPrincipal && "href" in item && item.href === "/bgh/payroll") {
          return false;
        }
        return true;
      })
      .map((item) => {
        if ("href" in item && item.href === "/bgh/teachers") {
          return {
            ...item,
            label: isPrincipal ? "Hồ sơ giáo viên" : "Phân công chuyên môn",
          };
        }
        return item;
      });
  }
  return base;
}

function Sidebar({ collapsed, mobile, onClose }: { collapsed: boolean; mobile?: boolean; onClose?: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { claims, role, user, signOutUser } = useAuth();
  const { isLocked } = useFeatureLocks();
  const isTeacherRole = role === "giaovien" || role === "totruong";
  const isSaoDo = Boolean(claims?.userType === "sao_do" || claims?.isSaoDo);
  const saoDoItems: MenuItem[] = [
    { href: "/discipline/record", label: "Ghi nhận vi phạm", icon: ShieldAlert },
    { href: "/discipline/my-records", label: "Lịch sử ghi nhận", icon: History },
    { href: "/teacher/change-password", label: "Đổi mật khẩu", icon: KeyRound },
  ];
  const items = useMemo(() => {
    if (isSaoDo) return saoDoItems;
    return getNavItemsForRole(role, claims);
  }, [claims, isSaoDo, role, saoDoItems]);
  const hasTeachingProfile = !isSaoDo && Boolean(claims?.teacherId) && role !== "giaovien";
  const teachingItems = [
    { href: "/teacher/schedule", label: "Lịch giảng dạy", icon: CalendarDays },
    { href: "/teacher/availability", label: "Đăng ký giờ trống", icon: BookOpenCheck },
    { href: "/teacher/leave-requests", label: "Đơn nghỉ phép", icon: CalendarClock },
  ];

  // Quản lý trạng thái đóng/mở của các nhóm menu collapsible (mặc định mở nếu có trang con đang active)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = { discipline: false };
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("sidebar_open_groups");
        if (saved) return JSON.parse(saved);
      } catch {}
    }
    return initial;
  });

  // Tự động mở nhóm khi truy cập vào bất kỳ trang con nào của nhóm đó
  useEffect(() => {
    for (const item of items) {
      if (isMenuGroup(item)) {
        const hasActiveChild = item.children.some(
          (child) => pathname === child.href || (child.href !== "/dashboard" && pathname.startsWith(`${child.href}/`)),
        );
        if (hasActiveChild) {
          setOpenGroups((prev) => {
            if (prev[item.id]) return prev;
            const next = { ...prev, [item.id]: true };
            if (typeof window !== "undefined") {
              try {
                localStorage.setItem("sidebar_open_groups", JSON.stringify(next));
              } catch {}
            }
            return next;
          });
        }
      }
    }
  }, [pathname, items]);

  function toggleGroup(id: string) {
    setOpenGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("sidebar_open_groups", JSON.stringify(next));
        } catch {}
      }
      return next;
    });
  }

  async function logout() {
    await signOutUser();
    router.replace("/login");
  }

  return (
    <aside
      className={cn(
        "flex h-full flex-col border-r border-slate-800/70 bg-slate-950 text-slate-100 transition-all",
        !mobile && (collapsed ? "w-[84px]" : "w-[268px]"),
        mobile && "w-[290px] max-w-[86vw]",
      )}
    >
      <div className="flex h-[74px] items-center gap-3 border-b border-slate-800 px-5">
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-md shadow-blue-950/30">
          <AppLogo className="h-full w-full object-contain" />
        </div>
        {!collapsed || mobile ? (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">GV Manager</p>
            <p className="truncate text-xs text-slate-400">Quản lý giáo viên</p>
          </div>
        ) : null}
        {mobile ? (
          <button className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white" onClick={onClose}>
            <X className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      <nav className="scrollbar-thin flex-1 space-y-1 overflow-y-auto px-3 py-5">
        {items.map((item) => {
          if (isMenuGroup(item)) {
            const hasActiveChild = item.children.some(
              (child) => pathname === child.href || (child.href !== "/dashboard" && pathname.startsWith(`${child.href}/`)),
            );
            const isOpen = Boolean(openGroups[item.id]);
            const GroupIcon = item.icon;

            return (
              <div key={item.id} className="space-y-1">
                <button
                  type="button"
                  onClick={() => toggleGroup(item.id)}
                  className={cn(
                    "group flex w-full min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition select-none text-left",
                    hasActiveChild
                      ? "bg-slate-900/90 text-amber-300 border border-amber-500/30 shadow-sm"
                      : "text-slate-300 hover:bg-slate-800/80 hover:text-white",
                    collapsed && !mobile && "justify-center px-0",
                  )}
                  title={collapsed && !mobile ? item.label : undefined}
                  aria-expanded={isOpen}
                >
                  <div
                    className={cn(
                      "flex items-center justify-center rounded-lg p-0.5 transition",
                      hasActiveChild ? "text-amber-400" : "text-amber-400/90 group-hover:text-amber-300",
                    )}
                  >
                    <GroupIcon className="h-5 w-5 shrink-0" />
                  </div>

                  {!collapsed || mobile ? (
                    <>
                      <span className="truncate flex-1 font-bold">{item.label}</span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 border border-amber-500/30">
                          {item.children.length}
                        </span>
                        <ChevronDown
                          className={cn(
                            "h-4 w-4 text-slate-400 transition-transform duration-200",
                            isOpen && "rotate-180 text-amber-300",
                          )}
                        />
                      </span>
                    </>
                  ) : null}
                </button>

                {/* DANH SÁCH MỤC CON SỔ RA */}
                {isOpen ? (
                  <div
                    className={cn(
                      "space-y-1 transition-all",
                      !collapsed || mobile
                        ? "ml-4 border-l border-amber-500/30 pl-2.5 my-1"
                        : "space-y-1 my-1",
                    )}
                  >
                    {item.children.map(({ href, label, icon: SubIcon }) => {
                      const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
                      const featKey = hrefToFeatureKey[href];
                      const itemLocked = Boolean(featKey && isLocked(featKey) && isTeacherRole);

                      return (
                        <Link
                          key={href}
                          href={href}
                          onClick={mobile ? onClose : undefined}
                          className={cn(
                            "group flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 text-xs font-medium transition",
                            active
                              ? "bg-blue-600 text-white font-semibold shadow-sm shadow-blue-950/30"
                              : "text-slate-400 hover:bg-slate-800/80 hover:text-white",
                            collapsed && !mobile && "justify-center px-0 min-h-9",
                          )}
                          title={itemLocked ? `${label} (Đang tạm khóa)` : (collapsed && !mobile ? label : undefined)}
                        >
                          <SubIcon
                            className={cn(
                              "h-4 w-4 shrink-0",
                              active ? "text-white" : "text-slate-400 group-hover:text-slate-200",
                            )}
                          />
                          {!collapsed || mobile ? (
                            <>
                              <span className="truncate flex-1">{label}</span>
                              {itemLocked ? <Lock className="h-3 w-3 text-amber-400 shrink-0 opacity-80" /> : null}
                            </>
                          ) : null}
                          {active && (!collapsed || mobile) ? (
                            <span className="ml-auto h-1.5 w-1.5 rounded-full bg-white shadow-sm" />
                          ) : null}
                        </Link>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          }

          const { href, label, icon: Icon } = item;
          const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
          const featKey = hrefToFeatureKey[href];
          const itemLocked = Boolean(featKey && isLocked(featKey) && isTeacherRole);

          return (
            <Link
              key={href}
              href={href}
              onClick={mobile ? onClose : undefined}
              className={cn(
                "group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition",
                active
                  ? "bg-blue-600 text-white shadow-md shadow-blue-950/30"
                  : "text-slate-300 hover:bg-slate-800/80 hover:text-white",
                collapsed && !mobile && "justify-center px-0",
              )}
              title={itemLocked ? `${label} (Đang tạm khóa)` : (collapsed && !mobile ? label : undefined)}
            >
              <Icon className="h-5 w-5 shrink-0" />
              {!collapsed || mobile ? (
                <>
                  <span className="truncate flex-1">{label}</span>
                  {itemLocked ? <Lock className="h-3.5 w-3.5 text-amber-400 shrink-0 opacity-80" /> : null}
                </>
              ) : null}
              {active && (!collapsed || mobile) ? <ChevronRight className="ml-auto h-4 w-4 opacity-70" /> : null}
            </Link>
          );
        })}

        {hasTeachingProfile ? (
          <>
            <div className="my-3 border-t border-slate-800/80" />
            {!collapsed || mobile ? (
              <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-blue-400">
                Lịch dạy cá nhân
              </p>
            ) : null}
            {teachingItems.map(({ href, label, icon: Icon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              const featKey = hrefToFeatureKey[href];
              const itemLocked = Boolean(featKey && isLocked(featKey) && isTeacherRole);

              return (
                <Link
                  key={href}
                  href={href}
                  onClick={mobile ? onClose : undefined}
                  className={cn(
                    "group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition",
                    active
                      ? "bg-blue-600 text-white shadow-md shadow-blue-950/30"
                      : "text-slate-300 hover:bg-slate-800/80 hover:text-white",
                    collapsed && !mobile && "justify-center px-0",
                  )}
                  title={itemLocked ? `${label} (Đang tạm khóa)` : (collapsed && !mobile ? label : undefined)}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  {!collapsed || mobile ? (
                    <>
                      <span className="truncate flex-1">{label}</span>
                      {itemLocked ? <Lock className="h-3.5 w-3.5 text-amber-400 shrink-0 opacity-80" /> : null}
                    </>
                  ) : null}
                  {active && (!collapsed || mobile) ? <ChevronRight className="ml-auto h-4 w-4 opacity-70" /> : null}
                </Link>
              );
            })}
          </>
        ) : null}
      </nav>

      <div className="border-t border-slate-800 p-3">
        <div className={cn("rounded-xl bg-slate-900 p-3", collapsed && !mobile && "grid place-items-center p-2")}>
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-blue-500/20 text-sm font-bold text-blue-200">
              {initials(user?.displayName || user?.email)}
            </div>
            {!collapsed || mobile ? (
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{user?.displayName || user?.email || "Tài khoản"}</p>
                <p className="truncate text-xs text-slate-400">{formatRoleLabel(role, claims)}</p>
              </div>
            ) : null}
          </div>
          {!collapsed || mobile ? (
            <button
              onClick={logout}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-300 transition hover:border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-200"
            >
              <LogOut className="h-4 w-4" />
              Đăng xuất
            </button>
          ) : null}
        </div>
        {!collapsed || mobile ? (
          <p className="mt-2.5 text-center text-[11px] text-slate-500">
            Phát triển bởi <span className="font-semibold text-slate-400">TanDat_HCMUTE</span>
          </p>
        ) : null}
      </div>
    </aside>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { role, user, claims } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [notificationError, setNotificationError] = useState("");
  const [permissionState, setPermissionState] = useState<NotificationPermission | "unsupported">("default");
  const [enablingPush, setEnablingPush] = useState(false);
  const isInitialSnapshotRef = useRef(true);

  useEffect(() => {
    setPermissionState(getNotificationPermission());
  }, []);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    listenForegroundMessages().then((fn) => {
      unsub = fn;
    });
    return () => {
      if (unsub) unsub();
    };
  }, []);

  const current = useMemo(() => {
    if (!role) return null;
    const baseItems = getNavItemsForRole(role, claims);
    const flattened: { href: string; label: string }[] = [];
    for (const item of baseItems) {
      if (isMenuGroup(item)) {
        flattened.push(...item.children);
      } else {
        flattened.push(item);
      }
    }
    const teachingItems = claims?.teacherId ? [
      { href: "/teacher/schedule", label: "Lịch giảng dạy" },
      { href: "/teacher/availability", label: "Đăng ký giờ trống" },
      { href: "/teacher/leave-requests", label: "Đơn nghỉ phép" },
    ] : [];
    return [...flattened, ...teachingItems].find(
      (item) => pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`)),
    );
  }, [pathname, role, claims]);

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      return;
    }
    setNotificationError("");
    isInitialSnapshotRef.current = true;
    return onSnapshot(
      query(collection(firestore, "notifications"), where("userId", "==", user.uid), limit(30)),
      (snapshot) => {
        const rows: NotificationRow[] = snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
        setNotifications(rows.sort((first, second) => Number(second.createdAt?.seconds || 0) - Number(first.createdAt?.seconds || 0)));

        if (!isInitialSnapshotRef.current) {
          snapshot.docChanges().forEach((change) => {
            if (change.type === "added") {
              const data = change.doc.data();
              if (data.read !== true) {
                showDesktopNotification(data.title || "Thông báo mới", {
                  body: data.body || "Có cập nhật mới từ nhà trường.",
                  data: { url: data.href || "/teacher/notifications" },
                });
              }
            }
          });
        } else {
          isInitialSnapshotRef.current = false;
        }
      },
      () => setNotificationError("Không thể tải thông báo."),
    );
  }, [user]);

  const unreadCount = notifications.filter((notification) => notification.read !== true).length;

  async function handleEnableDesktopNotification() {
    if (!user) return;
    setEnablingPush(true);
    try {
      const result = await registerPushNotification(user.uid);
      setPermissionState(getNotificationPermission());
      if (result.success) {
        toast.success("Đã bật thông báo ngoài màn hình thành công!");
        showDesktopNotification("🔔 Thông báo ngoài màn hình đã kích hoạt!", {
          body: "Bạn sẽ nhận được thông báo lịch dạy và tin nhắn mới ngay tại góc màn hình.",
          data: { url: "/teacher/notifications" },
        });
      } else {
        toast.error(result.error || "Không thể bật thông báo.");
      }
    } finally {
      setEnablingPush(false);
    }
  }

  function handleTestNotification() {
    const notif = showDesktopNotification("🔔 Kiểm tra thông báo màn hình", {
      body: "Chúc mừng! Hệ thống quản lý giáo viên đã kết nối thông báo ngoài màn hình thành công.",
      data: { url: "/teacher/notifications" },
    });
    if (notif) {
      toast.success("Đã gửi thông báo thử nghiệm ra ngoài màn hình!");
    } else {
      toast.error("Vui lòng cấp quyền thông báo trên trình duyệt trước.");
    }
  }

  async function markNotificationRead(notification: NotificationRow) {
    if (!user || notification.read === true) return;
    await setDoc(doc(firestore, "notifications", notification.id), {
      read: true,
      readAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    }, { merge: true });
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="fixed inset-y-0 left-0 z-40 hidden lg:block">
        <Sidebar collapsed={collapsed} />
      </div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button className="absolute inset-0 bg-slate-950/55 backdrop-blur-sm" onClick={() => setMobileOpen(false)} aria-label="Đóng menu" />
          <div className="relative h-full w-fit shadow-2xl">
            <Sidebar collapsed={false} mobile onClose={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className={cn("transition-[padding] duration-200", collapsed ? "lg:pl-[84px]" : "lg:pl-[268px]")}>
        <header className="sticky top-0 z-30 flex h-[74px] items-center gap-3 border-b border-border bg-card/90 px-4 backdrop-blur-xl sm:px-6">
          <Button className="lg:hidden" variant="ghost" size="sm" onClick={() => setMobileOpen(true)} aria-label="Mở menu">
            <Menu className="h-5 w-5" />
          </Button>
          <div className="flex items-center lg:hidden">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-0.5 shadow-sm border border-border">
              <AppLogo className="h-full w-full object-contain" />
            </div>
          </div>
          <Button className="hidden lg:inline-flex" variant="ghost" size="sm" onClick={() => setCollapsed((value) => !value)} aria-label="Thu gọn menu">
            {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">Hệ thống quản lý giáo viên</p>
            <p className="truncate text-sm font-bold sm:text-base">{current?.label || "Tổng quan"}</p>
          </div>
          <div className="relative">
            <button className="relative rounded-xl p-2.5 text-muted-foreground transition hover:bg-muted hover:text-foreground" aria-label="Thông báo" onClick={() => setNotificationOpen((value) => !value)}>
              <Bell className="h-5 w-5" />
              {unreadCount > 0 ? <span className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-card">{unreadCount > 9 ? "9+" : unreadCount}</span> : null}
            </button>
            {notificationOpen ? (
              <div className="absolute right-0 top-12 z-50 w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <div>
                    <p className="font-bold">Thông báo</p>
                    <p className="text-xs text-muted-foreground">{unreadCount > 0 ? `${unreadCount} thông báo chưa đọc` : "Không có thông báo chưa đọc"}</p>
                  </div>
                  {unreadCount > 0 ? (
                    <Link
                      href="/teacher/notifications"
                      onClick={() => setNotificationOpen(false)}
                      className="text-xs font-semibold text-blue-600 hover:underline"
                    >
                      Xem tất cả
                    </Link>
                  ) : null}
                </div>

                {permissionState !== "granted" && permissionState !== "unsupported" ? (
                  <div className="border-b border-border bg-blue-50/70 p-3 dark:bg-blue-950/30">
                    <div className="flex items-start gap-2.5">
                      <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                      <div className="min-w-0 flex-1 text-xs">
                        <p className="font-semibold text-foreground">Bật thông báo ngoài màn hình</p>
                        <p className="mt-0.5 text-muted-foreground leading-relaxed">
                          Nhận chuông và tin báo lịch dạy ngay góc màn hình kể cả khi thu nhỏ web.
                        </p>
                        <Button
                          size="sm"
                          variant="primary"
                          className="mt-2 h-7 text-xs px-3"
                          loading={enablingPush}
                          onClick={handleEnableDesktopNotification}
                        >
                          Kích hoạt ngay
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : permissionState === "granted" ? (
                  <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2 text-xs">
                    <span className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                      Thông báo màn hình: Đang bật
                    </span>
                    <button
                      onClick={handleTestNotification}
                      className="text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      Gửi thử chuông
                    </button>
                  </div>
                ) : null}

                {notificationError ? <div className="px-4 py-3 text-sm text-rose-700">{notificationError}</div> : notifications.length === 0 ? (
                  <div className="px-4 py-8 text-center text-sm text-muted-foreground">Chưa có thông báo.</div>
                ) : (
                  <div className="max-h-96 overflow-y-auto py-1">
                    {notifications.map((notification) => {
                      const content = (
                        <div className="flex gap-3 px-4 py-3 text-left transition hover:bg-muted">
                          <span className={cn("mt-1 h-2.5 w-2.5 shrink-0 rounded-full", notification.read === true ? "bg-muted-foreground/30" : "bg-rose-500")} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{notification.title || "Thông báo"}</span>
                            <span className="mt-1 block line-clamp-2 text-xs leading-5 text-muted-foreground">{notification.body || "Có cập nhật mới liên quan đến tài khoản của bạn."}</span>
                            <span className="mt-1 block text-[11px] text-muted-foreground">{formatDate(notification.createdAt)}</span>
                          </span>
                        </div>
                      );
                      return notification.href ? (
                        <Link key={notification.id} href={String(notification.href)} onClick={() => { void markNotificationRead(notification); setNotificationOpen(false); }}>{content}</Link>
                      ) : (
                        <button key={notification.id} className="w-full" onClick={() => markNotificationRead(notification)}>{content}</button>
                      );
                    })}
                  </div>
                )}
              </div>

            ) : null}
          </div>
          <div className="hidden items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 sm:flex">
            <CircleUserRound className="h-5 w-5 text-primary" />
            <div className="max-w-44">
              <p className="truncate text-xs font-semibold">{user?.displayName || user?.email}</p>
              <p className="truncate text-[11px] text-muted-foreground">{role ? roleLabel[role] : "Chưa cấp quyền"}</p>
            </div>
          </div>
        </header>

        <main className="app-grid-bg min-h-[calc(100vh-74px)] p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-[1500px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
