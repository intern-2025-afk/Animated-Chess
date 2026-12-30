export interface SoundCreditEntry {
  readonly label: string;
  readonly creator: string;
  readonly license: 'CC0 1.0';
  readonly sourceUrl: string;
}

export const APP_LICENSE = {
  codeLicense: 'GNU GPL v3.0',
  codeLicensePath: '/LICENSE.txt',
  artworkLicense: 'All rights reserved (Artwork Notice)',
  artworkLicensePath: '/ARTWORK-LICENSE.md',
  gplCanonicalUrl: 'https://www.gnu.org/licenses/gpl-3.0.html',
} as const;

export const ENGINE_CREDIT = {
  name: 'Stockfish.js 10.0.2',
  license: 'GNU GPL v3',
  licensePath: '/stockfish/Copying.txt',
  sourceUrl: 'https://github.com/niklasf/stockfish.js',
  upstreamUrl: 'https://github.com/official-stockfish/Stockfish',
} as const;

export const FONT_CREDITS = [
  {
    family: 'Plus Jakarta Sans',
    role: 'Headings, interface, and body copy',
    license: 'SIL Open Font License 1.1',
    sourceUrl: 'https://github.com/tokotype/PlusJakartaSans',
  },
] as const;

export const SOUND_CREDITS: readonly SoundCreditEntry[] = [
  {
    label: 'Wood move placement (take 1)',
    creator: 'mh2o',
    license: 'CC0 1.0',
    sourceUrl: 'https://freesound.org/people/mh2o/sounds/351518/',
  },
  {
    label: 'Wood move placement (take 2)',
    creator: 'Kenney (50 RPG Sound Effects)',
    license: 'CC0 1.0',
    sourceUrl: 'https://opengameart.org/content/50-rpg-sound-effects',
  },
  {
    label: 'Wood move placement (take 3)',
    creator: 'rubberduck (100 CC0 SFX)',
    license: 'CC0 1.0',
    sourceUrl: 'https://opengameart.org/content/100-cc0-sfx',
  },
  {
    label: 'Capture knock (take 1)',
    creator: 'alegemaate',
    license: 'CC0 1.0',
    sourceUrl: 'https://freesound.org/people/alegemaate/sounds/364699/',
  },
  {
    label: 'Capture knock (take 2)',
    creator: 'rubberduck (100 CC0 SFX #2)',
    license: 'CC0 1.0',
    sourceUrl: 'https://opengameart.org/content/100-cc0-sfx-2',
  },
  {
    label: 'Capture knock (take 3)',
    creator: 'rubberduck (75 CC0 breaking/falling/hit)',
    license: 'CC0 1.0',
    sourceUrl: 'https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx',
  },
  {
    label: 'Soft check cue & clock alert',
    creator: 'OpenGameArt CC0 Bell & UI Notification Packs',
    license: 'CC0 1.0',
    sourceUrl: 'https://opengameart.org/content/bell-dingschimes',
  },
  {
    label: 'Interface click & start chime',
    creator: 'OpenGameArt UI Sound Effects (CC0)',
    license: 'CC0 1.0',
    sourceUrl:
      'https://opengameart.org/content/ui-sound-effects-button-clicks-user-feedback-notifications',
  },
  {
    label: 'Match end piano cadence & victory fanfare',
    creator: 'FlabbyWalls (Win Jingle) & Classic Fanfare Lick',
    license: 'CC0 1.0',
    sourceUrl: 'https://opengameart.org/content/win-jingle',
  },
  {
    label: 'Blades, swings, impacts, thunder, glass & air whooshes',
    creator: 'rubberduck & Kenney (OpenGameArt CC0 Packs)',
    license: 'CC0 1.0',
    sourceUrl: 'https://opengameart.org/content/80-cc0-rpg-sfx',
  },
  {
    label: 'Magic shimmer, freeze, ice shatter & electric arc',
    creator: 'OpenGameArt CC0 Spell & Electricity Packs',
    license: 'CC0 1.0',
    sourceUrl: 'https://opengameart.org/content/magic-spell-sfx',
  },
  {
    label: 'Horse trot, horse whinny, horn, cannon, war drums & heartbeat',
    creator: 'tuesdayal & OpenGameArt CC0 contributors',
    license: 'CC0 1.0',
    sourceUrl: 'https://freesound.org/people/tuesdayal/sounds/114586/',
  },
] as const;

