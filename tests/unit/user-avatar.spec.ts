import { describe, expect, it } from 'vitest';
import { userAvatarStyle } from '../../frontend/src/lib/user-avatar';

function luminance(hex: string) {
  const channels = [1, 3, 5].map((offset) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

const IDS = Array.from(
  { length: 1000 },
  (_, index) => `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`
);

describe('user avatar colours', () => {
  it('depends only on the full user ID, regardless of iteration order or repeated calls', () => {
    const styles = new Map(IDS.map((id) => [id, userAvatarStyle(id)]));
    for (const id of [...IDS].reverse()) {
      expect(userAvatarStyle(id)).toEqual(styles.get(id));
    }
    // Lock the mapping across future reloads/releases as well as repeated calls.
    expect(userAvatarStyle('user-1')).toEqual({ background: '#047857', color: '#ffffff' });
  });

  it('spreads IDs with a shared UUID prefix across the avatar palette', () => {
    const counts = new Map<string, number>();
    for (const id of IDS) {
      const { background } = userAvatarStyle(id);
      counts.set(background, (counts.get(background) ?? 0) + 1);
    }
    expect(counts.size).toBe(8);
    for (const count of counts.values()) expect(count).toBeGreaterThan(50);
  });

  it('keeps initials above WCAG AA contrast on every opaque avatar colour in either theme', () => {
    const styles = new Map(IDS.map((id) => [userAvatarStyle(id).background, userAvatarStyle(id)]));
    for (const { background, color } of styles.values()) {
      expect(background).toMatch(/^#[0-9a-f]{6}$/i);
      const light = Math.max(luminance(background), luminance(color));
      const dark = Math.min(luminance(background), luminance(color));
      expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
