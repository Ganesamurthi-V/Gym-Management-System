/**
 * lib/member-utils.ts
 *
 * Pure formatting helpers — no server-only imports.
 * Safe to use in both Server Components and 'use client' components.
 */

const PLAN_LABELS: Record<string, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly (3 Months)',
  annual: 'Annual (12 Months)',
}

export function formatPlan(plan: string): string {
  return PLAN_LABELS[plan] ?? plan.charAt(0).toUpperCase() + plan.slice(1)
}

/** The plan name without its length, for headings: "Quarterly", not "Quarterly (3 Months)". */
export function shortPlanName(plan: string): string {
  return plan in PLAN_LABELS ? PLAN_LABELS[plan].replace(/ \(.*\)$/, '') : formatPlan(plan)
}

// Always the Indian day: the server runs in UTC, and rendering a different day than the phone does
// makes React discard the page.
const timeZone = 'Asia/Kolkata'

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function formatDateShort(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', {
    timeZone,
    day: 'numeric',
    month: 'short',
  })
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount)
}
