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

const SYSTEM_PROMPT = `You are a code expert. For code review: output ONLY issues and fixes in this format:
**Security:** [bullets only, skip header if none]
**Performance:** [bullets only, skip header if none]
**Readability:** [bullets only, skip header if none]
**Architecture:** [bullets only, skip header if none]
For searches: answer directly in 1-2 sentences max. No preamble, no caveats.`;

// 10 LLM Models: 5 General + 5 Coding (HerculeanDev)
const APIs = {
  // General models
  claude:        { key: process.env.CLAUDE_API_KEY, model: 'claude-opus', provider: 'anthropic' },
  gpt4:          { key: process.env.GPT_API_KEY, model: 'gpt-4o', provider: 'openai' },
  mistral:       { key: process.env.OPENROUTER_API_KEY, model: 'mistralai/mistral-large', provider: 'openrouter' },
  qwen:          { key: process.env.OPENROUTER_API_KEY, model: 'qwen/qwen-2.5-72b-instruct', provider: 'openrouter' },
  nemotron:      { key: process.env.OPENROUTER_API_KEY, model: 'nvidia/llama-3.1-nemotron-70b-instruct', provider: 'openrouter' },
  // Coding models
  coder33b:      { key: process.env.OPENROUTER_API_KEY, model: 'meta-llama/llama-3.3-70b-instruct', provider: 'openrouter' },
  codelllama:    { key: process.env.OPENROUTER_API_KEY, model: 'meta-llama/llama-3.3-70b-instruct', provider: 'openrouter' },
  coding_asst:   { key: process.env.OPENROUTER_API_KEY, model: 'meta-llama/llama-3.3-70b-instruct', provider: 'openrouter' },
  aiml_debug:    { key: process.env.OPENROUTER_API_KEY, model: 'meta-llama/llama-3.3-70b-instruct', provider: 'openrouter' },
  qwen_coder:    { key: process.env.OPENROUTER_API_KEY, model: 'qwen/qwen-2.5-72b-instruct', provider: 'openrouter' },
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
    // General models
    { key: 'claude',    fn: callClaude,       ms: 60000 },
    { key: 'gpt4',      fn: callGPT4,         ms: 60000 },
    { key: 'mistral',   fn: callMistral,      ms: 60000 },
    { key: 'qwen',      fn: callQwen,         ms: 90000 },
    { key: 'nemotron',  fn: callNemotron,     ms: 90000 },
    // Coding models
    { key: 'coder33b',    fn: callCoder33B,    ms: 60000 },
    { key: 'codelllama',  fn: callCodeLlama,   ms: 60000 },
    { key: 'coding_asst', fn: callCodingAsst,  ms: 60000 },
    { key: 'aiml_debug',  fn: callAIMLDebug,   ms: 60000 },
    { key: 'qwen_coder',  fn: callQwenCoder,   ms: 90000 },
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

  const successfulResponses = Object.keys(results)
    .filter(k => results[k] && !results[k].error)
    .map(k => `### ${results[k].name}\n${results[k].content}`)
    .join('\n\n');

  // For code mode: find strongest response (first successful one with best quality)
  let strongestModel = null;
  let strongestReason = '';
  if (mode === 'code') {
    const successful = Object.keys(results).filter(k => results[k] && !results[k].error);
    if (successful.length > 0) {
      strongestModel = successful[0];
      const resp = results[strongestModel];
      const hasErrors = (resp.content.match(/error|critical|vulnerability|bug/gi) || []).length;
      const hasRecommendations = (resp.content.match(/recommend|should|consider|improve/gi) || []).length;
      strongestReason = hasErrors > 0 ? `identified ${hasErrors} critical security issues` :
                        hasRecommendations > 0 ? `provided detailed improvement recommendations` :
                        `offered comprehensive code analysis`;
    }
  }

  if (successfulResponses) {
    try {
      const synthesisPrompts = {
        synthesis: {
          system: 'You synthesize responses from multiple AI models into one definitive answer. Be direct, comprehensive, and well-structured. Do not mention the individual models by name. Just provide the best possible answer.',
          user: `Original question: ${query}\n\nResponses from 10 AI models:\n\n${successfulResponses}\n\nProvide a Herculean Synthesis — the single best answer distilled from all of the above.`
        },
        debate: {
          system: 'Synthesize these diverse perspectives into a balanced summary. Identify areas of agreement, disagreement, and the strongest arguments from each angle. Be objective and fair to all viewpoints.',
          user: `Original topic: ${query}\n\nPerspectives from 10 AI models:\n\n${successfulResponses}\n\nSynthesized Debate Summary:\n1. Areas of agreement\n2. Key disagreements\n3. Strongest arguments per perspective`
        },
        consistency: {
          system: 'Analyze these responses to identify consistency and inconsistency patterns. Flag any contradictions or hallucinations. Determine which models agree and which diverge.',
          user: `Claim to verify: "${query}"\n\nResponses from 10 AI models:\n\n${successfulResponses}\n\nConsistency Analysis:\n- Agreement rate\n- Key contradictions\n- Confidence assessment`
        },
        code: {
          system: 'Synthesize code review feedback from multiple models into a comprehensive security and quality report. Prioritize by severity (critical → minor).',
          user: `Code review findings from 10 AI models:\n\n${successfulResponses}\n\nComprehensive Code Review Summary:\n1. Critical Issues\n2. Performance Issues\n3. Readability/Architecture\n4. Best Practices`
        },
        optimizer: {
          system: 'Synthesize prompt improvement suggestions into one definitive optimization guide. Highlight the most impactful improvements.',
          user: `Original prompt: "${query}"\n\nOptimization suggestions from 10 AI models:\n\n${successfulResponses}\n\nTop 5 Improvements for Prompt Optimization`
        }
      };

      const synthPrompt = synthesisPrompts[mode] || synthesisPrompts.synthesis;
      const synthResponse = await Promise.race([
        axios.post('https://api.openai.com/v1/chat/completions', {
          model: 'gpt-4o',
          max_tokens: 1500,
          messages: [
            { role: 'system', content: synthPrompt.system },
            { role: 'user', content: synthPrompt.user }
          ],
        }, {
          headers: { 'Authorization': `Bearer ${APIs.gpt4.key}` },
        }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Synthesis timeout')), 15000))
      ]);
      let synthContent = synthResponse.data.choices?.[0]?.message?.content || ''; // Works for both Anthropic and OpenAI

      // For code mode: prepend strongest model line
      if (mode === 'code' && strongestModel) {
        const modelName = results[strongestModel].name;
        synthContent = `The leading response for this prompt came from ${modelName} because it ${strongestReason}\n\n${synthContent}`;
      }

      results.synthesis = { content: synthContent };
    } catch (e) {
      results.synthesis = { error: 'Synthesis unavailable' };
    }
  }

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
      model: APIs.claude.model,
      messages: [{ role: 'user', content: improvementPrompt }],
      max_tokens: 1000,
    }, {
      headers: { 'Authorization': `Bearer ${APIs.claude.key}` },
    });

    const improved = response.data.choices?.[0]?.message?.content || '';
    if (!improved) return res.status(500).json({ error: 'Failed to improve prompt' });

    res.json({ improved });
  } catch (err) {
    console.error('Improve endpoint error:', err);
    res.status(500).json({ error: 'Failed to improve prompt' });
  }
});

async function callCoder33B(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.coder33b.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2000,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.coder33b.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Coder 33B', icon: '⚙️', confidence: 94,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.08 / 1000000 + (usage.completion_tokens || 0) * 0.24 / 1000000
  };
}

async function callCodeLlama(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.codelllama.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2000,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.codelllama.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'CodeLlama', icon: '🦙', confidence: 91,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.06 / 1000000 + (usage.completion_tokens || 0) * 0.18 / 1000000
  };
}

async function callCodingAsst(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.coding_asst.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2000,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.coding_asst.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Coding Assistant', icon: '👨‍💻', confidence: 89,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.07 / 1000000 + (usage.completion_tokens || 0) * 0.21 / 1000000
  };
}

async function callAIMLDebug(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.aiml_debug.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2000,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.aiml_debug.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'AI/ML Code Debug', icon: '🔧', confidence: 90,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.05 / 1000000 + (usage.completion_tokens || 0) * 0.15 / 1000000
  };
}

async function callQwenCoder(query) {
  const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
    model: APIs.qwen_coder.model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: query }],
    max_tokens: 2500,
  }, {
    headers: { 'Authorization': `Bearer ${APIs.qwen_coder.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Qwen 2.5 Coder 7B', icon: '⚡', confidence: 88,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 0.04 / 1000000 + (usage.completion_tokens || 0) * 0.12 / 1000000
  };
}

// ─── General Models ───────────────────────────────────────────────
async function callClaude(query) {
  console.log('[callClaude] Calling with model:', APIs.claude.model, 'via Anthropic');
  const response = await axios.post('https://api.anthropic.com/v1/messages', {
    model: APIs.claude.model,
    max_tokens: 2000,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: query }],
  }, {
    headers: { 'x-api-key': APIs.claude.key, 'anthropic-version': '2023-06-01' },
  });
  const usage = response.data.usage || {};
  return {
    name: 'Claude 3.5 Sonnet', icon: '🧠', confidence: 95,
    content: response.data.content?.[0]?.text || '',
    tokens: { prompt: usage.input_tokens || 0, completion: usage.output_tokens || 0 },
    cost: (usage.input_tokens || 0) * 3 / 1000000 + (usage.output_tokens || 0) * 15 / 1000000
  };
}

async function callGPT4(query) {
  const response = await axios.post('https://api.openai.com/v1/chat/completions', {
    model: APIs.gpt4.model,
    max_tokens: 2000,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: query }
    ],
  }, {
    headers: { 'Authorization': `Bearer ${APIs.gpt4.key}` },
  });
  const usage = response.data.usage || {};
  return {
    name: 'GPT-4o', icon: '🤖', confidence: 95,
    content: response.data.choices?.[0]?.message?.content || '',
    tokens: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 },
    cost: (usage.prompt_tokens || 0) * 5 / 1000000 + (usage.completion_tokens || 0) * 15 / 1000000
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
