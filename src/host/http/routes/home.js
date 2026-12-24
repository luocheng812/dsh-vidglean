/** GET /knowledge-home — read-only aggregate for the knowledge home page (stats, review queue, concepts, recent). */
import { json } from '../http.js';
import { buildKnowledgeHome } from '../../library/home.js';
export async function knowledgeHome({ req: _req, res, url: _url, settings: _settings, ctx: _ctx }) {
  json(res, 200, { ok: true, value: await buildKnowledgeHome() });
}
