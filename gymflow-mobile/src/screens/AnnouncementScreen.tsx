import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, View } from 'react-native';
import { getAnnouncement, saveAnnouncement, type SiteAnnouncement } from '@/lib/api';
import { CacheKeys, optimistic, patch, peek, revalidate } from '@/lib/cache';
import { useCachedQuery } from '@/lib/use-cached-query';
import { dropUnsent, keepUnsent, useUnsent } from '@/lib/unsent';
import { useAppTheme } from '@/lib/theme';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Text } from '@/components/ui/text';
import { Textarea } from '@/components/ui/textarea';
import { SectionCard } from '@/components/dashboard/SectionCard';
import { StatusBadge } from '@/components/dashboard/StatusBadge';
import { toast } from '@/components/dashboard/Toast';
import { AnnouncementPreview } from '@/components/AnnouncementPreview';
import { KeyboardSafeView } from '@/components/KeyboardSafeView';

const MAX_MESSAGE = 200;
const MAX_LABEL = 30;
const MAX_AFTER = 120;
const LEVELS: SiteAnnouncement['level'][] = ['info', 'warning', 'critical'];

const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const levelLabel = (l: SiteAnnouncement['level']) => l.charAt(0).toUpperCase() + l.slice(1);

/** The form of a publish that failed. */
type BannerDraft = {
  message: string;
  level: SiteAnnouncement['level'];
  linkUrl: string;
  linkLabel: string;
  messageAfter: string;
};

export default function AnnouncementScreen() {
  const { colors } = useAppTheme();
  const { data: current, loading, validating, error: loadError, refresh } = useCachedQuery<SiteAnnouncement>({
    key: CacheKeys.announcement,
    fetcher: getAnnouncement,
  });
  const [refreshing, setRefreshing] = useState(false);
  // Count of field changes not yet saved; while above 0, server data leaves the form alone.
  const edited = useRef(0);
  const [message, setMessage] = useState('');
  const [level, setLevel] = useState<SiteAnnouncement['level']>('info');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [messageAfter, setMessageAfter] = useState('');
  const [saving, setSaving] = useState(false);
  // Stops a second tap, before the disabled buttons have rendered, saving the same version twice.
  const busy = useRef(false);
  const kept = useUnsent<BannerDraft>('announcement')[0];

  const fill = useCallback((a: SiteAnnouncement) => {
    setMessage(a.message ?? '');
    setLevel(a.level ?? 'info');
    setLinkUrl(a.link_url ?? '');
    setLinkLabel(a.link_label ?? '');
    setMessageAfter(a.message_after ?? '');
  }, []);

  // Counts as an edit, so server data leaves it alone. Never over what has been typed here.
  useLayoutEffect(() => {
    if (!kept || edited.current) return;
    edited.current = 1;
    setMessage(kept.message);
    setLevel(kept.level);
    setLinkUrl(kept.linkUrl);
    setLinkLabel(kept.linkLabel);
    setMessageAfter(kept.messageAfter);
  }, [kept]);

  // Layout effect, so a cached announcement fills the form before the first paint.
  useLayoutEffect(() => {
    if (current && !edited.current) fill(current);
  }, [current, fill]);

  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    edited.current += 1;
    set(v);
  };

  const hasForm = !!current;
  // Pull-to-refresh re-reads the live announcement; it replaces the form with the server state.
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await revalidate(CacheKeys.announcement, getAnnouncement, true);
      // Pulled on the error screen: no kept text was on show, so there is none to give up.
      if (!hasForm) return;
      edited.current = 0;
      dropUnsent('announcement', 'banner');
      const latest = peek<SiteAnnouncement>(CacheKeys.announcement)?.data;
      if (latest) fill(latest);
    } catch (e) {
      toast.show(errMsg(e, 'Failed to refresh'), 'error');
    } finally {
      setRefreshing(false);
    }
  }, [fill, hasForm]);
  const refreshControl = (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.mutedForeground} />
  );

  const url = linkUrl.trim();
  const linkInvalid = url.length > 0 && !url.startsWith('https://');
  const canPublish = !!message.trim() && message.length <= MAX_MESSAGE && !linkInvalid;

  async function submit(active: boolean) {
    if (!current || busy.current) return;
    busy.current = true;
    const draft: BannerDraft = { message, level, linkUrl, linkLabel, messageAfter };
    if (active) dropUnsent('announcement', 'banner');
    const body = {
      message: message.trim(),
      message_after: messageAfter.trim(),
      level,
      link_url: url || null,
      link_label: url ? linkLabel.trim() || null : null,
      is_active: active,
    };
    const updatedAt = new Date().toISOString();
    const version = active ? current.version + 1 : current.version;
    // Holds the submitted text in the form if the save fails and the old row comes back.
    const atSubmit = edited.current || 1;
    edited.current = atSubmit;
    setSaving(true);
    try {
      await optimistic(
        [patch<SiteAnnouncement>(CacheKeys.announcement, a => ({
          ...a,
          ...body,
          // The server keeps the stored text when the submitted one is blank.
          message: body.message || a.message,
          version,
          updated_at: updatedAt,
        }))],
        () => saveAnnouncement(body),
        CacheKeys.announcement,
      );
      // Unless something was typed meanwhile, the form follows the server again.
      if (edited.current === atSubmit) edited.current = 0;
      // Turning off saves the form's text too, so a kept copy of it is no longer needed.
      if (!active) dropUnsent('announcement', 'banner');
      toast.show(active ? 'Published. Owners will see the banner.' : 'Turned off. The banner is hidden.', 'success');
    } catch (e) {
      toast.show(errMsg(e, 'Failed to save'), 'error');
      // 409 means another publish changed the row first; let the reloaded state replace the form.
      if (/concurrent|changed|conflict/i.test(e instanceof Error ? e.message : '')) edited.current = 0;
      else if (active) keepUnsent<BannerDraft>('announcement', { ...draft, id: 'banner' });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (!current && (loading || validating)) {
    return (
      <View className="bg-background flex-1 items-center justify-center">
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (!current) {
    return (
      <ScrollView
        className="bg-background flex-1"
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 }}
        refreshControl={refreshControl}>
        <Text className="text-destructive text-center text-sm">{loadError}</Text>
        <Button onPress={refresh}><Text>Retry</Text></Button>
      </ScrollView>
    );
  }

  const nearLimit = message.length >= MAX_MESSAGE - 20;

  return (
    <KeyboardSafeView style={{ flex: 1 }}>
      <ScrollView
        className="bg-background flex-1"
        contentContainerClassName="gap-4 p-4 pb-10"
        refreshControl={refreshControl}
        keyboardShouldPersistTaps="handled">
        <SectionCard
          title="Site announcement"
          description={`Version ${current.version ?? 0}${current.updated_at ? ` - updated ${new Date(current.updated_at).toLocaleString()}` : ''}`}
          action={
            <StatusBadge tone={current.is_active ? 'success' : 'neutral'}>
              {current.is_active ? 'Currently live' : 'Currently off'}
            </StatusBadge>
          }>
          <View className="gap-4">
            <View className="gap-1.5">
              <Label>Message</Label>
              <Textarea
                value={message}
                onChangeText={edit((t: string) => setMessage(t.slice(0, MAX_MESSAGE)))}
                placeholder="e.g. Scheduled maintenance tonight at 11 PM"
                numberOfLines={3}
                maxLength={MAX_MESSAGE}
                className="min-h-20"
              />
              <Text className={nearLimit ? 'self-end text-xs text-warning' : 'text-muted-foreground self-end text-xs'}>
                {message.length}/{MAX_MESSAGE}
              </Text>
            </View>

            <View className="gap-1.5">
              <Label>Level</Label>
              <Select
                value={{ value: level, label: levelLabel(level) }}
                onValueChange={opt => { if (opt) edit(setLevel)(opt.value as SiteAnnouncement['level']); }}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a level" />
                </SelectTrigger>
                <SelectContent>
                  {LEVELS.map(l => (
                    <SelectItem key={l} value={l} label={levelLabel(l)} />
                  ))}
                </SelectContent>
              </Select>
              <Text className="text-muted-foreground text-xs">Critical cannot be closed by owners</Text>
            </View>

            <View className="gap-1.5">
              <Label>Link URL (optional)</Label>
              <Input
                value={linkUrl}
                onChangeText={edit(setLinkUrl)}
                placeholder="https://"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              <Text className={linkInvalid ? 'text-destructive text-xs' : 'text-muted-foreground text-xs'}>
                must start with https://
              </Text>
            </View>

            <View className="gap-1.5">
              <Label>Link label (optional)</Label>
              <Input
                value={linkLabel}
                onChangeText={edit((t: string) => setLinkLabel(t.slice(0, MAX_LABEL)))}
                placeholder="Learn more"
                maxLength={MAX_LABEL}
              />
            </View>

            <View className="gap-1.5">
              <Label>Text after the link (optional)</Label>
              <Input
                value={messageAfter}
                onChangeText={edit((t: string) => setMessageAfter(t.slice(0, MAX_AFTER)))}
                maxLength={MAX_AFTER}
              />
              <Text className={messageAfter.length >= MAX_AFTER - 20 ? 'self-end text-xs text-warning' : 'text-muted-foreground self-end text-xs'}>
                {messageAfter.length}/{MAX_AFTER}
              </Text>
              <Text className="text-muted-foreground text-xs">Shown after the link, on the same line.</Text>
            </View>
          </View>
        </SectionCard>

        <AnnouncementPreview
          message={message}
          messageAfter={messageAfter}
          level={level}
          linkLabel={linkLabel}
          hasLink={url.length > 0 && !linkInvalid}
        />

        {!!kept && (
          <Text className="text-xs text-warning">Not published yet. Pull down to go back to the live text.</Text>
        )}

        <Button onPress={() => submit(true)} disabled={!canPublish || saving}>
          <Text>Publish</Text>
        </Button>
        <Button
          variant="destructive"
          onPress={() => submit(false)}
          disabled={!current.is_active || !message.trim() || saving}>
          <Text>Turn off</Text>
        </Button>
      </ScrollView>
    </KeyboardSafeView>
  );
}
