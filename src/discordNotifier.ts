import { PrismaClient } from '@prisma/client';
import { calculatePsgPercentile, getUtcDateOnly } from './stats';

const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL;

export async function sendDailyDiscordReport(prismaClient?: PrismaClient, sessionDate?: Date) {
    if (!DISCORD_WEBHOOK_URL) {
        console.log('⚠️ Brak podanego DISCORD_WEBHOOK_URL w pliku .env, pomijam powiadomienie.');
        return;
    }

    const ownsClient = !prismaClient;
    const prisma = prismaClient || new PrismaClient();

    try {
        console.log('Przygotowuję raport na Discord...');

        const today = sessionDate ? getUtcDateOnly(sessionDate) : getUtcDateOnly();

        // Szukamy najlepszych spółek: Upside >= 35% ORAZ CAGR 2Y >= 20% ORAZ Market Cap >= 10 mld USD
        const topStocks = await prisma.stockData.findMany({
            where: {
                date: { gte: today },
                upside: { gte: 0.35 },
                cagr2YForward: { gte: 0.20 },
                marketCap: { gte: 10000000000 }
            },
            orderBy: { upside: 'desc' }
        });

        if (topStocks.length === 0) {
            console.log('Brak spółek spełniających wyśrubowane kryteria (Upside > 35%, CAGR > 20%, Cap > 10B) w dzisiejszym skanowaniu.');
            return;
        }

        // Pobieramy historię PSG Ratio dla spółek z topStocks w celu obliczenia percentyli wyceny
        const symbols = topStocks.map(s => s.symbol);
        const historyRows = await prisma.stockData.findMany({
            where: {
                symbol: { in: symbols },
                psgRatio: { gt: 0 },
                cagr2YForward: { gt: 0 }
            },
            select: { symbol: true, psgRatio: true }
        });

        const psgHistoryMap = new Map<string, number[]>();
        for (const row of historyRows) {
            if (Number.isFinite(row.psgRatio) && row.psgRatio > 0) {
                if (!psgHistoryMap.has(row.symbol)) {
                    psgHistoryMap.set(row.symbol, []);
                }
                psgHistoryMap.get(row.symbol)!.push(row.psgRatio);
            }
        }

        // Wzbogacamy spółki o percentyl (min. 30 dni historii, bez PSG <= 0)
        const enrichedStocks = topStocks.map(stock => {
            const history = psgHistoryMap.get(stock.symbol) || [];
            const { percentile: psgPercentile } = calculatePsgPercentile(
                stock.psgRatio,
                stock.cagr2YForward,
                history
            );
            return {
                ...stock,
                psgPercentile,
                isDeepValue: psgPercentile !== null && psgPercentile <= 20
            };
        });

        // Najpierw okazje wycenowe (isDeepValue), potem najwyższy upside
        enrichedStocks.sort((a, b) => {
            if (a.isDeepValue && !b.isDeepValue) return -1;
            if (!a.isDeepValue && b.isDeepValue) return 1;
            return b.upside - a.upside;
        });

        const fields = enrichedStocks.slice(0, 20).map(stock => {
            const isDip = stock.isDeepValue;
            const titleIcon = isDip ? '💎🔥' : '📈';
            const dipLabel = isDip ? ` 🟢 **[DOŁEK WYCENY: P${stock.psgPercentile}%]**` : '';
            const psgText = Number.isFinite(stock.psgRatio) && stock.psgRatio > 0
                ? stock.psgRatio.toFixed(2)
                : 'b/d';

            return {
                name: `${titleIcon} ${stock.symbol}${dipLabel}`,
                value: `**Cena:** $${stock.price.toFixed(2)}\n**Analyst Upside:** ${(stock.upside * 100).toFixed(1)}%\n**2Y CAGR:** ${(stock.cagr2YForward * 100).toFixed(1)}%\n**PSG Ratio:** ${psgText}${stock.psgPercentile ? ` *(P${stock.psgPercentile})*` : ''}`,
                inline: true
            };
        });

        if (enrichedStocks.length > 20) {
            fields.push({
                name: `...oraz ${enrichedStocks.length - 20} innych spółek`,
                value: 'Zaloguj się do platformy, aby zobaczyć pełną listę.',
                inline: false
            });
        }

        const payload = {
            content: '🚨 **Skanowanie Giełdy Zakończone!** Znaleziono potencjalne perełki inwestycyjne z dzisiejszego dnia.',
            embeds: [
                {
                    title: '🏆 Top Spółki (Upside > 35% | 2Y CAGR > 20% | Cap > $10B)',
                    color: 3066993,
                    timestamp: new Date().toISOString(),
                    fields,
                    footer: {
                        text: 'Stock Tracker - Daily Report'
                    }
                }
            ]
        };

        const response = await fetch(DISCORD_WEBHOOK_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw new Error(`Błąd wysyłki na Discord: ${response.status} ${response.statusText}`);
        }

        console.log('✅ Wysłano raport na Discord pomyślnie!');
    } catch (error) {
        console.error('Wystąpił błąd podczas wysyłania powiadomienia na Discord:', error);
    } finally {
        if (ownsClient) {
            await prisma.$disconnect();
        }
    }
}
