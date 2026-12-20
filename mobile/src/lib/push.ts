import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { pushApi } from "../api";

let lastToken: string | null = null;

// Show incoming-call notifications even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Asks permission, gets this phone's push token and gives it to the server. Quietly does nothing when push is not set up. */
export async function registerForPush(): Promise<void> {
  try {
    if (Platform.OS !== "android" || !Device.isDevice) return;
    // Android 13+ shows the permission prompt only after a channel exists.
    await Notifications.setNotificationChannelAsync("calls", {
      name: "Incoming calls",
      importance: 5, // AndroidImportance.MAX
      vibrationPattern: [0, 400, 300, 400],
    });
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") return;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    await pushApi.register(data);
    lastToken = data;
  } catch {
    // No Firebase/FCM key in this build, no network or permission refused: calls still ring while the app is open.
  }
}

/** Stops pushes for the signed-in account (call before signing out, while the API token is still valid). */
export async function unregisterPush(): Promise<void> {
  if (!lastToken) return;
  const token = lastToken;
  lastToken = null;
  await pushApi.unregister(token).catch(() => undefined);
}
