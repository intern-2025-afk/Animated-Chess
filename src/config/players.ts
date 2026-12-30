export interface AvatarEntry {
  readonly id: string;
  readonly name: string;
  readonly thumbnailPath: string;
}

export const PLAYER_ELO_RANGE = {
  min: 600,
  max: 1800,
} as const;

const AVATAR_NAMES = [
  'CrimsonCastle',
  'DarkTempo',
  'IronEndgame',
  'LoneBishop',
  'MidnightMate',
  'NightGambit',
  'PhantomPawn',
  'ShadowRook',
  'SilentKnight',
  'VelvetQueen',
] as const;

export const PLAYER_AVATARS: readonly AvatarEntry[] = AVATAR_NAMES.map((name) => ({
  id: name.toLowerCase(),
  name,
  thumbnailPath: `/assets/avatars/thumbs/${name}.webp`,
}));

