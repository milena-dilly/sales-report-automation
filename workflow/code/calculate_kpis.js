// n8n Code node: "Calculate weekly KPIs"
// Input: inventory rows (from "Parse inventory").
// Orders come from the "Parse orders" node.
// Output: one item with this week's KPIs, comparisons, stock alerts and an alert flag.

const orders = $('Parse orders').all().map(i => i.json);
const inventory = $input.all().map(i => i.json);

const num = v => Number(v) || 0;
const day = s => new Date(String(s).slice(0, 10) + 'T00:00:00Z');
const iso = d => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

// Report on the last complete Monday-Sunday week in the data.
// In production, swap maxDate for the run date.
const maxDate = orders.reduce((m, o) => (day(o.order_date) > m ? day(o.order_date) : m), new Date(0));
const dow = (maxDate.getUTCDay() + 6) % 7; // Monday = 0
let weekEnd = dow === 6 ? maxDate : addDays(maxDate, -(dow + 1));
const weekStart = addDays(weekEnd, -6);

function window(start, end) {
  return orders.filter(o => { const d = day(o.order_date); return d >= start && d <= end; });
}
function totals(rows) {
  const gross = rows.reduce((s, o) => s + num(o.gross_revenue), 0);
  const net = rows.reduce((s, o) => s + num(o.net_revenue), 0);
  const margin = rows.reduce((s, o) => s + num(o.gross_margin), 0);
  return {
    orders: rows.length,
    net_revenue: net,
    gross_margin: margin,
    margin_pct: net ? (margin / net) * 100 : 0,
    discount_pct: gross ? (1 - net / gross) * 100 : 0,
    aov: rows.length ? net / rows.length : 0,
    customers: new Set(rows.map(o => o.customer_id)).size,
  };
}
function groupBy(rows, key) {
  const g = {};
  for (const o of rows) (g[o[key]] = g[o[key]] || []).push(o);
  return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, totals(v)]));
}

const cur = window(weekStart, weekEnd);
const prev = window(addDays(weekStart, -7), addDays(weekEnd, -7));
const last4 = window(addDays(weekStart, -28), addDays(weekStart, -1));

const now = totals(cur);
const before = totals(prev);
const avg4 = totals(last4);
const avg4Revenue = avg4.net_revenue / 4;

const pct = (a, b) => (b ? ((a - b) / b) * 100 : 0);
const change = {
  revenue_vs_prev_pct: pct(now.net_revenue, before.net_revenue),
  revenue_vs_4wk_avg_pct: pct(now.net_revenue, avg4Revenue),
  margin_vs_prev_pp: now.margin_pct - before.margin_pct,
  orders_vs_prev_pct: pct(now.orders, before.orders),
  aov_vs_prev_pct: pct(now.aov, before.aov),
};

const segNow = groupBy(cur, 'segment');
const segPrev = groupBy(prev, 'segment');
const segments = Object.entries(segNow)
  .map(([name, t]) => ({
    name, ...t,
    revenue_vs_prev_pct: pct(t.net_revenue, segPrev[name]?.net_revenue || 0),
  }))
  .sort((a, b) => b.net_revenue - a.net_revenue);

const channels = Object.entries(groupBy(cur, 'channel'))
  .map(([name, t]) => ({ name, ...t, share_pct: now.net_revenue ? (t.net_revenue / now.net_revenue) * 100 : 0 }))
  .sort((a, b) => b.net_revenue - a.net_revenue);

// Stock: latest snapshot only
const lastSnap = inventory.reduce((m, r) => (r.snapshot_month > m ? r.snapshot_month : m), '');
const snap = inventory.filter(r => r.snapshot_month === lastSnap);
const stockoutA = snap
  .filter(r => r.stock_status === 'Stockout risk' && r.abc_class === 'A')
  .sort((a, b) => num(a.days_of_cover) - num(b.days_of_cover));
const overstock = snap.filter(r => r.stock_status === 'Overstock');
const overstockValue = overstock.reduce((s, r) => s + num(r.stock_value), 0);
const stockValue = snap.reduce((s, r) => s + num(r.stock_value), 0);

// Alert rules (tunable)
const reasons = [];
if (change.revenue_vs_prev_pct <= -10) reasons.push(`Revenue down ${Math.abs(change.revenue_vs_prev_pct).toFixed(1)}% vs last week`);
if (change.margin_vs_prev_pp <= -1.5) reasons.push(`Gross margin down ${Math.abs(change.margin_vs_prev_pp).toFixed(1)} pp vs last week`);
if (stockoutA.length >= 5) reasons.push(`${stockoutA.length} A-class products at stockout risk`);

return [{
  json: {
    week_start: iso(weekStart),
    week_end: iso(weekEnd),
    kpis: now,
    previous_week: before,
    change,
    segments,
    channels,
    stock: {
      snapshot_month: String(lastSnap).slice(0, 7),
      stock_value: stockValue,
      overstock_value: overstockValue,
      overstock_share_pct: stockValue ? (overstockValue / stockValue) * 100 : 0,
      stockout_risk_a: stockoutA.slice(0, 8).map(r => ({
        product_id: r.product_id, subcategory: r.subcategory, on_hand_qty: num(r.on_hand_qty),
        days_of_cover: num(r.days_of_cover),
      })),
      stockout_risk_a_count: stockoutA.length,
    },
    needs_attention: reasons.length > 0,
    alert_reasons: reasons,
  },
}];
