export type BotLevelId = 'beginner' | 'easy' | 'medium' | 'hard' | 'expert';

export interface BotLevelMeta {
  readonly id: BotLevelId;
  readonly label: string;
  readonly approximateElo: number;
  readonly summary: string;
}

export interface BotProfile {
  readonly id: string;
  readonly name: string;
  readonly level: BotLevelId;
  readonly elo: number;
  readonly style: string;
  readonly thumbnailPath: string;
  readonly logoPath: string;
}

export const STOCKFISH_ATTRIBUTION = {
  name: 'Stockfish.js',
  version: '10.0.2',
  licenseName: 'GPL v3',
  licensePath: '/stockfish/Copying.txt',
  sourceUrl: 'https://github.com/niklasf/stockfish.js',
  upstreamUrl: 'https://github.com/official-stockfish/Stockfish',
} as const;

export const BOT_LEVELS: readonly BotLevelMeta[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    approximateElo: 400,
    summary: 'Relaxed play with shallow search and frequent inaccuracies.',
  },
  {
    id: 'easy',
    label: 'Easy',
    approximateElo: 800,
    summary: 'Spots basic captures while still leaving tactical openings.',
  },
  {
    id: 'medium',
    label: 'Medium',
    approximateElo: 1200,
    summary: 'Solid club-level tactics with occasional positional slips.',
  },
  {
    id: 'hard',
    label: 'Hard',
    approximateElo: 1600,
    summary: 'Sharp tactical calculation and disciplined endgames.',
  },
  {
    id: 'expert',
    label: 'Expert',
    approximateElo: 2000,
    summary: 'Deep search and relentless pressure from opening to endgame.',
  },
] as const;

const BOT_SEED: readonly {
  name: string;
  level: BotLevelId;
  style: string;
}[] = [
  // Beginner (~400)
  { name: 'MeowMate', level: 'beginner', style: 'Playful improviser' },
  { name: 'CloudPanda', level: 'beginner', style: 'Unorthodox king marcher' },
  { name: 'TwinFoxBlitz', level: 'beginner', style: 'High-risk queen gambits' },
  { name: 'MonkChaos', level: 'beginner', style: 'Wild tactical scrambles' },

  // Easy (~800)
  { name: 'BayouGator', level: 'easy', style: 'Patient counter-puncher' },
  { name: 'RainhoodGambit', level: 'easy', style: 'Tricky opening traps' },
  { name: 'Shieldmaiden', level: 'easy', style: 'Direct kingside rushes' },
  { name: 'SpeedySamurai', level: 'easy', style: 'Fast, sharp piece trades' },

  // Medium (~1200)
  { name: 'StagSage', level: 'medium', style: 'Endgame & positional clarity' },
  { name: 'OwlProdigy', level: 'medium', style: 'Calculated central pressure' },
  { name: 'StormEagle', level: 'medium', style: 'Relentless open-file play' },
  { name: 'VortexWizard', level: 'medium', style: 'Daring sacrifices' },

  // Hard (~1600)
  { name: 'PyreDragon', level: 'hard', style: 'Dynamic attacking initiative' },
  { name: 'SavannaKing', level: 'hard', style: 'Concrete deep calculation' },
  { name: 'VoltTiger', level: 'hard', style: 'Rapid tactical precision' },
  { name: 'PhoenixFury', level: 'hard', style: 'Fearless king hunts' },

  // Expert (~2000)
  { name: 'FrostGrizzly', level: 'expert', style: 'Crushing central domination' },
  { name: 'AuroraWolf', level: 'expert', style: 'Squeezes every small edge' },
  { name: 'AstralMind', level: 'expert', style: 'Cold algorithmic control' },
  { name: 'MechaShark', level: 'expert', style: 'Max-pressure tactical hunter' },
] as const;

const LEVEL_ELO: Record<BotLevelId, number> = Object.fromEntries(
  BOT_LEVELS.map((l) => [l.id, l.approximateElo])
) as Record<BotLevelId, number>;

export const BOTS: readonly BotProfile[] = BOT_SEED.map((bot) => ({
  id: bot.name.toLowerCase(),
  name: bot.name,
  level: bot.level,
  elo: LEVEL_ELO[bot.level],
  style: bot.style,
  thumbnailPath: `/assets/bots/thumbs/${bot.name}.webp`,
  logoPath: `/assets/bots/${bot.name}.png`,
}));

export function getBotsForLevel(level: BotLevelId): BotProfile[] {
  return BOTS.filter((b) => b.level === level);
}

export function getBotById(id: string): BotProfile | undefined {
  return BOTS.find((b) => b.id === id);
}

