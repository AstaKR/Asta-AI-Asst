/** Phone numbers enable caller lookup. Only the session determines access to the app. */
export function sessionRedirect(user: { phone_number?: string | null } | null, path: string) {
  if (!user) return "/login?next=" + encodeURIComponent(path);
  // Older clients left users at this URL after every navigation.
  return path === "/settings?needNumber=1" ? "/start" : null;
}
