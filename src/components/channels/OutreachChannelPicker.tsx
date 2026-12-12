import { Linkedin, Mail, MessageCircle } from "lucide-react";
import { useChannelConnections } from "@/hooks/use-channels";
import {
  OUTREACH_CHANNELS,
  OUTREACH_CHANNEL_LABEL,
  channelsMissingAccount,
  toggleOutreachChannel,
  type OutreachChannel,
} from "@/lib/outreach-channels";
import { cn } from "@/lib/utils";

/**
 * Email, LinkedIn and WhatsApp as toggles. `multiple` lets a sequence mix
 * them; a single draft picks one. A channel with no connected account can
 * still be picked (the draft is written either way) and says where to
 * connect it.
 */
export function OutreachChannelPicker({
  value,
  onChange,
  multiple = true,
  className,
}: {
  value: OutreachChannel[];
  onChange: (next: OutreachChannel[]) => void;
  multiple?: boolean;
  className?: string;
}) {
  const accounts = useChannelConnections();
  const missing = channelsMissingAccount(value, accounts.data?.connections ?? []);
  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap gap-2" role={multiple ? "group" : "radiogroup"}>
        {OUTREACH_CHANNELS.map((channel) => {
          const on = value.includes(channel);
          return (
            <button
              key={channel}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(multiple ? toggleOutreachChannel(value, channel) : [channel])}
              className={cn(
                "flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm transition-colors",
                on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {channel === "email" ? <Mail className="h-4 w-4" /> : channel === "linkedin" ? (
                <Linkedin className="h-4 w-4" />
              ) : (
                <MessageCircle className="h-4 w-4" />
              )}
              {OUTREACH_CHANNEL_LABEL[channel]}
            </button>
          );
        })}
      </div>
      {missing.length > 0 && !accounts.isLoading ? (
        <p className="text-xs text-muted-foreground">
          No {missing.map((c) => OUTREACH_CHANNEL_LABEL[c]).join(" or ")} account is connected yet. The copy is
          written either way; connect one in Integrations before it sends.
        </p>
      ) : null}
    </div>
  );
}
