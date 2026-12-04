import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { createAdminClient } from '@/lib/supabase-admin'
import { BreadcrumbLabel } from '@/components/layout/breadcrumb-context'
import { PageToolbar } from '@/components/dashboard/page-toolbar'
import { Button } from '@/components/ui/button'
import ActivityClient from './ActivityClient'

export const dynamic = 'force-dynamic'

export default async function GymActivityPage({ params }: { params: Promise<{ gymId: string }> }) {
  const { gymId } = await params
  const { data: gym, error } = await createAdminClient()
    .from('gyms').select('id, name').eq('id', gymId).single()
  if (error || !gym) notFound()

  return (
    <div className="space-y-4">
      <BreadcrumbLabel label={`${gym.name} activity`} />
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link href={`/gyms/${gym.id}`}>
          <ArrowLeft />
          Back
        </Link>
      </Button>
      <PageToolbar title="Owner Activity" description={`${gym.name} · app opens, page views and actions (kept 15 days)`} />
      <ActivityClient gymId={gym.id} />
    </div>
  )
}
