import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { runFitCheck } from './server/controllers/fitCheckController.js';
import {
  deleteDigestSchedule,
  dispatchEmail,
  flushPendingDigest,
  getDigestSchedule,
  runMorningDigestNow,
  saveDigestSchedule,
  triggerDailyDigestCron,
} from './server/controllers/notificationController.js';
import { generateOverview } from './server/controllers/overviewController.js';
import {
  checkNowAndScore,
  discoverCustomOpportunity,
  getHealth,
  getRadarCatalog,
  searchInstitutions,
  triggerScheduledCrawl,
} from './server/controllers/radarController.js';
import { parseResume } from './server/controllers/resumeController.js';
import { radarCrawlWorker } from './server/jobs/crawlWorker.js';
import { dailyDigestWorker } from './server/jobs/digestCronWorker.js';
import {
  requireCronOrFirebaseAuth,
  requireFirebaseAuth,
} from './server/middleware/firebaseAuth.js';

const PORT = 3000;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedMime = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
      'text/plain',
      'text/markdown',
      'application/rtf',
      'application/octet-stream',
    ];
    if (['.pdf', '.docx', '.doc', '.txt', '.md', '.rtf'].includes(ext) || allowedMime.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Please upload a PDF, Word (.docx/.doc), or TXT resume.'));
    }
  },
});

function resumeUploadMiddleware(req, res, next) {
  upload.single('resumeFile')(req, res, (uploadErr) => {
    if (uploadErr) {
      if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({
          error: 'Your resume file exceeds the 15 MB limit. Please upload a smaller PDF or Word document.',
        });
        return;
      }
      res.status(400).json({
        error: uploadErr instanceof Error ? uploadErr.message : 'Unable to process the uploaded file.',
      });
      return;
    }
    next();
  });
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  radarCrawlWorker.start();
  dailyDigestWorker.start();

  // Health & Live Radar Routes
  app.get('/api/health', getHealth);
  app.get('/api/radar/catalog', getRadarCatalog);
  app.post('/api/radar/check-now', checkNowAndScore);
  app.post('/api/radar/discover-custom', discoverCustomOpportunity);

  // Global University & Company Crawler DB Route
  app.get('/api/institutions/search', searchInstitutions);

  // Resume Parsing, Fit Check & Comprehensive Overview Routes
  app.post('/api/resume/parse', resumeUploadMiddleware, parseResume);
  app.post('/api/fit-check', runFitCheck);
  app.post('/api/overview/generate', generateOverview);

  // Authenticated Student Digest & Notification Routes
  app.post('/api/notifications/dispatch-email', requireFirebaseAuth, dispatchEmail);
  app.get('/api/notifications/digest-schedule', requireFirebaseAuth, getDigestSchedule);
  app.post('/api/notifications/digest-schedule', requireFirebaseAuth, saveDigestSchedule);
  app.delete('/api/notifications/digest-schedule', requireFirebaseAuth, deleteDigestSchedule);
  app.post('/api/notifications/run-digest-now', requireFirebaseAuth, runMorningDigestNow);
  app.post('/api/notifications/flush-pending-digest', requireFirebaseAuth, flushPendingDigest);

  // Protected Background Cron / Worker Routes
  app.post('/api/workers/scheduled-crawl', requireCronOrFirebaseAuth, triggerScheduledCrawl);
  app.post('/api/workers/daily-digest', requireCronOrFirebaseAuth, triggerDailyDigestCron);

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Requested API endpoint was not found.' });
  });

  app.use((err, _req, res, _next) => {
    res.status(400).json({ error: err.message || 'Unable to process request.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Golden Future listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
