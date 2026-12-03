"""PDF financial report for FinSight (uses reportlab)."""
import io
from datetime import datetime

from reportlab.graphics import renderPDF  # noqa: F401  (ensures graphics backend is present)
from reportlab.graphics.charts.piecharts import Pie
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (Paragraph, SimpleDocTemplate, Spacer, Table,
                                TableStyle, KeepTogether)

INK = colors.HexColor("#17193a")
MUTED = colors.HexColor("#6b7194")
LINE = colors.HexColor("#dfe2f0")
ACCENT = colors.HexColor("#6c5ce7")
JADE = colors.HexColor("#1fae8b")
GOLD = colors.HexColor("#e08a1c")
ORCHID = colors.HexColor("#7d5cf0")
RED = colors.HexColor("#d6455d")
PALETTE = ["#6366f1", "#f59e0b", "#2dd4bf", "#ec4899", "#a78bfa", "#38bdf8", "#fb7185",
           "#84cc16", "#f97316", "#94a3b8", "#f472b6", "#22d3ee", "#facc15", "#c084fc"]
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
          "September", "October", "November", "December"]


def _safe(text):
    """Built-in PDF fonts are Latin-1 only; replace anything else."""
    return str(text or "").encode("latin-1", "replace").decode("latin-1")


def _esc(text):
    return _safe(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _group(n, indian):
    s = f"{abs(n):.2f}"
    whole, frac = s.split(".")
    if indian and len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        whole = ",".join(parts + [tail])
    else:
        whole = f"{int(whole):,}"
    return whole + "." + frac


def build_report(user, period, key, all_categories, default_budgets):
    """period: 'month' (key YYYY-MM) or 'year' (key YYYY). Returns PDF bytes."""
    code = user.get("currency", "INR")
    prefs = user.get("prefs") or {}
    indian = prefs.get("grouping") == "indian" or (prefs.get("grouping", "auto") == "auto" and code == "INR")

    def money(v):
        return ("-" if v < 0 else "") + code + " " + _group(v, indian)

    def inside(e):
        return (e.get("date") or "")[:len(key)] == key

    exp = [e for e in user.get("expenses", []) if inside(e)]
    inc = [e for e in user.get("incomes", []) if inside(e)]
    sav = [e for e in user.get("savings", []) if inside(e)]
    t_inc = sum(e["amount"] for e in inc)
    t_exp = sum(e["amount"] for e in exp)
    t_sav = sum(e["amount"] for e in sav)
    left = t_inc - t_exp - t_sav
    label = (MONTHS[int(key[5:7]) - 1] + " " + key[:4]) if period == "month" else key

    ss = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=ss["Title"], fontName="Helvetica-Bold", fontSize=24, leading=28,
                        textColor=INK, alignment=0, spaceAfter=2)
    sub = ParagraphStyle("sub", parent=ss["Normal"], fontName="Helvetica", fontSize=10, textColor=MUTED)
    h2 = ParagraphStyle("h2", parent=ss["Heading2"], fontName="Helvetica-Bold", fontSize=13, textColor=INK,
                        spaceBefore=16, spaceAfter=6)
    small = ParagraphStyle("small", parent=ss["Normal"], fontName="Helvetica", fontSize=8.5, textColor=MUTED)
    cell = ParagraphStyle("cell", parent=ss["Normal"], fontName="Helvetica", fontSize=9, textColor=INK, leading=11)

    def table(rows, widths, head=True, right_cols=(), extra=None):
        t = Table(rows, colWidths=widths, repeatRows=1 if head else 0)
        style = [("FONT", (0, 0), (-1, -1), "Helvetica", 9), ("TEXTCOLOR", (0, 0), (-1, -1), INK),
                 ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE), ("TOPPADDING", (0, 0), (-1, -1), 5),
                 ("BOTTOMPADDING", (0, 0), (-1, -1), 5), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]
        if head:
            style += [("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8.5), ("TEXTCOLOR", (0, 0), (-1, 0), MUTED),
                      ("LINEBELOW", (0, 0), (-1, 0), 0.8, INK)]
        for c in right_cols:
            style.append(("ALIGN", (c, 0), (c, -1), "RIGHT"))
        t.setStyle(TableStyle(style + (extra or [])))
        return t

    story = [Paragraph("FinSight financial report", h1),
             Paragraph(_esc(f"{user.get('full_name', '')} · {label} · Generated "
                             f"{datetime.now().strftime('%d %b %Y')} · Currency {code}"), sub), Spacer(1, 10)]

    # summary tiles
    tiles = [("Income", money(t_inc), JADE), ("Spent", money(t_exp), GOLD),
             ("Saved", money(t_sav), ORCHID), ("Left to use", money(left), JADE if left >= 0 else RED)]
    tile_cells = [[Paragraph(f'<font size="8" color="#6b7194">{n}</font><br/><font size="13" color="{c.hexval().replace("0x", "#")}"><b>{_esc(v)}</b></font>', cell)
                   for n, v, c in tiles]]
    tt = Table(tile_cells, colWidths=[(A4[0] - 40 * mm) / 4] * 4)
    tt.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.6, LINE), ("INNERGRID", (0, 0), (-1, -1), 0.6, LINE),
                            ("TOPPADDING", (0, 0), (-1, -1), 9), ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
                            ("LEFTPADDING", (0, 0), (-1, -1), 10)]))
    story.append(tt)
    rate = (t_sav / t_inc * 100) if t_inc > 0 else 0
    pct = int(user.get("savings_pct", 20))
    base_inc = float(user.get("monthly_income") or 0) or (t_inc if period == "month" else t_inc / 12)
    goal = base_inc * pct / 100 * (1 if period == "month" else 12)
    goal_line = (f"Savings rate {rate:.0f}% of income. Goal: {pct}% of income = {money(goal)}; "
                 f"saved {money(t_sav)} ({min(t_sav / goal * 100, 999):.0f}%).") if goal > 0 else f"Savings rate {rate:.0f}% of income."
    story += [Spacer(1, 6), Paragraph(_esc(goal_line), small)]

    # spending by category + pie
    by_cat = {}
    for e in exp:
        by_cat[e["category"]] = by_cat.get(e["category"], 0) + e["amount"]
    ranked = sorted(by_cat.items(), key=lambda x: -x[1])
    story.append(Paragraph("Spending by category", h2))
    if ranked:
        rows = [["Category", "Amount", "Share"]] + [[_safe(k), money(v), f"{v / t_exp * 100:.0f}%"] for k, v in ranked]
        d = Drawing(150, 130)
        p = Pie()
        p.x, p.y, p.width, p.height = 10, 5, 120, 120
        p.data = [v for _, v in ranked]
        p.labels = None
        p.slices.strokeWidth = 0.5
        p.slices.strokeColor = colors.white
        for i in range(len(ranked)):
            p.slices[i].fillColor = colors.HexColor(PALETTE[i % len(PALETTE)])
        d.add(p)
        layout = Table([[table(rows, [60 * mm, 38 * mm, 20 * mm], right_cols=(1, 2)), d]],
                       colWidths=[122 * mm, 48 * mm])
        layout.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
        story.append(layout)
    else:
        story.append(Paragraph("No expenses recorded for this period.", small))

    # budget vs actual
    budgets = user.get("budgets") if isinstance(user.get("budgets"), dict) and "monthly" in user.get("budgets", {}) else \
        {"monthly": dict(default_budgets), "yearly": {k: v * 12 for k, v in default_budgets.items()}}
    bud = budgets["monthly" if period == "month" else "yearly"]
    rows, extra = [["Category", "Budget", "Spent", "Used"]], []
    for name in all_categories:
        cap = float(bud.get(name, default_budgets.get(name, 0)) or 0)
        used = by_cat.get(name, 0)
        if cap <= 0 and used <= 0:
            continue
        pc = (used / cap * 100) if cap else 0
        rows.append([_safe(name), money(cap) if cap else "No limit", money(used), f"{pc:.0f}%" if cap else "-"])
        if cap and used > cap:
            extra.append(("TEXTCOLOR", (3, len(rows) - 1), (3, len(rows) - 1), RED))
            extra.append(("FONT", (3, len(rows) - 1), (3, len(rows) - 1), "Helvetica-Bold", 9))
    if len(rows) > 1:
        story.append(KeepTogether([Paragraph("Budget vs actual", h2),
                  table(rows, [62 * mm, 42 * mm, 42 * mm, 24 * mm], right_cols=(1, 2, 3), extra=extra)]))

    # income sources
    by_src = {}
    for e in inc:
        by_src[e["category"]] = by_src.get(e["category"], 0) + e["amount"]
    if by_src:
        rows = [["Income source", "Amount"]] + [[_safe(k), money(v)] for k, v in sorted(by_src.items(), key=lambda x: -x[1])]
        story.append(KeepTogether([Paragraph("Income by source", h2), table(rows, [110 * mm, 60 * mm], right_cols=(1,))]))

    # year view: month by month
    if period == "year":
        rows = [["Month", "Income", "Spent", "Saved", "Left"]]
        for m in range(1, 13):
            k = f"{key}-{m:02d}"
            a = sum(e["amount"] for e in inc if e["date"].startswith(k))
            b = sum(e["amount"] for e in exp if e["date"].startswith(k))
            c = sum(e["amount"] for e in sav if e["date"].startswith(k))
            rows.append([MONTHS[m - 1], money(a), money(b), money(c), money(a - b - c)])
        story.append(KeepTogether([Paragraph("Month by month", h2),
                  table(rows, [34 * mm, 34 * mm, 34 * mm, 34 * mm, 34 * mm], right_cols=(1, 2, 3, 4))]))

    # goals
    goals = user.get("goals", [])
    if goals:
        rows = [["Goal", "Saved", "Target", "Progress", "Target date"]]
        for g in goals:
            rows.append([_safe(g["name"]), money(g["saved"]), money(g["target"]),
                         f"{min(g['saved'] / g['target'] * 100, 100):.0f}%" if g["target"] else "-", g.get("deadline") or "-"])
        story.append(KeepTogether([Paragraph("Savings goals", h2),
                  table(rows, [48 * mm, 34 * mm, 34 * mm, 22 * mm, 32 * mm], right_cols=(1, 2, 3))]))

    # transactions
    entries = ([("Income", e) for e in inc] + [("Expense", e) for e in exp] + [("Savings", e) for e in sav])
    entries.sort(key=lambda x: (x[1].get("date", ""), x[1].get("id", "")))
    story.append(Paragraph("All entries", h2))
    if entries:
        rows = [["Date", "Type", "Category", "Note", "Amount"]]
        for kind, e in entries[:400]:
            sign = "+" if kind == "Income" else "-" if kind == "Expense" else ""
            rows.append([e.get("date", ""), kind, _safe(e["category"]), Paragraph(_esc(e.get("note", "")), cell),
                         sign + money(e["amount"])])
        story.append(table(rows, [24 * mm, 20 * mm, 38 * mm, 54 * mm, 34 * mm], right_cols=(4,)))
        if len(entries) > 400:
            story.append(Paragraph(f"Showing the first 400 of {len(entries)} entries. Use Export CSV for the full list.", small))
    else:
        story.append(Paragraph("No entries for this period.", small))

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(MUTED)
        canvas.drawString(20 * mm, 10 * mm, "FinSight - personal finance report")
        canvas.drawRightString(A4[0] - 20 * mm, 10 * mm, f"Page {doc.page}")
        canvas.setStrokeColor(ACCENT)
        canvas.setLineWidth(2)
        canvas.line(20 * mm, A4[1] - 12 * mm, 40 * mm, A4[1] - 12 * mm)
        canvas.restoreState()

    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=18 * mm,
                      bottomMargin=18 * mm, title="FinSight report " + label, author="FinSight").build(
        story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()
