import hashlib
import hmac
import json
import math
import os
import re
import secrets
import threading
import webbrowser
from datetime import datetime, timedelta

from flask import Flask, jsonify, make_response, render_template, request, session

import investments   # Module 3: investment portfolio tracking
import planning      # Module 4: financial goal planning

APP_NAME = "FinSight"
CURRENCY = "₹"
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_FILE = os.path.join(BASE_DIR, "users.json")
KEY_FILE = os.path.join(BASE_DIR, "secret.key")
RECENT = 4

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$")
NAME_RE = re.compile(r"^[^\W\d_]+(?:[ '\-.]+[^\W\d_]+)*\.?$")
USER_RE = re.compile(r"^[A-Za-z][A-Za-z0-9._]{2,19}$")

BUDGETS = {"Housing": 1500, "Food": 600, "Transport": 250, "Entertainment": 200,
           "Shopping": 400, "Bills & Utilities": 300, "Health": 150,
           "Education": 200, "Travel": 300, "Other": 150}
INCOME_CATS = ["Salary", "Freelance", "Business", "Investments", "Gift", "Other"]
SAVING_CATS = ["General", "Emergency fund", "Investments", "Retirement", "Travel goal"]
CURRENCIES = {"INR": "₹", "USD": "$", "EUR": "€", "GBP": "£", "JPY": "¥",
              "AUD": "A$", "CAD": "C$", "SGD": "S$", "AED": "AED ", "CNY": "¥",
              "CHF": "CHF ", "NZD": "NZ$", "HKD": "HK$", "KRW": "₩", "ZAR": "R",
              "BRL": "R$", "MXN": "MX$", "SEK": "kr ", "SAR": "SAR ", "MYR": "RM",
              "THB": "฿", "IDR": "Rp", "PKR": "Rs ", "BDT": "৳", "LKR": "Rs ",
              "NPR": "Rs ", "QAR": "QAR ", "KWD": "KD "}
CURRENCY_LOCALES = {"INR": "en-IN", "USD": "en-US", "EUR": "de-DE", "GBP": "en-GB",
                    "JPY": "ja-JP", "AUD": "en-AU", "CAD": "en-CA", "SGD": "en-SG",
                    "AED": "en-AE", "CNY": "zh-CN", "CHF": "de-CH", "NZD": "en-NZ",
                    "HKD": "en-HK", "KRW": "ko-KR", "ZAR": "en-ZA", "BRL": "pt-BR",
                    "MXN": "es-MX", "SEK": "sv-SE", "SAR": "ar-SA", "MYR": "ms-MY",
                    "THB": "th-TH", "IDR": "id-ID", "PKR": "en-PK", "BDT": "bn-BD",
                    "LKR": "si-LK", "NPR": "ne-NP", "QAR": "ar-QA", "KWD": "ar-KW"}
ACCENTS = ["violet", "teal", "sunset", "rose", "ocean"]
CAT_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 &'\-]{0,23}$")
MAX_CUSTOM = 20
MAX_GOALS = 12
DEFAULT_PREFS = {"accent": "violet", "alert_pct": 85, "week_start": 0,
                 "grouping": "auto", "privacy": False}
PHONE_RE = re.compile(r"^[0-9+()\-\s]{0,20}$")

CATEGORY_COLOURS = {
    "Housing": "#6366f1",
    "Food": "#f59e0b",
    "Transport": "#2dd4bf",
    "Entertainment": "#ec4899",
    "Shopping": "#a78bfa",
    "Bills & Utilities": "#38bdf8",
    "Health": "#fb7185",
    "Education": "#84cc16",
    "Travel": "#f97316",
    "Other": "#94a3b8",
}

RULES = [
    ("At least 8 characters",        lambda p: len(p) >= 8),
    ("One lowercase letter (a-z)",   lambda p: any(c.islower() for c in p)),
    ("One symbol (e.g. !, #, $)",    lambda p: any(not c.isalnum() for c in p)),
    ("One uppercase letter (A-Z)",   lambda p: any(c.isupper() for c in p)),
    ("One number (0-9)",             lambda p: any(c.isdigit() for c in p)),
]


def check_name(name):
    letters = sum(c.isalpha() for c in name)
    if len(name) > 80 or not NAME_RE.match(name) or letters < 2:
        return ("Not a correct format: Full Name must contain only letters, "
                "spaces, hyphens or apostrophes (no numbers).")
    return None


def check_email(email):
    if len(email) > 254 or ".." in email or not EMAIL_RE.match(email):
        return ("Not a correct format: Email ID must look like "
                "name@example.com.")
    return None


def check_username(username):
    if not USER_RE.match(username):
        return ("Not a correct format: Username must be 3-20 characters, "
                "start with a letter, and use only letters, numbers, "
                "'.' or '_'.")
    return None


def password_ok(password):
    return all(check(password) for _, check in RULES)


def in_this_month(expense):
    date = expense.get("date")
    return not date or date[:7] == datetime.now().strftime("%Y-%m")


def load_secret_key():
    try:
        with open(KEY_FILE, "r", encoding="utf-8") as f:
            key = f.read().strip()
            if key:
                return key
    except OSError:
        pass
    key = secrets.token_hex(32)
    with open(KEY_FILE, "w", encoding="utf-8") as f:
        f.write(key)
    try:
        os.chmod(KEY_FILE, 0o600)
    except OSError:
        pass
    return key


class UserStore:
    ITERATIONS = 200_000

    def __init__(self, path=DATA_FILE):
        self.path = path
        self.lock = threading.RLock()
        self.users = self._load()
        changed = False
        for u in self.users.values():
            for k in ("expenses", "incomes", "savings"):
                for e in u.setdefault(k, []):
                    if "id" not in e:
                        e["id"] = secrets.token_hex(4)
                        changed = True
        if changed:
            self._save()

    def _load(self):
        try:
            with open(self.path, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data if isinstance(data, dict) else {}
        except (OSError, json.JSONDecodeError):
            return {}

    def _save(self):
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.users, f, indent=2)
        os.replace(tmp, self.path)

    @classmethod
    def _hash(cls, password, salt):
        return hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(),
                                   cls.ITERATIONS).hex()

    @staticmethod
    def _legacy_hash(password, salt):
        return hashlib.sha256((salt + password).encode()).hexdigest()

    def get(self, username):
        return self.users.get((username or "").strip().lower())

    def exists(self, username):
        return username.strip().lower() in self.users

    def register(self, full_name, email, username, password):
        with self.lock:
            key = username.strip().lower()
            if key in self.users:
                return False
            salt = secrets.token_hex(8)
            self.users[key] = {
                "full_name": full_name.strip(), "email": email.strip(),
                "username": username.strip(), "salt": salt, "algo": "pbkdf2",
                "password_hash": self._hash(password, salt),
                "expenses": [], "incomes": [], "savings": [], "role": "user", "income_sources": [],
                "financial_preferences": "", "budgets": dict(BUDGETS),
                "custom_categories": [], "goals": [], "investments": [], "prefs": dict(DEFAULT_PREFS),
            }
            self._save()
            return True

    def verify(self, username, password):
        with self.lock:
            user = self.get(username)
            if not user:
                self._hash(password, "0" * 16)
                return None
            if user.get("algo") == "pbkdf2":
                ok = hmac.compare_digest(self._hash(password, user["salt"]),
                                         user["password_hash"])
            else:
                ok = hmac.compare_digest(self._legacy_hash(password, user["salt"]),
                                         user["password_hash"])
                if ok:
                    user["algo"] = "pbkdf2"
                    user["password_hash"] = self._hash(password, user["salt"])
                    self._save()
            return user if ok else None

    def add_expense(self, user, category, amount):
        with self.lock:
            user.setdefault("expenses", []).append(
                {"category": category, "amount": amount,
                 "date": datetime.now().strftime("%Y-%m-%d")})
            self._save()


store = UserStore()
FAILS = {}  # username -> (count, first_fail_time)
LOCK_AFTER, LOCK_SECS = 5, 300


def locked(name):
    n, t = FAILS.get(name, (0, 0))
    if n >= LOCK_AFTER and datetime.now().timestamp() - t < LOCK_SECS:
        return True
    if n >= LOCK_AFTER:
        FAILS.pop(name, None)
    return False

app = Flask(__name__)
app.config.update(
    SECRET_KEY=load_secret_key(),
    MAX_CONTENT_LENGTH=64 * 1024,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    PERMANENT_SESSION_LIFETIME=timedelta(days=30),
)


def spent_by_category(user):
    totals = dict.fromkeys(BUDGETS, 0.0)
    for e in user.get("expenses", []):
        if e.get("category") in totals and in_this_month(e):
            totals[e["category"]] += e.get("amount", 0)
    return {cat: round(v, 2) for cat, v in totals.items()}


def public_user(user):
    portfolio = investments.portfolio_summary(user.get("investments", []))
    expenses = user.get("expenses", [])
    recent = [{"category": e["category"], "amount": e["amount"],
               "date": e.get("date", ""), "note": e.get("note", "")}
              for e in reversed(expenses[-RECENT:])]
    return {
        "full_name": user["full_name"],
        "email": user["email"],
        "username": user["username"],
        "spent": spent_by_category(user),
        "recent": recent,
        "expenses": expenses,
        "budgets": (user.get("budgets") if isinstance(user.get("budgets"), dict) and "monthly" in user.get("budgets", {}) else {"monthly": dict(BUDGETS), "yearly": {k: v * 12 for k, v in BUDGETS.items()}}),
        "incomes": user.get("incomes", []),
        "savings": user.get("savings", []),
        "dob": user.get("dob", ""),
        "phone": user.get("phone", ""),
        "monthly_income": user.get("monthly_income", 0),
        "savings_pct": user.get("savings_pct", 20),
        "currency": user.get("currency", "INR"),
        "role": user.get("role", "user"),
        "income_sources": user.get("income_sources", []),
        "financial_preferences": user.get("financial_preferences", ""),
        "custom_categories": user.get("custom_categories", []),
        "goals": user.get("goals", []),
        "portfolio": portfolio,                                  # Module 3
        "plan": planning.build_plan(user, portfolio["value"]),   # Module 4
        "prefs": {**DEFAULT_PREFS, **(user.get("prefs") or {})},
    }


def current_user():
    return store.get(session.get("u"))


def fail(kind, message, status=400, **extra):
    return jsonify({"ok": False, "kind": kind, "message": message, **extra}), status


def clean(value):
    return value.strip() if isinstance(value, str) else ""


def json_body():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


@app.before_request
def require_json_for_api():
    if request.method == "POST" and request.path.startswith("/api/") \
            and not request.is_json:
        return fail("error", "Invalid request.", 415)


@app.after_request
def security_headers(resp):
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    if request.endpoint != "static":
        resp.headers["Cache-Control"] = "no-store"
    return resp


@app.errorhandler(413)
def too_large(_):
    return fail("error", "Request too large.", 413)


@app.get("/")
def index():
    user = current_user()
    cfg = {
        "appName": APP_NAME,
        "currency": CURRENCY,
        "currencies": CURRENCIES,
        "locales": CURRENCY_LOCALES,
        "accents": ACCENTS,
        "incomeCats": INCOME_CATS,
        "savingCats": SAVING_CATS,
        "assetTypes": investments.ASSET_TYPES,
        "categories": [{"name": n, "budget": b, "colour": CATEGORY_COLOURS[n]}
                       for n, b in BUDGETS.items()],
        "user": public_user(user) if user else None,
    }
    resp = make_response(render_template("index.html", cfg=cfg))
    resp.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self'; "
        "style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; "
        "base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
    return resp


@app.post("/api/login")
def api_login():
    data = json_body()
    username = clean(data.get("username"))
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    requested_role = data.get("role", "user")
    if requested_role not in ("user", "admin"):
        return fail("warning", "Choose a valid sign-in type.")
    if not username or not password:
        return fail("warning", "Please enter both username and password.")
    key = username.lower()
    if locked(key):
        return fail("error", "Too many failed attempts. Try again in 5 minutes.", 429)
    user = None
    if len(username) <= 64 and len(password) <= 1024:
        user = store.verify(username, password)
    if not user:
        n, t = FAILS.get(key, (0, datetime.now().timestamp()))
        FAILS[key] = (n + 1, t)
        return fail("error", "Invalid Username or Password!", 401)
    actual_role = user.get("role", "user")
    if actual_role != requested_role:
        return fail("error", "This account does not have " + requested_role + " access. Choose the correct sign-in type.", 403)
    FAILS.pop(key, None)
    session.clear()
    session["u"] = username.lower()
    session.permanent = data.get("keep") is True
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/logout")
def api_logout():
    session.clear()
    return jsonify(ok=True)


@app.post("/api/register")
def api_register():
    data = json_body()
    name = clean(data.get("full_name"))
    email = clean(data.get("email"))
    username = clean(data.get("username"))
    pw = data.get("password") if isinstance(data.get("password"), str) else ""
    cpw = data.get("confirm") if isinstance(data.get("confirm"), str) else ""

    if not all([name, email, username, pw, cpw]):
        return fail("warning", "All fields are required!")
    for field, value, check in (("full_name", name, check_name),
                                ("email", email, check_email),
                                ("username", username, check_username)):
        error = check(value)
        if error:
            return fail("error", error, field=field, format=True)
    if store.exists(username):
        return fail("error", "Username already exists! Choose another one.",
                    409, field="username")
    if not password_ok(pw) or len(pw) > 128:
        return fail("error", "Password does not meet all the requirements!",
                    field="password")
    if pw != cpw:
        return fail("error", "Passwords do not match!", field="confirm")
    if not store.register(name, email, username, pw):
        return fail("error", "Username already exists! Choose another one.",
                    409, field="username")
    return jsonify(ok=True)


@app.post("/api/expense")
def api_expense():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    data = json_body()
    category = data.get("category")
    try:
        value = float(str(data.get("amount")).strip())
    except ValueError:
        value = float("nan")
    if not math.isfinite(value) or not 0 < round(value, 2) <= 1_000_000_000:
        return fail("error", "Please enter a valid amount!")
    categories = list(BUDGETS) + [c for c in user.get("custom_categories", []) if c not in BUDGETS]
    if category not in categories:
        return fail("error", "Please choose a valid category!")
    date_value = clean(data.get("date")) or datetime.now().strftime("%Y-%m-%d")
    try:
        datetime.strptime(date_value, "%Y-%m-%d")
    except ValueError:
        return fail("error", "Please choose a valid expense date.")
    with store.lock:
        user.setdefault("expenses", []).append({"id": secrets.token_hex(4), "category": category, "amount": round(value, 2), "date": date_value, "note": clean(data.get("note"))[:120]})
        store._save()
    return jsonify(ok=True, user=public_user(user))


def add_entry(kind, cats):
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    data = json_body()
    category = data.get("category")
    try:
        value = float(str(data.get("amount")).strip())
    except ValueError:
        value = float("nan")
    if not math.isfinite(value) or not 0 < round(value, 2) <= 1_000_000_000:
        return fail("error", "Please enter a valid amount!")
    if category not in cats:
        return fail("error", "Please choose a valid category!")
    date_value = clean(data.get("date")) or datetime.now().strftime("%Y-%m-%d")
    try:
        datetime.strptime(date_value, "%Y-%m-%d")
    except ValueError:
        return fail("error", "Please choose a valid date.")
    with store.lock:
        user.setdefault(kind, []).append({"id": secrets.token_hex(4), "category": category,
            "amount": round(value, 2), "date": date_value, "note": clean(data.get("note"))[:120]})
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/income")
def api_income():
    return add_entry("incomes", INCOME_CATS)


@app.post("/api/savings")
def api_savings():
    return add_entry("savings", SAVING_CATS)


@app.post("/api/delete")
def api_delete():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    data = json_body()
    kind, eid = data.get("kind"), data.get("id")
    if kind not in ("expenses", "incomes", "savings") or not isinstance(eid, str):
        return fail("error", "Invalid request.")
    with store.lock:
        before = len(user.get(kind, []))
        user[kind] = [e for e in user.get(kind, []) if e.get("id") != eid]
        if len(user[kind]) == before:
            return fail("error", "Entry not found.", 404)
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/currency")
def api_currency():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    data = json_body()
    currency = data.get("currency", "INR")
    if currency not in CURRENCIES:
        return fail("error", "Unsupported currency.")
    with store.lock:
        user["currency"] = currency
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/profile")
def api_profile():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    data = json_body()
    name, email = clean(data.get("full_name")), clean(data.get("email"))
    if check_name(name) or check_email(email):
        return fail("error", check_name(name) or check_email(email))
    sources = data.get("income_sources", [])
    if not isinstance(sources, list) or len(sources) > 20 or any(not isinstance(x, str) or len(x) > 60 for x in sources):
        return fail("error", "Please provide valid income sources.")
    dob = clean(data.get("dob"))
    if dob:
        try:
            if datetime.strptime(dob, "%Y-%m-%d") > datetime.now():
                raise ValueError
        except ValueError:
            return fail("error", "Please enter a valid date of birth.")
    phone = clean(data.get("phone"))
    if not PHONE_RE.match(phone):
        return fail("error", "Phone number may contain digits, +, ( ), - and spaces only.")
    try:
        monthly = round(float(data.get("monthly_income") or 0), 2)
        pct = int(data.get("savings_pct", user.get("savings_pct", 20)))
    except (TypeError, ValueError):
        return fail("error", "Enter a valid income and savings goal.")
    if not (0 <= monthly <= 1_000_000_000) or not (0 <= pct <= 90):
        return fail("error", "Income or savings goal is out of range.")
    currency = data.get("currency", "INR")
    if currency not in CURRENCIES:
        return fail("error", "Unsupported currency.")
    with store.lock:
        user.update(dob=dob, phone=phone, monthly_income=monthly, savings_pct=pct, currency=currency)
        user["full_name"], user["email"] = name, email
        user["income_sources"] = [x.strip() for x in sources if x.strip()]
        user["financial_preferences"] = clean(data.get("financial_preferences"))[:500]
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/budgets")
def api_budgets():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    data = json_body()
    period = data.get("period")
    values = data.get("budgets")
    if period not in ("monthly", "yearly") or not isinstance(values, dict):
        return fail("error", "Invalid budget details.")
    cleaned = {}
    allowed = set(BUDGETS) | set(user.get("custom_categories", []))
    for category, amount in values.items():
        if category not in allowed:
            return fail("error", "Unknown budget category.")
        try: amount = round(float(amount), 2)
        except (TypeError, ValueError): return fail("error", "Enter valid budget amounts.")
        if not math.isfinite(amount) or amount < 0 or amount > 1_000_000_000:
            return fail("error", "Budget amounts must be between 0 and 1,000,000,000.")
        cleaned[category] = amount
    with store.lock:
        current = user.get("budgets", {})
        if not isinstance(current, dict) or "monthly" not in current:
            current = {"monthly": dict(BUDGETS), "yearly": {k: v * 12 for k, v in BUDGETS.items()}}
        current[period] = {**current.get(period, {}), **cleaned}
        user["budgets"] = current
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/categories")
def api_category_add():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    name = " ".join(clean(json_body().get("name")).split())
    if not CAT_NAME_RE.match(name):
        return fail("error", "Category names use 1-24 letters, numbers, spaces, & or - and must start with a letter or number.")
    customs = user.setdefault("custom_categories", [])
    taken = {c.lower() for c in list(BUDGETS) + customs}
    if name.lower() in taken:
        return fail("error", "That category already exists.", 409)
    if len(customs) >= MAX_CUSTOM:
        return fail("error", "You can add up to %d custom categories." % MAX_CUSTOM)
    with store.lock:
        customs.append(name)
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/categories/delete")
def api_category_delete():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    name = clean(json_body().get("name"))
    customs = user.setdefault("custom_categories", [])
    if name not in customs:
        return fail("error", "Only categories you added can be removed.", 404)
    with store.lock:
        customs.remove(name)
        for e in user.get("expenses", []):
            if e.get("category") == name:
                e["category"] = "Other"
        b = user.get("budgets")
        if isinstance(b, dict):
            for period in ("monthly", "yearly"):
                if isinstance(b.get(period), dict):
                    b[period].pop(name, None)
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/goal")
def api_goal_pct():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    data = json_body()
    try:
        pct = int(data.get("savings_pct"))
        monthly = round(float(data.get("monthly_income") or 0), 2)
    except (TypeError, ValueError):
        return fail("error", "Enter a valid income and savings percentage.")
    if not 0 <= pct <= 90 or not 0 <= monthly <= 1_000_000_000:
        return fail("error", "Income or savings goal is out of range.")
    with store.lock:
        user["savings_pct"], user["monthly_income"] = pct, monthly
        store._save()
    return jsonify(ok=True, user=public_user(user))


def _money(value):
    try:
        v = round(float(str(value).strip()), 2)
    except ValueError:
        return None
    return v if math.isfinite(v) and 0 < v <= 1_000_000_000 else None


def _need_user():
    """Returns (user, None) or (None, error_response)."""
    user = current_user()
    if not user:
        return None, fail("error", "Please sign in again.", 401, auth=False)
    return user, None


def _goal_fields(data):
    """Validate the goal form. Returns (fields, error_response)."""
    name = " ".join(clean(data.get("name")).split())[:40]
    target = _money(data.get("target"))
    deadline = clean(data.get("deadline"))
    term = clean(data.get("term")) or "auto"
    if not name:
        return None, fail("error", "Give your goal a name.")
    if target is None:
        return None, fail("error", "Enter a valid target amount.")
    if deadline:
        try:
            when = datetime.strptime(deadline, "%Y-%m-%d").date()
        except ValueError:
            return None, fail("error", "Choose a valid target date.")
        if when < datetime.now().date():
            return None, fail("error", "The target date must be today or later.")
    if term not in ("auto", "short", "long"):
        return None, fail("error", "Choose short-term, long-term or automatic.")
    return {"name": name, "target": target, "deadline": deadline, "term": term}, None


@app.post("/api/goals/add")
def api_goals_add():
    user, err = _need_user()
    if err:
        return err
    fields, err = _goal_fields(json_body())
    if err:
        return err
    goals = user.setdefault("goals", [])
    if len(goals) >= MAX_GOALS:
        return fail("error", "You can track up to %d goals." % MAX_GOALS)
    with store.lock:
        goals.append({"id": secrets.token_hex(4), **fields, "saved": 0.0, "history": [],
                      "created": datetime.now().strftime("%Y-%m-%d")})
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/goals/update")
def api_goals_update():
    user, err = _need_user()
    if err:
        return err
    data = json_body()
    fields, err = _goal_fields(data)
    if err:
        return err
    for g in user.get("goals", []):
        if g.get("id") == data.get("id"):
            with store.lock:
                g.update(fields)
                store._save()
            return jsonify(ok=True, user=public_user(user))
    return fail("error", "Goal not found.", 404)


@app.post("/api/goals/fund")
def api_goals_fund():
    user, err = _need_user()
    if err:
        return err
    data = json_body()
    amount = _money(data.get("amount"))
    if amount is None:
        return fail("error", "Enter a valid amount.")
    for g in user.get("goals", []):
        if g.get("id") == data.get("id"):
            with store.lock:
                g["saved"] = round(float(g.get("saved", 0)) + amount, 2)
                hist = g.setdefault("history", [])
                hist.append({"date": datetime.now().strftime("%Y-%m-%d"), "amount": amount})
                del hist[:-100]
                store._save()
            return jsonify(ok=True, user=public_user(user))
    return fail("error", "Goal not found.", 404)


@app.post("/api/goals/delete")
def api_goals_delete():
    user, err = _need_user()
    if err:
        return err
    gid = json_body().get("id")
    with store.lock:
        before = len(user.get("goals", []))
        user["goals"] = [g for g in user.get("goals", []) if g.get("id") != gid]
        if len(user["goals"]) == before:
            return fail("error", "Goal not found.", 404)
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/planner/projection")
def api_projection():
    """Re-run the future projection with the user's own assumptions."""
    user, err = _need_user()
    if err:
        return err
    data = json_body()
    try:
        years = int(data.get("years", 10))
        rate = float(data.get("annual_return", 8))
        growth = float(data.get("income_growth", 4))
        monthly = data.get("monthly")
        monthly = None if monthly in (None, "") else float(monthly)
    except (TypeError, ValueError):
        return fail("error", "Enter valid projection assumptions.")
    if not 1 <= years <= planning.MAX_YEARS:
        return fail("error", "Choose between 1 and %d years." % planning.MAX_YEARS)
    if not -10 <= rate <= 30 or not 0 <= growth <= 20:
        return fail("error", "Return must be -10% to 30% and income growth 0% to 20%.")
    if monthly is not None and not (math.isfinite(monthly) and 0 <= monthly <= 1_000_000_000):
        return fail("error", "Monthly saving must be between 0 and 1,000,000,000.")
    portfolio = investments.portfolio_summary(user.get("investments", []))
    plan = planning.build_plan(user, portfolio["value"], years, rate / 100, growth / 100, monthly)
    return jsonify(ok=True, plan=plan)


# ------------------------------------------------------ Module 3: investments
@app.post("/api/investments/add")
def api_inv_add():
    user, err = _need_user()
    if err:
        return err
    holdings = user.setdefault("investments", [])
    if len(holdings) >= investments.MAX_HOLDINGS:
        return fail("error", "You can track up to %d investments." % investments.MAX_HOLDINGS)
    fields, problem = investments.parse_holding(json_body())
    if problem:
        return fail("error", problem)
    with store.lock:
        holdings.append(investments.new_holding(fields))
        store._save()
    return jsonify(ok=True, user=public_user(user))


def _find_holding(user, hid):
    return next((h for h in user.get("investments", []) if h.get("id") == hid), None)


@app.post("/api/investments/update")
def api_inv_update():
    user, err = _need_user()
    if err:
        return err
    data = json_body()
    holding = _find_holding(user, data.get("id"))
    if not holding:
        return fail("error", "Investment not found.", 404)
    fields, problem = investments.parse_holding(data)
    if problem:
        return fail("error", problem)
    with store.lock:
        investments.apply_edit(holding, fields)
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/investments/price")
def api_inv_price():
    user, err = _need_user()
    if err:
        return err
    data = json_body()
    holding = _find_holding(user, data.get("id"))
    if not holding:
        return fail("error", "Investment not found.", 404)
    with store.lock:
        problem = investments.record_price(holding, data.get("price"), clean(data.get("date")))
        if problem:
            return fail("error", problem)
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/investments/delete")
def api_inv_delete():
    user, err = _need_user()
    if err:
        return err
    hid = json_body().get("id")
    with store.lock:
        before = len(user.get("investments", []))
        user["investments"] = [h for h in user.get("investments", []) if h.get("id") != hid]
        if len(user["investments"]) == before:
            return fail("error", "Investment not found.", 404)
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.post("/api/prefs")
def api_prefs():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    data = json_body()
    prefs = {**DEFAULT_PREFS, **(user.get("prefs") or {})}
    if "accent" in data:
        if data["accent"] not in ACCENTS:
            return fail("error", "Unknown colour theme.")
        prefs["accent"] = data["accent"]
    if "alert_pct" in data:
        try:
            v = int(data["alert_pct"])
        except (TypeError, ValueError):
            return fail("error", "Alert level must be a number.")
        if not 50 <= v <= 100:
            return fail("error", "Alert level must be between 50% and 100%.")
        prefs["alert_pct"] = v
    if "week_start" in data:
        if data["week_start"] not in (0, 1):
            return fail("error", "Choose Sunday or Monday.")
        prefs["week_start"] = data["week_start"]
    if "grouping" in data:
        if data["grouping"] not in ("auto", "indian", "intl"):
            return fail("error", "Unknown number format.")
        prefs["grouping"] = data["grouping"]
    if "privacy" in data:
        prefs["privacy"] = data["privacy"] is True
    with store.lock:
        user["prefs"] = prefs
        store._save()
    return jsonify(ok=True, user=public_user(user))


@app.get("/api/report.pdf")
def api_report():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    period = request.args.get("period", "month")
    key = request.args.get("key", "")
    ok = (period == "month" and re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", key)) or \
         (period == "year" and re.fullmatch(r"\d{4}", key))
    if not ok:
        return fail("error", "Choose a valid month or year for the report.")
    try:
        from report import build_report
    except ImportError:
        return fail("error", "PDF reports need the reportlab package. Run: pip install -r requirements.txt", 501)
    cats = list(BUDGETS) + [c for c in user.get("custom_categories", []) if c not in BUDGETS]
    pdf = build_report(user, period, key, cats, BUDGETS)
    resp = make_response(pdf)
    resp.headers["Content-Type"] = "application/pdf"
    resp.headers["Content-Disposition"] = 'attachment; filename="finsight-report-%s.pdf"' % key
    return resp


@app.post("/api/password")
def api_password():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    data = json_body()
    old, new = data.get("old"), data.get("new")
    if not isinstance(old, str) or not isinstance(new, str):
        return fail("error", "Invalid request.")
    if store.verify(user["username"], old) is None:
        return fail("error", "Current password is incorrect!")
    if not password_ok(new) or len(new) > 128:
        return fail("error", "New password does not meet all the requirements!")
    with store.lock:
        user["salt"] = secrets.token_hex(8)
        user["algo"] = "pbkdf2"
        user["password_hash"] = store._hash(new, user["salt"])
        store._save()
    return jsonify(ok=True)


@app.get("/api/admin/users")
def api_admin_users():
    user = current_user()
    if not user:
        return fail("error", "Please sign in again.", 401, auth=False)
    if user.get("role", "user") != "admin":
        return fail("error", "Administrator access is required.", 403)
    with store.lock:
        users = [{"username": u.get("username"), "full_name": u.get("full_name"), "email": u.get("email"), "role": u.get("role", "user")} for u in store.users.values()]
    return jsonify(ok=True, users=users)


if __name__ == "__main__":
    import sys
    if len(sys.argv) == 3 and sys.argv[1] == "--make-admin":
        u = store.get(sys.argv[2])
        if not u:
            sys.exit("No such user: " + sys.argv[2])
        u["role"] = "admin"; store._save()
        sys.exit("%s is now an administrator." % u["username"])
    host, port = "127.0.0.1", 5000
    threading.Timer(1.0, lambda: webbrowser.open(f"http://{host}:{port}")).start()
    app.run(host=host, port=port, debug=False)
