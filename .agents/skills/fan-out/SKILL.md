---
name: fan-out
description: "Fan out N parallel workers, drain them, and return one report. Use for /fan-out, 'fan this out', or parallel coverage, races, gauntlets, and exploration."
disable-model-invocation: true
---

# Fan out

## Start

Open a todolist with one entry per phase before launching anything.

1. Frame
2. Fan out
3. Aggregate
4. Report

## Phase A: Frame

1. State the done predicate and the artifact or report the fan-out must return.
2. Choose the shape. Partition into slices, race N workers on identical briefs, or mix both. For a race or mixed shape, declare `first pass`, `rank all`, or `best-of` before spawning.
3. Pick the worker model. Workers run on this chat's model unless the user names another or the shape is a model race. For a model race, name each arm's model up front, and spread the arms across providers when the host can run them.
4. Give each worker its own writable output when it writes. When workers verify or measure commits, each brief names the exact SHAs. A measurement brief also names the method (sample count, what one sample is, order). The worker records both in its result.

## Phase B: Fan out

Spawn all N workers in one response, in the background, on the step 3 models. In T3 Code, start each with `delegate_task` (`mode: "async"`), with a `target` for a worker on another provider's model. Elsewhere, use the host's own subagent tool: Claude Code's `Agent` with `run_in_background: true`, or Codex's subagents. A worker that writes files gets its own worktree. A worker that only reads, verifies, or measures runs in this checkout.

When a worker must start from a branch other than the current one, its brief names that branch and its head commit.

Every brief stands alone. Include the goal, scope, exact slice or race arm, how to verify, and what to report. Reports use `PASS`, `ISSUES`, or `BLOCKED` with evidence. A worker that can prove a defect reports `ISSUES` and lists every issue it can prove, not only the first.

If a worker drops out, proceed with N-1 and note it.

## Phase C: Aggregate

Read the terminal results. Drop a result that does not record the SHAs and method its brief names, and respawn that worker once. After a second miss, record a gap. A gap does not count as a pass. For coverage, every required slice needs a result. For a race, apply the selection rule declared up front. Use first pass, rank all, or best-of. Do not paste raw worker dumps.

## Phase D: Report

Return one consolidated in-chat report with a result table, issue one-liners, gaps or dropouts, and the race rule when used.
