import { getTelegramConfig } from "../../config";

export function isOwner(id: number | undefined): boolean {
    if (id === undefined || id === null) return false;
    const ownerId = getTelegramConfig()?.ownerId;
    return Boolean(ownerId) && String(id) === ownerId;
}
