import React, { useEffect, useState } from 'react';
import type { StockData } from '../types';
import { MarkdownText } from './MarkdownText';

type CompanyModalProps = {
    symbol: string;
    isSelected: boolean;
    onClose: () => void;
    onToggleChart: () => void;
    onGoToChart: () => void;
    isWatched: boolean;
    onToggleWatch: () => void;
};

const CompanyModalContent: React.FC<CompanyModalProps> = ({
    symbol,
    isSelected,
    onClose,
    onToggleChart,
    onGoToChart,
    isWatched,
    onToggleWatch
}) => {
    const [loadingSummary, setLoadingSummary] = useState(true);
    const [summaryError, setSummaryError] = useState<string | null>(null);
    const [summary, setSummary] = useState<string>('');
    const [metrics, setMetrics] = useState<StockData | null>(null);
    const [earningsDate, setEarningsDate] = useState<string | null>(null);
    const [livePrice, setLivePrice] = useState<number | null>(null);
    const [liveChangePercent, setLiveChangePercent] = useState<number | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;

        // Równoległe pobieranie wszystkich danych (bez blokowania metryk przez AI)
        const summaryPromise = fetch(`/api/companies/${encodeURIComponent(symbol)}/summary`, { signal })
            .then(async (res) => {
                if (!res.ok) {
                    const errBody = await res.json().catch(() => null);
                    throw new Error(errBody?.error || 'Nie udało się pobrać podsumowania AI.');
                }
                return res.json();
            })
            .then((data) => {
                if (!signal.aborted) {
                    setSummary(data.aiSummary || '');
                }
            })
            .catch((err: unknown) => {
                if (signal.aborted) return;
                setSummaryError(err instanceof Error ? err.message : 'Błąd pobierania podsumowania AI.');
            })
            .finally(() => {
                if (!signal.aborted) {
                    setLoadingSummary(false);
                }
            });

        const historyPromise = fetch(`/api/stocks?symbol=${encodeURIComponent(symbol)}`, { signal })
            .then(async (res) => {
                if (!res.ok) return null;
                return res.json() as Promise<StockData[]>;
            })
            .then((history) => {
                if (!signal.aborted && history && history.length > 0) {
                    setMetrics(history[history.length - 1]);
                }
            })
            .catch(() => {
                // Brak historii nie blokuje widoku
            });

        const quotePromise = fetch('/api/portfolio/quotes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ symbols: [symbol] }),
            signal
        })
            .then(async (res) => {
                if (!res.ok) return null;
                return res.json();
            })
            .then((quoteData) => {
                if (!signal.aborted && quoteData?.quotes?.length > 0) {
                    const q = quoteData.quotes[0];
                    if (typeof q.price === 'number') setLivePrice(q.price);
                    if (typeof q.changePercent === 'number') setLiveChangePercent(q.changePercent);
                    if (q.earningsDate) {
                        const dateObj = new Date(q.earningsDate);
                        if (!Number.isNaN(dateObj.getTime())) {
                            setEarningsDate(dateObj.toLocaleDateString('pl-PL'));
                        }
                    }
                }
            })
            .catch(() => {
                // Live quote jest opcjonalne
            });

        void Promise.allSettled([summaryPromise, historyPromise, quotePromise]);

        return () => controller.abort();
    }, [symbol]);

    return (
        <div className="modal-overlay company-modal-overlay" onClick={onClose}>
            <div
                className="modal-content"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label={`Raport spółki ${symbol}`}
            >
                <button type="button" className="modal-close" onClick={onClose} aria-label="Zamknij">×</button>
                <div className="modal-header-container">
                    <h2 className="modal-title modal-title-company">
                        ✨ Raport Spółki: {symbol}
                    </h2>
                    <div className="modal-actions">
                        <button
                            type="button"
                            className={`action-btn action-btn-watch ${isWatched ? 'active' : ''}`}
                            onClick={onToggleWatch}
                        >
                            {isWatched ? '⭐ Obserwowana' : '☆ Obserwuj'}
                        </button>

                        <button
                            type="button"
                            className={`action-btn action-btn-chart ${isSelected ? 'active' : ''}`}
                            onClick={onToggleChart}
                        >
                            {isSelected ? 'Usuń z wykresów' : '+ Do wykresów'}
                        </button>

                        <button
                            type="button"
                            className="action-btn action-btn-go"
                            onClick={onGoToChart}
                        >
                            📈 Wykresy
                        </button>
                    </div>
                </div>

                {metrics && (
                    <div className="stats-grid">
                        <div className="stat-card">
                            <div className="stat-label">Zamknięcie (D-1)</div>
                            <div className="stat-value stat-value-primary">${metrics.price?.toFixed(2)}</div>
                            {livePrice !== null && (
                                <div className="stat-live-row">
                                    <span className="stat-label">Live:</span>
                                    <span className="stat-live-price">${livePrice.toFixed(2)}</span>
                                    {liveChangePercent !== null && (
                                        <span className={liveChangePercent >= 0 ? 'stat-change-pos' : 'stat-change-neg'}>
                                            ({liveChangePercent >= 0 ? '+' : ''}{liveChangePercent.toFixed(2)}%)
                                        </span>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="stat-card">
                            <div className="stat-label">Upside</div>
                            <div className="stat-value">{metrics.upside?.toFixed(1)}%</div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-label">CAGR 2Y</div>
                            <div className="stat-value">{metrics.cagr2YForward?.toFixed(1)}%</div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-label">PSG</div>
                            <div className="stat-value">{metrics.psgRatio?.toFixed(2)}</div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-label">Kolejne wyniki</div>
                            {earningsDate ? (
                                <div className="stat-value stat-value-warning">{earningsDate}</div>
                            ) : (
                                <div className="stat-value stat-value-muted">Brak daty</div>
                            )}
                        </div>
                    </div>
                )}

                {loadingSummary ? (
                    <div className="loading" style={{ marginTop: '1.5rem', marginBottom: '1rem' }}>
                        Trwa odpytywanie Gemini<span className="loading-dots" />
                    </div>
                ) : summaryError ? (
                    <div className="modal-section-error">⚠️ {summaryError}</div>
                ) : (
                    <div className="ai-summary-box">
                        {summary ? (
                            <MarkdownText content={summary} className="ai-summary-text" />
                        ) : (
                            <div style={{ color: 'var(--text-muted)' }}>Brak podsumowania dla tej spółki.</div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export const CompanyModal: React.FC<CompanyModalProps> = (props) => (
    <CompanyModalContent key={props.symbol} {...props} />
);
