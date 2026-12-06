import { downloadBlob } from './download';

describe('downloadBlob', () => {
  afterEach(() => vi.restoreAllMocks());

  it('klickt einen Link mit Dateinamen und gibt die Blob-URL wieder frei', () => {
    const createUrl = vi.fn(() => 'blob:test');
    const revokeUrl = vi.fn();
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const blob = new Blob(['a;b'], { type: 'text/csv' });
    downloadBlob(blob, 'x.csv');

    expect(createUrl).toHaveBeenCalledWith(blob);
    const link = click.mock.contexts[0] as HTMLAnchorElement;
    expect(link.download).toBe('x.csv');
    expect(link.href).toBe('blob:test');
    expect(revokeUrl).toHaveBeenCalledWith('blob:test');
  });
});
