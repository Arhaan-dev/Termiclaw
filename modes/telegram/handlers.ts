import type { Telegraf } from "telegraf";
import { isOwner } from "./auth";
import { WELCOME } from "./constants";
import { clip, commandArg } from "./text";
import { runAgent, runAsk, runPlanSteps } from "./agent-run";
import { generatePlan } from "../plan/planner";
import { planKeyboard, planMessage, planSessions, refreshPlanUi, type PlanSessions } from "./plan-session";
import { approvalDiff, approvalSessions } from "./approval-session";
import { redact } from "../../config";

function errorText(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return redact(message).slice(0, 700);
}

function privateReply(ctx: { reply: (t: string, o?: object) => Promise<unknown> }) {
    return ctx.reply("🔒 This is a private TermiClaw bot.");
}

function runInBackground(
    ctx: { reply: (t: string, o?: object) => Promise<unknown> },
    task: Promise<unknown>,
) {
    void task.catch(async (error) => {
        console.error(error);
        await ctx.reply(`❌ ${errorText(error)}`).catch(() => {});
    });
}

export function registerHandlers(bot: Telegraf) {
    bot.command("start", async (ctx) => {
        if (!isOwner(ctx.from?.id)) return privateReply(ctx);
        await ctx.reply(WELCOME, { parse_mode: "Markdown" })
    })

    bot.command("help", async (ctx) => {
        if (!isOwner(ctx.from?.id)) return privateReply(ctx);
        await ctx.reply(WELCOME, { parse_mode: "Markdown" })
    })

    bot.command("ask", async (ctx) => {
        if (!isOwner(ctx.from?.id)) return privateReply(ctx);
        const query = commandArg(ctx.message?.text ?? "", "ask")
        if (!query) {
            return ctx.reply(`Usage: /ask <your question>`, { parse_mode: 'Markdown' })
        }
        await ctx.reply('🔍 Researching your question...');
        runInBackground(ctx, runAsk(ctx, query))
    })


    bot.command("agent", async (ctx) => {
        if (!isOwner(ctx.from?.id)) return privateReply(ctx);
        const goal = commandArg(ctx.message?.text ?? "", "agent");
        if (!goal)
            return ctx.reply("Usage: `/agent <task description>`", {
                parse_mode: "Markdown",
            });

        const chatId = ctx.chat?.id;
        if (chatId === undefined) return;

        await ctx.reply("🤖 Agent is working on your task…");
        runInBackground(ctx, runAgent(ctx, chatId, goal));
    });

    bot.command("plan", async (ctx) => {
        if (!isOwner(ctx.from?.id)) return privateReply(ctx);
        const goal = commandArg(ctx.message?.text ?? "", "plan");
        if (!goal)
            return ctx.reply("Usage: `/plan <task description>`", {
                parse_mode: "Markdown",
            });

        const chatId = ctx.chat?.id;
        if (chatId === undefined) return;

        await ctx.reply("⏳ Generating plan...");
        runInBackground(ctx, (async () => {
            const plan = await generatePlan(goal)
            const session: PlanSessions = {
                plan, selected: new Set(plan.steps.map((s) => s.id))
            }
            await ctx.reply(planMessage(session),
                { parse_mode: "Markdown", ...planKeyboard(session) })
            planSessions.set(chatId, session)
        })());
    });

    bot.action(/^plan_toggle:(.+)$/, async (ctx) => {
        if (!isOwner(ctx.from?.id)) return ctx.answerCbQuery("Not authorized");
        const chatId = ctx.chat?.id;
        if (chatId === undefined) return ctx.answerCbQuery();
        const s = planSessions.get(chatId);
        if (!s) return ctx.answerCbQuery();

        const id = ctx.match[1]!;
        if (s.selected.has(id)) s.selected.delete(id);
        else s.selected.add(id);

        await refreshPlanUi(ctx, s);
        await ctx.answerCbQuery();
    });

    bot.action('plan_all', async (ctx) => {
        if (!isOwner(ctx.from?.id)) return ctx.answerCbQuery("Not authorized");
        const chatId = ctx.chat?.id;
        if (chatId === undefined) return ctx.answerCbQuery();
        const s = planSessions.get(chatId);
        if (!s) return ctx.answerCbQuery();
        for (const step of s.plan.steps) s.selected.add(step.id);
        await refreshPlanUi(ctx, s);
        await ctx.answerCbQuery();
    });

    bot.action('plan_none', async (ctx) => {
        if (!isOwner(ctx.from?.id)) return ctx.answerCbQuery("Not authorized");
        const chatId = ctx.chat?.id;
        if (chatId === undefined) return ctx.answerCbQuery();
        const s = planSessions.get(chatId);
        if (!s) return ctx.answerCbQuery();
        s.selected.clear();
        await refreshPlanUi(ctx, s);
        await ctx.answerCbQuery();
    });

    bot.action('plan_proceed', async (ctx) => {
        if (!isOwner(ctx.from?.id)) return ctx.answerCbQuery("Not authorized");
        const chatId = ctx.chat?.id;
        if (chatId === undefined) return ctx.answerCbQuery();
        const s = planSessions.get(chatId);
        if (!s) return ctx.answerCbQuery();

        const steps = s.plan.steps.filter((step) => s.selected.has(step.id));
        if (steps.length === 0) return ctx.answerCbQuery();

        const { plan } = s;
        planSessions.delete(chatId);
        const list = steps.map((step, i) => `${i + 1}. ${step.title}`).join('\n');
        await ctx.editMessageText(`🚀 Executing ${steps.length} step(s)…\n\n${list}`);
        await ctx.answerCbQuery();

        runInBackground(ctx, runPlanSteps(ctx, chatId, plan, steps));
    });

    bot.action('approval_diff', async (ctx) => {
        if (!isOwner(ctx.from?.id)) return ctx.answerCbQuery("Not authorized");
        const chatId = ctx.chat?.id;
        if (chatId === undefined) return ctx.answerCbQuery();
        const s = approvalSessions.get(chatId);
        if (!s) return ctx.answerCbQuery();
        await ctx.answerCbQuery();
        await ctx.reply(clip(approvalDiff(s.pending)));
    });

    bot.action('approval_accept', async (ctx) => {
        if (!isOwner(ctx.from?.id)) return ctx.answerCbQuery("Not authorized");
        const chatId = ctx.chat?.id;
        if (chatId === undefined) return ctx.answerCbQuery();
        const s = approvalSessions.get(chatId);
        if (!s) return ctx.answerCbQuery();

        approvalSessions.delete(chatId);
        for (const a of s.pending) s.tracker.updateStatus(a.id, 'approved', true);
        const { errors } = s.executor.applyApprovedFromTracker();
        s.executor.clearStaging();

        await ctx.editMessageText('✅ All changes applied.');
        await ctx.answerCbQuery('Applied!');
        if (errors.length) {
            console.error(errors);
            await ctx.reply(clip(`⚠️ Some changes failed:\n${errors.join('\n')}`));
        }
    });

    bot.action('approval_reject', async (ctx) => {
        if (!isOwner(ctx.from?.id)) return ctx.answerCbQuery("Not authorized");
        const chatId = ctx.chat?.id;
        if (chatId === undefined) return ctx.answerCbQuery();
        const s = approvalSessions.get(chatId);
        if (!s) return ctx.answerCbQuery();

        approvalSessions.delete(chatId);
        for (const a of s.pending) s.tracker.updateStatus(a.id, 'rejected', false);
        s.executor.clearStaging();

        await ctx.editMessageText('❌ All changes rejected. Nothing was applied.');
        await ctx.answerCbQuery('Rejected');
    });
}
