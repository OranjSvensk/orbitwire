// Formatting helpers for times, prices and percentages.

export function formatTime(iso, timeZone) {
  if (!iso) return "";
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatDate(isoDate) {
  // "2026-12-17" -> "Dec 17". Noon UTC keeps the day from shifting in any time zone.
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" })
    .format(new Date(`${isoDate}T12:00:00Z`));
}

export function formatPrice(value) {
  if (typeof value !== "number") return "—";
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatChange(change, pct) {
  if (typeof change !== "number") return "";
  const sign = change > 0 ? "+" : change < 0 ? "−" : "";
  const abs = Math.abs(change).toFixed(2);
  const pctText = typeof pct === "number" ? ` (${sign}${Math.abs(pct).toFixed(2)}%)` : "";
  return `${sign}${abs}${pctText}`;
}
