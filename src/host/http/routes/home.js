/** GET /knowledge-home — read-only aggregate for the knowledge home page (stats, review queue, concepts, recent). */
import { json } from '../http.js';
import { buildKnowledgeHome } from '../../library/home.js';

export async function knowledgeHome({ req, res, url, settings, ctx }) {
  json(res, 200, { ok: true, value: await buildKnowledgeHome() });
}
