import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSequences, useSequenceSteps, Sequence, SequenceStep } from "@/hooks/use-sequences";
import { usePlanFeatures } from "@/hooks/use-plan-features";
import { cheapestPlanRaising } from "@/lib/plan-features";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { stepTypeFor } from "../../../supabase/functions/_shared/sequence-steps.ts";
import { Panel, PanelBody, PanelDescription, PanelHeader, PanelTitle } from "@/components/dashboard/Panel";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { SequenceStepCard } from "./SequenceStepCard";
import { Switch } from "@/components/ui/switch";
import {
  STEP_CHANNELS,
  STEP_CHANNEL_LABEL,
  accountChannelFor,
  maxLengthFor,
  stepChannelOf,
  stepFormProblem,
  type StepChannel,
  type StepChannelConfig,
} from "@/lib/channels";
import { useChannelConnections } from "@/hooks/use-channels";
import { LeadEngagementBadge } from "./LeadEngagementBadge";
import { UpgradePrompt } from "@/components/dashboard/UpgradePrompt";
import {
  ArrowLeft,
  Plus,
  Play,
  Pause,
  Settings,
  Users,
  BarChart3,
  Save,
  Info,
  AlertTriangle,
  Lightbulb,
} from "lucide-react";
import { OUTBOUND_KB } from "@/lib/outbound-kb";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export function SequenceBuilder() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { updateSequence } = useSequences();
  const { steps, createStep, updateStep, deleteStep, isLoading: stepsLoading } = useSequenceSteps(id);
  const { features, isAdmin, currentPlan } = usePlanFeatures();
  
  const [isAddStepOpen, setIsAddStepOpen] = useState(false);
  const [editingStep, setEditingStep] = useState<SequenceStep | null>(null);
  
  // Form state for new/edit step
  const [stepForm, setStepForm] = useState<{
    delay_days: number;
    delay_hours: number;
    subject_template: string;
    body_template: string;
    trigger_condition: string;
    channel: StepChannel;
    channel_config: StepChannelConfig;
  }>({
    delay_days: 1,
    delay_hours: 0,
    subject_template: "",
    body_template: "",
    trigger_condition: "on_enroll",
    channel: "email",
    channel_config: {},
  });
  const { data: channelAccounts } = useChannelConnections();
  const stepProblem = stepFormProblem(stepForm);
  const neededAccount = accountChannelFor(stepForm.channel);
  const missingAccount = !!neededAccount && !!channelAccounts &&
    !channelAccounts.connections.some((c) => c.channel === neededAccount && c.status !== "disconnected");

  // If the user picked a template on the previous screen, materialize those
  // steps into the DB once — otherwise selecting a template produced an empty
  // sequence and the user had to rebuild it by hand.
  useEffect(() => {
    if (!id || stepsLoading) return;
    const key = `sequence_template_${id}`;
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    if (steps.length > 0) {
      sessionStorage.removeItem(key);
      return;
    }
    sessionStorage.removeItem(key);
    (async () => {
      try {
        const tplSteps = JSON.parse(raw) as Array<{
          delay_days: number;
          delay_hours: number;
          subject_template: string;
          body_template: string;
          trigger_condition: string;
        }>;
        for (let i = 0; i < tplSteps.length; i++) {
          const s = tplSteps[i];
          await createStep.mutateAsync({
            sequence_id: id,
            step_number: i + 1,
            delay_days: s.delay_days,
            delay_hours: s.delay_hours,
            subject_template: s.subject_template,
            body_template: s.body_template,
            // 'email' was rejected by sequence_steps_step_type_check on every
            // insert: the column records the step's role, not its channel.
            step_type: stepTypeFor(i + 1),
            trigger_condition: s.trigger_condition,
            is_active: true,
          });
        }
      } catch (e) {
        console.error('Failed to apply sequence template:', e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, stepsLoading]);

  // Fetch sequence details
  const { data: sequence, isLoading: sequenceLoading } = useQuery({
    queryKey: ['sequence', id],
    queryFn: async () => {
      if (!id) return null;
      const { data, error } = await supabase
        .from('email_sequences')
        .select('*')
        .eq('id', id)
        .single();
      
      if (error) throw error;
      return data as Sequence;
    },
    enabled: !!id,
  });

  const maxSteps = features.stepsPerSequence;
  const isUnlimited = maxSteps === -1 || isAdmin;
  const canAddMoreSteps = isUnlimited || steps.length < maxSteps;
  const sequenceType: string = features.sequenceType === 'none' ? 'basic' : features.sequenceType;

  const triggerConditions = [
    { value: 'on_enroll', label: 'When enrolled', tier: 'basic' },
    { value: 'on_delay', label: 'After delay', tier: 'basic' },
    { value: 'on_open', label: 'When email opened', tier: 'behavioral' },
    { value: 'on_click', label: 'When link clicked', tier: 'behavioral' },
    { value: 'on_no_response', label: 'No response after delay', tier: 'behavioral' },
    { value: 'on_silence', label: 'Lead gone silent', tier: 'behavioral' },
    { value: 'on_custom', label: 'Custom trigger', tier: 'custom' },
  ];

  const availableTriggers = triggerConditions.filter(t => {
    if (sequenceType === 'custom') return true;
    if (sequenceType === 'behavioral') return t.tier !== 'custom';
    return t.tier === 'basic';
  });

  const handleAddStep = async () => {
    if (!id) return;
    
    await createStep.mutateAsync({
      sequence_id: id,
      step_number: steps.length + 1,
      delay_days: stepForm.delay_days,
      delay_hours: stepForm.delay_hours,
      subject_template: stepForm.channel === "email" || (stepForm.channel !== "linkedin_profile_view" && stepForm.channel_config.fallback_channel === "email") ? stepForm.subject_template : "",
      body_template: stepForm.channel === "linkedin_profile_view" ? "" : stepForm.body_template,
      step_type: stepTypeFor(steps.length + 1),
      trigger_condition: stepForm.trigger_condition,
      is_active: true,
      channel: stepForm.channel,
      channel_config: stepForm.channel === "email" ? {} : stepForm.channel_config,
    });
    
    resetStepForm();
    setIsAddStepOpen(false);
  };

  const handleUpdateStep = async () => {
    if (!editingStep) return;
    
    await updateStep.mutateAsync({
      id: editingStep.id,
      delay_days: stepForm.delay_days,
      delay_hours: stepForm.delay_hours,
      subject_template: stepForm.channel === "email" || (stepForm.channel !== "linkedin_profile_view" && stepForm.channel_config.fallback_channel === "email") ? stepForm.subject_template : "",
      body_template: stepForm.channel === "linkedin_profile_view" ? "" : stepForm.body_template,
      trigger_condition: stepForm.trigger_condition,
      channel: stepForm.channel,
      channel_config: stepForm.channel === "email" ? {} : stepForm.channel_config,
    });
    
    resetStepForm();
    setEditingStep(null);
  };

  const handleEditStep = (step: SequenceStep) => {
    setStepForm({
      delay_days: step.delay_days,
      delay_hours: step.delay_hours,
      subject_template: step.subject_template,
      body_template: step.body_template,
      trigger_condition: step.trigger_condition,
      channel: stepChannelOf(step),
      channel_config: (step.channel_config ?? {}) as StepChannelConfig,
    });
    setEditingStep(step);
  };

  const handleDeleteStep = async (stepId: string) => {
    await deleteStep.mutateAsync(stepId);
  };

  const handleToggleSequenceStatus = async () => {
    if (!sequence) return;
    await updateSequence.mutateAsync({
      id: sequence.id,
      status: sequence.status === 'active' ? 'paused' : 'active',
    });
  };

  const resetStepForm = () => {
    // Pre-populate delay with recommended cadence day for the next step
    const nextStepIndex = editingStep
      ? steps.findIndex(s => s.id === editingStep.id)
      : steps.length;
    const cadence = OUTBOUND_KB.sequenceRules.cadenceDays;
    const suggestedDelay = nextStepIndex < cadence.length
      ? (nextStepIndex === 0 ? 0 : cadence[nextStepIndex] - (cadence[nextStepIndex - 1] || 0))
      : 7;

    setStepForm({
      delay_days: suggestedDelay,
      delay_hours: 0,
      subject_template: "",
      body_template: "",
      trigger_condition: "on_enroll",
      channel: "email",
      channel_config: {},
    });
  };

  if (sequenceLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-64" />
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      </div>
    );
  }

  if (!sequence) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">Sequence not found</p>
        <Button variant="link" onClick={() => navigate('/dashboard/sequences')}>
          Back to Sequences
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => navigate('/dashboard/sequences')}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold">{sequence.name}</h1>
            <p className="text-muted-foreground">{sequence.description || 'No description'}</p>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          <Badge 
            variant="outline" 
            className={
              sequence.status === 'active' 
                ? 'bg-green-500/10 text-green-500' 
                : sequence.status === 'paused'
                ? 'bg-yellow-500/10 text-yellow-500'
                : ''
            }
          >
            {sequence.status}
          </Badge>
          
          <Button variant="outline" onClick={handleToggleSequenceStatus}>
            {sequence.status === 'active' ? (
              <>
                <Pause className="w-4 h-4 mr-2" />
                Pause
              </>
            ) : (
              <>
                <Play className="w-4 h-4 mr-2" />
                Activate
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid gap-4 md:grid-cols-4">
        <Panel>
          <PanelHeader className="pb-2">
            <PanelDescription>Total Enrolled</PanelDescription>
            <PanelTitle className="text-2xl">{sequence.total_enrollments || 0}</PanelTitle>
          </PanelHeader>
        </Panel>
        <Panel>
          <PanelHeader className="pb-2">
            <PanelDescription>Completed</PanelDescription>
            <PanelTitle className="text-2xl">{sequence.total_completed || 0}</PanelTitle>
          </PanelHeader>
        </Panel>
        <Panel>
          <PanelHeader className="pb-2">
            <PanelDescription>Steps</PanelDescription>
            <PanelTitle className="text-2xl">{steps.length}/{isUnlimited ? '∞' : maxSteps}</PanelTitle>
          </PanelHeader>
        </Panel>
        <Panel>
          <PanelHeader className="pb-2">
            <PanelDescription>Sequence Type</PanelDescription>
            <PanelTitle className="text-2xl capitalize">{sequenceType}</PanelTitle>
          </PanelHeader>
        </Panel>
      </div>

      {/* Upgrade prompt if at step limit */}
      {!canAddMoreSteps && (
        <UpgradePrompt
          feature={maxSteps === 0 ? "Sequence Steps" : "More Sequence Steps"}
          requiredPlan={cheapestPlanRaising(currentPlan, "stepsPerSequence") ?? "pro"}
        />
      )}

      {/* KB Guidance Banners */}
      {steps.length > 0 && steps.length < OUTBOUND_KB.sequenceRules.minTouches && (
        <Alert className="border-yellow-500/30 bg-yellow-500/5">
          <AlertTriangle className="w-4 h-4 text-yellow-500" />
          <AlertDescription className="text-sm">
            <span className="font-medium">Add {OUTBOUND_KB.sequenceRules.minTouches - steps.length} more step{OUTBOUND_KB.sequenceRules.minTouches - steps.length !== 1 ? "s" : ""}.</span>{" "}
            This product does not have a measured reply rate for short sequences. The recommendation is to keep going past {steps.length} so a single unanswered note is not the whole attempt.
          </AlertDescription>
        </Alert>
      )}

      {steps.length > OUTBOUND_KB.sequenceRules.maxTouches && (
        <Alert className="border-red-500/30 bg-red-500/5">
          <AlertTriangle className="w-4 h-4 text-red-500" />
          <AlertDescription className="text-sm">
            <span className="font-medium">Over the recommended maximum of {OUTBOUND_KB.sequenceRules.maxTouches} steps.</span>{" "}
            Beyond {OUTBOUND_KB.sequenceRules.maxTouches} follow-ups, spam complaint rates rise noticeably.
          </AlertDescription>
        </Alert>
      )}

      {steps.length >= 5 && (() => {
        const lastBody = (steps[steps.length - 1]?.body_template || "").toLowerCase();
        const isBreakup = lastBody.includes("closing the loop") || lastBody.includes("won't follow up") || lastBody.includes("assume timing") || lastBody.includes("last time");
        if (isBreakup) return null;
        return (
          <Alert className="border-[#9263E9]/30 bg-[#9263E9]/5">
            <Lightbulb className="w-4 h-4 text-[#9263E9]" />
            <AlertDescription className="text-sm">
              <span className="font-medium">Consider a breakup email for your last step.</span>{" "}
              "I've reached out a few times and will assume timing isn't right — happy to reconnect if that changes."
              Breakup emails consistently generate replies from prospects who appreciated the outreach.
            </AlertDescription>
          </Alert>
        );
      })()}

      {/* Steps Timeline */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">Sequence Steps</h2>
          <div className="flex items-center gap-2">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
                    <Info className="w-4 h-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  <p className="font-medium mb-1">Recommended cadence</p>
                  <p className="text-xs text-muted-foreground">Day 0 → Day 3 → Day 7 → Day 12 → Day 18</p>
                  <p className="text-xs text-muted-foreground mt-1">Best days: Tue / Wed / Thu · Best times: 7–9 AM or 2–4 PM prospect's timezone</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <Button
              onClick={() => setIsAddStepOpen(true)}
              disabled={!canAddMoreSteps}
            >
              <Plus className="w-4 h-4 mr-2" />
              Add Step
            </Button>
          </div>
        </div>

        {steps.length === 0 ? (
          <Panel className="border-dashed">
            <PanelBody className="flex flex-col items-center justify-center py-12">
              <p className="text-muted-foreground mb-4">No steps yet. Add your first step to get started.</p>
              <Button onClick={() => setIsAddStepOpen(true)}>
                <Plus className="w-4 h-4 mr-2" />
                Add First Step
              </Button>
            </PanelBody>
          </Panel>
        ) : (
          <div className="space-y-4">
            {steps.map((step, index) => (
              <SequenceStepCard
                key={step.id}
                step={step}
                stepNumber={index + 1}
                isLast={index === steps.length - 1}
                onEdit={() => handleEditStep(step)}
                onDelete={() => handleDeleteStep(step.id)}
                onBranchChange={(stepId, branchConfig) => {
                  updateStep.mutate({ id: stepId, branch_config: branchConfig } as any);
                }}
                sequenceType={sequenceType as 'basic' | 'behavioral' | 'custom'}
              />
            ))}
          </div>
        )}
      </div>

      {/* Add/Edit Step Dialog */}
      <Dialog 
        open={isAddStepOpen || !!editingStep} 
        onOpenChange={(open) => {
          if (!open) {
            setIsAddStepOpen(false);
            setEditingStep(null);
            resetStepForm();
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingStep ? 'Edit Step' : 'Add New Step'}</DialogTitle>
            <DialogDescription>
              Configure when and what to send in this step.
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-6 py-4">
            {/* Channel. Email stays the default; the others send from the
                WhatsApp or LinkedIn account connected on Deliverability, to
                the phone number or LinkedIn URL the lead already has. */}
            <div className="space-y-2">
              <Label>Channel</Label>
              <Select
                value={stepForm.channel}
                onValueChange={(value) => setStepForm(prev => ({ ...prev, channel: value as StepChannel }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STEP_CHANNELS.map((c) => (
                    <SelectItem key={c} value={c}>{STEP_CHANNEL_LABEL[c]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {missingAccount ? (
                <p className="text-xs text-yellow-500">
                  No {neededAccount === "whatsapp" ? "WhatsApp" : "LinkedIn"} account is connected yet. Connect one on Deliverability, or this step is skipped when it comes due.
                </p>
              ) : null}
              {stepForm.channel === "whatsapp" ? (
                <p className="text-xs text-muted-foreground">
                  Only sends to leads with WhatsApp consent recorded on the lead.
                </p>
              ) : null}
              {stepForm.channel !== "email" && stepForm.channel !== "linkedin_profile_view" ? (
                <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span>If this step can't reach the lead, send an email instead</span>
                  <Switch
                    checked={stepForm.channel_config.fallback_channel === "email"}
                    onCheckedChange={(v) => setStepForm(prev => ({
                      ...prev,
                      channel_config: { ...prev.channel_config, fallback_channel: v ? "email" : undefined },
                    }))}
                  />
                </label>
              ) : null}
            </div>

            {/* Trigger Condition */}
            <div className="space-y-2">
              <Label>Trigger Condition</Label>
              <Select
                value={stepForm.trigger_condition}
                onValueChange={(value) => setStepForm(prev => ({ ...prev, trigger_condition: value }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {availableTriggers.map((trigger) => (
                    <SelectItem key={trigger.value} value={trigger.value}>
                      {trigger.label}
                      {trigger.tier !== 'basic' && (
                        <Badge variant="outline" className="ml-2 text-xs">
                          {trigger.tier === 'behavioral' ? 'Growth' : 'Pro'}
                        </Badge>
                      )}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Delay */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Delay (Days)</Label>
                <Input
                  type="number"
                  min="0"
                  value={stepForm.delay_days}
                  onChange={(e) => setStepForm(prev => ({ ...prev, delay_days: parseInt(e.target.value) || 0 }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Delay (Hours)</Label>
                <Input
                  type="number"
                  min="0"
                  max="23"
                  value={stepForm.delay_hours}
                  onChange={(e) => setStepForm(prev => ({ ...prev, delay_hours: parseInt(e.target.value) || 0 }))}
                />
              </div>
            </div>

            {/* Subject */}
            {stepForm.channel === "email" || (stepForm.channel !== "linkedin_profile_view" && stepForm.channel_config.fallback_channel === "email") ? (
            <div className="space-y-2">
              <Label>Email Subject</Label>
              <Input
                placeholder="e.g., Quick follow-up on {{company_name}}"
                value={stepForm.subject_template}
                onChange={(e) => setStepForm(prev => ({ ...prev, subject_template: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">
                Use {"{{variable}}"} for personalization: contact_name, company_name, job_title
              </p>
              {(() => {
                const thisStepNum = editingStep
                  ? steps.findIndex(s => s.id === editingStep.id) + 1
                  : steps.length + 1;
                if (thisStepNum === 2) {
                  return (
                    <p className="text-xs text-[#9263E9] flex items-center gap-1">
                      <Info className="w-3 h-3" />
                      Email 2: Use "Re: [original subject]" for continuity — it improves open rate.
                    </p>
                  );
                }
                if (thisStepNum >= 3) {
                  return (
                    <p className="text-xs text-[#9263E9] flex items-center gap-1">
                      <Info className="w-3 h-3" />
                      Email {thisStepNum}: Use a fresh subject line (not Re:) — thread fatigue hurts opens.
                    </p>
                  );
                }
                return null;
              })()}
              {stepForm.channel !== "email" ? (
                <p className="text-xs text-muted-foreground">Used only for the fallback email.</p>
              ) : null}
            </div>
            ) : null}

            {/* Body */}
            {stepForm.channel === "linkedin_profile_view" ? (
              <p className="text-sm text-muted-foreground">
                Views the lead's LinkedIn profile. Nothing is written, so there's no message to set.
              </p>
            ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>
                  {stepForm.channel === "email" ? "Email Body"
                    : stepForm.channel === "linkedin_connect" ? "Invite note"
                    : "Message"}
                </Label>
                {stepForm.channel !== "email" ? (
                  <span className={`text-xs tabular-nums ${stepForm.body_template.length > maxLengthFor(stepForm.channel) ? "text-destructive" : "text-muted-foreground"}`}>
                    {stepForm.body_template.length}/{maxLengthFor(stepForm.channel)}
                  </span>
                ) : null}
              </div>
              {stepForm.channel === "linkedin_connect" ? (
                <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span>Send the invite without a note</span>
                  <Switch
                    checked={stepForm.channel_config.send_without_note === true}
                    onCheckedChange={(v) => setStepForm(prev => ({
                      ...prev,
                      channel_config: { ...prev.channel_config, send_without_note: v || undefined },
                    }))}
                  />
                </label>
              ) : null}
              {!(stepForm.channel === "linkedin_connect" && stepForm.channel_config.send_without_note) ? (
                <Textarea
                  placeholder={stepForm.channel === "email" ? "Write your email content here..." : "Hi {{first_name}}, ..."}
                  className={stepForm.channel === "email" ? "min-h-[200px]" : "min-h-[120px]"}
                  value={stepForm.body_template}
                  onChange={(e) => setStepForm(prev => ({ ...prev, body_template: e.target.value }))}
                />
              ) : null}
              {stepForm.channel !== "email" ? (
                <p className="text-xs text-muted-foreground">
                  Use {"{{variable}}"} for personalization, as in email.
                </p>
              ) : null}
            </div>
            )}
            {stepProblem && (stepForm.body_template || stepForm.subject_template) ? (
              <p className="text-xs text-destructive">{stepProblem}</p>
            ) : null}
          </div>
          
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => {
                setIsAddStepOpen(false);
                setEditingStep(null);
                resetStepForm();
              }}
            >
              Cancel
            </Button>
            <Button 
              onClick={editingStep ? handleUpdateStep : handleAddStep}
              disabled={!!stepProblem}
            >
              <Save className="w-4 h-4 mr-2" />
              {editingStep ? 'Save Changes' : 'Add Step'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
