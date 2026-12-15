"use client";

import React, { useState, useEffect, useRef } from "react";
import { useParams } from "next/navigation";
import {
  Shield,
  ShieldCheck,
  Clock,
  Stethoscope,
  Lock,
  CheckCircle2,
  Minimize2,
  RefreshCw,
  Sun,
  Moon,
  AlertCircle,
  Loader2,
  ArrowRight,
} from "lucide-react";
import QRCode from "qrcode";
import { KioskLockdown } from "@/lib/kiosk-lockdown";

type ScheduledStaff = {
  username: string;
  fullName: string;
  title: string;
  roleName: string;
  shiftName: string;
  startTime: string;
  endTime: string;
};

export default function KioskPage() {
  const routeParams = useParams();
  const rawRoomCode = (routeParams?.roomCode as string) || "PK01";
  const roomCode = decodeURIComponent(rawRoomCode).toUpperCase();

  const [roomInfo, setRoomInfo] = useState<{ code: string; name: string }>({
    code: roomCode,
    name: `Phòng khám số ${roomCode.replace(/^[^\d]*/, "") || roomCode}`,
  });
  // currentScheduled giữ tương thích với Kiosk cũ; currentScheduledStaff là
  // danh sách đầy đủ những người đang trực trong cùng ca/phòng.
  const [scheduledDuty, setScheduledDuty] = useState<any>(null);
  const [scheduledStaff, setScheduledStaff] = useState<ScheduledStaff[]>([]);
  const [qrUrl, setQrUrl] = useState<string>("");
  const [terminalId, setTerminalId] = useState<string>("");
  const [expiresInSeconds, setExpiresInSeconds] = useState<number>(15);
  const totalExpiresRef = useRef<number>(15);
  const faceVerifyBufferRef = useRef<number>(60);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showExitWarning, setShowExitWarning] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [activeSession, setActiveSession] = useState<any>(null);
  const [currentTime, setCurrentTime] = useState<string>("");
  const [isITModalOpen, setIsITModalOpen] = useState(false);
  const [itPinInput, setItPinInput] = useState("");
  const [itError, setItError] = useState<string | null>(null);
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [isMinimized, setIsMinimized] = useState(false);
  const [lockConfirmOpen, setLockConfirmOpen] = useState(false);
  const [shiftEndMs, setShiftEndMs] = useState<number | null>(null);
  const [isDoctorScanning, setIsDoctorScanning] = useState(false);

  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const secretClickCountRef = useRef(0);
  const secretClickTimeoutRef = useRef<any>(null);
  const qrDeadlineRef = useRef<number | null>(null);
  const scannedSessionRef = useRef<string | null>(null);
  const securityEpochRef = useRef(0);
  const refreshPendingRef = useRef(false);

  // 0. Khởi tạo mã định danh duy nhất của máy trạm này (Terminal ID)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const urlParams = new URLSearchParams(window.location.search);
    const queryTid = urlParams.get("terminalId");
    const key = `kiosk_term_${roomCode}`;
    let tid = queryTid || sessionStorage.getItem(key);
    if (!tid) {
      tid = `term_${roomCode}_${Math.random().toString(36).substring(2, 9)}_${Date.now().toString(36)}`;
    }
    sessionStorage.setItem(key, tid);
    setTerminalId(tid);
  }, [roomCode]);

  // 1. Đồng hồ thời gian thực đồng bộ máy chủ bệnh viện (Chống người dùng chỉnh sửa giờ máy phòng khám)
  const serverBaseTimeRef = useRef<number>(Date.now());
  const perfBaseTimeRef = useRef<number>(
    typeof performance !== "undefined" ? performance.now() : 0,
  );

  const syncServerTime = (serverTimeMs?: number) => {
    if (serverTimeMs && typeof serverTimeMs === "number") {
      serverBaseTimeRef.current = serverTimeMs;
      perfBaseTimeRef.current =
        typeof performance !== "undefined" ? performance.now() : 0;
    }
  };

  useEffect(() => {
    // Lấy giờ máy chủ chuẩn ban đầu
    fetch("/api/kiosk/time")
      .then((res) => res.json())
      .then((raw) => {
        const data = raw?.data ?? raw;
        if (data?.serverTime) {
          syncServerTime(data.serverTime);
        }
      })
      .catch(() => {});

    const updateTime = () => {
      try {
        const elapsed =
          typeof performance !== "undefined"
            ? performance.now() - perfBaseTimeRef.current
            : 0;
        const now = new Date(serverBaseTimeRef.current + elapsed);
        const timeStr = now.toLocaleTimeString("vi-VN", {
          timeZone: "Asia/Bangkok",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });
        const dateStr = now.toLocaleDateString("vi-VN", {
          timeZone: "Asia/Bangkok",
          weekday: "long",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        });
        setCurrentTime(`${timeStr} · ${dateStr}`);
      } catch {}
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const serverNow = () =>
    serverBaseTimeRef.current +
    (typeof performance !== "undefined"
      ? performance.now() - perfBaseTimeRef.current
      : 0);

  const applyQrSession = (qr: any) => {
    if (!qr?.sessionId) {
      setQrUrl("");
      qrDeadlineRef.current = null;
      return;
    }
    const scanned = !!qr.scannedAt || qr.status === "SCANNED";
    if (!scanned && scannedSessionRef.current === qr.sessionId) return;
    totalExpiresRef.current = qr.totalExpiresSeconds || totalExpiresRef.current;
    faceVerifyBufferRef.current =
      qr.faceVerifyBufferSeconds || faceVerifyBufferRef.current;
    qrDeadlineRef.current =
      qr.expiresAt ||
      serverNow() + (qr.expiresInSeconds ?? totalExpiresRef.current) * 1000;
    setExpiresInSeconds(
      Math.max(0, Math.ceil((qrDeadlineRef.current! - serverNow()) / 1000)),
    );
    scannedSessionRef.current = scanned ? qr.sessionId : null;
    setIsDoctorScanning(scanned);
    if (scanned) {
      setQrUrl("");
      return;
    }
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const backendUrl = qr.qrUrl;
    setQrUrl(
      backendUrl &&
        !backendUrl.includes("localhost") &&
        !backendUrl.includes("api:4000")
        ? backendUrl
        : `${origin}/scan/${qr.sessionId}`,
    );
  };

  // 2. Tải trạng thái phòng và tạo/lấy phiên QR gắn với đúng máy trạm này
  const fetchKioskStatus = async (curTid?: string) => {
    if (!roomCode) return;
    const tid = curTid || terminalId;
    const epoch = securityEpochRef.current;
    try {
      const origin =
        typeof window !== "undefined" ? window.location.origin : "";
      const query = new URLSearchParams({ room: roomCode });
      if (tid) query.set("terminalId", tid);
      if (origin) query.set("clientOrigin", origin);

      const resp = await fetch(`/api/kiosk/status?${query.toString()}`);
      if (!resp.ok) throw new Error("Máy chủ Kiosk chưa sẵn sàng.");
      const raw = await resp.json();
      // Bóc lớp { success: true, data: { ... } } do TransformInterceptor của NestJS tạo ra
      const data = raw?.data ?? raw;
      if (epoch !== securityEpochRef.current) return;

      if (data?.serverTime) {
        syncServerTime(data.serverTime);
      }
      if (data?.room) {
        setRoomInfo(data.room);
      }
      if (data?.currentScheduled !== undefined) {
        setScheduledDuty(data.currentScheduled);
        setScheduledStaff(
          Array.isArray(data?.currentScheduledStaff)
            ? data.currentScheduledStaff
            : data.currentScheduled
              ? [data.currentScheduled]
              : [],
        );
      }

      if (data?.isUnlocked) {
        setIsUnlocked(true);
        if (data.activeDoctor) setActiveSession(data.activeDoctor);
        if (data.shiftEndMs) setShiftEndMs(data.shiftEndMs);
        return;
      } else {
        setIsUnlocked(false);
        setActiveSession(null);
        setShiftEndMs(null);
      }

      applyQrSession(data?.qrSession);
    } catch (err: any) {
      console.warn("Lỗi nạp trạng thái Kiosk:", err?.message || err);
      if (epoch === securityEpochRef.current) {
        setQrUrl("");
        qrDeadlineRef.current = null;
        setIsUnlocked(false);
        setActiveSession(null);
      }
    }
  };

  // 3. Làm mới mã QR gắn với đúng máy trạm này
  const refreshQrSession = async () => {
    if (refreshPendingRef.current) return;
    refreshPendingRef.current = true;
    setIsRefreshing(true);
    const epoch = securityEpochRef.current;
    try {
      const origin =
        typeof window !== "undefined" ? window.location.origin : "";
      const resp = await fetch("/api/kiosk/session/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode,
          roomName: roomInfo.name,
          terminalId,
          clientOrigin: origin,
        }),
      });
      if (resp.ok) {
        const raw = await resp.json();
        const data = raw?.data ?? raw;
        if (epoch !== securityEpochRef.current) return;
        if (data?.serverTime) {
          syncServerTime(data.serverTime);
        }
        if (data?.totalExpiresSeconds) {
          totalExpiresRef.current = data.totalExpiresSeconds;
        }
        if (data?.faceVerifyBufferSeconds) {
          faceVerifyBufferRef.current = data.faceVerifyBufferSeconds;
        }
        if (data?.currentScheduled !== undefined) {
          setScheduledDuty(data.currentScheduled);
          setScheduledStaff(
            Array.isArray(data?.currentScheduledStaff)
              ? data.currentScheduledStaff
              : data.currentScheduled
                ? [data.currentScheduled]
                : [],
          );
        }
        if (data?.isUnlocked) {
          setIsUnlocked(true);
          if (data.activeDoctor) setActiveSession(data.activeDoctor);
          if (data.shiftEndMs) setShiftEndMs(data.shiftEndMs);
        } else if (data?.isUnlocked === false) {
          setIsUnlocked(false);
          setActiveSession(null);
          setShiftEndMs(null);
        }
        applyQrSession(data?.qrSession || data);
      } else if (epoch === securityEpochRef.current) {
        setQrUrl("");
        qrDeadlineRef.current = null;
      }
    } catch (err) {
      if (epoch === securityEpochRef.current) {
        setQrUrl("");
        qrDeadlineRef.current = null;
      }
      console.warn("Lỗi làm mới QR:", err);
    } finally {
      refreshPendingRef.current = false;
      setIsRefreshing(false);
    }
  };

  // 4. Vẽ mã QR lên Canvas
  useEffect(() => {
    if (qrUrl && qrCanvasRef.current) {
      QRCode.toCanvas(qrCanvasRef.current, qrUrl, {
        width: 240,
        margin: 2,
        color: {
          dark: "#169f85",
          light: "#ffffff",
        },
      }).catch((err) => {
        console.warn("Không thể vẽ QR canvas:", err);
      });
    }
  }, [qrUrl]);

  // 5. One monotonic server deadline: no timer reset can prolong a scanned QR.
  useEffect(() => {
    if (isUnlocked) return;
    const timer = setInterval(() => {
      if (qrDeadlineRef.current === null) return;
      const remaining = Math.max(
        0,
        Math.ceil((qrDeadlineRef.current - serverNow()) / 1000),
      );
      setExpiresInSeconds(remaining);
      if (remaining === 0) {
        qrDeadlineRef.current = null;
        setQrUrl("");
        void refreshQrSession();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [roomInfo.name, isUnlocked, roomCode, terminalId]);

  // 6. Lắng nghe sự kiện mở khoá Server-Sent Events (SSE) thời gian thực đích danh máy trạm
  useEffect(() => {
    if (!roomCode || !terminalId) return;
    fetchKioskStatus(terminalId);

    let eventSource: EventSource | null = null;
    try {
      const sseUrl = `/api/kiosk/events/${encodeURIComponent(roomCode)}?terminalId=${encodeURIComponent(terminalId)}`;
      eventSource = new EventSource(sseUrl);

      eventSource.addEventListener("SESSION_SCANNED", (e: any) => {
        try {
          const payload = JSON.parse(e.data || "{}");
          if (payload.terminalId !== terminalId) return;
          securityEpochRef.current++;
          if (payload.serverTime) syncServerTime(payload.serverTime);
          const buffer =
            Number(payload.faceVerifyBufferSeconds) ||
            faceVerifyBufferRef.current;
          faceVerifyBufferRef.current = buffer;
          scannedSessionRef.current = payload.sessionId;
          qrDeadlineRef.current =
            payload.expiresAt || serverNow() + buffer * 1000;
          setExpiresInSeconds(
            Math.max(
              0,
              Math.ceil((qrDeadlineRef.current! - serverNow()) / 1000),
            ),
          );
          setIsDoctorScanning(true);
          setQrUrl(""); // Remove the QR pixels as well as covering the area with opaque white.
        } catch {
          /* Invalid events cannot release the workstation. */
        }
      });

      eventSource.addEventListener("UNLOCK_EVENT", (e: any) => {
        try {
          const payload = JSON.parse(e.data);
          // Kiểm tra đích danh: Chỉ mở khoá nếu sự kiện gửi đích danh cho máy trạm này
          if (payload.terminalId !== terminalId) {
            return;
          }
          if (payload.type === "UNLOCK_SUCCESS") {
            securityEpochRef.current++;
            qrDeadlineRef.current = null;
            scannedSessionRef.current = null;
            setIsDoctorScanning(false);
            setIsUnlocked(true);
            setActiveSession(payload.doctor);
            if (payload.shiftEndMs) setShiftEndMs(payload.shiftEndMs);
            KioskLockdown.exitFullscreen().catch(() => {});
          }
        } catch (err) {
          console.warn("Lỗi xử lý sự kiện SSE:", err);
        }
      });

      eventSource.addEventListener("LOCK_EVENT", () => {
        securityEpochRef.current++;
        scannedSessionRef.current = null;
        qrDeadlineRef.current = null;
        setQrUrl("");
        setIsDoctorScanning(false);
        setIsUnlocked(false);
        setActiveSession(null);
        setShiftEndMs(null);
        KioskLockdown.enterFullscreen().catch(() => {});
        fetchKioskStatus(terminalId);
      });

      // Lắng nghe cập nhật lịch trực realtime từ máy chủ
      eventSource.addEventListener("SCHEDULE_UPDATED", () => {
        fetchKioskStatus(terminalId);
      });
      eventSource.addEventListener("ROSTER_UPDATED", () => {
        fetchKioskStatus(terminalId);
      });

      eventSource.onerror = () => {
        // SSE tự động kết nối lại khi có gián đoạn mạng
      };
    } catch (err) {
      console.warn("Không thể khởi tạo EventSource SSE:", err);
    }

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [roomCode, terminalId]);

  // 6b. Tự động khoá máy khi qua ca người khác và quá thời gian ân hạn
  useEffect(() => {
    if (!isUnlocked || !shiftEndMs) return;

    const timer = setInterval(() => {
      const now = serverNow();
      if (now >= shiftEndMs) {
        console.log(
          "[Kiosk] Ca trực đã kết thúc và quá thời gian ân hạn. Tự động khoá máy cho ca tiếp theo...",
        );
        setIsUnlocked(false);
        setActiveSession(null);
        setShiftEndMs(null);
        KioskLockdown.enterFullscreen().catch(() => {});
        fetchKioskStatus(terminalId);
      }
    }, 5000);

    return () => clearInterval(timer);
  }, [isUnlocked, shiftEndMs, terminalId]);

  // 6c. Poll even while unlocked, so SSE outages cannot hide a roster revocation.
  useEffect(() => {
    const timer = setInterval(() => {
      fetchKioskStatus(terminalId);
    }, 10000);
    return () => clearInterval(timer);
  }, [isUnlocked, terminalId, roomCode]);

  // 7. Khoá tính năng Kiosk chống can thiệp (Anti-Tamper Lockdown)
  useEffect(() => {
    if (isUnlocked) return;

    let lockdown: KioskLockdown | null = null;
    try {
      lockdown = new KioskLockdown({
        enabled: true,
        onEmergencyTrigger: () => {
          setIsITModalOpen(true);
        },
        onFullscreenChange: (isFull) => {
          setShowExitWarning(!isFull);
        },
      });
      lockdown.activate();
    } catch (err) {
      console.warn("Không thể khởi động KioskLockdown:", err);
    }

    return () => {
      if (lockdown) lockdown.deactivate();
    };
  }, [isUnlocked]);

  // Nhấp 5 lần bí mật vào logo để mở bảng IT
  const handleLogoSecretClick = () => {
    clearTimeout(secretClickTimeoutRef.current);
    secretClickCountRef.current += 1;
    if (secretClickCountRef.current >= 5) {
      setIsITModalOpen(true);
      secretClickCountRef.current = 0;
    } else {
      secretClickTimeoutRef.current = setTimeout(() => {
        secretClickCountRef.current = 0;
      }, 2000);
    }
  };

  const handleITOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    setItError(null);
    try {
      const resp = await fetch("/api/kiosk/override-pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode, pin: itPinInput, terminalId }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.message || "Mã PIN khẩn cấp không đúng.");
      }
      setIsITModalOpen(false);
      setItPinInput("");
    } catch (err: any) {
      setItError(err.message || "Lỗi mở khoá IT.");
    }
  };

  const handleLockRoom = async () => {
    try {
      await fetch("/api/kiosk/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode }),
      });
      setLockConfirmOpen(false);
      setIsUnlocked(false);
      setActiveSession(null);
      KioskLockdown.enterFullscreen().catch(() => {});
      fetchKioskStatus();
    } catch (e) {
      console.warn("Lỗi khoá phòng:", e);
    }
  };

  const handleExitToDesktop = () => {
    try {
      // Legacy web diagnostic page only; the standalone EXE handles desktop release itself.
      if (typeof document !== "undefined" && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      window.open("", "_self", "");
      window.close();
    } catch {}
  };

  // Tự động đóng cửa sổ trình duyệt và giải phóng Desktop ngay khi mở khoá thành công
  useEffect(() => {
    if (isUnlocked) {
      try {
        if (typeof document !== "undefined" && document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        window.open("", "_self", "");
        window.close();
      } catch {}
    }
  }, [isUnlocked]);

  // --- TRẠNG THÁI 1: ĐÃ MỞ KHOÁ (GIẢI PHÓNG TOÀN DIỆN MÀN HÌNH DESKTOP) ---
  // Tuyệt đối không để màn hình trắng hoặc thanh nổi chắn màn hình.
  // Browser fallback cannot close a normal user tab automatically; native Kiosk hides all of its own windows.
  if (isUnlocked) {
    return (
      <div className="app-viewport-fixed app-safe-overlay fixed inset-x-0 top-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[var(--muted)] text-[var(--foreground)] p-6 text-center select-none animate-in fade-in duration-300">
        <div className="max-w-md w-full space-y-6">
          <div className="size-20 mx-auto rounded-full bg-emerald-500/20 border-2 border-emerald-500/60 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shadow-xl shadow-emerald-500/10">
            <CheckCircle2 className="size-10" />
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-400 text-xs font-bold">
              <span className="size-2 rounded-full bg-emerald-400 animate-ping" />
              ĐÃ ĐIỂM DANH & MỞ KHOÁ THÀNH CÔNG
            </div>
            <h2 className="text-2xl font-black text-[var(--foreground)] tracking-tight">
              {activeSession?.title ? `${activeSession.title} ` : "BS "}
              {activeSession?.fullName || "Bác sĩ trực"}
            </h2>
            <p className="text-sm text-[var(--muted-foreground)]">
              Phòng làm việc:{" "}
              <strong className="text-[var(--accent-foreground)]">{roomInfo.name}</strong> (
              {roomInfo.code})
            </p>
            <p className="text-xs text-[var(--muted-foreground)] pt-1 leading-relaxed">
              Kiosk Agent đang giải phóng màn hình. Bác sĩ có thể bấm nút bên
              dưới hoặc nhấn <strong>Alt + F4</strong> để vào Desktop làm việc
              ngay:
            </p>
          </div>

          <div className="pt-2 flex flex-col gap-3">
            <button
              type="button"
              onClick={handleExitToDesktop}
              className="w-full py-3.5 px-6 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] active:scale-95 text-[var(--primary-foreground)] font-bold text-sm shadow-xl shadow-[var(--primary)]/30 transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <span>Vào Desktop làm việc ngay (Đóng Kiosk)</span>
            </button>

            <button
              type="button"
              onClick={handleLockRoom}
              className="w-full py-2.5 px-4 rounded-xl border border-[var(--border)] bg-[var(--muted)]/80 hover:bg-[var(--muted)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] text-xs font-medium transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <Lock className="size-3.5 text-rose-400" />
              <span>Khoá lại máy trạm</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- TRẠNG THÁI 2: ĐANG KHOÁ (PHỦ TOÀN MÀN HÌNH BẢO VỆ MÁY TRẠM) ---
  return (
    <div
      className={`app-viewport-min app-safe-page relative w-full max-w-full flex flex-col justify-between overflow-hidden select-none transition-colors duration-300 ${
        isDarkMode
          ? "bg-[var(--muted)] text-[var(--muted-foreground)]"
          : "bg-[var(--card)] text-[var(--muted-foreground)]"
      }`}
    >
      {/* Cảnh báo khi người dùng thoát toàn màn hình */}
      {showExitWarning && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="kiosk-fullscreen-warning-title"
          className="app-viewport-fixed app-safe-overlay fixed inset-x-0 top-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[var(--muted)]/95 backdrop-blur-xl p-6 text-center"
        >
          <div className="h-20 w-20 rounded-3xl bg-amber-500/10 border-2 border-amber-500/40 text-amber-400 flex items-center justify-center mb-4">
            <Shield className="h-10 w-10 animate-pulse" />
          </div>
          <h2 id="kiosk-fullscreen-warning-title" className="text-xl font-black text-[var(--foreground)]">
            MÁY TRẠM YÊU CẦU TOÀN MÀN HÌNH
          </h2>
          <p className="mt-2 text-xs text-[var(--muted-foreground)] max-w-sm">
            Nhấp chuột vào bất kỳ đâu để khôi phục chế độ toàn màn hình bảo vệ
            phòng khám.
          </p>
          <button
            type="button"
            autoFocus
            onClick={() => KioskLockdown.enterFullscreen()}
            className="mt-6 px-6 py-2.5 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] font-bold text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Khôi phục toàn màn hình
          </button>
        </div>
      )}

      {/* Header đỉnh máy trạm */}
      <header
        className={`px-6 sm:px-8 py-4 sm:py-5 flex items-center justify-between border-b backdrop-blur-md ${
          isDarkMode
            ? "border-[var(--border)]/80 bg-[var(--muted)]/60"
            : "border-[var(--border)] bg-white/80 shadow-sm"
        }`}
      >
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={handleLogoSecretClick}
            className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-2xl bg-[var(--primary)]/10 border border-[var(--border)]/30 text-[var(--accent-foreground)] dark:text-[var(--primary)] shadow-md cursor-pointer shrink-0"
            title="Nhấp 5 lần để mở hỗ trợ IT"
          >
            <Shield className="h-7 w-7 sm:h-8 sm:w-8" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-[var(--primary-hover)] dark:text-[var(--primary)] bg-[var(--primary)]/10 dark:bg-[var(--primary)]/20 px-2 py-0.5 rounded border border-[var(--primary)]/30 dark:border-[var(--primary)]/40">
                QLBV · HỆ THỐNG PHÒNG KHÁM
              </span>
            </div>
            <h1 className="text-lg sm:text-2xl font-black tracking-tight mt-0.5">
              {roomInfo.name}{" "}
              <span className="text-[var(--accent-foreground)] dark:text-[var(--primary)] font-mono">
                [{roomInfo.code}]
              </span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3 sm:gap-6">
          <div className="text-right hidden md:block">
            <div className="flex items-center gap-1.5 text-xs font-semibold opacity-70 justify-end">
              <Clock className="h-3.5 w-3.5 text-[var(--accent-foreground)] dark:text-[var(--primary)]" />
              <span>GIỜ HỆ THỐNG</span>
            </div>
            <div className="text-base sm:text-lg font-bold font-mono mt-0.5">
              {currentTime}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsDarkMode(!isDarkMode)}
            className="p-2.5 rounded-xl border border-[var(--border)] dark:border-[var(--border)] bg-white dark:bg-[var(--muted)]/60 text-[var(--muted-foreground)] dark:text-[var(--muted-foreground)] cursor-pointer"
            title="Chuyển chế độ Sáng / Tối"
          >
            {isDarkMode ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-[var(--accent-foreground)]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsITModalOpen(true)}
            className="flex items-center gap-1.5 text-xs font-medium border border-[var(--border)] dark:border-[var(--border)] bg-white dark:bg-[var(--muted)]/60 px-3 py-2 rounded-xl cursor-pointer"
            title="Hỗ trợ IT (Ctrl + Shift + Alt + F12)"
          >
            <Lock className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Kỹ thuật IT</span>
          </button>
        </div>
      </header>

      {/* Khối chính: Mã QR & Thông tin ca trực */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-5xl grid grid-cols-1 md:grid-cols-2 gap-8 sm:gap-12 items-center">
          {/* Cột trái: Thông tin ca trực & hướng dẫn */}
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
              </span>
              MÀN HÌNH ĐANG KHOÁ — CHỜ BÁC SĨ ĐIỂM DANH
            </div>

            <div>
              <h2 className="text-2xl sm:text-3xl font-black leading-tight">
                Quét mã QR bằng Camera điện thoại để mở khoá ca làm việc
              </h2>
              <p className="mt-2 text-xs sm:text-sm opacity-75 leading-relaxed">
                Hệ thống xác thực khuôn mặt và tự động đối soát với bảng phân
                công ca trực của bệnh viện.
              </p>
            </div>

            {/* Thông tin Bác sĩ được xếp trực từ PostgreSQL CSDL QLBV */}
            <div
              className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
                isDarkMode
                  ? "border-[var(--border)]/20 bg-[var(--primary)]/20"
                  : "border-[var(--border)] bg-[var(--accent)]/60 shadow-sm"
              }`}
            >
              <div className="flex items-center justify-between border-b border-[var(--border)]/20 pb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--accent-foreground)] dark:text-[var(--primary)] flex items-center gap-1.5">
                  <Stethoscope className="h-4 w-4" />
                  PHÂN CÔNG CA TRỰC HIỆN TẠI
                </span>
                <span
                  className={`text-xs font-mono px-2.5 py-0.5 rounded-full font-bold ${
                    scheduledDuty
                      ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : "bg-[var(--muted)] text-[var(--muted-foreground)]"
                  }`}
                >
                  {scheduledDuty?.shiftName || "Ngoài ca trực"}
                </span>
              </div>

              <div className="grid gap-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
                <div>
                  <span className="text-xs opacity-70 block">Danh sách người trực:</span>
                  {scheduledStaff.length ? (
                    <ul className="mt-1.5 space-y-1" aria-label="Danh sách người trực ca hiện tại">
                      {scheduledStaff.map((staff) => (
                        <li key={`${staff.username}-${staff.shiftName}`} className="font-bold text-sm sm:text-base text-[var(--accent-foreground)] dark:text-[var(--primary)]">
                          {staff.title ? `${staff.title} ` : ""}{staff.fullName}
                          <span className="ml-1.5 text-xs font-normal opacity-70">· {staff.roleName}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="font-bold text-sm sm:text-base text-[var(--muted-foreground)]">Không có ca trực hoạt động</span>
                  )}
                </div>
                <div className="sm:text-right">
                  <span className="text-xs opacity-70 block">Khung giờ trực:</span>
                  <span
                    className={`font-semibold font-mono ${
                      scheduledDuty
                        ? "text-[var(--accent-foreground)] dark:text-[var(--primary)]"
                        : "text-[var(--muted-foreground)]"
                    }`}
                  >
                    {scheduledDuty?.startTime && scheduledDuty?.endTime
                      ? `${scheduledDuty.startTime} – ${scheduledDuty.endTime}`
                      : "Đã hết giờ làm việc"}
                  </span>
                </div>
              </div>
            </div>

            {/* 3 Bước hướng dẫn với mũi tên điều hướng */}
            <div className="flex items-center justify-between gap-1.5 sm:gap-2.5 pt-1">
              {/* Bước 1 */}
              <div className="flex-1 rounded-xl border border-[var(--border)] dark:border-[var(--border)] p-2.5 text-center bg-white/50 dark:bg-[var(--muted)]/30">
                <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--primary)]/10 text-[var(--accent-foreground)] dark:text-[var(--primary)] font-bold text-xs mb-1">
                  1
                </div>
                <p className="text-xs font-bold leading-tight">Quét mã QR</p>
                <p className="text-[10px] opacity-70 mt-0.5">
                  Camera điện thoại
                </p>
              </div>

              {/* Mũi tên 1 -> 2 */}
              <div className="text-[var(--accent-foreground)]/70 dark:text-[var(--primary)]/70 shrink-0">
                <ArrowRight className="h-4 w-4" />
              </div>

              {/* Bước 2 */}
              <div className="flex-1 rounded-xl border border-[var(--border)] dark:border-[var(--border)] p-2.5 text-center bg-white/50 dark:bg-[var(--muted)]/30">
                <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--primary)]/10 text-[var(--accent-foreground)] dark:text-[var(--primary)] font-bold text-xs mb-1">
                  2
                </div>
                <p className="text-xs font-bold leading-tight">
                  Nhìn thẳng camera điện thoại để xác thực
                </p>
                <p className="text-[10px] opacity-70 mt-0.5">
                  Xác thực tự động
                </p>
              </div>

              {/* Mũi tên 2 -> 3 */}
              <div className="text-[var(--accent-foreground)]/70 dark:text-[var(--primary)]/70 shrink-0">
                <ArrowRight className="h-4 w-4" />
              </div>

              {/* Bước 3 */}
              <div className="flex-1 rounded-xl border border-[var(--border)] dark:border-[var(--border)] p-2.5 text-center bg-white/50 dark:bg-[var(--muted)]/30">
                <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--primary)]/10 text-[var(--accent-foreground)] dark:text-[var(--primary)] font-bold text-xs mb-1">
                  3
                </div>
                <p className="text-xs font-bold leading-tight">
                  Mở khóa màn hình thành công
                </p>
                <p className="text-[10px] opacity-70 mt-0.5">
                  Vào màn hình Desktop
                </p>
              </div>
            </div>
          </div>

          {/* Cột phải: Mã QR động */}
          <div className="flex flex-col items-center justify-center">
            <div className="relative p-4 sm:p-5 rounded-3xl bg-white shadow-2xl border-4 border-[var(--border)]/30 flex items-center justify-center min-w-[260px] min-h-[260px] overflow-hidden">
              <canvas
                ref={qrCanvasRef}
                className={!qrUrl || isDoctorScanning ? "hidden" : "block"}
              />
              {!qrUrl && (
                <div className="flex flex-col items-center justify-center p-6 text-[var(--muted-foreground)] text-center">
                  <Loader2 className="h-8 w-8 animate-spin text-[var(--accent-foreground)] mb-2" />
                  <span className="text-xs font-medium">
                    Đang tạo mã QR bảo mật...
                  </span>
                </div>
              )}

              {/* Lớp phủ TRẮNG che kín mã QR trong thời gian xác thực */}
              {isDoctorScanning && (
                <div className="absolute inset-0 bg-white rounded-3xl flex flex-col items-center justify-center p-4 text-center z-10">
                  <div className="h-14 w-14 rounded-2xl bg-[var(--primary)]/10 border border-[var(--border)]/30 flex items-center justify-center mb-2.5">
                    <Loader2 className="h-7 w-7 text-[var(--accent-foreground)] animate-spin" />
                  </div>
                  <span className="text-sm font-bold text-[var(--muted-foreground)]">
                    Đang nhận diện khuôn mặt...
                  </span>
                  <div className="mt-3 px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] font-mono text-xs font-bold border border-[var(--border)]">
                    Thời gian còn: {expiresInSeconds}s
                  </div>
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center justify-center gap-3 text-xs opacity-75 min-h-[24px]">
              {!isDoctorScanning && (
                <>
                  <span>
                    Hết hạn sau:{" "}
                    <strong className="font-mono text-[var(--accent-foreground)] dark:text-[var(--primary)]">
                      {expiresInSeconds}s
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={refreshQrSession}
                    disabled={isRefreshing}
                    className="flex items-center gap-1 text-[var(--accent-foreground)] dark:text-[var(--primary)] hover:underline cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isRefreshing ? "animate-spin" : ""}`}
                    />
                    <span>Đổi mã mới</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Footer đáy màn hình */}
      <footer
        className={`px-6 sm:px-8 py-3.5 border-t text-xs flex items-center justify-center text-center font-bold tracking-wider uppercase opacity-85 ${
          isDarkMode
            ? "border-[var(--border)]/80 bg-[var(--muted)]/80 text-[var(--muted-foreground)]"
            : "border-[var(--border)] bg-white/80 text-[var(--muted-foreground)]"
        }`}
      >
        <span>Bệnh viện quân y 4</span>
      </footer>

      {/* Hộp thoại mở khoá IT khẩn cấp */}
      {isITModalOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="kiosk-it-dialog-title" className="app-viewport-fixed app-safe-overlay fixed inset-x-0 top-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 backdrop-blur-md p-4">
          <form
            onSubmit={handleITOverride}
            className="w-full max-w-sm rounded-3xl border border-[var(--border)] bg-[var(--muted)] p-6 text-[var(--foreground)] shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
              <Shield className="h-5 w-5 text-amber-400" />
              <h3 id="kiosk-it-dialog-title" className="text-sm font-bold">
                Mở khoá Khẩn cấp dành cho IT
              </h3>
            </div>
            <p className="text-xs text-[var(--muted-foreground)]">
              Nhập mã PIN Quản trị viên để mở khoá trực tiếp máy trạm.
            </p>
            {itError && <p id="kiosk-it-error" role="alert" className="text-xs text-rose-400">{itError}</p>}
            <input
              type="password"
              required
              autoFocus
              aria-label="Mã PIN quản trị viên"
              aria-invalid={!!itError}
              aria-describedby={itError ? "kiosk-it-error" : undefined}
              placeholder="Nhập mã PIN IT"
              value={itPinInput}
              onChange={(e) => setItPinInput(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-center text-lg tracking-widest font-mono text-[var(--foreground)] focus:outline-none focus:border-[var(--border)]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setIsITModalOpen(false)}
                className="flex-1 py-2 rounded-xl border border-[var(--border)] text-xs text-[var(--muted-foreground)] cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                className="flex-1 py-2 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-xs font-bold text-[var(--primary-foreground)] cursor-pointer"
              >
                Mở khoá
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
