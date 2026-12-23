# BACKEND TODO — `stock_tracker`

Lista zmian i rzeczy do sprawdzenia po stronie backendu (do wdrożenia z komputera z dostępem do VM).

> **Kontekst:** Frontend (`frontend/`) został już zaktualizowany i dostosowany do istniejącego kontraktu API. Wszystkie poniższe poprawki dotyczą wyłącznie backendu (`src/`, `prisma/`).

---

## 0. KRYTYCZNY: Mieszanie walut w `P/S Forward` i `PSG Ratio` (ADR-y!)
- **Pliki:** `src/apiClient.ts`, `src/index.ts`, `src/metrics.ts`
- **Problem (potwierdzony na żywo w skanerze!):**
  - FMP `/stable/quote` zwraca `marketCap` w **USD**.
  - FMP `/stable/analyst-estimates` i `/stable/income-statement` zwracają przychody (`revenueAvg`, `revenue`) w **walucie raportowania spółki** (`reportedCurrency` — np. **KRW** dla `PKX`, **COP** dla `CIB`, **KZT** dla `KSPI`, **CLP** dla `BSAC`/`BCH`, **JPY** dla `TM`/`MFG`, **CNY** dla `JD`).
  - Efekt: `marketCap (USD) / revenueEstT2 (waluta lokalna)` daje np. dla Toyoty (`TM`, JPY ~150×) `P/S Forward ≈ 0.005` i `PSG < 0.01`, przez co **wszystkie zagraniczne ADR-y lądują na szczycie skanera jako rzekome „najtańsze okazje”**. *(Sam `2Y CAGR Forward` jest poprawny, bo dzieli `T2 / T0` w tej samej walucie.)*
- **Do zrobienia:**
  - Pobierać `reportedCurrency` z `/stable/income-statement` lub `currency` z `/stable/profile` (przy okazji jednorazowego pobierania profilu!).
  - **Opcja A (najlepsza):** przeliczać `revenueCurrent`, `revenueEstT0`, `revenueEstT2` z `reportedCurrency` na **USD** (przez kurs FX z FMP lub stałe/dzienne cache kursów FX na dany dzień skanu) przed wyliczeniem `psRatioForward` i `psgRatio`.
  - **Opcja B (szybka):** tymczasowo pomijać spółki z `reportedCurrency !== 'USD'` lub nie wyliczać dla nich `P/S` / `PSG`.
  - Po naprawie przeliczyć / usunąć błędne historyczne wartości `psRatioForward` i `psgRatio` dla zagranicznych spółek w bazie oraz odbudować `latestStocksCache.json`.
  - *(Dla `NBIS` — Nebius Group — sprawdzić osobno: ma `2Y CAGR: 183.9%`, więc bardzo niskie `PSG` może być prawdziwym hypergrowthem albo efektem EUR/ADR.)*

## 1. `PSG Ratio` przy zerowym lub ujemnym wzroście (ważne)
- **Plik:** `src/metrics.ts` (`calculatePSG`)
- **Problem:** Dla `revenue2YGrowth <= 0` funkcja zwraca `0`. Przez to spółki bez wzrostu lub ze spadkiem przychodów mogą udawać „rekordowo tanie” wyceny w bazie, sortowaniu oraz przy liczeniu percentyli PSG.
- **Do zrobienia:**
  - Zdecydować, czy zrobić `psgRatio Float?` w `prisma/schema.prisma` (migracja) i zwracać `null` zamiast `0`, albo co najmniej pomijać rekordy z `cagr2YForward <= 0` / `psgRatio <= 0` przy liczeniu percentyli PSG i w raporcie Discord.
  - Sprawdzić zgodność z frontendem (`StockScreener.tsx` już obsługuje `null` / `<= 0` i wyświetla `b/d`).

## 2. Minimalna długość historii do percentyla PSG (ważne)
- **Pliki:** `src/index.ts` (`regenerateCache`), `src/discordNotifier.ts` (`sendDailyDiscordReport`)
- **Problem:** Percentyl PSG jest liczony już przy `history.length >= 3` (3 dni danych), więc świeże spółki dostają fałszywe oznaczenia `💎 / P20` („Dołek wyceny”).
- **Do zrobienia:**
  - Podnieść próg z `>= 3` do np. **`>= 30`** (lub `>= 60`) dni danych.
  - Pomijać w historii wartości `psgRatio <= 0` oraz `cagr2YForward <= 0`.
  - Opcjonalnie dołączyć `psgHistoryCount` do obiektów w `latestStocksCache.json`, żeby frontend mógł pokazywać liczbę próbek przy badge'u percentyla.
  - Wydzielić wspólną funkcję obliczania percentyla zamiast duplikować logikę w `src/index.ts` i `src/discordNotifier.ts`.

## 3. Normalizacja symboli i limity w API
- **Plik:** `src/server.ts`
- **Do zrobienia:**
  - Normalizować `symbol` do `.toUpperCase().trim()` w `GET /api/companies/:symbol/summary`.
  - Normalizować tablicę `symbols` (`.toUpperCase().trim()`, deduplikacja) i dodać sensowny limit długości (np. max 50–100 symboli) w `POST /api/portfolio/quotes` oraz `POST /api/portfolio/summary`.
  - Rozważyć sprawdzenie poprawności typu danych wejściowych (`symbols.every(s => typeof s === 'string')`).

## 4. Spójność dat (sobotnie rekordy / strefa czasowa)
- **Pliki:** `src/server.ts` (`/api/stocks`), `src/index.ts`, baza PostgreSQL
- **Problem:** Na wykresie `NVDA` pojawiały się sobotnie daty (np. `2026-08-15`, `2026-10-31`).
- **Do zrobienia:**
  - Sprawdzić w bazie, czy są rekordy z weekendu (uruchomić `src/cleanWeekends.ts` lub zweryfikować `date` w PostgreSQL).
  - Zweryfikować strefę czasową VM względem przeliczania w `src/server.ts`:
    `const localDate = new Date(curr.date.getTime() - (curr.date.getTimezoneOffset() * 60000));`
    Najbezpieczniej zapisywać i formatować daty giełdowe konsekwentnie w UTC (np. `YYYY-MM-DD` z daty sesji USA).

## 5. Do weryfikacji na VM (drobiazgi / dane)
- **Anomalie jednodniowe w danych FMP:** na wykresie `NVDA` `Analyst Upside` był ostry jednodniowy pik do ~120% w okolicach ~`2026-11-20` — sprawdzić rekord w DB dla `NVDA` z listopada 2026 (`price`, `targetConsensus`, `upside`).
- **`src/discordNotifier.ts`:** tworzy osobną instancję `new PrismaClient()` i wywołuje `await prisma.$disconnect()` — lepiej przekazać istniejącego klienta z `src/index.ts`.
- **`src/aiService.ts`:** zweryfikować nazwę modelu `'gemini-3.1-flash-lite'` w logach / dostępności API na produkcji.
- **`src/apiClient.ts` (`getAnalystEstimates`):**
  - Obecnie używa `T0 → T2` (wyłącznie przyszłe lata `new Date(e.date) > today`), co dla spółek cyklicznych z rokiem obrotowym kończącym się jesienią (np. `MU`) daje zupełnie inny wynik niż wskaźniki bazujące na ostatnim zamkniętym roku (np. `MU` ma `~5%` dla `FY27→FY29` vs `~41%` na serwisach liczących od `FY26`).
  - Jeśli chcemy zachować `T0 → T2` jako główny wskaźnik, rozważyć dodanie **drugiej, pomocniczej** metryki (np. `cagrFromCurrent` / `1Y Forward Growth`), żeby łatwo odróżniać spółki wzrostowe od cyklicznych po szczycie.
  - Sprawdzić fallback, gdy `futureEstimates.length < 3`, aby nie mieszał lat historycznych z estymatami bez wyraźnego oznaczenia.

## 6. Opcjonalne rozszerzenia skanera (większy skok jakości)
- Pobierać i zapisywać z FMP (np. przy profilu spółki lub konsensusie):
  - `sector` / `industry` (żeby odfiltrować np. biotech, surowce, banki lub cykliczne),
  - liczbę analityków w `price-target-consensus` (odróżnienie rzetelnego konsensusu od 1 nieaktualnego targetu),
  - opcjonalnie metrykę jakości biznesu (np. marża operacyjna / brutto lub Forward P/E).

---

## Po wdrożeniu na VM
1. `npm run build`
2. Przetestować endpointy (`/api/companies`, `/api/stocks?symbol=NVDA`, `/api/stocks/top`, `/api/portfolio/quotes`)
3. Przebudować cache (`latestStocksCache.json`, `companiesCache.json`)
4. Zrestartować proces API (`pm2 restart stock-api`)
