import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createSpellingDictionaryFromTrieFile } from 'cspell-dictionary';

const require = createRequire(import.meta.url);

// Istilah teknologi, keamanan siber, tata kelola, dan bisnis modern yang sering tidak ada di kamus trie lama
const ENGLISH_MODERN_TERMS = new Set([
  'cybersecurity',
  'cyber',
  'cybercrime',
  'cyberattack',
  'cyberspace',
  'devops',
  'devsecops',
  'fintech',
  'govtech',
  'regtech',
  'edtech',
  'insurtech',
  'microservices',
  'microservice',
  'middleware',
  'onboarding',
  'offboarding',
  'helpdesk',
  'codebase',
  'monorepo',
  'serverless',
  'webhook',
  'webhooks',
  'websocket',
  'oauth',
  'chatbot',
  'chatbots',
  'deepfake',
  'clickbait',
  'livestream',
  'podcast',
  'podcasts',
  'webinar',
  'webinars',
  'changelog',
  'rollout',
  'rollback',
  'hotfix',
  'bugfix',
  'workaround',
  'downtime',
  'uptime',
  'techstack',
  'pentest',
  'pentesting',
  'spyware',
  'adware',
  'botnet',
  'multitenant',
  'whitelisting',
  'blacklisting',
  'upskilling',
  'reskilling',
  'crowdsourcing',
  'scalability',
  'observability',
  'auditability',
  'interoperability',
  'cryptocurrency',
  'cryptocurrencies',
  'stakeholders',
  'deliverables',
  'workflows',
  'dashboards',
  'datasets',
  'endpoints',
  'checklists',
  'spreadsheets',
  'firewalls',
  'usernames',
  'passwords',
  'roadmaps',
  'timelines',
  'frameworks',
  'workloads',
  'sandbox',
  'sandboxing',
  'zero-trust',
  'e-commerce',
  'e-learning',
  'e-government',
]);

const ENGLISH_COMPOUND_PREFIXES = [
  'cyber',
  'micro',
  'macro',
  'multi',
  'meta',
  'hyper',
  'super',
  'inter',
  'intra',
  'ultra',
  'infra',
  'semi',
  'anti',
  'auto',
  'over',
  'under',
  'cross',
  'post',
  'crypto',
  'tele',
  'pseudo',
  'techno',
];

const ENGLISH_INFLECTION_SUFFIXES = ['ing', 'ed', 'es', 's', 'ly', 'ness', 'ment', 'able', 'ible'];

let englishDictionary = null;

export function loadEnglishDictionary() {
  if (englishDictionary) return englishDictionary;

  const extConfigPath = require.resolve('@cspell/dict-en_us/cspell-ext.json');
  const triePath = path.join(path.dirname(extConfigPath), 'en_US.trie.gz');
  const trieData = gunzipSync(readFileSync(triePath)).toString('utf8');
  englishDictionary = createSpellingDictionaryFromTrieFile(trieData, 'en-us', triePath, {
    locale: 'en-US',
  });
  return englishDictionary;
}

function isKnownEnglishBase(enDict, candidate) {
  return ENGLISH_MODERN_TERMS.has(candidate) || enDict.has(candidate, { ignoreCase: true });
}

/**
 * Memeriksa apakah suatu token adalah istilah/kata bahasa Inggris, termasuk kata modern
 * (mis. Cybersecurity, microservices, onboarding) dan bentuk berprefiks/berimbuhan Inggris.
 */
export function isEnglishWord(word) {
  if (!word || typeof word !== 'string' || word.length < 3) return false;
  const lower = word.toLowerCase();
  const enDict = loadEnglishDictionary();

  if (isKnownEnglishBase(enDict, lower)) {
    return true;
  }

  for (const prefix of ENGLISH_COMPOUND_PREFIXES) {
    if (!lower.startsWith(prefix)) continue;
    const rest = lower.slice(prefix.length);
    if (rest.length >= 4 && isKnownEnglishBase(enDict, rest)) {
      return true;
    }
  }

  for (const suffix of ENGLISH_INFLECTION_SUFFIXES) {
    if (!lower.endsWith(suffix)) continue;
    const stem = lower.slice(0, -suffix.length);
    if (stem.length >= 4 && isKnownEnglishBase(enDict, stem)) {
      return true;
    }
  }

  return false;
}
