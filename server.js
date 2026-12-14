const express = require('express');
const cors = require('cors');
const app = express();
app.use(cors());
app.use(express.json());

const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = 'veo-3.0-generate-preview';
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

app.post('/generate', async (req, res) => {
  try {
    const { title, prompt, style, duration } = req.body;
    const fullPrompt = `${style}. ${title}. ${prompt}. Duration: ${duration}. Cinematic, high quality.`;

    // 1. Start video job
    const start = await fetch(`${API_BASE}/models/${MODEL}:predictLongRunning?key=${API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instances: [{ prompt: fullPrompt }],
        parameters: { aspectRatio: '16:9' }
      })
    });

    const startData = await start.json();
    if (!start.ok) {
      return res.status(start.status).json({ error: startData.error?.message || 'Start failed' });
    }

    const operationName = startData.name;

    // 2. Wait for it to finish - check every 10 seconds
    let videoUri = null;
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 10000));
      const check = await fetch(`${API_BASE}/${operationName}?key=${API_KEY}`);
      const checkData = await check.json();
      if (checkData.done) {
        videoUri = checkData.response?.generatedSamples?.[0]?.video?.uri;
        break;
      }
    }

    if (!videoUri) return res.json({ error: 'Video took too long, try again' });

    // 3. Download video and send back
    const videoRes = await fetch(`${videoUri}&key=${API_KEY}`);
    const buffer = Buffer.from(await videoRes.arrayBuffer());
    res.json({ video: `data:video/mp4;base64,${buffer.toString('base64')}` });

  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/', (req, res) => res.send('Gsky backend is live'));
app.listen(process.env.PORT || 3000);
