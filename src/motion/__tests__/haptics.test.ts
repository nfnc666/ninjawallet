import * as Haptics from 'expo-haptics';

import { hapticError, hapticSuccess, hapticTap } from '../haptics';

describe('haptics', () => {
  it('gives a light tap, a success and an error', () => {
    hapticTap();
    hapticSuccess();
    hapticError();
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Success,
    );
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
  });

  it('never throws when the device cannot vibrate', () => {
    (Haptics.impactAsync as jest.Mock).mockRejectedValueOnce(new Error('no haptic engine'));
    expect(() => hapticTap()).not.toThrow();
  });
});
