import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  CHANNEL_LABEL,
  LINKEDIN_RISK_TERMS_VERSION,
  PROXY_COUNTRY_LABEL,
  STATUS_LABEL,
  proxyPriceLabel,
  qrImageSrc,
  type Channel,
  type ChannelConnection,
  type CloudWebhookInfo,
} from "@/lib/channels";
import { useChannelConnectionAction, useChannelConnections, useStartChannelConnect } from "@/hooks/use-channels";
import { CloudWebhookSteps, TemplateFields } from "./CloudApiSettingsDialog";

/**
 * Connecting one WhatsApp or LinkedIn account.
 *
 * The dialog starts the sign-in, then follows the connection row as the
 * gateway moves it along: a QR code or a pairing code for WhatsApp, a
 * verification code for LinkedIn, and finally "Connected". The password field
 * is sent once and cleared; nothing here keeps it.
 */
export function ConnectChannelDialog({
  channel,
  open,
  onOpenChange,
}: {
  channel: Channel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const start = useStartChannelConnect();
  const action = useChannelConnectionAction();
  const { data } = useChannelConnections(open);

  const [connectionId, setConnectionId] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);

  const [waMethod, setWaMethod] = useState<"qr" | "pairing_code" | "cloud_api">("qr");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [templateLang, setTemplateLang] = useState("");
  const [greetByName, setGreetByName] = useState(false);
  const [webhook, setWebhook] = useState<CloudWebhookInfo | null>(null);
  const [phone, setPhone] = useState("");
  const [liMethod, setLiMethod] = useState<"credentials" | "li_at">("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [liAt, setLiAt] = useState("");
  const [riskAccepted, setRiskAccepted] = useState(false);
  const [code, setCode] = useState("");
  const [managedProxy, setManagedProxy] = useState(false);
  const [proxyCountry, setProxyCountry] = useState("US");

  useEffect(() => {
    if (open) return;
    // Closing forgets everything typed, the password above all.
    setConnectionId(null); setPairingCode(null); setPhone(""); setEmail("");
    setPassword(""); setLiAt(""); setRiskAccepted(false); setCode("");
    setPhoneNumberId(""); setAccessToken(""); setAppSecret(""); setTemplateName(""); setTemplateLang("");
    setGreetByName(false); setWebhook(null); setManagedProxy(false); setProxyCountry("US");
  }, [open]);

  const conn: ChannelConnection | null = useMemo(
    () => (connectionId ? data?.connections.find((c) => c.id === connectionId) ?? null : null),
    [connectionId, data],
  );

  useEffect(() => {
    // A Business API number is active at once, but its webhook still has to
    // be pasted into Meta, so that view stays open until the owner closes it.
    if (conn?.status === "active" && !webhook) {
      toast.success(`${CHANNEL_LABEL[channel]} connected`);
      onOpenChange(false);
    }
  }, [conn?.status, channel, onOpenChange, webhook]);

  const proxyOffer = data?.managed_proxy?.available ? data.managed_proxy : null;
  const usesProxy = !(channel === "whatsapp" && waMethod === "cloud_api");
  const managed = proxyOffer && usesProxy && managedProxy ? { country_code: proxyCountry } : undefined;

  const limit = data?.limits?.[channel];
  const atLimit = !!limit && limit.used >= limit.limit;

  const begin = async () => {
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const res = channel === "whatsapp" && waMethod === "cloud_api"
        ? await start.mutateAsync({
            channel, sign_in_method: "cloud_api", timezone,
            cloud: {
              phone_number_id: phoneNumberId.trim(),
              access_token: accessToken.trim(),
              app_secret: appSecret.trim(),
              template_name: templateName.trim() || undefined,
              template_language: templateName.trim() ? templateLang.trim() || undefined : undefined,
              template_param: greetByName ? "first_name" : "none",
            },
          })
        : channel === "whatsapp"
        ? await start.mutateAsync({
            channel, sign_in_method: waMethod as "qr" | "pairing_code", timezone,
            phone_number: waMethod === "pairing_code" ? phone.trim() : undefined,
            managed_proxy: managed,
          })
        : await start.mutateAsync({
            channel, sign_in_method: liMethod, timezone,
            email: liMethod === "credentials" ? email.trim() : undefined,
            password: liMethod === "credentials" ? password : undefined,
            li_at: liMethod === "li_at" ? liAt.trim() : undefined,
            risk_accepted: riskAccepted,
            risk_terms_version: LINKEDIN_RISK_TERMS_VERSION,
            managed_proxy: managed,
          });
      setPassword("");
      setLiAt("");
      setAccessToken("");
      setAppSecret("");
      if (res.webhook) {
        setWebhook(res.webhook);
        toast.success("WhatsApp Business API connected");
      }
      setConnectionId(res.connection.id);
      setPairingCode(res.pairing_code ?? null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start the sign-in");
    }
  };

  const submitCode = async () => {
    if (!conn) return;
    try {
      await action.mutateAsync({ action: "submit_verification", connection_id: conn.id, code: code.trim() });
      setCode("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That code didn't go through");
    }
  };

  const canStart = channel === "whatsapp"
    ? waMethod === "qr"
      || (waMethod === "pairing_code" && phone.replace(/\D/g, "").length >= 7)
      || (waMethod === "cloud_api" && /^\d{5,30}$/.test(phoneNumberId.trim()) && accessToken.trim().length >= 20 && appSecret.trim().length >= 16)
    : riskAccepted && (liMethod === "credentials" ? !!email.trim() && !!password : liAt.trim().length >= 20);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Connect {CHANNEL_LABEL[channel]}</DialogTitle>
          <DialogDescription>
            {channel === "whatsapp"
              ? "Link the WhatsApp account you sell from. Only one-to-one chats with your leads come into Outreign."
              : "Link the LinkedIn account you sell from. Outreign sends invites, messages and profile views at a human pace."}
          </DialogDescription>
        </DialogHeader>

        {data && !data.gateway_configured ? (
          <p className="rounded-md border border-yellow-500/40 bg-yellow-500/5 p-3 text-xs text-muted-foreground">
            The service that runs WhatsApp and LinkedIn isn't set up on the server yet, so accounts can't connect.
          </p>
        ) : null}

        {webhook ? (
          <div className="space-y-3">
            <p className="text-sm font-medium">Connected. One last step in Meta.</p>
            <CloudWebhookSteps webhook={webhook} />
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : conn ? (
          <ProgressView
            conn={conn}
            pairingCode={pairingCode}
            code={code}
            setCode={setCode}
            submitting={action.isPending}
            onSubmitCode={submitCode}
          />
        ) : atLimit ? (
          <p className="text-sm text-muted-foreground">
            Your plan allows {limit!.limit} {CHANNEL_LABEL[channel]} account{limit!.limit === 1 ? "" : "s"}
            {limit!.limit === 0 ? ". Upgrade to Starter or above to connect one." : ", and that's in use. Disconnect one or upgrade to add another."}
          </p>
        ) : channel === "whatsapp" ? (
          <Tabs value={waMethod} onValueChange={(v) => setWaMethod(v as "qr" | "pairing_code" | "cloud_api")}>
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="qr">QR code</TabsTrigger>
              <TabsTrigger value="pairing_code">Pairing code</TabsTrigger>
              <TabsTrigger value="cloud_api">Business API</TabsTrigger>
            </TabsList>
            <TabsContent value="cloud_api" className="space-y-2 pt-2">
              <p className="text-xs text-muted-foreground">
                Meta's official WhatsApp Business API, with your own Meta app. No ban risk from automation, but Meta
                charges per conversation and new conversations need an approved template.
              </p>
              <Label htmlFor="wa-phone-id">Phone number ID</Label>
              <Input id="wa-phone-id" inputMode="numeric" autoComplete="off" placeholder="From WhatsApp Manager, API setup" value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value)} />
              <Label htmlFor="wa-token">Permanent access token</Label>
              <Input id="wa-token" type="password" autoComplete="off" placeholder="A system user token with whatsapp_business_messaging" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} />
              <Label htmlFor="wa-secret">App secret</Label>
              <Input id="wa-secret" type="password" autoComplete="off" placeholder="Meta app, App settings, Basic" value={appSecret} onChange={(e) => setAppSecret(e.target.value)} />
              <TemplateFields
                name={templateName} setName={setTemplateName}
                language={templateLang} setLanguage={setTemplateLang}
                greetByName={greetByName} setGreetByName={setGreetByName}
              />
              <p className="text-xs text-muted-foreground">The token and secret are stored encrypted and never shown again.</p>
            </TabsContent>
            <TabsContent value="qr" className="pt-2 text-xs text-muted-foreground">
              A QR code appears here next. Scan it from WhatsApp on your phone: Settings, Linked devices, Link a device.
            </TabsContent>
            <TabsContent value="pairing_code" className="space-y-2 pt-2">
              <Label htmlFor="wa-phone">Your WhatsApp number, with country code</Label>
              <Input id="wa-phone" inputMode="tel" placeholder="+1 555 010 2030" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <p className="text-xs text-muted-foreground">You'll get an 8-character code to type into WhatsApp under Linked devices, Link with phone number.</p>
            </TabsContent>
          </Tabs>
        ) : (
          <div className="space-y-3">
            <Tabs value={liMethod} onValueChange={(v) => setLiMethod(v as "credentials" | "li_at")}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="credentials">Email and password</TabsTrigger>
                <TabsTrigger value="li_at">li_at cookie</TabsTrigger>
              </TabsList>
              <TabsContent value="credentials" className="space-y-2 pt-2">
                <Label htmlFor="li-email">LinkedIn email</Label>
                <Input id="li-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
                <Label htmlFor="li-password">Password</Label>
                <Input id="li-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <p className="text-xs text-muted-foreground">Used once to sign in and never saved. LinkedIn may then ask for a code.</p>
              </TabsContent>
              <TabsContent value="li_at" className="space-y-2 pt-2">
                <Label htmlFor="li-at">li_at cookie value</Label>
                <Input id="li-at" type="password" autoComplete="off" value={liAt} onChange={(e) => setLiAt(e.target.value)} />
                <p className="text-xs text-muted-foreground">From a browser already signed in to LinkedIn. It's stored encrypted.</p>
              </TabsContent>
            </Tabs>
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <Checkbox checked={riskAccepted} onCheckedChange={(v) => setRiskAccepted(v === true)} className="mt-0.5" />
              <span>
                I understand LinkedIn doesn't allow automation tools, and LinkedIn may restrict or ban this account.
                Outreign keeps sends slow and within daily limits, but can't rule that out.
              </span>
            </label>
          </div>
        )}

        {!conn && !webhook && !atLimit && proxyOffer && usesProxy ? (
          <div className="space-y-2 rounded-md border border-border/60 p-3">
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={managedProxy} onCheckedChange={(v) => setManagedProxy(v === true)} className="mt-0.5" />
              <span>
                Add a managed proxy, {proxyPriceLabel(proxyOffer.monthly_cents)}
                <span className="block text-xs text-muted-foreground">
                  A dedicated address for this account, so {CHANNEL_LABEL[channel]} sees a normal sign-in instead of a
                  server. It's added to your plan's bill now and at each renewal, and stops at the next renewal after
                  you disconnect the account.
                </span>
              </span>
            </label>
            {managedProxy ? (
              <div className="space-y-1 pl-6">
                <Label htmlFor="proxy-country" className="text-xs">Proxy country (where you usually sign in)</Label>
                <Select value={proxyCountry} onValueChange={setProxyCountry}>
                  <SelectTrigger id="proxy-country" className="h-8"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {proxyOffer.countries.map((cc) => (
                      <SelectItem key={cc} value={cc}>{PROXY_COUNTRY_LABEL[cc] ?? cc}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
        ) : null}

        {!conn && !webhook && !atLimit ? (
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={begin} disabled={!canStart || start.isPending || data?.gateway_configured === false}>
              {start.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
              Connect
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ProgressView({
  conn, pairingCode, code, setCode, submitting, onSubmitCode,
}: {
  conn: ChannelConnection;
  pairingCode: string | null;
  code: string;
  setCode: (v: string) => void;
  submitting: boolean;
  onSubmitCode: () => void;
}) {
  const qr = qrImageSrc(conn.qr_payload);
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{STATUS_LABEL[conn.status]}</p>
      {conn.status_detail ? <p className="text-xs text-muted-foreground">{conn.status_detail}</p> : null}

      {conn.channel === "whatsapp" && pairingCode ? (
        <div className="rounded-md border border-border/60 p-3 text-center">
          <p className="text-xs text-muted-foreground">Type this code in WhatsApp under Linked devices, Link with phone number</p>
          <p className="mt-1 font-mono text-2xl tracking-[0.3em]">{pairingCode}</p>
        </div>
      ) : null}

      {conn.channel === "whatsapp" && conn.status === "awaiting_qr" && !pairingCode ? (
        qr ? (
          <div className="flex flex-col items-center gap-2">
            <img src={qr} alt="WhatsApp QR code" className="h-56 w-56 rounded bg-white p-2" />
            <p className="text-xs text-muted-foreground">In WhatsApp: Settings, Linked devices, Link a device. The code refreshes by itself.</p>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Getting a QR code…
          </p>
        )
      ) : null}

      {conn.status === "pending" ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Signing in. This can take up to a minute.
        </p>
      ) : null}

      {conn.status === "pending_verification" ? (
        conn.verification_kind === "app_approval" ? (
          <p className="text-xs text-muted-foreground">Approve the sign-in in the LinkedIn app on your phone. This updates by itself.</p>
        ) : conn.verification_kind === "captcha" ? (
          <p className="text-xs text-muted-foreground">
            LinkedIn wants a puzzle solved, which can't be done from here. Connect with the li_at cookie instead.
          </p>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="li-code">
              Code LinkedIn sent {conn.verification_kind === "sms_pin" ? "by text" : "by email"}
            </Label>
            <div className="flex gap-2">
              <Input id="li-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
              <Button onClick={onSubmitCode} disabled={code.trim().length < 4 || submitting}>
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Submit"}
              </Button>
            </div>
          </div>
        )
      ) : null}

      {["error", "restricted", "logged_out"].includes(conn.status) ? (
        <p className="text-xs text-destructive">The sign-in didn't finish. Close this and try again.</p>
      ) : null}
    </div>
  );
}
