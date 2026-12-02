/** Separate from tag colours: muted hues that stay distinct next to each other. */
const AVATAR_COLORS = [
  '#0f766e', // teal
  '#2f6fb3', // blue
  '#7c4dbd', // violet
  '#b83e7c', // pink
  '#047857', // emerald
  '#c2410c', // terracotta
  '#4657c9', // indigo
  '#56647a', // slate
];

/** Keep the hash and palette order stable so user colours survive reloads. */
export function userAvatarStyle(userId: string) {
  let hash = 2166136261;
  for (let index = 0; index < userId.length; index++) {
    hash = Math.imul(hash ^ userId.charCodeAt(index), 16777619);
  }
  return { background: AVATAR_COLORS[(hash >>> 0) % AVATAR_COLORS.length], color: '#ffffff' };
}
