// Small date and text helpers shared by the model, view and controller.

export const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;

export function startOfDay(date) {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day;
}

export function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

// Weeks start on Monday.
export function startOfWeek(date) {
  const day = startOfDay(date);
  const offset = (day.getDay() + 6) % 7;
  return addDays(day, -offset);
}

export function isSameDay(first, second) {
  return startOfDay(first).getTime() === startOfDay(second).getTime();
}

// "2026-12-18" in local time, used to match holidays and selected days.
export function toDateKey(date) {
  const day = new Date(date);
  const month = String(day.getMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(day.getDate()).padStart(2, "0");
  return `${day.getFullYear()}-${month}-${dayOfMonth}`;
}

// Converts a saved ISO date into the value a datetime-local input expects.
export function toLocalInputValue(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * MINUTE_MS);
  return local.toISOString().slice(0, 16);
}

export function formatToday(now) {
  return new Date(now).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export function formatTime(date) {
  return new Date(date).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatShortDate(date) {
  return new Date(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

// Friendly deadline text such as "Today · 11:59 PM" or "Overdue · Dec 2".
export function formatDue(isoString, now) {
  const due = new Date(isoString);
  if (due.getTime() < now) return `Overdue · ${formatShortDate(due)}`;
  if (isSameDay(due, now)) return `Today · ${formatTime(due)}`;
  if (isSameDay(due, addDays(now, 1))) return `Tomorrow · ${formatTime(due)}`;
  const weekday = due.toLocaleDateString("en-US", { weekday: "short" });
  return `${weekday}, ${formatShortDate(due)} · ${formatTime(due)}`;
}

export function greeting(now, name) {
  const hour = new Date(now).getHours();
  let timeOfDay = "evening";
  if (hour < 12) timeOfDay = "morning";
  else if (hour < 17) timeOfDay = "afternoon";
  const firstName = name.trim().split(/\s+/)[0];
  return firstName ? `Good ${timeOfDay}, ${firstName}` : `Good ${timeOfDay}`;
}

export function initials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

export function formatClock(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}
