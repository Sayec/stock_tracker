import express from 'express';
import cors from 'cors';
import compression from 'compression';
import { PrismaClient } from '@prisma/client';
import { generateCompanySummary, generatePortfolioSummary } from './aiService';
import { formatUtcDateKey, getUtcDateOnly } from './stats';
import YahooFinance from 'yahoo-finance2';
import fs from 'fs';
import path from 'path';

const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey'] });

const app = express();
const dbUrl = process.env.DATABASE_URL;
const prisma = dbUrl && !dbUrl.includes('connection_limit')
    ? new PrismaClient({
        datasources: {
            db: {
                url: `${dbUrl}${dbUrl.includes('?') ? '&' : '?'}connection_limit=3`
            }
        }
    })
    : new PrismaClient();

const PORT = process.env.PORT || 3000;

app.use(compression());
app.use(cors());
app.use(express.json());

// Szybkie odrzucanie botów i skanerów podatności, by nie obciążały wątku Node.js i bazy danych
const BOT_PROBE_REGEX = /\.(env|git|htaccess|sql|bak|yaml|yml|key)|phpinfo|wp-login|actuator|graphql|graphiql|telescope|_profiler|swagger|openapi/i;

app.use((req, res, next) => {
    if (BOT_PROBE_REGEX.test(req.originalUrl)) {
        return res.status(404).send('Not Found');
    }
    next();
});

// Middleware do mierzenia czasu odpowiedzi i weryfikacji wydajności
app.use((req, res, next) => {
    const start = Date.now();
    (req as any).perfLog = [] as string[];
    (req as any).addPerfLog = (msg: string) => (req as any).perfLog.push(msg);

    res.on('finish', () => {
        const duration = Date.now() - start;
        const slowWarning = duration > 1000 ? ` ⚠️ [SLOW REQUEST > 1000ms]` : '';
        const details = (req as any).perfLog && (req as any).perfLog.length > 0 
            ? ` (${(req as any).perfLog.join(' | ')})` 
            : '';
        console.log(`⏱️  [API] ${req.method} ${req.originalUrl} - ${duration}ms${slowWarning}${details}`);
    });
    next();
});

const CACHE_FILE_PATH = path.resolve(__dirname, '..', 'companiesCache.json');
const LATEST_STOCKS_FILE_PATH = path.resolve(__dirname, '..', 'latestStocksCache.json');

// === IN-MEMORY CACHE (z automatycznym wykrywaniem zmian w pliku) ===
let companiesMemCache: any[] | null = null;
let latestStocksMemCache: any[] | null = null;
let lastCompaniesFileMtime: number = 0;
let lastLatestStocksFileMtime: number = 0;

// === IN-MEMORY CACHE DLA HISTORII SPÓŁEK (/api/stocks?symbol=...) ===
const stocksHistoryCacheMap = new Map<string, { data: any; timestamp: number }>();
const STOCKS_HISTORY_TTL = 60 * 60 * 1000; // 60 minut ważności
const MAX_STOCKS_HISTORY_CACHE = 150; // maks 150 spółek w RAM (zaledwie ~1.5 MB)

function checkAndReloadCaches() {
    try {
        if (fs.existsSync(CACHE_FILE_PATH)) {
            const stats = fs.statSync(CACHE_FILE_PATH);
            if (stats.mtimeMs > lastCompaniesFileMtime) {
                companiesMemCache = JSON.parse(fs.readFileSync(CACHE_FILE_PATH, 'utf-8'));
                lastCompaniesFileMtime = stats.mtimeMs;
                console.log(`🔄 [BACKGROUND RELOAD] Przeładowano companiesCache.json w tle! Wczytano ${companiesMemCache!.length} firm.`);
            }
        }
    } catch (e) {
        console.error(`❌ Error reloading companiesCache:`, e);
    }

    try {
        if (fs.existsSync(LATEST_STOCKS_FILE_PATH)) {
            const stats = fs.statSync(LATEST_STOCKS_FILE_PATH);
            if (stats.mtimeMs > lastLatestStocksFileMtime) {
                latestStocksMemCache = JSON.parse(fs.readFileSync(LATEST_STOCKS_FILE_PATH, 'utf-8'));
                lastLatestStocksFileMtime = stats.mtimeMs;
                // Wyczyszczenie cache historii spółek przy nowym zrzucie dziennym
                stocksHistoryCacheMap.clear();
                console.log(`🔄 [BACKGROUND RELOAD] Przeładowano latestStocksCache.json w tle! Wczytano ${latestStocksMemCache!.length} spółek. Wyczyszczono cache historii.`);
            }
        }
    } catch (e) {
        console.error(`❌ Error reloading latestStocksCache:`, e);
    }
}

// Obserwowanie zmian w plikach cache w tle (Event-driven via inotify)
try {
    if (fs.existsSync(CACHE_FILE_PATH)) {
        fs.watch(CACHE_FILE_PATH, () => {
            checkAndReloadCaches();
        });
    }
    if (fs.existsSync(LATEST_STOCKS_FILE_PATH)) {
        fs.watch(LATEST_STOCKS_FILE_PATH, () => {
            checkAndReloadCaches();
        });
    }
} catch (err) {
    console.error('Error setting up file watchers:', err);
}

// Pierwsze załadowanie przy starcie
checkAndReloadCaches();

app.get('/api/companies', async (req, res) => {
    const addPerf = (req as any).addPerfLog;
    try {
        if (companiesMemCache) {
            addPerf?.('RAM_CACHE_HIT');
            return res.json(companiesMemCache);
        }

        // Szybki fallback z bazy danych (tylko aktywne spółki)
        const tDb = Date.now();
        const companies = await prisma.company.findMany({
            where: { isActive: true },
            select: { symbol: true, name: true },
            orderBy: { symbol: 'asc' }
        });
        addPerf?.(`DB_QUERY: ${Date.now() - tDb}ms`);

        // Zapis do pliku i załadowanie do pamięci
        try {
            fs.writeFileSync(CACHE_FILE_PATH, JSON.stringify(companies));
        } catch (e) {
            console.error('Nie udało się zapisać pliku cache firm:', e);
        }
        companiesMemCache = companies;

        res.json(companies);
    } catch (error) {
        console.error('Błąd pobierania firm:', error);
        res.status(500).json({ error: 'Wewnętrzny błąd serwera' });
    }
});

const MAX_SYMBOLS_PER_REQUEST = 50;

function normalizeSymbols(raw: unknown): { symbols?: string[]; error?: string } {
    if (!Array.isArray(raw) || raw.length === 0) {
        return { error: 'Należy przekazać niepustą tablicę symboli' };
    }
    const normalized = Array.from(
        new Set(
            raw
                .filter((item): item is string => typeof item === 'string')
                .map(s => s.trim().toUpperCase())
                .filter(Boolean)
        )
    );
    if (normalized.length === 0) {
        return { error: 'Należy przekazać prawidłowe symbole spółek' };
    }
    if (normalized.length > MAX_SYMBOLS_PER_REQUEST) {
        return { error: `Maksymalna liczba symboli w jednym zapytaniu to ${MAX_SYMBOLS_PER_REQUEST}` };
    }
    return { symbols: normalized };
}

// 2. Endpoint zwracający historię wskaźników dla KONKRETNEJ spółki
app.get('/api/stocks', async (req, res) => {
    const rawSymbol = req.query.symbol;
    const addPerf = (req as any).addPerfLog;

    if (typeof rawSymbol !== 'string' || !rawSymbol.trim()) {
        return res.status(400).json({ error: 'Należy podać parametr symbol' });
    }

    const symUpper = rawSymbol.trim().toUpperCase();
    const cached = stocksHistoryCacheMap.get(symUpper);
    const now = Date.now();
    if (cached && (now - cached.timestamp < STOCKS_HISTORY_TTL)) {
        addPerf?.(`RAM_CACHE_HIT (${cached.data.length} rows)`);
        return res.json(cached.data);
    }

    try {
        const tDb = Date.now();
        const data = await prisma.stockData.findMany({
            where: { symbol: symUpper },
            orderBy: { date: 'asc' }
        });
        addPerf?.(`DB_QUERY: ${Date.now() - tDb}ms (${data.length} rows)`);

        // Formatowanie pod wykres konsekwentnie w UTC (bez przesunięć strefy czasowej VM)
        const rawFormatted = data.map(curr => ({
            date: formatUtcDateKey(curr.date),
            price: curr.price,
            targetConsensus: curr.targetConsensus,
            cagr2YForward: parseFloat((curr.cagr2YForward * 100).toFixed(2)),
            psRatioForward: parseFloat(curr.psRatioForward.toFixed(2)),
            psgRatio: parseFloat(curr.psgRatio.toFixed(2)),
            upside: parseFloat((curr.upside * 100).toFixed(2)),
        }));

        // Deduplikacja po dacie (jeśli byłyby 2 wyniki z tego samego dnia, bierzemy najnowszy)
        const formatted = Object.values(
            rawFormatted.reduce((acc, curr) => {
                acc[curr.date] = curr;
                return acc;
            }, {} as Record<string, typeof rawFormatted[0]>)
        );

        // Zapis do in-memory cache z kontrolą rozmiaru (LRU/FIFO)
        if (stocksHistoryCacheMap.size >= MAX_STOCKS_HISTORY_CACHE) {
            const oldestKey = stocksHistoryCacheMap.keys().next().value;
            if (oldestKey) stocksHistoryCacheMap.delete(oldestKey);
        }
        stocksHistoryCacheMap.set(symUpper, { data: formatted, timestamp: now });

        res.json(formatted);
    } catch (error) {
        console.error(`Błąd pobierania danych dla ${symUpper}:`, error);
        res.status(500).json({ error: 'Wewnętrzny błąd serwera' });
    }
});

// 3. Endpoint pobierający / generujący podsumowanie AI dla spółki
app.get('/api/companies/:symbol/summary', async (req, res) => {
    const symbol = (req.params.symbol || '').trim().toUpperCase();
    const addPerf = (req as any).addPerfLog;

    if (!symbol) {
        return res.status(400).json({ error: 'Nieprawidłowy symbol spółki' });
    }

    try {
        const tDb = Date.now();
        const company = await prisma.company.findUnique({
            where: { symbol }
        });
        addPerf?.(`DB_LOOKUP: ${Date.now() - tDb}ms`);

        if (!company) {
            return res.status(404).json({ error: 'Spółka nie istnieje' });
        }

        // Sprawdzamy czy podsumowanie istnieje i ma mniej niż 7 dni
        const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
        const now = new Date();
        const isFresh = company.aiSummaryDate &&
            (now.getTime() - company.aiSummaryDate.getTime() < SEVEN_DAYS);

        if (company.aiSummary && isFresh) {
            addPerf?.('AI_CACHE_HIT (DB)');
            return res.json({ aiSummary: company.aiSummary });
        }

        // Jeśli brakuje lub jest nieaktualne, odpytujemy AI
        const tHistory = Date.now();
        const data = await prisma.stockData.findMany({
            where: { symbol: symbol },
            orderBy: { date: 'asc' }
        });
        addPerf?.(`DB_HISTORY: ${Date.now() - tHistory}ms`);

        const tAi = Date.now();
        const newSummary = await generateCompanySummary(company.name, data);
        addPerf?.(`AI_GENERATE_GEMINI: ${Date.now() - tAi}ms`);

        // Zapisujemy nowy wynik w bazie
        await prisma.company.update({
            where: { symbol },
            data: {
                aiSummary: newSummary,
                aiSummaryDate: new Date(),
            }
        });

        res.json({ aiSummary: newSummary });
    } catch (error) {
        console.error(`Błąd przy AI dla ${symbol}:`, error);
        res.status(500).json({ error: 'Błąd generowania podsumowania AI' });
    }
});

// 4. Endpoint do "Dzisiejszych Perełek" (dynamiczny skaner rynku)
app.get('/api/stocks/top', async (req, res) => {
    const addPerf = (req as any).addPerfLog;
    try {
        const parsedUpside = req.query.upside !== undefined ? parseFloat(req.query.upside as string) : 0.35;
        const parsedCagr = req.query.cagr !== undefined ? parseFloat(req.query.cagr as string) : 0.20;
        const parsedCap = req.query.marketCap !== undefined ? parseFloat(req.query.marketCap as string) : 10000000000;
        const upsideLimit = Number.isFinite(parsedUpside) ? parsedUpside : 0.35;
        const cagrLimit = Number.isFinite(parsedCagr) ? parsedCagr : 0.20;
        const marketCapLimit = Number.isFinite(parsedCap) ? parsedCap : 10000000000;

        if (latestStocksMemCache) {
            addPerf?.(`RAM_CACHE_HIT (${latestStocksMemCache.length} items)`);
            const filtered = latestStocksMemCache.filter((s: any) =>
                s.upside >= upsideLimit &&
                s.cagr2YForward >= cagrLimit &&
                s.marketCap >= marketCapLimit
            );
            return res.json(filtered);
        }

        console.log('⚠️ [API] Brak pliku latestStocksCache.json! Wykonuję ciężkie zapytanie do bazy danych PostgreSQL...');
        const tFallback = Date.now();
        const latestRecord = await prisma.stockData.findFirst({
            orderBy: { date: 'desc' },
            select: { date: true }
        });

        if (!latestRecord) {
            return res.json([]);
        }

        const targetDate = getUtcDateOnly(latestRecord.date);

        const topStocks = await prisma.stockData.findMany({
            where: {
                date: { gte: targetDate },
                upside: { gte: upsideLimit },
                cagr2YForward: { gte: cagrLimit },
                marketCap: { gte: marketCapLimit }
            },
            orderBy: { upside: 'desc' }
        });

        const symbols = topStocks.map(s => s.symbol);
        const companies = await prisma.company.findMany({
            where: { symbol: { in: symbols } },
            select: { symbol: true, ipoDate: true }
        });

        const companyMap = new Map(companies.map(c => [c.symbol, c.ipoDate]));
        // Pobieramy WSZYSTKIE spółki z ostatniego dnia (bez filtrów) do cache w RAMie
        const allLatestStocks = await prisma.stockData.findMany({
            where: { date: { gte: targetDate } },
            orderBy: { upside: 'desc' }
        });
        const allMerged = allLatestStocks.map(stock => ({
            ...stock,
            ipoDate: companyMap.get(stock.symbol) || null
        }));

        // Zapisz WSZYSTKIE spółki do RAM-u — filtrowanie odbywa się w pamięci
        latestStocksMemCache = allMerged;
        addPerf?.(`DB_FALLBACK_SCAN: ${Date.now() - tFallback}ms (${allMerged.length} items)`);
        console.log(`✅ [/api/stocks/top] Załadowano ${allMerged.length} spółek do RAM-u z bazy danych (fallback).`);

        // Zwróć przefiltrowane dane
        const merged = allMerged.filter((s: any) =>
            s.upside >= upsideLimit &&
            s.cagr2YForward >= cagrLimit &&
            s.marketCap >= marketCapLimit
        );

        res.json(merged);
    } catch (error) {
        console.error('Błąd pobierania topowych spółek:', error);
        res.status(500).json({ error: 'Wewnętrzny błąd serwera przy pobieraniu top spółek' });
    }
});

// 5. Endpoint do generowania cotygodniowego raportu dla portfolio
app.post('/api/portfolio/summary', async (req, res) => {
    const { symbols, error } = normalizeSymbols(req.body?.symbols);

    if (!symbols) {
        return res.status(400).json({ error });
    }

    try {
        // Pobierz najnowsze metryki dla podanych spółek
        const latestData = await prisma.stockData.findMany({
            where: { symbol: { in: symbols } },
            orderBy: { date: 'desc' },
            distinct: ['symbol'], // Pobieramy tylko najnowszy rekord dla każdego symbolu
        });

        const report = await generatePortfolioSummary(symbols, latestData);
        res.json({ report });
    } catch (error) {
        console.error('Błąd generowania raportu portfolio:', error);
        res.status(500).json({ error: 'Błąd generowania raportu portfolio' });
    }
});

const quotesCacheMap = new Map<string, { data: any; timestamp: number }>();
const QUOTES_CACHE_TTL = 15 * 60 * 1000; // 15 minut

const parseToDate = (val: any): Date | null => {
    if (!val) return null;
    if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
    const num = typeof val === 'string' ? Number(val) : (typeof val === 'number' ? val : NaN);
    if (!isNaN(num)) {
        // Jeśli timestamp w sekundach (< 100_000_000_000), konwertujemy na milisekundy
        const d = new Date(num < 1e11 ? num * 1000 : num);
        return isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
};

const getNextEarningsDate = (q: any) => {
    const currentDate = getUtcDateOnly();
    const dates = [
        parseToDate(q.earningsTimestamp),
        parseToDate(q.earningsTimestampStart),
        parseToDate(q.earningsTimestampEnd),
        parseToDate(q.earningsCallTimestampStart),
        parseToDate(q.earningsCallTimestampEnd)
    ].filter((d): d is Date => d !== null);

    if (dates.length === 0) return null;

    // Szukamy najbliższej daty dzisiaj lub w przyszłości
    const futureDates = dates.filter(d => d >= currentDate).sort((a, b) => a.getTime() - b.getTime());
    if (futureDates.length > 0) return futureDates[0].toISOString();

    return null;
};

// 6. Endpoint pobierający ceny "na żywo" i daty wyników przez Yahoo Finance (z podgrzewanym cache)
app.post('/api/portfolio/quotes', async (req, res) => {
    const { symbols, error } = normalizeSymbols(req.body?.symbols);
    const addPerf = (req as any).addPerfLog;

    if (!symbols) {
        return res.status(400).json({ error });
    }
    try {
        const now = Date.now();
        const missingSymbols: string[] = [];
        const cachedResults: any[] = [];

        for (const sym of symbols) {
            const cached = quotesCacheMap.get(sym);
            if (cached && (now - cached.timestamp < QUOTES_CACHE_TTL)) {
                cachedResults.push(cached.data);
            } else {
                missingSymbols.push(sym);
            }
        }

        if (missingSymbols.length === 0) {
            addPerf?.(`ALL_QUOTES_IN_CACHE (${cachedResults.length})`);
            return res.json({ quotes: cachedResults });
        }

        // Pobieramy z Yahoo Finance z timeoutem 8s
        const tYahoo = Date.now();
        let fetchedQuotes: any[] = [];
        try {
            const fetchPromise = yahooFinance.quote(missingSymbols);
            const timeoutPromise = new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 8000));
            const raceRes = await Promise.race([fetchPromise, timeoutPromise]);
            if (Array.isArray(raceRes) && raceRes.length > 0) {
                fetchedQuotes = raceRes;
            } else if (raceRes && !Array.isArray(raceRes) && (raceRes as any).symbol) {
                fetchedQuotes = [raceRes];
            }
        } catch (err) {
            console.warn('Batch quote fetch failed, fallback to per-symbol:', err);
        }

        // Fallback: jeśli batch nie zwrócił wszystkich brakujących, spróbujmy pojedynczo dla braków
        const fetchedSymbols = new Set(fetchedQuotes.map(q => q.symbol));
        const stillMissing = missingSymbols.filter(s => !fetchedSymbols.has(s));
        if (stillMissing.length > 0 && fetchedQuotes.length === 0) {
            try {
                const settled = await Promise.allSettled(stillMissing.map(sym => yahooFinance.quote(sym)));
                for (const item of settled) {
                    if (item.status === 'fulfilled' && item.value) {
                        fetchedQuotes.push(item.value);
                    }
                }
            } catch (fallbackErr) {
                console.warn('Per-symbol fetch error:', fallbackErr);
            }
        }
        addPerf?.(`YAHOO_API: ${Date.now() - tYahoo}ms (fetched ${fetchedQuotes.length}/${missingSymbols.length}, cacheHits ${cachedResults.length})`);

        const newResults = fetchedQuotes.map(q => {
            const mapped = {
                symbol: q.symbol,
                price: q.regularMarketPrice,
                changePercent: q.regularMarketChangePercent,
                earningsDate: getNextEarningsDate(q)
            };
            quotesCacheMap.set(q.symbol, { data: mapped, timestamp: now });
            return mapped;
        });

        // Stale-While-Revalidate fallback: dla symboli, których nie udało się teraz pobrać,
        // jeśli mamy poprzednią wersję w cache (nawet starszą niż 15m), zachowajmy ją
        const newResultsSymbols = new Set(newResults.map(r => r.symbol));
        const finalResults = [...cachedResults, ...newResults];
        for (const sym of missingSymbols) {
            if (!newResultsSymbols.has(sym)) {
                const stale = quotesCacheMap.get(sym);
                if (stale && !finalResults.some(r => r.symbol === sym)) {
                    finalResults.push(stale.data);
                }
            }
        }

        res.json({ quotes: finalResults });
    } catch (error) {
        console.error('Błąd pobierania notowań z Yahoo Finance:', error);
        res.status(500).json({ error: 'Błąd pobierania notowań z Yahoo' });
    }
});

app.listen(PORT, async () => {
    // Wymuszenie połączenia z bazą na starcie, aby pierwszy użytkownik nie odczuł opóźnienia
    await prisma.$connect();
    console.log(`✅ Serwer API uruchomiony na porcie ${PORT}`);
});
