import { useEffect, useMemo, useRef, useState } from 'react';
import './index.css';
import { SearchBar } from './components/SearchBar';
import { MetricsChart } from './components/MetricsChart';
import { Sidebar } from './components/Sidebar';
import { StockScreener } from './components/StockScreener';
import { CompanyModal } from './components/CompanyModal';
import { ReportModal } from './components/ReportModal';
import { EarningsCalendarModal } from './components/EarningsCalendarModal';
import type { Company, StockData, QuoteInfo, MetricOverlaySettings } from './types';
import { formatDaysUntil, getDaysUntilDate, readStorageJson, writeStorageJson } from './utils/format';

type ViewMode = 'chart' | 'screener' | 'watchlist';

// Pomocnik do parsowania stanu z aktualnego adresu URL i localStorage
function parseInitialRoute(): {
    initialCompany: string | null;
    initialView: ViewMode;
    initialSymbols: string[];
} {
    const pathname = window.location.pathname;
    const searchParams = new URLSearchParams(window.location.search);

    const companyMatch = pathname.match(/^\/(?:company|symbols)\/([A-Za-z0-9._-]+)/i);
    const initialCompany = companyMatch ? companyMatch[1].toUpperCase() : null;

    let initialView: ViewMode = 'screener';
    if (pathname.startsWith('/watchlist-chart') || searchParams.get('from') === 'watchlist') {
        initialView = 'watchlist';
    } else if (pathname.startsWith('/chart') || searchParams.get('from') === 'chart') {
        initialView = 'chart';
    } else if (pathname.startsWith('/screener')) {
        initialView = 'screener';
    }

    const symbolsParam = searchParams.get('symbols');
    let initialSymbols: string[] = [];
    if (symbolsParam) {
        initialSymbols = Array.from(
            new Set(
                symbolsParam
                    .split(',')
                    .map(s => s.trim().toUpperCase())
                    .filter(Boolean)
            )
        );
        writeStorageJson('selectedChartSymbols', initialSymbols);
    } else {
        const saved = readStorageJson<string[]>('selectedChartSymbols', []);
        if (Array.isArray(saved)) {
            initialSymbols = saved.filter(s => typeof s === 'string');
        }
    }

    return {
        initialCompany,
        initialView,
        initialSymbols
    };
}

function buildUrl(view: ViewMode, company: string | null, symbols: string[]) {
    let path: string;
    const params = new URLSearchParams();

    if (company) {
        path = `/company/${company}`;
        if (view === 'chart') {
            params.set('from', 'chart');
            if (symbols.length > 0) {
                params.set('symbols', symbols.join(','));
            }
        } else if (view === 'watchlist') {
            params.set('from', 'watchlist');
        }
    } else if (view === 'watchlist') {
        path = '/watchlist-chart';
    } else if (view === 'chart') {
        path = '/chart';
        if (symbols.length > 0) {
            params.set('symbols', symbols.join(','));
        }
    } else {
        path = '/screener';
    }

    const query = params.toString() ? `?${params.toString()}` : '';
    return `${path}${query}`;
}

function App() {
    const [initialRoute] = useState(() => parseInitialRoute());

    const [companies, setCompanies] = useState<Company[]>([]);
    const [selectedSymbols, setSelectedSymbols] = useState<string[]>(initialRoute.initialSymbols);
    const [hiddenSymbols, setHiddenSymbols] = useState<string[]>([]);
    const [watchlist, setWatchlist] = useState<string[]>(() => {
        const saved = readStorageJson<string[]>('trackedStocks', []);
        return Array.isArray(saved) ? saved.filter(s => typeof s === 'string') : [];
    });
    const [stockDataMap, setStockDataMap] = useState<Record<string, StockData[]>>({});
    const inFlightSymbolsRef = useRef<Set<string>>(new Set());

    const [loadingCompanies, setLoadingCompanies] = useState(true);
    const [loadingData, setLoadingData] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [activeMetrics, setActiveMetrics] = useState<string[]>(['upside']);
    const [insightSymbol, setInsightSymbol] = useState<string | null>(initialRoute.initialCompany);

    const [viewMode, setViewMode] = useState<ViewMode>(initialRoute.initialView);
    const [reportModalOpen, setReportModalOpen] = useState(false);
    const [calendarModalOpen, setCalendarModalOpen] = useState(false);

    const [watchlistQuotes, setWatchlistQuotes] = useState<QuoteInfo[]>([]);
    const [dismissedToasts, setDismissedToasts] = useState<string[]>([]);

    const [overlaySettings, setOverlaySettings] = useState<Record<string, MetricOverlaySettings>>({});

    // Nawigacja: przełączanie widoków głównych (Skaner / Wykresy / Obserwowane)
    const handleSwitchView = (newView: ViewMode, overrideSymbols?: string[]) => {
        const symbolsToUse = overrideSymbols ?? selectedSymbols;
        setViewMode(newView);
        setInsightSymbol(null);
        const targetUrl = buildUrl(newView, null, symbolsToUse);
        window.history.pushState({ view: newView }, '', targetUrl);
    };

    // Nawigacja: otwieranie karty spółki
    const handleOpenInsight = (symbol: string) => {
        const sym = symbol.toUpperCase();
        setInsightSymbol(sym);
        const targetUrl = buildUrl(viewMode, sym, selectedSymbols);
        window.history.pushState({ view: viewMode, company: sym }, '', targetUrl);
    };

    // Nawigacja: zamykanie karty spółki
    const handleCloseInsight = () => {
        setInsightSymbol(null);
        const targetUrl = buildUrl(viewMode, null, selectedSymbols);
        window.history.pushState({ view: viewMode }, '', targetUrl);
    };

    // Synchronizacja spółek na wykresie z localStorage i query params
    const updateSelectedSymbolsAndUrl = (newSymbols: string[]) => {
        setSelectedSymbols(newSymbols);
        writeStorageJson('selectedChartSymbols', newSymbols);

        const targetUrl = buildUrl(viewMode, insightSymbol, newSymbols);
        window.history.replaceState({ view: viewMode, company: insightSymbol }, '', targetUrl);
    };

    // Obsługa przycisków Wstecz / Dalej w przeglądarce (popstate)
    useEffect(() => {
        const handlePopState = () => {
            const route = parseInitialRoute();
            setViewMode(route.initialView);
            setInsightSymbol(route.initialCompany);
            setSelectedSymbols(route.initialSymbols);
        };

        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, []);

    // Normalizacja URL przy pierwszym wejściu (np. '/' -> '/screener')
    useEffect(() => {
        const targetUrl = buildUrl(initialRoute.initialView, initialRoute.initialCompany, initialRoute.initialSymbols);
        const currentFull = window.location.pathname + window.location.search;
        if (currentFull !== targetUrl) {
            window.history.replaceState({ view: initialRoute.initialView, company: initialRoute.initialCompany }, '', targetUrl);
        }
    }, [initialRoute]);

    // Globalna obsługa klawisza Escape dla modali
    useEffect(() => {
        const anyModalOpen = Boolean(insightSymbol || reportModalOpen || calendarModalOpen);
        if (!anyModalOpen) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (insightSymbol) {
                setInsightSymbol(null);
                const targetUrl = buildUrl(viewMode, null, selectedSymbols);
                window.history.pushState({ view: viewMode }, '', targetUrl);
            } else if (calendarModalOpen) {
                setCalendarModalOpen(false);
            } else if (reportModalOpen) {
                setReportModalOpen(false);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [insightSymbol, reportModalOpen, calendarModalOpen, viewMode, selectedSymbols]);

    // Blokada scrolla tła, gdy modal jest otwarty (ważne na telefonach)
    useEffect(() => {
        const anyModalOpen = Boolean(insightSymbol || reportModalOpen || calendarModalOpen);
        if (!anyModalOpen) return;

        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prevOverflow;
        };
    }, [insightSymbol, reportModalOpen, calendarModalOpen]);

    const handleUpdateOverlaySettings = (metric: string, update: Partial<MetricOverlaySettings>) => {
        setOverlaySettings(prev => {
            const current = prev[metric] || {
                showMean: false,
                showMedian: false,
                showChannel: false,
                channelLowerPercentile: 20,
                channelUpperPercentile: 80
            };
            return {
                ...prev,
                [metric]: { ...current, ...update }
            };
        });
    };

    // Pobieranie danych dla obserwowanych spółek (w tym earningsDate)
    useEffect(() => {
        const controller = new AbortController();
        const fetchWatchlistQuotes = async () => {
            if (watchlist.length === 0) {
                setWatchlistQuotes([]);
                return;
            }
            try {
                const res = await fetch('/api/portfolio/quotes', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ symbols: watchlist }),
                    signal: controller.signal
                });
                if (res.ok) {
                    const data = await res.json();
                    setWatchlistQuotes(data.quotes || []);
                }
            } catch (err: unknown) {
                if (err instanceof Error && err.name === 'AbortError') return;
                console.error('Error fetching watchlist quotes:', err);
            }
        };

        const timeoutId = setTimeout(fetchWatchlistQuotes, 400);

        return () => {
            clearTimeout(timeoutId);
            controller.abort();
        };
    }, [watchlist]);

    const upcomingEarnings = useMemo(() => {
        return watchlistQuotes
            .map(q => {
                if (!q.earningsDate) return null;
                const diffDays = getDaysUntilDate(q.earningsDate);
                if (diffDays === null || diffDays < 0 || diffDays > 7) return null;
                if (dismissedToasts.includes(q.symbol)) return null;
                return { ...q, diffDays };
            })
            .filter((item): item is QuoteInfo & { diffDays: number } => item !== null)
            .sort((a, b) => a.diffDays - b.diffDays);
    }, [watchlistQuotes, dismissedToasts]);

    const dismissToast = (symbol: string) => {
        setDismissedToasts(prev => [...prev, symbol]);
    };

    const handleGenerateReport = () => {
        if (watchlist.length === 0) return;
        setReportModalOpen(true);
    };

    const toggleMetric = (metric: string) => {
        setActiveMetrics(prev =>
            prev.includes(metric)
                ? prev.filter(m => m !== metric)
                : [...prev, metric]
        );
    };

    const handleSelectSymbol = (symbol: string) => {
        const newSymbols = selectedSymbols.includes(symbol)
            ? selectedSymbols.filter(s => s !== symbol)
            : [...selectedSymbols, symbol];
        updateSelectedSymbolsAndUrl(newSymbols);
    };

    const handleRemoveSymbol = (symbol: string) => {
        const newSymbols = selectedSymbols.filter(s => s !== symbol);
        setHiddenSymbols(prev => prev.filter(s => s !== symbol));
        updateSelectedSymbolsAndUrl(newSymbols);
    };

    const handleToggleVisibility = (symbol: string) => {
        setHiddenSymbols(prev =>
            prev.includes(symbol)
                ? prev.filter(s => s !== symbol)
                : [...prev, symbol]
        );
    };

    const handleToggleWatch = (symbol: string) => {
        setWatchlist(prev => {
            const newList = prev.includes(symbol)
                ? prev.filter(s => s !== symbol)
                : [...prev, symbol];
            writeStorageJson('trackedStocks', newList);
            return newList;
        });
    };

    // Pobranie listy spółek
    useEffect(() => {
        const controller = new AbortController();
        const fetchCompanies = async () => {
            try {
                const response = await fetch('/api/companies', { signal: controller.signal });
                if (!response.ok) throw new Error('Błąd pobierania listy spółek');
                const result = await response.json();
                setCompanies(result);
            } catch (err: unknown) {
                if (err instanceof Error && err.name === 'AbortError') return;
                setError(err instanceof Error ? err.message : 'Nieznany błąd pobierania spółek');
            } finally {
                if (!controller.signal.aborted) {
                    setLoadingCompanies(false);
                }
            }
        };
        fetchCompanies();
        return () => controller.abort();
    }, []);

    // Pobranie danych wykresu (bez stale closure przy równoczesnych kliknięciach)
    const symbolsToRender = viewMode === 'watchlist' ? watchlist : selectedSymbols;
    useEffect(() => {
        if (viewMode === 'screener') return;

        const symbolsToFetch = viewMode === 'watchlist' ? watchlist : selectedSymbols;
        const missingSymbols = symbolsToFetch.filter(
            s => !stockDataMap[s] && !inFlightSymbolsRef.current.has(s)
        );
        if (missingSymbols.length === 0) return;

        let cancelled = false;
        missingSymbols.forEach(s => inFlightSymbolsRef.current.add(s));
        setLoadingData(true);

        Promise.allSettled(
            missingSymbols.map(async (symbol) => {
                const res = await fetch(`/api/stocks?symbol=${encodeURIComponent(symbol)}`);
                if (!res.ok) throw new Error(`Nie udało się pobrać danych dla ${symbol}`);
                const data: StockData[] = await res.json();
                return { symbol, data };
            })
        ).then((results) => {
            const updates: Record<string, StockData[]> = {};
            const failedSymbols: string[] = [];

            results.forEach((result, index) => {
                const sym = missingSymbols[index];
                inFlightSymbolsRef.current.delete(sym);
                if (result.status === 'fulfilled') {
                    updates[result.value.symbol] = result.value.data;
                } else {
                    failedSymbols.push(sym);
                }
            });

            if (Object.keys(updates).length > 0) {
                setStockDataMap(prev => ({ ...prev, ...updates }));
            }

            if (!cancelled) {
                if (failedSymbols.length > 0) {
                    setError(`Nie udało się pobrać danych wykresu dla: ${failedSymbols.join(', ')}`);
                }
                setLoadingData(inFlightSymbolsRef.current.size > 0);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [selectedSymbols, watchlist, viewMode, stockDataMap]);

    // Scalenie danych po dacie
    const mergedData = useMemo(() => {
        const mergedDataMap: Record<string, Record<string, string | number | undefined>> = {};
        symbolsToRender.forEach(symbol => {
            const dataForSymbol = stockDataMap[symbol] || [];
            dataForSymbol.forEach(point => {
                if (!mergedDataMap[point.date]) {
                    mergedDataMap[point.date] = { date: point.date };
                }
                mergedDataMap[point.date][`${symbol}_price`] = point.price;
                mergedDataMap[point.date][`${symbol}_targetConsensus`] = point.targetConsensus;
                mergedDataMap[point.date][`${symbol}_cagr2YForward`] = point.cagr2YForward;
                mergedDataMap[point.date][`${symbol}_psRatioForward`] = point.psRatioForward;
                mergedDataMap[point.date][`${symbol}_psgRatio`] = point.psgRatio;
                mergedDataMap[point.date][`${symbol}_upside`] = point.upside;
            });
        });

        return Object.values(mergedDataMap).sort((a, b) =>
            String(a.date).localeCompare(String(b.date))
        );
    }, [symbolsToRender, stockDataMap]);

    const visibleChartSymbols = useMemo(
        () => symbolsToRender.filter(s => !hiddenSymbols.includes(s)),
        [symbolsToRender, hiddenSymbols]
    );

    return (
        <div className="layout-container">
            <aside className="sidebar-controls">
                <div className="brand-header">
                    <h1>Stock Tracker</h1>
                    <p className="subtitle">Monitorowanie wskaźników i estymat analityków</p>
                </div>

                <SearchBar
                    companies={companies}
                    onSelectCompany={handleOpenInsight}
                />

                <nav className="view-mode-toggles" aria-label="Widoki aplikacji">
                    <button
                        type="button"
                        className={`view-toggle-btn ${viewMode === 'screener' ? 'active' : ''}`}
                        onClick={() => handleSwitchView('screener')}
                    >
                        🏆 Skaner
                    </button>
                    <button
                        type="button"
                        className={`view-toggle-btn ${viewMode === 'chart' ? 'active' : ''}`}
                        onClick={() => handleSwitchView('chart')}
                    >
                        📈 Wykresy
                    </button>
                    <button
                        type="button"
                        className={`view-toggle-btn ${viewMode === 'watchlist' ? 'active' : ''}`}
                        onClick={() => handleSwitchView('watchlist')}
                        title="Wykresy obserwowanych spółek"
                    >
                        ⭐ Obserwowane
                    </button>
                </nav>

                <div className="generate-report-container">
                    <button
                        type="button"
                        onClick={handleGenerateReport}
                        disabled={watchlist.length === 0}
                        className="app-action-primary"
                    >
                        ✨ Raport Tygodnia ({watchlist.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setCalendarModalOpen(true)}
                        disabled={watchlist.length === 0}
                        className="app-action-secondary"
                    >
                        📅 Kalendarz
                    </button>
                </div>

                {(viewMode === 'chart' || viewMode === 'watchlist') && (
                    <Sidebar
                        selectedSymbols={viewMode === 'watchlist' ? watchlist : selectedSymbols}
                        hiddenSymbols={hiddenSymbols}
                        companies={companies}
                        activeMetrics={activeMetrics}
                        toggleMetric={toggleMetric}
                        onRemoveSymbol={viewMode === 'watchlist' ? handleToggleWatch : handleRemoveSymbol}
                        onToggleVisibility={handleToggleVisibility}
                        onOpenInsightModal={handleOpenInsight}
                        overlaySettings={overlaySettings}
                        onUpdateOverlaySettings={handleUpdateOverlaySettings}
                        title={viewMode === 'watchlist' ? `Obserwowane spółki (${watchlist.length})` : undefined}
                        isWatchlistMode={viewMode === 'watchlist'}
                    />
                )}
            </aside>

            <main className="main-content">
                {error && (
                    <div className="error-banner" role="alert">
                        <span>⚠️ {error}</span>
                        <button
                            type="button"
                            className="error-banner-close"
                            onClick={() => setError(null)}
                            aria-label="Zamknij komunikat błędu"
                        >
                            ×
                        </button>
                    </div>
                )}

                {loadingCompanies && <div className="loading">Wczytywanie bazy spółek...</div>}

                {/* Kontener Skanera */}
                <div className="main-content-view" style={{ display: viewMode === 'screener' ? 'flex' : 'none' }}>
                    <StockScreener
                        companies={companies}
                        onToggleChart={handleSelectSymbol}
                        onOpenInsight={handleOpenInsight}
                        selectedSymbols={selectedSymbols}
                    />
                </div>

                {/* Kontener Wykresów (dla /chart oraz /watchlist-chart) */}
                {(viewMode === 'chart' || viewMode === 'watchlist') && (
                    <div className="main-content-view" style={{ display: 'flex' }}>
                        {symbolsToRender.length > 0 ? (
                            <div className="dashboard single-dashboard chart-dashboard">
                                {loadingData && mergedData.length === 0 ? (
                                    <div className="loading">Pobieranie danych giełdowych...</div>
                                ) : (
                                    <MetricsChart
                                        data={mergedData}
                                        selectedSymbols={visibleChartSymbols}
                                        activeMetrics={activeMetrics}
                                        overlaySettings={overlaySettings}
                                    />
                                )}
                            </div>
                        ) : (
                            !loadingCompanies && (
                                <div className="empty-state app-empty-state">
                                    {viewMode === 'watchlist'
                                        ? 'Brak obserwowanych spółek w portfelu. Dodaj spółki do obserwowanych w Skanerze lub w modalu spółki.'
                                        : 'Wyszukaj i dodaj spółki z panelu bocznego lub kliknij spółkę w Skanerze, aby zobaczyć i porównać profesjonalne wykresy.'}
                                </div>
                            )
                        )}
                    </div>
                )}

                {reportModalOpen && (
                    <ReportModal
                        watchlist={watchlist}
                        onClose={() => setReportModalOpen(false)}
                        onGoToChart={(symbol) => {
                            const nextSymbols = selectedSymbols.includes(symbol)
                                ? selectedSymbols
                                : [...selectedSymbols, symbol];
                            updateSelectedSymbolsAndUrl(nextSymbols);
                            handleSwitchView('chart', nextSymbols);
                            setReportModalOpen(false);
                        }}
                        onGoToWatchlistChart={() => {
                            handleSwitchView('watchlist');
                            setReportModalOpen(false);
                        }}
                        onOpenCompany={(symbol) => handleOpenInsight(symbol)}
                    />
                )}

                {calendarModalOpen && (
                    <EarningsCalendarModal
                        quotes={watchlistQuotes}
                        onClose={() => setCalendarModalOpen(false)}
                        onGoToCompany={(symbol) => handleOpenInsight(symbol)}
                    />
                )}

                {/* Wspólny Modal Spółki (zawsze na samym wierzchu) */}
                {insightSymbol && (
                    <CompanyModal
                        symbol={insightSymbol}
                        isSelected={selectedSymbols.includes(insightSymbol)}
                        onClose={handleCloseInsight}
                        onToggleChart={() => handleSelectSymbol(insightSymbol)}
                        onGoToChart={() => {
                            const nextSymbols = selectedSymbols.includes(insightSymbol)
                                ? selectedSymbols
                                : [...selectedSymbols, insightSymbol];
                            updateSelectedSymbolsAndUrl(nextSymbols);
                            handleSwitchView('chart', nextSymbols);
                            setReportModalOpen(false);
                            setCalendarModalOpen(false);
                        }}
                        isWatched={watchlist.includes(insightSymbol)}
                        onToggleWatch={() => handleToggleWatch(insightSymbol)}
                    />
                )}

                {/* Toasty powiadomień */}
                {upcomingEarnings.length > 0 && (
                    <div className="toast-container" aria-live="polite">
                        {upcomingEarnings.map(q => (
                            <div key={`toast-${q.symbol}`} className="earnings-toast">
                                <div className="toast-icon">📅</div>
                                <div className="toast-content">
                                    <strong>{q.symbol}</strong>
                                    <span>Wyniki: {formatDaysUntil(q.diffDays)}</span>
                                </div>
                                <button
                                    type="button"
                                    className="toast-close"
                                    onClick={() => dismissToast(q.symbol)}
                                    aria-label={`Zamknij powiadomienie dla ${q.symbol}`}
                                >
                                    ×
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </main>
        </div>
    );
}

export default App;
