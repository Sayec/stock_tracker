export const MIN_PSG_HISTORY_DAYS = 30;

export function getUtcDateOnly(date: Date = new Date()): Date {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function formatUtcDateKey(date: Date): string {
    return date.toISOString().split('T')[0];
}

export function isValidPositivePsg(psgRatio: number | null | undefined, cagr2YForward?: number | null): boolean {
    if (psgRatio === null || psgRatio === undefined || !Number.isFinite(psgRatio) || psgRatio <= 0) {
        return false;
    }
    if (cagr2YForward !== undefined && (cagr2YForward === null || !Number.isFinite(cagr2YForward) || cagr2YForward <= 0)) {
        return false;
    }
    return true;
}

export function calculatePsgPercentile(
    currentPsg: number | null | undefined,
    currentCagr: number | null | undefined,
    history: number[],
    minHistoryDays: number = MIN_PSG_HISTORY_DAYS
): { percentile: number | null; historyCount: number } {
    const validHistory = history.filter(v => Number.isFinite(v) && v > 0);
    const historyCount = validHistory.length;

    if (!isValidPositivePsg(currentPsg, currentCagr) || historyCount < minHistoryDays) {
        return { percentile: null, historyCount };
    }

    const countLessOrEqual = validHistory.filter(v => v <= (currentPsg as number)).length;
    const raw = Math.round((countLessOrEqual / historyCount) * 100);
    const percentile = Math.max(1, Math.min(99, raw));
    return { percentile, historyCount };
}
