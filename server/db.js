import 'dotenv/config';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATABASE_URL = process.env.DATABASE_URL?.trim() || '';
export const isPostgres = Boolean(DATABASE_URL);
export const dbLabel = isPostgres ? 'PostgreSQL (DATABASE_URL)' : 'SQLite (tamil_sangam.db)';

// CamelCase column names used across tables; quoted automatically in PostgreSQL
// so PostgreSQL preserves exact camelCase keys matching SQLite and frontend types.
const CAMEL_CASE_COLUMNS = new Set([
  'membershipNumber',
  'mobileVerified',
  'fullName',
  'nameTamil',
  'guardianName',
  'bloodGroup',
  'altMobile',
  'doorNo',
  'postOffice',
  'aadhaarNumber',
  'aadhaarDocUrl',
  'photoUrl',
  'categoryId',
  'categoryName',
  'pasaraiId',
  'pasaraiName',
  'paymentMethod',
  'paymentAmount',
  'paymentTransactionId',
  'paymentDate',
  'joiningDate',
  'validityDate',
  'rejectionReason',
  'qrCodeData',
  'createdAt',
  'updatedAt',
  'receiptNumber',
  'donorName',
  'transactionId',
  'titleTamil',
  'registrationFee',
  'maxParticipants',
  'registeredCount',
  'bannerUrl',
  'imageUrl',
  'eventId',
  'eventTitle',
  'memberName',
  'memberMobile',
  'memberEmail',
  'ticketsCount',
  'amountPaid',
  'registrationDate',
  'qrCode',
  'certificateNumber',
  'memberId',
  'issueDate',
  'issuedBy',
  'validityMonths',
  'descriptionTamil',
  'officeBearers',
  'memberCount',
  'recipientMobile',
  'recipientEmail',
  'targetRole',
  'isRead',
  'recipientType',
  'expiresAt',
  'paymentStatus',
  'paymentProofUrl',
]);

/**
 * Converts SQLite-style `?` placeholders and unquoted camelCase column names
 * into PostgreSQL `$1, $2, ...` placeholders and `"camelCase"` identifiers
 * without touching string literals or already-quoted identifiers.
 */
export function toPostgresSql(sql) {
  let out = '';
  let paramIndex = 1;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];

    // Single-quoted SQL string literal
    if (ch === "'") {
      out += ch;
      i++;
      while (i < sql.length) {
        out += sql[i];
        if (sql[i] === "'" && sql[i + 1] === "'") {
          out += sql[i + 1];
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Double-quoted identifier
    if (ch === '"') {
      out += ch;
      i++;
      while (i < sql.length) {
        out += sql[i];
        if (sql[i] === '"') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Line comment
    if (ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') {
        out += sql[i];
        i++;
      }
      continue;
    }

    // Positional placeholder
    if (ch === '?') {
      out += `$${paramIndex++}`;
      i++;
      continue;
    }

    // Identifier token
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      let ident = '';
      while (
        i < sql.length &&
        ((sql[i] >= 'a' && sql[i] <= 'z') ||
          (sql[i] >= 'A' && sql[i] <= 'Z') ||
          (sql[i] >= '0' && sql[i] <= '9') ||
          sql[i] === '_')
      ) {
        ident += sql[i];
        i++;
      }
      out += CAMEL_CASE_COLUMNS.has(ident) ? `"${ident}"` : ident;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

let sqliteDb = null;
let pgPool = null;

if (isPostgres) {
  const isLocalPg =
    (DATABASE_URL.includes('localhost') || DATABASE_URL.includes('127.0.0.1')) &&
    !DATABASE_URL.includes('sslmode=require');

  pgPool = new Pool({
    connectionString: DATABASE_URL,
    ssl: isLocalPg ? false : { rejectUnauthorized: false },
  });
} else {
  const configuredPath = process.env.SQLITE_DB_PATH?.trim();
  const dataDir = path.join(__dirname, 'data');
  const dbPath = configuredPath ? path.resolve(configuredPath) : path.join(dataDir, 'tamil_sangam.db');
  const parentDir = path.dirname(dbPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }

  sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
}

export const db = {
  type: isPostgres ? 'postgresql' : 'sqlite',
  isPostgres,

  async get(sql, ...params) {
    if (isPostgres) {
      const res = await pgPool.query(toPostgresSql(sql), params);
      return res.rows[0];
    }
    return sqliteDb.prepare(sql).get(...params);
  },

  async all(sql, ...params) {
    if (isPostgres) {
      const res = await pgPool.query(toPostgresSql(sql), params);
      return res.rows;
    }
    return sqliteDb.prepare(sql).all(...params);
  },

  async run(sql, ...params) {
    if (isPostgres) {
      return await pgPool.query(toPostgresSql(sql), params);
    }
    return sqliteDb.prepare(sql).run(...params);
  },

  async exec(sql) {
    if (isPostgres) {
      return await pgPool.query(toPostgresSql(sql));
    }
    return sqliteDb.exec(sql);
  },
};

// Initialize Tables
export async function initDatabase() {
  const int64Type = isPostgres ? 'BIGINT' : 'INTEGER';

  await db.exec(`
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      membershipNumber TEXT UNIQUE,
      mobileVerified INTEGER DEFAULT 1,
      fullName TEXT NOT NULL,
      nameTamil TEXT,
      dob TEXT,
      gender TEXT,
      guardianName TEXT,
      occupation TEXT,
      education TEXT,
      bloodGroup TEXT,
      mobile TEXT NOT NULL,
      whatsapp TEXT,
      email TEXT,
      altMobile TEXT,
      doorNo TEXT,
      street TEXT,
      village TEXT,
      postOffice TEXT,
      taluk TEXT,
      district TEXT NOT NULL,
      state TEXT DEFAULT 'Tamil Nadu',
      pincode TEXT,
      country TEXT DEFAULT 'India',
      aadhaarNumber TEXT,
      aadhaarDocUrl TEXT,
      photoUrl TEXT,
      categoryId TEXT,
      categoryName TEXT,
      pasaraiId TEXT,
      pasaraiName TEXT,
      paymentMethod TEXT,
      paymentAmount REAL DEFAULT 0,
      paymentTransactionId TEXT,
      paymentDate TEXT,
      paymentStatus TEXT DEFAULT 'VERIFIED',
      paymentProofUrl TEXT DEFAULT '',
      status TEXT DEFAULT 'PENDING',
      joiningDate TEXT,
      validityDate TEXT,
      rejectionReason TEXT,
      qrCodeData TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      updatedAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_members_mobile ON members(mobile);
    CREATE INDEX IF NOT EXISTS idx_members_district ON members(district);
    CREATE INDEX IF NOT EXISTS idx_members_status ON members(status);

    CREATE TABLE IF NOT EXISTS donations (
      id TEXT PRIMARY KEY,
      receiptNumber TEXT UNIQUE NOT NULL,
      donorName TEXT NOT NULL,
      mobile TEXT,
      whatsapp TEXT,
      email TEXT,
      address TEXT,
      amount REAL NOT NULL,
      purpose TEXT,
      paymentMethod TEXT,
      transactionId TEXT,
      paymentStatus TEXT DEFAULT 'VERIFIED',
      paymentProofUrl TEXT DEFAULT '',
      date TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      titleTamil TEXT,
      date TEXT,
      time TEXT,
      venue TEXT,
      district TEXT,
      description TEXT,
      registrationFee REAL DEFAULT 0,
      maxParticipants INTEGER DEFAULT 500,
      registeredCount INTEGER DEFAULT 0,
      bannerUrl TEXT,
      pasaraiId TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS news (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      titleTamil TEXT,
      category TEXT,
      date TEXT,
      summary TEXT,
      content TEXT,
      imageUrl TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS event_registrations (
      id TEXT PRIMARY KEY,
      eventId TEXT NOT NULL,
      eventTitle TEXT,
      memberName TEXT NOT NULL,
      memberMobile TEXT NOT NULL,
      memberEmail TEXT,
      district TEXT,
      ticketsCount INTEGER DEFAULT 1,
      amountPaid REAL DEFAULT 0,
      registrationDate TEXT,
      qrCode TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id TEXT PRIMARY KEY,
      certificateNumber TEXT UNIQUE NOT NULL,
      memberId TEXT,
      memberName TEXT NOT NULL,
      title TEXT NOT NULL,
      type TEXT,
      issueDate TEXT,
      issuedBy TEXT,
      description TEXT,
      qrCode TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS admins (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL,
      district TEXT NOT NULL,
      email TEXT DEFAULT '',
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      nameTamil TEXT,
      fee REAL NOT NULL,
      validityMonths INTEGER NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS gallery (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      titleTamil TEXT,
      category TEXT,
      img TEXT NOT NULL,
      description TEXT,
      date TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS pasarai (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      nameTamil TEXT,
      description TEXT,
      descriptionTamil TEXT,
      officeBearers TEXT,
      memberCount INTEGER DEFAULT 0,
      icon TEXT,
      category TEXT,
      image TEXT,
      fee REAL DEFAULT 100
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL,
      recipientMobile TEXT,
      recipientEmail TEXT,
      targetRole TEXT DEFAULT 'ALL',
      isRead INTEGER DEFAULT 0,
      date TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS messages_log (
      id TEXT PRIMARY KEY,
      recipient TEXT NOT NULL,
      recipientType TEXT NOT NULL,
      channel TEXT NOT NULL,
      subject TEXT,
      message TEXT NOT NULL,
      status TEXT DEFAULT 'SENT',
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS otps (
      id TEXT PRIMARY KEY,
      mobile TEXT NOT NULL,
      otp TEXT NOT NULL,
      purpose TEXT NOT NULL,
      expiresAt ${int64Type} NOT NULL,
      verified INTEGER DEFAULT 0,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      email TEXT,
      district TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT DEFAULT 'NEW',
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  try {
    if (isPostgres) {
      await db.exec("ALTER TABLE admins ADD COLUMN IF NOT EXISTS email TEXT DEFAULT ''");
      await db.exec("ALTER TABLE members ADD COLUMN IF NOT EXISTS \"paymentStatus\" TEXT DEFAULT 'VERIFIED'");
      await db.exec("ALTER TABLE members ADD COLUMN IF NOT EXISTS \"paymentProofUrl\" TEXT DEFAULT ''");
      await db.exec("ALTER TABLE donations ADD COLUMN IF NOT EXISTS \"paymentStatus\" TEXT DEFAULT 'VERIFIED'");
      await db.exec("ALTER TABLE donations ADD COLUMN IF NOT EXISTS \"paymentProofUrl\" TEXT DEFAULT ''");
      await db.exec("ALTER TABLE pasarai ADD COLUMN IF NOT EXISTS fee REAL DEFAULT 100");
    } else {
      const cols = sqliteDb.prepare('PRAGMA table_info(admins)').all();
      if (!cols.some(c => c.name === 'email')) {
        sqliteDb.exec("ALTER TABLE admins ADD COLUMN email TEXT DEFAULT ''");
      }
      const mCols = sqliteDb.prepare('PRAGMA table_info(members)').all();
      if (!mCols.some(c => c.name === 'paymentStatus')) {
        sqliteDb.exec("ALTER TABLE members ADD COLUMN paymentStatus TEXT DEFAULT 'VERIFIED'");
      }
      if (!mCols.some(c => c.name === 'paymentProofUrl')) {
        sqliteDb.exec("ALTER TABLE members ADD COLUMN paymentProofUrl TEXT DEFAULT ''");
      }
      const dCols = sqliteDb.prepare('PRAGMA table_info(donations)').all();
      if (!dCols.some(c => c.name === 'paymentStatus')) {
        sqliteDb.exec("ALTER TABLE donations ADD COLUMN paymentStatus TEXT DEFAULT 'VERIFIED'");
      }
      if (!dCols.some(c => c.name === 'paymentProofUrl')) {
        sqliteDb.exec("ALTER TABLE donations ADD COLUMN paymentProofUrl TEXT DEFAULT ''");
      }
      const pCols = sqliteDb.prepare('PRAGMA table_info(pasarai)').all();
      if (!pCols.some(c => c.name === 'fee')) {
        sqliteDb.exec('ALTER TABLE pasarai ADD COLUMN fee REAL DEFAULT 100');
      }
    }
  } catch (alterErr) {
    console.warn('Note checking schema columns:', alterErr.message);
  }

  await seedInitialData();
}

// Seed initial system data if tables are empty
async function seedInitialData() {
  const adminCountRow = await db.get('SELECT COUNT(*) as count FROM admins');
  if (Number(adminCountRow?.count || 0) === 0) {
    const defaultAdmins = [
      { id: 'ADMIN-01', name: 'State HQ Super Admin', username: 'superadmin', password: 'p@$$word', role: 'SUPER_ADMIN', district: 'ALL', createdAt: '2026-01-01' },
      { id: 'ADMIN-02', name: 'Madurai District Admin', username: 'maduraiadmin', password: 'p@$$word', role: 'DISTRICT_ADMIN', district: 'Madurai', createdAt: '2026-01-05' },
      { id: 'ADMIN-03', name: 'Chennai District Admin', username: 'chennaiadmin', password: 'p@$$word', role: 'DISTRICT_ADMIN', district: 'Chennai', createdAt: '2026-01-05' },
      { id: 'ADMIN-04', name: 'Coimbatore District Admin', username: 'coimbatoreadmin', password: 'p@$$word', role: 'DISTRICT_ADMIN', district: 'Coimbatore', createdAt: '2026-01-05' },
      { id: 'ADMIN-05', name: 'Tiruchirappalli District Admin', username: 'trichyadmin', password: 'p@$$word', role: 'DISTRICT_ADMIN', district: 'Tiruchirappalli', createdAt: '2026-01-05' },
    ];
    for (const a of defaultAdmins) {
      await db.run(
        `INSERT INTO admins (id, name, username, password, role, district, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        a.id, a.name, a.username, a.password, a.role, a.district, a.createdAt
      );
    }
  }

  // Categories
  const catCountRow = await db.get('SELECT COUNT(*) as count FROM categories');
  if (Number(catCountRow?.count || 0) === 0) {
    const defaultCats = [
      { id: 'CAT-GEN', name: 'General Member', nameTamil: 'பொது உறுப்பினர்', fee: 100, validityMonths: 12, description: 'Standard annual membership with access to all Sangam activities and newsletters.' },
      { id: 'CAT-LIFE', name: 'Life Member', nameTamil: 'ஆயுள் உறுப்பினர்', fee: 1000, validityMonths: 120, description: 'Lifetime membership with voting rights in general body and priority event access.' },
      { id: 'CAT-STU', name: 'Student Member', nameTamil: 'மாணவர் உறுப்பினர்', fee: 50, validityMonths: 12, description: 'Discounted membership for active school/college students.' },
      { id: 'CAT-YOUTH', name: 'Youth Member', nameTamil: 'இளைஞர் உறுப்பினர்', fee: 100, validityMonths: 12, description: 'For members aged 18 to 35 actively engaged in youth development.' },
      { id: 'CAT-WOMEN', name: 'Women Member', nameTamil: 'மகளிர் உறுப்பினர்', fee: 100, validityMonths: 12, description: 'Dedicated membership empowering women in culture and social causes.' },
      { id: 'CAT-SENIOR', name: 'Senior Member', nameTamil: 'மூத்த உறுப்பினர்', fee: 50, validityMonths: 12, description: 'For senior citizens (aged 60+) with special recognition.' },
      { id: 'CAT-PROF', name: 'Professional Member', nameTamil: 'தொழில்முறை உறுப்பினர்', fee: 500, validityMonths: 12, description: 'For doctors, engineers, lawyers, IT professionals, and executives.' },
      { id: 'CAT-INST', name: 'Institutional Member', nameTamil: 'நிறுவன உறுப்பினர்', fee: 5000, validityMonths: 12, description: 'For registered organisations, colleges, and literary societies.' },
    ];
    for (const c of defaultCats) {
      await db.run(
        `INSERT INTO categories (id, name, nameTamil, fee, validityMonths, description)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        c.id, c.name, c.nameTamil, c.fee, c.validityMonths, c.description
      );
    }
  }

  // Initial Members
  const memCountRow = await db.get('SELECT COUNT(*) as count FROM members');
  if (Number(memCountRow?.count || 0) === 0) {
    const initialMembers = [
      {
        id: 'APP-1001',
        membershipNumber: 'TS-TN-2026-000001',
        mobileVerified: 1,
        fullName: 'Sundaram Ramachandran',
        nameTamil: 'சுந்தரம் இராமச்சந்திரன்',
        dob: '1985-06-15',
        gender: 'Male',
        guardianName: 'Ramachandran Iyer',
        occupation: 'Senior Software Engineer',
        education: 'M.Tech Computer Science',
        bloodGroup: 'O+',
        mobile: '9840123456',
        whatsapp: '9840123456',
        email: 'sundaram.r@gmail.com',
        altMobile: '',
        doorNo: '42/1',
        street: 'Anna Salai',
        village: 'Mylapore',
        postOffice: 'Mylapore HO',
        taluk: 'Mylapore',
        district: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600004',
        country: 'India',
        aadhaarNumber: '7890-1234-5678',
        aadhaarDocUrl: 'https://images.unsplash.com/photo-1568602471122-7832951cc4c5?auto=format&fit=crop&w=400&q=80',
        photoUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=300&q=80',
        categoryId: 'CAT-LIFE',
        categoryName: 'Life Member',
        pasaraiId: 'PAS-06',
        pasaraiName: 'தகவல் தொழில்நுட்பப் பாசறை',
        paymentMethod: 'UPI / GPay',
        paymentAmount: 1000,
        paymentTransactionId: 'GPI9842109581',
        paymentDate: '2026-01-10',
        status: 'APPROVED',
        joiningDate: '2026-01-10',
        validityDate: '2036-01-10',
        rejectionReason: '',
        qrCodeData: 'TS-TN-2026-000001|Sundaram Ramachandran|Chennai|CAT-LIFE'
      },
      {
        id: 'APP-1002',
        membershipNumber: 'TS-TN-2026-000002',
        mobileVerified: 1,
        fullName: 'Kavitha Thangaraj',
        nameTamil: 'கவிதா தங்கராஜ்',
        dob: '1992-09-22',
        gender: 'Female',
        guardianName: 'Thangaraj M',
        occupation: 'Professor of Tamil Literature',
        education: 'Ph.D Tamil Literature',
        bloodGroup: 'A+',
        mobile: '9789012345',
        whatsapp: '9789012345',
        email: 'kavitha.tamil@maduraicollege.edu.in',
        altMobile: '',
        doorNo: '18B',
        street: 'KK Nagar Main Road',
        village: 'KK Nagar',
        postOffice: 'KK Nagar',
        taluk: 'Madurai South',
        district: 'Madurai',
        state: 'Tamil Nadu',
        pincode: '625020',
        country: 'India',
        aadhaarNumber: '4567-8901-2345',
        aadhaarDocUrl: 'https://images.unsplash.com/photo-1544717305-2782549b5136?auto=format&fit=crop&w=400&q=80',
        photoUrl: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=300&q=80',
        categoryId: 'CAT-PROF',
        categoryName: 'Professional Member',
        pasaraiId: 'PAS-05',
        pasaraiName: 'இலக்கியப் பாசறை',
        paymentMethod: 'Net Banking',
        paymentAmount: 500,
        paymentTransactionId: 'NETB-882194012',
        paymentDate: '2026-01-12',
        status: 'APPROVED',
        joiningDate: '2026-01-12',
        validityDate: '2027-01-12',
        rejectionReason: '',
        qrCodeData: 'TS-TN-2026-000002|Kavitha Thangaraj|Madurai|CAT-PROF'
      },
      {
        id: 'APP-1003',
        membershipNumber: null,
        mobileVerified: 1,
        fullName: 'Arun Kumar Selvam',
        nameTamil: 'அருண் குமார் செல்வம்',
        dob: '1998-11-04',
        gender: 'Male',
        guardianName: 'Selvam K',
        occupation: 'Mechanical Engineer',
        education: 'B.E Mechanical',
        bloodGroup: 'B+',
        mobile: '9944012345',
        whatsapp: '9944012345',
        email: 'arun.selvam98@gmail.com',
        altMobile: '',
        doorNo: '75',
        street: 'Gandhi Road',
        village: 'RS Puram',
        postOffice: 'RS Puram HO',
        taluk: 'Coimbatore South',
        district: 'Coimbatore',
        state: 'Tamil Nadu',
        pincode: '641002',
        country: 'India',
        aadhaarNumber: '9012-3456-7890',
        aadhaarDocUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80',
        photoUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=300&q=80',
        categoryId: 'CAT-YOUTH',
        categoryName: 'Youth Member',
        pasaraiId: 'PAS-01',
        pasaraiName: 'இளைஞர் பாசறை',
        paymentMethod: 'UPI / PhonePe',
        paymentAmount: 100,
        paymentTransactionId: 'UPI-7719284102',
        paymentDate: '2026-01-18',
        status: 'PENDING',
        joiningDate: null,
        validityDate: null,
        rejectionReason: '',
        qrCodeData: null
      }
    ];

    for (const m of initialMembers) {
      await db.run(
        `INSERT INTO members (
          id, membershipNumber, mobileVerified, fullName, nameTamil, dob, gender, guardianName,
          occupation, education, bloodGroup, mobile, whatsapp, email, altMobile, doorNo, street,
          village, postOffice, taluk, district, state, pincode, country, aadhaarNumber, aadhaarDocUrl,
          photoUrl, categoryId, categoryName, pasaraiId, pasaraiName, paymentMethod, paymentAmount,
          paymentTransactionId, paymentDate, status, joiningDate, validityDate, rejectionReason, qrCodeData
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        ) ON CONFLICT (id) DO NOTHING`,
        m.id, m.membershipNumber, m.mobileVerified, m.fullName, m.nameTamil, m.dob, m.gender, m.guardianName,
        m.occupation, m.education, m.bloodGroup, m.mobile, m.whatsapp, m.email, m.altMobile, m.doorNo, m.street,
        m.village, m.postOffice, m.taluk, m.district, m.state, m.pincode, m.country, m.aadhaarNumber, m.aadhaarDocUrl,
        m.photoUrl, m.categoryId, m.categoryName, m.pasaraiId, m.pasaraiName, m.paymentMethod, m.paymentAmount,
        m.paymentTransactionId, m.paymentDate, m.status, m.joiningDate, m.validityDate, m.rejectionReason, m.qrCodeData
      );
    }
  }

  // Initial Donations
  const donCountRow = await db.get('SELECT COUNT(*) as count FROM donations');
  if (Number(donCountRow?.count || 0) === 0) {
    const initialDonations = [
      { id: 'DON-01', receiptNumber: 'TS-DON-2026-000001', donorName: 'Dr. M. Sivasankaran', mobile: '9840112233', whatsapp: '9840112233', email: 'sivasankaran.m@gmail.com', address: 'Plot 12, Anna Nagar West, Chennai', amount: 25000, purpose: 'Sangam Literature Archival & Rare Manuscript Preservation', paymentMethod: 'Net Banking NEFT', transactionId: 'NEFT-88129038', date: '2026-01-05' },
      { id: 'DON-02', receiptNumber: 'TS-DON-2026-000002', donorName: 'Mrs. Jayanthi Natarajan', mobile: '9444123456', whatsapp: '9444123456', email: 'jayanthi.natarajan@yahoo.co.in', address: '45, West Masi Street, Madurai', amount: 10000, purpose: 'Thirukkural Youth Olympiad Prizes', paymentMethod: 'UPI / GPay', transactionId: 'UPI-77129034', date: '2026-01-08' },
      { id: 'DON-03', receiptNumber: 'TS-DON-2026-000003', donorName: 'Er. R. Venkatesh', mobile: '9884056789', whatsapp: '9884056789', email: 'venkatesh.r@techcorp.com', address: 'Cross Cut Road, Gandhipuram, Coimbatore', amount: 5000, purpose: 'Free Rural Student Tamil Computing Software Kit', paymentMethod: 'Credit Card', transactionId: 'CC-99120485', date: '2026-01-14' },
    ];
    for (const d of initialDonations) {
      await db.run(
        `INSERT INTO donations (id, receiptNumber, donorName, mobile, whatsapp, email, address, amount, purpose, paymentMethod, transactionId, date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        d.id, d.receiptNumber, d.donorName, d.mobile, d.whatsapp, d.email, d.address, d.amount, d.purpose, d.paymentMethod, d.transactionId, d.date
      );
    }
  }

  // Initial Events
  const evtCountRow = await db.get('SELECT COUNT(*) as count FROM events');
  if (Number(evtCountRow?.count || 0) === 0) {
    const initialEvents = [
      { id: 'EVT-01', title: 'World Tamil Sangam Literary Conclave 2026', titleTamil: 'உலகத் தமிழ் சங்க இலக்கிய மாநாடு 2026', date: '2026-04-14', time: '09:30 AM', venue: 'Madurai World Tamil Sangam Auditorium', district: 'Madurai', description: 'Annual grand gathering of Tamil researchers, poets, and overseas Sangam representatives focusing on ancient Sangam poetry and global Tamil heritage.', registrationFee: 0, maxParticipants: 1200, registeredCount: 840, bannerUrl: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=800&q=80', pasaraiId: 'PAS-05' },
      { id: 'EVT-02', title: 'All Tamil Nadu Thirukkural Recitation Championship', titleTamil: 'அனைத்து தமிழ்நாடு திருக்குறள் முற்றோதல் பெருவிழா', date: '2026-05-01', time: '10:00 AM', venue: 'Kalaivanar Arangam, Wallajah Road', district: 'Chennai', description: 'State-level championship for students and youth with cash awards totaling 10 Lakhs, gold medals, and state honours for reciting all 1330 kurals.', registrationFee: 0, maxParticipants: 600, registeredCount: 490, bannerUrl: 'https://images.unsplash.com/photo-1524178232363-1fb2b075b655?auto=format&fit=crop&w=800&q=80', pasaraiId: 'PAS-03' },
    ];
    for (const e of initialEvents) {
      await db.run(
        `INSERT INTO events (id, title, titleTamil, date, time, venue, district, description, registrationFee, maxParticipants, registeredCount, bannerUrl, pasaraiId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        e.id, e.title, e.titleTamil, e.date, e.time, e.venue, e.district, e.description, e.registrationFee, e.maxParticipants, e.registeredCount, e.bannerUrl, e.pasaraiId
      );
    }
  }

  // Initial News
  const newsCountRow = await db.get('SELECT COUNT(*) as count FROM news');
  if (Number(newsCountRow?.count || 0) === 0) {
    const initialNews = [
      { id: 'NEWS-01', title: 'Statewide Digital Membership Drive Surpasses 1 Lakh Target', titleTamil: 'மாநில அளவிலான டிஜிட்டல் உறுப்பினர் சேர்க்கை 1 லட்சத்தை கடந்தது', category: 'Press Release', date: '2026-02-01', summary: 'Tamil Sangam achieves major historical milestone as verified digital members with smart QR cards cross 1,00,000 across 38 districts.', content: 'Tamil Sangam – Tamil Nadu has officially crossed 1,00,000 digital members across all 38 revenue districts of Tamil Nadu. The state executive council extends hearty congratulations to all district secretaries, taluk coordinators, and youth wing volunteers.', imageUrl: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=800&q=80' },
      { id: 'NEWS-02', title: 'Smart ID Card Delivery via India Post Speed Post Launched', titleTamil: 'இந்தியா போஸ்ட் ஸ்பீட் போஸ்ட் மூலம் ஸ்மார்ட் அட்டை விநியோகம் தொடக்கம்', category: 'Announcement', date: '2026-01-28', summary: 'Approved members can now receive NFC-enabled smart PVC membership cards dispatched directly to their registered residential address.', content: 'All approved life and general members will now receive official PVC Smart Cards via India Post Speed Post within 7 working days of application approval. Real-time postal tracking will be updated in the Member Dashboard.', imageUrl: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&w=800&q=80' }
    ];
    for (const n of initialNews) {
      await db.run(
        `INSERT INTO news (id, title, titleTamil, category, date, summary, content, imageUrl)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        n.id, n.title, n.titleTamil, n.category, n.date, n.summary, n.content, n.imageUrl
      );
    }
  }

  // Initial Certificates
  const certCountRow = await db.get('SELECT COUNT(*) as count FROM certificates');
  if (Number(certCountRow?.count || 0) === 0) {
    const initialCerts = [
      { id: 'CERT-01', certificateNumber: 'TS-CERT-2026-00001', memberId: 'TS-TN-2026-000001', memberName: 'Sundaram Ramachandran', title: 'Distinguished Life Member & Digital Portal Contributor', type: 'APPRECIATION', issueDate: '2026-01-15', issuedBy: 'Tamil Sangam State Headquarters, Chennai', description: 'Conferred in recognition of distinguished service in building community software tools and lifelong commitment to Tamil heritage.', qrCode: 'CERT-VERIFIED|TS-CERT-2026-00001|Sundaram Ramachandran|APPRECIATION' },
      { id: 'CERT-02', certificateNumber: 'TS-CERT-2026-00002', memberId: 'TS-TN-2026-000002', memberName: 'Kavitha Thangaraj', title: 'Excellence in Sangam Literature Research Award', type: 'HONORARY', issueDate: '2026-01-20', issuedBy: 'Madurai District Executive Council', description: 'Awarded for extraordinary scholarly research on Sangam landscape poetry and active community mentorship.', qrCode: 'CERT-VERIFIED|TS-CERT-2026-00002|Kavitha Thangaraj|HONORARY' }
    ];
    for (const c of initialCerts) {
      await db.run(
        `INSERT INTO certificates (id, certificateNumber, memberId, memberName, title, type, issueDate, issuedBy, description, qrCode)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        c.id, c.certificateNumber, c.memberId, c.memberName, c.title, c.type, c.issueDate, c.issuedBy, c.description, c.qrCode
      );
    }
  }

  // Initial Gallery
  const galCountRow = await db.get('SELECT COUNT(*) as count FROM gallery');
  if (Number(galCountRow?.count || 0) === 0) {
    const initialGallery = [
      { id: 'GAL-01', title: 'Madurai Meenakshi Temple & Golden Pond', titleTamil: 'மதுரை மீனாட்சி அம்மன் கோயில் & பொற்றாமரைக் குளம்', category: 'Culture', img: '/hero-temple.jpg', description: 'Heritage Sangam site', date: '2026-01-15' },
      { id: 'GAL-02', title: 'Madurai Temple Chariot Festival', titleTamil: 'மதுரை கோயில் தேரோட்டம்', category: 'Events', img: 'https://images.unsplash.com/photo-1609137144813-7d9921338f24?q=80&w=800&auto=format&fit=crop', description: 'Chariot festival gathering', date: '2026-01-18' },
      { id: 'GAL-03', title: 'Classical Bharatanatyam Recital', titleTamil: 'பாரம்பரிய பரதநாட்டிய அரங்கேற்றம்', category: 'Culture', img: 'https://images.unsplash.com/photo-1601972599720-36938d4ecd31?q=80&w=800&auto=format&fit=crop', description: 'Annual cultural festival recital', date: '2026-01-20' },
      { id: 'GAL-04', title: 'Tree Sapling Plantation Drive', titleTamil: 'மரக்கன்றுகள் நடும் பசுமை இயக்கம்', category: 'Welfare', img: 'https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?q=80&w=800&auto=format&fit=crop', description: '10,000 saplings planted across districts', date: '2026-01-22' }
    ];
    for (const g of initialGallery) {
      await db.run(
        `INSERT INTO gallery (id, title, titleTamil, category, img, description, date)
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        g.id, g.title, g.titleTamil, g.category, g.img, g.description, g.date
      );
    }
  }

  // Initial Pasarai Wings (All 23 Wings)
  const pasCountRow = await db.get('SELECT COUNT(*) as count FROM pasarai');
  const seeded23Setting = await db.get('SELECT value FROM settings WHERE key = ?', 'seeded_23_wings');
  if (Number(pasCountRow?.count || 0) === 0 || !seeded23Setting) {
    const defaultWings = [
      {
        id: 'PAS-01',
        name: 'Youth Wing',
        nameTamil: 'இளைஞர் பாசறை',
        description: 'Empowering young minds through sports, leadership training, and social service across Tamil Nadu.',
        descriptionTamil: 'தமிழ்நாடு முழுவதும் விளையாட்டு, தலைமைத்துவ பயிற்சி மற்றும் சமூக சேவை மூலம் இளைஞர்களை ஊக்குவித்தல்.',
        officeBearers: JSON.stringify([
          { title: 'State Secretary', name: 'K. Senthil Kumar', mobile: '+91 98765 43210' },
          { title: 'Joint Secretary', name: 'M. Arun Prasath', mobile: '+91 98765 43211' }
        ]),
        memberCount: 8450,
        icon: 'Users',
        category: 'Youth & Leadership',
        image: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-02',
        name: 'Women Wing',
        nameTamil: 'மகளிர் பாசறை',
        description: 'Fostering women entrepreneurship, self-help initiatives, and cultural leadership.',
        descriptionTamil: 'பெண்கள் தொழில்முனைவு, சுயஉதவி குழுக்கள் மற்றும் கலாச்சார தலைமையினை வளர்த்தல்.',
        officeBearers: JSON.stringify([
          { title: 'State President', name: 'Dr. S. Kanimozhi', mobile: '+91 98765 43212' },
          { title: 'Secretary', name: 'R. Meenakshi', mobile: '+91 98765 43213' }
        ]),
        memberCount: 6820,
        icon: 'HeartHandshake',
        category: 'Women Empowerment',
        image: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-03',
        name: 'Student Wing',
        nameTamil: 'மாணவர் பாசறை',
        description: 'Supporting school and university students with scholarships, debates, and career guidance.',
        descriptionTamil: 'மாணவர்களுக்கு கல்வி உதவித்தொகை, விவாதம் மற்றும் வாழ்க்கை வழிகாட்டுதல் வழங்குதல்.',
        officeBearers: JSON.stringify([
          { title: 'State Convenor', name: 'V. Karthik', mobile: '+91 98765 43214' }
        ]),
        memberCount: 11200,
        icon: 'GraduationCap',
        category: 'Education',
        image: 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-04',
        name: 'Art & Culture Wing',
        nameTamil: 'கலை & பண்பாட்டு பாசறை',
        description: 'Preserving traditional Tamil performing arts, folk music, Bharatanatyam, and drama.',
        descriptionTamil: 'பாரம்பரிய தமிழ் கலைகள், கிராமிய இசை, பரதநாட்டியம் மற்றும் நாடகங்களை பாதுகாத்தல்.',
        officeBearers: JSON.stringify([
          { title: 'State Coordinator', name: 'Kalaichudarmani P. Thangaraj', mobile: '+91 98765 43215' }
        ]),
        memberCount: 4500,
        icon: 'Palette',
        category: 'Culture',
        image: 'https://images.unsplash.com/photo-1601972599720-36938d4ecd31?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-05',
        name: 'Literature Wing',
        nameTamil: 'இலக்கியப் பாசறை',
        description: 'Promoting Sangam literature, Thirukkural symposiums, poetry meets, and book publications.',
        descriptionTamil: 'சங்க இலக்கியம், திருக்குறள் கருத்தரங்குகள், கவிவரங்கம் மற்றும் புத்தக வெளியீடுகளை ஊக்குவித்தல்.',
        officeBearers: JSON.stringify([
          { title: 'Chief Advisor', name: 'Prof. N. Muthusamy', mobile: '+91 98765 43216' }
        ]),
        memberCount: 3900,
        icon: 'BookOpen',
        category: 'Literature',
        image: 'https://images.unsplash.com/photo-1457369804613-52c61a468e7d?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-06',
        name: 'IT & Technology Wing',
        nameTamil: 'தகவல் தொழில்நுட்பப் பாசறை',
        description: 'Advancing Tamil computing, digital AI tools, open source Tamil software, and tech career mentorship.',
        descriptionTamil: 'தமிழ் கணிமை, டிஜிட்டல் AI கருவிகள், திறந்த மூல தமிழ் மென்பொருள் மற்றும் தொழில்நுட்ப வழிகாட்டுதல்.',
        officeBearers: JSON.stringify([
          { title: 'State Lead', name: 'Er. Sundararajan R.', mobile: '+91 98765 43217' }
        ]),
        memberCount: 5100,
        icon: 'Cpu',
        category: 'Technology',
        image: 'https://images.unsplash.com/photo-1518770660439-4636190af475?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-07',
        name: 'Legal Wing',
        nameTamil: 'சட்டப் பாசறை',
        description: 'Providing pro-bono legal counsel, human rights awareness, and legal aid workshops.',
        descriptionTamil: 'இலவச சட்ட ஆலோசனை, மனித உரிமைகள் விழிப்புணர்வு மற்றும் சட்ட உதவி பட்டறைகள்.',
        officeBearers: JSON.stringify([
          { title: 'Legal Counsel', name: 'Adv. A. Baskaran', mobile: '+91 98765 43218' }
        ]),
        memberCount: 1850,
        icon: 'Scale',
        category: 'Legal Aid',
        image: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-08',
        name: 'Medical & Healthcare Wing',
        nameTamil: 'மருத்துவப் பாசறை',
        description: 'Organizing medical camps, Siddha awareness, blood donation drives, and public health initiatives.',
        descriptionTamil: 'மருத்துவ முகாம்கள், சித்த மருத்துவ விழிப்புணர்வு, ரத்த தான முகாம்கள் மற்றும் பொது சுகாதார உதவிகள்.',
        officeBearers: JSON.stringify([
          { title: 'Medical Director', name: 'Dr. C. Saravanan MD', mobile: '+91 98765 43219' }
        ]),
        memberCount: 2300,
        icon: 'Stethoscope',
        category: 'Healthcare',
        image: 'https://images.unsplash.com/photo-1532629345422-7515f3d16bb6?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-09',
        name: 'Education Wing',
        nameTamil: 'கல்விப் பாசறை',
        description: 'Developing digital Tamil learning materials, teacher training, and rural library networks.',
        descriptionTamil: 'டிஜிட்டல் தமிழ் கற்றல் பொருட்கள், ஆசிரியர் பயிற்சி மற்றும் கிராமப்புற நூலக வலைப்பின்னல்.',
        officeBearers: JSON.stringify([
          { title: 'Director of Education', name: 'Dr. G. Rajendran', mobile: '+91 98765 43220' }
        ]),
        memberCount: 3400,
        icon: 'School',
        category: 'Education',
        image: 'https://images.unsplash.com/photo-1509062522246-3755977927d7?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-10',
        name: 'Media & Communications Wing',
        nameTamil: 'ஊடகப் பாசறை',
        description: 'Managing Sangam press relations, monthly journals, podcasts, and digital broadcasting.',
        descriptionTamil: 'சங்க பத்திரிகை தொடர்புகள், மாத இதழ்கள், பாட்காஸ்ட் மற்றும் டிஜிட்டல் ஒளிபரப்பு நிர்வகித்தல்.',
        officeBearers: JSON.stringify([
          { title: 'Chief Editor', name: 'S. Ramanathan', mobile: '+91 98765 43221' }
        ]),
        memberCount: 1950,
        icon: 'Radio',
        category: 'Media',
        image: 'https://images.unsplash.com/photo-1598899134739-24c46f58b8c0?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-11',
        name: 'Traders & Commerce Wing',
        nameTamil: 'வணிகர் பாசறை',
        description: 'Supporting small businesses, MSMEs, Tamil trade networking, and commerce summits.',
        descriptionTamil: 'சிறுதொழில், MSME நிறுவனங்கள், தமிழ் வணிக வலைப்பின்னல் மற்றும் வர்த்தக மாநாடுகள்.',
        officeBearers: JSON.stringify([
          { title: 'Commerce Secretary', name: 'T. Velnathan', mobile: '+91 98765 43222' }
        ]),
        memberCount: 4200,
        icon: 'Building2',
        category: 'Commerce',
        image: 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-12',
        name: 'Farmers & Agriculture Wing',
        nameTamil: 'உழவர் பாசறை',
        description: 'Promoting organic farming, water conservation, traditional seed preservation, and farmer welfare.',
        descriptionTamil: 'இயற்கை விவசாயம், நீர் பாதுகாப்பு, பாரம்பரிய விதைத் பாதுகாப்பு மற்றும் உழவர் நலன்.',
        officeBearers: JSON.stringify([
          { title: 'Agronomist Coordinator', name: 'P. Nallasamy', mobile: '+91 98765 43223' }
        ]),
        memberCount: 6100,
        icon: 'Wheat',
        category: 'Agriculture',
        image: 'https://images.unsplash.com/photo-1500937386664-56d1dfef3854?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-13',
        name: 'Labor & Workers Wing',
        nameTamil: 'தொழிலாளர் பாசறை',
        description: 'Advocating for unorganized sector workers, safety standards, and social security benefits.',
        descriptionTamil: 'அமைப்பசாரா தொழிலாளர்களின் பாதுகாப்பு, சமூக பாதுகாப்பு பலன்கள் மற்றும் உரிமைகளுக்காக குரல் கொடுத்தல்.',
        officeBearers: JSON.stringify([
          { title: 'Union Coordinator', name: 'M. Pandian', mobile: '+91 98765 43224' }
        ]),
        memberCount: 5400,
        icon: 'HardHat',
        category: 'Welfare',
        image: 'https://images.unsplash.com/photo-1504307651254-35680f356dfd?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-14',
        name: 'Environment & Ecology Wing',
        nameTamil: 'சுற்றுச்சூழல் பாசறை',
        description: 'Tree plantation drives, lake restoration, plastic-free campaigns, and biodiversity protection.',
        descriptionTamil: 'மரக்கன்றுகள் நடுதல், ஏரிகள் சீரமைத்தல், நெகிழி இல்லா பிரச்சாரம் மற்றும் பல்லுயிர் பாதுகாப்பு.',
        officeBearers: JSON.stringify([
          { title: 'Eco Lead', name: 'S. Nithya Green', mobile: '+91 98765 43225' }
        ]),
        memberCount: 3100,
        icon: 'Leaf',
        category: 'Ecology',
        image: 'https://images.unsplash.com/photo-1464226184884-fa280b87c399?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-15',
        name: 'Sports & Athletics Wing',
        nameTamil: 'விளையாட்டுப் பாசறை',
        description: 'Promoting traditional Tamil sports (Silambam, Jallikattu, Kabaddi) and state athletics tournaments.',
        descriptionTamil: 'சிலம்பம், ஜல்லிக்கட்டு, கபடி போன்ற பாரம்பரிய தமிழ் விளையாட்டுகள் மற்றும் மாநில தடகளப் போட்டிகள்.',
        officeBearers: JSON.stringify([
          { title: 'Sports Secretary', name: 'Silambam Master K. Durai', mobile: '+91 98765 43226' }
        ]),
        memberCount: 4800,
        icon: 'Trophy',
        category: 'Sports',
        image: 'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-16',
        name: 'Social Welfare & Charity Wing',
        nameTamil: 'தொண்டு & நலப் பாசறை',
        description: 'Disaster relief efforts, orphan care support, old age home aid, and food distribution.',
        descriptionTamil: 'பேரிடர் நிவாரண உதவிகள், ஆதரவற்றோர் ஆசிரம உதவி மற்றும் அன்னதான திட்டங்கள்.',
        officeBearers: JSON.stringify([
          { title: 'Charity Trustee', name: 'V. Alagappan', mobile: '+91 98765 43227' }
        ]),
        memberCount: 7200,
        icon: 'Gift',
        category: 'Social Charity',
        image: 'https://images.unsplash.com/photo-1488521787991-ed7bbaae773c?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-17',
        name: 'NRI & Diaspora Wing',
        nameTamil: 'வெளிநாடு & புலம்பெயர்ந்தோர் பாசறை',
        description: 'Connecting global Tamil Sangams in Singapore, Malaysia, USA, UK, Sri Lanka, and Gulf countries.',
        descriptionTamil: 'சிங்கப்பூர், மலேசியா, அமெரிக்கா, இலங்கை மற்றும் வளைகுடா நாடுகளில் வாழும் தமிழ் சங்கங்களை இணைத்தல்.',
        officeBearers: JSON.stringify([
          { title: 'Global Liaison', name: 'Dr. Vijay Chidambaram', mobile: '+1 408 555 0192' }
        ]),
        memberCount: 3800,
        icon: 'Globe',
        category: 'International',
        image: 'https://images.unsplash.com/photo-1526778548025-fa2f459cd5c1?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-18',
        name: 'Archeology & History Wing',
        nameTamil: 'தொல்பொருள் & வரலாற்றுப் பாசறை',
        description: 'Keeladi research awareness, ancient inscription preservation, and historical site tours.',
        descriptionTamil: 'கீழடி அகழ்வாராய்ச்சி விழிப்புணர்வு, கல்வெட்டுகள் பாதுகாப்பு மற்றும் வரலாற்று இடங்கள் பயணம்.',
        officeBearers: JSON.stringify([
          { title: 'Archaeology Advisor', name: 'Dr. R. Nagasamy', mobile: '+91 98765 43229' }
        ]),
        memberCount: 1600,
        icon: 'Landmark',
        category: 'History',
        image: 'https://images.unsplash.com/photo-1600100397608-f09074052329?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-19',
        name: 'Research & Publication Wing',
        nameTamil: 'ஆராய்ச்சிப் பாசறை',
        description: 'Funding academic research papers, publishing research journals, and manuscript digitalization.',
        descriptionTamil: 'ஆராய்ச்சிக் கட்டுரைகளுக்கு நிதியளித்தல், ஆய்வு இதழ்கள் வெளியிடுதல் மற்றும் சுவடி டிஜிட்டல் மயமாக்கல்.',
        officeBearers: JSON.stringify([
          { title: 'Research Head', name: 'Dr. M. Sivam', mobile: '+91 98765 43230' }
        ]),
        memberCount: 1250,
        icon: 'FileText',
        category: 'Research',
        image: 'https://images.unsplash.com/photo-1532094349884-543bc11b234d?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-20',
        name: 'Youth Skill Development Wing',
        nameTamil: 'இளைஞர் திறன் பாசறை',
        description: 'Vocational training, soft skills, public speaking in Tamil, and competitive exam coaching (TNPSC/UPSC).',
        descriptionTamil: 'தொழிற்பயிற்சி, ஆளுமை திறன், மேடைப்பேச்சு மற்றும் TNPSC/UPSC போட்டித்தேர்வு பயிற்சிகள்.',
        officeBearers: JSON.stringify([
          { title: 'Skill Mentor', name: 'B. Elango IAS (Retd)', mobile: '+91 98765 43231' }
        ]),
        memberCount: 5900,
        icon: 'Briefcase',
        category: 'Skill Development',
        image: 'https://images.unsplash.com/photo-1524178232363-1fb2b075b655?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-21',
        name: 'Coastal & Fishermen Wing',
        nameTamil: 'நெய்தல் & கடலோரப் பாசறை',
        description: 'Protecting coastal community livelihoods, marine safety awareness, and fishermen welfare.',
        descriptionTamil: 'கடலோர மக்களின் வாழ்வாதாரம் பாதுகாப்பு, கடல்சார் பாதுகாப்பு விழிப்புணர்வு மற்றும் மீனவர் நலன்.',
        officeBearers: JSON.stringify([
          { title: 'Coastal Lead', name: 'J. Crossman', mobile: '+91 98765 43232' }
        ]),
        memberCount: 4100,
        icon: 'Anchor',
        category: 'Coastal',
        image: 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-22',
        name: 'Tribal Welfare Wing',
        nameTamil: 'மலைவாழ் மக்கள் நலப் பாசறை',
        description: 'Preserving indigenous tribal arts, education support for Nilgiris & Javadi hills children.',
        descriptionTamil: 'பழங்குடியின மக்களின் கலைகள் பாதுகாப்பு மற்றும் மலைவாழ் குழந்தைகள் கல்வி உதவி.',
        officeBearers: JSON.stringify([
          { title: 'Tribal Secretary', name: 'C. Bomman', mobile: '+91 98765 43233' }
        ]),
        memberCount: 1400,
        icon: 'Trees',
        category: 'Tribal Welfare',
        image: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?q=80&w=800&auto=format&fit=crop'
      },
      {
        id: 'PAS-23',
        name: 'Volunteers Wing',
        nameTamil: 'தன்னார்வலர் பாசறை',
        description: 'Rapid response volunteers force for community events, emergency relief, and civic duties.',
        descriptionTamil: 'சமூக நிகழ்ச்சிகள், அவசர நிவாரணப் பணிகள் மற்றும் குடிமைப் பணிகளுக்கான தன்னார்வலர் படை.',
        officeBearers: JSON.stringify([
          { title: 'Volunteers Captain', name: 'R. Velu', mobile: '+91 98765 43234' }
        ]),
        memberCount: 9600,
        icon: 'Sparkles',
        category: 'Volunteers',
        image: 'https://images.unsplash.com/photo-1559027615-cd4628902d4a?q=80&w=800&auto=format&fit=crop'
      }
    ];

    for (const w of defaultWings) {
      await db.run(
        `INSERT INTO pasarai (id, name, nameTamil, description, descriptionTamil, officeBearers, memberCount, icon, category, image, fee)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        w.id, w.name, w.nameTamil, w.description, w.descriptionTamil, w.officeBearers, w.memberCount, w.icon, w.category, w.image, w.fee ?? 100
      );
    }

    await db.run(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      'seeded_23_wings',
      '1'
    );
  }

  // ID Format setting
  const idFormatSetting = await db.get('SELECT value FROM settings WHERE key = ?', 'id_format');
  if (!idFormatSetting) {
    await db.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING',
      'id_format',
      'TS-TN-2026-{SEQ}'
    );
  }
}
