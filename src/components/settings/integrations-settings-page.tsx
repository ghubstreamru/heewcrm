import { Bot, MessageSquareText, PhoneCall, Plug } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AiModelsSettingsPage } from "@/components/settings/ai-models-settings-page";
import { TelephonyPage } from "@/components/telephony/telephony-page";
import { UnisenderSettings } from "@/components/settings/unisender-settings";

type IntegrationTab = "unisender" | "mango" | "ai";

export function IntegrationsSettingsPage({ initialTab }: { initialTab?: IntegrationTab }) {
  const { user } = useAuth();
  const canUnisender = Boolean(user?.permissions.includes("communications.manage"));
  const canMango = Boolean(user?.permissions.includes("telephony.manage"));
  const canAi = Boolean(user?.permissions.some((permission) => ["ai.use", "ai.clinical", "ai.builder", "ai.manage"].includes(permission)));
  const available = ([canUnisender && "unisender", canMango && "mango", canAi && "ai"].filter(Boolean)) as IntegrationTab[];
  const selected = initialTab && available.includes(initialTab) ? initialTab : available[0];

  if (!selected) return null;
  return <div className="space-y-6">
    <div><h1 className="flex items-center gap-2 text-2xl font-semibold"><Plug className="size-5" />Интеграции</h1><p className="text-sm text-muted-foreground">Подключения клиники, внешние провайдеры и Heew AI в одном месте.</p></div>
    <Tabs defaultValue={selected}>
      <TabsList className="flex h-auto flex-wrap">
        {canUnisender && <TabsTrigger value="unisender"><MessageSquareText className="size-4" />UniSender</TabsTrigger>}
        {canMango && <TabsTrigger value="mango"><PhoneCall className="size-4" />Mango Office</TabsTrigger>}
        {canAi && <TabsTrigger value="ai"><Bot className="size-4" />Heew AI</TabsTrigger>}
      </TabsList>
      {canUnisender && <TabsContent value="unisender"><UnisenderSettings /></TabsContent>}
      {canMango && <TabsContent value="mango"><TelephonyPage settingsOnly /></TabsContent>}
      {canAi && <TabsContent value="ai"><AiModelsSettingsPage /></TabsContent>}
    </Tabs>
  </div>;
}
