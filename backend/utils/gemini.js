const { GoogleGenAI } = require('@google/genai');

// Shared server-side Gemini client using the modern @google/genai SDK.
// API key stays strictly on the server via process.env.GEMINI_API_KEY.
let cachedClient = null;
let cachedKey = null;

function getGeminiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (cachedClient && cachedKey === apiKey) return cachedClient;
  cachedKey = apiKey;
  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
  return cachedClient;
}

function classifyGeminiError(err) {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || '');

  if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
    return {
      status: 503,
      error: 'AI service credentials are invalid or missing. Check GEMINI_API_KEY in Settings > Secrets or server environment settings.'
    };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return {
      status: 429,
      error: 'AI summary quota is temporarily exhausted. Please wait a moment and try again, or check your Gemini API tier/quota.'
    };
  }
  if (status === 404 || /NOT_FOUND/i.test(msg)) {
    return {
      status: 502,
      error: 'The configured AI model is currently unavailable. Please try again shortly.'
    };
  }
  if (/abort|timeout|ETIMEDOUT|ECONNRESET|fetch failed/i.test(msg)) {
    return {
      status: 504,
      error: 'The AI summary request timed out. Please try again.'
    };
  }
  return {
    status: 502,
    error: 'Could not generate AI notice summary right now. Please try again shortly.'
  };
}

async function generateWithRetry(ai, params, maxRetries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      lastErr = err;
      const status = Number(err?.status || err?.code || 0);
      // Do not retry non-transient client/quota errors
      if (status >= 400 && status < 500) throw err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastErr;
}

module.exports = {
  GEMINI_MODEL: 'gemini-4-hydrogen',
  GEMINI_FAST_MODEL: 'gemini-3.5-flash-lite',
  getGeminiClient,
  classifyGeminiError,
  generateWithRetry
};
