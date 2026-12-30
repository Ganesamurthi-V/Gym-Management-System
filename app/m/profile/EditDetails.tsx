'use client'

import { useState, type FormEvent, type InputHTMLAttributes } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { Sheet } from '@/components/ui/motion/Sheet'
import { updateMyDetails } from './actions'

export interface EditableDetails {
  phone: string
  email: string
  area: string
  emergencyName: string
  emergencyPhone: string
}

const FIELDS: ReadonlyArray<{ key: keyof EditableDetails; label: string } & InputHTMLAttributes<HTMLInputElement>> = [
  { key: 'phone', label: 'Phone', type: 'tel', inputMode: 'numeric', autoComplete: 'tel-national' },
  { key: 'email', label: 'Email', type: 'email', inputMode: 'email', autoComplete: 'email' },
  { key: 'area', label: 'Area', type: 'text', autoComplete: 'address-level3', maxLength: 100 },
  { key: 'emergencyName', label: 'Emergency contact name', type: 'text', autoComplete: 'off', maxLength: 100 },
  { key: 'emergencyPhone', label: 'Emergency contact phone', type: 'tel', inputMode: 'numeric', autoComplete: 'off' },
]

const digits = (v: string) => v.replace(/\D/g, '')
/** Saved numbers may carry +91 or spaces; the field holds the 10-digit number. */
const tenDigits = (v: string) => (digits(v).length > 10 ? digits(v).slice(-10) : digits(v))

/** The "Edit" button of Personal details and its bottom sheet. */
export function EditDetails({ details }: Readonly<{ details: EditableDetails }>) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState(details)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Filled from the server's values each time it opens, so a refresh after saving shows through.
  function start() {
    setValues({ ...details, phone: tenDigits(details.phone), emergencyPhone: tenDigits(details.emergencyPhone) })
    setError(null)
    setOpen(true)
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (digits(values.phone).length !== 10) return setError('Phone number needs 10 digits.')
    if (values.emergencyPhone && digits(values.emergencyPhone).length !== 10) return setError('Emergency phone needs 10 digits.')
    setSaving(true)
    setError(null)
    try {
      const result = await updateMyDetails(values)
      if (!result.success) return setError(result.error)
      setOpen(false)
      toast.success('Details saved')
      router.refresh()
    } catch {
      setError('Could not save. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={start}
        aria-label="Edit personal details"
        className="-my-2 min-h-[44px] min-w-[44px] text-right text-[15px] font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis"
      >
        Edit
      </button>
      <Sheet open={open} onOpenChange={setOpen} title="Edit personal details">
        <form noValidate onSubmit={save} className="flex flex-col gap-3">
          {FIELDS.map(({ key, label, ...input }) => (
            <label key={key} className="block">
              <span className="mb-[5px] block text-[15px] font-semibold text-slate-900">{label}</span>
              <input
                {...input}
                name={key}
                className="pill-field"
                value={values[key]}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
              />
            </label>
          ))}
          <p className="text-[15px] leading-5 text-slate-500">To change your date of birth or blood group, ask the gym desk.</p>
          {error && <p role="alert" className="text-[15px] leading-5 text-red-600">{error}</p>}
          <div>
            <button type="submit" className="pill-btn" disabled={saving} aria-busy={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="mt-1 min-h-[48px] w-full text-base font-bold text-slate-900">
              Cancel
            </button>
          </div>
        </form>
      </Sheet>
    </>
  )
}
