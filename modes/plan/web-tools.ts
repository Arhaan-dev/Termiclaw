import { tool, type ToolSet } from "ai"
import FireCrawl from "@mendable/firecrawl-js"
import { z } from "zod"
import type { ActionTracker } from "../agent/action-tracker"
import { getFirecrawlApiKey } from "../../config"

let client: FireCrawl | null = null
let clientKey: string | null = null

function getClient(): FireCrawl | null {
    const apiKey = getFirecrawlApiKey()
    if (!apiKey) return null
    if (!client || clientKey !== apiKey) {
        client = new FireCrawl({ apiKey })
        clientKey = apiKey
    }
    return client
}

export function hasFirecrawl(): boolean {
    return Boolean(getFirecrawlApiKey())
}

function clip(s: string, n = 8000): string {
    return s.length > n ? s.slice(0, n) + '\n...[truncated]' : s
}

export function createWebTools(tracker: ActionTracker): ToolSet {
    const firecrawl = getClient()

    const fetchUrl = tool({
        description: 'HTTP GET for a URL. Returns response body.',
        inputSchema: z.object({ url: z.string().url() }),
        execute: async ({ url }) => {
            const parsed = new URL(url)
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                throw new Error('Only http:// and https:// URLs are supported')
            }

            const r = await fetch(url, {
                redirect: 'follow',
                signal: AbortSignal.timeout(30_000),
            })
            const body = await r.text()
            const out = clip(body, 16_000)
            tracker.log({
                type: 'code_analysis',
                path: `fetch:${url}`,
                details: { after: `HTTP ${r.status}\n\n${out}`, toolName: 'fetch_url' },
                status: 'executed',
            })
            return `HTTP ${r.status}\n\n${out}`
        },
    })

    if (!firecrawl) {
        return { fetch_url: fetchUrl }
    }

    return {
        fetch_url: fetchUrl,

        web_search: tool({
            description: "Search the web. Returns title/url/snippet list.",
            inputSchema: z.object({
                query: z.string().min(1),
                limit: z.number().int().min(1).max(10).optional().default(5),
            }),
            execute: async ({ query, limit }) => {
                const res = await firecrawl.search(query, { limit, sources: ["web"] })

                const items = (res.web ?? []).slice(0, limit)
                const out = items.map((d, i) => {
                    const title = ('title' in d && d.title) || '(untitled)'
                    const url = ('url' in d && d.url) || '';
                    const snip = ('snippet' in d && d.snippet) || '';
                    return `${i + 1}. ${title}\n ${url}\n ${snip}`
                }).join('\n\n') || ('No results found')

                tracker.log({
                    type: 'code_analysis',
                    path: `web_search: ${query}`,
                    details: { after: out, toolName: 'web_search' },
                    status: 'executed'
                })
                return clip(out)
            }
        }),

        web_crawl: tool({
            description: 'Scrape a URL into markdown text.',
            inputSchema: z.object({ url: z.string().url() }),
            execute: async ({ url }) => {
                const doc = await firecrawl.scrape(url, { formats: ['markdown'] });
                const md = (doc as { markdown?: string }).markdown ?? '';
                tracker.log({
                    type: 'code_analysis',
                    path: `web_crawl:${url}`,
                    details: { after: clip(md), toolName: 'web_crawl' },
                    status: 'executed',
                });
                return clip(md) || '(empty)';
            },
        }),
    }
}
