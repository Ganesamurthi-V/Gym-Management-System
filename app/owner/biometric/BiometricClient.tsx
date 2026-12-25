'use client'

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Fingerprint, AlertTriangle, Copy, Check, MoreVertical, ChevronDown, RefreshCw, BookOpen, UserPlus } from 'lucide-react'
import toast from 'react-hot-toast'
import { cn } from '@/lib/utils'
import { useRefresh } from '@/lib/hooks/useRefresh'
import {
  deviceStatus, statusLabel, punchStateChip, formatPunchTimeIST, commandStateChip, commandLabel,
  filterPunches, filterCommands, normalizeSerial,
  type DeviceStatus, type ChipTone, type UnmappedPin, type PunchFilterState, type CommandFilterState,
} from '@/lib/devices/ui'
import {
  addDevice, renameDevice, removeDevice, addMemberToDevice, setCommandDialect,
} from './actions'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { isTempId, tempId } from '@/lib/optimistic/core'
import { optimisticErrorMessage, unwrapAction } from '@/lib/optimistic/errors'
import { addDeviceRow, patchDevice, removeDeviceRows, pendingError, type BioState } from './optimistic'
import { MemberPicker } from './MemberPicker'
import { QuickActions, Modal } from './QuickActions'

export type MemberOption = { id: string; name: string; memberNumber: number | null }
export type CommandDialect = 'privilege' | 'pri'
export type DeviceRow = { id: string; name: string; serial: string; lastSeenAt: string | null; commandDialect: CommandDialect; unmapped: UnmappedPin[]; clockSuspect?: boolean }
export type LinkedRow = { id: string; deviceId: string; pin: string; memberName: string; memberNumber: number | null; blocked: boolean }
export type CommandRow = { id: string; deviceId: string; kind: string; pin: string; state: string; createdAt: string }
export type PunchRow = { id: string; deviceId: string; pin: string; punchedAt: string; state: string; memberName: string | null }

const POLL_MS = 15_000

export type Bio = ReturnType<typeof useOptimistic<BioState>>

const STATUS_TONE: Record<DeviceStatus, string> = {
  connected: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  waiting: 'bg-amber-50 text-amber-700 border-amber-200',
  offline: 'bg-slate-100 text-slate-600 border-slate-200',
}
/** The serial is the only credential, so the card shows just the last 4 characters. */
function maskSerial(serial: string): string {
  return serial.length <= 4 ? serial : `•••• ${serial.slice(-4)}`
}

const CHIP_TONE: Record<ChipTone, string> = {
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  slate: 'bg-slate-100 text-slate-600 border-slate-200',
  red: 'bg-red-50 text-red-700 border-red-200',
}

function Section({ n, title, children, className }: { n: number; title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('card bg-surface-card border-surface-border p-4 space-y-3', className)}>
      <h2 className="flex items-center gap-2.5 text-base font-semibold text-slate-900">
        <span className="w-6 h-6 rounded-full bg-brand-500 text-white text-xs font-bold flex items-center justify-center">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

// Offline, router.refresh() would replace the app with the browser's offline page.
function offline(): boolean {
  if (navigator.onLine !== false) return false
  toast.error('You are offline. Check your internet and try again.')
  return true
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-surface-border bg-surface-secondary px-3 py-2">
      <div className="min-w-0">
        <p className="text-xs text-slate-500">{label}</p>
        <p className="text-sm font-semibold text-slate-900 break-all">{value}</p>
      </div>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        className="shrink-0 w-11 h-11 flex items-center justify-center rounded-lg text-slate-500 active:bg-slate-100"
        onClick={async () => {
          try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* clipboard blocked */ }
        }}
      >
        {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
      </button>
    </div>
  )
}

function AddDeviceForm({ bio }: { bio: Bio }) {
  const [name, setName] = useState('')
  const [serial, setSerial] = useState('')
  const [tz, setTz] = useState('Asia/Kolkata')
  const [error, setError] = useState<string | null>(null)
  const pending = bio.isPending('add-device')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !serial.trim()) { setError('Enter a device name and serial number.'); return }
    setError(null)
    const row: DeviceRow = {
      id: tempId(), name: name.trim(), serial: normalizeSerial(serial),
      lastSeenAt: null, commandDialect: 'privilege', unmapped: [],
    }
    void bio.mutate({
      key: 'add-device',
      apply: s => addDeviceRow(s, row),
      serverAction: true,
      commit: async () => unwrapAction(await addDevice(name, serial, tz)),
      // The typed values are only cleared once the device is really saved.
      onSuccess: () => { setName(''); setSerial('') },
      onRollback: err => { setError(optimisticErrorMessage(err)); return true },
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="dev-name">Device name</label>
        <input id="dev-name" className="input-field" placeholder="Front desk" value={name} onChange={e => setName(e.target.value)} maxLength={60} required />
      </div>
      <div>
        <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="dev-serial">Serial number</label>
        <input id="dev-serial" className="input-field uppercase" value={serial} onChange={e => setSerial(e.target.value)} maxLength={64} required autoCapitalize="characters" autoComplete="off" />
        <p className="text-xs text-slate-500 mt-1">On the sticker at the back, or Menu &gt; System Info &gt; Device Info</p>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-slate-600 min-h-[44px] flex items-center justify-between">Advanced<ChevronDown className="w-4 h-4 transition-transform [details[open]_&]:rotate-180" /></summary>
        <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="dev-tz">Timezone</label>
        <select id="dev-tz" className="input-field" value={tz} onChange={e => setTz(e.target.value)}>
          <option value="Asia/Kolkata">India (Asia/Kolkata)</option>
          <option value="UTC">UTC</option>
        </select>
      </details>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <button type="submit" disabled={pending} aria-busy={pending} className="btn-primary">{pending ? 'Adding...' : 'Add device'}</button>
    </form>
  )
}

function DeviceCard({ bio, device, now, serverHost, serverPort, members }: { bio: Bio; device: DeviceRow; now: number; serverHost: string | null; serverPort: string | null; members: MemberOption[] }) {
  const router = useRouter()
  const [menu, setMenu] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(device.name)
  const [error, setError] = useState<string | null>(null)
  const key = `device:${device.id}`
  const pending = bio.isPending(key)
  const status = deviceStatus(device.lastSeenAt, now)

  const rename = () => {
    const next = name.trim()
    if (!next) { setError('Enter a device name'); return }
    setError(null); setRenaming(false); setMenu(false)
    void bio.mutate({
      key,
      apply: s => patchDevice(s, device.id, { name: next }),
      serverAction: true,
      commit: async () => unwrapAction(await renameDevice(device.id, next)),
      onRollback: err => { setName(next); setMenu(true); setRenaming(true); setError(optimisticErrorMessage(err)); return true },
    })
  }

  // No onRollback: the card is gone while this is pending, so the hook's toast says why it came back.
  const remove = () => void bio.mutate({
    key,
    apply: s => removeDeviceRows(s, device.id),
    serverAction: true,
    commit: async () => unwrapAction(await removeDevice(device.id)),
  })

  // Still being created: nothing can be done with it until the server has it.
  if (isTempId(device.id)) {
    return (
      <div className="rounded-xl border border-surface-border bg-surface p-3 opacity-60" aria-busy="true">
        <p className="font-semibold text-slate-900 truncate">{device.name}</p>
        <p className="text-xs text-slate-500 break-all">Serial {maskSerial(device.serial)} - Saving...</p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-surface-border bg-surface p-3 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 truncate">{device.name}</p>
          <p className="text-xs text-slate-500 break-all">Serial {maskSerial(device.serial)}</p>
        </div>
        <button type="button" aria-label="Device options" className="w-11 h-11 -mr-2 -mt-2 flex items-center justify-center rounded-lg text-slate-500 active:bg-slate-100" onClick={() => { setMenu(v => !v); setRenaming(false); setName(device.name) }}>
          <MoreVertical className="w-5 h-5" />
        </button>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <span suppressHydrationWarning className={cn('inline-block text-xs font-medium px-2.5 py-1 rounded-full border', STATUS_TONE[status])}>
          {statusLabel(status, device.lastSeenAt, now)}
        </span>
        <button type="button" className="text-xs font-medium text-brand-500 min-h-[44px] px-1" onClick={() => { if (!offline()) router.refresh() }}>Check status</button>
      </div>

      {device.clockSuspect && (
        <div className="flex items-start gap-2 rounded-xl border bg-amber-50 text-amber-700 border-amber-200 p-3 text-sm" role="status">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <p>Clock looks wrong. Set the date and time on the device. Some punches were ignored because they are dated in the future.</p>
        </div>
      )}

      {menu && (
        <div className="rounded-xl border border-surface-border bg-surface-secondary p-3 space-y-2">
          {renaming ? (
            <div className="flex gap-2">
              <input className="input-field" value={name} onChange={e => setName(e.target.value)} maxLength={60} aria-label="Device name" />
              <button type="button" disabled={pending} aria-busy={pending} className="btn-primary !w-auto" onClick={rename}>Save</button>
            </div>
          ) : (
            <div className="flex gap-2">
              <button type="button" disabled={pending} className="btn-secondary" onClick={() => { setName(device.name); setRenaming(true) }}>Rename</button>
              <button
                type="button" disabled={pending}
                className="btn-secondary !text-red-600"
                onClick={() => { if (window.confirm(`Remove "${device.name}"? Members linked to it will be unlinked.`)) remove() }}
              >Remove</button>
            </div>
          )}
        </div>
      )}

      {serverHost && serverPort ? (
        <div className="space-y-2">
          <p className="text-sm text-slate-700">Type these into the device: <span className="font-medium">Menu &gt; Comm &gt; Cloud Server Setting</span></p>
          <CopyField label="Server address" value={serverHost} />
          <CopyField label="Port" value={serverPort} />
        </div>
      ) : (
        <p className="text-sm text-slate-600">The device server address is not ready yet. Your device is saved; it will connect once the address is shown here.</p>
      )}
      <ManageOnDevice bio={bio} device={device} members={members} />
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </div>
  )
}

function ManageOnDevice({ bio, device, members }: { bio: Bio; device: DeviceRow; members: MemberOption[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [memberId, setMemberId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const dialectKey = `dialect:${device.id}`

  // Waits for the server: only it can say whether the command was queued for the device.
  const add = () => {
    if (!memberId) return
    setMessage(null); setError(null)
    start(async () => {
      try {
        const res = unwrapAction(await addMemberToDevice(device.id, memberId))
        setMessage(res.data?.message ?? 'Member will be added to the device.')
        setMemberId(null)
        router.refresh()
      } catch (err) {
        setError(pendingError(err))
      }
    })
  }

  const changeDialect = (value: CommandDialect) => {
    setError(null)
    void bio.mutate({
      key: dialectKey,
      apply: s => patchDevice(s, device.id, { commandDialect: value }),
      serverAction: true,
      commit: async () => unwrapAction(await setCommandDialect(device.id, value)),
      onRollback: err => { setError(optimisticErrorMessage(err)); return true },
    })
  }

  return (
    <div className="space-y-1">
      {/* Open by default: this is where owners add a member to the device, so it must not look like a plain label. */}
      <details className="text-sm" open>
        <summary className="cursor-pointer font-medium text-slate-700 min-h-[44px] flex items-center justify-between">Manage members on the device<ChevronDown className="w-4 h-4 transition-transform [details[open]_&]:rotate-180" /></summary>
        <div className="space-y-2 pb-2">
          <MemberPicker members={members} value={memberId} onChange={setMemberId} />
          <button type="button" disabled={!memberId || pending} aria-busy={pending} className="btn-secondary" onClick={add}>
            <UserPlus className="w-4 h-4" /> {pending ? 'Adding...' : 'Add to device'}
          </button>
          <p className="text-xs text-slate-500">This creates the member on the device. Enrol their fingerprint or face on the device afterwards.</p>
          {message && <p className="text-sm text-emerald-700" role="status">{message}</p>}
        </div>
      </details>
      <details className="text-sm">
        <summary className="cursor-pointer text-slate-600 min-h-[44px] flex items-center justify-between">Advanced<ChevronDown className="w-4 h-4 transition-transform [details[open]_&]:rotate-180" /></summary>
        <div className="pb-2">
          <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor={`dev-style-${device.id}`}>Command style</label>
          <select id={`dev-style-${device.id}`} className="input-field" value={device.commandDialect} disabled={bio.isPending(dialectKey)} onChange={e => changeDialect(e.target.value as CommandDialect)}>
            <option value="privilege">Standard (recommended)</option>
            <option value="pri">Older devices (use if adding members fails)</option>
          </select>
        </div>
      </details>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </div>
  )
}

function PunchList({ punches }: { punches: PunchRow[] }) {
  return (
    <ul className="divide-y divide-surface-border">
      {punches.map(p => {
        const chip = punchStateChip(p.state)
        return (
          <li key={p.id} className="flex items-center justify-between gap-2 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 truncate">{p.memberName ?? `Device ID ${p.pin}`}</p>
              <p className="text-xs text-slate-500">{formatPunchTimeIST(p.punchedAt)}</p>
            </div>
            <span className={cn('shrink-0 text-xs font-medium px-2.5 py-1 rounded-full border', CHIP_TONE[chip.tone])}>{chip.label}</span>
          </li>
        )
      })}
    </ul>
  )
}

function PunchSection({ punches, devices }: { punches: PunchRow[]; devices: DeviceRow[] }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  if (punches.length === 0) {
    return <p className="text-sm text-slate-600">No punches yet. Ask a member to punch on the device and it will appear here within a minute.</p>
  }
  return (
    <>
      <PunchList punches={punches.slice(0, LATEST)} />
      {punches.length > LATEST && <ShowMore onClick={() => setOpen(true)} />}
      {open && <PunchHistoryDialog punches={punches} devices={devices} onClose={close} />}
    </>
  )
}

function CommandList({ commands, devices }: { commands: CommandRow[]; devices: DeviceRow[] }) {
  const deviceName = new Map(devices.map(d => [d.id, d.name]))
  return (
    <ul className="divide-y divide-surface-border">
      {commands.map(c => {
        const chip = commandStateChip(c.state)
        return (
          <li key={c.id} className="flex items-center justify-between gap-2 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 truncate">{commandLabel(c.kind, c.pin)}</p>
              <p className="text-xs text-slate-500">{devices.length > 1 ? `${deviceName.get(c.deviceId) ?? 'Device'} - ` : ''}{formatPunchTimeIST(c.createdAt)}</p>
            </div>
            <span className={cn('shrink-0 text-xs font-medium px-2.5 py-1 rounded-full border', CHIP_TONE[chip.tone])}>{chip.label}</span>
          </li>
        )
      })}
    </ul>
  )
}

const PUNCH_FILTERS: { value: PunchFilterState; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'applied', label: punchStateChip('applied').label },
  { value: 'unmapped', label: punchStateChip('unmapped').label },
  { value: 'duplicate', label: punchStateChip('duplicate').label },
  { value: 'stale', label: punchStateChip('stale').label },
  { value: 'blocked', label: punchStateChip('blocked').label },
  { value: 'error', label: punchStateChip('error').label },
]
const COMMAND_FILTERS: { value: CommandFilterState; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'queued', label: commandStateChip('queued').label },
  { value: 'sent', label: commandStateChip('sent').label },
  { value: 'done', label: commandStateChip('done').label },
  { value: 'failed', label: commandStateChip('failed').label },
]

function ShowMore({ onClick }: { onClick: () => void }) {
  return <button type="button" className="text-sm font-medium text-brand-500 min-h-[44px] px-1" onClick={onClick}>Show more</button>
}

function PunchHistoryDialog({ punches, devices, onClose }: { punches: PunchRow[]; devices: DeviceRow[]; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [state, setState] = useState<PunchFilterState>('all')
  const [deviceId, setDeviceId] = useState('all')
  const shown = filterPunches(punches, { query, state, deviceId })
  return (
    <Modal title="All punches" onClose={onClose}>
      <input type="search" className="input-field" placeholder="Search name or device ID" aria-label="Search punches" value={query} onChange={e => setQuery(e.target.value)} />
      <select className="input-field" aria-label="Filter by status" value={state} onChange={e => setState(e.target.value as PunchFilterState)}>
        {PUNCH_FILTERS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
      </select>
      {devices.length > 1 && (
        <select className="input-field" aria-label="Device" value={deviceId} onChange={e => setDeviceId(e.target.value)}>
          <option value="all">All devices</option>
          {devices.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      )}
      <p className="text-xs text-slate-500" role="status">Showing {shown.length} of {punches.length} punches</p>
      <PunchList punches={shown} />
    </Modal>
  )
}

function CommandHistoryDialog({ commands, devices, onClose }: { commands: CommandRow[]; devices: DeviceRow[]; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [state, setState] = useState<CommandFilterState>('all')
  const shown = filterCommands(commands, { query, state })
  return (
    <Modal title="All device commands" onClose={onClose}>
      <input type="search" className="input-field" placeholder="Search commands" aria-label="Search commands" value={query} onChange={e => setQuery(e.target.value)} />
      <select className="input-field" aria-label="Filter by status" value={state} onChange={e => setState(e.target.value as CommandFilterState)}>
        {COMMAND_FILTERS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
      </select>
      <p className="text-xs text-slate-500" role="status">Showing {shown.length} of {commands.length} commands</p>
      <CommandList commands={shown} devices={devices} />
    </Modal>
  )
}

const LATEST = 5

function CommandSection({ commands, devices }: { commands: CommandRow[]; devices: DeviceRow[] }) {
  const [open, setOpen] = useState(false)
  // Stable so Modal's Escape/scroll-lock effect is not torn down on every keystroke in the search box.
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      {commands.length === 0 ? (
        <p className="text-sm text-slate-600">Nothing yet. When you add or remove a member on the device, it shows here with its progress.</p>
      ) : (
        <CommandList commands={commands.slice(0, LATEST)} devices={devices} />
      )}
      {commands.length > LATEST && <ShowMore onClick={() => setOpen(true)} />}
      {open && <CommandHistoryDialog commands={commands} devices={devices} onClose={close} />}
      <p className="text-xs text-slate-500">
        Adding creates the member record only. The device must be online and connected to receive it. Removing deletes the fingerprint or face on the device. Blocking keeps it.
      </p>
    </>
  )
}

export function BiometricClient({
  devices: serverDevices, linked: serverLinked, punches: serverPunches, commands, members, serverHost, serverPort,
}: {
  devices: DeviceRow[]; linked: LinkedRow[]; punches: PunchRow[]; commands: CommandRow[]; members: MemberOption[]
  serverHost: string | null; serverPort: string | null
}) {
  const router = useRouter()
  const server = useMemo(() => ({ devices: serverDevices, linked: serverLinked, punches: serverPunches }), [serverDevices, serverLinked, serverPunches])
  const bio = useOptimistic<BioState>(server)
  const { devices, linked, punches } = bio.value
  const [refreshing, refresh] = useRefresh()
  const [now, setNow] = useState(() => Date.now())
  const waiting = devices.some(d => deviceStatus(d.lastSeenAt, now) === 'waiting')
  const commandsPending = commands.some(c => c.state === 'queued' || c.state === 'sent')
  const polling = waiting || commandsPending

  // Poll only while a device is waiting for first contact or a command is still queued/sent, and the tab is visible.
  useEffect(() => {
    setNow(Date.now())
    const tick = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      setNow(Date.now())
      // Offline, router.refresh() would replace the app with the browser's offline page.
      if (polling && navigator.onLine !== false) router.refresh()
    }, POLL_MS)
    return () => clearInterval(tick)
  }, [polling, router])

  const serverReady = !!serverHost && !!serverPort

  return (
    <div className="space-y-4 md:space-y-5 max-w-3xl lg:max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Fingerprint className="w-6 h-6 text-brand-500" />
          <h1 className="text-xl font-bold text-slate-900">Biometric</h1>
        </div>
        <div className="flex items-center gap-1">
          {/* Public guide on the marketing site; opens in a new tab so the owner keeps this page open while following the steps. */}
          <a
            href="https://www.thegymflow.in/biometric-attendance-setup"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-3 flex items-center gap-1.5 rounded-lg text-sm font-medium text-brand-500 active:bg-slate-100"
          >
            <BookOpen className="w-4 h-4" /> Setup guide
          </a>
          <button
            type="button"
            aria-label="Refresh"
            title="Refresh"
            disabled={refreshing}
            onClick={() => { if (!offline()) refresh() }}
            className="w-11 h-11 -mr-2 flex items-center justify-center rounded-lg text-slate-500 active:bg-slate-100"
          >
            <RefreshCw className={cn('w-5 h-5', refreshing && 'animate-spin')} />
          </button>
        </div>
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-5 lg:items-start">
      <div className="space-y-4 md:space-y-5 min-w-0">
      {/* Phones and tablets: shortcuts on top. From lg up they sit in the side panel instead. */}
      <div className="lg:hidden">
        <QuickActions bio={bio} devices={devices.filter(d => !isTempId(d.id))} linked={linked} punches={punches} commands={commands} members={members} />
      </div>
      <Section n={1} title="Connect your device">
        {!serverReady && devices.length === 0 && (
          <p className="text-sm text-slate-600">Enter your device serial number below. The server address to type into the device appears here once it is ready.</p>
        )}
        {devices.map(d => <DeviceCard key={d.id} bio={bio} device={d} now={now} serverHost={serverHost} serverPort={serverPort} members={members} />)}
        {/* Follows the server list so the form, with what was typed, survives a failed first add. */}
        {serverDevices.length === 0 ? (
          <AddDeviceForm bio={bio} />
        ) : (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-slate-700 min-h-[44px] flex items-center justify-between">Add another device<ChevronDown className="w-4 h-4 transition-transform [details[open]_&]:rotate-180" /></summary>
            <AddDeviceForm bio={bio} />
          </details>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-slate-700 min-h-[44px] flex items-center justify-between">Help<ChevronDown className="w-4 h-4 transition-transform [details[open]_&]:rotate-180" /></summary>
          <ol className="list-decimal pl-5 space-y-1 text-slate-600">
            <li>Set the device&apos;s date, time and timezone to India time before enrolling members.</li>
            <li>On the device, open Menu &gt; Comm &gt; Cloud Server Setting.</li>
            <li>Enter the Server address and Port shown above.</li>
            <li>If the address is a name, not numbers, turn on Domain Name.</li>
            <li>Save, then restart the device.</li>
            <li>This page shows Connected within a minute or two.</li>
            <li>If your device supports HTTPS, use port 443 instead of 80, because port 80 is not encrypted.</li>
          </ol>
        </details>
      </Section>

      {/* Phones and tablets: latest 5 here. From lg up the side panel below shows them instead. */}
      <Section n={2} title="Recent punches" className="lg:hidden">
        <PunchSection punches={punches} devices={devices} />
      </Section>

      <Section n={3} title="Device commands">
        <CommandSection commands={commands} devices={devices} />
      </Section>
      </div>

      <aside className="hidden lg:block lg:sticky lg:top-4 space-y-5">
        <section className="card bg-surface-card border-surface-border p-4 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Latest punches</h2>
          <PunchSection punches={punches} devices={devices} />
        </section>
        <QuickActions bio={bio} devices={devices.filter(d => !isTempId(d.id))} linked={linked} punches={punches} commands={commands} members={members} />
      </aside>
      </div>
    </div>
  )
}
