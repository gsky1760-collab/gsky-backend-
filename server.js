const express = require('express');
const fetch = require('node-fetch');
const cors = require('cors');

const app = express();
app.set('trust proxy', true);
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const API_KEY = process.env.GEMINI_API_KEY;
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MODEL = process.env.VEO_MODEL || 'veo-3.0-generate-preview';

function checkKey(res) {
  if (!API_KEY) {
    res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server' });
    return false;
  }
  return true;
}

async function readJson(response) {
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch (error) {
    data = { raw: text.slice(0, 500) };
  }

  if (!response.ok) {
    const detail = data?.error?.message || data?.error || data?.raw || `HTTP ${response.status}`;
    const error = new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
    error.status = response.status;
    throw error;
  }
  return data;
}

function safeOperation(value) {
  const operation = String(value || '').trim();
  if (!operation || (!operation.startsWith('models/') && !operation.startsWith('operations/'))) {
    return '';
  }
  return operation;
}

function findVideoUrl(data) {
  const values = [
    data?.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri,
    data?.response?.generatedVideos?.[0]?.video?.uri,
    data?.response?.generated_videos?.[0]?.video?.uri
  ];
  return values.find((value) => typeof value === 'string' && value.startsWith('http')) || '';
}

function isAllowedVideoUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && (
      parsed.hostname === 'generativelanguage.googleapis.com' ||
      parsed.hostname === 'storage.googleapis.com' ||
      parsed.hostname.endsWith('.googleapis.com') ||
      parsed.hostname.endsWith('.googleusercontent.com')
    );
  } catch (error) {
    return false;
  }
}

async function getOperation(operation) {
  const response = await fetch(`${API_BASE}/${operation}`, {
    headers: { 'x-goog-api-key': API_KEY }
  });
  return readJson(response);
}

app.get('/', (req, res) => {
  res.json({ ok: true, service: 'Gsky Veo backend' });
});

app.post('/generate', async (req, res) => {
  if (!checkKey(res)) {
    return;
  }

  const body = req.body || {};
  const idea = String(body.idea || body.prompt || '').trim();
  const style = String(body.style || '').trim();
  if (!idea) {
    res.status(400).json({ error: 'idea or prompt is required' });
    return;
  }

  const prompt = style
    ? `${style} cinematic movie scene: ${idea}, high quality, 8 seconds`
    : `${idea}, cinematic movie scene, high quality, 8 seconds`;

  try {
    const response = await fetch(`${API_BASE}/models/${MODEL}:predictLongRunning`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': API_KEY
      },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: {
          aspectRatio: '16:9',
          personGeneration: 'allow_adult'
        }
      })
    });
    const data = await readJson(response);
    if (!data.name) {
      res.status(502).json({ error: 'Google did not return an operation name' });
      return;
    }
    res.json({ operation: data.name });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message });
  }
});

async function statusHandler(req, res) {
  if (!checkKey(res)) {
    return;
  }

  const operation = safeOperation(req.query.operation);
  if (!operation) {
    res.status(400).json({ error: 'Invalid operation' });
    return;
  }

  try {
    const data = await getOperation(operation);
    if (data.error) {
      const detail = data.error.message || JSON.stringify(data.error);
      res.json({ status: 'failed', error: detail });
      return;
    }
    if (!data.done) {
      res.json({ status: 'processing' });
      return;
    }

    const videoUrl = findVideoUrl(data);
    if (!videoUrl) {
      res.status(502).json({ status: 'failed', error: 'No video URL returned by Google' });
      return;
    }

    res.json({
      status: 'succeeded',
      videoUrl,
      downloadUrl: `/download?url=${encodeURIComponent(videoUrl)}`
    });
  } catch (error) {
    res.status(error.status || 502).json({ status: 'failed', error: error.message });
  }
}

app.get('/status', statusHandler);
app.get('/status/*', (req, res) => {
  req.query.operation = req.params[0];
  return statusHandler(req, res);
});

app.get('/download', async (req, res) => {
  if (!checkKey(res)) {
    return;
  }

  const videoUrl = String(req.query.url || '');
  if (!isAllowedVideoUrl(videoUrl)) {
    res.status(400).json({ error: 'Invalid video URL' });
    return;
  }

  try {
    const response = await fetch(videoUrl, {
      headers: { 'x-goog-api-key': API_KEY },
      redirect: 'follow'
    });
    if (!response.ok) {
      const text = await response.text();
      res.status(response.status).json({ error: text.slice(0, 300) || `HTTP ${response.status}` });
      return;
    }

    res.setHeader('Content-Type', response.headers.get('content-type') || 'video/mp4');
    const length = response.headers.get('content-length');
    if (length) {
      res.setHeader('Content-Length', length);
    }
    response.body.pipe(res);
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
app.get('/api/videos', (req, res) => {
  res.json([
    {
      id: 1,
      title: "Test Video",
      videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
      thumbnail: "https://picsum.photos/400/600?random=1",
      user: "gsky"
    },
    {
      id: 2,
      title: "Test Video 2",
      videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
      thumbnail: "https://picsum.photos/400/600?random=2",
      user: "gsky"
    }
  ]);
});
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, '0.0.0.0', () => {
  console.log(`Gsky backend running on port ${port}`);
});
const PORT = process.env.PORT || 3000;
app.listen(PORT, ...
