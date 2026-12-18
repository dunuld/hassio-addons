import { Component, computed, input } from '@angular/core';
import type { PricePoint } from '../../../shared/api-types';
import { formatDate, formatNumber } from '../core/format';

const WIDTH = 800;
const HEIGHT = 260;
const PAD = { top: 10, right: 56, bottom: 24, left: 8 };

/** SVG-Pfad einer Reihe; Lücken (`null`) unterbrechen die Linie. */
export function linePath(
  values: (number | null)[],
  x: (i: number) => number,
  y: (v: number) => number,
): string {
  let path = '';
  let open = false;
  values.forEach((v, i) => {
    if (v === null) {
      open = false;
      return;
    }
    path += `${open ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    open = true;
  });
  return path;
}

/** Kursverlauf mit 50- und 200-Tage-Linie (ohne Chart-Bibliothek). */
@Component({
  selector: 'app-price-chart',
  template: `
    @if (chart(); as c) {
      <svg
        [attr.viewBox]="'0 0 ' + width + ' ' + height"
        role="img"
        [attr.aria-label]="'Kursverlauf ' + c.from + ' bis ' + c.to"
      >
        @for (t of c.ticks; track t.y) {
          <line
            class="grid"
            [attr.x1]="pad.left"
            [attr.x2]="width - pad.right"
            [attr.y1]="t.y"
            [attr.y2]="t.y"
          />
          <text class="axis" [attr.x]="width - pad.right + 6" [attr.y]="t.y + 4">
            {{ t.label }}
          </text>
        }
        <path class="sma200" [attr.d]="c.sma200" />
        <path class="sma50" [attr.d]="c.sma50" />
        <path class="close" [attr.d]="c.close" />
        <text class="axis" [attr.x]="pad.left" [attr.y]="height - 6">{{ c.from }}</text>
        <text class="axis" text-anchor="end" [attr.x]="width - pad.right" [attr.y]="height - 6">
          {{ c.to }}
        </text>
      </svg>
      <div class="legend">
        <span><i class="close"></i>Schlusskurs</span>
        <span><i class="sma50"></i>50-Tage-Linie</span>
        <span><i class="sma200"></i>200-Tage-Linie</span>
      </div>
    } @else {
      <p class="muted">Noch keine Kursdaten.</p>
    }
  `,
  styles: `
    svg {
      width: 100%;
      height: auto;
      display: block;
    }
    path {
      fill: none;
      stroke-width: 1.5;
      stroke-linejoin: round;
    }
    .close {
      stroke: var(--app-primary);
      background: var(--app-primary);
      stroke-width: 2;
    }
    .sma50 {
      stroke: #ff9800;
      background: #ff9800;
    }
    .sma200 {
      stroke: #9c27b0;
      background: #9c27b0;
      stroke-dasharray: 4 3;
    }
    .grid {
      stroke: var(--app-border);
      stroke-width: 1;
    }
    .axis {
      fill: var(--app-text-secondary);
      font-size: 11px;
    }
    .legend {
      display: flex;
      gap: 1rem;
      flex-wrap: wrap;
      font-size: 0.8rem;
      color: var(--app-text-secondary);
      margin-top: 0.25rem;
    }
    .legend i {
      display: inline-block;
      width: 12px;
      height: 3px;
      margin-right: 0.35rem;
      vertical-align: middle;
    }
  `,
})
export class PriceChartComponent {
  readonly history = input.required<PricePoint[]>();
  readonly sma50 = input<(number | null)[]>([]);
  readonly sma200 = input<(number | null)[]>([]);

  readonly width = WIDTH;
  readonly height = HEIGHT;
  readonly pad = PAD;

  readonly chart = computed(() => {
    const history = this.history();
    if (history.length < 2) return null;
    const closes = history.map((p) => p.close);
    const sma50 = this.sma50();
    const sma200 = this.sma200();
    const all = [...closes, ...sma50, ...sma200].filter((v): v is number => v !== null);
    const min = Math.min(...all);
    const max = Math.max(...all);
    const span = max - min || 1;
    const x = (i: number): number =>
      PAD.left + (i / (history.length - 1)) * (WIDTH - PAD.left - PAD.right);
    const y = (v: number): number =>
      PAD.top + (1 - (v - min) / span) * (HEIGHT - PAD.top - PAD.bottom);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const value = min + f * span;
      return { y: y(value), label: formatNumber(value, value >= 100 ? 0 : 2) };
    });
    return {
      close: linePath(closes, x, y),
      sma50: linePath(sma50, x, y),
      sma200: linePath(sma200, x, y),
      ticks,
      from: formatDate(history[0]!.date),
      to: formatDate(history[history.length - 1]!.date),
    };
  });
}
