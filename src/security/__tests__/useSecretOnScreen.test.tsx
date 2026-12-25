import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Alert } from 'react-native';

const mockCapture = {
  prevent: jest.fn(async (_key?: string) => undefined),
  allow: jest.fn(async (_key?: string) => undefined),
  listener: null as null | (() => void),
  removed: 0,
};

jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: (key?: string) => mockCapture.prevent(key),
  allowScreenCaptureAsync: (key?: string) => mockCapture.allow(key),
  addScreenshotListener: (listener: () => void) => {
    mockCapture.listener = listener;
    return { remove: () => (mockCapture.removed += 1) };
  },
}));

/* eslint-disable import/first */
import { useSecretOnScreen } from '../useSecretOnScreen';
/* eslint-enable import/first */

function Probe({ visible }: { visible: boolean }) {
  useSecretOnScreen(visible);
  return null;
}

beforeEach(() => {
  mockCapture.prevent.mockClear();
  mockCapture.allow.mockClear();
  mockCapture.listener = null;
  mockCapture.removed = 0;
});

describe('useSecretOnScreen', () => {
  it('keeps overlapping screens independent during navigation', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<><Probe visible /><Probe visible /></>);
    });
    const [first, second] = mockCapture.prevent.mock.calls;
    expect(first?.[0]).not.toEqual(second?.[0]);
    act(() => tree.update(<><Probe visible={false} /><Probe visible /></>));
    expect(mockCapture.allow).toHaveBeenCalledWith(first?.[0]);
    expect(mockCapture.allow).not.toHaveBeenCalledWith(second?.[0]);
    act(() => tree.unmount());
  });

  it('blocks capture only while the phrase is visible, and lifts it after', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(<Probe visible={false} />);
    });
    expect(mockCapture.prevent).not.toHaveBeenCalled();

    act(() => tree.update(<Probe visible />));
    expect(mockCapture.prevent).toHaveBeenCalledTimes(1);

    act(() => tree.update(<Probe visible={false} />));
    expect(mockCapture.allow).toHaveBeenCalledWith(mockCapture.prevent.mock.calls[0]?.[0]);
    expect(mockCapture.removed).toBe(1);
  });

  it('warns at once when a screenshot is taken of the phrase', () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    act(() => {
      TestRenderer.create(<Probe visible />);
    });
    act(() => mockCapture.listener?.());
    expect(alert).toHaveBeenCalledWith('Screenshot taken', expect.stringMatching(/Delete the screenshot/));
    alert.mockRestore();
  });
});
