import { TestBed } from '@angular/core/testing';
import type { ValuePoint } from '../../../../shared/api-types';
import { ValueChartComponent } from './value-chart.component';

const points: ValuePoint[] = [
  { date: '2026-01-02', valueCents: 100000, costCents: 100000 },
  { date: '2026-03-02', valueCents: 80000, costCents: 100000 },
  { date: '2026-07-01', valueCents: 120000, costCents: 110000 },
];

/** Geschützte Leerzeichen (Währungsformat) als normale Leerzeichen */
const plain = (texts: string[]): string[] => texts.map((t) => t.replace(/\s/g, ' '));

describe('ValueChartComponent', () => {
  function render(data: ValuePoint[] = points, showCost = true) {
    const fixture = TestBed.createComponent(ValueChartComponent);
    fixture.componentRef.setInput('points', data);
    fixture.componentRef.setInput('showCost', showCost);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = () => {
      fixture.detectChanges();
      return (el.textContent ?? '').replace(/\s+/g, ' ');
    };
    return { fixture, el, text, component: fixture.componentInstance };
  }

  it('zeichnet Depotwert und investiertes Kapital über die volle Breite', () => {
    const { el, component } = render();
    // Wertebereich 800–1.200 € plus 5 % Luft: 780–1.220 €
    expect(plain(component.ticks())).toEqual(['1.220,00 €', '1.000,00 €', '780,00 €']);
    expect(component.valuePath()).toBe('M0,100 L300,190.9 L600,9.1');
    expect(component.costPath()).toBe('M0,100 L300,100 L600,54.5');
    expect(el.querySelectorAll('path.line')).toHaveLength(2);
    expect(Array.from(el.querySelectorAll('.x-axis span')).map((s) => s.textContent)).toEqual([
      '02.01.2026',
      '02.03.2026',
      '01.07.2026',
    ]);
  });

  it('zeigt die Werte des letzten bzw. des überfahrenen Punkts', () => {
    const { el, text, component } = render();
    expect(text()).toContain('01.07.2026');
    expect(text()).toContain('Depotwert 1.200,00 €');
    expect(text()).toContain('Investiert 1.100,00 €');
    expect(el.querySelector('line.marker')).toBeNull();

    component.hoverAt(0.4);
    expect(text()).toContain('Depotwert 800,00 €');
    expect(el.querySelector('line.marker')?.getAttribute('x1')).toBe('300');
    component.hoverAt(-1);
    expect(text()).toContain('02.01.2026');

    const svg = el.querySelector('svg')!;
    svg.getBoundingClientRect = () => ({ left: 10, width: 200 }) as DOMRect;
    svg.dispatchEvent(new MouseEvent('mousemove', { clientX: 210 }));
    expect(component.hovered()).toBe(2);
    svg.dispatchEvent(new MouseEvent('mouseleave'));
    expect(component.hovered()).toBeNull();

    // Ohne Breite (z. B. ausgeblendet) keine Änderung
    svg.getBoundingClientRect = () => ({ left: 0, width: 0 }) as DOMRect;
    svg.dispatchEvent(new MouseEvent('mousemove', { clientX: 5 }));
    expect(component.hovered()).toBeNull();
  });

  it('skaliert ohne zweite Linie nur nach dem Depotwert', () => {
    const { el, text, component } = render(points, false);
    expect(plain(component.ticks())).toEqual(['1.220,00 €', '1.000,00 €', '780,00 €']);
    expect(el.querySelectorAll('path.line')).toHaveLength(1);
    expect(text()).not.toContain('Investiert');
  });

  it('kommt mit einem, gleichbleibenden oder keinem Punkt zurecht', () => {
    const flat = render([{ date: '2026-07-01', valueCents: 50000, costCents: 50000 }]).component;
    // Gleicher Wert: ±5 % von 10 % des Werts als Bereich
    expect(plain(flat.ticks())).toEqual(['502,50 €', '500,00 €', '497,50 €']);
    expect(flat.valuePath()).toBe('M300,100');

    const zero = render([{ date: '2026-07-01', valueCents: 0, costCents: 0 }]).component;
    expect(plain(zero.ticks())).toEqual(['5,00 €', '2,50 €', '0,00 €']);

    const empty = render([]);
    expect(plain(empty.component.ticks())).toEqual(['100,00 €', '50,00 €', '0,00 €']);
    expect(empty.component.xLabels()).toEqual([]);
    expect(empty.component.current()).toBeNull();
    empty.component.hoverAt(0.5);
    expect(empty.component.hovered()).toBeNull();
  });
});
