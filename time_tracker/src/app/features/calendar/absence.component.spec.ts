import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { AbsencePreview } from '../../../../shared/api-types';
import { AbsenceComponent } from './absence.component';

function preview(overrides: Partial<AbsencePreview> = {}): AbsencePreview {
  return {
    from: '2026-11-02',
    to: '2026-11-08',
    dayType: 'vacation',
    halfDay: false,
    days: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'],
    conflicts: [],
    ...overrides,
  };
}

const CONFLICTS: AbsencePreview['conflicts'] = [
  {
    date: '2026-11-03',
    stamps: [
      { id: 1, start: '08:00', end: '12:00' },
      { id: 2, start: '22:00', end: '24:30' },
    ],
    bookedQuarters: 8,
  },
  { date: '2026-11-05', stamps: [{ id: 3, start: '09:00', end: null }], bookedQuarters: 0 },
];

describe('AbsenceComponent', () => {
  let http: HttpTestingController;

  function create(start = '2026-11-02') {
    TestBed.configureTestingModule({
      imports: [AbsenceComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AbsenceComponent);
    fixture.componentRef.setInput('start', start);
    fixture.detectChanges();
    const req = http.expectOne('api/absences/preview');
    expect(req.request.body).toEqual({ from: start, to: start, dayType: 'vacation' });
    req.flush(preview({ from: start, to: start, days: [start] }));
    fixture.detectChanges();
    return fixture;
  }

  const text = (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ');

  afterEach(() => http.verify());

  it('zeigt die Vorschau der belegten Arbeitstage und trägt die Abwesenheit ein', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    expect(text(el)).toContain('Urlaub belegt 1 Arbeitstag.');

    c.to = '2026-11-08';
    c.dayType = 'sick';
    c.refresh();
    const req = http.expectOne('api/absences/preview');
    expect(req.request.body).toEqual({ from: '2026-11-02', to: '2026-11-08', dayType: 'sick' });
    req.flush(preview({ dayType: 'sick' }));
    fixture.detectChanges();
    expect(text(el)).toContain('Krank belegt 5 Arbeitstage.');
    expect(text(el)).toContain('Feiertage bleiben unverändert');
    expect(c.canSave()).toBe(true);

    const saved = vi.fn();
    c.saved.subscribe(saved);
    el.querySelector<HTMLButtonElement>('.btn.primary')!.click();
    expect(c.canSave()).toBe(false);
    const save = http.expectOne('api/absences');
    expect(save.request.method).toBe('POST');
    expect(save.request.body).toEqual({
      from: '2026-11-02',
      to: '2026-11-08',
      dayType: 'sick',
      overwrite: false,
    });
    save.flush(preview({ dayType: 'sick' }));
    expect(saved).toHaveBeenCalledWith(preview({ dayType: 'sick' }));
    expect(c.saving()).toBe(false);
  });

  it('trägt halbe Urlaubs- und Gleittage ein (#81)', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    const scope = el.querySelector<HTMLSelectElement>('.absence-scope')!;
    scope.value = scope.options[1]!.value;
    scope.dispatchEvent(new Event('change'));
    expect(c.halfDay).toBe(true);
    const req = http.expectOne('api/absences/preview');
    expect(req.request.body).toEqual({
      from: '2026-11-02',
      to: '2026-11-02',
      dayType: 'vacation',
      halfDay: true,
    });
    req.flush(preview({ halfDay: true, days: ['2026-11-02'] }));
    fixture.detectChanges();
    expect(text(el)).toContain('½ Urlaub belegt 1 Arbeitstag.');
    expect(text(el)).toContain('Stempel und Buchungen bleiben erhalten');

    c.save();
    const save = http.expectOne('api/absences');
    expect(save.request.body).toEqual({
      from: '2026-11-02',
      to: '2026-11-02',
      dayType: 'vacation',
      halfDay: true,
      overwrite: false,
    });
    save.flush(preview({ halfDay: true, days: ['2026-11-02'] }));

    // Krank gibt es nur ganz: kein Umfang, keine halben Tage in der Anfrage
    c.dayType = 'sick';
    c.refresh();
    fixture.detectChanges();
    expect(el.querySelector('.absence-scope')).toBeNull();
    expect(http.expectOne('api/absences/preview').request.body).toEqual({
      from: '2026-11-02',
      to: '2026-11-02',
      dayType: 'sick',
    });
  });

  it('listet Tage mit Stempeln und überschreibt sie nur nach Bestätigung', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    c.to = '2026-11-08';
    c.refresh();
    http.expectOne('api/absences/preview').flush(preview({ conflicts: CONFLICTS }));
    fixture.detectChanges();
    expect(text(el)).toContain('08:00 – 12:00, 22:00 – 00:30 (+1) · 2,00 h gebucht');
    expect(text(el)).toContain('09:00 – läuft');
    expect(text(el)).toContain('Stempel und Buchungen werden gelöscht');
    expect(c.canSave()).toBe(false);
    c.save();
    http.expectNone('api/absences');

    el.querySelector<HTMLInputElement>('.check input')!.click();
    fixture.detectChanges();
    expect(c.overwrite).toBe(true);
    expect(c.canSave()).toBe(true);
    c.save();
    const save = http.expectOne('api/absences');
    expect(save.request.body).toMatchObject({ overwrite: true });
    save.flush(
      { error: 'Ein Tag hat bereits Stempel oder Buchungen', code: 'ABSENCE_CONFLICT' },
      { status: 409, statusText: 'Conflict' },
    );
    expect(c.error()).toBe('Ein Tag hat bereits Stempel oder Buchungen');
    expect(c.saving()).toBe(false);

    // Jede Änderung verlangt eine neue Bestätigung
    c.refresh();
    expect(c.overwrite).toBe(false);
    http.expectOne('api/absences/preview').flush(preview({ conflicts: CONFLICTS }));
    expect(c.canSave()).toBe(false);
  });

  it('prüft Von und Bis und zeigt Fehler der Vorschau', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    c.to = '';
    c.refresh();
    expect(c.error()).toBe('Bitte Von und Bis angeben');
    expect(c.preview()).toBeNull();
    c.to = '2026-11-01';
    c.refresh();
    expect(c.error()).toBe('Bis muss am oder nach Von liegen');
    c.save();
    http.expectNone('api/absences');

    c.to = '2026-11-30';
    c.refresh();
    http
      .expectOne('api/absences/preview')
      .flush(
        { error: 'Bitte zuerst die Einrichtung abschließen' },
        { status: 409, statusText: 'x' },
      );
    expect(c.error()).toBe('Bitte zuerst die Einrichtung abschließen');
  });

  it('verwirft verspätete Antworten und ein leerer Zeitraum lässt sich nicht speichern', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    c.to = '2026-11-08';
    c.refresh();
    const first = http.expectOne('api/absences/preview');
    c.to = '2026-11-01';
    c.from = '2026-10-31';
    c.refresh();
    const second = http.expectOne('api/absences/preview');
    first.flush(preview());
    expect(c.preview()).toBeNull();
    second.flush(preview({ from: '2026-10-31', to: '2026-11-01', days: [] }));
    expect(c.preview()?.days).toEqual([]);
    expect(c.canSave()).toBe(false);

    c.to = '2026-11-02';
    c.refresh();
    const stale = http.expectOne('api/absences/preview');
    c.refresh();
    stale.flush({ error: 'alt' }, { status: 500, statusText: 'x' });
    expect(c.error()).toBeNull();
    http.expectOne('api/absences/preview').flush(preview());
    expect(c.preview()?.days).toHaveLength(5);
  });

  it('schließt über Abbrechen', () => {
    const fixture = create();
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
      '.actions .btn',
    );
    buttons[1]!.click();
    expect(closed).toHaveBeenCalled();
    expect(fixture.componentInstance.workdays(0)).toBe('0 Arbeitstage');
  });
});
