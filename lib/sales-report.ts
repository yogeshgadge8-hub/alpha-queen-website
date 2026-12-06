export function salesDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Kolkata", year:"numeric", month:"2-digit", day:"2-digit"}).format(date);
}

export function reportRange(query: URLSearchParams, now = new Date()) {
  const today = salesDay(now);
  const offsetDay = (offset: number) => new Date(Date.parse(today + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
  const period = query.get("period") ?? "month";
  if (period === "today") return { from: today, to: today };
  if (period === "week") return { from: offsetDay(-6), to: today };
  if (period === "month") return { from: today.slice(0,7) + "-01", to: today };
  const from = query.get("from") ?? "", to = query.get("to") ?? "";
  const valid = (day: string) => {
    const ms = Date.parse(day + "T00:00:00Z");
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
  };
  if (period !== "custom" || !valid(from) || !valid(to) || from > to || to > today) throw new Error("Select a valid date range ending today or earlier.");
  return { from, to };
}

export const emptySales = () => ({
  orders: 0, paid: 0, pending: 0, revenue: 0, gst: 0, productCost: 0, gateway: 0,
  packaging: 0, courier: 0, ads: 0, software: 0, other: 0, profit: 0, missingCost: 0,
});
