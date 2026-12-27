import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import type { ReportData } from './report-data'
import { monthChange, runRate, weekdayInsight } from './insights'

// jsPDF's built-in fonts have no ₹ glyph, so the PDF writes "Rs."
const rs = (amount: number) => `Rs. ${Math.round(amount).toLocaleString('en-IN')}`
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many)
const PLAN_NAMES: Record<string, string> = { monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Annual', custom: 'Custom' }
const planName = (plan: string) => PLAN_NAMES[plan] ?? plan
const shortDate = (iso: string) => format(parseISO(iso), 'dd MMM yyyy')

const BRAND: [number, number, number] = [37, 99, 235]
const INK: [number, number, number] = [15, 23, 42]
const MUTED: [number, number, number] = [100, 116, 139]
const TILE_BG: [number, number, number] = [241, 245, 249]
const RED: [number, number, number] = [220, 38, 38]

type AutoTableDoc = { lastAutoTable?: { finalY: number } }

/**
 * Builds and downloads the owner's report PDF: headline figures first, then one
 * short table per question (money, dues, renewals, lapsed, inactive, attendance).
 * jsPDF is loaded on demand, so it is imported here rather than at the top.
 */
export async function downloadReportPdf(data: ReportData, gymName: string, today: string) {
  const [{ default: JsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new JsPDF()
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const M = 14
  const { members, dues, attendance, inactive, lapsed, expiring } = data
  const thisMonth = data.months[data.months.length - 1]
  const lastMonth = data.months[data.months.length - 2]
  const change = monthChange(data.months)
  const rate = runRate(data.months)
  const week = weekdayInsight(attendance)
  let y = 0

  // ── Header band ──
  doc.setFillColor(...BRAND)
  doc.rect(0, 0, pageW, 30, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.text(gymName, M, 14)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('Gym report', M, 22)
  doc.text(`Generated ${format(new Date(), 'dd MMM yyyy, h:mm a')}`, pageW - M, 22, { align: 'right' })
  y = 40

  // ── Headline tiles: the answer before the detail ──
  const tiles: { label: string; value: string; note: string; alert?: boolean }[] = [
    {
      label: `Collected in ${thisMonth.label}`,
      value: rs(thisMonth.total),
      note: change === null ? `${lastMonth.label}: ${rs(lastMonth.total)}` : `${change >= 0 ? 'Up' : 'Down'} ${Math.abs(Math.round(change * 100))}% on ${lastMonth.label}`,
    },
    { label: 'Active members', value: String(members.active), note: `of ${members.total} total` },
    { label: 'Pending dues', value: rs(dues.total), note: `${dues.count} ${plural(dues.count, 'member')}`, alert: dues.total > 0 },
    { label: 'Ending in 7 days', value: String(members.expiring7), note: `${members.expiring30} within 30 days` },
    { label: 'Check-ins today', value: attendance.tracked ? String(attendance.today) : 'n/a', note: attendance.tracked ? `${attendance.total} in the last 30 days` : 'attendance not tracked' },
    { label: 'Lapsed, not renewed', value: String(lapsed.count), note: 'ended in the last 30 days', alert: lapsed.count > 0 },
  ]
  const gap = 4
  const tileW = (pageW - M * 2 - gap * 2) / 3
  const tileH = 24
  tiles.forEach((tile, i) => {
    const x = M + (i % 3) * (tileW + gap)
    const ty = y + Math.floor(i / 3) * (tileH + gap)
    doc.setFillColor(...TILE_BG)
    doc.roundedRect(x, ty, tileW, tileH, 2, 2, 'F')
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...MUTED)
    doc.text(tile.label, x + 3, ty + 6)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(14)
    doc.setTextColor(...(tile.alert ? RED : INK))
    doc.text(tile.value, x + 3, ty + 14)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...MUTED)
    doc.text(tile.note, x + 3, ty + 20)
  })
  y += (tileH + gap) * 2 + 4

  // ── Section helpers ──
  const tableEnd = () => (doc as unknown as AutoTableDoc).lastAutoTable?.finalY ?? y
  // True while the last heading has no table under it (an "all clear" line), so the next one clears it.
  let bare = false
  function heading(title: string, sub?: string) {
    if (bare) y += 8
    bare = true
    if (y > pageH - 45) {
      doc.addPage()
      y = 20
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(...INK)
    doc.text(title, M, y)
    if (sub) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
      doc.setTextColor(...MUTED)
      doc.text(sub, M, y + 5)
    }
    y += sub ? 8 : 4
  }
  function table(head: string[], body: (string | number)[][], opts: { right?: number[]; foot?: string[] } = {}) {
    bare = false
    autoTable(doc, {
      startY: y,
      head: [head],
      body,
      foot: opts.foot ? [opts.foot] : undefined,
      margin: { left: M, right: M },
      theme: 'striped',
      styles: { fontSize: 9, cellPadding: 2, textColor: INK },
      headStyles: { fillColor: BRAND, textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: TILE_BG, textColor: INK, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      // Per cell, so the header and total rows line up with their numbers (columnStyles skips them).
      didParseCell: hook => {
        if (opts.right?.includes(hook.column.index)) hook.cell.styles.halign = 'right'
      },
    })
    y = tableEnd() + 10
  }
  function more(shown: number, total: number) {
    if (total > shown) {
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8)
      doc.setTextColor(...MUTED)
      doc.text(`Showing ${shown} of ${total}. The rest are in the app.`, M, y - 6)
    }
  }
  const daysLeft = (date: string) => differenceInCalendarDays(parseISO(date), parseISO(today))

  // ── Money ──
  heading('Money collected', rate ? `A usual month brings in about ${rs(rate.average)} (best ${rs(rate.high)}, lowest ${rs(rate.low)}).` : 'Last six months, oldest first.')
  const sum = (pick: (m: ReportData['months'][number]) => number) => data.months.reduce((t, m) => t + pick(m), 0)
  table(
    ['Month', 'Memberships', 'Dues', 'Inventory', 'Total', 'New', 'Renewals'],
    data.months.map(m => [m.label, rs(m.memberships), rs(m.dues), rs(m.inventory), rs(m.total), m.newMembers, m.renewals]),
    { right: [1, 2, 3, 4, 5, 6], foot: ['6 months', rs(sum(m => m.memberships)), rs(sum(m => m.dues)), rs(sum(m => m.inventory)), rs(sum(m => m.total)), String(sum(m => m.newMembers)), String(sum(m => m.renewals))] },
  )
  const modes = [
    ['UPI', sum(m => m.upi)],
    ['Cash', sum(m => m.cash)],
    ['Card', sum(m => m.card)],
  ] as const
  const modeTotal = modes.reduce((t, [, v]) => t + v, 0)
  if (modeTotal > 0) {
    heading('How members paid', 'Last six months.')
    table(['Mode', 'Amount', 'Share'], modes.filter(([, v]) => v > 0).map(([label, v]) => [label, rs(v), `${Math.round((v / modeTotal) * 100)}%`]), { right: [1, 2] })
  }

  // ── Dues ──
  heading('Pending dues', dues.count === 0 ? 'Nobody owes anything.' : `${rs(dues.total)} from ${dues.count} ${plural(dues.count, 'member')}, largest first.`)
  if (dues.top.length > 0) {
    table(['#', 'Name', 'Phone', 'Pending'], dues.top.map((p, i) => [i + 1, p.name, p.phone, rs(p.amount)]), { right: [3] })
    more(dues.top.length, dues.count)
  }

  // ── Renewals ──
  heading('Plans ending in the next 30 days', `${members.expiring7} within 7 days, ${members.expiring30} within 30. Renewals worth about ${rs(members.renewal30)}.`)
  if (expiring.length > 0) {
    table(
      ['Name', 'Phone', 'Plan', 'Ends', 'Days left', 'Renewal'],
      expiring.map(p => {
        const d = daysLeft(p.endDate)
        return [p.name, p.phone, planName(p.plan), shortDate(p.endDate), d <= 0 ? 'Today' : String(d), rs(p.amount)]
      }),
      { right: [4, 5] },
    )
    more(expiring.length, members.expiring30)
  }

  // ── Lapsed ──
  if (lapsed.count > 0) {
    heading('Ended in the last 30 days, not renewed', `${lapsed.count} ${plural(lapsed.count, 'member')} to win back.`)
    table(['Name', 'Phone', 'Plan', 'Ended'], lapsed.top.map(p => [p.name, p.phone, planName(p.plan), shortDate(p.endDate)]))
    more(lapsed.top.length, lapsed.count)
  }

  // ── Attendance ──
  if (attendance.tracked) {
    heading('Attendance, last 30 days', week ? `Busiest on ${week.busiest.name}, quietest on ${week.quietest.name}. ${Math.round(week.morningShare * 100)}% of check-ins are in the morning.` : 'No check-ins recorded yet.')
    if (attendance.total > 0) {
      table(['Day', 'Check-ins'], attendance.byDay.map(d => [d.name, d.count]), { right: [1] })
    }
    if (inactive.count > 0) {
      heading('Members who stopped coming', `${inactive.count} active ${plural(inactive.count, 'member')} with no recent visit.`)
      table(['Name', 'Phone', 'Last visit'], inactive.top.map(p => [p.name, p.phone, p.lastVisit ? shortDate(p.lastVisit) : 'Never']))
      more(inactive.top.length, inactive.count)
    }
  }

  // ── Members by plan ──
  if (data.plans.length > 0) {
    heading('Members by plan')
    table(['Plan', 'Members'], data.plans.map(p => [planName(p.plan), p.count]), { right: [1] })
  }

  // ── Footer on every page ──
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...MUTED)
    doc.text('Made with GymFlow', M, pageH - 8)
    doc.text(`Page ${i} of ${pages}`, pageW - M, pageH - 8, { align: 'right' })
  }

  doc.save(`gymflow-report-${today}.pdf`)
}
