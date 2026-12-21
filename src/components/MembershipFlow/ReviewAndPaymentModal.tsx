import React, { useState } from 'react';
import type { MemberApplication } from '../../types';
import { 
  ShieldCheck, 
  X, 
  RefreshCw, 
  CheckCircle2, 
  ArrowRight, 
  AlertTriangle, 
  Clock,
  User
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface ReviewAndPaymentModalProps {
  applicationData: Partial<MemberApplication>;
  onConfirmAndPay: (paymentDetails: { paymentMethod: string; transactionId: string }) => Promise<MemberApplication | undefined>;
  onLoginSuccess: (member: MemberApplication) => void;
  onBack: () => void;
  currentLang: 'en' | 'ta';
}

export const ReviewAndPaymentModal: React.FC<ReviewAndPaymentModalProps> = ({
  applicationData,
  onConfirmAndPay,
  onLoginSuccess,
  onBack,
  currentLang
}) => {
  // Submission States: PENDING -> PROCESSING -> SUCCESS or FAILED
  const [paymentStatus, setPaymentStatus] = useState<'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED'>('PENDING');
  const [generatedTxn, setGeneratedTxn] = useState('');
  const [createdMember, setCreatedMember] = useState<MemberApplication | null>(null);
  const [failureReason, setFailureReason] = useState('');

  const amount = applicationData.paymentAmount || 100;
  const isPrePaid = Boolean(applicationData.paymentTransactionId && Number(applicationData.paymentAmount || 0) > 0);
  const isGatewayVerified = (createdMember?.paymentStatus || applicationData.paymentStatus) === 'VERIFIED';

  // Confirm application submission (only allowed when Step 2 Payment Gate has valid verified/UTR payment)
  const handleCompletePrePaidMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPrePaid) {
      setPaymentStatus('FAILED');
      setFailureReason(
        currentLang === 'ta'
          ? 'கட்டணம் செலுத்தப்படாததால் உறுப்பினர் பதிவை முடிக்க முடியாது.'
          : 'Cannot submit membership without completing payment first.'
      );
      return;
    }
    setPaymentStatus('PROCESSING');
    setFailureReason('');
    try {
      const txn = String(applicationData.paymentTransactionId);
      setGeneratedTxn(txn);
      const member = await onConfirmAndPay({
        paymentMethod: applicationData.paymentMethod || 'UPI / GPay',
        transactionId: txn
      });
      if (member) {
        setCreatedMember(member);
      }
      setPaymentStatus('SUCCESS');
      if (member?.paymentStatus === 'VERIFIED' || applicationData.paymentStatus === 'VERIFIED') {
        try {
          confetti({ particleCount: 120, spread: 90, origin: { y: 0.6 } });
        } catch {
          // confetti fallback
        }
      }
    } catch (err: any) {
      setPaymentStatus('FAILED');
      setFailureReason(
        err?.message ||
        (currentLang === 'ta'
          ? 'உறுப்பினர் பதிவை சமர்ப்பிக்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்.'
          : 'Could not complete membership submission. Please try again.')
      );
    }
  };

  // Reset to retry if failed
  const handleRetryPayment = () => {
    setPaymentStatus('PENDING');
    setFailureReason('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-sm overflow-y-auto animate-fadeIn">
      <div className="bg-white dark:bg-[#1E232B] text-slate-900 dark:text-white rounded-3xl max-w-2xl w-full p-5 sm:p-8 shadow-2xl border border-slate-200/80 dark:border-gray-800 my-6 relative">
        
        {/* Header Strip */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4 mb-6">
          <div>
            <span className={`text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wider border ${
              paymentStatus === 'SUCCESS'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300'
                : paymentStatus === 'FAILED'
                ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300 border-red-300'
                : 'text-[#8B1E26] dark:text-red-400 bg-[#FDF2F2] dark:bg-red-950/60 border-[#8B1E26]/20'
            }`}>
              {paymentStatus === 'SUCCESS' 
                ? (currentLang === 'ta' ? 'படி 3: கட்டணம் வெற்றி ✓' : 'Step 3: Payment Success ✓') 
                : paymentStatus === 'FAILED'
                ? (currentLang === 'ta' ? 'படி 3: கட்டணம் தோல்வி ✗' : 'Step 3: Payment Failed ✗')
                : (currentLang === 'ta' ? 'படி 3: கட்டணம் செலுத்துதல்' : 'Step 3: Membership Fee Payment')}
            </span>

            <h3 className="text-xl sm:text-2xl font-extrabold text-[#8B1E26] dark:text-amber-400 font-heading mt-1.5">
              {paymentStatus === 'SUCCESS'
                ? (currentLang === 'ta' ? 'கட்டணம் பெறப்பட்டது! உறுப்பினர் தளம் தயார்' : 'Payment Verified! Member Access Ready')
                : paymentStatus === 'FAILED'
                ? (currentLang === 'ta' ? 'கட்டணம் பெறப்படவில்லை!' : 'Payment Failed / Incomplete')
                : (currentLang === 'ta' ? 'விண்ணப்ப மறுஆய்வு & கட்டணம் செலுத்துதல்' : 'Review Application & Complete Payment')}
            </h3>
          </div>

          {paymentStatus !== 'PROCESSING' && (
            <button 
              onClick={onBack} 
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Close / Back"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* ======================================================== */}
        {/* VIEW 1: PAYMENT SUCCESS (Unlocks Next Process Button)      */}
        {/* ======================================================== */}
        {paymentStatus === 'SUCCESS' ? (
          <div className="space-y-6 py-2 animate-fadeIn">
            {/* Top Success Badge */}
            <div className="text-center space-y-2">
              <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto shadow-inner border-2 ${
                isGatewayVerified
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border-emerald-400 dark:border-emerald-600'
                  : 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border-amber-400 dark:border-amber-600'
              }`}>
                {isGatewayVerified ? <CheckCircle2 className="w-10 h-10" /> : <Clock className="w-10 h-10" />}
              </div>
              <h4 className="text-2xl font-extrabold text-slate-900 dark:text-white font-heading">
                {isGatewayVerified
                  ? (currentLang === 'ta' ? 'Payment Successful ✓ கட்டணம் பெறப்பட்டது!' : 'Payment Successful ✓ Application Submitted!')
                  : (currentLang === 'ta' ? 'விண்ணப்பம் & UTR பதிவு செய்யப்பட்டது (வங்கி சரிபார்ப்பு நிலுவையில்)' : 'Application & UTR Recorded (Pending Bank Check)')}
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                {isGatewayVerified
                  ? (currentLang === 'ta'
                      ? `₹${amount} கட்டணம் செலுத்தப்பட்டதற்கான குறுஞ்செய்தி (SMS / மின்னஞ்சல்) அனுப்பப்பட்டுள்ளது. ${applicationData.district} மாவட்ட நிர்வாகி ஒப்புதல் அளித்தபின் உறுப்பினர் சரிபார்ப்பு நிறைவடையும்.`
                      : `Payment Successful confirmation has been sent to +91 ${applicationData.mobile}. Membership will be verified once ${applicationData.district} District Admin approves your application.`)
                  : (currentLang === 'ta'
                      ? `UTR எண் ${generatedTxn} பதிவு செய்யப்பட்டது. ${applicationData.district} மாவட்ட நிர்வாகி வங்கி வரவை உறுதிப்படுத்திய பின்னரே "Payment Successful" மின்னஞ்சல்/SMS மற்றும் உறுப்பினர் ஒப்புதல் வழங்கப்படும்.`
                      : `UTR ${generatedTxn} is pending bank check by ${applicationData.district} District Admin. "Payment Successful" confirmation & approval will be issued only after real payment is verified.`)}
              </p>
            </div>

            {/* Official Payment Receipt Card */}
            <div className="bg-gradient-to-r from-[#8B1E26] via-[#72151C] to-[#8B1E26] text-white p-6 rounded-3xl border-2 border-amber-400 shadow-xl space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-white/20 pb-3">
                <div>
                  <span className="text-[10px] uppercase font-bold text-amber-200 tracking-wider">
                    {currentLang === 'ta' ? 'விண்ணப்ப எண்' : 'APPLICATION REFERENCE'}
                  </span>
                  <p className="text-2xl font-mono font-black text-amber-300 tracking-wider">
                    {createdMember?.id || 'APP-COMPLETED'}
                  </p>
                </div>
                <div className="text-right">
                  <span className="bg-emerald-500 text-white font-black text-xs px-3 py-1 rounded-full uppercase shadow inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> PAID ₹{amount}
                  </span>
                  <p className="text-amber-100 text-xs mt-1 font-semibold">{applicationData.categoryName}</p>
                </div>
              </div>

              {/* Receipt Details Table */}
              <div className="grid grid-cols-2 gap-3 text-xs text-amber-100/90 pt-1">
                <div>
                  <span className="text-white/60 block text-[10px] uppercase">{currentLang === 'ta' ? 'உறுப்பினர் பெயர்' : 'MEMBER NAME'}</span>
                  <span className="font-bold text-white text-sm">{applicationData.fullName}</span>
                </div>
                <div>
                  <span className="text-white/60 block text-[10px] uppercase">{currentLang === 'ta' ? 'கைபேசி எண்' : 'MOBILE NUMBER'}</span>
                  <span className="font-mono font-bold text-white">+91 {applicationData.mobile}</span>
                </div>
                <div>
                  <span className="text-white/60 block text-[10px] uppercase">{currentLang === 'ta' ? 'பரிவர்த்தனை எண்' : 'TRANSACTION ID'}</span>
                  <span className="font-mono font-bold text-amber-300">{generatedTxn}</span>
                </div>
                <div>
                  <span className="text-white/60 block text-[10px] uppercase">{currentLang === 'ta' ? 'செலுத்தும் முறை' : 'PAYMENT METHOD'}</span>
                  <span className="font-bold text-white">{applicationData.paymentMethod || 'UPI / GPay'}</span>
                </div>
              </div>

              {/* Next Step Information Banner */}
              <div className="bg-black/30 backdrop-blur-sm p-3.5 rounded-xl border border-white/10 text-xs text-amber-100/90 leading-relaxed">
                <p className="font-semibold text-amber-300 flex items-center gap-1.5 mb-1">
                  <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{currentLang === 'ta' ? 'உறுப்பினர் அட்டை & அடுத்த கட்டம்:' : 'Official ID Card & Next Steps:'}</span>
                </p>
                <span>
                  {currentLang === 'ta'
                    ? `₹${amount} கட்டணம் அனுப்பப்பட்டது குறித்த அறிவிப்பு +91 ${applicationData.mobile} கைபேசிக்கு அனுப்பப்பட்டுள்ளது. ${applicationData.district} மாவட்ட நிர்வாகி ஒப்புதல் அளித்த பின்னரே நீங்கள் அங்கீகரிக்கப்பட்ட உறுப்பினராக (Verified Member) உறுதி செய்யப்படுவீர்கள்.`
                    : `Payment confirmation SMS/notification has been sent to +91 ${applicationData.mobile}. You will become a verified member with an official Digital ID Card after ${applicationData.district} District Admin approves your paid application.`}
                </span>
              </div>
            </div>

            {/* ONLY ON PAYMENT SUCCESS: Button to proceed to the next process (Member Dashboard & ID Card) */}
            <button
              type="button"
              onClick={() => {
                const finalMember = createdMember || {
                  ...(applicationData as MemberApplication),
                  id: `APP-${Date.now().toString().slice(-4)}`,
                  paymentTransactionId: generatedTxn,
                  paymentMethod: applicationData.paymentMethod || 'UPI / GPay',
                  paymentDate: new Date().toISOString().split('T')[0],
                  paymentAmount: amount,
                  status: 'PENDING',
                  mobileVerified: true
                };
                onLoginSuccess(finalMember);
              }}
              className="w-full flex items-center justify-center gap-2 bg-[#8B1E26] hover:bg-[#72151C] text-white font-extrabold py-4 rounded-2xl shadow-xl hover:shadow-[#8B1E26]/30 transition-all uppercase text-sm sm:text-base tracking-wider cursor-pointer hover:scale-[1.01]"
            >
              <span>{currentLang === 'ta' ? 'அடுத்த படி: உறுப்பினர் அட்டை & தளத்திற்குச் செல்க' : 'PROCEED TO MEMBER DASHBOARD & ID CARD'}</span>
              <ArrowRight className="w-5 h-5 text-amber-300" />
            </button>
          </div>
        ) : paymentStatus === 'FAILED' ? (
          /* ======================================================== */
          /* VIEW 2: PAYMENT FAILED (Strictly blocks next process)    */
          /* ======================================================== */
          <div className="space-y-6 py-4 animate-fadeIn">
            {/* Failure Alert Box */}
            <div className="bg-red-50 dark:bg-red-950/50 border-2 border-red-500 rounded-3xl p-6 text-center space-y-3">
              <div className="w-16 h-16 bg-red-100 dark:bg-red-900/60 text-red-600 dark:text-red-300 rounded-2xl flex items-center justify-center mx-auto shadow-inner border border-red-300">
                <AlertTriangle className="w-10 h-10" />
              </div>
              <h4 className="text-2xl font-extrabold text-red-700 dark:text-red-300 font-heading">
                {currentLang === 'ta' ? 'கட்டணம் தோல்வியடைந்தது!' : 'Payment Failed / Declined'}
              </h4>
              <p className="text-xs sm:text-sm text-red-800 dark:text-red-200 max-w-md mx-auto leading-relaxed">
                {failureReason || (currentLang === 'ta'
                  ? 'பரிவர்த்தனை வங்கியால் நிராகரிக்கப்பட்டது அல்லது ரத்து செய்யப்பட்டது.'
                  : 'Your transaction was declined or could not be completed.')}
              </p>

              {/* Strict Notice that user cannot proceed */}
              <div className="bg-red-100/80 dark:bg-red-900/40 p-3 rounded-xl border border-red-300 dark:border-red-800 text-xs text-red-900 dark:text-red-100 font-bold">
                ⚠️ {currentLang === 'ta' 
                  ? 'கட்டணம் வெற்றி பெறாததால் அடுத்த படிக்கு செல்ல முடியாது (Payment aagala na next process poga kudathu). தயவுசெய்து மீண்டும் கட்டணம் செலுத்தவும்.' 
                  : 'Cannot proceed to Member Dashboard or ID Card generation without successful payment completion.'}
              </div>
            </div>

            {/* Application Summary Reminder */}
            <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between">
              <div>
                <span className="text-slate-500 block text-[10px]">APPLICANT</span>
                <span className="font-bold text-slate-900 dark:text-white">{applicationData.fullName} (+91 {applicationData.mobile})</span>
              </div>
              <div className="text-right">
                <span className="text-slate-500 block text-[10px]">FEE PAYABLE</span>
                <span className="font-mono font-extrabold text-red-600 text-sm">₹{amount}</span>
              </div>
            </div>

            {/* Actions: ONLY Try Again or Go Back. NEXT PROCESS BUTTON IS COMPLETELY BLOCKED. */}
            <div className="flex flex-col sm:flex-row items-center gap-3">
              <button
                type="button"
                onClick={onBack}
                className="w-full sm:w-1/2 py-3.5 px-4 rounded-xl border-2 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs uppercase tracking-wider hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
              >
                ← {currentLang === 'ta' ? 'விவரங்களை திருத்துக' : 'Edit Application Details'}
              </button>

              <button
                type="button"
                onClick={handleRetryPayment}
                className="w-full sm:w-1/2 flex items-center justify-center gap-2 bg-[#8B1E26] hover:bg-[#72151C] text-white font-extrabold py-3.5 px-4 rounded-xl shadow-lg transition-all uppercase text-xs tracking-wider cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{currentLang === 'ta' ? 'மீண்டும் கட்டணம் செலுத்துக' : 'Try Payment Again'}</span>
              </button>
            </div>
          </div>
        ) : (
          /* ======================================================== */
          /* VIEW 3: APPLICATION REVIEW & PAYMENT FORM                */
          /* ======================================================== */
          <div>
            {/* 1. Member Application Summary Card */}
            <div className="space-y-4 mb-6">
              <div className="bg-slate-50 dark:bg-slate-900/80 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 text-xs space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <User className="w-4 h-4 text-[#8B1E26] dark:text-amber-400" />
                    <span className="font-extrabold text-slate-900 dark:text-white text-sm">
                      {applicationData.fullName}
                    </span>
                    <span className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-black px-2 py-0.5 rounded-full border border-emerald-300">
                      OTP Verified ✓
                    </span>
                  </div>
                  <span className="bg-[#8B1E26] text-white text-[10px] font-black px-2.5 py-0.5 rounded shadow">
                    {applicationData.categoryName}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-slate-600 dark:text-slate-300 text-[11px]">
                  <p><strong className="text-slate-900 dark:text-white">Name (Tamil):</strong> {applicationData.nameTamil}</p>
                  <p><strong className="text-slate-900 dark:text-white">Mobile:</strong> +91 {applicationData.mobile}</p>
                  <p><strong className="text-slate-900 dark:text-white">District:</strong> {applicationData.district}</p>
                  <p><strong className="text-slate-900 dark:text-white">Pasarai:</strong> {applicationData.pasaraiName}</p>
                  <p><strong className="text-slate-900 dark:text-white">Aadhaar:</strong> {applicationData.aadhaarNumber}</p>
                  <p><strong className="text-slate-900 dark:text-white">Email:</strong> {applicationData.email}</p>
                </div>

                {applicationData.aadhaarDocUrl && (
                  <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Aadhaar Card Uploaded:</span>
                    <div className="w-16 h-10 rounded-lg border-2 border-[#8B1E26] dark:border-amber-400 overflow-hidden shadow-sm">
                      <img src={applicationData.aadhaarDocUrl} alt="Aadhaar" className="w-full h-full object-cover" />
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Total Fee Banner in Signature Tamil Sangam Maroon */}
              <div className="bg-gradient-to-r from-[#8B1E26] via-[#72151C] to-[#600D13] text-white p-5 rounded-2xl flex items-center justify-between border-l-4 border-amber-400 shadow-xl">
                <div>
                  <p className="text-xs text-amber-100/90 font-medium">{currentLang === 'ta' ? 'செலுத்த வேண்டிய உறுப்பினர் கட்டணம்' : 'Total Membership Fee'}</p>
                  <p className="text-3xl font-extrabold text-amber-300 font-mono tracking-tight">
                    ₹{amount}
                  </p>
                </div>
                <div className="text-right text-xs text-amber-100/80">
                  <p className="font-semibold text-white">{applicationData.categoryName}</p>
                  <p className="text-emerald-300 font-semibold flex items-center justify-end gap-1 mt-0.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Includes Digital ID & Sangam Membership</span>
                  </p>
                </div>
              </div>
            </div>

            {/* 3. If already paid in Step 2, confirm & complete membership; otherwise strictly block */}
            {isPrePaid ? (
              <form onSubmit={handleCompletePrePaidMembership} className="space-y-5">
                <div className={`border-2 rounded-2xl p-4 space-y-2 text-xs ${
                  isGatewayVerified
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700'
                }`}>
                  <div className="flex items-center justify-between">
                    <span className={`font-extrabold flex items-center gap-1.5 text-sm ${
                      isGatewayVerified ? 'text-emerald-800 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300'
                    }`}>
                      {isGatewayVerified ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                      <span>
                        {isGatewayVerified
                          ? (currentLang === 'ta' ? 'கட்டணம் Razorpay மூலம் சரிபார்க்கப்பட்டது ✓' : 'Real Payment Verified ✓')
                          : (currentLang === 'ta' ? 'UTR பதிவு செய்யப்பட்டது — வங்கி சரிபார்ப்பு நிலுவையில்' : 'UTR Recorded — Pending Admin Bank Verification')}
                      </span>
                    </span>
                    <span className={`text-white font-black px-2.5 py-0.5 rounded-full ${
                      isGatewayVerified ? 'bg-emerald-600' : 'bg-amber-600'
                    }`}>₹{amount}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <p><strong>Transaction / UTR:</strong> <span className="font-mono">{applicationData.paymentTransactionId}</span></p>
                    <p><strong>Method:</strong> {applicationData.paymentMethod || 'UPI / GPay'}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={onBack}
                    className="text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    ← {currentLang === 'ta' ? 'விவரங்களை திருத்துக' : 'Edit Details'}
                  </button>

                  <button
                    type="submit"
                    disabled={paymentStatus === 'PROCESSING'}
                    className="flex items-center gap-2 bg-[#8B1E26] hover:bg-[#72151C] text-white text-xs sm:text-sm font-extrabold px-7 py-3.5 rounded-xl shadow-xl transition-all uppercase tracking-wide cursor-pointer"
                  >
                    {paymentStatus === 'PROCESSING' ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{currentLang === 'ta' ? 'உறுப்பினர் கணக்கு உருவாக்கப்படுகிறது...' : 'Submitting Membership...'}</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>{currentLang === 'ta' ? 'உறுப்பினர் விண்ணப்பத்தை சமர்ப்பிக்கவும்' : 'SUBMIT MEMBERSHIP APPLICATION'}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <div className="bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 rounded-2xl p-5 text-center space-y-3 text-xs">
                <AlertTriangle className="w-8 h-8 text-red-600 mx-auto" />
                <p className="font-bold text-red-800 dark:text-red-300">
                  {currentLang === 'ta'
                    ? 'கட்டணம் செலுத்தப்படவில்லை. கட்டணம் செலுத்திய பிறகே விண்ணப்பத்தைச் சமர்ப்பிக்க முடியும்.'
                    : 'Payment is not completed. Please complete payment first before submitting.'}
                </p>
                <button
                  type="button"
                  onClick={onBack}
                  className="bg-[#8B1E26] text-white font-bold px-5 py-2.5 rounded-xl cursor-pointer"
                >
                  ← {currentLang === 'ta' ? 'பின்செல்க' : 'Go Back'}
                </button>
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  );
};
