import { Platform } from 'react-native';
import { getApp } from '@react-native-firebase/app';
import {
  getMessaging,
  getToken as getFcmToken,
  requestPermission,
  onMessage,
  onNotificationOpenedApp,
  getInitialNotification,
  onTokenRefresh,
  AuthorizationStatus as MessagingAuthorizationStatus,
} from '@react-native-firebase/messaging';
import notifee, { AndroidImportance, AuthorizationStatus, EventType } from '@notifee/react-native';

import { registerPushToken, unregisterPushToken } from './api/notifications.api';
import { getToken } from './auth';

/**
 * Push wiring for the admin app.
 *
 * FCM delivers to the OS when the app is background/quit (the lock-screen alert
 * the user asked for). When the app is in the FOREGROUND, FCM does NOT show a
 * system notification, so we render one ourselves via notifee. Taps (from any
 * state) are funnelled into a single deep-link handler.
 *
 * Uses the RN Firebase v22 modular API (getMessaging(...) + standalone
 * functions). The old namespaced `messaging()` API is deprecated and logs a
 * warning on every call.
 */

const CHANNEL_ID = 'admin-alerts';

// One shared messaging instance for the whole module.
const fcm = getMessaging(getApp());

// The screen layer registers a handler; push tap payloads flow here. Kept as a
// module-level slot so a cold-start tap (resolved before React mounts) can be
// replayed once the handler attaches.
type DeepLinkPayload = { type?: string; gymId?: string; entityId?: string };
let deepLinkHandler: ((p: DeepLinkPayload) => void) | null = null;
let pendingDeepLink: DeepLinkPayload | null = null;

export function setNotificationDeepLinkHandler(fn: (p: DeepLinkPayload) => void) {
  deepLinkHandler = fn;
  if (pendingDeepLink) {
    fn(pendingDeepLink);
    pendingDeepLink = null;
  }
}

// Ids from a push payload end up in navigation params and API paths, so accept
// only id-shaped strings; anything else (path segments, URLs) is dropped.
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const safeId = (v: unknown) => (typeof v === 'string' && SAFE_ID.test(v) ? v : undefined);

function dispatchDeepLink(data: Record<string, string | object> | undefined) {
  if (!data) return;
  const payload: DeepLinkPayload = {
    type: typeof data.type === 'string' ? data.type : undefined,
    gymId: safeId(data.gymId),
    entityId: safeId(data.entityId),
  };
  if (deepLinkHandler) deepLinkHandler(payload);
  else pendingDeepLink = payload;
}

async function ensureChannel() {
  await notifee.createChannel({
    id: CHANNEL_ID,
    name: 'Admin Alerts',
    importance: AndroidImportance.HIGH,
  });
}

/**
 * Called after login. Requests permission, ensures the channel exists, gets the
 * FCM token, and registers it with the backend. Safe to call more than once.
 */
export async function initPushNotifications(): Promise<void> {
  try {
    // Only register a token if the admin is signed in (backend requires auth).
    const authToken = await getToken();
    if (!authToken) return;

    // Create the channel before anything can arrive on it. Android silently
    // downgrades notifications addressed to a channel that does not exist yet.
    await ensureChannel();

    /*
      Permission differs by platform and the two must not be conflated:
      requestPermission() is the iOS/APNs authorization flow and returns
      AUTHORIZED on Android without ever asking for POST_NOTIFICATIONS. Gating
      Android on that result skipped the only prompt that matters on 13+.
    */
    if (Platform.OS === 'android') {
      const settings = await notifee.requestPermission();
      if (settings.authorizationStatus === AuthorizationStatus.DENIED) return;
    } else {
      const authStatus = await requestPermission(fcm);
      const enabled =
        authStatus === MessagingAuthorizationStatus.AUTHORIZED ||
        authStatus === MessagingAuthorizationStatus.PROVISIONAL;
      if (!enabled) return;
    }

    const fcmToken = await getFcmToken(fcm);
    if (fcmToken) {
      await registerPushToken(fcmToken, Platform.OS === 'ios' ? 'ios' : 'android');
    }
  } catch (e) {
    if (__DEV__) console.warn('[push] init failed', e);
  }
}

/**
 * Drops this device's token server-side. Call on sign-out with the auth token that was
 * just cleared — the endpoint is authenticated.
 */
export async function unregisterPushDevice(authToken: string): Promise<void> {
  try {
    const fcmToken = await getFcmToken(fcm);
    if (fcmToken) await unregisterPushToken(fcmToken, authToken);
  } catch (e) {
    if (__DEV__) console.warn('[push] unregister failed', e);
  }
}

/**
 * Foreground handlers + tap listeners. Call once at app start. Returns an
 * unsubscribe for the foreground message listener.
 */
export function attachPushListeners(): () => void {
  // Foreground: FCM won't show a notification, so display one via notifee.
  const unsubForeground = onMessage(fcm, async remoteMessage => {
    await ensureChannel();
    const title = remoteMessage.notification?.title ?? 'GymFlow';
    const body = remoteMessage.notification?.body ?? '';
    await notifee.displayNotification({
      title,
      body,
      data: (remoteMessage.data as Record<string, string>) ?? {},
      // No explicit smallIcon: it must resolve as a `drawable`, and this app's
      // launcher icon only exists in `mipmap`, so naming it risked a missing
      // resource at display time. Notifee's default handles this correctly.
      android: { channelId: CHANNEL_ID, pressAction: { id: 'default' } },
    });
  });

  // Tap on a notifee (foreground-displayed) notification.
  const unsubNotifee = notifee.onForegroundEvent(({ type, detail }) => {
    if (type === EventType.PRESS) {
      dispatchDeepLink(detail.notification?.data as Record<string, string> | undefined);
    }
  });

  // Tap on an FCM system notification that opened the app from BACKGROUND.
  const unsubOpened = onNotificationOpenedApp(fcm, remoteMessage => {
    dispatchDeepLink(remoteMessage?.data as Record<string, string> | undefined);
  });

  // Tap that launched the app from QUIT state.
  getInitialNotification(fcm).then(remoteMessage => {
    if (remoteMessage) dispatchDeepLink(remoteMessage.data as Record<string, string> | undefined);
  });

  /*
    FCM rotates registration tokens (app restore, data clear, its own schedule).
    Without re-registering, the stored token goes stale and the device silently
    stops receiving push with no visible error anywhere.
  */
  const unsubTokenRefresh = onTokenRefresh(fcm, async newToken => {
    try {
      const authToken = await getToken();
      if (!authToken || !newToken) return;
      await registerPushToken(newToken, Platform.OS === 'ios' ? 'ios' : 'android');
    } catch (e) {
      if (__DEV__) console.warn('[push] token refresh registration failed', e);
    }
  });

  return () => {
    unsubForeground();
    unsubNotifee();
    unsubOpened();
    unsubTokenRefresh();
  };
}
