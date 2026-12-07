import { useEffect, useMemo, useState } from "react";
import { Bot, MessageSquareText, PhoneCall } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { AiModelsSettingsPage } from "@/components/settings/ai-models-settings-page";
import { TelephonyPage } from "@/components/telephony/telephony-page";
import { UnisenderSettings } from "@/components/settings/unisender-settings";
import { SettingsPageHeader } from "@/components/settings/settings-ui";
import { cn } from "@/lib/utils";

type IntegrationTab = "unisender" | "mango" | "ai";

const TAB_META: Record<
  IntegrationTab,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  unisender: { label: "UniSender", icon: MessageSquareText },
  mango: { label: "Mango Office", icon: PhoneCall },
  ai: { label: "Heew AI", icon: Bot },
};

export function IntegrationsSettingsPage({
  initialTab,
}: {
  initialTab?: IntegrationTab;
}) {
  const { user } = useAuth();
  const canUnisender = Boolean(
    user?.permissions.includes("communications.manage"),
  );
  const canMango = Boolean(user?.permissions.includes("telephony.manage"));
  const canAi = Boolean(
    user?.permissions.some((permission) =>
      ["ai.builder", "ai.manage"].includes(permission),
    ),
  );
  const available = useMemo(
    () =>
      [canUnisender && "unisender", canMango && "mango", canAi && "ai"].filter(
        Boolean,
      ) as IntegrationTab[],
    [canUnisender, canMango, canAi],
  );
  const resolvedDefault =
    initialTab && available.includes(initialTab) ? initialTab : available[0];
  const [activeTab, setActiveTab] = useState<IntegrationTab | undefined>(
    resolvedDefault,
  );

  useEffect(() => {
    setActiveTab((current) => {
      if (initialTab && available.includes(initialTab)) return initialTab;
      if (current && available.includes(current)) return current;
      return available[0];
    });
  }, [initialTab, available]);

  if (!activeTab) return null;

  return (
    <div className="min-w-0 space-y-5">
      <SettingsPageHeader
        title="Интеграции"
        description="Внешние каналы связи, телефония и параметры Heew AI в одном разделе."
      />

      <div className="inline-flex flex-wrap rounded-lg bg-[#ECEEF2] p-0.5">
        {available.map((tab) => {
          const Icon = TAB_META[tab].icon;
          const active = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={cn(
                "inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                active
                  ? "bg-white text-[#111318]"
                  : "text-[#525866] hover:text-[#111318]",
              )}
            >
              <Icon className="size-3.5" />
              {TAB_META[tab].label}
            </button>
          );
        })}
      </div>

      {activeTab === "unisender" && canUnisender && <UnisenderSettings />}
      {activeTab === "mango" && canMango && <TelephonyPage settingsOnly />}
      {activeTab === "ai" && canAi && <AiModelsSettingsPage />}
    </div>
  );
}
