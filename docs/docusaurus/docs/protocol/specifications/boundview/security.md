---
title: BoundView Security Model
sidebar_label: Security model
slug: /protocol/specifications/boundview/security
description: What a BoundView guarantees, against whom, what a receiver must do for those guarantees to hold, and what remains the sender's.
---

# Security model

:::info Reference for implementers
Part of the BoundView specification. A platform that uses `@btps/boundview`
gets these guarantees without doing more than
[Using BoundView](./using.md) describes. This page is for
implementers and reviewers.
:::

What a BoundView guarantees, against whom, and what a receiver must do for those
guarantees to hold.

## What BTPS answers for, and what it does not

BTPS answers for **delivery and a faithful page**: what was signed arrives
unchanged, from the sender it says, with nothing that runs or reports back,
and its BoundView writes the document's signed facts from the signed fields.
The shapes of the characters are the sender's
([Glyph shapes are the sender's](#glyph-shapes-are-the-senders)).

BTPS does not answer for **whether the content is true**. A sender can type a
wrong amount, and a sender's own words, its labels and its notes, say what
the sender chose. The receiver trusts a sender or does not, and can reject,
block or stop trusting one. A trust request is needed before a sender can
send at all.

| BTPS answers for                                                | BTPS does not answer for                                 |
| --------------------------------------------------------------- | -------------------------------------------------------- |
| No tampering: what was signed arrives unchanged                 | Whether an amount, date or name is correct               |
| No spoofing: the document is from the sender it says            | What a sender's labels, notes, shapes and images say     |
| No active content, no tracking                                  | Whether a sender should be trusted: the receiver decides |
| A BoundView that writes the signed facts from the signed fields | That a glyph's shape is the character it stands for      |

## Threats

| Who                                | What they try                                                    | What stops it                                                                                                                                                                                                                                                                        |
| ---------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Anyone between sender and receiver | Change the BoundView or the data                                 | The artifact's signature covers both. Any change and the document is refused.                                                                                                                                                                                                        |
| A dishonest sender                 | Show an amount, date or name the document does not carry         | Facts are drawn from the signed fields, never from the canvas: the receiver writes each value itself, character by character, from the signed data. A bound element cannot write any other characters.                                                                               |
| A dishonest sender                 | Draw a character as another, such as a 1 with the outline of a 7 | Nothing in the BoundView. Glyph outlines are the sender's and are not checked against the characters they stand for. The receiving app's own view of the signed data is the truth, shown alongside or a press away ([Glyph shapes are the sender's](#glyph-shapes-are-the-senders)). |
| A dishonest sender                 | Hide or shrink a fact, or leave one out                          | [Key facts](./checks.md#key-facts), [shown in full](./checks.md#shown-in-full) and [not hidden](./checks.md#not-hidden). The all-details view shows every other field.                                                                                                               |
| A dishonest sender                 | Pose as someone else in the BoundView                            | The receiving app shows the verified sender outside the BoundView. A BoundView with a well-known company's name in large letters is the sender's design; the verified line beside it says who sent it.                                                                               |
| A dishonest sender                 | Hide where a link goes, or what a file is                        | Links and attachments are shown by the receiving app, never by the BoundView.                                                                                                                                                                                                        |
| A crafted font or image            | Attack the receiver's font or image decoder                      | A BoundView carries no font or image file: glyph outlines and pixels only.                                                                                                                                                                                                           |
| A crafted canvas                   | Inject markup, or exhaust the receiver                           | Strict schema, closed lists, limits on every count and size, and a work budget for the [contrast](./checks.md#contrast) and [key facts](./checks.md#the-key-facts-work-budget) checks; values are never passed to anything that reads markup.                                                                                                                                                                  |
| A crafted canvas                   | Break the renderer to reach the device                           | The engine runs as WebAssembly in a [closed box](./rendering.md#the-engine-a-closed-box): no network, no files, no page, only validated values in and a PNG out. A fault stays inside it, and the receiver shows its own view instead.                                               |
| A BoundView that tracks its reader | Learn when, or whether, a document is read                       | Nothing in a BoundView is fetched: no address, no font, no image from anywhere.                                                                                                                                                                                                      |

## What a receiver must do

:::danger Required of every receiver
- Run [`checkBoundView`](./checks.md) wherever the document is opened, before
  showing the BoundView, and show its own view of the data when a check fails.
- Show the verified sender, the title, the attachments, the references and
  the payment link outside the BoundView, and offer the all-details view
  ([Using BoundView](./using.md#what-the-receiving-app-shows-around-a-boundview)).
- Draw a BoundView by the [rendering rules](./rendering.md), or not at all.
- Never place a canvas value into HTML, SVG or CSS as markup. The reference
  renderer builds its picture from validated numbers and colours only.
:::

With `@btps/boundview`, the SDK runs the checks and `renderBoundView` draws by the
rules from validated values only. Showing the app's own view when a check
fails, and everything around the BoundView, are the receiving app's own screens.

## What remains

- A BoundView shows the document truthfully; it cannot make the document true. A
  key that is stolen signs documents as its owner; a sender's notes can
  carry anything the sender writes.
- A sender's labels, shapes and images can say anything the sender designs,
  as an email or a printed letter can. They are never presented as facts the
  protocol has checked.
- A receiving app that does not follow these rules is outside the protocol's
  reach, as one that shows the wrong amount from plain data would be.

### Glyph shapes are the sender's

A BoundView's [fonts](./fonts.md) carry glyph outlines the sender supplies.
A receiver checks that every character of a bound value has a glyph, and
uses each glyph's advance to check that the value fits its box
([Shown in full](./checks.md#shown-in-full)). Nothing checks that a glyph's
shape is the character it stands for.

So a dishonest sender could give the digit 1 the outline of 7 in the font
its amounts are drawn in. The signed amount stays 1, and the receiver
writes 1, but the page shows a 7.

This is accepted. The BoundView is the sender's design; the signed data is
the truth.

:::warning What the receiving app does
- Treat its own view of the signed data as authoritative. Amounts, dates
  and other facts are confirmed there, not on the BoundView.
- Show that view alongside the BoundView, or a press away.
- Say so near the BoundView. For example, eBill shows a note telling the
  reader to confirm amounts in its own view.
:::
