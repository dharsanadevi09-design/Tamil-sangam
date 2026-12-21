import { useState, useEffect } from 'react';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { Hero } from './components/Hero';
import { PasaraiGrid } from './components/PasaraiGrid';
import { AboutVision } from './components/AboutVision';
import { NewsPage } from './components/NewsPage';
import { ContactPage } from './components/ContactPage';
import { SearchModal } from './components/SearchModal';

import { OtpModal } from './components/MembershipFlow/OtpModal';
import { MemberLoginModal } from './components/MembershipFlow/MemberLoginModal';
import { RegistrationForm } from './components/MembershipFlow/RegistrationForm';
import { MembershipPaymentGate, type VerifiedMembershipPayment } from './components/MembershipFlow/MembershipPaymentGate';
import { ReviewAndPaymentModal } from './components/MembershipFlow/ReviewAndPaymentModal';
import { PublicVerification } from './components/IdCard/PublicVerification';
import { DonateModal } from './components/Donation/DonateModal';
import { DonationReceipt } from './components/Donation/DonationReceipt';
import { MemberDashboard } from './components/MemberDashboard/MemberDashboard';
import { AdminDashboard } from './components/AdminDashboard/AdminDashboard';
import { AdminLoginModal } from './components/AdminLoginModal';

import { 
  addMemberApplication, 
  addNotification,
  getEvents, 
  saveEvents,
  getSavedLoggedInMember, 
  saveLoggedInMember, 
  getSavedLoggedInAdmin, 
  saveLoggedInAdmin,
  getGallery,
  getRegisteredEventIds,
  addRegisteredEventId
} from './services/storageService';
import { api } from './services/apiClient';
import { TN_DISTRICTS } from './data/mockData';
import type { MemberApplication, DonationRecord, AdminAccount, EventItem } from './types';
import { getDistrictLabel, getEventText, getGalleryCategoryLabel } from './utils/translations';
import { X, CheckCircle2, Calendar, Loader2, Zap } from 'lucide-react';

export function App() {
  const [currentLang, setCurrentLang] = useState<'en' | 'ta'>('en');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('theme');
    return (saved === 'light' || saved === 'dark') ? saved : 'light';
  });

  // User Session Persistence (once logged in or registered, stay logged in!)
  const [loggedInMember, setLoggedInMember] = useState<MemberApplication | null>(() => getSavedLoggedInMember());

  // Admin Session Persistence
  const [currentAdmin, setCurrentAdmin] = useState<AdminAccount | null>(() => getSavedLoggedInAdmin());
  const [isAdminPortalActive, setIsAdminPortalActive] = useState<boolean>(() => !!getSavedLoggedInAdmin());

  const [activeTab, setActiveTab] = useState(() => {
    if (getSavedLoggedInMember()) return 'member-dashboard';
    return 'home';
  });

  // Modals & Workflows
  const [isOtpModalOpen, setIsOtpModalOpen] = useState(false);
  const [verifiedMobileForRegistration, setVerifiedMobileForRegistration] = useState<string | null>(null);
  const [verifiedMembershipPayment, setVerifiedMembershipPayment] = useState<VerifiedMembershipPayment | null>(null);
  const [pendingFormData, setPendingFormData] = useState<Partial<MemberApplication> | null>(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);

  // Verification & Donation Modals
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
  const [verifySearchId, setVerifySearchId] = useState<string | undefined>(undefined);
  const [isDonateModalOpen, setIsDonateModalOpen] = useState(false);
  const [currentDonationReceipt, setCurrentDonationReceipt] = useState<DonationRecord | null>(null);

  const [isMemberLoginModalOpen, setIsMemberLoginModalOpen] = useState(false);
  const [isAdminPasswordModalOpen, setIsAdminPasswordModalOpen] = useState(false);
  const [selectedPasaraiId, setSelectedPasaraiId] = useState<string | undefined>(undefined);

  // Event Registration Modal State
  const [selectedEventForReg, setSelectedEventForReg] = useState<EventItem | null>(null);
  const [eventRegName, setEventRegName] = useState('');
  const [eventRegMobile, setEventRegMobile] = useState('');
  const [eventRegEmail, setEventRegEmail] = useState('');
  const [eventRegDistrict, setEventRegDistrict] = useState(TN_DISTRICTS[2].name);
  const [isRegisteringEvent, setIsRegisteringEvent] = useState(false);
  const [eventRegConfirmation, setEventRegConfirmation] = useState<{ id: string; eventTitle: string; mobile: string } | null>(null);
  const [registeredEventIds, setRegisteredEventIds] = useState<string[]>(() => getRegisteredEventIds());

  useEffect(() => {
    if (!loggedInMember?.mobile && !loggedInMember?.email) return;
    api.getEventRegistrations({ mobile: loggedInMember.mobile, email: loggedInMember.email })
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) {
          const ids = rows.map(r => r.eventId).filter(Boolean);
          ids.forEach(addRegisteredEventId);
          setRegisteredEventIds(prev => Array.from(new Set([...prev, ...ids])));
        }
      })
      .catch(() => {});
  }, [loggedInMember?.mobile, loggedInMember?.email]);

  const openEventRegistration = (evt: EventItem) => {
    setSelectedEventForReg(evt);
    setEventRegConfirmation(null);
    if (loggedInMember) {
      setEventRegName(
        currentLang === 'ta' && loggedInMember.nameTamil ? loggedInMember.nameTamil : loggedInMember.fullName
      );
      setEventRegMobile(loggedInMember.mobile || '');
      setEventRegEmail(loggedInMember.email || '');
      setEventRegDistrict(loggedInMember.district || evt.district || TN_DISTRICTS[2].name);
    } else {
      setEventRegName('');
      setEventRegMobile('');
      setEventRegEmail('');
      setEventRegDistrict(evt.district || TN_DISTRICTS[2].name);
    }
  };

  const handleSubmitEventRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEventForReg) return;
    const cleanMobile = eventRegMobile.replace(/\D/g, '').slice(-10);
    if (!eventRegName.trim() || cleanMobile.length !== 10) return;

    setIsRegisteringEvent(true);
    let regId = `EVREG-${Date.now().toString().slice(-6)}`;
    try {
      const res = await api.registerEvent(selectedEventForReg.id, {
        memberName: eventRegName.trim(),
        memberMobile: cleanMobile,
        memberEmail: eventRegEmail.trim(),
        district: eventRegDistrict,
        eventTitle: selectedEventForReg.title,
        eventTitleTamil: selectedEventForReg.titleTamil,
        eventDate: selectedEventForReg.date,
        eventVenue: selectedEventForReg.venue,
        amountPaid: selectedEventForReg.registrationFee || 0,
      });
      if (res.registration?.id) regId = res.registration.id;
      if (res.event) {
        const updatedEvents = getEvents().map(ev => ev.id === res.event!.id ? res.event! : ev);
        saveEvents(updatedEvents);
      }
    } catch {
      const updatedEvents = getEvents().map(ev =>
        ev.id === selectedEventForReg.id ? { ...ev, registeredCount: (ev.registeredCount || 0) + 1 } : ev
      );
      saveEvents(updatedEvents);
    } finally {
      addNotification({
        title: 'Event Registration Confirmed 📅',
        message: `You are registered for "${selectedEventForReg.title}" (${selectedEventForReg.date}). Registration Ref: ${regId}.`,
        type: 'EVENT',
        recipientMobile: cleanMobile,
      });
      if (loggedInMember && loggedInMember.mobile && loggedInMember.mobile !== cleanMobile) {
        addNotification({
          title: 'Event Registration Confirmed 📅',
          message: `Registered for "${selectedEventForReg.title}" (${selectedEventForReg.date}). Ref: ${regId}.`,
          type: 'EVENT',
          recipientMobile: loggedInMember.mobile,
        });
      }
      addRegisteredEventId(selectedEventForReg.id);
      setRegisteredEventIds(prev =>
        prev.includes(selectedEventForReg.id) ? prev : [...prev, selectedEventForReg.id]
      );
      setEventRegConfirmation({
        id: regId,
        eventTitle: getEventText(selectedEventForReg, 'title', currentLang),
        mobile: cleanMobile,
      });
      setIsRegisteringEvent(false);
    }
  };

  // Sync theme with HTML root document & body
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.body.classList.add('dark-theme');
      document.body.classList.remove('light-theme');
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.add('light-theme');
      document.body.classList.remove('dark-theme');
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  // Check URL path/hash for /admin & open site login prompt if not logged in
  useEffect(() => {
    const checkAdminRoute = () => {
      const path = window.location.pathname.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      if (path.includes('/admin') || hash.includes('admin')) {
        if (getSavedLoggedInAdmin()) {
          setIsAdminPortalActive(true);
        } else {
          setIsAdminPasswordModalOpen(true);
        }
      }
    };

    checkAdminRoute();
    window.addEventListener('hashchange', checkAdminRoute);
    return () => window.removeEventListener('hashchange', checkAdminRoute);
  }, []);

  const handleToggleLang = () => {
    setCurrentLang(prev => (prev === 'en' ? 'ta' : 'en'));
  };

  const handleToggleTheme = () => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  };

  // STEP 1: OTP Verified -> Unlocks Step 2: Membership Fee Payment Gate (REQUIRED before registration form)
  const handleOtpVerified = (verifiedMobile: string) => {
    setIsOtpModalOpen(false);
    setVerifiedMembershipPayment(null);
    setVerifiedMobileForRegistration(verifiedMobile);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // STEP 2: Fee Paid & Verified -> Unlocks Step 3: Registration Form
  const handleMembershipPaymentVerified = (payment: VerifiedMembershipPayment) => {
    setVerifiedMembershipPayment(payment);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // STEP 3: Registration Form Completed -> Opens Final Review & Submit
  const handleFormCompleted = (formData: Partial<MemberApplication>) => {
    setPendingFormData({
      ...formData,
      ...(verifiedMembershipPayment ? {
        categoryId: verifiedMembershipPayment.categoryId,
        categoryName: verifiedMembershipPayment.categoryName,
        pasaraiId: verifiedMembershipPayment.pasaraiId,
        pasaraiName: verifiedMembershipPayment.pasaraiName,
        paymentAmount: verifiedMembershipPayment.amount,
        paymentTransactionId: verifiedMembershipPayment.transactionId,
        paymentMethod: verifiedMembershipPayment.paymentMethod,
        paymentDate: verifiedMembershipPayment.paymentDate,
        paymentStatus: verifiedMembershipPayment.paymentStatus,
        paymentProofUrl: verifiedMembershipPayment.paymentProofUrl,
        ...(verifiedMembershipPayment.razorpayOrderId ? {
          razorpayOrderId: verifiedMembershipPayment.razorpayOrderId,
          razorpayPaymentId: verifiedMembershipPayment.razorpayPaymentId,
          razorpaySignature: verifiedMembershipPayment.razorpaySignature
        } : {})
      } : {})
    } as any);
    setIsPaymentModalOpen(true);
  };

  // STEP 3B: Confirm & Become Member (Backend verifies OTP + Fee Paid before creating Member)
  const handleConfirmAndPay = async (paymentDetails: { paymentMethod: string; transactionId: string }): Promise<MemberApplication | undefined> => {
    if (!pendingFormData) return;

    const fullApp: Omit<MemberApplication, 'id' | 'status'> = {
      ...(pendingFormData as any),
      paymentMethod: paymentDetails.paymentMethod || pendingFormData.paymentMethod,
      paymentTransactionId: paymentDetails.transactionId || pendingFormData.paymentTransactionId,
      paymentDate: pendingFormData.paymentDate || new Date().toISOString().split('T')[0],
      mobileVerified: true,
    };

    const created = await addMemberApplication(fullApp);
    return created;
  };

  // STEP 4: Membership Submitted -> Redirect to Member Dashboard
  const handlePostRegistrationLogin = (member: MemberApplication) => {
    setIsPaymentModalOpen(false);
    setVerifiedMobileForRegistration(null);
    setVerifiedMembershipPayment(null);
    setPendingFormData(null);
    saveLoggedInMember(member);
    setLoggedInMember(member);
    setActiveTab('member-dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenVerifyWithId = (memNumber: string) => {
    setVerifySearchId(memNumber);
    setIsVerifyModalOpen(true);
  };

  const handleAdminAuthSuccess = (admin: AdminAccount) => {
    saveLoggedInAdmin(admin);
    setCurrentAdmin(admin);
    setIsAdminPasswordModalOpen(false);
    setIsAdminPortalActive(true);
  };

  const handleAdminLogout = () => {
    saveLoggedInAdmin(null);
    setCurrentAdmin(null);
    setIsAdminPortalActive(false);
  };

  const handleLogoutMember = () => {
    saveLoggedInMember(null);
    setLoggedInMember(null);
    setActiveTab('home');
  };

  const handleOpenJoinModal = (pasaraiId?: string) => {
    if (loggedInMember) {
      setActiveTab('member-dashboard');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      if (pasaraiId) setSelectedPasaraiId(pasaraiId);
      setIsOtpModalOpen(true);
    }
  };

  return (
    <div className={`min-h-screen flex flex-col font-sans transition-colors duration-300 ${
      theme === 'dark' ? 'dark bg-slate-900 text-white' : 'bg-[#FAF8F5] text-slate-900'
    }`}>
      
      {/* Main Header */}
      <Header
        onOpenJoinModal={() => handleOpenJoinModal()}
        onOpenDonateModal={() => setIsDonateModalOpen(true)}
        onOpenVerifyModal={() => { setVerifySearchId(undefined); setIsVerifyModalOpen(true); }}
        onOpenMemberLogin={() => setIsMemberLoginModalOpen(true)}
        onOpenSearchModal={() => setIsSearchModalOpen(true)}
        currentLang={currentLang}
        onToggleLang={handleToggleLang}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setIsAdminPortalActive(false);
          setActiveTab(tab);
        }}
        loggedInMemberName={loggedInMember?.fullName}
        loggedInMemberPhoto={loggedInMember?.photoUrl}
        onLogoutMember={handleLogoutMember}
      />

      {/* Main Body Content Switcher */}
      <main className="flex-1">
        
        {isAdminPortalActive ? (
          <AdminDashboard
            onCloseAdmin={handleAdminLogout}
            onVerifyQrCode={handleOpenVerifyWithId}
            currentLang={currentLang}
            currentAdmin={currentAdmin}
          />
        ) : verifiedMobileForRegistration && !verifiedMembershipPayment ? (
          /* Step 2: Mandatory Membership Fee Payment Gate right after Mobile OTP Verification */
          <MembershipPaymentGate
            verifiedMobile={verifiedMobileForRegistration}
            preselectedPasaraiId={selectedPasaraiId}
            onPaymentVerified={handleMembershipPaymentVerified}
            onCancel={() => {
              setVerifiedMobileForRegistration(null);
              setVerifiedMembershipPayment(null);
            }}
            currentLang={currentLang}
          />
        ) : verifiedMobileForRegistration && verifiedMembershipPayment ? (
          /* Step 3: Unlocked Membership Registration Form ONLY AFTER OTP + Fee Payment */
          <RegistrationForm
            verifiedMobile={verifiedMobileForRegistration}
            paidPayment={verifiedMembershipPayment}
            onFormCompleted={handleFormCompleted}
            onCancel={() => {
              setVerifiedMobileForRegistration(null);
              setVerifiedMembershipPayment(null);
            }}
            currentLang={currentLang}
            preselectedPasaraiId={selectedPasaraiId}
          />
        ) : activeTab === 'member-dashboard' && loggedInMember ? (
          /* Logged In Member Dashboard */
          <MemberDashboard
            member={loggedInMember}
            onLogout={handleLogoutMember}
            onVerifyQrCode={handleOpenVerifyWithId}
            currentLang={currentLang}
          />
        ) : (
          /* Standard Menu Page Views */
          <div>
            
            {/* 1. HOME VIEW */}
            {activeTab === 'home' && (
              <Hero
                onOpenJoinModal={(pasaraiId) => handleOpenJoinModal(pasaraiId)}
                onOpenDonateModal={() => setIsDonateModalOpen(true)}
                onOpenVerifyModal={() => { setVerifySearchId(undefined); setIsVerifyModalOpen(true); }}
                currentLang={currentLang}
                isLoggedIn={!!loggedInMember}
                onGoToDashboard={() => { setActiveTab('member-dashboard'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                setActiveTab={setActiveTab}
              />
            )}

            {/* 2. DEDICATED ABOUT & VISION PAGE */}
            {activeTab === 'about' && (
              <AboutVision
                currentLang={currentLang}
                onOpenJoinModal={() => handleOpenJoinModal()}
                isLoggedIn={!!loggedInMember}
                onGoToDashboard={() => { setActiveTab('member-dashboard'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              />
            )}

            {/* 3. DEDICATED 23 WINGS (PASARAI) PAGE */}
            {activeTab === 'pasarai' && (
              <PasaraiGrid
                onSelectPasaraiToJoin={(pasaraiId) => handleOpenJoinModal(pasaraiId)}
                currentLang={currentLang}
                selectedPasaraiId={selectedPasaraiId}
                isLoggedIn={!!loggedInMember}
                onGoToDashboard={() => { setActiveTab('member-dashboard'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              />
            )}

            {/* 4. DEDICATED EVENTS PAGE */}
            {activeTab === 'events' && (
              <section id="events" className="py-16 min-h-screen bg-[#FAF8F5] dark:bg-slate-950 text-slate-800 dark:text-gray-100 transition-colors duration-300">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
                  <div className="bg-[#8B1E26] text-white rounded-3xl p-8 shadow-2xl">
                    <span className="bg-white/20 text-white font-black text-xs px-3 py-1 rounded uppercase tracking-wider">
                      {currentLang === 'ta' ? 'மாநாடுகள் & சந்திப்புகள்' : 'CONVENTIONS & MEETS'}
                    </span>
                    <h1 className="text-3xl font-extrabold text-white mt-2 font-heading">
                      {currentLang === 'ta' ? 'சங்க நிகழ்வுகள் 2026' : 'Sangam Events 2026'}
                    </h1>
                    <p className="text-xs text-gray-200">
                      {currentLang === 'ta'
                        ? 'மாநில அளவிலான கருத்தரங்குகள் மற்றும் இளைஞர் போட்டிகளில் பதிவு செய்யுங்கள்.'
                        : 'Register for state level symposiums and youth tournaments.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {getEvents().map((evt) => (
                      <div key={evt.id} className={`rounded-2xl overflow-hidden shadow-lg border flex flex-col sm:flex-row transition-colors ${
                        theme === 'dark' ? 'bg-[#1E232B] border-gray-800 text-white' : 'bg-white border-slate-200/80 text-slate-900'
                      }`}>
                        <img
                          src={evt.bannerUrl}
                          alt={getEventText(evt, 'title', currentLang)}
                          className="w-full sm:w-48 h-48 object-cover shrink-0"
                        />
                        <div className="p-5 flex flex-col justify-between space-y-3">
                          <div>
                            <span className="bg-[#8B1E26] text-white text-[10px] font-bold px-2 py-0.5 rounded">
                              {currentLang === 'ta' ? `${getDistrictLabel(evt.district, 'ta')} மாவட்டம்` : `${evt.district} District`}
                            </span>
                            <h3 className={`font-extrabold text-base mt-1 ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>
                              {getEventText(evt, 'title', currentLang)}
                            </h3>
                            <p className={`text-xs mt-2 line-clamp-2 ${theme === 'dark' ? 'text-gray-300' : 'text-slate-600'}`}>
                              {getEventText(evt, 'description', currentLang)}
                            </p>
                          </div>

                          <div className={`pt-2 border-t flex items-center justify-between text-xs ${
                            theme === 'dark' ? 'border-gray-800' : 'border-slate-100'
                          }`}>
                            <span className="font-bold text-[#8B1E26] dark:text-red-400">
                              {currentLang === 'ta' ? `நாள்: ${evt.date}` : `Date: ${evt.date}`}
                            </span>
                            {registeredEventIds.includes(evt.id) ? (
                              <button
                                type="button"
                                onClick={() => openEventRegistration(evt)}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3 py-1.5 rounded-lg text-xs inline-flex items-center gap-1 transition-colors cursor-pointer shadow-sm"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{currentLang === 'ta' ? 'பதிவு செய்யப்பட்டது' : 'Registered'}</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => openEventRegistration(evt)}
                                className="bg-[#8B1E26] text-white font-extrabold px-3 py-1.5 rounded-lg text-xs hover:bg-[#72151C] transition-colors cursor-pointer"
                              >
                                {currentLang === 'ta' ? 'நிகழ்வில் பதிவு செய்க' : 'Register Event'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* 5. DEDICATED NEWS & MEDIA PAGE */}
            {activeTab === 'news' && (
              <NewsPage currentLang={currentLang} />
            )}

            {/* 6. DEDICATED GALLERY VIEW */}
            {activeTab === 'gallery' && (() => {
              const allPhotos = getGallery();
              return (
                <section id="gallery" className="py-16 min-h-screen bg-[#FAF8F5] dark:bg-slate-950 text-slate-900 dark:text-white transition-colors duration-300">
                  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-gray-800 pb-4">
                      <div>
                        <span className="text-xs font-bold text-[#8B1E26] dark:text-amber-400 bg-red-50 dark:bg-red-950/40 px-2.5 py-1 rounded uppercase border border-[#8B1E26]/20">
                          {currentLang === 'ta' ? 'அதிகாரப்பூர்வ படங்கள்' : 'Official Archive'}
                        </span>
                        <h1 className="text-3xl font-extrabold font-heading text-[#8B1E26] dark:text-red-400 mt-1">
                          {currentLang === 'ta' ? 'தமிழ் சங்கம் புகைப்படக் கூடம்' : 'Tamil Sangam Photo Gallery'}
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-gray-400">
                          {currentLang === 'ta'
                            ? 'நிகழ்வுகள், கலை & கலாச்சாரக் கொண்டாட்டங்கள், பாசறைக் கூட்டங்கள் மற்றும் பாரம்பரிய முன்முயற்சிகள்.'
                            : 'Explore events, cultural celebrations, Pasarai meets, and heritage initiatives.'}
                        </p>
                      </div>

                      <span className="bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800 font-extrabold text-xs px-3 py-1 rounded-full w-fit">
                        {allPhotos.length} {currentLang === 'ta' ? 'புகைப்படங்கள்' : 'Photos'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                      {allPhotos.map((g) => (
                        <div key={g.id} className="overflow-hidden rounded-2xl bg-white dark:bg-[#1E232B] shadow-md group relative aspect-[4/3] border border-slate-200/80 dark:border-gray-800">
                          <img 
                            src={g.img} 
                            alt={currentLang === 'ta' && g.titleTamil ? g.titleTamil : g.title} 
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" 
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=600&q=80';
                            }}
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity p-3 flex flex-col justify-end">
                            <span className="text-[10px] bg-amber-400 text-slate-950 font-black px-1.5 py-0.5 rounded w-fit mb-1">
                              {getGalleryCategoryLabel(g.category, currentLang)}
                            </span>
                            <p className="text-xs font-bold text-white line-clamp-1">{currentLang === 'ta' && g.titleTamil ? g.titleTamil : g.title}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              );
            })()}

            {/* 7. DEDICATED CONTACT PAGE */}
            {activeTab === 'contact' && (
              <ContactPage currentLang={currentLang} loggedInMember={loggedInMember} />
            )}

          </div>
        )}

      </main>

      {/* SEARCH MODAL */}
      <SearchModal
        isOpen={isSearchModalOpen}
        onClose={() => setIsSearchModalOpen(false)}
        onSelectWing={(wingId) => {
          setSelectedPasaraiId(wingId);
          setActiveTab('pasarai');
        }}
        onSelectTab={(tab) => setActiveTab(tab)}
      />

      {/* STEP 1: REGISTRATION MOBILE OTP MODAL */}
      <OtpModal
        isOpen={isOtpModalOpen}
        onClose={() => setIsOtpModalOpen(false)}
        onOtpVerified={handleOtpVerified}
        onAlreadyRegistered={(existingMember) => {
          setIsOtpModalOpen(false);
          setVerifiedMobileForRegistration(null);
          setVerifiedMembershipPayment(null);
          saveLoggedInMember(existingMember);
          setLoggedInMember(existingMember);
          setActiveTab('member-dashboard');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        currentLang={currentLang}
      />

      {/* STEP 3: REVIEW APPLICATION & PAYMENT MODAL */}
      {isPaymentModalOpen && pendingFormData && (
        <ReviewAndPaymentModal
          applicationData={pendingFormData}
          onConfirmAndPay={handleConfirmAndPay}
          onLoginSuccess={handlePostRegistrationLogin}
          onBack={() => {
            setIsPaymentModalOpen(false);
            setVerifiedMobileForRegistration(pendingFormData.mobile || '9840123456');
          }}
          currentLang={currentLang}
        />
      )}

      {/* PUBLIC QR MEMBERSHIP VERIFICATION MODAL */}
      {isVerifyModalOpen && (
        <PublicVerification
          initialSearchId={verifySearchId}
          onClose={() => setIsVerifyModalOpen(false)}
          currentLang={currentLang}
        />
      )}

      {/* DONATION MODAL */}
      {isDonateModalOpen && (
        <DonateModal
          isOpen={isDonateModalOpen}
          onClose={() => setIsDonateModalOpen(false)}
          onDonationCompleted={(receipt) => {
            setIsDonateModalOpen(false);
            setCurrentDonationReceipt(receipt);
          }}
          currentLang={currentLang}
          loggedInMember={loggedInMember}
        />
      )}

      {/* DONATION RECEIPT VIEW MODAL */}
      {currentDonationReceipt && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setCurrentDonationReceipt(null);
          }}
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm overflow-y-auto"
        >
          <div className="bg-slate-100 p-4 sm:p-6 rounded-2xl max-w-3xl w-full relative my-4 sm:my-8">
            <button
              type="button"
              onClick={() => setCurrentDonationReceipt(null)}
              aria-label="Close Donation Receipt"
              className="no-print absolute right-3 top-3 z-20 bg-white hover:bg-slate-200 text-slate-700 hover:text-[#8B1E26] p-2 rounded-full border border-slate-300 shadow cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <DonationReceipt
              receipt={currentDonationReceipt}
              currentLang={currentLang}
            />
          </div>
        </div>
      )}

      {/* EVENT REGISTRATION MODAL */}
      {selectedEventForReg && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedEventForReg(null);
          }}
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm overflow-y-auto"
        >
          <div className="bg-white dark:bg-[#1E232B] text-slate-900 dark:text-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-slate-200 dark:border-gray-800 relative my-4 sm:my-8">
            <button
              type="button"
              onClick={() => setSelectedEventForReg(null)}
              aria-label="Close Event Registration"
              className="absolute right-4 top-4 p-2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-gray-200 hover:text-[#8B1E26] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1.5 mb-5 pr-8">
              <span className="bg-[#FDF2F2] dark:bg-red-950/50 text-[#8B1E26] dark:text-red-300 text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase">
                {currentLang === 'ta' ? 'நிகழ்வு பதிவு' : 'Event Registration'}
              </span>
              <h3 className="text-lg font-extrabold font-heading">
                {getEventText(selectedEventForReg, 'title', currentLang)}
              </h3>
              <p className="text-xs text-slate-500 dark:text-gray-400 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#8B1E26] dark:text-red-400" />
                <span>{selectedEventForReg.date} • {getDistrictLabel(selectedEventForReg.district, currentLang)}</span>
              </p>
            </div>

            {eventRegConfirmation ? (
              <div className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 rounded-2xl p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-extrabold text-emerald-800 dark:text-emerald-300 text-sm">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>{currentLang === 'ta' ? 'நிகழ்வு பதிவு உறுதி செய்யப்பட்டது!' : 'Event Registration Confirmed!'}</span>
                </div>
                <p className="text-slate-700 dark:text-gray-200">
                  {currentLang === 'ta'
                    ? `பதிவு எண்: ${eventRegConfirmation.id}. உங்களின் கைபேசி (+91 ${eventRegConfirmation.mobile}) மற்றும் உறுப்பினர் அறிவிப்புப் பகுதிக்கு உறுதிப்படுத்தல் அறிவிப்பு அனுப்பப்பட்டுள்ளது.`
                    : `Ref ID: ${eventRegConfirmation.id}. Confirmation notification has been sent to +91 ${eventRegConfirmation.mobile} and added to your Membership Notifications.`}
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedEventForReg(null)}
                  className="w-full mt-2 bg-[#8B1E26] hover:bg-[#72151C] text-white font-bold py-2.5 rounded-xl cursor-pointer"
                >
                  {currentLang === 'ta' ? 'மூடுக' : 'Done'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitEventRegistration} className="space-y-3 text-xs">
                {loggedInMember && (
                  <button
                    type="button"
                    onClick={() => openEventRegistration(selectedEventForReg)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#FDF2F2] dark:bg-red-950/50 border border-[#8B1E26]/20 text-[#8B1E26] dark:text-red-300 rounded-full text-[11px] font-bold cursor-pointer"
                  >
                    <Zap className="w-3.5 h-3.5 fill-current" />
                    <span>{currentLang === 'ta' ? 'எனது விவரங்களை நிரப்புக' : 'Auto-fill My Details'}</span>
                  </button>
                )}

                <div>
                  <label className="block font-bold mb-1">{currentLang === 'ta' ? 'பெயர் *' : 'Full Name *'}</label>
                  <input
                    type="text"
                    required
                    value={eventRegName}
                    onChange={(e) => setEventRegName(e.target.value)}
                    placeholder={currentLang === 'ta' ? 'உங்கள் பெயர்' : 'Enter your name'}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl font-semibold"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">{currentLang === 'ta' ? 'கைபேசி எண் *' : 'Mobile Number *'}</label>
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    value={eventRegMobile}
                    onChange={(e) => setEventRegMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder={currentLang === 'ta' ? '10 இலக்க எண்' : '10-digit mobile'}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl font-semibold"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">{currentLang === 'ta' ? 'மின்னஞ்சல்' : 'Email'}</label>
                  <input
                    type="email"
                    value={eventRegEmail}
                    onChange={(e) => setEventRegEmail(e.target.value)}
                    placeholder="email@example.com"
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl font-semibold"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">{currentLang === 'ta' ? 'மாவட்டம்' : 'District'}</label>
                  <select
                    value={eventRegDistrict}
                    onChange={(e) => setEventRegDistrict(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-gray-700 rounded-xl font-semibold"
                  >
                    {TN_DISTRICTS.map(d => (
                      <option key={d.id} value={d.name}>
                        {currentLang === 'ta' ? d.nameTamil : d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={isRegisteringEvent}
                  className="w-full flex items-center justify-center gap-2 bg-[#8B1E26] hover:bg-[#72151C] text-white font-extrabold py-3 rounded-xl shadow-lg cursor-pointer mt-2"
                >
                  {isRegisteringEvent ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>{currentLang === 'ta' ? 'பதிவை உறுதி செய்க' : 'CONFIRM EVENT REGISTRATION'}</span>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* DEDICATED MEMBER LOGIN MODAL */}
      <MemberLoginModal
        isOpen={isMemberLoginModalOpen}
        onClose={() => setIsMemberLoginModalOpen(false)}
        onLoginSuccess={(member) => {
          saveLoggedInMember(member);
          setLoggedInMember(member);
          setActiveTab('member-dashboard');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        currentLang={currentLang}
      />

      {/* ADMIN PASSWORD VERIFICATION MODAL (Triggered by /admin or header link) */}
      <AdminLoginModal
        isOpen={isAdminPasswordModalOpen}
        onClose={() => setIsAdminPasswordModalOpen(false)}
        onSuccess={handleAdminAuthSuccess}
        currentLang={currentLang}
      />

      {/* Main Footer */}
      <Footer
        onOpenJoinModal={() => handleOpenJoinModal()}
        onOpenDonateModal={() => setIsDonateModalOpen(true)}
        onOpenVerifyModal={() => { setVerifySearchId(undefined); setIsVerifyModalOpen(true); }}
        onSelectPasarai={(pasaraiId) => {
          setSelectedPasaraiId(pasaraiId);
          setActiveTab('pasarai');
        }}
        currentLang={currentLang}
        setActiveTab={setActiveTab}
      />

    </div>
  );
}

export default App;

