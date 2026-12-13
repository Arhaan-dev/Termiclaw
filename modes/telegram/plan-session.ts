import { Markup } from "telegraf";
import type { Plan } from "../plan/types";

export interface PlanSessions {
    plan: Plan
    selected: Set<string>
}

export const planSessions = new Map<number, PlanSessions>()

export function planMessage(session: PlanSessions): string {
    const lines = session.plan.steps.map((step, i) => {
        const mark = session.selected.has(step.id) ? '✅' : '⬜';
        const tag = step.complexity ? ` [${step.complexity}]` : '';
        return `${mark} ${i + 1}. *${step.title}*${tag}`;
    });
    return [
        `📋 *Plan for:* ${session.plan.goal}`,
        '',
        ...lines,
        '',
        '_Tap steps to toggle, then hit Proceed._',
    ].join('\n');
}

export function planKeyboard(session: PlanSessions) {
    const rows = session.plan.steps.map((step, i) => {
        const mark = session.selected.has(step.id) ? '✅' : '⬜';
        const label = `${mark} Step ${i + 1}: ${step.title}`;
        return [Markup.button.callback(label, `plan_toggle:${step.id}`)];
    });
    return Markup.inlineKeyboard([
        ...rows,
        [
            Markup.button.callback('✅ Select All', 'plan_all'),
            Markup.button.callback('⬜ Deselect All', 'plan_none'),
        ],
        [Markup.button.callback('🚀 Proceed', 'plan_proceed')],
    ]);
}

export async function refreshPlanUi(
    ctx: { editMessageText: (t: string, o: object) => Promise<unknown> },
    s: PlanSessions,
) {
    await ctx.editMessageText(planMessage(s), {
        parse_mode: 'Markdown',
        reply_markup: planKeyboard(s).reply_markup,
    });
}