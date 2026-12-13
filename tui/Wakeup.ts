import { select, isCancel, log } from "@clack/prompts";
import chalk from "chalk";
import figlet from "figlet";
import { runCliMode } from "../modes/cli";
import { runTelegramMode } from "../modes/telegram";
import { isConfigured, redact } from "../config";
import { runSetup } from "../setup";

const BANNER_FONT = "ANSI Shadow";
const SHADOW = chalk.hex("5b499e");
const FACE = chalk.hex("e8dcf8").bold;

function printBannerWithShadow(ascii: string) {

    const bannerLines = ascii.replace(/\s+$/, '').split('\n');
    const maxLen = Math.max(...bannerLines.map((l) => l.length), 0);
    const rowWidth = maxLen + 2;

    for (const line of bannerLines) {
        console.log(SHADOW(('  ' + line).padEnd(rowWidth)));
    }
    process.stdout.write(`\x1b[${bannerLines.length}A`);
    for (const line of bannerLines) {
        console.log(FACE(line.padEnd(rowWidth)));
    }
    console.log();
}

function printError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(chalk.red(`\n${redact(message)}\n`));
}

export async function runWakeup() {
    let ascii: string;
    try {
        ascii = figlet.textSync("termiclaw", { font: BANNER_FONT })
    } catch (error) {
        ascii = figlet.textSync("termiclaw", { font: "Standard" })
    }
    printBannerWithShadow(ascii);

    if (!isConfigured()) {
        log.info("No configuration found yet. Let's connect your own LLM key and Telegram bot.");
        try {
            await runSetup();
        } catch (error) {
            printError(error);
            return;
        }
    }

    while (true) {
        const mode = await select({
            message: "Which mode do you want to use?",
            options: [
                { value: "cli", label: "CLI" },
                { value: "telegram", label: "Telegram" },
                { value: "exit", label: "EXIT" }
            ]
        })

        if (isCancel(mode) || mode === "exit") {
            console.log(chalk.dim('\n  TermiClaw Ended \n'))
            return;
        }

        if (mode === "cli") {
            try {
                await runCliMode()
            } catch (error) {
                printError(error)
            }
        } else if (mode === "telegram") {
            try {
                await runTelegramMode()
            } catch (error) {
                printError(error)
            }
        }
    }
}
