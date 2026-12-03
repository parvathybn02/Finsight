import calendar
import math
from datetime import date, datetime, timedelta

SHORT_TERM_MONTHS = 36           
DAYS_PER_MONTH = 30.4375
NEEDS = {"Housing", "Bills & Utilities", "Health", "Transport", "Education", "Food"}
TRIM_PCT = 0.10                  
MAX_YEARS = 40


def _d(text):
    try:
        return datetime.strptime(text, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


def _months_ago(today, n):
    y, m = today.year, today.month - n
    while m <= 0:
        m += 12
        y -= 1
    return "%04d-%02d" % (y, m)


def add_months(day, n):
    y, m = divmod(day.month - 1 + n, 12)
    y, m = day.year + y, m + 1
    return date(y, m, min(day.day, calendar.monthrange(y, m)[1]))


def _sum(entries, month=None, category=None):
    total = 0.0
    for e in entries or []:
        if month and (e.get("date") or "")[:7] != month:
            continue
        if category is not None and e.get("category") != category:
            continue
        total += float(e.get("amount") or 0)
    return total


def goal_term(goal, today):
    if goal.get("term") in ("short", "long"):
        return goal["term"]
    deadline = _d(goal.get("deadline"))
    if deadline and (deadline - today).days <= SHORT_TERM_MONTHS * DAYS_PER_MONTH:
        return "short"
    return "long"


def goal_progress(goal, today):
    target = float(goal.get("target") or 0)
    saved = float(goal.get("saved") or 0)
    remaining = max(target - saved, 0.0)
    pct = min(saved / target, 1.0) * 100 if target > 0 else 0.0
    deadline = _d(goal.get("deadline"))
    created = _d(goal.get("created")) or today
    months_left = required = None
    if deadline:
        days_left = (deadline - today).days
        months_left = max(math.ceil(days_left / DAYS_PER_MONTH), 0) if days_left > 0 else 0
        required = remaining / months_left if months_left else remaining

    if saved >= target > 0:
        status = "done"
    elif not deadline:
        status = "no_date"
    elif deadline < today:
        status = "overdue"
    else:
        total = (deadline - created).days
        expected = min(max((today - created).days / total, 0), 1) if total > 0 else 1
        status = "on_track" if pct / 100 >= expected * 0.9 else "behind"

    history = goal.get("history") or []
    return {"id": goal.get("id"), "name": goal.get("name"), "target": round(target, 2),
            "saved": round(saved, 2), "remaining": round(remaining, 2), "pct": round(pct, 1),
            "deadline": goal.get("deadline") or "", "created": goal.get("created") or "",
            "term": goal_term(goal, today), "term_set": goal.get("term") in ("short", "long"),
            "status": status, "months_left": months_left,
            "required_monthly": round(required, 2) if required is not None else None,
            "last_added": history[-1] if history else None,
            "projected_date": None, "projected_months": None, "late_months": None}


# ---------------------------------------------------------------- capacity
def capacity(user, today):
    """Average monthly income / spending / saving over the last 3 full months
    that have data (falls back to the current month)."""
    incomes, expenses, savings = (user.get("incomes", []), user.get("expenses", []), user.get("savings", []))
    has = lambda m: any((e.get("date") or "")[:7] == m for e in incomes + expenses + savings)
    months = [m for m in (_months_ago(today, i) for i in (1, 2, 3)) if has(m)]
    basis = "last %d full month%s" % (len(months), "" if len(months) == 1 else "s")
    if not months:
        current = today.strftime("%Y-%m")
        months = [current] if has(current) else []
        basis = "this month so far" if months else "no activity yet"
    n = len(months) or 1
    income = sum(_sum(incomes, m) for m in months) / n
    spent = sum(_sum(expenses, m) for m in months) / n
    saved = sum(_sum(savings, m) for m in months) / n
    declared = float(user.get("monthly_income") or 0)
    if income <= 0 and declared > 0:
        income, basis = declared, basis + " (income from Profile)"
    by_cat = {}
    for m in months:
        for e in expenses:
            if (e.get("date") or "")[:7] == m:
                by_cat[e.get("category")] = by_cat.get(e.get("category"), 0.0) + float(e.get("amount") or 0)
    by_cat = {k: v / n for k, v in by_cat.items()}
    return {"income": round(income, 2), "spent": round(spent, 2), "saved": round(saved, 2),
            "free": round(income - spent, 2), "months": months, "basis": basis,
            "by_category": {k: round(v, 2) for k, v in by_cat.items()}}


# ------------------------------------------------------------ recommendations
def recommendations(user, cap, goals, portfolio_value, today):
    recs = []

    def add(rid, level, title, text, **values):
        recs.append({"id": rid, "level": level, "title": title, "text": text,
                     "values": {k: round(v, 2) for k, v in values.items()}})

    income, spent, saved = cap["income"], cap["spent"], cap["saved"]
    pct = float(user.get("savings_pct", 20) or 0)
    target_amt = income * pct / 100
    active = [g for g in goals if g["status"] != "done"]

    if income <= 0:
        add("data", "info", "Add your income",
            "Record this month's income (or set a monthly income in Profile) and FinSight can "
            "turn your goals into a monthly saving plan.")
    else:
        # 1. savings rate vs the user's own target
        if target_amt > 0 and saved + 0.5 < target_amt:
            add("rate", "warn", "Close your savings gap",
                "You save about {saved} a month against your {pct}% target of {target}. Setting aside "
                "{gap} more each month gets you there.",
                saved=saved, target=target_amt, gap=target_amt - saved, pct=pct)
        elif target_amt > 0:
            add("rate", "good", "Savings target met",
                "You are saving about {saved} a month, ahead of your {pct}% target ({target}).",
                saved=saved, target=target_amt, pct=pct)

        # 2. do the goals fit inside what is actually free each month?
        required = sum(g["required_monthly"] or 0 for g in active if g["status"] not in ("overdue",))
        free = max(cap["free"], 0)
        if required > 0:
            if required > free:
                add("fit", "warn", "Goals need more than you free up",
                    "Your goals need {need} a month, but you free up about {free} after spending. "
                    "Push a deadline back, lower a target, or trim spending to close the {gap} gap.",
                    need=required, free=free, gap=required - free)
            else:
                add("fit", "good", "Goals fit your budget",
                    "Your goals need {need} a month and you free up about {free} after spending, so they "
                    "are affordable if you move that money into savings.", need=required, free=free)
        overdue = [g["name"] for g in active if g["status"] == "overdue"]
        if overdue:
            add("overdue", "warn", "Goals past their date",
                "%s %s past the target date. Set a new date so FinSight can plan the monthly amount."
                % (", ".join(overdue[:3]), "is" if len(overdue) == 1 else "are"))
        behind = [g for g in active if g["status"] == "behind"]
        if behind:
            worst = max(behind, key=lambda g: g["required_monthly"] or 0)
            add("behind", "warn", "Catch up on %s" % worst["name"],
                "%s is behind schedule. Add {need} a month to still finish by the target date."
                % worst["name"], need=worst["required_monthly"] or 0)

        # 3. 50/30/20 check
        needs = sum(v for k, v in cap["by_category"].items() if k in NEEDS)
        wants = sum(v for k, v in cap["by_category"].items() if k not in NEEDS)
        if spent > 0:
            n_pct, w_pct, s_pct = needs / income * 100, wants / income * 100, saved / income * 100
            level = "warn" if w_pct > 30 or s_pct < 10 else "good"
            add("rule", level, "50 / 30 / 20 check",
                "Needs take {needs_pct}% of income, wants {wants_pct}% and savings {save_pct}%. A common "
                "guide is 50 / 30 / 20." + (" Wants are above the 30% guide." if w_pct > 30 else ""),
                needs_pct=n_pct, wants_pct=w_pct, save_pct=s_pct)

        # 4. where to trim
        wants_cat = sorted(((k, v) for k, v in cap["by_category"].items() if k not in NEEDS and v > 0),
                           key=lambda kv: -kv[1])[:2]
        if wants_cat:
            freed = sum(v for _, v in wants_cat) * TRIM_PCT
            names = " and ".join(k for k, _ in wants_cat)
            add("trim", "info", "Easy places to trim",
                "Cutting %s by 10%% would free about {freed} a month, or {yearly} a year, for your goals."
                % names, freed=freed, yearly=freed * 12)

    # 5. emergency fund
    if cap["spent"] > 0:
        minimum, ideal = cap["spent"] * 3, cap["spent"] * 6
        have = _sum(user.get("savings", []), category="Emergency fund") + sum(
            g["saved"] for g in goals if "emergency" in (g["name"] or "").lower())
        if have < minimum:
            add("emergency", "warn", "Build an emergency fund",
                "Aim to keep 3-6 months of spending ({minimum} to {ideal}) in reserve. You have {have} "
                "earmarked so far.", minimum=minimum, ideal=ideal, have=have)
        else:
            add("emergency", "good", "Emergency fund in place",
                "You have {have} set aside, covering at least 3 months of spending.", have=have)

    # 6. link to investing
    long_goals = [g for g in active if g["term"] == "long"]
    if long_goals and portfolio_value <= 0:
        add("invest", "info", "Put long-term goals to work",
            "%s runs over 3 years or more. Money invested for that long usually grows faster than cash. "
            "Track what you invest in the Investments tab." % long_goals[0]["name"])
    elif long_goals and portfolio_value > 0:
        add("invest", "good", "Investments back your long-term goals",
            "Your portfolio of {value} counts toward the growth in your projection below.",
            value=portfolio_value)

    order = {"warn": 0, "info": 1, "good": 2}
    recs.sort(key=lambda r: order[r["level"]])
    return recs


# -------------------------------------------------------------- projections
def project(start, monthly, years, annual_return, income_growth):
    """Month-by-month compounding. Contributions step up once a year by
    income_growth. Returns low / base / high balance series."""
    years = max(1, min(int(years), MAX_YEARS))

    def run(rate):
        rate = max(rate, -0.9)
        m_rate = (1 + rate) ** (1 / 12) - 1
        bal, put, contrib = start, start, monthly
        balances, contributed = [round(bal, 2)], [round(put, 2)]
        for _ in range(years):
            for _ in range(12):
                bal = bal * (1 + m_rate) + contrib
                put += contrib
            contrib *= 1 + income_growth
            balances.append(round(bal, 2))
            contributed.append(round(put, 2))
        return balances, contributed

    base, put = run(annual_return)
    low, _ = run(annual_return - 0.03)
    high, _ = run(annual_return + 0.03)
    return {"years": years, "start": round(start, 2), "monthly": round(monthly, 2),
            "annual_return": round(annual_return * 100, 2), "income_growth": round(income_growth * 100, 2),
            "base": base, "low": low, "high": high, "contributed": put,
            "final": base[-1], "final_low": low[-1], "final_high": high[-1],
            "growth": round(base[-1] - put[-1], 2)}


def project_goals(goals, monthly, today):
    """Estimate when each unfinished goal completes if `monthly` is split in
    proportion to what each one needs. (Ignores investment growth.)"""
    active = [g for g in goals if g["status"] != "done" and g["remaining"] > 0]
    def weight(g):                       # how urgently each goal wants money
        if g["status"] == "overdue":
            return g["remaining"] / 12   # treat as "due within a year"
        if g["required_monthly"]:
            return g["required_monthly"]
        return g["remaining"] / 60       # no date: assume a 5-year horizon

    weights = [weight(g) for g in active]
    total = sum(weights)
    for g, w in zip(active, weights):
        share = monthly * w / total if total > 0 else 0
        if share <= 0:
            continue
        months = math.ceil(g["remaining"] / share)
        if months > 1200:
            continue
        g["projected_months"] = months
        g["projected_date"] = add_months(today, months).isoformat()
        g["share"] = round(share, 2)
        if g["months_left"] is not None and g["status"] != "overdue":
            g["late_months"] = months - g["months_left"]


def build_plan(user, portfolio_value=0.0, years=10, annual_return=0.08, income_growth=0.04,
               monthly=None, today=None):
    today = today or date.today()
    goals = [goal_progress(g, today) for g in user.get("goals", []) if isinstance(g, dict)]
    cap = capacity(user, today)
    pct = float(user.get("savings_pct", 20) or 0)
    if monthly is None:
        monthly = cap["saved"] if cap["saved"] > 0 else max(cap["income"] * pct / 100, 0)
    project_goals(goals, monthly, today)
    active = [g for g in goals if g["status"] != "done"]
    start = _sum(user.get("savings", [])) + float(portfolio_value or 0)
    totals = {"count": len(goals), "active": len(active),
              "done": len(goals) - len(active),
              "short": sum(1 for g in active if g["term"] == "short"),
              "long": sum(1 for g in active if g["term"] == "long"),
              "target": round(sum(g["target"] for g in active), 2),
              "saved": round(sum(g["saved"] for g in active), 2),
              "required_monthly": round(sum(g["required_monthly"] or 0 for g in active
                                            if g["status"] != "overdue"), 2)}
    return {"capacity": cap, "goals": goals, "totals": totals,
            "recommendations": recommendations(user, cap, goals, float(portfolio_value or 0), today),
            "projection": project(start, monthly, years, annual_return, income_growth),
            "start_breakdown": {"savings": round(_sum(user.get("savings", [])), 2),
                                "investments": round(float(portfolio_value or 0), 2)},
            "defaults": {"years": years, "annual_return": annual_return * 100,
                         "income_growth": income_growth * 100, "monthly": round(monthly, 2)}}
