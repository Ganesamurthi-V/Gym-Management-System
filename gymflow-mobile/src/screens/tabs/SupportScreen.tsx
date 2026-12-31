import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  View,
  ScrollView,
  FlatList,
  Pressable,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';
import {
  fetchGyms, fetchTickets, sendSupportMessage, resolveTicket, clearTickets, draftTicketReply,
  type Gym, type SupportTicket,
} from '@/lib/api';
import { useRealtimeInvalidation } from '@/lib/use-realtime-invalidation';
import { useCachedQuery } from '@/lib/use-cached-query';
import { CacheKeys, optimistic, patch } from '@/lib/cache';
import { dropUnsent, keepUnsent, useUnsent, type Unsent } from '@/lib/unsent';
import { useAppTheme } from '@/lib/theme';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Text } from '@/components/ui/text';
import { Textarea } from '@/components/ui/textarea';
import { Toggle } from '@/components/ui/toggle';
import { SectionCard } from '@/components/dashboard/SectionCard';
import { useConfirm } from '@/components/dashboard/ConfirmDialog';
import { UnsentCard } from '@/components/dashboard/UnsentCard';
import { toast } from '@/components/dashboard/Toast';
import { TicketCard } from '@/components/TicketCard';
import { KeyboardSafeView } from '@/components/KeyboardSafeView';
import { useDialogKeyboardLift } from '../_email/useDialogKeyboardLift';

type Tab = 'send' | 'tickets';

type Broadcast = { selectedGymIds: string[]; subject: string; body: string; type: string };
type TicketReply = { subject: string; message: string };

function SendMessageTab() {
  const { colors } = useAppTheme();
  const [selectedGymIds, setSelectedGymIds] = useState<string[]>([]);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState('info');

  const typeOptions = [
    { label: 'Information', value: 'info' },
    { label: 'Warning', value: 'warning' },
    { label: 'Critical Error', value: 'error' },
    { label: 'Success Note', value: 'success' },
  ];

  /*
    Shares the Gyms tab's cache key, so the recipient picker is populated the
    instant this tab opens if the gym list has been seen at all this session. This
    was the third independent caller of /api/gyms — each with its own state and its
    own focus fetch — and they now converge on one value.
  */
  const { data: gymData, loading: loadingGyms, refresh: refreshGyms } = useCachedQuery<Gym[]>({
    key: CacheKeys.gyms,
    fetcher: fetchGyms,
  });
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try { await refreshGyms(); } finally { setRefreshing(false); }
  }, [refreshGyms]);
  const gyms = gymData ?? [];
  // A restored message can name a gym deleted since, and the server refuses the whole send for one.
  const recipientIds = useMemo(() => {
    if (!gymData) return selectedGymIds;
    const existing = new Set(gymData.map(g => g.id));
    return selectedGymIds.filter(id => existing.has(id));
  }, [gymData, selectedGymIds]);
  const allSelected = gyms.length > 0 && recipientIds.length === gyms.length;

  function toggleGym(id: string) {
    setSelectedGymIds(prev => (prev.includes(id) ? prev.filter(g => g !== id) : [...prev, id]));
  }

  // Stops a double tap, before the cleared form has rendered, sending to real owners twice.
  const sentAt = useRef(0);

  const canSend = recipientIds.length > 0 && !!subject.trim() && !!body.trim();

  function fillForm(m: Broadcast) {
    setSelectedGymIds(m.selectedGymIds);
    setSubject(m.subject);
    setBody(m.body);
    setType(m.type);
  }

  const unsent = useUnsent<Broadcast>('broadcast');
  const [restoredId, setRestoredId] = useState<string | null>(null);
  const formEmpty = recipientIds.length === 0 && !subject && !body;
  // Cleared by hand: whatever is typed next is a new message, not the restored one.
  if (formEmpty && restoredId) setRestoredId(null);
  const inForm = formEmpty ? null : restoredId;

  function restoreUnsent(entry: Unsent<Broadcast>) {
    // Whatever is in the form now is kept first, so nothing typed is lost.
    if (!formEmpty) {
      keepUnsent<Broadcast>('broadcast', { selectedGymIds, subject, body, type, id: inForm ?? undefined });
    }
    fillForm(entry);
    setRestoredId(entry.id);
  }

  function handleSend() {
    if (!canSend || Date.now() - sentAt.current < 1000) return;
    sentAt.current = Date.now();
    const draft: Broadcast = { selectedGymIds: recipientIds, subject, body, type };
    const id = inForm ?? undefined;
    if (id) dropUnsent('broadcast', id);
    fillForm({ selectedGymIds: [], subject: '', body: '', type: 'info' });
    setRestoredId(null);
    toast.show('Sending message...', 'pending');
    optimistic(
      // Changes nothing; it makes the dashboard's recent messages reload once this is saved.
      [patch<unknown>(CacheKeys.dashboard, d => d)],
      () => sendSupportMessage({
        gym_ids: draft.selectedGymIds, subject: draft.subject.trim(), body: draft.body.trim(), type: draft.type,
      }),
    )
      .then(() => toast.show(draft.selectedGymIds.length === 1
        ? 'Message sent to gym owner successfully!'
        : `Message sent to ${draft.selectedGymIds.length} gym owners successfully!`, 'success'))
      .catch(e => {
        keepUnsent<Broadcast>('broadcast', { ...draft, id });
        toast.show(e instanceof Error && e.message ? e.message : 'Failed to send message', 'error');
      });
  }

  return (
    <KeyboardSafeView>
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 p-4"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.mutedForeground} />
        }
      >
        {unsent.filter(u => u.id !== inForm).map(u => (
          <UnsentCard
            key={u.id}
            preview={u.subject || u.body}
            onOpen={() => restoreUnsent(u)}
            onDiscard={() => dropUnsent('broadcast', u.id)}
          />
        ))}
        <SectionCard
          title="New Message"
          description="Broadcast updates, warnings, or support replies."
          action={<Icon name="headphones" size={18} className="text-muted-foreground" />}
        >
          <View className="gap-5">
            <View className="gap-2">
              <Label>
                Select Recipient Gyms{recipientIds.length > 0 ? ` (${recipientIds.length})` : ''}
              </Label>
              {loadingGyms ? (
                <ActivityIndicator color={colors.mutedForeground} />
              ) : (
                <View className="flex-row flex-wrap gap-2">
                  <Toggle
                    variant="outline"
                    size="sm"
                    pressed={allSelected}
                    onPressedChange={() => setSelectedGymIds(allSelected ? [] : gyms.map(g => g.id))}
                  >
                    <Text>{allSelected ? 'Clear all' : 'Select all'}</Text>
                  </Toggle>
                  {gyms.map(gym => (
                    <Toggle
                      key={gym.id}
                      variant="outline"
                      size="sm"
                      pressed={selectedGymIds.includes(gym.id)}
                      onPressedChange={() => toggleGym(gym.id)}
                    >
                      <Text>{gym.name}</Text>
                    </Toggle>
                  ))}
                </View>
              )}
            </View>

            <View className="gap-2">
              <Label>Message Type</Label>
              <Select
                value={typeOptions.find(o => o.value === type)}
                onValueChange={opt => { if (opt) setType(opt.value); }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select a type" />
                </SelectTrigger>
                <SelectContent>
                  {typeOptions.map(opt => (
                    <SelectItem key={opt.value} value={opt.value} label={opt.label} />
                  ))}
                </SelectContent>
              </Select>
            </View>

            <View className="gap-2">
              <Label>Message Subject</Label>
              <Input
                value={subject}
                onChangeText={setSubject}
                placeholder="e.g. Action Required: Subscription Renewal"
              />
            </View>

            <View className="gap-2">
              <Label>Message Body</Label>
              <Textarea
                value={body}
                onChangeText={setBody}
                placeholder="Write your message here..."
                numberOfLines={5}
                className="min-h-28"
              />
            </View>

            <Button onPress={handleSend} disabled={!canSend}>
              <Text>Send Message</Text>
            </Button>
          </View>
        </SectionCard>
      </ScrollView>
    </KeyboardSafeView>
  );
}

function TicketsTab() {
  const { colors } = useAppTheme();
  const confirm = useConfirm();
  const [refreshing, setRefreshing] = useState(false);
  const [resolvingTicket, setResolvingTicket] = useState<SupportTicket | null>(null);
  const [replySubject, setReplySubject] = useState('');
  const [replyMessage, setReplyMessage] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [needsHuman, setNeedsHuman] = useState(false);
  const [view, setView] = useState<'issues' | 'feedback'>('issues');
  const lift = useDialogKeyboardLift(!!resolvingTicket);

  /*
    This tab was the worst offender of the set. Its loader ran `else setLoading(true)`
    with no "do we already have data" guard, so every focus tore the list down to a
    full-screen spinner and rebuilt it from the network — a guaranteed blank pause on
    each visit rather than only the first.
  */
  const { data, loading, refresh: load } = useCachedQuery<SupportTicket[]>({
    key: CacheKeys.tickets,
    fetcher: fetchTickets,
  });
  const allTickets = data ?? [];
  const feedbackCount = allTickets.filter(t => t.type === 'feedback').length;
  // Feedback is listed on its own so star ratings do not bury real issues.
  const tickets = allTickets.filter(t => (t.type === 'feedback') === (view === 'feedback'));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try { await load(); } finally { setRefreshing(false); }
  }, [load]);

  useRealtimeInvalidation({
    channelName: 'admin:support',
    onInvalidate: load,
    refetchOnSubscribe: false,
  });

  // Bumped whenever the dialog opens or closes, so a late AI draft is ignored.
  const dialogRun = useRef(0);
  // Stops a double tap, before the dialog has closed, emailing the owner twice.
  const sendingIds = useRef(new Set<string>());

  // Replies kept from a failed send, one per ticket, so Resolve can prefill them.
  const keptReplies = useUnsent<TicketReply>('ticket');

  function openResolve(ticket: SupportTicket) {
    const kept = keptReplies.find(u => u.id === ticket.id);
    dialogRun.current += 1;
    setDrafting(false);
    setReplySubject(kept?.subject ?? `Re: ${ticket.subject}`);
    setReplyMessage(kept?.message ?? `Your issue regarding "${ticket.subject}" has been resolved. Let us know if you need any further assistance.`);
    setNeedsHuman(false);
    setResolvingTicket(ticket);
  }

  function closeResolve() {
    dialogRun.current += 1;
    setResolvingTicket(null);
  }

  async function handleAiDraft() {
    if (!resolvingTicket) return;
    const run = dialogRun.current;
    setDrafting(true);
    try {
      const draft = await draftTicketReply(resolvingTicket.id);
      if (run !== dialogRun.current) return;
      setReplySubject(draft.subject);
      setReplyMessage(draft.body);
      setNeedsHuman(draft.needsHuman);
    } catch (e) {
      if (run !== dialogRun.current) return;
      toast.show(`AI draft failed: ${e instanceof Error ? e.message : 'Could not write a draft'}`, 'error');
    } finally {
      if (run === dialogRun.current) setDrafting(false);
    }
  }

  function submitResolve() {
    if (!resolvingTicket) return;
    const subject = replySubject.trim();
    const message = replyMessage.trim();
    if (!subject || !message) {
      toast.show('Reply subject and message cannot be empty', 'error');
      return;
    }
    const { id } = resolvingTicket;
    if (sendingIds.current.has(id)) return;
    sendingIds.current.add(id);
    closeResolve();
    optimistic(
      [patch<SupportTicket[]>(CacheKeys.tickets, list =>
        list.some(t => t.id === id && t.status !== 'resolved')
          ? list.map(t => (t.id === id ? { ...t, status: 'resolved' } : t))
          : list)],
      () => resolveTicket({ ticketId: id, replySubject: subject, replyMessage: message }),
      CacheKeys.tickets,
    )
      .then(() => {
        dropUnsent('ticket', id);
        toast.show('Ticket resolved and reply sent!', 'success');
      })
      .catch(e => {
        keepUnsent<TicketReply>('ticket', { id, subject, message });
        const reason = (e instanceof Error && e.message ? e.message : 'Failed to resolve ticket').replace(/\.$/, '');
        toast.show(`Could not resolve: ${reason}. Tap Resolve to try again, your reply is kept.`, 'error');
      })
      .finally(() => sendingIds.current.delete(id));
  }

  async function handleClearResolved() {
    const ok = await confirm({
      title: 'Clear Resolved',
      description: 'Remove all resolved tickets?',
      confirmText: 'Clear',
      destructive: true,
    });
    if (!ok) return;
    // One still being resolved may yet fail and stay open, so its reply is left alone.
    const cleared = allTickets.filter(t => t.status === 'resolved' && !sendingIds.current.has(t.id));
    // Same scope as resolving, so a ticket still being resolved is saved before the clear.
    optimistic(
      [patch<SupportTicket[]>(CacheKeys.tickets, list =>
        list.some(t => t.status === 'resolved') ? list.filter(t => t.status !== 'resolved') : list)],
      () => clearTickets(),
      CacheKeys.tickets,
    )
      .then(() => cleared.forEach(t => dropUnsent('ticket', t.id)))
      .catch(() => toast.show('Failed to clear resolved tickets', 'error'));
  }

  const hasResolved = allTickets.some(t => t.status === 'resolved');

  const refreshControl = (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.mutedForeground} />
  );

  // A ScrollView, not a plain View, so a cold load can still be pulled to refresh.
  if (loading) {
    return (
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}
        refreshControl={refreshControl}
      >
        <ActivityIndicator color={colors.mutedForeground} />
      </ScrollView>
    );
  }

  return (
    <View className="flex-1">
      <Tabs
        value={view}
        onValueChange={v => setView(v === 'feedback' ? 'feedback' : 'issues')}
        className="px-4 pt-3"
      >
        <TabsList className="w-full">
          <TabsTrigger value="issues" className="flex-1">
            <Text>{`Tickets (${allTickets.length - feedbackCount})`}</Text>
          </TabsTrigger>
          <TabsTrigger value="feedback" className="flex-1">
            <Text>{`Feedback (${feedbackCount})`}</Text>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {hasResolved && (
        <Button variant="ghost" size="sm" className="mx-3 mt-2 self-end" onPress={handleClearResolved}>
          <Icon name="trash-2" size={13} className="text-muted-foreground" />
          <Text className="text-muted-foreground">Clear Resolved</Text>
        </Button>
      )}

      <FlatList
        data={tickets}
        keyExtractor={item => item.id}
        renderItem={({ item }) => (
          <TicketCard ticket={item} onResolve={() => openResolve(item)} />
        )}
        contentContainerClassName="gap-3 p-4"
        refreshControl={refreshControl}
        ListEmptyComponent={
          <View className="items-center justify-center gap-3 p-16">
            <Icon name="inbox" size={36} className="text-muted-foreground" />
            <Text className="text-center text-sm text-muted-foreground">
              {view === 'feedback' ? 'No feedback yet.' : 'No support tickets found.'}
            </Text>
          </View>
        }
      />

      <Dialog open={!!resolvingTicket} onOpenChange={open => { if (!open) closeResolve(); }}>
        <DialogContent className="max-h-[90%]" style={lift.style}>
          <View ref={lift.ref} collapsable={false} className="gap-4">
            <DialogHeader>
              <DialogTitle>Resolve Ticket</DialogTitle>
              <DialogDescription>
                Send a confirmation message to {resolvingTicket?.gyms?.name}
              </DialogDescription>
            </DialogHeader>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-4">
              <View className="items-start gap-2">
                <Button variant="outline" size="sm" onPress={handleAiDraft} disabled={drafting}>
                  {drafting
                    ? <ActivityIndicator size="small" color={colors.mutedForeground} />
                    : <Icon name="zap" size={13} />}
                  <Text>{drafting ? 'Writing...' : 'AI draft'}</Text>
                </Button>
                {needsHuman && (
                  <View className="flex-row items-center gap-1.5">
                    <View className="size-1.5 rounded-full bg-warning" />
                    <Text className="flex-1 text-xs text-muted-foreground">
                      Needs a personal reply: review before sending
                    </Text>
                  </View>
                )}
              </View>

              <View className="gap-2">
                <Label>Reply Subject</Label>
                <Input value={replySubject} onChangeText={setReplySubject} />
              </View>

              <View className="gap-2">
                <Label>Reply Message</Label>
                <Textarea
                  value={replyMessage}
                  onChangeText={setReplyMessage}
                  numberOfLines={4}
                  className="min-h-28"
                />
              </View>
            </ScrollView>

            <DialogFooter>
              <Button onPress={submitResolve}>
                <Text>Resolve & Send</Text>
              </Button>
              <Button variant="outline" onPress={closeResolve}>
                <Text>Cancel</Text>
              </Button>
            </DialogFooter>
          </View>
        </DialogContent>
      </Dialog>
    </View>
  );
}

export default function SupportScreen() {
  const [activeTab, setActiveTab] = useState<Tab>('send');
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  return (
    <View className="flex-1 bg-background">
      <Pressable onPress={() => navigation.navigate('Announcements')} className="mx-4 mt-3">
        <Card className="flex-row items-center gap-3 px-4 py-2.5">
          <View className="flex-1 gap-0.5">
            <Text className="text-sm font-medium">Site-wide banner</Text>
            <Text className="text-xs text-muted-foreground" numberOfLines={1}>Show a message at the top of every owner app</Text>
          </View>
          <Icon name="chevron-right" size={18} className="text-muted-foreground" />
        </Card>
      </Pressable>
      <Tabs
        value={activeTab}
        onValueChange={v => setActiveTab(v === 'tickets' ? 'tickets' : 'send')}
        className="flex-1 gap-0"
      >
        <View className="px-4 pt-3">
          <TabsList className="w-full">
            <TabsTrigger value="send" className="flex-1">
              <Text>Send Message</Text>
            </TabsTrigger>
            <TabsTrigger value="tickets" className="flex-1">
              <Text>Incoming Tickets</Text>
            </TabsTrigger>
          </TabsList>
        </View>
        <TabsContent value="send" className="flex-1">
          <SendMessageTab />
        </TabsContent>
        <TabsContent value="tickets" className="flex-1">
          <TicketsTab />
        </TabsContent>
      </Tabs>
    </View>
  );
}
