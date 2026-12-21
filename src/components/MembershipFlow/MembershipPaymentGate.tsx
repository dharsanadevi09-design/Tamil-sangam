import React, { useState, useEffect } from 'react';
import type { MembershipCategory, Pasarai, PaymentPageConfig } from '../../types';
import { MEMBERSHIP_CATEGORIES, PASARAI_WINGS } from '../../data/mockData';
import { getCategories, saveCategories, getPasaraiWings } from '../../services/storageService';
import { api } from '../../services/apiClient';
import { openRazorpayCheckout } from '../../utils/razorpayCheckout';
import {
  ShieldCheck,
  CreditCard,
  X,
  RefreshCw,
  Smartphone,
  Lock,
  CheckCircle2,
  ArrowRight,
  AlertTriangle,
  QrCode,
  Building2,
  ExternalLink,
  Upload,
  Clock,
  Sparkles
} from 'lucide-react';
import confetti from 'canvas-confetti';

export interface VerifiedMembershipPayment {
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
}

interface MembershipPaymentGateProps {
  verifiedMobile: string;
  preselectedPasaraiId?: string;
  onPaymentVerified: (payment: VerifiedMembershipPayment) => void;
  onCancel: () => void;
  currentLang: 'en' | 'ta';
}

export const MembershipPaymentGate: React.FC<MembershipPaymentGateProps> = ({
  verifiedMobile,
  preselectedPasaraiId,
  onPaymentVerified,
  onCancel,
  currentLang
}) => {
  const [categories, setCategories] = useState<MembershipCategory[]>(() => {
    const cached = getCategories();
    return cached.length > 0 ? cached : MEMBERSHIP_CATEGORIES;
  });
  const [wings, setWings] = useState<Pasarai[]>(() => {
    const cached = getPasaraiWings();
    return cached.length > 0 ? cached : PASARAI_WINGS;
  });

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(categories[0]?.id || 'CAT-GEN');
  const [selectedWingId, setSelectedWingId] = useState<string>(preselectedPasaraiId || wings[0]?.id || 'PAS-01');
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'CARD' | 'NETBANKING'>('UPI');

  const [paymentConfig, setPaymentConfig] = useState<PaymentPageConfig>({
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
  });
  const [razorpayEnabled, setRazorpayEnabled] = useState(false);

  // Manual UTR Proof Fields (used only when Razorpay gateway is not configured)
  const [transactionId, setTransactionId] = useState('');
  const [upiVpa, setUpiVpa] = useState('');
  const [cardName, setCardName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [selectedBank, setSelectedBank] = useState('State Bank of India (SBI)');
  const [paymentProofUrl, setPaymentProofUrl] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);

  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedReceipt, setSubmittedReceipt] = useState<VerifiedMembershipPayment | null>(null);

  useEffect(() => {
    api.getCategories()
      .then((res) => {
        if (Array.isArray(res) && res.length > 0) {
          setCategories(res);
          saveCategories(res);
          if (!res.some(c => c.id === selectedCategoryId)) {
            setSelectedCategoryId(res[0].id);
          }
        }
      })
      .catch(() => {});

    api.getPasarai()
      .then((res) => {
        if (Array.isArray(res) && res.length > 0) {
          setWings(res);
          if (preselectedPasaraiId && res.some(w => w.id === preselectedPasaraiId)) {
            setSelectedWingId(preselectedPasaraiId);
          } else if (!res.some(w => w.id === selectedWingId)) {
            setSelectedWingId(res[0].id);
          }
        }
      })
      .catch(() => {});

    api.getPaymentSettings()
      .then((cfg) => {
        if (cfg) {
          setPaymentConfig(cfg);
          if (cfg.bankName) setSelectedBank(cfg.bankName);
          if (!cfg.enableUpi) {
            if (cfg.enableCard) setPaymentMethod('CARD');
            else if (cfg.enableNetBanking) setPaymentMethod('NETBANKING');
          }
        }
      })
      .catch(() => {});

    api.getPaymentGatewayStatus()
      .then((gw) => setRazorpayEnabled(Boolean(gw?.razorpayEnabled)))
      .catch(() => setRazorpayEnabled(false));
  }, []);

  const selectedCategory = categories.find(c => c.id === selectedCategoryId) || categories[0];
  const selectedWing = wings.find(w => w.id === selectedWingId) || wings[0];

  const categoryFee = Number(selectedCategory?.fee || 100);
  const wingFee = Number(selectedWing?.fee ?? 100);
  const payableAmount = categoryFee + wingFee;
  const upiDeepLink = `upi://pay?pa=${encodeURIComponent(paymentConfig.upiId)}&pn=${encodeURIComponent(paymentConfig.upiMerchantName)}&am=${payableAmount}&cu=INR&tn=${encodeURIComponent(`TS ${selectedWing?.name || 'Wing'} ${verifiedMobile}`)}`;

  const handleProofUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofFileName(file.name);
    const reader = new FileReader();
    reader.onloadend = () => setPaymentProofUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  // REAL RAZORPAY ONLINE GATEWAY FLOW
  const handleRazorpayPay = async () => {
    setErrorMsg('');
    setIsVerifying(true);
    try {
      const order = await api.createRazorpayOrder({
        amount: payableAmount,
        receipt: `MEM-${verifiedMobile}-${Date.now().toString().slice(-6)}`,
        notes: {
          mobile: verifiedMobile,
          categoryId: selectedCategory.id,
          pasaraiId: selectedWing?.id || 'PAS-01'
        }
      });

      const rzpResponse = await openRazorpayCheckout({
        keyId: order.keyId,
        orderId: order.orderId,
        amountPaise: order.amountPaise,
        currency: order.currency,
        name: 'தமிழ் சங்கம் தமிழ்நாடு',
        description: `${selectedCategory.name} + ${selectedWing?.name || 'Wing'}`,
        prefill: { contact: verifiedMobile }
      });

      const verifyRes = await api.verifyMembershipPayment({
        mobile: verifiedMobile,
        categoryId: selectedCategory.id,
        pasaraiId: selectedWing?.id || 'PAS-01',
        paymentMethod: 'Razorpay Online (Verified)',
        transactionId: rzpResponse.razorpay_payment_id,
        amount: payableAmount,
        paymentConfirmed: true,
        razorpayOrderId: rzpResponse.razorpay_order_id,
        razorpayPaymentId: rzpResponse.razorpay_payment_id,
        razorpaySignature: rzpResponse.razorpay_signature
      });

      setSubmittedReceipt(verifyRes.payment);
      try {
        confetti({ particleCount: 95, spread: 75, origin: { y: 0.6 } });
      } catch {
        // confetti fallback
      }
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
        (currentLang === 'ta'
          ? 'கட்டணம் நிறைவடையவில்லை. பணம் செலுத்தப்பட்ட பின்பே அடுத்த படிக்கு செல்ல முடியும்.'
          : 'Payment was not completed. Please complete real payment to proceed.')
      );
    } finally {
      setIsVerifying(false);
    }
  };

  // MANUAL UTR PROOF SUBMISSION (Marks PENDING_VERIFICATION — NO FAKE SUCCESS)
  const handleManualUtrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanTxn = transactionId.trim();
    if (!/^[A-Za-z0-9_-]{10,36}$/.test(cleanTxn) || /^(.)\1+$/.test(cleanTxn) || /^(TEST|FAKE|DUMMY|DEMO|SAMPLE)/i.test(cleanTxn)) {
      setErrorMsg(
        currentLang === 'ta'
          ? 'உண்மையான 10–30 இலக்க UPI UTR / வங்கி பரிவர்த்தனை எண்ணை உள்ளிடவும் (TEST அல்லது போலியான எண்கள் ஏற்கப்படாது).'
          : 'Please enter a genuine 10–30 character UPI UTR / Bank Reference number (dummy/test IDs are rejected).'
      );
      return;
    }

    if (paymentMethod === 'CARD') {
      const digits = cardNumber.replace(/\D/g, '');
      if (digits.length < 12 || !cardExpiry.trim() || cardCvv.trim().length < 3 || !cardName.trim()) {
        setErrorMsg(currentLang === 'ta' ? 'சரியான கார்டு விவரங்களை உள்ளிடவும்.' : 'Please enter valid card details.');
        return;
      }
    }

    if (!paymentConfirmed) {
      setErrorMsg(
        currentLang === 'ta'
          ? `₹${payableAmount} உண்மையிலேயே அனுப்பப்பட்டதை உறுதிப்படுத்தவும்.`
          : `Please confirm that ₹${payableAmount} has actually been transferred.`
      );
      return;
    }

    const methodLabel =
      paymentMethod === 'UPI'
        ? `UPI / GPay${upiVpa.trim() ? ` (${upiVpa.trim()})` : ''}`
        : paymentMethod === 'CARD'
        ? 'Debit / Credit Card'
        : `Net Banking (${selectedBank})`;

    setIsVerifying(true);
    try {
      const res = await api.verifyMembershipPayment({
        mobile: verifiedMobile,
        categoryId: selectedCategory.id,
        pasaraiId: selectedWing?.id || 'PAS-01',
        paymentMethod: methodLabel,
        transactionId: cleanTxn,
        amount: payableAmount,
        paymentConfirmed: true,
        paymentProofUrl
      });

      setSubmittedReceipt(res.payment);
    } catch (err: any) {
      if (err?.isEndpointMissing) {
        setSubmittedReceipt({
          transactionId: cleanTxn,
          paymentMethod: methodLabel,
          amount: payableAmount,
          categoryId: selectedCategory.id,
          categoryName: selectedCategory.name,
          pasaraiId: selectedWing?.id || 'PAS-01',
          pasaraiName: selectedWing?.nameTamil || selectedWing?.name || 'இளைஞர் பாசறை',
          wingFee,
          paymentDate: new Date().toISOString().split('T')[0],
          paymentStatus: 'PENDING_VERIFICATION',
          paymentProofUrl
        });
      } else {
        setErrorMsg(err?.message || 'Payment verification failed.');
      }
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] dark:bg-slate-950 py-8 sm:py-12 px-3 sm:px-6 transition-colors duration-300">
      <div className="max-w-4xl mx-auto bg-white dark:bg-[#1E232B] rounded-3xl shadow-2xl border border-slate-200/80 dark:border-gray-800 overflow-hidden text-slate-900 dark:text-white">

        {/* Maroon Header */}
        <div className="bg-gradient-to-r from-[#8B1E26] via-[#72151C] to-[#600D13] text-white p-6 sm:p-8 border-b-2 border-amber-400/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="bg-emerald-500 text-white text-[11px] font-black px-2.5 py-0.5 rounded-full uppercase inline-flex items-center gap-1 shadow">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{currentLang === 'ta' ? 'படி 1: OTP சரிபார்க்கப்பட்டது' : 'Step 1: OTP Verified'}</span>
              </span>
              <span className="text-xs text-amber-200 font-mono font-bold">+91 {verifiedMobile}</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white mt-2 font-heading">
              {currentLang === 'ta' ? 'படி 2: உறுப்பினர் & பாசறை கட்டணம் செலுத்துதல்' : 'Step 2: Membership & All Wings Fee Payment'}
            </h2>
            <p className="text-xs text-amber-100/90 mt-1">
              {currentLang === 'ta'
                ? 'உறுப்பினர் பிரிவு மற்றும் 23 பாசறைகளில் ஒன்றைத் தேர்ந்தெடுத்து உண்மையான கட்டணம் செலுத்திய பிறகே அடுத்த படிக்கு செல்ல முடியும்.'
                : 'Select your Membership Category & Sangam Wing and complete real payment to unlock the next registration process.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="text-xs font-semibold text-white/90 hover:text-white bg-black/30 hover:bg-black/50 px-3.5 py-2 rounded-xl border border-white/20 transition-all cursor-pointer inline-flex items-center gap-1"
          >
            <X className="w-4 h-4" />
            <span>{currentLang === 'ta' ? 'ரத்து' : 'Cancel'}</span>
          </button>
        </div>

        {/* 3-Step Indicator */}
        <div className="grid grid-cols-3 bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-gray-800 text-[11px] font-bold">
          <div className="p-3 text-center text-emerald-700 dark:text-emerald-400 border-r border-slate-200 dark:border-gray-800">
            ✓ 1. {currentLang === 'ta' ? 'OTP சரிபார்ப்பு' : 'Mobile OTP'}
          </div>
          <div className={`p-3 text-center border-r border-slate-200 dark:border-gray-800 ${
            submittedReceipt?.paymentStatus === 'VERIFIED'
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-[#8B1E26] dark:text-amber-400 bg-red-50/70 dark:bg-red-950/30'
          }`}>
            {submittedReceipt ? (submittedReceipt.paymentStatus === 'VERIFIED' ? '✓' : '⏳') : '●'} 2. {currentLang === 'ta' ? 'கட்டணம் செலுத்துதல்' : 'Pay Fee & Wing'}
          </div>
          <div className="p-3 text-center text-slate-400 dark:text-slate-500">
            ○ 3. {currentLang === 'ta' ? 'உறுப்பினர் பதிவு' : 'Become Member'}
          </div>
        </div>

        <div className="p-6 sm:p-8">
          {submittedReceipt ? (
            /* PAYMENT RESULT VIEW (Distinguishes REAL VERIFIED vs PENDING BANK CHECK!) */
            <div className="space-y-6 py-2 animate-fadeIn">
              {submittedReceipt.paymentStatus === 'VERIFIED' ? (
                <div className="text-center space-y-2">
                  <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mx-auto border-2 border-emerald-400">
                    <CheckCircle2 className="w-10 h-10" />
                  </div>
                  <h3 className="text-2xl font-extrabold font-heading text-emerald-700 dark:text-emerald-400">
                    {currentLang === 'ta' ? 'Payment Successful ✓ கட்டணம் பெறப்பட்டது!' : 'Payment Successful ✓ Verified via Gateway!'}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                    {currentLang === 'ta'
                      ? 'உங்கள் கட்டணம் Razorpay மூலம் உண்மையாக சரிபார்க்கப்பட்டது. இப்போது அடுத்த படியில் உங்கள் விவரங்களைப் பதிவு செய்யலாம்.'
                      : 'Your real payment has been cryptographically verified. Proceed to the next step to complete your membership.'}
                  </p>
                </div>
              ) : (
                <div className="text-center space-y-2">
                  <div className="w-16 h-16 bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center mx-auto border-2 border-amber-400">
                    <Clock className="w-10 h-10" />
                  </div>
                  <h3 className="text-xl sm:text-2xl font-extrabold font-heading text-amber-700 dark:text-amber-300">
                    {currentLang === 'ta' ? 'UTR ஆதாரம் சமர்ப்பிக்கப்பட்டது — வங்கி சரிபார்ப்பு நிலுவையில்' : 'UTR Proof Recorded — Pending Bank Verification'}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                    {currentLang === 'ta'
                      ? 'பணம் உண்மையாக வங்கிக்கு வந்ததை மாவட்ட நிர்வாகி சரிபார்த்த பிறகே "Payment Successful" செய்தி/மின்னஞ்சல் மற்றும் உறுப்பினர் அங்கீகாரம் வழங்கப்படும்.'
                      : 'Your UTR is recorded for bank check. "Payment Successful" email/SMS and membership approval will only be issued after District Admin confirms real bank receipt.'}
                  </p>
                </div>
              )}

              <div className={`border rounded-2xl p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs ${
                submittedReceipt.paymentStatus === 'VERIFIED'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
              }`}>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">CATEGORY</span>
                  <span className="font-bold">{submittedReceipt.categoryName}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">SELECTED WING</span>
                  <span className="font-bold">{submittedReceipt.pasaraiName}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">TOTAL AMOUNT</span>
                  <span className="font-mono font-extrabold text-base">₹{submittedReceipt.amount}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">PAYMENT REF / UTR</span>
                  <span className="font-mono font-bold text-[#8B1E26] dark:text-amber-300">{submittedReceipt.transactionId}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onPaymentVerified(submittedReceipt)}
                className="w-full flex items-center justify-center gap-2 bg-[#8B1E26] hover:bg-[#72151C] text-white font-extrabold py-4 rounded-2xl shadow-xl transition-all uppercase text-sm tracking-wider cursor-pointer hover:scale-[1.01]"
              >
                <span>
                  {currentLang === 'ta'
                    ? 'அடுத்த படி: உறுப்பினர் பதிவுப் படிவத்திற்குச் செல்க'
                    : 'PROCEED TO NEXT STEP: MEMBERSHIP REGISTRATION'}
                </span>
                <ArrowRight className="w-5 h-5 text-amber-300" />
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {errorMsg && (
                <div className="bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 p-4 rounded-xl text-xs font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* 1. Membership Categories */}
              <div className="space-y-3">
                <label className="block text-sm font-extrabold text-slate-900 dark:text-white font-heading">
                  {currentLang === 'ta'
                    ? '1. உறுப்பினர் வகையைத் தேர்ந்தெடுக்கவும் *'
                    : '1. Select Membership Category *'}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {categories.map((cat) => {
                    const isSelected = selectedCategory?.id === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategoryId(cat.id)}
                        className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#FDF2F2] dark:bg-red-950/40 border-2 border-[#8B1E26] dark:border-amber-400 shadow-md'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-gray-800 hover:border-[#8B1E26]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="font-extrabold text-xs">{currentLang === 'ta' ? cat.nameTamil : cat.name}</span>
                          <span className="font-black text-[#8B1E26] dark:text-amber-400 text-sm">₹{cat.fee}</span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {currentLang === 'ta' ? cat.name : cat.nameTamil} • {cat.validityMonths}m
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. ALL 23 WINGS PAYMENT SELECTOR */}
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-gray-800">
                <div className="flex items-center justify-between">
                  <label className="block text-sm font-extrabold text-slate-900 dark:text-white font-heading">
                    {currentLang === 'ta'
                      ? `2. அனைத்து ${wings.length} பாசறைப் பிரிவுகள் கட்டணம் (ஒன்றைத் தேர்ந்தெடுக்கவும்) *`
                      : `2. All ${wings.length} Sangam Wings Payment (Select Your Wing) *`}
                  </label>
                  <span className="text-[11px] font-bold text-[#8B1E26] dark:text-amber-400 bg-red-50 dark:bg-red-950/40 px-2.5 py-0.5 rounded-full">
                    {wings.length} Wings
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1 p-2 rounded-2xl border border-slate-200 dark:border-gray-800 bg-slate-50/70 dark:bg-slate-900/50">
                  {wings.map((w) => {
                    const isSelected = selectedWing?.id === w.id;
                    const wFee = Number(w.fee ?? 100);
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setSelectedWingId(w.id)}
                        className={`text-left p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-[#8B1E26] text-white border-[#8B1E26] shadow-md'
                            : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-gray-700 hover:border-[#8B1E26]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-extrabold text-xs truncate">
                            {currentLang === 'ta' ? w.nameTamil : w.name}
                          </p>
                          <p className={`text-[10px] truncate ${isSelected ? 'text-amber-200' : 'text-slate-500 dark:text-gray-400'}`}>
                            {currentLang === 'ta' ? w.name : w.nameTamil}
                          </p>
                        </div>
                        <span className={`font-mono font-black text-xs px-2 py-0.5 rounded-lg shrink-0 ${
                          isSelected ? 'bg-amber-400 text-slate-950' : 'bg-red-50 dark:bg-red-950/60 text-[#8B1E26] dark:text-amber-300'
                        }`}>
                          ₹{wFee}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Total Breakdown Banner */}
              <div className="bg-gradient-to-r from-[#8B1E26] via-[#72151C] to-[#600D13] text-white p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-l-4 border-amber-400 shadow-lg">
                <div>
                  <p className="text-xs text-amber-100/90">
                    {currentLang === 'ta'
                      ? `உறுப்பினர் (₹${categoryFee}) + ${selectedWing?.nameTamil || 'பாசறை'} (₹${wingFee})`
                      : `Category (₹${categoryFee}) + ${selectedWing?.name || 'Wing'} (₹${wingFee})`}
                  </p>
                  <p className="text-3xl font-extrabold text-amber-300 font-mono mt-0.5">₹{payableAmount}</p>
                </div>
                <div className="text-left sm:text-right text-xs">
                  <p className="font-bold">{currentLang === 'ta' ? selectedCategory?.nameTamil : selectedCategory?.name}</p>
                  <p className="text-amber-200 font-semibold">{currentLang === 'ta' ? selectedWing?.nameTamil : selectedWing?.name}</p>
                  <p className="text-emerald-300 inline-flex items-center gap-1 mt-1 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{razorpayEnabled ? 'Real Gateway Instant Verification' : 'Real Bank UTR Required'}</span>
                  </p>
                </div>
              </div>

              {/* REAL GATEWAY vs MANUAL BANK TRANSFER */}
              {razorpayEnabled ? (
                <div className="bg-emerald-50 dark:bg-emerald-950/30 border-2 border-emerald-400 dark:border-emerald-700 rounded-2xl p-6 space-y-4 text-center">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-black uppercase">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Razorpay Real-Time Payment Gateway Active</span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 max-w-lg mx-auto">
                    {currentLang === 'ta'
                      ? 'GPay, PhonePe, Paytm UPI, டெபிட்/கிரெடிட் கார்டு அல்லது நெட் பேங்கிங் மூலம் உண்மையான பணம் செலுத்தவும். பணம் வெற்றிகரமாக பெறப்பட்டால் மட்டுமே Success எனக் காட்டப்படும்.'
                      : 'Pay via GPay, PhonePe, Paytm UPI, Card, or Net Banking using Razorpay. Success is confirmed ONLY when your actual payment clears.'}
                  </p>

                  <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={onCancel}
                      disabled={isVerifying}
                      className="w-full sm:w-auto px-6 py-3.5 rounded-xl border border-slate-300 dark:border-gray-700 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {currentLang === 'ta' ? 'ரத்து செய்க' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      onClick={handleRazorpayPay}
                      disabled={isVerifying}
                      className="w-full sm:w-auto flex items-center justify-center gap-2 bg-[#8B1E26] hover:bg-[#72151C] text-white font-extrabold px-8 py-4 rounded-xl shadow-xl uppercase text-xs tracking-wider cursor-pointer disabled:opacity-60"
                    >
                      {isVerifying ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>{currentLang === 'ta' ? 'கட்டணம் சரிபார்க்கப்படுகிறது...' : 'Processing Gateway...'}</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-4 h-4" />
                          <span>{currentLang === 'ta' ? `இப்போதே ₹${payableAmount} செலுத்தவும் (Razorpay)` : `PAY ₹${payableAmount} NOW (UPI / CARD / BANK)`}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleManualUtrSubmit} className="space-y-5">
                  <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-2xl p-4 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                    <Clock className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
                    <div>
                      <p className="font-extrabold">
                        {currentLang === 'ta'
                          ? 'நேரடி UPI / வங்கி சரிபார்ப்பு முறை (போலி Success காட்டப்படாது)'
                          : 'Direct UPI / Bank Transfer Mode (No Instant Fake Success)'}
                      </p>
                      <p className="mt-0.5 opacity-90">
                        {currentLang === 'ta'
                          ? 'நீங்கள் கீழே உள்ள QR / வங்கி கணக்கிற்கு பணம் அனுப்பி 12 இலக்க UTR எண்ணை உள்ளிடவும். நிர்வாகி வங்கி வரவைச் சரிபார்த்த பின்னரே "Payment Successful" மின்னஞ்சல்/SMS வரும். (உடனடி தானியங்கி சரிபார்ப்பிற்கு Admin → Payment Settings-ல் Razorpay Key இணைக்கவும்.)'
                          : 'Pay via UPI QR / Bank below and enter your genuine 12-digit UTR. Status stays Pending Bank Verification until Admin confirms actual credit (or connect Razorpay Keys in Admin → Payment Settings for instant verification).'}
                      </p>
                    </div>
                  </div>

                  {/* Method Tabs */}
                  <div className="grid grid-cols-3 gap-2.5 text-xs">
                    {paymentConfig.enableUpi !== false && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('UPI')}
                        className={`p-3 rounded-2xl border font-bold flex flex-col items-center gap-1 cursor-pointer ${
                          paymentMethod === 'UPI'
                            ? 'bg-[#FDF2F2] dark:bg-red-950/50 border-2 border-[#8B1E26] dark:border-amber-400 text-[#8B1E26] dark:text-amber-300'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-gray-800'
                        }`}
                      >
                        <Smartphone className="w-4 h-4" />
                        <span>UPI / QR</span>
                      </button>
                    )}
                    {paymentConfig.enableCard !== false && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('CARD')}
                        className={`p-3 rounded-2xl border font-bold flex flex-col items-center gap-1 cursor-pointer ${
                          paymentMethod === 'CARD'
                            ? 'bg-[#FDF2F2] dark:bg-red-950/50 border-2 border-[#8B1E26] dark:border-amber-400 text-[#8B1E26] dark:text-amber-300'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-gray-800'
                        }`}
                      >
                        <CreditCard className="w-4 h-4" />
                        <span>Card</span>
                      </button>
                    )}
                    {paymentConfig.enableNetBanking !== false && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('NETBANKING')}
                        className={`p-3 rounded-2xl border font-bold flex flex-col items-center gap-1 cursor-pointer ${
                          paymentMethod === 'NETBANKING'
                            ? 'bg-[#FDF2F2] dark:bg-red-950/50 border-2 border-[#8B1E26] dark:border-amber-400 text-[#8B1E26] dark:text-amber-300'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-gray-800'
                        }`}
                      >
                        <Building2 className="w-4 h-4" />
                        <span>Net Banking</span>
                      </button>
                    )}
                  </div>

                  {paymentMethod === 'UPI' && (
                    <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-gray-800 space-y-3">
                      <div className="flex flex-col sm:flex-row items-center gap-4 bg-white dark:bg-slate-800/80 p-3.5 rounded-xl border border-slate-200 dark:border-gray-700">
                        <div className="w-28 h-28 bg-white p-1.5 rounded-lg border-2 border-[#8B1E26] dark:border-amber-400 shrink-0 flex items-center justify-center">
                          <img
                            src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(upiDeepLink)}`}
                            alt="UPI QR"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div className="space-y-1.5 text-center sm:text-left">
                          <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                            <QrCode className="w-3.5 h-3.5" /> Scan & Pay ₹{payableAmount} ({paymentConfig.upiMerchantName})
                          </span>
                          <p className="text-xs font-semibold">
                            {currentLang === 'ta' ? paymentConfig.paymentNoteTamil : paymentConfig.paymentNote}
                          </p>
                          <p className="text-xs font-mono">
                            UPI ID: <strong className="text-[#8B1E26] dark:text-amber-400">{paymentConfig.upiId}</strong>
                          </p>
                          <a
                            href={upiDeepLink}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#8B1E26] hover:bg-[#72151C] text-white rounded-lg text-[11px] font-bold"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>{currentLang === 'ta' ? `UPI செயலி திறக்கவும் (₹${payableAmount})` : `Pay ₹${payableAmount} via UPI App`}</span>
                          </a>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={upiVpa}
                        onChange={(e) => setUpiVpa(e.target.value)}
                        placeholder={currentLang === 'ta' ? 'உங்கள் UPI ID (விருப்பம்)' : 'Your UPI ID (Optional)'}
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl text-xs font-semibold"
                      />
                    </div>
                  )}

                  {paymentMethod === 'CARD' && (
                    <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-gray-800 space-y-2.5 text-xs">
                      <input
                        type="text"
                        required
                        value={cardName}
                        onChange={(e) => setCardName(e.target.value)}
                        placeholder="Cardholder Name *"
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-semibold"
                      />
                      <input
                        type="text"
                        required
                        value={cardNumber}
                        onChange={(e) => setCardNumber(e.target.value)}
                        placeholder="Card Number *"
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-mono"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={cardExpiry}
                          onChange={(e) => setCardExpiry(e.target.value)}
                          placeholder="MM/YY *"
                          className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-mono"
                        />
                        <input
                          type="password"
                          required
                          maxLength={4}
                          value={cardCvv}
                          onChange={(e) => setCardCvv(e.target.value)}
                          placeholder="CVV *"
                          className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-mono"
                        />
                      </div>
                    </div>
                  )}

                  {paymentMethod === 'NETBANKING' && (
                    <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-gray-800 space-y-2.5 text-xs">
                      <div className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-gray-700 space-y-1">
                        <p className="text-[10px] font-black uppercase text-[#8B1E26] dark:text-amber-400">Official Sangam Bank Account</p>
                        <p><strong>Bank:</strong> {paymentConfig.bankName}</p>
                        <p><strong>Account No:</strong> <span className="font-mono">{paymentConfig.bankAccountNumber}</span></p>
                        <p><strong>IFSC:</strong> <span className="font-mono">{paymentConfig.bankIfsc}</span></p>
                      </div>
                      <select
                        value={selectedBank}
                        onChange={(e) => setSelectedBank(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-semibold"
                      >
                        <option>State Bank of India (SBI)</option>
                        <option>HDFC Bank</option>
                        <option>ICICI Bank</option>
                        <option>Indian Overseas Bank (IOB)</option>
                        <option>Canara Bank</option>
                        <option>Axis Bank</option>
                      </select>
                    </div>
                  )}

                  <div className="bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-gray-800 p-4 rounded-2xl space-y-3 text-xs">
                    <div>
                      <label className="block font-extrabold mb-1">
                        {currentLang === 'ta'
                          ? 'உண்மையான 12 இலக்க UPI UTR / வங்கி பரிவர்த்தனை எண் *'
                          : 'Genuine 10–30 char UPI UTR / Bank Reference Number *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={transactionId}
                        onChange={(e) => setTransactionId(e.target.value)}
                        placeholder={currentLang === 'ta' ? 'உதா: 435612984512 (10-30 எழுத்து/எண்)' : 'e.g. 435612984512 (from GPay / PhonePe / Bank receipt)'}
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-mono font-bold focus:ring-2 focus:ring-[#8B1E26] focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl cursor-pointer hover:border-[#8B1E26] font-bold">
                        <Upload className="w-3.5 h-3.5 text-[#8B1E26] dark:text-amber-400" />
                        <span>{proofFileName ? `✓ ${proofFileName}` : (currentLang === 'ta' ? 'கட்டண Screenshot பதிவேற்றவும் (விருப்பம்)' : 'Upload Payment Screenshot (Optional)')}</span>
                        <input type="file" accept="image/*" onChange={handleProofUpload} className="hidden" />
                      </label>
                    </div>

                    <label className="flex items-start gap-2.5 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={paymentConfirmed}
                        onChange={(e) => setPaymentConfirmed(e.target.checked)}
                        className="mt-0.5 rounded border-slate-400 text-[#8B1E26]"
                      />
                      <span>
                        {currentLang === 'ta'
                          ? `நான் ₹${payableAmount} உண்மையிலேயே அனுப்பிவிட்டேன். நிர்வாகி வங்கி வரவைச் சரிபார்த்த பின்னரே Payment Successful உறுதி செய்யப்படும் என்பதை அறிவேன்.`
                          : `I confirm I actually transferred ₹${payableAmount} and understand Payment Successful confirmation occurs after bank verification.`}
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-gray-800">
                    <button
                      type="button"
                      onClick={onCancel}
                      className="w-full sm:w-auto px-5 py-3 rounded-xl border border-slate-300 dark:border-gray-700 text-xs font-bold cursor-pointer"
                    >
                      {currentLang === 'ta' ? 'ரத்து செய்க' : 'Cancel'}
                    </button>

                    <button
                      type="submit"
                      disabled={isVerifying}
                      className="w-full sm:w-auto flex items-center justify-center gap-2 bg-[#8B1E26] hover:bg-[#72151C] text-white font-extrabold px-7 py-3.5 rounded-xl shadow-xl uppercase text-xs tracking-wider cursor-pointer disabled:opacity-60"
                    >
                      {isVerifying ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>{currentLang === 'ta' ? 'பதிவு செய்யப்படுகிறது...' : 'Submitting Proof...'}</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-4 h-4" />
                          <span>{currentLang === 'ta' ? `₹${payableAmount} UTR சமர்ப்பித்து தொடரவும்` : `SUBMIT UTR PROOF (₹${payableAmount}) & CONTINUE`}</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
