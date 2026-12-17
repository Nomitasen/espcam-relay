const express = require('express');
const app = express();

let latestFrame = null;
let streamClients = new Set();
let pendingCommands = [];
let ledStatus = [
  { id: 1, on: false, rem: 0 },
  { id: 2, on: false, rem: 0 },
  { id: 3, on: false, rem: 0 },
  { id: 4, on: false, rem: 0 },
];

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  next();
});

app.get('/', (req, res) => res.send('ESP32-CAM Cloud Relay Running!'));

// ESP32 uploads JPEG frame + syncs LED status & receives commands
app.post('/esp/frame', express.raw({ type: 'image/jpeg', limit: '200kb' }), (req, res) => {
  if (req.body && req.body.length > 0) {
    latestFrame = req.body;
    const header = `\r\n--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${latestFrame.length}\r\n\r\n`;
    for (const client of streamClients) {
      try {
        client.write(header);
        client.write(latestFrame);
      } catch (_) {
        streamClients.delete(client);
      }
    }
  }

  if (pendingCommands.length === 0 && req.query.s && req.query.r) {
    const states = req.query.s.split(',');
    const rems = req.query.r.split(',');
    for (let i = 0; i < 4; i++) {
      ledStatus[i].on = states[i] === '1';
      ledStatus[i].rem = parseInt(rems[i] || '0', 10);
    }
  }

  const cmdStr = pendingCommands.join(';');
  pendingCommands = [];
  res.type('text/plain').send(cmdStr || 'OK');
});

// Flutter App: Toggle LED
app.get('/led', (req, res) => {
  const id = parseInt(req.query.id, 10);
  const state = parseInt(req.query.state, 10);
  if (id >= 1 && id <= 4) {
    ledStatus[id - 1].on = state === 1;
    ledStatus[id - 1].rem = 0;
    pendingCommands.push(`L${id}=${state}`);
  }
  res.json({ ok: true });
});

// Flutter App: Set Timer
app.get('/timer', (req, res) => {
  const id = parseInt(req.query.id, 10);
  const sec = parseInt(req.query.sec, 10);
  if (id >= 1 && id <= 4) {
    if (sec > 0) {
      ledStatus[id - 1].on = true;
      ledStatus[id - 1].rem = sec;
    } else {
      ledStatus[id - 1].rem = 0;
    }
    pendingCommands.push(`T${id}=${sec}`);
  }
  res.json({ ok: true });
});

// Flutter App: Get Status
app.get('/status', (req, res) => {
  res.json({ leds: ledStatus });
});

// Flutter App: Live MJPEG Stream
app.get('/stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  streamClients.add(res);
  req.on('close', () => streamClients.delete(res));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Relay running on port ${PORT}`));
