// SPDX-License-Identifier: AGPL-3.0-only

import { describe, it, expect } from 'vitest';
import { PineTS, Provider } from 'index';
import { transpile } from '../../src/transpiler/index';

/**
 * Regression guard: a `switch` used as a value (e.g. the last expression of a
 * function) lowers to `(() => { let t = ...; ... })()` — a plain JS IIFE whose
 * local `let` variables are intentionally kept as plain JS bindings (not
 * registered in `scopeManager.scopes`).
 *
 * Their references must NEVER be rewritten to `$.let.<name>` (which is undefined
 * on the context). Before this fix, passing such a local to a drawing method
 * (`set_top`, `set_bottom`, `set_xy1`, `set_xy`, ...) emitted `$.let.t`, so the
 * drawing got `undefined` coordinates and was dropped by the renderer adapter.
 */

function makePineTS(periods = 80) {
    const start = new Date('2024-01-01').getTime();
    return new PineTS(Provider.Mock, 'BTCUSDC', '60', periods, start, start + periods * 3600 * 1000);
}

function lastObjects(plots: any, key: string): any[] {
    const series = plots[key]?.data || [];
    return series.length ? (series[series.length - 1].value as any[]) : [];
}

describe('local variables of switch-expression IIFEs passed to method calls', () => {
    it('emits plain local identifiers (not $.let.*) for switch-arm locals in method args', () => {
        const out = transpile(`
//@version=5
indicator("repro", overlay=true)
type B
    box b = box.new(na, na, na, na)
var B v = B.new()
method run(B this) =>
    switch
        close > 0 =>
            t = high
            this.b.set_top(t)
            1
        => 0
plot(v.run())
`).toString();
        expect(out).toContain('let t =');
        expect(out).not.toContain('$.let.t');
        expect(out).toMatch(/set_top\??\.\(\$\.get\(t, 0\)|t\)/);
    });

    it('box set_top/set_bottom from switch-arm locals get finite numeric coordinates', async () => {
        const { plots } = await makePineTS().run(`
//@version=5
indicator("box coords", overlay=true)
type B
    box b
var box gb = box.new(na, na, na, na)
var B v = B.new(gb)
method run(B this) =>
    switch
        close > 0 =>
            topP = high
            botP = low
            this.b.set_left(bar_index - 5)
            this.b.set_right(bar_index)
            this.b.set_top(topP)
            this.b.set_bottom(botP)
            this.b.set_bgcolor(color.new(color.green, 90))
            1
        => 0
plot(v.run())
`);
        const boxes = lastObjects(plots, '__boxes__');
        expect(boxes.length).toBeGreaterThan(0);
        const filled = boxes.filter((b) => typeof b.top === 'number' && Number.isFinite(b.top));
        expect(filled.length).toBeGreaterThan(0);
        for (const b of boxes) {
            if (typeof b.top === 'number' && Number.isFinite(b.top)) {
                expect(b.top).toBeGreaterThan(b.bottom);
            }
        }
    });

    it('line set_xy1/set_xy2 and label set_xy from switch-arm locals keep coordinates', async () => {
        const { plots } = await makePineTS().run(`
//@version=5
indicator("line label coords", overlay=true)
var line ln = line.new(na, na, na, na)
var label lb = label.new(na, na, text="")
f() =>
    switch
        close > 0 =>
            x1 = bar_index - 10
            y1 = high
            x2 = bar_index
            y2 = low
            ln.set_xy1(x1, y1)
            ln.set_xy2(x2, y2)
            lb.set_xy(x2, y1)
            lb.set_text('LL')
            1
        => 0
plot(f())
`);
        const lines = lastObjects(plots, '__lines__');
        expect(lines.length).toBe(1);
        expect(Number.isFinite(lines[0].x1)).toBe(true);
        expect(Number.isFinite(lines[0].y1)).toBe(true);
        expect(Number.isFinite(lines[0].x2)).toBe(true);
        expect(Number.isFinite(lines[0].y2)).toBe(true);

        const labels = lastObjects(plots, '__labels__').filter((l) => !l._deleted && l.text === 'LL');
        expect(labels.length).toBe(1);
        expect(Number.isFinite(labels[0].x)).toBe(true);
        expect(Number.isFinite(labels[0].y)).toBe(true);
    });

    it('switch-arm local reassignment and derived expressions stay plain JS locals', async () => {
        const { plots } = await makePineTS().run(`
//@version=5
indicator("reassign", overlay=true)
var box b = box.new(na, na, na, na)
f() =>
    switch
        close > 0 =>
            p = 1.0
            p := high
            d = p - low
            t = p + d * 0
            b.set_left(bar_index - 3)
            b.set_right(bar_index)
            b.set_top(t)
            b.set_bottom(low)
            math.max(t, 0)
        => 0
plot(f())
`);
        const boxes = lastObjects(plots, '__boxes__');
        const valid = boxes.filter((b) => typeof b.top === 'number' && Number.isFinite(b.top));
        expect(valid.length).toBeGreaterThan(0);
    });

    it('user function call with a switch-arm local passes the real value', async () => {
        const { plots } = await makePineTS().run(`
//@version=5
indicator("fn arg", overlay=true)
var float outVal = na
identity(x) => x
f() =>
    switch
        close > 0 =>
            t = high
            outVal := identity(t)
            outVal
        => 0.0
plot(f())
`);
        const s = plots[Object.keys(plots)[0]].data;
        const lastVal = s[s.length - 1].value;
        expect(typeof lastVal).toBe('number');
        expect(Number.isFinite(lastVal)).toBe(true);
        expect(lastVal).toBeGreaterThan(100);
    });

    it('namespace call and array index using switch-arm locals also stay correct', async () => {
        const { plots } = await makePineTS().run(`
//@version=5
indicator("ns arg and index", overlay=true)
var array<float> arr = array.new<float>()
var box b = box.new(na, na, na, na)
f() =>
    switch
        close > 0 =>
            arr.push(high)
            idx = arr.size() - 1
            val = arr.get(idx)
            t = math.max(val, low)
            b.set_left(bar_index - 2)
            b.set_right(bar_index)
            b.set_top(t)
            b.set_bottom(low)
            t
        => 0.0
plot(f())
`);
        const boxes = lastObjects(plots, '__boxes__').filter((b) => !b._deleted);
        const valid = boxes.filter((b) => typeof b.top === 'number' && Number.isFinite(b.top));
        expect(valid.length).toBeGreaterThan(0);
    });
});
