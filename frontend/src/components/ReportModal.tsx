import React, { useEffect, useState } from 'react';
import type { QuoteInfo } from '../types';
import { MarkdownText } from './MarkdownText';

type ReportModalProps = {
    watchlist: string[];
    onClose: () => void;
    onGoToChart: (symbol: string) => void;
    onGoToWatchlistChart: () => void;
    onOpenCompany: (symbol: string) => void;
};

export const ReportModal: React.FC<ReportModalProps> = ({
    watchlist,
    onClose,
    onGoToChart,
    onGoToWatchlistChart,
    onOpenCompany
}) => {
    const [quotes, setQuotes] = useState<QuoteInfo[]>([]);
    const [loadingQuotes, setLoadingQuotes] = useState(true);
    const [quotesError, setQuotesError] = useState<string | null>(null);

    const [report, setReport] = useState<string | null>(null);
    const [reportError, setReportError] = useState<string | null>(null);
    const [loadingReport, setLoadingReport] = useState(false);

    useEffect(() => {
        const controller = new AbortController();

        const fetchQuotes = async () => {
            if (watchlist.length === 0) {
                setLoadingQuotes(false);
                return;
            }
            setLoadingQuotes(true);
            setQuotesError(null);
            try {
                const res = await fetch('/api/portfolio/quotes', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ symbols: watchlist }),
                    signal: controller.signal
                });
                if (!res.ok) {
                    throw new Error('Nie udało się pobrać aktualnych notowań.');
                }
                const data = await res.json();
                setQuotes(data.quotes || []);
            } catch (err: unknown) {
                if (err instanceof Error && err.name === 'AbortError') return;
                setQuotesError(err instanceof Error ? err.message : 'Błąd pobierania notowań.');
            } finally {
                if (!controller.signal.aborted) {
                    setLoadingQuotes(false);
                }
            }
        };

        fetchQuotes();
        return () => controller.abort();
    }, [watchlist]);

    const handleGenerateAiReport = async () => {
        if (watchlist.length === 0) return;
        setLoadingReport(true);
        setReportError(null);
        try {
            const res = await fetch('/api/portfolio/summary', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ symbols: watchlist })
            });
            const data = await res.json().catch(() => null);
            if (!res.ok) {
                setReportError(data?.error || 'Wystąpił błąd podczas generowania raportu.');
                return;
            }
            if (data?.report) {
                setReport(data.report);
            } else {
                setReportError('Serwer nie zwrócił treści raportu.');
            }
        } catch (err: unknown) {
            setReportError(err instanceof Error ? `Błąd połączenia z serwerem: ${err.message}` : 'Błąd połączenia z serwerem.');
        } finally {
            setLoadingReport(false);
        }
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div
                className="modal-content modal-content-wide"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label="Raport Tygodnia"
            >
                <button type="button" className="modal-close" onClick={onClose} aria-label="Zamknij">×</button>
                <div className="modal-header-container">
                    <h2 className="modal-title modal-title-report">
                        ✨ Raport Tygodnia
                    </h2>
                </div>

                <div style={{ marginBottom: '1.75rem' }}>
                    <div className="report-section-header">
                        <h3 className="report-section-title">
                            Twoje obserwowane spółki ({watchlist.length})
                        </h3>
                        {watchlist.length > 0 && (
                            <button
                                type="button"
                                className="btn-watchlist-chart"
                                onClick={onGoToWatchlistChart}
                                title="Przejdź do dedykowanego wykresu ze wszystkimi obserwowanymi spółkami"
                            >
                                📈 Wykres wszystkich obserwowanych
                            </button>
                        )}
                    </div>

                    {loadingQuotes ? (
                        <div style={{ padding: '1.75rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                            Pobieranie aktualnych notowań<span className="loading-dots" />
                        </div>
                    ) : quotesError ? (
                        <div className="modal-section-error">⚠️ {quotesError}</div>
                    ) : (
                        <div className="table-scroll-wrapper">
                            <table className="report-table-container">
                                <thead>
                                    <tr className="report-tr-head">
                                        <th className="report-th">Symbol</th>
                                        <th className="report-th" style={{ textAlign: 'right' }}>Cena</th>
                                        <th className="report-th" style={{ textAlign: 'right' }}>Zmiana (1D)</th>
                                        <th className="report-th" style={{ textAlign: 'center' }}>Akcje</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {quotes.map(q => (
                                        <tr key={q.symbol} className="report-tr">
                                            <td className="report-td" style={{ fontWeight: 700, color: 'var(--accent)' }}>{q.symbol}</td>
                                            <td className="report-td" style={{ textAlign: 'right' }}>
                                                {typeof q.price === 'number' ? `$${q.price.toFixed(2)}` : '-'}
                                            </td>
                                            <td
                                                className="report-td"
                                                style={{
                                                    textAlign: 'right',
                                                    color: (q.changePercent ?? 0) >= 0 ? 'var(--success)' : 'var(--danger)',
                                                    fontWeight: 700
                                                }}
                                            >
                                                {typeof q.changePercent === 'number'
                                                    ? `${q.changePercent >= 0 ? '+' : ''}${q.changePercent.toFixed(2)}%`
                                                    : '-'}
                                            </td>
                                            <td className="report-td" style={{ textAlign: 'center' }}>
                                                <div className="report-actions-cell">
                                                    <button
                                                        type="button"
                                                        className="btn-desc"
                                                        onClick={() => onOpenCompany(q.symbol)}
                                                        title={`Zobacz raport i podsumowanie AI dla ${q.symbol}`}
                                                    >
                                                        📄 Opis
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn-chart"
                                                        onClick={() => onGoToChart(q.symbol)}
                                                    >
                                                        📈 Wykres
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                    {quotes.length === 0 && (
                                        <tr>
                                            <td className="report-td" colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                                                Brak danych.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                <div style={{ marginTop: '1.5rem', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '1.5rem' }}>
                    {!report && !loadingReport && (
                        <div style={{ textAlign: 'center' }}>
                            <button
                                type="button"
                                className="btn-generate-report"
                                onClick={handleGenerateAiReport}
                            >
                                ⚡ Generuj Inteligentny Raport
                            </button>
                            <p style={{ marginTop: '0.85rem', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                                AI przeanalizuje najnowsze trendy i kontekst rynkowy dla wszystkich powyższych spółek.
                            </p>
                        </div>
                    )}

                    {reportError && !loadingReport && (
                        <div className="modal-section-error" style={{ marginTop: '1rem' }}>
                            ⚠️ {reportError}
                        </div>
                    )}

                    {loadingReport && (
                        <div style={{ textAlign: 'center', margin: '1.5rem 0', color: 'var(--text-muted)' }}>
                            <div className="loading-dots" style={{ fontSize: '1.5rem', color: 'var(--purple)' }} />
                            <p style={{ marginTop: '0.8rem' }}>AI analizuje rynki i przygotowuje raport dla Twojego portfela...</p>
                            <p style={{ fontSize: '0.85rem', opacity: 0.7 }}>To może zająć do kilkunastu sekund w zależności od liczby spółek.</p>
                        </div>
                    )}

                    {report && !loadingReport && (
                        <div className="ai-summary-box">
                            <h3 style={{ color: '#f472b6', marginTop: 0, marginBottom: '0.85rem' }}>Podsumowanie AI</h3>
                            <MarkdownText content={report} />
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
