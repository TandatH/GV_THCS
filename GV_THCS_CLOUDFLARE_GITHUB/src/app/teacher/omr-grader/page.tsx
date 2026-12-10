"use client";

import { collection, getDocs } from "firebase/firestore";
import {
  BarChart3,
  Camera,
  CheckCircle2,
  ClipboardList,
  Cloud,
  CloudOff,
  Download,
  Eye,
  FileSpreadsheet,
  Plus,
  Printer,
  ScanLine,
  Search,
  Sparkles,
  Trash2,
  Users,
  Wand2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { OmrCameraScanner, type OmrStudentRef } from "@/components/omr/omr-camera-scanner";
import { OmrSheetPreviewModal } from "@/components/omr/omr-sheet-preview-modal";
import { PageHeader } from "@/components/page-header";
import { Shell } from "@/components/shell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  Modal,
} from "@/components/ui";
import { RoleGuard } from "@/features/auth/role-guard";
import { useAuth } from "@/features/auth/use-auth";
import { AdminFeatureLockButton, FeatureLockGuard } from "@/lib/feature-locks";
import { firestore } from "@/lib/firebase/client";
import { exportOmrResultsExcel } from "@/lib/omr/excel-export";
import {
  deleteOmrExamCloud,
  deleteOmrResultCloud,
  loadOmrExams,
  loadOmrResults,
  saveOmrExams,
  saveOmrResultCloud,
  saveOmrResults,
  subscribeOmrExamsCloud,
  subscribeOmrResultsCloud,
  upsertOmrExamCloud,
  type OmrSyncState,
} from "@/lib/omr/storage";
import { OMR_TEMPLATE_LIST, OMR_TEMPLATES, parseAnswerKeyString } from "@/lib/omr/templates";
import {
  ANSWER_CHOICES,
  type AnswerChoice,
  type OmrExam,
  type OmrGradedResult,
  type OmrTemplateId,
} from "@/lib/omr/types";

type ActiveTab = "setup" | "scan" | "results";

const DEFAULT_SUBJECT_SUGGESTIONS = [
  "Toán học",
  "Ngữ văn",
  "Tiếng Anh",
  "Khoa học tự nhiên",
  "Lịch sử và Địa lí",
  "Giáo dục công dân",
  "Tin học",
  "Công nghệ",
  "Vật lí",
  "Hóa học",
  "Sinh học",
];

export default function TeacherOmrGraderPage() {
  const { user } = useAuth();
  const uid = user?.uid ?? "guest";

  const [activeTab, setActiveTab] = useState<ActiveTab>("setup");
  const [exams, setExams] = useState<OmrExam[]>([]);
  const [results, setResults] = useState<OmrGradedResult[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [syncState, setSyncState] = useState<OmrSyncState>("connecting");

  const [subjectOptions, setSubjectOptions] = useState<string[]>(DEFAULT_SUBJECT_SUGGESTIONS);
  const [students, setStudents] = useState<OmrStudentRef[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>("");
  const [selectedExamCode, setSelectedExamCode] = useState<string>("");

  // Create exam modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSubject, setNewSubject] = useState("");
  const [newClassName, setNewClassName] = useState("");
  const [newTemplateId, setNewTemplateId] = useState<OmrTemplateId>("20");
  const [newMaxScore, setNewMaxScore] = useState("10");
  const [newInitialCode, setNewInitialCode] = useState("101");

  // Add exam code inline state
  const [addingCode, setAddingCode] = useState(false);
  const [nextCodeInput, setNextCodeInput] = useState("");

  // Quick paste answer string
  const [quickPasteText, setQuickPasteText] = useState("");

  // Sheet export modal
  const [sheetPreviewOpen, setSheetPreviewOpen] = useState(false);

  // Results tab filter & image lightbox
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCode, setFilterCode] = useState("all");
  const [inspectResult, setInspectResult] = useState<OmrGradedResult | null>(null);

  // Load cached local data immediately, then subscribe to Firestore real-time cloud sync (PC <-> Phone)
  useEffect(() => {
    const savedExams = loadOmrExams(uid);
    const savedResults = loadOmrResults(uid);
    setExams(savedExams);
    setResults(savedResults);
    if (savedExams.length > 0) {
      setSelectedExamId((prev) => prev || savedExams[0].id);
      setSelectedExamCode((prev) => prev || (savedExams[0].examCodes[0]?.code ?? ""));
    }
    setLoaded(true);

    const unsubExams = subscribeOmrExamsCloud(
      uid,
      (cloudExams) => {
        setExams(cloudExams);
        setSelectedExamId((prev) => {
          if (prev && cloudExams.some((e) => e.id === prev)) return prev;
          return cloudExams[0]?.id ?? "";
        });
      },
      setSyncState,
    );

    const unsubResults = subscribeOmrResultsCloud(uid, (cloudResults) => {
      setResults(cloudResults);
    });

    return () => {
      unsubExams();
      unsubResults();
    };
  }, [uid]);

  // Keep localStorage cache in sync
  useEffect(() => {
    if (!loaded) return;
    saveOmrExams(uid, exams);
  }, [exams, loaded, uid]);

  useEffect(() => {
    if (!loaded) return;
    saveOmrResults(uid, results);
  }, [results, loaded, uid]);

  // Fetch school subjects & active students from Firestore for suggestions & SBD auto-matching
  useEffect(() => {
    let cancelled = false;
    getDocs(collection(firestore, "subjects"))
      .then((snap) => {
        if (cancelled) return;
        const names = snap.docs
          .map((d) => String(d.data()?.name || "").trim())
          .filter(Boolean);
        if (names.length > 0) {
          const merged = Array.from(new Set([...names, ...DEFAULT_SUBJECT_SUGGESTIONS]));
          setSubjectOptions(merged);
        }
      })
      .catch(() => {
        // fallback to defaults silently
      });

    getDocs(collection(firestore, "students"))
      .then((snap) => {
        if (cancelled) return;
        const list: OmrStudentRef[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              studentCode: String(data?.studentCode || "").trim(),
              fullName: String(data?.fullName || "").trim(),
              className: String(data?.className || "").trim(),
              isActive: data?.isActive !== false,
            };
          })
          .filter((s) => s.isActive && s.fullName)
          .map(({ id, studentCode, fullName, className }) => ({
            id,
            studentCode,
            fullName,
            className,
          }))
          .sort((a, b) => a.className.localeCompare(b.className) || a.fullName.localeCompare(b.fullName));
        setStudents(list);
      })
      .catch(() => {
        // ignore if teacher doesn't have student read access
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) ?? null,
    [exams, selectedExamId],
  );

  useEffect(() => {
    if (!selectedExam) {
      setSelectedExamCode("");
      return;
    }
    const exists = selectedExam.examCodes.some((c) => c.code === selectedExamCode);
    if (!exists) {
      setSelectedExamCode(selectedExam.examCodes[0]?.code ?? "");
    }
  }, [selectedExam, selectedExamCode]);

  const activeCodeObj = useMemo(() => {
    if (!selectedExam) return null;
    return (
      selectedExam.examCodes.find((c) => c.code === selectedExamCode) ??
      selectedExam.examCodes[0] ??
      null
    );
  }, [selectedExam, selectedExamCode]);

  const examResults = useMemo(() => {
    if (!selectedExam) return [];
    return results.filter((r) => r.examId === selectedExam.id);
  }, [results, selectedExam]);

  const filteredResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return examResults.filter((r) => {
      if (filterCode !== "all" && r.examCode !== filterCode) return false;
      if (!q) return true;
      return (
        r.studentName.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q)
      );
    });
  }, [examResults, filterCode, searchQuery]);

  // Create a new OMR exam
  const handleCreateExam = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    const subjectName = newSubject.trim();
    const code = newInitialCode.trim() || "101";
    const maxScore = Math.max(1, Number(newMaxScore) || 10);

    if (!subjectName) {
      toast.error("Vui lòng nhập hoặc chọn môn thi.");
      return;
    }
    if (!title) {
      toast.error("Vui lòng nhập tên bài kiểm tra / kỳ thi.");
      return;
    }

    const now = new Date().toISOString();
    const created: OmrExam = {
      id: `omr_exam_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      subjectName,
      className: newClassName.trim(),
      templateId: newTemplateId,
      maxScore,
      examCodes: [
        {
          code,
          answers: {},
          updatedAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    setExams((prev) => [created, ...prev]);
    setSelectedExamId(created.id);
    setSelectedExamCode(code);
    setCreateOpen(false);
    setNewTitle("");
    setNewClassName("");
    setNewInitialCode("101");
    void upsertOmrExamCloud(uid, created);
    toast.success(`Đã tạo & đồng bộ bài kiểm tra "${title}" (${OMR_TEMPLATES[newTemplateId].label}).`);
  };

  const handleDeleteExam = (examId: string) => {
    const target = exams.find((e) => e.id === examId);
    if (!target) return;
    if (!window.confirm(`Xóa bài kiểm tra "${target.title}" và toàn bộ bảng điểm liên quan?`)) {
      return;
    }
    const relatedIds = results.filter((r) => r.examId === examId).map((r) => r.id);
    const nextExams = exams.filter((e) => e.id !== examId);
    setExams(nextExams);
    setResults((prev) => prev.filter((r) => r.examId !== examId));
    if (selectedExamId === examId) {
      setSelectedExamId(nextExams[0]?.id ?? "");
      setSelectedExamCode(nextExams[0]?.examCodes[0]?.code ?? "");
    }
    void deleteOmrExamCloud(uid, examId, relatedIds);
    toast.success("Đã xóa bài kiểm tra.");
  };

  const updateSelectedExam = (updater: (exam: OmrExam) => OmrExam) => {
    if (!selectedExam) return;
    const updatedExam: OmrExam = {
      ...updater(selectedExam),
      updatedAt: new Date().toISOString(),
    };
    setExams((prev) => prev.map((ex) => (ex.id === selectedExam.id ? updatedExam : ex)));
    void upsertOmrExamCloud(uid, updatedExam);
  };

  const handleAddExamCode = () => {
    if (!selectedExam) return;
    const code = nextCodeInput.trim();
    if (!code) {
      toast.error("Vui lòng nhập mã đề (VD: 102, 103, B...).");
      return;
    }
    if (selectedExam.examCodes.some((c) => c.code.toLowerCase() === code.toLowerCase())) {
      toast.error(`Mã đề "${code}" đã tồn tại.`);
      return;
    }
    updateSelectedExam((ex) => ({
      ...ex,
      examCodes: [
        ...ex.examCodes,
        { code, answers: {}, updatedAt: new Date().toISOString() },
      ],
    }));
    setSelectedExamCode(code);
    setNextCodeInput("");
    setAddingCode(false);
    toast.success(`Đã thêm mã đề ${code}.`);
  };

  const handleDeleteExamCode = (code: string) => {
    if (!selectedExam) return;
    if (selectedExam.examCodes.length <= 1) {
      toast.error("Bài kiểm tra cần có ít nhất 1 mã đề.");
      return;
    }
    updateSelectedExam((ex) => ({
      ...ex,
      examCodes: ex.examCodes.filter((c) => c.code !== code),
    }));
    toast.success(`Đã xóa mã đề ${code}.`);
  };

  const handleSetAnswer = (question: number, choice: AnswerChoice) => {
    if (!selectedExam || !activeCodeObj) return;
    updateSelectedExam((ex) => ({
      ...ex,
      examCodes: ex.examCodes.map((ec) => {
        if (ec.code !== activeCodeObj.code) return ec;
        const nextAns = { ...ec.answers };
        if (nextAns[question] === choice) {
          delete nextAns[question];
        } else {
          nextAns[question] = choice;
        }
        return { ...ec, answers: nextAns, updatedAt: new Date().toISOString() };
      }),
    }));
  };

  const handleApplyQuickPaste = () => {
    if (!selectedExam || !activeCodeObj) return;
    const qCount = Number(selectedExam.templateId);
    const parsed = parseAnswerKeyString(quickPasteText, qCount);
    const count = Object.keys(parsed).length;
    if (count === 0) {
      toast.error("Không tìm thấy ký tự đáp án A, B, C, D hợp lệ.");
      return;
    }
    updateSelectedExam((ex) => ({
      ...ex,
      examCodes: ex.examCodes.map((ec) =>
        ec.code === activeCodeObj.code
          ? { ...ec, answers: { ...ec.answers, ...parsed }, updatedAt: new Date().toISOString() }
          : ec,
      ),
    }));
    setQuickPasteText("");
    toast.success(`Đã nhập nhanh ${count} đáp án cho mã đề ${activeCodeObj.code}.`);
  };

  const handleFillRandomAnswers = () => {
    if (!selectedExam || !activeCodeObj) return;
    const qCount = Number(selectedExam.templateId);
    const randomMap: Record<number, AnswerChoice> = {};
    for (let q = 1; q <= qCount; q++) {
      randomMap[q] = ANSWER_CHOICES[Math.floor(Math.random() * ANSWER_CHOICES.length)];
    }
    updateSelectedExam((ex) => ({
      ...ex,
      examCodes: ex.examCodes.map((ec) =>
        ec.code === activeCodeObj.code
          ? { ...ec, answers: randomMap, updatedAt: new Date().toISOString() }
          : ec,
      ),
    }));
    toast.success(`Đã tạo ngẫu nhiên ${qCount} đáp án cho mã đề ${activeCodeObj.code}.`);
  };

  const handleSaveScanResult = (record: OmrGradedResult) => {
    setResults((prev) => [record, ...prev]);
    void saveOmrResultCloud(uid, record);
  };

  const handleDeleteResult = (resultId: string) => {
    setResults((prev) => prev.filter((r) => r.id !== resultId));
    void deleteOmrResultCloud(uid, resultId);
    toast.success("Đã xóa bài chấm khỏi bảng điểm.");
  };

  const handleExportExcel = async () => {
    if (!selectedExam) return;
    if (examResults.length === 0) {
      toast.error("Chưa có bài chấm nào để xuất Excel.");
      return;
    }
    try {
      await exportOmrResultsExcel(selectedExam, examResults);
      toast.success("Đã xuất bảng điểm trắc nghiệm ra file Excel.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Xuất Excel thất bại.");
    }
  };

  // Summary metrics for Results tab
  const summaryStats = useMemo(() => {
    if (!selectedExam || examResults.length === 0) {
      return { avg: 0, max: 0, min: 0, passRate: 0 };
    }
    const scores = examResults.map((r) => r.score);
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    const max = Math.max(...scores);
    const min = Math.min(...scores);
    const passCount = scores.filter((s) => s >= selectedExam.maxScore / 2).length;
    return {
      avg,
      max,
      min,
      passRate: Math.round((passCount / scores.length) * 100),
    };
  }, [examResults, selectedExam]);

  const questionAccuracyList = useMemo(() => {
    if (!selectedExam || examResults.length === 0) return [];
    const qCount = Number(selectedExam.templateId);
    return Array.from({ length: qCount }, (_, idx) => {
      const q = idx + 1;
      let right = 0;
      for (const r of examResults) {
        const d = r.details.find((item) => item.question === q);
        if (d?.status === "correct") right++;
      }
      return {
        question: q,
        right,
        pct: Math.round((right / examResults.length) * 100),
      };
    });
  }, [examResults, selectedExam]);

  return (
    <RoleGuard allowedRoles={["giaovien", "totruong", "bgh", "admin"]}>
      <Shell>
        <FeatureLockGuard featureKey="teacher_omr_grader">
          <PageHeader
            eyebrow="Chấm bài thông minh (OMR)"
            title="Quét Phiếu Trắc Nghiệm"
            description="Tạo đề thi theo môn học & mã đề, xuất mẫu phiếu tô trắc nghiệm 10–50 câu chuẩn A4, mở camera quét chấm điểm tức thì và xuất bảng điểm Excel."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {syncState === "synced" ? (
                  <Badge tone="success" className="gap-1.5">
                    <Cloud className="h-3.5 w-3.5" />
                    Đã đồng bộ Máy tính ↔ Điện thoại
                  </Badge>
                ) : (
                  <Badge tone="warning" className="gap-1.5">
                    <CloudOff className="h-3.5 w-3.5" />
                    Đang lưu cục bộ (chưa đồng bộ)
                  </Badge>
                )}
                {students.length > 0 ? (
                  <Badge tone="info" className="gap-1.5">
                    <Users className="h-3.5 w-3.5" />
                    {students.length} HS (HSXXXX → XXXX)
                  </Badge>
                ) : null}
                <AdminFeatureLockButton featureKey="teacher_omr_grader" />
                <Button variant="primary" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Tạo bài kiểm tra mới
                </Button>
              </div>
            }
          />

          {exams.length === 0 ? (
            <Card>
              <EmptyState
                icon={<ScanLine className="h-6 w-6" />}
                title="Chưa có bài kiểm tra trắc nghiệm nào"
                description="Tạo bài kiểm tra đầu tiên bằng cách nhập Môn thi, Mã đề và chọn Mẫu phiếu (10, 20, 30, 40 hoặc 50 câu). Sau đó bạn có thể xuất phiếu làm bài để in và dùng camera chấm bài ngay."
                action={
                  <Button variant="primary" onClick={() => setCreateOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Tạo bài kiểm tra đầu tiên
                  </Button>
                }
              />
            </Card>
          ) : (
            <div className="space-y-5">
              {/* Exam selector + Navigation Tabs */}
              <Card className="p-4">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-[240px]">
                      <label
                        htmlFor="omr-exam-selector"
                        className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                      >
                        Bài kiểm tra đang chọn
                      </label>
                      <select
                        id="omr-exam-selector"
                        value={selectedExamId}
                        onChange={(e) => setSelectedExamId(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-semibold text-foreground outline-none focus:border-primary"
                      >
                        {exams.map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            [{ex.subjectName}] {ex.title} ({ex.templateId} câu)
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedExam ? (
                      <div className="flex flex-wrap items-center gap-2 pt-4">
                        <Badge tone="info">{OMR_TEMPLATES[selectedExam.templateId].label}</Badge>
                        <Badge tone="neutral">{selectedExam.examCodes.length} mã đề</Badge>
                        <Badge tone="success">{examResults.length} bài đã chấm</Badge>
                      </div>
                    ) : null}
                  </div>

                  {/* 3 Main Tabs */}
                  <div className="inline-flex rounded-xl border border-border bg-muted/60 p-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab("setup")}
                      className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
                        activeTab === "setup"
                          ? "bg-card text-primary shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <ClipboardList className="h-4 w-4" />
                      1. Đáp án & Xuất phiếu
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("scan")}
                      className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
                        activeTab === "scan"
                          ? "bg-card text-primary shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Camera className="h-4 w-4" />
                      2. Quét chấm bài
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("results")}
                      className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
                        activeTab === "results"
                          ? "bg-card text-primary shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <BarChart3 className="h-4 w-4" />
                      3. Bảng điểm ({examResults.length})
                    </button>
                  </div>
                </div>
              </Card>

              {/* TAB 1: SETUP EXAM CODES, ANSWER KEYS & EXPORT SHEET */}
              {activeTab === "setup" && selectedExam && activeCodeObj ? (
                <div className="grid gap-5 lg:grid-cols-12">
                  {/* Left column: Exam info, Exam Codes & Export Sheet */}
                  <div className="space-y-4 lg:col-span-4">
                    <Card className="p-5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                            {selectedExam.subjectName}
                          </p>
                          <h2 className="mt-0.5 text-lg font-bold text-foreground">
                            {selectedExam.title}
                          </h2>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {OMR_TEMPLATES[selectedExam.templateId].description} • Thang{" "}
                            {selectedExam.maxScore} điểm
                            {selectedExam.className ? ` • Lớp ${selectedExam.className}` : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteExam(selectedExam.id)}
                          title="Xóa bài kiểm tra"
                          className="rounded-lg p-2 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      {/* Exam codes manager */}
                      <div className="mt-5 border-t border-border pt-4">
                        <div className="mb-2.5 flex items-center justify-between">
                          <h3 className="text-sm font-bold text-foreground">Danh sách Mã đề</h3>
                          <button
                            type="button"
                            onClick={() => setAddingCode((v) => !v)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Thêm mã đề
                          </button>
                        </div>

                        {addingCode ? (
                          <div className="mb-3 flex items-center gap-2">
                            <Input
                              placeholder="VD: 102, 103..."
                              value={nextCodeInput}
                              onChange={(e) => setNextCodeInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleAddExamCode();
                                }
                              }}
                              className="h-9"
                            />
                            <Button size="sm" onClick={handleAddExamCode}>
                              Thêm
                            </Button>
                          </div>
                        ) : null}

                        <div className="flex flex-wrap gap-2">
                          {selectedExam.examCodes.map((ec) => {
                            const active = ec.code === activeCodeObj.code;
                            const filled = Object.keys(ec.answers).length;
                            const total = Number(selectedExam.templateId);
                            return (
                              <div
                                key={ec.code}
                                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                                  active
                                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                                    : "border-border bg-background text-foreground hover:bg-muted"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setSelectedExamCode(ec.code)}
                                  className="flex items-center gap-1.5"
                                >
                                  <span>Mã {ec.code}</span>
                                  <span
                                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                                      active
                                        ? "bg-white/20 text-white"
                                        : filled === total
                                          ? "bg-emerald-100 text-emerald-700"
                                          : "bg-slate-100 text-slate-600"
                                    }`}
                                  >
                                    {filled}/{total}
                                  </span>
                                </button>
                                {selectedExam.examCodes.length > 1 ? (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteExamCode(ec.code)}
                                    className={`ml-0.5 rounded p-0.5 ${
                                      active ? "hover:bg-white/20" : "hover:bg-rose-100 hover:text-rose-600"
                                    }`}
                                    title={`Xóa mã đề ${ec.code}`}
                                  >
                                    ×
                                  </button>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Quick Action Buttons: Export Sheet & Open Camera */}
                      <div className="mt-5 space-y-2.5 border-t border-border pt-4">
                        <Button
                          variant="primary"
                          className="w-full"
                          onClick={() => setSheetPreviewOpen(true)}
                        >
                          <Printer className="h-4 w-4" />
                          Xuất mẫu phiếu làm bài (Mã {activeCodeObj.code})
                        </Button>
                        <Button
                          variant="secondary"
                          className="w-full"
                          onClick={() => setActiveTab("scan")}
                        >
                          <Camera className="h-4 w-4" />
                          Mở camera chấm bài ngay
                        </Button>
                      </div>
                    </Card>

                    {/* Quick paste answer key card */}
                    <Card className="p-5">
                      <h3 className="text-sm font-bold text-foreground">Nhập nhanh chuỗi đáp án</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Dán chuỗi đáp án liền nhau (VD: <code className="rounded bg-muted px-1">ABCDABCD...</code>) hoặc kèm số câu (VD: <code className="rounded bg-muted px-1">1A 2B 3C 4D</code>).
                      </p>
                      <textarea
                        rows={3}
                        value={quickPasteText}
                        onChange={(e) => setQuickPasteText(e.target.value)}
                        placeholder="Dán đáp án vào đây..."
                        className="mt-2.5 w-full rounded-xl border border-border bg-background p-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                      />
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <Button variant="ghost" size="sm" onClick={handleFillRandomAnswers}>
                          <Sparkles className="h-3.5 w-3.5" />
                          Điền mẫu (Test)
                        </Button>
                        <Button variant="primary" size="sm" onClick={handleApplyQuickPaste}>
                          <Wand2 className="h-3.5 w-3.5" />
                          Áp dụng đáp án
                        </Button>
                      </div>
                    </Card>
                  </div>

                  {/* Right column: Interactive Answer Key Grid */}
                  <Card className="p-5 lg:col-span-8">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                      <div>
                        <h3 className="text-base font-bold text-foreground">
                          Bảng đáp án đúng — Mã đề {activeCodeObj.code}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          Bấm chọn đáp án A, B, C hoặc D cho từng câu. Đã nhập{" "}
                          <strong>
                            {Object.keys(activeCodeObj.answers).length}/{selectedExam.templateId}
                          </strong>{" "}
                          câu.
                        </p>
                      </div>
                      <Badge
                        tone={
                          Object.keys(activeCodeObj.answers).length === Number(selectedExam.templateId)
                            ? "success"
                            : "warning"
                        }
                      >
                        {Object.keys(activeCodeObj.answers).length === Number(selectedExam.templateId)
                          ? "Đã đủ đáp án ✓"
                          : "Chưa đủ đáp án"}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {Array.from({ length: Number(selectedExam.templateId) }, (_, idx) => {
                        const q = idx + 1;
                        const current = activeCodeObj.answers[q];
                        return (
                          <div
                            key={q}
                            className={`flex items-center justify-between rounded-xl border px-3 py-2 transition ${
                              current
                                ? "border-primary/25 bg-primary/[0.03]"
                                : "border-border bg-background"
                            }`}
                          >
                            <span className="text-sm font-bold text-foreground">
                              Câu {String(q).padStart(2, "0")}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {ANSWER_CHOICES.map((ch) => {
                                const isPicked = current === ch;
                                return (
                                  <button
                                    key={ch}
                                    type="button"
                                    onClick={() => handleSetAnswer(q, ch)}
                                    className={`grid h-8 w-8 place-items-center rounded-full text-xs font-bold transition ${
                                      isPicked
                                        ? "bg-primary text-primary-foreground shadow-sm"
                                        : "border border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground"
                                    }`}
                                  >
                                    {ch}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                </div>
              ) : null}

              {/* TAB 2: CAMERA SCANNER & GRADER */}
              {activeTab === "scan" && selectedExam ? (
                <OmrCameraScanner
                  exam={selectedExam}
                  selectedExamCode={selectedExamCode}
                  onSelectExamCode={setSelectedExamCode}
                  onSaveResult={handleSaveScanResult}
                  students={students}
                />
              ) : null}

              {/* TAB 3: RESULTS TABLE & ITEM ANALYSIS */}
              {activeTab === "results" && selectedExam ? (
                <div className="space-y-5">
                  {/* KPI cards */}
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Card className="p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Tổng bài đã chấm
                      </p>
                      <p className="mt-1.5 text-3xl font-extrabold text-foreground">
                        {examResults.length}
                      </p>
                    </Card>
                    <Card className="p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Điểm trung bình
                      </p>
                      <p className="mt-1.5 text-3xl font-extrabold text-primary">
                        {summaryStats.avg.toFixed(2)}
                      </p>
                    </Card>
                    <Card className="p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Cao nhất / Thấp nhất
                      </p>
                      <p className="mt-1.5 text-2xl font-extrabold text-foreground">
                        <span className="text-emerald-600">{summaryStats.max.toFixed(2)}</span>
                        <span className="mx-1.5 text-muted-foreground">/</span>
                        <span className="text-rose-600">{summaryStats.min.toFixed(2)}</span>
                      </p>
                    </Card>
                    <Card className="p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Tỷ lệ đạt (≥ {selectedExam.maxScore / 2}đ)
                      </p>
                      <p className="mt-1.5 text-3xl font-extrabold text-emerald-600">
                        {summaryStats.passRate}%
                      </p>
                    </Card>
                  </div>

                  {/* Table + Filter */}
                  <Card className="overflow-hidden">
                    <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            placeholder="Tìm tên HS, SBD, lớp..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="h-9 w-56 pl-9"
                          />
                        </div>
                        <select
                          value={filterCode}
                          onChange={(e) => setFilterCode(e.target.value)}
                          className="h-9 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary"
                        >
                          <option value="all">Tất cả mã đề</option>
                          {selectedExam.examCodes.map((ec) => (
                            <option key={ec.code} value={ec.code}>
                              Mã đề {ec.code}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setActiveTab("scan")}
                        >
                          <Camera className="h-4 w-4" />
                          Quét thêm bài
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={handleExportExcel}
                          disabled={examResults.length === 0}
                        >
                          <FileSpreadsheet className="h-4 w-4" />
                          Xuất bảng điểm Excel
                        </Button>
                      </div>
                    </div>

                    {filteredResults.length === 0 ? (
                      <EmptyState
                        icon={<CheckCircle2 className="h-6 w-6" />}
                        title="Chưa có bài chấm nào"
                        description="Chuyển sang tab Quét chấm bài để mở camera hoặc tải ảnh phiếu trắc nghiệm."
                        action={
                          <Button variant="primary" size="sm" onClick={() => setActiveTab("scan")}>
                            <Camera className="h-4 w-4" />
                            Đi tới Quét chấm bài
                          </Button>
                        }
                      />
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>STT</th>
                              <th>SBD</th>
                              <th>Họ và tên</th>
                              <th>Lớp</th>
                              <th>Mã đề</th>
                              <th>Đúng / Tổng</th>
                              <th>Điểm số</th>
                              <th>Thời gian</th>
                              <th className="text-right">Thao tác</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredResults.map((r, idx) => (
                              <tr key={r.id}>
                                <td className="font-medium text-muted-foreground">{idx + 1}</td>
                                <td className="font-mono text-xs">{r.studentCode || "—"}</td>
                                <td className="font-semibold text-foreground">{r.studentName}</td>
                                <td>{r.className || "—"}</td>
                                <td>
                                  <Badge tone="info">{r.examCode}</Badge>
                                </td>
                                <td>
                                  <span className="font-semibold text-emerald-700">
                                    {r.correctCount}
                                  </span>
                                  <span className="text-muted-foreground">/{r.totalQuestions}</span>
                                </td>
                                <td>
                                  <Badge
                                    tone={
                                      r.score >= selectedExam.maxScore * 0.8
                                        ? "success"
                                        : r.score >= selectedExam.maxScore * 0.5
                                          ? "info"
                                          : "danger"
                                    }
                                  >
                                    {r.score.toFixed(2)} đ
                                  </Badge>
                                </td>
                                <td className="text-xs text-muted-foreground">
                                  {new Date(r.scannedAt).toLocaleString("vi-VN")}
                                </td>
                                <td className="text-right">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => setInspectResult(r)}
                                      title="Xem ảnh & chi tiết bài chấm"
                                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-primary"
                                    >
                                      <Eye className="h-4 w-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteResult(r.id)}
                                      title="Xóa"
                                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>

                  {/* Per-question accuracy breakdown */}
                  {questionAccuracyList.length > 0 ? (
                    <Card className="p-5">
                      <h3 className="mb-3 text-sm font-bold text-foreground">
                        Thống kê tỷ lệ trả lời đúng theo từng câu
                      </h3>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 lg:grid-cols-10">
                        {questionAccuracyList.map((item) => (
                          <div
                            key={item.question}
                            className="rounded-xl border border-border bg-background p-2.5 text-center"
                          >
                            <p className="text-xs font-bold text-muted-foreground">
                              Câu {item.question}
                            </p>
                            <p
                              className={`mt-1 text-base font-extrabold ${
                                item.pct >= 70
                                  ? "text-emerald-600"
                                  : item.pct >= 40
                                    ? "text-amber-600"
                                    : "text-rose-600"
                              }`}
                            >
                              {item.pct}%
                            </p>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className={`h-full rounded-full ${
                                  item.pct >= 70
                                    ? "bg-emerald-500"
                                    : item.pct >= 40
                                      ? "bg-amber-500"
                                      : "bg-rose-500"
                                }`}
                                style={{ width: `${item.pct}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </Card>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}

          {/* Create Exam Modal */}
          <Modal
            open={createOpen}
            onOpenChange={setCreateOpen}
            title="Tạo bài kiểm tra trắc nghiệm mới"
            description="Nhập môn thi, mã đề và chọn mẫu phiếu tô trắc nghiệm (10, 20, 30, 40 hoặc 50 câu)."
          >
            <form onSubmit={handleCreateExam} className="space-y-4">
              <div>
                <Label htmlFor="omr-new-subject">Môn thi *</Label>
                <Input
                  id="omr-new-subject"
                  list="omr-subject-suggestions"
                  placeholder="VD: Toán học, Tiếng Anh, Khoa học tự nhiên..."
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  required
                />
                <datalist id="omr-subject-suggestions">
                  {subjectOptions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>

              <div>
                <Label htmlFor="omr-new-title">Tên bài kiểm tra / Đợt thi *</Label>
                <Input
                  id="omr-new-title"
                  placeholder="VD: Kiểm tra giữa học kỳ I"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  required
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="omr-new-code">Mã đề ban đầu *</Label>
                  <Input
                    id="omr-new-code"
                    placeholder="VD: 101"
                    value={newInitialCode}
                    onChange={(e) => setNewInitialCode(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="omr-new-class">Lớp / Khối</Label>
                  <Input
                    id="omr-new-class"
                    placeholder="VD: 8A1"
                    value={newClassName}
                    onChange={(e) => setNewClassName(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="omr-new-maxscore">Thang điểm</Label>
                  <Input
                    id="omr-new-maxscore"
                    type="number"
                    min={1}
                    max={100}
                    value={newMaxScore}
                    onChange={(e) => setNewMaxScore(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <Label>Chọn mẫu phiếu tô trắc nghiệm *</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {OMR_TEMPLATE_LIST.map((tpl) => {
                    const active = newTemplateId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setNewTemplateId(tpl.id)}
                        className={`rounded-xl border p-3 text-left transition ${
                          active
                            ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                            : "border-border bg-background hover:bg-muted/50"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-foreground">{tpl.label}</span>
                          {active ? <Badge tone="info">Đang chọn</Badge> : null}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{tpl.description}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
                  Hủy
                </Button>
                <Button type="submit" variant="primary">
                  Tạo bài kiểm tra
                </Button>
              </div>
            </form>
          </Modal>

          {/* Sheet Export & Preview Modal */}
          <OmrSheetPreviewModal
            open={sheetPreviewOpen}
            onOpenChange={setSheetPreviewOpen}
            exam={selectedExam}
            examCode={selectedExamCode}
          />

          {/* Inspect Saved Result Modal */}
          <Modal
            open={Boolean(inspectResult)}
            onOpenChange={(open) => {
              if (!open) setInspectResult(null);
            }}
            wide
            title={
              inspectResult
                ? `Chi tiết bài làm: ${inspectResult.studentName} (${inspectResult.score}/${inspectResult.maxScore}đ)`
                : "Chi tiết bài làm"
            }
            description={
              inspectResult
                ? `Môn ${inspectResult.subjectName} • Mã đề ${inspectResult.examCode} • SBD: ${inspectResult.studentCode || "—"} • Lớp: ${inspectResult.className || "—"}`
                : undefined
            }
          >
            {inspectResult ? (
              <div className="grid gap-5 md:grid-cols-12">
                <div className="md:col-span-5">
                  {inspectResult.annotatedImageDataUrl ? (
                    <img
                      src={inspectResult.annotatedImageDataUrl}
                      alt="Ảnh bài chấm"
                      className="w-full rounded-xl border border-border object-contain"
                    />
                  ) : (
                    <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
                      Không lưu ảnh thu nhỏ
                    </div>
                  )}
                </div>
                <div className="md:col-span-7">
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Badge tone="success">Đúng: {inspectResult.correctCount}</Badge>
                    <Badge tone="danger">Sai: {inspectResult.wrongCount}</Badge>
                    <Badge tone="warning">
                      Trống/Đúp: {inspectResult.blankCount + inspectResult.multipleCount}
                    </Badge>
                  </div>
                  <div className="grid max-h-96 grid-cols-2 gap-1.5 overflow-y-auto pr-1 text-xs">
                    {inspectResult.details.map((d) => (
                      <div
                        key={d.question}
                        className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                          d.status === "correct"
                            ? "border-emerald-200 bg-emerald-50/70"
                            : d.status === "wrong"
                              ? "border-rose-200 bg-rose-50/70"
                              : "border-amber-200 bg-amber-50/70"
                        }`}
                      >
                        <span className="font-bold">Câu {d.question}</span>
                        <span>
                          HS: <strong>{d.detected ?? (d.status === "multiple" ? "Đúp" : "—")}</strong>{" "}
                          | ĐA: <strong>{d.correctAnswer ?? "?"}</strong>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </Modal>
        </FeatureLockGuard>
      </Shell>
    </RoleGuard>
  );
}
