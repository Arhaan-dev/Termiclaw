import { Telegraf } from "telegraf";
import chalk from "chalk";
import { WELCOME } from "./constants";
import { registerHandlers } from "./handlers";
import { ensureLlmConfig, ensureTelegramConfig } from "../../setup";
import { redact } from "../../config";

export async function runTelegramMode() {
    await ensureLlmConfig();

    const telegram = await ensureTelegramConfig();
    if (!telegram) {
        console.log(chalk.yellow('\nTelegram setup skipped. Nothing to run.\n'));
        return;
    }

    const bot = new Telegraf(telegram.botToken);
    registerHandlers(bot);

    await bot.telegram
        .setMyCommands([
            { command: "ask", description: "Ask a question about the codebase" },
            { command: "agent", description: "Let the agent modify your codebase" },
            { command: "plan", description: "Generate a step-by-step plan" },
            { command: "help", description: "Show the welcome message" },
        ])
        .catch(() => {
            // Not fatal; the commands are optional metadata.
        });

    try {
        await bot.telegram.sendMessage(telegram.ownerId, WELCOME, { parse_mode: "Markdown" });
        console.log(chalk.green('Sent welcome to Telegram. \n'));
    } catch (error) {
        console.log(chalk.yellow('Could not send the welcome message. Open Telegram and send /start to your bot.'));
        console.log(chalk.dim(redact(error instanceof Error ? error.message : String(error))));
    }

    console.log(chalk.green('Telegram bot is running. Press ctrl+C to stop.\n'));

    const onSigint = () => bot.stop("SIGINT");
    const onSigterm = () => bot.stop("SIGTERM");
    process.once("SIGINT", onSigint);
    process.once("SIGTERM", onSigterm);

    try {
        await bot.launch();
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(chalk.red(`\nTelegram bot failed to start: ${redact(message)}\n`));
        process.exitCode = 1;
    } finally {
        process.off("SIGINT", onSigint);
        process.off("SIGTERM", onSigterm);
    }
}
