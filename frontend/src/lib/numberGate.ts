/** A signed-in user must save a mobile number before using the app; Settings stays open so they can add it. */
export function needsMobileNumber(user: { phone_number?: string | null }, pathname: string): boolean {
  return !user.phone_number && pathname !== "/settings";
}
