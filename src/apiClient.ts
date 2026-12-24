import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

const API_KEY = process.env.FMP_API_KEY;
const BASE_URL_STABLE = 'https://financialmodelingprep.com/stable';

if (!API_KEY) {
  throw new Error('FMP_API_KEY is not defined in .env file');
}

export interface Quote {
  symbol: string;
  price: number;
  marketCap: number;
  timestamp: number;
}

export interface IncomeStatement {
  symbol: string;
  revenue: number;
  reportedCurrency?: string;
}

export interface CurrentRevenueInfo {
  revenue: number;
  reportedCurrency: string;
}

export interface AnalystEstimate {
  symbol: string;
  date: string;
  revenueAvg: number;
}

export interface PriceTarget {
  symbol: string;
  targetConsensus: number;
  targetLow: number;
}

// Cache kursów walut na czas jednego przebiegu skanera (CURRENCY -> USD)
const fxRateCache = new Map<string, number | null>([['USD', 1]]);

export async function getQuote(symbol: string): Promise<Quote | null> {
  const response = await axios.get(`${BASE_URL_STABLE}/quote?symbol=${encodeURIComponent(symbol)}&apikey=${API_KEY}`);
  if (response.data && response.data.length > 0) {
    return response.data[0];
  }
  return null;
}

/**
 * Zwraca kurs przeliczeniowy: 1 jednostka `currency` -> X USD.
 * Najpierw próbuje pary `${CUR}USD`, a w razie braku odwróconej `USD${CUR}`.
 */
export async function getUsdExchangeRate(currency: string): Promise<number | null> {
  const cur = (currency || 'USD').trim().toUpperCase();
  if (!cur || cur === 'USD') return 1;

  if (fxRateCache.has(cur)) {
    return fxRateCache.get(cur) ?? null;
  }

  try {
    const directQuote = await getQuote(`${cur}USD`);
    if (directQuote && Number.isFinite(directQuote.price) && directQuote.price > 0) {
      fxRateCache.set(cur, directQuote.price);
      return directQuote.price;
    }
  } catch {
    // Spróbujemy pary odwrotnej
  }

  try {
    const inverseQuote = await getQuote(`USD${cur}`);
    if (inverseQuote && Number.isFinite(inverseQuote.price) && inverseQuote.price > 0) {
      const rate = 1 / inverseQuote.price;
      fxRateCache.set(cur, rate);
      return rate;
    }
  } catch {
    // Brak kursu w FMP
  }

  console.warn(`⚠️ [FX] Nie udało się pobrać kursu ${cur} -> USD z FMP.`);
  fxRateCache.set(cur, null);
  return null;
}

export async function getCurrentRevenue(symbol: string): Promise<CurrentRevenueInfo | null> {
  const response = await axios.get(
    `${BASE_URL_STABLE}/income-statement?symbol=${encodeURIComponent(symbol)}&limit=1&period=annual&apikey=${API_KEY}`
  );
  if (response.data && response.data.length > 0) {
    const row: IncomeStatement = response.data[0];
    if (!Number.isFinite(row.revenue)) return null;
    return {
      revenue: row.revenue,
      reportedCurrency: (row.reportedCurrency || 'USD').trim().toUpperCase()
    };
  }
  return null;
}

export async function getAnalystEstimates(symbol: string): Promise<{ t0: number; t1: number; t2: number } | null> {
  const response = await axios.get(
    `${BASE_URL_STABLE}/analyst-estimates?symbol=${encodeURIComponent(symbol)}&period=annual&apikey=${API_KEY}`
  );
  const estimates: AnalystEstimate[] = response.data;

  if (!estimates || estimates.length === 0) {
    return null;
  }

  const today = new Date();
  const futureEstimates = estimates
    .filter(e => new Date(e.date) > today && Number.isFinite(e.revenueAvg) && e.revenueAvg > 0)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  if (futureEstimates.length < 3) {
    // Nie mieszamy lat historycznych z estymatami, gdy brakuje pełnych 3 przyszłych okresów
    console.log(`Brak pełnych 3 przyszłych rocznych estymat przychodów dla ${symbol} (znaleziono: ${futureEstimates.length}).`);
    return null;
  }

  return {
    t0: futureEstimates[0].revenueAvg,
    t1: futureEstimates[1].revenueAvg,
    t2: futureEstimates[2].revenueAvg
  };
}

export interface ScreenerCompany {
  symbol: string;
  companyName: string;
  exchangeShortName: string;
  isActivelyTrading: boolean;
}

export async function getCompaniesScreener(): Promise<ScreenerCompany[]> {
  const response = await axios.get(
    `${BASE_URL_STABLE}/company-screener?exchange=NASDAQ,NYSE,AMEX&limit=100000&apikey=${API_KEY}&isEtf=false&isFund=false&isActivelyTrading=true`
  );
  return response.data || [];
}

export async function getPriceTarget(symbol: string): Promise<PriceTarget | null> {
  const response = await axios.get(
    `${BASE_URL_STABLE}/price-target-consensus?symbol=${encodeURIComponent(symbol)}&apikey=${API_KEY}`
  );
  if (response.data && response.data.length > 0) {
    return response.data[0];
  }
  return null;
}

export interface CompanyProfile {
  symbol: string;
  ipoDate: string;
  currency?: string;
}

export async function getCompanyProfile(symbol: string): Promise<CompanyProfile | null> {
  const response = await axios.get(
    `${BASE_URL_STABLE}/profile?symbol=${encodeURIComponent(symbol)}&apikey=${API_KEY}`
  );
  if (response.data && response.data.length > 0) {
    return response.data[0];
  }
  return null;
}
