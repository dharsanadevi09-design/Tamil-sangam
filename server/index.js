import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { db, initDatabase, dbLabel, isPostgres } from './db.js';
import { 
  generateAndSaveOtp, 
  verifyOtpCode, 
  notifyMembershipPayment, 
  notifyMembershipApproval, 
  notifyMembershipRejection, 
  notifyDonation,
  notifyContactSubmitted,
  notifyContactResolved,
  notifyMemberLogin,
  notifyEventRegistration,
  notifyUsersAboutNewEvent,
  notifyUsersAboutNewNews,
  getSetting,
  setSetting,
  resetEmailTransporter,
  getActiveEmailStatus,
  sendTestEmail
} from './notificationService.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.resolve(__dirname, '../dist');

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logger
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// ==========================================
// 1. HEALTH & SYSTEM STATUS
// ==========================================
app.get('/api/health', async (req, res) => {
  try {
    const memberStatsRow = await db.get(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) as approved,
        SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) as rejected
      FROM members
    `);
    const memberStats = {
      total: Number(memberStatsRow?.total || 0),
      approved: Number(memberStatsRow?.approved || 0),
      pending: Number(memberStatsRow?.pending || 0),
      rejected: Number(memberStatsRow?.rejected || 0),
    };

    const donationRow = await db.get('SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as totalAmount FROM donations');
    const donationTotal = {
      count: Number(donationRow?.count || 0),
      totalAmount: Number(donationRow?.totalAmount || 0),
    };
    const adminRow = await db.get('SELECT COUNT(*) as count FROM admins');

    res.json({
      status: 'ONLINE',
      database: dbLabel,
      timestamp: new Date().toISOString(),
      stats: {
        members: memberStats,
        donations: donationTotal,
        admins: Number(adminRow?.count || 0)
      }
    });
  } catch (err) {
    console.error('Error in /api/health:', err);
    res.status(500).json({ status: 'ERROR', database: dbLabel, error: err.message });
  }
});

// Interactive API Dashboard & Documentation
app.get('/api', async (req, res) => {
  try {
    const memberStatsRow = await db.get(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) as approved,
        SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) as pending
      FROM members
    `);
    const memberStats = {
      total: Number(memberStatsRow?.total || 0),
      approved: Number(memberStatsRow?.approved || 0),
      pending: Number(memberStatsRow?.pending || 0),
    };
    const donationRow = await db.get('SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as totalAmount FROM donations');
    const donationTotal = {
      count: Number(donationRow?.count || 0),
      totalAmount: Number(donationRow?.totalAmount || 0),
    };
    const adminRow = await db.get('SELECT COUNT(*) as count FROM admins');
    const contactRow = await db.get("SELECT COUNT(*) as count FROM contact_messages WHERE status = 'NEW'");

    if (req.accepts('html')) {
      return res.send(`
        <!DOCTYPE html>
        <html lang="ta">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Tamil Sangam Backend API - Live Status</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; background: #0F172A; color: #F8FAFC; margin: 0; padding: 40px 20px; display: flex; justify-content: center; }
            .card { max-width: 650px; width: 100%; background: #1E293B; border: 1px solid #334155; border-radius: 20px; padding: 32px; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5); }
            .badge { display: inline-flex; align-items: center; gap: 6px; background: #065F46; color: #34D399; padding: 4px 12px; border-radius: 9999px; font-size: 12px; font-weight: 700; }
            h1 { margin: 12px 0 6px; font-size: 24px; color: #FCD34D; }
            p { margin: 0 0 20px; font-size: 14px; color: #94A3B8; }
            .stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 24px; }
            .stat-box { background: #0F172A; border: 1px solid #334155; border-radius: 12px; padding: 14px; }
            .stat-label { font-size: 11px; color: #94A3B8; text-transform: uppercase; font-weight: 700; }
            .stat-val { font-size: 20px; font-weight: 800; color: #F1F5F9; margin-top: 4px; }
            .links { display: flex; flex-direction: column; gap: 8px; }
            .btn { display: block; text-align: center; text-decoration: none; padding: 12px 18px; border-radius: 12px; font-weight: 700; font-size: 13px; transition: all 0.2s; }
            .btn-primary { background: linear-gradient(135deg, #8B1E26, #B91C1C); color: white; border: 1px solid #EF4444; }
            .btn-primary:hover { background: #991B1B; }
            .btn-sec { background: #334155; color: #E2E8F0; }
            .btn-sec:hover { background: #475569; }
          </style>
        </head>
        <body>
          <div class="card">
            <span class="badge">● ${isPostgres ? 'POSTGRESQL' : 'SQLITE'} DATABASE CONNECTED (LIVE)</span>
            <h1>தமிழ் சங்கம் API சர்வர் / Tamil Sangam Backend</h1>
            <p>Node.js Express & ${dbLabel} backend is running actively on port ${PORT}.</p>
            <div class="stats">
              <div class="stat-box">
                <div class="stat-label">Total Members</div>
                <div class="stat-val">${memberStats.total} (${memberStats.approved} Approved)</div>
              </div>
              <div class="stat-box">
                <div class="stat-label">Pending Approval Queue</div>
                <div class="stat-val" style="color: #FBBF24;">${memberStats.pending} Waiting</div>
              </div>
              <div class="stat-box">
                <div class="stat-label">Total Donations</div>
                <div class="stat-val" style="color: #34D399;">₹${Number(donationTotal.totalAmount).toLocaleString()}</div>
              </div>
              <div class="stat-box">
                <div class="stat-label">New Help Inquiries</div>
                <div class="stat-val" style="color: #38BDF8;">${Number(contactRow?.count || 0)} Messages</div>
              </div>
            </div>
            <div class="links">
              <a href="/" class="btn btn-primary">🌐 Open Tamil Sangam Web Portal (Port ${PORT})</a>
              <a href="http://localhost:5173" class="btn btn-primary" style="background: #0284C7; border-color: #38BDF8;">⚡ Open Vite Dev Server (http://localhost:5173)</a>
              <a href="/api/health" class="btn btn-sec">🩺 View /api/health Endpoint</a>
              <a href="/api/members" class="btn btn-sec">👥 View /api/members Directory</a>
              <a href="/api/contact" class="btn btn-sec">📩 View /api/contact Messages</a>
              <a href="/api/messages/logs" class="btn btn-sec">📱 View /api/messages/logs SMS Audit</a>
            </div>
          </div>
        </body>
        </html>
      `);
    }

    res.json({
      status: 'ONLINE',
      service: 'Tamil Sangam Backend API',
      database: dbLabel,
      port: PORT,
      stats: {
        members: memberStats,
        donations: donationTotal,
        admins: Number(adminRow?.count || 0),
        pendingInquiries: Number(contactRow?.count || 0)
      }
    });
  } catch (err) {
    console.error('Error in /api:', err);
    res.status(500).json({ status: 'ERROR', error: err.message });
  }
});

// ==========================================
// 2. AUTH & OTP WORKFLOWS
// ==========================================

// Check if mobile number is already registered
app.get('/api/members/check-mobile/:mobile', async (req, res) => {
  try {
    const cleanMobile = req.params.mobile.replace(/\D/g, '').slice(-10) || '9840123456';
    const member = await db.get(
      'SELECT * FROM members WHERE mobile = ? OR mobile LIKE ? ORDER BY createdAt DESC LIMIT 1',
      cleanMobile,
      `%${cleanMobile}`
    );

    res.json({
      exists: !!member,
      member: member || null
    });
  } catch (err) {
    console.error('Error in check-mobile:', err);
    res.status(500).json({ error: 'Failed to check mobile number' });
  }
});

// Step 1: Send OTP to User Mobile
app.post('/api/auth/send-otp', async (req, res) => {
  try {
    const { mobile, purpose = 'LOGIN', email = '' } = req.body;
    if (!mobile) {
      return res.status(400).json({ error: 'Mobile number is required' });
    }

    const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
    if (!cleanMobile || cleanMobile.length !== 10) {
      return res.status(400).json({ error: 'சரியான 10 இலக்க மொபைல் எண் தேவை / Valid 10-digit mobile number is required' });
    }

    const existingMember = await db.get(
      'SELECT * FROM members WHERE mobile = ? OR mobile LIKE ? ORDER BY createdAt DESC LIMIT 1',
      cleanMobile,
      `%${cleanMobile}`
    );

    // If attempting to LOGIN, ensure mobile exists in members table
    if (purpose === 'LOGIN' && !existingMember) {
      return res.status(404).json({
        success: false,
        notRegistered: true,
        error: 'இந்த கைபேசி எண் தமிழ் சங்கத்தில் பதிவு செய்யப்படவில்லை. தயவுசெய்து முதலில் உறுப்பினர் சேர்க்கையில் இணையவும். / This mobile number is not registered. Please Join Tamil Sangam first.'
      });
    }

    const result = await generateAndSaveOtp(cleanMobile, purpose, email);
    res.json({
      success: true,
      message: result.smsDelivered
        ? 'OTP dispatched via SMS to user mobile'
        : result.emailDelivered
          ? `OTP dispatched via free Email to ${result.emailSentTo}`
          : 'OTP generated (SMS gateway requires verification/credits)',
      mobile: result.cleanMobile,
      expiresAt: result.expiresAt,
      isRealSmsActive: result.isRealSmsGatewayActive,
      smsDelivered: result.smsDelivered,
      smsError: result.smsError,
      emailSentTo: result.emailSentTo,
      emailDelivered: result.emailDelivered,
      isAlreadyRegistered: !!existingMember,
      existingMember: existingMember || null
    });
  } catch (err) {
    console.error('Error in send-otp:', err);
    res.status(500).json({ error: 'Failed to generate OTP' });
  }
});

// Step 2: Verify OTP
app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const { mobile, otp, purpose = 'LOGIN' } = req.body;
    if (!mobile || !otp) {
      return res.status(400).json({ error: 'Mobile number and OTP are required' });
    }

    const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
    if (!cleanMobile || cleanMobile.length !== 10) {
      return res.status(400).json({ error: 'சரியான 10 இலக்க மொபைல் எண் தேவை / Valid 10-digit mobile number is required' });
    }

    const cleanOtp = String(otp).trim();
    const verification = await verifyOtpCode(cleanMobile, cleanOtp, purpose);
    if (!verification.success) {
      return res.status(400).json({ error: verification.message });
    }

    const existingMember = await db.get(
      'SELECT * FROM members WHERE mobile = ? OR mobile LIKE ? ORDER BY createdAt DESC LIMIT 1',
      cleanMobile,
      `%${cleanMobile}`
    );

    res.json({
      success: true,
      message: 'OTP verified successfully',
      isAlreadyRegistered: !!existingMember,
      member: existingMember || null
    });
  } catch (err) {
    console.error('Error in verify-otp:', err);
    res.status(500).json({ error: 'Failed to verify OTP' });
  }
});

// Step 3: Member Login with OTP
app.post('/api/auth/member-login', async (req, res) => {
  try {
    const { mobile, otp } = req.body;
    if (!mobile) {
      return res.status(400).json({ error: 'Mobile number is required' });
    }
    if (!otp) {
      return res.status(400).json({ error: 'OTP எண் தேவை / OTP code is required for member login' });
    }

    const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
    if (!cleanMobile || cleanMobile.length !== 10) {
      return res.status(400).json({ error: 'சரியான 10 இலக்க மொபைல் எண் தேவை / Valid 10-digit mobile number is required' });
    }

    const cleanOtp = String(otp).trim();
    const verification = await verifyOtpCode(cleanMobile, cleanOtp, 'LOGIN');
    if (!verification.success) {
      return res.status(400).json({ error: verification.message });
    }

    const member = await db.get(
      'SELECT * FROM members WHERE mobile = ? OR mobile LIKE ? ORDER BY createdAt DESC LIMIT 1',
      cleanMobile,
      `%${cleanMobile}`
    );

    if (!member) {
      return res.status(404).json({
        success: false,
        notRegistered: true,
        error: 'உறுப்பினர் கணக்கு காணப்படவில்லை. தயவுசெய்து முதலில் உறுப்பினர் சேர்க்கையில் இணையவும். / Member account not found. Please join Tamil Sangam first.'
      });
    }

    await notifyMemberLogin({ member });

    res.json({
      success: true,
      member
    });
  } catch (err) {
    console.error('Error in member-login:', err);
    res.status(500).json({ error: 'Member login failed' });
  }
});

// Admin Login
app.post('/api/auth/admin-login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }

    const cleanUser = username.trim().toLowerCase();
    let admin = await db.get('SELECT * FROM admins WHERE LOWER(username) = ? AND password = ?', cleanUser, password);

    // Fallback default admin credentials
    if (!admin && password === 'p@$$word' && (cleanUser === 'superadmin' || cleanUser === 'admin')) {
      admin = await db.get('SELECT * FROM admins WHERE role = ? LIMIT 1', 'SUPER_ADMIN');
    }

    if (!admin) {
      return res.status(401).json({ error: 'Invalid Username or Password' });
    }

    res.json({
      success: true,
      admin
    });
  } catch (err) {
    console.error('Error in admin-login:', err);
    res.status(500).json({ error: 'Admin login failed' });
  }
});

// ==========================================
// 3. MEMBERSHIP & REGISTRATION APIS
// ==========================================

// Get all members with optional filters
app.get('/api/members', async (req, res) => {
  try {
    const { district, status, search } = req.query;
    let query = 'SELECT * FROM members WHERE 1=1';
    const params = [];

    if (district && district !== 'ALL') {
      query += ' AND district = ?';
      params.push(district);
    }

    if (status && status !== 'ALL') {
      query += ' AND status = ?';
      params.push(status);
    }

    if (search) {
      query += " AND (LOWER(fullName) LIKE LOWER(?) OR LOWER(COALESCE(membershipNumber, '')) LIKE LOWER(?) OR mobile LIKE ? OR LOWER(district) LIKE LOWER(?))";
      const s = `%${search}%`;
      params.push(s, s, s, s);
    }

    query += ' ORDER BY createdAt DESC';
    const members = await db.all(query, ...params);
    res.json(members);
  } catch (err) {
    console.error('Error fetching members:', err);
    res.status(500).json({ error: 'Failed to fetch members' });
  }
});

// Get member by ID or Membership Number or Mobile
app.get('/api/members/:id', async (req, res) => {
  try {
    const cleanId = req.params.id.trim();
    const member = await db.get(`
      SELECT * FROM members 
      WHERE id = ? OR membershipNumber = ? OR mobile = ? OR mobile LIKE ?
      LIMIT 1
    `, cleanId, cleanId, cleanId, `%${cleanId}`);

    if (!member) {
      return res.status(404).json({ error: 'Member not found' });
    }
    res.json(member);
  } catch (err) {
    console.error('Error fetching member:', err);
    res.status(500).json({ error: 'Failed to fetch member' });
  }
});

function isValidTransactionRef(txn, allowRazorpay = true) {
  const clean = String(txn || '').trim();
  if (allowRazorpay && /^pay_[A-Za-z0-9]{10,40}$/.test(clean)) return true;
  if (!/^[A-Za-z0-9_-]{10,36}$/.test(clean)) return false;
  const upper = clean.toUpperCase();
  if (/^(.)\1+$/.test(upper)) return false; // e.g. 0000000000, 1111111111
  if (['1234567890', '0123456789', '123456789012', 'TEST123456', 'DUMMY12345', 'FAKE123456', 'SAMPLE1234'].includes(upper)) {
    return false;
  }
  if (/^(TEST|FAKE|DUMMY|DEMO|SAMPLE)/i.test(upper)) return false;
  return true;
}

async function resolveRazorpayCreds() {
  const keyId = (process.env.RAZORPAY_KEY_ID || (await getSetting('razorpay_key_id')) || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || (await getSetting('razorpay_key_secret')) || '').trim();
  return { keyId, keySecret, enabled: Boolean(keyId && keySecret) };
}

async function verifyRazorpayPaymentServer({ orderId, paymentId, signature, expectedAmountInr }) {
  const { keyId, keySecret, enabled } = await resolveRazorpayCreds();
  if (!enabled) {
    throw new Error('Razorpay payment gateway is not configured on server.');
  }
  if (!orderId || !paymentId || !signature) {
    throw new Error('Incomplete Razorpay payment proof.');
  }

  const expectedSig = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const sigBuf = Buffer.from(String(signature).trim(), 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error('Invalid Razorpay cryptographic signature. Payment could not be verified.');
  }

  const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const payRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: authHeader }
  });
  const payData = await payRes.json().catch(() => ({}));
  if (!payRes.ok) {
    throw new Error(payData?.error?.description || 'Failed to verify payment status with Razorpay.');
  }
  if (!['captured', 'authorized'].includes(String(payData.status || '').toLowerCase())) {
    throw new Error(`Payment not completed on Razorpay (status: ${payData.status || 'unknown'}).`);
  }
  const minPaise = Math.round(Number(expectedAmountInr || 0) * 100);
  if (minPaise > 0 && Number(payData.amount || 0) < minPaise) {
    throw new Error('Paid amount on Razorpay does not match the required fee.');
  }
  return { verified: true, payment: payData };
}

// Payment Gateway Status & Razorpay Order / Verification
app.get('/api/payments/gateway-status', async (req, res) => {
  try {
    const creds = await resolveRazorpayCreds();
    res.json({
      razorpayEnabled: creds.enabled,
      razorpayKeyId: creds.enabled ? creds.keyId : ''
    });
  } catch {
    res.json({ razorpayEnabled: false, razorpayKeyId: '' });
  }
});

app.post('/api/payments/razorpay/create-order', async (req, res) => {
  try {
    const { amount, receipt, notes } = req.body || {};
    const inrAmount = Number(amount);
    if (!inrAmount || Number.isNaN(inrAmount) || inrAmount <= 0) {
      return res.status(400).json({ error: 'Valid payable amount (INR) is required.' });
    }

    const creds = await resolveRazorpayCreds();
    if (!creds.enabled) {
      return res.status(400).json({
        error: 'Live Razorpay Gateway keys are not configured. Configure Razorpay Key ID & Secret in Admin Payment Settings.'
      });
    }

    const authHeader = 'Basic ' + Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64');
    const amountPaise = Math.round(inrAmount * 100);
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: String(receipt || `TS-${Date.now()}`).slice(0, 40),
        notes: notes || {}
      })
    });

    const orderData = await rzpRes.json().catch(() => ({}));
    if (!rzpRes.ok || !orderData.id) {
      return res.status(400).json({ error: orderData?.error?.description || 'Failed to create Razorpay order.' });
    }

    res.json({
      success: true,
      orderId: orderData.id,
      amountPaise: orderData.amount,
      currency: orderData.currency || 'INR',
      keyId: creds.keyId
    });
  } catch (err) {
    console.error('Error creating Razorpay order:', err);
    res.status(500).json({ error: 'Failed to create Razorpay order' });
  }
});

app.post('/api/payments/razorpay/verify', async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, expectedAmount } = req.body || {};
    const verification = await verifyRazorpayPaymentServer({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      expectedAmountInr: expectedAmount
    });

    res.json({
      success: true,
      verified: verification.verified,
      paymentStatus: 'VERIFIED',
      transactionId: razorpay_payment_id
    });
  } catch (err) {
    res.status(400).json({ success: false, verified: false, error: err.message });
  }
});

// Step 2 Gate: Verify Mobile OTP + Membership Fee + Wing Fee before Registration Form
app.post('/api/payments/verify-membership', async (req, res) => {
  try {
    const {
      mobile,
      categoryId,
      pasaraiId,
      paymentMethod,
      transactionId,
      amount,
      paymentConfirmed,
      paymentProofUrl,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature
    } = req.body || {};

    const cleanMobile = String(mobile || '').replace(/\D/g, '').slice(-10);
    if (!cleanMobile || cleanMobile.length !== 10) {
      return res.status(400).json({ error: 'சரியான 10 இலக்க மொபைல் எண் தேவை / Valid 10-digit mobile number is required.' });
    }

    const verifiedOtp = await db.get(
      "SELECT id FROM otps WHERE mobile = ? AND purpose = 'REGISTRATION' AND verified = 1 ORDER BY createdAt DESC LIMIT 1",
      cleanMobile
    );
    if (!verifiedOtp) {
      return res.status(403).json({
        error: 'முதலில் உங்கள் கைபேசி எண்ணிற்கு OTP சரிபார்ப்பு செய்யவும் / Please verify your mobile OTP before paying membership fee.'
      });
    }

    const category = categoryId ? await db.get('SELECT * FROM categories WHERE id = ?', categoryId) : null;
    const wing = pasaraiId ? await db.get('SELECT * FROM pasarai WHERE id = ?', pasaraiId) : null;

    const categoryFee = Number(category?.fee || 0);
    const wingFee = Number(wing?.fee ?? 0);
    const expectedTotal = categoryFee + wingFee;
    const paidAmount = Number(amount);

    if (!paidAmount || Number.isNaN(paidAmount) || paidAmount <= 0) {
      return res.status(400).json({ error: 'சரியான கட்டணத் தொகை தேவை / Valid payable amount is required.' });
    }
    if (expectedTotal > 0 && paidAmount < expectedTotal) {
      return res.status(400).json({
        error: `உறுப்பினர் + பாசறை கட்டணம் ₹${expectedTotal} முழுமையாக செலுத்தப்பட வேண்டும் / Full fee of ₹${expectedTotal} (Category ₹${categoryFee} + Wing ₹${wingFee}) is required.`
      });
    }

    let finalPaymentStatus = 'PENDING_VERIFICATION';
    let cleanTxn = String(transactionId || '').trim();

    const gateway = await resolveRazorpayCreds();
    if (razorpayOrderId && razorpayPaymentId && razorpaySignature) {
      await verifyRazorpayPaymentServer({
        orderId: razorpayOrderId,
        paymentId: razorpayPaymentId,
        signature: razorpaySignature,
        expectedAmountInr: paidAmount
      });
      finalPaymentStatus = 'VERIFIED';
      cleanTxn = razorpayPaymentId;
    } else {
      if (gateway.enabled) {
        return res.status(400).json({
          error: 'Razorpay payment must be completed online before proceeding.'
        });
      }
      if (!paymentConfirmed) {
        return res.status(400).json({
          error: 'கட்டணம் செலுத்தியதை உறுதிப்படுத்தவும் / Please complete and confirm the payment first.'
        });
      }
      if (!isValidTransactionRef(cleanTxn, false)) {
        return res.status(400).json({
          error: 'உண்மையான 10-30 இலக்க UPI UTR / வங்கி பரிவர்த்தனை எண்ணை உள்ளிடவும் (TEST/123456 போன்றவை ஏற்கப்படாது) / Enter a valid 10–30 char real UPI UTR or Bank Reference number.'
        });
      }
    }

    const duplicateTxn = await db.get(
      'SELECT id FROM members WHERE LOWER(paymentTransactionId) = LOWER(?) LIMIT 1',
      cleanTxn
    );
    if (duplicateTxn) {
      return res.status(409).json({
        error: 'இந்த Transaction ID / UTR ஏற்கனவே பயன்படுத்தப்பட்டுள்ளது / This Transaction ID / UTR has already been used.'
      });
    }

    const today = new Date().toISOString().split('T')[0];
    res.json({
      success: true,
      verified: finalPaymentStatus === 'VERIFIED',
      paymentStatus: finalPaymentStatus,
      message: finalPaymentStatus === 'VERIFIED'
        ? 'Real payment verified via Razorpay. You may proceed to complete membership.'
        : 'UTR proof recorded (Pending Admin Bank Verification). Complete your profile; real payment will be verified before membership approval.',
      payment: {
        transactionId: cleanTxn,
        paymentMethod: paymentMethod || 'UPI / GPay',
        amount: paidAmount,
        categoryId: category?.id || categoryId || 'CAT-GEN',
        categoryName: category?.name || 'General Member',
        pasaraiId: wing?.id || pasaraiId || 'PAS-01',
        pasaraiName: wing?.nameTamil || wing?.name || 'இளைஞர் பாசறை',
        wingFee,
        paymentDate: today,
        paymentStatus: finalPaymentStatus,
        paymentProofUrl: paymentProofUrl || '',
        razorpayOrderId: razorpayOrderId || '',
        razorpayPaymentId: razorpayPaymentId || '',
        razorpaySignature: razorpaySignature || ''
      }
    });
  } catch (err) {
    console.error('Error verifying membership payment:', err);
    res.status(400).json({ error: err.message || 'Failed to verify membership payment' });
  }
});

// Create new Member Application (ONLY after OTP + Payment submission/verification)
app.post('/api/members', async (req, res) => {
  try {
    const appData = req.body;
    const id = `APP-${Date.now().toString().slice(-4)}`;
    const today = new Date().toISOString().split('T')[0];

    const cleanMobile = String(appData.mobile || '').replace(/\D/g, '').slice(-10);
    if (!cleanMobile || cleanMobile.length !== 10) {
      return res.status(400).json({ error: 'Valid 10-digit mobile number is required.' });
    }

    const verifiedOtp = await db.get(
      "SELECT id FROM otps WHERE mobile = ? AND purpose = 'REGISTRATION' AND verified = 1 ORDER BY createdAt DESC LIMIT 1",
      cleanMobile
    );
    if (!verifiedOtp) {
      return res.status(403).json({
        error: 'கைபேசி OTP சரிபார்ப்பு இல்லாமல் உறுப்பினர் ஆக முடியாது / Mobile OTP verification is required before becoming a member.'
      });
    }

    let cleanTxn = String(appData.paymentTransactionId || '').trim();
    const paidAmount = Number(appData.paymentAmount);
    if (!(paidAmount > 0)) {
      return res.status(400).json({
        error: 'உறுப்பினர் கட்டணம் செலுத்தப்பட்ட பின்னரே உறுப்பினர் ஆக முடியும் / Payment must be completed before registration can be submitted.'
      });
    }

    let serverPaymentStatus = 'PENDING_VERIFICATION';
    if (appData.razorpayOrderId && appData.razorpayPaymentId && appData.razorpaySignature) {
      await verifyRazorpayPaymentServer({
        orderId: appData.razorpayOrderId,
        paymentId: appData.razorpayPaymentId,
        signature: appData.razorpaySignature,
        expectedAmountInr: paidAmount
      });
      serverPaymentStatus = 'VERIFIED';
      cleanTxn = appData.razorpayPaymentId;
    } else if (!isValidTransactionRef(cleanTxn, false)) {
      return res.status(400).json({
        error: 'உண்மையான 10-30 இலக்க UPI UTR / வங்கி பரிவர்த்தனை எண் தேவை / Valid 10–30 char real Transaction ID / UTR is required.'
      });
    }

    const duplicateTxn = await db.get(
      'SELECT id FROM members WHERE LOWER(paymentTransactionId) = LOWER(?) LIMIT 1',
      cleanTxn
    );
    if (duplicateTxn) {
      return res.status(409).json({
        error: 'இந்த Transaction ID / UTR ஏற்கனவே பயன்படுத்தப்பட்டுள்ளது / This Transaction ID / UTR has already been used.'
      });
    }

    const cat = appData.categoryId ? await db.get('SELECT * FROM categories WHERE id = ?', appData.categoryId) : null;
    const wing = appData.pasaraiId ? await db.get('SELECT * FROM pasarai WHERE id = ?', appData.pasaraiId) : null;
    const minRequired = Number(cat?.fee || 0) + Number(wing?.fee ?? 0);
    if (minRequired > 0 && paidAmount < minRequired) {
      return res.status(400).json({
        error: `Paid amount (₹${paidAmount}) is less than required Category + Wing fee (₹${minRequired}).`
      });
    }

    // NOTE: ID Card Number (membershipNumber) is ONLY generated when Admin approves!
    await db.run(`
      INSERT INTO members (
        id, membershipNumber, mobileVerified, fullName, nameTamil, dob, gender, guardianName,
        occupation, education, bloodGroup, mobile, whatsapp, email, altMobile, doorNo, street,
        village, postOffice, taluk, district, state, pincode, country, aadhaarNumber, aadhaarDocUrl,
        photoUrl, categoryId, categoryName, pasaraiId, pasaraiName, paymentMethod, paymentAmount,
        paymentTransactionId, paymentDate, paymentStatus, paymentProofUrl, status, joiningDate, validityDate, rejectionReason, qrCodeData
      ) VALUES (
        ?, NULL, 1, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, 'PENDING', ?, NULL, '', ''
      )
    `,
      id,
      appData.fullName,
      appData.nameTamil || '',
      appData.dob || '',
      appData.gender || 'Male',
      appData.guardianName || '',
      appData.occupation || '',
      appData.education || '',
      appData.bloodGroup || '',
      appData.mobile,
      appData.whatsapp || appData.mobile,
      appData.email || '',
      appData.altMobile || '',
      appData.doorNo || '',
      appData.street || '',
      appData.village || '',
      appData.postOffice || '',
      appData.taluk || '',
      appData.district || 'Chennai',
      appData.state || 'Tamil Nadu',
      appData.pincode || '',
      appData.country || 'India',
      appData.aadhaarNumber || '',
      appData.aadhaarDocUrl || '',
      appData.photoUrl || '',
      appData.categoryId || 'CAT-GEN',
      appData.categoryName || 'General Member',
      appData.pasaraiId || 'PAS-01',
      appData.pasaraiName || 'இளைஞர் பாசறை',
      appData.paymentMethod || 'UPI / GPay',
      paidAmount,
      cleanTxn,
      appData.paymentDate || today,
      serverPaymentStatus,
      appData.paymentProofUrl || '',
      today
    );

    const created = await db.get('SELECT * FROM members WHERE id = ?', id);

    // Send "Payment Successful" Email/SMS ONLY if payment was cryptographically VERIFIED!
    // If manual UTR (PENDING_VERIFICATION), only alert District Admin to verify bank credit first.
    if (serverPaymentStatus === 'VERIFIED') {
      await notifyMembershipPayment({
        member: created,
        amount: created.paymentAmount,
        paymentMethod: created.paymentMethod,
        transactionId: created.paymentTransactionId
      });
    } else {
      await notifyAdmin({
        title: `Verify Membership UTR: ${created.id} (${created.district})`,
        message: `${created.fullName} (+91 ${created.mobile}) submitted UTR ${created.paymentTransactionId} for ₹${created.paymentAmount}. Check bank account and confirm payment before approving.`,
        type: 'MEMBERSHIP',
        recipientMobile: created.mobile,
        district: created.district,
        districtOnly: true,
        subject: `Bank Verification Required - Membership ${created.id} (UTR: ${created.paymentTransactionId})`
      });
    }

    res.status(201).json({
      success: true,
      paymentStatus: serverPaymentStatus,
      message: serverPaymentStatus === 'VERIFIED'
        ? 'Payment verified. Application submitted to District Admin for approval.'
        : 'Application submitted with UTR proof. Pending bank payment verification by District Admin.',
      member: created
    });
  } catch (err) {
    console.error('Error creating member:', err);
    res.status(500).json({ error: err.message || 'Failed to create member application' });
  }
});

// Helper to verify ONLY the member's District Admin can approve/reject (Super Admin cannot)
async function verifyDistrictAdminPermission(req, member) {
  const { adminId, adminRole, adminDistrict } = req.body || {};
  let resolvedRole = adminRole;
  let resolvedDistrict = adminDistrict;

  if (adminId) {
    const dbAdmin = await db.get('SELECT role, district FROM admins WHERE id = ?', adminId);
    if (dbAdmin) {
      resolvedRole = dbAdmin.role;
      resolvedDistrict = dbAdmin.district;
    }
  }

  if (resolvedRole === 'SUPER_ADMIN' || (resolvedRole && resolvedRole !== 'DISTRICT_ADMIN')) {
    return {
      allowed: false,
      status: 403,
      error: `Super Admin cannot approve or reject members. Only the ${member.district} District Admin can review and approve this application.`
    };
  }

  if (resolvedRole === 'DISTRICT_ADMIN') {
    if (!resolvedDistrict || resolvedDistrict.toLowerCase() !== String(member.district || '').toLowerCase()) {
      return {
        allowed: false,
        status: 403,
        error: `Access denied: Only ${member.district} District Admin can approve or reject members from ${member.district}.`
      };
    }
  }

  return { allowed: true };
}

// District Admin confirms real bank/UPI payment received for a Member
app.put('/api/members/:id/verify-payment', async (req, res) => {
  try {
    const member = await db.get('SELECT * FROM members WHERE id = ?', req.params.id);
    if (!member) {
      return res.status(404).json({ error: 'Member not found' });
    }
    const perm = await verifyDistrictAdminPermission(req, member);
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }

    await db.run(
      "UPDATE members SET paymentStatus = 'VERIFIED', updatedAt = CURRENT_TIMESTAMP WHERE id = ?",
      member.id
    );
    const updated = await db.get('SELECT * FROM members WHERE id = ?', member.id);

    await notifyMembershipPayment({
      member: updated,
      amount: updated.paymentAmount,
      paymentMethod: updated.paymentMethod,
      transactionId: updated.paymentTransactionId
    });

    res.json({ success: true, message: 'Member payment verified and Payment Successful email/SMS sent.', member: updated });
  } catch (err) {
    console.error('Error verifying member payment:', err);
    res.status(500).json({ error: 'Failed to verify member payment' });
  }
});

// Admin approves Member Application
app.put('/api/members/:id/approve', async (req, res) => {
  try {
    const memberId = req.params.id;
    const member = await db.get('SELECT * FROM members WHERE id = ?', memberId);
    if (!member) {
      return res.status(404).json({ error: 'Member not found' });
    }

    const perm = await verifyDistrictAdminPermission(req, member);
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }

    if (!member.paymentTransactionId || !(Number(member.paymentAmount) > 0)) {
      return res.status(400).json({ error: 'Member payment has not been completed yet. Verification requires payment completion first.' });
    }
    if (member.paymentStatus && member.paymentStatus !== 'VERIFIED') {
      return res.status(400).json({
        error: 'Real payment has not been confirmed yet. Please click "Confirm Payment Received" after verifying bank/UPI credit before approving this member.'
      });
    }

    // Generate Sequential Membership Number
    const approvedRow = await db.get("SELECT COUNT(*) as count FROM members WHERE status = 'APPROVED'");
    const approvedCount = Number(approvedRow?.count || 0) + 1;
    const seqStr = String(approvedCount).padStart(6, '0');
    
    const idFormatSetting = await db.get("SELECT value FROM settings WHERE key = 'id_format'");
    const idFormat = idFormatSetting ? idFormatSetting.value : 'TS-TN-2026-{SEQ}';
    const memNum = idFormat.replace('{SEQ}', seqStr);

    const today = new Date().toISOString().split('T')[0];
    
    // Calculate validity based on category
    let valMonths = 12;
    if (member.categoryId) {
      const cat = await db.get('SELECT validityMonths FROM categories WHERE id = ?', member.categoryId);
      if (cat && cat.validityMonths) valMonths = Number(cat.validityMonths);
    }
    const expDate = new Date();
    expDate.setMonth(expDate.getMonth() + valMonths);
    const validityStr = expDate.toISOString().split('T')[0];

    const qrData = `VERIFIED|${memNum}|${member.fullName}|${member.district}|${member.categoryName}`;

    await db.run(`
      UPDATE members SET
        status = 'APPROVED',
        membershipNumber = ?,
        joiningDate = ?,
        validityDate = ?,
        qrCodeData = ?,
        updatedAt = CURRENT_TIMESTAMP
      WHERE id = ?
    `, memNum, today, validityStr, qrData, memberId);

    const approvedMember = await db.get('SELECT * FROM members WHERE id = ?', memberId);

    // Trigger Approval Notification & SMS / WhatsApp to User
    await notifyMembershipApproval({ member: approvedMember });

    res.json({
      success: true,
      message: `Membership approved. Member ID assigned: ${memNum}`,
      member: approvedMember
    });
  } catch (err) {
    console.error('Error approving member:', err);
    res.status(500).json({ error: 'Failed to approve member' });
  }
});

// Admin rejects Member Application
app.put('/api/members/:id/reject', async (req, res) => {
  try {
    const memberId = req.params.id;
    const { reason = 'Incomplete documentation' } = req.body || {};

    const member = await db.get('SELECT * FROM members WHERE id = ?', memberId);
    if (!member) {
      return res.status(404).json({ error: 'Member not found' });
    }

    const perm = await verifyDistrictAdminPermission(req, member);
    if (!perm.allowed) {
      return res.status(perm.status).json({ error: perm.error });
    }

    await db.run(`
      UPDATE members SET
        status = 'REJECTED',
        rejectionReason = ?,
        updatedAt = CURRENT_TIMESTAMP
      WHERE id = ?
    `, reason, memberId);

    const rejectedMember = await db.get('SELECT * FROM members WHERE id = ?', memberId);

    // Trigger Rejection Notification & Message
    await notifyMembershipRejection({ member: rejectedMember, reason });

    res.json({
      success: true,
      message: 'Application rejected',
      member: rejectedMember
    });
  } catch (err) {
    console.error('Error rejecting member:', err);
    res.status(500).json({ error: 'Failed to reject member' });
  }
});

// Delete member (District Admin only — Super Admin is strictly read-only)
app.delete('/api/members/:id', async (req, res) => {
  try {
    const memberId = req.params.id;
    const adminId = req.body?.adminId || req.query?.adminId;
    let resolvedRole = req.body?.adminRole || req.query?.adminRole;

    if (adminId) {
      const dbAdmin = await db.get('SELECT role FROM admins WHERE id = ?', adminId);
      if (dbAdmin) resolvedRole = dbAdmin.role;
    }

    if (resolvedRole === 'SUPER_ADMIN') {
      return res.status(403).json({
        error: 'Super Admin has read-only access for members and cannot delete member records.'
      });
    }

    await db.run('DELETE FROM members WHERE id = ?', memberId);
    res.json({ success: true, message: 'Member deleted successfully' });
  } catch (err) {
    console.error('Error deleting member:', err);
    res.status(500).json({ error: 'Failed to delete member' });
  }
});

// ==========================================
// 4. DONATIONS APIS
// ==========================================

app.get('/api/donations', async (req, res) => {
  try {
    const donations = await db.all('SELECT * FROM donations ORDER BY createdAt DESC');
    res.json(donations);
  } catch (err) {
    console.error('Error fetching donations:', err);
    res.status(500).json({ error: 'Failed to fetch donations' });
  }
});

app.post('/api/donations', async (req, res) => {
  try {
    const data = req.body || {};
    const parsedAmount = parseFloat(data.amount);
    if (!parsedAmount || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ error: 'சரியான நன்கொடைத் தொகை தேவை / Valid donation amount is required.' });
    }

    let serverPaymentStatus = 'PENDING_VERIFICATION';
    let cleanTxn = String(data.transactionId || '').trim();

    if (data.razorpayOrderId && data.razorpayPaymentId && data.razorpaySignature) {
      await verifyRazorpayPaymentServer({
        orderId: data.razorpayOrderId,
        paymentId: data.razorpayPaymentId,
        signature: data.razorpay_signature || data.razorpaySignature,
        expectedAmountInr: parsedAmount
      });
      serverPaymentStatus = 'VERIFIED';
      cleanTxn = data.razorpayPaymentId;
    } else {
      const gateway = await resolveRazorpayCreds();
      if (gateway.enabled) {
        return res.status(400).json({
          error: 'Razorpay online payment must be completed before submitting donation.'
        });
      }
      if (!data.paymentConfirmed) {
        return res.status(400).json({
          error: 'கட்டணம் செலுத்தப்பட்ட பின்னரே நன்கொடை உறுதி செய்யப்படும் / Donation payment must be completed and confirmed first.'
        });
      }
      if (!isValidTransactionRef(cleanTxn, false)) {
        return res.status(400).json({
          error: 'உண்மையான 10-30 இலக்க UPI UTR / வங்கி பரிவர்த்தனை எண்ணை உள்ளிடவும் (TEST/123456 போன்றவை ஏற்கப்படாது) / Valid 10–30 char real UPI UTR or Bank Ref is required.'
        });
      }
    }

    const duplicateTxn = await db.get(
      'SELECT id FROM donations WHERE LOWER(transactionId) = LOWER(?) LIMIT 1',
      cleanTxn
    );
    if (duplicateTxn) {
      return res.status(409).json({
        error: 'இந்த Transaction ID / UTR ஏற்கனவே பதிவு செய்யப்பட்டுள்ளது / This Transaction ID / UTR has already been recorded.'
      });
    }

    const donRow = await db.get('SELECT COUNT(*) as count FROM donations');
    const donCount = Number(donRow?.count || 0) + 1;
    const seq = String(donCount).padStart(6, '0');
    const receiptNum = `TS-DON-2026-${seq}`;
    const id = `DON-${Date.now().toString().slice(-4)}`;
    const dateStr = data.date || new Date().toISOString().split('T')[0];

    await db.run(`
      INSERT INTO donations (id, receiptNumber, donorName, mobile, whatsapp, email, address, amount, purpose, paymentMethod, transactionId, paymentStatus, paymentProofUrl, date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      id,
      receiptNum,
      data.donorName || 'Anonymous Donor',
      data.mobile || '',
      data.whatsapp || data.mobile || '',
      data.email || '',
      data.address || '',
      parsedAmount,
      data.purpose || 'General Sangam Social Service',
      data.paymentMethod || 'UPI / GPay / QR',
      cleanTxn,
      serverPaymentStatus,
      data.paymentProofUrl || '',
      dateStr
    );

    const donation = await db.get('SELECT * FROM donations WHERE id = ?', id);

    // Send "Payment Successful" Email & SMS ONLY when payment is truly VERIFIED (Razorpay)
    // Otherwise wait for Admin to confirm real bank/UPI credit!
    if (serverPaymentStatus === 'VERIFIED') {
      await notifyDonation({ donation });
    } else {
      await notifyAdmin({
        title: `Verify Donation Payment: ₹${donation.amount} (UTR: ${donation.transactionId})`,
        message: `Donor ${donation.donorName} (+91 ${donation.mobile || 'N/A'}) submitted UTR ${donation.transactionId} for ₹${donation.amount}. Confirm bank credit in Donations Ledger to dispatch Payment Successful email & SMS.`,
        type: 'DONATION',
        recipientMobile: donation.mobile || null,
        subject: `Verify Donation UTR ₹${donation.amount} - ${donation.receiptNumber}`
      });
    }

    res.status(201).json({
      success: true,
      paymentStatus: serverPaymentStatus,
      message: serverPaymentStatus === 'VERIFIED'
        ? 'Donation payment verified and receipt sent!'
        : 'Donation UTR proof submitted for bank verification. Payment Successful email & SMS will be sent once confirmed.',
      donation
    });
  } catch (err) {
    console.error('Error adding donation:', err);
    res.status(400).json({ error: err.message || 'Failed to add donation' });
  }
});

// Admin confirms real bank/UPI payment received for a Donation -> sends Payment Successful Email & SMS!
app.put('/api/donations/:id/verify-payment', async (req, res) => {
  try {
    const donation = await db.get('SELECT * FROM donations WHERE id = ?', req.params.id);
    if (!donation) {
      return res.status(404).json({ error: 'Donation not found' });
    }

    await db.run("UPDATE donations SET paymentStatus = 'VERIFIED' WHERE id = ?", donation.id);
    const updated = await db.get('SELECT * FROM donations WHERE id = ?', donation.id);

    await notifyDonation({ donation: updated });

    res.json({
      success: true,
      message: 'Donation payment confirmed! Payment Successful email & SMS sent to donor.',
      donation: updated
    });
  } catch (err) {
    console.error('Error verifying donation payment:', err);
    res.status(500).json({ error: 'Failed to verify donation payment' });
  }
});

app.delete('/api/donations/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM donations WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'Donation deleted successfully' });
  } catch (err) {
    console.error('Error deleting donation:', err);
    res.status(500).json({ error: 'Failed to delete donation' });
  }
});

// ==========================================
// 5. EVENTS APIS
// ==========================================

app.get('/api/events', async (req, res) => {
  try {
    const events = await db.all('SELECT * FROM events ORDER BY date ASC');
    res.json(events);
  } catch (err) {
    console.error('Error fetching events:', err);
    res.status(500).json({ error: 'Failed to fetch events' });
  }
});

app.post('/api/events', async (req, res) => {
  try {
    const data = req.body;
    const id = `EVT-${Date.now().toString().slice(-4)}`;
    await db.run(`
      INSERT INTO events (id, title, titleTamil, date, time, venue, district, description, registrationFee, maxParticipants, registeredCount, bannerUrl, pasaraiId)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `,
      id, data.title, data.titleTamil, data.date, data.time, data.venue,
      data.district, data.description, data.registrationFee || 0,
      data.maxParticipants || 500, data.bannerUrl, data.pasaraiId || ''
    );
    const event = await db.get('SELECT * FROM events WHERE id = ?', id);
    await notifyUsersAboutNewEvent({ event });
    res.status(201).json(event);
  } catch (err) {
    console.error('Error adding event:', err);
    res.status(500).json({ error: 'Failed to add event' });
  }
});

// List event registrations for a user (by mobile / email)
app.get('/api/events/registrations', async (req, res) => {
  try {
    const { mobile, email } = req.query;
    let query = 'SELECT * FROM event_registrations WHERE 1=1';
    const params = [];
    if (mobile || email) {
      const conds = [];
      if (mobile) {
        conds.push('memberMobile = ?');
        params.push(String(mobile).replace(/\D/g, '').slice(-10));
      }
      if (email) {
        conds.push('LOWER(memberEmail) = LOWER(?)');
        params.push(String(email).trim());
      }
      query += ` AND (${conds.join(' OR ')})`;
    }
    query += ' ORDER BY createdAt DESC';
    const rows = await db.all(query, ...params);
    res.json(rows);
  } catch (err) {
    console.error('Error fetching event registrations:', err);
    res.status(500).json({ error: 'Failed to fetch event registrations' });
  }
});

app.delete('/api/events/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM events WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'Event deleted' });
  } catch (err) {
    console.error('Error deleting event:', err);
    res.status(500).json({ error: 'Failed to delete event' });
  }
});

// Register for an Event & notify user
app.post('/api/events/:id/register', async (req, res) => {
  try {
    const eventId = req.params.id;
    const data = req.body || {};
    const cleanMobile = String(data.memberMobile || '').replace(/\D/g, '').slice(-10);
    if (!data.memberName || cleanMobile.length !== 10) {
      return res.status(400).json({ error: 'Name and valid 10-digit mobile number are required for event registration' });
    }

    const event = (await db.get('SELECT * FROM events WHERE id = ?', eventId)) || {
      id: eventId,
      title: data.eventTitle || 'Tamil Sangam Event',
      titleTamil: data.eventTitleTamil || data.eventTitle || 'தமிழ் சங்க நிகழ்வு',
      date: data.eventDate || new Date().toISOString().split('T')[0],
      venue: data.eventVenue || 'Tamil Nadu',
      district: data.district || 'Chennai',
      registrationFee: Number(data.amountPaid) || 0,
    };

    const regId = `EVREG-${Date.now().toString().slice(-6)}`;
    const regDate = new Date().toISOString().split('T')[0];
    const qrCode = `EVENT-VERIFIED|${regId}|${event.id}|${cleanMobile}`;

    await db.run(`
      INSERT INTO event_registrations (
        id, eventId, eventTitle, memberName, memberMobile, memberEmail, district, ticketsCount, amountPaid, registrationDate, qrCode
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      regId,
      event.id,
      event.title,
      String(data.memberName).trim(),
      cleanMobile,
      String(data.memberEmail || '').trim(),
      data.district || event.district || 'Chennai',
      Number(data.ticketsCount) || 1,
      Number(data.amountPaid ?? event.registrationFee ?? 0),
      regDate,
      qrCode
    );

    await db.run('UPDATE events SET registeredCount = COALESCE(registeredCount, 0) + 1 WHERE id = ?', event.id);

    const registration = await db.get('SELECT * FROM event_registrations WHERE id = ?', regId);
    await notifyEventRegistration({ event, registration });

    const updatedEvent = await db.get('SELECT * FROM events WHERE id = ?', event.id);
    res.status(201).json({
      success: true,
      message: 'Event registration confirmed and notification sent to user',
      registration,
      event: updatedEvent || event
    });
  } catch (err) {
    console.error('Error registering for event:', err);
    res.status(500).json({ error: 'Failed to register for event' });
  }
});

// ==========================================
// 6. NEWS APIS
// ==========================================

app.get('/api/news', async (req, res) => {
  try {
    const news = await db.all('SELECT * FROM news ORDER BY date DESC');
    res.json(news);
  } catch (err) {
    console.error('Error fetching news:', err);
    res.status(500).json({ error: 'Failed to fetch news' });
  }
});

app.post('/api/news', async (req, res) => {
  try {
    const data = req.body;
    const id = `NEWS-${Date.now().toString().slice(-4)}`;
    const dateStr = data.date || new Date().toISOString().split('T')[0];
    await db.run(`
      INSERT INTO news (id, title, titleTamil, category, date, summary, content, imageUrl)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, id, data.title, data.titleTamil, data.category, dateStr, data.summary, data.content, data.imageUrl);
    const item = await db.get('SELECT * FROM news WHERE id = ?', id);
    await notifyUsersAboutNewNews({ news: item });
    res.status(201).json(item);
  } catch (err) {
    console.error('Error adding news:', err);
    res.status(500).json({ error: 'Failed to add news' });
  }
});

app.delete('/api/news/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM news WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'News deleted' });
  } catch (err) {
    console.error('Error deleting news:', err);
    res.status(500).json({ error: 'Failed to delete news' });
  }
});

// ==========================================
// 7. CERTIFICATES APIS
// ==========================================

app.get('/api/certificates', async (req, res) => {
  try {
    const certs = await db.all('SELECT * FROM certificates ORDER BY createdAt DESC');
    res.json(certs);
  } catch (err) {
    console.error('Error fetching certificates:', err);
    res.status(500).json({ error: 'Failed to fetch certificates' });
  }
});

app.post('/api/certificates', async (req, res) => {
  try {
    const data = req.body;
    const certRow = await db.get('SELECT COUNT(*) as count FROM certificates');
    const count = Number(certRow?.count || 0) + 1;
    const seq = String(count).padStart(5, '0');
    const certNum = `TS-CERT-2026-${seq}`;
    const id = `CERT-${Date.now().toString().slice(-4)}`;
    const qrCode = `CERT-VERIFIED|${certNum}|${data.memberName}|${data.type}`;

    await db.run(`
      INSERT INTO certificates (id, certificateNumber, memberId, memberName, title, type, issueDate, issuedBy, description, qrCode)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      id, certNum, data.memberId || '', data.memberName, data.title,
      data.type || 'APPRECIATION', data.issueDate || new Date().toISOString().split('T')[0],
      data.issuedBy || 'Tamil Sangam State Headquarters', data.description || '', qrCode
    );

    const cert = await db.get('SELECT * FROM certificates WHERE id = ?', id);
    res.status(201).json(cert);
  } catch (err) {
    console.error('Error adding certificate:', err);
    res.status(500).json({ error: 'Failed to add certificate' });
  }
});

app.delete('/api/certificates/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM certificates WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'Certificate deleted' });
  } catch (err) {
    console.error('Error deleting certificate:', err);
    res.status(500).json({ error: 'Failed to delete certificate' });
  }
});

// ==========================================
// 8. ADMIN ACCOUNTS APIS
// ==========================================

app.get('/api/admins', async (req, res) => {
  try {
    const admins = await db.all('SELECT id, name, username, password, role, district, email, createdAt FROM admins ORDER BY createdAt ASC');
    res.json(admins);
  } catch (err) {
    console.error('Error fetching admins:', err);
    res.status(500).json({ error: 'Failed to fetch admins' });
  }
});

app.post('/api/admins', async (req, res) => {
  try {
    const data = req.body;
    const cleanUsername = String(data.username || '').toLowerCase().trim();
    const cleanEmail = String(data.email || '').trim();
    const existing = await db.get('SELECT id FROM admins WHERE LOWER(username) = ?', cleanUsername);
    if (existing) {
      return res.status(400).json({ error: 'Username already exists. Please choose another username.' });
    }

    const id = `ADMIN-${Date.now().toString().slice(-4)}`;
    const today = new Date().toISOString().split('T')[0];

    await db.run(`
      INSERT INTO admins (id, name, username, password, role, district, email, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
      id, data.name, cleanUsername,
      data.password, data.role || 'DISTRICT_ADMIN',
      data.district || 'Chennai', cleanEmail, today
    );

    const admin = await db.get('SELECT id, name, username, password, role, district, email, createdAt FROM admins WHERE id = ?', id);
    res.status(201).json(admin);
  } catch (err) {
    console.error('Error adding admin:', err);
    res.status(500).json({ error: 'Failed to add admin' });
  }
});

app.put('/api/admins/:id', async (req, res) => {
  try {
    const { email, name, password, district } = req.body || {};
    const existing = await db.get('SELECT * FROM admins WHERE id = ?', req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Admin account not found' });
    }
    await db.run(
      'UPDATE admins SET name = ?, password = ?, district = ?, email = ? WHERE id = ?',
      name !== undefined ? String(name).trim() : existing.name,
      password !== undefined && String(password).trim() ? String(password) : existing.password,
      district !== undefined ? String(district).trim() : existing.district,
      email !== undefined ? String(email).trim() : (existing.email || ''),
      req.params.id
    );
    const updated = await db.get('SELECT id, name, username, password, role, district, email, createdAt FROM admins WHERE id = ?', req.params.id);
    res.json(updated);
  } catch (err) {
    console.error('Error updating admin:', err);
    res.status(500).json({ error: 'Failed to update admin' });
  }
});

app.delete('/api/admins/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM admins WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'Admin account deleted' });
  } catch (err) {
    console.error('Error deleting admin:', err);
    res.status(500).json({ error: 'Failed to delete admin' });
  }
});

// ==========================================
// 9. CATEGORIES APIS
// ==========================================

app.get('/api/categories', async (req, res) => {
  try {
    const categories = await db.all('SELECT * FROM categories');
    res.json(categories);
  } catch (err) {
    console.error('Error fetching categories:', err);
    res.status(500).json({ error: 'Failed to fetch categories' });
  }
});

app.put('/api/categories/:id/fee', async (req, res) => {
  try {
    const { fee } = req.body;
    await db.run('UPDATE categories SET fee = ? WHERE id = ?', parseFloat(fee), req.params.id);
    res.json({ success: true, message: 'Category fee updated' });
  } catch (err) {
    console.error('Error updating category fee:', err);
    res.status(500).json({ error: 'Failed to update category fee' });
  }
});

// ==========================================
// 10. GALLERY APIS
// ==========================================

app.get('/api/gallery', async (req, res) => {
  try {
    const gallery = await db.all('SELECT * FROM gallery ORDER BY date DESC');
    res.json(gallery);
  } catch (err) {
    console.error('Error fetching gallery:', err);
    res.status(500).json({ error: 'Failed to fetch gallery' });
  }
});

app.post('/api/gallery', async (req, res) => {
  try {
    const data = req.body;
    const id = `GAL-${Date.now().toString().slice(-4)}`;
    const dateStr = data.date || new Date().toISOString().split('T')[0];

    await db.run(`
      INSERT INTO gallery (id, title, titleTamil, category, img, description, date)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, id, data.title, data.titleTamil || '', data.category || 'Events', data.img, data.description || '', dateStr);

    const item = await db.get('SELECT * FROM gallery WHERE id = ?', id);
    res.status(201).json(item);
  } catch (err) {
    console.error('Error adding gallery item:', err);
    res.status(500).json({ error: 'Failed to add gallery item' });
  }
});

app.delete('/api/gallery/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM gallery WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'Gallery item deleted' });
  } catch (err) {
    console.error('Error deleting gallery item:', err);
    res.status(500).json({ error: 'Failed to delete gallery item' });
  }
});

// ==========================================
// 11. PASARAI WINGS APIS
// ==========================================

app.get('/api/pasarai', async (req, res) => {
  try {
    const rows = await db.all('SELECT * FROM pasarai ORDER BY id ASC');
    const wings = rows.map(r => ({
      ...r,
      officeBearers: r.officeBearers ? JSON.parse(r.officeBearers) : []
    }));
    res.json(wings);
  } catch (err) {
    console.error('Error fetching pasarai:', err);
    res.status(500).json({ error: 'Failed to fetch pasarai' });
  }
});

app.get('/api/pasarai/:id', async (req, res) => {
  try {
    const row = await db.get('SELECT * FROM pasarai WHERE id = ?', req.params.id);
    if (!row) {
      return res.status(404).json({ error: 'Pasarai wing not found' });
    }
    res.json({
      ...row,
      officeBearers: row.officeBearers ? JSON.parse(row.officeBearers) : []
    });
  } catch (err) {
    console.error('Error fetching pasarai wing:', err);
    res.status(500).json({ error: 'Failed to fetch pasarai wing' });
  }
});

app.post('/api/pasarai', async (req, res) => {
  try {
    const data = req.body;
    const id = data.id || `PAS-${Date.now().toString().slice(-4)}`;
    const bearers = typeof data.officeBearers === 'string' ? data.officeBearers : JSON.stringify(data.officeBearers || []);

    await db.run(`
      INSERT INTO pasarai (id, name, nameTamil, description, descriptionTamil, officeBearers, memberCount, icon, category, image, fee)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, id, data.name, data.nameTamil, data.description, data.descriptionTamil, bearers, data.memberCount || 100, data.icon || 'Users', data.category || 'Youth', data.image || '', Number(data.fee ?? 100));

    const wing = await db.get('SELECT * FROM pasarai WHERE id = ?', id);
    res.status(201).json({
      ...wing,
      officeBearers: wing.officeBearers ? JSON.parse(wing.officeBearers) : []
    });
  } catch (err) {
    console.error('Error adding pasarai wing:', err);
    res.status(500).json({ error: 'Failed to add wing' });
  }
});

app.put('/api/pasarai/:id/fee', async (req, res) => {
  try {
    const fee = Number(req.body?.fee);
    if (Number.isNaN(fee) || fee < 0) {
      return res.status(400).json({ error: 'Valid wing fee is required.' });
    }
    await db.run('UPDATE pasarai SET fee = ? WHERE id = ?', fee, req.params.id);
    const updated = await db.get('SELECT * FROM pasarai WHERE id = ?', req.params.id);
    res.json({ success: true, wing: updated, message: 'Wing fee updated successfully' });
  } catch (err) {
    console.error('Error updating wing fee:', err);
    res.status(500).json({ error: 'Failed to update wing fee' });
  }
});

app.put('/api/pasarai/fees/bulk', async (req, res) => {
  try {
    const fees = Array.isArray(req.body?.fees) ? req.body.fees : [];
    for (const item of fees) {
      const f = Number(item.fee);
      if (item.id && !Number.isNaN(f) && f >= 0) {
        await db.run('UPDATE pasarai SET fee = ? WHERE id = ?', f, item.id);
      }
    }
    res.json({ success: true, message: 'All wing payment fees updated successfully' });
  } catch (err) {
    console.error('Error updating wing fees in bulk:', err);
    res.status(500).json({ error: 'Failed to update wing fees' });
  }
});

app.delete('/api/pasarai/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM pasarai WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'Pasarai wing deleted' });
  } catch (err) {
    console.error('Error deleting pasarai:', err);
    res.status(500).json({ error: 'Failed to delete wing' });
  }
});

// ==========================================
// 12. NOTIFICATIONS & DISPATCHED MESSAGES LOG
// ==========================================

app.get('/api/notifications', async (req, res) => {
  try {
    const { mobile, email, role } = req.query;
    let query = 'SELECT * FROM notifications WHERE 1=1';
    const params = [];

    if (mobile || email) {
      const conds = [];
      if (mobile) {
        conds.push('recipientMobile = ?');
        params.push(mobile);
      }
      if (email) {
        conds.push('LOWER(recipientEmail) = LOWER(?)');
        params.push(email);
      }
      conds.push("(recipientMobile IS NULL AND recipientEmail IS NULL AND targetRole = 'ALL')");
      query += ` AND (${conds.join(' OR ')}) AND targetRole != 'ADMIN'`;
    } else if (role) {
      query += " AND (targetRole = ? OR targetRole = 'ALL')";
      params.push(role);
    }

    query += ' ORDER BY createdAt DESC LIMIT 50';
    const notifications = await db.all(query, ...params);
    res.json(notifications);
  } catch (err) {
    console.error('Error fetching notifications:', err);
    res.status(500).json({ error: 'Failed to fetch notifications' });
  }
});

app.put('/api/notifications/:id/read', async (req, res) => {
  try {
    await db.run('UPDATE notifications SET isRead = 1 WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'Notification marked as read' });
  } catch (err) {
    console.error('Error updating notification:', err);
    res.status(500).json({ error: 'Failed to update notification' });
  }
});

app.delete('/api/notifications/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM notifications WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'Notification deleted' });
  } catch (err) {
    console.error('Error deleting notification:', err);
    res.status(500).json({ error: 'Failed to delete notification' });
  }
});

// Get Live Message Audit Logs (Simulated SMS / WhatsApp / Email)
app.get('/api/messages/logs', async (req, res) => {
  try {
    const logs = await db.all('SELECT * FROM messages_log ORDER BY createdAt DESC LIMIT 100');
    res.json(logs);
  } catch (err) {
    console.error('Error fetching message logs:', err);
    res.status(500).json({ error: 'Failed to fetch message logs' });
  }
});

app.delete(['/api/messages/:id', '/api/messages/logs/:id'], async (req, res) => {
  try {
    await db.run('DELETE FROM messages_log WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'Message log deleted' });
  } catch (err) {
    console.error('Error deleting message log:', err);
    res.status(500).json({ error: 'Failed to delete message log' });
  }
});

// ==========================================
// 13. CONTACT & INQUIRIES APIS
// ==========================================

// Submit new contact inquiry
app.post('/api/contact', async (req, res) => {
  try {
    const { name, mobile, email, district, message } = req.body;
    if (!name || !mobile || !message) {
      return res.status(400).json({ error: 'Name, mobile and message are required' });
    }

    const id = `INQ-${Date.now().toString().slice(-6)}`;
    const inquiry = {
      id,
      name: name.trim(),
      mobile: mobile.trim(),
      email: email?.trim() || '',
      district: district || 'Tamil Nadu',
      message: message.trim()
    };

    await db.run(`
      INSERT INTO contact_messages (id, name, mobile, email, district, message, status)
      VALUES (?, ?, ?, ?, ?, ?, 'NEW')
    `, inquiry.id, inquiry.name, inquiry.mobile, inquiry.email, inquiry.district, inquiry.message);

    // Notify User (SMS + Email) & Admin (In-app Notification + Email + SMS)
    await notifyContactSubmitted({ inquiry });

    res.status(201).json({
      success: true,
      message: 'Inquiry submitted successfully',
      id
    });
  } catch (err) {
    console.error('Error in post contact:', err);
    res.status(500).json({ error: 'Failed to submit contact message' });
  }
});

// Get all contact messages for admin
app.get('/api/contact', async (req, res) => {
  try {
    const messages = await db.all('SELECT * FROM contact_messages ORDER BY createdAt DESC');
    res.json(messages);
  } catch (err) {
    console.error('Error fetching contact messages:', err);
    res.status(500).json({ error: 'Failed to fetch contact messages' });
  }
});

// Resolve contact message & notify user
app.put('/api/contact/:id/resolve', async (req, res) => {
  try {
    const inquiry = await db.get('SELECT * FROM contact_messages WHERE id = ?', req.params.id);
    if (!inquiry) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }

    await db.run("UPDATE contact_messages SET status = 'RESOLVED' WHERE id = ?", req.params.id);
    const updatedInquiry = await db.get('SELECT * FROM contact_messages WHERE id = ?', req.params.id);

    await notifyContactResolved({ inquiry: updatedInquiry || inquiry });

    res.json({ success: true, message: 'Inquiry marked as resolved and notification sent to user', inquiry: updatedInquiry });
  } catch (err) {
    console.error('Error resolving contact message:', err);
    res.status(500).json({ error: 'Failed to resolve inquiry' });
  }
});

// Delete contact message
app.delete('/api/contact/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM contact_messages WHERE id = ?', req.params.id);
    res.json({ success: true, message: 'Inquiry deleted' });
  } catch (err) {
    console.error('Error deleting contact message:', err);
    res.status(500).json({ error: 'Failed to delete inquiry' });
  }
});

// Get SMS Gateway Status & Settings
app.get('/api/settings/sms', async (req, res) => {
  try {
    const fast2smsKey = process.env.FAST2SMS_API_KEY || (await getSetting('fast2sms_api_key'));
    const twofactorKey = process.env.TWOFACTOR_API_KEY || (await getSetting('twofactor_api_key'));
    const twilioSid = process.env.TWILIO_ACCOUNT_SID || (await getSetting('twilio_account_sid'));

    res.json({
      fast2smsConfigured: !!fast2smsKey,
      twofactorConfigured: !!twofactorKey,
      twilioConfigured: !!twilioSid,
      activeProvider: fast2smsKey ? 'Fast2SMS (India)' : twofactorKey ? '2Factor.in (India)' : twilioSid ? 'Twilio (Global)' : 'Simulated Gateway (Ready to Activate)',
      senderId: 'TAMSNG',
      instructions: {
        fast2sms: 'Sign up at fast2sms.com, get ₹50 free wallet credits and copy Dev API Key',
        twofactor: 'Sign up at 2factor.in, copy API Key (gives 100 free SMS OTPs)',
        twilio: 'Sign up at twilio.com, copy Account SID, Auth Token and Phone Number'
      }
    });
  } catch (err) {
    console.error('Error getting SMS settings:', err);
    res.status(500).json({ error: 'Failed to load SMS settings' });
  }
});

// Update SMS Gateway Settings
app.post('/api/settings/sms', async (req, res) => {
  try {
    const { fast2sms_api_key, twofactor_api_key, twilio_account_sid, twilio_auth_token, twilio_phone_number } = req.body;
    if (fast2sms_api_key !== undefined) await setSetting('fast2sms_api_key', fast2sms_api_key.trim());
    if (twofactor_api_key !== undefined) await setSetting('twofactor_api_key', twofactor_api_key.trim());
    if (twilio_account_sid !== undefined) await setSetting('twilio_account_sid', twilio_account_sid.trim());
    if (twilio_auth_token !== undefined) await setSetting('twilio_auth_token', twilio_auth_token.trim());
    if (twilio_phone_number !== undefined) await setSetting('twilio_phone_number', twilio_phone_number.trim());

    res.json({ success: true, message: 'SMS Gateway settings updated in database' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update SMS settings' });
  }
});

// Test Live SMS Dispatch endpoint
app.post('/api/settings/test-sms', async (req, res) => {
  try {
    const { mobile, email = '' } = req.body;
    const cleanMobile = mobile?.replace(/\D/g, '').slice(-10);
    if (!cleanMobile || cleanMobile.length !== 10) {
      return res.status(400).json({ error: 'சரியான 10 இலக்க மொபைல் எண் தேவை / Valid 10-digit mobile number required' });
    }
    const result = await generateAndSaveOtp(cleanMobile, 'TEST', email);
    res.json({
      success: result.smsDelivered,
      message: result.smsDelivered
        ? `Live SMS OTP sent to +91 ${cleanMobile}`
        : `SMS Gateway did not deliver (${result.smsError || 'Gateway not active'})`,
      mobile: cleanMobile,
      isRealSmsActive: result.isRealSmsGatewayActive,
      smsDelivered: result.smsDelivered,
      smsError: result.smsError,
      emailSentTo: result.emailSentTo,
      emailDelivered: result.emailDelivered
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Email (SMTP / HTTPS API) & Admin Notification Settings
app.get('/api/settings/email', async (req, res) => {
  try {
    const status = await getActiveEmailStatus();
    res.json(status);
  } catch (err) {
    console.error('Error loading email settings:', err);
    res.status(500).json({ error: 'Failed to load email settings' });
  }
});

// Update Email (SMTP / HTTPS API) & Admin Alert Settings
app.post('/api/settings/email', async (req, res) => {
  try {
    const {
      smtp_host,
      smtp_port,
      smtp_user,
      smtp_pass,
      smtp_from,
      admin_email,
      admin_mobile,
      brevo_api_key,
      resend_api_key,
      email_webhook_url
    } = req.body || {};

    if (smtp_host !== undefined) await setSetting('smtp_host', String(smtp_host).trim());
    if (smtp_port !== undefined) await setSetting('smtp_port', String(smtp_port).trim() || '587');
    if (smtp_user !== undefined) await setSetting('smtp_user', String(smtp_user).trim());
    if (smtp_pass !== undefined && String(smtp_pass).trim()) await setSetting('smtp_pass', String(smtp_pass).trim());
    if (smtp_from !== undefined) await setSetting('smtp_from', String(smtp_from).trim());
    if (admin_email !== undefined) await setSetting('admin_email', String(admin_email).trim());
    if (admin_mobile !== undefined) await setSetting('admin_mobile', String(admin_mobile).replace(/\D/g, '').slice(-10));
    if (brevo_api_key !== undefined && String(brevo_api_key).trim()) await setSetting('brevo_api_key', String(brevo_api_key).trim());
    if (resend_api_key !== undefined && String(resend_api_key).trim()) await setSetting('resend_api_key', String(resend_api_key).trim());
    if (email_webhook_url !== undefined) await setSetting('email_webhook_url', String(email_webhook_url).trim());

    resetEmailTransporter();
    res.json({ success: true, message: 'Email & Admin Alert settings saved in database' });
  } catch (err) {
    console.error('Error saving email settings:', err);
    res.status(500).json({ error: 'Failed to update email settings' });
  }
});

// Test Live Email Dispatch
app.post('/api/settings/test-email', async (req, res) => {
  try {
    const { email } = req.body || {};
    const result = await sendTestEmail(email);
    res.json({
      success: true,
      message: `Test email sent successfully to ${result.recipient} via ${result.provider}`,
      recipient: result.recipient,
      provider: result.provider
    });
  } catch (err) {
    console.error('Error sending test email:', err);
    res.status(400).json({ error: err.message || 'Failed to send test email' });
  }
});

// Payment Page Configuration Settings
const DEFAULT_PAYMENT_PAGE_CONFIG = {
  upiId: 'tamilsangam@upi',
  upiMerchantName: 'TamilSangamTN',
  bankName: 'State Bank of India (SBI)',
  bankAccountNumber: '402918273645',
  bankIfsc: 'SBIN0001234',
  paymentNote: 'Scan with GPay, PhonePe, Paytm, BHIM, or any UPI App',
  paymentNoteTamil: 'GPay, PhonePe, Paytm, BHIM அல்லது எந்த UPI செயலி மூலமும் QR ஸ்கேன் செய்து செலுத்தலாம்',
  enableUpi: true,
  enableCard: true,
  enableNetBanking: true
};

app.get('/api/settings/payment', async (req, res) => {
  try {
    const raw = await getSetting('payment_page_config');
    const parsed = raw ? JSON.parse(raw) : {};
    const creds = await resolveRazorpayCreds();
    res.json({
      ...DEFAULT_PAYMENT_PAGE_CONFIG,
      ...parsed,
      razorpayKeyId: creds.keyId || '',
      razorpaySecretConfigured: Boolean(creds.keySecret)
    });
  } catch (err) {
    console.error('Error loading payment settings:', err);
    res.json(DEFAULT_PAYMENT_PAGE_CONFIG);
  }
});

app.post('/api/settings/payment', async (req, res) => {
  try {
    const raw = await getSetting('payment_page_config');
    const existing = raw ? JSON.parse(raw) : {};
    const body = req.body || {};

    if (typeof body.razorpayKeyId === 'string') {
      await setSetting('razorpay_key_id', body.razorpayKeyId.trim());
    }
    if (typeof body.razorpayKeySecret === 'string' && body.razorpayKeySecret.trim()) {
      await setSetting('razorpay_key_secret', body.razorpayKeySecret.trim());
    }

    const { razorpayKeySecret: _ignoredSecret, ...safeBody } = body;
    const merged = {
      ...DEFAULT_PAYMENT_PAGE_CONFIG,
      ...existing,
      ...safeBody
    };
    await setSetting('payment_page_config', JSON.stringify(merged));
    const creds = await resolveRazorpayCreds();
    res.json({
      success: true,
      config: {
        ...merged,
        razorpayKeyId: creds.keyId || '',
        razorpaySecretConfigured: Boolean(creds.keySecret)
      },
      message: 'Payment page settings saved successfully'
    });
  } catch (err) {
    console.error('Error saving payment settings:', err);
    res.status(500).json({ error: 'Failed to save payment settings' });
  }
});

// Get Live Message / Dispatch Logs
app.get(['/api/messages', '/api/messages/logs'], async (req, res) => {
  try {
    const logs = await db.all('SELECT * FROM messages_log ORDER BY createdAt DESC LIMIT 50');
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch message logs' });
  }
});

// Return clean JSON 404 for unknown API endpoints
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

// Static production assets & SPA fallback
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.redirect('/api');
  });
}

// Initialize Database & Start Express Server
async function startServer() {
  try {
    await initDatabase();
    app.listen(PORT, () => {
      console.log(`\n======================================================`);
      console.log(`🚀 Tamil Sangam Backend Server running on port ${PORT}`);
      console.log(`📦 Database: ${dbLabel}`);
      console.log(`🔗 Web Application: http://localhost:${PORT}`);
      console.log(`🔗 API Dashboard:   http://localhost:${PORT}/api`);
      console.log(`🔗 Health Check:     http://localhost:${PORT}/api/health`);
      console.log(`======================================================\n`);
    });
  } catch (err) {
    console.error('❌ Failed to initialize database or start server:', err);
    process.exit(1);
  }
}

startServer();
