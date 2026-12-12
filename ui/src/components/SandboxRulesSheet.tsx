import { useEffect, useRef } from "react";
import type { ConfinementVerdict, SandboxGrantSet } from "@pi-outpost/shared";
import { confinementDescription, grantsDescription } from "./ConfinementLock";
import { SandboxRulesPanel, type SandboxRulesPanelProps } from "./SandboxRulesPanel";
import { Sheet } from "./Sheet";

/**
 * The shell's lock on a phone: what the check found, which the wider layouts say in the lock's
 * tooltip, then the project's rules and refusals, which they open in a dropdown.
 */
export function SandboxRulesSheet({ verdict, grants, onGetRules, onClose, ...panel }: Omit<SandboxRulesPanelProps, "fill"> & { verdict: ConfinementVerdict; grants?: SandboxGrantSet; onGetRules: () => void; onClose: () => void }) {
  // A fresh callback each render: held in a ref, so a render alone never sends another request.
  const getRules = useRef(onGetRules);
  getRules.current = onGetRules;
  const missing = panel.state === null;
  useEffect(() => {
    if (missing) getRules.current();
  }, [missing]);
  const lines = [confinementDescription(verdict, "shell"), ...(grants ? grantsDescription(grants) : [])];
  return (
    <Sheet title="The agent's shell" onClose={onClose}>
      <p data-testid="confinement-details" className="whitespace-pre-line break-words border-b border-zinc-200 px-4 py-3 text-sm text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
        {lines.join("\n")}
      </p>
      <SandboxRulesPanel {...panel} fill />
    </Sheet>
  );
}
