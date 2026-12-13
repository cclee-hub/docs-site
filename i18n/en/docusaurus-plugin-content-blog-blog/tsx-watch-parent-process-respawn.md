---
title: "Killed dev server comes back? tsx watch respawns it"
description: "Kill only the node child and tsx watch respawns it on the same port with stale env — kill the parent too, then verify the port is clear with lsof."
date: 2026-12-13
tags: [Node.js, tsx, Debugging]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does my Node server restart after I kill it?"
    a: "Under tsx watch, the process you found is usually the node child; the tsx parent process is still alive and watches for child exit, then respawns it. Killing only the child looks like the server 'came back to life'. Kill the parent process group instead."
  - q: "How do I fully stop a tsx watch dev server?"
    a: "Kill the tsx parent (and its process group), not the node child: kill the PID that owns the terminal/session or use kill -- -PGID. Then confirm with lsof -iTCP:PORT that nothing is listening before starting anything else that binds the port."
---

During local debugging of a Node.js service, the port was occupied by a dev server started with `tsx watch`. After `kill` on the process holding the port — a few seconds later, something was listening on the same port again, with even older environment variables than expected.

## TL;DR

`tsx watch` is a parent/child pair: the tsx parent process keeps watching, the actual service runs in a node child. Killing only the child makes the parent instantly respawn one on the same port — with the parent's old env, not yours. The fix is procedure, not a flag: kill the parent (process group), then **assert the port is actually clear** with `lsof` before anything else binds it.

## Symptoms

1. `lsof -iTCP:3000 -sTCP:LISTEN` shows a node process → kill it
2. Seconds later the port is listening again — a *new* PID
3. The respawned server behaves per stale env (old `.env` values, old database URL) because it inherited the parent's environment, not the shell's current one

The trap: the PID listening on the port is the child; the process you needed to kill was its parent.

## Root cause: tsx watch supervises its child

By design, `tsx watch` supervises its child: child dies → parent respawns it. That is the feature — file crashes recover automatically. The side effect: any kill strategy that targets the listening PID (the child) alone is cosmetic. And the respawn inherits the parent's environment, so env changes made after the parent started don't apply — the server looks "the same but wrong".

Detour: first suspect was nodemon or PM2 doing the restarting, and a search for a tsx "no-respawn" flag wasted a round — none is needed; the answer is killing the right process.

## Fix

Kill the whole process group of the dev server, then verify the port is clear:

```sh
# find the tsx parent (not just the node child on the port)
ps -ef | grep -E 'tsx watch'

# kill the process group (negative PID), or Ctrl-C the owning terminal
kill -- -PGID

# assert the port is actually clear before continuing
lsof -iTCP:3000 -sTCP:LISTEN   # must print nothing
```

Only after the `lsof` assertion passes, start whatever comes next. In scripted deploys, make that assertion a hard check, not a glance — the same discipline as asserting the port before starting any service:

```sh
if lsof -iTCP:3000 -sTCP:LISTEN >/dev/null; then
  echo "port 3000 still occupied, aborting" >&2; exit 1
fi
```

<InfoBox variant="warning" title="Caveats">

The same parent/child contract applies to nodemon, PM2 and similar supervisors: identify the *supervisor* process, not the listener. Note tsx also inherits env from when the parent started — after changing `.env`, restart the parent, don't just touch a file to trigger a child restart, or the change silently doesn't apply. Related debugging traps: [WSL2 Docker PostgreSQL port conflict](/blog/2026/05/09/wsl-docker-postgresql-port-conflict).

</InfoBox>

## FAQ

### Why does my Node server restart after I kill it?

Because under tsx watch the process holding the port is the node child, and the tsx parent is still supervising — it sees the child exit and respawns immediately. The server isn't haunted; the wrong process was killed. Target the tsx parent or its process group.

### How do I fully stop a tsx watch dev server?

Kill the tsx parent process (or the whole process group with `kill -- -PGID`), then assert with `lsof -iTCP:PORT -sTCP:LISTEN` that nothing is listening. Restarting after an env change requires killing the parent too — children only inherit the parent's environment, so a child-only restart never picks up new env.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
