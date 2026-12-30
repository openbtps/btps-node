---
title: Canvas
sidebar_label: Canvas
slug: /protocol/specifications/boundview/canvas
description: The signed canvas a BoundView carries in boundView - page, fonts, images, elements, coordinates, colours and paints, and its limits.
---

# Canvas

:::info Reference for implementers
Part of the BoundView specification, for building your own builder or
renderer, or checking one. A platform that uses `@btps/boundview` does not need
it: see [Using BoundView](./using.md).
:::

A BoundView is a signed canvas, carried in the document's top-level
`boundView` field. Since 1.2, under `1.2.0`, an invoice, a receipt, a
payslip, a letter or an agreement may carry `boundView`, and the
`boundView` object is the canvas itself: `{ "format": 1, "page": { … }, "elements": [ … ] }`,
with `fonts` and `images` when it has them.

```json sketch
{
  "boundView": {
    "format": 1,
    "page": { "width": 600, "height": 900, "background": "#ffffff" },
    "fonts": {
      "body": { "unitsPerEm": 1000, "ascent": 940, "descent": 240, "glyphs": { "A": { "advance": 640, "path": "M12 0L292 -712L348 -712L628 0Z" } } }
    },
    "images": {
      "logo": { "width": 320, "height": 120, "encoding": "rgba8-deflate", "data": "eJzt…" }
    },
    "elements": [
      { "type": "rect", "x": 0, "y": 0, "width": 600, "height": 900, "fill": "#ffffff" },
      { "type": "image", "image": "logo", "x": 36, "y": 36, "width": 160, "height": 60 },
      { "type": "text", "bind": { "field": "totalAmount", "format": { "money": { "group": ",", "decimal": ".", "prefix": "A$" } } },
        "x": 450, "y": 380, "width": 120, "align": "end", "font": "body", "size": 18, "colour": "#0f1b2d" }
    ]
  }
}
```

## Fields

| Field | Type | Required | What it holds |
| --- | --- | --- | --- |
| `format` | number | Yes | `1`. A later format is a new number, never a new key an older receiver would ignore. |
| `page` | object | Yes | The canvas's size and background ([Page](#page)). |
| `fonts` | object of fonts, by key | When it has text | The fonts its text uses, by a key the canvas chooses, each as [glyph outlines](./fonts.md). Optional when it has no text. |
| `images` | object of images, by key | No | Its images, by a key the canvas chooses, each as [pixels](./images.md). |
| `elements` | array | Yes | What is drawn, in order: each one is drawn over those before it. See [Elements](./elements.md). |

:::note Closed schema
Every key a canvas, a font, an image or an element may hold is named in the
schema. Any other key is refused.
:::

## Page

```json sketch
{ "width": 600, "height": 900, "background": "#ffffff", "breaks": [900] }
```

| Field | Type | Required | What it says |
| --- | --- | --- | --- |
| `width`, `height` | number | Yes | The canvas's size in pixels: CSS pixels, 96 to the inch, at 1×. |
| `background` | colour | No | The colour behind everything. White when absent. |
| `breaks` | array of numbers | No | Where a printed copy starts a new page, as `y` positions in increasing order. A BoundView is one canvas on a screen; `breaks` only matter when it is printed. |

A long document is one tall canvas. A receiver shows a canvas wider than its
screen scaled down to fit, and lets the reader zoom.

## Coordinates

- The origin is the top-left corner of the page; `x` grows to the right and
  `y` grows down.
- Positions and sizes are numbers in pixels, with at most two decimal places.
- A bound `text` element and a `signature` lie wholly inside the page
  ([Not hidden](./checks.md#not-hidden)).
- A label, a shape and an image may go anywhere, past the page too. What
  lies outside the page is not drawn: it is clipped at the page's edge
  ([Rendering](./rendering.md#order-and-the-page)).

## Colours and paints

A **colour** is `#rrggbb`, or `#rrggbbaa` with opacity, in lower case.

Where an element takes a **paint** (`fill`, `stroke`), it is a colour or a
gradient:

```json sketch
{ "linear": { "from": [0, 0], "to": [600, 0], "stops": [[0, "#1e4fc2"], [1, "#7c3aed"]] } }
{ "radial": { "centre": [80, 30], "radius": 140, "stops": [[0, "#ffffff73"], [1, "#ffffff00"]] } }
```

| Gradient | Fields |
| --- | --- |
| `linear` | `from` and `to`, page positions `[x, y]`, and `stops` |
| `radial` | `centre`, a page position `[x, y]`, `radius`, and `stops` |

`stops` are `[offset, colour]` pairs, offsets from 0 to 1 in increasing
order, two to eight of them. `from`, `to` and `centre` are page positions.
How a gradient is drawn is on [Rendering](./rendering.md#shapes).

## What a canvas never holds

:::danger Never in a canvas
- **A fact as text.** An amount, a date, a name, a number or an address the
  document carries appears only as a [binding](./bindings.md). The canvas
  holds where and how it is drawn, never its text.
- **An address to fetch.** No URL, font file, image file, style sheet or
  script. A receiver needs nothing but the document to draw it.
- **Markup.** A canvas is data the receiver draws itself. Nothing in it is
  read as HTML, SVG, CSS or a font or image format.
:::

## Limits

| What                                        | Limit                                                     |
| ------------------------------------------- | --------------------------------------------------------- |
| A canvas, as JSON                           | 1.5 MiB (1,572,864 bytes)                                 |
| `page.width`                                | 1 to 2,000                                                |
| `page.height`, the whole canvas, every page | 1 to 40,000                                               |
| `page.breaks`                               | 100                                                       |
| Fonts                                       | 8                                                         |
| Images                                      | 8                                                         |
| Elements                                    | 10,000                                                    |
| Text, label and signature elements together | 5,000                                                     |
| A position                                  | -40,000 to 40,000                                         |
| A size                                      | 0 to 40,000                                               |
| Contrast tests on one BoundView             | 20,000,000 ([Checks](./checks.md#contrast))               |
| Key-facts work on one BoundView             | 500,000 ([Checks](./checks.md#the-key-facts-work-budget)) |

5,000 text elements are several hundred invoice lines, over about 25 to 30
A4 pages, and a `page.height` of 40,000 is about 35 A4 pages.

The limits for fonts, images, paths and text are on their own pages, and all
of them on [Limits](../limits.md#boundview). In code they are
`BTPS_FIELD_LIMITS.boundView`, from `@btps/sdk`, `@btps/sdk/server` and the
browser-safe `@btps/sdk/boundview`.
