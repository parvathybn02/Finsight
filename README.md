# FinSight · Finance Management

A Flask-based finance dashboard with user authentication, profile preferences, expense tracking, monthly/yearly budgets, spending charts, and trend monitoring.

## Project structure

```text
finance_web_app/
├── app.py
├── requirements.txt
├── README.md
├── templates/
│   ├── index.html       # Shared application shell
│   ├── login.html       # Login screen
│   ├── signup.html      # Registration screen
│   └── dashboard.html  # Dashboard and finance features
└── static/
    ├── style.css       # All application styling
    └── script.js       # Frontend behavior and API calls
```

The three screen templates are included by `index.html`. They remain in the same page so the existing screen navigation and JavaScript behavior continue to work. This separates the HTML without changing the app into unrelated page loads.

## Run

1. Install dependencies: `pip install -r requirements.txt`
2. Start the application: `python app.py`
3. Open `http://127.0.0.1:5000` in your browser.

User data and the generated secret key are stored locally in `users.json` and `secret.key` after the first run. Keep these files private.

## Admin access
Role-based access is enforced on the server. To promote a registered user to administrator:
`python app.py --make-admin <username>` (admins see a Users panel on the dashboard).


## FinSight v4 additions

- Animated landing page before authentication, with separate Get started and Sign in actions.
- User/Admin sign-in selector. The server verifies the account's actual stored role; selecting Admin does not grant administrator access.
- Currency picker inside transaction entry. It updates the account-wide display currency and the amount label. It changes the currency symbol/number locale only; it does not perform foreign-exchange conversion of previously entered amounts.
- Redesigned income streams and savings journey cards, including a goal progress ring.
- Monthly financial pulse: daily expense average, savings rate, and net cash flow.

## Create an administrator account

For security, public registration always creates a normal user. To create an administrator:

1. Start the app normally with `python app.py` and register the account you want to use as administrator.
2. Stop the server.
3. In the project folder, run `python app.py --make-admin your_username` (replace `your_username` with the registered username).
4. Start the app again with `python app.py`.
5. On the login page, select **Admin** and sign in with that account's username and password.

The Admin selector only selects the requested sign-in role. The backend checks the stored role on the account before creating a session.

## Currency behavior

Choose the preferred currency in Profile or from the currency selector in an Add Income / Add Expense / Add Savings sheet. The selected currency is used throughout the account for display. This version does not apply live exchange rates or convert existing amounts, so use one consistent currency for all entries in an account.


## FinSight v8

- **Sidebar dashboard.** Overview, Transactions, Budgets, Savings, Categories and Profile now live in a left sidebar with Quick add buttons. The Overview opens with an "income ribbon" showing how the month's income splits into spent, saved and left to use.
- **Calendar moved** from the bottom of the dashboard to the Transactions page, next to a searchable, filterable list of all entries.
- **Custom categories** (up to 20) appear in expense entry, budgets, charts and the spending mix. Removing one moves its expenses to Other.
- **Savings page.** The savings-goal slider moved out of Profile. It now sits with the milestone route, plus named goals (target, optional date, add money) and savings history.
- **More currencies and preferences.** 28 currencies, and Profile > Preferences adds colour theme, alert level, week start, number style (1,00,000 or 100,000) and a Hide amounts switch (also in the top bar).
- **PDF report.** Click **PDF report** in the top bar to download a report for the selected month or the whole year (totals, spending by category, budgets, income, goals, all entries). Needs `reportlab` (included in requirements.txt: `pip install -r requirements.txt`). Amounts in the PDF use the currency code, e.g. INR 12,000.00.
- **Categories** are added and removed from Budgets > Budget planning, and can also be added from the Add expense sheet (+ New category).
- **Landing page** keeps the animated F core, orbiting ribbons and floating cards, with an interactive month demo and feature tiles below.
- **Rebuilt landing page** with an interactive month demo, feature tiles and a currency strip.

Currency still changes the symbol and number style only; amounts are not converted.

## FinSight v9 - Investments and Goal planner

**Module 3 - Investment portfolio tracking (`Investments` tab)**
- Track stocks, mutual funds, ETFs, bonds and other holdings (units, buy price/date, notes). Edit, remove, and use **Update price** to record a new price.
- Performance: value vs amount invested, total return, per-holding return, annualised return (XIRR), price-history chart.
- Asset allocation donut by type, per-holding weight.
- Risk: volatility (from your price updates, blended with typical values when history is short), concentration, 1-month loss estimate (95%), risk score and plain-language diversification tips.
- Prices are entered manually; there is no live market feed.

**Module 4 - Financial goal planning (`Goal planner` tab)**
- Short-term (3 years or less) and long-term goals, with status (on track / behind / overdue / reached), progress, money still needed and the monthly saving required.
- Savings recommendations from your real data: savings gap, do goals fit your free cash, emergency fund, 50/30/20 check, where to trim.
- Future projection with adjustable years, return, yearly rise in saving and monthly amount; cautious / expected / optimistic range and a year-by-year table. These are estimates, not advice.
- The old "Things I'm saving for" card on the Savings page moved here.

New files: `investments.py`, `planning.py`, `static/modules.js`, `templates/investments.html`, `templates/planner.html`.
