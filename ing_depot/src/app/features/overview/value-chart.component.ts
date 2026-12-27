import { Component, computed, input, signal } from '@angular/core';
import type { ValuePoint } from '../../../../shared/api-types';
import { formatDate, formatEuro } from '../../core/format';

/** Zeichenfläche des SVG (wird auf die Breite des Containers gestreckt) */
const WIDTH = 600;
const HEIGHT = 200;

/**
 * Linien-Chart des Depotwerts (SVG, ohne Bibliothek) mit optionaler zweiter Linie für das
 * investierte Kapital. Zeigt die Werte des Punkts unter dem Mauszeiger, sonst des letzten.
 */
@Component({
  selector: 'app-value-chart',
  templateUrl: './value-chart.component.html',
  styleUrl: './value-chart.component.css',
})
export class ValueChartComponent {
  readonly points = input.required<ValuePoint[]>();
  /** Investiertes Kapital als zweite Linie */
  readonly showCost = input(true);

  readonly width = WIDTH;
  readonly height = HEIGHT;
  readonly euro = formatEuro;
  readonly date = formatDate;

  /** Index des hervorgehobenen Punkts; `null` = letzter Punkt */
  readonly hovered = signal<number | null>(null);

  /** Wertebereich der y-Achse mit etwas Luft nach oben und unten (nicht unter 0) */
  private readonly scale = computed(() => {
    const values = this.points().flatMap((p) =>
      this.showCost() ? [p.valueCents, p.costCents] : [p.valueCents],
    );
    if (values.length === 0) return { low: 0, high: 10_000 };
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || Math.abs(max) * 0.1 || 10_000;
    const low = min >= 0 ? Math.max(0, min - span * 0.05) : min - span * 0.05;
    return { low, high: max + span * 0.05 };
  });

  /** Beschriftung der y-Achse: oben, Mitte, unten */
  readonly ticks = computed(() => {
    const { low, high } = this.scale();
    return [high, (high + low) / 2, low].map((cents) => this.euro(Math.round(cents)));
  });

  readonly valuePath = computed(() => this.path((p) => p.valueCents));
  readonly costPath = computed(() => this.path((p) => p.costCents));

  /** Datumsangaben unter der x-Achse: erster, mittlerer und letzter Punkt */
  readonly xLabels = computed(() => {
    const points = this.points();
    if (points.length === 0) return [];
    const middle = points[Math.floor((points.length - 1) / 2)]!;
    return [points[0]!, middle, points.at(-1)!].map((p) => formatDate(p.date));
  });

  readonly current = computed(() => {
    const points = this.points();
    const index = this.hovered() ?? points.length - 1;
    return points[Math.min(index, points.length - 1)] ?? null;
  });

  /** x-Position der Markierung (nur beim Überfahren) */
  readonly markerX = computed(() => {
    const index = this.hovered();
    return index === null ? null : this.x(index);
  });

  /** Bewegung über dem Chart: nächstgelegenen Punkt hervorheben */
  onMove(event: MouseEvent): void {
    const rect = (event.currentTarget as Element).getBoundingClientRect();
    if (rect.width <= 0) return;
    this.hoverAt((event.clientX - rect.left) / rect.width);
  }

  /** Hebt den Punkt an der relativen Position `ratio` (0 = links, 1 = rechts) hervor. */
  hoverAt(ratio: number): void {
    const count = this.points().length;
    if (count === 0) return;
    const clamped = Math.min(1, Math.max(0, ratio));
    this.hovered.set(Math.round(clamped * (count - 1)));
  }

  leave(): void {
    this.hovered.set(null);
  }

  private x(index: number): number {
    const count = this.points().length;
    return count > 1 ? (index / (count - 1)) * WIDTH : WIDTH / 2;
  }

  private y(cents: number): number {
    const { low, high } = this.scale();
    return HEIGHT - ((cents - low) / (high - low)) * HEIGHT;
  }

  private path(pick: (p: ValuePoint) => number): string {
    return this.points()
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${round(this.x(i))},${round(this.y(pick(p)))}`)
      .join(' ');
  }
}

const round = (value: number): number => Math.round(value * 10) / 10;
