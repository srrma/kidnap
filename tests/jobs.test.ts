import { describe, expect, it } from 'vitest';
import { createChrome } from './helpers/chrome';

/* src/platform.ts binds the API at import time, and src/background/jobs.ts
   touches api.downloads at module scope, so the fake must exist first. */
createChrome();
const { markOrphans } = await import('../src/background/jobs');

const NOW = 1_750_000_000_000;
const FRESH = `st-${NOW.toString(36)}-1`;
const STALE = `st-${(NOW - 60_000).toString(36)}-1`;

function stream(id: string, state: 'queued' | 'fetching' | 'done' | 'failed' | 'canceled') {
  return {
    id,
    itemId: 'i1',
    url: 'https://c.example/master.m3u8',
    filename: 'master.mp4',
    kind: 'hls' as const,
    state,
    progress: 0.4,
  };
}

describe('stream jobs owned by a dead assembler', () => {
  it('fails a fetching job no live assembler can be working on', () => {
    const [out] = markOrphans([stream(STALE, 'fetching')], NOW);
    expect(out?.state).toBe('failed');
    expect(out?.error).toBeTruthy();
  });

  it('fails a queued job the same way', () => {
    const [out] = markOrphans([stream(STALE, 'queued')], NOW);
    expect(out?.state).toBe('failed');
  });

  it('leaves a job the assembler may still be starting', () => {
    const rows = markOrphans([stream(FRESH, 'fetching'), stream(FRESH, 'queued')], NOW);
    expect(rows.map((row) => row.state)).toEqual(['fetching', 'queued']);
  });

  it('leaves terminal jobs alone', () => {
    const rows = markOrphans(
      [stream(STALE, 'done'), stream(STALE, 'failed'), stream(STALE, 'canceled')],
      NOW,
    );
    expect(rows.map((row) => row.state)).toEqual(['done', 'failed', 'canceled']);
  });

  it('treats an id it cannot read as ancient', () => {
    const [out] = markOrphans([stream('st-not-a-stamp-9', 'fetching')], NOW);
    expect(out?.state).toBe('failed');
  });
});
