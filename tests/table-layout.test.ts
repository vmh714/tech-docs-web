import { describe, expect, it } from 'vitest';
import { computeColumnLayout } from '../src/lib/tableLayout.js';

describe('computeColumnLayout', () =>
{
  it('returns empty plan for zero columns', () =>
  {
    expect(computeColumnLayout([])).toEqual({
      colPx: [],
      colPct: [],
      minWidthPx: 0,
      shouldScrollMobile: false,
    });
  });

  it('keeps compact 2-col table (Thao tác | Mô tả) fitting mobile without horizontal scroll', () =>
  {
    const plan = computeColumnLayout([
      {
        headerLen: 8,
        headerMaxWordLen: 4,
        bodyLengths: [6, 3, 6, 4, 7],
        maxTokenLen: 7,
      },
      {
        headerLen: 5,
        headerMaxWordLen: 2,
        bodyLengths: [18, 25, 29, 44, 14],
        maxTokenLen: 6,
      },
    ]);

    expect(plan.shouldScrollMobile).toBe(false);
    expect(plan.minWidthPx).toBe(0);
    expect(plan.colPx[0]).toBeLessThan(plan.colPx[1]);
    expect(plan.colPct.reduce((sum, p) => sum + p, 0)).toBeCloseTo(100, 5);
  });

  it('keeps medium 2-col table fitting mobile cleanly when totalPx <= 390', () =>
  {
    const plan = computeColumnLayout([
      {
        headerLen: 10,
        headerMaxWordLen: 5,
        bodyLengths: [11, 14, 12],
        maxTokenLen: 8,
      },
      {
        headerLen: 9,
        headerMaxWordLen: 4,
        bodyLengths: [26, 31, 35],
        maxTokenLen: 8,
      },
    ]);

    expect(plan.colPx[0] + plan.colPx[1]).toBeLessThanOrEqual(390);
    expect(plan.shouldScrollMobile).toBe(false);
    expect(plan.minWidthPx).toBe(0);
    expect(plan.colPct.reduce((sum, p) => sum + p, 0)).toBeCloseTo(100, 5);
  });

  it('enables horizontal scroll with balanced widths for heavy 2-col prose comparisons', () =>
  {
    const plan = computeColumnLayout([
      {
        headerLen: 18,
        headerMaxWordLen: 7,
        bodyLengths: [76, 82, 85, 79],
        maxTokenLen: 11,
      },
      {
        headerLen: 20,
        headerMaxWordLen: 8,
        bodyLengths: [78, 84, 80, 81],
        maxTokenLen: 12,
      },
    ]);

    expect(plan.shouldScrollMobile).toBe(true);
    expect(plan.minWidthPx).toBeGreaterThan(390);
    expect(plan.colPct[0]).toBeGreaterThanOrEqual(45);
    expect(plan.colPct[1]).toBeGreaterThanOrEqual(45);
  });

  it('sizes Rust 3-col table with compact first column and spacious prose column', () =>
  {
    const plan = computeColumnLayout([
      {
        headerLen: 9,
        headerMaxWordLen: 4,
        bodyLengths: [10, 10, 10],
        maxTokenLen: 10,
      },
      {
        headerLen: 17,
        headerMaxWordLen: 6,
        bodyLengths: [30, 25, 22],
        maxTokenLen: 14,
      },
      {
        headerLen: 14,
        headerMaxWordLen: 5,
        bodyLengths: [64, 58, 71],
        maxTokenLen: 12,
      },
    ]);

    expect(plan.shouldScrollMobile).toBe(true);
    expect(plan.colPx[0]).toBeGreaterThanOrEqual(95);
    expect(plan.colPx[0]).toBeLessThanOrEqual(135);
    expect(plan.colPx[2]).toBeGreaterThanOrEqual(220);
  });

  it('sizes Rust 4-col keyword table keeping short columns compact and description wide', () =>
  {
    const plan = computeColumnLayout([
      {
        headerLen: 7,
        headerMaxWordLen: 4,
        bodyLengths: [10, 14, 15],
        maxTokenLen: 5,
      },
      {
        headerLen: 13,
        headerMaxWordLen: 4,
        bodyLengths: [7, 7, 12],
        maxTokenLen: 7,
      },
      {
        headerLen: 20,
        headerMaxWordLen: 5,
        bodyLengths: [5, 14, 5],
        maxTokenLen: 5,
      },
      {
        headerLen: 23,
        headerMaxWordLen: 5,
        bodyLengths: [37, 25, 42],
        maxTokenLen: 8,
      },
    ]);

    expect(plan.shouldScrollMobile).toBe(true);
    expect(plan.colPx[0]).toBeLessThanOrEqual(140);
    expect(plan.colPx[1]).toBeLessThanOrEqual(140);
    expect(plan.colPx[2]).toBeLessThanOrEqual(140);
    expect(plan.colPx[3]).toBeGreaterThanOrEqual(220);
    expect(plan.minWidthPx).toBeGreaterThanOrEqual(520);
    expect(plan.minWidthPx).toBeLessThanOrEqual(680);
  });

  it('caps unbreakable 33-char identifier column in Rust 5-col roadmap so prose column is not starved', () =>
  {
    const plan = computeColumnLayout([
      {
        headerLen: 4,
        headerMaxWordLen: 4,
        bodyLengths: [1, 1, 1, 1],
        maxTokenLen: 1,
      },
      {
        headerLen: 17,
        headerMaxWordLen: 6,
        bodyLengths: [9, 5, 8, 10],
        maxTokenLen: 6,
      },
      {
        headerLen: 17,
        headerMaxWordLen: 4,
        bodyLengths: [33, 29, 31, 30],
        maxTokenLen: 33,
      },
      {
        headerLen: 18,
        headerMaxWordLen: 5,
        bodyLengths: [68, 74, 82, 62],
        maxTokenLen: 11,
      },
      {
        headerLen: 10,
        headerMaxWordLen: 5,
        bodyLengths: [5, 5, 5, 5],
        maxTokenLen: 1,
      },
    ]);

    expect(plan.shouldScrollMobile).toBe(true);
    expect(plan.colPx[0]).toBeLessThanOrEqual(80);
    expect(plan.colPx[2]).toBeLessThanOrEqual(215);
    expect(plan.colPx[3]).toBeGreaterThanOrEqual(240);
    expect(plan.colPx[4]).toBeLessThanOrEqual(95);
    expect(plan.colPct.reduce((sum, p) => sum + p, 0)).toBeCloseTo(100, 5);
  });

  it('sizes 7-col Rule of 0/3/5 matrix with wider first column and scroll min-width >= 750px', () =>
  {
    const shortFlagCol = {
      headerLen: 12,
      headerMaxWordLen: 8,
      bodyLengths: [11, 11, 11],
      maxTokenLen: 9,
    };

    const plan = computeColumnLayout([
      {
        headerLen: 29,
        headerMaxWordLen: 5,
        bodyLengths: [28, 32, 30],
        maxTokenLen: 7,
      },
      shortFlagCol,
      shortFlagCol,
      shortFlagCol,
      shortFlagCol,
      shortFlagCol,
      shortFlagCol,
    ]);

    expect(plan.shouldScrollMobile).toBe(true);
    expect(plan.minWidthPx).toBeGreaterThanOrEqual(750);
    expect(plan.colPx[0]).toBeGreaterThan(plan.colPx[1]);
    expect(plan.colPct.reduce((sum, p) => sum + p, 0)).toBeCloseTo(100, 5);
  });

  it('assigns 48px floor to completely empty columns', () =>
  {
    const plan = computeColumnLayout([
      {
        headerLen: 8,
        headerMaxWordLen: 8,
        bodyLengths: [10, 12],
        maxTokenLen: 10,
      },
      {
        headerLen: 0,
        headerMaxWordLen: 0,
        bodyLengths: [0, 0],
        maxTokenLen: 0,
      },
      {
        headerLen: 5,
        headerMaxWordLen: 5,
        bodyLengths: [42, 48],
        maxTokenLen: 9,
      },
    ]);

    expect(plan.colPx[1]).toBe(48);
    expect(plan.colPct.reduce((sum, p) => sum + p, 0)).toBeCloseTo(100, 5);
  });
});
