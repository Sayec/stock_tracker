import React, { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import {
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    ReferenceLine,
    ReferenceArea
} from 'recharts';
import type { DotItemDotProps, MouseHandlerDataParam } from 'recharts';
import type { MetricOverlaySettings } from '../types';
import { formatMetricValue } from '../utils/format';

type MetricsChartProps = {
    data: Array<Record<string, string | number | undefined>>;
    selectedSymbols: string[];
    activeMetrics: string[];
    overlaySettings?: Record<string, MetricOverlaySettings>;
};

const COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];
const Y_AXIS_WIDTH = 58;

function calculateStats(values: number[]) {
    if (!values || values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const sum = sorted.reduce((a, b) => a + b, 0);
    const mean = sum / sorted.length;

    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

    const getPercentile = (p: number) => {
        if (p <= 0) return sorted[0];
        if (p >= 100) return sorted[sorted.length - 1];
        const index = (p / 100) * (sorted.length - 1);
        const lower = Math.floor(index);
        const upper = Math.ceil(index);
        const weight = index - lower;
        if (lower === upper) return sorted[lower];
        return sorted[lower] * (1 - weight) + sorted[upper] * weight;
    };

    return { mean, median, getPercentile };
}

function getMetricConfig(metric: string): { name: string; color: string } {
    switch (metric) {
        case 'price': return { name: 'Cena ($)', color: '#ec4899' };
        case 'targetConsensus': return { name: 'Price Target ($)', color: '#a855f7' };
        case 'upside': return { name: 'Analyst Upside (%)', color: '#10b981' };
        case 'cagr2YForward': return { name: '2Y CAGR (%)', color: '#38bdf8' };
        case 'psRatioForward': return { name: 'P/S 2Y Forward', color: '#6366f1' };
        case 'psgRatio': return { name: 'PSG Ratio', color: '#f59e0b' };
        default: return { name: 'Wartość', color: '#fff' };
    }
}

const EmptyTooltip = () => null;

type ChartItemProps = {
    metric: string;
    config: { name: string; color: string };
    data: Array<Record<string, string | number | undefined>>;
    selectedSymbols: string[];
    overlay?: MetricOverlaySettings;
};

type DotPoint = { cx: number; cy: number; value: number };

const ChartItem: React.FC<ChartItemProps> = ({ metric, config, data, selectedSymbols, overlay }) => {
    const crosshairRef = useRef<HTMLDivElement>(null);
    const labelRef = useRef<HTMLDivElement>(null);
    const chartPointsRef = useRef<{ p1: DotPoint | null; p2: DotPoint | null }>({ p1: null, p2: null });

    const [hoverData, setHoverData] = useState<{ date?: string; values: Record<string, number> } | null>(null);

    // Reset punktów pomocniczych celownika przy zmianie danych lub symboli
    useEffect(() => {
        chartPointsRef.current = { p1: null, p2: null };
    }, [data, selectedSymbols, metric]);

    // Najnowsza dostępna (niepusta) wartość dla każdej spółki osobno
    const { latestValues, latestDate } = useMemo(() => {
        const res: Record<string, number> = {};
        let date: string | null = null;
        if (data && data.length > 0) {
            date = String(data[data.length - 1].date ?? '');
            for (const sym of selectedSymbols) {
                const key = `${sym}_${metric}`;
                for (let i = data.length - 1; i >= 0; i--) {
                    const raw = data[i][key];
                    if (typeof raw === 'number' && !Number.isNaN(raw)) {
                        res[sym] = raw;
                        break;
                    }
                }
            }
        }
        return { latestValues: res, latestDate: date };
    }, [data, selectedSymbols, metric]);

    const activeValues = hoverData ? hoverData.values : latestValues;
    const activeDate = hoverData?.date || latestDate;

    // Wstępnie policzone statystyki dla każdej spółki (dla linii średniej, mediany, kanału)
    const symbolStats = useMemo(() => {
        const map: Record<string, ReturnType<typeof calculateStats>> = {};
        for (const sym of selectedSymbols) {
            const values = data
                .map(d => d[`${sym}_${metric}`])
                .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
            map[sym] = calculateStats(values);
        }
        return map;
    }, [data, selectedSymbols, metric]);

    // Dynamiczny zakres osi Y dopasowany do danych i włączonych linii statystycznych
    const yDomain = useMemo<[number, number] | ['auto', 'auto']>(() => {
        if (!data || data.length === 0 || selectedSymbols.length === 0) {
            return ['auto', 'auto'];
        }

        const allValues: number[] = [];
        for (const d of data) {
            for (const sym of selectedSymbols) {
                const val = d[`${sym}_${metric}`];
                if (typeof val === 'number' && !Number.isNaN(val)) {
                    allValues.push(val);
                }
            }
        }

        if (allValues.length === 0) return ['auto', 'auto'];

        let min = Math.min(...allValues);
        let max = Math.max(...allValues);

        if (overlay?.showMean || overlay?.showMedian || overlay?.showChannel) {
            const stats = calculateStats(allValues);
            if (stats) {
                if (overlay.showMean) {
                    min = Math.min(min, stats.mean);
                    max = Math.max(max, stats.mean);
                }
                if (overlay.showMedian) {
                    min = Math.min(min, stats.median);
                    max = Math.max(max, stats.median);
                }
                if (overlay.showChannel) {
                    const pLow = Math.min(overlay.channelLowerPercentile ?? 20, overlay.channelUpperPercentile ?? 80);
                    const pHigh = Math.max(overlay.channelLowerPercentile ?? 20, overlay.channelUpperPercentile ?? 80);
                    min = Math.min(min, stats.getPercentile(pLow));
                    max = Math.max(max, stats.getPercentile(pHigh));
                }
            }
        }

        const diff = max - min;
        const pad = diff > 0 ? diff * 0.12 : (Math.abs(min) > 0 ? Math.abs(min) * 0.08 : 0.5);
        const precision = (metric === 'price' || metric === 'targetConsensus') ? 1 : 2;

        return [
            Number((min - pad).toFixed(precision)),
            Number((max + pad).toFixed(precision))
        ];
    }, [data, selectedSymbols, metric, overlay]);

    const handleChartMouseMove = useCallback((state: MouseHandlerDataParam) => {
        if (!state.isTooltipActive || state.activeTooltipIndex === undefined || state.activeTooltipIndex === null) {
            setHoverData(null);
            return;
        }

        const idx = Number(state.activeTooltipIndex);
        const point = Number.isInteger(idx) ? data[idx] : undefined;
        if (!point) {
            setHoverData(null);
            return;
        }

        const values: Record<string, number> = {};
        for (const sym of selectedSymbols) {
            const raw = point[`${sym}_${metric}`];
            if (typeof raw === 'number' && !Number.isNaN(raw)) {
                values[sym] = raw;
            }
        }

        const label = state.activeLabel !== undefined ? String(state.activeLabel) : String(point.date ?? '');
        setHoverData({ date: label, values });
    }, [data, selectedSymbols, metric]);

    const handlePointerMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (!crosshairRef.current || !labelRef.current) return;

        const rect = e.currentTarget.getBoundingClientRect();
        const mouseY = e.clientY - rect.top;
        const { p1, p2 } = chartPointsRef.current;

        if (!p1) {
            crosshairRef.current.style.visibility = 'hidden';
            return;
        }

        const paddingTop = 10;
        const paddingBottom = 30;
        const chartHeight = rect.height - paddingTop - paddingBottom;

        if (mouseY < paddingTop || mouseY > paddingTop + chartHeight) {
            crosshairRef.current.style.visibility = 'hidden';
            return;
        }

        let value = p1.value;
        if (p2 && p2.value !== p1.value && p2.cy !== p1.cy) {
            const m = (p2.cy - p1.cy) / (p2.value - p1.value);
            const b = p1.cy - m * p1.value;
            value = (mouseY - b) / m;
        }

        crosshairRef.current.style.visibility = 'visible';
        crosshairRef.current.style.top = `${mouseY}px`;
        crosshairRef.current.style.left = '0px';
        crosshairRef.current.style.width = `${Math.max(0, rect.width - Y_AXIS_WIDTH)}px`;

        labelRef.current.textContent = formatMetricValue(metric, value);
    }, [metric]);

    const handleMouseLeave = useCallback(() => {
        if (crosshairRef.current) {
            crosshairRef.current.style.visibility = 'hidden';
        }
        setHoverData(null);
    }, []);

    const renderInvisibleDot = useCallback((props: DotItemDotProps) => {
        const firstSymbolKey = `${selectedSymbols[0]}_${metric}`;
        if (
            props?.dataKey === firstSymbolKey &&
            typeof props.cx === 'number' &&
            typeof props.cy === 'number' &&
            typeof props.value === 'number' &&
            !Number.isNaN(props.value)
        ) {
            if (!chartPointsRef.current.p1) {
                chartPointsRef.current.p1 = { cx: props.cx, cy: props.cy, value: props.value };
            } else if (props.value !== chartPointsRef.current.p1.value && props.cy !== chartPointsRef.current.p1.cy) {
                chartPointsRef.current.p2 = { cx: props.cx, cy: props.cy, value: props.value };
            }
        }
        return <g key={`dot-${props?.dataKey}-${props?.index}`} />;
    }, [metric, selectedSymbols]);

    const pLow = Math.min(overlay?.channelLowerPercentile ?? 20, overlay?.channelUpperPercentile ?? 80);
    const pHigh = Math.max(overlay?.channelLowerPercentile ?? 20, overlay?.channelUpperPercentile ?? 80);

    return (
        <div className="card chart-card">
            <div className="card-header chart-header-row">
                <div>
                    <h3 className="chart-title" style={{ color: config.color }}>{config.name}</h3>
                    {activeDate && (
                        <div className="chart-active-date">
                            Data: <span>{activeDate}</span>
                        </div>
                    )}
                </div>

                <div className="chart-legend">
                    {selectedSymbols.map((symbol, idx) => {
                        const val = activeValues[symbol];
                        const color = COLORS[idx % COLORS.length];
                        return (
                            <div
                                key={symbol}
                                className="chart-legend-item"
                                style={{ borderColor: hoverData ? color : 'rgba(255,255,255,0.1)' }}
                            >
                                <span className="chart-legend-dot" style={{ background: color }} />
                                <span style={{ color: 'var(--text-main)', fontWeight: 600 }}>{symbol}:</span>
                                <span style={{ color, fontWeight: 700 }}>{formatMetricValue(metric, val)}</span>
                            </div>
                        );
                    })}
                </div>
            </div>

            <div
                className="chart-container chart-body"
                onMouseMove={handlePointerMove}
                onMouseLeave={handleMouseLeave}
            >
                {data.length > 0 && selectedSymbols.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                        <LineChart
                            data={data}
                            margin={{ top: 10, right: 4, left: 0, bottom: 0 }}
                            onMouseMove={handleChartMouseMove}
                            onMouseLeave={handleMouseLeave}
                        >
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" vertical={false} />

                            <XAxis
                                dataKey="date"
                                stroke="#94a3b8"
                                tick={{ fill: '#94a3b8', fontSize: 11 }}
                                tickMargin={8}
                                minTickGap={28}
                                padding={{ left: 6, right: 6 }}
                            />

                            <YAxis
                                orientation="right"
                                width={Y_AXIS_WIDTH}
                                stroke="#94a3b8"
                                tick={{ fill: '#94a3b8', fontSize: 11 }}
                                domain={yDomain}
                            />

                            <Tooltip
                                content={<EmptyTooltip />}
                                cursor={{ stroke: 'rgba(255,255,255,0.55)', strokeWidth: 1.5, strokeDasharray: '4 4' }}
                            />

                            {overlay?.showChannel && selectedSymbols.map((symbol, idx) => {
                                const stats = symbolStats[symbol];
                                if (!stats) return null;
                                const color = COLORS[idx % COLORS.length];
                                return (
                                    <ReferenceArea
                                        key={`channel_${symbol}`}
                                        y1={stats.getPercentile(pLow)}
                                        y2={stats.getPercentile(pHigh)}
                                        fill={color}
                                        fillOpacity={0.12}
                                        stroke={color}
                                        strokeDasharray="3 3"
                                        strokeOpacity={0.35}
                                        ifOverflow="visible"
                                    />
                                );
                            })}

                            {overlay?.showMean && selectedSymbols.map((symbol, idx) => {
                                const stats = symbolStats[symbol];
                                if (!stats) return null;
                                const color = COLORS[idx % COLORS.length];
                                return (
                                    <ReferenceLine
                                        key={`mean_${symbol}`}
                                        y={stats.mean}
                                        stroke={color}
                                        strokeDasharray="5 5"
                                        strokeWidth={1.5}
                                        strokeOpacity={0.85}
                                        label={{
                                            value: `${symbol} Śr: ${formatMetricValue(metric, stats.mean)}`,
                                            fill: color,
                                            fontSize: 10,
                                            position: 'insideTopLeft'
                                        }}
                                        ifOverflow="visible"
                                    />
                                );
                            })}

                            {overlay?.showMedian && selectedSymbols.map((symbol, idx) => {
                                const stats = symbolStats[symbol];
                                if (!stats) return null;
                                const color = COLORS[idx % COLORS.length];
                                return (
                                    <ReferenceLine
                                        key={`median_${symbol}`}
                                        y={stats.median}
                                        stroke={color}
                                        strokeDasharray="2 2"
                                        strokeWidth={1.5}
                                        strokeOpacity={0.9}
                                        label={{
                                            value: `${symbol} Med: ${formatMetricValue(metric, stats.median)}`,
                                            fill: color,
                                            fontSize: 10,
                                            position: 'insideBottomLeft'
                                        }}
                                        ifOverflow="visible"
                                    />
                                );
                            })}

                            {selectedSymbols.map((symbol, idx) => (
                                <Line
                                    key={symbol}
                                    type="linear"
                                    dataKey={`${symbol}_${metric}`}
                                    name={symbol}
                                    stroke={COLORS[idx % COLORS.length]}
                                    strokeWidth={2}
                                    activeDot={{ r: 5, strokeWidth: 0, fill: COLORS[idx % COLORS.length] }}
                                    dot={renderInvisibleDot}
                                    connectNulls={true}
                                    isAnimationActive={false}
                                />
                            ))}
                        </LineChart>
                    </ResponsiveContainer>
                ) : (
                    <div className="chart-empty-inline">
                        {selectedSymbols.length === 0
                            ? 'Wszystkie wybrane spółki są ukryte. Kliknij spółkę na liście, aby ją pokazać.'
                            : 'Brak danych dla wybranych spółek.'}
                    </div>
                )}

                {/* Celownik poziomy (desktop mouse) */}
                <div
                    ref={crosshairRef}
                    style={{
                        position: 'absolute',
                        height: '0px',
                        borderTop: '1.5px dashed rgba(255,255,255,0.55)',
                        pointerEvents: 'none',
                        visibility: 'hidden',
                        zIndex: 10
                    }}
                >
                    <div
                        ref={labelRef}
                        style={{
                            position: 'absolute',
                            right: `-${Y_AXIS_WIDTH}px`,
                            top: '-10px',
                            minWidth: `${Y_AXIS_WIDTH}px`,
                            background: config.color,
                            color: '#0f172a',
                            borderRadius: '4px',
                            fontSize: '10.5px',
                            fontWeight: 700,
                            textAlign: 'center',
                            lineHeight: '20px',
                            padding: '0 4px',
                            whiteSpace: 'nowrap'
                        }}
                    />
                </div>
            </div>
        </div>
    );
};

export const MetricsChart: React.FC<MetricsChartProps> = ({
    data,
    selectedSymbols,
    activeMetrics,
    overlaySettings
}) => {
    if (activeMetrics.length === 0) {
        return (
            <div className="empty-state" style={{ marginTop: '2rem' }}>
                Wybierz przynajmniej jeden wskaźnik, aby wyświetlić wykres.
            </div>
        );
    }

    const layoutClass =
        activeMetrics.length === 1
            ? 'single-chart'
            : activeMetrics.length === 2
                ? 'two-charts'
                : 'multi-charts';

    return (
        <div className={`charts-list charts-list-container ${layoutClass}`}>
            {activeMetrics.map(metric => (
                <ChartItem
                    key={metric}
                    metric={metric}
                    config={getMetricConfig(metric)}
                    data={data}
                    selectedSymbols={selectedSymbols}
                    overlay={overlaySettings?.[metric]}
                />
            ))}
        </div>
    );
};
