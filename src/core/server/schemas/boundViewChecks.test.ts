/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * The checks on a well-formed BoundView (Checks page): every key fact shown,
 * each in full, none hidden; and every bound value written as the Bindings
 * and formats page says.
 */

import { describe, expect, it } from 'vitest';
import { zlibSync } from 'fflate';
import {
  boundViewResultOf,
  checkBoundView,
  KEY_FACTS_WORK_LIMIT,
  writtenValue,
} from './boundViewChecks.js';
import { BtpBoundViewSchema, type BTPBoundView } from './boundViewSchema.js';

const issuedAt = '2026-11-25T03:00:00.000Z';
const invoice = {
  type: 'invoice',
  title: 'November',
  id: 'INV-7',
  issuedAt,
  totalAmount: { amount: 145200, currency: 'AUD' },
  lineItems: {
    columns: ['Item', 'Amount'],
    roles: { Item: 'description', Amount: 'lineTotal' },
    rows: [{ Item: 'Web', Amount: 145200 }],
  },
};
const money = { money: { group: ',', decimal: '.', prefix: 'A$' } };

/** A font where every character is 500 units wide: 6 pixels at size 12. */
const font = {
  unitsPerEm: 1000,
  ascent: 800,
  descent: 200,
  glyphs: Object.fromEntries(
    [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789$.,-/ '].map((char) => [
      char,
      { advance: 500 },
    ]),
  ),
};
let line = 0;
const text = (field: string, more: object = {}) => ({
  type: 'text' as const,
  bind: { field, ...(field === 'issuedAt' && { format: { date: 'd MMM yyyy' } }) },
  x: 10,
  y: 30 + 20 * line++,
  width: 200,
  align: 'start' as const,
  font: 'body',
  size: 12,
  colour: '#0f1b2d',
  ...more,
});
const facts = () => {
  line = 0;
  return [
    text('id'),
    text('issuedAt'),
    { ...text('totalAmount'), bind: { field: 'totalAmount', format: money } },
    text('lineItems.rows.0.Item'),
    {
      ...text('lineItems.rows.0.Amount'),
      bind: { field: 'lineItems.rows.0.Amount', format: money },
    },
  ];
};
const view = (elements: object[], more: object = {}): BTPBoundView =>
  BtpBoundViewSchema.parse({
    format: 1,
    page: { width: 600, height: 400 },
    fonts: { body: font },
    elements,
    ...more,
  });
const check = (elements: object[], document: object = invoice, more: object = {}) =>
  checkBoundView(document as Record<string, unknown>, view(elements, more));
const failed = (result: ReturnType<typeof checkBoundView>) =>
  result.show
    ? []
    : result.problems.map(({ check, field, element }) => ({ check, field, element }));

describe('a BoundView that shows every key fact, in full, unhidden', () => {
  it('is shown', () => {
    expect(check(facts())).toEqual({ show: true });
  });
});

describe('key facts', () => {
  /** An invoice of `count` lines, each an amount of its own: two key facts a line. */
  const lines = (count: number) => ({
    ...invoice,
    lineItems: {
      ...invoice.lineItems,
      rows: Array.from({ length: count }, (_, at) => ({ Item: `Line ${at}`, Amount: 100 + at })),
    },
  });
  const tall = { page: { width: 600, height: 40000 } };

  it('checks a long invoice whose every line is shown, well within its work budget', () => {
    expect(KEY_FACTS_WORK_LIMIT).toBe(500_000);
    const rows = Array.from({ length: 1000 }, (_, at) => [
      { ...text(`lineItems.rows.${at}.Item`), y: 30 + 20 * at },
      {
        ...text(`lineItems.rows.${at}.Amount`),
        x: 300,
        y: 30 + 20 * at,
        bind: { field: `lineItems.rows.${at}.Amount`, format: money },
      },
    ]);
    const document = { ...lines(1000), totalAmount: { amount: 100, currency: 'AUD' } };
    const [id, issued] = facts();
    expect(
      check([{ ...id, x: 10, y: 20030 }, { ...issued, y: 20050 }, ...rows.flat()], document, tall),
    ).toEqual({
      show: true,
    });
  });

  it('counts every character a text shows against the budget, to the last: one over it fails', () => {
    // Three key facts, the last a 200-character description in one format. The id costs 7 (its format, its text and
    // its 5 characters), the total 12, the description's format 1: 20. Then each text that writes the description
    // costs 201, so 2,487 of them stay within the budget (499,907) and 2,488 pass it (500,108), inside the last format.
    const document = {
      ...invoice,
      lineItems: {
        columns: ['Item', 'Amount'],
        roles: { Item: 'description' },
        rows: [{ Item: 'A'.repeat(200), Amount: 145200 }],
      },
    };
    const [id, , total] = facts();
    const tooComplex = { check: 'keyFacts', message: 'it is too complex to check its key facts' };
    const drawn = (count: number) => [
      id,
      total,
      ...Array.from({ length: count }, () => ({ ...text('lineItems.rows.0.Item'), y: 100 })),
    ];
    const problems = (count: number) => {
      const result = check(drawn(count), document);
      return result.show ? [] : result.problems;
    };
    expect(problems(2487)).not.toContainEqual(tooComplex);
    expect(problems(2488)).toContainEqual(tooComplex);
  });

  it('fails a BoundView too costly to match to its key facts, quickly: a format of its own for every text', () => {
    // 20,000 key facts, each tried in 5,000 formats: 100,000,000 steps without the budget.
    const texts = Array.from({ length: 5000 }, (_, at) => ({
      ...text(`lineItems.rows.${at}.Amount`),
      y: 30 + 7 * at,
      bind: {
        field: `lineItems.rows.${at}.Amount`,
        format: { money: { group: ',', decimal: '.', prefix: `P${at}` } },
      },
    }));
    const started = performance.now();
    const result = check(texts, lines(10000), tall);
    expect(result.show ? [] : result.problems).toContainEqual({
      check: 'keyFacts',
      message: 'it is too complex to check its key facts',
    });
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it('fails when one the document carries is not bound', () => {
    expect(failed(check(facts().slice(1)))).toEqual([
      { check: 'keyFacts', field: 'id', element: undefined },
    ]);
  });

  it("names each line's description and total by its roles, and every cell without them", () => {
    const { roles: _roles, ...noRoles } = invoice.lineItems;
    const withoutRoles = {
      ...invoice,
      lineItems: {
        ...noRoles,
        columns: ['Item', 'Amount', 'Note'],
        rows: [{ Item: 'Web', Amount: 145200, Note: 'x' }],
      },
    };
    expect(failed(check(facts(), withoutRoles))).toEqual([
      { check: 'keyFacts', field: 'lineItems.rows.0.Note', element: undefined },
    ]);
  });

  it("shows every word of a letter's body over its ranges; a markdown body's marks need not be", () => {
    const letter = {
      type: 'letter',
      title: 'Plan',
      id: 'LET-1',
      issuedAt,
      body: { format: 'markdown', content: '# Hello **Alice**' },
    };
    line = 0;
    const body = (range: [number, number]) => ({
      ...text('body.content'),
      bind: { field: 'body.content', range },
    });
    expect(check([text('issuedAt'), body([2, 7]), body([10, 15])], letter)).toEqual({ show: true });
    expect(failed(check([text('issuedAt'), body([2, 7])], letter))).toEqual([
      { check: 'keyFacts', field: 'body.content', element: undefined },
    ]);
  });

  it("needs the signatory's signature drawn when the document carries one", () => {
    const letter = {
      type: 'letter',
      title: 'Plan',
      id: 'LET-1',
      issuedAt,
      body: { format: 'text', content: 'Hi' },
      signatory: { name: 'Jo', visualSignature: { type: 'typed', text: 'Jo' } },
    };
    line = 0;
    const shown = [text('issuedAt'), text('body.content'), text('signatory.name')];
    expect(failed(check(shown, letter))).toEqual([
      { check: 'keyFacts', field: 'signatory.visualSignature', element: undefined },
    ]);
    const signature = {
      type: 'signature',
      x: 300,
      y: 10,
      width: 200,
      height: 60,
      colour: '#0f1b2d',
    };
    expect(check([...shown, signature], letter)).toEqual({ show: true });
  });
});

describe('shown in full', () => {
  it('fits its box, drawn down to three quarters of its size and no smaller', () => {
    // A$1,452.00 is 10 characters: 60 pixels at 12, 45 at 9.
    const total = (width: number) =>
      facts().map((element, index) => (index === 2 ? { ...element, width } : element));
    expect(check(total(45))).toEqual({ show: true });
    expect(failed(check(total(44.99)))).toEqual([
      { check: 'shownInFull', element: 2, field: undefined },
    ]);
  });

  it("draws every character with its font's own glyph", () => {
    const narrow = { ...font, glyphs: { ...font.glyphs } } as typeof font;
    delete (narrow.glyphs as Record<string, unknown>)['$'];
    expect(failed(check(facts(), invoice, { fonts: { body: narrow } }))).toEqual([
      { check: 'shownInFull', element: 2, field: undefined },
      { check: 'shownInFull', element: 4, field: undefined },
    ]);
  });
});

describe('not hidden', () => {
  it('lies wholly inside the page', () => {
    const [first, ...rest] = facts();
    expect(failed(check([{ ...first, x: -1 }, ...rest]))).toEqual([
      { check: 'notHidden', element: 0, field: undefined },
    ]);
  });

  it('has nothing drawn over it; an image under it is read by its pixels (a clear one hides nothing)', () => {
    const cover = { type: 'rect', x: 0, y: 0, width: 50, height: 50, fill: '#ffffff' };
    expect(failed(check([...facts(), cover])).map(({ element }) => element)).toEqual([0, 1]);
    const pixels = { width: 1, height: 1, encoding: 'rgba8-deflate', data: 'eJxjYGBgAAAABAAB' };
    const image = { type: 'image', image: 'logo', x: 0, y: 0, width: 50, height: 22 };
    expect(check([image, ...facts()], invoice, { images: { logo: pixels } })).toEqual({
      show: true,
    });
  });

  it('passes white text on a dark band, and fails it where any point of its box is light', () => {
    const band = (height: number) => ({
      type: 'rect',
      x: 0,
      y: 0,
      width: 600,
      height,
      fill: '#0f1b2d',
    });
    const white = facts().map((element, index) =>
      index === 0 ? { ...element, colour: '#ffffff' } : element,
    );
    // The first fact's box runs from y 20.4 to 32.4: its last row of points is at 31.9.
    expect(check([band(32), ...white])).toEqual({ show: true });
    expect(failed(check([band(31), ...white]))).toEqual([
      { check: 'notHidden', element: 1, field: undefined },
    ]);
  });

  it('blends a translucent fill over what is beneath it, and reads a gradient at each point', () => {
    const tint = (fill: unknown) => ({ type: 'rect', x: 0, y: 0, width: 600, height: 400, fill });
    expect(check([tint('#0f1b2d1a'), ...facts()])).toEqual({ show: true });
    expect(failed(check([tint('#0f1b2dcc'), ...facts()])).length).toBe(5);
    const fade = {
      linear: {
        from: [0, 0],
        to: [600, 0],
        stops: [
          [0, '#ffffff'],
          [1, '#0f1b2d'],
        ],
      },
    };
    expect(check([tint(fade), ...facts()])).toEqual({ show: true });
    const late = {
      linear: {
        from: [0, 0],
        to: [100, 0],
        stops: [
          [0, '#ffffff'],
          [1, '#0f1b2d'],
        ],
      },
    };
    expect(failed(check([tint(late), ...facts()])).length).toBe(5);
  });

  it('reads an image under a fact by its own pixels: a faint watermark passes, a dark picture where the fact is fails', () => {
    // 4 × 4 pixels stretched over the page: light on the left half, the given colour on the right.
    const picture = (right: [number, number, number]) => {
      const rgba = new Uint8Array(4 * 4 * 4);
      for (let i = 0; i < 16; i++) rgba.set([...(i % 4 < 2 ? [238, 238, 238] : right), 255], i * 4);
      return {
        width: 4,
        height: 4,
        encoding: 'rgba8-deflate',
        data: Buffer.from(zlibSync(rgba)).toString('base64'),
      };
    };
    const under = { type: 'image', image: 'mark', x: 0, y: 0, width: 600, height: 400 };
    expect(
      check([under, ...facts()], invoice, { images: { mark: picture([230, 236, 245]) } }),
    ).toEqual({ show: true });
    // Every fact starts at x 10, on the light half; one reaching past 300 meets the dark half.
    const wide = facts().map((element, index) =>
      index === 0 ? { ...element, width: 400 } : element,
    );
    expect(
      check([under, ...facts()], invoice, { images: { mark: picture([20, 20, 30]) } }),
    ).toEqual({ show: true });
    expect(
      failed(check([under, ...wide], invoice, { images: { mark: picture([20, 20, 30]) } })),
    ).toEqual([{ check: 'notHidden', element: 1, field: undefined }]);
    // Half transparent over the page, the dark half is light enough again.
    expect(
      check([{ ...under, opacity: 0.1 }, ...wide], invoice, {
        images: { mark: picture([20, 20, 30]) },
      }),
    ).toEqual({ show: true });
  });

  it('refuses a fact on a picture of its own colour, however few its pixels', () => {
    const [first] = facts();
    const ink = (first as { colour: string }).colour;
    const one = Uint8Array.from([...Buffer.from(ink.slice(1, 7), 'hex'), 255]);
    const pixels = {
      width: 1,
      height: 1,
      encoding: 'rgba8-deflate',
      data: Buffer.from(zlibSync(one)).toString('base64'),
    };
    const under = { type: 'image', image: 'cover', x: 0, y: 0, width: 600, height: 400 };
    expect(
      failed(check([under, ...facts()], invoice, { images: { cover: pixels } })).map(
        ({ check: name }) => name,
      ),
    ).toContain('notHidden');
  });

  // Found by the claims sweep: a fact whose box ended exactly where a border began was sampled on that edge, which
  // the border covers, and was refused though nothing lay over it. Every point is inside the box now.
  it('does not refuse a fact a shape only touches, and still refuses one a shape reaches into', () => {
    const [first, ...rest] = facts();
    const edged = { ...first, x: 9.5, width: 200.5 };
    // A border round the page, its inside edge where the fact's box ends: the border's box holds the fact's.
    const border = (inside: number) => ({
      type: 'path',
      d: `M0 0H260V400H0Z M0 0H${inside}V400H0Z`,
      fill: '#0f1b2d',
      fillRule: 'evenodd',
    });
    expect(check([border(210), edged, ...rest])).toEqual({ show: true });
    expect(failed(check([border(209), edged, ...rest]))[0]).toMatchObject({
      check: 'notHidden',
      element: 1,
    });
  });

  it("tests a rounded corner and a path's fill rule exactly", () => {
    const rounded = {
      type: 'rect',
      x: 5,
      y: 15,
      width: 300,
      height: 300,
      radius: 120,
      fill: '#0f1b2d',
    };
    const white = facts().map((element) => ({ ...element, colour: '#ffffff' }));
    // The rounded corner leaves the first fact's top-left on the white page.
    expect(failed(check([rounded, ...white]))[0]).toEqual({
      check: 'notHidden',
      element: 1,
      field: undefined,
    });
    const ring = {
      type: 'path',
      d: 'M0 0H600V400H0Z M0 0H300V60H0Z',
      fill: '#0f1b2d',
      fillRule: 'evenodd',
    };
    // Even-odd leaves a white hole under the first facts: dark text there is readable.
    const [first, second, ...rest] = facts();
    expect(check([ring, first, second])).toEqual({ show: false, problems: expect.any(Array) });
    expect(failed(check([ring, first, second, ...rest])).map(({ element }) => element)).toEqual([
      3, 4, 5,
    ]);
  });

  it('finds what lies over and under a fact anywhere on a long canvas, and nothing that lies elsewhere', () => {
    // Thirty A4 pages; the facts on the twentieth. A dark band under one fact and a cover over another, both on that
    // page; the same band and cover on other pages; a page-high sheet under everything; and a fact beyond the canvas.
    const top = 19 * 1123;
    const onPage = facts().map((element) => ({ ...element, y: element.y + top }));
    const sheet = { type: 'rect', x: 0, y: 0, width: 600, height: 30 * 1123, fill: '#ffffff' };
    const band = (y: number) => ({
      type: 'rect',
      x: 0,
      y,
      width: 600,
      height: 14,
      fill: '#0f1b2d',
    });
    const cover = (y: number) => ({
      type: 'rect',
      x: 0,
      y,
      width: 50,
      height: 10,
      fill: '#ffffff',
    });
    const beyond = { ...text('title'), y: 30 * 1123 + 500 };
    const result = check(
      [
        sheet,
        band(500),
        band(top + 39),
        ...onPage,
        cover(top + 70),
        cover(40),
        cover(29 * 1123),
        beyond,
      ],
      invoice,
      { page: { width: 600, height: 30 * 1123 } },
    );
    // The second fact (on the band) is unreadable, the third covered, the last outside the canvas.
    expect(failed(result).map(({ element }) => element)).toEqual([4, 5, 11]);
  });

  it('fails a BoundView too complex to check, rather than working without end', () => {
    // Curves flatten to 16 edges each, every one crossing every row of a tall fact's box.
    const curves = Array.from(
      { length: 800 },
      (_, i) => `C${i % 600} 0 ${i % 600} 2000 ${(i + 1) % 600} 0`,
    );
    const paths = Array.from({ length: 5 }, () => ({
      type: 'path',
      d: `M0 0${curves.join('')}Z`,
      fill: '#ffffff',
    }));
    // The curves reach y 888, so the tall fact's box (380 to 780) lies over every one.
    const tall = { ...text('title'), x: 0, y: 700, size: 400, width: 600 };
    const started = performance.now();
    const result = check([...paths, ...facts(), tall], invoice, {
      page: { width: 600, height: 2000 },
    });
    expect(result.show ? [] : result.problems).toContainEqual({
      check: 'notHidden',
      element: 10,
      message: 'it is too complex to check what lies beneath it',
    });
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe('measuring and placing', () => {
  it('measures with kerning, letter spacing and the case it is drawn in', () => {
    // inv-7 at three quarters of 12: 5 glyphs of 4.5, less 0.45 for the kerned "in", plus 2 after each.
    const kerned = { ...font, kerning: { in: -50 } };
    const id = (width: number) =>
      facts().map((element, index) =>
        index === 0 ? { ...element, width, letterSpacing: 2, transform: 'lowercase' } : element,
      );
    expect(check(id(32.05), invoice, { fonts: { body: kerned } }).show).toBe(true);
    expect(check(id(32.04), invoice, { fonts: { body: kerned } }).show).toBe(false);
    const lower = {
      ...font,
      glyphs: Object.fromEntries(Object.entries(font.glyphs).filter(([c]) => c !== 'i')),
    };
    expect(failed(check(id(200), invoice, { fonts: { body: lower } }))).toEqual([
      { check: 'shownInFull', element: 0, field: undefined },
    ]);
  });

  it('boxes a later line, a stroked path and a label by what they cover', () => {
    const later = [
      { type: 'line', from: [0, 300], to: [600, 300], stroke: '#000000', strokeWidth: 2 },
      { type: 'path', d: 'M0 350L600 350L600 360Z', stroke: '#000000', strokeWidth: 4 },
      {
        type: 'label',
        text: 'A',
        x: 0,
        y: 390,
        width: 10,
        align: 'centre',
        font: 'body',
        size: 12,
        colour: '#000000',
      },
    ];
    expect(check([...facts(), ...later])).toEqual({ show: true });
    const over = {
      type: 'line',
      from: [0, 30],
      to: [600, 30],
      stroke: '#000000',
      strokeWidth: 1,
      dash: [2, 2],
    };
    expect(failed(check([...facts(), over]))).toEqual([
      { check: 'notHidden', element: 0, field: undefined },
    ]);
  });

  it('reads a radial gradient at each point, and a stop pair at one offset', () => {
    const glow = {
      type: 'rect',
      x: 0,
      y: 0,
      width: 600,
      height: 400,
      fill: {
        radial: {
          centre: [0, 0],
          radius: 1000,
          stops: [
            [0, '#ffffff'],
            [0.5, '#ffffff'],
            [0.5, '#0f1b2d'],
            [1, '#0f1b2d'],
          ],
        },
      },
      stroke: '#000000',
      strokeWidth: 1,
    };
    expect(check([glow, ...facts()])).toEqual({ show: true });
    const dark = {
      ...glow,
      fill: {
        radial: {
          centre: [0, 0],
          radius: 0,
          stops: [
            [0, '#ffffff'],
            [1, '#0f1b2d'],
          ],
        },
      },
    };
    expect(failed(check([dark, ...facts()])).length).toBe(5);
    const flat = {
      ...glow,
      fill: {
        linear: {
          from: [5, 5],
          to: [5, 5],
          stops: [
            [0, '#ffffff'],
            [1, '#0f1b2d'],
          ],
        },
      },
    };
    expect(check([flat, ...facts()])).toEqual({ show: true });
  });

  it('tests a path drawn in curves and lines, and a rect with four radii', () => {
    const blob = {
      type: 'path',
      d: 'M0 0Q300 -20 600 0V400C400 420 200 420 0 400Z',
      fill: '#f2f6ff',
      opacity: 0.5,
    };
    const card = {
      type: 'rect',
      x: 0,
      y: 0,
      width: 600,
      height: 400,
      radius: [4, 8, 12, 16],
      fill: '#f2f6ff',
    };
    expect(check([blob, card, ...facts()])).toEqual({ show: true });
  });
});

describe('the key facts of each document type', () => {
  const money = (amount: number) => ({ amount, currency: 'AUD' });
  let row = 0;
  const bound = (field: string, format?: object) => ({
    ...text(field),
    y: 20 + 15 * row++,
    bind: { field, ...(format && { format }) },
  });
  const date = { date: 'd MMM yyyy' };
  const aud = { money: { group: ',', decimal: '.' } };

  it('names every amount and date of a payslip', () => {
    row = 0;
    const payslip = {
      type: 'payslip',
      title: 'Pay',
      id: 'PAY-1',
      issuedAt,
      employee: { name: 'Sam' },
      earnings: [{ category: 'ordinary', amount: money(1000) }],
      deductions: [],
      contributions: [{ amount: money(100) }],
      gross: money(1000),
      net: money(900),
    };
    const shown = [
      bound('id'),
      bound('issuedAt', date),
      bound('employee.name'),
      bound('gross', aud),
      bound('net', aud),
      bound('earnings.0.amount', aud),
    ];
    expect(failed(check(shown, payslip))).toEqual([
      { check: 'keyFacts', field: 'contributions.0.amount', element: undefined },
    ]);
    expect(check([...shown, bound('contributions.0.amount', aud)], payslip)).toEqual({
      show: true,
    });
  });

  it('lets a design leave out what the receiver sees apart from it, or what follows from what is shown', () => {
    row = 0;
    const invoice = {
      type: 'invoice',
      title: 'November',
      id: 'INV-1',
      issuedAt,
      dueAt: '2026-12-09T00:00:00.000Z',
      totalAmount: money(9000),
      subtotalAmount: money(9000),
      discount: { percent: 1000 },
      issuer: { name: 'Studio' },
      recipient: { name: 'Demo' },
    };
    // Sender, recipient, issue date, subtotal and discount all carried, none shown.
    expect(check([bound('id'), bound('dueAt', date), bound('totalAmount', aud)], invoice)).toEqual({
      show: true,
    });
    row = 0;
    expect(failed(check([bound('id'), bound('totalAmount', aud)], invoice))).toEqual([
      { check: 'keyFacts', field: 'dueAt', element: undefined },
    ]);
    row = 0;
    const payslip = {
      type: 'payslip',
      title: 'Pay',
      id: 'P',
      issuedAt,
      employee: { name: 'Sam' },
      earnings: [{ category: 'ordinary', description: 'Salary', amount: money(1000) }],
    };
    // An earning is shown as what it is and how much.
    expect(
      failed(
        check([bound('id'), bound('employee.name'), bound('earnings.0.amount', aud)], payslip),
      ),
    ).toEqual([{ check: 'keyFacts', field: 'earnings.0.description', element: undefined }]);
  });

  it("names a receipt's payment, a discount by percent, and an agreement's acceptance date", () => {
    row = 0;
    const receipt = {
      type: 'receipt',
      title: 'Paid',
      id: 'R-1',
      issuedAt,
      totalAmount: money(1000),
      discount: { percent: 1000 },
      payment: { amount: money(1000), paidAt: issuedAt },
    };
    // The discount is not a key fact: the total takes it off. The day it was paid is.
    const shown = [bound('id'), bound('totalAmount', aud), bound('payment.amount', aud)];
    expect(failed(check(shown, receipt))).toEqual([
      { check: 'keyFacts', field: 'payment.paidAt', element: undefined },
    ]);
    row = 0;
    const later = '2026-12-09T00:00:00.000Z';
    const agreement = {
      type: 'agreement',
      title: 'A',
      id: 'A-1',
      issuedAt,
      body: { format: 'text', content: 'Hi' },
      acceptance: { by: later },
    };
    expect(failed(check([bound('issuedAt', date), bound('body.content')], agreement))).toEqual([
      { check: 'keyFacts', field: 'acceptance.by', element: undefined },
    ]);
  });

  it('counts a fact shown by any text that writes its value, as another field bound there writes it', () => {
    row = 0;
    const receipt = {
      type: 'receipt',
      title: 'Paid',
      id: 'R-1',
      issuedAt,
      totalAmount: money(1000),
      payment: { amount: money(1000), paidAt: issuedAt },
    };
    // One date and one amount on the page: each is both facts' value.
    expect(
      failed(check([bound('id'), bound('issuedAt', date), bound('totalAmount', aud)], receipt)),
    ).toEqual([]);
    row = 0;
    const part = { ...receipt, payment: { amount: money(400), paidAt: issuedAt } };
    expect(
      failed(check([bound('id'), bound('issuedAt', date), bound('totalAmount', aud)], part)),
    ).toEqual([{ check: 'keyFacts', field: 'payment.amount', element: undefined }]);
  });
});

describe('the result for an opened document', () => {
  it('is absent without a BoundView, and never shown when one was not validated', () => {
    expect(boundViewResultOf('ciphertext')).toBeUndefined();
    expect(boundViewResultOf(invoice)).toBeUndefined();
    expect(boundViewResultOf({ ...invoice, boundView: { format: 2 } })).toEqual({
      show: false,
      problems: [{ check: 'wellFormed', message: 'the BoundView is not well formed' }],
    });
    expect(boundViewResultOf({ ...invoice, boundView: view(facts()) })).toEqual({ show: true });
  });
});

describe('a bound value, written', () => {
  const written = (value: Parameters<typeof writtenValue>[0], format: object) =>
    writtenValue(value, { field: 'x', format } as Parameters<typeof writtenValue>[1]);

  it('writes money in its currency’s decimal places, with its separators, prefix and suffix', () => {
    expect(written({ kind: 'money', amount: 145200, currency: 'AUD' }, money)).toBe('A$1,452.00');
    expect(
      written(
        { kind: 'money', amount: 145200, currency: 'EUR' },
        { money: { group: '.', decimal: ',', suffix: ' €' } },
      ),
    ).toBe('1.452,00 €');
    expect(
      written(
        { kind: 'money', amount: 4997, currency: 'JPY' },
        { money: { group: ',', decimal: '.', prefix: '¥' } },
      ),
    ).toBe('¥4,997');
    expect(written({ kind: 'money', amount: -2500, currency: 'AUD' }, money)).toBe('-A$25.00');
    expect(written({ kind: 'money', amount: 5, currency: 'KWD' }, money)).toBe('A$0.005');
  });

  it('writes a date from its UTC calendar day, in English', () => {
    const date = { kind: 'date', date: '2026-11-25T23:30:00.000-05:00' } as const;
    expect(written(date, { date: 'd MMM yyyy' })).toBe('26 Nov 2026');
    expect(written(date, { date: 'MMMM d, yyyy' })).toBe('November 26, 2026');
    expect(written(date, { date: 'dd/MM/yyyy' })).toBe('26/11/2026');
  });

  it('writes a percent from basis points, and text in groups', () => {
    expect(
      written({ kind: 'percent', basisPoints: 1000 }, { percent: { decimals: 0, decimal: '.' } }),
    ).toBe('10%');
    expect(
      written({ kind: 'percent', basisPoints: 1050 }, { percent: { decimals: 2, decimal: ',' } }),
    ).toBe('10,50%');
    expect(
      written(
        { kind: 'text', text: '51824753556' },
        { groups: { sizes: [2, 3, 3, 3], separator: ' ' } },
      ),
    ).toBe('51 824 753 556');
  });
});
