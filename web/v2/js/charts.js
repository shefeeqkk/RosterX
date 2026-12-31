/**
 * RosterX Web UI v2 — Local Chart.js Wrapper
 * Uses vendored Chart.js 4.4.8 (zero CDN).
 * Strict honesty rule: renders "Not enough data yet" when fewer than 2 real points exist.
 */

import { emptyStateHtml } from './ui.js';

let trendChartInstance = null;

function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function destroyTrendChart() {
  if (trendChartInstance) {
    try { trendChartInstance.destroy(); } catch (_) {}
    trendChartInstance = null;
  }
}

export function renderTrendChart(containerEl, series) {
  if (!containerEl) return;
  destroyTrendChart();

  if (!series || series.insufficient || !Array.isArray(series.labels) || series.labels.length < 2) {
    containerEl.innerHTML = emptyStateHtml({
      icon: 'ph-chart-line',
      title: 'Not enough data yet',
      subtitle: 'At least 2 real data points are required for this timeframe. No values are padded or simulated.'
    });
    return;
  }

  if (!window.Chart) {
    containerEl.innerHTML = emptyStateHtml({
      icon: 'ph-warning',
      title: 'Chart renderer unavailable',
      subtitle: 'Local Chart.js bundle could not be loaded.'
    });
    return;
  }

  containerEl.innerHTML = `<canvas id="rxTrendCanvas" role="img" aria-label="On-Duty Headcount vs Swaps and Leaves trend chart"></canvas>`;
  const canvas = containerEl.querySelector('#rxTrendCanvas');
  const ctx = canvas.getContext('2d');

  const primary = cssVar('--rx-chart-primary', '#4F46E5');
  const secondary = cssVar('--rx-chart-secondary', '#059669');
  const grid = cssVar('--rx-chart-grid', 'rgba(148,163,184,0.22)');
  const tick = cssVar('--rx-chart-tick', '#475569');
  const surface = cssVar('--rx-surface', '#FFFFFF');
  const text = cssVar('--rx-text', '#0F172A');
  const border = cssVar('--rx-border', '#E5E9F2');

  const gradPrimary = ctx.createLinearGradient(0, 0, 0, 260);
  gradPrimary.addColorStop(0, cssVar('--rx-chart-primary-fill', 'rgba(79,70,229,0.16)'));
  gradPrimary.addColorStop(1, 'rgba(79,70,229,0.0)');

  const gradSecondary = ctx.createLinearGradient(0, 0, 0, 260);
  gradSecondary.addColorStop(0, cssVar('--rx-chart-secondary-fill', 'rgba(5,150,105,0.16)'));
  gradSecondary.addColorStop(1, 'rgba(5,150,105,0.0)');

  trendChartInstance = new window.Chart(ctx, {
    type: 'line',
    data: {
      labels: series.labels,
      datasets: [
        {
          label: 'On-Duty Headcount',
          data: series.onDuty,
          borderColor: primary,
          backgroundColor: gradPrimary,
          borderWidth: 2.5,
          fill: true,
          tension: 0.38,
          pointRadius: 2.5,
          pointHoverRadius: 6,
          pointBackgroundColor: surface,
          pointBorderColor: primary,
          pointBorderWidth: 2
        },
        {
          label: 'Swaps & Leaves',
          data: series.swapsLeaves,
          borderColor: secondary,
          backgroundColor: gradSecondary,
          borderWidth: 2.5,
          fill: true,
          tension: 0.38,
          pointRadius: 2.5,
          pointHoverRadius: 6,
          pointBackgroundColor: surface,
          pointBorderColor: secondary,
          pointBorderWidth: 2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      animation: {
        duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420
      },
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: tick,
            usePointStyle: true,
            pointStyle: 'circle',
            boxWidth: 8,
            padding: 16,
            font: { family: 'Inter, system-ui, sans-serif', size: 12, weight: '600' }
          }
        },
        tooltip: {
          backgroundColor: surface,
          titleColor: text,
          bodyColor: tick,
          borderColor: border,
          borderWidth: 1,
          padding: 12,
          cornerRadius: 12,
          displayColors: true,
          boxPadding: 5,
          titleFont: { family: 'Inter, system-ui, sans-serif', size: 12, weight: '700' },
          bodyFont: { family: 'Inter, system-ui, sans-serif', size: 12, weight: '500' }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: tick, font: { size: 11 }, maxRotation: 0, autoSkipPadding: 14 },
          border: { display: false }
        },
        y: {
          beginAtZero: true,
          grid: { color: grid },
          ticks: { color: tick, font: { size: 11 }, precision: 0 },
          border: { display: false }
        }
      }
    }
  });
}

export function renderShiftDistributionBars(containerEl, counts) {
  if (!containerEl) return;
  if (!counts) {
    containerEl.innerHTML = emptyStateHtml({
      icon: 'ph-chart-bar-horizontal',
      title: 'Not enough data yet',
      subtitle: 'Shift distribution will appear once a live roster period is loaded.'
    });
    return;
  }

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total === 0) {
    containerEl.innerHTML = emptyStateHtml({
      icon: 'ph-chart-bar-horizontal',
      title: 'Not enough data yet',
      subtitle: 'No shift assignments found for this month.'
    });
    return;
  }

  const rows = [
    { label: 'Morning',  total: counts.FS + counts.FG, segs: [{ v: counts.FS, c: '#10B981', t: 'FS' }, { v: counts.FG, c: '#0EA5E9', t: 'FG' }] },
    { label: 'Core Day', total: counts.G + counts.SG,  segs: [{ v: counts.G,  c: '#4F46E5', t: 'G' },  { v: counts.SG, c: '#F97316', t: 'SG' }] },
    { label: 'Evening',  total: counts.SS,             segs: [{ v: counts.SS, c: '#F59E0B', t: 'SS' }] },
    { label: 'Night',    total: counts.NS,             segs: [{ v: counts.NS, c: '#475569', t: 'NS' }] },
    { label: 'Off/Swap', total: counts.OFF + counts.SW + counts.L, segs: [{ v: counts.OFF, c: '#EAB308', t: 'OFF' }, { v: counts.SW, c: '#94A3B8', t: 'SW' }, { v: counts.L, c: '#F43F5E', t: 'L' }] }
  ];
  const maxRow = Math.max(1, ...rows.map((r) => r.total));

  containerEl.innerHTML = `
    <div class="rx-bar-list">
      ${rows.map((r) => `
        <div class="rx-bar-row">
          <span class="font-medium text-muted">${r.label}</span>
          <div class="rx-bar-track" role="img" aria-label="${r.label}: ${r.total} assignments">
            ${r.segs.map((s) => s.v > 0 ? `<div class="rx-bar-seg" style="width:${((s.v / maxRow) * 100).toFixed(1)}%;background:${s.c};" title="${s.t}: ${s.v}"></div>` : '').join('')}
          </div>
          <span class="text-right font-semibold tabular-nums">${r.total}</span>
        </div>
      `).join('')}
    </div>
  `;
}
