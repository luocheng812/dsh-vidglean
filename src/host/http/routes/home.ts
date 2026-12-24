/** GET /knowledge-home — read-only aggregate for the knowledge home page (stats, review queue, concepts, recent). */
import { json } from '../http.ts';
import { buildKnowledgeHome } from '../../library/home.ts';

export async function knowledgeHome({ req: _req, res, url: _url, settings: _settings, ctx: _ctx }: any) {
  json(res, 200, { ok: true, value: await buildKnowledgeHome() });
}
