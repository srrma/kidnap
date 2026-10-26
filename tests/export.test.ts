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

  it('redacts the url of every variant, not only the top-level fields', () => {
    const body = toJson([
      {
        url: 'https://c.example/a.mp4?token=secret',
        variants: [
          { url: 'https://c.example/low.mp4?token=lowsecret', bitrate: 256 },
          { url: 'https://c.example/high.mp4?sig=highsecret', bitrate: 2000 },
        ],
      },
    ]);
    expect(body).not.toContain('secret');
    expect(body).toContain('token=REDACTED');
    expect(body).toContain('sig=REDACTED');
    expect(body).toContain('bitrate');
  });

  it('redacts a url nested in objects at any depth', () => {
    const body = toJson([
      { extra: { inner: { link: 'https://c.example/a?session=deepsecret' } } },
    ]);
    expect(body).not.toContain('deepsecret');
    expect(body).toContain('session=REDACTED');
  });

  it('leaves prose and queryless paths alone', () => {
    const body = toJson([
      {
        name: 'a?b=c',
        caption: 'see https://c.example/post for more',
        url: 'https://c.example/a.jpg',
      },
    ]);
    expect(body).toContain('a?b=c');
    expect(body).toContain('see https://c.example/post for more');
  });

  it('redacts a magnet, passkey included, like any other query value', () => {
    const body = toJson([
      {
        url: 'magnet:?xt=urn:btih:abc&tr=http%3A%2F%2Ft.example%2Fannounce%3Fpasskey%3Dpasssecret',
      },
    ]);
    expect(body).not.toContain('passsecret');
    expect(body).toContain('tr=REDACTED');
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
