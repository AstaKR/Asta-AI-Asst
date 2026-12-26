import { Redirect } from "expo-router";

// Keep older links working without a second number-linking flow.
export default function AddNumber() {
  return <Redirect href="/settings" />;
}
