import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRecordForm, type SubmitOptions } from '../record-form';
import { createSender, refusal } from '../requests';

type Values = { name: string; note: string };
type Item = Values & { id: string; revision: number };

const fetchMock = vi.fn<typeof fetch>();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const sent = (index: number) => JSON.parse(String(fetchMock.mock.calls[index]![1]!.body));
const stored = (overrides: Partial<Item> = {}): Item => ({ id: '1', name: 'Contoh', note: '', revision: 1, ...overrides });
const conflict = () => json(409, { ok: false, code: 'conflict', error: 'Diubah orang lain.', currentRevision: 2 });

/** Something that ends when the test says so. */
function later<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

let onSaved: ReturnType<typeof vi.fn<SubmitOptions<Values, Item>['onSaved']>>;
let options: SubmitOptions<Values, Item>;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  onSaved = vi.fn();
  options = {
    send: createSender(),
    url: '/api/business/contoh',
    toBody: (values) => values,
    latest: {
      url: '/api/business/contoh/1',
      read: ({ name, note, revision }: Item) => ({ values: { name, note }, revision }),
    },
    onSaved,
  };
});
afterEach(() => vi.unstubAllGlobals());

const newForm = () => createRecordForm<Values>({ values: { name: '', note: '' } });
const changeForm = () => createRecordForm<Values>({ values: { name: 'Contoh', note: '' }, revision: 1 });

it('sends a new record as input and hands over the answer with what was sent', async () => {
  const form = newForm();
  form.set('name', 'Contoh');
  fetchMock.mockResolvedValueOnce(json(201, { ok: true, value: stored() }));
  await form.submit(options);
  expect(fetchMock.mock.calls[0]![1]!.method).toBe('POST');
  expect(sent(0)).toMatchObject({ input: { name: 'Contoh', note: '' } });
  expect(onSaved).toHaveBeenCalledExactlyOnceWith(stored(), { name: 'Contoh', note: '' });
  expect(form.getState()).toMatchObject({ busy: false, refusal: null, failures: 0 });
});

it('stays busy until onSaved is done, so a second click stores nothing', async () => {
  const form = newForm();
  const after = later<void>();
  onSaved.mockReturnValueOnce(after.promise);
  fetchMock.mockImplementation(async () => json(201, { ok: true, value: stored() }));
  const saving = form.submit(options);
  await form.submit(options);
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(form.getState().busy).toBe(true);
  await form.submit(options);
  after.resolve();
  await saving;
  expect(form.getState().busy).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('says that it is stored when what comes after the save breaks', async () => {
  const form = newForm();
  onSaved.mockRejectedValueOnce(new Error('rusak'));
  fetchMock.mockResolvedValueOnce(json(201, { ok: true, value: stored() }));
  await form.submit(options);
  expect(form.getState()).toMatchObject({ busy: false, refusal: { code: 'saved_only' }, failures: 1 });
});

it.each([
  ['a new record', newForm],
  ['a change', changeForm],
])('does not send %s again once it is stored, also after an edit', async (_name, makeForm) => {
  const form = makeForm();
  onSaved.mockRejectedValueOnce(new Error('rusak'));
  fetchMock.mockImplementation(async () => json(200, { ok: true, value: stored() }));
  await form.submit(options);
  form.set('name', 'Contoh Dua');
  await form.submit(options);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  // One more failure moves the focus back to the message, which says what to do.
  expect(form.getState()).toMatchObject({ busy: false, refusal: { code: 'saved_only' }, failures: 2 });
});

it('keeps the input after a lost answer and cannot store a corrected version twice', async () => {
  const form = newForm();
  form.set('name', 'Contoh');
  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  await form.submit(options);
  expect(form.getState()).toMatchObject({ values: { name: 'Contoh' }, refusal: { status: 0 }, busy: false });
  form.set('name', 'Contoh Dua');
  fetchMock.mockResolvedValueOnce(json(422, { ok: false, code: 'operation_reused', error: 'x' }));
  await form.submit(options);
  expect(sent(1).operationId).toBe(sent(0).operationId);
  expect(form.getState()).toMatchObject({ values: { name: 'Contoh Dua' }, refusal: { code: 'operation_reused' } });
  expect(onSaved).not.toHaveBeenCalled();
});

it('marks refused fields and clears a mark when that field changes', async () => {
  const form = newForm();
  const issues = { 'input.name': 'Wajib diisi.', 'input.note': 'Salah.' };
  fetchMock.mockResolvedValueOnce(json(400, { ok: false, code: 'invalid_input', error: 'Periksa', issues }));
  await form.submit(options);
  form.set('name', 'Contoh');
  expect(form.getState().refusal!.issues).toEqual({ note: 'Salah.' });
});

it('after a conflict keeps what was typed, also while the latest values were on their way', async () => {
  const form = changeForm();
  form.set('name', 'Isian saya');
  const reading = later<Response>();
  fetchMock.mockResolvedValueOnce(conflict()).mockReturnValueOnce(reading.promise);
  const saving = form.submit(options);
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  form.set('name', 'Isian saya yang lebih panjang');
  reading.resolve(json(200, { ok: true, value: stored({ name: 'Orang lain', note: 'Baru', revision: 2 }) }));
  await saving;
  expect(form.getState()).toMatchObject({
    values: { name: 'Isian saya yang lebih panjang', note: 'Baru' },
    stored: { name: 'Orang lain', note: 'Baru' },
    conflict: {
      differences: [
        { name: 'name', latest: 'Orang lain', kept: 'Isian saya yang lebih panjang' },
        { name: 'note', latest: 'Baru', kept: null },
      ],
    },
    busy: false,
  });

  fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: stored({ revision: 3 }) }));
  await form.submit(options);
  expect(sent(2)).toMatchObject({ expectedRevision: 2, patch: { name: 'Isian saya yang lebih panjang', note: 'Baru' } });
  expect(form.getState().conflict).toBeNull();
});

it('keeps the form as it was when the latest values cannot be read', async () => {
  const form = changeForm();
  form.set('name', 'Isian saya');
  fetchMock.mockResolvedValueOnce(conflict()).mockRejectedValueOnce(new TypeError('offline'));
  await form.submit(options);
  expect(form.getState()).toMatchObject({
    values: { name: 'Isian saya' },
    revision: 1,
    conflict: null,
    refusal: { status: 0 },
    failures: 1,
    busy: false,
  });
});

it('forgets the messages of a list as soon as something in the list changes', async () => {
  const form = createRecordForm<{ name: string; rows: string[] }>({ values: { name: '', rows: ['a', 'b'] } });
  const issues = { 'input.rows.1.number': 'Salah.', 'input.name': 'Wajib diisi.', 'input.rowsNote': 'Lain.' };
  fetchMock.mockResolvedValueOnce(json(400, { ok: false, code: 'invalid_input', error: 'Periksa.', issues }));
  await form.submit({ send: createSender(), url: '/api/business/contoh', toBody: (values) => values, onSaved: vi.fn() });
  // Without its first row, number 1 would be another row.
  form.set('rows', ['b']);
  expect(form.getState().refusal!.issues).toEqual({ name: 'Wajib diisi.', rowsNote: 'Lain.' });
});

it('sends what belongs to the request next to the patch', async () => {
  const form = changeForm();
  fetchMock.mockImplementation(async () => json(200, { ok: true, value: stored() }));
  await form.submit({ ...options, extra: { confirmBankChange: true } });
  expect(sent(0)).toEqual({ operationId: expect.any(String), expectedRevision: 1, patch: { name: 'Contoh', note: '' }, confirmBankChange: true });
});

it('goes on with what the server stored, and keeps what was typed during the save', async () => {
  const form = changeForm();
  form.set('name', ' Contoh  Dua ');
  const answer = later<Response>();
  fetchMock.mockReturnValueOnce(answer.promise);
  onSaved.mockImplementationOnce(({ name, note, revision }, sentValues) => form.accept({ name, note }, revision, sentValues));
  const saving = form.submit(options);
  form.set('note', 'Sedang diketik');
  answer.resolve(json(200, { ok: true, value: stored({ name: 'Contoh Dua', revision: 2 }) }));
  await saving;
  expect(form.getState()).toMatchObject({
    values: { name: 'Contoh Dua', note: 'Sedang diketik' },
    stored: { name: 'Contoh Dua', note: '' },
    revision: 2,
  });
  fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: stored({ revision: 3 }) }));
  await form.submit(options);
  expect(sent(1)).toMatchObject({ expectedRevision: 2, patch: { name: 'Contoh Dua', note: 'Sedang diketik' } });
});

it('sends nothing when what it needs first is refused, and says why', async () => {
  const form = newForm();
  form.set('name', 'Contoh');
  const refused = refusal('offline', 'Koneksi terputus.');
  const prepare = vi.fn().mockResolvedValueOnce(refused).mockResolvedValueOnce(null);
  await form.submit({ ...options, prepare });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(form.getState()).toMatchObject({ refusal: refused, failures: 1, busy: false, values: { name: 'Contoh' } });
  fetchMock.mockResolvedValueOnce(json(201, { ok: true, value: stored() }));
  await form.submit({ ...options, prepare });
  expect(prepare).toHaveBeenLastCalledWith({ name: 'Contoh', note: '' });
  expect(onSaved).toHaveBeenCalledTimes(1);
});

it('sends what an action asks for instead of a record, with its values', async () => {
  const form = newForm();
  form.set('note', 'Salah catat');
  fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: stored() }));
  const mutation = ({ note }: Values) => ({ method: 'POST' as const, url: '/api/business/contoh/1/void', body: { reason: note } });
  await form.submit({ ...options, mutation });
  expect(fetchMock.mock.calls[0]![0]).toBe('/api/business/contoh/1/void');
  expect(sent(0)).toEqual({ operationId: expect.any(String), reason: 'Salah catat' });
});
