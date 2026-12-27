import { redirect } from 'next/navigation'
import { getBodyLogs, getBodyProfile } from '@/lib/member/progress-data'
import { EntriesClient } from './EntriesClient'

export default async function EntriesPage() {
  const [logs, profile] = await Promise.all([getBodyLogs(), getBodyProfile()])
  if (logs.length === 0) redirect('/m/progress')
  return <EntriesClient logs={logs} profile={profile} />
}
