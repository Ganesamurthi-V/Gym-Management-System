'use client'

import { useOptimistic } from '@/lib/hooks/useOptimistic'

/** Table body of the server-rendered list, so a product being deleted is gone at once (and returns on failure). */
export default function InventoryRows({ rows }: { rows: { id: string; node: React.ReactNode }[] }) {
  const { value } = useOptimistic(rows, 'inventory')
  return <tbody className="divide-y divide-slate-100 bg-surface">{value.map(r => r.node)}</tbody>
}
