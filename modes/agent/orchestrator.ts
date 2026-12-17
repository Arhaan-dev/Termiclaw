import { isCancel } from "@clack/prompts"
import chalk from "chalk"
import { defaultAgentConfig } from "./types";
import { ActionTracker } from "./action-tracker";
import { ToolExecutor } from "./tool-executor";
import { createAgentTools } from "./agent-tools";
import { ToolLoopAgent, stepCountIs } from "ai";
import { getAgentModel } from "../../ai"
import { renderTerminalMarkdown } from "../../tui/terminal-md";
import { runApprovalFlow } from "./approval";
import { multilineText } from "../../tui/multiline-input";
import { startSpinner } from "../../tui/spinner";

export async function runAgentMode() {
    console.log(chalk.bold("\n🤖 Agent mode \n"))

    const goal = await multilineText({
        message: "What do you want the agent to do?",
        placeholder: "Concrete task for this codebase... (Ctrl+Enter or Alt+Enter to submit)",
    })

    if (goal === null || !goal.trim()) return;

    const config = defaultAgentConfig()
    const tracker = new ActionTracker()
    const executor = new ToolExecutor(tracker, config)
    const tools = createAgentTools(executor)

    const agent = new ToolLoopAgent({
        model: getAgentModel(),
        stopWhen: stepCountIs(40),
        instructions: [
            `Workspace roots: ${config.codebasePath}`,
            'All mutations are staged until approved.',
        ].join('\n'),
        tools,
    })

    const spinner = startSpinner();
    const result = await agent.generate({
        prompt: goal.trim(),
        onStepFinish: ({ toolCalls }) => {
            if (toolCalls.length > 0) spinner.clear();
            for (const tc of toolCalls) {
                const preview = JSON.stringify(tc.input).slice(0, 160);
                console.log(
                    chalk.green(' ✔'),
                    chalk.bold(String(tc.toolName)),
                    chalk.dim(preview + (preview.length >= 160 ? '...' : ''))
                )
            }
        }
    }).finally(() => spinner.stop())

    if (result.text?.trim())
        console.log(renderTerminalMarkdown(result.text))

    const ok = await runApprovalFlow(tracker)
    if (!ok) return executor.clearStaging()

    const { errors } = executor.applyApprovedFromTracker()
    if (errors.length) {
        console.log(chalk.red("\n Some operations reported errors: \n"));
        for (const e of errors) console.log(chalk.red(`  - ${e}`));
    } else {
        console.log(chalk.green('\n ✓ Applied. \n'));
    }

    executor.clearStaging()
}