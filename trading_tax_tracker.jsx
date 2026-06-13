import React, { useState, useEffect, useMemo } from "react";

// ─────────────────────────────────────────────────────────────
//  Setaside — trading tax reserve tracker (NC, tax year 2026)
//  Tells an active trader what to sweep into a separate account
//  per withdrawal so the tax bill is always covered, tracks it
//  against the four quarterly estimated-tax deadlines, and warns
//  on possible wash sales when a loss repeats a recent ticker.
//
//  Educational tool. Not tax advice. Estimates only — confirm
//  with a CPA, especially on quarterly estimated payments.
// ─────────────────────────────────────────────────────────────

const FED_BRACKETS = {
  single: [
    { upTo: 11925, rate: 0.10 }, { upTo: 48475, rate: 0.12 },
    { upTo: 103350, rate: 0.22 }, { upTo: 197300, rate: 0.24 },
    { upTo: 250525, rate: 0.32 }, { upTo: 626350, rate: 0.35 },
    { upTo: Infinity, rate: 0.37 },
  ],
  mfj: [
    { upTo: 23850, rate: 0.10 }, { upTo: 96950, rate: 0.12 },
    { upTo: 206700, rate: 0.22 }, { upTo: 394600, rate: 0.24 },
    { upTo: 501050, rate: 0.32 }, { upTo: 751600, rate: 0.35 },
    { upTo: Infinity, rate: 0.37 },
  ],
};

const LTCG_BRACKETS = {
  single: [
    { upTo: 48350, rate: 0.0 }, { upTo: 533400, rate: 0.15 },
    { upTo: Infinity, rate: 0.20 },
  ],
  mfj: [
    { upTo: 96700, rate: 0.0 }, { upTo: 600050, rate: 0.15 },
    { upTo: Infinity, rate: 0.20 },
  ],
};

const NC_RATE = 0.0399;

// Quarterly estimated-tax deadlines map income EARNED in a period
// to a payment due date. Periods are uneven by IRS design.
const QUARTERS = [
  { key: "Q1", label: "Q1", covers: "Jan 1 – Mar 31", due: "Apr 15", startM: 0, endM: 2 },
  { key: "Q2", label: "Q2", covers: "Apr 1 – May 31", due: "Jun 15", startM: 3, endM: 4 },
  { key: "Q3", label: "Q3", covers: "Jun 1 – Aug 31", due: "Sep 15", startM: 5, endM: 7 },
  { key: "Q4", label: "Q4", covers: "Sep 1 – Dec 31", due: "Jan 15", startM: 8, endM: 11 },
];

const WASH_WINDOW_DAYS = 30;

const fmt = (n) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });

function marginalFedRate(otherIncome, filing) {
  for (const b of FED_BRACKETS[filing]) if (otherIncome < b.upTo) return b.rate;
  return 0.37;
}
function ltcgRate(otherIncome, filing) {
  for (const b of LTCG_BRACKETS[filing]) if (otherIncome < b.upTo) return b.rate;
  return 0.2;
}
function quarterOf(dateStr) {
  const m = new Date(dateStr).getMonth();
  return QUARTERS.find((q) => m >= q.startM && m <= q.endM)?.key ?? "Q1";
}

export default function App() {
  const [filing, setFiling] = useState("single");
  const [otherIncome, setOtherIncome] = useState(60000);
  const [holding, setHolding] = useState("short");
  const [trades, setTrades] = useState([]);
  const [paid, setPaid] = useState({ Q1: 0, Q2: 0, Q3: 0, Q4: 0 });
  const [loaded, setLoaded] = useState(false);

  const [amt, setAmt] = useState("");
  const [ticker, setTicker] = useState("");
  const [note, setNote] = useState("");
  const [washWarn, setWashWarn] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const s = await window.storage.get("setaside:settings");
        if (s?.value) {
          const v = JSON.parse(s.value);
          setFiling(v.filing ?? "single");
          setOtherIncome(v.otherIncome ?? 60000);
          setHolding(v.holding ?? "short");
        }
      } catch (e) {}
      try {
        const t = await window.storage.get("setaside:trades");
        if (t?.value) setTrades(JSON.parse(t.value));
      } catch (e) {}
      try {
        const p = await window.storage.get("setaside:paid");
        if (p?.value) setPaid(JSON.parse(p.value));
      } catch (e) {}
      setLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    window.storage.set("setaside:settings", JSON.stringify({ filing, otherIncome, holding })).catch(() => {});
  }, [filing, otherIncome, holding, loaded]);
  useEffect(() => {
    if (!loaded) return;
    window.storage.set("setaside:trades", JSON.stringify(trades)).catch(() => {});
  }, [trades, loaded]);
  useEffect(() => {
    if (!loaded) return;
    window.storage.set("setaside:paid", JSON.stringify(paid)).catch(() => {});
  }, [paid, loaded]);

  const fedRate = holding === "short"
    ? marginalFedRate(otherIncome, filing)
    : ltcgRate(otherIncome, filing);
  const combinedRate = fedRate + NC_RATE;

  const netProfit = useMemo(() => trades.reduce((s, t) => s + t.amount, 0), [trades]);
  const taxableNet = Math.max(0, netProfit);
  const estTax = taxableNet * combinedRate;
  const keepable = netProfit - estTax;

  // Per-quarter: net profit earned that quarter, tax due, paid, remaining.
  const quarterData = useMemo(() => {
    return QUARTERS.map((q) => {
      const qTrades = trades.filter((t) => quarterOf(t.date) === q.key);
      const qNet = qTrades.reduce((s, t) => s + t.amount, 0);
      const qTaxable = Math.max(0, qNet);
      const qDue = qTaxable * combinedRate;
      const qPaid = paid[q.key] || 0;
      return { ...q, net: qNet, due: qDue, paid: qPaid, remaining: qDue - qPaid };
    });
  }, [trades, combinedRate, paid]);

  function checkWash(sign, tk) {
    if (sign > 0 || !tk) return null;
    const norm = tk.trim().toUpperCase();
    const now = Date.now();
    const recent = trades.find(
      (t) =>
        t.ticker &&
        t.ticker.toUpperCase() === norm &&
        (now - new Date(t.date).getTime()) / 86400000 <= WASH_WINDOW_DAYS
    );
    return recent ? norm : null;
  }

  function addTrade(sign) {
    const val = parseFloat(amt);
    if (isNaN(val) || val === 0) return;
    const wash = checkWash(sign, ticker);
    const signed = sign * Math.abs(val);
    setTrades([
      {
        id: Date.now(),
        amount: signed,
        ticker: ticker.trim().toUpperCase(),
        note: note.trim(),
        date: new Date().toISOString(),
        washFlag: !!wash,
      },
      ...trades,
    ]);
    setWashWarn(wash ? wash : null);
    setAmt(""); setTicker(""); setNote("");
  }

  function remove(id) { setTrades(trades.filter((t) => t.id !== id)); }
  function reset() { setTrades([]); }
  function setPaidFor(key, value) {
    setPaid({ ...paid, [key]: parseFloat(value) || 0 });
  }

  const thisQuarterKey = quarterOf(new Date().toISOString());

  return (
    <div className="wrap">
      <style>{css}</style>

      <header className="head">
        <div className="brandrow"><span className="mark">▦</span><h1>Setaside</h1></div>
        <p className="tag">
          What to sweep into your reserve account so the tax bill is always
          covered. North Carolina · tax year 2026.
        </p>
      </header>

      <section className="hero">
        <div className="herolabel">Reserve from your trading account</div>
        <div className="heronum">{fmt(estTax)}</div>
        <div className="herosub">
          on {fmt(taxableNet)} net profit · {(combinedRate * 100).toFixed(2)}% combined rate
        </div>
        <div className="split">
          <div>
            <span className="splitk">Keep after tax</span>
            <span className="splitv pos">{fmt(Math.max(0, keepable))}</span>
          </div>
          <div>
            <span className="splitk">Net P&amp;L</span>
            <span className={"splitv " + (netProfit >= 0 ? "pos" : "neg")}>{fmt(netProfit)}</span>
          </div>
        </div>
      </section>

      <section className="panel">
        <h2>Your situation</h2>
        <div className="grid">
          <label className="field">
            <span>Filing status</span>
            <select value={filing} onChange={(e) => setFiling(e.target.value)}>
              <option value="single">Single</option>
              <option value="mfj">Married filing jointly</option>
            </select>
          </label>
          <label className="field">
            <span>Other annual income</span>
            <input type="number" value={otherIncome}
              onChange={(e) => setOtherIncome(parseFloat(e.target.value) || 0)} />
          </label>
          <label className="field">
            <span>Typical holding period</span>
            <select value={holding} onChange={(e) => setHolding(e.target.value)}>
              <option value="short">Short-term (under 1 yr)</option>
              <option value="long">Long-term (over 1 yr)</option>
            </select>
          </label>
        </div>
        <p className="ratenote">
          Federal {(fedRate * 100).toFixed(0)}%
          {holding === "short" ? " (ordinary, marginal)" : " (long-term)"} + NC{" "}
          {(NC_RATE * 100).toFixed(2)}% = <b>{(combinedRate * 100).toFixed(2)}%</b>
          {holding === "short" && <> — short-term gains are taxed as ordinary income.</>}
        </p>
      </section>

      <section className="panel">
        <h2>Log a result</h2>
        <div className="addrow">
          <input type="number" placeholder="Amount" value={amt}
            onChange={(e) => setAmt(e.target.value)} />
          <input type="text" placeholder="Ticker" value={ticker} maxLength={8}
            onChange={(e) => setTicker(e.target.value)} />
        </div>
        <input className="notefull" type="text" placeholder="Note (optional)" value={note}
          onChange={(e) => setNote(e.target.value)} />
        <div className="btnrow">
          <button className="win" onClick={() => addTrade(1)}>+ Profit</button>
          <button className="loss" onClick={() => addTrade(-1)}>− Loss</button>
        </div>
        {washWarn && (
          <div className="washbox">
            <b>Possible wash sale on {washWarn}.</b> You logged a loss on a ticker
            you traded within the last {WASH_WINDOW_DAYS} days. If you rebuy a
            substantially identical position, this loss may be disallowed for now
            and rolled into the new position's cost basis. Keep the records for
            your CPA.
            <button className="washclose" onClick={() => setWashWarn(null)}>Got it</button>
          </div>
        )}
        <p className="hint">
          Add the ticker so the app can flag possible wash sales. You're taxed on
          the <i>net</i>, so log losses too.
        </p>
      </section>

      <section className="panel">
        <h2>Quarterly estimated taxes</h2>
        <p className="qintro">
          The IRS &amp; NC expect payments four times a year, not one lump in April.
          Below is what's due for profit earned each period vs. what you've set
          aside or paid.
        </p>
        <div className="qlist">
          {quarterData.map((q) => (
            <div className={"qrow" + (q.key === thisQuarterKey ? " qnow" : "")} key={q.key}>
              <div className="qhead">
                <span className="qlabel">{q.label}{q.key === thisQuarterKey ? " · now" : ""}</span>
                <span className="qdue-date">due {q.due === "Jan 15" ? "Jan 15 ’27" : q.due}</span>
              </div>
              <div className="qcovers">{q.covers}</div>
              <div className="qnums">
                <div><span className="qk">Tax due</span><span className="qv">{fmt(q.due)}</span></div>
                <div>
                  <span className="qk">Set aside / paid</span>
                  <input className="qpaid" type="number" value={paid[q.key] || ""}
                    placeholder="0"
                    onChange={(e) => setPaidFor(q.key, e.target.value)} />
                </div>
                <div>
                  <span className="qk">{q.remaining > 0.005 ? "Short by" : "Covered"}</span>
                  <span className={"qv " + (q.remaining > 0.005 ? "neg" : "pos")}>
                    {q.remaining > 0.005 ? fmt(q.remaining) : "✓"}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="ledgerhead">
          <h2>Ledger</h2>
          {trades.length > 0 && <button className="clear" onClick={reset}>Clear all</button>}
        </div>
        {trades.length === 0 ? (
          <p className="empty">No trades logged yet. Add a result above.</p>
        ) : (
          <ul className="ledger">
            {trades.map((t) => (
              <li key={t.id}>
                <span className={"led-amt " + (t.amount >= 0 ? "pos" : "neg")}>
                  {t.amount >= 0 ? "+" : "−"}{fmt(Math.abs(t.amount))}
                </span>
                <span className="led-tk">
                  {t.ticker || "—"}
                  {t.washFlag && <span className="washtag" title="Possible wash sale">⚠</span>}
                </span>
                <span className="led-note">{t.note || ""}</span>
                <span className="led-date">
                  {new Date(t.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </span>
                <button className="del" onClick={() => remove(t.id)}>×</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="foot">
        Estimates only, not tax advice. Short-term rate uses your top marginal
        bracket as a conservative cushion. Wash-sale flags are reminders based on
        ticker + 30 days, not a legal determination — actual rules consider
        "substantially identical" positions including options. Doesn't model the
        3.8% net investment income tax or safe-harbor rules. A CPA should confirm
        your liability and quarterly obligations.
      </footer>
    </div>
  );
}

const css = `
  * { box-sizing: border-box; }
  .wrap {
    --ink: #0f1b14; --paper: #f3f0e7; --card: #fbfaf5; --line: #d9d3c2;
    --green: #1f6b43; --green-bright: #2f9e63; --red: #b1442e; --muted: #6b6657;
    --amber: #8a5a12; --amber-bg: #f7ecd4;
    font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
    background: var(--paper); color: var(--ink);
    max-width: 560px; margin: 0 auto; padding: 22px 18px 40px; min-height: 100vh;
  }
  .head { margin-bottom: 18px; }
  .brandrow { display: flex; align-items: center; gap: 9px; }
  .mark { color: var(--green); font-size: 22px; line-height: 1; }
  h1 { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 21px;
    font-weight: 600; margin: 0; letter-spacing: -0.5px; }
  .tag { color: var(--muted); font-size: 13.5px; margin: 7px 0 0; line-height: 1.45; }

  .hero { background: var(--ink); color: #eef3ec; border-radius: 16px;
    padding: 22px 22px 18px; margin-bottom: 16px; }
  .herolabel { font-family: ui-monospace, monospace; font-size: 11px;
    text-transform: uppercase; letter-spacing: 1.4px; color: #8fb39c; }
  .heronum { font-size: 46px; font-weight: 700; letter-spacing: -1.5px;
    margin: 4px 0 2px; font-variant-numeric: tabular-nums; }
  .herosub { font-size: 13px; color: #a9bdb0; }
  .split { display: flex; gap: 16px; margin-top: 16px;
    border-top: 1px solid #29382f; padding-top: 14px; }
  .split > div { display: flex; flex-direction: column; gap: 2px; }
  .splitk { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #8fb39c; }
  .splitv { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .pos { color: var(--green-bright); }
  .neg { color: #e07a63; }

  .panel { background: var(--card); border: 1px solid var(--line);
    border-radius: 14px; padding: 16px 16px 18px; margin-bottom: 14px; }
  h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 1.3px;
    color: var(--muted); margin: 0 0 12px; font-weight: 600; }
  .grid { display: flex; flex-direction: column; gap: 11px; }
  .field { display: flex; flex-direction: column; gap: 5px; }
  .field > span { font-size: 12.5px; color: var(--muted); }
  input, select { font-size: 15px; padding: 9px 11px; border: 1px solid var(--line);
    border-radius: 9px; background: #fff; color: var(--ink); width: 100%; font-family: inherit; }
  input:focus, select:focus { outline: 2px solid var(--green-bright); border-color: transparent; }
  .ratenote { font-size: 12.5px; color: var(--muted); line-height: 1.5;
    margin: 13px 0 0; padding-top: 12px; border-top: 1px solid var(--line); }

  .addrow { display: flex; gap: 8px; margin-bottom: 8px; }
  .addrow input:first-child { flex: 1; }
  .addrow input:last-child { flex: 0 0 34%; text-transform: uppercase; }
  .notefull { margin-bottom: 10px; }
  .btnrow { display: flex; gap: 8px; }
  .win, .loss { flex: 1; padding: 11px; border: none; border-radius: 9px;
    font-size: 14.5px; font-weight: 600; cursor: pointer; color: #fff; font-family: inherit; }
  .win { background: var(--green); }
  .loss { background: var(--red); }
  .win:active, .loss:active { transform: translateY(1px); }
  .hint { font-size: 12px; color: var(--muted); margin: 10px 0 0; line-height: 1.45; }

  .washbox { background: var(--amber-bg); border: 1px solid #e3cfaa; border-radius: 10px;
    padding: 12px 13px; margin-top: 12px; font-size: 12.8px; line-height: 1.5; color: #4a3a12; }
  .washbox b { color: var(--amber); }
  .washclose { display: block; margin-top: 9px; background: var(--amber); color: #fff;
    border: none; border-radius: 7px; padding: 6px 12px; font-size: 12px;
    cursor: pointer; font-family: inherit; }

  .qintro { font-size: 12.5px; color: var(--muted); line-height: 1.5; margin: 0 0 14px; }
  .qlist { display: flex; flex-direction: column; gap: 10px; }
  .qrow { border: 1px solid var(--line); border-radius: 11px; padding: 12px 13px; background: #fff; }
  .qnow { border-color: var(--green-bright); box-shadow: 0 0 0 1px var(--green-bright); }
  .qhead { display: flex; justify-content: space-between; align-items: baseline; }
  .qlabel { font-weight: 600; font-size: 14px; }
  .qdue-date { font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .qcovers { font-size: 11.5px; color: var(--muted); margin-top: 1px; }
  .qnums { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-top: 11px; }
  .qnums > div { display: flex; flex-direction: column; gap: 4px; }
  .qk { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.6px; color: var(--muted); }
  .qv { font-size: 14.5px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .qpaid { padding: 5px 7px; font-size: 13.5px; }

  .ledgerhead { display: flex; justify-content: space-between; align-items: center; }
  .clear { background: none; border: none; color: var(--red); font-size: 12px;
    cursor: pointer; font-family: inherit; padding: 0; }
  .empty { color: var(--muted); font-size: 13.5px; margin: 2px 0 0; }
  .ledger { list-style: none; margin: 0; padding: 0; }
  .ledger li { display: grid; grid-template-columns: auto auto 1fr auto auto;
    gap: 9px; align-items: center; padding: 9px 0; border-bottom: 1px solid var(--line); }
  .ledger li:last-child { border-bottom: none; }
  .led-amt { font-weight: 600; font-variant-numeric: tabular-nums; font-size: 14px; }
  .led-tk { font-size: 12px; font-weight: 600; color: var(--muted);
    font-family: ui-monospace, monospace; display: flex; align-items: center; gap: 3px; }
  .washtag { color: var(--amber); font-size: 12px; }
  .led-note { font-size: 12.5px; color: var(--ink); overflow: hidden;
    text-overflow: ellipsis; white-space: nowrap; }
  .led-date { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .del { background: none; border: none; color: var(--muted); font-size: 18px;
    cursor: pointer; line-height: 1; padding: 0 2px; }
  .del:hover { color: var(--red); }

  .foot { font-size: 11.5px; color: var(--muted); line-height: 1.5; margin-top: 18px; padding: 0 2px; }
`;
