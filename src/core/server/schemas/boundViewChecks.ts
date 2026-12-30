/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * Since 1.2: the checks a receiver runs on a well-formed BoundView before it is
 * shown (Checks page). A BoundView that fails one is not shown, and the
 * receiver shows its own view of the signed data; the document is accepted.
 * Every step is fixed by the specification, so every receiver reaches the
 * same result.
 */

import {
  BtpBoundViewSchema,
  type BTPBoundView,
  type BTPBoundViewElement,
  type BTPBoundViewFont,
} from './boundViewSchema.js';
import { unzlibSync } from 'fflate';
import { boundValue, markdownHidden, writtenValue } from './boundViewBindings.js';

/** An image's RGBA pixels from its data (base64 of zlib-deflated rgba8): nothing where it is not that. */
const pixelsOf = (data: string): Uint8Array | undefined => {
  try {
    // atob, not Buffer: a browser that checks a BoundView has no Buffer.
    return unzlibSync(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
  } catch {
    return undefined;
  }
};

export { writtenValue };

type Doc = Record<string, unknown>;
type TextElement = Extract<BTPBoundViewElement, { type: 'text' }>;
type Paint = NonNullable<Extract<BTPBoundViewElement, { type: 'rect' }>['fill']>;

export type BTPBoundViewCheck = 'wellFormed' | 'keyFacts' | 'shownInFull' | 'notHidden';

export type BTPBoundViewProblem = {
  check: BTPBoundViewCheck;
  message: string;
  /** The element the problem is on, by its index in `elements`. */
  element?: number;
  /** The key fact the problem is about. */
  field?: string;
};

/** Whether a BoundView may be shown, and why not when it may not. */
export type BTPBoundViewResult = { show: true } | { show: false; problems: BTPBoundViewProblem[] };

const transformed = (text: string, transform?: 'uppercase' | 'lowercase') =>
  [...text]
    .map((char) => {
      if (transform === undefined) return char;
      const changed = transform === 'uppercase' ? char.toUpperCase() : char.toLowerCase();
      // Simple case mapping: a character that would become several stays as it is.
      return [...changed].length === 1 ? changed : char;
    })
    .join('');

// ---- Measuring ----

/** The width of `text` in pixels at `size`, or undefined when a character has no glyph in `font`. */
const measured = (
  text: string,
  font: BTPBoundViewFont,
  size: number,
  letterSpacing: number,
): number | undefined => {
  const characters = [...text];
  const scale = size / font.unitsPerEm;
  let width = 0;
  for (let i = 0; i < characters.length; i++) {
    const glyph = font.glyphs?.[characters[i] ?? ''];
    if (glyph === undefined) return undefined;
    const kerning = font.kerning?.[`${characters[i]}${characters[i + 1] ?? ''}`] ?? 0;
    width += (glyph.advance + kerning) * scale + letterSpacing;
  }
  return width;
};

// ---- Geometry ----

type Box = { left: number; top: number; right: number; bottom: number };

/**
 * Whether two boxes overlap by more than the format's precision allows for: positions are written to hundredths of a
 * pixel, so boxes that touch may meet by the rounding of a sum (231.3 + 32.29 is 263.59000000000003).
 */
const OVERLAP_TOLERANCE = 0.005;
const overlaps = (a: Box, b: Box) =>
  a.left < b.right - OVERLAP_TOLERANCE &&
  b.left < a.right - OVERLAP_TOLERANCE &&
  a.top < b.bottom - OVERLAP_TOLERANCE &&
  b.top < a.bottom - OVERLAP_TOLERANCE;

/** The height of a band of the page, in pixels, for finding what lies near a box (`nearbyIndex`). */
const BAND = 64;
/** An element spanning more bands than this is tried for every box, not listed in each band. */
const TALL = 8;

/**
 * Finds what may overlap a box among the elements near it, not among every element: each element is listed in the
 * bands of the page its box spans, and one taller than `TALL` bands is tried for every box. The elements that
 * `overlaps` a box are always among those it returns, in increasing order, so a check that filters them by
 * `overlaps` finds exactly what it found trying every element. A long invoice draws thousands of elements, and trying
 * every one for each of its thousands of texts is tens of millions of steps.
 */
const nearbyIndex = (boxes: Box[], height: number): ((box: Box) => number[]) => {
  const count = Math.max(1, Math.ceil(height / BAND));
  // Clamped, so a box beyond the page falls in its first or last band: still the band of any element it overlaps.
  const band = (y: number) => Math.min(count - 1, Math.max(0, Math.floor(y / BAND)));
  const bands: number[][] = Array.from({ length: count }, () => []);
  const tall: number[] = [];
  boxes.forEach((box, index) => {
    const first = band(box.top);
    const last = band(box.bottom);
    if (last - first > TALL) tall.push(index);
    // A box with no extent (a path with no outline) spans no band, and overlaps nothing.
    else for (let at = first; at <= last; at++) bands[at]?.push(index);
  });
  const seen = new Uint32Array(boxes.length);
  let mark = 0;
  return (box) => {
    mark++;
    const found = [...tall];
    for (let at = band(box.top); at <= band(box.bottom); at++) {
      for (const index of bands[at] ?? []) {
        if (seen[index] === mark) continue;
        seen[index] = mark;
        found.push(index);
      }
    }
    return found.sort((a, b) => a - b);
  };
};

const textBox = (
  element: { x: number; y: number; width: number; size: number; font: string },
  view: BTPBoundView,
): Box => {
  const font = view.fonts?.[element.font];
  const scale = font ? element.size / font.unitsPerEm : 0;
  return {
    left: element.x,
    right: element.x + element.width,
    top: element.y - (font?.ascent ?? 0) * scale,
    bottom: element.y + (font?.descent ?? 0) * scale,
  };
};

type Point = [number, number];

/** A path's outlines as polygons, each `Q` and `C` flattened into 16 equal parameter steps. */
const polygons = (d: string): Point[][] => {
  const tokens = d
    .trim()
    .split(/[\s,]+|(?=[A-Z])|(?<=[A-Z])/)
    .filter(Boolean);
  const outlines: Point[][] = [];
  let current: Point[] = [];
  let at: Point = [0, 0];
  let start: Point = [0, 0];
  let i = 0;
  const next = () => Number(tokens[i++]);
  const close = () => {
    if (current.length > 1) outlines.push(current);
    current = [];
  };
  while (i < tokens.length) {
    const command = tokens[i++];
    if (command === 'M') {
      close();
      at = [next(), next()];
      start = at;
      current.push(at);
    } else if (command === 'L') {
      at = [next(), next()];
      current.push(at);
    } else if (command === 'H') {
      at = [next(), at[1]];
      current.push(at);
    } else if (command === 'V') {
      at = [at[0], next()];
      current.push(at);
    } else if (command === 'Q' || command === 'C') {
      const controls: Point[] = [];
      for (let n = command === 'Q' ? 1 : 2; n > 0; n--) controls.push([next(), next()]);
      const end: Point = [next(), next()];
      const from = at;
      for (let step = 1; step <= 16; step++) {
        const t = step / 16;
        const u = 1 - t;
        const [c1, c2] = controls as [Point, Point | undefined];
        current.push(
          c2 === undefined
            ? [
                u * u * from[0] + 2 * u * t * c1[0] + t * t * end[0],
                u * u * from[1] + 2 * u * t * c1[1] + t * t * end[1],
              ]
            : [
                u * u * u * from[0] +
                  3 * u * u * t * c1[0] +
                  3 * u * t * t * c2[0] +
                  t * t * t * end[0],
                u * u * u * from[1] +
                  3 * u * u * t * c1[1] +
                  3 * u * t * t * c2[1] +
                  t * t * t * end[1],
              ],
        );
      }
      at = end;
    } else if (command === 'Z') {
      current.push(start);
      at = start;
      close();
      current.push(at);
    }
  }
  close();
  return outlines;
};

const boundsOf = (points: Point[]): Box =>
  points.reduce(
    (box, [x, y]) => ({
      left: Math.min(box.left, x),
      right: Math.max(box.right, x),
      top: Math.min(box.top, y),
      bottom: Math.max(box.bottom, y),
    }),
    { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity },
  );

type Edge = [ax: number, ay: number, bx: number, by: number];

/** A path's closed outlines as edges. */
const edgesOf = (outlines: Point[][]): Edge[] =>
  outlines.flatMap((outline) =>
    outline.map((a, i): Edge => {
      const b = outline[(i + 1) % outline.length] as Point;
      return [a[0], a[1], b[0], b[1]];
    }),
  );

/**
 * Where a path's edges meet the row at `y`: its crossings in increasing x,
 * with the winding of the crossings at or after each one, and the spans of
 * edges lying on the row.
 */
type Row = { xs: number[]; winding: number[]; spans: [number, number][] };

const rowOf = (edges: Edge[], y: number): Row => {
  const crossings: [number, number][] = [];
  const spans: [number, number][] = [];
  for (const [ax, ay, bx, by] of edges) {
    if (ay === y && by === y) spans.push([Math.min(ax, bx), Math.max(ax, bx)]);
    else if (ay <= y !== by <= y) {
      crossings.push([ax + ((y - ay) * (bx - ax)) / (by - ay), by > ay ? 1 : -1]);
    }
  }
  crossings.sort((a, b) => a[0] - b[0]);
  const winding = new Array<number>(crossings.length + 1).fill(0);
  for (let i = crossings.length - 1; i >= 0; i--) {
    winding[i] = (winding[i + 1] ?? 0) + (crossings[i]?.[1] ?? 0);
  }
  return { xs: crossings.map(([x]) => x), winding, spans };
};

/** Whether a path's fill covers `x` on a row, by its fill rule. A point on an edge is covered. */
const rowCovers = (row: Row, rule: 'nonzero' | 'evenodd', x: number): boolean => {
  if (row.spans.some(([from, to]) => x >= from && x <= to)) return true;
  // The first crossing after x.
  let low = 0;
  let high = row.xs.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((row.xs[middle] ?? 0) <= x) low = middle + 1;
    else high = middle;
  }
  if (low > 0 && row.xs[low - 1] === x) return true;
  return rule === 'evenodd' ? (row.xs.length - low) % 2 === 1 : row.winding[low] !== 0;
};

/**
 * The most edge and point tests the contrast check makes on one BoundView. A
 * BoundView that would need more fails the check: a receiver is never made to
 * work without end on a crafted one.
 */
export const CONTRAST_WORK_LIMIT = 20_000_000;

/**
 * The most work the key-facts check does on one BoundView: a fact written in
 * one of the formats its kind is drawn in, and each character a text that
 * writes it shows. A long invoice's 5,000 text elements need about 42,000;
 * a BoundView that would need more fails the check, so a crafted one (a format
 * of its own for every text, over a document of many facts) never makes a
 * receiver work without end.
 */
export const KEY_FACTS_WORK_LIMIT = 500_000;

/** Whether a rectangle's fill, with its corners rounded, covers `point`. A point on an edge is covered. */
const rectCovers = (
  rect: { x: number; y: number; width: number; height: number; radius?: number | number[] },
  [x, y]: Point,
): boolean => {
  const { x: left, y: top, width, height } = rect;
  if (x < left || x > left + width || y < top || y > top + height) return false;
  const { radius = 0 } = rect;
  // Square corners: inside the box is covered (each corner's test below holds for every point inside it).
  if (radius === 0) return true;
  const limit = Math.min(width, height) / 2;
  const radii = (Array.isArray(radius) ? radius : [radius, radius, radius, radius]).map((r) =>
    Math.min(r, limit),
  );
  const corners: [number, number, number][] = [
    [left + (radii[0] ?? 0), top + (radii[0] ?? 0), radii[0] ?? 0],
    [left + width - (radii[1] ?? 0), top + (radii[1] ?? 0), radii[1] ?? 0],
    [left + width - (radii[2] ?? 0), top + height - (radii[2] ?? 0), radii[2] ?? 0],
    [left + (radii[3] ?? 0), top + height - (radii[3] ?? 0), radii[3] ?? 0],
  ];
  return corners.every(([cx, cy, r], corner) => {
    const outsideX = corner === 0 || corner === 3 ? x < cx : x > cx;
    const outsideY = corner === 0 || corner === 1 ? y < cy : y > cy;
    return !(outsideX && outsideY) || (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  });
};

// ---- Colour ----

type Rgba = [number, number, number, number];

/** Each colour read so far: a BoundView names a few colours, and the contrast check reads them at every point. */
const parsed = new Map<string, Rgba>();

/** A colour's channels, and its opacity from 0 to 1. Read once and kept: never change what it returns. */
const parse = (colour: string): Rgba => {
  const known = parsed.get(colour);
  if (known !== undefined) return known;
  const rgba: Rgba = [
    parseInt(colour.slice(1, 3), 16),
    parseInt(colour.slice(3, 5), 16),
    parseInt(colour.slice(5, 7), 16),
    colour.length === 9 ? parseInt(colour.slice(7, 9), 16) / 255 : 1,
  ];
  // Bounded: a crafted BoundView's colours are many, but never more than this are kept.
  if (parsed.size >= 4096) parsed.clear();
  parsed.set(colour, rgba);
  return rgba;
};

/** A paint's colour at `point`: a colour, or a gradient interpolated in sRGB, keeping its end stops' colours beyond them. */
const paintAt = (paint: Paint, [x, y]: Point): Rgba => {
  if (typeof paint === 'string') return parse(paint);
  let t: number;
  let stops: [number, string][];
  if ('linear' in paint) {
    const { from, to } = paint.linear;
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = dx * dx + dy * dy;
    t = length === 0 ? 0 : ((x - from[0]) * dx + (y - from[1]) * dy) / length;
    stops = paint.linear.stops;
  } else {
    const { centre, radius } = paint.radial;
    t = radius === 0 ? 1 : Math.hypot(x - centre[0], y - centre[1]) / radius;
    stops = paint.radial.stops;
  }
  const first = stops[0] as [number, string];
  const last = stops[stops.length - 1] as [number, string];
  if (t <= first[0]) return parse(first[1]);
  if (t >= last[0]) return parse(last[1]);
  for (let i = 1; i < stops.length; i++) {
    const [o1, c1] = stops[i - 1] as [number, string];
    const [o2, c2] = stops[i] as [number, string];
    if (t <= o2) {
      const f = o2 === o1 ? 1 : (t - o1) / (o2 - o1);
      const a = parse(c1);
      const b = parse(c2);
      return [0, 1, 2, 3].map(
        (k) => (a[k] as number) + ((b[k] as number) - (a[k] as number)) * f,
      ) as Rgba;
    }
  }
  return parse(last[1]);
};

/** Source-over: `src × a + below × (1 − a)`, unrounded. */
const over = (below: [number, number, number], [r, g, b, a]: Rgba): [number, number, number] => [
  r * a + below[0] * (1 - a),
  g * a + below[1] * (1 - a),
  b * a + below[2] * (1 - a),
];

const linear = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const luminance = ([r, g, b]: [number, number, number]) =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** The contrast ratio of two luminances. */
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** Points every pixel at pixel centres inside `start` to `end` (never on `end`, which a shape beside may share), or the middle when the side is under half a pixel. */
const samples = (start: number, end: number): number[] => {
  const points: number[] = [];
  for (let at = start + 0.5; at < end; at++) points.push(at);
  return points.length > 0 ? points : [(start + end) / 2];
};

// ---- Key facts ----

/** The key facts a document's BoundView shows, by field, among those it carries (Checks: Key facts). */
export const keyFacts = (document: Doc): string[] => {
  const type = document.type;
  const lines = (): string[] => {
    const items = document.lineItems as
      | { columns: string[]; roles?: Record<string, string>; rows: Record<string, unknown>[] }
      | undefined;
    if (items === undefined) return [];
    const roles = items.roles ?? {};
    const named = Object.keys(roles).filter(
      (column) => roles[column] === 'description' || roles[column] === 'lineTotal',
    );
    const columns = Object.keys(roles).length > 0 ? named : items.columns;
    return items.rows.flatMap((row, index) =>
      columns
        .filter((column) => row[column] !== undefined)
        .map((column) => `lineItems.rows.${index}.${column}`),
    );
  };
  // Each earning, deduction or contribution: what it is, and how much.
  const entries = (key: string) =>
    Array.isArray(document[key])
      ? (document[key] as unknown[]).flatMap((_, index) => [
          `${key}.${index}.description`,
          `${key}.${index}.amount`,
        ])
      : [];
  // What a document carries is shown, but for what the receiver's app shows apart from the BoundView (who sent it, who
  // it is for), what follows from what is shown (a subtotal; a discount the total already takes off), and what does
  // not change what is owed, paid or said (an issue date beside a due date; how a payment was made).
  const bill = ['id', 'totalAmount', 'taxAmount', 'description', ...lines()];
  const letter = ['issuedAt', 'body.content', 'signatory.name', 'signatory.title'];
  const facts: Record<string, string[]> = {
    invoice: [...bill, 'dueAt'],
    receipt: [...bill, 'payment.amount', 'payment.paidAt'],
    payslip: [
      'id',
      'employee.name',
      'payPeriod.start',
      'payPeriod.end',
      'payDate',
      'gross',
      'taxWithheld',
      'net',
      ...entries('earnings'),
      ...entries('deductions'),
      ...entries('contributions'),
    ],
    letter,
    agreement: [...letter, 'acceptance.by'],
  };
  return (facts[typeof type === 'string' ? type : ''] ?? []).filter(
    (field) => boundValue(document, field) !== undefined,
  );
};

/** The characters of a written value a BoundView must show: all but spaces, and in markdown what is not drawn. */
const requiredCharacters = (text: string, markdown: boolean): boolean[] => {
  const hidden = markdown ? markdownHidden(text) : [];
  return [...text].map((char, at) => !/\s/u.test(char) && !hidden[at]);
};

const isMarkdown = (document: Doc, field: string) => {
  const value =
    field === 'body.content'
      ? document.body
      : field === 'description'
        ? document.description
        : undefined;
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { format?: unknown }).format === 'markdown'
  );
};

// ---- The checks ----

/**
 * The checks on a well-formed BoundView, against the signed document it
 * belongs to: every key fact shown, every bound value shown in full, and
 * nothing bound hidden. Run wherever the document is opened, before it is shown.
 */
export const checkBoundView = (document: Doc, view: BTPBoundView): BTPBoundViewResult => {
  const problems: BTPBoundViewProblem[] = [];
  const texts = view.elements
    .map((element, index) => ({ element, index }))
    .filter(
      (entry): entry is { element: TextElement; index: number } => entry.element.type === 'text',
    );

  // Key facts: each one the document carries is written on the page, in every character it must show. A text shows a
  // fact when it is bound to it, or to another field whose value it writes exactly the same (a receipt's total and the
  // amount paid; its date and the day it was paid): what the page shows is that fact's value either way.
  // Each text's own value is written once, by its own format, and a fact's texts are found by what they write: a long
  // invoice has thousands of facts and thousands of texts, and trying every text for every fact is millions of steps.
  const writers = new Map<string, { element: TextElement; markdown: boolean }[]>();
  const formatsOf = new Map<string, Map<string, TextElement['bind']['format']>>();
  for (const { element } of texts) {
    const other = boundValue(document, element.bind.field);
    if (other === undefined) continue;
    const key = JSON.stringify(element.bind.format ?? null);
    const formats = formatsOf.get(other.kind) ?? new Map<string, TextElement['bind']['format']>();
    formats.set(key, element.bind.format);
    formatsOf.set(other.kind, formats);
    // Unambiguous: a kind holds no NUL, and JSON writes one as \u0000.
    const writes = `${other.kind}\u0000${key}\u0000${writtenValue(other, { format: element.bind.format } as TextElement['bind'])}`;
    const list = writers.get(writes) ?? [];
    list.push({ element, markdown: isMarkdown(document, element.bind.field) });
    writers.set(writes, list);
  }
  // Each fact is written in each format its kind is drawn in, and each text that writes it marks what it shows: that is
  // the work, counted, and a BoundView that needs more than KEY_FACTS_WORK_LIMIT of it is not shown.
  let factsWork = 0;
  /** Counts `work`; true, with the problem, once the work passes the budget. */
  const overBudget = (work: number): boolean => {
    factsWork += work;
    if (factsWork <= KEY_FACTS_WORK_LIMIT) return false;
    problems.push({ check: 'keyFacts', message: 'it is too complex to check its key facts' });
    return true;
  };
  facts: for (const field of keyFacts(document)) {
    const value = boundValue(document, field);
    if (value === undefined) continue;
    const markdown = isMarkdown(document, field);
    // Each way the fact is written on the page, and which of its characters are shown that way.
    const ways = new Map<string, { written: string[]; shown: boolean[] }>();
    for (const [key, format] of formatsOf.get(value.kind) ?? []) {
      if (overBudget(1)) break facts;
      const written = writtenValue(value, { format, field } as TextElement['bind']);
      if (written === '') continue;
      for (const { element, markdown: its } of writers.get(
        `${value.kind}\u0000${key}\u0000${written}`,
      ) ?? []) {
        if (element.bind.field !== field && its !== markdown) continue;
        const way = ways.get(key) ?? {
          written: [...written],
          shown: [...written].map(() => false),
        };
        const [from, to] = element.bind.range ?? [0, way.written.length];
        if (overBudget(1 + Math.max(0, Math.min(to, way.written.length) - from))) break facts;
        for (let at = from; at < Math.min(to, way.written.length); at++) way.shown[at] = true;
        ways.set(key, way);
      }
    }
    if (ways.size === 0) {
      problems.push({
        check: 'keyFacts',
        field,
        message: `${field} is a key fact and is not shown`,
      });
      continue;
    }
    const whole = [...ways.values()].some(({ written, shown }) => {
      const required = requiredCharacters(written.join(''), markdown);
      return required.every((needed, at) => !needed || shown[at]);
    });
    if (!whole)
      problems.push({ check: 'keyFacts', field, message: `every word of ${field} is shown` });
  }
  const signatory = (document.signatory ?? {}) as { visualSignature?: unknown };
  if (
    signatory.visualSignature !== undefined &&
    !view.elements.some(({ type }) => type === 'signature')
  ) {
    problems.push({
      check: 'keyFacts',
      field: 'signatory.visualSignature',
      message: 'the signature is shown',
    });
  }

  // Shown in full: every character has a glyph in its own font, and the value fits, down to 3/4 of size and 6px.
  for (const { element, index } of texts) {
    const font = view.fonts?.[element.font];
    const value = boundValue(document, element.bind.field);
    if (font === undefined || value === undefined) continue;
    const text = transformed(writtenValue(value, element.bind), element.transform);
    const spacing = element.letterSpacing ?? 0;
    const smallest = Math.max(element.size * 0.75, 6);
    const width = measured(text, font, Math.min(smallest, element.size), spacing);
    if (width === undefined) {
      problems.push({
        check: 'shownInFull',
        element: index,
        message: 'a character has no glyph in its font',
      });
    } else if (width > element.width) {
      problems.push({
        check: 'shownInFull',
        element: index,
        message: 'the value does not fit its box',
      });
    }
  }

  // Not hidden: inside the page, nothing drawn over it, 3:1 contrast at every point with what is beneath (images by their pixels).
  const boxOf = (element: BTPBoundViewElement): Box => {
    switch (element.type) {
      case 'text':
      case 'label':
        return textBox(element, view);
      case 'line': {
        const half = element.strokeWidth / 2;
        return {
          left: Math.min(element.from[0], element.to[0]) - half,
          right: Math.max(element.from[0], element.to[0]) + half,
          top: Math.min(element.from[1], element.to[1]) - half,
          bottom: Math.max(element.from[1], element.to[1]) + half,
        };
      }
      case 'path': {
        const half = element.stroke === undefined ? 0 : (element.strokeWidth ?? 0) / 2;
        const bounds = boundsOf(polygons(element.d).flat());
        return {
          left: bounds.left - half,
          right: bounds.right + half,
          top: bounds.top - half,
          bottom: bounds.bottom + half,
        };
      }
      default: {
        const half =
          element.type === 'rect' && element.stroke !== undefined
            ? (element.strokeWidth ?? 0) / 2
            : 0;
        return {
          left: element.x - half,
          top: element.y - half,
          right: element.x + element.width + half,
          bottom: element.y + element.height + half,
        };
      }
    }
  };
  const boxes = view.elements.map(boxOf);
  const nearby = nearbyIndex(boxes, view.page.height);
  const edges = view.elements.map((element) =>
    element.type === 'path' ? edgesOf(polygons(element.d)) : [],
  );
  const page = parse(view.page.background ?? '#ffffff');
  const pageColour = over([255, 255, 255], page);
  let work = 0;
  // Each image's pixels, read once, when a fact or signature lies on it.
  const decoded = new Map<string, Uint8Array | undefined>();

  view.elements.forEach((element, index) => {
    if (element.type !== 'text' && element.type !== 'signature') return;
    const box = boxes[index] as Box;
    const hidden = (message: string) =>
      problems.push({ check: 'notHidden', element: index, message });
    // As for overlaps, a box that meets the page's edge by the rounding of a sum is inside it.
    const t = OVERLAP_TOLERANCE;
    if (
      box.left < -t ||
      box.top < -t ||
      box.right > view.page.width + t ||
      box.bottom > view.page.height + t
    ) {
      hidden('it lies outside the page');
    }
    const near = nearby(box);
    if (near.some((at) => at > index && overlaps(box, boxes[at] as Box)))
      hidden('an element drawn after it covers it');
    const ink = luminance(over(pageColour, parse(element.colour)));
    // The luminance of the colour beneath the last point: most points lie on the same colour as the one before.
    let last: [number, number, number] | undefined;
    let lastLuminance = 0;
    // Everything drawn under it, in the order drawn: shapes by their paint, images by their own pixels.
    const beneath = near
      .filter((at) => at < index)
      .map((at) => ({ earlier: view.elements[at] as BTPBoundViewElement, at }))
      .filter(
        ({ earlier, at }) =>
          (((earlier.type === 'rect' || earlier.type === 'path') && earlier.fill !== undefined) ||
            earlier.type === 'image') &&
          overlaps(box, boxes[at] as Box),
      );
    for (const { earlier } of beneath) {
      if (earlier.type === 'image' && !decoded.has(earlier.image)) {
        const image = view.images?.[earlier.image];
        work += image ? image.width * image.height : 0;
        decoded.set(earlier.image, image ? pixelsOf(image.data) : undefined);
      }
    }
    const xs = samples(box.left, box.right);
    let readable = true;
    // Nothing beneath: every point is the page's own colour, read once.
    if (beneath.length === 0) readable = contrast(ink, luminance(pageColour)) >= 3;
    else
      for (const y of samples(box.top, box.bottom)) {
        work += xs.length * beneath.length;
        if (work > CONTRAST_WORK_LIMIT) break;
        const rows = beneath.map(({ earlier, at }) => {
          if (earlier.type !== 'path') return undefined;
          work += (edges[at] as Edge[]).length;
          return work > CONTRAST_WORK_LIMIT ? undefined : rowOf(edges[at] as Edge[], y);
        });
        if (work > CONTRAST_WORK_LIMIT) break;
        for (const x of xs) {
          let colour = pageColour;
          beneath.forEach(({ earlier }, n) => {
            if (earlier.type === 'image') {
              // The image's pixel at this point, as it is drawn there: stretched to its box, its corners rounded.
              const image = view.images?.[earlier.image];
              const pixels = decoded.get(earlier.image);
              if (!image || !pixels || !rectCovers(earlier, [x, y])) return;
              const px = Math.min(
                image.width - 1,
                Math.max(0, Math.floor(((x - earlier.x) / earlier.width) * image.width)),
              );
              const py = Math.min(
                image.height - 1,
                Math.max(0, Math.floor(((y - earlier.y) / earlier.height) * image.height)),
              );
              const i = (py * image.width + px) * 4;
              colour = over(colour, [
                pixels[i] ?? 0,
                pixels[i + 1] ?? 0,
                pixels[i + 2] ?? 0,
                ((pixels[i + 3] ?? 0) / 255) * (earlier.opacity ?? 1),
              ]);
              return;
            }
            if ((earlier.type !== 'rect' && earlier.type !== 'path') || earlier.fill === undefined)
              return;
            const row = rows[n];
            const covers =
              earlier.type === 'rect'
                ? rectCovers(earlier, [x, y])
                : row !== undefined && rowCovers(row, earlier.fillRule ?? 'nonzero', x);
            if (!covers) return;
            const [r, g, b, a] = paintAt(earlier.fill, [x, y]);
            colour = over(colour, [r, g, b, a * (earlier.opacity ?? 1)]);
          });
          if (
            last === undefined ||
            colour[0] !== last[0] ||
            colour[1] !== last[1] ||
            colour[2] !== last[2]
          ) {
            last = colour;
            lastLuminance = luminance(colour);
          }
          if (contrast(ink, lastLuminance) < 3) {
            readable = false;
            break;
          }
        }
        if (!readable) break;
      }
    if (work > CONTRAST_WORK_LIMIT) hidden('it is too complex to check what lies beneath it');
    else if (!readable) hidden('its colour has less than 3:1 contrast with what lies beneath it');
  });

  return problems.length === 0 ? { show: true } : { show: false, problems };
};

/**
 * Whether an opened document's BoundView may be shown, or undefined when it
 * carries none. A document is checked against its schema before it is opened;
 * one that was not, and whose BoundView is not well formed, is never shown.
 */
export const boundViewResultOf = (document: unknown): BTPBoundViewResult | undefined => {
  if (typeof document !== 'object' || document === null || !('boundView' in document))
    return undefined;
  const parsed = BtpBoundViewSchema.safeParse(document.boundView);
  return parsed.success
    ? checkBoundView(document as Doc, parsed.data)
    : {
        show: false,
        problems: [{ check: 'wellFormed', message: 'the BoundView is not well formed' }],
      };
};
