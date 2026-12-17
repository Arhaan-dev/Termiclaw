#!/usr/bin/env bun

import { Command } from "commander";
import { runWakeup } from "./tui/Wakeup";
import { runSetup } from "./setup";
import { runTelegramMode } from "./modes/telegram";
import { redact } from "./config";
import { assertSafeWorkspaceRoot } from "./modes/agent/types";

const program = new Command();

program
    .name("termiclaw")
    .description("A terminal AI assistant with your own keys — CLI and Telegram")
    .version("0.1.0");

program
    .command("setup")
    .description("Configure your OpenRouter key, optional web tools, and Telegram bot")
    .action(async () => {
        await runSetup();
    });

program
    .command("telegram")
    .description("Start the Telegram bot directly (no menu)")
    .action(async () => {
        assertSafeWorkspaceRoot();
        await runTelegramMode();
    });

program
    .command("wakeup")
    .description("Show the banner and pick CLI or Telegram")
    .action(async () => {
        assertSafeWorkspaceRoot();
        await runWakeup();
    });

// Running `termiclaw` with no subcommand starts the normal interactive flow.
program.action(async () => {
    assertSafeWorkspaceRoot();
    await runWakeup();
});

try {
    await program.parseAsync(process.argv);
} catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(redact(message));
    process.exitCode = 1;
}
