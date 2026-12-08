import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Panel } from "@/components/dashboard/Panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Bot, Plus, Star, Trash2, Loader2, Lock, Wand2, Users } from "lucide-react";
import type { AgentConfig } from "@/pages/Agent";
import { AGENT_ROLES, roleLabel, agentToolLabel, type AgentRole } from "./AgentRoles";
import { leadOptionsFor, teamsAllowed } from "@/lib/agent-team";

interface AgentSwitcherProps {
  agents: AgentConfig[];
  activeAgentId: string | null;
  userId: string | null;
  maxBuilds: number; // -1 = unlimited
  loading?: boolean;
  onSelect: (id: string) => void;
  onChanged: () => void;
}

export function AgentSwitcher({
  agents,
  activeAgentId,
  userId,
  maxBuilds,
  loading,
  onSelect,
  onChanged,
}: AgentSwitcherProps) {
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<AgentRole>("lead_gen");
  const [creating, setCreating] = useState(false);
  const [description, setDescription] = useState("");
  const [building, setBuilding] = useState(false);
  const [draft, setDraft] = useState<Record<string, any> | null>(null);
  // Actions the description asked for that this plan tier does not include.
  const [planStripped, setPlanStripped] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AgentConfig | null>(null);

  const unlimited = maxBuilds === -1;
  const atLimit = !unlimited && agents.length >= maxBuilds;
  // Agent teams: on plans with more than one build, an agent can report to a
  // lead agent, which hands it work and gets its results back in its chat.
  const teams = teamsAllowed(maxBuilds);
  const nameOf = (id: string | null | undefined) =>
    agents.find((a) => a.id === id)?.agent_name || "Untitled agent";

  const handleReportsTo = async (agent: AgentConfig, leadId: string | null) => {
    setBusyId(agent.id);
    try {
      const { error } = await (supabase as any)
        .from("agent_configs")
        .update({ reports_to: leadId })
        .eq("id", agent.id);
      if (error) throw error;
      toast.success(
        leadId
          ? `${agent.agent_name || "Agent"} now reports to ${nameOf(leadId)}`
          : `${agent.agent_name || "Agent"} no longer reports to a lead`,
      );
      onChanged();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast.error(`Could not change the team: ${message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async () => {
    if (!userId) return;
    if (atLimit) return;
    setCreating(true);
    try {
      const { data, error } = await (supabase as any)
        .from("agent_configs")
        .insert({
          user_id: userId,
          agent_name: newName.trim() || `Agent ${agents.length + 1}`,
          role: newRole,
          is_primary: agents.length === 0,
          enabled: false,
        })
        .select("id")
        .single();
      if (error) throw error;
      toast.success("Agent created");
      setCreateOpen(false);
      setNewName("");
      setNewRole("lead_gen");
      setDescription("");
      setDraft(null);
      onChanged();
      if (data?.id) onSelect(data.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast.error(`Failed to create agent: ${message}`);
    } finally {
      setCreating(false);
    }
  };

  // Prompt-to-build: describe the agent in plain English and the model fills in
  // the whole config, including which tools it is allowed to use.
  const handleBuild = async () => {
    if (description.trim().length < 10) {
      toast.error("Describe the agent in a sentence or two first.");
      return;
    }
    setBuilding(true);
    setDraft(null);
    setPlanStripped([]);
    try {
      const { data, error } = await supabase.functions.invoke("build-agent", {
        body: { description: description.trim() },
      });
      if (error) throw error;
      if (!data?.success || !data?.config) {
        throw new Error(data?.error || "Could not build the agent");
      }
      setDraft(data.config);
      setPlanStripped(Array.isArray(data.removed_by_plan) ? data.removed_by_plan : []);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast.error(`Build failed: ${message}`);
    } finally {
      setBuilding(false);
    }
  };

  const handleCreateFromDraft = async () => {
    if (!userId || !draft || atLimit) return;
    setCreating(true);
    try {
      const { data, error } = await (supabase as any)
        .from("agent_configs")
        .insert({
          user_id: userId,
          is_primary: agents.length === 0,
          enabled: false,
          ...draft,
        })
        .select("id")
        .single();
      if (error) throw error;
      toast.success(`${draft.agent_name} created`);
      setCreateOpen(false);
      setDescription("");
      setDraft(null);
      onChanged();
      if (data?.id) onSelect(data.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast.error(`Failed to create agent: ${message}`);
    } finally {
      setCreating(false);
    }
  };

  const handleMakePrimary = async (agent: AgentConfig) => {
    if (!userId) return;
    setBusyId(agent.id);
    try {
      const { error: clearError } = await (supabase as any)
        .from("agent_configs")
        .update({ is_primary: false })
        .eq("user_id", userId)
        .eq("is_primary", true);
      if (clearError) throw clearError;
      const { error } = await (supabase as any)
        .from("agent_configs")
        .update({ is_primary: true })
        .eq("id", agent.id);
      if (error) throw error;
      toast.success(`${agent.agent_name ?? "Agent"} is now primary`);
      onChanged();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast.error(`Failed to set primary: ${message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    const agent = deleteTarget;
    if (!agent) return;
    setBusyId(agent.id);
    try {
      const { error } = await (supabase as any)
        .from("agent_configs")
        .delete()
        .eq("id", agent.id);
      if (error) throw error;
      toast.success("Agent deleted");
      setDeleteTarget(null);
      onChanged();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast.error(`Failed to delete: ${message}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Panel className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <p className="text-sm font-semibold">Your agents</p>
          <p className="text-xs text-muted-foreground">
            {unlimited
              ? `${agents.length} built — unlimited builds on your plan`
              : `${agents.length} of ${maxBuilds} agent build${
                  maxBuilds === 1 ? "" : "s"
                } used`}
            {" · "}
            each agent gets its own role, persona, ICP and limits
          </p>
          {teams && agents.length > 1 && (
            <p className="text-xs text-muted-foreground mt-1">
              Build a team: set agents to report to a lead. Chat with the lead and it
              hands work to them, then picks up their results.
            </p>
          )}
        </div>
        {atLimit ? (
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={() => navigate("/pricing")}
          >
            <Lock className="w-3.5 h-3.5" />
            Upgrade for more agents
          </Button>
        ) : (
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button size="sm" className="gap-2" disabled={!userId || loading}>
                <Plus className="w-4 h-4" />
                New agent
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[85vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Build a new agent</DialogTitle>
                <DialogDescription>
                  Pick one of the standard roles, or describe the agent you want
                  and it gets built for you.
                </DialogDescription>
              </DialogHeader>

              <Tabs defaultValue="role">
                <TabsList className="grid grid-cols-2">
                  <TabsTrigger value="role">Pick a role</TabsTrigger>
                  <TabsTrigger value="describe">Describe it</TabsTrigger>
                </TabsList>

                <TabsContent value="role" className="space-y-4 pt-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="new-agent-name">Agent name</Label>
                    <Input
                      id="new-agent-name"
                      placeholder='e.g. "Scout, EU lead gen"'
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-agent-role">Role</Label>
                    <Select
                      value={newRole}
                      onValueChange={(v) => setNewRole(v as AgentRole)}
                    >
                      <SelectTrigger id="new-agent-role">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {AGENT_ROLES.filter((r) => r.value !== "custom").map((r) => (
                          <SelectItem key={r.value} value={r.value}>
                            {r.label} — {r.description}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground">
                      An agent can only use the tools its role allows, in chat and
                      in autonomous runs.
                    </p>
                  </div>
                  <DialogFooter>
                    <Button onClick={handleCreate} disabled={creating} className="gap-2">
                      {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                      Create agent
                    </Button>
                  </DialogFooter>
                </TabsContent>

                <TabsContent value="describe" className="space-y-4 pt-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-description">
                      Describe the agent you want
                    </Label>
                    <Textarea
                      id="agent-description"
                      rows={5}
                      placeholder="e.g. A research agent for UK fintech ops leaders. It should source and enrich leads and write drafts for me to review, but never send or schedule anything itself."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Say what it should do and what it must never do. The
                      boundaries become real limits on its tools.
                    </p>
                  </div>

                  <Button
                    variant="secondary"
                    className="gap-2 w-full"
                    onClick={handleBuild}
                    disabled={building}
                  >
                    {building ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Wand2 className="w-4 h-4" />
                    )}
                    {building ? "Building…" : "Build it"}
                  </Button>

                  {draft && (
                    <div className="rounded-lg border border-border/60 bg-card/40 p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{draft.agent_name}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {roleLabel(draft.role)}
                        </Badge>
                      </div>
                      {draft.persona && (
                        <p className="text-xs text-muted-foreground">{draft.persona}</p>
                      )}
                      {draft.role_instructions && (
                        <p className="text-xs text-muted-foreground">
                          <span className="text-foreground">Boundaries: </span>
                          {draft.role_instructions}
                        </p>
                      )}
                      {Array.isArray(draft.allowed_tools) && draft.allowed_tools.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {draft.allowed_tools.map((tool: string) => (
                            <Badge key={tool} variant="outline" className="text-[10px]">
                              {agentToolLabel(tool)}
                            </Badge>
                          ))}
                        </div>
                      )}
                      {planStripped.length > 0 && (
                        <p className="text-[11px] text-amber-400">
                          Your plan does not include{" "}
                          {planStripped.map((t) => agentToolLabel(t)).join(", ")} — those
                          actions were left out of this build.{" "}
                          <button
                            type="button"
                            className="underline"
                            onClick={() => navigate("/pricing")}
                          >
                            Upgrade to unlock
                          </button>
                        </p>
                      )}
                      <p className="text-[11px] text-muted-foreground">
                        You can fine-tune everything on the Config tab after
                        creating it.
                      </p>
                    </div>
                  )}

                  <DialogFooter>
                    <Button
                      onClick={handleCreateFromDraft}
                      disabled={creating || !draft}
                      className="gap-2"
                    >
                      {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                      Create this agent
                    </Button>
                  </DialogFooter>
                </TabsContent>
              </Tabs>
            </DialogContent>
          </Dialog>
        )}
      </div>

      {agents.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No agents yet — create your first one to get started.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {agents.map((agent) => {
            const active = agent.id === activeAgentId;
            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => onSelect(agent.id)}
                className={`text-left rounded-lg border p-3 transition-colors ${
                  active
                    ? "border-primary/60 bg-primary/10"
                    : "border-border/60 bg-card/40 hover:border-border"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Bot
                    className={`w-4 h-4 flex-shrink-0 ${
                      active ? "text-primary" : "text-muted-foreground"
                    }`}
                  />
                  <span className="text-sm font-medium truncate">
                    {agent.agent_name || "Untitled agent"}
                  </span>
                  {agent.is_primary && (
                    <Badge
                      variant="outline"
                      className="ml-auto bg-primary/10 text-primary border-primary/30 text-[10px]"
                    >
                      Primary
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-2">
                  <Badge variant="outline" className="text-[10px]">
                    {roleLabel(agent.role)}
                  </Badge>
                  <span
                    className={`text-[11px] ${
                      agent.enabled ? "text-green-400" : "text-muted-foreground"
                    }`}
                  >
                    {agent.enabled ? "Active" : "Inactive"}
                  </span>
                  {teams && agents.some((a) => a.reports_to === agent.id) && (
                    <Badge
                      variant="outline"
                      className="ml-auto gap-1 text-[10px] bg-primary/10 text-primary border-primary/30"
                    >
                      <Users className="w-3 h-3" />
                      Lead of {agents.filter((a) => a.reports_to === agent.id).length}
                    </Badge>
                  )}
                </div>
                {teams && agents.length > 1 && (
                  <div
                    className="mt-2"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    {agents.some((a) => a.reports_to === agent.id) ? (
                      <p className="text-[11px] text-muted-foreground">
                        Leads {agents.filter((a) => a.reports_to === agent.id).map((a) => a.agent_name || "Untitled agent").join(", ")}
                      </p>
                    ) : (
                      <Select
                        value={agent.reports_to ?? "none"}
                        onValueChange={(v) => handleReportsTo(agent, v === "none" ? null : v)}
                        disabled={busyId === agent.id}
                      >
                        <SelectTrigger className="h-7 text-[11px]" aria-label="Reports to">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No lead (works on its own)</SelectItem>
                          {leadOptionsFor(agent, agents).map((lead) => (
                            <SelectItem key={lead.id} value={lead.id}>
                              Reports to {lead.agent_name || "Untitled agent"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )}
                <div className="flex items-center gap-1 mt-2">
                  {!agent.is_primary && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[11px] gap-1"
                        disabled={busyId === agent.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMakePrimary(agent);
                        }}
                      >
                        <Star className="w-3 h-3" />
                        Make primary
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                        disabled={busyId === agent.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(agent);
                        }}
                        aria-label="Delete agent"
                      >
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {deleteTarget?.agent_name || "this agent"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Its configuration is removed permanently. Leads, emails and
              activity history are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}
