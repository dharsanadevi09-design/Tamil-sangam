import { db } from './db.js';
import nodemailer from 'nodemailer';
import crypto from 'crypto';

// Helper to read dynamic settings from database
export async function getSetting(key) {
  try {
    const row = await db.get('SELECT value FROM settings WHERE key = ?', key);
    return row ? row.value : null;
  } catch {
    return null;
  }
}

// Helper to save dynamic settings to database
export async function setSetting(key, value) {
  try {
    await db.run(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      key,
      value
    );
    return true;
  } catch {
    return false;
  }
}

// Lazily create Nodemailer Transporter if SMTP credentials exist
let emailTransporter = null;
let transporterChecked = false;

export function resetEmailTransporter() {
  emailTransporter = null;
  transporterChecked = false;
}

async function resolveSmtpConfig() {
  const smtpUser = (process.env.SMTP_USER || (await getSetting('smtp_user')) || '').trim();
  const smtpPass = (process.env.SMTP_PASS || (await getSetting('smtp_pass')) || '').trim();
  let smtpHost = (process.env.SMTP_HOST || (await getSetting('smtp_host')) || '').trim();
  if (!smtpHost && smtpUser.toLowerCase().endsWith('@gmail.com')) {
    smtpHost = 'smtp.gmail.com';
  }
  const smtpPort = Number(process.env.SMTP_PORT || (await getSetting('smtp_port'))) || 587;
  const secureSetting = process.env.SMTP_SECURE || (await getSetting('smtp_secure'));
  const smtpSecure = secureSetting === 'true' || smtpPort === 465;
  const rawFrom = (process.env.SMTP_FROM || (await getSetting('smtp_from')) || '').trim();
  const smtpFrom = rawFrom || (smtpUser ? `"தமிழ் சங்கம் தமிழ்நாடு" <${smtpUser}>` : '"தமிழ் சங்கம் தமிழ்நாடு" <noreply@tamilsangamtn.org>');
  const brevoApiKey = (process.env.BREVO_API_KEY || (await getSetting('brevo_api_key')) || '').trim();
  const resendApiKey = (process.env.RESEND_API_KEY || (await getSetting('resend_api_key')) || '').trim();
  const emailWebhookUrl = (process.env.EMAIL_WEBHOOK_URL || (await getSetting('email_webhook_url')) || '').trim();
  return { smtpHost, smtpPort, smtpSecure, smtpUser, smtpPass, smtpFrom, brevoApiKey, resendApiKey, emailWebhookUrl };
}

function parseFromAddress(smtpFrom, fallbackEmail) {
  const match = String(smtpFrom || '').match(/^(?:"?([^"<]+)"?\s*)?<([^>]+)>$/);
  if (match) {
    return { name: (match[1] || 'Tamil Sangam').trim(), email: match[2].trim() };
  }
  const email = String(smtpFrom || '').includes('@') ? String(smtpFrom).trim() : (fallbackEmail || 'noreply@tamilsangamtn.org');
  return { name: 'தமிழ் சங்கம் தமிழ்நாடு', email };
}

async function getEmailTransporter() {
  if (emailTransporter) return emailTransporter;
  if (transporterChecked) return null;
  transporterChecked = true;

  const { smtpHost, smtpPort, smtpSecure, smtpUser, smtpPass } = await resolveSmtpConfig();

  if (smtpHost && smtpUser && smtpPass) {
    try {
      emailTransporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
        auth: {
          user: smtpUser,
          pass: smtpPass
        }
      });
      console.log(`📧 SMTP Email Transporter configured successfully (${smtpHost}:${smtpPort})`);
    } catch (err) {
      console.warn('⚠️ SMTP Email Transporter setup error:', err.message);
    }
  }
  return emailTransporter;
}

async function sendViaBrevo({ to, subject, text, html, cfg }) {
  if (!cfg.brevoApiKey) return { attempted: false, sent: false };
  const sender = parseFromAddress(cfg.smtpFrom, cfg.smtpUser);
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'content-type': 'application/json',
      'api-key': cfg.brevoApiKey
    },
    body: JSON.stringify({
      sender,
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html || `<p>${text}</p>`
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Brevo API error (${res.status})`);
  }
  return { attempted: true, sent: true, provider: 'Brevo HTTPS API', messageId: data.messageId };
}

async function sendViaResend({ to, subject, text, html, cfg }) {
  if (!cfg.resendApiKey) return { attempted: false, sent: false };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${cfg.resendApiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: cfg.smtpFrom,
      to: [to],
      subject,
      text,
      html: html || undefined
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Resend API error (${res.status})`);
  }
  return { attempted: true, sent: true, provider: 'Resend HTTPS API', messageId: data.id };
}

async function sendViaWebhook({ to, subject, text, html, cfg }) {
  if (!cfg.emailWebhookUrl) return { attempted: false, sent: false };
  const res = await fetch(cfg.emailWebhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to, subject, text, html: html || text })
  });
  const rawBody = await res.text().catch(() => '');
  if (!res.ok) {
    throw new Error(rawBody || `Email Webhook failed (${res.status})`);
  }
  const trimmed = rawBody.trim();
  if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
    throw new Error("Email Webhook returned HTML/Login page. In Google Apps Script Deploy settings, set 'Who has access' to 'Anyone'.");
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && parsed.ok === false) {
      throw new Error(parsed.error || 'Email Webhook reported failure');
    }
  } catch (parseErr) {
    if (parseErr instanceof Error && parseErr.message.includes('Email Webhook')) {
      throw parseErr;
    }
  }
  return { attempted: true, sent: true, provider: 'Google Apps Script Webhook' };
}

export async function getActiveEmailStatus() {
  const cfg = await resolveSmtpConfig();
  const { adminEmail, adminMobile } = await getAdminNotificationContacts();
  const smtpReady = !!(cfg.smtpHost && cfg.smtpUser && cfg.smtpPass);
  const brevoConfigured = !!cfg.brevoApiKey;
  const resendConfigured = !!cfg.resendApiKey;
  const webhookConfigured = !!cfg.emailWebhookUrl;
  const activeEmailProvider = brevoConfigured
    ? 'Brevo HTTPS API (Render + Local Ready)'
    : resendConfigured
      ? 'Resend HTTPS API (Render + Local Ready)'
      : webhookConfigured
        ? 'Google Apps Script Webhook (Render + Local Ready)'
        : smtpReady
          ? `SMTP (${cfg.smtpHost}:${cfg.smtpPort} — Local/Paid Tier)`
          : 'Not Configured';

  return {
    smtpConfigured: smtpReady || brevoConfigured || resendConfigured || webhookConfigured,
    smtpDirectConfigured: smtpReady,
    brevoConfigured,
    resendConfigured,
    webhookConfigured,
    activeEmailProvider,
    smtpHost: cfg.smtpHost,
    smtpPort: String(cfg.smtpPort),
    smtpUser: cfg.smtpUser,
    smtpFrom: cfg.smtpFrom,
    adminEmail,
    adminMobile
  };
}

async function deliverRealEmail({ to, subject, text, html }) {
  if (!to || !to.includes('@')) {
    return { sent: false, error: 'Invalid recipient email address' };
  }
  const cfg = await resolveSmtpConfig();
  const errors = [];

  for (const [label, fn] of [
    ['Brevo', () => sendViaBrevo({ to, subject, text, html, cfg })],
    ['Resend', () => sendViaResend({ to, subject, text, html, cfg })],
    ['Webhook', () => sendViaWebhook({ to, subject, text, html, cfg })],
  ]) {
    try {
      const r = await fn();
      if (r.sent) {
        console.log(`📧 [LIVE EMAIL SENT via ${r.provider}] To: ${to} | Subject: ${subject}`);
        return { sent: true, provider: r.provider };
      }
    } catch (err) {
      errors.push(`${label}: ${err.message}`);
      console.warn(`⚠️ ${label} email failed to ${to}:`, err.message);
    }
  }

  const transporter = await getEmailTransporter();
  if (transporter) {
    try {
      await transporter.sendMail({
        from: cfg.smtpFrom,
        to,
        subject,
        text,
        html: html || undefined
      });
      console.log(`📧 [LIVE EMAIL SENT via SMTP] To: ${to} | Subject: ${subject}`);
      return { sent: true, provider: 'SMTP' };
    } catch (mailErr) {
      const hint = mailErr.code === 'ETIMEDOUT' || mailErr.code === 'ENETUNREACH'
        ? `${mailErr.message} (Note: Render Free Tier blocks SMTP port 587/465 — set BREVO_API_KEY or EMAIL_WEBHOOK_URL for live emails on Render)`
        : mailErr.message;
      errors.push(`SMTP: ${hint}`);
      console.warn(`⚠️ Live email delivery failed to ${to}:`, hint);
    }
  }

  return {
    sent: false,
    error: errors[0] || 'No email transport configured (set BREVO_API_KEY, EMAIL_WEBHOOK_URL, or SMTP_* credentials)'
  };
}

export async function getAdminNotificationContacts() {
  const adminEmail = (process.env.ADMIN_EMAIL || (await getSetting('admin_email')) || '').trim();
  const rawMobile = (process.env.ADMIN_MOBILE || (await getSetting('admin_mobile')) || '').trim();
  const adminMobile = rawMobile.replace(/\D/g, '').slice(-10);
  return { adminEmail, adminMobile: adminMobile.length === 10 ? adminMobile : '' };
}

export async function sendTestEmail(targetEmail) {
  const { adminEmail } = await getAdminNotificationContacts();
  const recipient = (targetEmail || adminEmail || '').trim();
  if (!recipient || !recipient.includes('@')) {
    throw new Error('Valid recipient or Admin email address is required');
  }

  resetEmailTransporter();
  const subject = '[தமிழ் சங்கம்] Test Email - Live Notification Gateway Active';
  const text = 'Vanakkam! Your Tamil Sangam email notification setup is active and delivering real emails.';
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 540px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
      <h2 style="color: #8B1E26; margin-top: 0;">தமிழ் சங்கம் தமிழ்நாடு</h2>
      <p>வணக்கம்! உங்களின் <strong>Email Notification</strong> அமைப்பு வெற்றிகரமாக செயல்படுகிறது.</p>
      <p style="font-size: 13px; color: #475569;">Contact form inquiries, membership payments/approvals, donations, and event registrations will now send real email alerts to both User and Admin.</p>
    </div>
  `;

  const result = await deliverRealEmail({ to: recipient, subject, text, html });
  try {
    await db.run(
      `INSERT INTO messages_log (id, recipient, recipientType, channel, subject, message, status)
       VALUES (?, ?, 'ADMIN', 'EMAIL', ?, ?, ?)`,
      `MSG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      recipient,
      subject,
      text,
      result.sent ? 'SENT' : 'FAILED'
    );
  } catch (logErr) {
    console.warn('Failed to log test email in messages_log:', logErr.message);
  }

  if (!result.sent) {
    throw new Error(result.error);
  }
  return { recipient, provider: result.provider };
}

// ----------------------------------------------------
// 1. FAST2SMS Integration (Instant Indian Mobile SMS)
// ----------------------------------------------------
async function sendViaFast2Sms({ mobile, otp, message }) {
  const apiKey = process.env.FAST2SMS_API_KEY || await getSetting('fast2sms_api_key');
  if (!apiKey) return { sent: false, error: 'FAST2SMS_API_KEY not set' };

  const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
  if (cleanMobile.length !== 10) return { sent: false, error: 'Invalid 10-digit mobile number' };

  let lastError = 'Fast2SMS delivery failed';
  try {
    // Attempt 1: Fast2SMS OTP POST Route
    const payload = otp
      ? { variables_values: String(otp), route: 'otp', numbers: cleanMobile }
      : { message: message, language: 'english', route: 'q', numbers: cleanMobile };

    let response = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        'authorization': apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    let data = await response.json().catch(() => ({}));
    console.log(`📱 [Fast2SMS Live POST Dispatch] To: ${cleanMobile} | Status:`, data.message || data);
    if (data.return === true) return { sent: true, provider: 'Fast2SMS' };
    if (data.message) lastError = Array.isArray(data.message) ? data.message.join(', ') : String(data.message);

    // Attempt 2: Fast2SMS OTP GET Fallback
    if (otp) {
      const getUrl = `https://www.fast2sms.com/dev/bulkV2?authorization=${encodeURIComponent(apiKey)}&route=otp&variables_values=${encodeURIComponent(otp)}&numbers=${cleanMobile}`;
      response = await fetch(getUrl, { method: 'GET' });
      data = await response.json().catch(() => ({}));
      console.log(`📱 [Fast2SMS Live GET Dispatch] To: ${cleanMobile} | Status:`, data.message || data);
      if (data.return === true) return { sent: true, provider: 'Fast2SMS (GET)' };
      if (data.message) lastError = Array.isArray(data.message) ? data.message.join(', ') : String(data.message);

      // Attempt 3: Fast2SMS Quick SMS (route=q) with ASCII English OTP message
      const quickMsg = `Your Tamil Sangam verification OTP is ${otp}. Valid for 10 mins.`;
      response = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          'authorization': apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ message: quickMsg, language: 'english', route: 'q', numbers: cleanMobile })
      });
      data = await response.json().catch(() => ({}));
      console.log(`📱 [Fast2SMS Quick Fallback] To: ${cleanMobile} | Status:`, data.message || data);
      if (data.return === true) return { sent: true, provider: 'Fast2SMS (Quick SMS)' };
      if (data.message) lastError = Array.isArray(data.message) ? data.message.join(', ') : String(data.message);
    }

    return { sent: false, error: lastError };
  } catch (err) {
    console.warn(`⚠️ Fast2SMS delivery error to ${cleanMobile}:`, err.message);
    return { sent: false, error: err.message };
  }
}

// ----------------------------------------------------
// 2. 2FACTOR Integration (Instant Indian Mobile SMS OTP)
// ----------------------------------------------------
async function sendVia2Factor({ mobile, otp }) {
  const apiKey = process.env.TWOFACTOR_API_KEY || await getSetting('twofactor_api_key');
  if (!apiKey || !otp) return { sent: false, error: 'TWOFACTOR_API_KEY not set' };

  const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
  if (cleanMobile.length !== 10) return { sent: false, error: 'Invalid 10-digit mobile number' };

  try {
    // Attempt 1: Default universal transactional route (no template pre-approval needed)
    let url = `https://2factor.in/API/V1/${apiKey}/SMS/${cleanMobile}/${otp}`;
    let response = await fetch(url, { method: 'GET' });
    let data = await response.json().catch(() => ({}));

    if (data.Status === 'Success') {
      console.log(`📱 [2Factor Live Universal Dispatch] To: ${cleanMobile} | Session:`, data.Details);
      return { sent: true, provider: '2Factor.in' };
    }

    // Attempt 2: Route with TamilSangam sender tag
    url = `https://2factor.in/API/V1/${apiKey}/SMS/${cleanMobile}/${otp}/TamilSangam`;
    response = await fetch(url, { method: 'GET' });
    data = await response.json().catch(() => ({}));
    console.log(`📱 [2Factor Custom Dispatch] To: ${cleanMobile} | Status:`, data.Status || data);
    if (data.Status === 'Success') {
      return { sent: true, provider: '2Factor.in' };
    }
    return { sent: false, error: data.Details || data.Status || '2Factor delivery failed' };
  } catch (err) {
    console.warn(`⚠️ 2Factor delivery error to ${cleanMobile}:`, err.message);
    return { sent: false, error: err.message };
  }
}

// ----------------------------------------------------
// 3. TWILIO Integration (Global Mobile SMS)
// ----------------------------------------------------
async function sendViaTwilio({ mobile, message }) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID || await getSetting('twilio_account_sid');
  const authToken = process.env.TWILIO_AUTH_TOKEN || await getSetting('twilio_auth_token');
  const fromPhone = process.env.TWILIO_PHONE_NUMBER || await getSetting('twilio_phone_number');

  if (!accountSid || !authToken || !fromPhone) return { sent: false, error: 'Twilio not configured' };

  const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
  const toPhone = cleanMobile.length === 10 ? `+91${cleanMobile}` : `+${cleanMobile}`;

  try {
    const params = new URLSearchParams({
      To: toPhone,
      From: fromPhone,
      Body: message
    });

    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: 'POST',
      headers: {
        'Authorization': 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    });

    const data = await response.json().catch(() => ({}));
    console.log(`📱 [Twilio Live Dispatch] To: ${toPhone} | Status:`, data.sid || data.message);
    if (!data.error_code && data.sid) {
      return { sent: true, provider: 'Twilio' };
    }
    return { sent: false, error: data.message || 'Twilio delivery failed' };
  } catch (err) {
    console.warn(`⚠️ Twilio delivery error to ${toPhone}:`, err.message);
    return { sent: false, error: err.message };
  }
}

// ----------------------------------------------------
// 4. Dispatch SMS / WhatsApp / Email
// ----------------------------------------------------
export async function dispatchMessage({ recipient, recipientType = 'USER', channel = 'SMS', subject = '', message, html = '' }) {
  const id = `MSG-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  
  try {
    await db.run(
      `INSERT INTO messages_log (id, recipient, recipientType, channel, subject, message, status)
       VALUES (?, ?, ?, ?, ?, ?, 'SENT')`,
      id, recipient, recipientType, channel, subject, message
    );
  } catch (dbErr) {
    console.warn('Failed to insert message into messages_log:', dbErr.message);
  }

  // A. REAL SMS DISPATCH (Fast2SMS, 2Factor, or Twilio)
  let delivered = channel !== 'SMS' && channel !== 'EMAIL';
  let deliveryError = '';

  if (channel === 'SMS') {
    const cleanMobile = recipient.replace(/\D/g, '').slice(-10);
    const otpMatch = message.match(/\b\d{6}\b/)?.[0] || '';
    const errors = [];

    if (cleanMobile.length === 10) {
      const f2s = await sendViaFast2Sms({ mobile: cleanMobile, otp: otpMatch, message });
      if (f2s.sent) {
        delivered = true;
      } else {
        if (f2s.error && f2s.error !== 'FAST2SMS_API_KEY not set') errors.push(f2s.error);

        if (otpMatch) {
          const tf = await sendVia2Factor({ mobile: cleanMobile, otp: otpMatch });
          if (tf.sent) {
            delivered = true;
          } else if (tf.error && tf.error !== 'TWOFACTOR_API_KEY not set') {
            errors.push(tf.error);
          }
        }

        if (!delivered) {
          const tw = await sendViaTwilio({ mobile: cleanMobile, message });
          if (tw.sent) {
            delivered = true;
          } else if (tw.error && tw.error !== 'Twilio not configured') {
            errors.push(tw.error);
          }
        }
      }
    } else {
      errors.push('No 10-digit recipient mobile');
    }

    deliveryError = errors[0] || '';

    if (!delivered) {
      if (cleanMobile.length === 10) {
        try {
          await db.run(`UPDATE messages_log SET status = 'FAILED' WHERE id = ?`, id);
        } catch {}
      }
      console.log(`\n======================================================`);
      console.log(`📱 [SMS NOT DELIVERED TO SIM] Recipient: +91 ${cleanMobile}`);
      if (deliveryError) console.log(`⚠️ Gateway Response: ${deliveryError}`);
      console.log(`Message: ${message}`);
      if (otpMatch) console.log(`👉 Random OTP Code: ${otpMatch}`);
      console.log(`======================================================\n`);
    }
  }

  // B. REAL EMAIL DISPATCH (HTTPS API / Nodemailer SMTP)
  if (channel === 'EMAIL' && recipient && recipient.includes('@')) {
    const emailRes = await deliverRealEmail({ to: recipient, subject, text: message, html });
    delivered = emailRes.sent;
    deliveryError = emailRes.error || '';
    if (!delivered) {
      try {
        await db.run(`UPDATE messages_log SET status = 'FAILED' WHERE id = ?`, id);
      } catch {}
    }
  }

  const finalStatus = delivered ? 'SENT' : 'FAILED';
  return { id, recipient, channel, status: finalStatus, delivered, deliveryError, message };
}

// Unified Admin Alert Dispatcher (Routes district member events to District Admin only if districtOnly=true)
export async function notifyAdmin({ title, message, type = 'SYSTEM', recipientMobile = null, subject, emailHtml, district = '', districtOnly = false }) {
  await createNotification({
    title,
    message,
    type,
    recipientMobile,
    targetRole: 'ADMIN'
  });

  const { adminEmail, adminMobile } = await getAdminNotificationContacts();
  await dispatchMessage({
    recipient: adminMobile || 'STATE-ADMIN-HQ',
    recipientType: 'ADMIN',
    channel: 'SMS',
    subject: subject || title,
    message
  });

  // Look up district admin email(s) if a district is specified
  let targetEmails = [];
  if (district) {
    try {
      const distAdmins = await db.all(
        `SELECT email FROM admins WHERE role = 'DISTRICT_ADMIN' AND LOWER(district) = LOWER(?) AND email IS NOT NULL AND TRIM(email) <> ''`,
        district.trim()
      );
      targetEmails = distAdmins.map(a => String(a.email).trim()).filter(e => e.includes('@'));
    } catch {}
  }

  if (targetEmails.length === 0 && !districtOnly && adminEmail) {
    targetEmails = [adminEmail];
  }

  for (const recipientEmail of [...new Set(targetEmails)]) {
    await dispatchMessage({
      recipient: recipientEmail,
      recipientType: 'ADMIN',
      channel: 'EMAIL',
      subject: `[Tamil Sangam Admin] ${subject || title}`,
      message,
      html: emailHtml || `
        <div style="font-family: Arial, sans-serif; max-width: 600px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #8B1E26; margin-top: 0;">தமிழ் சங்கம் - Admin Alert</h2>
          <h3 style="margin: 8px 0;">${title}</h3>
          <p style="white-space: pre-line; color: #1e293b;">${message}</p>
        </div>
      `
    });
  }
}

// Create a system notification in DB
export async function createNotification({ title, message, type = 'SYSTEM', recipientMobile = null, recipientEmail = null, targetRole = 'ALL' }) {
  const id = `NOTIF-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const dateStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ', ' + new Date().toISOString().split('T')[0];

  try {
    await db.run(
      `INSERT INTO notifications (id, title, message, type, recipientMobile, recipientEmail, targetRole, isRead, date)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      id, title, message, type, recipientMobile, recipientEmail, targetRole, dateStr
    );
  } catch (dbErr) {
    console.warn('Failed to insert notification:', dbErr.message);
  }

  return { id, title, message, type, recipientMobile, recipientEmail, targetRole, isRead: 0, date: dateStr };
}

// Generate & save strictly RANDOM OTP
export async function generateAndSaveOtp(mobile, purpose = 'LOGIN', emailOverride = '') {
  const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
  if (!cleanMobile || cleanMobile.length !== 10) {
    throw new Error('Valid 10-digit mobile number required');
  }

  // Cryptographically secure random 6-digit OTP (100000 - 999999)
  const otp = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes validity
  const id = `OTP-${Date.now()}-${crypto.randomInt(100, 1000)}`;

  // Invalidate previous unverified OTPs for this number & purpose
  await db.run(`UPDATE otps SET verified = 2 WHERE mobile = ? AND purpose = ? AND verified = 0`, cleanMobile, purpose);

  await db.run(
    `INSERT INTO otps (id, mobile, otp, purpose, expiresAt, verified)
     VALUES (?, ?, ?, ?, ?, 0)`,
    id, cleanMobile, otp, purpose, expiresAt
  );

  // Send SMS to User's Mobile Number
  const otpMessage = `[தமிழ் சங்கம்] உங்கள் சரிபார்ப்புக் குறியீடு (OTP): ${otp}. இது 10 நிமிடங்கள் செல்லுபடியாகும். தயவுசெய்து இதை யாருடனும் பகிர வேண்டாம். / Tamil Sangam OTP is ${otp}. Valid for 10 mins.`;
  
  const smsResult = await dispatchMessage({
    recipient: cleanMobile,
    recipientType: 'USER',
    channel: 'SMS',
    subject: 'Tamil Sangam OTP Verification',
    message: otpMessage
  });

  // Dispatch free Email OTP if member has email OR emailOverride was supplied
  let emailSentTo = '';
  let emailDelivered = false;
  try {
    const member = await db.get('SELECT email, fullName FROM members WHERE mobile = ? OR mobile LIKE ? LIMIT 1', cleanMobile, `%${cleanMobile}`);
    const targetEmail = (String(emailOverride || '').trim() || member?.email || '').trim();
    const displayName = member?.fullName || 'Tamil Sangam User';
    if (targetEmail && targetEmail.includes('@')) {
      emailSentTo = targetEmail;
      const emailRes = await dispatchMessage({
        recipient: targetEmail,
        recipientType: 'USER',
        channel: 'EMAIL',
        subject: `[தமிழ் சங்கம்] உங்களின் OTP எண்: ${otp}`,
        message: `வணக்கம் ${displayName}, தமிழ் சங்கம் சரிபார்ப்புக்கான உங்கள் 6 இலக்க OTP எண்: ${otp}. இது 10 நிமிடங்கள் செல்லுபடியாகும்.`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 500px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff;">
            <h2 style="color: #8B1E26; margin: 0 0 10px;">தமிழ் சங்கம் தமிழ்நாடு</h2>
            <p>வணக்கம் <strong>${displayName}</strong>,</p>
            <p>உங்கள் கைபேசி (+91 ${cleanMobile}) சரிபார்ப்பிற்கான 6 இலக்க குறியீடு (OTP):</p>
            <div style="background: #fef3c7; border: 2px dashed #f59e0b; padding: 15px; border-radius: 8px; text-align: center; margin: 15px 0;">
              <span style="font-family: monospace; font-size: 28px; font-weight: bold; letter-spacing: 4px; color: #8B1E26;">${otp}</span>
            </div>
            <p style="font-size: 12px; color: #64748b;">இது 10 நிமிடங்கள் மட்டுமே செல்லுபடியாகும். பாதுகாப்பு கருதி இதை யாருடனும் பகிர வேண்டாம்.</p>
          </div>
        `
      });
      emailDelivered = Boolean(emailRes.delivered);
    }
  } catch (emailOtpErr) {
    console.warn('Email OTP dispatch error:', emailOtpErr.message);
  }

  const isRealSmsGatewayActive = !!(
    process.env.FAST2SMS_API_KEY || await getSetting('fast2sms_api_key') ||
    process.env.TWOFACTOR_API_KEY || await getSetting('twofactor_api_key') ||
    process.env.TWILIO_ACCOUNT_SID || await getSetting('twilio_account_sid')
  );

  return {
    otp,
    cleanMobile,
    expiresAt,
    isRealSmsGatewayActive,
    smsDelivered: Boolean(smsResult.delivered),
    smsError: smsResult.deliveryError || '',
    emailSentTo,
    emailDelivered
  };
}

// Strictly verify OTP entered by user (NO bypass, NO 123456 fallback)
export async function verifyOtpCode(mobile, enteredOtp, purpose = 'LOGIN') {
  const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
  if (!cleanMobile || cleanMobile.length !== 10) {
    return { success: false, message: 'சரியான 10 இலக்க மொபைல் எண் தேவை / Valid 10-digit mobile number required' };
  }
  const cleanEnteredOtp = String(enteredOtp || '').trim();
  if (!cleanEnteredOtp || cleanEnteredOtp.length !== 6) {
    return { success: false, message: '6 இலக்க OTP எண் தேவை / 6-digit OTP code required' };
  }

  const now = Date.now();

  const record = await db.get(
    `SELECT * FROM otps 
     WHERE mobile = ? AND otp = ? AND purpose = ? AND verified = 0 AND expiresAt > ?
     ORDER BY createdAt DESC LIMIT 1`,
    cleanMobile, cleanEnteredOtp, purpose, now
  );

  if (record) {
    await db.run(`UPDATE otps SET verified = 1 WHERE id = ?`, record.id);
    return { success: true, message: 'OTP verified successfully' };
  }

  return { 
    success: false, 
    message: 'தவறான அல்லது காலாவதியான OTP எண். உங்கள் மொபைலுக்கு வந்த OTP எண்ணை உள்ளிடவும். / Invalid or expired OTP. Please enter the OTP sent to your mobile phone.' 
  };
}

// TRIGGER: Membership Application Submitted & Payment Completed (Status: PENDING)
export async function notifyMembershipPayment({ member, amount, paymentMethod, transactionId }) {
  const txn = transactionId || member.paymentTransactionId || `TXN-${Date.now().toString().slice(-6)}`;
  
  // 1. Send SMS to User
  const userMsg = `[தமிழ் சங்கம்] Payment Successful ✓ வணக்கம் ${member.fullName}! உறுப்பினர் சேர்க்கைக் கட்டணம் ₹${amount} (${paymentMethod}, Txn: ${txn}) வெற்றிகரமாக பெறப்பட்டது. விண்ணப்ப எண்: ${member.id}. தங்களின் விண்ணப்பம் ${member.district} மாவட்ட நிர்வாகியின் பரிசீலனைக்கு அனுப்பப்பட்டுள்ளது.`;
  
  await dispatchMessage({
    recipient: member.mobile,
    recipientType: 'USER',
    channel: 'SMS',
    subject: `Payment Successful ✓ Tamil Sangam Membership - Ref: ${member.id}`,
    message: userMsg
  });

  // 2. Send EMAIL to User (Payment Success)
  if (member.email) {
    const emailSubject = `[தமிழ் சங்கம்] Payment Successful ✓ உறுப்பினர் கட்டணம் ₹${amount} பெறப்பட்டது - ${member.id}`;
    const emailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
        <div style="background-color: #8B1E26; color: #ffffff; padding: 24px; text-align: center;">
          <h2 style="margin: 0; font-size: 24px; font-weight: 800;">தமிழ் சங்கம் தமிழ்நாடு</h2>
          <p style="margin: 6px 0 0; font-size: 14px; color: #fde047; font-weight: bold;">உறுப்பினர் கட்டணம் பெறப்பட்டதற்கான உறுதிப்படுத்தல் (Payment Success)</p>
        </div>
        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p style="font-size: 16px;">வணக்கம் <strong>${member.fullName}</strong>,</p>
          <p>தமிழ் சங்கத்தில் உறுப்பினர் ஆவதற்கான தங்களின் கட்டணம் <strong>₹${amount}</strong> (${paymentMethod}) வெற்றிகரமாக பெறப்பட்டது. தங்களின் விண்ணப்பம் பதிவு செய்யப்பட்டு நிர்வாகியின் ஒப்புதலுக்காக அனுப்பப்பட்டுள்ளது.</p>
          
          <table style="width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px;">
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">விண்ணப்ப எண் (Application No):</td>
              <td style="padding: 10px 0; font-weight: bold; font-family: monospace; color: #8B1E26;">${member.id}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">பரிவர்த்தனை எண் (Transaction ID):</td>
              <td style="padding: 10px 0; font-family: monospace;">${txn}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">செலுத்திய தொகை (Amount Paid):</td>
              <td style="padding: 10px 0; font-weight: bold; color: #15803d; font-size: 16px;">₹${amount}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">உறுப்பினர் பிரிவு (Category):</td>
              <td style="padding: 10px 0;">${member.categoryName || 'General Member'}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">மாவட்டம் (District):</td>
              <td style="padding: 10px 0;">${member.district}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; color: #64748b;">விண்ணப்ப நிலை (Status):</td>
              <td style="padding: 10px 0; font-weight: bold; color: #d97706;">நிர்வாகியின் பரிசீலனையில் உள்ளது (Pending Admin Approval)</td>
            </tr>
          </table>

          <div style="background-color: #fef3c7; border-left: 4px solid #f59e0b; padding: 14px; margin: 20px 0; border-radius: 6px; font-size: 13px; color: #92400e;">
            <strong>📌 அடுத்த கட்டம் (Next Step):</strong><br>
            தங்களின் ஆவணங்கள் மற்றும் விவரங்களை மாநில நிர்வாகி சரிபார்த்து ஒப்புதல் (Approve) அளித்தவுடன், <strong>உங்களின் அதிகாரப்பூர்வ உறுப்பினர் அடையாள அட்டை எண் (ID Card Number)</strong> உருவாக்கப்பட்டு மின்னஞ்சல் வழியாக அனுப்பப்படும். அதன்பின் வலைத்தளத்தில் தங்கள் டிஜிட்டல் ID கார்டைப் பதிவிறக்கம் செய்து கொள்ளலாம்.
          </div>

          <p style="font-size: 13px; color: #64748b; margin-top: 24px;">நன்றி,<br><strong>மாநில தலைமை செயலகம்<br>தமிழ் சங்கம் தமிழ்நாடு</strong></p>
        </div>
      </div>
    `;

    await dispatchMessage({
      recipient: member.email,
      recipientType: 'USER',
      channel: 'EMAIL',
      subject: emailSubject,
      message: `வணக்கம் ${member.fullName}, உறுப்பினர் கட்டணம் ₹${amount} பெறப்பட்டது. விண்ணப்ப எண்: ${member.id}. விண்ணப்பம் நிர்வாகியின் பரிசீலனையில் உள்ளது. நிர்வாகி ஒப்புதல் அளித்தவுடன் உறுப்பினர் எண் மற்றும் ID கார்டு அனுப்பப்படும்.`,
      html: emailHtml
    });
  }

  // 3. Send Notification, SMS & Email to Admin
  const adminMsg = `[தமிழ் சங்கம் நிர்வாகி அறிவிப்பு] புதிய உறுப்பினர் கட்டணம் செலுத்தப்பட்டுள்ளது! பெயர்: ${member.fullName}, மாவட்டம்: ${member.district}, அலைபேசி: ${member.mobile}, மின்னஞ்சல்: ${member.email || 'N/A'}, கட்டணம்: ₹${amount} (${paymentMethod}, Txn: ${txn}). விண்ணப்ப எண்: ${member.id}.`;

  await notifyAdmin({
    title: 'New Member Fee Paid - Pending Approval',
    message: `Received ₹${amount} from ${member.fullName} (${member.district}, ${member.mobile}). Application #${member.id} waiting for ${member.district} District Admin approval.`,
    type: 'MEMBERSHIP',
    recipientMobile: member.mobile,
    district: member.district,
    districtOnly: true,
    subject: `New Membership Payment (${member.district}) - ${member.id}`,
    emailHtml: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #8B1E26; margin-top: 0;">New Paid Membership Application</h2>
        <p><strong>Name:</strong> ${member.fullName}<br><strong>Mobile:</strong> ${member.mobile}<br><strong>Email:</strong> ${member.email || 'N/A'}<br><strong>District:</strong> ${member.district}<br><strong>Amount:</strong> ₹${amount} (${paymentMethod})<br><strong>Txn ID:</strong> ${txn}<br><strong>Ref:</strong> ${member.id}</p>
        <p style="font-size: 12px; color: #64748b;">${adminMsg}</p>
      </div>
    `
  });

  await createNotification({
    title: 'Payment Sent & Received ✓',
    message: `₹${amount} (${paymentMethod}, Txn: ${txn}) received for your Tamil Sangam membership (#${member.id}). Sent to ${member.district} District Admin for verification.`,
    type: 'MEMBERSHIP',
    recipientMobile: member.mobile,
    recipientEmail: member.email,
    targetRole: 'USER'
  });
}

// TRIGGER: Membership Application Approved by Admin (ID Card Number Generated)
export async function notifyMembershipApproval({ member }) {
  // 1. Send SMS to User
  const userMsg = `[தமிழ் சங்கம்] வாழ்த்துகள் ${member.fullName}! உங்கள் உறுப்பினர் சேர்க்கை நிர்வாகத்தால் அங்கீகரிக்கப்பட்டது (Approved). உங்களின் உறுப்பினர் அட்டை எண்: ${member.membershipNumber}. வலைத்தளத்தில் உங்கள் மொபைல் எண் மூலம் உள்நுழைந்து டிஜிட்டல் ID கார்டைப் பதிவிறக்கம் செய்து கொள்ளலாம்.`;
  
  await dispatchMessage({
    recipient: member.mobile,
    recipientType: 'USER',
    channel: 'SMS',
    subject: 'Tamil Sangam Membership Approved - ID Card Ready',
    message: userMsg
  });

  // 2. Send EMAIL to User (Approval Success + Generated ID Card Number)
  if (member.email) {
    const emailSubject = `[தமிழ் சங்கம்] உறுப்பினர் சேர்க்கை அங்கீகரிக்கப்பட்டது! உங்களின் உறுப்பினர் எண்: ${member.membershipNumber}`;
    const emailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
        <div style="background-color: #15803d; color: #ffffff; padding: 24px; text-align: center;">
          <h2 style="margin: 0; font-size: 24px; font-weight: 800;">தமிழ் சங்கம் தமிழ்நாடு</h2>
          <p style="margin: 6px 0 0; font-size: 15px; color: #fde047; font-weight: bold;">உறுப்பினர் சேர்க்கை அங்கீகரிக்கப்பட்டது (Approval Success) 🌟</p>
        </div>
        <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
          <p style="font-size: 16px;">அன்புடையீர் <strong>${member.fullName}</strong>,</p>
          <p>தமிழ் சங்கத்தில் உறுப்பினர் ஆவதற்கான தங்களின் விண்ணப்பம் மாநில நிர்வாகத்தால் சரிபார்க்கப்பட்டு வெற்றிகரமாக <strong>ஒப்புதல் அளிக்கப்பட்டு அங்கீகரிக்கப்பட்டது</strong>.</p>
          
          <div style="background: linear-gradient(135deg, #8B1E26, #b91c1c); color: #ffffff; padding: 18px; border-radius: 12px; text-align: center; margin: 20px 0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
            <p style="margin: 0; font-size: 12px; letter-spacing: 1px; color: #fde047; text-transform: uppercase;">உங்களின் அதிகாரப்பூர்வ உறுப்பினர் அடையாள அட்டை எண்</p>
            <h1 style="margin: 8px 0 0; font-size: 28px; font-family: monospace; letter-spacing: 2px;">${member.membershipNumber}</h1>
          </div>

          <table style="width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px;">
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">உறுப்பினர் பெயர்:</td>
              <td style="padding: 10px 0; font-weight: bold;">${member.fullName} (${member.nameTamil || ''})</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">உறுப்பினர் எண் (Member ID):</td>
              <td style="padding: 10px 0; font-family: monospace; font-weight: bold; color: #8B1E26; font-size: 15px;">${member.membershipNumber}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">மாவட்டம்:</td>
              <td style="padding: 10px 0;">${member.district}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">உறுப்பினர் பிரிவு:</td>
              <td style="padding: 10px 0;">${member.categoryName || 'General Member'}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">இணைந்த தேதி:</td>
              <td style="padding: 10px 0;">${member.joiningDate}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 10px 0; color: #64748b;">செல்லுபடியாகும் காலம் (Validity):</td>
              <td style="padding: 10px 0; font-weight: bold; color: #15803d;">${member.validityDate}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; color: #64748b;">நிலை (Status):</td>
              <td style="padding: 10px 0; font-weight: bold; color: #15803d;">APPROVED (அங்கீகரிக்கப்பட்டது)</td>
            </tr>
          </table>

          <div style="background-color: #f0fdf4; border-left: 4px solid #16a34a; padding: 14px; margin: 20px 0; border-radius: 6px; font-size: 13px; color: #166534;">
            <strong>💳 டிஜிட்டல் உறுப்பினர் அடையாள அட்டை (Digital ID Card):</strong><br>
            உங்களின் அதிகாரப்பூர்வ டிஜிட்டல் ID கார்டு வெற்றிகரமாக உருவாக்கப்பட்டுள்ளது. எங்கள் வலைத்தளத்தில் தங்களின் மொபைல் எண் (+91 ${member.mobile}) மூலம் OTP உள்ளிட்டு Login செய்து உங்கள் டிஜிட்டல் ID கார்டை உடனே பதிவிறக்கம் செய்து கொள்ளலாம்.
          </div>

          <p style="font-size: 13px; color: #64748b; margin-top: 24px;">தமிழ் வெல்க! தமிழ் வளர்க!<br><strong>மாநில நிர்வாகக் குழு<br>தமிழ் சங்கம் தமிழ்நாடு</strong></p>
        </div>
      </div>
    `;

    await dispatchMessage({
      recipient: member.email,
      recipientType: 'USER',
      channel: 'EMAIL',
      subject: emailSubject,
      message: `வாழ்த்துகள் ${member.fullName}! உங்கள் உறுப்பினர் சேர்க்கை அங்கீகரிக்கப்பட்டது. உங்களின் உறுப்பினர் எண்: ${member.membershipNumber}. செல்லுபடியாகும் காலம்: ${member.validityDate}. வலைத்தளத்தில் லாகின் செய்து உங்கள் டிஜிட்டல் ID கார்டைப் பதிவிறக்கம் செய்து கொள்ளலாம்.`,
      html: emailHtml
    });
  }

  await createNotification({
    title: 'Membership Approved! 🌟',
    message: `Congratulations ${member.fullName}! Your Membership ID is ${member.membershipNumber}. Your Digital ID card is ready to download.`,
    type: 'MEMBERSHIP',
    recipientMobile: member.mobile,
    recipientEmail: member.email,
    targetRole: 'USER'
  });

  await notifyAdmin({
    title: `Member Approved: ${member.membershipNumber}`,
    message: `${member.fullName} (${member.district}, Mobile: ${member.mobile}, Email: ${member.email || 'N/A'}) was approved and assigned ID ${member.membershipNumber}.`,
    type: 'MEMBERSHIP',
    recipientMobile: member.mobile,
    district: member.district,
    districtOnly: true,
    subject: `Member Approved - ${member.membershipNumber} (${member.district})`
  });
}

// TRIGGER: Membership Application Rejected by Admin
export async function notifyMembershipRejection({ member, reason }) {
  const userMsg = `[தமிழ் சங்கம்] ${member.fullName}, உங்கள் உறுப்பினர் விண்ணப்பம் நிராகரிக்கப்பட்டது. காரணம்: ${reason || 'Incomplete Documents'}. தேவையான திருத்தங்களுடன் மீண்டும் விண்ணப்பிக்கவும். உதவிக்கு: 9840123456.`;
  
  await dispatchMessage({
    recipient: member.mobile,
    recipientType: 'USER',
    channel: 'SMS',
    subject: 'Membership Application Update',
    message: userMsg
  });

  if (member.email) {
    await dispatchMessage({
      recipient: member.email,
      recipientType: 'USER',
      channel: 'EMAIL',
      subject: '[தமிழ் சங்கம்] உறுப்பினர் விண்ணப்பம் குறித்த தகவல்',
      message: userMsg,
      html: `<div style="font-family: Arial; padding: 20px;"><h3 style="color: #b91c1c;">விண்ணப்பம் நிராகரிக்கப்பட்டது</h3><p>${userMsg}</p></div>`
    });
  }

  await createNotification({
    title: 'Membership Application Update',
    message: `Your membership application was not approved. Reason: ${reason || 'Documents need resubmission'}.`,
    type: 'MEMBERSHIP',
    recipientMobile: member.mobile,
    targetRole: 'USER'
  });

  await notifyAdmin({
    title: `Member Application Rejected: ${member.fullName}`,
    message: `${member.fullName} (${member.district}, Mobile: ${member.mobile}) was rejected. Reason: ${reason || 'Incomplete Documents'}.`,
    type: 'MEMBERSHIP',
    recipientMobile: member.mobile,
    district: member.district,
    districtOnly: true,
    subject: `Member Rejected - ${member.id} (${member.district})`
  });
}

// TRIGGER: Donation Paid (ONLY called after verified payment completion)
export async function notifyDonation({ donation }) {
  const donorMsg = `[தமிழ் சங்கம்] Payment Successful ✓ மிக்க நன்றி ${donation.donorName}! தமிழ் சங்கத்திற்கு தாங்கள் வழங்கிய ₹${donation.amount} நன்கொடை கட்டணம் (${donation.paymentMethod}, Txn: ${donation.transactionId}) வெற்றிகரமாக பெறப்பட்டது. ரசீது எண்: ${donation.receiptNumber}.`;
  
  if (donation.mobile) {
    await dispatchMessage({
      recipient: donation.mobile,
      recipientType: 'USER',
      channel: 'SMS',
      subject: `Payment Successful ✓ Tamil Sangam Donation - ${donation.receiptNumber}`,
      message: donorMsg
    });
  }

  if (donation.email) {
    await dispatchMessage({
      recipient: donation.email,
      recipientType: 'USER',
      channel: 'EMAIL',
      subject: `[தமிழ் சங்கம்] Payment Successful ✓ நன்கொடை ரசீது - ₹${donation.amount} (${donation.receiptNumber})`,
      message: donorMsg,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
          <div style="background-color: #15803d; color: #ffffff; padding: 24px; text-align: center;">
            <h2 style="margin: 0; font-size: 22px; font-weight: 800;">தமிழ் சங்கம் தமிழ்நாடு</h2>
            <p style="margin: 6px 0 0; font-size: 14px; color: #fde047; font-weight: bold;">Payment Successful ✓ நன்கொடை கட்டணம் வெற்றிகரமாக பெறப்பட்டது</p>
          </div>
          <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
            <p>அன்புடையீர் <strong>${donation.donorName}</strong>,</p>
            <p>தமிழ் சங்கத்திற்கான தங்களின் நன்கொடைத் தொகை <strong>₹${donation.amount}</strong> வெற்றிகரமாக பெறப்பட்டது (Payment Successful).</p>
            <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
              <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding: 8px 0; color: #64748b;">ரசீது எண் (Receipt No):</td>
                <td style="padding: 8px 0; font-weight: bold; font-family: monospace; color: #8B1E26;">${donation.receiptNumber}</td>
              </tr>
              <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding: 8px 0; color: #64748b;">செலுத்திய தொகை (Amount Paid):</td>
                <td style="padding: 8px 0; font-weight: bold; color: #15803d;">₹${donation.amount}</td>
              </tr>
              <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding: 8px 0; color: #64748b;">பரிவர்த்தனை எண் (Transaction ID):</td>
                <td style="padding: 8px 0; font-family: monospace;">${donation.transactionId}</td>
              </tr>
              <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding: 8px 0; color: #64748b;">செலுத்தும் முறை (Payment Method):</td>
                <td style="padding: 8px 0;">${donation.paymentMethod}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #64748b;">நோக்கம் (Purpose):</td>
                <td style="padding: 8px 0;">${donation.purpose}</td>
              </tr>
            </table>
            <p style="font-size: 13px; color: #64748b;">மிக்க நன்றி!<br><strong>தமிழ் சங்கம் தமிழ்நாடு</strong></p>
          </div>
        </div>
      `
    });
  }

  await createNotification({
    title: 'Donation Payment Successful ✓',
    message: `Payment Successful! Thank you ${donation.donorName} for donating ₹${donation.amount} (Txn: ${donation.transactionId}). Receipt #${donation.receiptNumber} generated.`,
    type: 'DONATION',
    recipientMobile: donation.mobile,
    recipientEmail: donation.email,
    targetRole: 'USER'
  });

  await notifyAdmin({
    title: `New Paid Donation: ₹${donation.amount}`,
    message: `Donor: ${donation.donorName} (${donation.mobile || 'No mobile'}, ${donation.email || 'No email'}). Txn: ${donation.transactionId}. Purpose: ${donation.purpose}. Receipt #${donation.receiptNumber}.`,
    type: 'DONATION',
    recipientMobile: donation.mobile || null,
    subject: `Payment Successful - Donation ₹${donation.amount} (${donation.receiptNumber})`
  });
}

// TRIGGER: Member Login Notification (Sends full member details to that member's District Admin ONLY — never Super Admin)
export async function notifyMemberLogin({ member }) {
  const loginTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const userMsg = `[தமிழ் சங்கம்] வணக்கம் ${member.fullName}! உங்கள் கணக்கில் ${loginTime} மணிக்கு வெற்றிகரமாக உள்நுழைவு (Login) செய்யப்பட்டது. / Hello ${member.fullName}, you logged into Tamil Sangam Member Portal at ${loginTime}.`;

  await dispatchMessage({
    recipient: member.mobile,
    recipientType: 'USER',
    channel: 'SMS',
    subject: 'Tamil Sangam Member Login Alert',
    message: userMsg
  });

  if (member.email) {
    await dispatchMessage({
      recipient: member.email,
      recipientType: 'USER',
      channel: 'EMAIL',
      subject: '[தமிழ் சங்கம்] உறுப்பினர் கணக்கு உள்நுழைவு அறிவிப்பு',
      message: userMsg,
      html: `<div style="font-family: Arial, sans-serif; padding: 20px;"><h3 style="color: #8B1E26;">தமிழ் சங்கம் தமிழ்நாடு</h3><p>${userMsg}</p></div>`
    });
  }

  await createNotification({
    title: 'Member Login Successful 🔐',
    message: `Welcome back ${member.fullName}! You logged into the Member Portal at ${loginTime}.`,
    type: 'SYSTEM',
    recipientMobile: member.mobile,
    recipientEmail: member.email || null,
    targetRole: 'USER'
  });

  // Notify ONLY that member's District Admin with full login details (never Super Admin email)
  if (member.district) {
    try {
      const distAdmins = await db.all(
        `SELECT name, email, district FROM admins WHERE role = 'DISTRICT_ADMIN' AND LOWER(district) = LOWER(?) AND email IS NOT NULL AND TRIM(email) <> ''`,
        String(member.district).trim()
      );
      const addressParts = [member.doorNo, member.street, member.village, member.taluk, member.district, member.state, member.pincode].filter(Boolean).join(', ');
      const detailText =
        `District Member Login Alert (${member.district} District)\n` +
        `Name: ${member.fullName}${member.nameTamil ? ` (${member.nameTamil})` : ''}\n` +
        `Member ID: ${member.membershipNumber || member.id}\n` +
        `Status: ${member.status}\n` +
        `Mobile: +91 ${member.mobile} | WhatsApp: ${member.whatsapp || member.mobile}\n` +
        `Email: ${member.email || 'N/A'}\n` +
        `Category: ${member.categoryName || 'N/A'} | Pasarai: ${member.pasaraiName || 'N/A'}\n` +
        `District / Address: ${addressParts || member.district}\n` +
        `Login Time: ${loginTime}`;

      const detailHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 620px; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background: #8B1E26; color: #fff; padding: 16px 20px;">
            <h2 style="margin: 0; font-size: 18px;">${member.district} District — Member Login Notification</h2>
            <p style="margin: 4px 0 0; font-size: 12px; color: #fde047;">Login Time: ${loginTime}</p>
          </div>
          <div style="padding: 18px 20px; font-size: 13px; color: #1e293b;">
            <table style="width: 100%; border-collapse: collapse;">
              <tr><td style="padding: 6px 0; color: #64748b;"><strong>Full Name:</strong></td><td style="padding: 6px 0;">${member.fullName} ${member.nameTamil ? `(${member.nameTamil})` : ''}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;"><strong>Member / App ID:</strong></td><td style="padding: 6px 0; font-family: monospace;">${member.membershipNumber || member.id}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;"><strong>Status:</strong></td><td style="padding: 6px 0;">${member.status}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;"><strong>Mobile / WhatsApp:</strong></td><td style="padding: 6px 0;">+91 ${member.mobile} / ${member.whatsapp || member.mobile}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;"><strong>Email:</strong></td><td style="padding: 6px 0;">${member.email || 'N/A'}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;"><strong>District:</strong></td><td style="padding: 6px 0;">${member.district}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;"><strong>Category:</strong></td><td style="padding: 6px 0;">${member.categoryName || 'N/A'}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;"><strong>Pasarai Wing:</strong></td><td style="padding: 6px 0;">${member.pasaraiName || 'N/A'}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;"><strong>Address:</strong></td><td style="padding: 6px 0;">${addressParts || member.district}</td></tr>
            </table>
          </div>
        </div>
      `;

      for (const admin of distAdmins) {
        const toEmail = String(admin.email || '').trim();
        if (toEmail && toEmail.includes('@')) {
          await dispatchMessage({
            recipient: toEmail,
            recipientType: 'ADMIN',
            channel: 'EMAIL',
            subject: `[${member.district} District Admin] Member Login: ${member.fullName} (${member.membershipNumber || member.id})`,
            message: detailText,
            html: detailHtml
          });
        }
      }
    } catch (distErr) {
      console.warn('District Admin login notification error:', distErr.message);
    }
  }
}

// TRIGGER: Admin Publishes New Event -> Email All Registered Users & Add Global Notification
export async function notifyUsersAboutNewEvent({ event }) {
  try {
    await createNotification({
      title: `New Event: ${event.title}`,
      message: `${event.titleTamil || event.title} on ${event.date} at ${event.venue || event.district}. Register on the Events page!`,
      type: 'EVENT',
      targetRole: 'ALL'
    });

    const rows = await db.all(
      `SELECT DISTINCT email, fullName FROM members WHERE email IS NOT NULL AND TRIM(email) <> ''`
    );
    const seen = new Set();
    const recipients = rows.filter(r => {
      const e = String(r.email || '').trim().toLowerCase();
      if (!e || !e.includes('@') || e.endsWith('@tamilsangamtn.org') || e.endsWith('@example.com') || seen.has(e)) {
        return false;
      }
      seen.add(e);
      return true;
    });

    const subject = `[தமிழ் சங்கம்] புதிய நிகழ்வு அறிவிப்பு: ${event.title}`;
    const text = `வணக்கம்! தமிழ் சங்கத்தில் புதிய நிகழ்வு அறிவிக்கப்பட்டுள்ளது: ${event.title} (${event.titleTamil || ''}) | நாள்: ${event.date} ${event.time || ''} | இடம்: ${event.venue}, ${event.district}.`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #8B1E26; color: #fff; padding: 18px 22px;">
          <h2 style="margin: 0;">தமிழ் சங்கம் தமிழ்நாடு — புதிய நிகழ்வு</h2>
        </div>
        <div style="padding: 20px; color: #1e293b;">
          <h3 style="margin-top: 0; color: #8B1E26;">${event.titleTamil || event.title}</h3>
          <p style="font-weight: bold;">${event.title}</p>
          <p><strong>நாள் & நேரம்:</strong> ${event.date} ${event.time || ''}<br>
             <strong>இடம்:</strong> ${event.venue}, ${event.district}</p>
          <p>${event.description || ''}</p>
        </div>
      </div>
    `;

    await Promise.allSettled(
      recipients.map(r =>
        dispatchMessage({
          recipient: String(r.email).trim(),
          recipientType: 'USER',
          channel: 'EMAIL',
          subject,
          message: text,
          html
        })
      )
    );
  } catch (err) {
    console.warn('Error emailing users about new event:', err.message);
  }
}

// TRIGGER: Admin Publishes New News -> Email All Registered Users & Add Global Notification
export async function notifyUsersAboutNewNews({ news }) {
  try {
    await createNotification({
      title: `New Announcement: ${news.title}`,
      message: `${news.titleTamil || news.title} — ${news.summary || ''}`,
      type: 'SYSTEM',
      targetRole: 'ALL'
    });

    const rows = await db.all(
      `SELECT DISTINCT email, fullName FROM members WHERE email IS NOT NULL AND TRIM(email) <> ''`
    );
    const seen = new Set();
    const recipients = rows.filter(r => {
      const e = String(r.email || '').trim().toLowerCase();
      if (!e || !e.includes('@') || e.endsWith('@tamilsangamtn.org') || e.endsWith('@example.com') || seen.has(e)) {
        return false;
      }
      seen.add(e);
      return true;
    });

    const subject = `[தமிழ் சங்கம்] புதிய செய்தி: ${news.title}`;
    const text = `வணக்கம்! தமிழ் சங்கம் செய்தி: ${news.title} (${news.titleTamil || ''}) — ${news.summary || news.content || ''}`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #8B1E26; color: #fff; padding: 18px 22px;">
          <h2 style="margin: 0;">தமிழ் சங்கம் தமிழ்நாடு — செய்திகள் & அறிவிப்புகள்</h2>
        </div>
        <div style="padding: 20px; color: #1e293b;">
          <span style="background: #fef3c7; color: #92400e; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: bold;">${news.category || 'News'}</span>
          <h3 style="color: #8B1E26; margin: 12px 0 4px;">${news.titleTamil || news.title}</h3>
          <p style="font-weight: bold; margin-top: 0;">${news.title}</p>
          <p style="color: #475569;">${news.summary || ''}</p>
          <p>${news.content || ''}</p>
        </div>
      </div>
    `;

    await Promise.allSettled(
      recipients.map(r =>
        dispatchMessage({
          recipient: String(r.email).trim(),
          recipientType: 'USER',
          channel: 'EMAIL',
          subject,
          message: text,
          html
        })
      )
    );
  } catch (err) {
    console.warn('Error emailing users about new news:', err.message);
  }
}

// TRIGGER: Event Registration Confirmed
export async function notifyEventRegistration({ event, registration }) {
  const eventTitle = event?.title || registration.eventTitle || 'Sangam Event';
  const eventTitleTamil = event?.titleTamil || eventTitle;
  const userMsg = `[தமிழ் சங்கம்] வணக்கம் ${registration.memberName}! "${eventTitleTamil}" நிகழ்வில் தங்களின் பதிவு உறுதி செய்யப்பட்டது (பதிவு எண்: ${registration.id}). நாள்: ${event?.date || registration.registrationDate}, இடம்: ${event?.venue || event?.district || 'Tamil Nadu'}.`;

  await dispatchMessage({
    recipient: registration.memberMobile,
    recipientType: 'USER',
    channel: 'SMS',
    subject: `Event Registration Confirmed - ${registration.id}`,
    message: userMsg
  });

  if (registration.memberEmail) {
    await dispatchMessage({
      recipient: registration.memberEmail,
      recipientType: 'USER',
      channel: 'EMAIL',
      subject: `[தமிழ் சங்கம்] நிகழ்வு பதிவு உறுதிப்படுத்தல் - ${registration.id}`,
      message: userMsg,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #8B1E26; margin-top: 0;">தமிழ் சங்கம் தமிழ்நாடு</h2>
          <p>வணக்கம் <strong>${registration.memberName}</strong>,</p>
          <p><strong>${eventTitleTamil}</strong> (${eventTitle}) நிகழ்வில் உங்களின் பதிவு வெற்றிகரமாக உறுதி செய்யப்பட்டது.</p>
          <p><strong>பதிவு எண்:</strong> ${registration.id}<br><strong>நாள்:</strong> ${event?.date || registration.registrationDate}<br><strong>மாவட்டம்:</strong> ${event?.district || registration.district || 'Tamil Nadu'}</p>
        </div>
      `
    });
  }

  await createNotification({
    title: 'Event Registration Confirmed 📅',
    message: `You are registered for "${eventTitle}" (${event?.date || registration.registrationDate}). Registration Ref: ${registration.id}.`,
    type: 'EVENT',
    recipientMobile: registration.memberMobile,
    recipientEmail: registration.memberEmail || null,
    targetRole: 'USER'
  });

  await notifyAdmin({
    title: `New Event Registration: ${eventTitle}`,
    message: `${registration.memberName} (${registration.memberMobile}, ${registration.district || event?.district || 'Tamil Nadu'}) registered for "${eventTitle}" (${registration.ticketsCount || 1} ticket(s)). Ref: ${registration.id}.`,
    type: 'EVENT',
    recipientMobile: registration.memberMobile,
    subject: `New Event Registration - ${registration.id}`
  });
}

// TRIGGER: Contact Inquiry Submitted (Send confirmation to User + Full Details to Admin)
export async function notifyContactSubmitted({ inquiry }) {
  const { id, name, mobile, email, district, message } = inquiry;

  // User SMS acknowledgement
  await dispatchMessage({
    recipient: mobile,
    recipientType: 'USER',
    channel: 'SMS',
    subject: 'Tamil Sangam Help Desk Acknowledgement',
    message: `[தமிழ் சங்கம் தமிழ்நாடு] வணக்கம் ${name}! உங்களின் செய்தி பெறப்பட்டது (குறிப்பு எண்: ${id}). எங்கள் மாநில தலைமைச் செயலகம் விரைவில் தொடர்பு கொள்ளும். / Thank you ${name}! Your inquiry ${id} has been registered.`
  });

  // User Email acknowledgement (if email provided)
  if (email && email.includes('@')) {
    await dispatchMessage({
      recipient: email,
      recipientType: 'USER',
      channel: 'EMAIL',
      subject: `[தமிழ் சங்கம்] உங்களின் உதவி/தொடர்பு செய்தி பெறப்பட்டது - Ref: ${id}`,
      message: `வணக்கம் ${name}, உங்களின் செய்தி (குறிப்பு எண்: ${id}) பெறப்பட்டது. எங்கள் நிர்வாகம் விரைவில் தொடர்பு கொள்ளும்.`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 580px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #8B1E26; margin-top: 0;">தமிழ் சங்கம் தமிழ்நாடு</h2>
          <p>வணக்கம் <strong>${name}</strong>,</p>
          <p>உங்களின் தொடர்பு செய்தி வெற்றிகரமாக பெறப்பட்டது (குறிப்பு எண்: <strong>${id}</strong>).</p>
          <div style="background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0; font-size: 13px; color: #334155;">
            ${message}
          </div>
          <p style="font-size: 12px; color: #64748b; margin-top: 16px;">நன்றி,<br><strong>தமிழ் சங்கம் உதவி மையம்</strong></p>
        </div>
      `
    });
  }

  // Admin In-App Notification + SMS + Full Contact Details Email
  await notifyAdmin({
    title: 'New Help & Contact Inquiry',
    message: `Inquiry #${id} from ${name} (${district || 'Tamil Nadu'} | Mobile: ${mobile}${email ? ` | Email: ${email}` : ''}): "${message}"`,
    type: 'SYSTEM',
    recipientMobile: mobile,
    subject: `New Contact Inquiry #${id} from ${name} (${district || 'Tamil Nadu'})`,
    emailHtml: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #8B1E26; color: #fff; padding: 18px 22px;">
          <h2 style="margin: 0; font-size: 18px;">New Contact Inquiry #${id}</h2>
        </div>
        <div style="padding: 20px; color: #1e293b;">
          <p style="margin: 0 0 8px;"><strong>Name:</strong> ${name}</p>
          <p style="margin: 0 0 8px;"><strong>Mobile:</strong> ${mobile}</p>
          <p style="margin: 0 0 8px;"><strong>Email:</strong> ${email || 'Not provided'}</p>
          <p style="margin: 0 0 12px;"><strong>District:</strong> ${district || 'Tamil Nadu'}</p>
          <div style="background: #f8fafc; padding: 14px; border-left: 4px solid #8B1E26; border-radius: 6px; white-space: pre-line;">${message}</div>
        </div>
      </div>
    `
  });
}

// TRIGGER: Contact Inquiry / Problem Marked as Resolved by Admin
export async function notifyContactResolved({ inquiry }) {
  const userName = inquiry.name || inquiry.fullName || 'Member';
  const refId = inquiry.id || inquiry.refId || 'INQ';
  const userMsg = `[தமிழ் சங்கம்] வணக்கம் ${userName}! தங்களின் விசாரணை/பிரச்சினை (குறிப்பு எண்: ${refId}) தமிழ் சங்க நிர்வாகத்தால் வெற்றிகரமாக தீர்க்கப்பட்டது (Resolved). / Hello ${userName}, your inquiry (${refId}) has been resolved by Tamil Sangam.`;

  if (inquiry.mobile) {
    await dispatchMessage({
      recipient: inquiry.mobile,
      recipientType: 'USER',
      channel: 'SMS',
      subject: `Tamil Sangam Inquiry Resolved - Ref: ${refId}`,
      message: userMsg
    });
  }

  if (inquiry.email) {
    await dispatchMessage({
      recipient: inquiry.email,
      recipientType: 'USER',
      channel: 'EMAIL',
      subject: `[தமிழ் சங்கம்] உங்களின் விசாரணை தீர்க்கப்பட்டது - Ref: ${refId}`,
      message: userMsg,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #8B1E26; margin-top: 0;">தமிழ் சங்கம் தமிழ்நாடு</h2>
          <p>வணக்கம் <strong>${userName}</strong>,</p>
          <p>தங்களின் விசாரணை / பிரச்சினை (குறிப்பு எண்: <strong>${refId}</strong>) வெற்றிகரமாக <strong>தீர்க்கப்பட்டது (Resolved)</strong>.</p>
          <p style="font-size: 13px; color: #64748b;">நன்றி,<br><strong>தமிழ் சங்கம் உதவி மையம்</strong></p>
        </div>
      `
    });
  }

  await createNotification({
    title: 'Your Inquiry Has Been Resolved ✓',
    message: `Hello ${userName}, your support inquiry (${refId}) has been marked as resolved by Tamil Sangam.`,
    type: 'SYSTEM',
    recipientMobile: inquiry.mobile || null,
    recipientEmail: inquiry.email || null,
    targetRole: 'USER'
  });

  await notifyAdmin({
    title: `Inquiry Resolved: #${refId}`,
    message: `Support inquiry #${refId} from ${userName} (${inquiry.mobile || 'No mobile'}${inquiry.email ? `, ${inquiry.email}` : ''}) has been marked as RESOLVED.`,
    type: 'SYSTEM',
    recipientMobile: inquiry.mobile || null,
    subject: `Inquiry Resolved - #${refId}`
  });
}
