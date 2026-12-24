/** GET /knowledge-home — read-only aggregate for the knowledge home page (stats, review queue, concepts, recent). */
import { json } from '../http.ts';
import type { RouteContext } from '../http.ts';
import { buildKnowledgeHome } from '../../library/home.ts';

export async function knowledgeHome({ res }: RouteContext) {
  json(res, 200, { ok: true, value: await buildKnowledgeHome() });
}
