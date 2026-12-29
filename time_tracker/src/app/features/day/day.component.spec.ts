import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { PROJECTS, clickButton, day, enter, vacationAccount } from '../../../testing/fixtures';
import { localIsoDate } from '../../core/format';
import DayComponent from './day.component';

const DATE = '2026-11-10';

describe('DayComponent', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<DayComponent>;
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => {
    fixture.detectChanges();
    return el().textContent ?? '';
  };
  const button = (label: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.includes(label))!;

  function create(date: string | null = DATE, detail = day(DATE)) {
    params = new BehaviorSubject(convertToParamMap(date ? { date } : {}));
    TestBed.configureTestingModule({
      imports: [DayComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: params } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DayComponent);
    fixture.detectChanges();
    const shown = date ?? localIsoDate(new Date());
    http.expectOne(`api/days/${shown}`).flush(detail);
    http.expectOne('api/me/balance').flush({ balanceMinutes: 120, asOf: '2026-11-09' });
    http
      .expectOne(`api/me/vacation?year=${shown.slice(0, 4)}`)
      .flush(vacationAccount({ year: Number(shown.slice(0, 4)) }));
    http.expectOne('api/projects').flush(PROJECTS);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  /** Erwartet eine Änderungsanfrage, beantwortet sie und den folgenden Saldo-Abruf. */
  function expectChange(method: string, url: string, body?: unknown, response = day(DATE)) {
    const req = http.expectOne(url);
    expect(req.request.method).toBe(method);
    if (body !== undefined) expect(req.request.body).toEqual(body);
    req.flush(response);
    http.expectOne('api/me/balance').flush({ balanceMinutes: 120, asOf: '2026-11-09' });
    fixture.detectChanges();
  }

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('zeigt Stempel, Summen, Saldo und Buchungen', () => {
    const c = create();
    const t = text();
    expect(t).toContain('10.11.2026');
    expect(t).toContain('KOMMEN');
    expect(t).toContain('8:30'); // Netto
    expect(t).toContain('+0:30');
    expect(t).toContain('Saldo');
    expect(t).toContain('+2:30 h'); // 120 + 30
    expect(t).toContain('Projekt Alpha');
    expect(t).toContain('noch zu verteilen 1,00 h');
    expect(c.activeProjects()).toHaveLength(1);
    expect(c.activeProjects()[0]!.packages.map((p) => p.id)).toEqual([11]);
    expect(c.distributionClass()).toBe('warn');
    expect(el().querySelectorAll('.stamps li')).toHaveLength(2);
  });

  it('zeigt Warnungen, laufende Stempel, Überbuchung und Pausenabzug', () => {
    const c = create(
      DATE,
      day(DATE, {
        running: true,
        bookedQuarters: 40,
        stamps: [{ id: 1, start: '08:00', end: null }],
        calc: { ...day(DATE).calc, breakDeductedMinutes: 15, warnings: ['OVER_10H'] },
        untracked: true,
      }),
    );
    const t = text();
    expect(t).toContain('GEHEN');
    expect(t).toContain('läuft');
    expect(t).toContain('Mehr als 10 Stunden');
    expect(t).toContain('15 min automatisch');
    expect(t).toContain('1,50 h überbucht');
    expect(t).toContain('vor dem Beginn');
    expect(c.distributionClass()).toBe('error');
  });

  it('stempelt mit der eingegebenen Uhrzeit', () => {
    const c = create();
    c.stampTime = '07:45';
    c.onStampTimeChange();
    c.tick(); // überschreibt die manuell geänderte Zeit nicht
    expect(c.stampTime).toBe('07:45');
    button('KOMMEN').click();
    expectChange('POST', `api/days/${DATE}/stamp`, { time: '07:45' });
    expect(c.stampTime).not.toBe('07:45');
  });

  it('zeigt Fehler beim Speichern', () => {
    const c = create();
    c.stamp();
    http
      .expectOne(`api/days/${DATE}/stamp`)
      .flush({ error: 'Überschneidung' }, { status: 409, statusText: 'Conflict' });
    expect(text()).toContain('Überschneidung');
    expect(c.busy()).toBe(false);
  });

  it('bearbeitet, löscht und ergänzt Stempel', () => {
    const c = create();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const [start, end] = el().querySelectorAll<HTMLInputElement>('.stamps li input');
    start!.value = '07:30';
    end!.value = '';
    button('Speichern').click();
    expectChange('PUT', 'api/stamps/1', { start: '07:30', end: null });

    c.deleteStamp({ id: 2, start: '12:30', end: null });
    expect(confirm).toHaveBeenCalledWith('Stempel 12:30 – läuft löschen?');
    expectChange('DELETE', 'api/stamps/2');
    confirm.mockReturnValue(false);
    c.deleteStamp({ id: 2, start: '12:30', end: '13:00' });

    c.newStart = '13:00';
    c.newEnd = '14:00';
    c.addStamp();
    expectChange('POST', `api/days/${DATE}/stamps`, { start: '13:00', end: '14:00' });
    expect(c.newStart).toBe('');
  });

  it('zeigt und erfasst Stempel mit Ende nach Mitternacht', () => {
    const c = create(DATE, day(DATE, { stamps: [{ id: 1, start: '22:00', end: '24:30' }] }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const [start, end] = el().querySelectorAll<HTMLInputElement>('.stamps li input');
    expect(start!.value).toBe('22:00');
    expect(end!.value).toBe('00:30');
    expect(text()).toContain('+1 Tag');

    end!.value = '01:00';
    button('Speichern').click();
    expectChange('PUT', 'api/stamps/1', { start: '22:00', end: '25:00' });

    c.deleteStamp({ id: 1, start: '22:00', end: '24:30' });
    expect(confirm).toHaveBeenCalledWith('Stempel 22:00 – 00:30 (+1) löschen?');

    c.newStart = '22:00';
    c.newEnd = '00:30';
    c.addStamp();
    expectChange('POST', `api/days/${DATE}/stamps`, { start: '22:00', end: '24:30' });
  });

  it('bietet GEHEN für den offenen Stempel des Vortags an', () => {
    const today = localIsoDate(new Date());
    const c = create(
      null,
      day(today, { stamps: [], previousDayOpen: { date: DATE, start: '22:00' } }),
    );
    const t = text();
    expect(t).toContain('GEHEN');
    expect(t).toContain('Eingestempelt seit 10.11.2026 22:00');
    expect(el().querySelector('.previous-open a')?.getAttribute('href')).toBe(`/day/${DATE}`);
    expect(c.clockingOut()).toBe(true);
    // läuft weiter → minütlich neu laden
    c.tick();
    http.expectOne(`api/days/${today}`).flush(day(today));
    http.expectOne('api/me/balance').flush({ balanceMinutes: 0, asOf: today });
    expect(c.clockingOut()).toBe(false);
  });

  it('übernimmt Stempel aus Automationen beim Zurückkehren zum Panel', () => {
    const today = localIsoDate(new Date());
    const c = create(null, day(today));
    expect(c.clockingOut()).toBe(false);
    document.dispatchEvent(new Event('visibilitychange'));
    http.expectOne(`api/days/${today}`).flush(day(today, { running: true }));
    http.expectOne('api/me/balance').flush({ balanceMinutes: 0, asOf: today });
    expect(text()).toContain('GEHEN');
    fixture.destroy();
    document.dispatchEvent(new Event('visibilitychange')); // kein Neuladen mehr
  });

  it('zeigt das Urlaubskonto des Jahres', () => {
    const c = create();
    const t = text().replace(/\s+/g, ' ');
    expect(t).toContain('Urlaub 2026');
    expect(t).toContain('8 Tage übrig');
    expect(t).toContain('Anspruch 30 + 2,5 Übertrag · genommen 21 · geplant 3');
    expect(t).toContain('0,5 Tage Übertrag nach dem 31.03.2026 verfallen');

    c.vacation.set(
      vacationAccount({ carryoverExpiredDays: 0, carryoverOpenDays: 1, remainingDays: -1 }),
    );
    const open = text().replace(/\s+/g, ' ');
    expect(open).toContain('1 Tag Übertrag nur bis 31.03.2026 nutzbar');
    expect(el().querySelector('.rest')?.classList).toContain('negative');
    expect(open).toContain('-1 Tag übrig');

    c.vacation.set(
      vacationAccount({
        entitlementDays: 0,
        carryoverDays: 0,
        carryoverExpiresOn: null,
        carryoverExpiredDays: 0,
        takenDays: 0,
        plannedDays: 0,
        remainingDays: 0,
      }),
    );
    expect(text()).toContain('Kein Urlaubsanspruch hinterlegt');
    expect(el().querySelector('app-vacation-summary a')?.getAttribute('href')).toBe('/settings');

    fixture.componentInstance.vacation.set(
      vacationAccount({
        entitlementDays: 7.5,
        openingFrom: '2026-11-02',
        carryoverDays: 0,
        takenDays: 0,
        plannedDays: 0,
        remainingDays: 7.5,
      }),
    );
    fixture.detectChanges();
    expect(text()).toContain('Resturlaub ab 02.11.2026: 7,5');
  });

  it('setzt Ort, Tagesart und Notiz', () => {
    const c = create();
    button('Home Office').click();
    expectChange('PATCH', `api/days/${DATE}`, { location: 'home' });

    const select = el().querySelector<HTMLSelectElement>('.day-type')!;
    select.value = 'vacation';
    select.dispatchEvent(new Event('change'));
    expectChange('PATCH', `api/days/${DATE}`, { dayType: 'vacation' });
    // Tagesart ändert das Urlaubskonto → neu laden
    http.expectOne('api/me/vacation?year=2026').flush(vacationAccount({ plannedDays: 4 }));
    expect(c.vacation()?.plannedDays).toBe(4);
    c.setDayType('');
    expectChange('PATCH', `api/days/${DATE}`, { dayType: null });
    http.expectOne('api/me/vacation?year=2026').flush(vacationAccount());

    c.saveNote(''); // unverändert → keine Anfrage
    c.saveNote('Arzt');
    expectChange('PATCH', `api/days/${DATE}`, { note: 'Arzt' });
  });

  it('wählt den Umfang ganz/halb für Urlaub, Gleittag und Feiertag (#81)', () => {
    const c = create();
    // Arbeitstag: kein Umfang
    expect(el().querySelector('.day-scope')).toBeNull();

    const vacation = day(DATE, { dayType: 'vacation', dayTypeManual: true, targetMinutes: 0 });
    const select = el().querySelector<HTMLSelectElement>('.day-type')!;
    select.value = 'vacation';
    select.dispatchEvent(new Event('change'));
    expectChange('PATCH', `api/days/${DATE}`, { dayType: 'vacation' }, vacation);
    http.expectOne('api/me/vacation?year=2026').flush(vacationAccount());

    const scope = el().querySelector<HTMLSelectElement>('.day-scope')!;
    expect(scope.value).toBe('full');
    scope.value = 'half';
    scope.dispatchEvent(new Event('change'));
    expectChange(
      'PATCH',
      `api/days/${DATE}`,
      { halfDay: true },
      { ...vacation, halfDay: true, targetMinutes: 240 },
    );
    // Halber Urlaubstag zählt 0,5 → Urlaubskonto neu laden
    http.expectOne('api/me/vacation?year=2026').flush(vacationAccount({ plannedDays: 0.5 }));
    expect(el().querySelector<HTMLSelectElement>('.day-scope')!.value).toBe('half');

    // Krank gibt es nur ganz
    c.setDayType('sick');
    expectChange(
      'PATCH',
      `api/days/${DATE}`,
      { dayType: 'sick' },
      day(DATE, { dayType: 'sick', dayTypeManual: true }),
    );
    http.expectOne('api/me/vacation?year=2026').flush(vacationAccount());
    expect(el().querySelector('.day-scope')).toBeNull();
  });

  it('zeigt den automatischen halben Feiertag mit „½“ (#81)', () => {
    const c = create(
      DATE,
      day(DATE, {
        dayType: 'holiday',
        halfDay: true,
        halfHoliday: true,
        holidayName: 'Heiligabend',
        targetMinutes: 240,
      }),
    );
    expect(text()).toContain('Automatisch (½ Heiligabend)');
    // automatisch → kein Umfang wählbar
    expect(el().querySelector('.day-scope')).toBeNull();
    expect(c.autoLabel(day(DATE, { holidayName: 'Allerheiligen' }))).toBe('Allerheiligen');
    expect(c.autoLabel(day(DATE))).toBe('Arbeitstag');
  });

  it('bucht in Viertelstunden mit Schnellwahl und Rest', () => {
    const c = create();
    c.addBooking();
    expect(c.error()).toContain('Arbeitspaket');

    c.bookingPackageId = 11;
    c.setQuarters(0);
    expect(c.bookingQuarters()).toBe(1);
    c.setQuarters(200);
    expect(c.bookingQuarters()).toBe(96);
    [...el().querySelectorAll<HTMLButtonElement>('.chip')]
      .find((b) => b.textContent?.trim() === '0,50')!
      .click();
    expect(c.bookingQuarters()).toBe(2);
    c.fillRemaining();
    expect(c.bookingQuarters()).toBe(4);
    c.bookingComment = 'Review';
    button('Buchen').click();
    expectChange('POST', `api/days/${DATE}/bookings`, {
      workPackageId: 11,
      quarters: 4,
      comment: 'Review',
    });
    expect(c.bookingComment).toBe('');

    el().querySelector<HTMLButtonElement>('.bookings [aria-label="0,25 h mehr"]')!.click();
    expectChange('PUT', 'api/bookings/5', { quarters: 31 });
    c.changeBooking(5, 0); // ungültig → keine Anfrage
    el().querySelector<HTMLButtonElement>('[aria-label="Buchung löschen"]')!.click();
    expectChange('DELETE', 'api/bookings/5');
  });

  it('füllt keinen Rest, wenn alles verteilt ist', () => {
    const c = create(DATE, day(DATE, { bookedQuarters: 34 }));
    c.setQuarters(3);
    c.fillRemaining();
    expect(c.bookingQuarters()).toBe(3);
    expect(c.distributionClass()).toBe('ok');
    expect(text()).toContain('alles verteilt');
  });

  it('weist ohne Arbeitspakete auf die Projekte hin', () => {
    params = new BehaviorSubject(convertToParamMap({ date: DATE }));
    create();
    fixture.componentInstance.projects.set([]);
    expect(text()).toContain('Noch keine Arbeitspakete');
  });

  it('navigiert zwischen Tagen', () => {
    const c = create();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    c.go(-1);
    expect(navigate).toHaveBeenCalledWith(['day', '2026-11-09']);
    c.navigate(localIsoDate(new Date()));
    expect(navigate).toHaveBeenLastCalledWith(['']);
    c.navigate('');
    expect(navigate).toHaveBeenCalledTimes(2);

    params.next(convertToParamMap({ date: '2026-11-09' }));
    http.expectOne('api/days/2026-11-09').flush(day('2026-11-09'));
    http.expectOne('api/me/balance').flush({ balanceMinutes: 0, asOf: '2026-11-08' });
    expect(c.date()).toBe('2026-11-09');
    // Anderes Jahr → Urlaubskonto dieses Jahres laden; im selben Jahr nicht erneut
    params.next(convertToParamMap({ date: '2025-12-31' }));
    http.expectOne('api/days/2025-12-31').flush(day('2025-12-31'));
    http.expectOne('api/me/balance').flush({ balanceMinutes: 0, asOf: '2026-11-08' });
    http.expectOne('api/me/vacation?year=2025').flush(vacationAccount({ year: 2025 }));
    expect(c.vacation()?.year).toBe(2025);
    expect(c.signClass(0)).toBe('');
    expect(c.signClass(-1)).toBe('negative');
  });

  it('lädt laufende Tage minütlich neu und zeigt Ladefehler', () => {
    const today = localIsoDate(new Date());
    const c = create(null, day(today, { running: true }));
    expect(c.isToday()).toBe(true);
    c.tick();
    http.expectOne(`api/days/${today}`).flush({ error: 'Weg' }, { status: 500, statusText: 'x' });
    http.expectOne('api/me/balance').flush({ balanceMinutes: 0, asOf: today });
    expect(text()).toContain('Weg');
    // Saldo enthält den heutigen Tag nicht doppelt, wenn asOf schon heute ist
    expect(c.balanceToday()).toBe(0);
  });

  it('lässt sich vollständig über die Oberfläche bedienen', async () => {
    const c = create();
    await fixture.whenStable();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const root = el();

    root.querySelector<HTMLButtonElement>('[aria-label="Vorheriger Tag"]')!.click();
    root.querySelector<HTMLButtonElement>('[aria-label="Nächster Tag"]')!.click();
    enter(root.querySelector('[aria-label="Datum wählen"]'), '2026-10-01');
    expect(navigate).toHaveBeenCalledWith(['day', '2026-10-01']);

    enter(root.querySelector('.stamp-row input'), '06:30');
    expect(c.stampTime).toBe('06:30');

    enter(root.querySelector('.field.grow input[maxlength="500"]'), 'Notiz');
    expectChange('PATCH', `api/days/${DATE}`, { note: 'Notiz' });

    const add = root.querySelectorAll<HTMLInputElement>('details input');
    enter(add[0], '18:00');
    enter(add[1], '19:00');
    fixture.detectChanges();
    clickButton(root, 'Hinzufügen');
    expectChange('POST', `api/days/${DATE}/stamps`, { start: '18:00', end: '19:00' });

    root.querySelector<HTMLButtonElement>('[aria-label="Stempel löschen"]')!.click();

    const select = root.querySelector<HTMLSelectElement>('.booking-form select')!;
    select.value = select.options[1]!.value;
    select.dispatchEvent(new Event('change'));
    expect(c.bookingPackageId).toBe(11);
    const stepper = root.querySelectorAll<HTMLButtonElement>('.booking-form .stepper button');
    stepper[1]!.click();
    stepper[0]!.click();
    stepper[0]!.click();
    expect(c.bookingQuarters()).toBe(3);
    clickButton(root, 'Rest');
    expect(c.bookingQuarters()).toBe(4);
    enter(root.querySelector('[placeholder="Kommentar (optional)"]'), 'Meeting');
    clickButton(root, 'Buchen');
    expectChange('POST', `api/days/${DATE}/bookings`, {
      workPackageId: 11,
      quarters: 4,
      comment: 'Meeting',
    });

    root.querySelector<HTMLButtonElement>('.bookings [aria-label="0,25 h weniger"]')!.click();
    expectChange('PUT', 'api/bookings/5', { quarters: 29 });
  });
});
