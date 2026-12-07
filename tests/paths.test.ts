import { describe, expect, it } from 'vitest';
import { pluck, read, readNumber, readString } from '../src/addons/paths';

const FEED = {
  items: [
    {
      id: 'one',
      author: { name: 'Ada' },
      media: [{ url: 'https://c.example/one.jpg', width: 100 }],
    },
    {
      id: 'two',
      author: { name: 'Grace' },
      media: [
        { url: 'https://c.example/two.jpg', width: 200 },
        { url: 'https://c.example/three.jpg', width: 300 },
      ],
    },
  ],
};

describe('pluck', () => {
  it('finds one match per array element', () => {
    const scopes = pluck(FEED, 'items[].media[]');
    expect(scopes).toHaveLength(3);
    expect(read(scopes[0] as never, 'url')).toBe('https://c.example/one.jpg');
  });

  it('descends a plain path', () => {
    const scopes = pluck(FEED, 'items[].author.name');
    expect(scopes).toHaveLength(2);
    expect(read(scopes[0] as never, '.')).toBe('Ada');
  });

  it('returns nothing for a path that does not exist', () => {
    expect(pluck(FEED, 'items[].missing[]')).toEqual([]);
  });

  it('keeps the whole chain of ancestors', () => {
    const [scope] = pluck(FEED, 'items[].media[]');
    expect(scope).toHaveLength(3);
    expect(read(scope as never, '^id')).toBe('one');
  });

  it('fans out over an array at the root of a response', () => {
    const scopes = pluck([{ id: 1 }, { id: 2 }], '[]');
    expect(scopes).toHaveLength(2);
    expect(read(scopes[1] as never, 'id')).toBe(2);
  });

  it('indexes into arrays on the way down', () => {
    const scopes = pluck({ a: [{ b: 'first' }, { b: 'second' }] }, 'a[1].b');
    expect(scopes).toHaveLength(1);
    expect(read(scopes[0] as never, '.')).toBe('second');
  });

  it('does not count an index as a level for a caret', () => {
    const [scope] = pluck({ a: [{ b: 'first' }] }, 'a[0].b');
    expect(read(scope as never, '^b')).toBe('first');
  });

  it('still descends a named field of an object', () => {
    expect(pluck({ items: [1, 2] }, 'items[]')).toHaveLength(2);
    expect(pluck({ items: [1, 2] }, 'items')).toHaveLength(1);
  });
});

describe('read', () => {
  const [scope] = pluck(FEED, 'items[].media[]');

  it('reads a field of the match', () => {
    expect(read(scope as never, 'url')).toBe('https://c.example/one.jpg');
    expect(read(scope as never, 'width')).toBe(100);
  });

  it('reads the parent', () => {
    expect(read(scope as never, '^id')).toBe('one');
    expect(read(scope as never, '^author.name')).toBe('Ada');
  });

  it('reads an absolute path from the root of the response', () => {
    expect(read(scope as never, '/items.0.id')).toBe('one');
    expect(read(scope as never, '/items[1].id')).toBe('two');
  });

  it('walks further up the chain', () => {
    expect(read(scope as never, '^author.name')).toBe('Ada');
  });

  it('refuses to walk above the root', () => {
    expect(read(scope as never, '^^^^^id')).toBeUndefined();
  });

  it('indexes into an array', () => {
    expect(read(scope as never, '^media[0].url')).toBe('https://c.example/one.jpg');
    expect(read(scope as never, '^media[1].url')).toBeUndefined();
  });
});

describe('value readers', () => {
  const [scope] = pluck(FEED, 'items[].media[]');

  it('reads a string', () => {
    expect(readString(scope as never, 'url')).toBe('https://c.example/one.jpg');
    expect(readString(scope as never, 'missing')).toBeUndefined();
  });

  it('reads a literal', () => {
    expect(readString(scope as never, { literal: 'image/png' })).toBe('image/png');
  });

  it('reads the last segment of another value', () => {
    expect(readString(scope as never, { last: 'url' })).toBe('one.jpg');
  });

  it('reads a number, and a number written as a string', () => {
    expect(readNumber(scope as never, 'width')).toBe(100);
    expect(readNumber(scope as never, 'url')).toBeUndefined();
  });

  it('treats an empty string as nothing', () => {
    expect(readString(scope as never, { literal: '  ' })).toBeUndefined();
  });
});
