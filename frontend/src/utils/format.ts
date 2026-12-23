export function getDaysUntilDate(dateInput: string | Date): number | null {
    const target = dateInput instanceof Date ? new Date(dateInput) : new Date(dateInput);
    if (Number.isNaN(target.getTime())) return null;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    target.setHours(0, 0, 0, 0);

    const diffMs = target.getTime() - today.getTime();
    return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function formatDaysUntil(diffDays: number): string {
    if (diffDays < 0) return 'Minęło';
    if (diffDays === 0) return 'Dziś!';
    if (diffDays === 1) return 'Za 1 dzień';
    return `Za ${diffDays} dni`;
}

export function readStorageJson<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        return JSON.parse(raw) as T;
    } catch {
        return fallback;
    }
}

export function writeStorageJson(key: string, value: unknown): void {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // Ignore storage errors (e.g., private browsing quota)
    }
}

export function formatMetricValue(metric: string, val?: number): string {
    if (val === undefined || val === null || Number.isNaN(val)) return '-';
    if (metric === 'price' || metric === 'targetConsensus') return `$${val.toFixed(2)}`;
    if (metric === 'upside' || metric === 'cagr2YForward') return `${val >= 0 ? '+' : ''}${val.toFixed(1)}%`;
    return val.toFixed(2);
}

export function clampPercentile(value: number, fallback: number): number {
    if (Number.isNaN(value)) return fallback;
    return Math.max(1, Math.min(99, Math.round(value)));
}
