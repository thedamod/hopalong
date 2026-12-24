import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const PLATFORM_NAME = "HopAlong";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function sanitizePhoneForWhatsApp(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, "");
  // If user enters a 10-digit Indian mobile number without country code, default to 91
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

export function sanitizePhoneForTel(rawPhone: string): string {
  const trimmed = rawPhone.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  return hasPlus ? `+${digits}` : digits;
}

export function buildWhatsAppUrl(
  rawPhone: string,
  platformName = PLATFORM_NAME
): string {
  const phone = sanitizePhoneForWhatsApp(rawPhone);
  const message = `Hey! I saw your cab-sharing post on ${platformName}. I'm travelling to the same destination on the same date. Is there a seat available?`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export function buildTelUrl(rawPhone: string): string {
  return `tel:${sanitizePhoneForTel(rawPhone)}`;
}

export function formatCurrency(amount: number | null | undefined): string | null {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return null;
  }
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDisplayDate(isoDate: string): string {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round(
    (date.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Tomorrow";

  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
}

export function formatFullDate(isoDate: string): string {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function formatDisplayTime(timeStr: string): string {
  const normalized = timeStr.slice(0, 5);
  const [hStr, mStr] = normalized.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return timeStr;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function getShortPlaceName(location: string): string {
  const commaIdx = location.indexOf(",");
  if (commaIdx > 0) return location.slice(0, commaIdx).trim();
  return location;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIsoDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function matchesTimeWindow(timeStr: string, windowName?: string): boolean {
  if (!windowName || windowName === "any") return true;
  const hour = Number(timeStr.slice(0, 2));
  if (Number.isNaN(hour)) return true;
  switch (windowName) {
    case "morning":
      return hour >= 5 && hour < 12;
    case "afternoon":
      return hour >= 12 && hour < 17;
    case "evening":
      return hour >= 17 && hour < 21;
    case "night":
      return hour >= 21 || hour < 5;
    default:
      return true;
  }
}

export function timeAgo(isoTimestamp: string): string {
  const now = Date.now();
  const then = new Date(isoTimestamp).getTime();
  const diffSec = Math.max(0, Math.floor((now - then) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
  }).format(new Date(isoTimestamp));
}

export function avatarColorForName(name: string): string {
  const palettes = [
    "bg-[#172554] text-white",
    "bg-[#4C1D95] text-white",
    "bg-[#0F766E] text-white",
    "bg-[#1E40AF] text-white",
    "bg-[#6D28D9] text-white",
    "bg-[#047857] text-white",
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return palettes[Math.abs(hash) % palettes.length];
}
