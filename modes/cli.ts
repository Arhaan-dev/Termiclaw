import { select, isCancel } from "@clack/prompts"
import { runAgentMode } from "./agent/orchestrator"
import { runAskMode } from "./ask/orchestrator"
import { runPlanMode } from "./plan/orchestrator"

export async function runCliMode() {
    while (true) {
        const mode = await select({
            message: "Choose CLI sub-mode",
            options: [
                { value: "agent", label: "Agent mode" },
                { value: "ask", label: "Ask mode" },
                { value: "plan", label: "Plan mode" },
                { value: "back", label: 'Back' }
            ]
        })

        if (isCancel(mode) || mode === "back") {
            return;
        }

        switch (mode) {
            case "agent":
                await runAgentMode()
                break
            case "ask":
                await runAskMode()
                break
            case "plan":
                await runPlanMode()
                break
        }
    }
}
