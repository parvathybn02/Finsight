"""Module 3 - Investment portfolio tracking.

Pure calculation / validation code (no Flask here) so it is easy to test.

A holding is stored inside the user record (users.json) under "investments":

    {"id": "a1b2c3d4", "type": "Stocks", "name": "Infosys", "symbol": "INFY",
     "quantity": 10, "buy_price": 1500.0, "buy_date": "2026-01-15",
     "current_price": 1620.0, "note": "",
     "history": [{"date": "2026-01-15", "price": 1500.0, "buy": true},
                 {"date": "2026-06-01", "price": 1620.0}]}

Prices are entered by the user (no live market feed is used), so every
price update is kept in "history". That history drives the performance
chart and the volatility estimate.
"""
import math
import re
import secrets
from datetime import date, datetime

ASSET_TYPES = ["Stocks", "Mutual Funds", "ETFs", "Bonds", "Other"]
ASSET_COLOURS = {"Stocks": "#8b7bff", "Mutual Funds": "#34d3a8", "ETFs": "#38bdf8",
                 "Bonds": "#ffb23e", "Other": "#94a3b8"}

# Typical annual volatility, used when a holding has too little price history.
EST_VOL = {"Stocks": 0.22, "Mutual Funds": 0.14, "ETFs": 0.16, "Bonds": 0.05, "Other": 0.18}
CORRELATION = 0.5        # assumed correlation between any two different holdings
MIN_RETURNS = 5          # price moves needed before history is trusted fully
STALE_DAYS = 30          # warn when a price has not been updated this long
MAX_HOLDINGS = 100
MAX_HISTORY = 400
MAX_TIMELINE = 48

NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 .,&'()/\-]{0,39}$")
SYMBOL_RE = re.compile(r"^[A-Za-z0-9.\-:&]{0,15}$")


# --------------------------------------------------------------- validation
def _number(value, high):
    try:
        v = float(str(value).strip())
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) and 0 < v <= high else None


def _past_date(text):
    try:
        d = datetime.strptime(str(text), "%Y-%m-%d").date()
    except ValueError:
        return None
    return d if d <= date.today() else None


def parse_holding(data):
    """Validate the add / edit form. Returns (fields, error_message)."""
    kind = data.get("type")
    if kind not in ASSET_TYPES:
        return None, "Choose a valid investment type."
    name = " ".join(str(data.get("name") or "").split())
    if not NAME_RE.match(name):
        return None, "Give the investment a name (1-40 letters, numbers or . , & ' ( ) / -)."
    symbol = str(data.get("symbol") or "").strip().upper()
    if not SYMBOL_RE.match(symbol):
        return None, "Symbol / code may use letters, numbers and . - : & only (max 15)."
    quantity = _number(data.get("quantity"), 1e12)
    if quantity is None:
        return None, "Enter a valid quantity (units / shares)."
    buy_price = _number(data.get("buy_price"), 1e9)
    if buy_price is None:
        return None, "Enter a valid buy price per unit."
    buy_date = _past_date(data.get("buy_date"))
    if buy_date is None:
        return None, "Choose a valid purchase date (not in the future)."
    fields = {"type": kind, "name": name, "symbol": symbol,
              "quantity": round(quantity, 6), "buy_price": round(buy_price, 4),
              "buy_date": buy_date.isoformat(),
              "note": str(data.get("note") or "").strip()[:120]}
    current = data.get("current_price")
    if current not in (None, ""):
        current = _number(current, 1e9)
        if current is None:
            return None, "Enter a valid current price."
        fields["current_price"] = round(current, 4)
    return fields, None


def _sorted_history(history):
    history.sort(key=lambda p: p["date"])
    del history[:-MAX_HISTORY]
    return history


def new_holding(fields):
    history = [{"date": fields["buy_date"], "price": fields["buy_price"], "buy": True}]
    current = fields.get("current_price", fields["buy_price"])
    today = date.today().isoformat()
    if "current_price" in fields and fields["buy_date"] != today:
        history.append({"date": today, "price": current})
    holding = {"id": secrets.token_hex(4), **{k: v for k, v in fields.items() if k != "current_price"},
               "current_price": current, "history": _sorted_history(history)}
    return holding


def apply_edit(holding, fields):
    """Update the descriptive fields; keep the price history consistent."""
    for key in ("type", "name", "symbol", "quantity", "buy_price", "buy_date", "note"):
        holding[key] = fields[key]
    history = [p for p in holding.get("history", []) if not p.get("buy")]
    history = [p for p in history if p["date"] > holding["buy_date"]]
    history.append({"date": holding["buy_date"], "price": holding["buy_price"], "buy": True})
    holding["history"] = _sorted_history(history)
    holding["current_price"] = holding["history"][-1]["price"]


def record_price(holding, price, when):
    """Add a price observation. Returns an error message or None."""
    price = _number(price, 1e9)
    if price is None:
        return "Enter a valid price."
    day = _past_date(when or date.today().isoformat())
    if day is None:
        return "Choose a valid price date (not in the future)."
    if day.isoformat() < holding["buy_date"]:
        return "The price date cannot be before the purchase date."
    history = [p for p in holding.get("history", []) if p["date"] != day.isoformat()]
    history.append({"date": day.isoformat(), "price": round(price, 4)})
    holding["history"] = _sorted_history(history)
    holding["current_price"] = holding["history"][-1]["price"]
    return None


# ------------------------------------------------------------------- maths
def _d(text):
    return datetime.strptime(text, "%Y-%m-%d").date()


def xirr(flows):
    """Annualised money-weighted return for [(date, amount), ...] or None."""
    flows = [(d, a) for d, a in flows if a]
    if len(flows) < 2 or not (any(a < 0 for _, a in flows) and any(a > 0 for _, a in flows)):
        return None
    t0 = min(d for d, _ in flows)

    def npv(rate):
        return sum(a / (1 + rate) ** ((d - t0).days / 365.0) for d, a in flows)

    lo, hi = -0.99, 10.0
    f_lo, f_hi = npv(lo), npv(hi)
    if f_lo * f_hi > 0:
        return None
    for _ in range(120):
        mid = (lo + hi) / 2
        f_mid = npv(mid)
        if f_lo * f_mid <= 0:
            hi = mid
        else:
            lo, f_lo = mid, f_mid
    return (lo + hi) / 2


def price_on(history, day):
    """Latest known price on or before day (ISO string) or None."""
    found = None
    for point in history:
        if point["date"] <= day:
            found = point["price"]
        else:
            break
    return found


def _volatility(history, kind):
    """Annualised volatility: (value, source) where source is history|blended|estimate."""
    estimate = EST_VOL.get(kind, 0.18)
    sq, span, n = 0.0, 0, 0
    for a, b in zip(history, history[1:]):
        days = (_d(b["date"]) - _d(a["date"])).days
        if days <= 0 or a["price"] <= 0 or b["price"] <= 0:
            continue
        sq += math.log(b["price"] / a["price"]) ** 2
        span += days
        n += 1
    if n < 2 or span < 7:
        return estimate, "estimate"
    observed = math.sqrt(sq / (span / 365.0))
    observed = min(max(observed, 0.01), 1.5)
    if n >= MIN_RETURNS:
        return observed, "history"
    w = n / MIN_RETURNS
    return w * observed + (1 - w) * estimate, "blended"


def _max_drawdown(history):
    peak, worst = 0.0, 0.0
    for point in history:
        peak = max(peak, point["price"])
        if peak > 0:
            worst = min(worst, point["price"] / peak - 1)
    return worst


def _timeline(holdings, today):
    days = {today.isoformat()}
    for h in holdings:
        days.update(p["date"] for p in h["history"])
    days = sorted(days)
    if len(days) > MAX_TIMELINE:                      # thin out, always keep the ends
        step = (len(days) - 1) / (MAX_TIMELINE - 1)
        days = sorted({days[round(i * step)] for i in range(MAX_TIMELINE)} | {days[-1]})
    points = []
    for day in days:
        value = invested = 0.0
        for h in holdings:
            if h["buy_date"] <= day:
                price = price_on(h["history"], day)
                if price is not None:
                    value += h["quantity"] * price
                    invested += h["quantity"] * h["buy_price"]
        points.append({"date": day, "value": round(value, 2), "invested": round(invested, 2)})
    return points


def _risk_level(score):
    return "Low" if score < 30 else "Moderate" if score < 55 else "High"


def portfolio_summary(raw_holdings, today=None):
    """Everything the Investments page needs, in one dict."""
    today = today or date.today()
    holdings = []
    for h in raw_holdings or []:
        try:
            holdings.append({**h, "quantity": float(h["quantity"]), "buy_price": float(h["buy_price"]),
                             "current_price": float(h["current_price"]),
                             "history": sorted(h.get("history") or
                                               [{"date": h["buy_date"], "price": float(h["buy_price"])}],
                                               key=lambda p: p["date"])})
        except (KeyError, TypeError, ValueError):
            continue                                   # skip malformed rows
    invested = sum(h["quantity"] * h["buy_price"] for h in holdings)
    value = sum(h["quantity"] * h["current_price"] for h in holdings)
    out = {"count": len(holdings), "invested": round(invested, 2), "value": round(value, 2),
           "gain": round(value - invested, 2),
           "gain_pct": round((value / invested - 1) * 100, 2) if invested else 0.0,
           "xirr": None, "holdings": [], "allocation": [], "timeline": [], "insights": [],
           "risk": None, "types": ASSET_TYPES, "colours": ASSET_COLOURS}
    if not holdings:
        return out

    rows, flows = [], []
    for h in holdings:
        cost, now = h["quantity"] * h["buy_price"], h["quantity"] * h["current_price"]
        held = max((today - _d(h["buy_date"])).days, 0)
        cagr = ((now / cost) ** (365.0 / held) - 1) * 100 if held >= 30 and cost > 0 and now > 0 else None
        last = h["history"][-1]["date"]
        vol, source = _volatility(h["history"], h["type"])
        rows.append({
            "id": h["id"], "type": h["type"], "name": h["name"], "symbol": h.get("symbol", ""),
            "quantity": h["quantity"], "buy_price": h["buy_price"], "buy_date": h["buy_date"],
            "current_price": h["current_price"], "note": h.get("note", ""),
            "price_date": last, "stale": (today - _d(last)).days > STALE_DAYS,
            "invested": round(cost, 2), "value": round(now, 2), "gain": round(now - cost, 2),
            "gain_pct": round((now / cost - 1) * 100, 2) if cost else 0.0,
            "annualised": round(cagr, 2) if cagr is not None else None,
            "weight": round(now / value * 100, 2) if value else 0.0,
            "volatility": round(vol * 100, 2), "vol_source": source,
            "drawdown": round(_max_drawdown(h["history"]) * 100, 2),
            "prices": len(h["history"]),
        })
        flows.append((_d(h["buy_date"]), -cost))
    flows.append((today, value))
    first = min(d for d, _ in flows)
    if (today - first).days >= 30:
        rate = xirr(flows)
        out["xirr"] = round(rate * 100, 2) if rate is not None else None
    rows.sort(key=lambda r: -r["value"])
    out["holdings"] = rows

    # allocation by asset type
    by_type = {}
    for r in rows:
        by_type[r["type"]] = by_type.get(r["type"], 0.0) + r["value"]
    out["allocation"] = [{"type": t, "value": round(v, 2), "pct": round(v / value * 100, 2) if value else 0.0,
                          "colour": ASSET_COLOURS.get(t, "#94a3b8")}
                         for t, v in sorted(by_type.items(), key=lambda kv: -kv[1])]
    out["timeline"] = _timeline(holdings, today)

    # risk
    weights = [r["value"] / value if value else 0 for r in rows]
    sigmas = [r["volatility"] / 100 for r in rows]
    own = sum((w * s) ** 2 for w, s in zip(weights, sigmas))
    cross = sum(w * s for w, s in zip(weights, sigmas)) ** 2
    port_vol = math.sqrt(max((1 - CORRELATION) * own + CORRELATION * cross, 0))
    hhi = sum(w * w for w in weights)
    vol_part = min(port_vol / 0.30, 1) * 60
    conc_part = min(max((hhi - 0.10) / 0.60, 0), 1) * 40
    score = round(vol_part + conc_part)
    top = max(rows, key=lambda r: r["value"])
    out["risk"] = {
        "score": score, "level": _risk_level(score),
        "volatility": round(port_vol * 100, 2),
        "var95": round(1.645 * port_vol * math.sqrt(1 / 12) * value, 2),
        "hhi": round(hhi, 3), "largest": round(top["weight"], 2), "largest_name": top["name"],
        "effective_holdings": round(1 / hhi, 1) if hhi else 0,
        "worst_drawdown": min(r["drawdown"] for r in rows),
    }
    out["insights"] = _insights(rows, out["allocation"], out["risk"])
    return out


def _insights(rows, allocation, risk):
    tips = []
    if risk["largest"] > 40 and len(rows) > 1:
        tips.append(("warn", "%s is %.0f%% of your portfolio. A single bad result there would move your whole "
                             "portfolio; consider trimming it or adding other holdings." % (risk["largest_name"], risk["largest"])))
    if len(rows) < 5:
        tips.append(("info", "You hold %d investment%s. Spreading money across 5 or more holdings lowers "
                             "the damage any one of them can do." % (len(rows), "" if len(rows) == 1 else "s")))
    top_type = allocation[0]
    if top_type["pct"] > 70 and len(allocation) > 1:
        tips.append(("warn", "%s make up %.0f%% of the portfolio. Mixing in other asset types balances risk."
                     % (top_type["type"], top_type["pct"])))
    elif len(allocation) == 1:
        tips.append(("info", "Everything is in %s. Adding a different asset type (for example bonds or an index "
                             "fund) diversifies the portfolio." % top_type["type"]))
    bonds = next((a["pct"] for a in allocation if a["type"] == "Bonds"), 0)
    stocks = sum(a["pct"] for a in allocation if a["type"] in ("Stocks", "ETFs", "Mutual Funds"))
    if bonds < 5 and stocks > 80:
        tips.append(("info", "There is almost no bond exposure, so little cushion if markets fall."))
    if len(rows) > 1:
        best, worst = max(rows, key=lambda r: r["gain_pct"]), min(rows, key=lambda r: r["gain_pct"])
        if best["gain_pct"] > 0:
            tips.append(("good", "Best performer: %s at %+.1f%%." % (best["name"], best["gain_pct"])))
        if worst["gain_pct"] < 0:
            tips.append(("warn", "Weakest holding: %s at %+.1f%%." % (worst["name"], worst["gain_pct"])))
    stale = [r["name"] for r in rows if r["stale"]]
    if stale:
        tips.append(("info", "Prices are over %d days old for %s. Update them so returns stay accurate."
                     % (STALE_DAYS, ", ".join(stale[:3]) + ("..." if len(stale) > 3 else ""))))
    if risk["level"] == "Low" and not tips:
        tips.append(("good", "Your portfolio looks well spread."))
    return [{"level": lv, "text": tx} for lv, tx in tips]
