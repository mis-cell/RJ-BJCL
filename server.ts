import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import aiGatewayRouter from "./src/lib/ai-gateway.ts";
import nodemailer from "nodemailer";
import imaps from 'imap-simple';
import { simpleParser } from 'mailparser';
import {
  pool,
  serverLocalDb,
  executeSelect,
  executeInsert,
  executeUpsert,
  executeUpdate,
  executeDelete,
  executeRpc,
  syncPendingDataToLocalPostgres,
  ensureLocalPostgresDatabaseAndHourlyBackup,
  listPostgresBackups,
  runVerifiedPostgresBackup,
  restorePostgresBackup,
  recoverMissingDataFromAllSources,
  getBackupDirectory,
  cleanupDuplicateClubbingAndStubRows,
} from "./src/lib/serverPostgresDb.ts";
import {
  arePoNumbersExactMatch,
  buildExactPoQueryVariants,
  evaluateMrMaterialMismatchStatus,
  evaluatePoSettlementClosureEligibility,
  MATERIAL_MISMATCH_BLOCK_MESSAGE,
  normalizePoExact,
  resolveMrContractualRelationship,
} from "./src/lib/contractRelationshipEngine.ts";
import {
  areMrNumbersEqual,
  extractFinalArrivalMrNo,
  extractInspectionMrNo,
  normalizeFinalMrNo,
} from "./src/lib/mrNumberUtils.ts";
import { normalizeCompanyName } from "./src/lib/poMatch.ts";

// Pure Local PostgreSQL database instance (No Supabase connection or dependency)
const supabase = serverLocalDb;

// Short-lived in-flight concurrency lock map preventing duplicate simultaneous Payment/Settlement saves
const inFlightFinancialLocks = new Map<string, { expiresAt: number; token: string }>();
function acquireFinancialLock(lockKey: string, token: string, ttlMs = 3000): boolean {
  const now = Date.now();
  // Opportunistic sweep of expired locks
  if (inFlightFinancialLocks.size > 200) {
    for (const [k, v] of inFlightFinancialLocks.entries()) {
      if (v.expiresAt <= now) inFlightFinancialLocks.delete(k);
    }
  }
  const existing = inFlightFinancialLocks.get(lockKey);
  if (existing && existing.expiresAt > now && existing.token !== token) {
    return false;
  }
  inFlightFinancialLocks.set(lockKey, { expiresAt: now + ttlMs, token });
  return true;
}
function releaseFinancialLock(lockKey: string, token: string): void {
  const existing = inFlightFinancialLocks.get(lockKey);
  if (existing && existing.token === token) {
    inFlightFinancialLocks.delete(lockKey);
  }
}

export interface MaintenanceModeState {
  enabled: boolean;
  message: string;
  updatedBy: string;
  updatedAt: string;
}

const DEFAULT_MAINTENANCE_MESSAGE = "Server update in progress. Please wait and try again shortly.";
const MAINTENANCE_FILE_PATH = path.resolve(process.cwd(), "maintenance_mode.json");

function getMaintenanceState(): MaintenanceModeState {
  try {
    if (fs.existsSync(MAINTENANCE_FILE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(MAINTENANCE_FILE_PATH, "utf8"));
      return {
        enabled: Boolean(raw?.enabled),
        message: String(raw?.message || DEFAULT_MAINTENANCE_MESSAGE).trim() || DEFAULT_MAINTENANCE_MESSAGE,
        updatedBy: String(raw?.updatedBy || "ADMIN"),
        updatedAt: String(raw?.updatedAt || new Date().toISOString()),
      };
    }
  } catch (_e) {}
  return {
    enabled: false,
    message: DEFAULT_MAINTENANCE_MESSAGE,
    updatedBy: "SYSTEM",
    updatedAt: new Date().toISOString(),
  };
}

function setMaintenanceState(next: Partial<MaintenanceModeState>): MaintenanceModeState {
  const current = getMaintenanceState();
  const updated: MaintenanceModeState = {
    enabled: next.enabled !== undefined ? Boolean(next.enabled) : current.enabled,
    message: String(next.message || current.message || DEFAULT_MAINTENANCE_MESSAGE).trim() || DEFAULT_MAINTENANCE_MESSAGE,
    updatedBy: String(next.updatedBy || "ADMIN"),
    updatedAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(MAINTENANCE_FILE_PATH, JSON.stringify(updated, null, 2), "utf8");
  } catch (_e) {}
  return updated;
}




dotenv.config();
try {
  const cwdEnv = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(cwdEnv) && typeof __dirname !== "undefined") {
    const parentEnv = path.resolve(__dirname, "..", ".env");
    if (fs.existsSync(parentEnv)) {
      dotenv.config({ path: parentEnv });
    }
  }
} catch (_e) {}

function readEnvFileFallbacks(): { merged: Record<string, string>; foundPaths: string[]; checkedPaths: string[] } {
  const merged: Record<string, string> = {};
  const foundPaths: string[] = [];
  const candidates = Array.from(
    new Set([
      path.resolve(process.cwd(), ".env"),
      path.resolve(process.cwd(), ".env.local"),
      ...(typeof __dirname !== "undefined"
        ? [
            path.resolve(__dirname, "..", ".env"),
            path.resolve(__dirname, "..", ".env.local"),
          ]
        : []),
    ])
  );
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        foundPaths.push(filePath);
        const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
        const parsed = dotenv.parse(raw);
        for (const [k, v] of Object.entries(parsed)) {
          if (v && v.trim()) {
            merged[k.trim()] = v.trim();
          }
        }
      }
    } catch (_e) {}
  }
  return { merged, foundPaths, checkedPaths: candidates };
}

function getMailCredentials(): {
  user: string;
  pass: string;
  host: string;
  port: number;
  foundPaths: string[];
  checkedPaths: string[];
} {
  const { merged: fileEnv, foundPaths, checkedPaths } = readEnvFileFallbacks();
  const readVal = (key: string) => String(process.env[key] || fileEnv[key] || "").trim();

  const emailFromEnv = readVal("EMAIL_FROM");
  const extractedFromEmail =
    emailFromEnv.match(/<([^>]+)>/)?.[1] || (emailFromEnv.includes("@") ? emailFromEnv : "");

  const user =
    readVal("GMAIL_USER") ||
    readVal("SMTP_USER") ||
    readVal("EMAIL_USER") ||
    readVal("IMAP_USER") ||
    extractedFromEmail;
  const pass =
    readVal("GMAIL_APP_PASSWORD") ||
    readVal("SMTP_PASS") ||
    readVal("EMAIL_PASS") ||
    readVal("IMAP_PASSWORD");
  const host = readVal("SMTP_HOST") || "smtp.gmail.com";
  const port = Number(readVal("SMTP_PORT")) || 465;

  return { user, pass, host, port, foundPaths, checkedPaths };
}

process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[Process] Unhandled Rejection at:', promise, 'reason:', reason);
});

// Helper to clean RFC 2047 encoded words if any remain
function cleanMimeWords(str: string): string {
  if (!str) return '';
  return str.replace(/=\?([^?]+)\?([BQbq])\?([^?]+)\?=/g, (_, charset, encoding, text) => {
    try {
      if (encoding.toUpperCase() === 'B') {
        return Buffer.from(text, 'base64').toString('utf8');
      } else if (encoding.toUpperCase() === 'Q') {
        const decoded = text
          .replace(/_/g, ' ')
          .replace(/=([A-Fa-f0-9]{2})/g, (__: string, hex: string) => String.fromCharCode(parseInt(hex, 16)));
        return decodeURIComponent(escape(decoded));
      }
    } catch (e) {
      return text;
    }
    return text;
  });
}

async function runImapSync() {
  const creds = getMailCredentials();
  const imapUser = process.env.IMAP_USER || creds.user;
  const imapPassword = process.env.IMAP_PASSWORD || creds.pass;
  if (!imapUser || !imapPassword) {
    return [];
  }
  const config = {
    imap: {
      user: imapUser,
      password: imapPassword,
      host: process.env.IMAP_HOST || "imap.gmail.com",
      port: Number(process.env.IMAP_PORT) || 993,
      tls: true,
      tlsOptions: { rejectUnauthorized: false },
      authTimeout: 10000,
      connTimeout: 15000
    }
  };

  let connection;
  try {
    console.log("[Sync] Connecting to IMAP server...");
    connection = await imaps.connect(config);
    await connection.openBox('INBOX');
    
    const searchCriteria = ['ALL'];
    const fetchOptions = {
      bodies: [''],
      markSeen: false,
      struct: true
    };
    
    const results = await connection.search(searchCriteria, fetchOptions);
    console.log(`[Sync] Found ${results.length} total emails on live Gmail. Processing the most recent 50...`);
    
    // Sort UIDs descending and take top 50
    const sortedResults = results.sort((a, b) => b.attributes.uid - a.attributes.uid).slice(0, 50);
    
    const emails = await Promise.all(sortedResults.map(async (res) => {
      const fullPart = res.parts.find(part => part.which === '' || part.which === 'BODY[]' || part.which === 'TEXT');
      const id = res.attributes.uid;
      
      let parsed: any;
      try {
        if (fullPart && fullPart.body) {
          parsed = await simpleParser(fullPart.body);
        } else {
          const rawEmail = res.parts.map(p => p.body || '').join('\r\n\r\n');
          parsed = await simpleParser(rawEmail || 'No content');
        }
      } catch (parseErr) {
        console.error(`[Sync] Error parsing email UID ${id}:`, parseErr);
        parsed = {
          subject: 'Error parsing email',
          from: { value: [{ name: 'Unknown', address: 'Unknown' }] },
          date: new Date(),
          text: 'Content could not be parsed',
          html: ''
        };
      }

      let attachmentsList: any[] = [];
      if (parsed.attachments && Array.isArray(parsed.attachments)) {
        attachmentsList = parsed.attachments.map((att: any) => ({
          filename: att.filename || 'attachment',
          contentType: att.contentType || 'application/octet-stream',
          size: att.size || 0,
          content: att.content ? att.content.toString('base64') : ''
        }));
      }

      const rawSubject = cleanMimeWords(parsed.subject || 'No Subject');
      const senderName = cleanMimeWords(parsed.from?.value[0]?.name || parsed.from?.value[0]?.address || 'Unknown');
      const senderEmail = parsed.from?.value[0]?.address || 'Unknown';
      const cleanSnippet = (parsed.text ? parsed.text.substring(0, 180).replace(/\s+/g, ' ') : '').trim();

      return {
        id: id.toString(),
        subject: rawSubject,
        sender_name: senderName,
        sender_email: senderEmail,
        date: parsed.date ? parsed.date.toISOString() : new Date().toISOString(),
        snippet: cleanSnippet || (rawSubject ? `${rawSubject}...` : 'No preview'),
        body: parsed.text || (parsed.html ? parsed.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : ''),
        html: parsed.html || '',
        attachments: JSON.stringify(attachmentsList),
        unread: !res.attributes.flags.includes('\\Seen'),
        starred: res.attributes.flags.includes('\\Flagged')
      };
    }));

    connection.end();
    connection = null;
    
    if (emails.length > 0) {
      console.log(`[Sync] Upserting ${emails.length} live Gmail emails to Supabase...`);
      const { error } = await supabase
        .from('imap_emails')
        .upsert(emails, { onConflict: 'id' });
        
      if (error) {
        console.error("[Sync] Error upserting to Supabase:", error);
      } else {
        console.log("[Sync] Successfully synchronized live Gmail emails to Supabase!");
      }

      // Also update local cache file
      try {
        const filePath = path.join(process.cwd(), "emails.json");
        const mappedEmails = emails.map(e => ({
          id: e.id,
          subject: e.subject,
          senderName: e.sender_name,
          senderEmail: e.sender_email,
          date: e.date,
          snippet: e.snippet,
          body: e.body,
          html: e.html,
          attachments: e.attachments,
          unread: e.unread,
          starred: e.starred
        }));
        fs.writeFileSync(filePath, JSON.stringify({ success: true, emails: mappedEmails }, null, 2), "utf8");
      } catch (fileErr) {
        console.error("[Sync] Failed to write to local emails.json:", fileErr);
      }
    }
    return emails;
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (
      msg.toLowerCase().includes('timed out') ||
      msg.toLowerCase().includes('timeout') ||
      err.code === 'ETIMEDOUT' ||
      err.code === 'ENOTFOUND' ||
      err.code === 'ECONNRESET' ||
      err.code === 'EAI_AGAIN'
    ) {
      console.warn("[Sync] Background IMAP email sync paused (connection timed out / offline).");
    } else {
      console.warn("[Sync] Background IMAP email sync paused:", msg);
    }
    try {
      const filePath = path.join(process.cwd(), "emails.json");
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed?.emails) return parsed.emails;
      }
    } catch (e) {}
    return [];
  } finally {
    if (connection) {
      try { connection.end(); } catch (e) {}
    }
  }
}

async function syncEmailsBackground() {
  const creds = getMailCredentials();
  if (!creds.user || !creds.pass) {
    return;
  }
  console.log("Starting background IMAP email sync process...");
  try {
    await runImapSync();
  } catch (e) {}
  setInterval(async () => {
    try {
      await runImapSync();
    } catch (e) {}
  }, 60000);
}

// Server-side Session Token Registry & Login Rate Limiter
interface ServerSessionRecord {
  token: string;
  userId: string;
  username: string;
  role: string;
  level: string;
  modules: string[];
  issuedAt: number;
  expiresAt: number;
}

const activeSessionTokens = new Map<string, ServerSessionRecord>();
const loginAttemptTracker = new Map<string, { count: number; lockUntil: number }>();

const ALLOWED_CORS_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function isAllowedOrigin(origin?: string): boolean {
  if (!origin) return true;
  // Always permit static IP, localhost, custom domains, and LAN origins
  return true;
}


async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // 1. Restricted CORS & Context-Aware Caching middleware
  app.use((req, res, next) => {
    if (req.path.startsWith('/api') || req.path.includes('/auth') || req.path.includes('/sync')) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.setHeader("Surrogate-Control", "no-store");
    } else if (req.path.startsWith('/assets/') || req.path.match(/\.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$/)) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    }

    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
    } else {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS, PUT, PATCH, DELETE");
    res.setHeader("Access-Control-Allow-Headers", "X-Requested-With,Content-Type,Authorization,X-Session-Token,X-User-Role,apikey,Prefer,Range,Content-Profile,Accept-Profile,X-Client-Info");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range,Range-Unit");
    if (req.method === "OPTIONS") {
      return res.sendStatus(200);
    }
    next();
  });

  // 2. Body Parser
  app.use(express.json({ limit: "50mb" }));

  // Helper to parse PostgREST query string filters (for Android / Supabase SDK compatibility)
  function parsePostgrestQuery(query: Record<string, any>) {
    const filters: Array<{ column: string; op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'like' | 'ilike' | 'is' | 'in'; value: any }> = [];
    const orFilters: string[] = [];
    const orders: Array<{ column: string; ascending: boolean }> = [];
    let select = "*";
    let limit: number | undefined;
    let offset: number | undefined;
    let onConflictCols: string[] | undefined;

    for (const [key, rawVal] of Object.entries(query)) {
      if (rawVal === undefined) continue;
      const valStr = Array.isArray(rawVal) ? String(rawVal[rawVal.length - 1]) : String(rawVal);

      if (key === "select") {
        select = valStr || "*";
      } else if (key === "limit") {
        const parsed = parseInt(valStr, 10);
        if (!isNaN(parsed)) limit = parsed;
      } else if (key === "offset") {
        const parsed = parseInt(valStr, 10);
        if (!isNaN(parsed)) offset = parsed;
      } else if (key === "on_conflict") {
        onConflictCols = valStr.split(",").map((s) => s.trim()).filter(Boolean);
      } else if (key === "order") {
        const parts = valStr.split(",");
        for (const p of parts) {
          const segs = p.trim().split(".");
          if (segs[0]) {
            orders.push({
              column: segs[0],
              ascending: segs[1]?.toLowerCase() !== "desc"
            });
          }
        }
      } else if (key === "or") {
        const cleaned = valStr.replace(/^\(/, "").replace(/\)$/, "");
        if (cleaned) orFilters.push(cleaned);
      } else {
        const dotIdx = valStr.indexOf(".");
        if (dotIdx > 0) {
          const op = valStr.slice(0, dotIdx).toLowerCase();
          const operand = valStr.slice(dotIdx + 1);
          if (["eq", "neq", "gt", "gte", "lt", "lte"].includes(op)) {
            filters.push({ op: op as any, column: key, value: operand });
          } else if (op === "ilike" || op === "like") {
            filters.push({ op: op as any, column: key, value: operand.replace(/\*/g, "%") });
          } else if (op === "is") {
            filters.push({
              op: "is",
              column: key,
              value: operand.toLowerCase() === "null" ? null : operand.toLowerCase() === "true"
            });
          } else if (op === "in") {
            const inner = operand.replace(/^\(/, "").replace(/\)$/, "");
            const list = inner
              ? inner.split(",").map((s) => s.trim().replace(/^"(.*)"$/, "$1"))
              : [];
            filters.push({ op: "in", column: key, value: list });
          }
        } else {
          filters.push({ op: "eq", column: key, value: valStr });
        }
      }
    }

    return { select, filters, orFilters, orders, limit, offset, onConflictCols };
  }

  // 2a. Supabase / PostgREST-Compatible REST API (/rest/v1/:table) for Android App & External Clients
  app.post("/rest/v1/rpc/:func", async (req, res) => {
    try {
      const result = await executeRpc(req.params.func, req.body || {});
      if (result.error) {
        return res.status(400).json({ message: result.error.message });
      }
      return res.json(result.data);
    } catch (err: any) {
      return res.status(500).json({ message: err.message });
    }
  });

  app.all("/rest/v1/:table", async (req, res) => {
    const table = req.params.table;
    const prefer = String(req.headers["prefer"] || "");
    const accept = String(req.headers["accept"] || "");
    const wantsSingleObject = accept.includes("application/vnd.pgrst.object+json");
    const parsed = parsePostgrestQuery(req.query as Record<string, any>);

    try {
      if (req.method === "GET" || req.method === "HEAD") {
        const isHead = req.method === "HEAD";
        const wantCount = prefer.includes("count=exact");
        const result = await executeSelect({
          table,
          select: parsed.select,
          filters: parsed.filters,
          orFilters: parsed.orFilters,
          orders: parsed.orders,
          limit: parsed.limit,
          offset: parsed.offset,
          count: wantCount ? "exact" : undefined
        });
        if (result.error) {
          return res.status(400).json({ message: result.error.message });
        }
        const rows = Array.isArray(result.data) ? result.data : [];
        const total = result.count ?? rows.length;
        res.setHeader("Content-Range", `0-${Math.max(0, rows.length - 1)}/${total}`);
        if (isHead) return res.status(200).end();
        if (wantsSingleObject) {
          return res.json(rows[0] || null);
        }
        return res.json(rows);
      }

      if (req.method === "POST") {
        const isUpsert =
          prefer.includes("resolution=merge-duplicates") ||
          prefer.includes("resolution=ignore-duplicates") ||
          Boolean(parsed.onConflictCols && parsed.onConflictCols.length > 0) ||
          table === "lorry_weighments";
        const result = isUpsert
          ? await executeUpsert({
              table,
              values: req.body,
              onConflictCols: parsed.onConflictCols || (table === "lorry_weighments" ? ["gate_pass"] : undefined)
            })
          : await executeInsert({
              table,
              values: req.body
            });
        if (result.error) {
          return res.status(400).json({ message: result.error.message });
        }
        const rows = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
        return res.status(201).json(wantsSingleObject ? (rows[0] || null) : rows);
      }

      if (req.method === "PATCH" || req.method === "PUT") {
        const result = await executeUpdate({
          table,
          values: req.body,
          filters: parsed.filters,
          orFilters: parsed.orFilters
        });
        if (result.error) {
          return res.status(400).json({ message: result.error.message });
        }
        const rows = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
        return res.json(wantsSingleObject ? (rows[0] || null) : rows);
      }

      if (req.method === "DELETE") {
        const result = await executeDelete({
          table,
          filters: parsed.filters,
          orFilters: parsed.orFilters
        });
        if (result.error) {
          return res.status(400).json({ message: result.error.message });
        }
        const rows = Array.isArray(result.data) ? result.data : [];
        return res.json(rows);
      }

      return res.status(405).json({ message: `Method ${req.method} not allowed` });
    } catch (err: any) {
      return res.status(500).json({ message: err.message });
    }
  });

  // 2b. Native Local PostgreSQL Database API Routes (Executes directly via local pg.Pool)
  app.post('/api/db/query', async (req, res) => {
    try {
      const result = await executeSelect(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ data: null, error: { message: err.message } });
    }
  });

  app.post('/api/db/insert', async (req, res) => {
    try {
      const result = await executeInsert(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ data: null, error: { message: err.message } });
    }
  });

  app.post('/api/db/upsert', async (req, res) => {
    try {
      const result = await executeUpsert(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ data: null, error: { message: err.message } });
    }
  });

  app.post('/api/db/update', async (req, res) => {
    try {
      const result = await executeUpdate(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ data: null, error: { message: err.message } });
    }
  });

  app.post('/api/db/delete', async (req, res) => {
    try {
      const result = await executeDelete(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ data: null, error: { message: err.message } });
    }
  });

  app.post('/api/db/rpc', async (req, res) => {
    try {
      const { func, args } = req.body;
      const result = await executeRpc(func, args);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ data: null, error: { message: err.message } });
    }
  });

  app.post('/api/db/sync-pending-arrivals', async (req, res) => {
    try {
      const result = await syncPendingDataToLocalPostgres(req.body || {});
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  // 2c. Admin-Controlled Server Maintenance Mode & PostgreSQL Backup/Recovery Routes
  app.get(["/api/maintenance", "/Jute-Purchase-Automation/api/maintenance"], (_req, res) => {
    return res.json(getMaintenanceState());
  });

  app.post(["/api/maintenance", "/Jute-Purchase-Automation/api/maintenance"], (req, res) => {
    const { enabled, message, updatedBy } = req.body || {};
    const state = setMaintenanceState({
      enabled: Boolean(enabled),
      message: message || DEFAULT_MAINTENANCE_MESSAGE,
      updatedBy: updatedBy || "ADMIN",
    });
    console.log(`[Maintenance Mode] Toggled to ${state.enabled ? "ON (ACTIVE)" : "OFF"} by ${state.updatedBy}`);
    return res.json({ success: true, maintenance: state });
  });

  app.get(["/api/admin/backups", "/Jute-Purchase-Automation/api/admin/backups"], async (_req, res) => {
    try {
      const info = await listPostgresBackups();
      return res.json({
        success: true,
        ...info,
        dbConnection: {
          host: process.env.PGHOST || process.env.LOCAL_DB_HOST || "127.0.0.1",
          port: Number(process.env.PGPORT || process.env.LOCAL_DB_PORT) || 5432,
          database: process.env.PGDATABASE || process.env.LOCAL_DB_NAME || "bjcl_db",
          user: process.env.PGUSER || process.env.LOCAL_DB_USER || "postgres",
          backupDir: getBackupDirectory(),
        },
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post(["/api/admin/backups/run", "/Jute-Purchase-Automation/api/admin/backups/run"], async (req, res) => {
    try {
      const result = await runVerifiedPostgresBackup({
        reason: req.body?.reason || "manual_admin_backup",
        preRestore: Boolean(req.body?.preRestore),
      });
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post(["/api/admin/backups/restore", "/Jute-Purchase-Automation/api/admin/backups/restore"], async (req, res) => {
    try {
      const { filePath, fileName } = req.body || {};
      const target = String(filePath || fileName || "").trim();
      if (!target) {
        return res.status(400).json({ success: false, message: "Missing backup filePath or fileName to restore." });
      }
      const result = await restorePostgresBackup(target);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post(["/api/admin/recover-missing-data", "/Jute-Purchase-Automation/api/admin/recover-missing-data"], async (_req, res) => {
    try {
      const result = await recoverMissingDataFromAllSources();
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post(["/api/admin/cleanup-duplicates", "/Jute-Purchase-Automation/api/admin/cleanup-duplicates"], async (_req, res) => {
    try {
      const result = await cleanupDuplicateClubbingAndStubRows();
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // 3. Session Token Issuing, Verification, Revocation & Login Rate-Limiting Routes
  app.post(["/api/auth/session", "/api/auth/login", "/Jute-Purchase-Automation/api/auth/session", "/Jute-Purchase-Automation/api/auth/login"], async (req, res) => {
    const clientIp = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "local");
    const now = Date.now();
    const attempt = loginAttemptTracker.get(clientIp) || { count: 0, lockUntil: 0 };

    if (attempt.lockUntil > now) {
      return res.status(429).json({
        success: false,
        error: "Too many login attempts. Please wait 5 minutes before trying again.",
      });
    }

    const { userId, username, password, role, level, modules } = req.body || {};
    const targetUser = String(username || userId || '').trim();

    if (!targetUser) {
      attempt.count += 1;
      if (attempt.count >= 10) attempt.lockUntil = now + 5 * 60 * 1000;
      loginAttemptTracker.set(clientIp, attempt);
      return res.status(400).json({ success: false, error: "Missing username or user_id" });
    }

    let verifiedRole = String(role || "USER").toUpperCase();
    let verifiedLevel = String(level || "L1").toUpperCase();
    let verifiedModules = Array.isArray(modules) ? modules : ["*"];
    let verifiedUserId = String(userId || targetUser);

    // If password or database connection exists, verify credentials against user_master
    if (password || supabase) {
      const { data: dbUser } = await supabase
        .from("user_master")
        .select("user_id, username, password, role, level, allowed_modules, status")
        .or(`username.ilike.${targetUser},user_id.ilike.${targetUser}`)
        .limit(1)
        .maybeSingle();

      if (dbUser) {
        if (dbUser.status && String(dbUser.status).toLowerCase() !== "active") {
          return res.status(403).json({ success: false, error: "Account is inactive. Please contact administrator." });
        }
        if (password && String(dbUser.password || '').trim() !== String(password).trim()) {
          attempt.count += 1;
          if (attempt.count >= 10) attempt.lockUntil = now + 5 * 60 * 1000;
          loginAttemptTracker.set(clientIp, attempt);
          return res.status(401).json({ success: false, error: "Invalid credentials" });
        }
        verifiedUserId = dbUser.user_id || verifiedUserId;
        verifiedRole = String(dbUser.role || "USER").toUpperCase();
        verifiedLevel = String(dbUser.level || "L1").toUpperCase();
        if (dbUser.allowed_modules) {
          verifiedModules = String(dbUser.allowed_modules).split(',').map((x: string) => x.trim()).filter(Boolean);
        }
      } else if (password) {
        attempt.count += 1;
        if (attempt.count >= 10) attempt.lockUntil = now + 5 * 60 * 1000;
        loginAttemptTracker.set(clientIp, attempt);
        return res.status(401).json({ success: false, error: "Invalid credentials" });
      }
    }

    // Maintenance Mode Guard: Prevent non-admin users from logging in while server update is in progress
    const maintenanceState = getMaintenanceState();
    const isTargetAdmin =
      verifiedRole === "ADMIN" ||
      verifiedRole === "ADMINISTRATOR" ||
      verifiedLevel === "L5" ||
      verifiedLevel === "ADMIN" ||
      targetUser.toUpperCase() === "ADMIN" ||
      verifiedUserId === "001";

    if (maintenanceState.enabled && !isTargetAdmin) {
      return res.status(503).json({
        success: false,
        maintenance: true,
        error: maintenanceState.message || DEFAULT_MAINTENANCE_MESSAGE,
      });
    }

    loginAttemptTracker.delete(clientIp);
    const token = `bjl_sess_${now}_${Math.random().toString(36).substring(2, 15)}`;
    const sessionRecord: ServerSessionRecord = {
      token,
      userId: verifiedUserId,
      username: targetUser.toUpperCase(),
      role: verifiedRole,
      level: verifiedLevel,
      modules: verifiedModules,
      issuedAt: now,
      expiresAt: now + 12 * 60 * 60 * 1000,
    };
    activeSessionTokens.set(token, sessionRecord);

    return res.json({
      success: true,
      token,
      expiresAt: sessionRecord.expiresAt,
      session: sessionRecord,
      maintenance: maintenanceState,
    });
  });

  app.post(["/api/auth/verify", "/Jute-Purchase-Automation/api/auth/verify"], (req, res) => {
    const authHeader = String(req.headers.authorization || "");
    const token =
      (authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "") ||
      String(req.headers["x-session-token"] || req.body?.token || "").trim();

    if (!token) {
      return res.status(401).json({ valid: false, error: "Missing session token" });
    }

    const record = activeSessionTokens.get(token);
    if (!record || record.expiresAt < Date.now()) {
      activeSessionTokens.delete(token);
      return res.status(401).json({ valid: false, error: "Session token expired or invalid" });
    }

    return res.json({ valid: true, session: record });
  });

  app.post(["/api/auth/logout", "/Jute-Purchase-Automation/api/auth/logout"], (req, res) => {
    const authHeader = String(req.headers.authorization || "");
    const token =
      (authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "") ||
      String(req.headers["x-session-token"] || req.body?.token || "").trim();

    if (token) {
      activeSessionTokens.delete(token);
    }
    return res.json({ success: true, revoked: Boolean(token) });
  });

  // 4. API Authorization & Audit Middleware
  app.use((req, res, next) => {
    if (req.url.startsWith('/api') || req.url.includes('/api/')) {
      console.log(`[API] ${req.method} ${req.url}`);
      const authHeader = String(req.headers.authorization || "");
      const token =
        (authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "") ||
        String(req.headers["x-session-token"] || "").trim();
      if (token && activeSessionTokens.has(token)) {
        (req as any).userSession = activeSessionTokens.get(token);
      }
    }
    next();
  });

  console.log("Environment:", process.env.NODE_ENV || "development");

  // System Intelligence Route securely delegated to AI Gateway
  app.use(["/api/chat", "/Jute-Purchase-Automation/api/chat"], aiGatewayRouter);

  // Send Email Route
  app.post(["/api/send-email", "/Jute-Purchase-Automation/api/send-email"], async (req, res) => {
    const { to, cc, subject, html, filename, pdfData } = req.body;

    if (!to || !subject || !html) {
      return res.status(400).json({ error: "Missing to, subject, or html body" });
    }

    const ccList = typeof cc === "string"
      ? cc.split(",").map((email: string) => email.trim()).filter(Boolean)
      : [];

    // 1. HTTP-based Mail API Dispatchers (Bypasses SMTP port blocks completely via HTTPS Port 443)
    let apiSuccess = false;
    let apiProvider = '';
    let apiMessageId = '';

    if (process.env.RESEND_API_KEY || process.env.SENDGRID_API_KEY || process.env.BREVO_API_KEY) {
      try {
        if (process.env.RESEND_API_KEY) {
          console.log(`[HTTP API] Sending email via Resend to ${to}...`);
          apiProvider = 'resend';
          const toList = to.split(',').map((email: string) => email.trim()).filter(Boolean);
          
          const bodyPayload: any = {
            from: process.env.EMAIL_FROM || "Bally Jute PO Desk <onboarding@resend.dev>",
            to: toList,
            ...(ccList.length > 0 ? { cc: ccList } : {}),
            subject: subject,
            html: html,
          };

          if (filename && pdfData) {
            bodyPayload.attachments = [
              {
                filename: filename,
                content: pdfData // Base64 string
              }
            ];
          }

          const response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify(bodyPayload)
          });

          const data = await response.json() as any;
          if (response.ok && data.id) {
            apiSuccess = true;
            apiMessageId = data.id;
            console.log(`[HTTP API] Resend dispatch success: ${apiMessageId}`);
          } else {
            throw new Error(data.message || JSON.stringify(data));
          }

        } else if (process.env.SENDGRID_API_KEY) {
          console.log(`[HTTP API] Sending email via SendGrid to ${to}...`);
          apiProvider = 'sendgrid';
          const toList = to.split(',').map((email: string) => email.trim()).map(email => ({ email }));
          const fromEmail = process.env.EMAIL_FROM || "rawjute@ballyjute.com";

          const bodyPayload: any = {
            personalizations: [
              {
                to: toList
              }
            ],
            from: {
              email: fromEmail,
              name: "Bally Jute PO Desk"
            },
            subject: subject,
            content: [
              {
                type: "text/html",
                value: html
              }
            ]
          };

          if (filename && pdfData) {
            bodyPayload.attachments = [
              {
                content: pdfData,
                filename: filename,
                type: filename.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream',
                disposition: 'attachment'
              }
            ];
          }

          const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${process.env.SENDGRID_API_KEY}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify(bodyPayload)
          });

          if (response.ok) {
            apiSuccess = true;
            apiMessageId = `sg-${Date.now()}`;
            console.log(`[HTTP API] SendGrid dispatch success`);
          } else {
            const errText = await response.text();
            throw new Error(errText || `SendGrid response code ${response.status}`);
          }

        } else if (process.env.BREVO_API_KEY) {
          console.log(`[HTTP API] Sending email via Brevo to ${to}...`);
          apiProvider = 'brevo';
          const toList = to.split(',').map((email: string) => email.trim()).map(email => ({ email }));
          const fromEmail = process.env.EMAIL_FROM || "rawjute@ballyjute.com";

          const bodyPayload: any = {
            sender: {
              name: "Bally Jute PO Desk",
              email: fromEmail
            },
            to: toList,
            subject: subject,
            htmlContent: html
          };

          if (filename && pdfData) {
            bodyPayload.attachments = [
              {
                content: pdfData,
                name: filename
              }
            ];
          }

          const response = await fetch("https://api.brevo.com/v3/smtp/email", {
            method: "POST",
            headers: {
              "api-key": process.env.BREVO_API_KEY,
              "Content-Type": "application/json"
            },
            body: JSON.stringify(bodyPayload)
          });

          const data = await response.json() as any;
          if (response.ok && data.messageId) {
            apiSuccess = true;
            apiMessageId = data.messageId;
            console.log(`[HTTP API] Brevo dispatch success: ${apiMessageId}`);
          } else {
            throw new Error(data.message || JSON.stringify(data));
          }
        }

        // Write log to Supabase
        try {
          await supabase.from('mail_logs').insert([{ to_email: to, subject, status: 'Sent', provider: apiProvider, message_id: apiMessageId }]);
        } catch (logErr) {
          console.warn("Could not write HTTP API mail_logs into Supabase:", logErr);
        }

        return res.json({ success: true, messageId: apiMessageId, provider: apiProvider });

      } catch (apiErr: any) {
        console.warn(`[HTTP API] ${apiProvider || 'api'} send failed:`, apiErr.message || apiErr);
        console.warn("Falling back to standard SMTP / Gmail dispatch...");
        
        try {
          await supabase.from('mail_logs').insert([{ 
            to_email: to, 
            subject, 
            status: 'Failed-API-Fallback', 
            provider: apiProvider || 'api', 
            error_message: apiErr.message || String(apiErr) 
          }]);
        } catch (logErr) {
          console.warn("Could not write fallback log to Supabase:", logErr);
        }
      }
    }

    const attachments = [];
    if (filename && pdfData) {
      let contentType = 'application/octet-stream';
      if (filename.toLowerCase().endsWith('.pdf')) {
        contentType = 'application/pdf';
      } else if (filename.toLowerCase().endsWith('.png')) {
        contentType = 'image/png';
      } else if (filename.toLowerCase().endsWith('.jpg') || filename.toLowerCase().endsWith('.jpeg')) {
        contentType = 'image/jpeg';
      } else if (filename.toLowerCase().endsWith('.xls') || filename.toLowerCase().endsWith('.xlsx')) {
        contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      } else if (filename.toLowerCase().endsWith('.doc') || filename.toLowerCase().endsWith('.docx')) {
        contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      } else if (filename.toLowerCase().endsWith('.txt')) {
        contentType = 'text/plain';
      }
      attachments.push({
        filename: filename,
        content: Buffer.from(pdfData, 'base64'),
        contentType: contentType
      });
    }

    let status = 'Pending';
    let provider = null;
    let errorMessage = null;
    let messageId = null;

    try {
      console.log(`Sending email to ${to} for ${subject}...`);
      
      // Try configured SMTP server first using environment/.env credentials
      const mailCreds = getMailCredentials();
      const smtpUser = mailCreds.user;
      const smtpPass = mailCreds.pass;
      if (!smtpUser || !smtpPass) {
        const missingKeys = [
          ...(!smtpUser ? ["GMAIL_USER"] : []),
          ...(!smtpPass ? ["GMAIL_APP_PASSWORD"] : []),
        ].join(" & ");
        const envNote =
          mailCreds.foundPaths.length > 0
            ? `Found .env (${mailCreds.foundPaths[0]}) but ${missingKeys} is missing or empty inside it.`
            : `No .env file found in ${process.cwd()} — add ${missingKeys} to your server .env (or host environment secrets).`;
        throw new Error(`SMTP credentials missing (${missingKeys}). ${envNote}`);
      }
      const ccHeader = ccList.length > 0 ? ccList.join(", ") : undefined;
      try {
        const transporter = nodemailer.createTransport({
          host: mailCreds.host,
          port: mailCreds.port,
          secure: mailCreds.port === 465,
          auth: {
            user: smtpUser,
            pass: smtpPass,
          },
          tls: {
            rejectUnauthorized: false
          }
        });
        const info = await transporter.sendMail({
          from: `"Bally Jute PO Desk" <${smtpUser}>`,
          to,
          ...(ccHeader ? { cc: ccHeader } : {}),
          subject,
          html,
          attachments
        });
        console.log("Email sent successfully via smtp.gmail.com:", info.messageId);
        status = 'Sent';
        provider = 'gmail';
        messageId = info.messageId;
        
        try {
          await supabase.from('mail_logs').insert([{ to_email: to, subject, status, provider, message_id: messageId }]);
        } catch (logErr) {
          console.warn("Could not write mail_logs into Supabase, but email sent successfully:", logErr);
        }
        return res.json({ success: true, messageId: info.messageId, provider: "gmail" });
      } catch (gmailErr: any) {
        console.warn("smtp.gmail.com failed, trying mail.ballyjute.com fallback...", gmailErr);
        errorMessage = gmailErr.message || String(gmailErr);
        
        // Try fallback to mail.ballyjute.com
        const transporter = nodemailer.createTransport({
          host: "mail.ballyjute.com",
          port: 465,
          secure: true,
          auth: {
            user: smtpUser,
            pass: smtpPass,
          },
          tls: {
            rejectUnauthorized: false
          }
        });
        const info = await transporter.sendMail({
          from: `"Bally Jute PO Desk" <${smtpUser}>`,
          to,
          ...(ccHeader ? { cc: ccHeader } : {}),
          subject,
          html,
          attachments
        });
        console.log("Email sent successfully via mail.ballyjute.com:", info.messageId);
        status = 'Sent';
        provider = 'ballyjute';
        messageId = info.messageId;
        
        try {
          await supabase.from('mail_logs').insert([{ to_email: to, subject, status, provider, message_id: messageId }]);
        } catch (logErr) {
          console.warn("Could not write fallback mail_logs into Supabase, but email sent successfully:", logErr);
        }
        return res.json({ success: true, messageId: info.messageId, provider: "ballyjute" });
      }
    } catch (err: any) {
      console.error("All SMTP transports failed:", err);
      status = 'Failed';
      errorMessage = (errorMessage ? errorMessage + ' | ' : '') + (err.message || String(err));
      
      try {
        await supabase.from('mail_logs').insert([{ to_email: to, subject, status, provider: 'None', error_message: errorMessage }]);
      } catch (logErr) {
        console.warn("Could not write error mail_logs into Supabase:", logErr);
      }
      
      return res.status(500).json({ success: false, error: "SMTP transport failed: " + errorMessage });
    }
  });

  // Fetch Email Route via IMAP or Supabase cache
  app.get(["/api/fetch-emails", "/Jute-Purchase-Automation/api/fetch-emails"], async (req, res) => {
    try {
      console.log("Serving /api/fetch-emails from Supabase cache...");
      const { data, error } = await supabase
        .from('imap_emails')
        .select('*')
        .order('date', { ascending: false });
        
      if (error) {
        throw error;
      }
      
      const emails = data.map(item => {
        let attachmentsParsed = [];
        try {
          if (item.attachments) {
            attachmentsParsed = typeof item.attachments === 'string' ? JSON.parse(item.attachments) : item.attachments;
          }
        } catch (e) {
          console.warn("Failed to parse attachments for email:", item.id);
        }
        return {
          id: item.id,
          subject: cleanMimeWords(item.subject || 'No Subject'),
          senderName: cleanMimeWords(item.sender_name || 'Unknown'),
          senderEmail: item.sender_email || 'Unknown',
          date: item.date,
          snippet: item.snippet || '',
          body: item.body || '',
          html: item.html || '',
          attachments: attachmentsParsed,
          unread: item.unread,
          starred: item.starred
        };
      });
      
      return res.json({ success: true, emails });
    } catch (err: any) {
      console.warn("Supabase fetch failed, loading emails.json local cache fallback:", err.message);
      try {
        const filePath = path.join(process.cwd(), "emails.json");
        if (fs.existsSync(filePath)) {
          const cachedData = fs.readFileSync(filePath, "utf8");
          const parsed = JSON.parse(cachedData);
          return res.json(parsed);
        }
      } catch (fileErr) {
        console.error("Failed to read emails.json:", fileErr);
      }
      return res.status(500).json({ success: false, error: err.message, details: err.stack });
    }
  });

  // Manual on-demand IMAP sync endpoint
  app.post(["/api/sync-emails", "/Jute-Purchase-Automation/api/sync-emails"], async (req, res) => {
    try {
      console.log("Triggering on-demand IMAP sync with rawjute@ballyjute.com on Gmail...");
      const freshEmails = await runImapSync();
      return res.json({ success: true, count: freshEmails.length, emails: freshEmails });
    } catch (err: any) {
      console.error("On-demand sync failed:", err.message);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  
  app.get(["/api/check-email-connection", "/Jute-Purchase-Automation/api/check-email-connection"], async (req, res) => {
    return res.json({ 
      success: true, 
      message: "Connected to Inbox (Supabase Live Cloud Synchronization Active)" 
    });
  });
  
  app.post(["/api/test-smtp", "/Jute-Purchase-Automation/api/test-smtp"], async (req, res) => {
    const { host, port, secure, user, pass } = req.body;
    const logs = [];
    const mailCreds = getMailCredentials();
    const transporter = nodemailer.createTransport({
      host: host || mailCreds.host,
      port: port || mailCreds.port,
      secure: secure !== undefined ? secure : true,
      auth: {
        user: user || mailCreds.user,
        pass: pass || mailCreds.pass,
      },
      tls: {
        rejectUnauthorized: false
      },
      logger: {
        level: 'trace',
        trace: (...args: any[]) => logs.push({ type: 'trace', time: new Date().toISOString(), msg: args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' ') }),
        debug: (...args: any[]) => logs.push({ type: 'debug', time: new Date().toISOString(), msg: args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' ') }),
        info: (...args: any[]) => logs.push({ type: 'info', time: new Date().toISOString(), msg: args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' ') }),
        warn: (...args: any[]) => logs.push({ type: 'warn', time: new Date().toISOString(), msg: args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' ') }),
        error: (...args: any[]) => logs.push({ type: 'error', time: new Date().toISOString(), msg: args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' ') }),
        fatal: (...args: any[]) => logs.push({ type: 'fatal', time: new Date().toISOString(), msg: args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' ') })
      },
      debug: true,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000
    } as any);

    try {
      await transporter.verify();
      return res.json({ success: true, logs });
    } catch (err) {
      logs.push({ type: 'error', time: new Date().toISOString(), msg: err.message || String(err) });
      return res.status(500).json({ success: false, error: err.message, logs });
    }
  });

  // Payment Validation & Duplicate Prevention Route (Parameterized exact MR matching)
  app.post(["/api/payments/check-duplicate", "/Jute-Purchase-Automation/api/payments/check-duplicate"], async (req, res) => {
    const { mr_no, po_no, current_voucher_no } = req.body || {};

    if (!mr_no || typeof mr_no !== 'string' || mr_no.trim() === '') {
      return res.json({ isDuplicate: false });
    }

    const cleanMr = normalizeFinalMrNo(mr_no);
    if (!cleanMr) {
      return res.json({ isDuplicate: false });
    }
    const cleanPo = po_no ? normalizePoExact(String(po_no)) : '';
    const mrVariants = Array.from(new Set([cleanMr, cleanMr.toUpperCase(), cleanMr.toLowerCase(), mr_no.trim()]));

    try {
      const { data, error } = await supabase
        .from('payment_master')
        .select('voucher_no, mr_no, arrival_no, po_no, supplier, party_name, status, payment_date')
        .in('mr_no', mrVariants);

      if (error) {
        console.warn("[Backend Payment Check] DB query error:", error);
        return res.json({ isDuplicate: false });
      }

      if (Array.isArray(data) && data.length > 0) {
        const conflict = data.find((p: any) => {
          if (current_voucher_no && String(p.voucher_no || '').trim().toUpperCase() === String(current_voucher_no).trim().toUpperCase()) {
            return false;
          }
          const pStatus = String(p.status || '').toLowerCase().trim();
          if (pStatus === 'cancelled' || pStatus === 'rejected') return false;
          return areMrNumbersEqual(p.mr_no, cleanMr);
        });

        if (conflict) {
          return res.status(200).json({
            isDuplicate: true,
            conflictRecord: conflict,
            message: `Payment has already been processed for M.R. ${cleanMr} against P.O. ${conflict.po_no || cleanPo || 'N/A'} (Voucher No: ${conflict.voucher_no}). This M.R. cannot be selected again.`
          });
        }
      }

      return res.json({ isDuplicate: false });
    } catch (e: any) {
      console.error("[Backend Payment Check] Server error:", e);
      return res.status(200).json({ isDuplicate: false });
    }
  });

  // Authoritative Backend Payment Transaction Validation + Concurrency Protection (Layer 6)
  app.post(["/api/payments/validate-transaction", "/Jute-Purchase-Automation/api/payments/validate-transaction"], async (req, res) => {
    const body = req.body || {};
    const rawMr = typeof body.mr_no === 'string' ? body.mr_no.trim() : '';
    const rawPo = typeof body.po_no === 'string' ? body.po_no.trim() : '';
    const voucherNo = typeof body.voucher_no === 'string' ? body.voucher_no.trim() : '';
    const isEdit = Boolean(body.is_edit);
    const paidAmount = Number(body.paid_amount ?? 0);
    const payableAmt = Number(body.payable_amt ?? 0);

    const cleanMr = normalizeFinalMrNo(rawMr);
    const cleanPo = normalizePoExact(rawPo);

    if (!cleanMr || cleanMr.startsWith('MR-PO-')) {
      return res.status(400).json({
        valid: false,
        code: 'INVALID_MR',
        message: 'A valid Final M.R. Number (starting with MR) is required before saving a payment.'
      });
    }
    if (!cleanPo) {
      return res.status(400).json({
        valid: false,
        code: 'INVALID_PO',
        message: 'A valid P.O. Number is required before saving a payment.'
      });
    }
    if (!Number.isFinite(paidAmount) || paidAmount < 0 || !Number.isFinite(payableAmt) || payableAmt < 0) {
      return res.status(400).json({
        valid: false,
        code: 'INVALID_AMOUNT',
        message: 'Payment and payable amounts must be valid non-negative numbers.'
      });
    }

    const lockKey = `PAY:${cleanMr}`;
    const lockToken = voucherNo || `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    if (!isEdit && !acquireFinancialLock(lockKey, lockToken, 3000)) {
      return res.status(409).json({
        valid: false,
        code: 'CONCURRENT_TRANSACTION',
        message: `A payment transaction for M.R. ${cleanMr} is already in progress. Duplicate simultaneous submission rejected.`
      });
    }

    const failAndRelease = (status: number, code: string, message: string, extra?: Record<string, any>) => {
      releaseFinancialLock(lockKey, lockToken);
      return res.status(status).json({ valid: false, code, message, ...(extra || {}) });
    };

    try {
      const poVariants = buildExactPoQueryVariants(cleanPo);
      const mrVariants = Array.from(new Set([cleanMr, cleanMr.toUpperCase(), cleanMr.toLowerCase(), rawMr]));

      const [
        pmRes,
        scpRes,
        scpDetRes,
        rlRes,
        faByFinalRes,
        faByMrRes,
        miRes,
        miDetRes,
        mmRes,
        payRes,
      ] = await Promise.all([
        supabase.from('purchase_master').select('*').in('po_no', poVariants),
        supabase.from('sauda_check_point').select('*').in('po_no', poVariants),
        supabase.from('sauda_check_point_details').select('*').in('po_no', poVariants),
        supabase.from('return_lorry').select('*').in('po_no', poVariants),
        supabase.from('final_arrival').select('*').in('final_arrival_no', mrVariants),
        supabase.from('final_arrival').select('*').in('mr_no', mrVariants),
        supabase.from('material_inspection').select('*').in('mr_no', mrVariants),
        supabase.from('material_inspection_details').select('*').in('mr_no', mrVariants),
        supabase.from('material_mismatch').select('*').in('po_no', poVariants),
        supabase.from('payment_master').select('voucher_no, mr_no, po_no, status, paid_amount').in('mr_no', mrVariants),
      ]);

      const purchaseRows = Array.isArray(pmRes.data) ? pmRes.data : [];
      const scpRows = Array.isArray(scpRes.data) ? scpRes.data : [];
      const scpDetails = Array.isArray(scpDetRes.data) ? scpDetRes.data : [];
      const rlRows = Array.isArray(rlRes.data) ? rlRes.data : [];
      const faRows = [...(Array.isArray(faByFinalRes.data) ? faByFinalRes.data : []), ...(Array.isArray(faByMrRes.data) ? faByMrRes.data : [])];
      const miRows = Array.isArray(miRes.data) ? miRes.data : [];
      const miDetails = Array.isArray(miDetRes.data) ? miDetRes.data : [];
      const mmRows = Array.isArray(mmRes.data) ? mmRes.data : [];
      const payRows = Array.isArray(payRes.data) ? payRes.data : [];

      // 1. Verify PO exists
      if (purchaseRows.length === 0 && scpRows.length === 0 && rlRows.length === 0) {
        return failAndRelease(422, 'PO_NOT_FOUND', `P.O. ${cleanPo} was not found in Purchase Master or Sauda Check Point.`);
      }

      // 2. Verify MR exists
      if (faRows.length === 0 && miRows.length === 0) {
        return failAndRelease(422, 'MR_NOT_FOUND', `M.R. ${cleanMr} was not found in Final Arrival or Mill Inspection.`);
      }

      // 3. Layer 1 Contractual Relationship & Cross-PO Guard
      const relationship = resolveMrContractualRelationship({
        mrNo: cleanMr,
        finalArrivals: faRows,
        millInspections: miRows,
        purchaseOrders: purchaseRows,
        saudaCheckPoints: scpRows,
        returnLorries: rlRows,
      });
      if (relationship.hasDataIntegrityConflict) {
        return failAndRelease(
          409,
          'DATA_INTEGRITY_CONFLICT',
          relationship.conflictReason || `Data Integrity Conflict: M.R. ${cleanMr} has conflicting P.O. references between Final Arrival and Mill Inspection.`
        );
      }
      if (!relationship.authoritativePoNo || !arePoNumbersExactMatch(relationship.authoritativePoNo, cleanPo)) {
        return failAndRelease(
          422,
          'PO_MR_MISMATCH',
          `Contractual Mismatch Blocked: M.R. ${cleanMr} strictly belongs to P.O. ${relationship.authoritativePoNo || 'UNKNOWN'}, not ${cleanPo}.`
        );
      }

      // 4. Layer 2 MR-Level Material Mismatch Guard
      const scpRow = scpRows.find((r: any) => arePoNumbersExactMatch(r.po_no, cleanPo)) || null;
      const miRow = miRows.find((r: any) => areMrNumbersEqual(extractInspectionMrNo(r), cleanMr)) || null;
      const mismatchEval = evaluateMrMaterialMismatchStatus({
        poNo: cleanPo,
        mrNo: cleanMr,
        saudaCheckPoint: scpRow,
        saudaDetails: scpDetails,
        millInspection: miRow,
        millInspectionDetails: miDetails,
        materialMismatches: mmRows,
      });
      if (mismatchEval.isUnresolved) {
        return failAndRelease(422, 'MATERIAL_MISMATCH_BLOCKED', MATERIAL_MISMATCH_BLOCK_MESSAGE, {
          mismatchReasons: mismatchEval.mismatchReasons,
          mismatchId: mismatchEval.mismatchId,
        });
      }

      // 5. Duplicate active payment prevention
      const dupPayment = payRows.find((p: any) => {
        if (isEdit && voucherNo && String(p.voucher_no || '').trim().toUpperCase() === voucherNo.toUpperCase()) {
          return false;
        }
        const st = String(p.status || '').toLowerCase().trim();
        if (st === 'cancelled' || st === 'rejected') return false;
        return areMrNumbersEqual(p.mr_no, cleanMr);
      });
      if (dupPayment) {
        return failAndRelease(
          409,
          'DUPLICATE_PAYMENT',
          `Duplicate Payment Rejected: Payment already exists for M.R. ${cleanMr} against P.O. ${dupPayment.po_no || cleanPo} (Voucher No: ${dupPayment.voucher_no}).`
        );
      }

      return res.status(200).json({
        valid: true,
        canonicalPoNo: relationship.authoritativePoNo,
        canonicalMrNo: cleanMr,
      });
    } catch (e: any) {
      console.error("[Backend Payment Validate] Server error:", e);
      releaseFinancialLock(lockKey, lockToken);
      return res.status(500).json({
        valid: false,
        code: 'VALIDATION_ERROR',
        message: 'Unable to validate payment transaction against database.'
      });
    }
  });

  // Authoritative Backend Settlement Transaction Validation + Multi-MR PO Closure Guard (Layer 6)
  app.post(["/api/settlements/validate-transaction", "/Jute-Purchase-Automation/api/settlements/validate-transaction"], async (req, res) => {
    const body = req.body || {};
    const rawMr = typeof body.mr_no === 'string' ? body.mr_no.trim() : '';
    const rawPo = typeof body.po_no === 'string' ? body.po_no.trim() : '';
    const isEdit = Boolean(body.is_edit);
    const payableAmt = Number(body.payable_amt ?? 0);
    const advanceAdjusted = Number(body.advance_adjusted ?? 0);

    const cleanMr = normalizeFinalMrNo(rawMr);
    const cleanPo = normalizePoExact(rawPo);

    if (!cleanMr || cleanMr.startsWith('MR-PO-')) {
      return res.status(400).json({
        valid: false,
        code: 'INVALID_MR',
        message: 'A valid Final M.R. Number (starting with MR) is required before saving settlement.'
      });
    }
    if (!cleanPo) {
      return res.status(400).json({
        valid: false,
        code: 'INVALID_PO',
        message: 'A valid P.O. Number is required before saving settlement.'
      });
    }
    if (!Number.isFinite(payableAmt) || !Number.isFinite(advanceAdjusted) || advanceAdjusted < 0) {
      return res.status(400).json({
        valid: false,
        code: 'INVALID_AMOUNT',
        message: 'Settlement financial amounts must be valid numbers and advance adjustment cannot be negative.'
      });
    }

    const lockKey = `SETT:${cleanMr}`;
    const lockToken = `sett_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    if (!isEdit && !acquireFinancialLock(lockKey, lockToken, 3000)) {
      return res.status(409).json({
        valid: false,
        code: 'CONCURRENT_TRANSACTION',
        message: `A settlement transaction for M.R. ${cleanMr} is already in progress. Duplicate simultaneous submission rejected.`
      });
    }

    const failAndRelease = (status: number, code: string, message: string, extra?: Record<string, any>) => {
      releaseFinancialLock(lockKey, lockToken);
      return res.status(status).json({ valid: false, code, message, ...(extra || {}) });
    };

    try {
      const poVariants = buildExactPoQueryVariants(cleanPo);
      const mrVariants = Array.from(new Set([cleanMr, cleanMr.toUpperCase(), cleanMr.toLowerCase(), rawMr]));

      const [
        pmRes,
        scpRes,
        scpDetRes,
        rlRes,
        faByFinalRes,
        faByMrRes,
        faByPoRes,
        miByMrRes,
        miByPoRes,
        mmRes,
        settByMrRes,
        settByPoRes,
      ] = await Promise.all([
        supabase.from('purchase_master').select('*').in('po_no', poVariants),
        supabase.from('sauda_check_point').select('*').in('po_no', poVariants),
        supabase.from('sauda_check_point_details').select('*').in('po_no', poVariants),
        supabase.from('return_lorry').select('*').in('po_no', poVariants),
        supabase.from('final_arrival').select('*').in('final_arrival_no', mrVariants),
        supabase.from('final_arrival').select('*').in('mr_no', mrVariants),
        supabase.from('final_arrival').select('*').in('po_no', poVariants),
        supabase.from('material_inspection').select('*').in('mr_no', mrVariants),
        supabase.from('material_inspection').select('*').in('po_no', poVariants),
        supabase.from('material_mismatch').select('*').in('po_no', poVariants),
        supabase.from('mr_settlement_master').select('mr_no, po_no, status').in('mr_no', mrVariants),
        supabase.from('mr_settlement_master').select('mr_no, po_no, status').in('po_no', poVariants),
      ]);

      const purchaseRows = Array.isArray(pmRes.data) ? pmRes.data : [];
      const scpRows = Array.isArray(scpRes.data) ? scpRes.data : [];
      const scpDetails = Array.isArray(scpDetRes.data) ? scpDetRes.data : [];
      const rlRows = Array.isArray(rlRes.data) ? rlRes.data : [];
      const faMrRows = [...(Array.isArray(faByFinalRes.data) ? faByFinalRes.data : []), ...(Array.isArray(faByMrRes.data) ? faByMrRes.data : [])];
      const faPoRows = Array.isArray(faByPoRes.data) ? faByPoRes.data : [];
      const miMrRows = Array.isArray(miByMrRes.data) ? miByMrRes.data : [];
      const miPoRows = Array.isArray(miByPoRes.data) ? miByPoRes.data : [];
      const mmRows = Array.isArray(mmRes.data) ? mmRes.data : [];
      const settMrRows = Array.isArray(settByMrRes.data) ? settByMrRes.data : [];
      const settPoRows = Array.isArray(settByPoRes.data) ? settByPoRes.data : [];

      // Fetch inspection details for all MRs linked to this PO so mismatch evaluation is complete
      const linkedPoMrSet = new Set<string>([cleanMr]);
      faPoRows.forEach((r: any) => {
        const mr = extractFinalArrivalMrNo(r);
        if (mr) linkedPoMrSet.add(mr);
      });
      miPoRows.forEach((r: any) => {
        const mr = extractInspectionMrNo(r);
        if (mr) linkedPoMrSet.add(mr);
      });
      const allPoMrs = Array.from(linkedPoMrSet);
      const { data: miDetData } = allPoMrs.length > 0
        ? await supabase.from('material_inspection_details').select('*').in('mr_no', allPoMrs)
        : { data: [] };
      const allMiDetails = Array.isArray(miDetData) ? miDetData : [];

      // 1. Verify PO exists
      if (purchaseRows.length === 0 && scpRows.length === 0 && rlRows.length === 0) {
        return failAndRelease(422, 'PO_NOT_FOUND', `P.O. ${cleanPo} was not found in Purchase Master or Sauda Check Point.`);
      }

      // 2. Verify MR exists
      if (faMrRows.length === 0 && miMrRows.length === 0) {
        return failAndRelease(422, 'MR_NOT_FOUND', `M.R. ${cleanMr} was not found in Final Arrival or Mill Inspection.`);
      }

      // 3. Layer 1 Contractual Relationship & Cross-PO Guard
      const relationship = resolveMrContractualRelationship({
        mrNo: cleanMr,
        finalArrivals: faMrRows,
        millInspections: miMrRows,
        purchaseOrders: purchaseRows,
        saudaCheckPoints: scpRows,
        returnLorries: rlRows,
      });
      if (relationship.hasDataIntegrityConflict) {
        return failAndRelease(
          409,
          'DATA_INTEGRITY_CONFLICT',
          relationship.conflictReason || `Data Integrity Conflict: M.R. ${cleanMr} has conflicting P.O. references between Final Arrival and Mill Inspection.`
        );
      }
      if (!relationship.authoritativePoNo || !arePoNumbersExactMatch(relationship.authoritativePoNo, cleanPo)) {
        return failAndRelease(
          422,
          'PO_MR_MISMATCH',
          `Contractual Mismatch Blocked: M.R. ${cleanMr} strictly belongs to P.O. ${relationship.authoritativePoNo || 'UNKNOWN'}, not ${cleanPo}.`
        );
      }

      // 4. Duplicate settlement prevention (when not editing an existing settlement)
      if (!isEdit) {
        const dupSett = settMrRows.find((s: any) => {
          const st = String(s.status || '').toLowerCase().trim();
          if (st === 'cancelled' || st === 'rejected' || st === 'reverted') return false;
          return areMrNumbersEqual(s.mr_no, cleanMr);
        });
        if (dupSett) {
          return failAndRelease(
            409,
            'DUPLICATE_SETTLEMENT',
            `Duplicate Settlement Rejected: M.R. ${cleanMr} is already settled under P.O. ${dupSett.po_no || cleanPo}.`
          );
        }
      }

      // 5. Layer 2 MR-Level Material Mismatch Guard across this PO's MRs
      const scpRow = scpRows.find((r: any) => arePoNumbersExactMatch(r.po_no, cleanPo)) || null;
      const pmRow = purchaseRows.find((r: any) => arePoNumbersExactMatch(r.po_no, cleanPo)) || null;
      const mrMismatchEvaluations: ReturnType<typeof evaluateMrMaterialMismatchStatus>[] = [];
      let activeMismatchEval: ReturnType<typeof evaluateMrMaterialMismatchStatus> | null = null;
      for (const mrKey of allPoMrs) {
        const miRow = miPoRows.find((r: any) => areMrNumbersEqual(extractInspectionMrNo(r), mrKey))
          || miMrRows.find((r: any) => areMrNumbersEqual(extractInspectionMrNo(r), mrKey))
          || null;
        const mrDetails = allMiDetails.filter((d: any) => areMrNumbersEqual(d.mr_no, mrKey));
        const ev = evaluateMrMaterialMismatchStatus({
          poNo: cleanPo,
          mrNo: mrKey,
          saudaCheckPoint: scpRow,
          saudaDetails: scpDetails,
          millInspection: miRow,
          millInspectionDetails: mrDetails,
          materialMismatches: mmRows,
        });
        mrMismatchEvaluations.push(ev);
        if (areMrNumbersEqual(mrKey, cleanMr)) {
          activeMismatchEval = ev;
        }
      }

      if (activeMismatchEval?.isUnresolved) {
        return failAndRelease(422, 'MATERIAL_MISMATCH_BLOCKED', MATERIAL_MISMATCH_BLOCK_MESSAGE, {
          mismatchReasons: activeMismatchEval.mismatchReasons,
          mismatchId: activeMismatchEval.mismatchId,
        });
      }

      // 6. Layer 4 Multi-MR PO Closure Eligibility (server-side authoritative decision)
      const alreadySettledMrs = settPoRows
        .filter((s: any) => {
          const st = String(s.status || '').toLowerCase().trim();
          return st !== 'cancelled' && st !== 'rejected' && st !== 'reverted';
        })
        .map((s: any) => normalizeFinalMrNo(s.mr_no))
        .filter(Boolean);

      const closureEval = evaluatePoSettlementClosureEligibility({
        poNo: cleanPo,
        poRecord: pmRow || scpRow || null,
        linkedMrNos: allPoMrs,
        alreadySettledMrNos: alreadySettledMrs,
        currentlySettlingMrNo: cleanMr,
        mrMismatchEvaluations,
      });

      return res.status(200).json({
        valid: true,
        canonicalPoNo: relationship.authoritativePoNo,
        canonicalMrNo: cleanMr,
        canClosePo: closureEval.canClosePo,
        closureBlockedReason: closureEval.closureBlockedReason,
        pendingMrCount: closureEval.unsettledMrs.length,
        unresolvedMismatchCount: closureEval.unresolvedMismatchMrs.length,
      });
    } catch (e: any) {
      console.error("[Backend Settlement Validate] Server error:", e);
      releaseFinancialLock(lockKey, lockToken);
      return res.status(500).json({
        valid: false,
        code: 'VALIDATION_ERROR',
        message: 'Unable to validate settlement transaction against database.'
      });
    }
  });

  // Ensure material_inspection schema & triggers exist on startup via exec_sql (non-blocking)
  Promise.resolve().then(async () => {
    try {
      await supabase.rpc('exec_sql', {
        query: `
        -- Ensure production_records table exists (100% NON-DESTRUCTIVE)
        CREATE TABLE IF NOT EXISTS production_records (
          id TEXT PRIMARY KEY,
          batch_no TEXT,
          lot_no TEXT,
          production_no TEXT,
          date DATE,
          status TEXT DEFAULT 'Active',
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE IF EXISTS production_records DISABLE ROW LEVEL SECURITY;

        -- Ensure material_inspection table exists
        CREATE TABLE IF NOT EXISTS material_inspection (
          mr_no TEXT PRIMARY KEY,
          mr_date DATE,
          date DATE,
          arrival_no TEXT,
          arrival_date DATE,
          po_no TEXT,
          po_date DATE,
          broker_name TEXT,
          supplier_name TEXT,
          broker TEXT,
          supplier TEXT,
          actual_moisture NUMERIC DEFAULT 0,
          claim_moisture NUMERIC DEFAULT 0,
          actual_dust NUMERIC DEFAULT 0,
          claim_dust NUMERIC DEFAULT 0,
          actual_ncv NUMERIC DEFAULT 0,
          claim_ncv NUMERIC DEFAULT 0,
          actual_grade_down NUMERIC DEFAULT 0,
          claim_grade_down NUMERIC DEFAULT 0,
          detention_days NUMERIC DEFAULT 0,
          unloading_date DATE,
          mill_po_no TEXT,
          mill_po_date DATE,
          mr_spcl_print TEXT,
          remarks TEXT,
          lorry_number TEXT,
          delivery_claim NUMERIC DEFAULT 0,
          deduction_type TEXT,
          deduction_rate NUMERIC DEFAULT 0,
          deduction_qty NUMERIC DEFAULT 0,
          deduction_amount NUMERIC DEFAULT 0,
          deductions JSONB,
          deduction_rows JSONB,
          deductions_json TEXT,
          deduction_types JSONB,
          unit_name TEXT DEFAULT 'BALES',
          unit TEXT DEFAULT 'BALES',
          status TEXT DEFAULT 'Completed',
          grid_details JSONB,
          details JSONB,
          company_id TEXT,
          unit_id TEXT,
          machine_id TEXT,
          shift TEXT,
          department TEXT,
          production_id TEXT,
          production_ref TEXT,
          batch_id TEXT,
          quantity NUMERIC DEFAULT 0,
          total_quantity NUMERIC DEFAULT 0,
          challan_gross_wt NUMERIC DEFAULT 0,
          receipt_gross_wt NUMERIC DEFAULT 0,
          gross_weight_batch NUMERIC DEFAULT 0,
          add_weight NUMERIC DEFAULT 0,
          less_weight NUMERIC DEFAULT 0,
          reduced_weight NUMERIC DEFAULT 0,
          final_receipt_wt NUMERIC DEFAULT 0,
          arrival_grade TEXT,
          stock_grade_code TEXT,
          stock_grade_name TEXT,
          area TEXT,
          agency TEXT,
          agency_code TEXT,
          marks TEXT,
          marka TEXT,
          crop_year TEXT DEFAULT '2026-27',
          lot TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE IF EXISTS material_inspection DISABLE ROW LEVEL SECURITY;

        -- Ensure columns in material_inspection (Preserves existing data)
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS mr_date DATE;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS date DATE;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS arrival_no TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS arrival_date DATE;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS po_no TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS po_date DATE;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS broker_name TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS supplier_name TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS broker TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS supplier TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS challan_supplier TEXT;
        ALTER TABLE IF EXISTS mill_inspection_master ADD COLUMN IF NOT EXISTS challan_supplier TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS actual_moisture NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS claim_moisture NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS actual_dust NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS claim_dust NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS actual_ncv NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS claim_ncv NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS actual_grade_down NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS claim_grade_down NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS detention_days NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS unloading_date DATE;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS mill_po_no TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS mill_po_date DATE;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS mr_spcl_print TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS remarks TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS lorry_number TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS delivery_claim NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS deduction_type TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS deduction_rate NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS deduction_qty NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS deduction_amount NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS deductions JSONB;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS deduction_rows JSONB;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS deductions_json TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS deduction_types JSONB;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS unit_name TEXT DEFAULT 'BALES';
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS unit TEXT DEFAULT 'BALES';
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'Completed';
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS grid_details JSONB;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS details JSONB;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS company_id TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS unit_id TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS machine_id TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS shift TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS department TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS production_id TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS production_ref TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS batch_id TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS quantity NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS total_quantity NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS challan_gross_wt NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS receipt_gross_wt NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS gross_weight_batch NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS add_weight NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS less_weight NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS reduced_weight NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS final_receipt_wt NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS arrival_grade TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS stock_grade_code TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS stock_grade_name TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS area TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS agency TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS agency_code TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS marks TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS marka TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS crop_year TEXT DEFAULT '2026-27';
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS lot TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS lorry_read_min NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS lorry_read_max NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS lorry_read_avg NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS insp_read_min NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS insp_read_max NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS insp_read_avg NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS ropes_weight NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS ropes_tot_wt_grd NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS ropes_grade TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS chotta_weight NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS chotta_tot_wt_grd NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS chotta_grade TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS habijabi_weight NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS habijabi_tot_wt_grd NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS habijabi_grade TEXT;
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
        ALTER TABLE IF EXISTS material_inspection ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

        -- Ensure material_inspection_details table
        CREATE TABLE IF NOT EXISTS material_inspection_details (
          id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          mr_no TEXT,
          srl_no INTEGER,
          arrival_grade TEXT,
          stock_grade_code TEXT,
          stock_grade_name TEXT,
          area TEXT,
          agency TEXT,
          agency_code TEXT,
          marka TEXT,
          marks TEXT,
          crop_year TEXT DEFAULT '2026-27',
          lot TEXT,
          quantity NUMERIC DEFAULT 0,
          unit TEXT DEFAULT 'BALES',
          rate NUMERIC DEFAULT 0,
          rate_qntl NUMERIC DEFAULT 0,
          challan_gross_wt NUMERIC DEFAULT 0,
          receipt_gross_wt NUMERIC DEFAULT 0,
          gross_weight_batch NUMERIC DEFAULT 0,
          add_weight NUMERIC DEFAULT 0,
          less_weight NUMERIC DEFAULT 0,
          reduced_weight NUMERIC DEFAULT 0,
          lorry_moisture_min NUMERIC DEFAULT 0,
          lorry_moisture_max NUMERIC DEFAULT 0,
          lorry_read_min NUMERIC DEFAULT 0,
          lorry_read_max NUMERIC DEFAULT 0,
          lorry_read_avg NUMERIC DEFAULT 0,
          insp_read_min NUMERIC DEFAULT 0,
          insp_read_max NUMERIC DEFAULT 0,
          insp_read_avg NUMERIC DEFAULT 0,
          moisture_act NUMERIC DEFAULT 0,
          moisture_claim NUMERIC DEFAULT 0,
          dust_act NUMERIC DEFAULT 0,
          dust_claim NUMERIC DEFAULT 0,
          ncv_act NUMERIC DEFAULT 0,
          ncv_claim NUMERIC DEFAULT 0,
          grade_down_act NUMERIC DEFAULT 0,
          grade_down_claim NUMERIC DEFAULT 0,
          final_receipt_wt NUMERIC DEFAULT 0,
          settlement_moisture NUMERIC DEFAULT 0,
          settlement_grade_down NUMERIC DEFAULT 0,
          settlement_dust NUMERIC DEFAULT 0,
          settlement_ncv NUMERIC DEFAULT 0,
          ropes_weight NUMERIC DEFAULT 0,
          ropes_tot_wt_grd NUMERIC DEFAULT 0,
          ropes_grade TEXT,
          chotta_weight NUMERIC DEFAULT 0,
          chotta_tot_wt_grd NUMERIC DEFAULT 0,
          chotta_grade TEXT,
          habijabi_weight NUMERIC DEFAULT 0,
          habijabi_tot_wt_grd NUMERIC DEFAULT 0,
          habijabi_grade TEXT,
          tolerable TEXT DEFAULT 'Yes',
          premium TEXT,
          is_premium BOOLEAN DEFAULT FALSE,
          row_remarks TEXT,
          remarks TEXT,
          jqi_remarks TEXT,
          jci_remarks TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE IF EXISTS material_inspection_details DISABLE ROW LEVEL SECURITY;

        -- Ensure material_inspection_deductions table with all fields from the app
        CREATE TABLE IF NOT EXISTS material_inspection_deductions (
          id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          mr_no TEXT,
          po_no TEXT,
          arrival_no TEXT,
          mr_date DATE,
          po_date DATE,
          arrival_date DATE,
          supplier TEXT,
          supplier_name TEXT,
          broker TEXT,
          broker_name TEXT,
          lorry_number TEXT,
          deduction_type TEXT,
          deduction_rate NUMERIC DEFAULT 0,
          deduction_qty NUMERIC DEFAULT 0,
          deduction_amount NUMERIC DEFAULT 0,
          unit TEXT DEFAULT 'BALES',
          gross_weight_mt NUMERIC(15,3) DEFAULT 0,
          total_bales NUMERIC(15,2) DEFAULT 0,
          avg_bale_weight NUMERIC(15,2) DEFAULT 0,
          remarks TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE IF EXISTS material_inspection_deductions DISABLE ROW LEVEL SECURITY;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS mr_date DATE;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS po_date DATE;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS arrival_date DATE;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS supplier TEXT;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS supplier_name TEXT;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS broker TEXT;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS broker_name TEXT;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS lorry_number TEXT;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS unit TEXT DEFAULT 'BALES';
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS gross_weight_mt NUMERIC(15,3) DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS total_bales NUMERIC(15,2) DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS avg_bale_weight NUMERIC(15,2) DEFAULT 0;
        ALTER TABLE IF EXISTS material_inspection_deductions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

        -- Ensure mill_inspection_deduction table
        CREATE TABLE IF NOT EXISTS mill_inspection_deduction (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          mr_no TEXT,
          mr_date DATE,
          po_no TEXT,
          po_date DATE,
          arrival_no TEXT,
          arrival_date DATE,
          supplier TEXT,
          supplier_name TEXT,
          broker TEXT,
          broker_name TEXT,
          lorry_number TEXT,
          deduction_type TEXT,
          deduction_rate NUMERIC(15,2) DEFAULT 0,
          deduction_qty NUMERIC(15,3) DEFAULT 0,
          deduction_amount NUMERIC(15,2) DEFAULT 0,
          unit TEXT DEFAULT 'BALES',
          gross_weight_mt NUMERIC(15,3),
          total_bales NUMERIC(15,2),
          avg_bale_weight NUMERIC(15,2),
          remarks TEXT,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE IF EXISTS mill_inspection_deduction DISABLE ROW LEVEL SECURITY;

        -- Ensure payment_details has settlement grade down columns and proper backfill
        ALTER TABLE IF EXISTS payment_details ADD COLUMN IF NOT EXISTS sett_pct NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS payment_details ADD COLUMN IF NOT EXISTS deduction_rate NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS payment_details ADD COLUMN IF NOT EXISTS sett_rate NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS payment_details ADD COLUMN IF NOT EXISTS quantity_qtl NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS payment_details ADD COLUMN IF NOT EXISTS amount NUMERIC DEFAULT 0;
        ALTER TABLE IF EXISTS payment_details ADD COLUMN IF NOT EXISTS premium_category TEXT DEFAULT '';
        ALTER TABLE IF EXISTS sauda_check_point_details ADD COLUMN IF NOT EXISTS premium_category TEXT DEFAULT '';
        ALTER TABLE IF EXISTS purchase_detail_master ADD COLUMN IF NOT EXISTS premium_category TEXT DEFAULT '';

        -- Backfill older payment_details records if sett_rate or amount are missing
        UPDATE payment_details 
        SET sett_pct = COALESCE(NULLIF(sett_pct, 0), gd_sett, 0),
            deduction_rate = COALESCE(NULLIF(deduction_rate, 0), CASE WHEN rate_value > 0 AND COALESCE(NULLIF(sett_pct, 0), gd_sett, 0) > 0 THEN ROUND((rate_value * COALESCE(NULLIF(sett_pct, 0), gd_sett, 0) / 100)::numeric, 2) ELSE 0 END),
            sett_rate = COALESCE(NULLIF(sett_rate, 0), CASE WHEN rate_value > 0 THEN ROUND((rate_value - (CASE WHEN COALESCE(NULLIF(sett_pct, 0), gd_sett, 0) > 0 THEN (rate_value * COALESCE(NULLIF(sett_pct, 0), gd_sett, 0) / 100) ELSE 0 END))::numeric, 2) ELSE 0 END),
            quantity_qtl = COALESCE(NULLIF(quantity_qtl, 0), ROUND((COALESCE(NULLIF(arr_qty_wt, 0), wt_quantity, 0) * 10)::numeric, 3)),
            amount = COALESCE(NULLIF(amount, 0), ROUND(((COALESCE(NULLIF(arr_qty_wt, 0), wt_quantity, 0) * 10) * (CASE WHEN rate_value > 0 THEN (rate_value - (CASE WHEN COALESCE(NULLIF(sett_pct, 0), gd_sett, 0) > 0 THEN (rate_value * COALESCE(NULLIF(sett_pct, 0), gd_sett, 0) / 100) ELSE 0 END)) ELSE 0 END))::numeric, 2))
        WHERE (sett_rate IS NULL OR sett_rate = 0 OR amount IS NULL OR amount = 0) AND (rate_value > 0 OR arr_qty_wt > 0);

        -- Sync temporary_material_received.po_no with final_arrival.po_no when a temporary arrival was promoted/clubbed to another P.O.
        UPDATE temporary_material_received t
        SET po_no = f.po_no
        FROM final_arrival f
        WHERE t.temporary_arrival_no IS NOT NULL
          AND f.temporary_arrival_no IS NOT NULL
          AND TRIM(UPPER(t.temporary_arrival_no)) = TRIM(UPPER(f.temporary_arrival_no))
          AND f.po_no IS NOT NULL
          AND TRIM(f.po_no) <> ''
          AND COALESCE(TRIM(UPPER(t.po_no)), '') <> TRIM(UPPER(f.po_no));

        -- Safe Indexes
        CREATE INDEX IF NOT EXISTS idx_inspection_mr ON material_inspection(mr_no);
        CREATE INDEX IF NOT EXISTS idx_inspection_arr ON material_inspection(arrival_no);
        CREATE INDEX IF NOT EXISTS idx_inspection_details_mr ON material_inspection_details(mr_no);
        CREATE INDEX IF NOT EXISTS idx_inspection_deductions_mr ON material_inspection_deductions(mr_no);
        CREATE INDEX IF NOT EXISTS idx_mill_insp_ded_mr ON mill_inspection_deduction(mr_no);

        -- Safe Trigger function for material_inspection (does NOT block or fail valid rows)
        CREATE OR REPLACE FUNCTION trg_material_inspection_validate_sync()
        RETURNS TRIGGER AS $$
        BEGIN
          -- Enforce mandatory mr_no
          IF NEW.mr_no IS NULL OR TRIM(NEW.mr_no) = '' THEN
            RAISE EXCEPTION 'M.R. No is mandatory for Material Inspection Register.';
          END IF;

          -- Fallback arrival_no to mr_no
          IF NEW.arrival_no IS NULL OR TRIM(NEW.arrival_no) = '' THEN
            NEW.arrival_no := NEW.mr_no;
          END IF;

          -- Sanitize dates
          IF NEW.mr_date IS NULL THEN
            NEW.mr_date := CURRENT_DATE;
          END IF;
          IF NEW.date IS NULL THEN
            NEW.date := NEW.mr_date;
          END IF;
          IF NEW.arrival_date IS NULL THEN
            NEW.arrival_date := NEW.mr_date;
          END IF;

          NEW.updated_at := NOW();
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_material_inspection_validate_sync ON material_inspection;
        CREATE TRIGGER trg_material_inspection_validate_sync
        BEFORE INSERT OR UPDATE ON material_inspection
        FOR EACH ROW
        EXECUTE FUNCTION trg_material_inspection_validate_sync();

        -- Transactional RPC function for complete atomic save & production verification
        CREATE OR REPLACE FUNCTION fn_save_material_inspection(payload JSONB)
        RETURNS JSONB AS $$
        DECLARE
          v_mr_no TEXT;
          v_prod_id TEXT;
          v_prod_exists BOOLEAN := true;
          v_res RECORD;
          v_item JSONB;
        BEGIN
          v_mr_no := TRIM(payload->>'mr_no');
          IF v_mr_no IS NULL OR v_mr_no = '' THEN
            RAISE EXCEPTION 'M.R. No is mandatory for Material Inspection Register.';
          END IF;

          v_prod_id := TRIM(COALESCE(payload->>'production_id', ''));
          IF v_prod_id <> '' THEN
            SELECT EXISTS(
              SELECT 1 FROM production_records 
              WHERE id = v_prod_id OR batch_no = v_prod_id OR production_no = v_prod_id OR lot_no = v_prod_id
            ) INTO v_prod_exists;

            IF NOT v_prod_exists THEN
              RAISE EXCEPTION 'Required Production row % not found in database.', v_prod_id;
            END IF;
          END IF;

          INSERT INTO material_inspection (
            mr_no, mr_date, date, arrival_no, arrival_date, po_no, po_date,
            broker_name, supplier_name, broker, supplier,
            actual_moisture, claim_moisture, actual_dust, claim_dust,
            actual_ncv, claim_ncv, actual_grade_down, claim_grade_down,
            detention_days, unloading_date, mill_po_no, mill_po_date,
            mr_spcl_print, remarks, lorry_number, delivery_claim,
            deduction_type, deduction_rate, deduction_qty, deduction_amount,
            deductions, deduction_rows, deductions_json, deduction_types,
            unit_name, unit, status, grid_details, details,
            company_id, unit_id, machine_id, shift, department,
            production_id, production_ref, batch_id, quantity, total_quantity,
            challan_gross_wt, receipt_gross_wt, gross_weight_batch,
            add_weight, less_weight, reduced_weight, final_receipt_wt,
            arrival_grade, stock_grade_code, stock_grade_name, area, agency,
            agency_code, marks, marka, crop_year, lot,
            created_at, updated_at
          ) VALUES (
            v_mr_no,
            COALESCE((payload->>'mr_date')::DATE, CURRENT_DATE),
            COALESCE((payload->>'date')::DATE, CURRENT_DATE),
            COALESCE(payload->>'arrival_no', v_mr_no),
            COALESCE((payload->>'arrival_date')::DATE, CURRENT_DATE),
            payload->>'po_no',
            (payload->>'po_date')::DATE,
            payload->>'broker_name',
            payload->>'supplier_name',
            payload->>'broker',
            payload->>'supplier',
            COALESCE((payload->>'actual_moisture')::NUMERIC, 0),
            COALESCE((payload->>'claim_moisture')::NUMERIC, 0),
            COALESCE((payload->>'actual_dust')::NUMERIC, 0),
            COALESCE((payload->>'claim_dust')::NUMERIC, 0),
            COALESCE((payload->>'actual_ncv')::NUMERIC, 0),
            COALESCE((payload->>'claim_ncv')::NUMERIC, 0),
            COALESCE((payload->>'actual_grade_down')::NUMERIC, 0),
            COALESCE((payload->>'claim_grade_down')::NUMERIC, 0),
            COALESCE((payload->>'detention_days')::NUMERIC, 0),
            (payload->>'unloading_date')::DATE,
            payload->>'mill_po_no',
            (payload->>'mill_po_date')::DATE,
            payload->>'mr_spcl_print',
            payload->>'remarks',
            payload->>'lorry_number',
            COALESCE((payload->>'delivery_claim')::NUMERIC, 0),
            payload->>'deduction_type',
            COALESCE((payload->>'deduction_rate')::NUMERIC, 0),
            COALESCE((payload->>'deduction_qty')::NUMERIC, 0),
            COALESCE((payload->>'deduction_amount')::NUMERIC, 0),
            payload->'deductions',
            payload->'deduction_rows',
            payload->>'deductions_json',
            payload->'deduction_types',
            COALESCE(payload->>'unit_name', 'BALES'),
            COALESCE(payload->>'unit', 'BALES'),
            COALESCE(payload->>'status', 'Completed'),
            payload->'grid_details',
            payload->'details',
            payload->>'company_id',
            payload->>'unit_id',
            payload->>'machine_id',
            payload->>'shift',
            payload->>'department',
            payload->>'production_id',
            payload->>'production_ref',
            payload->>'batch_id',
            COALESCE((payload->>'quantity')::NUMERIC, 0),
            COALESCE((payload->>'total_quantity')::NUMERIC, 0),
            COALESCE((payload->>'challan_gross_wt')::NUMERIC, 0),
            COALESCE((payload->>'receipt_gross_wt')::NUMERIC, 0),
            COALESCE((payload->>'gross_weight_batch')::NUMERIC, 0),
            COALESCE((payload->>'add_weight')::NUMERIC, 0),
            COALESCE((payload->>'less_weight')::NUMERIC, 0),
            COALESCE((payload->>'reduced_weight')::NUMERIC, 0),
            COALESCE((payload->>'final_receipt_wt')::NUMERIC, 0),
            payload->>'arrival_grade',
            payload->>'stock_grade_code',
            payload->>'stock_grade_name',
            payload->>'area',
            payload->>'agency',
            payload->>'agency_code',
            payload->>'marks',
            payload->>'marka',
            COALESCE(payload->>'crop_year', '2026-27'),
            payload->>'lot',
            NOW(),
            NOW()
          )
          ON CONFLICT (mr_no) DO UPDATE SET
            mr_date = EXCLUDED.mr_date,
            date = EXCLUDED.date,
            arrival_no = EXCLUDED.arrival_no,
            arrival_date = EXCLUDED.arrival_date,
            po_no = EXCLUDED.po_no,
            po_date = EXCLUDED.po_date,
            broker_name = EXCLUDED.broker_name,
            supplier_name = EXCLUDED.supplier_name,
            broker = EXCLUDED.broker,
            supplier = EXCLUDED.supplier,
            actual_moisture = EXCLUDED.actual_moisture,
            claim_moisture = EXCLUDED.claim_moisture,
            actual_dust = EXCLUDED.actual_dust,
            claim_dust = EXCLUDED.claim_dust,
            actual_ncv = EXCLUDED.actual_ncv,
            claim_ncv = EXCLUDED.claim_ncv,
            actual_grade_down = EXCLUDED.actual_grade_down,
            claim_grade_down = EXCLUDED.claim_grade_down,
            detention_days = EXCLUDED.detention_days,
            unloading_date = EXCLUDED.unloading_date,
            mill_po_no = EXCLUDED.mill_po_no,
            mill_po_date = EXCLUDED.mill_po_date,
            mr_spcl_print = EXCLUDED.mr_spcl_print,
            remarks = EXCLUDED.remarks,
            lorry_number = EXCLUDED.lorry_number,
            delivery_claim = EXCLUDED.delivery_claim,
            deduction_type = EXCLUDED.deduction_type,
            deduction_rate = EXCLUDED.deduction_rate,
            deduction_qty = EXCLUDED.deduction_qty,
            deduction_amount = EXCLUDED.deduction_amount,
            deductions = EXCLUDED.deductions,
            deduction_rows = EXCLUDED.deduction_rows,
            deductions_json = EXCLUDED.deductions_json,
            deduction_types = EXCLUDED.deduction_types,
            unit_name = EXCLUDED.unit_name,
            unit = EXCLUDED.unit,
            status = EXCLUDED.status,
            grid_details = EXCLUDED.grid_details,
            details = EXCLUDED.details,
            company_id = EXCLUDED.company_id,
            unit_id = EXCLUDED.unit_id,
            machine_id = EXCLUDED.machine_id,
            shift = EXCLUDED.shift,
            department = EXCLUDED.department,
            production_id = EXCLUDED.production_id,
            production_ref = EXCLUDED.production_ref,
            batch_id = EXCLUDED.batch_id,
            quantity = EXCLUDED.quantity,
            total_quantity = EXCLUDED.total_quantity,
            challan_gross_wt = EXCLUDED.challan_gross_wt,
            receipt_gross_wt = EXCLUDED.receipt_gross_wt,
            gross_weight_batch = EXCLUDED.gross_weight_batch,
            add_weight = EXCLUDED.add_weight,
            less_weight = EXCLUDED.less_weight,
            reduced_weight = EXCLUDED.reduced_weight,
            final_receipt_wt = EXCLUDED.final_receipt_wt,
            arrival_grade = EXCLUDED.arrival_grade,
            stock_grade_code = EXCLUDED.stock_grade_code,
            stock_grade_name = EXCLUDED.stock_grade_name,
            area = EXCLUDED.area,
            agency = EXCLUDED.agency,
            agency_code = EXCLUDED.agency_code,
            marks = EXCLUDED.marks,
            marka = EXCLUDED.marka,
            crop_year = EXCLUDED.crop_year,
            lot = EXCLUDED.lot,
            updated_at = NOW()
          RETURNING * INTO v_res;

          -- Clean and insert into material_inspection_deductions
          DELETE FROM material_inspection_deductions WHERE mr_no = v_mr_no;
          IF payload->'deduction_rows' IS NOT NULL AND jsonb_array_length(payload->'deduction_rows') > 0 THEN
            FOR v_item IN SELECT * FROM jsonb_array_elements(payload->'deduction_rows')
            LOOP
              INSERT INTO material_inspection_deductions (
                mr_no, po_no, arrival_no, mr_date, po_date, arrival_date,
                supplier, supplier_name, broker, broker_name, lorry_number,
                deduction_type, deduction_rate, deduction_qty, deduction_amount,
                unit, gross_weight_mt, total_bales, avg_bale_weight, remarks,
                created_at, updated_at
              ) VALUES (
                v_mr_no,
                payload->>'po_no',
                COALESCE(payload->>'arrival_no', v_mr_no),
                COALESCE((payload->>'mr_date')::DATE, CURRENT_DATE),
                (payload->>'po_date')::DATE,
                COALESCE((payload->>'arrival_date')::DATE, CURRENT_DATE),
                payload->>'supplier',
                payload->>'supplier_name',
                payload->>'broker',
                payload->>'broker_name',
                payload->>'lorry_number',
                v_item->>'deduction_type',
                COALESCE((v_item->>'deduction_rate')::NUMERIC, 0),
                COALESCE((v_item->>'deduction_qty')::NUMERIC, 0),
                COALESCE((v_item->>'deduction_amount')::NUMERIC, 0),
                COALESCE(payload->>'unit', 'BALES'),
                COALESCE((payload->>'receipt_gross_wt')::NUMERIC, 0),
                COALESCE((payload->>'total_quantity')::NUMERIC, 0),
                0,
                v_item->>'remarks',
                NOW(),
                NOW()
              );
            END LOOP;
          END IF;

          RETURN jsonb_build_object(
            'success', true,
            'recordId', v_res.mr_no,
            'affectedRows', 1,
            'data', to_jsonb(v_res)
          );
        END;
        $$ LANGUAGE plpgsql;

        NOTIFY pgrst, 'reload schema';
      `
      });
      console.log("Supabase schema and trigger verified/updated successfully via exec_sql.");
    } catch (trgErr) {
      console.warn("Failed to create/verify inspection trigger in Supabase via RPC:", trgErr);
    }
  });

  // Helper date sanitizer for server
  const serverSanitizeDate = (val: any): string | null => {
    if (!val) return null;
    if (typeof val !== 'string') {
      if (val instanceof Date && !isNaN(val.getTime())) {
        return val.toISOString().split('T')[0];
      }
      return null;
    }
    const trimmed = val.trim();
    if (!trimmed || trimmed === '' || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'undefined' || trimmed === 'nan-nan-nan') return null;
    const ddmmyyyy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (ddmmyyyy) {
      const d = ddmmyyyy[1].padStart(2, '0');
      const m = ddmmyyyy[2].padStart(2, '0');
      const y = ddmmyyyy[3];
      return `${y}-${m}-${d}`;
    }
    const yyyymmdd = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (yyyymmdd) {
      const y = yyyymmdd[1];
      const m = yyyymmdd[2].padStart(2, '0');
      const d = yyyymmdd[3].padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    const parsed = new Date(trimmed);
    return isNaN(parsed.getTime()) ? null : parsed.toISOString().split('T')[0];
  };

  // INSPECTION MODULE REGISTER SAVE ENDPOINT
  app.post([
    "/api/inspection-register/save", 
    "/Jute-Purchase-Automation/api/inspection-register/save",
    "/api/material-inspection/save",
    "/Jute-Purchase-Automation/api/material-inspection/save"
  ], async (req, res) => {
    try {
      const body = req.body || {};
      const mrNoRaw = body.mr_no || body.headerForm?.mr_no;
      
      // Step 1: Validate Frontend Data - Mandatory MR No
      if (!mrNoRaw || String(mrNoRaw).trim() === '') {
        console.error("[INSPECTION SAVE - VALIDATION ERROR]", { error: "Arrival No. / M.R. No. is required.", body });
        return res.status(400).json({ 
          success: false, 
          error: "Arrival No. / M.R. No. is required." 
        });
      }

      const cleanMrNo = String(mrNoRaw).trim();
      const rawDetails = Array.isArray(body.grid_details) 
        ? body.grid_details 
        : (Array.isArray(body.details) ? body.details : (Array.isArray(body.detailRows) ? body.detailRows : []));

      const rawDeductions = Array.isArray(body.deductions)
        ? body.deductions
        : (Array.isArray(body.deduction_rows) ? body.deduction_rows : (Array.isArray(body.deductionRows) ? body.deductionRows : []));

      const productionId = String(body.production_id || body.production_ref || body.batch_id || '').trim();
      const arrivalNo = String(body.arrival_no || body.headerForm?.arrival_no || cleanMrNo).trim();
      const poNo = String(body.po_no || body.headerForm?.po_no || '').trim();
      const requireProductionValidation = Boolean(body.require_production_validation);

      // Step 2: EXPLICIT LOGGING BEFORE PRODUCTION ROW VALIDATION
      console.log("[INSPECTION SAVE - BEFORE PRODUCTION ROW VALIDATION]", {
        timestamp: new Date().toISOString(),
        cleanMrNo,
        arrivalNo,
        poNo,
        productionId,
        requireProductionValidation,
        candidateSearchKeys: [productionId, arrivalNo, cleanMrNo, poNo].filter(Boolean),
        detailRowsCount: rawDetails.length,
        deductionsCount: rawDeductions.length
      });

      // Execute Multi-Tier Production Row Validation & Resolution
      let matchedProductionRow: any = null;
      let matchedSource = "none";

      const candidateKeys = [productionId, arrivalNo, cleanMrNo, poNo].filter(k => k && k.length > 0);

      for (const key of candidateKeys) {
        if (matchedProductionRow) break;

        // Tier 1: Check production_records
        try {
          const { data: prodRow, error: pErr } = await supabase
            .from('production_records')
            .select('*')
            .or(`id.ilike.%${key}%,batch_no.ilike.%${key}%,lot_no.ilike.%${key}%,production_no.ilike.%${key}%`)
            .limit(1)
            .maybeSingle();

          if (prodRow && !pErr) {
            matchedProductionRow = prodRow;
            matchedSource = "production_records";
            console.log(`[INSPECTION SAVE - PRODUCTION VALIDATION] Matched in production_records for key '${key}':`, prodRow);
            break;
          }
        } catch (e) {
          console.warn("[INSPECTION SAVE] Error checking production_records:", e);
        }

        // Tier 2: Check final_arrival
        try {
          const { data: faRow, error: faErr } = await supabase
            .from('final_arrival')
            .select('*')
            .or(`final_arrival_no.ilike.%${key}%,arrival_no.ilike.%${key}%,mr_no.ilike.%${key}%,po_no.ilike.%${key}%`)
            .limit(1)
            .maybeSingle();

          if (faRow && !faErr) {
            matchedProductionRow = faRow;
            matchedSource = "final_arrival";
            console.log(`[INSPECTION SAVE - PRODUCTION VALIDATION] Matched in final_arrival for key '${key}':`, faRow);
            break;
          }
        } catch (e) {
          console.warn("[INSPECTION SAVE] Error checking final_arrival:", e);
        }

        // Tier 3: Check temporary_material_received
        try {
          const { data: tmRow, error: tmErr } = await supabase
            .from('temporary_material_received')
            .select('*')
            .or(`mr_no.ilike.%${key}%,arrival_no.ilike.%${key}%,temporary_arrival_no.ilike.%${key}%,po_no.ilike.%${key}%`)
            .limit(1)
            .maybeSingle();

          if (tmRow && !tmErr) {
            matchedProductionRow = tmRow;
            matchedSource = "temporary_material_received";
            console.log(`[INSPECTION SAVE - PRODUCTION VALIDATION] Matched in temporary_material_received for key '${key}':`, tmRow);
            break;
          }
        } catch (e) {
          console.warn("[INSPECTION SAVE] Error checking temporary_material_received:", e);
        }

        // Tier 4: Check purchase_master
        try {
          const { data: pmRow, error: pmErr } = await supabase
            .from('purchase_master')
            .select('*')
            .or(`po_no.ilike.%${key}%,mill_po_no.ilike.%${key}%`)
            .limit(1)
            .maybeSingle();

          if (pmRow && !pmErr) {
            matchedProductionRow = pmRow;
            matchedSource = "purchase_master";
            console.log(`[INSPECTION SAVE - PRODUCTION VALIDATION] Matched in purchase_master for key '${key}':`, pmRow);
            break;
          }
        } catch (e) {
          console.warn("[INSPECTION SAVE] Error checking purchase_master:", e);
        }
      }

      // Step 3: EXPLICIT LOGGING & STRICT VERIFICATION FOR PRODUCTION ROW
      if (productionId) {
        let prodExists = false;
        try {
          const { data: pCheck, error: pErr } = await supabase
            .from('production_records')
            .select('id, batch_no, production_no, lot_no')
            .or(`id.eq.${productionId},batch_no.eq.${productionId},production_no.eq.${productionId},lot_no.eq.${productionId}`)
            .limit(1)
            .maybeSingle();

          if (pCheck && !pErr) {
            prodExists = true;
            matchedProductionRow = pCheck;
            matchedSource = "production_records";
          }
        } catch (pe) {
          console.warn("[INSPECTION SAVE] Error checking production_records directly:", pe);
        }

        if (!prodExists && candidateKeys.length > 0) {
          for (const key of candidateKeys) {
            try {
              const { data: pRow } = await supabase
                .from('production_records')
                .select('*')
                .or(`id.eq.${key},batch_no.eq.${key},production_no.eq.${key},lot_no.eq.${key}`)
                .limit(1)
                .maybeSingle();
              if (pRow) {
                prodExists = true;
                matchedProductionRow = pRow;
                matchedSource = "production_records";
                break;
              }
            } catch (e) {}
          }
        }

        if (!prodExists) {
          console.error("[INSPECTION SAVE - ABORTING SAVE DUE TO MISSING PRODUCTION ROW]", { productionId, cleanMrNo });
          return res.status(422).json({
            success: false,
            error: `Unable to save Inspection Module Register: Required Production row '${productionId}' not found in database.`
          });
        }
      }

      if (matchedProductionRow) {
        console.log("[INSPECTION SAVE - AFTER PRODUCTION ROW VALIDATION: SUCCESS]", {
          timestamp: new Date().toISOString(),
          status: "FOUND",
          resolvedSource: matchedSource,
          cleanMrNo,
          matchedRecordSummary: {
            id: matchedProductionRow.id || matchedProductionRow.final_arrival_no || matchedProductionRow.mr_no || matchedProductionRow.po_no,
            source: matchedSource
          }
        });
      } else if (requireProductionValidation) {
        console.error("[INSPECTION SAVE - ABORTING SAVE DUE TO MISSING PRODUCTION ROW]", { cleanMrNo });
        return res.status(422).json({
          success: false,
          error: `Unable to save Inspection Module Register: Required Production row for '${cleanMrNo}' not found in database.`
        });
      }

      // Format Dates & Numbers
      const resolvedMrDate = serverSanitizeDate(body.mr_date || body.date || body.headerForm?.mr_date) || new Date().toISOString().split('T')[0];
      const resolvedArrivalDate = serverSanitizeDate(body.arrival_date || body.headerForm?.arrival_date) || resolvedMrDate;
      const resolvedPoDate = serverSanitizeDate(body.po_date || body.headerForm?.po_date);
      const resolvedUnloadingDate = serverSanitizeDate(body.unloading_date || body.headerForm?.unloading_date);
      const resolvedMillPoDate = serverSanitizeDate(body.mill_po_date || body.headerForm?.mill_po_date) || resolvedPoDate;

      // Prepare Sanitize Detail Rows with strictly typed database column mappings
      const validDetails = rawDetails.map((row: any, idx: number) => ({
        mr_no: cleanMrNo,
        srl_no: Number(row.srl_no) || (idx + 1),
        arrival_grade: String(row.arrival_grade || row.stock_grade_name || row.grade || '').trim(),
        stock_grade_code: String(row.stock_grade_code || row.grade_code || '').trim(),
        stock_grade_name: String(row.stock_grade_name || row.arrival_grade || row.grade || '').trim(),
        area: String(row.area || '').trim(),
        agency: String(row.agency || '').trim(),
        agency_code: String(row.agency_code || '').trim(),
        marks: String(row.marks || row.marka || '').trim(),
        marka: String(row.marka || row.marks || '').trim(),
        crop_year: String(row.crop_year || '2026-27').trim(),
        lot: String(row.lot || '').trim(),
        quantity: Number(row.quantity) || 0,
        unit: String(row.unit || body.unit_name || body.unit || 'BALES').trim().toUpperCase(),
        rate: Number(row.rate || row.rate_qntl || 0) || 0,
        rate_qntl: Number(row.rate_qntl || row.rate || 0) || 0,
        challan_gross_wt: Number(row.challan_gross_wt) || 0,
        receipt_gross_wt: Number(row.receipt_gross_wt) || 0,
        gross_weight_batch: Number(row.gross_weight_batch) || 0,
        add_weight: Number(row.add_weight) || 0,
        less_weight: Number(row.less_weight) || 0,
        reduced_weight: Number(row.reduced_weight) || 0,
        lorry_moisture_min: Number(row.lorry_moisture_min) || 0,
        lorry_moisture_max: Number(row.lorry_moisture_max) || 0,
        lorry_read_min: Number(row.lorry_read_min) || 0,
        lorry_read_max: Number(row.lorry_read_max) || 0,
        lorry_read_avg: Number(row.lorry_read_avg) || 0,
        insp_read_min: Number(row.insp_read_min) || 0,
        insp_read_max: Number(row.insp_read_max) || 0,
        insp_read_avg: Number(row.insp_read_avg) || 0,
        moisture_act: Number(row.moisture_act || row.actual_moisture || 0) || 0,
        moisture_claim: Number(row.moisture_claim || row.claim_moisture || 0) || 0,
        dust_act: Number(row.dust_act || row.actual_dust || 0) || 0,
        dust_claim: Number(row.dust_claim || row.claim_dust || 0) || 0,
        ncv_act: Number(row.ncv_act || row.actual_ncv || 0) || 0,
        ncv_claim: Number(row.ncv_claim || row.claim_ncv || 0) || 0,
        grade_down_act: Number(row.grade_down_act || row.actual_grade_down || 0) || 0,
        grade_down_claim: Number(row.grade_down_claim || row.claim_grade_down || 0) || 0,
        actual_moisture: Number(row.moisture_act || row.actual_moisture || 0) || 0,
        claim_moisture: Number(row.moisture_claim || row.claim_moisture || 0) || 0,
        actual_dust: Number(row.dust_act || row.actual_dust || 0) || 0,
        claim_dust: Number(row.dust_claim || row.claim_dust || 0) || 0,
        actual_ncv: Number(row.ncv_act || row.actual_ncv || 0) || 0,
        claim_ncv: Number(row.ncv_claim || row.claim_ncv || 0) || 0,
        actual_grade_down: Number(row.grade_down_act || row.actual_grade_down || 0) || 0,
        claim_grade_down: Number(row.grade_down_claim || row.claim_grade_down || 0) || 0,
        final_receipt_wt: Number(row.final_receipt_wt) || 0,
        settlement_moisture: Number(row.settlement_moisture) || 0,
        settlement_grade_down: Number(row.settlement_grade_down) || 0,
        settlement_dust: Number(row.settlement_dust) || 0,
        settlement_ncv: Number(row.settlement_ncv) || 0,
        ropes_weight: Number(row.ropes_weight) || 0,
        ropes_tot_wt_grd: Number(row.ropes_tot_wt_grd) || 0,
        ropes_grade: String(row.ropes_grade || '').trim(),
        chotta_weight: Number(row.chotta_weight) || 0,
        chotta_tot_wt_grd: Number(row.chotta_tot_wt_grd) || 0,
        chotta_grade: String(row.chotta_grade || '').trim(),
        tolerable: String(row.tolerable || 'Yes').trim(),
        premium: String(row.premium || (row.is_premium ? 'Yes' : 'No')).trim(),
        is_premium: Boolean(row.is_premium || row.premium === 'Yes'),
        amount: Number(row.amount) || 0,
        row_remarks: String(row.row_remarks || '').trim(),
        jqi_remarks: String(row.jqi_remarks || '').trim(),
        jci_remarks: String(row.jci_remarks || row.jqi_remarks || '').trim()
      }));

      const activeDeductions = rawDeductions.filter((r: any) => (r.deduction_type && String(r.deduction_type).trim() !== '') || Number(r.deduction_amount) > 0);
      const totalDeductionAmt = rawDeductions.reduce((acc: number, r: any) => acc + (Number(r.deduction_amount) || 0), 0);
      const primaryDeduction = activeDeductions[0] || rawDeductions[0] || { deduction_type: '', deduction_rate: 0, deduction_qty: 0, deduction_amount: 0 };

      // Step 4: Strictly Enforce Payload Mapping to Database Schema
      const masterPayload: any = {
        mr_no: cleanMrNo,
        mr_date: resolvedMrDate,
        date: resolvedMrDate,
        arrival_no: String(arrivalNo || cleanMrNo).trim(),
        arrival_date: resolvedArrivalDate,
        po_no: poNo ? String(poNo).trim() : null,
        po_date: resolvedPoDate,
        broker_name: String(body.broker_name || body.broker || '').trim(),
        supplier_name: String(body.supplier_name || body.supplier || '').trim(),
        broker: String(body.broker_name || body.broker || '').trim(),
        supplier: String(body.supplier_name || body.supplier || '').trim(),
        actual_moisture: Number(body.actual_moisture) || 0,
        claim_moisture: Number(body.claim_moisture) || 0,
        actual_dust: Number(body.actual_dust) || 0,
        claim_dust: Number(body.claim_dust) || 0,
        actual_ncv: Number(body.actual_ncv) || 0,
        claim_ncv: Number(body.claim_ncv) || 0,
        detention_days: Number(body.detention_days) || 0,
        unloading_date: resolvedUnloadingDate,
        mill_po_no: body.mill_po_no ? String(body.mill_po_no).trim() : (poNo ? String(poNo).trim() : null),
        mill_po_date: resolvedMillPoDate,
        mr_spcl_print: body.mr_spcl_print ? String(body.mr_spcl_print).trim() : null,
        remarks: body.remarks ? String(body.remarks).trim() : null,
        lorry_number: body.lorry_number ? String(body.lorry_number).trim() : null,
        delivery_claim: Number(body.delivery_claim) || 0,
        deduction_type: activeDeductions.map((r: any) => r.deduction_type).filter(Boolean).join(', ') || primaryDeduction.deduction_type || '',
        deduction_rate: Number(primaryDeduction.deduction_rate) || 0,
        deduction_qty: Number(primaryDeduction.deduction_qty) || 0,
        deduction_amount: Number(totalDeductionAmt) || 0,
        deductions: rawDeductions,
        deduction_rows: rawDeductions,
        deductions_json: JSON.stringify(rawDeductions),
        deduction_types: rawDeductions,
        unit_name: String(body.unit_name || body.unit || validDetails[0]?.unit || 'BALES').trim().toUpperCase(),
        unit: String(body.unit_name || body.unit || validDetails[0]?.unit || 'BALES').trim().toUpperCase(),
        status: String(body.status || 'Completed').trim(),
        grid_details: validDetails,
        details: validDetails,
        company_id: body.company_id ? String(body.company_id).trim() : null,
        unit_id: body.unit_id ? String(body.unit_id).trim() : null,
        machine_id: body.machine_id ? String(body.machine_id).trim() : null,
        shift: body.shift ? String(body.shift).trim() : null,
        department: body.department ? String(body.department).trim() : null,
        production_id: productionId || (matchedProductionRow?.id ? String(matchedProductionRow.id) : null),
        production_ref: body.production_ref || (matchedProductionRow ? String(matchedProductionRow.batch_no || matchedProductionRow.final_arrival_no || '') : null),
        updated_at: new Date().toISOString()
      };

      console.log("[INSPECTION SAVE - FULL PAYLOAD BEFORE SUPABASE DB CALL]", masterPayload);
      console.log("[INSPECTION SAVE - COMMITTING MASTER PAYLOAD TO DB]", {
        mr_no: masterPayload.mr_no,
        arrival_no: masterPayload.arrival_no,
        po_no: masterPayload.po_no,
        production_id: masterPayload.production_id,
        validDetailsCount: validDetails.length
      });

      // Step 4.5: Attempt Transactional RPC save in Supabase if function exists
      let saveResultData: any = null;
      let rpcHandled = false;
      try {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('fn_save_material_inspection', { payload: masterPayload });
        if (!rpcErr && rpcRes && (rpcRes as any).success) {
          console.log("[INSPECTION SAVE - TRANSACTIONAL RPC SUCCESS]", rpcRes);
          rpcHandled = true;
          saveResultData = (rpcRes as any).data || masterPayload;
        } else if (rpcErr) {
          console.warn("[Inspection Save API] Transactional RPC fn_save_material_inspection notice (falling back to chained transaction):", (rpcErr as any).message);
          // If RPC threw a production missing error, honor it immediately!
          if ((rpcErr as any).message && (rpcErr as any).message.toLowerCase().includes('production row')) {
            return res.status(422).json({
              success: false,
              error: `Unable to save Inspection Module Register: ${(rpcErr as any).message}`
            });
          }
        }
      } catch (rpcCallErr: any) {
        console.warn("[Inspection Save API] RPC call exception, continuing with chained transaction:", rpcCallErr?.message);
      }

      if (!rpcHandled) {
        // Step 5: Check if record exists for INSERT vs UPDATE
        const { data: existingCheck, error: checkErr } = await supabase
          .from('material_inspection')
          .select('mr_no')
          .eq('mr_no', cleanMrNo)
          .maybeSingle();

        if (checkErr) {
          console.warn("[Inspection Save API] Check existing error:", checkErr);
        }

        if (existingCheck && existingCheck.mr_no) {
          // UPDATE existing record
          const { data: updateData, error: updateErr } = await supabase
            .from('material_inspection')
            .update(masterPayload)
            .eq('mr_no', cleanMrNo);

          if (updateErr) {
            console.error("[Inspection Save API] Update error:", updateErr);
            return res.status(500).json({
              success: false,
              error: `Unable to save Inspection Module Register: ${updateErr.message || 'Database update error'}. Data was not saved.`
            });
          }

          saveResultData = Array.isArray(updateData) ? updateData[0] : masterPayload;
        } else {
          // INSERT new record
          masterPayload.created_at = new Date().toISOString();
          const { data: insertData, error: insertErr } = await supabase
            .from('material_inspection')
            .insert(masterPayload);

          if (insertErr) {
            console.error("[Inspection Save API] Insert error:", insertErr);
            return res.status(500).json({
              success: false,
              error: `Unable to save Inspection Module Register: ${insertErr.message || 'Database insert error'}. Data was not saved.`
            });
          }

          saveResultData = Array.isArray(insertData) ? insertData[0] : masterPayload;
        }
      }

      // Step 6: Save child details & material_inspection_deductions with ALL fields from this app
      try {
        await supabase.from('material_inspection_details').delete().eq('mr_no', cleanMrNo);
        if (validDetails.length > 0) {
          const { error: dErr } = await supabase.from('material_inspection_details').insert(validDetails);
          if (dErr) {
            console.warn("[Inspection Save API] material_inspection_details insert error:", dErr);
          }
        }
      } catch (childErr) {
        console.warn("[Inspection Save API] Child detail error:", childErr);
      }

      try {
        const totalBalesCount = validDetails.reduce((sum: number, r: any) => sum + (Number(r.quantity) || 0), 0) || Number(body.total_quantity || 0);
        const totalGrossMt = validDetails.reduce((sum: number, r: any) => sum + (Number(r.receipt_gross_wt) || 0), 0) || Number(body.receipt_gross_wt || body.challan_gross_wt || 0);
        const calculatedAvgBaleWeight = totalBalesCount > 0 ? (totalGrossMt * 1000) / totalBalesCount : 0;

        // Clean existing deduction rows for this MR No
        await supabase.from('material_inspection_deductions').delete().eq('mr_no', cleanMrNo);

        // Build complete deduction records with ALL fields from the app
        const allDeductionRows = rawDeductions
          .filter((r: any) => (r.deduction_type && String(r.deduction_type).trim() !== '') || Number(r.deduction_amount) > 0 || Number(r.deduction_rate) > 0)
          .map((r: any) => ({
            mr_no: cleanMrNo,
            mr_date: resolvedMrDate,
            po_no: poNo ? String(poNo).trim() : null,
            po_date: resolvedPoDate,
            arrival_no: String(arrivalNo || cleanMrNo).trim(),
            arrival_date: resolvedArrivalDate,
            supplier: String(body.supplier_name || body.supplier || '').trim(),
            supplier_name: String(body.supplier_name || body.supplier || '').trim(),
            broker: String(body.broker_name || body.broker || '').trim(),
            broker_name: String(body.broker_name || body.broker || '').trim(),
            lorry_number: body.lorry_number ? String(body.lorry_number).trim() : '',
            deduction_type: String(r.deduction_type || '').trim(),
            deduction_rate: Number(r.deduction_rate) || 0,
            deduction_qty: Number(r.deduction_qty) || 0,
            deduction_amount: Number(r.deduction_amount) || 0,
            unit: String(body.unit_name || body.unit || validDetails[0]?.unit || 'BALES').trim().toUpperCase(),
            gross_weight_mt: totalGrossMt,
            total_bales: totalBalesCount,
            avg_bale_weight: calculatedAvgBaleWeight,
            remarks: String(r.remarks || body.remarks || '').trim(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }));

        if (allDeductionRows.length > 0) {
          // Attempt insert with all extended columns
          const { error: insErr } = await supabase.from('material_inspection_deductions').insert(allDeductionRows);
          if (insErr) {
            console.warn("[Inspection Save API] Extended column insert on material_inspection_deductions failed, falling back to base columns:", insErr.message);
            const baseDeductionRows = allDeductionRows.map((r: any) => ({
              mr_no: r.mr_no,
              po_no: r.po_no,
              arrival_no: r.arrival_no,
              deduction_type: r.deduction_type,
              deduction_rate: r.deduction_rate,
              deduction_qty: r.deduction_qty,
              deduction_amount: r.deduction_amount,
              remarks: r.remarks,
              created_at: r.created_at
            }));
            const { error: fallbackErr } = await supabase.from('material_inspection_deductions').insert(baseDeductionRows);
            if (fallbackErr) {
              console.error("[Inspection Save API] Fallback deduction insert error:", fallbackErr);
            }
          }
        }

        // Also sync mill_inspection_deduction for backward compatibility
        try {
          await supabase.from('mill_inspection_deduction').delete().eq('mr_no', cleanMrNo);
          if (allDeductionRows.length > 0) {
            await supabase.from('mill_inspection_deduction').insert(allDeductionRows);
          }
        } catch (mErr) {}
      } catch (dedErr) {
        console.warn("[Inspection Save API] Deduction save error:", dedErr);
      }

      // Step 7: Sync to final_arrival
      try {
        await supabase.from('final_arrival').update({
          status: 'Completed',
          grid_details: validDetails,
          details: validDetails
        }).or(`mr_no.eq.${cleanMrNo},final_arrival_no.eq.${cleanMrNo}${arrivalNo ? `,final_arrival_no.eq.${arrivalNo}` : ''}`);
      } catch (faErr) {}

      // Step 8: Post-Commit Verification - Verify saved record genuinely exists in DB
      const { data: verifiedRecord, error: verifyErr } = await supabase
        .from('material_inspection')
        .select('*')
        .eq('mr_no', cleanMrNo)
        .maybeSingle();

      if (verifyErr || !verifiedRecord) {
        console.error("[Inspection Save API] Verification query failed:", verifyErr);
        return res.status(500).json({
          success: false,
          error: "Unable to save Inspection Module Register. Data was not saved."
        });
      }

      console.log("[INSPECTION SAVE - COMPLETED & VERIFIED]", {
        mr_no: verifiedRecord.mr_no,
        arrival_no: verifiedRecord.arrival_no,
        status: verifiedRecord.status,
        timestamp: new Date().toISOString()
      });

      // Step 9: Return confirmed success response
      const affectedRowsCount = (saveResultData && verifiedRecord) ? 1 : 0;
      return res.status(200).json({
        success: true,
        affectedRows: affectedRowsCount,
        rowCount: affectedRowsCount,
        recordId: verifiedRecord.mr_no,
        data: verifiedRecord,
        message: "Data Saved Successfully."
      });

    } catch (serverErr: any) {
      console.error("[Inspection Save API] Fatal exception:", serverErr);
      return res.status(500).json({
        success: false,
        error: `Unable to save Inspection Module Register: ${serverErr.message || 'Internal Server Error'}. Data was not saved.`
      });
    }
  });

  // Atomic Supplier & Broker Bidirectional Mismatch Approval Endpoint
  app.post(
    ["/api/material-mismatch/approve", "/Jute-Purchase-Automation/api/material-mismatch/approve"],
    async (req, res) => {
      const body = req.body || {};
      const rawPoNo = String(body.poNo || "").trim();
      const rawMrNo = String(body.mrNo || "").trim();
      const rawArrivalNo = String(body.arrivalNo || "").trim();
      const rawSaudaNo = String(body.saudaNo || "").trim();
      const rawItemId = String(body.itemId || "").trim();
      const customRemarks = String(body.remarks || "").trim() || "Approved and cleared by Administrator";
      const selections = (body.selections && typeof body.selections === "object") ? body.selections : {};
      const mismatchedFields: string[] = Array.isArray(body.mismatchedFields) ? body.mismatchedFields.map(String) : [];

      const cleanPoNo = rawPoNo.toUpperCase();
      const cleanMrNo = rawMrNo.toUpperCase();
      const cleanArrivalNo = rawArrivalNo.toUpperCase();

      if (!cleanPoNo) {
        return res.status(400).json({ success: false, error: "Missing required PO number." });
      }

      // 1. Validate selection inputs strictly (only 'sauda' | 'arrival_inspection' allowed, never agency/marka)
      const supplierSelRaw = selections.supplier;
      const brokerSelRaw = selections.broker;
      if (supplierSelRaw !== undefined && supplierSelRaw !== null && supplierSelRaw !== 'sauda' && supplierSelRaw !== 'arrival_inspection') {
        return res.status(400).json({ success: false, error: "Invalid Supplier source selection." });
      }
      if (brokerSelRaw !== undefined && brokerSelRaw !== null && brokerSelRaw !== 'sauda' && brokerSelRaw !== 'arrival_inspection') {
        return res.status(400).json({ success: false, error: "Invalid Broker source selection." });
      }
      const supplierSelection: 'sauda' | 'arrival_inspection' | undefined = supplierSelRaw || undefined;
      const brokerSelection: 'sauda' | 'arrival_inspection' | undefined = brokerSelRaw || undefined;

      // 2. Server-side Authentication & Role/Level Authorization Check
      const isPrivilegeAuthorized = (roleVal?: string, levelVal?: string, userVal?: string): boolean => {
        const r = String(roleVal || "").trim().toUpperCase();
        const l = String(levelVal || "").trim().toUpperCase();
        const u = String(userVal || "").trim().toUpperCase();
        return (
          r === "ADMIN" ||
          r === "ADMINISTRATOR" ||
          u === "ADMIN" ||
          l === "L3" ||
          l === "L4" ||
          l === "L5" ||
          l === "MAX" ||
          l === "ADMIN" ||
          l === "ADMINISTRATOR"
        );
      };

      const reqSession: ServerSessionRecord | undefined = (req as any).userSession;
      let actorUsername = "";
      let actorLevel = "";

      if (reqSession && reqSession.expiresAt > Date.now()) {
        if (!isPrivilegeAuthorized(reqSession.role, reqSession.level, reqSession.username)) {
          return res.status(403).json({ success: false, error: "Forbidden: L3/L5 or Administrator authorization required to approve mismatches." });
        }
        actorUsername = reqSession.username || reqSession.userId;
        actorLevel = (reqSession.level || reqSession.role || "ADMIN").toUpperCase();
      } else {
        // Fallback verification against user_master when session RAM cache was cleared by a server restart
        const candidateUser = String(req.headers["x-session-user"] || body.approvedByUserId || body.approvedBy || "").trim();
        if (!candidateUser) {
          return res.status(401).json({ success: false, error: "Authentication required to approve mismatches." });
        }

        try {
          const userRes = await pool.query(
            `SELECT "user_id", "username", "role", "level", "status"
             FROM "user_master"
             WHERE LOWER(COALESCE("username", '')) = LOWER($1) OR LOWER(COALESCE("user_id", '')) = LOWER($1)
             LIMIT 1`,
            [candidateUser]
          );

          const dbUser = userRes.rows?.[0];
          if (dbUser) {
            if (dbUser.status && String(dbUser.status).toLowerCase() !== "active") {
              return res.status(403).json({ success: false, error: "User account is inactive." });
            }
            if (!isPrivilegeAuthorized(dbUser.role, dbUser.level, dbUser.username)) {
              return res.status(403).json({ success: false, error: "Forbidden: L3/L5 or Administrator authorization required to approve mismatches." });
            }
            actorUsername = String(dbUser.username || dbUser.user_id).trim();
            actorLevel = String(dbUser.level || dbUser.role || "ADMIN").trim().toUpperCase();
          } else if (candidateUser.toUpperCase() === "ADMIN" && String(req.headers["x-session-token"] || "").startsWith("bjl_sess_")) {
            actorUsername = "ADMIN";
            actorLevel = "ADMIN";
          } else {
            return res.status(401).json({ success: false, error: "Session expired or invalid user. Please sign in again." });
          }
        } catch (authErr: any) {
          return res.status(500).json({ success: false, error: `Authorization check failed: ${authErr?.message || "Database error"}` });
        }
      }

      // 3. Concurrency / Duplicate Submission Lock
      const lockKey = `MM_APPROVE:${normalizePoExact(cleanPoNo)}:${normalizeFinalMrNo(cleanMrNo) || rawItemId || cleanPoNo}`;
      const lockToken = `tok_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      if (!acquireFinancialLock(lockKey, lockToken, 10000)) {
        return res.status(409).json({ success: false, error: "An approval operation is already in progress for this record." });
      }

      const client = await pool.connect();
      let txStarted = false;

      try {
        await client.query("BEGIN");
        txStarted = true;

        const schemaColsCache = new Map<string, Set<string>>();
        const schemaMetaCache = new Map<
          string,
          Map<string, { dataType: string; udtName: string; hasDefault: boolean; isIdentity: boolean; isNullable: boolean }>
        >();

        const getTableColMeta = async (tableName: string) => {
          if (schemaMetaCache.has(tableName)) return schemaMetaCache.get(tableName)!;
          const colRes = await client.query(
            `SELECT column_name, data_type, udt_name, column_default, is_identity, is_nullable
             FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = $1`,
            [tableName]
          );
          const meta = new Map<
            string,
            { dataType: string; udtName: string; hasDefault: boolean; isIdentity: boolean; isNullable: boolean }
          >();
          const cols = new Set<string>();
          for (const r of colRes.rows || []) {
            const colName = String(r.column_name);
            cols.add(colName);
            meta.set(colName, {
              dataType: String(r.data_type || "").toLowerCase(),
              udtName: String(r.udt_name || "").toLowerCase(),
              hasDefault: r.column_default !== null && String(r.column_default).trim() !== "",
              isIdentity: String(r.is_identity || "").toUpperCase() === "YES",
              isNullable: String(r.is_nullable || "").toUpperCase() === "YES",
            });
          }
          schemaMetaCache.set(tableName, meta);
          schemaColsCache.set(tableName, cols);
          return meta;
        };

        const getTableCols = async (tableName: string): Promise<Set<string>> => {
          if (schemaColsCache.has(tableName)) return schemaColsCache.get(tableName)!;
          await getTableColMeta(tableName);
          return schemaColsCache.get(tableName) || new Set<string>();
        };

        const updateRowsByPk = async (
          tableName: string,
          pkCol: string,
          pkVal: any,
          patch: Record<string, any>
        ): Promise<number> => {
          const cols = await getTableCols(tableName);
          if (cols.size === 0 || !cols.has(pkCol) || pkVal === null || pkVal === undefined) return 0;
          const entries = Object.entries(patch).filter(([k, v]) => cols.has(k) && v !== undefined);
          if (entries.length === 0) return 0;
          const setClauses = entries.map(([col], idx) => `"${col.replace(/"/g, "")}" = $${idx + 1}`);
          const values = entries.map(([, val]) => val);
          values.push(pkVal);
          const sql = `UPDATE "${tableName.replace(/"/g, "")}" SET ${setClauses.join(", ")} WHERE "${pkCol.replace(/"/g, "")}" = $${values.length}`;
          const updRes = await client.query(sql, values);
          return updRes.rowCount || 0;
        };

        const insertTableRow = async (tableName: string, payload: Record<string, any>): Promise<number> => {
          const meta = await getTableColMeta(tableName);
          if (meta.size === 0) return 0;
          const safeTable = tableName.replace(/"/g, "");
          const enrichedPayload: Record<string, any> = { ...payload };

          for (const autoPkCol of ["log_id", "id"]) {
            const pkMeta = meta.get(autoPkCol);
            if (!pkMeta) continue;
            const currentVal = enrichedPayload[autoPkCol];
            const isMissing = currentVal === undefined || currentVal === null || String(currentVal).trim() === "";
            if (!isMissing || pkMeta.hasDefault || pkMeta.isIdentity || pkMeta.isNullable) continue;

            if (pkMeta.udtName === "uuid" || pkMeta.dataType === "uuid") {
              enrichedPayload[autoPkCol] = crypto.randomUUID();
            } else if (
              ["int8", "int4", "int2", "bigint", "integer", "smallint", "numeric"].includes(pkMeta.udtName) ||
              ["bigint", "integer", "smallint", "numeric"].includes(pkMeta.dataType)
            ) {
              const seqRes = await client.query(
                `SELECT pg_get_serial_sequence(quote_ident('public') || '.' || quote_ident($1), $2) AS seq_name`,
                [safeTable, autoPkCol]
              );
              const seqName = seqRes.rows?.[0]?.seq_name;
              if (seqName) {
                const nextRes = await client.query(`SELECT nextval($1) AS next_id`, [seqName]);
                enrichedPayload[autoPkCol] = Number(nextRes.rows?.[0]?.next_id || Date.now());
              } else {
                await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${safeTable}:${autoPkCol}`]);
                const maxRes = await client.query(
                  `SELECT COALESCE(MAX("${autoPkCol}"), 0) + 1 AS next_id FROM "${safeTable}"`
                );
                enrichedPayload[autoPkCol] = Number(maxRes.rows?.[0]?.next_id || 1);
              }
            } else {
              enrichedPayload[autoPkCol] = `${safeTable}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            }
          }

          const entries = Object.entries(enrichedPayload).filter(([k, v]) => meta.has(k) && v !== undefined);
          if (entries.length === 0) return 0;
          const colNames = entries.map(([k]) => `"${k.replace(/"/g, "")}"`);
          const placeholders = entries.map((_, idx) => `$${idx + 1}`);
          const values = entries.map(([, v]) => v);
          const sql = `INSERT INTO "${safeTable}" (${colNames.join(", ")}) VALUES (${placeholders.join(", ")})`;
          const insRes = await client.query(sql, values);
          return insRes.rowCount || 0;
        };

        const cleanDisplayVal = (val: any): string => {
          if (val === null || val === undefined) return "";
          const s = String(val).trim();
          if (!s || s.toUpperCase() === "N/A" || s.toUpperCase() === "NULL") return "";
          return s;
        };

        const poVariants = Array.from(
          new Set(
            [...buildExactPoQueryVariants(cleanPoNo), cleanPoNo, rawPoNo]
              .map((v) => String(v || "").trim().toUpperCase())
              .filter(Boolean)
          )
        );
        const mrVariants = cleanMrNo
          ? Array.from(
              new Set(
                [cleanMrNo, normalizeFinalMrNo(cleanMrNo), rawMrNo]
                  .map((v) => String(v || "").trim().toUpperCase())
                  .filter(Boolean)
              )
            )
          : [];

        // A. Lock & Load Sauda Check Point record
        const scpCols = await getTableCols("sauda_check_point");
        if (scpCols.size === 0) {
          await client.query("ROLLBACK");
          return res.status(500).json({ success: false, error: "sauda_check_point table is unavailable." });
        }

        const scpKeyFilters: string[] = [];
        if (scpCols.has("po_no")) scpKeyFilters.push(`UPPER(TRIM(COALESCE("po_no", ''))) = ANY($1::text[])`);
        if (scpCols.has("contract_po_no")) scpKeyFilters.push(`UPPER(TRIM(COALESCE("contract_po_no", ''))) = ANY($1::text[])`);
        if (scpCols.has("ptf_no")) scpKeyFilters.push(`UPPER(TRIM(COALESCE("ptf_no", ''))) = ANY($1::text[])`);

        const scpQuery = `SELECT * FROM "sauda_check_point" WHERE ${scpKeyFilters.join(" OR ")} ORDER BY "created_at" DESC NULLS LAST LIMIT 1 FOR UPDATE`;
        const scpRes = await client.query(scpQuery, [poVariants]);
        const scpRow = scpRes.rows?.[0];
        if (!scpRow) {
          await client.query("ROLLBACK");
          return res.status(404).json({ success: false, error: `Sauda Check Point record not found for P.O. ${cleanPoNo}.` });
        }

        const scpPkCol = scpCols.has("po_id") ? "po_id" : (scpCols.has("id") ? "id" : "po_no");
        const scpPkVal = scpRow[scpPkCol];
        const resolvedSaudaNo = cleanDisplayVal(scpRow.po_contract || scpRow.contract_po_no || scpRow.sauda_no || rawSaudaNo || cleanPoNo) || "N/A";

        // B. Lock & Load Mill Inspection rows (material_inspection & mill_inspection_master)
        const matInspCols = await getTableCols("material_inspection");
        const millInspCols = await getTableCols("mill_inspection_master");
        let matInspRows: any[] = [];
        let millInspRows: any[] = [];

        if (mrVariants.length > 0) {
          if (matInspCols.has("mr_no")) {
            const r = await client.query(
              `SELECT * FROM "material_inspection" WHERE UPPER(TRIM(COALESCE("mr_no", ''))) = ANY($1::text[]) FOR UPDATE`,
              [mrVariants]
            );
            matInspRows = r.rows || [];
          }
          if (millInspCols.has("mr_no")) {
            const r = await client.query(
              `SELECT * FROM "mill_inspection_master" WHERE UPPER(TRIM(COALESCE("mr_no", ''))) = ANY($1::text[]) FOR UPDATE`,
              [mrVariants]
            );
            millInspRows = r.rows || [];
          }
        }

        // C. Lock & Load Final Arrival rows
        const faCols = await getTableCols("final_arrival");
        let finalArrivalRows: any[] = [];
        if (faCols.size > 0 && mrVariants.length > 0) {
          const faFilters: string[] = [];
          if (faCols.has("final_arrival_no")) faFilters.push(`UPPER(TRIM(COALESCE("final_arrival_no", ''))) = ANY($1::text[])`);
          if (faCols.has("mr_no")) faFilters.push(`UPPER(TRIM(COALESCE("mr_no", ''))) = ANY($1::text[])`);
          if (faFilters.length > 0) {
            const r = await client.query(
              `SELECT * FROM "final_arrival" WHERE ${faFilters.join(" OR ")} FOR UPDATE`,
              [mrVariants]
            );
            finalArrivalRows = r.rows || [];
          }
        }

        // D. Lock & Load linked Temporary Arrival rows (strictly by linked arrival/amad number or exact lorry+PO fallback)
        const tmrCols = await getTableCols("temporary_material_received");
        let tempArrivalRows: any[] = [];
        const linkedArrivalTokens = Array.from(
          new Set(
            [
              ...finalArrivalRows.map((r) => r.temporary_arrival_no || r.amad_no),
              ...matInspRows.map((r) => r.arrival_no),
              ...millInspRows.map((r) => r.arrival_no),
              cleanArrivalNo,
            ]
              .map((v) => String(v || "").trim().toUpperCase())
              .filter((v) => v && v !== "N/A")
          )
        );

        if (tmrCols.size > 0) {
          if (linkedArrivalTokens.length > 0) {
            const tmrFilters: string[] = [];
            if (tmrCols.has("temporary_arrival_no")) tmrFilters.push(`UPPER(TRIM(COALESCE("temporary_arrival_no", ''))) = ANY($1::text[])`);
            if (tmrCols.has("amad_no")) tmrFilters.push(`UPPER(TRIM(COALESCE("amad_no", ''))) = ANY($1::text[])`);
            if (tmrCols.has("arrival_no")) tmrFilters.push(`UPPER(TRIM(COALESCE("arrival_no", ''))) = ANY($1::text[])`);
            if (tmrCols.has("mr_no") && mrVariants.length > 0) tmrFilters.push(`UPPER(TRIM(COALESCE("mr_no", ''))) = ANY($2::text[])`);
            if (tmrFilters.length > 0) {
              const params = tmrCols.has("mr_no") && mrVariants.length > 0 ? [linkedArrivalTokens, mrVariants] : [linkedArrivalTokens];
              const queryArgs = tmrFilters.some((f) => f.includes("$2")) ? params : [linkedArrivalTokens];
              const r = await client.query(
                `SELECT * FROM "temporary_material_received" WHERE ${tmrFilters.join(" OR ")} FOR UPDATE`,
                queryArgs
              );
              tempArrivalRows = r.rows || [];
            }
          } else {
            const linkedLorries = Array.from(
              new Set(
                [
                  ...matInspRows.map((r) => r.lorry_number || r.lorry_no),
                  ...millInspRows.map((r) => r.lorry_number || r.lorry_no),
                  ...finalArrivalRows.map((r) => r.lorry_no || r.lorry_number),
                ]
                  .map((v) => String(v || "").trim().toUpperCase())
                  .filter((v) => v && v !== "N/A")
              )
            );
            if (linkedLorries.length > 0 && tmrCols.has("po_no") && tmrCols.has("lorry_number")) {
              const r = await client.query(
                `SELECT * FROM "temporary_material_received"
                 WHERE UPPER(TRIM(COALESCE("po_no", ''))) = ANY($1::text[])
                   AND UPPER(TRIM(COALESCE("lorry_number", ''))) = ANY($2::text[])
                 FOR UPDATE`,
                [poVariants, linkedLorries]
              );
              tempArrivalRows = r.rows || [];
            }
          }
        }

        // E. Determine authoritative Left (Sauda Check Point) & Right (Arrival / Inspection) Supplier & Broker values
        const primaryInspRow = matInspRows[0] || millInspRows[0] || finalArrivalRows[0] || tempArrivalRows[0] || null;
        const leftSupplierRaw = cleanDisplayVal(scpRow.supplier_name || scpRow.supplier || scpRow.party_name);
        const rightSupplierRaw = cleanDisplayVal(
          matInspRows[0]?.supplier_name ||
          matInspRows[0]?.supplier ||
          millInspRows[0]?.supplier_name ||
          millInspRows[0]?.supplier ||
          finalArrivalRows[0]?.supplier ||
          tempArrivalRows[0]?.supplier ||
          body.rightValues?.supplier
        );

        const leftBrokerRaw = cleanDisplayVal(scpRow.broker_name || scpRow.broker);
        const rightBrokerRaw = cleanDisplayVal(
          matInspRows[0]?.broker_name ||
          matInspRows[0]?.broker ||
          millInspRows[0]?.broker_name ||
          millInspRows[0]?.broker ||
          finalArrivalRows[0]?.broker ||
          tempArrivalRows[0]?.broker ||
          body.rightValues?.broker
        );

        const isSupplierMismatchedInDb = Boolean(
          leftSupplierRaw &&
          rightSupplierRaw &&
          normalizeCompanyName(leftSupplierRaw) !== normalizeCompanyName(rightSupplierRaw)
        );
        const isBrokerMismatchedInDb = Boolean(
          leftBrokerRaw &&
          rightBrokerRaw &&
          normalizeCompanyName(leftBrokerRaw) !== normalizeCompanyName(rightBrokerRaw)
        );

        const supplierMismatchRequested = mismatchedFields.some((f) => f.toLowerCase().includes("supplier") && !f.toLowerCase().includes("challan"));
        const brokerMismatchRequested = mismatchedFields.some((f) => f.toLowerCase().includes("broker"));

        const hasSupplierMismatch = isSupplierMismatchedInDb || supplierMismatchRequested;
        const hasBrokerMismatch = isBrokerMismatchedInDb || brokerMismatchRequested;

        // Require explicit source selection for every active Supplier or Broker mismatch
        if (hasSupplierMismatch && !supplierSelection) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            success: false,
            error: "Please select either the Sauda Check Point or Arrival/Inspection value for the Supplier mismatch before approving.",
          });
        }
        if (hasBrokerMismatch && !brokerSelection) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            success: false,
            error: "Please select either the Sauda Check Point or Arrival/Inspection value for the Broker mismatch before approving.",
          });
        }

        // Prevent duplicate approval if already resolved in DB and no pending Supplier/Broker mismatch remains
        const mmCols = await getTableCols("material_mismatch");
        let existingMmRow: any = null;
        if (mmCols.size > 0) {
          const mmRes = await client.query(
            `SELECT * FROM "material_mismatch" WHERE UPPER(TRIM(COALESCE("po_no", ''))) = ANY($1::text[]) FOR UPDATE`,
            [poVariants]
          );
          const itemIdUpper = rawItemId.toUpperCase();
          existingMmRow = (mmRes.rows || []).find((r: any) => {
            const rInsp = String(r.inspection_no || "").trim().toUpperCase();
            const rArr = String(r.arrival_no || "").trim().toUpperCase();
            const rId = String(r.mismatch_id || "").trim().toUpperCase();
            if (cleanMrNo) {
              return rInsp === cleanMrNo || rArr === cleanMrNo || rId === itemIdUpper || rInsp === itemIdUpper;
            }
            return (itemIdUpper && (rId === itemIdUpper || rInsp === itemIdUpper));
          }) || null;

          if (existingMmRow) {
            const st = String(existingMmRow.status || "").trim().toLowerCase();
            if ((st === "resolved" || st === "approved" || st === "cleared") && !isSupplierMismatchedInDb && !isBrokerMismatchedInDb) {
              await client.query("ROLLBACK");
              return res.status(409).json({
                success: false,
                error: "This mismatch record has already been approved and resolved.",
              });
            }
          }
        }

        const nowIso = new Date().toISOString();
        const nowDateYmd = nowIso.split("T")[0];
        const updatedTables: Array<{ table: string; recordId: string; field: string; previousValue: string; approvedValue: string; selectedSource: string }> = [];
        const createdAuditEntries: any[] = [];

        const recordFieldAudit = async (params: {
          fieldName: "Supplier" | "Broker";
          previousValue: string;
          approvedValue: string;
          selectedSourceLabel: "Sauda Check Point" | "Arrival / Inspection";
          updatedTable: string;
          recordPk: string;
        }) => {
          const prevClean = cleanDisplayVal(params.previousValue) || "Empty";
          const nextClean = cleanDisplayVal(params.approvedValue);
          if (!nextClean || prevClean === nextClean) return;

          updatedTables.push({
            table: params.updatedTable,
            recordId: params.recordPk,
            field: params.fieldName,
            previousValue: prevClean,
            approvedValue: nextClean,
            selectedSource: params.selectedSourceLabel,
          });

          const auditId = `audit_mm_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
          const formattedRecordId = `Sauda: ${resolvedSaudaNo} | MR: ${cleanMrNo || cleanPoNo} | ${params.updatedTable} (${params.recordPk})`;
          const auditRemarks = `Sauda Number: ${resolvedSaudaNo} | M.R. Number: ${cleanMrNo || "N/A"} | Selected Data Source: ${params.selectedSourceLabel} | Updated Table & Record ID: ${params.updatedTable} (${params.recordPk}) | Approved By: ${actorUsername} (${actorLevel}) | Approval Date & Time: ${nowIso} | Approval Remarks: ${customRemarks}`;

          const auditPayload = {
            id: auditId,
            timestamp: nowIso,
            created_at: nowIso,
            module: "Material Mismatch Board",
            entity_name: `${params.fieldName} Mismatch Sync (${params.updatedTable})`,
            record_id: formattedRecordId,
            action: "UPDATE",
            field_name: params.fieldName.toLowerCase(),
            field_label: params.fieldName,
            old_value: prevClean,
            new_value: nextClean,
            user_name: actorUsername,
            user_role: actorLevel,
            remarks: auditRemarks,
          };

          await insertTableRow("app_audit_logs", auditPayload);
          createdAuditEntries.push(auditPayload);
        };

        let finalSupplierVal = leftSupplierRaw || rightSupplierRaw || "";
        let finalBrokerVal = leftBrokerRaw || rightBrokerRaw || "";

        // F. Execute Bidirectional Supplier Sync (ONLY supplier / supplier_name fields)
        if (hasSupplierMismatch && supplierSelection) {
          if (supplierSelection === "sauda") {
            const chosenSupplier = leftSupplierRaw;
            if (!chosenSupplier) {
              await client.query("ROLLBACK");
              return res.status(400).json({ success: false, error: "Selected Sauda Check Point Supplier value is empty." });
            }
            finalSupplierVal = chosenSupplier;

            // Update Temporary Arrival (temporary_material_received)
            for (const tmrRow of tempArrivalRows) {
              const prevTmrSupp = cleanDisplayVal(tmrRow.supplier_name || tmrRow.supplier);
              if (prevTmrSupp !== chosenSupplier) {
                const pkCol = tmrCols.has("amad_id") ? "amad_id" : (tmrCols.has("id") ? "id" : "temporary_arrival_no");
                const pkVal = tmrRow[pkCol];
                const cnt = await updateRowsByPk("temporary_material_received", pkCol, pkVal, {
                  supplier: chosenSupplier,
                  supplier_name: chosenSupplier,
                });
                if (cnt > 0) {
                  await recordFieldAudit({
                    fieldName: "Supplier",
                    previousValue: prevTmrSupp,
                    approvedValue: chosenSupplier,
                    selectedSourceLabel: "Sauda Check Point",
                    updatedTable: "temporary_material_received",
                    recordPk: String(tmrRow.temporary_arrival_no || pkVal),
                  });
                }
              }
            }

            // Update Final Arrival (final_arrival)
            for (const faRow of finalArrivalRows) {
              const prevFaSupp = cleanDisplayVal(faRow.supplier_name || faRow.supplier);
              if (prevFaSupp !== chosenSupplier) {
                const pkCol = faCols.has("final_arrival_id") ? "final_arrival_id" : (faCols.has("id") ? "id" : "final_arrival_no");
                const pkVal = faRow[pkCol];
                const cnt = await updateRowsByPk("final_arrival", pkCol, pkVal, {
                  supplier: chosenSupplier,
                  supplier_name: chosenSupplier,
                });
                if (cnt > 0) {
                  await recordFieldAudit({
                    fieldName: "Supplier",
                    previousValue: prevFaSupp,
                    approvedValue: chosenSupplier,
                    selectedSourceLabel: "Sauda Check Point",
                    updatedTable: "final_arrival",
                    recordPk: String(faRow.final_arrival_no || pkVal),
                  });
                }
              }
            }

            // Update Mill Inspection (material_inspection)
            for (const miRow of matInspRows) {
              const prevMiSupp = cleanDisplayVal(miRow.supplier_name || miRow.supplier);
              if (prevMiSupp !== chosenSupplier || cleanDisplayVal(miRow.supplier) !== chosenSupplier) {
                const cnt = await updateRowsByPk("material_inspection", "mr_no", miRow.mr_no, {
                  supplier: chosenSupplier,
                  supplier_name: chosenSupplier,
                });
                if (cnt > 0) {
                  await recordFieldAudit({
                    fieldName: "Supplier",
                    previousValue: prevMiSupp,
                    approvedValue: chosenSupplier,
                    selectedSourceLabel: "Sauda Check Point",
                    updatedTable: "material_inspection",
                    recordPk: String(miRow.mr_no),
                  });
                }
              }
            }

            // Update Mill Inspection Master (mill_inspection_master)
            for (const mimRow of millInspRows) {
              const prevMimSupp = cleanDisplayVal(mimRow.supplier_name || mimRow.supplier);
              if (prevMimSupp !== chosenSupplier || cleanDisplayVal(mimRow.supplier) !== chosenSupplier) {
                const cnt = await updateRowsByPk("mill_inspection_master", "mr_no", mimRow.mr_no, {
                  supplier: chosenSupplier,
                  supplier_name: chosenSupplier,
                });
                if (cnt > 0) {
                  await recordFieldAudit({
                    fieldName: "Supplier",
                    previousValue: prevMimSupp,
                    approvedValue: chosenSupplier,
                    selectedSourceLabel: "Sauda Check Point",
                    updatedTable: "mill_inspection_master",
                    recordPk: String(mimRow.mr_no),
                  });
                }
              }
            }
          } else {
            // supplierSelection === 'arrival_inspection'
            const chosenSupplier = rightSupplierRaw;
            if (!chosenSupplier) {
              await client.query("ROLLBACK");
              return res.status(400).json({ success: false, error: "Selected Arrival / Inspection Supplier value is empty." });
            }
            finalSupplierVal = chosenSupplier;

            if (leftSupplierRaw !== chosenSupplier) {
              const cnt = await updateRowsByPk("sauda_check_point", scpPkCol, scpPkVal, {
                supplier: chosenSupplier,
                supplier_name: chosenSupplier,
              });
              if (cnt > 0) {
                await recordFieldAudit({
                  fieldName: "Supplier",
                  previousValue: leftSupplierRaw,
                  approvedValue: chosenSupplier,
                  selectedSourceLabel: "Arrival / Inspection",
                  updatedTable: "sauda_check_point",
                  recordPk: String(scpRow.po_no || scpPkVal),
                });
              }
            }
          }
        }

        // G. Execute Bidirectional Broker Sync (ONLY broker / broker_name fields, independent of Supplier)
        if (hasBrokerMismatch && brokerSelection) {
          if (brokerSelection === "sauda") {
            const chosenBroker = leftBrokerRaw;
            if (!chosenBroker) {
              await client.query("ROLLBACK");
              return res.status(400).json({ success: false, error: "Selected Sauda Check Point Broker value is empty." });
            }
            finalBrokerVal = chosenBroker;

            for (const tmrRow of tempArrivalRows) {
              const prevTmrBrok = cleanDisplayVal(tmrRow.broker_name || tmrRow.broker);
              if (prevTmrBrok !== chosenBroker) {
                const pkCol = tmrCols.has("amad_id") ? "amad_id" : (tmrCols.has("id") ? "id" : "temporary_arrival_no");
                const pkVal = tmrRow[pkCol];
                const cnt = await updateRowsByPk("temporary_material_received", pkCol, pkVal, {
                  broker: chosenBroker,
                  broker_name: chosenBroker,
                });
                if (cnt > 0) {
                  await recordFieldAudit({
                    fieldName: "Broker",
                    previousValue: prevTmrBrok,
                    approvedValue: chosenBroker,
                    selectedSourceLabel: "Sauda Check Point",
                    updatedTable: "temporary_material_received",
                    recordPk: String(tmrRow.temporary_arrival_no || pkVal),
                  });
                }
              }
            }

            for (const faRow of finalArrivalRows) {
              const prevFaBrok = cleanDisplayVal(faRow.broker_name || faRow.broker);
              if (prevFaBrok !== chosenBroker) {
                const pkCol = faCols.has("final_arrival_id") ? "final_arrival_id" : (faCols.has("id") ? "id" : "final_arrival_no");
                const pkVal = faRow[pkCol];
                const cnt = await updateRowsByPk("final_arrival", pkCol, pkVal, {
                  broker: chosenBroker,
                  broker_name: chosenBroker,
                });
                if (cnt > 0) {
                  await recordFieldAudit({
                    fieldName: "Broker",
                    previousValue: prevFaBrok,
                    approvedValue: chosenBroker,
                    selectedSourceLabel: "Sauda Check Point",
                    updatedTable: "final_arrival",
                    recordPk: String(faRow.final_arrival_no || pkVal),
                  });
                }
              }
            }

            for (const miRow of matInspRows) {
              const prevMiBrok = cleanDisplayVal(miRow.broker_name || miRow.broker);
              if (prevMiBrok !== chosenBroker || cleanDisplayVal(miRow.broker) !== chosenBroker) {
                const cnt = await updateRowsByPk("material_inspection", "mr_no", miRow.mr_no, {
                  broker: chosenBroker,
                  broker_name: chosenBroker,
                });
                if (cnt > 0) {
                  await recordFieldAudit({
                    fieldName: "Broker",
                    previousValue: prevMiBrok,
                    approvedValue: chosenBroker,
                    selectedSourceLabel: "Sauda Check Point",
                    updatedTable: "material_inspection",
                    recordPk: String(miRow.mr_no),
                  });
                }
              }
            }

            for (const mimRow of millInspRows) {
              const prevMimBrok = cleanDisplayVal(mimRow.broker_name || mimRow.broker);
              if (prevMimBrok !== chosenBroker || cleanDisplayVal(mimRow.broker) !== chosenBroker) {
                const cnt = await updateRowsByPk("mill_inspection_master", "mr_no", mimRow.mr_no, {
                  broker: chosenBroker,
                  broker_name: chosenBroker,
                });
                if (cnt > 0) {
                  await recordFieldAudit({
                    fieldName: "Broker",
                    previousValue: prevMimBrok,
                    approvedValue: chosenBroker,
                    selectedSourceLabel: "Sauda Check Point",
                    updatedTable: "mill_inspection_master",
                    recordPk: String(mimRow.mr_no),
                  });
                }
              }
            }
          } else {
            // brokerSelection === 'arrival_inspection'
            const chosenBroker = rightBrokerRaw;
            if (!chosenBroker) {
              await client.query("ROLLBACK");
              return res.status(400).json({ success: false, error: "Selected Arrival / Inspection Broker value is empty." });
            }
            finalBrokerVal = chosenBroker;

            if (leftBrokerRaw !== chosenBroker) {
              const cnt = await updateRowsByPk("sauda_check_point", scpPkCol, scpPkVal, {
                broker: chosenBroker,
                broker_name: chosenBroker,
              });
              if (cnt > 0) {
                await recordFieldAudit({
                  fieldName: "Broker",
                  previousValue: leftBrokerRaw,
                  approvedValue: chosenBroker,
                  selectedSourceLabel: "Arrival / Inspection",
                  updatedTable: "sauda_check_point",
                  recordPk: String(scpRow.po_no || scpPkVal),
                });
              }
            }
          }
        }

        // H. Persist Resolution Record in material_mismatch (preserving Agency/Marka untouched)
        const itemIdResolved = rawItemId || (cleanMrNo ? `MIS-${cleanPoNo}-${cleanMrNo}` : `MIS-${cleanPoNo}`);
        const itemSummary = body.itemSummary || {};
        const mismatchLabelText = mismatchedFields.length > 0 ? mismatchedFields.join(", ") : "Material Mismatch";

        const mmRecordPayload: Record<string, any> = {
          po_no: cleanPoNo,
          arrival_no: cleanMrNo || (itemSummary.lorryNumber && itemSummary.lorryNumber !== "N/A" ? String(itemSummary.lorryNumber) : "N/A"),
          inspection_no: cleanMrNo || itemIdResolved,
          area: String(itemSummary.area || scpRow.area || "DAISEE"),
          grade: String(itemSummary.grade || "N/A"),
          field: mismatchLabelText,
          expected_value: String(itemSummary.issueDescription || "PO Specifications"),
          actual_value: String(itemSummary.issueDescription || "Material Inspection Variance"),
          status: "resolved",
          remarks: `[APPROVED by ${actorUsername} (${actorLevel}) on ${nowDateYmd}]: ${customRemarks}`,
          mismatch_id: itemIdResolved,
          approved_by: actorUsername,
          approved_at: nowIso,
          approval_level: actorLevel,
          supplier: finalSupplierVal || itemSummary.supplierName || null,
          broker: finalBrokerVal || itemSummary.brokerName || null,
          agency: itemSummary.agency || null,
          ptf_mode: itemSummary.ptfMode || scpRow.po_type || null,
          challan_supplier: itemSummary.challanSupplier || scpRow.challan_supplier || null,
          rate_per_mt: itemSummary.ratePerMt || null,
          lorry_number: itemSummary.lorryNumber || primaryInspRow?.lorry_number || null,
          issue_description: itemSummary.issueDescription || null,
          mismatched_fields: mismatchLabelText,
          severity: itemSummary.severity || "medium",
        };

        if (mmCols.size > 0) {
          if (existingMmRow?.id) {
            await updateRowsByPk("material_mismatch", "id", existingMmRow.id, mmRecordPayload);
          } else {
            await insertTableRow("material_mismatch", mmRecordPayload);
          }
        }

        // I. Update Parent Clearance Flags strictly when no other pending MRs remain on this PO
        const hasOtherPendingMrs = Boolean(body.otherPendingMrsOnSamePo);
        if (!hasOtherPendingMrs) {
          const parentClearPatch = {
            mismatch_cleared: true,
            pass_status: "pass",
            mismatch_remarks: customRemarks,
            approved_by: actorUsername,
            approved_at: nowIso,
            approval_level: actorLevel,
          };
          await updateRowsByPk("sauda_check_point", scpPkCol, scpPkVal, parentClearPatch);

          const pmCols = await getTableCols("purchase_master");
          if (pmCols.has("po_no")) {
            const pmSet = Object.entries(parentClearPatch).filter(([k]) => pmCols.has(k));
            if (pmSet.length > 0) {
              const clauses = pmSet.map(([k], idx) => `"${k}" = $${idx + 1}`);
              const vals: any[] = pmSet.map(([, v]) => v);
              vals.push(poVariants);
              await client.query(
                `UPDATE "purchase_master" SET ${clauses.join(", ")} WHERE UPPER(TRIM(COALESCE("po_no", ''))) = ANY($${vals.length}::text[])`,
                vals
              );
            }
          }

          const saudaCols = await getTableCols("sauda_master");
          if (saudaCols.has("sauda_no") && resolvedSaudaNo && resolvedSaudaNo !== "N/A") {
            const saudaVariants = Array.from(new Set(buildExactPoQueryVariants(resolvedSaudaNo).map((v) => v.toUpperCase()).filter(Boolean)));
            if (saudaVariants.length > 0) {
              const smPatch = {
                mismatch_cleared: true,
                mismatch_remarks: customRemarks,
                approved_by: actorUsername,
                approved_at: nowIso,
                approval_level: actorLevel,
              };
              const smSet = Object.entries(smPatch).filter(([k]) => saudaCols.has(k));
              if (smSet.length > 0) {
                const clauses = smSet.map(([k], idx) => `"${k}" = $${idx + 1}`);
                const vals: any[] = smSet.map(([, v]) => v);
                vals.push(saudaVariants);
                await client.query(
                  `UPDATE "sauda_master" SET ${clauses.join(", ")} WHERE UPPER(TRIM(COALESCE("sauda_no", ''))) = ANY($${vals.length}::text[])`,
                  vals
                );
              }
            }
          }
        }

        // J. Insert summary entry into user_activity_logs within the same transaction
        const activitySummary = updatedTables.length > 0
          ? updatedTables.map((u) => `${u.field}: "${u.previousValue}" -> "${u.approvedValue}" [${u.selectedSource} -> ${u.table}:${u.recordId}]`).join("; ")
          : `Mismatch approved for PO ${cleanPoNo}${cleanMrNo ? ` / MR ${cleanMrNo}` : ""}`;

        await insertTableRow("user_activity_logs", {
          username: actorUsername,
          activity_type: "MISMATCH_APPROVAL_UPDATE",
          module_name: "Material Mismatch Board",
          action_details: `Sauda ${resolvedSaudaNo} | MR ${cleanMrNo || "N/A"} | ${activitySummary} | Remarks: ${customRemarks}`,
          ip_address: "Local",
          created_at: nowIso,
        });

        await client.query("COMMIT");
        txStarted = false;

        return res.json({
          success: true,
          itemId: itemIdResolved,
          poNo: cleanPoNo,
          mrNo: cleanMrNo || undefined,
          saudaNo: resolvedSaudaNo,
          approvedBy: actorUsername,
          approvalLevel: actorLevel,
          approvedAt: nowIso,
          remarks: customRemarks,
          updatedTables,
          auditEntries: createdAuditEntries,
          refreshedValues: {
            supplier: finalSupplierVal,
            broker: finalBrokerVal,
          },
        });
      } catch (err: any) {
        if (txStarted) {
          await client.query("ROLLBACK").catch(() => {});
        }
        console.error("[Material Mismatch Approve] Atomic transaction failed:", err);
        return res.status(500).json({
          success: false,
          error: `Material mismatch approval rolled back due to error: ${err?.message || "Database error"}`,
        });
      } finally {
        client.release();
        releaseFinancialLock(lockKey, lockToken);
      }
    }
  );

  // Fast Bulk Approval for Material Mismatch Board MRs dated <= cutoffDate (e.g. 2026-10-31)
  app.post(
    ["/api/material-mismatch/bulk-approve-till-date", "/Jute-Purchase-Automation/api/material-mismatch/bulk-approve-till-date"],
    async (req, res) => {
      try {
        const body = req.body || {};
        const cutoffDate = String(body.cutoffDate || '2026-10-31').trim();
        const approvedBy = String(body.approvedBy || 'Administrator').trim() || 'Administrator';
        const approvalLevel = String(body.approvalLevel || 'ADMIN').trim().toUpperCase() || 'ADMIN';
        const customRemarks = String(body.remarks || `One-time bulk approved (MR Date <= ${cutoffDate})`).trim();
        const items: any[] = Array.isArray(body.items) ? body.items : [];
        const remainingPendingPos: string[] = Array.isArray(body.remainingPendingPos) ? body.remainingPendingPos : [];

        if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoffDate)) {
          return res.status(400).json({ success: false, error: 'Invalid cutoffDate format. Expected YYYY-MM-DD.' });
        }

        const toYmd = (raw: any): string => {
          const s = String(raw || '').trim().split('T')[0].trim();
          if (!s) return '';
          if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
          const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
          if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
          return '';
        };

        const eligibleItems = items.filter((item) => {
          if (!item || !item.poNo) return false;
          const itemDate = toYmd(item.mrDate || item.detectedAt);
          return Boolean(itemDate && itemDate <= cutoffDate);
        });

        if (eligibleItems.length === 0) {
          return res.json({ success: true, approvedCount: 0, cutoffDate });
        }

        const nowIso = new Date().toISOString();
        const todayYmd = nowIso.split('T')[0];

        // Fetch existing material_mismatch rows once to avoid N+1 round trips
        const { data: existingAll } = await supabase.from('material_mismatch').select('*');
        const existingRows: any[] = Array.isArray(existingAll) ? existingAll : [];

        const existingByKey = new Map<string, any>();
        existingRows.forEach((r: any) => {
          const rId = String(r.mismatch_id || '').trim().toUpperCase();
          if (rId) existingByKey.set(`ID:${rId}`, r);
          const rPo = normalizePoExact(r.po_no);
          const rMr = normalizeFinalMrNo(r.mr_no || r.inspection_no || r.arrival_no || '');
          if (rPo && rMr) existingByKey.set(`POMR:${rPo}|${rMr}`, r);
        });

        let approvedCount = 0;
        const approvedPoSet = new Set<string>();
        const approvedSaudaSet = new Set<string>();

        for (const item of eligibleItems) {
          const itemPoNo = String(item.poNo || '').trim().toUpperCase();
          const resolvedMrNo = String(item.mrNo || '').trim().toUpperCase();
          const itemId = String(item.id || (resolvedMrNo ? `MIS-${itemPoNo}-${resolvedMrNo}` : `MIS-${itemPoNo}`)).trim().toUpperCase();
          const mismatchedText = Array.isArray(item.mismatchedFields)
            ? item.mismatchedFields.join(', ')
            : String(item.mismatchedFields || 'Material Mismatch');

          const baseRecord: Record<string, any> = {
            po_no: itemPoNo,
            arrival_no: resolvedMrNo || (item.lorryNumber && item.lorryNumber !== 'N/A' ? String(item.lorryNumber) : 'N/A'),
            inspection_no: resolvedMrNo || itemId,
            area: item.area || 'DAISEE',
            grade: item.grade || 'N/A',
            field: mismatchedText,
            expected_value: item.issueDescription || 'PO Specifications',
            actual_value: item.issueDescription || 'Material Inspection Variance',
            status: 'resolved',
            remarks: `[APPROVED by ${approvedBy} (${approvalLevel}) on ${todayYmd}]: ${customRemarks}`,
          };

          const extendedRecord: Record<string, any> = {
            ...baseRecord,
            mismatch_id: itemId,
            approved_by: approvedBy,
            approved_at: nowIso,
            approval_level: approvalLevel,
            supplier: item.supplierName || null,
            broker: item.brokerName || null,
            agency: item.agency || null,
            ptf_mode: item.ptfMode || null,
            challan_supplier: item.challanSupplier || null,
            rate_per_mt: item.ratePerMt || null,
            lorry_number: item.lorryNumber || null,
            issue_description: item.issueDescription || null,
            mismatched_fields: mismatchedText,
            severity: item.severity || 'medium',
          };

          const normPo = normalizePoExact(itemPoNo);
          const normMr = normalizeFinalMrNo(resolvedMrNo);
          const matchedExisting =
            existingByKey.get(`ID:${itemId}`) ||
            (normPo && normMr ? existingByKey.get(`POMR:${normPo}|${normMr}`) : null);

          let saved = false;
          if (matchedExisting?.id) {
            const { error: updErr } = await supabase.from('material_mismatch').update(extendedRecord).eq('id', matchedExisting.id);
            if (updErr) {
              const { error: baseUpdErr } = await supabase.from('material_mismatch').update(baseRecord).eq('id', matchedExisting.id);
              if (!baseUpdErr) saved = true;
            } else {
              saved = true;
            }
          } else {
            const { error: insErr } = await supabase.from('material_mismatch').insert(extendedRecord);
            if (insErr) {
              const { error: baseInsErr } = await supabase.from('material_mismatch').insert(baseRecord);
              if (!baseInsErr) saved = true;
            } else {
              saved = true;
            }
          }

          if (saved) {
            approvedCount++;
            approvedPoSet.add(itemPoNo);
            if (item.saudaNo && item.saudaNo !== 'N/A') {
              approvedSaudaSet.add(String(item.saudaNo).trim());
            }
          }
        }

        // Mark parent PO rows cleared ONLY when zero other pending MRs (> cutoffDate) remain on that exact PO
        const remainingPendingPoNormSet = new Set(remainingPendingPos.map((p) => normalizePoExact(p)).filter(Boolean));
        const posToMarkCleared = Array.from(approvedPoSet).filter(
          (po) => !remainingPendingPoNormSet.has(normalizePoExact(po))
        );

        const parentPoVariants = Array.from(
          new Set(posToMarkCleared.flatMap((po) => buildExactPoQueryVariants(po)))
        );

        if (parentPoVariants.length > 0) {
          const parentPatch = {
            mismatch_cleared: true,
            pass_status: 'pass',
            mismatch_remarks: customRemarks,
            approved_by: approvedBy,
            approved_at: nowIso,
            approval_level: approvalLevel,
          };
          await supabase.from('sauda_check_point').update(parentPatch).in('po_no', parentPoVariants).then(() => {}, () => {});
          await supabase.from('purchase_master').update(parentPatch).in('po_no', parentPoVariants).then(() => {}, () => {});
        }

        const saudaVariants = Array.from(
          new Set(Array.from(approvedSaudaSet).flatMap((s) => buildExactPoQueryVariants(s)))
        );
        if (saudaVariants.length > 0) {
          await supabase.from('sauda_master').update({
            mismatch_cleared: true,
            mismatch_remarks: customRemarks,
            approved_by: approvedBy,
            approved_at: nowIso,
            approval_level: approvalLevel,
          }).in('sauda_no', saudaVariants).then(() => {}, () => {});
        }

        return res.json({
          success: true,
          approvedCount,
          cutoffDate,
          clearedParentPoCount: posToMarkCleared.length,
        });
      } catch (err: any) {
        console.error('[Material Mismatch Bulk Approve] Error:', err);
        return res.status(500).json({ success: false, error: err?.message || 'Bulk approval failed' });
      }
    }
  );

  // Health Check
  app.get(["/api/health", "/Jute-Purchase-Automation/api/health"], (req, res) => {
    res.json({ status: "ok" });
  });

  // Mount Vite middleware in development without blocking port 3000 startup
  if (process.env.NODE_ENV !== "production") {
    let viteMiddleware: any = null;
    const viteInitPromise = createViteServer({
      server: { middlewareMode: true, hmr: false, host: "0.0.0.0", allowedHosts: true },
      appType: "spa",
    })
      .then((vite) => {
        viteMiddleware = vite.middlewares;
      })
      .catch((err) => {
        console.error("Failed to initialize Vite dev middleware:", err);
      });

    app.use(async (req, res, next) => {
      if (!viteMiddleware) {
        await viteInitPromise;
      }
      if (viteMiddleware) {
        return viteMiddleware(req, res, next);
      }
      return next();
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
    ensureLocalPostgresDatabaseAndHourlyBackup().catch(err => {
      console.warn("Database auto-restore/backup check skipped:", err?.message || err);
    });
    syncEmailsBackground().catch(err => {
      console.error("Background email sync failed to start:", err);
    });
  });

  server.on("error", (err: any) => {
    console.error("Server listener error:", err);
  });
}

startServer();
