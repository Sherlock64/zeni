import argparse
import collections
import datetime
import json
import pathlib
import re
import sys

PRICES = {
    "claude-opus-5-5": {"input": 4, "output": 20, "cache_read": 0.20, "write_5m": 5, "write_1h": 8},
    "claude-sonnet-5-5": {"input": 2, "output": 10, "cache_read": 0.10, "write_5m": 2.50, "write_1h": 4},
    "claude-haiku-5-5": {"input": 0.10, "output": 0.50, "cache_read": 0.01, "write_5m": 0.125, "write_1h": 0.20},
    "claude-fable-5-2": {"input": 8, "output": 40, "cache_read": 0.20, "write_5m": 10, "write_1h": 16},
}
FIELDS = ("input", "output", "cache_read", "write_5m", "write_1h")
COMMAND = re.compile(r"<command-name>/?([\w:-]+)</command-name>|^/([\w:-]+)", re.M)
REMINDER = re.compile(r"<system-reminder>.*?</system-reminder>", re.S)
TICKET = re.compile(r"^t(\d+)-")
COLD_SECONDS = 300
STOP = re.compile(r"gh (?:issue comment|api\b.*/comments).*?(?:--body|-b|body=)[ =]+[\"']?No progress:", re.S)


def tokens(usage):
    split = usage.get("cache_creation") or {}
    write_5m = split.get("ephemeral_5m_input_tokens", 0)
    write_1h = split.get("ephemeral_1h_input_tokens", usage.get("cache_creation_input_tokens", 0) - write_5m)
    return {
        "input": usage.get("input_tokens", 0),
        "output": usage.get("output_tokens", 0),
        "cache_read": usage.get("cache_read_input_tokens", 0),
        "write_5m": write_5m,
        "write_1h": write_1h,
    }


def usd(model, counts):
    price = PRICES.get(model)
    return None if price is None else sum(counts[f] * price[f] for f in FIELDS) / 1e6


def read(path, since, until):
    requests = {}
    branches = collections.Counter()
    role = None
    prompts = 0
    first = last = None
    for line in path.open():
        try:
            entry = json.loads(line)
        except json.JSONDecodeError:
            continue
        stamp = entry.get("timestamp")
        if stamp and not (since <= stamp < until):
            continue
        if stamp:
            first = first or stamp
            last = stamp
        if entry.get("gitBranch"):
            branches[entry["gitBranch"]] += 1
        message = entry.get("message") or {}
        if entry.get("type") == "assistant" and message.get("usage"):
            requests[entry.get("requestId") or entry.get("uuid")] = (message.get("model") or "unknown", tokens(message["usage"]))
        elif role is None and prompts < 5 and entry.get("type") == "user" and isinstance(message.get("content"), str):
            prompts += 1
            match = COMMAND.search(REMINDER.sub("", message["content"]).strip())
            if match:
                role = match.group(1) or match.group(2)
    return requests, branches, role, first, last


def moment(stamp):
    return datetime.datetime.fromisoformat(stamp.replace("Z", "+00:00"))


def prompted(message):
    content = message.get("content")
    if isinstance(content, str):
        return True
    return isinstance(content, list) and any(b.get("type") == "text" for b in content) and not any(b.get("type") == "tool_result" for b in content)


def rounds(path, since, until):
    fresh, resumes, cold, last = 0, 0, 0, None
    for line in path.open():
        try:
            entry = json.loads(line)
        except json.JSONDecodeError:
            continue
        stamp = entry.get("timestamp")
        if not stamp or not (since <= stamp < until):
            continue
        if entry.get("type") == "user" and prompted(entry.get("message") or {}):
            if fresh == 0:
                fresh = 1
            else:
                resumes += 1
                if (moment(stamp) - moment(last)).total_seconds() > COLD_SECONDS:
                    cold += 1
        last = stamp
    return fresh, resumes, cold


def stops(path, since, until):
    found = set()
    for line in path.open():
        try:
            entry = json.loads(line)
        except json.JSONDecodeError:
            continue
        stamp = entry.get("timestamp")
        if not stamp or not (since <= stamp < until):
            continue
        content = (entry.get("message") or {}).get("content")
        if entry.get("type") == "assistant" and isinstance(content, list):
            for block in content:
                if block.get("type") == "tool_use" and block.get("name") == "Bash" and STOP.search((block.get("input") or {}).get("command", "")):
                    found.add(block.get("id"))
    return len(found)


def add(rows, model, counts):
    row = rows.setdefault(model, {"requests": 0, **{f: 0 for f in FIELDS}, "usd": 0.0})
    row["requests"] += 1
    for f in FIELDS:
        row[f] += counts[f]
    cost = usd(model, counts)
    row["usd"] = None if cost is None or row["usd"] is None else row["usd"] + cost


def session(path, since, until):
    requests, branches, role, first, last = read(path, since, until)
    if not requests:
        return None
    models = {}
    for model, counts in requests.values():
        add(models, model, counts)
    agents = collections.Counter()
    roles = {}
    for transcript in sorted((path.parent / path.stem / "subagents").glob("*.jsonl")):
        meta = transcript.with_suffix(".meta.json")
        kind = json.loads(meta.read_text()).get("agentType", "agent") if meta.exists() else "agent"
        sub, _, _, _, _ = read(transcript, since, until)
        row = roles.setdefault(kind, {"fresh": 0, "resumes": 0, "cold": 0, "cache_write": 0, "cache_read": 0})
        fresh, resumes, cold = rounds(transcript, since, until)
        row["fresh"] += fresh
        row["resumes"] += resumes
        row["cold"] += cold
        for model, counts in sub.values():
            add(models, model, counts)
            cost = usd(model, counts)
            agents[kind] += cost or 0
            row["cache_write"] += counts["write_5m"] + counts["write_1h"]
            row["cache_read"] += counts["cache_read"]
    branch = branches.most_common(1)[0][0] if branches else ""
    ticket = TICKET.match(branch)
    return {
        "id": path.stem,
        "role": role or "chat",
        "branch": branch,
        "ticket": int(ticket.group(1)) if ticket else None,
        "started": first,
        "ended": last,
        "usd": round(sum(r["usd"] or 0 for r in models.values()), 4),
        "unpriced": sorted(m for m, r in models.items() if r["usd"] is None),
        "by_model": {m: {**r, "usd": None if r["usd"] is None else round(r["usd"], 4)} for m, r in models.items()},
        "subagents_usd": {k: round(v, 4) for k, v in agents.items()},
        "agents": roles,
        "later_rounds": sum(roles.get(k, {}).get("resumes", 0) for k in ("implementer", "test-writer")),
        "no_progress": stops(path, since, until),
    }


def summarise(sessions):
    total = round(sum(s["usd"] for s in sessions), 2)
    roles, models, tickets = collections.Counter(), collections.Counter(), collections.Counter()
    cache_read = all_tokens = 0
    agents, flow = {}, {}
    for s in sessions:
        for kind, row in s["agents"].items():
            into = agents.setdefault(kind, {k: 0 for k in row})
            for k, v in row.items():
                into[k] += v
        if s["ticket"]:
            into = flow.setdefault(s["ticket"], {"later_rounds": 0, "no_progress": 0})
            into["later_rounds"] += s["later_rounds"]
            into["no_progress"] += s["no_progress"]
        roles[s["role"]] += s["usd"]
        if s["ticket"]:
            tickets[s["ticket"]] += s["usd"]
        for m, r in s["by_model"].items():
            models[m] += r["usd"] or 0
            price = PRICES.get(m)
            if price:
                cache_read += r["cache_read"] * price["cache_read"] / 1e6
    round2 = lambda c: {k: round(v, 2) for k, v in c.most_common()}
    return {
        "usd": total,
        "sessions": len(sessions),
        "by_role": round2(roles),
        "by_model": round2(models),
        "by_ticket": round2(tickets),
        "by_agent": agents,
        "by_ticket_flow": flow,
        "cache_read_share": round(cache_read / total, 3) if total else 0,
    }


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--since", required=True)
    parser.add_argument("--until", default="9999")
    parser.add_argument("--projects", default=str(pathlib.Path.home() / ".claude" / "projects"))
    parser.add_argument("--match", default="zeni")
    parser.add_argument("--tickets", default="", help="comma-separated issue numbers; others are dropped")
    parser.add_argument("--data")
    parser.add_argument("--notes")
    parser.add_argument("--html")
    args = parser.parse_args(argv)
    if args.data and pathlib.Path(args.data).exists() and not args.html:
        sys.exit("--data exists; pass --html to render it")
    if args.data and pathlib.Path(args.data).exists():
        data = json.loads(pathlib.Path(args.data).read_text())
    else:
        keep = {int(t) for t in args.tickets.split(",") if t}
        sessions = []
        for folder in sorted(pathlib.Path(args.projects).glob(f"*{args.match}*")):
            for path in sorted(folder.glob("*.jsonl")):
                row = session(path, args.since, args.until)
                if row and (not keep or row["ticket"] in keep):
                    sessions.append(row)
        sessions.sort(key=lambda s: s["started"] or "")
        data = {
            "made": datetime.datetime.now().astimezone().isoformat(timespec="minutes"),
            "since": args.since,
            "until": args.until,
            "tickets": sorted({s["ticket"] for s in sessions if s["ticket"]}),
            "total": summarise(sessions),
            "sessions": sessions,
        }
        if args.data:
            pathlib.Path(args.data).write_text(json.dumps(data, indent=1))
    if args.html:
        notes = json.loads(pathlib.Path(args.notes).read_text()) if args.notes else {}
        template = (pathlib.Path(__file__).resolve().parent.parent / "template.html").read_text()
        blob = json.dumps({"data": data, "notes": notes}).replace("</", "<\\/")
        pathlib.Path(args.html).write_text(template.replace("/*RETRO*/null", blob))
    else:
        print(json.dumps(data["total"], indent=1))


if __name__ == "__main__":
    main()
