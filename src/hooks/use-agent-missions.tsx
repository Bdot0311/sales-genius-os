import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/** True when the agentMissions kill switch is on. Every plan has missions; the plan's caps apply per run. */
export function useAgentMissions() {
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    supabase.rpc("agent_missions_enabled").then(({ data, error }) => {
      if (!active) return;
      setEnabled(data === true && !error);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  return { enabled, loading };
}
