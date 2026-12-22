// n8n Code node: "Write insights & build email"
// Turns the KPI object into plain-English insights, an HTML email and a short Slack message.

const r = $input.first().json;
const k = r.kpis, c = r.change, s = r.stock;

const brl = v => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const sign = v => (v >= 0 ? '+' : '') + v.toFixed(1);
const arrow = v => (v >= 0 ? '▲' : '▼');
const color = (v, goodUp = true) => ((v >= 0) === goodUp ? '#15803D' : '#B91C1C');

// ---- Insights (rule-based, so every sentence is traceable to a number) ----
const insights = [];
insights.push(
  `Net revenue was ${brl(k.net_revenue)}, ${sign(c.revenue_vs_prev_pct)}% vs last week and ` +
  `${sign(c.revenue_vs_4wk_avg_pct)}% vs the 4-week average.`
);
insights.push(
  `Gross margin ${c.margin_vs_prev_pp >= 0 ? 'improved' : 'fell'} to ${k.margin_pct.toFixed(1)}% ` +
  `(${sign(c.margin_vs_prev_pp)} pp), with an average discount of ${k.discount_pct.toFixed(1)}%.`
);
// Rank segments by absolute R$ change, so a tiny segment with a big % swing does not dominate
const prevRev = x => x.revenue_vs_prev_pct > -100 ? x.net_revenue / (1 + x.revenue_vs_prev_pct / 100) : 0;
const movers = r.segments
  .map(x => ({ ...x, delta: x.net_revenue - prevRev(x) }))
  .sort((a, b) => a.delta - b.delta);
if (movers.length > 1) {
  const worst = movers[0], best = movers[movers.length - 1];
  insights.push(
    `${best.name} drove the biggest gain (${best.delta >= 0 ? '+' : '-'}${brl(Math.abs(best.delta))}, ${sign(best.revenue_vs_prev_pct)}%); ` +
    `${worst.name} had the biggest drop (${worst.delta >= 0 ? '+' : '-'}${brl(Math.abs(worst.delta))}, ${sign(worst.revenue_vs_prev_pct)}%).`
  );
}
const lowMargin = [...r.segments].sort((a, b) => a.margin_pct - b.margin_pct)[0];
if (lowMargin && lowMargin.discount_pct > k.discount_pct + 2) {
  insights.push(
    `${lowMargin.name} has the lowest margin (${lowMargin.margin_pct.toFixed(1)}%) and the deepest discounts ` +
    `(${lowMargin.discount_pct.toFixed(1)}%). Worth reviewing its discount policy.`
  );
}
if (s.stockout_risk_a_count > 0) {
  insights.push(`${s.stockout_risk_a_count} A-class product${s.stockout_risk_a_count > 1 ? 's are' : ' is'} at stockout risk. Reorder list below.`);
}
insights.push(`${s.overstock_share_pct.toFixed(0)}% of stock value (${brl(s.overstock_value)}) is overstock.`);

// ---- HTML email ----
const card = (label, value, delta, goodUp = true, unit = '%') => `
  <td style="padding:6px;width:25%">
    <div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;padding:14px;text-align:center">
      <div style="font-size:12px;color:#64748B;text-transform:uppercase;letter-spacing:.04em">${label}</div>
      <div style="font-size:22px;font-weight:700;color:#0F172A;margin:6px 0">${value}</div>
      <div style="font-size:12px;color:${color(delta, goodUp)}">${arrow(delta)} ${sign(delta)}${unit} vs last week</div>
    </div>
  </td>`;

const segRows = r.segments.map(x => `
  <tr>
    <td style="padding:6px 8px;border-bottom:1px solid #F1F5F9">${x.name}</td>
    <td style="padding:6px 8px;border-bottom:1px solid #F1F5F9;text-align:right">${brl(x.net_revenue)}</td>
    <td style="padding:6px 8px;border-bottom:1px solid #F1F5F9;text-align:right;color:${color(x.revenue_vs_prev_pct)}">${sign(x.revenue_vs_prev_pct)}%</td>
    <td style="padding:6px 8px;border-bottom:1px solid #F1F5F9;text-align:right">${x.margin_pct.toFixed(1)}%</td>
    <td style="padding:6px 8px;border-bottom:1px solid #F1F5F9;text-align:right">${x.discount_pct.toFixed(1)}%</td>
  </tr>`).join('');

const stockRows = s.stockout_risk_a.map(x => `
  <tr>
    <td style="padding:6px 8px;border-bottom:1px solid #F1F5F9">${x.product_id}</td>
    <td style="padding:6px 8px;border-bottom:1px solid #F1F5F9">${x.subcategory}</td>
    <td style="padding:6px 8px;border-bottom:1px solid #F1F5F9;text-align:right">${x.on_hand_qty}</td>
    <td style="padding:6px 8px;border-bottom:1px solid #F1F5F9;text-align:right;color:#B91C1C">${x.days_of_cover.toFixed(0)} days</td>
  </tr>`).join('');

const alertBox = r.needs_attention ? `
  <div style="background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;border-radius:10px;padding:12px 14px;margin:0 6px 14px">
    <strong>Needs attention:</strong> ${r.alert_reasons.join(' · ')}
  </div>` : '';

const th = 'padding:6px 8px;text-align:left;font-size:12px;color:#64748B;border-bottom:1px solid #E2E8F0';
const html = `<!DOCTYPE html><html><body style="margin:0;background:#EEF2F7;font-family:Arial,Helvetica,sans-serif;color:#0F172A">
<div style="max-width:760px;margin:0 auto;padding:24px">
  <div style="padding:0 6px 14px">
    <div style="font-size:24px;font-weight:700;color:#0F172A">Weekly Sales Report</div>
    <div style="font-size:14px;color:#64748B">${r.week_start} to ${r.week_end} · generated automatically by n8n · synthetic data</div>
  </div>
  ${alertBox}
  <table style="width:100%;border-collapse:collapse"><tr>
    ${card('Net revenue', brl(k.net_revenue), c.revenue_vs_prev_pct)}
    ${card('Gross margin', k.margin_pct.toFixed(1) + '%', c.margin_vs_prev_pp, true, ' pp')}
    ${card('Orders', k.orders.toLocaleString('pt-BR'), c.orders_vs_prev_pct)}
    ${card('Avg. order', brl(k.aov), c.aov_vs_prev_pct)}
  </tr></table>
  <div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;padding:16px 18px;margin:12px 6px">
    <div style="font-weight:700;margin-bottom:8px">What happened this week</div>
    <ul style="margin:0;padding-left:18px;line-height:1.6;font-size:14px">${insights.map(i => `<li>${i}</li>`).join('')}</ul>
  </div>
  <div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;padding:16px 18px;margin:12px 6px">
    <div style="font-weight:700;margin-bottom:8px">By customer segment</div>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <tr><th style="${th}">Segment</th><th style="${th};text-align:right">Revenue</th><th style="${th};text-align:right">vs last week</th><th style="${th};text-align:right">Margin</th><th style="${th};text-align:right">Discount</th></tr>
      ${segRows}
    </table>
  </div>
  <div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;padding:16px 18px;margin:12px 6px">
    <div style="font-weight:700;margin-bottom:8px">Reorder now: A-class products at stockout risk (${s.snapshot_month} snapshot)</div>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <tr><th style="${th}">Product</th><th style="${th}">Subcategory</th><th style="${th};text-align:right">On hand</th><th style="${th};text-align:right">Cover</th></tr>
      ${stockRows || '<tr><td colspan="4" style="padding:8px">No A-class products at risk.</td></tr>'}
    </table>
  </div>
</div></body></html>`;

const slack =
  `:bar_chart: *Weekly sales ${r.week_start} to ${r.week_end}*\n` +
  `Revenue ${brl(k.net_revenue)} (${sign(c.revenue_vs_prev_pct)}%) · Margin ${k.margin_pct.toFixed(1)}% (${sign(c.margin_vs_prev_pp)} pp)\n` +
  (r.needs_attention ? `:warning: ${r.alert_reasons.join(' · ')}` : ':white_check_mark: No alerts this week');

return [{
  json: {
    ...r,
    insights,
    subject: `Weekly sales ${r.week_start}: ${brl(k.net_revenue)} (${sign(c.revenue_vs_prev_pct)}%)`,
    html,
    slack_text: slack,
  },
}];
