import React, { useState, useEffect, useMemo } from 'react';
import type { TopStockData } from '../types';

type ScreenerProps = {
    onToggleChart: (symbol: string) => void;
    onOpenInsight: (symbol: string) => void;
    selectedSymbols: string[];
};

type SortKey = 'symbol' | 'price' | 'upside' | 'cagr2YForward' | 'psgRatio' | 'psgPercentile' | 'ipoDate';

const SORT_LABELS: Record<SortKey, string> = {
    upside: 'Analyst Upside',
    cagr2YForward: '2Y CAGR',
    psgRatio: 'PSG Ratio',
    psgPercentile: 'Percentyl PSG',
    price: 'Cena',
    symbol: 'Symbol',
    ipoDate: 'Data IPO'
};

const DEFAULT_FILTERS = {
    upside: 0,
    cagr: 0,
    cap: 10,
    deepValueOnly: false
};

const SortIcon: React.FC<{ columnKey: SortKey; activeKey: SortKey; sortDesc: boolean }> = ({
    columnKey,
    activeKey,
    sortDesc
}) => {
    if (activeKey !== columnKey) return <span style={{ opacity: 0.25 }}>↕</span>;
    return <span>{sortDesc ? '↓' : '↑'}</span>;
};

export const StockScreener: React.FC<ScreenerProps> = ({ onToggleChart, onOpenInsight, selectedSymbols }) => {
    const [stocks, setStocks] = useState<TopStockData[]>([]);
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [sortKey, setSortKey] = useState<SortKey>('upside');
    const [sortDesc, setSortDesc] = useState(true);

    const [filterUpside, setFilterUpside] = useState(DEFAULT_FILTERS.upside);
    const [filterCagr, setFilterCagr] = useState(DEFAULT_FILTERS.cagr);
    const [filterCap, setFilterCap] = useState(DEFAULT_FILTERS.cap);
    const [filterDeepValueOnly, setFilterDeepValueOnly] = useState(DEFAULT_FILTERS.deepValueOnly);

    const isInitialMount = React.useRef(true);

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

    const handleSort = (key: SortKey) => {
        if (sortKey === key) {
            setSortDesc(prev => !prev);
        } else {
            setSortKey(key);
            // Bardziej intuicyjny domyślny kierunek sortowania
            const defaultAsc = key === 'symbol' || key === 'psgRatio' || key === 'psgPercentile';
            setSortDesc(!defaultAsc);
        }
    };

    const hasCustomFilters =
        filterUpside !== DEFAULT_FILTERS.upside ||
        filterCagr !== DEFAULT_FILTERS.cagr ||
        filterCap !== DEFAULT_FILTERS.cap ||
        filterDeepValueOnly !== DEFAULT_FILTERS.deepValueOnly;

    const resetFilters = () => {
        setFilterUpside(DEFAULT_FILTERS.upside);
        setFilterCagr(DEFAULT_FILTERS.cagr);
        setFilterCap(DEFAULT_FILTERS.cap);
        setFilterDeepValueOnly(DEFAULT_FILTERS.deepValueOnly);
    };

    const sortedStocks = useMemo(() => {
        const filtered = filterDeepValueOnly
            ? stocks.filter(s => s.psgPercentile !== null && s.psgPercentile !== undefined && s.psgPercentile <= 20)
            : stocks;

        return [...filtered].sort((a, b) => {
            const rawA = a[sortKey];
            const rawB = b[sortKey];
            const aMissing = rawA === null || rawA === undefined || rawA === '';
            const bMissing = rawB === null || rawB === undefined || rawB === '';

            // Brakujące wartości zawsze na końcu listy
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
    }, [stocks, filterDeepValueOnly, sortKey, sortDesc]);

    const isDipStock = (stock: TopStockData) =>
        stock.psgPercentile !== null && stock.psgPercentile !== undefined && stock.psgPercentile <= 20;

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
                            className={`screener-dip-toggle ${filterDeepValueOnly ? 'active' : ''}`}
                            onClick={() => setFilterDeepValueOnly(prev => !prev)}
                            aria-pressed={filterDeepValueOnly}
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

                <div className="screener-filters">
                    <div className="filter-group">
                        <label htmlFor="filter-upside">
                            <span>Min. Upside</span>
                            <strong>{filterUpside}%</strong>
                        </label>
                        <input
                            id="filter-upside"
                            type="range"
                            min="0"
                            max="100"
                            step="5"
                            value={filterUpside}
                            onChange={(e) => setFilterUpside(parseInt(e.target.value, 10))}
                        />
                    </div>
                    <div className="filter-group">
                        <label htmlFor="filter-cagr">
                            <span>Min. CAGR 2Y</span>
                            <strong>{filterCagr}%</strong>
                        </label>
                        <input
                            id="filter-cagr"
                            type="range"
                            min="0"
                            max="100"
                            step="5"
                            value={filterCagr}
                            onChange={(e) => setFilterCagr(parseInt(e.target.value, 10))}
                        />
                    </div>
                    <div className="filter-group">
                        <label htmlFor="filter-cap">
                            <span>Min. Market Cap</span>
                            <strong>${filterCap}B</strong>
                        </label>
                        <input
                            id="filter-cap"
                            type="range"
                            min="0"
                            max="100"
                            step="1"
                            value={filterCap}
                            onChange={(e) => setFilterCap(parseInt(e.target.value, 10))}
                        />
                    </div>
                </div>
            </div>

            <div className="screener-meta-bar">
                <span>
                    Wyniki: <strong style={{ color: 'var(--text-main)' }}>{sortedStocks.length}</strong>
                </span>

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
                                Symbol <SortIcon columnKey="symbol" activeKey={sortKey} sortDesc={sortDesc} />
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

                            return (
                                <tr
                                    key={stock.symbol}
                                    className={`screener-row ${isSelected ? 'selected' : ''}`}
                                    onClick={() => onOpenInsight(stock.symbol)}
                                >
                                    <td>
                                        <span className="screener-symbol-cell">
                                            {isDip && <span title="Dołek wyceny (PSG poniżej 20. percentyla)">💎</span>}
                                            <span>{stock.symbol}</span>
                                        </span>
                                    </td>
                                    <td className="num screener-price">${stock.price?.toFixed(2)}</td>
                                    <td className="num">{(stock.upside * 100).toFixed(1)}%</td>
                                    <td className="num">{(stock.cagr2YForward * 100).toFixed(1)}%</td>
                                    <td className="num">
                                        <span className="screener-psg-cell">
                                            <span style={{ fontWeight: 500 }}>{stock.psgRatio?.toFixed(2)}</span>
                                            {stock.psgPercentile !== null && stock.psgPercentile !== undefined && (
                                                <span
                                                    className={`psg-badge ${isDip ? 'dip' : ''}`}
                                                    title={`Percentyl historyczny PSG: ${stock.psgPercentile}%. ${isDip ? 'Dołek wyceny (okazja)!' : ''}`}
                                                >
                                                    {isDip ? `🔥 P${stock.psgPercentile}` : `P${stock.psgPercentile}`}
                                                </span>
                                            )}
                                        </span>
                                    </td>
                                    <td style={{ color: 'var(--text-muted)' }}>
                                        {stock.ipoDate ? stock.ipoDate.split('T')[0] : 'Brak'}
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

                        return (
                            <div
                                key={stock.symbol}
                                className={`stock-mobile-card ${isSelected ? 'selected' : ''}`}
                                onClick={() => onOpenInsight(stock.symbol)}
                            >
                                <div className="stock-mobile-card-top">
                                    <span className="screener-symbol-cell" style={{ fontSize: '1.1rem' }}>
                                        {isDip && <span title="Dołek wyceny">💎</span>}
                                        <span>{stock.symbol}</span>
                                    </span>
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
                                        <span className="stock-mobile-metric-val">
                                            {(stock.cagr2YForward * 100).toFixed(1)}%
                                        </span>
                                    </div>
                                    <div className="stock-mobile-metric">
                                        <span className="stock-mobile-metric-label">PSG</span>
                                        <span className="stock-mobile-metric-val">
                                            <span>{stock.psgRatio?.toFixed(2)}</span>
                                            {stock.psgPercentile !== null && stock.psgPercentile !== undefined && (
                                                <span className={`psg-badge ${isDip ? 'dip' : ''}`}>
                                                    {isDip ? `🔥 P${stock.psgPercentile}` : `P${stock.psgPercentile}`}
                                                </span>
                                            )}
                                        </span>
                                    </div>
                                </div>

                                <div className="stock-mobile-card-footer">
                                    <span className="stock-mobile-ipo">
                                        IPO: {stock.ipoDate ? stock.ipoDate.split('T')[0] : 'Brak'}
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
