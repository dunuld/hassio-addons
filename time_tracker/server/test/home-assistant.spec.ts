import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HaEventListener, personUserId, type Socket } from '../src/home-assistant.js';

class FakeSocket implements Socket {
  onmessage: Socket['onmessage'] = null;
  onclose: Socket['onclose'] = null;
  onerror: Socket['onerror'] = null;
  sent: Record<string, unknown>[] = [];
  closed = false;
  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close() {
    this.closed = true;
  }
  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  ready() {
    this.receive({ type: 'auth_required' });
    this.receive({ type: 'auth_ok' });
    this.receive({ id: 1, type: 'result', success: true });
  }
}

describe('personUserId', () => {
  const reply = (status: number, body: object = {}) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it('liest user_id der person-Entität', async () => {
    const fetchFn = reply(200, { attributes: { user_id: 'u1' } });
    expect(await personUserId('person.anna', 'tok', fetchFn, 'http://ha/api')).toBe('u1');
    expect(fetchFn).toHaveBeenCalledWith(
      'http://ha/api/states/person.anna',
      expect.objectContaining({ headers: { Authorization: 'Bearer tok' } }),
    );
  });

  it('behandelt fehlende Zuordnung und Fehler', async () => {
    expect(await personUserId('person.a', 't', reply(200, { attributes: {} }))).toBeNull();
    await expect(personUserId('person.a', 't', reply(404))).rejects.toThrow('gibt es');
    await expect(personUserId('person.a', 't', reply(502))).rejects.toThrow('502');
  });
});

describe('HaEventListener', () => {
  let sockets: FakeSocket[];
  let events: unknown[];
  let logs: string[];
  let listener: HaEventListener;

  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    events = [];
    logs = [];
    listener = new HaEventListener({
      token: 'tok',
      eventType: 'test_event',
      onEvent: (data) => events.push(data),
      log: (m) => logs.push(m),
      connect: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
    });
    listener.start();
  });
  afterEach(() => {
    listener.stop();
    vi.useRealTimers();
  });

  it('meldet sich an, abonniert das Event und reicht Daten weiter', () => {
    sockets[0]!.ready();
    expect(sockets[0]!.sent).toEqual([
      { type: 'auth', access_token: 'tok' },
      { id: 1, type: 'subscribe_events', event_type: 'test_event' },
    ]);
    sockets[0]!.receive({ id: 1, type: 'event', event: { data: { a: 1 } } });
    sockets[0]!.onmessage?.({ data: 'kein JSON' });
    expect(events).toEqual([{ a: 1 }]);
  });

  it('verbindet sich mit wachsendem Abstand neu und meldet den Ausfall einmal', () => {
    sockets[0]!.ready();
    sockets[0]!.onclose?.();
    vi.advanceTimersByTime(5_000);
    expect(sockets).toHaveLength(2);
    sockets[1]!.onerror?.();
    vi.advanceTimersByTime(5_000);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(5_000);
    expect(sockets).toHaveLength(3);
    expect(logs.filter((m) => m.includes('nicht verfügbar'))).toHaveLength(1);
    sockets[2]!.ready();
    expect(sockets[2]!.sent[1]).toMatchObject({ id: 1, type: 'subscribe_events' });
    expect(logs.at(-1)).toContain('bereit');
  });

  it('erkennt eine tote Verbindung am ausbleibenden Pong', () => {
    sockets[0]!.ready();
    vi.advanceTimersByTime(30_000);
    expect(sockets[0]!.sent.at(-1)).toEqual({ id: 2, type: 'ping' });
    sockets[0]!.receive({ id: 2, type: 'pong' });
    vi.advanceTimersByTime(30_000);
    expect(sockets[0]!.closed).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(sockets[0]!.closed).toBe(true);
  });

  it('versucht es nach abgelehnter Anmeldung oder abgelehntem Abo erneut', () => {
    sockets[0]!.receive({ type: 'auth_invalid' });
    expect(logs.at(-1)).toContain('Anmeldung abgelehnt');
    vi.advanceTimersByTime(5_000);
    sockets[1]!.receive({ id: 1, type: 'result', success: false });
    expect(sockets[1]!.closed).toBe(true);
  });

  it('verbindet sich nach stop() nicht mehr', () => {
    sockets[0]!.onclose?.();
    listener.stop();
    vi.advanceTimersByTime(600_000);
    expect(sockets).toHaveLength(1);
  });
});
