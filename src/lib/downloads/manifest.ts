type Mapping = Record<string, unknown>;

// The publisher emits two-space mappings and lists of mappings. A list item
// starts on the dash line; its remaining keys must line up with the first.
export function parseManifest(body: string) {
  const root: Mapping = Object.create(null);
  const levels: (Mapping | Mapping[])[] = [root];
  let needsChild = false;
  for (const line of body.split(/\r?\n/)) {
    if (!line) continue;
    const match = /^( {0,10})(- )?([a-zA-Z]\w*):(?: (.+))?$/.exec(line);
    if (!match) return;
    const [, spaces, dash, key, raw] = match;
    let depth = spaces.length / 2;
    let parent = levels[depth];
    if (!parent || (needsChild && depth !== levels.length - 1)) return;
    if (Array.isArray(parent)) {
      if (!dash) return;
      const item: Mapping = Object.create(null);
      parent.push(item);
      levels[++depth] = parent = item;
    } else if (dash) return;
    levels.length = depth + 1;
    if (key in parent) return;
    needsChild = raw === undefined;
    if (needsChild) {
      const targets = depth === 2 && key === 'targets' && levels[1] === root.releases;
      if (!targets && depth !== 3 && !(depth === 0 && (key === 'releases' || key === 'signatures'))) return;
      levels.push(parent[key] = targets ? Object.create(null) : []);
    } else if (depth === 3) return;
    else if (raw.startsWith('"')) {
      try { parent[key] = JSON.parse(raw); } catch { return; }
    } else if (/^'(?:[^']|'')*'$/.test(raw)) parent[key] = raw.slice(1, -1).replaceAll("''", "'");
    else if (/^-?(?:0|[1-9]\d*)$/.test(raw)) parent[key] = Number(raw);
    else if (/^[\w+/.=-]+(?::[\w+/.=-]+)*$/.test(raw)) parent[key] = raw;
    else return;
  }
  if (!needsChild && root.format === 1 && root.name === 'Crychic' && Array.isArray(root.releases)) {
    return root.releases as Mapping[];
  }
}
