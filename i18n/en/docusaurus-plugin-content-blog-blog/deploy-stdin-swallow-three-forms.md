---
title: "Deploy script exits 0 but does nothing? Three stdin pitfalls"
description: "In a remote bash -s session the first docker exec -i eats the remaining script as stdin and exits 0; ssh -n fights heredocs — keep every stream in its place."
date: 2026-12-13
tags: [SSH, Docker, Shell, DevOps]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does docker exec -i swallow the rest of my outer script?"
    a: "-i forwards the host-side stdin to the container process; a bash -s session's script itself comes from stdin, so the container process and the script parser compete for the same stream — the remaining script gets consumed as input, the session ends silently, and the exit code is still 0."
  - q: "Why can't ssh -n be combined with a heredoc?"
    a: "-n redirects ssh's stdin to /dev/null, and heredoc content travels through stdin — nothing reaches the remote side, the command exits 0 with empty output, looking executed while doing nothing."
---

After reshaping a deployment script into a "single ssh session running bash -s remotely" form, the script ended with rc=0 and the remote had done nothing — bash -s reads the script from stdin, and the first `docker exec -i` inside it consumed the rest of the script as input.

## TL;DR

stdin is a one-lane road; every reader competes for the same stream. A three-item checklist: ① inside a `bash -s` session never use `docker exec -i` — drop `-i` for queries and add `< /dev/null`; ② every ssh inside a `while read` loop gets `< /dev/null` (or `ssh -n`), or the loop ends after one iteration; ③ sessions carrying a heredoc must not use `ssh -n` — the heredoc travels through stdin.

## Symptoms

Three forms, all with a **clean exit code and empty stderr**:

1. `ssh host 'bash -s' < script.sh` where the script contains `docker exec -i`: the session silently truncates at the first `-i`, rc=0, nothing done
2. `docker exec -i` or ssh inside a `while read` loop: the list stdin gets consumed, the loop exits after the first round
3. `ssh -n host 'bash -s' <<'EOS' … EOS`: heredoc content never arrives; rc=0, empty output

Detour: form ① was the hardest to catch — exit code and stderr were clean and automated checks stayed green; a diff of remotely placed files finally revealed the script had only half-run. Form ③'s empty output was first mistaken for "the remote simply has no data".

## Root cause: bash -s, docker exec -i and ssh -n fight over one stdin

`bash -s` takes the script from stdin; `docker exec -i` forwards the **current stdin** — which, at that moment, is the remaining script — to the container process. The container wins the race, the parser starves, and the session closes cleanly. `ssh -n` is the mirror image: it detaches ssh from stdin, and when the payload is a heredoc, the detached stream is exactly the payload.

## Fix

1. Inside a `bash -s` session, drop `-i` on exec queries and detach stdin explicitly:

```bash
ssh host 'bash -s' <<'EOS'
docker exec pg psql -c 'select 1' < /dev/null   # no -i; stdin stays with the script
echo "SENTINEL_A"
EOS
```

2. Detach every ssh inside loops so the list stream survives:

```bash
while read -r h; do
  ssh "$h" 'uptime' < /dev/null    # or: ssh -n "$h" 'uptime'
done < hosts.txt
```

3. Never combine `ssh -n` with a heredoc; solve interactivity inside the remote command instead.

4. Add a sentinel line at session end and assert it locally, turning silent truncation into an explicit failure:

```bash
out=$(ssh host 'bash -s' < script.sh)
case "$out" in *SESSION_DONE*) ;; *) echo "session truncated" >&2; exit 1;; esac
```

<InfoBox variant="warning" title="Caveats">

rc=0 is not success: judge a remote session by the sentinel line plus artifact checks (files placed, row counts, versions), with the exit code as a secondary signal. The three forms can co-occur — enumerate "who reads stdin" instead of chasing error messages.

</InfoBox>

"Exit code 0 but actually failed" is a whole pitfall family; the CLI twin lives in [aliyun CLI exit 0 false success: errors go to stderr, jq fallbacks hide them](/blog/aliyun-cli-exit-zero-false-success).

## FAQ

### Why does docker exec -i swallow the rest of my outer script?

`-i` keeps stdin open and forwards it to the container process; inside a `bash -s` session the "current stdin" is the remaining script itself. The container process out-reads the parser, the script becomes data, and the session closes with rc=0.

### Why can't ssh -n be combined with a heredoc?

`-n` points ssh's stdin at `/dev/null` while heredoc content is delivered through stdin. The remote receives empty input, exits 0, prints nothing. If you need non-interactive behavior, build the answers into the remote command or redirect inputs explicitly.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
