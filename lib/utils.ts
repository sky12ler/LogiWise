import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }
export const formatMoney = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" }).format(value);
export const formatDate = (value: string | Date) => new Intl.DateTimeFormat("en-MY", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
/** A date-only value such as a promised date ("2026-12-09") as "9 Dec 2026", the same style as formatDate. Other text is returned as it is. */
export const formatDay = <T extends string | null | undefined>(value: T): T | string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  ? new Intl.DateTimeFormat("en-MY", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`)) : value;
