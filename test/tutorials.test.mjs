import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TUTORIAL_SONGS } from '../public/tutorials.js';
import { isCasualChatter } from '../server/agyBridge.mjs';

describe('Interactive Song Tutorials', () => {
  it('defines 6 very different songs with unique ids, styles, keys, and BPMs', () => {
    assert.equal(TUTORIAL_SONGS.length, 6);

    const ids = new Set(TUTORIAL_SONGS.map((s) => s.id));
    const styles = new Set(TUTORIAL_SONGS.map((s) => s.style));
    const bpms = new Set(TUTORIAL_SONGS.map((s) => s.bpm));
    const keys = new Set(TUTORIAL_SONGS.map((s) => s.key));

    assert.equal(ids.size, 6, 'All 6 songs must have unique IDs');
    assert.equal(styles.size, 6, 'All 6 songs must span 6 distinct styles/genres');
    assert.equal(bpms.size, 6, 'All 6 songs should have distinct tempos');
    assert.ok(keys.size >= 5, 'Songs should cover varied keys');
  });

  it('gives every song clear, non-empty step-by-step prompts that pass chatter filtering', () => {
    for (const song of TUTORIAL_SONGS) {
      assert.ok(song.title && song.genre && song.description);
      assert.ok(Array.isArray(song.steps) && song.steps.length >= 6, `${song.title} should have at least 6 steps`);
      for (const [i, step] of song.steps.entries()) {
        assert.ok(step.title?.trim(), `${song.title} step ${i + 1} missing title`);
        assert.ok(step.prompt?.trim(), `${song.title} step ${i + 1} missing prompt`);
        assert.ok(step.tip?.trim(), `${song.title} step ${i + 1} missing tip`);
        assert.equal(
          isCasualChatter(step.prompt),
          false,
          `Tutorial prompt "${step.prompt}" must never be filtered as casual chatter`,
        );
      }
    }
  });
});
