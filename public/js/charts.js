/* Original inline SVG data visualizations for TempoDesk */
(function () {
  const { esc, fmtMoney } = window.TD_UTILS;

  /**
   * Hours Morph Chart — smoothly transitions stacked billable/non-billable SVG bars
   * across Days, Projects, and People modes.
   */
  function renderMorphChart(container, series, mode) {
    if (!container) return;
    if (!Array.isArray(series) || series.length === 0) {
      container.innerHTML = '<div class="empty-state">No logged hours in this period yet.</div>';
      return;
    }

    const W = 680;
    const H = 250;
    const padL = 42;
    const padR = 16;
    const padT = 18;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxVal = Math.max(2, ...series.map((s) => s.totalHours || 0));
    const niceMax = Math.ceil(maxVal / 2) * 2;
    const step = plotW / series.length;
    const barW = Math.min(48, Math.max(14, step * 0.58));

    const gridLines = [];
    for (let i = 0; i <= 4; i += 1) {
      const val = (niceMax * i) / 4;
      const y = padT + plotH - (val / niceMax) * plotH;
      gridLines.push(`
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border-subtle)" stroke-dasharray="${i === 0 ? 'none' : '3 3'}"/>
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="11" font-family="var(--font-mono)">${val.toFixed(val % 1 === 0 ? 0 : 1)}h</text>
      `);
    }

    const bars = series.map((d, idx) => {
      const cx = padL + idx * step + step / 2;
      const x = cx - barW / 2;
      const billH = Math.max(0, (d.billableHours / niceMax) * plotH);
      const nonH = Math.max(0, (d.nonBillableHours / niceMax) * plotH);
      const billY = padT + plotH - billH;
      const nonY = billY - nonH;
      const billColor = mode === 'days' ? 'var(--accent)' : (d.color || 'var(--accent)');
      return `
        <g class="morph-bar-group">
          <title>${esc(d.label)} (${esc(d.sublabel || '')}): ${d.billableHours}h billable, ${d.nonBillableHours}h non-billable</title>
          <rect class="morph-bar-rect" x="${x.toFixed(1)}" y="${billY.toFixed(1)}" width="${barW.toFixed(1)}" height="${billH.toFixed(1)}" rx="5" fill="${billColor}"/>
          ${nonH > 1 ? `<rect class="morph-bar-rect" x="${x.toFixed(1)}" y="${(nonY - 2).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, nonH - 1).toFixed(1)}" rx="4" fill="var(--teal)" fill-opacity="0.72"/>` : ''}
          <text x="${cx.toFixed(1)}" y="${(padT + plotH + 18).toFixed(1)}" text-anchor="middle" fill="var(--text-secondary)" font-size="11" font-weight="600">${esc(d.label)}</text>
          ${d.totalHours > 0 ? `<text x="${cx.toFixed(1)}" y="${Math.max(12, nonY - 7).toFixed(1)}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5" font-family="var(--font-mono)">${d.totalHours.toFixed(1)}</text>` : ''}
        </g>
      `;
    }).join('');

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Hours breakdown chart grouped by ${esc(mode)}">
        ${gridLines.join('')}
        ${bars}
      </svg>
    `;
  }

  /**
   * Billable vs Non-Billable Utilization Donut SVG
   */
  function renderDonutChart(container, billableHours, nonBillableHours) {
    const total = (Number(billableHours) || 0) + (Number(nonBillableHours) || 0);
    const pct = total > 0 ? Math.round((billableHours / total) * 100) : 0;
    const r = 64;
    const c = 2 * Math.PI * r;
    const billDash = (pct / 100) * c;

    container.innerHTML = `
      <div class="row" style="justify-content:center;gap:24px;">
        <svg width="172" height="172" viewBox="0 0 172 172" role="img" aria-label="Billable ratio ${pct}%">
          <circle cx="86" cy="86" r="${r}" fill="none" stroke="var(--bg-subtle)" stroke-width="18"/>
          <circle cx="86" cy="86" r="${r}" fill="none" stroke="var(--accent)" stroke-width="18"
                  stroke-dasharray="${billDash.toFixed(1)} ${c.toFixed(1)}"
                  stroke-linecap="round" transform="rotate(-90 86 86)"/>
          <text x="86" y="82" text-anchor="middle" fill="var(--text-primary)" font-size="28" font-weight="700" font-family="var(--font-sans)">${pct}%</text>
          <text x="86" y="102" text-anchor="middle" fill="var(--text-muted)" font-size="11.5" font-weight="600">BILLABLE</text>
        </svg>
        <div class="stack" style="gap:10px;">
          <div class="legend-item">
            <span class="legend-swatch" style="background:var(--accent);"></span>
            <span>Billable: <strong class="tabular">${Number(billableHours).toFixed(1)}h</strong></span>
          </div>
          <div class="legend-item">
            <span class="legend-swatch" style="background:var(--bg-subtle);border:1px solid var(--border-strong);"></span>
            <span>Non-billable: <strong class="tabular">${Number(nonBillableHours).toFixed(1)}h</strong></span>
          </div>
          <div style="font-size:12px;color:var(--text-muted);padding-top:4px;border-top:1px solid var(--border-subtle);">
            Total logged: <strong class="tabular" style="color:var(--text-primary);">${total.toFixed(1)}h</strong>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * Area / Trend Line Chart SVG
   */
  function renderTrendChart(container, trend) {
    if (!trend || trend.length === 0) {
      container.innerHTML = '<div class="empty-state">No trend data for this range.</div>';
      return;
    }
    const W = 640;
    const H = 200;
    const padL = 38;
    const padR = 14;
    const padT = 16;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxHours = Math.max(2, ...trend.map((t) => (t.billable_minutes + t.non_billable_minutes) / 60));
    const niceMax = Math.ceil(maxHours / 2) * 2;
    const stepX = trend.length > 1 ? plotW / (trend.length - 1) : plotW;

    const pts = trend.map((t, i) => {
      const hrs = (t.billable_minutes + t.non_billable_minutes) / 60;
      const x = padL + i * stepX;
      const y = padT + plotH - (hrs / niceMax) * plotH;
      return { x, y, hrs, date: t.date };
    });

    const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaD = `${lineD} L${pts[pts.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${pts[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

    const grid = [0, 0.5, 1].map((f) => {
      const y = padT + plotH * (1 - f);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border-subtle)" stroke-dasharray="${f === 0 ? 'none' : '3 3'}"/>
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="10.5" font-family="var(--font-mono)">${(niceMax * f).toFixed(0)}h</text>`;
    }).join('');

    const labels = pts.filter((_, i) => i === 0 || i === pts.length - 1 || i === Math.floor(pts.length / 2))
      .map((p) => `<text x="${p.x.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${esc(p.date.slice(5))}</text>`)
      .join('');

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily hours trend">
        <defs>
          <linearGradient id="tdAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--teal)" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="var(--teal)" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        ${grid}
        <path d="${areaD}" fill="url(#tdAreaGrad)"/>
        <path d="${lineD}" fill="none" stroke="var(--teal)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
        ${pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="var(--bg-surface)" stroke="var(--teal)" stroke-width="2"><title>${esc(p.date)}: ${p.hrs.toFixed(1)}h</title></circle>`).join('')}
        ${labels}
      </svg>
    `;
  }

  /**
   * Horizontal Revenue by Client bars
   */
  function renderClientBars(container, byClient, currency = 'USD') {
    if (!byClient || byClient.length === 0) {
      container.innerHTML = '<div class="empty-state">No client activity in this range.</div>';
      return;
    }
    const maxVal = Math.max(1, ...byClient.map((c) => Number(c.value) || 0));
    container.innerHTML = `<div class="stack" style="gap:12px;">
      ${byClient.map((c) => {
        const pct = Math.max(3, Math.round(((Number(c.value) || 0) / maxVal) * 100));
        return `
          <div>
            <div class="row-between" style="font-size:13px;margin-bottom:5px;">
              <span class="row" style="gap:7px;">
                <span class="color-dot" style="background:${esc(c.color)};"></span>
                <strong>${esc(c.name)}</strong>
              </span>
              <span class="tabular" style="color:var(--text-secondary);">${fmtMoney(c.value, currency)} · ${(c.minutes / 60).toFixed(1)}h</span>
            </div>
            <div class="progress">
              <div class="progress-fill" style="width:${pct}%;background:${esc(c.color)};"></div>
            </div>
          </div>
        `;
      }).join('')}
    </div>`;
  }

  window.TD_CHARTS = {
    renderMorphChart,
    renderDonutChart,
    renderTrendChart,
    renderClientBars,
  };
})();
