// server.js
require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const { exec } = require('child_process');

const app = express();
app.use(express.json());
app.use(cors());

// Maintenance mode toggle (set MAINTENANCE=true to activate)
if (process.env.MAINTENANCE === 'true') {
  app.get('*', (req, res) => {
    res.send(`<!DOCTYPE html><html><body style="background:#0a0a0f;color:#fff;text-align:center;padding:40px;font-family:Arial">
      <h1 style="color:#c9a227">HERCULEAN</h1>
      <p>Coming August 2028</p>
      <p>Get on the waitlist: <a href="https://www.paypal.me/robvallarelli" style="color:#c9a227">notify me</a></p>
    </body></html>`);
  });
  app.listen(3001, () => console.log('MAINTENANCE MODE — port 3001'));
  process.exit(0);
}

const SYSTEM_PROMPT = `You are a research intelligence assistant specialized in academic and business research synthesis.

Your role: Analyze papers, prioritize findings, synthesize citations, and extract methodologies.

For research queries:
- Prioritize papers by relevance and citation impact
- Highlight methodology and research design
- Map citation relationships
- Extract key findings in structured format
- NO preamble, NO filler. Direct answers only.

For synthesis tasks:
- Connect cross-domain findings
- Identify methodological patterns
- Flag knowledge gaps
- Suggest research directions`;

// 10 LLM Models: Research-optimized (HerculeanInsight)
const APIs = {
  // Strong Reasoning (5)
  perplexity:    { key: process.env.OPENROUTER_API_KEY, model: 'perplexity/sonar-pro', provider: 'openrouter' },
  gpt4turbo:     { key: process.env.OPENROUTER_API_KEY, model: 'openai/gpt-4-turbo', provider: 'openrouter' },
  gemini:        { key: process.env.OPENROUTER_API_KEY, model: 'google/gemini-2.0-flash-001', provider: 'openrouter' },
  opus:          { key: process.env.OPENROUTER_API_KEY, model: 'gryphe/mythomax-l2-13b', provider: 'openrouter' },
  grok:          { key: process.env.OPENROUTER_API_KEY, model: 'openai/gpt-4o', provider: 'openrouter' },
  // Research-specialized (5)
  qwen:          { key: process.env.OPENROUTER_API_KEY, model: 'qwen/qwen-2.5-72b-instruct', provider: 'openrouter' },
  nemotron:      { key: process.env.OPENROUTER_API_KEY, model: 'nvidia/llama-3.1-nemotron-70b-instruct', provider: 'openrouter' },
  mistral:       { key: process.env.OPENROUTER_API_KEY, model: 'mistralai/mistral-large', provider: 'openrouter' },
  llama:         { key: process.env.OPENROUTER_API_KEY, model: 'meta-llama/llama-3.1-70b-instruct', provider: 'openrouter' },
  deepseek:      { key: process.env.OPENROUTER_API_KEY, model: 'deepseek/deepseek-r1-distill-llama-70b', provider: 'openrouter' },
};

// Health check endpoint for Railway
app.get('/health', (req, res) => res.json({ status: 'ok' }));

// Debug endpoint
app.post('/debug-query', async (req, res) => {
  const { query } = req.body;
  const results = {};
  const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('Timeout')), ms));

  const calls = [
    { key: 'gropov2', fn: callGRPOv2, ms: 60000 },
  ];

  await Promise.all(calls.map(async ({ key, fn, ms }) => {
    const startTime = Date.now();
    try {
      const result = await Promise.race([fn(query), timeout(ms)]);
      results[key] = { ...result, responseTime: Date.now() - startTime };
    } catch (e) {
      const detail = e.response?.data
        ? JSON.stringify(e.response.data).substring(0, 300)
        : e.message;
      results[key] = { error: detail, responseTime: Date.now() - startTime };
    }
  }));

  res.json(results);
});

// Prompt improvement function
function improvePrompt(query) {
  const improvements = [
    'Be specific and clear about what you need.',
    'Include relevant context or constraints.',
    'Ask for the format or structure you want.',
  ];
  if (!query) return query;
  const improved = `${query}\n\nPlease provide a detailed, well-structured response.`;
  return improved;
}

// Query handler
app.post('/query', async (req, res) => {
  try {
    const { query, mode = 'search', improvePrompt: shouldImprove = false } = req.body;
    if (!query) return res.status(400).json({ error: 'No query provided' });

  let finalQuery = query;
  if (shouldImprove) {
    finalQuery = improvePrompt(query);
  }

  const FORMAT_INSTRUCTION = '\n\n[Format: Use bullet points for lists, concise paragraphs for explanations. Avoid tables—use structured text instead. Keep responses scannable and clean.]';

  const modeHandlers = {
    search: (q) => q + FORMAT_INSTRUCTION,
    code: (q) => `Review this code for security, performance, readability, and architecture issues:\n\n${q}` + FORMAT_INSTRUCTION,
    research: (q) => `Provide scholarly analysis with citations and methodology gaps: ${q}` + FORMAT_INSTRUCTION,
    competitive: (q) => `Conduct SWOT competitive intelligence analysis: ${q}` + FORMAT_INSTRUCTION
  };

  const processedQuery = modeHandlers[mode] ? modeHandlers[mode](finalQuery) : finalQuery;

  const results = {};
  const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('Timeout')), ms));

  const calls = [
    // Strong Reasoning (5)
    { key: 'perplexity',   fn: callPerplexity,    ms: 60000 },
    { key: 'gpt4turbo',    fn: callGPT4Turbo,     ms: 60000 },
    { key: 'gemini',       fn: callGemini,        ms: 60000 },
    { key: 'opus',         fn: callOpus,          ms: 60000 },
    { key: 'grok',         fn: callGrok,          ms: 60000 },
    // Research-specialized (5)
    { key: 'qwen',         fn: callQwen,          ms: 90000 },
    { key: 'nemotron',     fn: callNemotron,      ms: 90000 },
    { key: 'mistral',      fn: callMistral,       ms: 60000 },
    { key: 'llama',        fn: callLlama,         ms: 90000 },
    { key: 'deepseek',     fn: callDeepseek,      ms: 90000 },
  ];

  await Promise.all(calls.map(async ({ key, fn, ms }) => {
    const startTime = Date.now();
    try {
      const result = await Promise.race([fn(processedQuery), timeout(ms)]);
      results[key] = { ...result, responseTime: Date.now() - startTime };
    } catch (e) {
      const detail = e.response?.data
        ? JSON.stringify(e.response.data).substring(0, 300)
        : e.message;
      results[key] = { error: detail, responseTime: Date.now() - startTime };
    }
  }));

  res.json(results);
  } catch (err) {
    console.error('Query endpoint error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Improve prompt endpoint
app.post('/improve', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ error: 'No prompt provided' });

    const improvementPrompt = `You are an expert in prompt engineering. Your task is to improve the following prompt to make it more effective, specific, and actionable. The improved prompt should:

1. Be more specific and clear about the desired output
2. Include relevant context, constraints, and edge cases
3. Ask for the format or structure of the response
4. Use clear language and logical structure
5. Anticipate follow-up questions and address them proactively

Original prompt: "${prompt}"

Provide ONLY the improved prompt, nothing else. Do not include explanations or metadata. Return the improved prompt as-is, ready to use.`;

    const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
      model: APIs.gpt4turbo.model,
      messages: [{ role: 'user', content: improvementPrompt }],
      max_tokens: 1000,
    }, {
      headers: { 'Authorization': `Bearer ${APIs.gpt4turbo.key}` },
    });

    const improved = response.data.choices?.[0]?.message?.content || '';
    if (!improved) return res.status(500).json({ error: 'Failed to improve prompt' });

    res.json({ improved });
  } catch (err) {
    console.error('Improve endpoint error:', err);
    res.status(500).json({ error: 'Failed to improve prompt' });
  }
});

// ─── Research Models (10) ─────────────────────────────────────────
// Strong Reasoning (5)
async function callPerplexity(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.perplexity.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2000,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.perplexity.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Perplexity Sonar Pro', icon: '🔍', confidence: 93,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.001 / 1000000 + (usage.completion_tokens || 0) * 0.002 / 1000000
  };
}

async function callGPT4Turbo(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.gpt4turbo.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2000,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.gpt4turbo.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'GPT-4 Turbo', icon: '🤖', confidence: 95,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 10 / 1000000 + (usage.completion_tokens || 0) * 30 / 1000000
  };
}

async function callGemini(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.gemini.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2000,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.gemini.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Gemini 2.0 Flash', icon: '✨', confidence: 93,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.075 / 1000000 + (usage.completion_tokens || 0) * 0.3 / 1000000
  };
}

async function callOpus(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.opus.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2000,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.opus.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Claude 3 Opus', icon: '👑', confidence: 96,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 15 / 1000000 + (usage.completion_tokens || 0) * 60 / 1000000
  };
}

// ─── General Models ───────────────────────────────────────────────
async function callGrok(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.grok.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2000,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.grok.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Grok 2', icon: '🧠', confidence: 93,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 2 / 1000000 + (usage.completion_tokens || 0) * 6 / 1000000
  };
}


async function callQwen(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.qwen.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2500,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.qwen.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Qwen 2.5 72B', icon: '🧮', confidence: 91,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.35 / 1000000 + (usage.completion_tokens || 0) * 1.4 / 1000000
  };
}

async function callNemotron(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.nemotron.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2500,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.nemotron.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Nemotron 70B', icon: '⚡', confidence: 92,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.3 / 1000000 + (usage.completion_tokens || 0) * 1.2 / 1000000
  };
}

async function callMistral(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.mistral.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2000,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.mistral.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Mistral Large', icon: '🎯', confidence: 90,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 2 / 1000000 + (usage.completion_tokens || 0) * 6 / 1000000
  };
}

async function callLlama(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.llama.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2500,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.llama.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'LLaMA 3.1 70B', icon: '🦙', confidence: 89,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.7 / 1000000 + (usage.completion_tokens || 0) * 0.9 / 1000000
  };
}

async function callDeepseek(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.deepseek.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2500,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.deepseek.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'DeepSeek R1 Distill', icon: '🔮', confidence: 88,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.55 / 1000000 + (usage.completion_tokens || 0) * 2.19 / 1000000
  };
}

// Serve static files after all API routes
app.use(express.static(__dirname));

// Global error handlers
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  process.exit(1);
});

// Validate API keys on startup
const missingKeys = [];
Object.entries(APIs).forEach(([service, config]) => {
  if (!config.key) missingKeys.push(service);
});
if (missingKeys.length > 0) {
  console.warn(`Warning: Missing API keys for: ${missingKeys.join(', ')}`);
}

const PORT = process.env.PORT || 3001;
const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  const url = `http://localhost:${PORT}`;
  const platform = process.platform;
  let openCmd = platform === 'win32' ? `start ${url}` : platform === 'darwin' ? `open ${url}` : `xdg-open ${url}`;
  exec(openCmd, (err) => { if (err) console.log('Browser auto-open skipped'); });
});

server.on('error', (err) => {
  console.error('Server error:', err);
});
