import { db } from "@/lib/db";
import { storeSettings } from "@/lib/db/schema";
import { SettingsForm } from "./settings-form";

// Sensitive keys are masked so they are safe to pass as props
const SENSITIVE_KEYS = ["QPAY_PASSWORD", "QPAY_SECRET"];

export default async function SettingsPage() {
  const all = await db.select().from(storeSettings);
  const initialSettings: Record<string, string> = {};
  all.forEach((s) => {
    if (SENSITIVE_KEYS.includes(s.key) && s.value) {
      initialSettings[s.key] = s.value.length > 4 ? "••••" + s.value.slice(-4) : "••••";
    } else {
      initialSettings[s.key] = s.value;
    }
  });

  return <SettingsForm initialSettings={initialSettings} />;
}
