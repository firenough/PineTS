// SPDX-License-Identifier: AGPL-3.0-only
// Regression: time_close(timeframe) on a higher timeframe must be the close of that
// higher-timeframe bar, not the start of the period that contains the chart bar.
// Before the fix, on a daily chart, time_close("M") returned the first day of the
// current month (and a weekly "close" returned Monday's open). That made HTF
// countdowns negative/zero and broke scripts that use time_close(HTF) as a window end.

import { describe, it, expect } from 'vitest';
import { PineTS } from '../../src/PineTS.class';

const DAY = 86_400_000;
const START = Date.UTC(2026, 11, 1); // 2026-12-01 00:00 UTC

function dailyProvider(count: number) {
    const bars = Array.from({ length: count }, (_, i) => {
        const t = START + i * DAY;
        const c = 100 + i;
        return { openTime: t, open: c, high: c + 1, low: c - 1, close: c, volume: 1 };
    });
    return {
        newBar: false,
        getMarketData: async () => bars,
        getSymbolInfo: async () => null,
    };
}

const code = `//@version=6
indicator("time_close higher TF")
plot(time_close("M"), "tcM")
plot(time("M"), "tM")
plot(time_close("W"), "tcW")
`;

describe('time_close(timeframe) on a higher timeframe (daily chart)', () => {
    it('returns the end of the monthly bar containing the chart bar', async () => {
        const pine = new PineTS(dailyProvider(45) as any, 'TEST', 'D');
        const { plots } = await pine.run(code);
        const tcM = plots.tcM.data;
        const tM = plots.tM.data;

        // 2027-01-14 is UTC+0 midnight in this provider (45th bar, index 44).
        // time("M") is where the January bar opens; time_close("M") must be
        // where the January bar closes, i.e. 2027-02-01 00:00 UTC.
        expect(tM[tM.length - 1].value).toBe(Date.UTC(2027, 0, 1));
        expect(tcM[tcM.length - 1].value).toBe(Date.UTC(2027, 1, 1));

        // The December bar opens 2026-12-01 and closes 2027-01-01.
        const dec15 = tcM.find((p: any) => p.time === Date.UTC(2026, 11, 15));
        expect(dec15?.value).toBe(Date.UTC(2027, 0, 1));
    });

    it('returns the end of the weekly bar containing the chart bar', async () => {
        const pine = new PineTS(dailyProvider(45) as any, 'TEST', 'D');
        const { plots } = await pine.run(code);
        const tcW = plots.tcW.data;

        // 2027-01-14 (Thursday) is in the week starting Monday 2027-01-11;
        // its close is the start of the next weekly bar, 2027-01-18 00:00 UTC.
        const jan14 = tcW.find((p: any) => p.time === Date.UTC(2027, 0, 14));
        expect(jan14?.value).toBe(Date.UTC(2027, 0, 18));
    });

    it('uses the symbol timezone and session for a SINA-like all-day daily chart', async () => {
        // Daily bars labelled 00:00 Asia/Shanghai (16:00 UTC the previous day),
        // session 0000-2400 exactly as the hub's SINA symbols declare.
        const start = Date.UTC(2026, 10, 30, 16); // 2026-12-01 00:00 Asia/Shanghai
        const bars = Array.from({ length: 45 }, (_, i) => {
            const t = start + i * DAY;
            const c = 100 + i;
            return { openTime: t, open: c, high: c + 1, low: c - 1, close: c, volume: 1 };
        });
        const provider = {
            newBar: false,
            getMarketData: async () => bars,
            getSymbolInfo: async () => ({ timezone: 'Asia/Shanghai', session: '0000-2400' }),
        };
        const pine = new PineTS(provider as any, 'TEST', 'D');
        const { plots } = await pine.run(`//@version=6
indicator("time_close higher TF Shanghai")
plot(time_close("M"), "tcM")
plot(time("M"), "tM")
`);
        const tcM = plots.tcM.data;
        const tM = plots.tM.data;

        // January opens 2027-01-01 00:00 +08 and closes 2027-02-01 00:00 +08.
        expect(tM[tM.length - 1].value).toBe(Date.UTC(2026, 11, 31, 16));
        expect(tcM[tcM.length - 1].value).toBe(Date.UTC(2027, 0, 31, 16));
    });
});
