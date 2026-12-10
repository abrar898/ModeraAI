// dotenv MUST be loaded before any other local imports.
import 'dotenv/config';

import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoose from 'mongoose';
import { createServer } from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';

import connectDB from './config/db.js';
import { ensureIndexes } from './config/indexes.js';
import authRoutes from './routes/auth.js';
import submissionRoutes from './routes/submissions.js';
import appealRoutes from './routes/appeals.js';
import policyRoutes from './routes/policy.js';
import adminRoutes from './routes/admin.js';
import auditLogRoutes from './routes/auditLog.js';
import notificationRoutes from './routes/notifications.js';
import User from './models/User.js';
import { setIO } from './socket.js';
import { ensureDefaultPolicy, ensureDemoAccounts } from './services/bootstrap.js';
import { aiProviders } from './services/moderationService.js';
import { S3_ENABLED } from './services/storageService.js';

const isProd = process.env.NODE_ENV === 'production';

if (!process.env.JWT_SECRET) {
  if (isProd) {
    console.error('JWT_SECRET is not set. Refusing to start in production.');
    process.exit(1);
  }
  process.env.JWT_SECRET = 'dev-only-jwt-secret';
  console.warn('JWT_SECRET not set — using an insecure development secret.');
}
if (!process.env.MONGODB_URI) {
  if (isProd) {
    console.error('MONGODB_URI is not set.');
    process.exit(1);
  }
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/moderaai';
}

// FRONTEND_URL may hold several comma-separated origins (e.g. production + preview).
const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const corsOrigin = allowedOrigins.length ? allowedOrigins : true;

const app = express();
// Render, Railway etc. sit behind one proxy hop — needed for req.ip and rate limiting.
app.set('trust proxy', 1);
const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: { origin: corsOrigin, credentials: true },
});

setIO(io);

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication required'));

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password');
    if (!user || !user.isActive) return next(new Error('Invalid user'));

    socket.user = user;
    next();
  } catch {
    next(new Error('Authentication failed'));
  }
});

io.on('connection', (socket) => {
  socket.join(`user:${socket.user._id.toString()}`);
  if (socket.user.role === 'admin') {
    socket.join('admin');
  }
});

// Middleware
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(morgan(isProd ? 'tiny' : 'dev'));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Health check (used by Render)
app.get('/api/health', (req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({
    status: dbUp ? 'ok' : 'degraded',
    database: dbUp ? 'connected' : 'disconnected',
    ai: aiProviders(),
    storage: S3_ENABLED() ? 's3' : 'mongodb',
    email: !!process.env.RESEND_API_KEY,
    timestamp: new Date(),
  });
});

app.get('/', (req, res) => res.json({ name: 'ModeraAI API', health: '/api/health' }));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/submissions', submissionRoutes);
app.use('/api/appeals', appealRoutes);
app.use('/api/policy', policyRoutes);
app.use('/api/admin/audit-log', auditLogRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);

// 404
app.use((req, res) => res.status(404).json({ message: `Route ${req.path} not found` }));

// Error handler
app.use((err, req, res, next) => {
  if (err.name === 'ValidationError') {
    return res.status(400).json({ message: err.message });
  }
  if (err.name === 'CastError') {
    return res.status(404).json({ message: 'Not found' });
  }
  if (err.code === 11000) {
    return res.status(409).json({ message: 'Duplicate entry' });
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'Each image must be 3 MB or smaller' });
  }
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ message: 'You can upload up to 10 images at a time' });
  }
  if (err.message === 'Only images are allowed') {
    return res.status(400).json({ message: err.message });
  }
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error('Error:', err);
  res.status(status).json({ message: status >= 500 && isProd ? 'Internal server error' : err.message || 'Internal server error' });
});

const PORT = process.env.PORT || 5000;

connectDB().then(async () => {
  await ensureIndexes();
  await ensureDefaultPolicy();
  if (process.env.SEED_DEMO !== 'false') {
    await ensureDemoAccounts().catch((err) => console.error('Demo seed failed:', err.message));
  }
  httpServer.listen(PORT, () => {
    const ai = aiProviders();
    console.log(`Server running on port ${PORT}`);
    console.log(`  AI providers : ${ai.length ? ai.join(', ') : 'none (uploads go to manual review)'}`);
    console.log(`  Image storage: ${S3_ENABLED() ? `S3 bucket "${process.env.S3_BUCKET}"` : 'MongoDB'}`);
    console.log(`  Email        : ${process.env.RESEND_API_KEY ? 'Resend' : 'disabled'}`);
    console.log(`  CORS origins : ${allowedOrigins.length ? allowedOrigins.join(', ') : 'any'}`);
  });
});
