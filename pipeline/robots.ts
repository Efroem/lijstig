/** Minimale robots.txt-parser: Allow/Disallow met `*` en `$`, langste regel wint. */

interface Rule {
  allow: boolean;
  pattern: RegExp;
  length: number;
}

export interface RobotsRules {
  isAllowed(path: string): boolean;
}

function toRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

/** Leest de regels voor `agent`; zonder eigen groep gelden de regels voor `*`. */
export function parseRobots(text: string, agent = 'lijstig'): RobotsRules {
  const groups = new Map<string, Rule[]>();
  let current: string[] = [];
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!match) continue;
    const field = match[1].toLowerCase();
    const value = match[2].trim();
    if (field === 'user-agent') {
      if (!lastWasAgent) current = [];
      current.push(value.toLowerCase());
      if (!groups.has(value.toLowerCase())) groups.set(value.toLowerCase(), []);
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if ((field === 'allow' || field === 'disallow') && value) {
      const rule: Rule = { allow: field === 'allow', pattern: toRegExp(value), length: value.length };
      for (const name of current) groups.get(name)?.push(rule);
    }
  }
  const own = [...groups.entries()].find(([name]) => name !== '*' && agent.includes(name));
  const rules = own?.[1] ?? groups.get('*') ?? [];
  return {
    isAllowed(path: string): boolean {
      let best: Rule | null = null;
      for (const rule of rules) {
        if (!rule.pattern.test(path)) continue;
        if (!best || rule.length > best.length || (rule.length === best.length && rule.allow)) best = rule;
      }
      return best ? best.allow : true;
    },
  };
}
