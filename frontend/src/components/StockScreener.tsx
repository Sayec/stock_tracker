import React, { useState, useEffect, useMemo } from 'react';
import type { Company, TopStockData } from '../types';
import { readStorageJson, writeStorageJson } from '../utils/format';

type ScreenerProps = {
    companies: Company[];
    onToggleChart: (symbol: string) => void;
    onOpenInsight: (symbol: string) => void;
    selectedSymbols: string[];
};

type SortKey = 'symbol' | 'price' | 'upside' | 'cagr2YForward' | 'psgRatio' | 'psgPercentile' | 'ipoDate';

type ScreenerFilters = {
    upside: number;
    cagr: number;
    cap: number;
    maxPsg: number; // 2.0 oznacza "bez limitu"
    hideNonPositivePsg: boolean;
    deepValueOnly: boolean;
    hideRecentIpo: boolean;
};

const MAX_PSG_UNLIMITED = 2.0;
const FILTERS_STORAGE_KEY = 'screenerFilters';

const DEFAULT_FILTERS: ScreenerFilters = {
    upside: 0,
    cagr: 0,
    cap: 10,
    maxPsg: MAX_PSG_UNLIMITED,
    hideNonPositivePsg: false,
    deepValueOnly: false,
    hideRecentIpo: false
};

const FILTER_PRESETS: Array<{ id: string; label: string; title: string; filters: ScreenerFilters }> = [
    {
        id: 'all',
        label: 'Wszystkie',
        title: 'Wyświetl pełną listę bez dodatkowych ograniczeń',
        filters: DEFAULT_FILTERS
    },
    {
        id: 'discord',
        label: '🏆 Perełki Discord',
        title: 'Kryteria raportu dziennego: Upside ≥ 35%, CAGR ≥ 20%, Cap ≥ $10B, PSG > 0',
        filters: {
            upside: 35,
            cagr: 20,
            cap: 10,
            maxPsg: MAX_PSG_UNLIMITED,
            hideNonPositivePsg: true,
            deepValueOnly: false,
            hideRecentIpo: false
        }
    },
    {
        id: 'hypergrowth',
        label: '🚀 Hypergrowth',
        title: 'Wysoki wzrost: Upside ≥ 20%, CAGR ≥ 30%, Cap ≥ $5B, PSG > 0',
        filters: {
            upside: 20,
            cagr: 30,
            cap: 5,
            maxPsg: MAX_PSG_UNLIMITED,
            hideNonPositivePsg: true,
            deepValueOnly: false,
            hideRecentIpo: false
        }
    },
    {
        id: 'value_growth',
        label: '💎 Tanie + wzrost',
        title: 'Dołek wyceny: Upside ≥ 25%, CAGR ≥ 15%, Cap ≥ $10B, PSG ≤ 0.5 i ≤ P20',
        filters: {
            upside: 25,
            cagr: 15,
            cap: 10,
            maxPsg: 0.5,
            hideNonPositivePsg: true,
            deepValueOnly: true,
            hideRecentIpo: false
        }
    }
];

const SORT_LABELS: Record<SortKey, string> = {
    upside: 'Analyst Upside',
    cagr2YForward: '2Y CAGR',
    psgRatio: 'PSG Ratio',
    psgPercentile: 'Percentyl PSG',
    price: 'Cena',
    symbol: 'Symbol',
    ipoDate: 'Data IPO'
};

function loadInitialFilters(): ScreenerFilters {
    const saved = readStorageJson<Partial<ScreenerFilters>>(FILTERS_STORAGE_KEY, {});
    return {
        upside: typeof saved.upside === 'number' ? saved.upside : DEFAULT_FILTERS.upside,
        cagr: typeof saved.cagr === 'number' ? saved.cagr : DEFAULT_FILTERS.cagr,
        cap: typeof saved.cap === 'number' ? saved.cap : DEFAULT_FILTERS.cap,
        maxPsg: typeof saved.maxPsg === 'number' ? saved.maxPsg : DEFAULT_FILTERS.maxPsg,
        hideNonPositivePsg: typeof saved.hideNonPositivePsg === 'boolean' ? saved.hideNonPositivePsg : DEFAULT_FILTERS.hideNonPositivePsg,
        deepValueOnly: typeof saved.deepValueOnly === 'boolean' ? saved.deepValueOnly : DEFAULT_FILTERS.deepValueOnly,
        hideRecentIpo: typeof saved.hideRecentIpo === 'boolean' ? saved.hideRecentIpo : DEFAULT_FILTERS.hideRecentIpo
    };
}

function filtersMatch(a: ScreenerFilters, b: ScreenerFilters): boolean {
    return (
        a.upside === b.upside &&
        a.cagr === b.cagr &&
        a.cap === b.cap &&
        Math.abs(a.maxPsg - b.maxPsg) < 0.001 &&
        a.hideNonPositivePsg === b.hideNonPositivePsg &&
        a.deepValueOnly === b.deepValueOnly &&
        a.hideRecentIpo === b.hideRecentIpo
    );
}

function hasValidPositivePsg(stock: TopStockData): boolean {
    const psg = Number(stock.psgRatio);
    const cagr = Number(stock.cagr2YForward);
    return Number.isFinite(psg) && psg > 0 && Number.isFinite(cagr) && cagr > 0;
}

function formatPsgValue(value: number): string {
    if (value < 0.01) return '<0.01';
    return value.toFixed(2);
}

function isRecentIpo(ipoDate: string | null): boolean {
    if (!ipoDate) return false;
    const ipo = new Date(ipoDate);
    if (Number.isNaN(ipo.getTime())) return false;
    const now = new Date();
    const diffMonths = (now.getFullYear() - ipo.getFullYear()) * 12 + (now.getMonth() - ipo.getMonth());
    return diffMonths < 6;
}

const SortIcon: React.FC<{ columnKey: SortKey; activeKey: SortKey; sortDesc: boolean }> = ({
    columnKey,
    activeKey,
    sortDesc
}) => {
    if (activeKey !== columnKey) return <span style={{ opacity: 0.25 }}>↕</span>;
    return <span>{sortDesc ? '↓' : '↑'}</span>;
};

export const StockScreener: React.FC<ScreenerProps> = ({ companies, onToggleChart, onOpenInsight, selectedSymbols }) => {
    const [stocks, setStocks] = useState<TopStockData[]>([]);
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [sortKey, setSortKey] = useState<SortKey>('upside');
    const [sortDesc, setSortDesc] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');

    const [filters, setFilters] = useState<ScreenerFilters>(() => loadInitialFilters());

    const isInitialMount = React.useRef(true);

    // Zapisywanie ostatnich filtrów w localStorage
    useEffect(() => {
        writeStorageJson(FILTERS_STORAGE_KEY, filters);
    }, [filters]);

    // Mapa symbol -> nazwa spółki (z /api/companies już załadowanego w App.tsx)
    const companyNameMap = useMemo(() => {
        const map = new Map<string, string>();
        for (const c of companies) {
            map.set(c.symbol.toUpperCase(), c.name);
        }
        return map;
    }, [companies]);

    // Pobieranie z backendu zależy wyłącznie od upside, cagr i marketCap
    const { upside: filterUpside, cagr: filterCagr, cap: filterCap } = filters;

    useEffect(() => {
        const controller = new AbortController();

        const fetchStocks = async () => {
            setLoading(true);
            setFetchError(null);
            try {
                const url = `/api/stocks/top?upside=${filterUpside / 100}&cagr=${filterCagr / 100}&marketCap=${filterCap * 1000000000}`;
                const response = await fetch(url, { signal: controller.signal });
                if (!response.ok) throw new Error('Błąd pobierania danych skanera');
                const result: TopStockData[] = await response.json();
                setStocks(result);
            } catch (err: unknown) {
                if (err instanceof Error && err.name === 'AbortError') return;
                setFetchError(err instanceof Error ? err.message : 'Nie udało się odświeżyć skanera');
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        };

        if (isInitialMount.current) {
            isInitialMount.current = false;
            fetchStocks();
            return () => controller.abort();
        }

        const timeoutId = setTimeout(fetchStocks, 280);
        return () => {
            clearTimeout(timeoutId);
            controller.abort();
        };
    }, [filterUpside, filterCagr, filterCap]);

    const updateFilter = <K extends keyof ScreenerFilters>(key: K, value: ScreenerFilters[K]) => {
        setFilters(prev => ({ ...prev, [key]: value }));
    };

    const handleSort = (key: SortKey) => {
        if (sortKey === key) {
            setSortDesc(prev => !prev);
        } else {
            setSortKey(key);
            const defaultAsc = key === 'symbol' || key === 'psgRatio' || key === 'psgPercentile';
            setSortDesc(!defaultAsc);
        }
    };

    const hasCustomFilters = !filtersMatch(filters, DEFAULT_FILTERS) || searchQuery.trim().length > 0;

    const resetFilters = () => {
        setFilters(DEFAULT_FILTERS);
        setSearchQuery('');
    };

    const sortedStocks = useMemo(() => {
        const trimmedSearch = searchQuery.trim().toLowerCase();

        const filtered = stocks.filter(s => {
            const validPsg = hasValidPositivePsg(s);
            if (filters.deepValueOnly) {
                if (!validPsg || s.psgPercentile === null || s.psgPercentile === undefined || s.psgPercentile > 20) {
                    return false;
                }
            }
            if (filters.hideNonPositivePsg && !validPsg) {
                return false;
            }
            if (filters.maxPsg < MAX_PSG_UNLIMITED) {
                if (!validPsg || Number(s.psgRatio) > filters.maxPsg) {
                    return false;
                }
            }
            if (filters.hideRecentIpo && isRecentIpo(s.ipoDate)) {
                return false;
            }
            if (trimmedSearch) {
                const name = (companyNameMap.get(s.symbol.toUpperCase()) || '').toLowerCase();
                if (!s.symbol.toLowerCase().includes(trimmedSearch) && !name.includes(trimmedSearch)) {
                    return false;
                }
            }
            return true;
        });

        return [...filtered].sort((a, b) => {
            const rawA = a[sortKey];
            const rawB = b[sortKey];

            // Przy sortowaniu po PSG lub percentylu wartości bez dodatniego wzrostu zawsze na końcu
            const aInvalidPsg = (sortKey === 'psgRatio' || sortKey === 'psgPercentile') && !hasValidPositivePsg(a);
            const bInvalidPsg = (sortKey === 'psgRatio' || sortKey === 'psgPercentile') && !hasValidPositivePsg(b);
            const aMissing = rawA === null || rawA === undefined || rawA === '' || aInvalidPsg;
            const bMissing = rawB === null || rawB === undefined || rawB === '' || bInvalidPsg;

            if (aMissing && bMissing) return 0;
            if (aMissing) return 1;
            if (bMissing) return -1;

            if (typeof rawA === 'string' && typeof rawB === 'string') {
                return sortDesc ? rawB.localeCompare(rawA) : rawA.localeCompare(rawB);
            }

            const numA = Number(rawA);
            const numB = Number(rawB);
            if (numA < numB) return sortDesc ? 1 : -1;
            if (numA > numB) return sortDesc ? -1 : 1;
            return 0;
        });
    }, [stocks, filters, searchQuery, sortKey, sortDesc, companyNameMap]);

    const isDipStock = (stock: TopStockData) =>
        hasValidPositivePsg(stock) &&
        stock.psgPercentile !== null &&
        stock.psgPercentile !== undefined &&
        stock.psgPercentile <= 20;

    return (
        <div className="card screener-card">
            <div className="screener-header">
                <div className="screener-header-top">
                    <div>
                        <h2 className="screener-title">📊 Pełny Skaner Rynku</h2>
                        <p className="screener-subtitle">
                            Kliknij spółkę, aby zobaczyć opis AI i wskaźniki. Użyj przycisku, aby dodać ją do wykresu.
                        </p>
                    </div>

                    <div className="screener-header-actions">
                        <button
                            type="button"
                            className={`screener-dip-toggle ${filters.deepValueOnly ? 'active' : ''}`}
                            onClick={() => updateFilter('deepValueOnly', !filters.deepValueOnly)}
                            aria-pressed={filters.deepValueOnly}
                        >
                            <span>💎</span>
                            <span>Dołki wyceny (PSG &le; P20)</span>
                        </button>

                        {hasCustomFilters && (
                            <button
                                type="button"
                                className="screener-reset-btn"
                                onClick={resetFilters}
                            >
                                ↺ Resetuj
                            </button>
                        )}
                    </div>
                </div>

                {/* Szybkie presety */}
                <div className="screener-presets" role="group" aria-label="Presety filtrów">
                    {FILTER_PRESETS.map(preset => {
                        const active = filtersMatch(filters, preset.filters);
                        return (
                            <button
                                key={preset.id}
                                type="button"
                                className={`screener-preset-btn ${active ? 'active' : ''}`}
                                onClick={() => setFilters(preset.filters)}
                                title={preset.title}
                                aria-pressed={active}
                            >
                                {preset.label}
                            </button>
                        );
                    })}
                </div>

                <div className="screener-filters">
                    <div className="filter-group">
                        <label htmlFor="filter-upside">
                            <span>Min. Upside</span>
                            <strong>{filters.upside}%</strong>
                        </label>
                        <input
                            id="filter-upside"
                            type="range"
                            min="0"
                            max="100"
                            step="5"
                            value={filters.upside}
                            onChange={(e) => updateFilter('upside', parseInt(e.target.value, 10))}
                        />
                    </div>
                    <div className="filter-group">
                        <label htmlFor="filter-cagr">
                            <span>Min. CAGR 2Y</span>
                            <strong>{filters.cagr}%</strong>
                        </label>
                        <input
                            id="filter-cagr"
                            type="range"
                            min="0"
                            max="100"
                            step="5"
                            value={filters.cagr}
                            onChange={(e) => updateFilter('cagr', parseInt(e.target.value, 10))}
                        />
                    </div>
                    <div className="filter-group">
                        <label htmlFor="filter-cap">
                            <span>Min. Market Cap</span>
                            <strong>${filters.cap}B</strong>
                        </label>
                        <input
                            id="filter-cap"
                            type="range"
                            min="0"
                            max="100"
                            step="1"
                            value={filters.cap}
                            onChange={(e) => updateFilter('cap', parseInt(e.target.value, 10))}
                        />
                    </div>
                    <div className="filter-group">
                        <label htmlFor="filter-max-psg">
                            <span>Max. PSG Ratio</span>
                            <strong>
                                {filters.maxPsg >= MAX_PSG_UNLIMITED ? 'Bez limitu' : `≤ ${filters.maxPsg.toFixed(2)}`}
                            </strong>
                        </label>
                        <input
                            id="filter-max-psg"
                            type="range"
                            min="0.05"
                            max={MAX_PSG_UNLIMITED}
                            step="0.05"
                            value={filters.maxPsg}
                            onChange={(e) => updateFilter('maxPsg', parseFloat(e.target.value))}
                        />
                    </div>
                </div>

                <div className="screener-quick-checks">
                    <label className="screener-check-label" title="Ukrywa spółki z PSG ≤ 0 (ujemny lub zerowy prognozowany wzrost przychodów)">
                        <input
                            type="checkbox"
                            checked={filters.hideNonPositivePsg}
                            onChange={(e) => updateFilter('hideNonPositivePsg', e.target.checked)}
                        />
                        <span>Ukryj PSG &le; 0 (brak wzrostu)</span>
                    </label>
                    <label className="screener-check-label" title="Ukrywa spółki debiutujące mniej niż 6 miesięcy temu">
                        <input
                            type="checkbox"
                            checked={filters.hideRecentIpo}
                            onChange={(e) => updateFilter('hideRecentIpo', e.target.checked)}
                        />
                        <span>Ukryj świeże IPO (&lt; 6 mies.)</span>
                    </label>
                </div>
            </div>

            <div className="screener-meta-bar">
                <div className="screener-meta-left">
                    <span>
                        Wyniki: <strong style={{ color: 'var(--text-main)' }}>{sortedStocks.length}</strong>
                    </span>

                    <div className="screener-inline-search">
                        <input
                            type="text"
                            className="screener-search-input"
                            placeholder="Filtruj symbol lub nazwę..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            aria-label="Filtruj wyniki skanera"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                className="screener-search-clear"
                                onClick={() => setSearchQuery('')}
                                aria-label="Wyczyść filtr tekstu"
                            >
                                ×
                            </button>
                        )}
                    </div>
                </div>

                <div className="screener-mobile-sort">
                    <label htmlFor="mobile-sort-key" style={{ fontSize: '0.8rem' }}>Sortuj:</label>
                    <select
                        id="mobile-sort-key"
                        className="screener-sort-select"
                        value={sortKey}
                        onChange={(e) => handleSort(e.target.value as SortKey)}
                    >
                        {(Object.keys(SORT_LABELS) as SortKey[]).map(key => (
                            <option key={key} value={key}>{SORT_LABELS[key]}</option>
                        ))}
                    </select>
                    <button
                        type="button"
                        className="screener-sort-dir-btn"
                        onClick={() => setSortDesc(prev => !prev)}
                        aria-label={sortDesc ? 'Sortuj rosnąco' : 'Sortuj malejąco'}
                    >
                        {sortDesc ? '↓' : '↑'}
                    </button>
                </div>
            </div>

            {fetchError && (
                <div className="modal-section-error" style={{ marginBottom: '0.75rem' }}>
                    ⚠️ {fetchError}
                </div>
            )}

            <div className="screener-body">
                {loading && (
                    <div className="screener-loading-overlay">
                        <div className="loading">Odświeżanie danych Skanera...</div>
                    </div>
                )}

                {/* Desktop / Tablet Table */}
                <table className="screener-table">
                    <thead>
                        <tr>
                            <th onClick={() => handleSort('symbol')}>
                                Spółka <SortIcon columnKey="symbol" activeKey={sortKey} sortDesc={sortDesc} />
                            </th>
                            <th className="num" onClick={() => handleSort('price')}>
                                Cena <SortIcon columnKey="price" activeKey={sortKey} sortDesc={sortDesc} />
                            </th>
                            <th className="num" onClick={() => handleSort('upside')}>
                                Analyst Upside <SortIcon columnKey="upside" activeKey={sortKey} sortDesc={sortDesc} />
                            </th>
                            <th className="num" onClick={() => handleSort('cagr2YForward')}>
                                2Y CAGR <SortIcon columnKey="cagr2YForward" activeKey={sortKey} sortDesc={sortDesc} />
                            </th>
                            <th className="num" onClick={() => handleSort('psgRatio')}>
                                PSG Ratio (Percentyl) <SortIcon columnKey="psgRatio" activeKey={sortKey} sortDesc={sortDesc} />
                            </th>
                            <th onClick={() => handleSort('ipoDate')}>
                                Data IPO <SortIcon columnKey="ipoDate" activeKey={sortKey} sortDesc={sortDesc} />
                            </th>
                            <th className="actions-col">Wykres</th>
                        </tr>
                    </thead>
                    <tbody>
                        {sortedStocks.map((stock) => {
                            const isSelected = selectedSymbols.includes(stock.symbol);
                            const isDip = isDipStock(stock);
                            const recentIpo = isRecentIpo(stock.ipoDate);
                            const companyName = companyNameMap.get(stock.symbol.toUpperCase());
                            const isNonPositivePsg = !hasValidPositivePsg(stock);

                            return (
                                <tr
                                    key={stock.symbol}
                                    className={`screener-row ${isSelected ? 'selected' : ''}`}
                                    onClick={() => onOpenInsight(stock.symbol)}
                                >
                                    <td>
                                        <div className="screener-company-cell">
                                            <span className="screener-symbol-cell">
                                                {isDip && <span title="Dołek wyceny (PSG poniżej 20. percentyla)">💎</span>}
                                                <span>{stock.symbol}</span>
                                            </span>
                                            {companyName && (
                                                <span className="screener-company-name" title={companyName}>
                                                    {companyName}
                                                </span>
                                            )}
                                        </div>
                                    </td>
                                    <td className="num screener-price">${stock.price?.toFixed(2)}</td>
                                    <td className="num">{(stock.upside * 100).toFixed(1)}%</td>
                                    <td className="num" style={{ color: stock.cagr2YForward <= 0 ? 'var(--text-muted)' : undefined }}>
                                        {(stock.cagr2YForward * 100).toFixed(1)}%
                                    </td>
                                    <td className="num">
                                        <span className="screener-psg-cell">
                                            <span
                                                style={{ fontWeight: 500, color: isNonPositivePsg ? 'var(--text-muted)' : undefined }}
                                                title={isNonPositivePsg ? 'Brak lub ujemny prognozowany wzrost przychodów' : undefined}
                                            >
                                                {isNonPositivePsg ? 'b/d' : formatPsgValue(Number(stock.psgRatio))}
                                            </span>
                                            {!isNonPositivePsg && stock.psgPercentile !== null && stock.psgPercentile !== undefined && (
                                                <span
                                                    className={`psg-badge ${isDip ? 'dip' : ''}`}
                                                    title={`Percentyl historyczny PSG: ${stock.psgPercentile}%. ${isDip ? 'Dołek wyceny (okazja)!' : ''}`}
                                                >
                                                    {isDip ? `🔥 P${stock.psgPercentile}` : `P${stock.psgPercentile}`}
                                                </span>
                                            )}
                                        </span>
                                    </td>
                                    <td>
                                        <span
                                            className={`screener-ipo-cell ${recentIpo ? 'recent' : ''}`}
                                            title={recentIpo ? 'Świeże IPO (< 6 mies.) — krótka historia i mniej stabilne prognozy' : undefined}
                                        >
                                            {recentIpo && '⚠️ '}
                                            {stock.ipoDate ? stock.ipoDate.split('T')[0] : 'Brak'}
                                        </span>
                                    </td>
                                    <td className="actions-col">
                                        <button
                                            type="button"
                                            className={`screener-chart-btn ${isSelected ? 'selected' : ''}`}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onToggleChart(stock.symbol);
                                            }}
                                        >
                                            {isSelected ? 'Usuń' : '+ Wykres'}
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>

                {/* Mobile Card Layout */}
                <div className="screener-mobile-cards">
                    {sortedStocks.map((stock) => {
                        const isSelected = selectedSymbols.includes(stock.symbol);
                        const isDip = isDipStock(stock);
                        const recentIpo = isRecentIpo(stock.ipoDate);
                        const companyName = companyNameMap.get(stock.symbol.toUpperCase());
                        const isNonPositivePsg = !hasValidPositivePsg(stock);

                        return (
                            <div
                                key={stock.symbol}
                                className={`stock-mobile-card ${isSelected ? 'selected' : ''}`}
                                onClick={() => onOpenInsight(stock.symbol)}
                            >
                                <div className="stock-mobile-card-top">
                                    <div className="screener-company-cell" style={{ minWidth: 0 }}>
                                        <span className="screener-symbol-cell" style={{ fontSize: '1.1rem' }}>
                                            {isDip && <span title="Dołek wyceny">💎</span>}
                                            <span>{stock.symbol}</span>
                                        </span>
                                        {companyName && (
                                            <span className="screener-company-name">{companyName}</span>
                                        )}
                                    </div>
                                    <span className="stock-mobile-price">${stock.price?.toFixed(2)}</span>
                                </div>

                                <div className="stock-mobile-metrics">
                                    <div className="stock-mobile-metric">
                                        <span className="stock-mobile-metric-label">Upside</span>
                                        <span className="stock-mobile-metric-val">
                                            {(stock.upside * 100).toFixed(1)}%
                                        </span>
                                    </div>
                                    <div className="stock-mobile-metric">
                                        <span className="stock-mobile-metric-label">2Y CAGR</span>
                                        <span
                                            className="stock-mobile-metric-val"
                                            style={{ color: stock.cagr2YForward <= 0 ? 'var(--text-muted)' : undefined }}
                                        >
                                            {(stock.cagr2YForward * 100).toFixed(1)}%
                                        </span>
                                    </div>
                                    <div className="stock-mobile-metric">
                                        <span className="stock-mobile-metric-label">PSG</span>
                                        <span className="stock-mobile-metric-val">
                                            <span style={{ color: isNonPositivePsg ? 'var(--text-muted)' : undefined }}>
                                                {isNonPositivePsg ? 'b/d' : formatPsgValue(Number(stock.psgRatio))}
                                            </span>
                                            {!isNonPositivePsg && stock.psgPercentile !== null && stock.psgPercentile !== undefined && (
                                                <span className={`psg-badge ${isDip ? 'dip' : ''}`}>
                                                    {isDip ? `🔥 P${stock.psgPercentile}` : `P${stock.psgPercentile}`}
                                                </span>
                                            )}
                                        </span>
                                    </div>
                                </div>

                                <div className="stock-mobile-card-footer">
                                    <span className={`stock-mobile-ipo ${recentIpo ? 'recent' : ''}`}>
                                        IPO: {recentIpo && '⚠️ '}
                                        {stock.ipoDate ? stock.ipoDate.split('T')[0] : 'Brak'}
                                    </span>
                                    <button
                                        type="button"
                                        className={`screener-chart-btn ${isSelected ? 'selected' : ''}`}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onToggleChart(stock.symbol);
                                        }}
                                    >
                                        {isSelected ? 'Usuń z wykresu' : '+ Wykres'}
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {sortedStocks.length === 0 && !loading && (
                    <div className="screener-empty">Brak spółek spełniających wybrane kryteria.</div>
                )}
            </div>
        </div>
    );
};
