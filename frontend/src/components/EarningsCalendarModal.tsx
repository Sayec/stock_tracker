import React from 'react';
import type { QuoteInfo } from '../types';
import { formatDaysUntil, getDaysUntilDate } from '../utils/format';

type EarningsCalendarModalProps = {
    quotes: QuoteInfo[];
    onClose: () => void;
    onGoToCompany: (symbol: string) => void;
};

export const EarningsCalendarModal: React.FC<EarningsCalendarModalProps> = ({ quotes, onClose, onGoToCompany }) => {
    const upcoming = quotes
        .filter((q): q is QuoteInfo & { earningsDate: string } => Boolean(q.earningsDate))
        .map(q => ({
            ...q,
            dateObj: new Date(q.earningsDate),
            diffDays: getDaysUntilDate(q.earningsDate) ?? 999
        }))
        .filter(q => !Number.isNaN(q.dateObj.getTime()))
        .sort((a, b) => a.dateObj.getTime() - b.dateObj.getTime());

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div
                className="modal-content modal-content-compact"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label="Kalendarz Wyników"
            >
                <button type="button" className="modal-close" onClick={onClose} aria-label="Zamknij">×</button>
                <div className="modal-header-container">
                    <h2 className="modal-title modal-title-calendar">
                        📅 Kalendarz Wyników
                    </h2>
                </div>

                {upcoming.length === 0 ? (
                    <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem 1rem' }}>
                        Brak zaplanowanych wyników dla obserwowanych spółek.
                    </div>
                ) : (
                    <div className="calendar-list">
                        {upcoming.map(q => {
                            let statusClass = 'status-normal';
                            if (q.diffDays < 0) statusClass = 'status-past';
                            else if (q.diffDays <= 7) statusClass = 'status-soon';

                            return (
                                <div
                                    key={q.symbol}
                                    className="calendar-item"
                                    onClick={() => {
                                        onClose();
                                        onGoToCompany(q.symbol);
                                    }}
                                >
                                    <div className="calendar-date-box">
                                        <div className="calendar-month">
                                            {q.dateObj.toLocaleString('pl-PL', { month: 'short' }).toUpperCase()}
                                        </div>
                                        <div className="calendar-day">{q.dateObj.getDate()}</div>
                                    </div>
                                    <div className="calendar-info">
                                        <span className="calendar-symbol">{q.symbol}</span>
                                        <span className={`calendar-status ${statusClass}`}>
                                            {formatDaysUntil(q.diffDays)}
                                        </span>
                                        <span className="calendar-full-date">
                                            {q.dateObj.toLocaleDateString('pl-PL')}
                                        </span>
                                    </div>
                                    <div className="calendar-action">
                                        <span>👉 Raport</span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};
