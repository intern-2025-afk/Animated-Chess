import { useState } from 'react';
import { SOUND_CREDITS } from '../../config/credits.ts';
import type { AppSettings } from '../settings/types.ts';
import {
  getAudioPlayLog,
  playSpriteCuePreview,
  stopAllAudio,
} from './soundEngine.ts';
import { AUDIO_SPRITE_OFFSETS } from './soundSpriteMap.ts';

interface SoundTestPageProps {
  settings: AppSettings;
  onBack: () => void;
}

const GAMEPLAY_CUES = [
  'move',
  'move_2',
  'move_3',
  'capture',
  'capture_2',
  'capture_3',
  'check',
  'game_start',
  'game_end',
  'low_time',
  'ui_click',
] as const;

export function SoundTestPage({ settings, onBack }: SoundTestPageProps) {
  const [pan, setPan] = useState(0);
  const [rate, setRate] = useState(1);
  const [lastCue, setLastCue] = useState<string>('None');

  const allKeys = Object.keys(AUDIO_SPRITE_OFFSETS);
  const effectKeys = allKeys.filter((k) => !(GAMEPLAY_CUES as readonly string[]).includes(k));

  const triggerCue = (key: string) => {
    const bus = key === 'ui_click' ? 'ui' : 'effects';
    playSpriteCuePreview(key, pan, rate, bus);
    setLastCue(`${key} (pan ${pan.toFixed(2)}, rate ${rate.toFixed(2)}×)`);
  };

  return (
    <section className="sound-test-page" aria-labelledby="sound-test-title">
      <div className="game-topbar">
        <div className="game-heading-group">
          <button type="button" className="btn-secondary btn-sm" onClick={onBack}>
            Back
          </button>
          <div>
            <h1 id="sound-test-title" className="game-title">
              Sound Test
            </h1>
            <p className="game-status-line">
              Effects: {Math.round(settings.soundVolume * 100)}% • Interface:{' '}
              {Math.round(settings.uiVolume * 100)}% • Last played: {lastCue}
            </p>
          </div>
        </div>
        <button type="button" className="btn-secondary btn-sm" onClick={stopAllAudio}>
          Stop all
        </button>
      </div>

      <div className="sound-test-controls">
        <label className="setting-copy" htmlFor="sound-test-pan">
          <span className="setting-label">Stereo pan ({pan.toFixed(2)})</span>
          <input
            id="sound-test-pan"
            type="range"
            min={-1}
            max={1}
            step={0.1}
            value={pan}
            onChange={(e) => setPan(Number(e.target.value))}
          />
        </label>

        <label className="setting-copy" htmlFor="sound-test-rate">
          <span className="setting-label">Pitch / rate ({rate.toFixed(2)}×)</span>
          <input
            id="sound-test-rate"
            type="range"
            min={0.75}
            max={1.25}
            step={0.05}
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
          />
        </label>
      </div>

      <div className="sound-test-section">
        <h2 className="sidebar-heading">Board &amp; Interface Cues</h2>
        <div className="sound-test-grid">
          {GAMEPLAY_CUES.map((key) => {
            const [, dur] = AUDIO_SPRITE_OFFSETS[key] ?? [0, 0];
            return (
              <button
                key={key}
                type="button"
                className="btn-secondary btn-sm sound-cue-btn"
                onClick={() => triggerCue(key)}
              >
                <span>{key}</span>
                <span className="sound-cue-dur">{dur} ms</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="sound-test-section">
        <h2 className="sidebar-heading">Capture Effect Cues</h2>
        <div className="sound-test-grid">
          {effectKeys.map((key) => {
            const [, dur] = AUDIO_SPRITE_OFFSETS[key] ?? [0, 0];
            return (
              <button
                key={key}
                type="button"
                className="btn-secondary btn-sm sound-cue-btn"
                onClick={() => triggerCue(key)}
              >
                <span>{key}</span>
                <span className="sound-cue-dur">{dur} ms</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="sound-test-section">
        <h2 className="sidebar-heading">Recent playback log ({getAudioPlayLog().length})</h2>
        <p className="setting-desc">All recordings sourced under CC0 1.0 ({SOUND_CREDITS.length} entries).</p>
      </div>
    </section>
  );
}

