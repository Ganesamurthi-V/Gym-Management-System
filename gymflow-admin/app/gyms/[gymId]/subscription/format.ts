// Display helpers for the subscription panel. Every date is shown in IST, never the browser's zone.
const IST = 'Asia/Kolkata'

export function fmtDate(iso?: string | null, fallback = '—'): string {
  if (!iso) return fallback
  return new Date(iso).toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' })
}

export function fmtDateTime(iso?: string | null, fallback = '—'): string {
  if (!iso) return fallback
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: IST, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

export function formatInr(amount?: number | string | null): string {
  const n = Number(amount ?? 0)
  return `₹${Math.round(Number.isFinite(n) ? n : 0).toLocaleString('en-IN')}`
}

/** YYYY-MM-DD of the IST calendar day, for <input type="date">. */
export function toIstDateInput(iso?: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: IST })
}

/** IST calendar day -> ISO instant: start of day for start dates, end of day for end dates. */
export function fromIstDateInput(day: string, edge: 'start' | 'end'): string | null {
  if (!day) return null
  return new Date(`${day}T${edge === 'start' ? '00:00:00' : '23:59:59'}+05:30`).toISOString()
}

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^0-9+]/g, '')}`
}

/** wa.me needs the country code: a bare 10-digit (or 0-prefixed) Indian mobile gets 91 in front. */
export function waHref(phone: string): string {
  let digits = phone.replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (digits.length === 10) digits = `91${digits}`
  return `https://wa.me/${digits}`
}
