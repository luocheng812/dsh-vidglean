/** Collection paths and a small topic tree: 'A/B/C' means a child path under 'A' -> 'B'. */

/** One node of the collection tree. */
export interface CollectionTreeNode {
  /** Full path (e.g. 'AI/检索'). */
  path: string;
  /** Leaf label (last path segment). */
  name: string;
  /** Direct children, sorted by name. */
  children: CollectionTreeNode[];
}

/** Normalize one collection path: trim, drop a leading '#', collapse spaces around '/', drop empty segments. */
export function normCollectionPath(raw: unknown): string {
  const parts = String(raw ?? '')
    .trim()
    .replace(/^#+/, '')
    .split('/')
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  return parts.join('/').slice(0, 80);
}

/** Normalize a list of collection paths: dedupe, drop empty, cap at 30 (same cap as normTags). */
export function normCollectionPaths(raw: unknown): string[] {
  const arr = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,，;；]/) : [];
  const out: string[] = [];
  for (const item of arr) {
    const p = normCollectionPath(item);
    if (p && !out.includes(p)) out.push(p);
  }
  return out.slice(0, 30);
}

/** Build a sorted tree from a flat list of collection paths. Intermediate nodes are synthesized. */
export function buildCollectionTree(raw: unknown): CollectionTreeNode[] {
  const paths = normCollectionPaths(raw);
  const roots: CollectionTreeNode[] = [];
  const find = (list: CollectionTreeNode[], name: string, path: string): CollectionTreeNode => {
    let node = list.find((n) => n.name === name);
    if (!node) {
      node = { path, name, children: [] };
      list.push(node);
    }
    return node;
  };
  for (const path of paths) {
    const parts = path.split('/');
    let level = roots;
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      const node = find(level, part, acc);
      level = node.children;
    }
  }
  const sortNodes = (list: CollectionTreeNode[]): void => {
    list.sort((a, b) => a.name.localeCompare(b.name));
    for (const n of list) sortNodes(n.children);
  };
  sortNodes(roots);
  return roots;
}

/** Does a video's collection list match a filter? The filter matches the exact path or a subtree. */
export function collectionMatches(collections: unknown, filter: unknown): boolean {
  const f = normCollectionPath(filter);
  if (!f) return true;
  return (Array.isArray(collections) ? collections : []).some((c) => {
    const p = normCollectionPath(c);
    return p === f || p.startsWith(`${f}/`);
  });
}
