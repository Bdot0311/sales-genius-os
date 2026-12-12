import { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { Panel, PanelBody, PanelDescription, PanelHeader, PanelTitle } from "@/components/dashboard/Panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAutoRefresh } from "@/hooks/use-auto-refresh";
import { Settings, CreditCard, Key, Mail, Flag, Megaphone, Plus, Pencil, Trash2, Loader2, Save, Info } from "lucide-react";
import type { Json } from "@/integrations/supabase/types";
import { EmailLogsPanel } from "@/components/admin/EmailLogsPanel";
import { DemoModeCard } from "@/components/admin/DemoModeCard";
import { ChangelogTab } from "@/components/admin/ChangelogTab";
import { LeadIntelligencePanel } from "@/components/admin/LeadIntelligencePanel";
import { VisitorAccessCard } from "@/components/admin/VisitorAccessCard";
import { AgentMissionAccessCard } from "@/components/admin/AgentMissionAccessCard";
import { YouTubeCreatorAccessCard } from "@/components/admin/YouTubeCreatorAccessCard";
import { ChannelKeyRotationCard, DedicatedGatewayAccessCard } from "@/components/admin/ChannelGatewayAdminCards";
import { AgentBuildCard } from "@/components/admin/AgentBuildCard";


function debounce<T extends (...args: any[]) => any>(fn: T, ms: number): T {
  let timer: ReturnType<typeof setTimeout>;
  return ((...args: any[]) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  }) as T;
}

interface AdminSetting {
  id: string;
  setting_key: string;
  setting_value: Json;
  description: string | null;
  category: string;
}

interface FeatureFlag {
  id: string;
  name: string;
  description: string | null;
  is_enabled: boolean;
  rollout_percentage: number | null;
  target_plans: string[] | null;
}

const PLAN_OPTIONS = ["free", "starter", "growth", "pro", "agency"];

const AdminSettings = () => {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("section");
  const activeTab = ["general", "billing", "api", "email", "features", "changelog"].includes(requestedTab ?? "")
    ? requestedTab ?? "general"
    : "general";
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<AdminSetting[]>([]);
  const [featureFlags, setFeatureFlags] = useState<FeatureFlag[]>([]);
  const [editingFlag, setEditingFlag] = useState<FeatureFlag | null>(null);
  const [isAddFlagOpen, setIsAddFlagOpen] = useState(false);
  const [newFlag, setNewFlag] = useState({
    name: "",
    description: "",
    is_enabled: false,
    rollout_percentage: 100,
    target_plans: ["free", "starter", "growth", "pro", "agency"] as string[]
  });

  const loadData = useCallback(async () => {
    // Background refreshes must not unmount tabs, dialogs or in-progress edits.
    // The initial loading state is cleared once; later reads update data in place.
    try {
      const [settingsRes, flagsRes] = await Promise.all([
        supabase.from("admin_settings").select("*").order("category, setting_key"),
        supabase.from("feature_flags").select("*").order("name")
      ]);

      if (settingsRes.error) throw settingsRes.error;
      if (flagsRes.error) throw flagsRes.error;

      setSettings(settingsRes.data || []);
      setFeatureFlags(flagsRes.data || []);
    } catch (error) {
      console.error("Error loading admin settings:", error);
      toast({
        title: "Error loading settings",
        description: "Could not load admin settings",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadData();

    const channel = supabase
      .channel('admin-settings-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_settings' }, loadData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'feature_flags' }, loadData)
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [loadData]);

  useAutoRefresh(loadData, 60_000);

  const getSettingValue = (key: string): Json => {
    const setting = settings.find(s => s.setting_key === key);
    return setting?.setting_value ?? null;
  };

  const SETTING_CATEGORIES: Record<string, string> = {
    maintenance_mode: 'general', maintenance_message: 'general',
    signup_enabled: 'general', pwa_notifications_enabled: 'general',
    default_trial_days: 'billing', max_leads_growth: 'billing', max_leads_pro: 'billing',
    default_rate_limit_minute: 'api', default_rate_limit_day: 'api', max_webhook_retries: 'api',
    email_from_address: 'email', email_from_name: 'email',
  };

  const updateSetting = async (key: string, value: Json) => {
    setSaving(true);
    try {
      const category = SETTING_CATEGORIES[key] ?? 'general';
      const { error } = await supabase
        .from("admin_settings")
        .upsert(
          { setting_key: key, setting_value: value, category, updated_at: new Date().toISOString() },
          { onConflict: 'setting_key' }
        );

      if (error) throw error;

      setSettings(prev => {
        const exists = prev.some(s => s.setting_key === key);
        if (exists) return prev.map(s => s.setting_key === key ? { ...s, setting_value: value } : s);
        return [...prev, { id: key, setting_key: key, setting_value: value, description: null, category }];
      });

      toast({ title: "Setting updated", description: `${key} has been updated` });
    } catch (error) {
      console.error("Error updating setting:", error);
      toast({
        title: "Error updating setting",
        description: "Could not save the setting",
        variant: "destructive"
      });
    } finally {
      setSaving(false);
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const debouncedUpdateSetting = useCallback(
    debounce((key: string, value: Json) => updateSetting(key, value), 800),
    [updateSetting]
  );

  const toggleFeatureFlag = async (flag: FeatureFlag) => {
    try {
      const { error } = await supabase
        .from("feature_flags")
        .update({ is_enabled: !flag.is_enabled, updated_at: new Date().toISOString() })
        .eq("id", flag.id);

      if (error) throw error;

      setFeatureFlags(prev => prev.map(f => 
        f.id === flag.id ? { ...f, is_enabled: !f.is_enabled } : f
      ));

      toast({ title: "Feature flag updated" });
    } catch (error) {
      console.error("Error toggling feature flag:", error);
      toast({
        title: "Error updating feature flag",
        variant: "destructive"
      });
    }
  };

  const saveFeatureFlag = async (flag: FeatureFlag) => {
    try {
      const { error } = await supabase
        .from("feature_flags")
        .update({
          name: flag.name,
          description: flag.description,
          rollout_percentage: flag.rollout_percentage,
          target_plans: flag.target_plans,
          updated_at: new Date().toISOString()
        })
        .eq("id", flag.id);

      if (error) throw error;

      setFeatureFlags(prev => prev.map(f => f.id === flag.id ? flag : f));
      setEditingFlag(null);
      toast({ title: "Feature flag saved" });
    } catch (error) {
      console.error("Error saving feature flag:", error);
      toast({
        title: "Error saving feature flag",
        variant: "destructive"
      });
    }
  };

  const createFeatureFlag = async () => {
    if (!newFlag.name.trim()) {
      toast({ title: "Name is required", variant: "destructive" });
      return;
    }

    try {
      const { data, error } = await supabase
        .from("feature_flags")
        .insert({
          name: newFlag.name,
          description: newFlag.description || null,
          is_enabled: newFlag.is_enabled,
          rollout_percentage: newFlag.rollout_percentage,
          target_plans: newFlag.target_plans
        })
        .select()
        .single();

      if (error) throw error;

      setFeatureFlags(prev => [...prev, data]);
      setIsAddFlagOpen(false);
      setNewFlag({
        name: "",
        description: "",
        is_enabled: false,
        rollout_percentage: 100,
        target_plans: ["free", "starter", "growth", "pro", "agency"]
      });
      toast({ title: "Feature flag created" });
    } catch (error) {
      console.error("Error creating feature flag:", error);
      toast({
        title: "Error creating feature flag",
        variant: "destructive"
      });
    }
  };

  const deleteFeatureFlag = async (id: string) => {
    try {
      const { error } = await supabase
        .from("feature_flags")
        .delete()
        .eq("id", id);

      if (error) throw error;

      setFeatureFlags(prev => prev.filter(f => f.id !== id));
      toast({ title: "Feature flag deleted" });
    } catch (error) {
      console.error("Error deleting feature flag:", error);
      toast({
        title: "Error deleting feature flag",
        variant: "destructive"
      });
    }
  };

  if (loading) {
    return (
      <Panel>
        <PanelBody className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </PanelBody>
      </Panel>
    );
  }

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>Admin Settings</PanelTitle>
        <PanelDescription>Configure system-wide settings and feature flags</PanelDescription>
      </PanelHeader>
      <PanelBody>
        <Tabs value={activeTab} onValueChange={(tab) => {
          setSearchParams((previous) => {
            const next = new URLSearchParams(previous);
            next.set("section", tab);
            return next;
          }, { replace: true });
        }} className="space-y-4">
          <TabsList className="grid w-full grid-cols-6">
            <TabsTrigger value="general" className="flex items-center gap-1.5">
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">General</span>
            </TabsTrigger>
            <TabsTrigger value="billing" className="flex items-center gap-1.5">
              <CreditCard className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Billing</span>
            </TabsTrigger>
            <TabsTrigger value="api" className="flex items-center gap-1.5">
              <Key className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">API</span>
            </TabsTrigger>
            <TabsTrigger value="email" className="flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Email</span>
            </TabsTrigger>
            <TabsTrigger value="features" className="flex items-center gap-1.5">
              <Flag className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Features</span>
            </TabsTrigger>
            <TabsTrigger value="changelog" className="flex items-center gap-1.5">
              <Megaphone className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">What's new</span>
            </TabsTrigger>
          </TabsList>

          {/* Decision-layer observability lives with the feature flag that gates it. */}
          {/* Drafts written by merged pull requests, published from here. */}
          <TabsContent value="changelog" className="space-y-4">
            <ChangelogTab />
          </TabsContent>

          {/* General Settings */}
          <TabsContent value="general" className="space-y-4">
            <DemoModeCard />
            <div className="grid gap-4">

              <div className="flex items-center justify-between p-4 border rounded-lg">
                <div>
                  <Label className="text-base">Maintenance Mode</Label>
                  <p className="text-sm text-muted-foreground">Disable access for non-admin users</p>
                </div>
                <Switch
                  checked={getSettingValue("maintenance_mode") === true}
                  onCheckedChange={(checked) => updateSetting("maintenance_mode", checked)}
                  disabled={saving}
                />
              </div>

              <div className="p-4 border rounded-lg space-y-3">
                <Label htmlFor="maintenance-message">Maintenance Message</Label>
                <Textarea
                  id="maintenance-message"
                  placeholder="We're currently performing scheduled maintenance..."
                  value={(getSettingValue("maintenance_message") as string) || ""}
                  onChange={(e) => debouncedUpdateSetting("maintenance_message", e.target.value)}
                  disabled={saving}
                />
              </div>

              <div className="flex items-center justify-between p-4 border rounded-lg">
                <div>
                  <Label className="text-base">User Signups Enabled</Label>
                  <p className="text-sm text-muted-foreground">Allow new user registrations</p>
                </div>
                <Switch
                  checked={getSettingValue("signup_enabled") !== false}
                  onCheckedChange={(checked) => updateSetting("signup_enabled", checked)}
                  disabled={saving}
                />
              </div>

              <div className="flex items-center justify-between p-4 border rounded-lg">
                <div>
                  <Label className="text-base">PWA Push Notifications</Label>
                  <p className="text-sm text-muted-foreground">Allow the app to request push notification permission from users</p>
                </div>
                <Switch
                  checked={getSettingValue("pwa_notifications_enabled") === true}
                  onCheckedChange={(checked) => updateSetting("pwa_notifications_enabled", checked)}
                  disabled={saving}
                />
              </div>
            </div>
          </TabsContent>

          {/* Billing Settings */}
          <TabsContent value="billing" className="space-y-4">
            <div className="flex items-start gap-2 rounded-lg border border-primary/25 bg-primary/10 p-3 text-sm text-foreground/85">
              <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
              <p>
                <span className="font-medium">For reference only</span> — plan limits and trial periods below are stored as reference values.
                Actual enforcement is configured in <span className="font-medium">Stripe</span> (products, prices, and entitlements).
                Changes here will not affect billing behaviour until your backend reads these values explicitly.
              </p>
            </div>
            <div className="grid gap-4">
              <div className="p-4 border rounded-lg space-y-3">
                <Label htmlFor="trial-days">Default Trial Period (days)</Label>
                <Input
                  id="trial-days"
                  type="number"
                  min={1}
                  max={365}
                  value={(getSettingValue("default_trial_days") as number) || 14}
                  onChange={(e) => debouncedUpdateSetting("default_trial_days", parseInt(e.target.value) || 14)}
                  disabled={saving}
                />
              </div>

              <div className="p-4 border rounded-lg space-y-3">
                <Label htmlFor="growth-leads">Max Leads - Growth Plan</Label>
                <Input
                  id="growth-leads"
                  type="number"
                  min={100}
                  value={(getSettingValue("max_leads_growth") as number) || 1000}
                  onChange={(e) => debouncedUpdateSetting("max_leads_growth", parseInt(e.target.value) || 1000)}
                  disabled={saving}
                />
              </div>

              <div className="p-4 border rounded-lg space-y-3">
                <Label htmlFor="pro-leads">Max Leads - Pro Plan</Label>
                <Input
                  id="pro-leads"
                  type="number"
                  min={100}
                  value={(getSettingValue("max_leads_pro") as number) || 10000}
                  onChange={(e) => debouncedUpdateSetting("max_leads_pro", parseInt(e.target.value) || 10000)}
                  disabled={saving}
                />
              </div>
            </div>
          </TabsContent>

          {/* API Settings */}
          <TabsContent value="api" className="space-y-4">
            <div className="grid gap-4">
              <div className="p-4 border rounded-lg space-y-3">
                <Label htmlFor="rate-limit-minute">Default Rate Limit (per minute)</Label>
                <Input
                  id="rate-limit-minute"
                  type="number"
                  min={1}
                  value={(getSettingValue("default_rate_limit_minute") as number) || 60}
                  onChange={(e) => debouncedUpdateSetting("default_rate_limit_minute", parseInt(e.target.value) || 60)}
                  disabled={saving}
                />
              </div>

              <div className="p-4 border rounded-lg space-y-3">
                <Label htmlFor="rate-limit-day">Default Rate Limit (per day)</Label>
                <Input
                  id="rate-limit-day"
                  type="number"
                  min={1}
                  value={(getSettingValue("default_rate_limit_day") as number) || 10000}
                  onChange={(e) => debouncedUpdateSetting("default_rate_limit_day", parseInt(e.target.value) || 10000)}
                  disabled={saving}
                />
              </div>

              <div className="p-4 border rounded-lg space-y-3">
                <Label htmlFor="webhook-retries">Max Webhook Retry Attempts</Label>
                <Input
                  id="webhook-retries"
                  type="number"
                  min={1}
                  max={10}
                  value={(getSettingValue("max_webhook_retries") as number) || 5}
                  onChange={(e) => debouncedUpdateSetting("max_webhook_retries", parseInt(e.target.value) || 5)}
                  disabled={saving}
                />
              </div>
            </div>
          </TabsContent>

          {/* Email Settings */}
          <TabsContent value="email" className="space-y-4">
            <div className="grid gap-4">
              <div className="p-4 border rounded-lg space-y-3">
                <Label htmlFor="email-from">Sender Email Address</Label>
                <Input
                  id="email-from"
                  type="email"
                  placeholder="noreply@outreign.io"
                  value={(getSettingValue("email_from_address") as string) || ""}
                  onChange={(e) => debouncedUpdateSetting("email_from_address", e.target.value)}
                  disabled={saving}
                />
              </div>

              <div className="p-4 border rounded-lg space-y-3">
                <Label htmlFor="email-name">Sender Name</Label>
                <Input
                  id="email-name"
                  placeholder="OutReign"
                  value={(getSettingValue("email_from_name") as string) || ""}
                  onChange={(e) => debouncedUpdateSetting("email_from_name", e.target.value)}
                  disabled={saving}
                />
              </div>
            </div>

            <EmailLogsPanel />
          </TabsContent>

          {/* Feature Flags */}
          <TabsContent value="features" className="space-y-4">
            <AgentBuildCard />

            <LeadIntelligencePanel />

            <VisitorAccessCard />

            <AgentMissionAccessCard />

            <YouTubeCreatorAccessCard />

            <DedicatedGatewayAccessCard />

            <ChannelKeyRotationCard />

            <div className="flex justify-between items-center">
              <p className="text-sm text-muted-foreground">
                Manage feature rollouts and A/B testing
              </p>
              <Dialog open={isAddFlagOpen} onOpenChange={setIsAddFlagOpen}>
                <DialogTrigger asChild>
                  <Button size="sm">
                    <Plus className="h-4 w-4 mr-1" />
                    Add Flag
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Create Feature Flag</DialogTitle>
                    <DialogDescription>Add a new feature flag to control feature rollouts</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label htmlFor="flag-name">Name</Label>
                      <Input
                        id="flag-name"
                        value={newFlag.name}
                        onChange={(e) => setNewFlag(prev => ({ ...prev, name: e.target.value }))}
                        placeholder="new_dashboard_ui"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="flag-desc">Description</Label>
                      <Textarea
                        id="flag-desc"
                        value={newFlag.description}
                        onChange={(e) => setNewFlag(prev => ({ ...prev, description: e.target.value }))}
                        placeholder="Enable the new dashboard interface"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={newFlag.is_enabled}
                        onCheckedChange={(checked) => setNewFlag(prev => ({ ...prev, is_enabled: checked }))}
                      />
                      <Label>Enabled</Label>
                    </div>
                    <div className="space-y-2">
                      <Label>Rollout Percentage: {newFlag.rollout_percentage}%</Label>
                      <Slider
                        value={[newFlag.rollout_percentage]}
                        onValueChange={([value]) => setNewFlag(prev => ({ ...prev, rollout_percentage: value }))}
                        max={100}
                        step={1}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Target Plans</Label>
                      <div className="flex flex-wrap gap-x-4 gap-y-2">
                        {PLAN_OPTIONS.map(plan => (
                          <label key={plan} className="flex items-center gap-2 capitalize">
                            <Checkbox
                              checked={newFlag.target_plans.includes(plan)}
                              onCheckedChange={(checked) => {
                                setNewFlag(prev => ({
                                  ...prev,
                                  target_plans: checked
                                    ? [...prev.target_plans, plan]
                                    : prev.target_plans.filter(p => p !== plan)
                                }));
                              }}
                            />
                            {plan}
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setIsAddFlagOpen(false)}>Cancel</Button>
                    <Button onClick={createFeatureFlag}>Create Flag</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>

            <div className="border rounded-lg overflow-x-auto">
              <Table className="min-w-[640px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Feature</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Rollout</TableHead>
                    <TableHead>Plans</TableHead>
                    <TableHead className="w-[100px]">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {featureFlags.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                        No feature flags configured
                      </TableCell>
                    </TableRow>
                  ) : (
                    featureFlags.map((flag) => (
                      <TableRow key={flag.id}>
                        <TableCell>
                          <div className="min-w-[160px]">
                            <p className="font-medium break-words">{flag.name}</p>
                            {flag.description && (
                              <p className="text-xs text-muted-foreground break-words">{flag.description}</p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Switch
                            checked={flag.is_enabled}
                            onCheckedChange={() => toggleFeatureFlag(flag)}
                          />
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{flag.rollout_percentage ?? 100}%</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-1 flex-wrap">
                            {(flag.target_plans || []).map(plan => (
                              <Badge key={plan} variant="outline" className="text-xs capitalize">
                                {plan}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-1">
                            <Dialog>
                              <DialogTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => setEditingFlag({ ...flag })}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                              </DialogTrigger>
                              <DialogContent>
                                <DialogHeader>
                                  <DialogTitle>Edit Feature Flag</DialogTitle>
                                </DialogHeader>
                                {editingFlag && editingFlag.id === flag.id && (
                                  <div className="space-y-4 py-4">
                                    <div className="space-y-2">
                                      <Label>Name</Label>
                                      <Input
                                        value={editingFlag.name}
                                        onChange={(e) => setEditingFlag(prev => prev ? { ...prev, name: e.target.value } : null)}
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Description</Label>
                                      <Textarea
                                        value={editingFlag.description || ""}
                                        onChange={(e) => setEditingFlag(prev => prev ? { ...prev, description: e.target.value } : null)}
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Rollout: {editingFlag.rollout_percentage ?? 100}%</Label>
                                      <Slider
                                        value={[editingFlag.rollout_percentage ?? 100]}
                                        onValueChange={([value]) => setEditingFlag(prev => prev ? { ...prev, rollout_percentage: value } : null)}
                                        max={100}
                                        step={1}
                                      />
                                    </div>
                                    <div className="space-y-2">
                                      <Label>Target Plans</Label>
                                      <div className="flex flex-wrap gap-x-4 gap-y-2">
                                        {PLAN_OPTIONS.map(plan => (
                                          <label key={plan} className="flex items-center gap-2 capitalize">
                                            <Checkbox
                                              checked={(editingFlag.target_plans || []).includes(plan)}
                                              onCheckedChange={(checked) => {
                                                setEditingFlag(prev => prev ? {
                                                  ...prev,
                                                  target_plans: checked
                                                    ? [...(prev.target_plans || []), plan]
                                                    : (prev.target_plans || []).filter(p => p !== plan)
                                                } : null);
                                              }}
                                            />
                                            {plan}
                                          </label>
                                        ))}
                                      </div>
                                    </div>
                                  </div>
                                )}
                                <DialogFooter>
                                  <Button onClick={() => editingFlag && saveFeatureFlag(editingFlag)}>
                                    <Save className="h-4 w-4 mr-1" />
                                    Save
                                  </Button>
                                </DialogFooter>
                              </DialogContent>
                            </Dialog>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => deleteFeatureFlag(flag.id)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </TabsContent>
        </Tabs>
      </PanelBody>
    </Panel>
  );
};

export default AdminSettings;
