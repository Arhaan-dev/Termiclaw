import type { ActionLog, ActionStatus } from "./types";
import { isMutationType } from "./types";

export class ActionTracker {
    private actions: ActionLog[] = [];

    log(entry: Omit<ActionLog, 'id' | 'timestamp'> & {
        id?: string
        timestamp?: Date
    }): ActionLog {
        const action: ActionLog = {
            id: entry.id ?? `action_${this.actions.length}`,
            timestamp: entry.timestamp ?? new Date(),
            type: entry.type,
            path: entry.path,
            details: entry.details,
            status: entry.status ?? 'pending'
        }
        this.actions.push(action)
        return action
    }

    getActions(): readonly ActionLog[] {
        return this.actions
    }

    getPendingMutations(): ActionLog[] {
        return this.actions.filter(action => isMutationType(action.type) && action.status === 'pending')
    }

    updateStatus(id: string, status: ActionStatus, userApproved: boolean) {
        const action = this.actions.find(action => action.id === id)
        if (!action) return
        action.status = status
        if (userApproved !== undefined) action.userApproved = userApproved
    }
}