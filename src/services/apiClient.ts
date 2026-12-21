import type { 
  MemberApplication, 
  DonationRecord, 
  EventItem, 
  NewsItem, 
  CertificateItem, 
  AdminAccount, 
  MembershipCategory, 
  GalleryItem, 
  Pasarai,
  SystemNotification,
  ContactMessage,
  PaymentPageConfig
} from '../types';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

export class ApiError extends Error {
  status: number;
  notRegistered?: boolean;
  isEndpointMissing?: boolean;

  constructor(message: string, status: number, options?: { notRegistered?: boolean; isEndpointMissing?: boolean }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.notRegistered = options?.notRegistered;
    this.isEndpointMissing = options?.isEndpointMissing;
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  if (!response.ok) {
    let errorBody: any = null;
    try {
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        errorBody = await response.json();
      }
    } catch {
      errorBody = null;
    }

    if (errorBody?.error) {
      throw new ApiError(errorBody.error, response.status, {
        notRegistered: Boolean(errorBody.notRegistered),
      });
    }

    if (response.status === 404) {
      throw new ApiError(
        `API endpoint not found (${endpoint}). Ensure the backend server is running.`,
        404,
        { isEndpointMissing: true }
      );
    }

    throw new ApiError(`Request failed with status ${response.status}`, response.status);
  }

  return response.json();
}

export const api = {
  // Health
  checkHealth: () => request<{ status: string; database: string; stats: any }>('/health'),

  // Auth & OTP
  checkMobile: (mobile: string) =>
    request<{ exists: boolean; member: MemberApplication | null }>(`/members/check-mobile/${encodeURIComponent(mobile)}`),

  sendOtp: (mobile: string, purpose: 'LOGIN' | 'REGISTRATION' = 'LOGIN', email?: string) =>
    request<{
      success: boolean;
      message: string;
      mobile: string;
      expiresAt: number;
      isRealSmsActive?: boolean;
      smsDelivered?: boolean;
      smsError?: string;
      emailSentTo?: string;
      emailDelivered?: boolean;
      isAlreadyRegistered?: boolean;
      existingMember?: MemberApplication | null;
      notRegistered?: boolean;
    }>('/auth/send-otp', {
      method: 'POST',
      body: JSON.stringify({ mobile, purpose, email })
    }),

  verifyOtp: (mobile: string, otp: string, purpose: 'LOGIN' | 'REGISTRATION' = 'LOGIN') =>
    request<{
      success: boolean;
      message: string;
      isAlreadyRegistered?: boolean;
      member?: MemberApplication | null;
    }>('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ mobile, otp, purpose })
    }),

  memberLogin: (mobile: string, otp?: string) =>
    request<{ success: boolean; member: MemberApplication }>('/auth/member-login', {
      method: 'POST',
      body: JSON.stringify({ mobile, otp })
    }),

  adminLogin: (username: string, password: string) =>
    request<{ success: boolean; admin: AdminAccount }>('/auth/admin-login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    }),

  // Members
  getMembers: (params?: { district?: string; status?: string; search?: string }) => {
    const query = new URLSearchParams();
    if (params?.district) query.set('district', params.district);
    if (params?.status) query.set('status', params.status);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString();
    return request<MemberApplication[]>(`/members${qs ? `?${qs}` : ''}`);
  },

  getMemberById: (id: string) =>
    request<MemberApplication>(`/members/${encodeURIComponent(id)}`),

  createMember: (data: Partial<MemberApplication>) =>
    request<{ success: boolean; message: string; member: MemberApplication }>('/members', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  verifyMemberPayment: (id: string, adminContext?: { adminId?: string; adminRole?: string; adminDistrict?: string }) =>
    request<{ success: boolean; message: string; member: MemberApplication }>(`/members/${encodeURIComponent(id)}/verify-payment`, {
      method: 'PUT',
      body: JSON.stringify(adminContext || {})
    }),

  approveMember: (id: string, adminContext?: { adminId?: string; adminRole?: string; adminDistrict?: string }) =>
    request<{ success: boolean; message: string; member: MemberApplication }>(`/members/${encodeURIComponent(id)}/approve`, {
      method: 'PUT',
      body: JSON.stringify(adminContext || {})
    }),

  rejectMember: (id: string, reason: string, adminContext?: { adminId?: string; adminRole?: string; adminDistrict?: string }) =>
    request<{ success: boolean; message: string; member: MemberApplication }>(`/members/${encodeURIComponent(id)}/reject`, {
      method: 'PUT',
      body: JSON.stringify({ reason, ...(adminContext || {}) })
    }),

  deleteMember: (id: string, adminContext?: { adminId?: string; adminRole?: string }) => {
    const query = new URLSearchParams();
    if (adminContext?.adminId) query.set('adminId', adminContext.adminId);
    if (adminContext?.adminRole) query.set('adminRole', adminContext.adminRole);
    const qs = query.toString();
    return request<{ success: boolean; message: string }>(`/members/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`, {
      method: 'DELETE',
      body: JSON.stringify(adminContext || {})
    });
  },

  // Donations
  getDonations: () => request<DonationRecord[]>('/donations'),

  // Payments & Razorpay Gateway
  getPaymentGatewayStatus: () =>
    request<{ razorpayEnabled: boolean; razorpayKeyId: string }>('/payments/gateway-status'),

  createRazorpayOrder: (data: { amount: number; receipt?: string; notes?: Record<string, string> }) =>
    request<{ success: boolean; orderId: string; amountPaise: number; currency: string; keyId: string }>('/payments/razorpay/create-order', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  verifyRazorpayPayment: (data: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
    expectedAmount: number;
  }) =>
    request<{ success: boolean; verified: boolean; paymentStatus: string; transactionId: string }>('/payments/razorpay/verify', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  verifyMembershipPayment: (data: {
    mobile: string;
    categoryId: string;
    pasaraiId?: string;
    paymentMethod: string;
    transactionId: string;
    amount: number;
    paymentConfirmed: boolean;
    paymentProofUrl?: string;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
  }) =>
    request<{
      success: boolean;
      verified: boolean;
      paymentStatus: 'VERIFIED' | 'PENDING_VERIFICATION';
      message: string;
      payment: {
        transactionId: string;
        paymentMethod: string;
        amount: number;
        categoryId: string;
        categoryName: string;
        pasaraiId: string;
        pasaraiName: string;
        wingFee: number;
        paymentDate: string;
        paymentStatus: 'VERIFIED' | 'PENDING_VERIFICATION';
        paymentProofUrl?: string;
        razorpayOrderId?: string;
        razorpayPaymentId?: string;
        razorpaySignature?: string;
      };
    }>('/payments/verify-membership', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  createDonation: (data: Partial<DonationRecord> & {
    paymentConfirmed?: boolean;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
  }) =>
    request<{ success: boolean; paymentStatus?: string; message: string; donation: DonationRecord }>('/donations', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  verifyDonationPayment: (id: string) =>
    request<{ success: boolean; message: string; donation: DonationRecord }>(`/donations/${encodeURIComponent(id)}/verify-payment`, {
      method: 'PUT'
    }),

  deleteDonation: (id: string) =>
    request<{ success: boolean; message: string }>(`/donations/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  // Events
  getEvents: () => request<EventItem[]>('/events'),

  createEvent: (data: Partial<EventItem>) =>
    request<EventItem>('/events', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  deleteEvent: (id: string) =>
    request<{ success: boolean; message: string }>(`/events/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  getEventRegistrations: (params?: { mobile?: string; email?: string }) => {
    const query = new URLSearchParams();
    if (params?.mobile) query.set('mobile', params.mobile);
    if (params?.email) query.set('email', params.email);
    const qs = query.toString();
    return request<Array<{ id: string; eventId: string; eventTitle: string; memberMobile: string; memberEmail?: string }>>(`/events/registrations${qs ? `?${qs}` : ''}`);
  },

  registerEvent: (
    eventId: string,
    data: {
      memberName: string;
      memberMobile: string;
      memberEmail?: string;
      district?: string;
      ticketsCount?: number;
      amountPaid?: number;
      eventTitle?: string;
      eventTitleTamil?: string;
      eventDate?: string;
      eventVenue?: string;
    }
  ) =>
    request<{ success: boolean; message: string; registration: any; event?: EventItem }>(`/events/${encodeURIComponent(eventId)}/register`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  // News
  getNews: () => request<NewsItem[]>('/news'),

  createNews: (data: Partial<NewsItem>) =>
    request<NewsItem>('/news', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  deleteNews: (id: string) =>
    request<{ success: boolean; message: string }>(`/news/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  // Certificates
  getCertificates: () => request<CertificateItem[]>('/certificates'),

  createCertificate: (data: Partial<CertificateItem>) =>
    request<CertificateItem>('/certificates', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  deleteCertificate: (id: string) =>
    request<{ success: boolean; message: string }>(`/certificates/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  // Admins
  getAdmins: () => request<AdminAccount[]>('/admins'),

  createAdmin: (data: Partial<AdminAccount>) =>
    request<AdminAccount>('/admins', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  updateAdmin: (id: string, data: Partial<AdminAccount>) =>
    request<AdminAccount>(`/admins/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),

  deleteAdmin: (id: string) =>
    request<{ success: boolean; message: string }>(`/admins/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  // Categories
  getCategories: () => request<MembershipCategory[]>('/categories'),

  updateCategoryFee: (id: string, fee: number) =>
    request<{ success: boolean; message: string }>(`/categories/${encodeURIComponent(id)}/fee`, {
      method: 'PUT',
      body: JSON.stringify({ fee })
    }),

  // Gallery
  getGallery: () => request<GalleryItem[]>('/gallery'),

  createGalleryItem: (data: Partial<GalleryItem>) =>
    request<GalleryItem>('/gallery', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  deleteGalleryItem: (id: string) =>
    request<{ success: boolean; message: string }>(`/gallery/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  // Pasarai Wings
  getPasarai: () => request<Pasarai[]>('/pasarai'),

  createPasarai: (data: Partial<Pasarai>) =>
    request<Pasarai>('/pasarai', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  deletePasarai: (id: string) =>
    request<{ success: boolean; message: string }>(`/pasarai/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  updatePasaraiFee: (id: string, fee: number) =>
    request<{ success: boolean; wing: Pasarai; message: string }>(`/pasarai/${encodeURIComponent(id)}/fee`, {
      method: 'PUT',
      body: JSON.stringify({ fee })
    }),

  updateAllPasaraiFees: (fees: Array<{ id: string; fee: number }>) =>
    request<{ success: boolean; message: string }>('/pasarai/fees/bulk', {
      method: 'PUT',
      body: JSON.stringify({ fees })
    }),

  // Notifications & Audit Message Logs
  getNotifications: (params?: { mobile?: string; email?: string; role?: string }) => {
    const query = new URLSearchParams();
    if (params?.mobile) query.set('mobile', params.mobile);
    if (params?.email) query.set('email', params.email);
    if (params?.role) query.set('role', params.role);
    const qs = query.toString();
    return request<SystemNotification[]>(`/notifications${qs ? `?${qs}` : ''}`);
  },

  markNotificationRead: (id: string) =>
    request<{ success: boolean; message: string }>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PUT'
    }),

  deleteNotification: (id: string) =>
    request<{ success: boolean; message: string }>(`/notifications/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  getMessageLogs: () =>
    request<Array<{
      id: string;
      recipient: string;
      recipientType: string;
      channel: string;
      subject: string;
      message: string;
      status: string;
      createdAt: string;
    }>>('/messages/logs'),

  deleteMessageLog: (id: string) =>
    request<{ success: boolean; message: string }>(`/messages/logs/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  // SMS Gateway Settings
  getSmsSettings: () =>
    request<{
      fast2smsConfigured: boolean;
      twofactorConfigured: boolean;
      twilioConfigured: boolean;
      activeProvider: string;
      senderId: string;
      instructions: {
        fast2sms: string;
        twofactor: string;
        twilio: string;
      };
    }>('/settings/sms'),

  updateSmsSettings: (data: {
    fast2sms_api_key?: string;
    twofactor_api_key?: string;
    twilio_account_sid?: string;
    twilio_auth_token?: string;
    twilio_phone_number?: string;
  }) =>
    request<{ success: boolean; message: string }>('/settings/sms', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  testSmsDispatch: (mobile: string) =>
    request<{
      success: boolean;
      message: string;
      mobile: string;
      isRealSmsActive?: boolean;
      smsDelivered?: boolean;
      smsError?: string;
      emailSentTo?: string;
      emailDelivered?: boolean;
    }>('/settings/test-sms', {
      method: 'POST',
      body: JSON.stringify({ mobile })
    }),

  getEmailSettings: () =>
    request<{
      smtpConfigured: boolean;
      smtpDirectConfigured?: boolean;
      brevoConfigured?: boolean;
      resendConfigured?: boolean;
      webhookConfigured?: boolean;
      activeEmailProvider?: string;
      smtpHost: string;
      smtpPort: string;
      smtpUser: string;
      smtpFrom: string;
      adminEmail: string;
      adminMobile: string;
    }>('/settings/email'),

  updateEmailSettings: (data: {
    smtp_host?: string;
    smtp_port?: string;
    smtp_user?: string;
    smtp_pass?: string;
    smtp_from?: string;
    admin_email?: string;
    admin_mobile?: string;
    brevo_api_key?: string;
    resend_api_key?: string;
    email_webhook_url?: string;
  }) =>
    request<{ success: boolean; message: string }>('/settings/email', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  testEmailDispatch: (email?: string) =>
    request<{ success: boolean; message: string; recipient: string; provider?: string }>('/settings/test-email', {
      method: 'POST',
      body: JSON.stringify({ email })
    }),

  getPaymentSettings: () =>
    request<PaymentPageConfig>('/settings/payment'),

  updatePaymentSettings: (data: Partial<PaymentPageConfig> & { razorpayKeySecret?: string }) =>
    request<{ success: boolean; config: PaymentPageConfig; message: string }>('/settings/payment', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  // Contact Messages & Inquiries
  sendContactMessage: (data: { name: string; mobile: string; email?: string; district: string; message: string }) =>
    request<{ success: boolean; message: string; id: string }>('/contact', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  getContactMessages: () =>
    request<ContactMessage[]>('/contact'),

  resolveContactMessage: (id: string) =>
    request<{ success: boolean; message: string }>(`/contact/${encodeURIComponent(id)}/resolve`, {
      method: 'PUT'
    }),

  deleteContactMessage: (id: string) =>
    request<{ success: boolean; message: string }>(`/contact/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    })
};
