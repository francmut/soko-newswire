import { page } from '../dist/page.mjs';
import { headlines, health, readSnapshot, refreshNews } from './news.mjs';

const noStore = {'cache-control':'no-store'};

export default {
  async scheduled(event, env) {
    await refreshNews(env,event.scheduledTime);
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/news' || url.pathname === '/api/health') {
      try {
        const snapshot = await readSnapshot(env);
        if (url.pathname === '/api/health') {
          const status = health(snapshot);
          return Response.json(status,{status:status.status === 'degraded' ? 503 : 200,headers:noStore});
        }
        const news = headlines(snapshot,url.searchParams.get('section') || 'top');
        return Response.json(news,{headers:noStore});
      } catch (error) {
        console.error('Snapshot read failed',error);
        return Response.json({error:'Headlines temporarily unavailable'},{status:503,headers:noStore});
      }
    }
    if (url.pathname !== '/') return new Response('Page not found',{status:404});
    return new Response(page,{headers:{'content-type':'text/html; charset=utf-8','x-content-type-options':'nosniff'}});
  }
};
