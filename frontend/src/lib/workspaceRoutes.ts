const loaders = {
  "/start": () => import("../pages/StartPage"),
  "/translate": () => import("../pages/TranslatePage"),
  "/face": () => import("../pages/FaceToFacePage"),
  "/dial": () => import("../pages/DialPage"),
  "/meetings": () => import("../pages/MeetingsPage"),
  "/settings": () => import("../pages/SettingsPage"),
};

export function warmRoute(path: string) {
  if (!Object.hasOwn(loaders, path)) return;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || connection?.effectiveType?.includes("2g")) return;
  // Import only code. React mounts the page and starts its requests on navigation.
  void loaders[path as keyof typeof loaders]().catch(() => {});
}
