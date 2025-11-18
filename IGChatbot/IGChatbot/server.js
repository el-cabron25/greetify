import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import morgan from 'morgan';
import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(morgan('tiny'));

const dataDir = path.resolve(__dirname, 'data');
const flowsFile = path.join(dataDir, 'flows-store.json');
const stateStore = new Map(); // userId -> { flowId, nodeId }

const IG_TOKEN = process.env.IG_ACCESS_TOKEN;
const IG_BUSINESS_ID = process.env.IG_BUSINESS_ACCOUNT_ID;
const VERIFY_TOKEN = process.env.IG_VERIFY_TOKEN || 'change-me';

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

function loadFlows() {
  try {
    const raw = fs.readFileSync(flowsFile, 'utf8');
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function saveFlows(flows) {
  fs.writeFileSync(flowsFile, JSON.stringify(flows, null, 2));
}

let flows = loadFlows();

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', flows: flows.length });
});

app.post('/api/flows', (req, res) => {
  const payload = req.body;
  if (!Array.isArray(payload) || payload.length === 0) {
    return res.status(400).json({ error: 'Expected non-empty array of flows' });
  }
  flows = payload;
  saveFlows(flows);
  stateStore.clear();
  res.json({ saved: flows.length });
});

app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});

app.post('/webhook', async (req, res) => {
  const body = req.body;

  if (body.object !== 'instagram') {
    return res.sendStatus(404);
  }

  try {
    await Promise.all(
      body.entry?.map(async (entry) => {
        const changes = entry.changes || [];
        for (const change of changes) {
          const messages = change.value?.messages || [];
          for (const message of messages) {
            if (message.from && message.text?.body) {
              await handleIncomingMessage(message.from, message.text.body.trim());
            }
          }
        }
      }) ?? []
    );
  } catch (error) {
    console.error('Webhook processing failed', error);
  }

  res.sendStatus(200);
});

async function handleIncomingMessage(userId, text) {
  if (!flows.length) {
    return;
  }

  const currentState = stateStore.get(userId) || {
    flowId: flows[0].id,
    nodeId: null,
  };

  const flow = flows.find((f) => f.id === currentState.flowId) || flows[0];

  if (!currentState.nodeId) {
    const startNode = flow.nodes[0];
    if (startNode) {
      stateStore.set(userId, { flowId: flow.id, nodeId: startNode.id });
      await sendNode(userId, startNode);
    }
    return;
  }

  const node = flow.nodes.find((n) => n.id === currentState.nodeId);
  if (!node) {
    stateStore.delete(userId);
    return;
  }

  if (node.type === 'question') {
    const normalized = text.toLowerCase();
    const matchedOption = node.options?.find((opt) => opt.toLowerCase() === normalized);
    if (matchedOption && node.next?.[matchedOption]) {
      const nextNode = flow.nodes.find((n) => n.id === node.next[matchedOption]);
      if (nextNode) {
        stateStore.set(userId, { flowId: flow.id, nodeId: nextNode.id });
        await sendNode(userId, nextNode);
        return;
      }
    } else {
      await sendInstagramMessage(
        userId,
        `Please reply with one of: ${node.options.join(', ')}`
      );
      return;
    }
  }

  if (node.type === 'message') {
    if (node.next) {
      const nextNode = flow.nodes.find((n) => n.id === node.next);
      if (nextNode) {
        stateStore.set(userId, { flowId: flow.id, nodeId: nextNode.id });
        await sendNode(userId, nextNode);
        return;
      }
    }
    stateStore.delete(userId);
    await sendInstagramMessage(userId, 'Thanks for chatting! 👋');
  }
}

async function sendNode(userId, node) {
  await sendInstagramMessage(userId, node.content);
  if (node.type === 'question' && node.options?.length) {
    const numbered = node.options
      .map((opt, idx) => `${idx + 1}. ${opt}`)
      .join('\n');
    await sendInstagramMessage(userId, `Reply with one of the options:\n${numbered}`);
  }
}

async function sendInstagramMessage(userId, text) {
  if (!IG_TOKEN || !IG_BUSINESS_ID) {
    console.warn('Missing IG credentials; message skipped');
    return;
  }

  try {
    await axios.post(
      `https://graph.facebook.com/v19.0/${IG_BUSINESS_ID}/messages`,
      {
        recipient: { id: userId },
        message: { text },
        messaging_type: 'RESPONSE',
      },
      {
        params: { access_token: IG_TOKEN },
      }
    );
  } catch (error) {
    console.error('Failed to send IG message', error.response?.data || error.message);
  }
}

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`IG chatbot server listening on ${port}`);
});

