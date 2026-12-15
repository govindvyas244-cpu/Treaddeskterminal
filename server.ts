import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  createAuthMiddleware,
  hashPassword,
  signAuthToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { HttpError, WalletStore } from './server/walletStore.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));

  const store = new WalletStore();
  const requireAuth = createAuthMiddleware(store);

  // -------------------------
  // AUTH & WORKSPACE ACCOUNTS
  // -------------------------

  app.get('/api/auth/accounts', (_req: Request, res: Response) => {
    res.json({ accounts: store.listDemoAccounts() });
  });

  app.post('/api/auth/demo-session', (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = Number(req.body?.userId);
      if (!Number.isInteger(userId) || userId <= 0) {
        throw new HttpError(400, 'Valid workspace account ID is required');
      }
      const user = store.getDemoUserById(userId);
      if (!user) {
        throw new HttpError(404, 'Workspace account not found');
      }
      const token = signAuthToken(user.id);
      res.json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/register', (req: Request, res: Response, next: NextFunction) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name : '';
      const email = typeof req.body?.email === 'string' ? req.body.email : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const passwordHash = hashPassword(password);
      const user = store.createClientUser(name, email, passwordHash);
      const token = signAuthToken(user.id);
      res.status(201).json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', (req: Request, res: Response, next: NextFunction) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!email.trim() || !password) {
        throw new HttpError(400, 'Email and password are required');
      }
      const record = store.getUserWithPasswordByEmail(email);
      if (!record || !verifyPassword(password, record.passwordHash)) {
        throw new HttpError(401, 'Invalid email or password');
      }
      const token = signAuthToken(record.user.id);
      res.json({ token, user: record.user });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.currentUser });
  });

  // -------------------------
  // ADMIN: ADD / DEDUCT FUNDS
  // -------------------------

  app.post('/api/admin/funds/update', requireAuth, (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = Number(req.body?.user_id);
      if (!Number.isInteger(userId) || userId <= 0) {
        throw new HttpError(400, 'Valid client user_id is required');
      }
      const action = req.body?.action;
      const amount = req.body?.amount;
      const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
      if (amount === undefined || amount === null || (typeof amount !== 'string' && typeof amount !== 'number')) {
        throw new HttpError(400, 'Valid INR amount is required');
      }
      const result = store.adminUpdateFunds(req.currentUser!, {
        user_id: userId,
        action,
        amount,
        note,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // -------------------------
  // CLIENT: VIEW WALLET
  // -------------------------

  app.get('/api/wallet/my-balance', requireAuth, (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(store.getMyBalance(req.currentUser!));
    } catch (err) {
      next(err);
    }
  });

  // -------------------------
  // CLIENT: RAISE WITHDRAWAL
  // -------------------------

  app.post('/api/wallet/withdraw', requireAuth, (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const amount = req.body?.amount;
      if (amount === undefined || amount === null || (typeof amount !== 'string' && typeof amount !== 'number')) {
        throw new HttpError(400, 'Valid INR amount is required');
      }
      const result = store.requestWithdrawal(req.currentUser!, { amount });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // -------------------------
  // ADMIN: WITHDRAWALS & CLIENTS
  // -------------------------

  app.get('/api/admin/withdrawals', requireAuth, (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(store.allWithdrawals(req.currentUser!));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/clients', requireAuth, (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(store.adminListClients(req.currentUser!));
    } catch (err) {
      next(err);
    }
  });

  app.get(
    '/api/admin/clients/:clientId/ledger',
    requireAuth,
    (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const clientId = Number(req.params.clientId);
        if (!Number.isInteger(clientId) || clientId <= 0) {
          throw new HttpError(400, 'Invalid client ID');
        }
        res.json(store.adminClientLedger(req.currentUser!, clientId));
      } catch (err) {
        next(err);
      }
    }
  );

  // -------------------------
  // ADMIN: APPROVE / REJECT
  // -------------------------

  app.post(
    '/api/admin/withdrawals/:withdrawalId/decision',
    requireAuth,
    (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const withdrawalId = Number(req.params.withdrawalId);
        if (!Number.isInteger(withdrawalId) || withdrawalId <= 0) {
          throw new HttpError(400, 'Invalid withdrawal ID');
        }
        const action = req.body?.action;
        res.json(store.decideWithdrawal(req.currentUser!, withdrawalId, { action }));
      } catch (err) {
        next(err);
      }
    }
  );

  // -------------------------
  // ADMIN: CONFIRM MANUAL PAYOUT
  // -------------------------

  app.post(
    '/api/admin/withdrawals/:withdrawalId/mark-paid',
    requireAuth,
    (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const withdrawalId = Number(req.params.withdrawalId);
        if (!Number.isInteger(withdrawalId) || withdrawalId <= 0) {
          throw new HttpError(400, 'Invalid withdrawal ID');
        }
        res.json(store.markWithdrawalPaid(req.currentUser!, withdrawalId));
      } catch (err) {
        next(err);
      }
    }
  );

  // -------------------------
  // CLIENT: WITHDRAWAL & WALLET HISTORY
  // -------------------------

  app.get(
    '/api/wallet/withdrawal-history',
    requireAuth,
    (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        res.json(store.withdrawalHistory(req.currentUser!));
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/wallet/history', requireAuth, (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(store.walletHistory(req.currentUser!));
    } catch (err) {
      next(err);
    }
  });

  // -------------------------
  // ERROR HANDLER FOR API
  // -------------------------

  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ detail: err.message, error: err.message });
      return;
    }
    console.error('Unhandled API error:', err);
    res.status(500).json({ detail: 'Internal server error', error: 'Internal server error' });
  });

  // -------------------------
  // VITE DEV / STATIC DIST
  // -------------------------

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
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
        res.status(404).send('Build output missing. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KoshLedger server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
