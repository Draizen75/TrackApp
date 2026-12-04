import { buildEarningsSummary, type DailyProfitItem } from '../src/hooks/useDbQueries';

describe('buildEarningsSummary', () => {
  it('computes today, yesterday, week, and month summaries from local daily profits', () => {
    const referenceDate = new Date(2026, 11, 4, 10, 30, 0); // Fri Dec 4, 2026
    const dailyProfits: DailyProfitItem[] = [
      { dateKey: '2026-11-30', date: 'Mon, 11/30', profit: 50, grossProfit: 50, netProfit: 50, pendingEarnings: 0, txCount: 2 },
      { dateKey: '2026-12-01', date: 'Tue, 12/1', profit: 80, grossProfit: 90, netProfit: 80, pendingEarnings: 10, txCount: 3 },
      { dateKey: '2026-12-03', date: 'Thu, 12/3', profit: 120, grossProfit: 140, netProfit: 120, pendingEarnings: 20, txCount: 4 },
      { dateKey: '2026-12-04', date: 'Fri, 12/4', profit: 60, grossProfit: 65, netProfit: 60, pendingEarnings: 5, txCount: 2 },
    ];

    const summary = buildEarningsSummary(dailyProfits, referenceDate);

    expect(summary.today).toEqual({
      grossProfit: 65,
      netProfit: 60,
      pendingEarnings: 5,
      txCount: 2,
    });
    expect(summary.yesterday).toEqual({
      grossProfit: 140,
      netProfit: 120,
      pendingEarnings: 20,
      txCount: 4,
    });
    expect(summary.week).toEqual({
      grossProfit: 345,
      netProfit: 310,
      pendingEarnings: 35,
      txCount: 11,
    });
    expect(summary.month).toEqual({
      grossProfit: 295,
      netProfit: 260,
      pendingEarnings: 35,
      txCount: 9,
    });
  });
});
