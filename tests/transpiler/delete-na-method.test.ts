// SPDX-License-Identifier: AGPL-3.0-only

import { describe, it, expect } from 'vitest';
import { PineTS, Provider } from 'index';
import { transpile } from '../../src/transpiler/index';

/**
 * Regression guard: TradingView treats `delete()` on an `na` drawing (line, box,
 * label, linefill, polyline, table) as a no-op, whether written as `id.delete()`
 * or `ns.delete(id)`. The `na` can come from an array element (`array.pop()`),
 * an array `get`/`shift`/`remove`, a loop variable, a function return or a
 * conditional — not only from a `var` / UDT field read (`$.get(...)`).
 */

function makePineTS(periods = 60) {
    const start = new Date('2024-01-01').getTime();
    return new PineTS(Provider.Mock, 'BTCUSDC', '60', periods, start, start + periods * 3600 * 1000);
}

function lastPlotValue(plots: any, title: string): any {
    const series = plots[title].data;
    return series[series.length - 1].value;
}

function transpileToString(pineCode: string): string {
    return transpile(pineCode).toString();
}

describe('delete on na drawings (method and namespace forms)', () => {
    it('transpiler: outer .delete() after array.pop() gets optional call chaining', () => {
        const out = transpileToString(`
//@version=5
indicator("chain delete transpile", overlay=true)
type S
    label[] ls
var S s = S.new(array.new<label>(1, label(na)))
while s.ls.size() > 0
    s.ls.pop().delete()
plot(close)
`);
        expect(out).not.toMatch(/\)\.delete\s*\(/);
        expect(out).toMatch(/\?\.\s*delete\s*\?\.\s*\(/);
    });

    it('array.new<label>(1, label(na)) + while pop().delete() drains without throwing (LuxAlgo pattern)', async () => {
        const { plots } = await makePineTS().run(`
//@version=5
indicator("luxalgo aLabels drain", overlay=true)
type BoxState
    label[] aLabels
var BoxState st = BoxState.new(array.new<label>(1, label(na)))
var int drainedNa = 0
if bar_index == 20
    while st.aLabels.size() > 0
        st.aLabels.pop().delete()
        drainedNa += 1
    st.aLabels.unshift(label.new(bar_index, high))
if bar_index == 40
    while st.aLabels.size() > 0
        st.aLabels.pop().delete()
plot(st.aLabels.size(), "remaining")
plot(drainedNa, "drainedNa")
`);
        // size 1 initial na popped once at bar 20 (no-op delete), 1 real label pushed then popped at bar 40.
        expect(lastPlotValue(plots, 'drainedNa')).toBe(1);
        expect(lastPlotValue(plots, 'remaining')).toBe(0);
    });

    it('pop() returning na or real lines: method delete is no-op on na and deletes real ones', async () => {
        const { plots } = await makePineTS().run(`
//@version=5
indicator("mixed pop delete", overlay=true)
var line[] arr = array.new<line>(2, na)
if bar_index == 30
    l1 = line.new(1, 100, 5, 100)
    l2 = line.new(2, 101, 6, 101)
    array.push(arr, l1)
    array.push(arr, l2)
    arr.pop().delete()
    arr.pop().delete()
    arr.pop().delete()
    arr.pop().delete()
plot(line.all.size(), "activeLines")
`);
        expect(lastPlotValue(plots, 'activeLines')).toBe(0);
    });

    it('for-in loop variable holding na + local var from pop() → .delete() is safe and deletes real label', async () => {
        const { plots } = await makePineTS().run(`
//@version=5
indicator("loop and local delete", overlay=true)
var label[] labs = array.new<label>(1, na)
var label[] extra = array.new<label>(0)
var bool doneLocal = false
if bar_index == 10
    array.push(labs, label.new(1, 100, "ok"))
    for l in labs
        l.delete()
if bar_index == 20
    array.push(extra, label.new(1, 100, "temp"))
    tmp = extra.pop()
    tmp.delete()
    var label[] naArr = array.new<label>(1, na)
    alsoNa = array.pop(naArr)
    alsoNa.delete()
    doneLocal := true
plot(label.all.size(), "activeLabels")
plot(doneLocal ? 1 : 0, "doneLocal")
`);
        expect(lastPlotValue(plots, 'activeLabels')).toBe(0);
        expect(lastPlotValue(plots, 'doneLocal')).toBe(1);
    });

    it('namespace delete(id) on na and map.remove remain intact', async () => {
        const { plots } = await makePineTS().run(`
//@version=5
indicator("namespace and map remove", overlay=true)
var box b = na
var map<string, int> m = map.new<string, int>()
if bar_index == 5
    box.delete(b)
    label.delete(na)
    line.delete(na)
    map.put(m, "a", 1)
    map.remove(m, "a")
    map.put(m, "b", 2)
    m.remove("b")
plot(map.size(m), "mapSize")
`);
        expect(lastPlotValue(plots, 'mapSize')).toBe(0);
    });
});
