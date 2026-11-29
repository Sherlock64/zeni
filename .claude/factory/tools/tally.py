"""Token and tool tally for one Claude Code session, for the Learn station and the digest.

Usage: python3 -I tally.py <session.jsonl>
Reads the session transcript and its subagents/ folder next to it, prints JSON.
Tokens, weighted units and API dollars are also split by model (each request's
message.model, else "unknown"); dollars use the price table in ../models.md.
"""

import collections
import json
import pathlib
import re
import sys

FIELDS = ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens")
# Rough price weights relative to uncached input: 1h cache write 2x, cache read 0.1x, output 5x.
WEIGHTS = {"input_tokens": 1, "cache_creation_input_tokens": 2, "cache_read_input_tokens": 0.1, "output_tokens": 5}


PRICE_COLUMNS = ("input", "output", "cache_read", "cache_write_5m", "cache_write_1h")


def load_prices():
    """{model: {column: dollars per million tokens}} from the Prices table in models.md."""
    text = (pathlib.Path(__file__).resolve().parent.parent / "models.md").read_text()
    rows = re.findall(r"^\| `(claude-[^`]+)` \|(.*)\|$", text, re.M)
    return {model: dict(zip(PRICE_COLUMNS, map(float, cells.split("|")))) for model, cells in rows}


PRICES = load_prices()


def weighted(summary):
    return round(sum(summary[field] * weight for field, weight in WEIGHTS.items()))


def request_usd(model, usage):
    price = PRICES.get(model)
    if price is None:
        return None
    split = usage.get("cache_creation") or {}
    write_5m = split.get("ephemeral_5m_input_tokens", 0)
    # Without the split, count every cache write as 1-hour, which is what Claude Code writes.
    write_1h = split.get("ephemeral_1h_input_tokens", usage.get("cache_creation_input_tokens", 0) - write_5m)
    tokens = {
        "input": usage.get("input_tokens", 0),
        "output": usage.get("output_tokens", 0),
        "cache_read": usage.get("cache_read_input_tokens", 0),
        "cache_write_5m": write_5m,
        "cache_write_1h": write_1h,
    }
    return sum(tokens[column] * price[column] for column in PRICE_COLUMNS) / 1e6


def finish(models):
    for row in models.values():
        row["weighted"] = weighted(row)
        row["usd"] = None if row["usd"] is None else round(row["usd"], 4)
    return models


def by_model(requests):
    """Per-model tokens, weighted units and dollars from (model, usage) pairs."""
    models = {}
    for model, usage in requests:
        row = models.setdefault(model, {"requests": 0, **{field: 0 for field in FIELDS}, "usd": 0.0})
        row["requests"] += 1
        for field in FIELDS:
            row[field] += usage.get(field, 0)
        cost = request_usd(model, usage)
        row["usd"] = None if cost is None else row["usd"] + cost
    return finish(models)


def merge_models(*model_maps):
    merged = {}
    for models in model_maps:
        for model, row in models.items():
            into = merged.setdefault(model, {"requests": 0, **{field: 0 for field in FIELDS}, "weighted": 0, "usd": 0.0})
            for key in ("requests", *FIELDS):
                into[key] += row[key]
            into["usd"] = None if row["usd"] is None else into["usd"] + row["usd"]
    return finish(merged)


def dollars(models):
    """API dollars over the priced models, and the models with no price row."""
    return {
        "usd": round(sum(row["usd"] for row in models.values() if row["usd"] is not None), 4),
        "unpriced": sorted(model for model, row in models.items() if row["usd"] is None),
    }


def tally(path):
    """Usage summed once per API request (a request is logged once per content block), plus tool counts."""
    usage_by_request = {}
    tools = collections.Counter()
    user_prompts = []
    first = last = None
    for line in path.open():
        entry = json.loads(line)
        stamp = entry.get("timestamp")
        if stamp:
            first = first or stamp
            last = stamp
        message = entry.get("message") or {}
        if entry.get("type") == "assistant":
            usage_by_request[entry.get("requestId") or entry.get("uuid")] = (
                message.get("model") or "unknown",
                message.get("usage") or {},
            )
            for block in message.get("content") or []:
                if isinstance(block, dict) and block.get("type") == "tool_use":
                    tools[block["name"]] += 1
        elif entry.get("type") == "user" and not entry.get("isMeta") and isinstance(message.get("content"), str):
            if message["content"].startswith(("<task-notification>", "<bash-input>")):
                continue  # agent notifications and shell echoes, not the user's prompts
            user_prompts.append(message["content"][:300])
    totals = {field: sum(u.get(field, 0) for _, u in usage_by_request.values()) for field in FIELDS}
    models = by_model(usage_by_request.values())
    return {
        "requests": len(usage_by_request),
        **totals,
        "weighted": weighted(totals),
        **dollars(models),
        "by_model": models,
        "tools": dict(tools.most_common()),
        "user_prompts": user_prompts,
        "started": first,
        "ended": last,
    }


def main():
    session = pathlib.Path(sys.argv[1])
    agents = []
    for transcript in sorted((session.parent / session.stem / "subagents").glob("*.jsonl")):
        meta_path = transcript.with_suffix(".meta.json")
        meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
        summary = tally(transcript)
        del summary["user_prompts"]  # the organizer's prompt, already in the main transcript
        agents.append({"type": meta.get("agentType"), "description": meta.get("description"), **summary})
    main_summary = tally(session)
    grand = {field: main_summary[field] + sum(a[field] for a in agents) for field in FIELDS}
    grand["weighted"] = weighted(grand)
    grand["by_model"] = merge_models(main_summary["by_model"], *(a["by_model"] for a in agents))
    grand.update(dollars(grand["by_model"]))
    print(json.dumps({"main": main_summary, "subagents": agents, "total": grand}, indent=1))


if __name__ == "__main__":
    main()
