import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Panel, PanelBody, PanelHeader, SectionLabel } from "@/components/dashboard/Panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSubscription } from "@/hooks/use-subscription";
import { useLeadsUsage } from "@/hooks/use-leads-usage";
import { useSubscriptionSync } from "@/hooks/use-subscription-sync";
import { STRIPE_PRICE_IDS } from "@/lib/stripe-config";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { SEOHead } from "@/components/seo/SEOHead";
import { toast } from "sonner";
import { CreditCard, TrendingUp, Check, RefreshCw, User, Save, Loader2, Palette, Activity, Bell, Key, Webhook, FileText, RotateCcw, History, Globe, Coins, ExternalLink, Settings2, Copy, MapPin, Shield, AlertTriangle, Building2, KeyRound, ShieldCheck } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { CAN_SPAM_PENALTY, generateComplianceFooter } from "@/lib/compliance";
import { Switch } from "@/components/ui/switch";
import { PLAN_FEATURES } from "@/lib/plan-features";
import { APIKeysTab } from "@/components/settings/APIKeysTab";
import { WhiteLabelTab } from "@/components/settings/WhiteLabelTab";
import { WebhooksTab } from "@/components/settings/WebhooksTab";
import { TeamActivityTab } from "@/components/settings/TeamActivityTab";
import { CustomDomainTab } from "@/components/settings/CustomDomainTab";
import { CreditsUsageTab } from "@/components/settings/CreditsUsageTab";
import { ChangePasswordCard } from "@/components/settings/ChangePasswordCard";
import NotificationsTab from "@/components/settings/NotificationsTab";
import { AgencyPortalTab } from "@/components/settings/AgencyPortalTab";
import { AgencyAdminTab } from "@/components/settings/AgencyAdminTab";
import { LeadScoringTab } from "@/components/settings/LeadScoringTab";
import { PayoffBankTab } from "@/components/settings/PayoffBankTab";
import { CampaignBriefsTab } from "@/components/settings/CampaignBriefsTab";
import { useAdmin } from "@/hooks/use-admin";
import { SupportAccessCard } from "@/components/settings/SupportAccessCard";
import { ProfileIdentityEditor } from "@/components/settings/ProfileIdentityEditor";
import { OutcomeConsentCard } from "@/components/settings/OutcomeConsentCard";

const Settings = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") ?? "profile";

  /**
   * Bring the open tab into view — mobile only.
   *
   * Arriving on ?tab=notifications left the strip scrolled to the start with
   * the active tab clipped against the right edge — the tab you are on, half
   * visible, which is what made this look broken rather than scrollable. The
   * strip has no idea where its selected child is until something tells it.
   *
   * On desktop the list is a vertical sidebar that already fits, and running
   * this scrolls the whole window so the list slides up under the sticky
   * header — the "tabs overlap the page title" bug. Hence the width guard.
   */
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches) return;
    const active = document.querySelector<HTMLElement>(
      '.settings-tab-list [data-state="active"]',
    );
    active?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [searchParams]);
  const { subscription, loading: subLoading } = useSubscription();
  const { usage, loading: usageLoading } = useLeadsUsage(subscription?.plan);
  const { manualSync } = useSubscriptionSync();
  const { isAdmin } = useAdmin();
  const [syncing, setSyncing] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string>();
  const [profile, setProfile] = useState({
    full_name: "",
    email: "",
    company_name: "",
    job_title: "",
    physical_address: "",
    include_unsubscribe: true,
    include_compliance_footer: true,
  });

  useEffect(() => {
    loadProfile();
  }, []);

  const loadProfile = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setProfileUserId(user.id);

      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .single();

      if (error && error.code !== "PGRST116") {
        console.error("Error loading profile:", error);
        return;
      }

      if (data) {
        const profileData = data as Record<string, unknown>;
        setProfile({
          full_name: (profileData.full_name as string) || "",
          email: (profileData.email as string) || user.email || "",
          company_name: (profileData.company_name as string) || "",
          job_title: (profileData.job_title as string) || "",
          physical_address: (profileData.physical_address as string) || "",
          include_unsubscribe: profileData.include_unsubscribe !== false,
          include_compliance_footer: profileData.include_compliance_footer !== false,
        });
      } else {
        setProfile({
          full_name: "",
          email: user.email || "",
          company_name: "",
          job_title: "",
          physical_address: "",
          include_unsubscribe: true,
          include_compliance_footer: true,
        });
      }
    } catch (error) {
      console.error("Error:", error);
    }
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const { error } = await supabase
        .from("profiles")
        .upsert({
          id: user.id,
          full_name: profile.full_name,
          email: profile.email,
          company_name: profile.company_name,
          job_title: profile.job_title.trim() || null,
          physical_address: profile.physical_address,
          include_unsubscribe: profile.include_unsubscribe,
          include_compliance_footer: profile.include_compliance_footer,
          updated_at: new Date().toISOString()
        });

      if (error) throw error;

      // Update onboarding progress
      await supabase
        .from("onboarding_progress")
        .update({ completed_profile: true })
        .eq("user_id", user.id);

      toast.success("Profile updated successfully");
    } catch (error: any) {
      console.error("Error saving profile:", error);
      toast.error("Failed to save profile");
    } finally {
      setSavingProfile(false);
    }
  };

  // Password updates are handled in a dedicated component to ensure reliable re-auth.

  const [openingPortal, setOpeningPortal] = useState(false);

  const plans = [
    {
      name: 'Starter',
      value: 'starter',
      price: '$39',
      description: 'For solo founders and early outbound',
      features: [
        '1,000 prospects / month (resets each cycle)',
        '100 prospects per day',
        'Prospect search & verified emails',
        'AI email generator',
        'API & MCP access (30 req/min)',
        'Standard support'
      ],
      paymentLink: 'https://buy.stripe.com/9B6dR9ep1a2b0gi1ca1B60u'
    },
    {
      name: 'Growth',
      value: 'growth',
      price: '$89',
      description: 'For teams booking meetings consistently',
      features: [
        '2,500 prospects / month (credits roll over)',
        '250 prospects per day',
        'Advanced prospect filters',
        'Bulk prospect export',
        'AI personalized outreach',
        'API & MCP access (60 req/min)',
        'Priority support'
      ],
      highlighted: true,
      paymentLink: 'https://buy.stripe.com/9B55kD4Or8Y76EGaMK1B60p'
    },
    {
      name: 'Pro',
      value: 'pro',
      price: '$179',
      description: 'For high-volume outbound operations',
      features: [
        '5,000 prospects / month (credits roll over)',
        '500 prospects per day',
        'Advanced automation features',
        'API & MCP access (120 req/min)',
        'Premium support'
      ],
      paymentLink: 'https://buy.stripe.com/8x2bJ15Svfmvd341ca1B60q'
    },
    {
      name: 'Agency',
      value: 'agency',
      price: '$249',
      description: 'For agencies running outbound for multiple clients',
      features: [
        '15,000 prospects / month (credits roll over)',
        '1,500 prospects per day',
        'White-label client portal',
        'API & MCP access (300 req/min)',
        'Dedicated account support'
      ],
      paymentLink: ''
    }
  ];

  const handleCheckout = async (paymentLink: string) => {
    if (!paymentLink) {
      toast.info("Contact us to upgrade to Agency — email sales@alephwave.io");
      return;
    }
    window.open(paymentLink, '_blank');
  };

  const handleManageSubscription = async () => {
    setOpeningPortal(true);
    try {
      const { data, error } = await supabase.functions.invoke('customer-portal');

      if (error) throw error;

      if (data?.url) {
        window.open(data.url, '_blank');
      }
    } catch (error: any) {
      console.error('Portal error:', error);
      if (error.message?.includes('No Stripe customer')) {
        toast.error('No subscription found. Please subscribe to a plan first.');
      } else {
        toast.error('Failed to open customer portal. Please try again.');
      }
    } finally {
      setOpeningPortal(false);
    }
  };

  const handleRefreshSubscription = async () => {
    setSyncing(true);
    await manualSync();
    setSyncing(false);
  };

  if (subLoading || usageLoading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center h-full">
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <SEOHead
        title="Account Settings"
        description="Manage your OutReign profile, billing, integrations, and team preferences."
        noIndex
      />
      <PageHeader title="Settings" description="Account, preferences, and billing" />
      <div className="w-full min-w-0 py-4 sm:py-6 space-y-4 sm:space-y-6 max-w-[1400px] mx-auto">
        <Tabs
          value={activeTab}
          onValueChange={(v) =>
            setSearchParams(v === "profile" ? {} : { tab: v }, { replace: true })
          }
          className="flex flex-col gap-4 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start lg:gap-6"
        >
          {(() => {
            const showPro = isAdmin || subscription?.plan === 'pro' || subscription?.plan === 'agency';
            const isAgency = isAdmin || subscription?.plan === 'agency';
            const showPaid = isAdmin || ['starter', 'growth', 'pro', 'agency'].includes(subscription?.plan || '');
            const showGrowthPlus = isAdmin || ['growth', 'pro', 'agency'].includes(subscription?.plan || '');
            const tabBase =
              "min-h-9 w-full justify-start gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] font-normal leading-tight text-muted-foreground data-[state=active]:bg-muted/60 data-[state=active]:text-foreground data-[state=active]:shadow-none hover:bg-muted/30 hover:text-foreground lg:min-h-8";
            /**
             * A strip you swipe, with the edges saying so.
             *
             * The two-column grid was tried and reverted: fifteen destinations
             * wrapped into a stack eight rows tall above whatever you came to
             * change. So this stays a strip — but it read as broken, slicing
             * the first and last label mid-word with nothing to suggest there
             * was more either side.
             *
             * Snapping means it comes to rest with a tab flush to the left
             * edge instead of halfway through one, and the mask fades the
             * edges so a cut-off label reads as "more over there" rather than
             * as a rendering bug.
             */
            // The base TabsList carries sm:h-10 sm:justify-center. On a tall
            // vertical list that pins the height to one row and centers the
            // overflow, so tabs spilled equally above and below — half of
            // them rendered over the page header. The ! overrides win where
            // plain classes lose to the sm: variants in cascade order.
            const listCls =
              "settings-tab-list flex h-auto min-h-0 w-max min-w-full gap-1 overflow-visible bg-transparent p-0 sm:!h-auto sm:!justify-start lg:w-full lg:flex-col lg:items-stretch";
            return (
              <div className="settings-tab-scroller -mx-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:overflow-visible lg:rounded-xl lg:border lg:border-border/50 lg:bg-card lg:p-2 lg:px-2 lg:pb-2">
                <TabsList className={listCls}>
                  <TabsTrigger value="profile" className={tabBase}><User className="h-4 w-4" />Profile</TabsTrigger>
                  <TabsTrigger value="billing" className={tabBase}><Settings2 className="h-4 w-4" />Billing</TabsTrigger>
                  <TabsTrigger value="subscription" className={tabBase}><CreditCard className="h-4 w-4" />Plan</TabsTrigger>
                  <TabsTrigger value="credits" className={tabBase}><Coins className="h-4 w-4" />Credits</TabsTrigger>
                  {showGrowthPlus && <TabsTrigger value="lead-scoring" className={tabBase}><Activity className="h-4 w-4" />Lead Scoring</TabsTrigger>}
                  {showGrowthPlus && <TabsTrigger value="payoff-bank" className={tabBase}><Coins className="h-4 w-4" />Payoff Bank</TabsTrigger>}
                  {showGrowthPlus && <TabsTrigger value="campaign-briefs" className={tabBase}><Activity className="h-4 w-4" />Campaign Briefs</TabsTrigger>}
                  <TabsTrigger value="notifications" className={tabBase}><Bell className="h-4 w-4" />Notifications</TabsTrigger>
                  {isAgency && <TabsTrigger value="white-label" className={tabBase}><Palette className="h-4 w-4" />White Label</TabsTrigger>}
                  {isAgency && <TabsTrigger value="agency-portal" className={tabBase}><Building2 className="h-4 w-4" />Agency Portal</TabsTrigger>}
                  {isAgency && <TabsTrigger value="agency-admin" className={tabBase}><ShieldCheck className="h-4 w-4" />Agency Admin</TabsTrigger>}
                  <TabsTrigger value="support-access" className={tabBase}><KeyRound className="h-4 w-4" />Support Access</TabsTrigger>
                  {showPro && <TabsTrigger value="activity" className={tabBase}><History className="h-4 w-4" />Activity</TabsTrigger>}
                  {showPaid && <TabsTrigger value="api-keys" className={tabBase}><Key className="h-4 w-4" />API Keys</TabsTrigger>}
                  {showPaid && <TabsTrigger value="webhooks" className={tabBase}><Webhook className="h-4 w-4" />Webhooks</TabsTrigger>}
                </TabsList>
              </div>
            );
          })()}



          <TabsContent value="support-access" className="space-y-6">
            <SupportAccessCard />
          </TabsContent>

          <TabsContent value="profile" className="space-y-6">
            <Panel>
              {/* No icon on the title: the tab you clicked to get here already
                  carries it, and repeating it says the same thing twice. */}
              <PanelHeader title="Profile" meta="Your personal and company details" />
              <PanelBody className="space-y-4">
                {profileUserId && <ProfileIdentityEditor userId={profileUserId} />}
                <div className="space-y-2">
                  <Label htmlFor="full_name">Full Name</Label>
                  <Input
                    id="full_name"
                    value={profile.full_name}
                    onChange={(e) => setProfile({ ...profile, full_name: e.target.value })}
                    placeholder="John Doe"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={profile.email}
                    onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                    placeholder="john@example.com"
                  />
                  <p className="text-xs text-muted-foreground">
                    Update your email address for account notifications
                  </p>
                </div>
                <ChangePasswordCard email={profile.email} />
                <div className="space-y-2">
                  <Label htmlFor="company_name">Company Name</Label>
                  <Input
                    id="company_name"
                    value={profile.company_name}
                    onChange={(e) => setProfile({ ...profile, company_name: e.target.value })}
                    placeholder="Acme Inc."
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="job_title">Job Title</Label>
                  <Input
                    id="job_title"
                    value={profile.job_title}
                    onChange={(e) => setProfile({ ...profile, job_title: e.target.value })}
                    placeholder="Founder, Head of Sales"
                    maxLength={120}
                  />
                </div>

                {/* CAN-SPAM Compliance Section */}
                <div className="border-t pt-6 mt-6">
                  <div className="flex items-center gap-2 mb-4">
                    <Shield className="h-5 w-5 text-primary" />
                    <h3 className="text-[0.8125rem] font-medium text-foreground">CAN-SPAM compliance</h3>
                  </div>

                  <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-400 mt-0.5" />
                      <p className="text-sm text-amber-400">
                        The CAN-SPAM Act requires a physical postal address and clear opt-out mechanism.
                        Non-compliance can result in penalties up to ${CAN_SPAM_PENALTY.toLocaleString()} per violation.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="physical_address" className="flex items-center gap-2">
                        <MapPin className="h-4 w-4" />
                        Physical Address
                      </Label>
                      <Textarea
                        id="physical_address"
                        value={profile.physical_address}
                        onChange={(e) => setProfile({ ...profile, physical_address: e.target.value })}
                        placeholder={`123 Business Street\nSuite 100\nSan Francisco, CA 94105`}
                        className="min-h-[80px]"
                      />
                      <p className="text-xs text-muted-foreground">
                        Required by CAN-SPAM. This will appear in the footer of all sent emails.
                      </p>
                    </div>

                    <div className="flex items-center justify-between p-3 border rounded-lg">
                      <div>
                        <p className="font-medium">Include Unsubscribe Link</p>
                        <p className="text-sm text-muted-foreground">
                          Add one-click unsubscribe to every email
                        </p>
                      </div>
                      <Switch
                        checked={profile.include_unsubscribe}
                        onCheckedChange={(checked) =>
                          setProfile({ ...profile, include_unsubscribe: checked })
                        }
                      />
                    </div>

                    <div className="flex items-center justify-between p-3 border rounded-lg">
                      <div>
                        <p className="font-medium">Compliance Footer</p>
                        <p className="text-sm text-muted-foreground">
                          Auto-add CAN-SPAM required footer to emails
                        </p>
                      </div>
                      <Switch
                        checked={profile.include_compliance_footer}
                        onCheckedChange={(checked) =>
                          setProfile({ ...profile, include_compliance_footer: checked })
                        }
                      />
                    </div>

                    {profile.physical_address && profile.include_compliance_footer && (
                      <div className="p-3 bg-muted rounded-lg">
                        <p className="text-xs font-medium text-muted-foreground mb-2">Preview:</p>
                        <pre className="text-xs text-muted-foreground whitespace-pre-wrap">
                          {generateComplianceFooter({
                            includeUnsubscribe: profile.include_unsubscribe,
                            includePhysicalAddress: profile.include_compliance_footer,
                            userId: 'preview',
                            physicalAddress: profile.physical_address,
                          })}
                        </pre>
                      </div>
                    )}
                  </div>
                </div>

                <Button
                  onClick={handleSaveProfile}
                  disabled={savingProfile}
                  className="gap-2"
                >
                  {savingProfile ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4" />
                      Save Changes
                    </>
                  )}
                </Button>
              </PanelBody>
            </Panel>
            <OutcomeConsentCard />
          </TabsContent>

          <TabsContent value="billing" className="space-y-6">
            <Panel>
              <PanelHeader title="Subscription and billing" meta="Payment methods, invoices and plan changes" />
              <PanelBody className="space-y-6">
                {/* Current Plan Summary */}
                <div className="p-4 bg-muted/50 rounded-lg border">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <p className="text-[0.625rem] font-medium uppercase tracking-[0.1em] text-muted-foreground/60">Current plan</p>
                      <p className="mt-1 text-xl font-semibold capitalize text-foreground">{subscription?.plan || 'None'}</p>
                    </div>
                    <Badge variant={subscription?.status === 'active' ? 'default' : 'secondary'}>
                      {subscription?.status || 'No subscription'}
                    </Badge>
                  </div>
                  
                  {subscription?.stripeSubscriptionId && (
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="text-muted-foreground">Credits</p>
                        <p className="font-medium">
                          {subscription.searchCreditsRemaining?.toLocaleString() || 0} / {subscription.searchCreditsBase?.toLocaleString() || 0}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Renews</p>
                        <p className="font-medium">
                          {subscription.currentPeriodEnd 
                            ? new Date(subscription.currentPeriodEnd).toLocaleDateString()
                            : 'N/A'
                          }
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Customer Portal Button */}
                <div className="space-y-3">
                  <h3 className="text-[0.8125rem] font-medium text-foreground">Manage your subscription</h3>
                  <p className="text-sm text-muted-foreground">
                    Update payment methods, view invoices, change plans, or cancel your subscription through Stripe's secure customer portal.
                  </p>
                  <Button
                    onClick={handleManageSubscription}
                    disabled={openingPortal || !subscription?.stripeCustomerId}
                    className="gap-2"
                    variant="hero"
                  >
                    {openingPortal ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Opening Portal...
                      </>
                    ) : (
                      <>
                        <ExternalLink className="h-4 w-4" />
                        Open Customer Portal
                      </>
                    )}
                  </Button>
                  {!subscription?.stripeCustomerId && (
                    <p className="text-sm text-amber-400">
                      Subscribe to a plan to access billing management.
                    </p>
                  )}
                </div>

                {/* Quick Actions */}
                <div className="border-t pt-6 space-y-3">
                  <h3 className="text-[0.8125rem] font-medium text-foreground">Quick actions</h3>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <Button
                      variant="outline"
                      onClick={handleManageSubscription}
                      disabled={openingPortal || !subscription?.stripeCustomerId}
                      className="justify-start gap-2"
                    >
                      <CreditCard className="h-4 w-4" />
                      Update Payment Method
                    </Button>
                    <Button
                      variant="outline"
                      onClick={handleManageSubscription}
                      disabled={openingPortal || !subscription?.stripeCustomerId}
                      className="justify-start gap-2"
                    >
                      <FileText className="h-4 w-4" />
                      View Invoices
                    </Button>
                    <Button
                      variant="outline"
                      onClick={handleRefreshSubscription}
                      disabled={syncing}
                      className="justify-start gap-2"
                    >
                      <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                      Refresh Status
                    </Button>
                    <Button
                      variant="outline"
                      onClick={handleManageSubscription}
                      disabled={openingPortal || !subscription?.stripeCustomerId}
                      className="justify-start gap-2 text-destructive hover:text-destructive"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Cancel Subscription
                    </Button>
                  </div>
                </div>
              </PanelBody>
            </Panel>
          </TabsContent>

          <TabsContent value="subscription" className="space-y-6">
            {/* The tab you clicked says "Plan"; a 24px bold heading three
                lines below repeating it is the page announcing itself. */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SectionLabel>Choose the plan that fits how much you send</SectionLabel>
              <Button variant="outline" size="sm" onClick={handleRefreshSubscription} disabled={syncing}>
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing…' : 'Refresh'}
              </Button>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {plans.map((plan) => {
                const isCurrentPlan = subscription?.plan === plan.value;
                return (
                  /*
                    The recommended plan was a gradient slab with a glow and
                    white type, which made one column a different product from
                    the four beside it and made the price impossible to compare
                    across the row — the one thing a pricing grid is for. It is
                    marked by a rule along its top edge and a word, and every
                    column is otherwise drawn the same way.
                  */
                  <Panel
                    key={plan.value}
                    className={`relative flex flex-col ${
                      plan.highlighted || isCurrentPlan ? 'border-primary/40' : ''
                    }`}
                  >
                    {(plan.highlighted || isCurrentPlan) && (
                      <div className="absolute inset-x-0 top-0 h-0.5 bg-primary" aria-hidden="true" />
                    )}
                    <div className="flex flex-1 flex-col p-5">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-[0.8125rem] font-medium text-foreground">{plan.name}</h3>
                        {isCurrentPlan ? (
                          <span className="text-[0.625rem] uppercase tracking-[0.08em] text-primary">Your plan</span>
                        ) : plan.highlighted ? (
                          <span className="text-[0.625rem] uppercase tracking-[0.08em] text-muted-foreground/70">Most picked</span>
                        ) : null}
                      </div>
                      <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">
                        {plan.price}
                        <span className="text-[0.8125rem] font-normal text-muted-foreground">/mo</span>
                      </p>
                      <p className="mt-1.5 text-[0.6875rem] leading-relaxed text-muted-foreground">
                        {plan.description}
                      </p>

                      <ul className="mt-4 flex-1 space-y-1.5">
                        {plan.features.map((feature, i) => (
                          <li key={i} className="flex items-start gap-2 text-[0.75rem] leading-relaxed text-foreground/85">
                            <Check className="mt-[0.1875rem] h-3 w-3 flex-shrink-0 text-primary" />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>

                      {isCurrentPlan ? (
                        <Button variant="outline" size="sm" className="mt-5 w-full" onClick={handleManageSubscription}>
                          Manage subscription
                        </Button>
                      ) : (
                        <Button
                          variant={plan.highlighted ? "default" : "outline"}
                          size="sm"
                          className="mt-5 w-full"
                          onClick={() => handleCheckout(plan.paymentLink)}
                        >
                          {subscription && subscription.plan !== plan.value ? 'Change plan' : 'Start 14-day trial'}
                        </Button>
                      )}
                    </div>
                  </Panel>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent value="lead-scoring" className="space-y-6">
            <LeadScoringTab />
          </TabsContent>

          <TabsContent value="payoff-bank" className="space-y-6">
            <PayoffBankTab />
          </TabsContent>

          <TabsContent value="campaign-briefs" className="space-y-6">
            <CampaignBriefsTab />
          </TabsContent>

          <TabsContent value="credits" className="space-y-6">
            <CreditsUsageTab />
            {usage && (
              <Panel>
                <PanelHeader title="Leads used" meta="Against the limit on your plan" />
                <PanelBody className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xl font-semibold tabular-nums text-foreground">{usage.leadsCount.toLocaleString()}</p>
                      <p className="text-sm text-muted-foreground">
                        of {usage.leadsLimit.toLocaleString()} leads used
                      </p>
                    </div>
                    <Badge variant={usage.percentageUsed > 90 ? 'destructive' : 'secondary'}>
                      {usage.percentageUsed.toFixed(1)}%
                    </Badge>
                  </div>
                  <Progress value={usage.percentageUsed} className="h-2" />
                  {usage.percentageUsed > 80 && (
                    <p className="text-sm text-amber-400">
                      You're approaching your leads limit. Consider upgrading your plan.
                    </p>
                  )}
                </PanelBody>
              </Panel>
            )}
          </TabsContent>

          <TabsContent value="notifications" className="space-y-6">
            <NotificationsTab />
          </TabsContent>


          {(isAdmin || subscription?.plan === 'agency') && (
            <TabsContent value="agency-admin" className="space-y-6">
              <AgencyAdminTab />
            </TabsContent>
          )}

          {(isAdmin || subscription?.plan === 'agency') && (
            <>
              <TabsContent value="agency-portal" className="space-y-6">
                <AgencyPortalTab />
              </TabsContent>

              <TabsContent value="white-label">
                <WhiteLabelTab />
              </TabsContent>
            </>
          )}

          {(isAdmin || ['starter', 'growth', 'pro', 'agency'].includes(subscription?.plan || '')) && (
            <>
              <TabsContent value="api-keys">
                <APIKeysTab />
              </TabsContent>

              <TabsContent value="webhooks">
                <WebhooksTab />
              </TabsContent>
            </>
          )}

          {(isAdmin || subscription?.plan === 'pro' || subscription?.plan === 'agency') && (
            <>
              <TabsContent value="activity">
                <TeamActivityTab />
              </TabsContent>
            </>
          )}
        </Tabs>
      </div>
    </DashboardLayout>
  );
};

export default Settings;
