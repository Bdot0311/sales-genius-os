import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Panel, PanelBody, PanelDescription, PanelHeader, PanelTitle } from "@/components/dashboard/Panel";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import { useSearchCredits } from "@/hooks/use-search-credits";
import { creditMeaning } from "@/lib/credit-copy";
import { PLAN_CONFIG, type PlanType } from "@/lib/stripe-config";
import { QuickBuyCreditsDialog } from "@/components/dashboard/QuickBuyCreditsDialog";
import { 
  Coins, 
  TrendingUp, 
  Calendar, 
  Clock, 
  ArrowDownCircle, 
  ArrowUpCircle,
  RefreshCw,
  Zap,
  History,
  ShoppingCart
} from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";

interface Transaction {
  id: string;
  type: string;
  amount: number;
  balance_after: number;
  description: string | null;
  created_at: string;
}

export const CreditsUsageTab = () => {
  const { credits, loading, fetchCredits, verifyTopUp } = useSearchCredits();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loadingTransactions, setLoadingTransactions] = useState(true);
  const [topupDialogOpen, setTopupDialogOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  // Handle topup verification from URL
  useEffect(() => {
    const topupSession = searchParams.get('topup_session');
    if (topupSession) {
      verifyTopUp(topupSession).then(() => {
        // Clear the session param from URL
        searchParams.delete('topup_session');
        setSearchParams(searchParams, { replace: true });
      });
    }
  }, [searchParams, setSearchParams, verifyTopUp]);

  // Fetch transactions
  const fetchTransactions = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data, error } = await supabase
        .from('search_transactions')
        .select('*')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;
      setTransactions(data || []);
    } catch (error) {
      console.error('Error fetching transactions:', error);
    } finally {
      setLoadingTransactions(false);
    }
  };

  useEffect(() => {
    fetchTransactions();
  }, []);

  // Set up realtime subscriptions
  useEffect(() => {
    let subscriptionChannel: ReturnType<typeof supabase.channel> | null = null;
    let transactionChannel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;

    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || cancelled) return;

      subscriptionChannel = supabase
        .channel(`credits-subscription-changes-${session.user.id}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'subscriptions',
            filter: `user_id=eq.${session.user.id}`,
          },
          () => {
            fetchCredits();
          }
        )
        .subscribe();

      transactionChannel = supabase
        .channel(`credits-transaction-changes-${session.user.id}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'search_transactions',
            filter: `user_id=eq.${session.user.id}`,
          },
          (payload) => {
            setTransactions(prev => [payload.new as Transaction, ...prev].slice(0, 50));
            fetchCredits();
          }
        )
        .subscribe();
    })();

    return () => {
      cancelled = true;
      if (subscriptionChannel) supabase.removeChannel(subscriptionChannel);
      if (transactionChannel) supabase.removeChannel(transactionChannel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!credits) {
    return (
      <Panel>
        <PanelBody className="py-8 text-center text-muted-foreground">
          No subscription data available
        </PanelBody>
      </Panel>
    );
  }

  const planConfig = PLAN_CONFIG[credits.plan as PlanType];
  const creditsUsedPercentage = credits.totalCredits > 0 
    ? ((credits.totalCredits - credits.remainingCredits) / credits.totalCredits) * 100 
    : 0;
  const dailyUsedPercentage = credits.dailySearchLimit > 0 
    ? (credits.dailySearchesUsed / credits.dailySearchLimit) * 100 
    : 0;

  const getResetTimeDisplay = () => {
    if (!credits.creditsResetAt) return 'End of billing period';
    const resetDate = new Date(credits.creditsResetAt);
    return formatDistanceToNow(resetDate, { addSuffix: true });
  };

  return (
    <div className="space-y-6">
      {/* Credits Overview Cards */}
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Credits Card */}
        <Panel>
          <PanelHeader className="pb-2">
            <PanelTitle className="font-medium flex items-center gap-2">
              <Coins className="h-4 w-4 text-primary" />
              Credits
            </PanelTitle>
          </PanelHeader>
          <PanelBody>
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="text-3xl font-bold">{credits.remainingCredits}</span>
                <span className="text-sm text-muted-foreground">
                  of {credits.totalCredits}
                </span>
              </div>
              <Progress value={100 - creditsUsedPercentage} className="h-2" />
              <p className="text-xs text-muted-foreground">{creditMeaning(credits.plan)}</p>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{credits.totalCredits - credits.remainingCredits} used</span>
                <span className="flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  Resets {getResetTimeDisplay()}
                </span>
              </div>
            </div>
          </PanelBody>
        </Panel>

        {/* Daily Searches Card */}
        <Panel>
          <PanelHeader className="pb-2">
            <PanelTitle className="font-medium flex items-center gap-2">
              <Clock className="h-4 w-4 text-primary" />
              Daily Searches
            </PanelTitle>
          </PanelHeader>
          <PanelBody>
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="text-3xl font-bold">
                  {credits.dailySearchLimit - credits.dailySearchesUsed}
                </span>
                <span className="text-sm text-muted-foreground">
                  of {credits.dailySearchLimit} remaining
                </span>
              </div>
              <Progress 
                value={100 - dailyUsedPercentage} 
                className={`h-2 ${dailyUsedPercentage > 80 ? '[&>div]:bg-amber-500' : ''}`} 
              />
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{credits.dailySearchesUsed} used today</span>
                <span>Resets at midnight</span>
              </div>
            </div>
          </PanelBody>
        </Panel>

        {/* Plan Info Card */}
        <Panel>
          <PanelHeader className="pb-2">
            <PanelTitle className="font-medium flex items-center gap-2">
              <Zap className="h-4 w-4 text-primary" />
              Current Plan
            </PanelTitle>
          </PanelHeader>
          <PanelBody>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-3xl font-bold capitalize">{credits.plan}</span>
                <Badge variant="secondary">${planConfig.monthlyPrice}/mo</Badge>
              </div>
              <div className="space-y-1 text-sm text-muted-foreground">
                <div className="flex justify-between">
                  <span>Base Credits</span>
                  <span>{credits.baseCredits}</span>
                </div>
              </div>
            </div>
          </PanelBody>
        </Panel>
      </div>

      {/* Plan Limits Summary */}
      <Panel>
        <PanelHeader>
          <PanelTitle className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5" />
            Plan Limits
          </PanelTitle>
          <PanelDescription>
            Your {credits.plan} plan includes the following search limits
          </PanelDescription>
        </PanelHeader>
        <PanelBody>
          <div className="grid md:grid-cols-3 gap-4">
            <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50">
              <div className="p-2 rounded-full bg-primary/10">
                <Coins className="h-4 w-4 text-primary" />
              </div>
              <div>
                <p className="font-medium">{planConfig.monthlyProspects}</p>
                <p className="text-xs text-muted-foreground">Prospect Credits</p>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50">
              <div className="p-2 rounded-full bg-primary/10">
                <Clock className="h-4 w-4 text-primary" />
              </div>
              <div>
                <p className="font-medium">{planConfig.dailyLimit}</p>
                <p className="text-xs text-muted-foreground">Daily Limit</p>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50">
              <div className="p-2 rounded-full bg-primary/10">
                <Zap className="h-4 w-4 text-primary" />
              </div>
              <div>
                <p className="font-medium capitalize">{planConfig.exportTier}</p>
                <p className="text-xs text-muted-foreground">Export Tier</p>
              </div>
            </div>
          </div>
        </PanelBody>
      </Panel>

      {/* Buy Credits CTA */}
      <Panel className="bg-gradient-to-r from-primary/5 to-primary/10 border-primary/20">
        <PanelBody className="py-6">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-center sm:text-left">
              <h3 className="font-semibold text-lg flex items-center gap-2 justify-center sm:justify-start">
                <ShoppingCart className="h-5 w-5 text-primary" />
                Need more credits?
              </h3>
              <p className="text-sm text-muted-foreground">
                Purchase one-time credit packs — no commitments, no plan changes.
              </p>
            </div>
            <Button onClick={() => setTopupDialogOpen(true)} className="gap-2">
              <Zap className="w-4 h-4" />
              Buy credits
            </Button>
          </div>
        </PanelBody>
      </Panel>

      {/* Transaction History */}
      <Panel>
        <PanelHeader>
          <div className="flex items-center justify-between">
            <div>
              <PanelTitle className="flex items-center gap-2">
                <History className="h-5 w-5" />
                Transaction History
              </PanelTitle>
              <PanelDescription>
                Recent credit usage and additions
              </PanelDescription>
            </div>
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => {
                setLoadingTransactions(true);
                fetchTransactions();
              }}
              disabled={loadingTransactions}
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${loadingTransactions ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </PanelHeader>
        <PanelBody>
          {loadingTransactions ? (
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : transactions.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <History className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p>No transactions yet</p>
              <p className="text-sm">Your search credit usage will appear here</p>
            </div>
          ) : (
            <ScrollArea className="h-[300px] pr-4">
              <div className="space-y-2">
                {transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between p-3 rounded-lg border bg-card hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      {tx.amount < 0 ? (
                        <div className="p-2 rounded-full bg-red-500/10">
                          <ArrowDownCircle className="h-4 w-4 text-red-500" />
                        </div>
                      ) : (
                        <div className="p-2 rounded-full bg-green-500/10">
                          <ArrowUpCircle className="h-4 w-4 text-green-500" />
                        </div>
                      )}
                      <div>
                        <p className="font-medium text-sm">
                          {tx.description || (tx.amount < 0 ? 'Credit Used' : 'Credits Added')}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {format(new Date(tx.created_at), 'MMM d, yyyy h:mm a')}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className={`font-medium ${tx.amount < 0 ? 'text-red-500' : 'text-green-500'}`}>
                        {tx.amount > 0 ? '+' : ''}{tx.amount}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Balance: {tx.balance_after}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>
          )}
        </PanelBody>
      </Panel>

      <QuickBuyCreditsDialog 
        open={topupDialogOpen} 
        onOpenChange={setTopupDialogOpen} 
      />
    </div>
  );
};
