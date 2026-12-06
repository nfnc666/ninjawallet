import React from 'react';
import { AccessibilityInfo, Animated, Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { Rise, Shake, Skeleton, staggerDelay, useDrawIn } from '../index';

jest.useFakeTimers();

// Under Jest there is no native animation driver, so a value handed to it
// never moves. Running the same animations on the JavaScript driver lets the
// tests watch them; duration, delay, easing and target are untouched.
const realTiming = Animated.timing;
jest
  .spyOn(Animated, 'timing')
  .mockImplementation((value, config) => realTiming(value, { ...config, useNativeDriver: false }));

const reduceMotion = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled');
jest
  .spyOn(AccessibilityInfo, 'addEventListener')
  .mockReturnValue({ remove: jest.fn() } as never);

let tree: TestRenderer.ReactTestRenderer | null = null;
let mountedElement: React.ReactElement | null = null;

async function mount(element: React.ReactElement) {
  mountedElement = element;
  await act(async () => {
    tree = TestRenderer.create(element);
  });
  return tree as TestRenderer.ReactTestRenderer;
}

/**
 * Lets `ms` pass, then renders again. An animated value changes without a
 * render, and the test renderer only reads it when it renders — so without the
 * second step every assertion would be looking at the first frame.
 */
function advance(ms: number) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
  act(() => {
    tree?.update(mountedElement as React.ReactElement);
  });
}

/** The flattened style of the outermost animated view. */
function styleOf(renderer: TestRenderer.ReactTestRenderer): Record<string, unknown> {
  const node = renderer.toJSON() as unknown as { props: { style: unknown } };
  const flat: Record<string, unknown> = {};
  const walk = (style: unknown) => {
    if (Array.isArray(style)) style.forEach(walk);
    else if (style !== null && typeof style === 'object') Object.assign(flat, style);
  };
  walk(node.props.style);
  return flat;
}

beforeEach(() => {
  reduceMotion.mockResolvedValue(false);
});

afterEach(() => {
  act(() => {
    tree?.unmount();
    tree = null;
    jest.clearAllTimers();
  });
});

describe('staggerDelay', () => {
  it('spaces items out in order', () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(2)).toBeGreaterThan(staggerDelay(1));
  });

  it('stops growing, so a long list does not take seconds to appear', () => {
    expect(staggerDelay(500)).toBe(staggerDelay(8));
    expect(staggerDelay(500)).toBeLessThan(600);
  });

  it('adds a base delay and ignores a negative index', () => {
    expect(staggerDelay(0, 120)).toBe(120);
    expect(staggerDelay(-3)).toBe(0);
  });
});

describe('Rise', () => {
  it('starts invisible and below its place, and ends visible and in it', async () => {
    const renderer = await mount(
      <Rise>
        <Text>hello</Text>
      </Rise>,
    );
    expect(styleOf(renderer).opacity).toBe(0);

    advance(1000);
    const settled = styleOf(renderer);
    expect(settled.opacity).toBe(1);
    expect(settled.transform).toEqual([{ translateY: 0 }]);
  });

  it('waits for its delay', async () => {
    const renderer = await mount(
      <Rise delay={400}>
        <Text>hello</Text>
      </Rise>,
    );
    advance(200);
    expect(styleOf(renderer).opacity).toBe(0);
  });

  it('does not move when Reduce Motion is on', async () => {
    reduceMotion.mockResolvedValue(true);
    const renderer = await mount(
      <Rise distance={40}>
        <Text>hello</Text>
      </Rise>,
    );
    // Mid-flight, where an unreduced Rise is still offset — see the next test.
    advance(60);
    expect(styleOf(renderer).transform).toEqual([{ translateY: 0 }]);
  });

  it('is offset mid-flight when Reduce Motion is off', async () => {
    const renderer = await mount(
      <Rise distance={40}>
        <Text>hello</Text>
      </Rise>,
    );
    advance(60);
    const [{ translateY }] = styleOf(renderer).transform as [{ translateY: number }];
    expect(translateY).toBeGreaterThan(0);
  });

  it('still renders its children whatever the animation is doing', async () => {
    const renderer = await mount(
      <Rise>
        <Text>the balance</Text>
      </Rise>,
    );
    expect(renderer.root.findByType(Text).props.children).toBe('the balance');
  });
});

describe('Shake', () => {
  it('holds still until something is rejected', async () => {
    const renderer = await mount(
      <Shake trigger={0}>
        <Text>field</Text>
      </Shake>,
    );
    advance(500);
    expect(styleOf(renderer).transform).toEqual([{ translateX: 0 }]);
  });

  it('moves when rejected, then returns exactly to rest', async () => {
    const renderer = await mount(
      <Shake trigger={1}>
        <Text>field</Text>
      </Shake>,
    );
    advance(40);
    expect(styleOf(renderer).transform).not.toEqual([{ translateX: 0 }]);
    advance(1000);
    expect(styleOf(renderer).transform).toEqual([{ translateX: 0 }]);
  });
});

describe('Skeleton', () => {
  it('announces itself as loading rather than as a value', async () => {
    const renderer = await mount(<Skeleton width={120} height={20} />);
    const node = renderer.toJSON() as unknown as { props: { accessibilityLabel: string } };
    expect(node.props.accessibilityLabel).toBe('Loading');
  });
});

describe('useDrawIn', () => {
  function Probe({ onValue }: { onValue: (value: Animated.Value) => void }) {
    onValue(useDrawIn('series'));
    return null;
  }

  it('runs from nothing to fully drawn', async () => {
    let value: Animated.Value | null = null;
    await mount(<Probe onValue={(next) => (value = next)} />);
    advance(2000);
    expect((value as unknown as { __getValue: () => number }).__getValue()).toBe(1);
  });

  it('is fully drawn at once when Reduce Motion is on', async () => {
    reduceMotion.mockResolvedValue(true);
    let value: Animated.Value | null = null;
    await mount(<Probe onValue={(next) => (value = next)} />);
    expect((value as unknown as { __getValue: () => number }).__getValue()).toBe(1);
  });
});

describe('PressableScale', () => {
  it('puts the caller\'s layout style on the element the parent lays out', async () => {
    // A row of buttons shares its width through `flex: 1`. If that style ends
    // up on an inner view, every button shrinks to its label.
    const { PressableScale } = jest.requireActual('../index') as typeof import('../index');
    const renderer = await mount(
      <PressableScale style={{ flex: 1 }}>
        <Text>Send</Text>
      </PressableScale>,
    );
    expect(styleOf(renderer).flex).toBe(1);
  });
});
