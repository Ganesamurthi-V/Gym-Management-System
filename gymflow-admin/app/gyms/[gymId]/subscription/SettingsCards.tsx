'use client'

import { useState } from 'react'
import { CalendarDays, Flag, Loader2, Save } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { isPaidPlan } from '@/lib/plan'
import { fromIstDateInput, toIstDateInput } from './format'

async function post(gymId: string, endpoint: string, body: object) {
  const res = await fetch(`/api/admin/gyms/${gymId}/subscription/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'Save failed')
}

const FLAGS = [
  { key: 'is_vip', label: 'VIP Customer' },
  { key: 'is_payment_verified', label: 'Payment Verified' },
  { key: 'whatsapp_enabled', label: 'WhatsApp Enabled' },
  { key: 'priority_support', label: 'Priority Support' },
  { key: 'auto_renewal_eligible', label: 'Auto Renewal Eligible' },
  { key: 'lifetime_offer', label: 'Lifetime Offer Available' },
] as const

type FlagKey = typeof FLAGS[number]['key']

export function NotesFlagsCard({ gymId, gym, onSaved }: { gymId: string; gym: any; onSaved: () => void }) {
  const [notes, setNotes] = useState<string>(gym.admin_notes ?? '')
  const [flags, setFlags] = useState<Record<FlagKey, boolean>>(
    () => Object.fromEntries(FLAGS.map(f => [f.key, !!gym[f.key]])) as Record<FlagKey, boolean>,
  )
  const [saving, setSaving] = useState(false)
  // Only what changed is sent: the route writes an audit entry for notes and for flags separately.
  const notesChanged = notes !== (gym.admin_notes ?? '')
  const changedFlags = FLAGS.filter(f => flags[f.key] !== !!gym[f.key])
  const dirty = notesChanged || changedFlags.length > 0

  async function save() {
    setSaving(true)
    try {
      await post(gymId, 'notes', {
        ...(notesChanged ? { admin_notes: notes } : {}),
        ...Object.fromEntries(changedFlags.map(f => [f.key, flags[f.key]])),
      })
      toast.success('Notes and flags saved')
      onSaved()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Flag className="size-4" /> Admin Notes and Internal Flags</CardTitle>
        <CardDescription>Admin only, not visible to the gym owner</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Textarea
          value={notes}
          onChange={e => setNotes(e.target.value)}
          placeholder="Add internal notes about this customer..."
          aria-label="Admin notes"
          maxLength={5000}
          className="min-h-24"
        />
        <ul className="divide-y rounded-lg border">
          {FLAGS.map(f => (
            <li key={f.key} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <Label htmlFor={`flag-${f.key}`} className="text-sm font-normal">{f.label}</Label>
              <Switch
                id={`flag-${f.key}`}
                checked={flags[f.key]}
                onCheckedChange={v => setFlags(prev => ({ ...prev, [f.key]: v }))}
              />
            </li>
          ))}
          <li className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
            <span>Login Disabled</span>
            <span className="text-muted-foreground">{gym.login_disabled ? 'Yes' : 'No'}</span>
          </li>
        </ul>
        <div className="flex justify-end">
          <Button size="sm" onClick={save} disabled={!dirty || saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Save
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

const DATE_FIELDS = [
  { key: 'subscription_started_at', label: 'Subscription Started', edge: 'start' },
  { key: 'subscription_ends_at', label: 'Subscription Ends', edge: 'end' },
  { key: 'trial_started_at', label: 'Trial Started', edge: 'start' },
  { key: 'trial_ends_at', label: 'Trial Ends', edge: 'end' },
] as const

export function DatesCard({ gymId, gym, onSaved }: { gymId: string; gym: any; onSaved: () => void }) {
  // The dates route refuses trial dates for paid gyms, so they are not offered there.
  const fields = DATE_FIELDS.filter(f => !isPaidPlan(gym.plan_type) || !f.key.startsWith('trial_'))
  const initial = Object.fromEntries(fields.map(f => [f.key, toIstDateInput(gym[f.key])])) as Record<string, string>
  const [values, setValues] = useState(initial)
  const [saving, setSaving] = useState(false)
  // Only changed days are sent, so an untouched date keeps its exact stored time.
  const changed = fields.filter(f => values[f.key] !== initial[f.key])

  async function save() {
    setSaving(true)
    try {
      await post(gymId, 'dates', Object.fromEntries(changed.map(f => [f.key, fromIstDateInput(values[f.key], f.edge)])))
      toast.success('Dates updated')
      onSaved()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarDays className="size-4" /> Subscription Dates</CardTitle>
        <CardDescription>IST calendar days. Leave a date empty to clear it.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields.map(f => (
            <div key={f.key} className="space-y-1">
              <Label htmlFor={`date-${f.key}`} className="text-muted-foreground text-xs">{f.label}</Label>
              <Input
                id={`date-${f.key}`}
                type="date"
                value={values[f.key]}
                onChange={e => setValues(prev => ({ ...prev, [f.key]: e.target.value }))}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <Button size="sm" onClick={save} disabled={changed.length === 0 || saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Save Dates
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
