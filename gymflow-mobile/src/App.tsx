import React, { useEffect, useRef, useState } from 'react';
import { View, ActivityIndicator, StatusBar } from 'react-native';
import {
  NavigationContainer,
  createNavigationContainerRef,
  DefaultTheme,
  DarkTheme,
  type Theme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';
import { TouchableOpacity, StyleSheet } from 'react-native';

import { PortalHost } from '@rn-primitives/portal';
import { ThemeProvider, useAppTheme } from '@/lib/theme';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Icon } from '@/components/ui/icon';
import { ConfirmProvider, useConfirm } from '@/components/dashboard/ConfirmDialog';
import { ToastHost } from '@/components/dashboard/Toast';
import { isAuthenticated, clearToken, getToken, setSessionExpiredHandler } from '@/lib/auth';
import { invalidate } from '@/lib/cache';
import {
  initPushNotifications, attachPushListeners, setNotificationDeepLinkHandler,
  unregisterPushDevice,
} from '@/lib/push';
import { NotificationBell } from '@/components/NotificationBell';
import { EmailRealtime, useOpenEmailThreads } from '@/lib/email-sync';

import LoginScreen from './screens/LoginScreen';
import DashboardScreen from './screens/tabs/DashboardScreen';
import GymsScreen from './screens/tabs/GymsScreen';
import SupportScreen from './screens/tabs/SupportScreen';
import InboxScreen from './screens/tabs/InboxScreen';
import LogsScreen from './screens/tabs/LogsScreen';
import GymDetailScreen from './screens/GymDetailScreen';
import GymSubscriptionScreen from './screens/GymSubscriptionScreen';
import GymActivityScreen from './screens/GymActivityScreen';
import NotificationsScreen from './screens/NotificationsScreen';
import AnnouncementScreen from './screens/AnnouncementScreen';
import EmailThreadScreen from './screens/EmailThreadScreen';
import EmailComposeScreen from './screens/EmailComposeScreen';
import AwsMonitorScreen from './screens/AwsMonitorScreen';
import AwsResourceScreen from './screens/AwsResourceScreen';

import type { RootStackParamList, TabParamList } from './navigation/types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

// Navigation ref so push-tap deep links can navigate from outside the tree.
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

function LogoutButton({ onLogout }: { onLogout: () => void }) {
  const confirm = useConfirm();
  const { colors } = useAppTheme();
  async function confirmLogout() {
    const ok = await confirm({
      title: 'Sign Out',
      description: 'Are you sure you want to sign out?',
      confirmText: 'Sign Out',
      destructive: true,
    });
    if (ok) onLogout();
  }
  return (
    <TouchableOpacity
      onPress={confirmLogout}
      style={styles.logoutBtn}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      accessibilityRole="button"
      accessibilityLabel="Sign out"
    >
      <Feather name="log-out" size={18} color={colors.mutedForeground} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  logoutBtn: { marginRight: 16, padding: 4 },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});

// Built outside TabNavigator so the icon/header components are not defined during render.
const tabIcon = (name: string) =>
  function TabIcon({ color, size }: { color: string; size: number }) {
    return <Icon name={name} size={size} color={color} />;
  };

const makeHeaderRight = (onLogout: () => void) =>
  function HeaderRight() {
    return (
      <View style={styles.headerRight}>
        <ThemeToggle />
        <NotificationBell onPress={() => navigationRef.navigate('Notifications')} />
        <LogoutButton onLogout={onLogout} />
      </View>
    );
  };

function TabNavigator({ onLogout }: { onLogout: () => void }) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  // Unread mail across the open inbox, for the tab badge. Shares its cache with the
  // Inbox screen, so this costs no extra request.
  const unreadMail = useOpenEmailThreads().data?.unreadTotal ?? 0;
  return (
    <>
    {/* The single realtime subscription for the inbox; see lib/email-sync.ts. */}
    <EmailRealtime />
    <Tab.Navigator
      screenOptions={{
        // Blurred tabs stop re-rendering instead of reconciling in the background
        // on every state change elsewhere in the app. react-native-screens is
        // already a dependency, so this costs nothing to switch on.
        freezeOnBlur: true,
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 60 + insets.bottom,
          paddingBottom: 8 + insets.bottom,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        headerStyle: {
          backgroundColor: colors.background,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        },
        headerShadowVisible: false,
        headerTintColor: colors.foreground,
        headerTitleStyle: { fontWeight: '600', fontSize: 17, color: colors.foreground },
        headerRight: makeHeaderRight(onLogout),
      }}
    >
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{
          tabBarIcon: tabIcon('grid'),
        }}
      />
      <Tab.Screen
        name="Gyms"
        component={GymsScreen}
        options={{
          tabBarIcon: tabIcon('activity'),
        }}
      />
      <Tab.Screen
        name="Support"
        component={SupportScreen}
        options={{
          tabBarIcon: tabIcon('headphones'),
        }}
      />
      <Tab.Screen
        name="Inbox"
        component={InboxScreen}
        options={{
          tabBarBadge: unreadMail > 0 ? (unreadMail > 99 ? '99+' : unreadMail) : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.destructive, color: colors.background, fontSize: 10 },
          tabBarIcon: tabIcon('mail'),
        }}
      />
      <Tab.Screen
        name="Logs"
        component={LogsScreen}
        options={{
          title: 'Event Logs',
          tabBarLabel: 'Logs',
          tabBarIcon: tabIcon('file-text'),
        }}
      />
    </Tab.Navigator>
    </>
  );
}

function AppContent() {
  const { colors, scheme } = useAppTheme();
  const baseTheme = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme: Theme = {
    ...baseTheme,
    colors: {
      ...baseTheme.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
      notification: colors.destructive,
    },
  };
  const barStyle = scheme === 'dark' ? 'light-content' : 'dark-content';
  const [checking, setChecking] = useState(true);
  const [authed, setAuthed] = useState(false);

  // Read inside the deep-link retry loop, which outlives any single render.
  const authedRef = useRef(false);
  authedRef.current = authed;

  useEffect(() => {
    setSessionExpiredHandler(() => {
      invalidate();
      setAuthed(false);
    });
    return () => setSessionExpiredHandler(null);
  }, []);

  useEffect(() => {
    isAuthenticated().then(result => {
      setAuthed(result);
      setChecking(false);
    });
  }, []);

  /*
    Push: attach OS listeners once and route a notification tap to the gym it
    refers to.

    A tap that cold-starts the app resolves through getInitialNotification while
    React is still mounting, so the navigator is not ready and the auth check has
    not finished. Navigating immediately silently dropped those taps — the app just
    opened on the dashboard. So retry briefly until navigation is ready AND the
    session is confirmed, then give up rather than hanging on to it forever.
  */
  useEffect(() => {
    setNotificationDeepLinkHandler(payload => {
      const { type, gymId, entityId } = payload;

      /*
        Route by notification type so a tap lands on the screen that actually
        answers it, instead of always dumping the admin on GymDetail:

          ticket / feedback  → Support tab (where tickets & feedback are triaged)
          email              → the conversation itself (EmailThread)
          payment_request    → GymSubscription (approve/reject the payment) for the gym
          new_gym            → GymDetail for the new gym
          anything else      → GymDetail if we have a gym, otherwise the
                               Notifications centre so the tap is never a dead end.

        entity_id is carried in the payload for future per-row targeting, but the
        current screens open at the gym/list level, which is enough to act on.
      */
      const navigate = () => {
        switch (type) {
          case 'ticket':
          case 'feedback':
            navigationRef.navigate('Main', { screen: 'Support' });
            return;
          case 'email':
            // entityId is the thread id, so the tap opens that conversation directly.
            if (entityId) { navigationRef.navigate('EmailThread', { threadId: entityId }); return; }
            navigationRef.navigate('Main', { screen: 'Inbox' });
            return;
          case 'payment_request':
            if (gymId) { navigationRef.navigate('GymSubscription', { gymId }); return; }
            break;
          case 'new_gym':
            if (gymId) { navigationRef.navigate('GymDetail', { gymId }); return; }
            break;
          case 'alert':
            // Failure alerts have no screen to open; the tap just opens the app.
            return;
          default:
            if (gymId) { navigationRef.navigate('GymDetail', { gymId }); return; }
        }
        // No gym to open (or unknown type without one): fall back to the feed.
        navigationRef.navigate('Notifications');
      };

      const attemptNavigate = (attempt = 0) => {
        if (navigationRef.isReady() && authedRef.current) {
          try {
            navigate();
          } catch (e) {
            if (__DEV__) console.warn('[push] deep link navigation failed', e);
          }
          return;
        }
        // ~10s of grace: covers a cold start on a slow device, then stops.
        if (attempt < 40) setTimeout(() => attemptNavigate(attempt + 1), 250);
      };

      attemptNavigate();
    });

    return attachPushListeners();
  }, []);

  // Register this device's FCM token whenever the admin is signed in.
  useEffect(() => {
    if (authed) initPushNotifications();
  }, [authed]);

  async function handleLogout() {
    // Kept for the unregister call below, which is authenticated.
    const authToken = await getToken();

    // Clear cached API data alongside the token. It is persisted to AsyncStorage,
    // so without this the next person to sign in on this device would briefly see
    // the previous admin's gym list and dashboard figures from disk.
    invalidate();
    await clearToken();
    setAuthed(false);

    /*
      Unregister the device too, or a signed-out phone stays in device_push_tokens
      and keeps receiving admin alerts. In the background: on a bad connection this
      held the sign-out for up to 30 seconds.
    */
    if (authToken) unregisterPushDevice(authToken);
  }

  function handleLoginSuccess() {
    setAuthed(true);
  }

  if (checking) {
    return (
      <View style={[styles.splash, { backgroundColor: colors.background }]}>
        <StatusBar barStyle={barStyle} />
        <ActivityIndicator color={colors.foreground} />
      </View>
    );
  }

  return (
    <>
      <StatusBar barStyle={barStyle} />
      <NavigationContainer ref={navigationRef} theme={navTheme}>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {!authed ? (
            <Stack.Screen name="Login">
              {props => <LoginScreen {...props} onLoginSuccess={handleLoginSuccess} />}
            </Stack.Screen>
          ) : (
            <>
              <Stack.Screen name="Main">
                {() => <TabNavigator onLogout={handleLogout} />}
              </Stack.Screen>
              <Stack.Screen
                name="GymDetail"
                component={GymDetailScreen}
                options={{
                  headerShown: true,
                  headerStyle: { backgroundColor: colors.background },
                  headerTintColor: colors.foreground,
                  headerTitle: 'Gym Details',
                  headerBackTitle: 'Back',
                  headerShadowVisible: false,
                }}
              />
              <Stack.Screen
                name="GymSubscription"
                component={GymSubscriptionScreen}
                options={{
                  headerShown: true,
                  headerStyle: { backgroundColor: colors.background },
                  headerTintColor: colors.foreground,
                  headerTitle: 'Manage Subscription',
                  headerBackTitle: 'Back',
                  headerShadowVisible: false,
                }}
              />
              <Stack.Screen
                name="GymActivity"
                component={GymActivityScreen}
                options={{
                  headerShown: true,
                  headerStyle: { backgroundColor: colors.background },
                  headerTintColor: colors.foreground,
                  headerTitle: 'Activity',
                  headerBackTitle: 'Back',
                  headerShadowVisible: false,
                }}
              />
              <Stack.Screen
                name="EmailThread"
                component={EmailThreadScreen}
                options={{
                  headerShown: true,
                  headerStyle: { backgroundColor: colors.background },
                  headerTintColor: colors.foreground,
                  headerTitle: 'Conversation',
                  headerBackTitle: 'Back',
                  headerShadowVisible: false,
                }}
              />
              <Stack.Screen
                name="EmailCompose"
                component={EmailComposeScreen}
                options={{
                  headerShown: true,
                  headerStyle: { backgroundColor: colors.background },
                  headerTintColor: colors.foreground,
                  headerTitle: 'Reply',
                  headerBackTitle: 'Back',
                  headerShadowVisible: false,
                  // A sheet, as in Gmail: slides up over the conversation it answers.
                  animation: 'slide_from_bottom',
                }}
              />
              <Stack.Screen
                name="Notifications"
                component={NotificationsScreen}
                options={{
                  headerShown: true,
                  headerStyle: { backgroundColor: colors.background },
                  headerTintColor: colors.foreground,
                  headerTitle: 'Notifications',
                  headerBackTitle: 'Back',
                  headerShadowVisible: false,
                }}
              />
              <Stack.Screen
                name="Announcements"
                component={AnnouncementScreen}
                options={{
                  headerShown: true,
                  headerStyle: { backgroundColor: colors.background },
                  headerTintColor: colors.foreground,
                  headerTitle: 'Site-wide banner',
                  headerBackTitle: 'Back',
                  headerShadowVisible: false,
                }}
              />
              <Stack.Screen
                name="AwsMonitor"
                component={AwsMonitorScreen}
                options={{
                  headerShown: true,
                  headerStyle: { backgroundColor: colors.background },
                  headerTintColor: colors.foreground,
                  headerTitle: 'AWS Monitor',
                  headerBackTitle: 'Back',
                  headerShadowVisible: false,
                }}
              />
              <Stack.Screen
                name="AwsResource"
                component={AwsResourceScreen}
                options={({ route }) => ({
                  headerShown: true,
                  headerStyle: { backgroundColor: colors.background },
                  headerTintColor: colors.foreground,
                  headerTitle: route.params.title.length > 28 ? `${route.params.title.slice(0, 27)}…` : route.params.title,
                  headerBackTitle: 'Back',
                  headerShadowVisible: false,
                })}
              />
            </>
          )}
        </Stack.Navigator>
      </NavigationContainer>
      {/* Last, so dialogs/selects render above everything else; toasts go above those so an error raised inside a dialog is visible. */}
      <PortalHost />
      <ToastHost />
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ConfirmProvider>
          <AppContent />
        </ConfirmProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
