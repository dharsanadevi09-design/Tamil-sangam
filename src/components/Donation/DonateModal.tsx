import React, { useState, useEffect } from 'react';
import type { DonationRecord, MemberApplication, Pasarai, PaymentPageConfig } from '../../types';
import { PASARAI_WINGS } from '../../data/mockData';
import { addDonation, getPasaraiWings } from '../../services/storageService';
import { api } from '../../services/apiClient';
import { openRazorpayCheckout } from '../../utils/razorpayCheckout';
import {
  Heart,
  X,
  RefreshCw,
  Zap,
  QrCode,
  Smartphone,
  CreditCard,
  Building2,
  Lock,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Upload,
  Clock,
  Sparkles
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface DonateModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDonationCompleted: (receipt: DonationRecord) => void;
  currentLang: 'en' | 'ta';
  loggedInMember?: MemberApplication | null;
}

export const DonateModal: React.FC<DonateModalProps> = ({
  isOpen,
  onClose,
  onDonationCompleted,
  currentLang,
  loggedInMember
}) => {
  const formatMemberAddress = (m: MemberApplication) =>
    [m.doorNo, m.street, m.village, m.taluk, m.district, m.state, m.pincode].filter(Boolean).join(', ');

  const [step, setStep] = useState<'DETAILS' | 'PAYMENT' | 'PENDING_BANK'>('DETAILS');
  const [donorName, setDonorName] = useState('');
  const [mobile, setMobile] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [amount, setAmount] = useState<number>(1000);
  const [customAmount, setCustomAmount] = useState('');
  const [purpose, setPurpose] = useState('Tamil Cultural Festival & Thirukkural Conference');
  const [selectedWingId, setSelectedWingId] = useState<string>('GENERAL');
  const [wings, setWings] = useState<Pasarai[]>(() => {
    const cached = getPasaraiWings();
    return cached.length > 0 ? cached : PASARAI_WINGS;
  });
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'CARD' | 'NETBANKING'>('UPI');
  const [razorpayEnabled, setRazorpayEnabled] = useState(false);

  // Step 2 manual bank UTR fields
  const [transactionId, setTransactionId] = useState('');
  const [cardName, setCardName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [selectedBank, setSelectedBank] = useState('State Bank of India (SBI)');
  const [paymentProofUrl, setPaymentProofUrl] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [pendingDonationRecord, setPendingDonationRecord] = useState<DonationRecord | null>(null);

  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  useEffect(() => {
    if (!isOpen) return;
    setStep('DETAILS');
    setTransactionId('');
    setPaymentProofUrl('');
    setProofFileName('');
    setPaymentConfirmed(false);
    setPendingDonationRecord(null);
    setErrorMsg('');

    api.getPasarai()
      .then((res) => {
        if (Array.isArray(res) && res.length > 0) setWings(res);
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

    if (loggedInMember) {
      setDonorName(
        currentLang === 'ta' && loggedInMember.nameTamil
          ? loggedInMember.nameTamil
          : loggedInMember.fullName
      );
      setMobile(loggedInMember.mobile || '');
      setWhatsapp(loggedInMember.whatsapp || loggedInMember.mobile || '');
      setEmail(loggedInMember.email || '');
      setAddress(formatMemberAddress(loggedInMember) || loggedInMember.district || 'Tamil Nadu');
    } else {
      setDonorName('');
      setMobile('');
      setWhatsapp('');
      setEmail('');
      setAddress('');
    }
  }, [isOpen, loggedInMember, currentLang]);

  if (!isOpen) return null;

  const purposes = [
    { id: 'fest', ta: 'தமிழ் கலாச்சார மாநாடு & திருக்குறள் கருத்தரங்கம்', en: 'Tamil Cultural Festival & Thirukkural Conference' },
    { id: 'scholarship', ta: 'ஊரக மாணவர் கல்வி உதவித்தொகை & நூலக மேம்பாடு', en: 'Rural Student Scholarship & Library Development' },
    { id: 'heritage', ta: 'பண்டைய கல்வெட்டு & கீழடி தொல்லியல் ஆய்வு', en: 'Ancient Inscriptions & Keeladi Archeology Research' },
    { id: 'social', ta: 'பொது சங்க சமூக சேவை & பேரிடர் நிவாரணம்', en: 'General Sangam Social Service & Disaster Relief' }
  ];

  const finalAmount = customAmount ? parseFloat(customAmount) : amount;
  const validAmount = !finalAmount || Number.isNaN(finalAmount) || finalAmount <= 0 ? 0 : finalAmount;

  const selectedWingObj = selectedWingId === 'GENERAL' ? null : wings.find(w => w.id === selectedWingId);
  const fullPurpose = selectedWingObj
    ? `${purpose} (${currentLang === 'ta' ? selectedWingObj.nameTamil : selectedWingObj.name})`
    : purpose;

  const handleProofUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofFileName(file.name);
    const reader = new FileReader();
    reader.onloadend = () => setPaymentProofUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleAutoFillSample = () => {
    if (loggedInMember) {
      setDonorName(
        currentLang === 'ta' && loggedInMember.nameTamil
          ? loggedInMember.nameTamil
          : loggedInMember.fullName
      );
      setMobile(loggedInMember.mobile || '');
      setWhatsapp(loggedInMember.whatsapp || loggedInMember.mobile || '');
      setEmail(loggedInMember.email || '');
      setAddress(formatMemberAddress(loggedInMember) || loggedInMember.district || 'Tamil Nadu');
      setErrorMsg('');
      return;
    }

    setDonorName(currentLang === 'ta' ? 'முனைவர் கா. அன்பழகன்' : 'Dr. K. Anbazhagan');
    setMobile('9444012345');
    setWhatsapp('9444012345');
    setEmail('anbazhagan.k@tamilsangam.org');
    setAddress(currentLang === 'ta' ? 'எண். 45, வி.ஐ.பி அவென்யூ, ஆர்.எஸ் புரம், கோவை - 641002' : 'No. 45, VIP Avenue, RS Puram, Coimbatore - 641002');
    setAmount(2500);
    setCustomAmount('');
    setPurpose(currentLang === 'ta' ? 'ஊரக மாணவர் கல்வி உதவித்தொகை & நூலக மேம்பாடு' : 'Rural Student Scholarship & Library Development');
    setErrorMsg('');
  };

  const handleProceedToPayment = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (validAmount <= 0) {
      setErrorMsg(currentLang === 'ta' ? 'சரியான நன்கொடைத் தொகையை உள்ளிடவும்.' : 'Please select or enter a valid donation amount.');
      return;
    }
    const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
    if (cleanMobile.length !== 10) {
      setErrorMsg(currentLang === 'ta' ? 'சரியான 10 இலக்க கைபேசி எண்ணை உள்ளிடவும்.' : 'Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setErrorMsg(currentLang === 'ta' ? 'Payment Successful ரசீது பெற சரியான மின்னஞ்சலை உள்ளிடவும்.' : 'Please enter a valid email address to receive your payment receipt.');
      return;
    }

    setMobile(cleanMobile);
    if (!whatsapp.trim()) setWhatsapp(cleanMobile);
    setStep('PAYMENT');
  };

  // REAL RAZORPAY ONLINE DONATION PAYMENT
  const handleRazorpayDonation = async () => {
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      const order = await api.createRazorpayOrder({
        amount: validAmount,
        receipt: `DON-${mobile}-${Date.now().toString().slice(-6)}`,
        notes: { donorName: donorName.trim(), purpose: fullPurpose }
      });

      const rzpResponse = await openRazorpayCheckout({
        keyId: order.keyId,
        orderId: order.orderId,
        amountPaise: order.amountPaise,
        currency: order.currency,
        name: 'தமிழ் சங்கம் – நன்கொடை',
        description: fullPurpose,
        prefill: { name: donorName.trim(), email: email.trim(), contact: mobile }
      });

      const newReceipt = await addDonation({
        donorName: donorName.trim(),
        mobile: mobile.replace(/\D/g, '').slice(-10),
        whatsapp: (whatsapp || mobile).replace(/\D/g, '').slice(-10),
        email: email.trim(),
        address: address.trim() || 'Tamil Nadu',
        amount: validAmount,
        purpose: fullPurpose,
        paymentMethod: 'Razorpay Online (Verified)',
        transactionId: rzpResponse.razorpay_payment_id,
        paymentConfirmed: true,
        razorpayOrderId: rzpResponse.razorpay_order_id,
        razorpayPaymentId: rzpResponse.razorpay_payment_id,
        razorpaySignature: rzpResponse.razorpay_signature
      });

      try {
        confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
      } catch {
        // confetti fallback
      }

      setIsSubmitting(false);
      onDonationCompleted(newReceipt);
    } catch (err: any) {
      setIsSubmitting(false);
      setErrorMsg(
        err?.message ||
        (currentLang === 'ta'
          ? 'கட்டணம் நிறைவடையவில்லை. பணம் செலுத்தப்பட்டால் மட்டுமே Payment Successful மின்னஞ்சல்/SMS வரும்.'
          : 'Donation payment was not completed. Payment Successful email & receipt are sent only after real payment.')
      );
    }
  };

  // MANUAL UTR PROOF SUBMISSION (Marks PENDING_VERIFICATION — NO FAKE SUCCESS EMAIL/SMS)
  const handleManualUtrDonation = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanTxn = transactionId.trim();
    if (!/^[A-Za-z0-9_-]{10,36}$/.test(cleanTxn) || /^(.)\1+$/.test(cleanTxn) || /^(TEST|FAKE|DUMMY|DEMO|SAMPLE)/i.test(cleanTxn)) {
      setErrorMsg(
        currentLang === 'ta'
          ? 'உண்மையான 10–30 இலக்க UPI UTR / வங்கி பரிவர்த்தனை எண்ணை உள்ளிடவும் (TEST/123456 போன்றவை ஏற்கப்படாது).'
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
          ? `₹${validAmount.toLocaleString()} உண்மையிலேயே அனுப்பப்பட்டதை உறுதிப்படுத்தவும்.`
          : `Please confirm that ₹${validAmount.toLocaleString()} was genuinely transferred.`
      );
      return;
    }

    const methodLabel =
      paymentMethod === 'UPI'
        ? 'UPI / GPay / QR'
        : paymentMethod === 'CARD'
        ? 'Debit / Credit Card'
        : `Net Banking (${selectedBank})`;

    setIsSubmitting(true);
    try {
      const newRecord = await addDonation({
        donorName: donorName.trim(),
        mobile: mobile.replace(/\D/g, '').slice(-10),
        whatsapp: (whatsapp || mobile).replace(/\D/g, '').slice(-10),
        email: email.trim(),
        address: address.trim() || 'Tamil Nadu',
        amount: validAmount,
        purpose: fullPurpose,
        paymentMethod: methodLabel,
        transactionId: cleanTxn,
        paymentProofUrl,
        paymentConfirmed: true
      });

      setIsSubmitting(false);
      if (newRecord.paymentStatus === 'VERIFIED') {
        onDonationCompleted(newRecord);
      } else {
        setPendingDonationRecord(newRecord);
        setStep('PENDING_BANK');
      }
    } catch (err: any) {
      setIsSubmitting(false);
      setErrorMsg(err?.message || 'Could not submit donation UTR proof.');
    }
  };

  const upiDeepLink = `upi://pay?pa=${encodeURIComponent(paymentConfig.upiId)}&pn=${encodeURIComponent(paymentConfig.upiMerchantName)}&am=${validAmount}&cu=INR&tn=${encodeURIComponent(`TS Donation ${selectedWingObj?.name || ''}`.trim())}`;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm overflow-y-auto"
    >
      <div className="bg-white dark:bg-[#1E232B] rounded-3xl max-w-xl w-full p-6 sm:p-8 shadow-2xl border border-slate-200/80 dark:border-gray-800 my-4 sm:my-8 relative text-slate-900 dark:text-white">

        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          aria-label="Close Donation Modal"
          title={currentLang === 'ta' ? 'மூடுக' : 'Close'}
          className="absolute right-4 top-4 z-20 text-slate-600 dark:text-gray-200 hover:text-[#8B1E26] dark:hover:text-white p-2 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-gray-700 shadow-sm transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="text-center space-y-2 mb-5">
          <div className="w-14 h-14 bg-[#FDF2F2] dark:bg-red-950/60 text-[#8B1E26] dark:text-red-400 rounded-2xl flex items-center justify-center mx-auto shadow-inner border border-[#8B1E26]/20">
            <Heart className="w-7 h-7 fill-current" />
          </div>
          <span className="inline-block text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
            {step === 'DETAILS'
              ? (currentLang === 'ta' ? 'படி 1 / 2: நன்கொடை & பாசறை தேர்வு' : 'Step 1 of 2: Donation & Wing Details')
              : step === 'PAYMENT'
              ? (currentLang === 'ta' ? 'படி 2 / 2: உண்மையான கட்டணம் செலுத்துதல்' : 'Step 2 of 2: Complete Real Payment')
              : (currentLang === 'ta' ? 'வங்கி சரிபார்ப்பு நிலுவையில்' : 'Pending Bank Verification')}
          </span>
          <h3 className="text-2xl font-extrabold text-slate-900 dark:text-white font-heading">
            {currentLang === 'ta' ? 'தமிழ் சங்கம் – தமிழ்நாடு நன்கொடை' : 'DONATE TO TAMIL SANGAM – TAMIL NADU'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {step === 'DETAILS'
              ? (currentLang === 'ta'
                  ? 'தமிழ் இலக்கியம், கலாச்சார விழாக்கள் மற்றும் 23 பாசறைப் பணிகளை ஆதரிக்கவும்.'
                  : 'Support Tamil literature, scholarships, and all 23 Tamil Sangam wings.')
              : step === 'PAYMENT'
              ? (currentLang === 'ta'
                  ? 'பணம் உண்மையாகப் பெறப்பட்ட பின்னரே Payment Successful மின்னஞ்சல், SMS & ரசீது வரும்.'
                  : 'Payment Successful email, SMS, and official receipt are issued ONLY after real payment clears.')
              : ''}
          </p>

          {step === 'DETAILS' && (
            <button
              type="button"
              onClick={handleAutoFillSample}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#FDF2F2] dark:bg-red-950/50 hover:bg-[#FBE8E8] border border-[#8B1E26]/20 text-[#8B1E26] dark:text-red-300 rounded-full text-[11px] font-bold transition-all shadow-sm mt-1 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 fill-current text-[#8B1E26] dark:text-red-400" />
              <span>
                {loggedInMember
                  ? (currentLang === 'ta' ? 'எனது விவரங்களை நிரப்புக' : 'Auto-fill My Details')
                  : (currentLang === 'ta' ? 'மாதிரி விவரங்களை நிரப்புக' : 'Auto-fill Demo Details')}
              </span>
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="mb-4 bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 p-3 rounded-xl text-xs font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {step === 'PENDING_BANK' && pendingDonationRecord ? (
          <div className="space-y-5 py-2 text-center animate-fadeIn">
            <div className="w-16 h-16 bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center mx-auto border-2 border-amber-400">
              <Clock className="w-9 h-9" />
            </div>
            <div className="space-y-1.5">
              <h4 className="text-xl font-extrabold text-amber-800 dark:text-amber-300 font-heading">
                {currentLang === 'ta'
                  ? 'UTR ஆதாரம் சமர்ப்பிக்கப்பட்டது — வங்கி சரிபார்ப்பு நிலுவையில்'
                  : 'Payment UTR Submitted — Pending Bank Verification'}
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                {currentLang === 'ta'
                  ? `நன்கொடை எண் ${pendingDonationRecord.receiptNumber} (UTR: ${pendingDonationRecord.transactionId}) பதிவு செய்யப்பட்டது. வங்கி கணக்கில் ₹${pendingDonationRecord.amount.toLocaleString()} வரவு வந்ததை நிர்வாகி சரிபார்த்த பின்னரே "Payment Successful ✓" மின்னஞ்சல் மற்றும் SMS உங்களுக்கு அனுப்பப்படும்.`
                  : `Ref ${pendingDonationRecord.receiptNumber} (UTR: ${pendingDonationRecord.transactionId}) is recorded. Once Admin confirms ₹${pendingDonationRecord.amount.toLocaleString()} in the bank account, your "Payment Successful ✓" email, SMS, and verified receipt will be sent.`}
              </p>
            </div>

            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-2xl p-4 text-xs text-left grid grid-cols-2 gap-2">
              <p><strong>Ref No:</strong> <span className="font-mono">{pendingDonationRecord.receiptNumber}</span></p>
              <p><strong>Amount:</strong> ₹{pendingDonationRecord.amount.toLocaleString()}</p>
              <p><strong>UTR:</strong> <span className="font-mono">{pendingDonationRecord.transactionId}</span></p>
              <p><strong>Status:</strong> <span className="text-amber-700 dark:text-amber-300 font-extrabold">PENDING BANK CHECK</span></p>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full bg-[#8B1E26] hover:bg-[#72151C] text-white font-extrabold py-3.5 rounded-xl uppercase text-xs tracking-wider cursor-pointer"
            >
              {currentLang === 'ta' ? 'சரி, மூடுக' : 'Close'}
            </button>
          </div>
        ) : step === 'DETAILS' ? (
          <form onSubmit={handleProceedToPayment} className="space-y-4">
            {/* Preset Amounts */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                {currentLang === 'ta' ? 'நன்கொடைத் தொகையைத் தேர்ந்தெடுக்கவும் (₹)' : 'Select Donation Amount (₹)'}
              </label>
              <div className="grid grid-cols-4 gap-2 text-xs">
                {[500, 1000, 2500, 5000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => { setAmount(amt); setCustomAmount(''); }}
                    className={`py-2.5 rounded-xl border font-bold transition-all cursor-pointer ${
                      amount === amt && !customAmount
                        ? 'bg-[#8B1E26] text-white border-[#8B1E26] shadow-md font-extrabold'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200/80 dark:border-gray-800 text-slate-700 dark:text-slate-300 hover:border-[#8B1E26]'
                    }`}
                  >
                    ₹{amt.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                {currentLang === 'ta' ? 'அல்லது விரும்பும் தொகையை உள்ளிடவும் (₹)' : 'Or Enter Custom Amount (₹)'}
              </label>
              <input
                type="number"
                min={1}
                placeholder="e.g. 10000"
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 text-slate-900 dark:text-white rounded-xl text-sm font-semibold focus:ring-2 focus:ring-[#8B1E26] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {currentLang === 'ta' ? 'நன்கொடையாளர் பெயர் *' : 'Donor Name *'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={currentLang === 'ta' ? 'முழுப் பெயர்' : 'Enter full name'}
                  value={donorName}
                  onChange={(e) => setDonorName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {currentLang === 'ta' ? 'கைபேசி எண் *' : 'Mobile Number *'}
                </label>
                <input
                  type="tel"
                  required
                  maxLength={10}
                  placeholder="10-digit mobile"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {currentLang === 'ta' ? 'வாட்ஸ்அப் எண்' : 'WhatsApp Number'}
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  placeholder="10-digit WhatsApp"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {currentLang === 'ta' ? 'மின்னஞ்சல் முகவரி *' : 'Email Address *'}
                </label>
                <input
                  type="email"
                  required
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl text-xs font-semibold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                {currentLang === 'ta' ? 'முகவரி *' : 'Address *'}
              </label>
              <input
                type="text"
                required
                placeholder={currentLang === 'ta' ? 'உங்கள் முகவரி' : 'Door No, Street, City, Pincode'}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl text-xs font-semibold"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {currentLang === 'ta' ? 'நன்கொடையின் நோக்கம் *' : 'Purpose of Donation *'}
                </label>
                <select
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl text-xs font-semibold"
                >
                  {purposes.map(p => (
                    <option key={p.id} value={currentLang === 'ta' ? p.ta : p.en}>
                      {currentLang === 'ta' ? p.ta : p.en}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {currentLang === 'ta' ? `பாசறைப் பிரிவு (${wings.length} பாசறைகள்)` : `Dedicated Wing (All ${wings.length} Wings)`}
                </label>
                <select
                  value={selectedWingId}
                  onChange={(e) => setSelectedWingId(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl text-xs font-semibold"
                >
                  <option value="GENERAL">{currentLang === 'ta' ? 'பொது தமிழ் சங்கம் நிதி' : 'General Tamil Sangam Fund'}</option>
                  {wings.map(w => (
                    <option key={w.id} value={w.id}>
                      {currentLang === 'ta' ? `${w.nameTamil} (₹${w.fee ?? 100})` : `${w.name} (₹${w.fee ?? 100})`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-1/3 flex items-center justify-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold py-3.5 rounded-xl border border-slate-300 dark:border-gray-700 uppercase text-xs cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>{currentLang === 'ta' ? 'ரத்து செய்க' : 'Cancel'}</span>
              </button>

              <button
                type="submit"
                className="w-full sm:w-2/3 flex items-center justify-center gap-2 bg-[#8B1E26] hover:bg-[#72151C] text-white font-extrabold py-3.5 rounded-xl shadow-lg uppercase text-xs tracking-wider cursor-pointer"
              >
                <span>
                  {currentLang === 'ta'
                    ? `₹${validAmount.toLocaleString()} கட்டணம் செலுத்தத் தொடரவும்`
                    : `PROCEED TO PAYMENT (₹${validAmount.toLocaleString()})`}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        ) : (
          /* STEP 2: PAYMENT SCREEN */
          <div className="space-y-4">
            <div className="bg-gradient-to-r from-[#8B1E26] to-[#600D13] text-white p-4 rounded-2xl flex items-center justify-between border-l-4 border-amber-400">
              <div>
                <p className="text-[11px] text-amber-100">{donorName} • +91 {mobile}</p>
                <p className="text-2xl font-extrabold text-amber-300 font-mono">₹{validAmount.toLocaleString()}</p>
              </div>
              <div className="text-right text-[11px] max-w-[220px]">
                <p className="font-bold truncate">{fullPurpose}</p>
                <p className="text-amber-200 truncate">{email}</p>
              </div>
            </div>

            {razorpayEnabled ? (
              <div className="bg-emerald-50 dark:bg-emerald-950/30 border-2 border-emerald-400 dark:border-emerald-700 rounded-2xl p-5 space-y-4 text-center">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-black uppercase">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Razorpay Real-Time Gateway Active</span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  {currentLang === 'ta'
                    ? 'Razorpay மூலம் உண்மையான பணம் செலுத்தப்பட்ட பின்னரே Payment Successful மின்னஞ்சல் & SMS அனுப்பப்படும்.'
                    : 'Complete real payment via Razorpay (UPI / Card / NetBanking). Payment Successful email & receipt are sent ONLY after gateway confirmation.'}
                </p>
                <div className="flex flex-col-reverse sm:flex-row items-center gap-3">
                  <button
                    type="button"
                    onClick={() => { setStep('DETAILS'); setErrorMsg(''); }}
                    disabled={isSubmitting}
                    className="w-full sm:w-1/3 py-3 rounded-xl border border-slate-300 dark:border-gray-700 text-xs font-bold cursor-pointer"
                  >
                    ← {currentLang === 'ta' ? 'பின்செல்க' : 'Back'}
                  </button>
                  <button
                    type="button"
                    onClick={handleRazorpayDonation}
                    disabled={isSubmitting}
                    className="w-full sm:w-2/3 flex items-center justify-center gap-2 bg-[#8B1E26] hover:bg-[#72151C] text-white font-extrabold py-3.5 rounded-xl shadow-lg uppercase text-xs cursor-pointer disabled:opacity-60"
                  >
                    {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                    <span>
                      {isSubmitting
                        ? (currentLang === 'ta' ? 'செயலாக்கப்படுகிறது...' : 'Processing...')
                        : (currentLang === 'ta' ? `இப்போதே ₹${validAmount.toLocaleString()} செலுத்தவும்` : `PAY ₹${validAmount.toLocaleString()} NOW (RAZORPAY)`)}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleManualUtrDonation} className="space-y-4">
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {paymentConfig.enableUpi !== false && (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('UPI')}
                      className={`p-2.5 rounded-xl border font-bold flex flex-col items-center gap-1 cursor-pointer ${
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
                      className={`p-2.5 rounded-xl border font-bold flex flex-col items-center gap-1 cursor-pointer ${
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
                      className={`p-2.5 rounded-xl border font-bold flex flex-col items-center gap-1 cursor-pointer ${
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
                  <div className="bg-slate-50 dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-gray-800 flex flex-col sm:flex-row items-center gap-4">
                    <div className="w-28 h-28 bg-white p-1.5 rounded-lg border-2 border-[#8B1E26] dark:border-amber-400 shrink-0 flex items-center justify-center">
                      <img
                        src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(upiDeepLink)}`}
                        alt="Donation UPI QR Code"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="space-y-1.5 text-center sm:text-left">
                      <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                        <QrCode className="w-3.5 h-3.5" /> Scan & Pay ₹{validAmount.toLocaleString()} ({paymentConfig.upiMerchantName})
                      </span>
                      <p className="text-[11px] font-semibold">
                        {currentLang === 'ta' ? paymentConfig.paymentNoteTamil : paymentConfig.paymentNote}
                      </p>
                      <p className="text-[11px] font-mono">
                        UPI ID: <strong className="text-[#8B1E26] dark:text-amber-400">{paymentConfig.upiId}</strong>
                      </p>
                      <a
                        href={upiDeepLink}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#8B1E26] hover:bg-[#72151C] text-white rounded-lg text-[11px] font-bold"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{currentLang === 'ta' ? `UPI செயலி திறக்கவும்` : `Pay via UPI App`}</span>
                      </a>
                    </div>
                  </div>
                )}

                {paymentMethod === 'CARD' && (
                  <div className="bg-slate-50 dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-gray-800 space-y-2.5 text-xs">
                    <input type="text" required placeholder="Cardholder Name *" value={cardName} onChange={(e) => setCardName(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-semibold" />
                    <input type="text" required placeholder="Card Number *" value={cardNumber} onChange={(e) => setCardNumber(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-mono" />
                    <div className="grid grid-cols-2 gap-2">
                      <input type="text" required placeholder="MM/YY *" value={cardExpiry} onChange={(e) => setCardExpiry(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-mono" />
                      <input type="password" required maxLength={4} placeholder="CVV *" value={cardCvv} onChange={(e) => setCardCvv(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-mono" />
                    </div>
                  </div>
                )}

                {paymentMethod === 'NETBANKING' && (
                  <div className="bg-slate-50 dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-gray-800 space-y-2 text-xs">
                    <div className="bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-200 dark:border-gray-700 space-y-0.5">
                      <p className="text-[10px] font-black uppercase text-[#8B1E26] dark:text-amber-400">Sangam Bank Details</p>
                      <p><strong>Bank:</strong> {paymentConfig.bankName}</p>
                      <p><strong>A/C:</strong> <span className="font-mono">{paymentConfig.bankAccountNumber}</span> | <strong>IFSC:</strong> <span className="font-mono">{paymentConfig.bankIfsc}</span></p>
                    </div>
                    <select value={selectedBank} onChange={(e) => setSelectedBank(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-gray-700 rounded-xl font-semibold">
                      <option>State Bank of India (SBI)</option>
                      <option>HDFC Bank</option>
                      <option>ICICI Bank</option>
                      <option>Indian Overseas Bank (IOB)</option>
                      <option>Canara Bank</option>
                      <option>Axis Bank</option>
                    </select>
                  </div>
                )}

                <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800/60 p-3.5 rounded-2xl space-y-2.5 text-xs">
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
                      placeholder={currentLang === 'ta' ? 'உதா: 435612984512 (போலி எண்கள் ஏற்கப்படாது)' : 'e.g. 435612984512'}
                      className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl font-mono font-bold"
                    />
                  </div>

                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl cursor-pointer font-bold">
                    <Upload className="w-3.5 h-3.5 text-[#8B1E26] dark:text-amber-400" />
                    <span>{proofFileName ? `✓ ${proofFileName}` : (currentLang === 'ta' ? 'Screenshot பதிவேற்றவும் (விருப்பம்)' : 'Upload Screenshot (Optional)')}</span>
                    <input type="file" accept="image/*" onChange={handleProofUpload} className="hidden" />
                  </label>

                  <label className="flex items-start gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paymentConfirmed}
                      onChange={(e) => setPaymentConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-slate-400 text-[#8B1E26]"
                    />
                    <span>
                      {currentLang === 'ta'
                        ? `₹${validAmount.toLocaleString()} உண்மையிலேயே அனுப்பிவிட்டேன். நிர்வாகி வங்கி வரவை உறுதிப்படுத்திய பிறகே Payment Successful மின்னஞ்சல் & SMS வரும்.`
                        : `I confirm ₹${validAmount.toLocaleString()} was genuinely sent. Payment Successful email & SMS are dispatched only after bank confirmation.`}
                    </span>
                  </label>
                </div>

                <div className="flex flex-col-reverse sm:flex-row items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => { setStep('DETAILS'); setErrorMsg(''); }}
                    disabled={isSubmitting}
                    className="w-full sm:w-1/3 flex items-center justify-center gap-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold py-3.5 rounded-xl border border-slate-300 dark:border-gray-700 uppercase text-xs cursor-pointer"
                  >
                    <span>← {currentLang === 'ta' ? 'பின்செல்க' : 'Back'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full sm:w-2/3 flex items-center justify-center gap-2 bg-[#8B1E26] hover:bg-[#72151C] text-white font-extrabold py-3.5 rounded-xl shadow-lg uppercase text-xs tracking-wider cursor-pointer disabled:opacity-60"
                  >
                    {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                    <span>
                      {currentLang === 'ta'
                        ? `₹${validAmount.toLocaleString()} UTR சமர்ப்பிக்கவும்`
                        : `SUBMIT PAYMENT PROOF (₹${validAmount.toLocaleString()})`}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

      </div>
    </div>
  );
};
