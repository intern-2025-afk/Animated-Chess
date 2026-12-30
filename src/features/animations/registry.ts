import {
  celestialAscensionAnimation,
  holyBeamAnimation,
  lightningStrikeAnimation,
  soulExtractionAnimation,
} from './bishopAnimations.ts';
import { checkmateFinisherAnimation } from './checkmateFinisher.ts';
import {
  hammerSmashAnimation,
  royalExecutionAnimation,
  swordSlashAnimation,
  trapdoorDropAnimation,
} from './kingAnimations.ts';
import {
  cavalryChargeAnimation,
  horseStompAnimation,
  spinSlashAnimation,
  tornadoSweepAnimation,
} from './knightAnimations.ts';
import {
  daggerBackstabAnimation,
  pawnUprisingAnimation,
  shieldBashAnimation,
} from './pawnAnimations.ts';
import {
  blackHoleVortexAnimation,
  freezeShatterAnimation,
  magicBurstAnimation,
  meteorStrikeAnimation,
} from './queenAnimations.ts';
import {
  cannonBlastAnimation,
  catapultStrikeAnimation,
  earthquakeSwallowAnimation,
  towerCrushAnimation,
} from './rookAnimations.ts';
import { spearThrustAnimation } from './spearThrust.ts';
import type { AnimationId, CaptureAnimation } from './types.ts';

const IMPLEMENTED_ANIMATIONS: Partial<Record<AnimationId, CaptureAnimation>> = {
  // Batch 1: Pawn (4/4)
  'spear-thrust': spearThrustAnimation,
  'dagger-backstab': daggerBackstabAnimation,
  'shield-bash': shieldBashAnimation,
  'pawn-uprising': pawnUprisingAnimation,

  // Batch 2: Knight (4/4)
  'cavalry-charge': cavalryChargeAnimation,
  'horse-stomp': horseStompAnimation,
  'tornado-sweep': tornadoSweepAnimation,
  'spin-slash': spinSlashAnimation,

  // Batch 3: Bishop (4/4)
  'holy-beam': holyBeamAnimation,
  'lightning-strike': lightningStrikeAnimation,
  'soul-extraction': soulExtractionAnimation,
  'celestial-ascension': celestialAscensionAnimation,

  // Batch 4: Rook (4/4)
  'tower-crush': towerCrushAnimation,
  'cannon-blast': cannonBlastAnimation,
  'catapult-strike': catapultStrikeAnimation,
  'earthquake-swallow': earthquakeSwallowAnimation,

  // Batch 5: Queen (4/4)
  'magic-burst': magicBurstAnimation,
  'freeze-and-shatter': freezeShatterAnimation,
  'black-hole-vortex': blackHoleVortexAnimation,
  'meteor-strike': meteorStrikeAnimation,

  // Batch 6: King (4/4)
  'royal-execution': royalExecutionAnimation,
  'sword-slash': swordSlashAnimation,
  'hammer-smash': hammerSmashAnimation,
  'trapdoor-drop': trapdoorDropAnimation,

  // Batch 7: Checkmate Finisher (1/1)
  'checkmate-finisher': checkmateFinisherAnimation,
};

export function getImplementedAnimation(id: AnimationId): CaptureAnimation | null {
  return IMPLEMENTED_ANIMATIONS[id] ?? null;
}

export function isAnimationImplemented(id: AnimationId): boolean {
  return IMPLEMENTED_ANIMATIONS[id] !== undefined;
}
