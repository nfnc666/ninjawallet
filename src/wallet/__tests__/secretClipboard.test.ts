const mockClipboard = { value: '' };
jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async (text: string) => {
    mockClipboard.value = text;
  }),
}));

/* eslint-disable import/first */
import { copySecret, SECRET_CLIPBOARD_MS } from '../secretClipboard';
/* eslint-enable import/first */

beforeEach(() => {
  jest.useFakeTimers();
  mockClipboard.value = '';
});
afterEach(() => jest.useRealTimers());

it('empties the clipboard a minute after copying a secret', async () => {
  await copySecret('twelve secret words');
  expect(mockClipboard.value).toBe('twelve secret words');
  jest.advanceTimersByTime(SECRET_CLIPBOARD_MS - 1);
  expect(mockClipboard.value).toBe('twelve secret words');
  jest.advanceTimersByTime(1);
  expect(mockClipboard.value).toBe('');
});

it('counts the minute from the latest copy', async () => {
  await copySecret('first');
  jest.advanceTimersByTime(SECRET_CLIPBOARD_MS / 2);
  await copySecret('second');
  jest.advanceTimersByTime(SECRET_CLIPBOARD_MS / 2);
  expect(mockClipboard.value).toBe('second');
  jest.advanceTimersByTime(SECRET_CLIPBOARD_MS / 2);
  expect(mockClipboard.value).toBe('');
});
