'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'

import { BreadcrumbLabel } from '@/components/layout/breadcrumb-context'
import { PageToolbar } from '@/components/dashboard/page-toolbar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EmailComposer } from '@/components/inbox/email-composer'

export default function ComposeEmailPage() {
  const router = useRouter()
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4">
      <BreadcrumbLabel label="New message" />
      <Button variant="ghost" size="sm" asChild>
        <Link href="/inbox"><ArrowLeft /> Inbox</Link>
      </Button>
      <PageToolbar title="New message" description="Write to a customer, a gym owner or any address." />
      <Card className="py-4">
        <CardContent className="px-4">
          <EmailComposer onSent={threadId => router.push(`/inbox/${threadId}`)} onCancel={() => router.push('/inbox')} />
        </CardContent>
      </Card>
    </div>
  )
}
