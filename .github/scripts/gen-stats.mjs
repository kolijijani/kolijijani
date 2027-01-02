import fs from "node:fs";
import path from "node:path";

const owner = process.env.GITHUB_OWNER || "kolijijani";
const token = process.env.GITHUB_TOKEN;
const outDir = process.env.OUT_DIR || "dist";

if (!token) {
  console.error("GITHUB_TOKEN is required");
  process.exit(1);
}

const query = `
query($login: String!) {
  user(login: $login) {
    name
    followers { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node { name color }
          }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
    }
  }
}`;

const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "User-Agent": "kolijijani-stats-gen",
  },
  body: JSON.stringify({ query, variables: { login: owner } }),
});

if (!res.ok) {
  throw new Error(`GitHub GraphQL error: ${res.status} ${await res.text()}`);
}

const json = await res.json();
if (json.errors) {
  throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
}

const u = json.data.user;
const repos = u.repositories.nodes || [];
const totalStars = repos.reduce((sum, r) => sum + (r.stargazerCount || 0), 0);
const cc = u.contributionsCollection;
const totalCommits = (cc.totalCommitContributions || 0) + (cc.restrictedContributionsCount || 0);
const totalPRs = cc.totalPullRequestContributions || 0;
const totalIssues = cc.totalIssueContributions || 0;
const totalRepos = u.repositories.totalCount || 0;

const langMap = new Map();
for (const repo of repos) {
  for (const edge of repo.languages?.edges || []) {
    const name = edge.node.name;
    const prev = langMap.get(name) || { name, color: edge.node.color || "#38BDF8", size: 0 };
    prev.size += edge.size;
    langMap.set(name, prev);
  }
}

const sortedLangs = [...langMap.values()].sort((a, b) => b.size - a.size).slice(0, 6);
const totalBytes = sortedLangs.reduce((s, l) => s + l.size, 0) || 1;
const langs = sortedLangs.map((l) => ({
  ...l,
  pct: (l.size / totalBytes) * 100,
}));

const themes = {
  dark: {
    bg: "#090D16",
    border: "#1E293B",
    title: "#38BDF8",
    label: "#94A3B8",
    value: "#F8FAFC",
    track: "#1E293B",
  },
  light: {
    bg: "#FFFFFF",
    border: "#CBD5E1",
    title: "#0284C7",
    label: "#475569",
    value: "#0F172A",
    track: "#E2E8F0",
  },
};

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function renderStats(t) {
  const rows = [
    ["Public Repos", totalRepos],
    ["Total Stars", totalStars],
    ["Commits (1Y)", totalCommits],
    ["Pull Requests", totalPRs],
    ["Issues", totalIssues],
  ];
  const rowSvg = rows
    .map(
      ([label, val], i) => `
    <g transform="translate(24, ${56 + i * 21})">
      <circle cx="4" cy="-4" r="3" fill="${t.title}" />
      <text x="16" y="0" fill="${t.label}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="12.5">${esc(label)}</text>
      <text x="332" y="0" text-anchor="end" fill="${t.value}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="12.5" font-weight="700">${esc(val)}</text>
    </g>`
    )
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="165" viewBox="0 0 380 165" fill="none">
  <rect x="0.5" y="0.5" width="379" height="164" rx="8" fill="${t.bg}" stroke="${t.border}" />
  <text x="24" y="32" fill="${t.title}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="15" font-weight="700">${esc(owner)}'s GitHub Stats</text>
  ${rowSvg}
</svg>
`;
}

function renderLangs(t) {
  const barW = 332;
  let cursor = 0;
  const barSegs = langs
    .map((l) => {
      const w = Math.max(2, (l.pct / 100) * barW);
      const seg = `<rect x="${cursor.toFixed(1)}" y="0" width="${w.toFixed(1)}" height="8" fill="${l.color}" />`;
      cursor += w;
      return seg;
    })
    .join("");

  const legend = langs
    .map((l, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 24 + col * 172;
      const y = 84 + row * 24;
      return `
    <g transform="translate(${x}, ${y})">
      <circle cx="5" cy="-4" r="4.5" fill="${l.color}" />
      <text x="16" y="0" fill="${t.label}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="12">${esc(l.name)}</text>
      <text x="156" y="0" text-anchor="end" fill="${t.value}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="11.5" font-weight="600">${l.pct.toFixed(1)}%</text>
    </g>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="165" viewBox="0 0 380 165" fill="none">
  <defs>
    <clipPath id="bar-clip"><rect x="0" y="0" width="${barW}" height="8" rx="4" /></clipPath>
  </defs>
  <rect x="0.5" y="0.5" width="379" height="164" rx="8" fill="${t.bg}" stroke="${t.border}" />
  <text x="24" y="32" fill="${t.title}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="15" font-weight="700">Most Used Languages</text>
  <g transform="translate(24, 48)">
    <rect x="0" y="0" width="${barW}" height="8" rx="4" fill="${t.track}" />
    <g clip-path="url(#bar-clip)">${barSegs}</g>
  </g>
  ${legend || `<text x="24" y="90" fill="${t.label}" font-size="12">No public language data</text>`}
</svg>
`;
}

fs.mkdirSync(outDir, { recursive: true });
for (const [mode, theme] of Object.entries(themes)) {
  fs.writeFileSync(path.join(outDir, `stats-${mode}.svg`), renderStats(theme));
  fs.writeFileSync(path.join(outDir, `langs-${mode}.svg`), renderLangs(theme));
}
console.log(`Generated stats & langs SVGs for ${owner} in ${outDir}`);
