/** Query value for the AI Agent bulk-runs tab. */
export const BULK_RUNS_TAB = "bulk-runs";

/**
 * `background` was this tab's query value before the label became Bulk runs.
 * Both still open it, so a saved link does not land on an empty tab.
 */
export const resolveAgentTab = (requested: string | null): string =>
  requested === "background" || requested === BULK_RUNS_TAB
    ? BULK_RUNS_TAB
    : (requested ?? "overview");
