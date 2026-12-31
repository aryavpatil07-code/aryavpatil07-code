// Reads public GitHub data and saves it to profile/data/github.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const here = new URL('.', import.meta.url);
const { username } = JSON.parse(await readFile(new URL('config.json', here), 'utf8'));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN set, so nothing was fetched.');
  process.exit(0);
}

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(JSON.stringify(body.errors ?? body));
  return body.data;
}

const { user } = await gql(`query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      contributionYears
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
    repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
      nodes {
        name stargazerCount
        languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
      }
    }
  }
}`, { login: username });

let commits = 0;
for (const year of user.contributionsCollection.contributionYears) {
  const d = await gql(`query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) { contributionsCollection(from: $from, to: $to) { totalCommitContributions } }
  }`, { login: username, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` });
  commits += d.user.contributionsCollection.totalCommitContributions;
}

// The profile repo itself is left out of the repo count and the languages.
const repos = user.repositories.nodes.filter((r) => r.name.toLowerCase() !== username.toLowerCase());
const languages = {};
for (const r of repos) for (const e of r.languages.edges) languages[e.node.name] = (languages[e.node.name] ?? 0) + e.size;

const cal = user.contributionsCollection.contributionCalendar;
const out = {
  commits,
  pullRequests: user.pullRequests.totalCount,
  issues: user.issues.totalCount,
  stars: user.repositories.nodes.reduce((n, r) => n + r.stargazerCount, 0),
  repos: repos.length,
  followers: user.followers.totalCount,
  languages,
  totalContributions: cal.totalContributions,
  days: cal.weeks.flatMap((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount }))),
};
await mkdir(new URL('data/', here), { recursive: true });
await writeFile(new URL('data/github.json', here), JSON.stringify(out, null, 2));
console.log(`Saved ${out.days.length} days and ${repos.length} repos for ${username}.`);
