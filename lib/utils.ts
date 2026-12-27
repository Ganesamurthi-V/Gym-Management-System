import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { addMonths, differenceInDays, format, parseISO } from 'date-fns'
import type { MemberStatus, Plan } from '@/types'
import { istToday } from '@/lib/gamification/periods'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function getPlanDuration(plan: Plan): number {
  switch (plan) {
    case 'monthly': return 1
    case 'quarterly': return 3
    case 'annual': return 12
    case 'custom': return 1
  }
}

export function calcEndDate(startDate: string, plan: Plan, customMonths?: number): string {
  const start = parseISO(startDate)
  const months = plan === 'custom' ? (customMonths ?? 1) : getPlanDuration(plan)
  const end = addMonths(start, months)
  return format(end, 'yyyy-MM-dd')
}

/**
 * Today's calendar date in Asia/Kolkata as yyyy-MM-dd. Vercel servers run in UTC, so
 * format(new Date(), ...) is still "yesterday" between 00:00 and 05:30 IST.
 */
export function todayIST(): string {
  return istToday()
}

export function getMemberStatus(endDate: string): MemberStatus {
  const today = todayIST()
  if (endDate < today) return 'expired'
  const daysLeft = differenceInDays(parseISO(endDate), parseISO(today))
  if (daysLeft <= 7) return 'expiring'
  return 'active'
}

export function getDaysRemaining(endDate: string): number {
  const today = todayIST()
  return differenceInDays(parseISO(endDate), parseISO(today))
}

const IST_OFFSET_MS = 330 * 60_000

/**
 * Format a moment as Indian wall-clock time on any machine. Plain format() uses the machine's own
 * zone: the server (UTC) and the phone (IST) then render different text, and React discards the page.
 */
export function formatIST(at: string | Date, pattern: string): string {
  const ms = (typeof at === 'string' ? parseISO(at) : at).getTime()
  return format(parseISO(new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 19)), pattern)
}

export function formatDate(date: string): string {
  // A plain day has no zone; a timestamp is shown as the Indian day it fell on.
  return date.length > 10 ? formatIST(date, 'dd MMM yyyy') : format(parseISO(date), 'dd MMM yyyy')
}

export const WHOLE_RUPEES_MESSAGE = 'Enter whole rupees only, for example 1500'

/** A typed amount, or null when it is not whole rupees. parseInt would save 1500.75 as 1500 and 1e3 as 1. */
export function parseRupees(text: string): number | null {
  return /^\d{1,8}(\.0*)?$/.test(text.trim()) ? parseInt(text, 10) : null
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function isValidPhone(phone: string): boolean {
  return /^[0-9]{10}$/.test(phone.replace(/\D/g, '').slice(-10))
}

export function buildWhatsAppLink(phone: string, memberName: string, endDate: string): string {
  const message = `Hi ${memberName}! 🏋️ Your gym membership expires on ${formatDate(endDate)}. Please renew to continue your fitness journey. Contact us to renew.`
  return buildCustomWhatsAppLink(phone, message)
}

export function buildCustomWhatsAppLink(phone: string, message: string): string {
  const cleanPhone = phone.replace(/\D/g, '')
  // Use the last 10 digits as the local number and always prefix 91. A bare
  // startsWith('91') check mis-handled 10-digit numbers that begin with "91"
  // (e.g. 9198765432), sending them without a country code.
  const withCountryCode = cleanPhone.length >= 10 ? `91${cleanPhone.slice(-10)}` : cleanPhone
  return `https://wa.me/${withCountryCode}?text=${encodeURIComponent(message)}`
}

export const PLAN_LABELS: Record<Plan, string> = {
  monthly: 'Monthly (1 month)',
  quarterly: 'Quarterly (3 months)',
  annual: 'Annual (12 months)',
  custom: 'Custom',
}

export const PAYMENT_MODE_LABELS: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
}
