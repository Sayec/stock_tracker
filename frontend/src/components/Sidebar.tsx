import React, { useState, useRef, useEffect } from 'react';
import type { Company, MetricOverlaySettings } from '../types';
import { clampPercentile } from '../utils/format';

type SidebarProps = {
    selectedSymbols: string[];
    hiddenSymbols: string[];
    companies: Company[];
    activeMetrics: string[];
    toggleMetric: (metric: string) => void;
    onRemoveSymbol: (symbol: string) => void;
    onToggleVisibility: (symbol: string) => void;
    onOpenInsightModal: (symbol: string) => void;
    overlaySettings: Record<string, MetricOverlaySettings>;
    onUpdateOverlaySettings: (metric: string, settings: Partial<MetricOverlaySettings>) => void;
    title?: string;
    isWatchlistMode?: boolean;
};

const METRICS_CONFIG = [
    { key: 'price', label: 'Cena' },
    { key: 'targetConsensus', label: 'Price Target' },
    { key: 'upside', label: 'Analyst Upside' },
    { key: 'cagr2YForward', label: '2Y CAGR Forward' },
    { key: 'psRatioForward', label: 'P/S 2Y Forward' },
    { key: 'psgRatio', label: 'PSG Ratio' },
];

export const Sidebar: React.FC<SidebarProps> = ({
    selectedSymbols,
    hiddenSymbols,
    companies,
    activeMetrics,
    toggleMetric,
    onRemoveSymbol,
    onToggleVisibility,
    onOpenInsightModal,
    overlaySettings,
    onUpdateOverlaySettings,
    title,
    isWatchlistMode
}) => {
    const [openMenuMetric, setOpenMenuMetric] = useState<string | null>(null);
    const [listExpanded, setListExpanded] = useState<boolean>(() => {
        if (typeof window === 'undefined') return true;
        return window.innerWidth > 768;
    });
    const menuRef = useRef<HTMLDivElement>(null);

    // Zamykanie menu opcji przy kliknięciu / dotknięciu poza obszar lub ESC
    useEffect(() => {
        if (!openMenuMetric) return;

        const handleClickOutside = (event: MouseEvent | TouchEvent) => {
            const target = event.target as HTMLElement;
            if (target.closest('.metric-more-btn')) {
                return;
            }
            if (menuRef.current && !menuRef.current.contains(target)) {
                setOpenMenuMetric(null);
            }
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpenMenuMetric(null);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [openMenuMetric]);

    return (
        <div className="company-info-sidebar">
            {/* Przyciski wyboru wskaźników z opcją 3 kropek */}
            <div className="metrics-buttons">
                {METRICS_CONFIG.map(({ key, label }) => {
                    const isActive = activeMetrics.includes(key);
                    const settings = overlaySettings[key] || {
                        showMean: false,
                        showMedian: false,
                        showChannel: false,
                        channelLowerPercentile: 20,
                        channelUpperPercentile: 80
                    };
                    const hasOverlay = settings.showMean || settings.showMedian || settings.showChannel;

                    return (
                        <div key={key} className="metric-row">
                            <button
                                type="button"
                                className={`metric-btn ${isActive ? 'active' : ''}`}
                                onClick={() => toggleMetric(key)}
                                aria-pressed={isActive}
                            >
                                {label}
                            </button>

                            <button
                                type="button"
                                className={`metric-more-btn ${hasOverlay ? 'has-overlay' : ''}`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuMetric(prev => (prev === key ? null : key));
                                }}
                                title="Opcje analizy (Średnia, Mediana, Horizontal Channel)"
                                aria-label={`Opcje analizy dla ${label}`}
                                aria-expanded={openMenuMetric === key}
                            >
                                ⋮
                            </button>

                            {openMenuMetric === key && (
                                <>
                                    <div
                                        className="overlay-menu-backdrop"
                                        onClick={() => setOpenMenuMetric(null)}
                                    />
                                    <div ref={menuRef} className="overlay-menu" role="dialog" aria-label={`Opcje: ${label}`}>
                                        <div className="overlay-menu-title">
                                            <span>⚙️ Opcje: {label}</span>
                                            <button
                                                type="button"
                                                className="overlay-menu-close"
                                                onClick={() => setOpenMenuMetric(null)}
                                                aria-label="Zamknij opcje"
                                            >
                                                ×
                                            </button>
                                        </div>

                                        <label className="overlay-menu-item">
                                            <input
                                                type="checkbox"
                                                checked={settings.showMean}
                                                onChange={(e) => onUpdateOverlaySettings(key, { showMean: e.target.checked })}
                                            />
                                            <span>Średnia (Mean)</span>
                                        </label>

                                        <label className="overlay-menu-item">
                                            <input
                                                type="checkbox"
                                                checked={settings.showMedian}
                                                onChange={(e) => onUpdateOverlaySettings(key, { showMedian: e.target.checked })}
                                            />
                                            <span>Mediana (Median)</span>
                                        </label>

                                        <label className="overlay-menu-item">
                                            <input
                                                type="checkbox"
                                                checked={settings.showChannel}
                                                onChange={(e) => onUpdateOverlaySettings(key, { showChannel: e.target.checked })}
                                            />
                                            <span>Horizontal Channel</span>
                                        </label>

                                        {settings.showChannel && (
                                            <div className="overlay-percentile-inputs">
                                                <div className="overlay-percentile-row">
                                                    <span>Dolny percentyl:</span>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        max="99"
                                                        className="overlay-percentile-input"
                                                        value={settings.channelLowerPercentile ?? 20}
                                                        onChange={(e) =>
                                                            onUpdateOverlaySettings(key, {
                                                                channelLowerPercentile: clampPercentile(Number(e.target.value), 20)
                                                            })
                                                        }
                                                    />
                                                    <span>%</span>
                                                </div>
                                                <div className="overlay-percentile-row">
                                                    <span>Górny percentyl:</span>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        max="99"
                                                        className="overlay-percentile-input"
                                                        value={settings.channelUpperPercentile ?? 80}
                                                        onChange={(e) =>
                                                            onUpdateOverlaySettings(key, {
                                                                channelUpperPercentile: clampPercentile(Number(e.target.value), 80)
                                                            })
                                                        }
                                                    />
                                                    <span>%</span>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Lista wybranych spółek (zwijalna na telefonach) */}
            <div className="card sidebar-companies-card">
                <button
                    type="button"
                    className={`sidebar-companies-header ${isWatchlistMode ? 'is-watchlist' : ''}`}
                    onClick={() => setListExpanded(prev => !prev)}
                    aria-expanded={listExpanded}
                >
                    <span>{title || `Wybrane spółki (${selectedSymbols.length})`}</span>
                    <span className="sidebar-companies-badge-group">
                        {isWatchlistMode && <span className="sidebar-watchlist-badge">Portfel</span>}
                        <span className={`sidebar-collapse-chevron ${listExpanded ? 'open' : ''}`}>▾</span>
                    </span>
                </button>

                {listExpanded && (
                    <div className="sidebar-companies-list">
                        {selectedSymbols.map(symbol => {
                            const company = companies.find(c => c.symbol === symbol);
                            const isHidden = hiddenSymbols.includes(symbol);
                            return (
                                <div
                                    key={symbol}
                                    onClick={() => onToggleVisibility(symbol)}
                                    className={`sidebar-company-item ${isHidden ? 'hidden' : ''}`}
                                    title={isHidden ? 'Kliknij, aby pokazać na wykresie' : 'Kliknij, aby ukryć na wykresie'}
                                >
                                    <div className="sidebar-company-info">
                                        <div className="sidebar-company-symbol">{symbol}</div>
                                        <div className="sidebar-company-name">{company?.name}</div>
                                    </div>
                                    <div className="sidebar-company-actions">
                                        <button
                                            type="button"
                                            className="sidebar-ai-btn"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onOpenInsightModal(symbol);
                                            }}
                                            title="Generuj podsumowanie AI"
                                        >
                                            ✨ AI
                                        </button>
                                        <button
                                            type="button"
                                            className="sidebar-remove-btn"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onRemoveSymbol(symbol);
                                            }}
                                            title={isWatchlistMode ? 'Usuń z obserwowanych' : 'Usuń spółkę'}
                                            aria-label={`Usuń ${symbol}`}
                                        >
                                            ✕
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                        {selectedSymbols.length === 0 && (
                            <div className="sidebar-empty-hint">
                                {isWatchlistMode ? 'Brak obserwowanych spółek.' : 'Brak wybranych spółek.'}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};
