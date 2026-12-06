import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { flushSettings } from '../../testing';
import SettingsComponent from './settings.component';

describe('SettingsComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render() {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el };
  }

  it('zeigt den gespeicherten Zeitraum beim Öffnen', () => {
    const { fixture, el } = render();
    expect(el.textContent).toContain('Lade …');
    flushSettings(http, { initialMonth: 'previous' });
    fixture.detectChanges();
    const select = el.querySelector('select')!;
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual([
      'Aktueller Monat',
      'Letzter Monat',
    ]);
    expect(select.value).toBe('previous');
  });

  it('speichert eine Änderung sofort', () => {
    const { fixture, el } = render();
    flushSettings(http);
    fixture.detectChanges();
    const select = el.querySelector('select')!;
    expect(select.value).toBe('current');

    select.value = 'previous';
    select.dispatchEvent(new Event('change'));
    const req = http.expectOne('api/settings');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ initialMonth: 'previous' });
    req.flush({ initialMonth: 'previous' });
    fixture.detectChanges();
    expect(el.querySelector('.saved')?.textContent).toContain('Gespeichert');
  });

  it('meldet Fehler beim Speichern', () => {
    const { fixture, el } = render();
    flushSettings(http);
    fixture.detectChanges();
    const select = el.querySelector('select')!;
    select.value = 'previous';
    select.dispatchEvent(new Event('change'));
    http
      .expectOne('api/settings')
      .flush({ error: 'Ungültig' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(el.querySelector('.alert.error')?.textContent).toContain('Ungültig');
    expect(el.querySelector('.saved')).toBeNull();
  });
});
