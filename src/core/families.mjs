// Keep model identity separate from the client or API gateway that served it.
function family(label, vendor, dark, light, pattern) {
  return { label, vendor, dark, light, pattern };
}

// Hue references: Lobe Icons static SVG 1.107.0 and parent brands. Adjust for small marks.
// Keep classic ChatGPT green, Qwen violet and neutral ink for monochrome marks.
export const FAMILIES = {
  // Some Nemotron models carry the base model's name as well (Llama, Qwen).
  nemotron: family('Nemotron', 'NVIDIA', '#91ca3b', '#538000', /(?:^|[^a-z])nemotron(?:[^a-z]|$)/),
  openai: family('OpenAI', 'OpenAI', '#34bb99', '#087e64', /(?:^|[^a-z])(?:gpt|o[134]|codex|chatgpt)(?:[^a-z]|$)/),
  gemini: family('Gemini', 'Google', '#79bafa', '#2675cc', /gemini/),
  claude: family('Claude', 'Anthropic', '#e18868', '#bb5738', /claude|sonnet|opus|haiku|fable/),
  grok: family('Grok', 'xAI', '#e1e5ea', '#2b3038', /grok/),
  deepseek: family('DeepSeek', 'DeepSeek', '#7888ff', '#495fe1', /deepseek/),
  kimi: family('Kimi', 'Moonshot AI', '#4096ff', '#0872d9', /(?:^|[^a-z])(?:kimi|moonshot)(?:ai)?(?:[^a-z]|$)/),
  qwen: family('Qwen', 'Alibaba', '#9885ff', '#5643db', /qwen|qwq(?:-|$)/),
  glm: family('GLM', 'Z.ai', '#899eff', '#435ada', /(?:chat)?glm(?:[^a-z]|$)|zhipu/),
  minimax: family('MiniMax', 'MiniMax', '#ff6386', '#cc215b', /minimax|abab\d/),
  mimo: family('MiMo', 'Xiaomi', '#ff863c', '#c35300', /(?:^|[^a-z])mimo(?:[^a-z]|$)/),
  mistral: family('Mistral', 'Mistral AI', '#ffbe37', '#a66b00', /mistral|mixtral|codestral|devstral|ministral|magistral/),
  llama: family('Llama', 'Meta', '#539cff', '#0867df', /(?:^|[^a-z])llama/),
  doubao: family('Doubao', 'ByteDance', '#48d5b8', '#088375', /doubao|seed[-_.]?(?:code|oss|\d)/),
  hunyuan: family('Hunyuan', 'Tencent', '#42c7fa', '#007fac', /hunyuan/),
  ernie: family('ERNIE', 'Baidu', '#669dea', '#1456b5', /ernie/),
  gemma: family('Gemma', 'Google', '#b1c5ff', '#506dc0', /gemma/),
  command: family('Command', 'Cohere', '#d18ee2', '#9954ad', /cohere|command-(?:r|a)(?:$|[-.])/),
  phi: family('Phi', 'Microsoft', '#48b7ef', '#007bad', /(?:^|[^a-z])phi[-_.]?[1-9](?:[^a-z]|$)/),
  nova: family('Nova', 'Amazon', '#ffa729', '#b56500', /(?:^|[^a-z])nova[-_.](?:\d+[-_.])?(?:pro|lite|micro|premier|sonic|omni|act|canvas|reel)(?:[^a-z]|$)/),
  granite: family('Granite', 'IBM', '#78a9ff', '#0050c9', /(?:^|[^a-z])granite[-_.]?(?:\d|code|guardian|vision)/),
  jamba: family('Jamba', 'AI21 Labs', '#c4bdba', '#574f4d', /(?:^|[^a-z])jamba(?:[^a-z]|$)/),
  sonar: family('Sonar', 'Perplexity', '#39becf', '#137d8b', /(?:^|[^a-z])sonar(?:$|[-_.:](?:pro|small|large|online|chat|reasoning|deep|\d))/),
  yi: family('Yi', '01.AI', '#52db68', '#128333', /(?:^|[^a-z])yi[-_.](?:\d|large|medium|lightning|vision|coder|spark)/),
  ling: family('Ling', 'InclusionAI', '#6386ff', '#144dff', /(?:^|[^a-z])(?:ling|ring)[-_.](?:\d|mini|flash|plus|pro|reasoning)/),
  other: family('Other', null, '#8b9bb0', '#68798e'),
};

export function classifyPool(model) {
  const name = String(model || '').trim().toLowerCase();
  if (modelFamilies.has(name)) return modelFamilies.get(name);
  const family = detectFamily(name);
  if (modelFamilies.size >= 2048) modelFamilies.clear();
  modelFamilies.set(name, family);
  return family;
}
const modelFamilies = new Map();
function detectFamily(name) {
  // A gateway prefix (e.g. openai/...) is weaker evidence than a model ID.
  for (const candidate of name.includes('/') ? [name.split('/').at(-1), name] : [name]) {
    for (const [id, pattern] of families) if (pattern.test(candidate)) return id;
  }
  if (/\bopenai\b/.test(name)) return 'openai';
  if (/\banthropic\b/.test(name)) return 'claude';
  if (/\bxai\b/.test(name)) return 'grok';
  return 'other';
}
const families = Object.entries(FAMILIES).filter(([, f]) => f.pattern).map(([id, f]) => [id, f.pattern]);

export function modelVendor(model) {
  return FAMILIES[classifyPool(model)].vendor;
}


// A separate filter is needed only when one vendor owns multiple families.
export const vendorGroups = {};
export const groupFor = {};
for (const [id,family] of Object.entries(FAMILIES)) {
  if (!family.vendor) continue;
  const members = Object.keys(FAMILIES).filter(k=>FAMILIES[k].vendor===family.vendor);
  if (members.length<2) continue;
  const key='vendor_'+members[0];
  vendorGroups[key] ??= members;
  groupFor[id]=key;
}
export function matchesFilter(family,filter) {
  return family===filter || Boolean(filter && groupFor[family]===filter);
}
export function vendorLabel(id) {
  return FAMILIES[vendorGroups[id]?.[0] || id]?.vendor || 'Other';
}
