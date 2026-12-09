---
title: "Gmail Filter Apply Labels Nothing? Use Stored filter_id"
description: "workspace-mcp drops filter actions on ad-hoc apply — 'Applied to 0' despite a matching dry run. Store the filter with create, then apply by filter_id instead."
date: 2026-12-09
tags: [Gmail, MCP, Automation]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why is my Gmail filter not applying labels to existing messages?"
    a: "A filter that only matches (ad-hoc criteria without a stored filter) silently drops its label actions. Verified on v2.3.0 and v2.10.0: ad-hoc apply returned 'Applied to 0' on 277 messages across 5 filter types, while the same query via a stored filter_id labeled every match."
  - q: "How do I apply a Gmail filter to existing emails?"
    a: "Create a temporary filter with the action attached, note the returned filter_id, run apply against that filter_id, then delete the filter. In testing, this path labeled all 277 target emails where the ad-hoc path applied to 0."
---

Batch-labeling old Gmail via MCP filter apply reports success — `Applied to 0 messages`. Five filter types, 277 emails, five consecutive runs, zero labels. The dry run right before it matched fine.

This bit me while operating the Gmail pipeline behind [CCLee AI Agent](/agntc) — an agent platform that runs real workflows over email, docs, and calendars.

## TL;DR

Ad-hoc `apply` (criteria + actions passed inline, no stored filter) silently drops the action list: matching works, labeling never does. Store the filter first with `create`, then apply by its returned `filter_id`, and delete the filter when done.

## The Symptom

The sequence looks perfectly reasonable:

1. Dry run with inline criteria → `Matching 277`
2. Apply with the same criteria plus a label action → `Applied to 0 messages`

No error, no warning — the tool reports success on both steps. But the mailbox shows zero new labels. Retrying with different criteria, different labels, different queries changes nothing: matching counts stay correct, applied counts stay zero.

## Root Cause: Ad-hoc Apply Discards the Action List

The apply path has two modes, and only one of them works:

| Mode | Matching | Label actions |
|------|----------|---------------|
| Ad-hoc (inline criteria + actions) | works | **dropped** |
| Stored filter (by filter_id) | works | applied |

When actions travel inline with ad-hoc criteria, the server accepts the request, evaluates the query, and never executes the action list. That's why the dry run "matches N" but the real run "applies to 0" — the actions were never part of the executed operation.

This was verified twice, on v2.3.0 and again after upgrading to v2.10.0: a single-message ad-hoc apply still returned `Applied to 0`, while the same message through a stored `filter_id` returned `Applied to 1`. The bug survives version upgrades.

## Fix: create → apply by filter_id → delete

Three steps for batch-labeling existing mail:

1. `create` a temporary filter with your criteria **and** the label action attached; note the returned `filter_id`
2. `apply` with that `filter_id` — the actions now execute; this run labeled all 277 target emails
3. Delete the temporary filter

Keep the ad-hoc mode for what it's good at: as a counter. `dry_run` gives you the match count without touching the mailbox — that part works fine.

<InfoBox variant="warning" title="Note">

The failure is silent in both directions: no error on apply, and the success message ("Applied to 0") reads like a normal outcome. If a batch-labeling job reports success, spot-check the mailbox before trusting the report — count applied labels against the dry-run match count, and treat any gap as a broken action path.

</InfoBox>

## FAQ

### Why is my Gmail filter not applying labels to existing messages?

A filter that only matches (ad-hoc criteria without a stored filter) silently drops its label actions. Verified on v2.3.0 and v2.10.0: ad-hoc apply returned 'Applied to 0' on 277 messages across 5 filter types, while the same query via a stored filter_id labeled every match.

### How do I apply a Gmail filter to existing emails?

Create a temporary filter with the action attached, note the returned filter_id, run apply against that filter_id, then delete the filter. In testing, this path labeled all 277 target emails where the ad-hoc path applied to 0.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
