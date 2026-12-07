/**
 * The add-ons that ship enabled. All of them are data.
 *
 * Every path here is written against a captured response rather than guessed,
 * and every rule is covered by a fixture in tests/fixtures. When a platform
 * changes shape the fixture is what breaks, which is the point: a silent
 * breakage becomes a red test.
 *
 * Reading: `at` selects a position in the response, with `[]` fanning out over
 * an array. Every `media` path is relative to that position, and a leading `^`
 * steps out to an ancestor. So with `at` ending in `...variants[]`, `url` is a
 * field of the variant, `^id` belongs to the media that owns it, and `^^^^id`
 * reaches the post.
 *
 * Scope note: these read either a JSON API or, where a site has no API anyone
 * may call, JSON that the site renders into its own page. Reading a page
 * global such as Bandcamp's TralbumData, or scraping a client id out of a
 * JavaScript bundle, is still a different extension point and is deliberately
 * not attempted here. See LIMITATIONS.md.
 */

import type { AddonSpec, MediaSpec, RuleSpec } from '../core/types';

/*
 * X serves the same tweet objects from several endpoints, each at a different
 * depth in its response, and the media sits at a different depth in the tweet
 * again. A single rule only covers one of them, so a surface with no rule of
 * its own contributes nothing however busy the page is.
 *
 * Three shapes matter, and all three are kept because a response captured
 * today is not the response a saved fixture holds:
 *
 *   sibling   media beside the text: result.extended_entities
 *   nested    media inside the text: result.legacy.extended_entities
 *   current   media on the result:   result.media_entities2
 *
 * The difference moves the tweet one step further away in the nested shape, so
 * every caret count in the nested spec is one higher than in the sibling one.
 * Where a path inserts a segment above the tweet, both the tweet and the media
 * move down together and the counts are unchanged.
 */

/** A tweet opened directly, and a conversation opened from a tweet. */
const X_SIBLING = [
  'data.tweetResult.result',
  'data.threaded_conversation.instructions[].entries[].content.itemContent.item',
];

/** The timelines, where the media sits inside the tweet's legacy object. */
const X_NESTED = [
  'data.home.home_timeline_urt.instructions[].entries[].content.itemContent.tweet_results.result.legacy',
  'data.bookmark_timeline_v2.timeline.instructions[].entries[].content.itemContent.tweet_results.result.legacy',
  'data.search_by_raw_query.search_timeline.timeline.instructions[].entries[].content.itemContent.tweet_results.result.legacy',
  'data.user.result.timeline.timeline.instructions[].entries[].content.itemContent.tweet_results.result.legacy',
  'data.user.result.timeline.timeline.instructions[].entries[].content.items[].item.itemContent.tweet_results.result.legacy',
  'data.explore_page.body.initialTimeline.timeline.timeline.instructions[].entries[].content.itemContent.tweet_results.result.legacy',
  'data.threaded_conversation_with_injections_v2.instructions[].entries[].content.itemContent.tweet_results.result.legacy',
];

/**
 * A quoted tweet arrives as a whole second result object under the tweet
 * quoting it, with its own legacy and its own media. The extra segments sit
 * above the quoted tweet, so the same specs read it correctly.
 */
function withQuoted(paths: readonly string[]): string[] {
  const quoted = paths
    .filter((path) => path.endsWith('.result.legacy'))
    .map((path) =>
      path.replace('.result.legacy', '.result.quoted_status_result.result.legacy'),
    );
  return [...new Set([...paths, ...quoted])];
}

/*
 * The ladder, from a variant in `video_info.variants`:
 *
 *   ^    video_info   duration
 *   ^^   media        id, poster frame, alt text, original_info dimensions
 *   ^^^  extended_entities
 *   ^^^^ the tweet    author on it, its text, date and id
 */
const X_VIDEO: MediaSpec = {
  url: 'url',
  mime: 'content_type',
  bitrate: 'bitrate',
  width: '^^original_info.width',
  height: '^^original_info.height',
  duration: '^duration_millis',
  group: '^^id_str',
  thumbnail: '^^media_url_https',
  alt: '^^ext_alt_text',
  caption: '^^^^legacy.full_text',
  author: '^^^^core.user_results.result.core.name',
  published: '^^^^legacy.created_at',
  postId: '^^^^legacy.id_str',
  postUrl: { template: 'https://x.com/i/status/{id}', values: { id: '^^^^legacy.id_str' } },
  timeFormat: 'epoch-millis',
};

const X_PHOTO: MediaSpec = {
  /*
   * Without this a video's poster frame is offered as if it were a rendition:
   * a video media object carries a media_url_https too, so the same tweet
   * arrives with both its video and its thumbnail as separate downloads.
   */
  when: { path: 'type', equals: 'photo' },
  url: 'media_url_https',
  width: 'original_info.width',
  height: 'original_info.height',
  group: 'id_str',
  alt: 'ext_alt_text',
  caption: '^^legacy.full_text',
  author: '^^core.user_results.result.core.name',
  published: '^^legacy.created_at',
  postId: '^^legacy.id_str',
  postUrl: { template: 'https://x.com/i/status/{id}', values: { id: '^^legacy.id_str' } },
};

/*
 * With the media inside `legacy`, the tweet is one step further away, so every
 * caret count below is one higher than in the shape above.
 */
const X_VIDEO_NESTED: MediaSpec = {
  url: 'url',
  mime: 'content_type',
  bitrate: 'bitrate',
  duration: '^duration_millis',
  width: '^^original_info.width',
  height: '^^original_info.height',
  group: '^^id_str',
  thumbnail: '^^media_url_https',
  alt: '^^ext_alt_text',
  caption: '^^^^full_text',
  author: '^^^^^core.user_results.result.core.name',
  published: '^^^^created_at',
  postId: '^^^^id_str',
  postUrl: { template: 'https://x.com/i/status/{id}', values: { id: '^^^^id_str' } },
  timeFormat: 'epoch-millis',
};

const X_PHOTO_NESTED: MediaSpec = {
  /* The same guard as the sibling shape, which was missing there once. */
  when: { path: 'type', equals: 'photo' },
  url: 'media_url_https',
  width: 'original_info.width',
  height: 'original_info.height',
  group: 'id_str',
  alt: 'ext_alt_text',
  caption: '^^full_text',
  author: '^^^core.user_results.result.core.name',
  published: '^^created_at',
  postId: '^^id_str',
  postUrl: { template: 'https://x.com/i/status/{id}', values: { id: '^^id_str' } },
};

/*
 * The current shape, captured from a live HomeTimeline in December 2026.
 *
 * The media object itself did not change: it still carries `media_url_https`,
 * `original_info`, `type` and `video_info.variants`. What changed is where it
 * lives. A tweet result now holds `media_entities2` directly rather than an
 * `extended_entities` inside `legacy`, the entry wrapper is `content.content`
 * rather than `content.itemContent`, and the tweet's own fields moved to
 * `details.full_text`, `details.created_at_ms` and `rest_id`.
 *
 * The wrapper is written both ways because the two spellings were seen on
 * different surfaces of the same site at the same time.
 */
const X_CURRENT_TIMELINES = [
  'data.home.home_timeline_urt.instructions[].entries[].content',
  'data.bookmark_timeline_v2.timeline.instructions[].entries[].content',
  'data.search_by_raw_query.search_timeline.timeline.instructions[].entries[].content',
  'data.user.result.timeline.timeline.instructions[].entries[].content',
  'data.explore_page.body.initialTimeline.timeline.timeline.instructions[].entries[].content',
  'data.threaded_conversation_with_injections_v2.instructions[].entries[].content',
];

/** Every path seen to end at one tweet result. */
const X_CURRENT = [
  'data.tweetResult.result',
  'data.threaded_conversation.instructions[].entries[].content.itemContent.item',
  ...X_CURRENT_TIMELINES.flatMap((prefix) => [
    `${prefix}.itemContent.tweet_results.result`,
    `${prefix}.content.tweet_results.result`,
  ]),
  /* A profile timeline lists some entries as items instead of entries. */
  'data.user.result.timeline.timeline.instructions[].entries[].content.items[].item.itemContent.tweet_results.result',
];

/*
 * The ladder, from a variant in `video_info.variants` of the current shape:
 *
 *   ^    video_info   duration
 *   ^^   media        id, poster frame, alt text, original_info dimensions
 *   ^^^  the tweet    author on it, its text, date and id
 */
const X_CURRENT_VIDEO: MediaSpec = {
  url: 'url',
  mime: 'content_type',
  bitrate: 'bitrate',
  width: '^^original_info.width',
  height: '^^original_info.height',
  duration: '^duration_millis',
  group: '^^id_str',
  thumbnail: '^^media_url_https',
  alt: '^^ext_alt_text',
  caption: '^^^details.full_text',
  author: '^^^core.user_results.result.core.name',
  published: '^^^details.created_at_ms',
  postId: '^^^rest_id',
  postUrl: { template: 'https://x.com/i/status/{id}', values: { id: '^^^rest_id' } },
  timeFormat: 'epoch-millis',
};

const X_CURRENT_PHOTO: MediaSpec = {
  /* The same guard as the older shapes: a video carries a poster in the same
     field, and without this every video arrives twice. */
  when: { path: 'type', equals: 'photo' },
  url: 'media_url_https',
  width: 'original_info.width',
  height: 'original_info.height',
  group: 'id_str',
  alt: 'ext_alt_text',
  caption: '^details.full_text',
  author: '^core.user_results.result.core.name',
  published: '^details.created_at_ms',
  postId: '^rest_id',
  postUrl: { template: 'https://x.com/i/status/{id}', values: { id: '^rest_id' } },
  timeFormat: 'epoch-millis',
};

const xRules: RuleSpec[] = [
  ...X_SIBLING.flatMap((prefix) => [
    { at: `${prefix}.extended_entities.media[].video_info.variants[]`, media: X_VIDEO },
    { at: `${prefix}.extended_entities.media[]`, media: X_PHOTO },
  ]),
  ...withQuoted(X_NESTED).flatMap((prefix) => [
    { at: `${prefix}.extended_entities.media[].video_info.variants[]`, media: X_VIDEO_NESTED },
    { at: `${prefix}.extended_entities.media[]`, media: X_PHOTO_NESTED },
  ]),
  ...X_CURRENT.flatMap((prefix) => [
    { at: `${prefix}.media_entities2[].video_info.variants[]`, media: X_CURRENT_VIDEO },
    { at: `${prefix}.media_entities2[]`, media: X_CURRENT_PHOTO },
  ]),
];

/*
 * The font file URL, in the form Adobe's own web embed kit uses.
 *
 * The ec_token is required: without it the CDN answers 403. Adobe publishes it
 * for exactly this purpose, and TypeRip, which does the same job outside the
 * browser, carries the same string. Verified against a family page and a
 * collection page, both application/font-woff2.
 *
 * If Adobe ever rotates it, this is the one line to change, and the URL shape
 * around it is unaffected.
 */
const ADOBE_FONT_URL =
  'https://use.typekit.net/pf/tk/{kit}/{fvd}/l?unicode=AAAAAQAAAAEAAAAB&features=ALL&v=3&ec_token=3bb2a6e53c9684ffdc9a9bf71d5b2a620e68abb153386c46ebe547292f11a96176a59ec4f0c7aacfef2663c08018dc100eedf850c284fb72392ba21c08cc8c33d00bda49e7e2cc90baff01835518dde43e2e8d5ebf7b76545fc2687ab10bc2b0911a141f3cf7f04f3cac438a135f';

/*
 * Instagram.
 *
 * These read the shapes instagram.com serves. Each surface differs only in
 * the path to a media object, and the object itself has the same shape
 * everywhere:
 *
 *   image        image_versions2.candidates[]   each with url, width, height
 *   video        video_versions[]                each with url, width, height
 *   carousel     carousel_media[]                media objects, all over again
 *
 * media_type is 1 for an image, 2 for a video and 8 for a carousel. A video
 * also carries a poster in image_versions2, so without a guard every video
 * arrives with its own thumbnail as a second download.
 *
 * A carousel child repeats the whole structure one level down, which moves the
 * post another level away. The caret counts differ between the two sets for
 * that reason, and mixing them up is the mistake that reads as "the rules look
 * right".
 */
const igImage: MediaSpec = {
  url: 'url',
  width: 'width',
  height: 'height',
  group: '^^id',
  /* A poster must not be offered again as the image it belongs to. */
  when: { path: '^^video_versions', absent: true },
  caption: '^^caption.text',
  author: '^^user.username',
  published: '^^taken_at',
  postId: '^^pk',
  postUrl: { template: 'https://www.instagram.com/p/{code}/', values: { code: '^^code' } },
  timeFormat: 'epoch-seconds',
};

const igVideo: MediaSpec = {
  url: 'url',
  width: 'width',
  height: 'height',
  bitrate: 'bandwidth',
  group: '^id',
  thumbnail: '^image_versions2.candidates[0].url',
  duration: '^video_duration',
  caption: '^caption.text',
  author: '^user.username',
  published: '^taken_at',
  postId: '^pk',
  postUrl: { template: 'https://www.instagram.com/p/{code}/', values: { code: '^code' } },
  timeFormat: 'epoch-seconds',
};

const igChildImage: MediaSpec = {
  url: 'url',
  width: 'width',
  height: 'height',
  group: '^^id',
  when: { path: '^^video_versions', absent: true },
  caption: '^^^caption.text',
  author: '^^^user.username',
  published: '^^^taken_at',
  postId: '^^^pk',
  postUrl: { template: 'https://www.instagram.com/p/{code}/', values: { code: '^^^code' } },
  timeFormat: 'epoch-seconds',
};

/*
 * One level shallower than the child image, and not by mistake: writing
 * `video_versions[]` as a single segment means the fan replaces that segment
 * rather than sitting inside it, while `image_versions2.candidates[]` keeps
 * image_versions2 as a step of its own. The same caret therefore reaches a
 * different object in each, which is the easiest thing in this file to get
 * wrong and impossible to spot without a test.
 */
const igChildVideo: MediaSpec = {
  url: 'url',
  width: 'width',
  height: 'height',
  bitrate: 'bandwidth',
  group: '^id',
  thumbnail: '^image_versions2.candidates[0].url',
  duration: '^video_duration',
  caption: '^^caption.text',
  author: '^^user.username',
  published: '^^taken_at',
  postId: '^^pk',
  postUrl: { template: 'https://www.instagram.com/p/{code}/', values: { code: '^^code' } },
  timeFormat: 'epoch-seconds',
};

/**
 * Every path that has been seen to end at a media object, captured rather than
 * assumed. Each is one entry point on the site; the object at the end of them
 * all is the same shape.
 */
const IG_MEDIA_PATHS = [
  /* The signed-in home feed. */
  'data.xdt_api__v1__feed__timeline__connection.edges[].node.media',
  /* A promoted post, whose items are media objects in their own right. */
  'data.xdt_api__v1__feed__timeline__connection.edges[].node.ad.items[]',
  /* A story unit on the same feed. */
  'data.xdt_api__v1__feed__timeline__connection.edges[].node.explore_story.media',
  /* Story units injected by a separate request. */
  'data.xdt_injected_story_units.ad_media_items[].items[]',
  /* Explore, which is not a connection at all. */
  'sectional_items[].layout_content.medias[].media',
  /* A reel inside an explore unit. */
  'sectional_items[].layout_content.medias[].clips.items[].media',
];

const instagramRules: RuleSpec[] = IG_MEDIA_PATHS.flatMap((path) => [
  { at: `${path}.video_versions[]`, media: igVideo },
  { at: `${path}.image_versions2.candidates[]`, media: igImage },
  { at: `${path}.carousel_media[].video_versions[]`, media: igChildVideo },
  { at: `${path}.carousel_media[].image_versions2.candidates[]`, media: igChildImage },
]);

/*
 * Instagram also server-renders its feed into the page, and captured live in
 * December 2026 that is where the home feed arrives: the graphql calls on load
 * carry credentials and tray data, not the timeline. The payload is a Relay
 * envelope, and the media sits under the same `xdt_api__v1__feed...` keys the
 * API rules already name, one fixed envelope deeper.
 */
const IG_RELAY = 'require[0][3][0].__bbox.require[0][3][1].__bbox.result.data';

const instagramPageRules: RuleSpec[] = IG_MEDIA_PATHS.filter((path) =>
  path.startsWith('data.'),
).flatMap((path) => {
  const at = `${IG_RELAY}.${path.slice('data.'.length)}`;
  return [
    { at: `${at}.video_versions[]`, media: igVideo },
    { at: `${at}.image_versions2.candidates[]`, media: igImage },
    { at: `${at}.carousel_media[].video_versions[]`, media: igChildVideo },
    { at: `${at}.carousel_media[].image_versions2.candidates[]`, media: igChildImage },
  ];
});

/*
 * One pin, wherever it is found. `orig` is the rendition Pinterest itself
 * serves for downloads; the 236x/474x/736x entries are what the grid shows.
 */
const PINTEREST_PIN: MediaSpec = {
  url: 'images.orig.url',
  width: 'images.orig.width',
  height: 'images.orig.height',
  /*
   * No thumbnail. The smaller renditions are keyed `236x`, `474x` and `736x`,
   * and the path language cannot address a key beginning with a digit, so a
   * preview row loads the original. That costs bandwidth on a feed of two
   * thousand pins, which is worth fixing, but not by teaching the parser one
   * more grammar rule for a single site.
   */
  caption: 'grid_title',
  alt: 'auto_alt_text',
  author: 'pinner.username',
  published: 'created_at',
  postId: 'id',
  postUrl: { template: 'https://www.pinterest.com/pin/{id}/', values: { id: 'id' } },
};

/*
 * One Behance project, wherever it is found. The cover is the only media the
 * feed carries; a project's own images arrive on its page, which is not
 * mapped.
 */
const BEHANCE_PROJECT: MediaSpec = {
  url: 'covers.allAvailable[0].url',
  caption: 'name',
  author: 'owners[0].username',
  published: 'publishedOn',
  /* The permalink already carries the id, so it is used as it stands. */
  postUrl: { template: '{url}', values: { url: 'url' } },
};

export const BUILTIN_ADDONS: readonly AddonSpec[] = [
  {
    id: 'x',
    name: 'X / Twitter',
    hosts: ['x.com', 'twitter.com'],
    /*
     * `/i/api/` is the path X used for years and `/graphql/` is the one it
     * serves from api.x.com now. Both are kept: a response captured under the
     * old prefix is still evidence, and the fixture suite runs on it.
     */
    apiPaths: ['/i/api/', '/graphql/'],
    /*
     * No URL rewrite here, deliberately.
     *
     * Forcing name=orig looks like a free upgrade and is not: plenty of
     * pbs.twimg images have no original and the rewritten URL returns 404. A
     * 404 is worse than a smaller image, so the original URL is kept. The
     * capability remains, and other add-ons use it; this one does not.
     */
    rules: xRules,
  },

  {
    id: 'instagram',
    name: 'Instagram',
    hosts: ['instagram.com', 'threads.net'],
    apiPaths: ['/api/', '/graphql', '/discover/'],
    rules: instagramRules,
  },

  {
    /*
     * The same site, read from the page rather than from an API response.
     * Kept apart from the add-on above because `apiPaths` gates the embedded
     * path too: a rule that only claims `/api/` would never see the document.
     */
    id: 'instagram-page',
    name: 'Instagram (rendered page)',
    hosts: ['instagram.com'],
    embedded: { start: '{"require":[["ScheduledServerJS"', end: '</script>' },
    rules: instagramPageRules,
  },

  {
    id: 'tiktok',
    name: 'TikTok',
    hosts: ['tiktok.com'],
    apiPaths: ['/api/'],
    /*
     * Two shapes, and they differ in more than the path.
     *
     * The feed lists its items under `itemList`, and the video's address is
     * the string `playAddr` itself. The item detail response wraps one item in
     * `itemStruct` and gives the address as `playAddr.urlList[0]`. A rule
     * written for one reads the wrong field in the other, which is how an
     * add-on ends up matching an endpoint and extracting nothing from it.
     */
    rules: [
      {
        at: 'itemList[].video',
        media: {
          url: 'playAddr',
          /*
           * The address carries no file name, so the content type is the only
           * thing that says what it is. Without it the row is dropped for
           * having nothing to name it after.
           */
          mime: { literal: 'video/mp4' },
          width: 'width',
          height: 'height',
          duration: 'duration',
          group: '^id',
          caption: '^desc',
          author: '^author.uniqueId',
          thumbnail: '^cover',
          published: '^createTime',
          postId: '^id',
          postUrl: {
            template: 'https://www.tiktok.com/@{handle}/video/{id}',
            values: { handle: '^author.uniqueId', id: '^id' },
          },
          timeFormat: 'epoch-seconds',
        },
      },
      {
        at: 'itemStruct.video',
        media: {
          url: 'playAddr.urlList[0]',
          mime: { literal: 'video/mp4' },
          width: 'width',
          height: 'height',
          duration: 'duration',
          group: '^id',
          caption: '^desc',
          author: '^author.uniqueId',
          thumbnail: '^cover',
          published: '^createTime',
          postId: '^id',
          postUrl: {
            template: 'https://www.tiktok.com/@{handle}/video/{id}',
            values: { handle: '^author.uniqueId', id: '^id' },
          },
          timeFormat: 'epoch-seconds',
        },
      },
    ],
  },

  {
    id: 'imgur',
    name: 'Imgur',
    hosts: ['api.imgur.com', 'imgur.com'],
    /*
     * `/3/` and `/api/` are the API Imgur has served for years; `/post/` is
     * what its homepage asks for now, and the shape there is a bare array of
     * posts rather than a wrapped gallery.
     */
    apiPaths: ['/3/', '/api/', '/post/'],
    rules: [
      /*
       * The homepage feed, captured live: the response is an array of posts,
       * and each post carries its file under `cover`.
       */
      {
        at: '[]',
        media: {
          url: 'cover.url',
          mime: 'cover.mime_type',
          width: 'cover.width',
          height: 'cover.height',
          bytes: 'cover.size',
          group: 'id',
          caption: 'title',
          published: 'created_at',
          postId: 'id',
          postUrl: { template: 'https://imgur.com/{id}', values: { id: 'id' } },
        },
      },
      /*
       * The feed, which is what the site actually asks for. Each tag carries
       * the post it is showing, and the post's own `link` is the file itself.
       */
      {
        at: 'data.galleries[].topPost',
        media: {
          url: 'link',
          width: 'width',
          height: 'height',
          group: 'id',
          caption: 'title',
          author: 'account_url',
          published: 'datetime',
          postId: 'id',
          postUrl: { template: 'https://imgur.com/{id}', values: { id: 'id' } },
          timeFormat: 'epoch-seconds',
        },
      },
      {
        at: 'data',
        media: {
          url: 'mp4',
          width: 'width',
          height: 'height',
          group: 'id',
          caption: 'title',
          author: 'account_url',
          published: 'datetime',
          postId: 'id',
          postUrl: { template: 'https://imgur.com/{id}', values: { id: 'id' } },
          timeFormat: 'epoch-seconds',
        },
      },
      {
        at: 'data.images[]',
        media: {
          url: 'link',
          mime: 'type',
          width: 'width',
          height: 'height',
          group: 'id',
          caption: '^title',
          author: '^account_url',
          postId: '^id',
          postUrl: { template: 'https://imgur.com/{id}', values: { id: '^id' } },
        },
      },
    ],
  },

  {
    id: 'behance',
    name: 'Behance',
    hosts: ['behance.net'],
    apiPaths: ['/v3/graphql'],
    /*
     * Behance serves everything, feed and search alike, through one
     * `/v3/graphql` endpoint. A project arrives under one of two roots and
     * keeps the same fields either way, so only the path differs.
     *
     * `covers.allAvailable` holds every rendition of the cover, largest first,
     * ending in a thumbnail. Indexing `[0]` is what makes the original the
     * cover rather than the thumbnail, so a fixture pins the order and a
     * reshuffle fails a test instead of quietly downgrading every download.
     */
    rules: [
      { at: 'data.forYouFeed.nodes[].entity', media: BEHANCE_PROJECT },
      { at: 'data.search.nodes[]', media: BEHANCE_PROJECT },
    ],
  },

  {
    /*
     * Behance's feed is also rendered into the page: captured live, the
     * project entities sit in one inline JSON script, under
     * `activity.foryou`, and the /v3/graphql calls carry viewer flags and ads
     * rather than the feed. This add-on reads that script; the one above reads
     * the API for the surfaces that still use it.
     *
     * `publishedOn` is epoch seconds here, where the API spelling of the same
     * field was an ISO string, so the time format is part of the rule.
     */
    id: 'behance-page',
    name: 'Behance (rendered page)',
    hosts: ['behance.net'],
    embedded: { start: '{"gates":', end: '</script>' },
    rules: [
      {
        at: 'activity.foryou.forYouFeed.nodes[].entity',
        media: {
          url: 'covers.allAvailable[0].url',
          caption: 'name',
          author: 'owners[0].username',
          published: 'publishedOn',
          postId: 'id',
          postUrl: { template: '{url}', values: { url: 'url' } },
          timeFormat: 'epoch-seconds',
        },
      },
      {
        at: 'activity.foryou.lastSeenItems[].entity',
        media: {
          url: 'covers.allAvailable[0].url',
          caption: 'name',
          author: 'owners[0].username',
          published: 'publishedOn',
          postId: 'id',
          postUrl: { template: '{url}', values: { url: 'url' } },
          timeFormat: 'epoch-seconds',
        },
      },
    ],
  },

  {
    id: 'pinterest',
    name: 'Pinterest',
    hosts: ['pinterest.com', 'pinimg.com', 'pin.it'],
    apiPaths: ['/resource/'],
    /*
     * Pinterest serves its feeds through named `/resource/.../get/` endpoints
     * that all answer with `resource_response.data`. The shape of a pin is the
     * same on every one of them; only the path to it changes, so the home feed
     * and search differ by one segment.
     */
    rules: [
      { at: 'resource_response.data[]', media: PINTEREST_PIN },
      { at: 'resource_response.data.results[]', media: PINTEREST_PIN },
      /*
       * A single pin, opened directly, answers with `data` as one pin object
       * rather than a list. The same spec reads it; on a feed response this
       * path matches the array itself and reads nothing from it, so it cannot
       * duplicate a row.
       */
      { at: 'resource_response.data', media: PINTEREST_PIN },
    ],
  },

  {
    id: 'bsky',
    name: 'Bluesky',
    hosts: ['bsky.app', 'bsky.social', 'api.bsky.app'],
    apiPaths: ['/xrpc/app.bsky.feed.'],
    /*
     * Bluesky sends every embed twice.
     *
     * `post.record.embed` is the ATProto record as it was written: a CID, a
     * mime type and a size, with no URL anywhere in it. `post.embed` is the
     * same embed resolved for display, and that is the one with the links.
     *
     * `post.embed.playlist` is the HLS playlist as a bare string rather than
     * an object, so the video rule reads the embed itself and takes `playlist`
     * as the url. Images sit one level deeper, with `fullsize` and `thumb` at
     * the top of each entry.
     */
    rules: [
      {
        at: 'feed[].post.embed.images[]',
        media: {
          url: 'fullsize',
          /*
           * cdn.bsky.app serves blobs from an extensionless path, so nothing
           * about the URL says what it is. Bluesky's fullsize rendition is
           * JPEG unless asked otherwise, and the rule has to say so or every
           * image is dropped for having no file name.
           */
          mime: { literal: 'image/jpeg' },
          thumbnail: 'thumb',
          alt: 'alt',
          caption: '^^record.text',
          author: '^^author.handle',
          published: '^^indexedAt',
          postId: { last: '^^uri' },
          postUrl: {
            template: 'https://bsky.app/profile/{handle}/post/{rkey}',
            values: { handle: '^^author.handle', rkey: { last: '^^uri' } },
          },
        },
      },
      {
        at: 'feed[].post.embed',
        media: {
          when: { path: 'playlist', exists: true },
          url: 'playlist',
          mime: { literal: 'application/vnd.apple.mpegurl' },
          thumbnail: 'thumbnail',
          caption: '^record.text',
          author: '^author.handle',
          published: '^indexedAt',
          postId: { last: '^uri' },
          postUrl: {
            template: 'https://bsky.app/profile/{handle}/post/{rkey}',
            values: { handle: '^author.handle', rkey: { last: '^uri' } },
          },
        },
      },
    ],
  },

  {
    /*
     * Adobe Fonts has no catalog API that anyone may call. It renders the
     * whole family or collection into a script tag in the page instead, which
     * is why this one reads `embedded` rather than an API response.
     *
     * The file URL is not in the payload either. It is assembled from two ids:
     * the kit the font belongs to, and the "font variation descriptor" that
     * names the weight and style. Both come from different places depending on
     * whether the page is a family or a collection, hence two rules.
     */
    id: 'adobe-fonts',
    name: 'Adobe Fonts',
    hosts: ['fonts.adobe.com'],
    /* Only family pages. Claiming collections too would let one rule set read
       the other's payload whenever a marker happened to line up. */
    apiPaths: ['/fonts/'],
    embedded: { start: '{"family":{"slug":"', end: '</script>' },
    rules: [
      {
        at: 'family.fonts[]',
        media: {
          url: {
            template: ADOBE_FONT_URL,
            values: { kit: 'family.web_id', fvd: 'font.web.fvd' },
          },
          mime: { literal: 'font/woff2' },
          title: 'name',
          caption: 'preferred_family_name',
          /* The designer belongs to the family, one step out from the font. */
          author: '^designers[0].name',
          postId: 'family.slug',
          postUrl: {
            template: 'https://fonts.adobe.com/fonts/{slug}',
            values: { slug: 'family.slug' },
          },
        },
      },
    ],
  },

  {
    id: 'adobe-fonts-collections',
    name: 'Adobe Fonts collections',
    hosts: ['fonts.adobe.com'],
    apiPaths: ['/collections/'],
    embedded: { start: '{"fontpack":{"all_valid_slugs":', end: '</script>' },
    rules: [
      {
        at: 'fontpack.font_variations[]',
        media: {
          url: { template: ADOBE_FONT_URL, values: { kit: 'opaque_id', fvd: 'fvd' } },
          mime: { literal: 'font/woff2' },
          title: 'full_display_name',
          caption: 'family.name',
          /* One step out of the variation lands on the pack. */
          author: '^contributor_credit',
          postId: 'family.slug',
          postUrl: {
            template: 'https://fonts.adobe.com/fonts/{slug}',
            values: { slug: 'family.slug' },
          },
        },
      },
    ],
  },
];
