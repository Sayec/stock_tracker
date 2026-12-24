import { GoogleGenAI } from '@google/genai';
import { formatUtcDateKey } from './stats';

const apiKey = process.env.GEMINI_API_KEY;
const ai = new GoogleGenAI(apiKey ? { apiKey } : {});

const COMPANY_MODEL = process.env.GEMINI_COMPANY_MODEL || 'gemini-3.5-flash-lite';
const REPORT_MODEL = process.env.GEMINI_REPORT_MODEL || 'gemini-3.8-flash';
const ENABLE_SEARCH_GROUNDING = process.env.GEMINI_ENABLE_SEARCH !== 'false';

export async function generateCompanySummary(companyName: string, metrics: any[]): Promise<string> {
    if (!apiKey) {
        throw new Error('Brak klucza API Gemini. Upewnij się, że masz GEMINI_API_KEY w pliku .env');
    }

    let metricsText = '';
    if (metrics && metrics.length > 0) {
        const latest = metrics[metrics.length - 1];
        const dateStr = latest.date instanceof Date ? formatUtcDateKey(latest.date) : String(latest.date);
        const psgText = Number.isFinite(latest.psgRatio) && latest.psgRatio > 0
            ? latest.psgRatio.toFixed(2)
            : 'brak danych (ujemny lub zerowy prognozowany wzrost)';
        metricsText = `Najnowsze dane z ${dateStr}:
Cena akcji: $${latest.price}
Kapitalizacja: $${latest.marketCap}
Przewidywany wzrost przychodów (2Y CAGR): ${(latest.cagr2YForward * 100).toFixed(2)}%
Wskaźnik PSG (Price-to-Sales-to-Growth): ${psgText}
Potencjał wzrostu wg analityków (Upside): ${(latest.upside * 100).toFixed(2)}%`;
    }

    const prompt = `Jesteś profesjonalnym, zwięzłym analitykiem giełdowym na Wall Street.
Twoim zadaniem jest napisać krótkie, biznesowe podsumowanie dla spółki: ${companyName}.
Oto jej aktualne wskaźniki giełdowe z naszego systemu:
${metricsText}

Zasady, których absolutnie musisz przestrzegać:
1. ODPOWIADAJ WYŁĄCZNIE W JĘZYKU POLSKIM.
2. Zaczynasz od 3-4 zdań opisujących z czego znana jest ta firma, jakie konkretnie tworzy innowacje oraz jak nazywają się jej flagowe produkty/usługi (np. jeśli to SpaceX to wspomnij o rakietach Starship i systemie satelitarnym Starlink, jeśli Microsoft to o Windowsie, Azure, itp.). Skup się na realnym biznesie.
3. Ocena wskaźników finansowych ma być tylko pobocznym dodatkiem. NIE podawaj z powrotem ich dokładnych wartości liczbowych (np. CAGR, Upside, PSG), ponieważ użytkownik i tak widzi je na ekranie. Zamiast tego dodaj jedno, dwa zdania ogólnej rynkowej konkluzji (np. "Firma jest stabilna ale przewartościowana" lub "Szybko rosnący biznes o niskiej wycenie").
4. Na końcu wypunktuj 3 kluczowe produkty/usługi lub gałęzie biznesowe w formie krótkich punktów (bullet points), pogrubiając nazwy własne (np. • **Starship**: ...).
5. Nie używaj sztucznych zwrotów typu "Jako model językowy", "Z przyjemnością podsumuję". Od razu przejdź do rzeczy.`;

    try {
        const response = await ai.models.generateContent({
            model: COMPANY_MODEL,
            contents: prompt,
        });

        return response.text || 'Brak wygenerowanego podsumowania.';
    } catch (error) {
        console.error(`Błąd podczas generowania podsumowania przez AI (${COMPANY_MODEL}):`, error);
        throw error;
    }
}

export async function generatePortfolioSummary(symbols: string[], metrics: any[]): Promise<string> {
    if (!apiKey) {
        throw new Error('Brak klucza API Gemini. Upewnij się, że masz GEMINI_API_KEY w pliku .env');
    }

    if (!symbols || symbols.length === 0) {
        return 'Brak obserwowanych spółek do podsumowania.';
    }

    const todayStr = formatUtcDateKey(new Date());
    let metricsText = '';
    metrics.forEach(m => {
        metricsText += `Spółka: ${m.symbol}, Cena: $${m.price}, Upside: ${(m.upside * 100).toFixed(2)}%, CAGR: ${(m.cagr2YForward * 100).toFixed(2)}%\n`;
    });

    const prompt = `Jesteś analitykiem giełdowym na Wall Street, a ja jestem Twoim klientem. Dzisiejsza data: ${todayStr}.
Oto moje obserwowane spółki i ich aktualne parametry giełdowe z dzisiaj:
${metricsText}

Twoim zadaniem jest napisać dla mnie "Tygodniowy Raport Obserwowanych Spółek".
Opisz pokrótce najświeższe trendy, wiadomości branżowe lub innowacje z ostatnich 7 dni (nowe kontrakty, produkty, sprawozdania, rewizje analityków) dotyczące tych spółek.

Zasady, których absolutnie musisz przestrzegać:
1. ODPOWIADAJ WYŁĄCZNIE W JĘZYKU POLSKIM.
2. Napisz krótki wstęp analityka.
3. Dla każdej spółki poświęć osobny akapit: powiąż świeże wiadomości z jej aktualnymi wskaźnikami (np. Upside). Użyj punktów (bullet points), pogrubiając najważniejsze rzeczy.
4. Jeśli nie ma żadnych wiarygodnych wiadomości dla spółki z ostatniego tygodnia, nie zmyślaj — wymień ją na końcu z dopiskiem "Brak większych newsów".
5. Formatuj tekst ładnie w Markdownie, używając nagłówków (##).`;

    if (ENABLE_SEARCH_GROUNDING) {
        try {
            const response = await ai.models.generateContent({
                model: REPORT_MODEL,
                contents: prompt,
                config: {
                    tools: [{ googleSearch: {} }]
                }
            });
            return response.text || 'Brak wygenerowanego podsumowania.';
        } catch (groundingError) {
            console.warn(
                `⚠️ [AI] Raport z Google Search grounding nie powiódł się (${REPORT_MODEL}), ponawiam bez wyszukiwania:`,
                groundingError
            );
        }
    }

    try {
        const response = await ai.models.generateContent({
            model: REPORT_MODEL,
            contents: prompt,
        });

        return response.text || 'Brak wygenerowanego podsumowania.';
    } catch (error) {
        console.error(`Błąd podczas generowania raportu portfolio (${REPORT_MODEL}):`, error);
        throw error;
    }
}
