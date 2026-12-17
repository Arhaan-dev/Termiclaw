import chalk from "chalk";
import { confirm, isCancel } from "@clack/prompts"
import { ToolLoopAgent, stepCountIs } from "ai";
import { getAgentModel } from "../../ai";
import { ActionTracker } from "../agent/action-tracker";
import { ToolExecutor } from "../agent/tool-executor";
import { createAgentTools } from "../agent/agent-tools";
import { defaultAgentConfig } from "../agent/types";
import { runApprovalFlow } from "../agent/approval";
import { renderTerminalMarkdown } from "../../tui/terminal-md";
import { generatePlan } from "./planner";
import { printPlan, selectSteps } from "./selection";
import type { PlanStep } from "./types";
import { createWebTools } from "./web-tools";
import { multilineText } from "../../tui/multiline-input";
import { startSpinner } from "../../tui/spinner";

function stepPrompt(goal: string, step: PlanStep): string {
    return [`Goal: ${goal}\nStep: ${step.title}\nDescription: ${step.description}`].join('\n')
}

export async function runPlanMode(): Promise<void> {
    console.log(chalk.bold('\n🧠 Plan mode\n'))

    const goal = await multilineText({
        message: "What is your goal?",
        placeholder: "Press Ctrl+Enter (or Alt+Enter) to submit, Enter for new line",
    })
    if (goal === null || !goal.trim()) return

    const planSpinner = startSpinner();
    const plan = await generatePlan(goal).finally(() => planSpinner.stop());

    printPlan(plan)

    const selected = await selectSteps(plan);
    if (selected.length === 0) return

    const proceed = await confirm({
        message: `Execute ${selected.length} step(s)?`,
        initialValue: true
    })
    if (isCancel(proceed) || !proceed) return

    const config = defaultAgentConfig();
    const tracker = new ActionTracker()
    const executor = new ToolExecutor(tracker, config)

    const tools = {
        ...createAgentTools(executor),
        ...createWebTools(tracker)
    }

    for (const step of selected) {
        console.log(chalk.bold(`\n🛠️  ${step.title}\n`))

        const agent = new ToolLoopAgent({
            model: getAgentModel(),
            stopWhen: stepCountIs(30),
            tools
        });

        const stepSpinner = startSpinner();
        const result = await agent.generate({ prompt: stepPrompt(plan.goal, step) })
            .finally(() => stepSpinner.stop())
        if (result.text?.trim()) console.log(renderTerminalMarkdown(result.text))
    }

    const ok = await runApprovalFlow(tracker);

    if (!ok) {
        executor.clearStaging();
        return;
    }

    const { errors } = executor.applyApprovedFromTracker();
    if (errors.length) {
        console.log(chalk.red('\nSome operations reported errors:\n'))
        for (const error of errors) {
            console.log(chalk.red(`  - ${error}`))
        }
    } else {
        console.log(chalk.green('\n ✓ Applied. \n'))
    }

    executor.clearStaging();
}
