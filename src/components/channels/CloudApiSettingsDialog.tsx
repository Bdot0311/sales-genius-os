import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { ChannelConnection, CloudWebhookInfo } from "@/lib/channels";
import { useChannelConnectionAction, useCloudWebhook } from "@/hooks/use-channels";

/** The two values the owner pastes into their Meta app, and where. */
export function CloudWebhookSteps({ webhook }: { webhook: CloudWebhookInfo }) {
  const copy = async (value: string, what: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${what} copied`);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        In your Meta app, open WhatsApp, then Configuration. Under Webhook, press Edit, paste these two values, press
        Verify and save, then subscribe to the <span className="font-medium text-foreground">messages</span> field.
        Replies reach Outreign only once this is done.
      </p>
      {([["Callback URL", webhook.url], ["Verify token", webhook.verify_token]] as const).map(([label, value]) => (
        <div key={label} className="space-y-1">
          <Label className="text-xs">{label}</Label>
          <div className="flex gap-2">
            <Input readOnly value={value} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <Button type="button" size="sm" variant="outline" onClick={() => copy(value, label)} title={`Copy ${label}`}>
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * A WhatsApp Business API number's settings: its webhook details, a new
 * access token or app secret, and the approved template used to start a
 * conversation outside Meta's 24-hour window. Secrets typed here are sent
 * once and cleared; the current ones are never shown.
 */
export function CloudApiSettingsDialog({
  conn,
  open,
  onOpenChange,
}: {
  conn: ChannelConnection;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const webhook = useCloudWebhook(conn.id, open);
  const act = useChannelConnectionAction();
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [templateLang, setTemplateLang] = useState("");
  const [greetByName, setGreetByName] = useState(false);

  useEffect(() => {
    if (open) return;
    setToken(""); setSecret(""); setTemplateName(""); setTemplateLang(""); setGreetByName(false);
  }, [open]);

  const save = async () => {
    try {
      await act.mutateAsync({
        action: "cloud_update",
        connection_id: conn.id,
        access_token: token.trim() || undefined,
        app_secret: secret.trim() || undefined,
        template_name: templateName.trim() || undefined,
        template_language: templateName.trim() ? templateLang.trim() || undefined : undefined,
        template_param: templateName.trim() ? (greetByName ? "first_name" : "none") : undefined,
      });
      toast.success("Saved");
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't save");
    }
  };

  const changed = !!(token.trim() || secret.trim() || templateName.trim());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{conn.display_name || "WhatsApp Business API"}</DialogTitle>
          <DialogDescription>Connected through Meta's official WhatsApp Business API.</DialogDescription>
        </DialogHeader>

        {webhook.data ? (
          <CloudWebhookSteps webhook={webhook.data} />
        ) : webhook.isLoading ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading the webhook details…</p>
        ) : (
          <p className="text-xs text-destructive">{webhook.error instanceof Error ? webhook.error.message : "The webhook details couldn't load"}</p>
        )}

        <div className="space-y-2 border-t border-border/40 pt-3">
          <p className="text-xs font-medium">Change details (leave blank to keep)</p>
          <Label htmlFor="cloud-new-token" className="text-xs">New permanent access token</Label>
          <Input id="cloud-new-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
          <Label htmlFor="cloud-new-secret" className="text-xs">New app secret</Label>
          <Input id="cloud-new-secret" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
          <TemplateFields
            name={templateName} setName={setTemplateName}
            language={templateLang} setLanguage={setTemplateLang}
            greetByName={greetByName} setGreetByName={setGreetByName}
          />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button onClick={save} disabled={!changed || act.isPending}>
            {act.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TemplateFields({
  name, setName, language, setLanguage, greetByName, setGreetByName,
}: {
  name: string; setName: (v: string) => void;
  language: string; setLanguage: (v: string) => void;
  greetByName: boolean; setGreetByName: (v: boolean) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor="cloud-template" className="text-xs">Approved template for first messages (optional)</Label>
      <div className="flex gap-2">
        <Input id="cloud-template" placeholder="intro_message" value={name} onChange={(e) => setName(e.target.value)} />
        <Input aria-label="Template language" placeholder="en_US" className="w-24" value={language} onChange={(e) => setLanguage(e.target.value)} />
      </div>
      <label className="flex items-start gap-2 text-xs text-muted-foreground">
        <Checkbox checked={greetByName} onCheckedChange={(v) => setGreetByName(v === true)} className="mt-0.5" />
        <span>The template has one variable, {"{{1}}"}, for the lead's first name</span>
      </label>
      <p className="text-xs text-muted-foreground">
        Meta allows a free message only within 24 hours of the lead's last message. Outside that, Outreign sends this
        template instead. Without one, sequence messages to people who haven't written to you fail with a clear note.
      </p>
    </div>
  );
}
