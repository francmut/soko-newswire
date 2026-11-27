const google = query => ({
  label: 'Google News',
  url: 'https://news.google.com/rss/search?' + new URLSearchParams({
    q: query + ' when:7d', hl: 'en-KE', gl: 'KE', ceid: 'KE:en'
  })
});
const bbc = topic => ({label: 'BBC News', url: 'https://feeds.bbci.co.uk/news/' + topic + '/rss.xml'});

const soko = {label:'Soko Directory', url:'https://sokodirectory.com/feed/'};
const sections = {
  soko: [soko, google('site:sokodirectory.com')],
  kenya: [google('Kenya')],
  politics: [google('Kenya politics OR parliament OR elections OR county government')],
  business: [google('Kenya economy OR business OR banking'), bbc('business')],
  markets: [google('Nairobi Securities Exchange OR Kenya shilling OR equities OR bonds')],
  africa: [bbc('world/africa'), google('Africa news')],
  world: [bbc('world'), {label:'Al Jazeera', url:'https://www.aljazeera.com/xml/rss/all.xml'}],
  tech: [google('Kenya technology OR fintech OR artificial intelligence'), bbc('technology')],
  sports: [google('Kenya football OR athletics OR sports'), {label:'BBC Sport', url:'https://feeds.bbci.co.uk/sport/rss.xml'}],
  health: [google('Kenya health OR hospitals OR public health'), bbc('health')],
  science: [bbc('science_and_environment'), google('science research OR space exploration')],
  climate: [google('Kenya climate OR conservation OR drought OR floods')],
  education: [google('Kenya education OR universities OR schools OR KUCCPS')],
  agriculture: [google('Kenya agriculture OR farming OR food security')],
  culture: [google('Kenya arts OR music OR culture OR lifestyle'), bbc('entertainment_and_arts')]
};
const desks = ['kenya','markets','politics','business','africa','world','tech','sports','health','climate','education','agriculture','science','culture'];

function decode(value = '') {
  const named = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(full,entity) => {
    if (entity[0] !== '#') return named[entity] ?? full;
    const number = /^#x/i.test(entity) ? parseInt(entity.slice(2),16) : Number(entity.slice(1));
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : full;
  }).trim();
}
function tag(item, name) {
  return decode(item.match(new RegExp('<' + name + '\\b[^>]*>([\\s\\S]*?)</' + name + '>','i'))?.[1]);
}
function safeUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

export function parseFeed(xml, label, now = Date.now()) {
  const stories = [];
  for (const [item] of xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
    const source = tag(item,'source') || label;
    const rawTitle = tag(item,'title');
    const suffix = ' - ' + source;
    const title = (rawTitle.endsWith(suffix) ? rawTitle.slice(0,-suffix.length) : rawTitle).slice(0,400);
    const url = safeUrl(tag(item,'link'));
    const time = Date.parse(tag(item,'pubDate'));
    if (!title || !url || !Number.isFinite(time) || time > now + 300000 || now - time > 604800000) continue;
    const image = safeUrl(decode(item.match(/<media:thumbnail\b[^>]*\burl=["']([^"']+)/i)?.[1]));
    const host = new URL(url).hostname;
    const priority = /(^|\.)sokodirectory\.com$/i.test(host) || /^soko directory(?: investments(?: ltd)?)?$/i.test(source);
    stories.push({title, url, source:priority ? 'Soko Directory' : source, date:new Date(time).toISOString(), image, priority});
    if (stories.length === 60) break;
  }
  return stories;
}

const scheduledFeeds = [...new Map(Object.values(sections).flat().map(feed => [feed.url,feed])).values()];
const PERIOD = 2 * 60 * 60 * 1000;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const SNAPSHOT = 'headlines-v1';

async function readFeed(feed, timestamp, previous) {
  const headers = new Headers({accept:'application/rss+xml, application/xml, text/xml'});
  if (previous?.etag) headers.set('if-none-match',previous.etag);
  if (previous?.lastModified) headers.set('if-modified-since',previous.lastModified);
  const response = await fetch(feed.url,{signal:AbortSignal.timeout(7000),headers});
  const checkedAt = new Date(timestamp).toISOString();
  if (response.status === 304 && previous) return {...previous,checkedAt,error:null};
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const xml = await response.text();
  if (!/<rss\b/i.test(xml) || !/<channel\b/i.test(xml)) throw new Error('Invalid RSS response');
  const stories = parseFeed(xml,feed.label,timestamp);
  if (/<item\b/i.test(xml) && !stories.length && !/<pubDate\s*>/i.test(xml)) throw new Error('RSS items missing publication dates');
  return {
    stories,checkedAt,error:null,
    etag:response.headers.get('etag'),lastModified:response.headers.get('last-modified')
  };
}

export const readSnapshot = env => env.NEWS_STORE.get(SNAPSHOT,'json');

export async function refreshNews(env, timestamp) {
  const cycle = Math.floor(timestamp / PERIOD) * PERIOD;
  const previous = await readSnapshot(env);
  if (previous?.cycle > cycle || previous?.attemptedAt >= timestamp) return;
  const isRetry = previous?.cycle === cycle;
  const attempt = isRetry ? previous.attempt + 1 : 1;
  if (attempt > 3) return;
  const feeds = {...previous?.feeds};
  const pending = scheduledFeeds.filter(feed => !isRetry || !feeds[feed.url] || feeds[feed.url].error);
  if (!pending.length) return;

  for (let offset = 0; offset < pending.length; offset += 5) {
    await Promise.all(pending.slice(offset,offset + 5).map(async feed => {
      try {
        feeds[feed.url] = await readFeed(feed,timestamp,feeds[feed.url]);
      } catch (error) {
        feeds[feed.url] = {...feeds[feed.url], error:String(error.message || error).slice(0,120)};
        console.warn('Feed refresh failed',feed.label,new URL(feed.url).hostname,feeds[feed.url].error);
      }
    }));
  }

  const snapshot = {
    cycle,attempt,attemptedAt:timestamp,feeds,
    updatedAt:Object.values(feeds).map(feed => feed.checkedAt).filter(Boolean).sort().at(-1) || null
  };
  await env.NEWS_STORE.put(SNAPSHOT,JSON.stringify(snapshot));
}

export function health(snapshot, now = Date.now()) {
  const feeds = snapshot?.feeds || {};
  const active = scheduledFeeds.filter(feed => feeds[feed.url]?.checkedAt && !feeds[feed.url].error).length;
  const sokoFeed = feeds[soko.url];
  const stale = !snapshot?.updatedAt || now - Date.parse(snapshot.updatedAt) > PERIOD + 20 * 60000;
  const sokoStale = !sokoFeed?.checkedAt || now - Date.parse(sokoFeed.checkedAt) > PERIOD + 20 * 60000;
  const sokoOnline = !sokoStale && !sokoFeed.error;
  return {
    status:stale || !sokoOnline ? 'degraded' : active < scheduledFeeds.length ? 'partial' : 'healthy',
    feedsOnline:active, feedsTotal:scheduledFeeds.length, sokoOnline, stale,
    updatedAt:snapshot?.updatedAt || null,
    lastAttemptAt:snapshot ? new Date(snapshot.attemptedAt).toISOString() : null
  };
}

export function headlines(snapshot, section, now = Date.now()) {
  const selected = section === 'top' ? ['soko',...desks] : Object.hasOwn(sections,section) ? [section] : [];
  const groups = selected.map(desk => sections[desk]
    .flatMap(feed => snapshot?.feeds[feed.url]?.stories || [])
    .filter(story => now - Date.parse(story.date) <= MAX_AGE)
    .filter(story => desk !== 'soko' || story.priority)
    .sort((a,b) => Number(b.priority) - Number(a.priority) || b.date.localeCompare(a.date))
    .map(story => ({...story,section:desk})));
  const stories = [];
  const seenTitles = new Set();
  const seenLinks = new Set();
  function add(story) {
    const title = story.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const url = new URL(story.url);
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_|^(fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
    }
    const link = url.href;
    if (seenTitles.has(title) || seenLinks.has(link)) return;
    seenTitles.add(title);
    seenLinks.add(link);
    stories.push(story);
  }
  if (section === 'top') {
    for (const story of groups[0]) {
      add(story);
      if (stories.length === 6) break;
    }
  }
  for (let position = 0; position < 120 && stories.length < 72; position++) {
    for (const group of groups) {
      if (group[position]) add(group[position]);
      if (stories.length === 72) break;
    }
  }
  const feedUrls = new Set(selected.flatMap(desk => sections[desk].map(feed => feed.url)));
  const status = health(snapshot,now);
  return {...status,stories,feedsTotal:feedUrls.size,feedsOnline:[...feedUrls].filter(url => {
    const feed = snapshot?.feeds[url];
    return feed?.checkedAt && !feed.error;
  }).length};
}
