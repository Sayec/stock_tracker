// Wzór na CAGR (T0 -> T2): sqrt(revenue_est_t2 / revenue_est_t0) - 1
export function calculateRevenue2YGrowth(revenueEstT0: number, revenueEstT2: number): number {
  if (!Number.isFinite(revenueEstT0) || !Number.isFinite(revenueEstT2) || revenueEstT0 <= 0 || revenueEstT2 < 0) {
    return 0;
  }
  const result = Math.sqrt(revenueEstT2 / revenueEstT0) - 1;
  return Number.isFinite(result) ? result : 0;
}

// Wzór na PS Ratio Forward: Market Cap / revenue_est_t2
export function calculatePSRatioForward(marketCap: number, revenueEstT2: number): number {
  if (!Number.isFinite(marketCap) || !Number.isFinite(revenueEstT2) || marketCap <= 0 || revenueEstT2 <= 0) {
    return 0;
  }
  const result = marketCap / revenueEstT2;
  return Number.isFinite(result) ? result : 0;
}

// Wzór na PSG: (PS Ratio 2Y Forward) / (Revenue Estimates 2Y Growth * 100)
// Uwaga: przy braku/ujemnym wzroście zwraca 0 dla zgodności z kolumną `Float` w Prisma;
// filtrowanie i obliczanie percentyli ignorują wartości <= 0 (zob. src/stats.ts).
export function calculatePSG(psRatioForward: number, revenue2YGrowth: number): number {
  if (
    !Number.isFinite(psRatioForward) ||
    !Number.isFinite(revenue2YGrowth) ||
    psRatioForward <= 0 ||
    revenue2YGrowth <= 0
  ) {
    return 0;
  }
  const result = psRatioForward / (revenue2YGrowth * 100);
  return Number.isFinite(result) ? result : 0;
}

// Wzór na Upside: (target_consensus - price) / price
export function calculateUpside(targetConsensus: number, price: number): number {
  if (!Number.isFinite(targetConsensus) || !Number.isFinite(price) || price <= 0) {
    return 0;
  }
  const result = (targetConsensus - price) / price;
  return Number.isFinite(result) ? result : 0;
}
