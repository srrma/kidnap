import { describe, expect, it } from 'vitest';
import { redactQuery, toJson } from '../src/panel/export';

describe('the export', () => {
  it('keeps the parameter names and drops the values', () => {
    expect(redactQuery('https://c.example/a.jpg?token=secret&size=large')).toBe(
      'https://c.example/a.jpg?token=REDACTED&size=REDACTED',
    );
  });

  it('leaves a url with no query alone', () => {
    expect(redactQuery('https://c.example/a.jpg')).toBe('https://c.example/a.jpg');
  });

  it('leaves a url it cannot parse alone', () => {
    expect(redactQuery('not a url')).toBe('not a url');
  });

  it('redacts every url in the body', () => {
    const body = toJson(
      [
        {
          url: 'https://c.example/a.jpg?token=secret',
          pageUrl: 'https://c.example/post?id=1&session=abc',
          name: 'a',
          tabId: 3,
          id: '3:abc',
          foundAt: 1,
        },
      ],
      { page: 'https://c.example/post?session=abc' },
    );
    expect(body).not.toContain('secret');
    expect(body).not.toContain('abc');
    expect(body).toContain('token=REDACTED');
    expect(body).toContain('session=REDACTED');
    expect(body).not.toContain('"tabId"');
    expect(body).not.toContain('"foundAt"');
  });

  it('sorts the rows so two exports of one list compare equal', () => {
    const body = toJson([
      { url: 'https://c.example/b.jpg' },
      { url: 'https://c.example/a.jpg' },
    ]);
    expect(body.indexOf('a.jpg')).toBeLessThan(body.indexOf('b.jpg'));
  });

  it('counts the rows it wrote', () => {
    const body = JSON.parse(toJson([{ url: 'https://c.example/a.jpg' }])) as {
      count: number;
      items: unknown[];
    };
    expect(body.count).toBe(1);
    expect(body.items).toHaveLength(1);
  });
});
