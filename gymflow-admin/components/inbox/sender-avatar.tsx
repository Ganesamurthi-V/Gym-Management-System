import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

/** Sender circle: the first letter of the name. */
export function SenderAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <Avatar className={cn('size-9', className)}>
      <AvatarFallback className="text-muted-foreground font-semibold">
        {name.trim().charAt(0).toUpperCase() || '?'}
      </AvatarFallback>
    </Avatar>
  )
}
