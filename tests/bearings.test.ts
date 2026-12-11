import { describe, expect, it } from 'vitest';
import { azimuth, bearingDiff, compassPoint, bearingToYaw, formatBearing, onTarget, turnDegrees, wrapDeg, yawToBearing } from '../src/lookout/bearings';

describe('fire finder bearings', () => {
  it('names the nearest of the eight compass points', () => {
    expect([0, 45, 90, 135, 180, 225, 270, 315].map(compassPoint)).toEqual(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
    expect(compassPoint(325)).toBe('NW');
    expect(compassPoint(337.4)).toBe('NW');
    expect(compassPoint(337.6)).toBe('N');
    expect(compassPoint(359.9)).toBe('N');
    expect(compassPoint(-10)).toBe('N');
    expect(compassPoint(22.4)).toBe('N');
    expect(compassPoint(22.6)).toBe('NE');
  });

  it('reads clockwise from north (-Z)', () => {
    expect(azimuth(0, 0, 0, -10)).toBeCloseTo(0);
    expect(azimuth(0, 0, 10, 0)).toBeCloseTo(90);
    expect(azimuth(0, 0, 0, 10)).toBeCloseTo(180);
    expect(azimuth(0, 0, -10, 0)).toBeCloseTo(270);
    expect(azimuth(0, 0, -10, -10)).toBeCloseTo(315);
  });

  it('wraps, and goes the shorter way round', () => {
    expect(wrapDeg(-10)).toBe(350);
    expect(wrapDeg(725)).toBe(5);
    expect(bearingDiff(350, 10)).toBe(20);
    expect(bearingDiff(10, 350)).toBe(-20);
    expect(onTarget(358, 2, 4)).toBe(true);
    expect(onTarget(352, 2, 4)).toBe(false);
  });

  it('reads three whole degrees', () => {
    expect(formatBearing(7.4)).toBe('007');
    expect(formatBearing(325)).toBe('325');
    expect(formatBearing(359.7)).toBe('000');
  });

  it('turns with the view as the player does (yaw 0 looks along -Z; turning left is positive)', () => {
    expect(yawToBearing(0)).toBe(0);
    expect(yawToBearing(-Math.PI / 2)).toBeCloseTo(90);
    expect(yawToBearing(bearingToYaw(325))).toBeCloseTo(325);
    expect(turnDegrees(0.1)).toBeLessThan(0);
    // The yaw a bearing gives looks that way: (-sin yaw, -cos yaw) is the view's (x, z).
    const yaw = bearingToYaw(60);
    expect(azimuth(0, 0, -Math.sin(yaw), -Math.cos(yaw))).toBeCloseTo(60);
  });
});
