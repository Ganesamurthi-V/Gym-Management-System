import React from 'react';
import { Pressable } from 'react-native';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { cn } from '@/lib/utils';
import { useConfirm } from './ConfirmDialog';

/** One failed send kept by lib/unsent.ts: tap to reopen it, x to throw it away. */
export function UnsentCard({ preview, onOpen, onDiscard, className }: {
  preview: string;
  onOpen: () => void;
  onDiscard: () => void;
  className?: string;
}) {
  const confirm = useConfirm();
  const discard = async () => {
    const ok = await confirm({
      title: 'Discard this message?',
      description: 'It was not sent. What you wrote will be lost.',
      confirmText: 'Discard',
      destructive: true,
    });
    if (ok) onDiscard();
  };
  return (
    <Card className={cn('flex-row items-center gap-1 bg-destructive/10 py-0 pr-1', className)}>
      <Pressable className="flex-1 gap-1 py-3 pl-3" onPress={onOpen} accessibilityRole="button">
        <Text className="text-xs font-bold text-destructive">Not sent. Tap to edit and send again</Text>
        <Text className="text-xs text-muted-foreground" numberOfLines={1}>{preview}</Text>
      </Pressable>
      <Button variant="ghost" size="icon" onPress={discard} accessibilityLabel="Discard unsent message">
        <Icon name="x" size={16} className="text-muted-foreground" />
      </Button>
    </Card>
  );
}
