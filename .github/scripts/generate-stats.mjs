import { mkdir, writeFile } from "node:fs/promises";

const owner = process.env.GITHUB_REPOSITORY_OWNER;
const token = process.env.GITHUB_TOKEN;
const outputDirectory = process.env.OUTPUT_DIRECTORY ?? "dist";
const excludedLanguages = new Set(["C#", "Jupyter Notebook"]);

if (!owner || !token) {
  throw new Error("GITHUB_REPOSITORY_OWNER and GITHUB_TOKEN are required.");
}

async function githubJson(url) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });

  if (!response.ok) {
    throw new Error(`GitHub API request failed (${response.status}): ${url}`);
  }

  return response;
}

async function getRepositories() {
  const repositories = [];
  let url = `https://api.github.com/users/${encodeURIComponent(owner)}/repos?type=owner&per_page=100`;

  while (url) {
    const response = await githubJson(url);
    repositories.push(...(await response.json()));
    const next = response.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/);
    url = next?.[1] ?? "";
  }

  return repositories;
}

async function getLanguageTotals(repositories) {
  const totals = new Map();
  let index = 0;

  async function worker() {
    while (index < repositories.length) {
      const repository = repositories[index++];
      const response = await githubJson(repository.languages_url);
      const languages = await response.json();

      for (const [language, bytes] of Object.entries(languages)) {
        if (excludedLanguages.has(language)) {
          continue;
        }
        totals.set(language, (totals.get(language) ?? 0) + bytes);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(6, repositories.length) }, worker));
  return [...totals].sort((a, b) => b[1] - a[1]).slice(0, 6);
}

function escapeXml(value) {
  return String(value).replace(/[<>&"']/g, (character) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    '"': "&quot;",
    "'": "&apos;",
  })[character]);
}

function statsSvg(repositories) {
  const stars = repositories.reduce((sum, repository) => sum + repository.stargazers_count, 0);
  const forks = repositories.reduce((sum, repository) => sum + repository.forks_count, 0);
  const metrics = [
    ["Repositórios públicos", repositories.length],
    ["Estrelas recebidas", stars],
    ["Forks", forks],
  ];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="495" height="220" viewBox="0 0 495 220" role="img" aria-label="Estatísticas públicas do GitHub">
  <rect width="494" height="219" x="0.5" y="0.5" rx="8" fill="#282a36" stroke="#44475a"/>
  <text x="24" y="38" fill="#f8f8f2" font-family="Arial,sans-serif" font-size="18" font-weight="bold">Estatísticas do GitHub</text>
  <text x="24" y="58" fill="#bd93f9" font-family="Arial,sans-serif" font-size="12">${escapeXml(owner)}</text>
  ${metrics.map(([label, value], index) => {
    const x = 24 + index * 155;
    return `<g>
      <rect x="${x}" y="92" width="143" height="100" rx="6" fill="#343746"/>
      <text x="${x + 12}" y="132" fill="#f8f8f2" font-family="Arial,sans-serif" font-size="23" font-weight="bold">${value}</text>
      <text x="${x + 12}" y="158" fill="#c5c8d3" font-family="Arial,sans-serif" font-size="11">${escapeXml(label)}</text>
    </g>`;
  }).join("")}
</svg>`;
}

function languagesSvg(languages) {
  const total = languages.reduce((sum, [, bytes]) => sum + bytes, 0);
  const colors = ["#bd93f9", "#8be9fd", "#50fa7b", "#ff79c6", "#f1fa8c", "#ffb86c"];
  const rows = languages.length
    ? languages.map(([language, bytes], index) => {
      const y = 68 + index * 25;
      const percentage = total ? (bytes / total) * 100 : 0;
      const color = colors[index % colors.length];
      return `<g>
        <circle cx="29" cy="${y - 4}" r="5" fill="${color}"/>
        <text x="42" y="${y}" fill="#f8f8f2" font-family="Arial,sans-serif" font-size="12">${escapeXml(language)}</text>
        <rect x="190" y="${y - 13}" width="230" height="8" rx="4" fill="#44475a"/>
        <rect x="190" y="${y - 13}" width="${Math.max(2, 230 * percentage / 100)}" height="8" rx="4" fill="${color}"/>
        <text x="462" y="${y}" text-anchor="end" fill="#c5c8d3" font-family="Arial,sans-serif" font-size="11">${percentage.toFixed(1)}%</text>
      </g>`;
    }).join("")
    : `<text x="24" y="82" fill="#c5c8d3" font-family="Arial,sans-serif" font-size="12">Sem dados de linguagens nos repositórios públicos.</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="495" height="230" viewBox="0 0 495 230" role="img" aria-label="Linguagens mais usadas nos repositórios públicos">
  <rect width="494" height="229" x="0.5" y="0.5" rx="8" fill="#282a36" stroke="#44475a"/>
  <text x="24" y="38" fill="#f8f8f2" font-family="Arial,sans-serif" font-size="18" font-weight="bold">Linguagens mais usadas</text>
  ${rows}
</svg>`;
}

const repositories = await getRepositories();
const languages = await getLanguageTotals(repositories);
await mkdir(outputDirectory, { recursive: true });
await Promise.all([
  writeFile(`${outputDirectory}/stats.svg`, statsSvg(repositories)),
  writeFile(`${outputDirectory}/top-langs.svg`, languagesSvg(languages)),
]);
