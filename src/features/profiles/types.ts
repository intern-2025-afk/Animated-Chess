export interface PlayerProfile {
  id: string;
  name: string;
  avatarUrl: string;
  elo: number;
}

export interface LocalMatchProfiles {
  white: PlayerProfile;
  black: PlayerProfile;
}

