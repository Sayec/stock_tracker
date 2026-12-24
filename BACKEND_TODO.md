# BACKEND TODO — `stock_tracker`

Lista zmian po stronie backendu i rzeczy do uruchomienia / sprawdzenia po wdrożeniu na VM.

> **Status:** Wszystkie zaplanowane poprawki w kodzie (`src/`) są **zrobione** i przechodzą `npx prisma generate && npm run build` (`tsc`). Poniżej znajduje się podsumowanie wdrożonych zmian oraz checklista kroków po SSH na VM.

---

## Zrobione w kodzie (`src/`)
- [x] **#0 Waluty dla ADR-ów (`src/apiClient.ts`, `src/index.ts`)** — pobieranie `reportedCurrency` z `/stable/income-statement`, przeliczanie `revenueCurrent`, `revenueEstT0` i `revenueEstT2` na **USD** przez cache'owany kurs FX (`${CUR}USD` lub odwrotny `USD${CUR}`). Gdy brak kursu FX, spółka jest pomijana (nie zaniża sztucznie `P/S Forward` i `PSG Ratio`).
- [x] **#1 Walidacja wzorów (`src/metrics.ts`)** — ochrona przed `NaN`/`Infinity` i wartościami ujemnymi we wszystkich 4 funkcjach (bez zmiany schematu `psgRatio Float` w Prisma; percentyle, Discord i frontend ignorują `psgRatio <= 0` i `cagr2YForward <= 0`).
- [x] **#2 Wspólne statystyki i próg percentyla PSG (`src/stats.ts`, `src/index.ts`, `src/discordNotifier.ts`)** — `MIN_PSG_HISTORY_DAYS = 30` (zamiast 3), ignorowanie `psgRatio <= 0` i `cagr2YForward <= 0`, dodatkowe pole `psgHistoryCount` w `latestStocksCache.json`, brak duplikacji logiki.
- [x] **#3 Normalizacja symboli i limity (`src/server.ts`)** — `.trim().toUpperCase()`, deduplikacja i limit `MAX_SYMBOLS_PER_REQUEST = 50` w `POST /api/portfolio/quotes` oraz `POST /api/portfolio/summary`; normalizacja symbolu w `GET /api/companies/:symbol/summary`; walidacja `Number.isFinite` dla query params w `GET /api/stocks/top`.
- [x] **#4 Spójność dat w UTC + faktyczna data sesji USA (`src/stats.ts`, `src/index.ts`, `src/server.ts`, `src/discordNotifier.ts`, `src/cleanWeekends.ts`)** — `getUtcDateOnly()` / `formatUtcDateKey()`, `sessionDate` pobierana z `spyQuote.timestamp` (i przekazywana do `sendDailyDiscordReport(prisma, sessionDate)`), oraz `getUTCDay()` w `cleanWeekends.ts`.
- [x] **#5 Upgrade Gemini i `googleSearch` grounding (`src/aiService.ts`)** — modele konfigurowalne przez `.env`:
  - `GEMINI_COMPANY_MODEL` (domyślnie `gemini-3.5-flash-lite`),
  - `GEMINI_REPORT_MODEL` (domyślnie `gemini-3.8-flash`),
  - `GEMINI_ENABLE_SEARCH` (domyślnie włączone; wyłączenie przez `false`).
  - W `generatePortfolioSummary` włączony `tools: [{ googleSearch: {} }]` z dzisiejszą datą w prompcie i bezpiecznym fallbackiem bez wyszukiwania w razie błędu. *(Paid Tier jest już aktywny, kredyt `40,79 zł/mies.` z Google AI Pro przypisany, `5 000` darmowych wyszukiwań/mies.)*
- [x] **#6 Współdzielony `PrismaClient` (`src/discordNotifier.ts`)** — `sendDailyDiscordReport(prisma)` współdzieli klienta z `src/index.ts` i nie rozłącza go przedwcześnie.
- [x] **#7 Fallback w `getAnalystEstimates` (`src/apiClient.ts`)** — nie miesza lat historycznych z przyszłymi estymatami, gdy brakuje pełnych 3 przyszłych okresów.

---

## Do zrobienia po wdrożeniu na VM (SSH)
1. **Pull, build i restart API:**
   ```bash
   git pull
   npm install
   npx prisma generate
   npm run build
   pm2 restart stock-api
   ```
2. **Zweryfikować dostępne modele Gemini dla klucza API** (gdyby nazwa `gemini-3.5-flash-lite` lub `gemini-3.8-flash` wymagała podmiany w `.env`):
   ```bash
   npx ts-node list_models.ts
   ```
3. **NIE uruchamiać `node dist/cleanWeekends.js` przed przesunięciem historycznych dat!** Stare soboty w bazie to faktyczne piątkowe sesje USA zapisane przez poranny cron pod datą +1 dzień. Zamiast tego najpierw zrobić backup i przesunąć historyczne daty o `-1 day` (po rozwiązaniu kolizji z `2026-06-22` i `2026-08-03`).
4. **Sprawdzić / wyczyścić stare błędne rekordy ADR-ów** (`PKX`, `CIB`, `KSPI`, `BSAC`, `BCH`, `TM`, `MFG`, `JD`, itp.) zapisane przed naprawą walut — nowe skany liczą już w USD, ale starsze wiersze w `StockData` mają jeszcze dawne `psRatioForward` i `psgRatio`. *(Osobno zerknąć na `NBIS`.)*
5. **Sprawdzić anomalię `NVDA` z okolic `2026-11-20`** (jednodniowy pik `Analyst Upside` do ~120% w tabeli `StockData`).
6. **Przebudować cache** — uruchomienie `npm run fetch:data` (lub samego `regenerateCache`) wygeneruje świeże `latestStocksCache.json` i `companiesCache.json` z progiem 30 dni dla percentyla PSG.

---

## Opcjonalne rozszerzenia na później
- Pobierać z FMP **`sector` / `industry`** oraz **liczbę analityków** (`price-target-consensus` / `profile`), żeby lepiej odsiewać spółki cykliczne, biotech i pojedyncze nieaktualne targety.
- Rozważyć **pomocniczą metrykę wzrostu** (np. `FY actual → T1` albo `1Y Forward Growth`) obok `2Y CAGR Forward` (`T0 → T2`).
- Rozważyć migrację Prisma `psgRatio Float?` i zwracanie `null` zamiast `0` dla `cagr2YForward <= 0`.
