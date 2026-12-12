import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { depotFixture, flushDepots } from '../../testing';
import DepotsComponent from './depots.component';

const statements = [
  { id: 11, date: '2026-06-30' },
  { id: 10, date: '2026-03-31' },
];

describe('DepotsComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DepotsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(depots = [depotFixture({ statements, startDocumentId: 10 })]) {
    const fixture = TestBed.createComponent(DepotsComponent);
    fixture.detectChanges();
    flushDepots(http, depots);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, component: fixture.componentInstance };
  }

  it('zeigt Depots mit Startpunkt-Auswahl', () => {
    const { el } = render([
      depotFixture({ statements, startDocumentId: 10 }),
      depotFixture({ id: 2, number: '', displayName: 'Depot ohne Nummer', documentCount: 2 }),
    ]);
    const sections = el.querySelectorAll('section');
    expect(sections).toHaveLength(2);
    expect(sections[0]!.textContent).toContain('Depotnummer 1234567890 · 1 Dokument');
    const select = sections[0]!.querySelector('select')!;
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual([
      'Gesamte Historie (alle Abrechnungen)',
      'Depotauszug per 30.06.2026',
      'Depotauszug per 31.03.2026',
    ]);
    expect(select.value).toBe('10');
    expect(sections[1]!.textContent).toContain('ohne erkennbare Depotnummer · 2 Dokumente');
    expect(sections[1]!.textContent).toContain('bitte einen Depotauszug');
  });

  it('bietet das Standarddepot nur bei mehreren Depots an', () => {
    const { el } = render([depotFixture()]);
    expect(el.querySelector('input[type=checkbox]')).toBeNull();
    expect(el.textContent).not.toContain('Standarddepot');
  });

  it('legt ein Standarddepot fest, wählt es aus und hebt es wieder auf', () => {
    const { el, fixture, component } = render([
      depotFixture(),
      depotFixture({ id: 2, number: '9876543210', displayName: 'Depot 9876543210' }),
    ]);
    const checkboxes = () => el.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    expect([...checkboxes()].map((c) => c.checked)).toEqual([false, false]);
    expect(el.querySelector('.badge')).toBeNull();

    checkboxes()[1]!.checked = true;
    checkboxes()[1]!.dispatchEvent(new Event('change'));
    const req = http.expectOne('api/depots/2');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ isDefault: true });
    req.flush(depotFixture({ id: 2, isDefault: true }));
    expect(component.selection.selected()).toBe(2); // sofort gewählt
    flushDepots(http, [
      depotFixture(),
      depotFixture({
        id: 2,
        number: '9876543210',
        displayName: 'Depot 9876543210',
        isDefault: true,
      }),
    ]);
    fixture.detectChanges();
    expect(component.selection.selected()).toBe(2);
    expect([...checkboxes()].map((c) => c.checked)).toEqual([false, true]);
    expect(el.querySelectorAll('section')[1]!.querySelector('.badge')?.textContent).toContain(
      'Standarddepot',
    );

    checkboxes()[1]!.checked = false;
    checkboxes()[1]!.dispatchEvent(new Event('change'));
    const clear = http.expectOne('api/depots/2');
    expect(clear.request.body).toEqual({ isDefault: false });
    clear.flush(depotFixture({ id: 2 }));
    flushDepots(http, [depotFixture(), depotFixture({ id: 2 })]);
    // Aufheben lässt die aktuelle Auswahl stehen
    expect(component.selection.selected()).toBe(2);
  });

  it('zeigt einen Hinweis ohne Depots', () => {
    const { el } = render([]);
    expect(el.textContent).toContain('Noch keine Depots');
  });

  it('speichert Bezeichnung und Startpunkt', () => {
    const { el, fixture } = render();
    const input = el.querySelector('input')!;
    input.value = ' Gemeinschaftsdepot ';
    input.dispatchEvent(new Event('change'));
    const label = http.expectOne('api/depots/1');
    expect(label.request.method).toBe('PUT');
    expect(label.request.body).toEqual({ label: 'Gemeinschaftsdepot' });
    label.flush(depotFixture());
    flushDepots(http, [depotFixture({ statements })]);
    fixture.detectChanges();
    expect(el.querySelector('.saved')?.textContent).toContain('Gespeichert');

    // Unveränderte Bezeichnung wird nicht gespeichert
    el.querySelector('input')!.value = '';
    el.querySelector('input')!.dispatchEvent(new Event('change'));

    const select = el.querySelector('select')!;
    select.value = '';
    select.dispatchEvent(new Event('change'));
    expect(http.expectOne('api/depots/1').request.body).toEqual({ startDocumentId: null });
  });

  it('speichert einen Startpunkt und zeigt Fehler an', () => {
    const { el, fixture } = render();
    const select = el.querySelector('select')!;
    select.value = '11';
    select.dispatchEvent(new Event('change'));
    const req = http.expectOne('api/depots/1');
    expect(req.request.body).toEqual({ startDocumentId: 11 });
    req.flush({ error: 'Ungültig' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(el.querySelector('.alert.error')?.textContent).toContain('Ungültig');
  });

  it('zeigt Ladefehler der Depotliste', () => {
    const fixture = TestBed.createComponent(DepotsComponent);
    fixture.detectChanges();
    http
      .match('api/depots')
      .forEach((r) => r.flush({ error: 'Kaputt' }, { status: 500, statusText: 'Server Error' }));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Kaputt');
  });
});
