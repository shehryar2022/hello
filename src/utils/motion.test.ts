import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPct, easeOutCubic, interpolateValue } from './motion';

test('easeOutCubic clamps and stays monotonic between 0 and 1', () => {
  assert.equal(easeOutCubic(-0.5), 0);
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.equal(easeOutCubic(1.5), 1);
  const q1 = easeOutCubic(0.25);
  const mid = easeOutCubic(0.5);
  const q3 = easeOutCubic(0.75);
  assert.ok(q1 > 0.25 && q1 < mid);
  assert.ok(mid === 0.875);
  assert.ok(q3 > mid && q3 < 1);
});

test('interpolateValue transitions smoothly between values', () => {
  assert.equal(interpolateValue(100, 200, 0), 100);
  assert.equal(interpolateValue(100, 200, 1), 200);
  assert.equal(interpolateValue(0, 1000, 0.5), 875);
  assert.equal(interpolateValue(Number.NaN, 50, 1), 50);
});

test('clampPct handles bounds and invalid divisors safely', () => {
  assert.equal(clampPct(45, 100), 45);
  assert.equal(clampPct(-10, 100), 0);
  assert.equal(clampPct(250, 100), 100);
  assert.equal(clampPct(50, 0), 0);
  assert.equal(clampPct(Number.NaN, 100), 0);
});
