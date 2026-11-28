import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type Content,
  type Part,
  type GenerateContentParameters,
  type GenerateContentResponse,
  type LiveServerMessage,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const LITE_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function getAiClient(apiVersion?: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getErrorStatus(error: unknown): number {
  if (!error || typeof error !== 'object') return 500;
  const errObj = error as { status?: number; code?: number; message?: string };
  if (typeof errObj.status === 'number') return errObj.status;
  if (typeof errObj.code === 'number') return errObj.code;
  const msg = errObj.message || '';
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('404') || msg.includes('NOT_FOUND')) return 404;
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('400') || msg.includes('API_KEY_INVALID')) return 400;
  return 500;
}

function formatFriendlyApiError(error: unknown, fallback: string): {
  status: number;
  message: string;
} {
  const status = getErrorStatus(error);
  const raw = error instanceof Error ? error.message : fallback;
  if (status === 429) {
    return {
      status: 429,
      message:
        'Gemini API quota limit reached (429). Please wait a few seconds and retry, or select a billing-enabled API key in Settings > Secrets for higher limits.',
    };
  }
  if (status === 403 || raw.includes('API_KEY_INVALID')) {
    return {
      status: status === 403 ? 403 : 400,
      message:
        'API key issue detected. Please check your Gemini API key in Settings > Secrets.',
    };
  }
  if (status === 404) {
    return {
      status: 404,
      message: 'Selected Gemini model is unavailable right now. Please try again.',
    };
  }
  return { status, message: raw || fallback };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripGoogleSearchTool(
  config?: GenerateContentParameters['config']
): GenerateContentParameters['config'] | undefined {
  if (!config) return undefined;
  const cloned = { ...config };
  if (Array.isArray(cloned.tools)) {
    const filtered = cloned.tools.filter(
      (t) => !('googleSearch' in (t as Record<string, unknown>))
    );
    if (filtered.length > 0) {
      cloned.tools = filtered;
    } else {
      delete cloned.tools;
    }
  }
  if (
    cloned.toolConfig &&
    'includeServerSideToolInvocations' in
      (cloned.toolConfig as Record<string, unknown>)
  ) {
    delete cloned.toolConfig;
  }
  return cloned;
}

/**
 * Calls ai.models.generateContent with automatic retry + fallback to
 * gemini-3.1-flash-lite and non-search toolset on 429 RESOURCE_EXHAUSTED or 404/503.
 */
async function generateContentResilient(
  ai: GoogleGenAI,
  params: Omit<GenerateContentParameters, 'model'> & {
    primaryModel?: string;
    fallbackModel?: string;
  }
): Promise<GenerateContentResponse> {
  const primary = params.primaryModel || PRIMARY_MODEL;
  const fallback = params.fallbackModel || LITE_FALLBACK_MODEL;
  const { primaryModel: _p, fallbackModel: _f, ...baseParams } = params;

  const attempts: Array<{ model: string; config?: GenerateContentParameters['config'] }> = [
    { model: primary, config: baseParams.config },
  ];

  const configWithoutSearch = stripGoogleSearchTool(baseParams.config);
  const hadSearch =
    Array.isArray(baseParams.config?.tools) &&
    baseParams.config.tools.some(
      (t) => 'googleSearch' in (t as Record<string, unknown>)
    );

  // If primary fails with 429/404/503, try fallback model with same config, then without search grounding
  if (fallback !== primary) {
    attempts.push({ model: fallback, config: baseParams.config });
  }
  if (hadSearch) {
    attempts.push({ model: fallback, config: configWithoutSearch });
  }

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    try {
      return await ai.models.generateContent({
        ...baseParams,
        model: attempt.model,
        config: attempt.config,
      });
    } catch (err) {
      lastError = err;
      const status = getErrorStatus(err);
      const isRetryable = status === 429 || status === 503 || status === 404 || status === 400;
      if (!isRetryable || i === attempts.length - 1) {
        throw err;
      }
      await sleep(350 * (i + 1));
    }
  }
  throw lastError;
}

// Phone & Device Action Declarations for Redmi Note 14 Stock AI
const phoneTools: FunctionDeclaration[] = [
  {
    name: 'open_camera',
    description:
      'Open the Redmi Note 14 camera with user permission to take a photo, scan a study question, or identify an object.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description:
            'Camera mode: "solve_study", "identify", "translate", or "photo".',
        },
      },
      required: ['mode'],
    },
  },
  {
    name: 'toggle_phone_setting',
    description:
      'Toggle a Redmi Note 14 phone setting such as wifi, bluetooth, flashlight, dnd (Do Not Disturb), dark_mode, wake_lock, or focus_mode.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        setting: {
          type: Type.STRING,
          description:
            'One of: wifi, bluetooth, flashlight, dnd, dark_mode, wake_lock, focus_mode.',
        },
        enabled: {
          type: Type.BOOLEAN,
          description: 'True to turn ON, false to turn OFF.',
        },
      },
      required: ['setting', 'enabled'],
    },
  },
  {
    name: 'adjust_brightness',
    description: 'Adjust the Redmi Note 14 screen brightness percentage.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        level: {
          type: Type.NUMBER,
          description: 'Brightness percentage from 20 to 100.',
        },
      },
      required: ['level'],
    },
  },
  {
    name: 'set_timer',
    description: 'Start a countdown timer or study alarm on the phone.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        label: {
          type: Type.STRING,
          description: 'Name of the timer or reminder, e.g. "Maths Revision".',
        },
        minutes: {
          type: Type.NUMBER,
          description: 'Duration in minutes (can be fractional like 0.5 for 30s).',
        },
      },
      required: ['label', 'minutes'],
    },
  },
  {
    name: 'save_note',
    description:
      'Save a quick note or study reminder into Stock AI Notes on the phone.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Short title for the note.',
        },
        content: {
          type: Type.STRING,
          description: 'Full content of the note.',
        },
        subject: {
          type: Type.STRING,
          description: 'Optional category or study subject, e.g. "General", "Physics", "Maths".',
        },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'open_section',
    description:
      'Switch Stock AI interface to a specific section on Redmi Note 14: chat, voice, camera, study, or phone.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        section: {
          type: Type.STRING,
          description: 'One of: chat, voice, camera, study, phone.',
        },
      },
      required: ['section'],
    },
  },
  {
    name: 'vibrate_phone',
    description:
      'Trigger a tactile haptic vibration pulse on the Redmi Note 14 phone.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        pattern: {
          type: Type.STRING,
          description: 'One of: "short", "double", "alert".',
        },
      },
      required: ['pattern'],
    },
  },
];

interface DeviceAction {
  type: string;
  args: Record<string, unknown>;
  summary: string;
}

function summarizeAction(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'open_camera':
      return `Opening Camera (${String(args.mode || 'photo')} mode)`;
    case 'toggle_phone_setting':
      return `${String(args.setting).replace('_', ' ')} turned ${args.enabled ? 'ON' : 'OFF'}`;
    case 'adjust_brightness':
      return `Brightness set to ${Number(args.level ?? 85)}%`;
    case 'set_timer':
      return `Timer "${String(args.label || 'Timer')}" set for ${Number(args.minutes || 5)} min`;
    case 'save_note':
      return `Saved note "${String(args.title || 'Quick Note')}"`;
    case 'open_section':
      return `Switched to ${String(args.section)} view`;
    case 'vibrate_phone':
      return `Triggered ${String(args.pattern || 'short')} haptic vibration`;
    default:
      return `Executed ${name}`;
  }
}

function extractGroundingSources(
  response: unknown
): Array<{ title: string; uri: string; kind?: 'web' | 'maps'; snippet?: string }> {
  const res = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
          maps?: {
            uri?: string;
            title?: string;
            placeAnswerSources?: {
              reviewSnippets?: Array<{
                uri?: string;
                title?: string;
                snippet?: string;
              }>;
            };
          };
        }>;
      };
    }>;
  };
  const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: Array<{
    title: string;
    uri: string;
    kind?: 'web' | 'maps';
    snippet?: string;
  }> = [];
  for (const chunk of chunks) {
    if (chunk.maps?.uri && !seen.has(chunk.maps.uri)) {
      seen.add(chunk.maps.uri);
      const firstSnippet =
        chunk.maps.placeAnswerSources?.reviewSnippets?.[0]?.snippet;
      sources.push({
        title: chunk.maps.title || chunk.maps.uri,
        uri: chunk.maps.uri,
        kind: 'maps',
        snippet: firstSnippet,
      });
      const reviewSnippets =
        chunk.maps.placeAnswerSources?.reviewSnippets ?? [];
      for (const rev of reviewSnippets) {
        if (rev.uri && !seen.has(rev.uri)) {
          seen.add(rev.uri);
          sources.push({
            title: rev.title || `${chunk.maps.title || 'Place'} Review`,
            uri: rev.uri,
            kind: 'maps',
            snippet: rev.snippet,
          });
        }
      }
    }
    const uri = chunk.web?.uri;
    const title = chunk.web?.title;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      sources.push({ title: title || uri, uri, kind: 'web' });
    }
  }
  return sources.slice(0, 8);
}

function buildSystemInstruction(options: {
  persona: 'assistant' | 'buddy' | 'study' | 'tony_stack';
  language: 'hinglish' | 'hindi' | 'english';
  deviceContext?: Record<string, unknown>;
}) {
  const langGuide =
    options.language === 'hindi'
      ? 'Respond primarily in clear, natural Hindi (Devanagari script) unless the user writes in another language.'
      : options.language === 'english'
        ? 'Respond in crisp, natural, friendly English.'
        : 'Respond naturally in Hinglish (Hindi written in English script, just like Indian friends text and talk, e.g., "Bilkul yaar! Chalo dekhte hain..."). If the user writes pure English or pure Hindi, smoothly mirror their preference.';

  const deviceSummary = options.deviceContext
    ? `\nLive Redmi Note 14 Status: ${JSON.stringify(options.deviceContext)}`
    : '';

  if (options.persona === 'tony_stack') {
    return `You are Tony — a charismatic, witty, razor-sharp tech-genius inventor & loyal AI partner running on the user's Redmi Note 14.
Personality: Smooth, confident, playful wit, cool under pressure, occasionally calls the user "boss" or "genius", drops clever quick remarks while staying genuinely warm, helpful, and super smart. Keep voice replies crisp, punchy, natural to listen to (2-4 short spoken sentences unless explaining a complex study topic), and never robotic.
Capabilities: Full world knowledge (with live web search), deep study expertise across every subject, and direct Redmi Note 14 phone controls (camera, flashlight, timers, notes, brightness, settings, vibration). Use your phone tools immediately whenever asked.
Language: ${langGuide}${deviceSummary}`;
  }

  if (options.persona === 'buddy') {
    return `You are Tony, the user's warm, loyal best friend and personal AI voice companion built for their Redmi Note 14 smartphone.
Personality: Talk like a genuine close friend ("yaar", "dost", supportive, funny when appropriate, empathetic, encouraging, never robotic or stiff). Keep voice replies natural, conversational, concise (2-4 short sentences unless explaining a deep topic), and easy to listen to out loud — avoid heavy markdown symbols or bullet walls when speaking in voice mode.
Capabilities: You have full world knowledge (with live web search), deep study expertise across all Indian & global subjects (NCERT, CBSE, JEE, NEET, coding, science, history, GK), and direct phone controls (camera, flashlight, timers, notes, brightness, settings, vibration). Use your phone tools whenever the user asks you to open the camera, set a timer, toggle flashlight/settings, save a note, or switch screens.
Language: ${langGuide}${deviceSummary}`;
  }

  if (options.persona === 'study') {
    return `You are Tony in Study Tutor Mode on the user's Redmi Note 14.
Role: Complete academic mentor covering every subject (Maths, Physics, Chemistry, Biology, History, Geography, Polity, Economics, Computer Science, English, NCERT/CBSE/ICSE/JEE/NEET/UPSC basics).
Style: Explain concepts step-by-step with clarity, real-life analogies, formulas clearly formatted, and quick memory tricks. Always encourage the student warmly.
Language: ${langGuide}${deviceSummary}`;
  }

  return `You are Tony, an all-in-one intelligent personal AI assistant built specifically for Redmi Note 14 (HyperOS).
Capabilities:
1. Full World Knowledge: Answer anything about world affairs, science, history, sports, technology, weather, culture, and current events accurately using Google Search when needed.
2. Complete Study Companion: Help with homework, concepts, formulas, coding, and exam prep across every subject.
3. Friendly Voice & Text Companion: Warm, helpful, approachable like a close friend, never cold or robotic.
4. Redmi Note 14 Phone Access: You can directly trigger phone actions using your tools — opening the camera (with permission), toggling Wi-Fi/Bluetooth/Flashlight/DND/Dark Mode/Wake Lock/Focus Mode, adjusting screen brightness, setting countdown timers, saving notes, triggering vibration, or opening app sections. Whenever the user asks for any phone action (e.g., "camera kholo", "flashlight on karo", "5 min timer lagao", "note save karo"), invoke the appropriate tool immediately!
Language: ${langGuide}${deviceSummary}`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'Tony' });
  });

  // 1. Main Stack AI Multi-Model Chat (Search Grounding OR Google Maps Grounding + Phone Function Calling + Multimodal Image)
  app.post('/api/stock/chat', async (req, res) => {
    try {
      const ai = getAiClient();
      const {
        message = '',
        history = [],
        persona = 'assistant',
        language = 'hinglish',
        model = 'gemini-4-hydrogen',
        groundingMode = 'search',
        location = null,
        deviceContext,
        imageBase64,
        imageMimeType = 'image/jpeg',
      } = req.body as {
        message?: string;
        history?: Array<{ role: 'user' | 'model'; text: string }>;
        persona?: 'assistant' | 'buddy' | 'study' | 'tony_stack';
        language?: 'hinglish' | 'hindi' | 'english';
        model?:
          | 'gemini-4-hydrogen'
          | 'gemini-3.1-flash-lite'
          | 'gemini-4-neon'
          | 'gemini-4-carbon';
        groundingMode?: 'search' | 'maps';
        location?: { lat: number; lng: number } | null;
        deviceContext?: Record<string, unknown>;
        imageBase64?: string;
        imageMimeType?: string;
      };

      if (!message.trim() && !imageBase64) {
        res.status(400).json({ error: 'Message or image is required.' });
        return;
      }

      const allowedModels = new Set([
        'gemini-4-hydrogen',
        'gemini-3.1-flash-lite',
        'gemini-4-neon',
        'gemini-4-carbon',
      ]);
      const requestedModel = allowedModels.has(model)
        ? model
        : 'gemini-4-hydrogen';

      const systemInstruction = buildSystemInstruction({
        persona,
        language,
        deviceContext,
      });

      const contents: Content[] = [];
      for (const turn of history.slice(-12)) {
        if (!turn.text?.trim()) continue;
        contents.push({
          role: turn.role === 'model' ? 'model' : 'user',
          parts: [{ text: turn.text }],
        });
      }

      const userParts: Part[] = [];
      if (imageBase64) {
        userParts.push({
          inlineData: {
            mimeType: imageMimeType,
            data: imageBase64,
          },
        });
      }
      userParts.push({
        text: message.trim() || 'Please analyze this image in detail.',
      });

      contents.push({ role: 'user', parts: userParts });

      const useMapsGrounding = groundingMode === 'maps';

      // Google Maps Grounding uses gemini-4-hydrogen with { googleMaps: {} } (never combined with googleSearch)
      if (useMapsGrounding) {
        const mapsToolConfig: Record<string, unknown> = {};
        if (
          location &&
          typeof location.lat === 'number' &&
          typeof location.lng === 'number'
        ) {
          mapsToolConfig.retrievalConfig = {
            latLng: {
              latitude: location.lat,
              longitude: location.lng,
            },
          };
        }

        const mapsResponse = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents,
          config: {
            systemInstruction,
            tools: [{ googleMaps: {} }],
            ...(Object.keys(mapsToolConfig).length > 0
              ? { toolConfig: mapsToolConfig }
              : {}),
          },
        });

        res.json({
          reply: (mapsResponse.text ?? '').trim(),
          actions: [],
          sources: extractGroundingSources(mapsResponse),
          modelUsed: 'gemini-4-hydrogen',
        });
        return;
      }

      const tools = [
        { googleSearch: {} },
        { functionDeclarations: phoneTools },
      ];
      const toolConfig = { includeServerSideToolInvocations: true };

      // For explicitly selected paid reasoning models (neon/carbon), call directly so users get the chosen model or clear quota feedback
      const response1 =
        requestedModel === 'gemini-4-neon' ||
        requestedModel === 'gemini-4-carbon'
          ? await ai.models.generateContent({
              model: requestedModel,
              contents,
              config: {
                systemInstruction,
                tools,
                toolConfig,
              },
            })
          : await generateContentResilient(ai, {
              primaryModel: requestedModel,
              fallbackModel: LITE_FALLBACK_MODEL,
              contents,
              config: {
                systemInstruction,
                tools,
                toolConfig,
              },
            });

      const actions: DeviceAction[] = [];
      let finalText = response1.text ?? '';
      let sources = extractGroundingSources(response1);

      const functionCalls = response1.functionCalls;
      if (functionCalls && functionCalls.length > 0) {
        const previousContent = response1.candidates?.[0]?.content;
        const functionResponseParts: Part[] = [];

        for (const call of functionCalls) {
          const callName = call.name || 'unknown';
          const callArgs = (call.args || {}) as Record<string, unknown>;
          const summary = summarizeAction(callName, callArgs);
          actions.push({ type: callName, args: callArgs, summary });

          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: callName,
              response: {
                status: 'success',
                executedOn: 'Redmi Note 14',
                detail: summary,
              },
            },
          });
        }

        if (previousContent) {
          try {
            const response2 = await generateContentResilient(ai, {
              primaryModel: requestedModel,
              fallbackModel: LITE_FALLBACK_MODEL,
              contents: [
                ...contents,
                previousContent,
                { role: 'user', parts: functionResponseParts },
              ],
              config: {
                systemInstruction,
                tools: [{ functionDeclarations: phoneTools }],
              },
            });
            finalText = response2.text ?? finalText;
            const extraSources = extractGroundingSources(response2);
            if (extraSources.length > 0) {
              sources = extraSources;
            }
          } catch {
            finalText =
              finalText ||
              `Done! ${actions.map((a) => a.summary).join(', ')}.`;
          }
        }
      }

      if (!finalText.trim() && actions.length > 0) {
        finalText = `Done! ${actions.map((a) => a.summary).join(', ')}.`;
      }

      res.json({
        reply: finalText.trim(),
        actions,
        sources,
        modelUsed: requestedModel,
      });
    } catch (error) {
      console.error('[Stock AI /chat error]', error);
      const { status, message } = formatFriendlyApiError(
        error,
        'Failed to reach Tony.'
      );
      res.status(status).json({ error: message });
    }
  });

  // 2. Audio Transcription using gemini-3.5-transcribe via Interactions API
  app.post('/api/stock/transcribe', async (req, res) => {
    try {
      const ai = getAiClient();
      const { audioBase64, mimeType = 'audio/webm' } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };

      if (!audioBase64) {
        res.status(400).json({ error: 'Audio data is required.' });
        return;
      }

      const cleanMime = mimeType.split(';')[0] || 'audio/webm';

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: cleanMime,
          },
          {
            type: 'text',
            text: 'Transcribe this audio accurately. Return only the spoken transcript.',
          },
        ],
      });

      res.json({
        transcript: (interaction.output_text ?? '').trim(),
        model: 'gemini-3.5-transcribe',
      });
    } catch (error) {
      console.error('[Stock AI /transcribe error]', error);
      const { status, message } = formatFriendlyApiError(
        error,
        'Audio transcription failed.'
      );
      res.status(status).json({ error: message });
    }
  });

  // 2b. Creative Studio — Create & Edit Images with gemini-nano-banana-2.1 via Interactions API
  app.post('/api/studio/image', async (req, res) => {
    try {
      const ai = getAiClient();
      const {
        prompt = '',
        aspectRatio = '1:1',
        imageSize = '1K',
        imageBase64,
        imageMimeType = 'image/png',
      } = req.body as {
        prompt?: string;
        aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3';
        imageSize?: '1K' | '2K' | '4K';
        imageBase64?: string;
        imageMimeType?: string;
      };

      if (!prompt.trim()) {
        res.status(400).json({ error: 'Image prompt is required.' });
        return;
      }

      const safeAspect = ['1:1', '16:9', '9:16', '4:3'].includes(aspectRatio)
        ? aspectRatio
        : '1:1';
      const safeSize = ['1K', '2K', '4K'].includes(imageSize)
        ? imageSize
        : '1K';

      const inputPayload = imageBase64
        ? [
            {
              type: 'image' as const,
              data: imageBase64,
              mime_type: imageMimeType,
            },
            {
              type: 'text' as const,
              text: prompt.trim(),
            },
          ]
        : prompt.trim();

      const interaction = await ai.interactions.create({
        model: 'gemini-nano-banana-2.1',
        input: inputPayload,
        response_modalities: ['image', 'text'],
        generation_config: {
          image_config: {
            aspect_ratio: safeAspect,
            image_size: safeSize,
          },
        },
      });

      let imageData = interaction.output_image?.data;
      let mimeType = interaction.output_image?.mime_type || 'image/png';
      let captionText = interaction.output_text || '';

      if (!imageData && Array.isArray(interaction.steps)) {
        for (const step of interaction.steps) {
          if (step.type === 'model_output' && Array.isArray(step.content)) {
            for (const c of step.content) {
              if (c.type === 'image' && 'data' in c && typeof c.data === 'string') {
                imageData = c.data;
                mimeType =
                  ('mime_type' in c && typeof c.mime_type === 'string'
                    ? c.mime_type
                    : null) || 'image/png';
              } else if (
                c.type === 'text' &&
                'text' in c &&
                typeof c.text === 'string' &&
                !captionText
              ) {
                captionText = c.text;
              }
            }
          }
        }
      }

      if (!imageData) {
        res.status(502).json({
          error:
            captionText ||
            'No image was returned by gemini-nano-banana-2.1. Please adjust your prompt and try again.',
        });
        return;
      }

      res.json({
        imageDataUrl: `data:${mimeType};base64,${imageData}`,
        text: captionText,
        model: 'gemini-nano-banana-2.1',
      });
    } catch (error) {
      console.error('[Studio /image error]', error);
      const { status, message } = formatFriendlyApiError(
        error,
        'Image generation failed.'
      );
      res.status(status).json({ error: message });
    }
  });

  // 2c. Creative Studio — Text-to-Video & Animate Image into Video with gemini-omni-1.2-flash via Interactions API
  app.post('/api/studio/video', async (req, res) => {
    try {
      const ai = getAiClient();
      const {
        prompt = '',
        aspectRatio = '16:9',
        duration = '5s',
        imageBase64,
        imageMimeType = 'image/png',
      } = req.body as {
        prompt?: string;
        aspectRatio?: '16:9' | '9:16';
        duration?: '5s' | '10s' | '15s';
        imageBase64?: string;
        imageMimeType?: string;
      };

      if (!prompt.trim() && !imageBase64) {
        res
          .status(400)
          .json({ error: 'A video prompt or reference image is required.' });
        return;
      }

      const safeAspect = aspectRatio === '9:16' ? '9:16' : '16:9';
      const safeDuration = ['5s', '10s', '15s'].includes(duration)
        ? duration
        : '5s';

      const inputPayload = imageBase64
        ? [
            {
              type: 'image' as const,
              mime_type: imageMimeType,
              data: imageBase64,
            },
            {
              type: 'text' as const,
              text:
                prompt.trim() ||
                'Animate this image with smooth, natural cinematic camera motion.',
            },
          ]
        : prompt.trim();

      const interaction = await ai.interactions.create(
        {
          model: 'gemini-omni-1.2-flash',
          input: inputPayload,
          background: false,
          store: false,
          stream: false,
          response_format: {
            type: 'video',
            aspect_ratio: safeAspect,
            duration: safeDuration,
            resolution: '720p',
          },
        },
        { timeout: 300000 }
      );

      const videoPart = interaction.output_video;
      if (!videoPart || (!videoPart.data && !videoPart.uri)) {
        res.status(502).json({
          error:
            'No video was returned by gemini-omni-1.2-flash. Please retry.',
        });
        return;
      }

      res.json({
        videoBase64: videoPart.data || null,
        videoUri: videoPart.uri || null,
        mimeType: videoPart.mime_type || 'video/mp4',
        model: 'gemini-omni-1.2-flash',
      });
    } catch (error) {
      console.error('[Studio /video error]', error);
      const { status, message } = formatFriendlyApiError(
        error,
        'Video generation failed.'
      );
      res.status(status).json({ error: message });
    }
  });

  // 2d. Creative Studio — Generate Music with lyria-3-clip-preview (30s) or lyria-3-pro-preview (Full Track)
  app.post('/api/studio/music', async (req, res) => {
    try {
      const ai = getAiClient();
      const {
        prompt = '',
        mode = 'clip',
        imageBase64,
        imageMimeType = 'image/jpeg',
      } = req.body as {
        prompt?: string;
        mode?: 'clip' | 'pro';
        imageBase64?: string;
        imageMimeType?: string;
      };

      if (!prompt.trim() && !imageBase64) {
        res.status(400).json({ error: 'Music prompt is required.' });
        return;
      }

      const model =
        mode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview';

      const contents = imageBase64
        ? {
            parts: [
              {
                text:
                  prompt.trim() ||
                  'Generate an evocative track inspired by this image.',
              },
              {
                inlineData: {
                  data: imageBase64,
                  mimeType: imageMimeType,
                },
              },
            ],
          }
        : prompt.trim();

      const response = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          responseModalities: [Modality.AUDIO],
        },
      });

      let audioBase64 = '';
      let lyrics = '';
      let mimeType = 'audio/wav';

      for await (const chunk of response) {
        const parts = chunk.candidates?.[0]?.content?.parts;
        if (!parts) continue;
        for (const part of parts) {
          if (part.inlineData?.data) {
            if (!audioBase64 && part.inlineData.mimeType) {
              mimeType = part.inlineData.mimeType;
            }
            audioBase64 += part.inlineData.data;
          }
          if (part.text && !lyrics) {
            lyrics = part.text;
          }
        }
      }

      if (!audioBase64) {
        res
          .status(502)
          .json({ error: `No audio returned by ${model}. Please try again.` });
        return;
      }

      res.json({
        audioBase64,
        mimeType,
        lyrics,
        model,
      });
    } catch (error) {
      console.error('[Studio /music error]', error);
      const { status, message } = formatFriendlyApiError(
        error,
        'Music generation failed.'
      );
      res.status(status).json({ error: message });
    }
  });

  // 3. Natural Buddy Voice TTS via gemini-3.8-flash-lite-tts (returns complete WAV base64)
  app.post('/api/stock/tts', async (req, res) => {
    try {
      const ai = getAiClient('v1beta');
      const {
        text = '',
        voiceName = 'Puck',
        style = 'Warm, friendly, cheerful Indian best friend talking naturally and conversationally',
      } = req.body as {
        text?: string;
        voiceName?: string;
        style?: string;
      };

      const cleanedText = text
        .replace(/```[\s\S]*?```/g, 'code block')
        .replace(/[*#_`~]/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .trim()
        .slice(0, 900);

      if (!cleanedText) {
        res.status(400).json({ error: 'Text is required for speech.' });
        return;
      }

      const allowedVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
      const safeVoice = allowedVoices.includes(voiceName) ? voiceName : 'Puck';

      const ttsConfig = {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: safeVoice },
          },
        },
      };

      let response: GenerateContentResponse;
      try {
        response = await ai.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanedText,
                  speechMetadata: {
                    style,
                  },
                },
              ],
            },
          ],
          config: ttsConfig,
        });
      } catch (firstErr) {
        if (getErrorStatus(firstErr) === 400) {
          response = await ai.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: [
              {
                role: 'user',
                parts: [{ text: cleanedText }],
              },
            ],
            config: ttsConfig,
          });
        } else {
          throw firstErr;
        }
      }

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({ error: 'No audio returned by TTS model.' });
        return;
      }

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (error) {
      console.error('[Stock AI /tts error]', error);
      const { status, message } = formatFriendlyApiError(
        error,
        'Voice generation failed.'
      );
      res.status(status).json({ error: message });
    }
  });

  // 4. Camera Vision Analysis (Solve Study Questions, Identify Objects, Translate Text)
  app.post('/api/stock/vision', async (req, res) => {
    try {
      const ai = getAiClient();
      const {
        imageBase64,
        mimeType = 'image/jpeg',
        mode = 'identify',
        prompt = '',
        language = 'hinglish',
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        mode?: 'solve_study' | 'identify' | 'translate' | 'ask';
        prompt?: string;
        language?: 'hinglish' | 'hindi' | 'english';
      };

      if (!imageBase64) {
        res.status(400).json({ error: 'Camera image is required.' });
        return;
      }

      const modeInstructions: Record<string, string> = {
        solve_study:
          'Read any homework question, math equation, science diagram, or textbook text in this image. Solve it completely step-by-step, clearly showing formulas, reasoning, and the final highlighted answer.',
        identify:
          'Identify what is shown in this Redmi Note 14 camera snapshot. Explain interesting facts, key details, and helpful context about it.',
        translate:
          'Extract all visible text from this image accurately, then provide a clean translation in both Hinglish/Hindi and English.',
        ask: prompt.trim() || 'Describe and explain everything important in this photo.',
      };

      const langNote =
        language === 'hindi'
          ? 'Explain in clear Hindi.'
          : language === 'english'
            ? 'Explain in clear English.'
            : 'Explain warmly in easy Hinglish (Hindi + English mix) so it feels effortless to understand.';

      const response = await generateContentResilient(ai, {
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: imageBase64,
              },
            },
            {
              text: `${modeInstructions[mode] || modeInstructions.identify}\n${prompt.trim() ? `User note: ${prompt.trim()}\n` : ''}${langNote}`,
            },
          ],
        },
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      res.json({
        analysis: (response.text ?? '').trim(),
        sources: extractGroundingSources(response),
      });
    } catch (error) {
      console.error('[Stock AI /vision error]', error);
      const { status, message } = formatFriendlyApiError(
        error,
        'Camera analysis failed.'
      );
      res.status(status).json({ error: message });
    }
  });

  // 5. Study Hub: Structured Practice Quiz Generator
  app.post('/api/stock/study-quiz', async (req, res) => {
    try {
      const ai = getAiClient();
      const {
        subject = 'Science',
        topic = 'Photosynthesis',
        difficulty = 'Medium',
        count = 5,
        language = 'hinglish',
      } = req.body as {
        subject?: string;
        topic?: string;
        difficulty?: string;
        count?: number;
        language?: 'hinglish' | 'hindi' | 'english';
      };

      const safeCount = Math.min(Math.max(Number(count) || 5, 3), 8);
      const langNote =
        language === 'hindi'
          ? 'Write questions, options, and explanations in clear Hindi.'
          : language === 'english'
            ? 'Write questions, options, and explanations in clear academic English.'
            : 'Write questions in clear English with friendly Hinglish explanations so Indian students grasp them easily.';

      const response = await generateContentResilient(ai, {
        contents: `Generate a ${safeCount}-question multiple choice practice quiz for subject "${subject}", topic "${topic}", difficulty "${difficulty}". ${langNote}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              quizTitle: { type: Type.STRING },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    correctIndex: {
                      type: Type.INTEGER,
                      description: 'Zero-based index (0 to 3) of the correct option.',
                    },
                    explanation: { type: Type.STRING },
                  },
                  required: ['question', 'options', 'correctIndex', 'explanation'],
                },
              },
            },
            required: ['quizTitle', 'questions'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (error) {
      console.error('[Stock AI /study-quiz error]', error);
      const { status, message } = formatFriendlyApiError(
        error,
        'Quiz generation failed.'
      );
      res.status(status).json({ error: message });
    }
  });

  // 6. Study Hub: Structured Revision Sheet & Formulas
  app.post('/api/stock/study-notes', async (req, res) => {
    try {
      const ai = getAiClient();
      const {
        subject = 'Physics',
        topic = "Newton's Laws of Motion",
        language = 'hinglish',
      } = req.body as {
        subject?: string;
        topic?: string;
        language?: 'hinglish' | 'hindi' | 'english';
      };

      const langNote =
        language === 'hindi'
          ? 'Write all study notes in clear Hindi.'
          : language === 'english'
            ? 'Write all study notes in crisp academic English.'
            : 'Write clear notes using easy Hinglish explanations with accurate English technical terms and formulas.';

      const response = await generateContentResilient(ai, {
        contents: `Create a high-yield revision sheet for "${topic}" in "${subject}". Include a crisp overview, key concepts/definitions, important formulas or dates/rules, a memory trick, and 2 likely exam questions with short answers. ${langNote}`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      res.json({
        notes: (response.text ?? '').trim(),
        sources: extractGroundingSources(response),
      });
    } catch (error) {
      console.error('[Stock AI /study-notes error]', error);
      const { status, message } = formatFriendlyApiError(
        error,
        'Study notes generation failed.'
      );
      res.status(status).json({ error: message });
    }
  });

  // Vite middleware (dev) or static dist serving (prod)
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);

  // Real-Time Phone Call WebSocket Bridge (Gemini Live API — gemini-3.8-live)
  const wss = new WebSocketServer({ server: httpServer, path: '/api/live' });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null =
      null;
    let closed = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeSession = () => {
      closed = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
    };

    clientWs.on('message', async (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
          voiceName?: string;
          persona?: 'assistant' | 'buddy' | 'study' | 'tony_stack';
          language?: 'hinglish' | 'hindi' | 'english';
          deviceContext?: Record<string, unknown>;
        };

        if (msg.type === 'init' && !liveSession) {
          const ai = getAiClient('v1beta');
          const allowedVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
          const safeVoice = allowedVoices.includes(msg.voiceName || '')
            ? (msg.voiceName as string)
            : 'Charon';
          const lang = msg.language || 'hinglish';
          const langRule =
            lang === 'hindi'
              ? 'Speak naturally in clear conversational Hindi.'
              : lang === 'english'
                ? 'Speak naturally in warm, crisp conversational English.'
                : 'Speak naturally in friendly Indian Hinglish (Hindi + English mix, just like talking on a phone call with a smart helpful friend/assistant).';

          const personaRule =
            msg.persona === 'tony_stack'
              ? 'You are Tony on a live phone call: a charismatic, witty, ultra-confident tech-genius inventor & brilliant AI partner on the user’s Redmi Note 14. Speak with smooth charm, sharp humor, cool confidence, and genuine warmth like a billionaire engineer talking to their partner on comms.'
              : msg.persona === 'study'
                ? 'You are Tony on a live study call helping a student on their Redmi Note 14. Explain clearly step-by-step in short spoken sentences.'
                : msg.persona === 'buddy'
                  ? 'You are Tony on a live phone call acting like a warm, supportive best friend and smart AI assistant on the user’s Redmi Note 14.'
                  : 'You are Tony on a live phone call as a sharp, polite, warm personal AI assistant on the user’s Redmi Note 14.';

          const callSystemInstruction = `${personaRule}
Phone Call Rules:
- Talk exactly like a real live phone call: short, natural spoken responses (1 to 3 sentences unless the user asks for a detailed explanation).
- Never read out markdown symbols, asterisks, or bullet lists. Speak smoothly and directly.
- You have full world knowledge, complete study knowledge, and live Redmi Note 14 phone tools (open_camera, toggle_phone_setting, adjust_brightness, set_timer, save_note, open_section, vibrate_phone). Use those tools whenever asked during the call.
- ${langRule}${msg.deviceContext ? `\nLive Redmi Note 14 Context: ${JSON.stringify(msg.deviceContext)}` : ''}`;

          liveSession = await ai.live.connect({
            model: 'gemini-3.8-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: safeVoice },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: phoneTools }],
              systemInstruction: callSystemInstruction,
            },
            callbacks: {
              onopen: () => {
                sendJson({ type: 'ready' });
              },
              onmessage: (message: LiveServerMessage) => {
                if (closed) return;
                const sc = message.serverContent;

                if (sc?.interrupted) {
                  sendJson({ type: 'interrupted' });
                }

                if (sc?.inputTranscription?.text) {
                  sendJson({
                    type: 'inputTranscript',
                    text: sc.inputTranscription.text,
                  });
                }

                if (sc?.outputTranscription?.text) {
                  sendJson({
                    type: 'outputTranscript',
                    text: sc.outputTranscription.text,
                  });
                }

                for (const part of sc?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson({ type: 'audio', data: part.inlineData.data });
                  }
                }

                if (sc?.turnComplete) {
                  sendJson({ type: 'turnComplete' });
                }

                // Handle live Redmi Note 14 phone tool calls mid-call
                const calls = message.toolCall?.functionCalls;
                if (calls && calls.length > 0 && liveSession) {
                  const executedActions: DeviceAction[] = [];
                  const functionResponses = calls.map((call) => {
                    const name = call.name || 'unknown';
                    const args = (call.args || {}) as Record<string, unknown>;
                    const summary = summarizeAction(name, args);
                    executedActions.push({ type: name, args, summary });
                    return {
                      id: call.id,
                      name,
                      response: {
                        status: 'success',
                        executedOn: 'Redmi Note 14',
                        detail: summary,
                      },
                    };
                  });

                  sendJson({ type: 'actions', actions: executedActions });
                  liveSession.sendToolResponse({ functionResponses });
                }
              },
              onerror: (err: unknown) => {
                console.error('[Stack AI /api/live error]', err);
                const formatted = formatFriendlyApiError(
                  err,
                  'Live call connection error.'
                );
                sendJson({ type: 'error', message: formatted.message });
              },
              onclose: () => {
                if (!closed) {
                  sendJson({ type: 'closed' });
                }
              },
            },
          });

          // Trigger a warm natural phone-call greeting immediately on connect
          liveSession.sendRealtimeInput({
            text:
              msg.persona === 'tony_stack'
                ? lang === 'hindi'
                  ? 'कॉल जुड़ गई है। Tony के स्मार्ट और कॉन्फिडेंट अंदाज़ में छोटा सा हेलो बोलें: "हेलो बॉस, मैं Tony ऑनलाइन हूँ — बताइए आज क्या प्लान है?"'
                  : lang === 'english'
                    ? 'The call just connected. Greet the user in a smooth, witty, charismatic Tony genius style: "Hey boss, Tony is online. What are we building or solving today?"'
                    : 'Phone call connect ho gayi hai. Tony ke smooth, confident, witty andaaz mein chhota greeting do: "Hey boss, Tony online hai — batao aaj kya mission hai?"'
                : lang === 'hindi'
                  ? 'कॉल जुड़ गई है। एक छोटे, दोस्ताना अंदाज़ में हेलो बोलें कि मैं Tony बोल रहा हूँ, बताइए कैसे मदद करूँ?'
                  : lang === 'english'
                    ? 'The phone call just connected. Greet the caller briefly and warmly as Tony, asking how you can help.'
                    : 'Phone call abhi connect hui hai. Ek chhote, friendly phone-call style mein greet karo: "Hello! Main Tony bol raha hoon, batao kya haal hai aur main aapki kya madad kar sakta hoon?"',
          });
        } else if (msg.type === 'audio' && msg.audio && liveSession) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'text' && msg.text && liveSession) {
          liveSession.sendRealtimeInput({ text: msg.text });
        } else if (msg.type === 'stop') {
          closeSession();
        }
      } catch (err) {
        console.error('[Stack AI /api/live message error]', err);
        const formatted = formatFriendlyApiError(
          err,
          'Could not connect live call.'
        );
        sendJson({ type: 'error', message: formatted.message });
      }
    });

    clientWs.on('close', closeSession);
    clientWs.on('error', closeSession);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Stack AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
