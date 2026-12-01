// Generates GitHub stats cards (SVG) for the profile README.
// Runs in GitHub Actions with GITHUB_TOKEN; no third-party service involved.
// Usage: GITHUB_TOKEN=... node .github/scripts/stats.mjs [--mock]

import { writeFileSync, mkdirSync } from 'node:fs';

const USER = process.env.STATS_USER || 'deckardLong';
const OUT = 'assets/stats';

const C = {
  bg: '#FBF9F4', border: '#E2DACB', title: '#1F3A5F', text: '#4A5568',
  value: '#2D3748', muted: '#8A94A6', gold: '#B08D57',
};

const QUERY = `
query($login: String!, $after: String) {
  user(login: $login) {
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection { totalCommitContributions restrictedContributionsCount }
    repositories(ownerAffiliations: OWNER, isFork: false, first: 100, after: $after) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
  }
}`;

async function gql(variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${process.env.GITHUB_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors || json));
  return json.data.user;
}

async function collect() {
  let after = null, first = null;
  const repos = [];
  do {
    const u = await gql({ login: USER, after });
    first ??= u;
    repos.push(...u.repositories.nodes);
    after = u.repositories.pageInfo.hasNextPage ? u.repositories.pageInfo.endCursor : null;
  } while (after);

  const langs = new Map();
  for (const r of repos) for (const e of r.languages.edges) {
    const cur = langs.get(e.node.name) || { size: 0, color: e.node.color || C.muted };
    cur.size += e.size;
    langs.set(e.node.name, cur);
  }
  return {
    stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
    commits: first.contributionsCollection.totalCommitContributions + first.contributionsCollection.restrictedContributionsCount,
    prs: first.pullRequests.totalCount,
    issues: first.issues.totalCount,
    repos: first.repositories.totalCount,
    followers: first.followers.totalCount,
    langs: [...langs].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.size - a.size),
  };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n));
const FONT = `font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif"`;

function card(w, h, title, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="8" fill="${C.bg}" stroke="${C.border}"/>
  <text x="25" y="38" ${FONT} font-size="18" font-weight="600" fill="${C.title}">${esc(title)}</text>
${body}
</svg>
`;
}

function overview(s) {
  const rows = [
    ['Total stars', s.stars], ['Commits (last year)', s.commits], ['Pull requests', s.prs],
    ['Issues', s.issues], ['Public repositories', s.repos], ['Followers', s.followers],
  ];
  const body = rows.map(([label, v], i) => {
    const y = 72 + i * 21;
    return `  <g ${FONT} font-size="14">
    <circle cx="31" cy="${y - 5}" r="3.5" fill="${C.gold}"/>
    <text x="44" y="${y}" fill="${C.text}">${label}:</text>
    <text x="335" y="${y}" fill="${C.value}" font-weight="700" text-anchor="end">${fmt(v)}</text>
  </g>`;
  }).join('\n');
  return card(360, 200, `${USER}'s GitHub Stats`, body);
}

function languages(s) {
  const top = s.langs.slice(0, 6);
  const total = top.reduce((a, l) => a + l.size, 0) || 1;
  const barW = 310;
  let x = 25;
  const bar = top.map((l) => {
    const w = (l.size / total) * barW;
    const seg = `<rect x="${x.toFixed(2)}" y="58" width="${w.toFixed(2)}" height="8" fill="${l.color}"/>`;
    x += w;
    return seg;
  }).join('');
  const items = top.map((l, i) => {
    const cx = i % 2 === 0 ? 25 : 200, y = 96 + Math.floor(i / 2) * 25;
    const pct = ((l.size / total) * 100).toFixed(2);
    return `  <g ${FONT} font-size="12">
    <circle cx="${cx + 5}" cy="${y - 4}" r="5" fill="${l.color}"/>
    <text x="${cx + 16}" y="${y}" fill="${C.text}">${esc(l.name)} ${pct}%</text>
  </g>`;
  }).join('\n');
  const body = `  <defs><clipPath id="bar"><rect x="25" y="58" width="${barW}" height="8" rx="4"/></clipPath></defs>
  <g clip-path="url(#bar)">${bar}</g>
${items}`;
  return card(360, 200, 'Most Used Languages', body);
}

const MOCK = {
  stars: 12, commits: 259, prs: 4, issues: 2, repos: 9, followers: 5,
  langs: [
    { name: 'Jupyter Notebook', size: 5848, color: '#DA5B0B' }, { name: 'Python', size: 2101, color: '#3572A5' },
    { name: 'JavaScript', size: 875, color: '#f1e05a' }, { name: 'TeX', size: 833, color: '#3D6117' },
    { name: 'TypeScript', size: 195, color: '#3178c6' }, { name: 'CSS', size: 148, color: '#663399' },
  ],
};

const stats = process.argv.includes('--mock') ? MOCK : await collect();
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/overview.svg`, overview(stats));
writeFileSync(`${OUT}/languages.svg`, languages(stats));
console.log('stats written', { ...stats, langs: stats.langs.slice(0, 6).map((l) => l.name) });
