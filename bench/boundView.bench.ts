/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * What a receiver spends on a long invoice's BoundView: the document's schema
 * (the BoundView's own limits and every binding), and the checks
 * (`boundViewResultOf`: key facts, shown in full, not hidden) that BtpsServer
 * runs on arrival. A multi-page invoice laid out as a platform's preview
 * draws one: a sheet per A4 page, a heading band of labels on each page, a
 * row of five bound values (description, quantity, unit price, tax, amount)
 * with a rule under it and every other row shaded, and the totals at the end.
 * Measured at the earlier cap (1,000 text elements) and at 1.2's (5,000
 * text elements, about 25 pages). `yarn bench bench/boundView.bench.ts` runs it.
 */

import { readFileSync } from 'node:fs';
import { bench, describe } from 'vitest';
import { BTPS_FIELD_LIMITS } from '../src/core/server/constants/limits.js';
import { boundViewResultOf } from '../src/core/server/schemas/boundViewChecks.js';
import { processBtpDocSchema } from '../src/core/server/schemas/helpers.js';

const limits = BTPS_FIELD_LIMITS.boundView;
const arimo = JSON.parse(
  readFileSync(new URL('../packages/boundview/src/glyphs/arimo.json', import.meta.url), 'utf8'),
) as {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  glyphs: Record<string, { advance: number; path?: string }>;
};
const font = {
  unitsPerEm: arimo.unitsPerEm,
  ascent: arimo.ascent,
  descent: arimo.descent,
  glyphs: arimo.glyphs,
};

const PAGE = { width: 794, height: 1123 };
const MARGIN = 48;
const ROW = 24;
const money = { money: { group: ',', decimal: '.', prefix: 'A$' } } as const;
const columns = [
  { name: 'Description', role: 'description', x: 48, width: 300, align: 'start' },
  { name: 'Qty', role: 'quantity', x: 360, width: 50, align: 'end' },
  { name: 'Unit price', role: 'unitPrice', x: 420, width: 100, align: 'end' },
  { name: 'Tax', role: 'tax', x: 530, width: 90, align: 'end' },
  { name: 'Amount', role: 'lineTotal', x: 630, width: 116, align: 'end' },
] as const;

type Element = Record<string, unknown>;

/** A text in the body font, bound to `field`. */
const text = (
  field: string,
  x: number,
  y: number,
  width: number,
  align = 'start',
  format?: object,
): Element => ({
  type: 'text',
  bind: format ? { field, format } : { field },
  x,
  y,
  width,
  align,
  font: 'body',
  size: 11,
  colour: '#1f2933',
});
const label = (
  words: string,
  x: number,
  y: number,
  width: number,
  colour = '#52606d',
  align = 'start',
): Element => ({
  type: 'label',
  text: words,
  x,
  y,
  width,
  align,
  font: 'bold',
  size: 11,
  colour,
});

/** An invoice of `rows` lines and its BoundView, laid out page by page. */
const invoiceOf = (rows: number) => {
  const elements: Element[] = [];
  const breaks: number[] = [];
  let page = 0;
  let y = 0;
  const startPage = () => {
    const top = page * PAGE.height;
    if (page > 0) breaks.push(top);
    elements.push({
      type: 'rect',
      x: 0,
      y: top,
      width: PAGE.width,
      height: PAGE.height,
      fill: '#ffffff',
      stroke: '#e4e7eb',
      strokeWidth: 1,
    });
    elements.push(label(`Page ${page + 1}`, MARGIN, top + PAGE.height - 24, 120));
    y = top + (page === 0 ? 200 : 64);
    if (page === 0) {
      elements.push(label('Apexworld Pty Ltd', MARGIN, top + 64, 300, '#1f2933'));
      elements.push(label('Tax invoice', 600, top + 64, 146, '#1f2933', 'end'));
      elements.push(text('id', 600, top + 88, 146, 'end'));
      elements.push(text('issuedAt', 600, top + 108, 146, 'end', { date: 'd MMM yyyy' }));
      elements.push(text('dueAt', 600, top + 128, 146, 'end', { date: 'd MMM yyyy' }));
      elements.push(text('recipient.name', MARGIN, top + 108, 300));
    }
    elements.push({
      type: 'rect',
      x: MARGIN,
      y,
      width: PAGE.width - 2 * MARGIN,
      height: ROW,
      fill: '#0f1b2d',
    });
    for (const column of columns)
      elements.push(label(column.name, column.x, y + 16, column.width, '#ffffff', column.align));
    y += ROW;
  };
  startPage();
  for (let row = 0; row < rows; row++) {
    if (y + ROW > (page + 1) * PAGE.height - 64) {
      page++;
      startPage();
    }
    if (row % 2 === 1)
      elements.push({
        type: 'rect',
        x: MARGIN,
        y,
        width: PAGE.width - 2 * MARGIN,
        height: ROW,
        fill: '#f3f5f8',
      });
    for (const column of columns) {
      elements.push(
        text(
          `lineItems.rows.${row}.${column.name}`,
          column.x,
          y + 16,
          column.width,
          column.align,
          column.role === 'description' || column.role === 'quantity' ? undefined : money,
        ),
      );
    }
    elements.push({
      type: 'line',
      from: [MARGIN, y + ROW],
      to: [PAGE.width - MARGIN, y + ROW],
      stroke: '#e4e7eb',
      strokeWidth: 1,
    });
    y += ROW;
  }
  if (y + 4 * ROW > (page + 1) * PAGE.height - 64) {
    page++;
    startPage();
  }
  elements.push(label('Tax', 530, y + 20, 90, '#52606d', 'end'));
  elements.push(text('taxAmount', 630, y + 20, 116, 'end', money));
  elements.push(label('Total', 530, y + 44, 90, '#1f2933', 'end'));
  elements.push(text('totalAmount', 630, y + 44, 116, 'end', money));
  elements.push(text('description', MARGIN, y + 76, 400));

  const lines = Array.from({ length: rows }, (_, row) => ({
    Description: `Professional services, line ${row + 1}`,
    Qty: String((row % 9) + 1),
    'Unit price': 12500 + row,
    Tax: 1250,
    Amount: ((row % 9) + 1) * (12500 + row) + 1250,
  }));
  const total = lines.reduce((sum, line) => sum + line.Amount, 0);
  return {
    type: 'invoice',
    title: 'November',
    id: 'INV-0042',
    issuedAt: '2026-11-25T00:00:00.000Z',
    dueAt: '2026-12-09T00:00:00.000Z',
    totalAmount: { amount: total, currency: 'AUD' },
    taxAmount: { amount: 1250 * rows, currency: 'AUD' },
    recipient: { name: 'Northwind Studio' },
    description: 'Thanks for your business.',
    lineItems: {
      columns: columns.map(({ name }) => name),
      roles: Object.fromEntries(columns.map(({ name, role }) => [name, role])),
      rows: lines,
    },
    boundView: {
      format: 1,
      page: { width: PAGE.width, height: (page + 1) * PAGE.height, breaks },
      fonts: { body: font, bold: font },
      elements,
    },
  };
};

const textsOf = (invoice: ReturnType<typeof invoiceOf>) =>
  invoice.boundView.elements.filter(({ type }) => type === 'text' || type === 'label').length;

/** The longest invoice whose BoundView has at most `cap` text elements. */
const longestWithin = (cap: number) => {
  let [low, high] = [1, cap];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (textsOf(invoiceOf(middle)) <= cap) low = middle;
    else high = middle - 1;
  }
  return invoiceOf(low);
};

const schema = processBtpDocSchema('BTPS_DOC', '1.2.0');
if (!schema) throw new Error('no schema for BTPS_DOC');

for (const [name, cap] of [
  ['the earlier cap', 1000],
  ['the cap', limits.textElements],
] as const) {
  const invoice = longestWithin(cap);
  const view = invoice.boundView;
  const bytes = new TextEncoder().encode(JSON.stringify(view)).length;
  // The canvas this measures must be one a receiver takes and shows, or the numbers say nothing.
  const parsed = schema.safeParse(invoice);
  const result = boundViewResultOf(invoice);
  if (!parsed.success || result?.show !== true) {
    throw new Error(
      `the ${name} invoice is not taken and shown: ${JSON.stringify(parsed.error?.issues ?? result)}`,
    );
  }
  const pages = view.page.breaks.length + 1;
  describe(`${name}: ${invoice.lineItems.rows.length} lines, ${textsOf(invoice)} text elements, ${view.elements.length} elements, ${pages} pages, ${Math.round(bytes / 1024)} KiB`, () => {
    const options = { iterations: 5, warmupIterations: 1, time: 0, warmupTime: 0 };
    bench(
      'the document schema, its BoundView and bindings',
      () => {
        schema.safeParse(invoice);
      },
      options,
    );
    bench(
      'the checks (boundViewResultOf)',
      () => {
        boundViewResultOf(invoice);
      },
      options,
    );
    bench(
      'both, as a server does on arrival',
      () => {
        schema.safeParse(invoice);
        boundViewResultOf(invoice);
      },
      options,
    );
  });
}

// Crafted to cost: 10,000 lines (20,000 key facts) and 4,990 texts, each written in a money format of its own, so
// every fact would be tried in every format. The key facts' work budget stops it, and it is not shown.
{
  const invoice = invoiceOf(10);
  const rows = Array.from({ length: 10000 }, (_, at) => ({
    Description: `Line ${at}`,
    Qty: '1',
    'Unit price': 1,
    Tax: 0,
    Amount: at + 1,
  }));
  const texts = Array.from({ length: 4990 }, (_, at) => ({
    type: 'text',
    bind: {
      field: `lineItems.rows.${at}.Amount`,
      format: { money: { group: ',', decimal: '.', prefix: `P${at}` } },
    },
    x: 48,
    y: 20 + (at % 1600) * 24,
    width: 300,
    align: 'start',
    font: 'body',
    size: 11,
    colour: '#1f2933',
  }));
  const crafted = {
    ...invoice,
    lineItems: { ...invoice.lineItems, rows },
    boundView: {
      ...invoice.boundView,
      page: { width: PAGE.width, height: 40000 },
      elements: texts,
    },
  };
  const result = boundViewResultOf(crafted);
  if (
    result?.show !== false ||
    !result.problems.some(({ message }) => /too complex to check its key facts/.test(message))
  ) {
    throw new Error('the crafted invoice is not stopped by the key facts work budget');
  }
  describe('crafted: 10,000 lines, 4,990 text elements, each in a money format of its own', () => {
    const options = { iterations: 5, warmupIterations: 1, time: 0, warmupTime: 0 };
    bench(
      'the checks (boundViewResultOf), stopped by the key facts work budget',
      () => {
        boundViewResultOf(crafted);
      },
      options,
    );
  });
}
