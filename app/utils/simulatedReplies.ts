import type { SimulatedJob } from '~/slices/simulated'

/** The browser preview: what a chat's simulated agent says in its next turn, and how long that takes (`mockAgent.ts`). */
export const simulatedReplies = new Map<string, Pick<SimulatedJob, 'reply' | 'ms'>>()
