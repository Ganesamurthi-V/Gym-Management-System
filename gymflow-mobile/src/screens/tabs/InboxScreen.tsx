import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, FlatList, RefreshControl, ActivityIndicator } from 'react-native';

import { CacheKeys, invalidate, optimistic } from '@/lib/cache';
import { useCachedQuery } from '@/lib/use-cached-query';
import { useAppTheme } from '@/lib/theme';
import { useEmailRefresher, useOpenEmailThreads } from '@/lib/email-sync';
import {
  fetchEmailThreads, deleteEmailThread, deleteAllEmailThreads, setEmailThreadStatus,
  type EmailThread, type EmailThreadStatus, type EmailThreadsResponse,
} from '@/lib/api';
import {
  byNewest, listCleared, registerOlderRows, threadMoved, threadRemoved, type UnsentEmail,
} from '@/lib/email-optimistic';
import { dropUnsent, useUnsent } from '@/lib/unsent';
import { SwipeToDelete } from '@/components/SwipeToDelete';
import { UnsentCard } from '@/components/dashboard/UnsentCard';
import { EmailRow } from '@/components/EmailRow';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Text } from '@/components/ui/text';
import { useConfirm } from '@/components/dashboard/ConfirmDialog';
import { toast } from '@/components/dashboard/Toast';
import type { TabScreenProps } from '../../navigation/types';

type Props = TabScreenProps<'Inbox'>;

/**
 * The support inbox: mail sent to support@thegymflow.in, newest activity first.
 *
 * The first page of each list comes from the shared cache, so switching to this tab paints
 * at once and a new message arrives through the single realtime subscription in
 * email-sync.ts. Older pages load on scroll and live only in this screen's state, where the
 * cache cannot roll them back, so each action on them (here or on the thread screen) is undone
 * by hand if the server refuses.
 */
export default function InboxScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const confirm = useConfirm();
  const [status, setStatus] = useState<EmailThreadStatus>('open');
  const [refreshing, setRefreshing] = useState(false);

  const open = useOpenEmailThreads();
  const archived = useCachedQuery<EmailThreadsResponse>({
    key: CacheKeys.emailThreads('archived'),
    fetcher: () => fetchEmailThreads('archived'),
    enabled: status === 'archived',
  });
  useEmailRefresher(archived.refresh);

  const current = status === 'open' ? open : archived;
  const first = current.data?.threads ?? [];

  // Pages beyond the first. They are only dropped on a tab change, pull-to-refresh and
  // delete-all, so removing or receiving a row never makes a scrolled list jump back.
  const [extra, setExtra] = useState<EmailThread[]>([]);
  // undefined until an older page is loaded: the next one then follows the first page.
  const [olderCursor, setOlderCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  // Bumped on every reset, so a page requested before it (say, on the other tab) is ignored.
  const generation = useRef(0);
  const cursor = olderCursor === undefined ? current.data?.nextCursor : olderCursor;

  const resetOlder = useCallback(() => {
    generation.current += 1;
    setExtra([]);
    setOlderCursor(undefined);
    setLoadingMore(false);
  }, []);

  // New mail pushes the last row off a full first page. The older pages start after it, so
  // it is moved there or it would vanish. A shorter page means a row was removed instead.
  const firstPage = current.data?.threads;
  const shown = useRef({ status, rows: firstPage });
  useEffect(() => {
    const before = shown.current;
    shown.current = { status, rows: firstPage };
    if (olderCursor === undefined || before.status !== status || !before.rows || !firstPage?.length) return;
    if (firstPage.length < before.rows.length) return;
    const oldest = firstPage[firstPage.length - 1].last_message_at;
    const pushed = before.rows.filter(t => t.last_message_at < oldest && !firstPage.some(x => x.id === t.id));
    if (pushed.length) setExtra(prev => [...pushed, ...prev.filter(x => !pushed.some(p => p.id === x.id))]);
  }, [firstPage, status, olderCursor]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    const asked = generation.current;
    setLoadingMore(true);
    try {
      const page = await fetchEmailThreads(status, cursor);
      if (asked !== generation.current) return;
      setExtra(prev => [...prev, ...page.threads]);
      setOlderCursor(page.nextCursor);
    } catch {
      // Leave the cursor as it was: the next scroll to the end tries again.
    } finally {
      if (asked === generation.current) setLoadingMore(false);
    }
  }, [cursor, loadingMore, status]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    resetOlder();
    try { await current.refresh(); } finally { setRefreshing(false); }
  }, [current, resetOlder]);

  const firstIds = new Set(first.map(t => t.id));
  const threads = [...first, ...extra.filter(t => !firstIds.has(t.id))];

  /** Changes or removes (null) a row of the older pages at once, and returns how to undo it. */
  const extraRef = useRef(extra);
  extraRef.current = extra;
  const changeOlder = useCallback((id: string, apply: (row: EmailThread) => EmailThread | null) => {
    const row = extraRef.current.find(x => x.id === id);
    const next = row && apply(row);
    if (!row || next === row) return () => {};
    const asked = generation.current;
    setExtra(prev => (next ? prev.map(x => (x.id === id ? next : x)) : prev.filter(x => x.id !== id)));
    return () => {
      if (asked !== generation.current) return;
      setExtra(prev => {
        // A changed row is only restored while it is still there as this change left it.
        if (next) return prev.map(x => (x === next ? row : x));
        return prev.some(x => x.id === id) ? prev : [...prev, row].sort(byNewest);
      });
    };
  }, []);
  useEffect(() => registerOlderRows(changeOlder), [changeOlder]);

  const onDeleteOne = useCallback((t: EmailThread) => {
    const putBack = changeOlder(t.id, () => null);
    optimistic(threadRemoved(t.id), () => deleteEmailThread(t.id), `email-thread:${t.id}`)
      .then(() => invalidate(CacheKeys.emailThread(t.id)))
      .catch(e => {
        putBack();
        toast.show(`Could not delete: ${e?.message ?? 'Please try again.'}`, 'error');
      });
  }, [changeOlder]);

  // Swipe left: archive (from Inbox) or move back to the inbox (from Archived).
  const onMoveOne = useCallback((t: EmailThread) => {
    const target: EmailThreadStatus = status === 'open' ? 'archived' : 'open';
    const putBack = changeOlder(t.id, () => null);
    optimistic(threadMoved(t, target), () => setEmailThreadStatus(t.id, target), `email-thread:${t.id}`)
      .catch(e => {
        putBack();
        toast.show(`Could not move: ${e?.message ?? 'Please try again.'}`, 'error');
      });
  }, [status, changeOlder]);

  const onDeleteAll = useCallback(async () => {
    const label = status === 'open' ? 'Inbox' : 'Archived';
    const ok = await confirm({
      title: `Delete all in ${label}?`,
      description: 'Every conversation in this list is deleted for good, with its messages. It cannot be undone.',
      confirmText: 'Delete all',
      destructive: true,
    });
    if (!ok) return;
    const before = { extra, olderCursor };
    resetOlder();
    const asked = generation.current;
    optimistic(listCleared(status), () => deleteAllEmailThreads(status))
      .catch(e => {
        if (asked === generation.current) {
          setExtra(before.extra);
          setOlderCursor(before.olderCursor);
        }
        toast.show(`Could not delete: ${e?.message ?? 'Please try again.'}`, 'error');
      });
  }, [status, confirm, extra, olderCursor, resetOlder]);

  // New emails that failed to send, each kept until it is sent again or thrown away.
  const unsent = useUnsent<UnsentEmail>('email');

  return (
    <View className="flex-1 bg-background">
      <Tabs
        value={status}
        onValueChange={v => { resetOlder(); setStatus(v === 'archived' ? 'archived' : 'open'); }}
        className="m-4 mb-0"
      >
        <TabsList className="w-full">
          <TabsTrigger value="open" className="flex-1">
            <Text>Inbox</Text>
          </TabsTrigger>
          <TabsTrigger value="archived" className="flex-1">
            <Text>Archived</Text>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {threads.length > 0 && (
        <View className="flex-row items-center justify-between gap-2 px-4 pt-3">
          <Text className="flex-1 text-xs text-muted-foreground">
            Swipe right to delete · left to {status === 'open' ? 'archive' : 'restore'}
          </Text>
          <Button variant="ghost" size="sm" className="-mr-3" onPress={onDeleteAll} accessibilityRole="button">
            <Icon name="trash-2" size={13} className="text-destructive" />
            <Text className="text-destructive">Delete all</Text>
          </Button>
        </View>
      )}

      <FlatList
        data={threads}
        keyExtractor={item => item.id}
        contentContainerClassName="pb-24 pt-2"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.mutedForeground} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListHeaderComponent={
          <>
            {unsent.map(u => (
              <UnsentCard
                key={u.id}
                className="mx-4 mb-2"
                preview={[u.contact?.name || u.contact?.email, u.subject].filter(Boolean).join(': ')}
                onOpen={() => navigation.navigate('EmailCompose', { unsentId: u.id })}
                onDiscard={() => dropUnsent('email', u.id)}
              />
            ))}
          </>
        }
        renderItem={({ item }) => (
          <SwipeToDelete
            onDelete={() => onDeleteOne(item)}
            onSwipeLeft={() => onMoveOne(item)}
            leftLabel={status === 'open' ? 'Archive' : 'Move to inbox'}
            leftIcon={status === 'open' ? 'archive' : 'inbox'}
            radius={0}
          >
            <EmailRow thread={item} onPress={() => navigation.navigate('EmailThread', { threadId: item.id })} />
          </SwipeToDelete>
        )}
        ListFooterComponent={
          loadingMore ? (
            <View className="my-4">
              <ActivityIndicator color={colors.mutedForeground} />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          current.loading ? undefined : (
            <View className="items-center gap-2 px-8 pt-20">
              <Icon name={status === 'open' ? 'inbox' : 'archive'} size={36} className="text-muted-foreground" />
              <Text className="mt-2 text-[15px] font-semibold">{status === 'open' ? 'No emails yet' : 'Nothing archived'}</Text>
              <Text className="text-center text-[13px] leading-[19px] text-muted-foreground">
                {status === 'open'
                  ? 'Mail sent to support@thegymflow.in appears here, and you can reply from the app.'
                  : 'Archived conversations are kept here. A new message from the sender brings one back.'}
              </Text>
            </View>
          )
        }
      />

      {/* Gmail's Compose button: write a new email to someone who has written to support. */}
      <Button
        className="absolute bottom-5 right-4 h-12 rounded-full px-5 shadow-lg shadow-black/20"
        onPress={() => navigation.navigate('EmailCompose')}
        accessibilityRole="button"
        accessibilityLabel="Write a new email"
      >
        <Icon name="edit-2" size={18} />
        <Text>Compose</Text>
      </Button>
    </View>
  );
}
