import test from 'node:test';
import assert from 'node:assert/strict';
import { TerminalChart } from '#components/charts/TerminalChart.js';

test('legacy Terminal bars open as candles and explicit OHLC choices persist', () => {
  let saved = JSON.stringify({ chartType: 'bars', spacing: 22 });
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => saved,
    setItem: (_, value) => { saved = value; },
  } });
  try {
    const chart = Object.assign(Object.create(TerminalChart.prototype), {
      terminal: true, _storageKey: () => 'test', indicators: {},
    });
    chart._loadPersistedState();
    assert.equal(chart.chartType, 'candle');
    assert.equal(chart.spacing, 22);
    chart.chartType = 'bars';
    chart._savePersistedState();
    chart.chartType = 'candle';
    chart._loadPersistedState();
    assert.equal(chart.chartType, 'bars');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});
