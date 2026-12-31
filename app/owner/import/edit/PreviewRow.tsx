"use client";

import { memo } from "react";
import { AlertTriangle, Check, Users } from "lucide-react";
import { format, parseISO } from "date-fns";
import type { ImportedMembership } from "@/lib/import/membershipDates";
import type { ImportedRow } from "../page";

const cls = "px-2 py-1 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-400 bg-surface disabled:bg-slate-50 disabled:text-slate-400";

interface Props {
  row: ImportedRow;
  /** The row's end date and days left, null for an unusable start date. */
  m: ImportedMembership | null;
  inGym: boolean;
  /** Already in the gym, or repeated in the file. */
  known: boolean;
  leftOut: boolean;
  changed: boolean;
  selected: boolean;
  onToggle: (id: number) => void;
  onUpdate: (id: number, field: keyof ImportedRow, value: string) => void;
  onValidate: (id: number, value: string) => void;
  onAddAnyway: (id: number, value: boolean) => void;
}

// Memoised: with every prop unchanged a row is not drawn again, so one typed letter draws one row.
export default memo(function PreviewRow({ row, m, inGym, known, leftOut, changed, selected, onToggle, onUpdate, onValidate, onAddAnyway }: Props) {
  const id = row._rowId!;
  const isSkipped = row._status === "error";

  return (
    <tr className={isSkipped ? "bg-red-50 opacity-60" : leftOut ? "bg-slate-50" : selected ? "bg-red-50/60" : changed ? "bg-brand-50/20" : "hover:bg-slate-50"}>
      <td className="px-3 py-2">
        <input type="checkbox"
          checked={selected}
          onChange={() => onToggle(id)}
          className="w-3.5 h-3.5 rounded accent-red-500 cursor-pointer"
        />
      </td>
      <td className="px-3 py-2">
        {isSkipped ? <AlertTriangle className="w-4 h-4 text-red-400" />
          : leftOut ? <Users className="w-4 h-4 text-slate-400" />
          : (row._id_conflict || row._id_missing) ? <AlertTriangle className="w-4 h-4 text-amber-400" />
          : <Check className="w-4 h-4 text-emerald-500" />}
      </td>
      <td className="px-3 py-2">
        <div className="flex flex-col gap-0.5">
          <input
            type="text"
            value={row.member_number ? `GF${row.member_number.padStart(4, '0')}` : ''}
            onChange={e => {
              // Accept "GF0001" or plain "1" — strip prefix and store integer string
              const raw = e.target.value.trim().toUpperCase();
              const digits = raw.startsWith('GF') ? raw.slice(2) : raw;
              const num = parseInt(digits, 10);
              onUpdate(id, "member_number", isNaN(num) ? '' : String(num));
            }}
            onBlur={e => {
              const raw = e.target.value.trim().toUpperCase();
              const digits = raw.startsWith('GF') ? raw.slice(2) : raw;
              onValidate(id, digits);
            }}
            placeholder="GF0001"
            className={`w-20 ${cls} ${
              (row._id_conflict || row._id_missing) ? 'border-red-400 bg-red-50 text-red-700' : ''
            }`}
          />
          {row._id_auto && !row._id_conflict && (
            <span className="text-[9px] text-amber-500 font-semibold leading-none" title="No ID in file — auto-assigned. You can change it.">auto</span>
          )}
          {row._id_conflict && (
            <span className="text-[9px] text-red-500 font-semibold leading-none">taken!</span>
          )}
        </div>
      </td>
      <td className="px-3 py-2">
        <input type="text" value={row.name}
          onChange={e => onUpdate(id, "name", e.target.value)}
          className={`w-36 ${cls}`} />
        {known && (
          <div className="mt-1 flex items-center gap-2 text-[11px] font-semibold">
            <span className="text-slate-600">{!leftOut ? "Will be added again" : inGym ? "Already in your gym" : "Repeated in this file"}</span>
            <button type="button" className="py-1 text-brand-600 underline"
              onClick={() => onAddAnyway(id, leftOut)}>
              {leftOut ? "Add anyway" : "Leave out"}
            </button>
          </div>
        )}
        {row._error && !leftOut && <p className="text-[10px] text-amber-600 mt-0.5">{row._error}</p>}
        {!isSkipped && row.phone && row.phone.length !== 10 && (
          <p className="text-[9px] text-amber-600 font-semibold mt-0.5 leading-tight">⚠ WhatsApp won't work</p>
        )}
      </td>
      <td className="px-3 py-2">
        <input type="tel" value={row.phone} maxLength={10}
          onChange={e => onUpdate(id, "phone", e.target.value)}
          className={`w-28 ${cls}`} />
      </td>
      <td className="px-3 py-2">
        <select value={row.plan}
          onChange={e => onUpdate(id, "plan", e.target.value)}
          className={cls}>
          <option value="monthly">Monthly</option>
          <option value="quarterly">Quarterly</option>
          <option value="annual">Annual</option>
        </select>
        {row.plan_name && (
          <p className="text-[10px] font-bold text-brand-600 mt-0.5 truncate max-w-[9rem]" title={row.plan_name}>{row.plan_name}</p>
        )}
        {row.duration_months !== undefined && (
          <p className="text-[10px] text-slate-500 mt-0.5">{Number.isInteger(row.duration_months) ? `${row.duration_months} months` : `${Math.round(row.duration_months * 30)} days`}</p>
        )}
      </td>
      <td className="px-3 py-2">
        <select value={row.category || 'both'} disabled={!!row.plan_name}
          onChange={e => onUpdate(id, "category", e.target.value)}
          className={cls}>
          <option value="both">Strength + Cardio</option>
          <option value="strength">Strength</option>
          <option value="cardio">Cardio</option>
        </select>
      </td>
      <td className="px-3 py-2">
        <input type="date" value={row.start_date}
          onChange={e => onUpdate(id, "start_date", e.target.value)}
          className={`w-36 ${cls} ${row._start_invalid ? 'border-red-400 bg-red-50' : ''}`} />
      </td>
      <td className="px-3 py-2 whitespace-nowrap">
        {!m ? <span className="text-xs font-semibold text-red-500">Fix start date</span> : (
          <div className="text-xs leading-tight">
            <p className="text-slate-700 font-semibold">{format(parseISO(m.endDate), "dd MMM yyyy")}</p>
            <p className={m.status === "expired" ? "text-red-500 font-semibold" : m.status === "expiring" ? "text-amber-600 font-semibold" : "text-emerald-600 font-semibold"}>
              {m.status === "expired" ? "Expired" : m.daysLeft === 0 ? "Ends today" : `${m.daysLeft} days left`}
              {m.startsInFuture ? " (starts later)" : ""}
            </p>
          </div>
        )}
      </td>
      <td className="px-3 py-2">
        <input type="number" value={row.amount}
          onChange={e => onUpdate(id, "amount", e.target.value)}
          className={`w-20 ${cls}`} />
      </td>
      <td className="px-3 py-2">
        <select value={row.payment_mode}
          onChange={e => onUpdate(id, "payment_mode", e.target.value)}
          className={cls}>
          <option value="cash">Cash</option>
          <option value="upi">UPI</option>
          <option value="card">Card</option>
        </select>
      </td>
      <td className="px-3 py-2">
        <select value={row.gender}
          onChange={e => onUpdate(id, "gender", e.target.value)}
          className={cls}>
          <option value="">—</option>
          <option value="male">Male</option>
          <option value="female">Female</option>
          <option value="other">Other</option>
        </select>
      </td>
      <td className="px-3 py-2">
        <input type="number" value={row.age} min="1" max="120"
          onChange={e => onUpdate(id, "age", e.target.value)}
          className={`w-14 ${cls}`} placeholder="—" />
      </td>
      <td className="px-3 py-2 relative" style={{ minWidth: '180px', maxWidth: '220px', width: '200px' }}>
        <div className="flex items-center gap-1.5 w-full overflow-hidden">
          {row.area && !isSkipped && (
            <span className="w-2 h-2 rounded-full flex-shrink-0 bg-emerald-500" title={`${((row._area_confidence ?? 1) * 100).toFixed(0)}% confidence (${row._area_matched_by ?? 'unknown'})`} />
          )}
          <input type="text" value={row.area}
            onChange={e => onUpdate(id, "area", e.target.value)}
            className={`flex-1 min-w-0 ${cls}`} placeholder="Area" autoComplete="off" />
        </div>
      </td>
    </tr>
  );
});
