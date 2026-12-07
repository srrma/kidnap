import { beforeEach, describe, expect, it } from 'vitest';
import { createChrome } from './helpers/chrome';

const chrome = createChrome();
const bus = await import('../src/bus/protocol');

beforeEach(async () => {
  await chrome.storage.session.clear();
});

describe('the message bus', () => {
  it('answers a request with its value', async () => {
    bus.on('settings:get', () => ({ sort: 'recent' }) as never);
    const value = await bus.request('settings:get', undefined);
    expect(value).toEqual({ sort: 'recent' });
  });

  it('answers a request that carries no payload', async () => {
    bus.on('addons:markers', () => ({ markers: ['a'] }));
    const value = await bus.request('addons:markers', undefined);
    expect(value.markers).toEqual(['a']);
  });

  it('carries a payload across', async () => {
    bus.on('media:list', (payload) => ({ items: [payload.tabId] }) as never);
    const value = await bus.request('media:list', { tabId: 42 });
    expect(value.items).toEqual([42]);
  });

  it('turns a thrown error into a rejected request', async () => {
    bus.on('media:clear', () => {
      throw new Error('nope');
    });
    await expect(bus.request('media:clear', { tabId: 1 })).rejects.toThrow('nope');
  });

  it('rejects a request nobody is listening for', async () => {
    await expect(bus.request('jobs:get', { tabId: 1 })).rejects.toThrow();
  });

  it('ignores a message that is not part of the contract', async () => {
    const response = await chrome.dispatch({ to: 'not:a:message', payload: {} });
    expect(response).toEqual({ ok: false, error: 'no listener' });
  });

  it('ignores a message whose payload is not an object', async () => {
    const response = await chrome.dispatch({ to: 'media:list', payload: 'nope' });
    expect(response).toEqual({ ok: false, error: 'no listener' });
  });

  it('posts without waiting for an answer', async () => {
    let seen: string | null = null;
    bus.on('hook:media', (payload) => {
      seen = payload.url;
    });
    bus.post('hook:media', { url: 'https://c.example/a.jpg' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(seen).toBe('https://c.example/a.jpg');
  });
});
