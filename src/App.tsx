import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Car,
  ChevronRight,
  Clock,
  LayoutGrid,
  Mail,
  MapPin,
  Menu,
  Phone,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Table2,
  UserCheck,
  X,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  buildDefaultBastogneProgram,
  CATEGORY_MAP,
  COMMITTEE_CONTACTS,
  REFERENTS_CONTACTS,
  WALK_CATEGORIES,
  WALK_LEVELS,
  WALK_REGULATIONS,
  walkRequiresGuideRegistration,
  walkSupportsRegistrationAndCarpool,
  type Announcement,
  type Carpool,
  type Registration,
  type Walk,
  type WalkCategory,
  type WalkProposal,
} from './types/club';
import { SafeImage } from './components/SafeImage';
import { WalkDetailModal } from './components/WalkDetailModal';
import { AdminConsoleModal } from './components/AdminConsoleModal';
import { ProfileModal } from './components/ProfileModal';
import { ProposeWalkModal } from './components/ProposeWalkModal';

const HERO_IMAGE = '/src/assets/images/hero_ardennes_trail_1795960084002.jpg';
const GROUP_IMAGE = '/src/assets/images/walk_group_morning_1795960083771.jpg';
const BRIDGE_IMAGE = '/src/assets/images/walk_forest_bridge_1795960084565.jpg';
const MEADOW_IMAGE = '/src/assets/images/walk_bastogne_meadow_1795960084317.jpg';

type ProgrammeFilter = 'all' | WalkCategory | 'mine';

function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('fr-BE', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).format(dt);
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdminDoc, setIsAdminDoc] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Live Firestore Data
  const [walks, setWalks] = useState<Walk[]>([]);
  const [walksLoading, setWalksLoading] = useState(true);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [carpools, setCarpools] = useState<Carpool[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [walkProposals, setWalkProposals] = useState<WalkProposal[]>([]);

  // Filters & Views
  const [programmeFilter, setProgrammeFilter] = useState<ProgrammeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');

  // Modals
  const [selectedWalkId, setSelectedWalkId] = useState<string | null>(null);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<
    'walks' | 'proposals' | 'import' | 'announcements' | 'registrations' | 'organizers'
  >('walks');
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showProposeModal, setShowProposeModal] = useState(false);
  const [seedingQuick, setSeedingQuick] = useState(false);

  const isBootstrapAdmin = Boolean(
    user && user.email === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified
  );
  const isAdmin = isBootstrapAdmin || isAdminDoc;

  // 1. Auth Listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser && currentUser.emailVerified) {
        try {
          const emailLower = currentUser.email ? currentUser.email.toLowerCase() : '';
          const [adminSnap, orgSnap] = await Promise.all([
            getDoc(doc(db, 'admins', currentUser.uid)),
            emailLower ? getDoc(doc(db, 'organizers', emailLower)) : Promise.resolve(null),
          ]);
          setIsAdminDoc(adminSnap.exists() || Boolean(orgSnap && orgSnap.exists()));
        } catch {
          setIsAdminDoc(false);
        }
      } else {
        setIsAdminDoc(false);
      }
    });
    return () => unsub();
  }, []);

  // 2. Walks Listener (Public published walks, or all walks for bootstrap admin)
  useEffect(() => {
    if (!authReady) return;
    setWalksLoading(true);
    const walksRef = collection(db, 'walks');
    const q = isBootstrapAdmin
      ? query(walksRef)
      : query(walksRef, where('isPublished', '==', true));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Walk))
          .sort((a, b) => {
            if (a.date !== b.date) return a.date.localeCompare(b.date);
            return a.departureTime.localeCompare(b.departureTime);
          });
        setWalks(list);
        setWalksLoading(false);
      },
      (err) => {
        setWalksLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'walks');
      }
    );
    return () => unsub();
  }, [authReady, isBootstrapAdmin]);

  // 3. Announcements Listener
  useEffect(() => {
    if (!authReady) return;
    const annRef = collection(db, 'announcements');
    const q = isBootstrapAdmin
      ? query(annRef)
      : query(annRef, where('isPublished', '==', true));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Announcement));
        setAnnouncements(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'announcements');
      }
    );
    return () => unsub();
  }, [authReady, isBootstrapAdmin]);

  // 4. Registrations Listener (Signed-in only)
  useEffect(() => {
    if (!authReady || !user) {
      setRegistrations([]);
      return;
    }
    const regRef = collection(db, 'registrations');
    const q = isBootstrapAdmin
      ? query(regRef)
      : query(regRef, where('userId', '==', user.uid));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Registration));
        setRegistrations(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'registrations');
      }
    );
    return () => unsub();
  }, [authReady, user, isBootstrapAdmin]);

  // 5. Open Carpools Listener (Signed-in only)
  useEffect(() => {
    if (!authReady || !user) {
      setCarpools([]);
      return;
    }
    const cpRef = collection(db, 'carpools');
    const q = query(cpRef, where('isOpen', '==', true));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Carpool));
        setCarpools(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'carpools');
      }
    );
    return () => unsub();
  }, [authReady, user]);

  // 6. Walk Proposals Listener (Owner's own proposals, or all proposals for admins/secretary)
  useEffect(() => {
    if (!authReady || !user) {
      setWalkProposals([]);
      return;
    }
    const propRef = collection(db, 'walkProposals');
    const q = isAdmin
      ? query(propRef)
      : query(propRef, where('proposerUid', '==', user.uid));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as WalkProposal))
          .sort((a, b) => {
            if (a.status === 'pending' && b.status !== 'pending') return -1;
            if (a.status !== 'pending' && b.status === 'pending') return 1;
            return b.proposedDate.localeCompare(a.proposedDate);
          });
        setWalkProposals(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'walkProposals');
      }
    );
    return () => unsub();
  }, [authReady, user, isAdmin]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Connexion Google interrompue.'
      );
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setShowProfileModal(false);
    setShowAdminModal(false);
  };

  const handleQuickSeedProgram = async () => {
    if (!user || !isAdmin) return;
    setSeedingQuick(true);
    try {
      const batch = writeBatch(db);
      const items = buildDefaultBastogneProgram(user.uid);
      items.forEach((tpl) => {
        const ref = doc(collection(db, 'walks'));
        batch.set(ref, {
          ...tpl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'walks');
    } finally {
      setSeedingQuick(false);
    }
  };

  // Auto-import Bastogne walks automatically on first admin login if DB is empty
  useEffect(() => {
    if (!authReady || !user || !isAdmin || walksLoading) return;
    if (walks.length > 0) return;
    const guardKey = `croqkilo_autoseed_${user.uid}`;
    if (sessionStorage.getItem(guardKey)) return;
    sessionStorage.setItem(guardKey, '1');
    void handleQuickSeedProgram();
  }, [authReady, user, isAdmin, walksLoading, walks.length]);

  const myRegByWalkId = useMemo(() => {
    const map: Record<string, Registration> = {};
    if (!user) return map;
    for (const r of registrations) {
      if (r.userId === user.uid) {
        map[r.walkId] = r;
      }
    }
    return map;
  }, [registrations, user]);

  const carpoolsByWalkId = useMemo(() => {
    const map: Record<string, Carpool[]> = {};
    for (const cp of carpools) {
      if (!map[cp.walkId]) map[cp.walkId] = [];
      map[cp.walkId].push(cp);
    }
    return map;
  }, [carpools]);

  const filteredWalks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return walks.filter((w) => {
      if (programmeFilter === 'mine') {
        if (!myRegByWalkId[w.id]) return false;
      } else if (programmeFilter !== 'all' && w.category !== programmeFilter) {
        return false;
      }
      if (q) {
        const hay = `${w.title} ${w.village} ${w.guideName} ${w.meetingPoint}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [walks, programmeFilter, searchQuery, myRegByWalkId]);

  const selectedWalk = useMemo(
    () => walks.find((w) => w.id === selectedWalkId) || null,
    [walks, selectedWalkId]
  );

  const myProposals = useMemo(() => {
    if (!user) return [];
    return walkProposals.filter((p) => p.proposerUid === user.uid);
  }, [walkProposals, user]);

  const pendingProposalsCount = useMemo(
    () => walkProposals.filter((p) => p.status === 'pending').length,
    [walkProposals]
  );

  const selectCategoryAndScroll = (cat: WalkCategory) => {
    setProgrammeFilter(cat);
    const el = document.getElementById('programme');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div id="accueil" className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#accueil"
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Croqkilo
          </a>

          {/* Zone 2: Concise single-line text links */}
          <nav
            aria-label="Navigation principale"
            className="hidden md:flex items-center gap-5 lg:gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#programme"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Programme
            </a>
            <a
              href="#allures"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Allures
            </a>
            <a
              href="#covoiturage"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Covoiturage
            </a>
            <a
              href="#reglement"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Règlement
            </a>
            <a
              href="#contacts"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Contacts
            </a>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => setShowProfileModal(true)}
                className="px-4 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Mon compte
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="px-4 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Connexion membre
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Ouvrir le menu"
              className="md:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav className="md:hidden border-t border-slate-200 bg-white px-4 py-3 flex items-center gap-5 overflow-x-auto text-sm font-medium text-slate-700">
            <a href="#programme" onClick={() => setMobileMenuOpen(false)} className="whitespace-nowrap">
              Programme
            </a>
            <a href="#allures" onClick={() => setMobileMenuOpen(false)} className="whitespace-nowrap">
              Allures
            </a>
            <a href="#covoiturage" onClick={() => setMobileMenuOpen(false)} className="whitespace-nowrap">
              Covoiturage
            </a>
            <a href="#reglement" onClick={() => setMobileMenuOpen(false)} className="whitespace-nowrap">
              Règlement
            </a>
            <a href="#contacts" onClick={() => setMobileMenuOpen(false)} className="whitespace-nowrap">
              Contacts
            </a>
          </nav>
        )}
      </header>

      {authError && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2.5 text-center text-xs text-red-800">
          {authError}
        </div>
      )}

      <main className="flex-1">
        {/* Hero Section */}
        <section className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-medium text-green-800 tracking-wide mb-3">
                  Bastogne · ÉnéoSport Haute-Ardenne
                </p>
                <h1
                  className="font-display font-semibold text-slate-900 tracking-tight text-balance mb-5"
                  style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', lineHeight: 1.08 }}
                >
                  Les marches locales du mardi autour de Bastogne
                </h1>
                <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-8">
                  Retrouvez le tableau hebdomadaire des randonnées de Croqkilo, inscrivez-vous aux marches 01 et 02 (18 à 20 km et 14 à 16 km) et organisez le covoiturage depuis le Centre Sportif.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <a
                    href="#programme"
                    className="px-5 py-2.5 text-sm font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Voir les prochaines marches
                  </a>
                  <button
                    type="button"
                    onClick={() => setShowProposeModal(true)}
                    className="px-5 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-2"
                  >
                    <Send className="w-4 h-4 text-green-800" aria-hidden="true" />
                    Proposer une marche
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setAdminInitialTab(pendingProposalsCount > 0 ? 'proposals' : 'walks');
                        setShowAdminModal(true);
                      }}
                      className="px-5 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-2"
                    >
                      <Settings className="w-4 h-4 text-green-800" aria-hidden="true" />
                      Gérer les marches
                      {pendingProposalsCount > 0 && (
                        <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                          {pendingProposalsCount}
                        </span>
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="relative h-full min-h-[300px] lg:min-h-[420px] rounded-xl overflow-hidden border border-slate-200">
                  <SafeImage
                    src={HERO_IMAGE}
                    alt="Sentier forestier en Haute-Ardenne menant vers Bastogne avec panneau de randonnée"
                    fallbackTitle="Sentiers de Bastogne — Croqkilo"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-6">
                    <p className="text-xs font-medium text-slate-200">
                      Haute-Ardenne · Tous les mardis
                    </p>
                    <p className="text-sm text-white font-medium mt-0.5">
                      6 groupes d&apos;allure de 2 à 20 km au départ de Bastogne et ses villages
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* 4-Column Summary Strip directly below hero split */}
            <div className="mt-10 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6">
              <div>
                <p className="text-xs text-slate-500 mb-1">Jour de sortie</p>
                <p className="font-display text-lg font-semibold text-slate-900">Chaque mardi</p>
                <p className="text-xs text-slate-600 mt-0.5">Matin et après-midi</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 mb-1">Distances proposées</p>
                <p className="font-mono text-lg font-medium text-slate-900 tabular-nums">2 à 20 km</p>
                <p className="text-xs text-slate-600 mt-0.5">6 rythmes adaptés</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 mb-1">Rendez-vous central</p>
                <p className="font-display text-lg font-semibold text-slate-900">Centre Sportif</p>
                <p className="text-xs text-slate-600 mt-0.5">Rue G. Delperdange 1A · Bastogne</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 mb-1">3e et 5e mardis</p>
                <p className="font-display text-lg font-semibold text-slate-900">Inscription guide</p>
                <p className="text-xs text-slate-600 mt-0.5">1 seule marche l&apos;après-midi</p>
              </div>
            </div>
          </div>
        </section>

        {/* Section 1: Tableau des Marches */}
        <section id="programme" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
            <div>
              <p className="text-xs font-medium text-green-800 mb-1">Calendrier interactif</p>
              <h2 className="font-display text-3xl font-semibold text-slate-900 tracking-tight">
                Tableau des prochaines marches
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowProposeModal(true)}
                className="px-3.5 py-2 text-xs font-medium text-green-900 bg-green-50 border border-green-200 hover:bg-green-100 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                Proposer une marche
              </button>
              {isAdmin && (
                <>
                  {pendingProposalsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAdminInitialTab('proposals');
                        setShowAdminModal(true);
                      }}
                      className="px-3.5 py-2 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {pendingProposalsCount} proposition{pendingProposalsCount > 1 ? 's' : ''} en attente
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAdminInitialTab('import');
                      setShowAdminModal(true);
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Importer des marches
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdminInitialTab('walks');
                      setShowAdminModal(true);
                    }}
                    className="px-4 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    + Ajouter / Gérer
                  </button>
                </>
              )}
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Tableau
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    viewMode === 'cards' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                  Cartes
                </button>
              </div>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 mb-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'Toutes' },
                  ...WALK_CATEGORIES.map((cat) => ({ id: cat.id, label: cat.label })),
                  ...(user ? [{ id: 'mine', label: 'Mes inscriptions' }] : []),
                ] as { id: ProgrammeFilter; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setProgrammeFilter(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    programmeFilter === item.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <div className="relative w-full sm:w-64">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  placeholder="Village, parcours, guide..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-green-800"
                />
              </div>
            </div>
          </div>

          {/* Walks Data View */}
          {walksLoading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3 animate-pulse">
              <div className="h-10 bg-slate-100 rounded-lg" />
              <div className="h-10 bg-slate-100 rounded-lg" />
              <div className="h-10 bg-slate-100 rounded-lg" />
              <div className="h-10 bg-slate-100 rounded-lg" />
            </div>
          ) : walks.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <Calendar className="w-8 h-8 text-green-800 mx-auto mb-3" aria-hidden="true" />
              <h3 className="font-display text-xl font-semibold text-slate-900 mb-2">
                Le calendrier de la saison est prêt à être publié
              </h3>
              <p className="text-sm text-slate-600 max-w-lg mx-auto mb-6">
                Aucune marche datée n&apos;est encore publiée dans la base en ligne. Les responsables du club peuvent initialiser le programme type de Bastogne en un clic ou ajouter une sortie personnalisée.
              </p>
              {isAdmin ? (
                <div className="flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleQuickSeedProgram}
                    disabled={seedingQuick}
                    className="px-4 py-2 text-sm font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {seedingQuick
                      ? 'Importation en cours...'
                      : 'Importer le programme Bastogne (14 marches)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdminInitialTab('import');
                      setShowAdminModal(true);
                    }}
                    className="px-4 py-2 text-sm font-medium text-slate-800 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Importer un CSV / Excel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="px-4 py-2 text-sm font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Connexion organisateur
                </button>
              )}
            </div>
          ) : filteredWalks.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
              <p className="text-sm text-slate-600 mb-3">
                Aucune marche ne correspond à ces critères de recherche.
              </p>
              <button
                type="button"
                onClick={() => {
                  setProgrammeFilter('all');
                  setSearchQuery('');
                }}
                className="px-4 py-2 text-xs font-medium text-green-800 bg-green-50 border border-green-200 rounded-lg hover:bg-green-100"
              >
                Afficher toutes les marches
              </button>
            </div>
          ) : viewMode === 'table' ? (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Date &amp; Départ</th>
                      <th className="py-3 px-4">Parcours &amp; Allure</th>
                      <th className="py-3 px-4">Lieu de départ</th>
                      <th className="py-3 px-4 text-right">Distance · Niveau</th>
                      <th className="py-3 px-4">Guide</th>
                      <th className="py-3 px-4 text-right">Participation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredWalks.map((w) => {
                      const cat = CATEGORY_MAP[w.category];
                      const allowsRegAndCarpool = walkSupportsRegistrationAndCarpool(w);
                      const myReg = myRegByWalkId[w.id];
                      const openCarpools = carpoolsByWalkId[w.id]?.length || 0;

                      return (
                        <tr
                          key={w.id}
                          onClick={() => setSelectedWalkId(w.id)}
                          className="hover:bg-slate-50 cursor-pointer transition-colors"
                        >
                          <td className="py-3.5 px-4 whitespace-nowrap align-top">
                            <p className="font-medium text-slate-900 capitalize">
                              {formatShortDate(w.date)}
                            </p>
                            <p className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-green-900 bg-green-50 border border-green-200 rounded-md px-2 py-0.5 tabular-nums mt-1">
                              <Clock className="w-3.5 h-3.5 text-green-700 shrink-0" aria-hidden="true" />
                              <span>{w.departureTime}</span>
                            </p>
                          </td>
                          <td className="py-3.5 px-4 align-top">
                            <p className="font-medium text-slate-900">{w.title}</p>
                            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                              <span>{cat?.label}</span>
                              {w.gpxFileName && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-green-800 font-medium">GPX</span>
                                </>
                              )}
                              {walkRequiresGuideRegistration(w) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-red-700 font-medium">
                                    Inscription guide requise
                                  </span>
                                </>
                              )}
                              {w.status === 'cancelled' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-red-700 font-medium">Annulée</span>
                                </>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 align-top">
                            <p className="text-slate-800">{w.village}</p>
                            <p className="text-xs text-slate-500 mt-0.5 max-w-xs truncate">
                              {w.meetingPoint}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap align-top">
                            <p className="font-medium text-sm">{w.distanceKm} km</p>
                            <p className="text-slate-500">
                              Niv. {w.level || cat?.defaultLevel || 'M'}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap align-top">
                            <p>{w.guideName}</p>
                            {w.guidePhone && (
                              <a
                                href={`tel:${w.guidePhone.replace(/\s+/g, '')}`}
                                onClick={(e) => e.stopPropagation()}
                                className="font-mono text-slate-500 hover:text-green-800 hover:underline tabular-nums mt-0.5 inline-block"
                              >
                                {w.guidePhone}
                              </a>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap align-top">
                            <div className="inline-flex flex-col items-end gap-1">
                              <span
                                className={`text-xs font-medium inline-flex items-center gap-1 ${
                                  allowsRegAndCarpool && myReg ? 'text-green-800' : 'text-slate-700'
                                }`}
                              >
                                {allowsRegAndCarpool
                                  ? myReg
                                    ? 'Inscrit(e)'
                                    : 'Détails & inscription'
                                  : 'Détails'}
                                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </span>
                              {allowsRegAndCarpool && openCarpools > 0 && (
                                <span className="text-xs text-slate-500 font-mono tabular-nums">
                                  {openCarpools} covoiturage{openCarpools > 1 ? 's' : ''}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredWalks.map((w) => {
                const cat = CATEGORY_MAP[w.category];
                const allowsRegAndCarpool = walkSupportsRegistrationAndCarpool(w);
                const myReg = myRegByWalkId[w.id];
                const openCarpools = carpoolsByWalkId[w.id]?.length || 0;

                return (
                  <article
                    key={w.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between hover:border-slate-300 transition-colors"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <span className="text-xs capitalize font-medium text-slate-700">
                          {formatShortDate(w.date)}
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-green-900 bg-green-50 border border-green-200 rounded-md px-2 py-0.5 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-green-700 shrink-0" aria-hidden="true" />
                          <span>Départ {w.departureTime}</span>
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mb-1.5">{cat?.label}</p>

                      <h3 className="font-display text-lg font-semibold text-slate-900 mb-2">
                        {w.title}
                      </h3>

                      <div className="text-xs text-slate-600 space-y-1.5 mb-4">
                        <p className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-green-800 shrink-0" aria-hidden="true" />
                          <span>
                            {w.village} — {w.meetingPoint}
                          </span>
                        </p>
                        <p className="flex items-center gap-1.5 flex-wrap">
                          <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          <span>Guide : {w.guideName}</span>
                          {w.guidePhone && (
                            <>
                              <span className="text-slate-400" aria-hidden="true">·</span>
                              <a
                                href={`tel:${w.guidePhone.replace(/\s+/g, '')}`}
                                className="font-mono text-green-800 hover:underline tabular-nums"
                              >
                                {w.guidePhone}
                              </a>
                            </>
                          )}
                        </p>
                      </div>

                      {walkRequiresGuideRegistration(w) && (
                        <p className="text-xs text-red-700 font-medium mb-3">
                          Inscription guide requise
                        </p>
                      )}
                      {w.status === 'cancelled' && (
                        <p className="text-xs text-red-700 font-medium mb-3">Marche annulée</p>
                      )}
                    </div>

                    <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
                      <div className="font-mono text-xs text-slate-700 tabular-nums">
                        <span className="font-medium text-slate-900">{w.distanceKm} km</span>
                        <span className="text-slate-400 mx-1.5" aria-hidden="true">·</span>
                        <span>Niv. {w.level || cat?.defaultLevel || 'M'}</span>
                        {w.gpxFileName && (
                          <>
                            <span className="text-slate-400 mx-1.5" aria-hidden="true">·</span>
                            <span className="text-green-800 font-medium">GPX</span>
                          </>
                        )}
                        {allowsRegAndCarpool && openCarpools > 0 && (
                          <>
                            <span className="text-slate-400 mx-1.5" aria-hidden="true">·</span>
                            <span>{openCarpools} auto{openCarpools > 1 ? 's' : ''}</span>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedWalkId(w.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                          !allowsRegAndCarpool
                            ? 'text-slate-700 bg-white border border-slate-300 hover:bg-slate-50'
                            : myReg
                              ? 'text-green-800 bg-green-50 border border-green-200 hover:bg-green-100'
                              : 'text-white bg-green-800 hover:bg-green-900'
                        }`}
                      >
                        {!allowsRegAndCarpool
                          ? 'Détails'
                          : myReg
                            ? 'Inscrit(e) · Gérer'
                            : 'Participer'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: Les 6 Allures du Mardi */}
        <section id="allures" className="bg-white border-y border-slate-200 py-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-10">
              <p className="text-xs font-medium text-green-800 mb-1">Organisation des groupes</p>
              <h2 className="font-display text-3xl font-semibold text-slate-900 tracking-tight mb-3 text-balance">
                Six rythmes pour marcher ensemble chaque mardi
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Sélectionnez une allure pour filtrer directement le calendrier des prochaines sorties autour de Bastogne.
              </p>
            </div>

            {/* Asymmetric editorial photo strip + 6 pace cards */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-8">
              <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-slate-200 min-h-[260px]">
                <SafeImage
                  src={GROUP_IMAGE}
                  alt="Groupe de marcheurs belges sur une petite route de campagne wallonne"
                  fallbackTitle="Sorties conviviales en Ardenne"
                  className="w-full h-full object-cover aspect-[4/3]"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-5">
                  <p className="text-xs text-slate-200">Esprit Croqkilo</p>
                  <p className="text-sm font-medium text-white">
                    Convivialité, grand air ardennais et encadrement par nos guides bénévoles
                  </p>
                </div>
              </div>

              <div className="lg:col-span-3 relative rounded-xl overflow-hidden border border-slate-200 min-h-[220px]">
                <SafeImage
                  src={BRIDGE_IMAGE}
                  alt="Passerelle en bois traversant un ruisseau forestier en Ardenne"
                  fallbackTitle="Sentiers forestiers"
                  className="w-full h-full object-cover aspect-[4/3]"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent p-4">
                  <p className="text-xs font-medium text-white">Vallées &amp; sous-bois</p>
                </div>
              </div>

              <div className="lg:col-span-3 relative rounded-xl overflow-hidden border border-slate-200 min-h-[220px]">
                <SafeImage
                  src={MEADOW_IMAGE}
                  alt="Prairies vallonnées et chemin rural autour de Bastogne"
                  fallbackTitle="Campagne de Bastogne"
                  className="w-full h-full object-cover aspect-[4/3]"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent p-4">
                  <p className="text-xs font-medium text-white">Villages du plateau</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {WALK_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => selectCategoryAndScroll(cat.id)}
                  className="text-left bg-slate-50 hover:bg-white border border-slate-200 hover:border-green-800/40 rounded-xl p-5 transition-colors flex flex-col justify-between group"
                >
                  <div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 mb-2 group-hover:text-green-800 transition-colors">
                      {cat.label}
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed mb-4">
                      {cat.description}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
                    <span className="text-slate-500">
                      {cat.defaultGuide ? `Référent : ${cat.defaultGuide}` : ''}
                    </span>
                    <span className="font-medium text-green-800 flex items-center gap-1">
                      Filtrer
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Section 3: Covoiturage & Annonces */}
        <section id="covoiturage" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Covoiturage */}
            <div className="lg:col-span-7 space-y-5">
              <div>
                <p className="text-xs font-medium text-green-800 mb-1">Mobilité locale</p>
                <h2 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
                  Covoiturage &amp; consignes de trajet
                </h2>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <Car className="w-5 h-5 text-green-800 mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Règle des chaussures propres
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed mt-1">
                      Lors des déplacements en covoiturage vers les villages alentours (Bras, Marvie, Martelange, Noville), il est demandé à chaque marcheur de prévoir des chaussures propres pour rentrer dans les véhicules des chauffeurs.
                    </p>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-xs font-medium text-slate-500">
                      Trajets ouverts à la réservation (marches de 09h00)
                    </p>
                    {!user && (
                      <button
                        type="button"
                        onClick={handleSignIn}
                        className="text-xs font-medium text-green-800 hover:underline"
                      >
                        Se connecter pour voir
                      </button>
                    )}
                  </div>

                  {!user ? (
                    <p className="text-sm text-slate-500">
                      Connectez-vous en tant que membre pour consulter les offres de covoiturage ou proposer des places dans votre voiture pour les marches 01 et 02.
                    </p>
                  ) : carpools.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      Aucun trajet publié pour le moment. Ouvrez une marche 01 ou 02 dans le calendrier pour proposer ou réserver un covoiturage.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                      {carpools.slice(0, 5).map((cp) => {
                        const targetWalk = walks.find((w) => w.id === cp.walkId);
                        return (
                          <div
                            key={cp.id}
                            className="p-3.5 flex items-center justify-between gap-4 hover:bg-slate-50"
                          >
                            <div>
                              <p className="text-sm font-medium text-slate-900 flex flex-wrap items-center gap-2">
                                <span>{cp.driverName}</span>
                                <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-green-900 bg-green-50 border border-green-200 rounded px-1.5 py-0.5 tabular-nums">
                                  <Clock className="w-3 h-3 text-green-700 shrink-0" aria-hidden="true" />
                                  {cp.departureTime}
                                </span>
                              </p>
                              <p className="text-xs text-slate-500 mt-0.5">
                                {cp.departureHub}
                                {targetWalk ? ` → ${targetWalk.village}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedWalkId(cp.walkId)}
                              className="px-3 py-1.5 text-xs font-medium text-green-800 bg-green-50 border border-green-200 hover:bg-green-100 rounded-lg whitespace-nowrap shrink-0"
                            >
                              {cp.seatsTotal} places · Voir
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Annonces du club */}
            <div className="lg:col-span-5 space-y-5">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-green-800 mb-1">Actualités</p>
                  <h2 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
                    Annonces du club
                  </h2>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setAdminInitialTab('announcements');
                      setShowAdminModal(true);
                    }}
                    className="text-xs font-medium text-green-800 hover:underline whitespace-nowrap shrink-0"
                  >
                    + Publier
                  </button>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
                {announcements.length === 0 ? (
                  <div className="p-6 text-sm text-slate-600 space-y-2">
                    <p className="font-medium text-slate-900">
                      Rappel : 3e et 5e mardis du mois
                    </p>
                    <p className="leading-relaxed">
                      Les 3e et 5e mardis du mois, les départs matinaux (18–20 km et 14–16 km) nécessitent une inscription préalable auprès du guide, et une seule marche est organisée l&apos;après-midi.
                    </p>
                  </div>
                ) : (
                  announcements.map((a) => (
                    <article key={a.id} className="p-5">
                      <p className="text-xs text-slate-500 mb-1">
                        {a.kind} · {a.authorName}
                      </p>
                      <h3 className="text-sm font-semibold text-slate-900 mb-1">{a.title}</h3>
                      <p className="text-sm text-slate-600 leading-relaxed">{a.body}</p>
                    </article>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Règlement des marches */}
        <section id="reglement" className="bg-slate-50 border-t border-slate-200 py-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
              <div className="max-w-2xl">
                <p className="text-xs font-medium text-green-800 mb-1 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  Charte du marcheur · ÉnéoSport Bastogne
                </p>
                <h2 className="font-display text-3xl font-semibold text-slate-900 tracking-tight mb-2">
                  Règlement des marches
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Quelques règles simples garantissent la sécurité, la convivialité et la bonne organisation de chaque sortie du mardi autour de Bastogne.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
              {WALK_REGULATIONS.map((item) => (
                <article
                  key={item.number}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col"
                >
                  <p className="font-mono text-xs font-medium text-green-800 tabular-nums mb-2">
                    Article {item.number}
                  </p>
                  <h3 className="font-display text-base font-semibold text-slate-900 mb-2">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.body}</p>
                </article>
              ))}
            </div>

            {/* Échelle des niveaux */}
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500 mb-3">
                Échelle des niveaux indiqués au programme
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                {WALK_LEVELS.map((lvl) => (
                  <div key={lvl.value} className="border-t border-slate-200 pt-2.5 sm:border-t-0 sm:pt-0 sm:border-l sm:pl-4 first:border-l-0 first:pl-0 first:border-t-0 first:pt-0">
                    <p className="font-mono text-sm font-semibold text-slate-900">{lvl.value}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{lvl.label.replace(`${lvl.value} `, '').replace(/[()]/g, '')}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Section 5: Comité & Contacts */}
        <section id="contacts" className="bg-white border-t border-slate-200 py-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-8">
              <p className="text-xs font-medium text-green-800 mb-1">Équipe bénévole</p>
              <h2 className="font-display text-3xl font-semibold text-slate-900 tracking-tight mb-2">
                Comité &amp; renseignements
              </h2>
              <p className="text-sm text-slate-600">
                Pour toute question sur les inscriptions, le programme ou l&apos;affiliation ÉnéoSport Bastogne, contactez nos responsables.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {COMMITTEE_CONTACTS.map((member) => (
                <div
                  key={member.name}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-6"
                >
                  <p className="text-xs font-medium text-green-800 mb-1">{member.role}</p>
                  <h3 className="font-display text-xl font-semibold text-slate-900">
                    {member.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 mb-4">{member.locality}</p>
                  <div className="space-y-1.5">
                    {member.phones.map((ph) => (
                      <a
                        key={ph}
                        href={`tel:${ph.replace(/\s+/g, '')}`}
                        className="flex items-center gap-2 text-sm font-mono tabular-nums text-slate-800 hover:text-green-800 transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span>{ph}</span>
                      </a>
                    ))}
                    {member.email && (
                      <a
                        href={`mailto:${member.email}`}
                        className="flex items-center gap-2 text-sm text-slate-800 hover:text-green-800 transition-colors"
                      >
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span>{member.email}</span>
                      </a>
                    )}
                  </div>
                  {member.role === 'Secrétaire' && (
                    <div className="mt-4 pt-4 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => setShowProposeModal(true)}
                        className="w-full px-3 py-2 text-xs font-medium text-green-900 bg-green-50 border border-green-200 hover:bg-green-100 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        Proposer une marche via le formulaire
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Référents */}
            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
              {REFERENTS_CONTACTS.map((ref) => (
                <div
                  key={ref.name}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-6"
                >
                  <p className="text-xs font-medium text-green-800 mb-1">{ref.role}</p>
                  <h3 className="font-display text-xl font-semibold text-slate-900">
                    {ref.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 mb-4">{ref.address}</p>
                  <div className="space-y-1.5">
                    {ref.phones.map((ph) => (
                      <a
                        key={ph}
                        href={`tel:${ph.replace(/\s+/g, '')}`}
                        className="flex items-center gap-2 text-sm font-mono tabular-nums text-slate-800 hover:text-green-800 transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span>{ph}</span>
                      </a>
                    ))}
                    {ref.email && (
                      <a
                        href={`mailto:${ref.email}`}
                        className="flex items-center gap-2 text-sm text-slate-800 hover:text-green-800 transition-colors"
                      >
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span>{ref.email}</span>
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="bg-slate-900 text-slate-300 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div>
            <span className="font-display text-base font-semibold text-white">Croqkilo</span>
            <span className="text-slate-500 mx-2" aria-hidden="true">·</span>
            <span>Bastogne &amp; ÉnéoSport</span>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <a href="#programme" className="hover:text-white transition-colors">
              Programme
            </a>
            <a href="#allures" className="hover:text-white transition-colors">
              Allures
            </a>
            <a href="#covoiturage" className="hover:text-white transition-colors">
              Covoiturage
            </a>
            <a href="#reglement" className="hover:text-white transition-colors">
              Règlement
            </a>
            <a href="#contacts" className="hover:text-white transition-colors">
              Contacts
            </a>
          </div>
        </div>
      </footer>

      {/* Modals */}
      {selectedWalk && (
        <WalkDetailModal
          walk={selectedWalk}
          user={user}
          existingRegistration={myRegByWalkId[selectedWalk.id] || null}
          carpools={carpoolsByWalkId[selectedWalk.id] || []}
          onClose={() => setSelectedWalkId(null)}
          onRequireSignIn={handleSignIn}
        />
      )}

      {showAdminModal && user && isAdmin && (
        <AdminConsoleModal
          user={user}
          isBootstrapAdmin={isBootstrapAdmin}
          walks={walks}
          proposals={walkProposals}
          announcements={announcements}
          registrations={registrations}
          initialTab={adminInitialTab}
          onClose={() => setShowAdminModal(false)}
        />
      )}

      {showProposeModal && (
        <ProposeWalkModal
          user={user}
          myProposals={myProposals}
          onClose={() => setShowProposeModal(false)}
          onRequireSignIn={handleSignIn}
        />
      )}

      {showProfileModal && user && (
        <ProfileModal
          user={user}
          isAdmin={isAdmin}
          onClose={() => setShowProfileModal(false)}
          onSignOut={handleSignOut}
        />
      )}
    </div>
  );
}
