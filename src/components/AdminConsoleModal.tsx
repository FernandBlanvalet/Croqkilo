import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Inbox,
  Megaphone,
  Plus,
  Route,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  buildDefaultBastogneProgram,
  CATEGORY_MAP,
  FIELD_LIMITS,
  PROPOSAL_STATUS_LABELS,
  WALK_CATEGORIES,
  WALK_LEVELS,
  type Announcement,
  type AnnouncementKind,
  type Organizer,
  type Registration,
  type Walk,
  type WalkCategory,
  type WalkGpx,
  type WalkLevel,
  type WalkProposal,
  type WalkStatus,
} from '../types/club';
import {
  parseWalksImportText,
  SAMPLE_CSV_TEMPLATE,
  type ParsedWalkImport,
} from '../utils/walkImporter';
import { downloadGpxFile, parseAndPrepareGpx, type ParsedGpxPayload } from '../utils/gpx';

interface AdminConsoleModalProps {
  user: User;
  isBootstrapAdmin: boolean;
  walks: Walk[];
  proposals: WalkProposal[];
  announcements: Announcement[];
  registrations: Registration[];
  initialTab?: 'walks' | 'proposals' | 'import' | 'announcements' | 'registrations' | 'organizers';
  onClose: () => void;
}

const emptyWalkForm = () => ({
  title: '',
  date: '2026-12-08',
  departureTime: '09:00',
  category: 'soutenue_matin' as WalkCategory,
  distanceKm: 19,
  level: 'D' as WalkLevel,
  village: 'Bastogne',
  meetingPoint: 'Centre Sportif de Bastogne — Rue Gustave Delperdange 1A',
  guideName: 'Jacques Pasau',
  guidePhone: '',
  requiresGuideRegistration: false,
  notes: '',
  status: 'scheduled' as WalkStatus,
  isPublished: true,
  maxParticipants: 45,
});

export function AdminConsoleModal({
  user,
  isBootstrapAdmin,
  walks,
  proposals,
  announcements,
  registrations,
  initialTab = 'walks',
  onClose,
}: AdminConsoleModalProps) {
  const [tab, setTab] = useState<
    'walks' | 'proposals' | 'import' | 'announcements' | 'registrations' | 'organizers'
  >(initialTab);

  // Walk form state
  const [editingWalkId, setEditingWalkId] = useState<string | null>(null);
  const [showWalkForm, setShowWalkForm] = useState(false);
  const [walkForm, setWalkForm] = useState(emptyWalkForm());
  const [walkError, setWalkError] = useState<string | null>(null);
  const [savingWalk, setSavingWalk] = useState(false);
  const [confirmDeleteWalkId, setConfirmDeleteWalkId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // GPX attachment state for walk form
  const [pendingGpx, setPendingGpx] = useState<ParsedGpxPayload | null>(null);
  const [existingGpxMeta, setExistingGpxMeta] = useState<{
    fileName: string;
    distanceKm: number;
    elevationGainM: number;
    pointCount: number;
  } | null>(null);
  const [removeExistingGpx, setRemoveExistingGpx] = useState(false);
  const [gpxError, setGpxError] = useState<string | null>(null);

  // Importer state
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Announcement form state
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annKind, setAnnKind] = useState<AnnouncementKind>('info');
  const [annError, setAnnError] = useState<string | null>(null);
  const [savingAnn, setSavingAnn] = useState(false);

  // Organizers state
  const [organizers, setOrganizers] = useState<Organizer[]>([]);
  const [orgName, setOrgName] = useState('');
  const [orgRole, setOrgRole] = useState('Guide / Comité');
  const [orgEmail, setOrgEmail] = useState('');
  const [orgError, setOrgError] = useState<string | null>(null);
  const [orgSuccess, setOrgSuccess] = useState<string | null>(null);
  const [savingOrg, setSavingOrg] = useState(false);
  const [confirmDeleteOrgId, setConfirmDeleteOrgId] = useState<string | null>(null);

  // Registrations filter
  const [regWalkFilter, setRegWalkFilter] = useState<string>('all');

  // Member proposals moderation state
  const [proposalNotes, setProposalNotes] = useState<Record<string, string>>({});
  const [processingProposalId, setProcessingProposalId] = useState<string | null>(null);
  const [proposalFeedback, setProposalFeedback] = useState<string | null>(null);

  const pendingProposalsCount = useMemo(
    () => proposals.filter((p) => p.status === 'pending').length,
    [proposals]
  );

  useEffect(() => {
    const orgRef = collection(db, 'organizers');
    const q = isBootstrapAdmin
      ? query(orgRef)
      : query(orgRef, where('addedByUid', '==', user.uid));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Organizer))
          .sort((a, b) => a.displayName.localeCompare(b.displayName, 'fr'));
        setOrganizers(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'organizers');
      }
    );
    return () => unsub();
  }, [isBootstrapAdmin, user.uid]);

  const parsedImport = useMemo(() => {
    if (!importText.trim()) return { walks: [], warnings: [] };
    return parseWalksImportText(importText);
  }, [importText]);

  const handleCategoryChange = (cat: WalkCategory) => {
    const meta = CATEGORY_MAP[cat];
    setWalkForm((prev) => ({
      ...prev,
      category: cat,
      departureTime: meta.defaultTime,
      distanceKm: meta.defaultDistanceKm,
      level: editingWalkId ? prev.level : meta.defaultLevel,
      guideName: prev.guideName || meta.defaultGuide,
      guidePhone: prev.guidePhone || meta.defaultGuidePhone,
      requiresGuideRegistration: cat === 'moderee_matin' ? true : prev.requiresGuideRegistration,
    }));
  };

  const openNewWalk = () => {
    setEditingWalkId(null);
    setWalkForm(emptyWalkForm());
    setWalkError(null);
    setPendingGpx(null);
    setExistingGpxMeta(null);
    setRemoveExistingGpx(false);
    setGpxError(null);
    setShowWalkForm(true);
  };

  const openEditWalk = (w: Walk) => {
    setEditingWalkId(w.id);
    setWalkForm({
      title: w.title,
      date: w.date,
      departureTime: w.departureTime,
      category: w.category,
      distanceKm: w.distanceKm,
      level: w.level || CATEGORY_MAP[w.category]?.defaultLevel || 'M',
      village: w.village,
      meetingPoint: w.meetingPoint,
      guideName: w.guideName,
      guidePhone: w.guidePhone || '',
      requiresGuideRegistration: w.requiresGuideRegistration,
      notes: w.notes,
      status: w.status,
      isPublished: w.isPublished,
      maxParticipants: w.maxParticipants,
    });
    setPendingGpx(null);
    setExistingGpxMeta(
      w.gpxFileName
        ? {
            fileName: w.gpxFileName,
            distanceKm: w.gpxDistanceKm ?? w.distanceKm,
            elevationGainM: w.gpxElevationGainM ?? 0,
            pointCount: w.gpxPointCount ?? 0,
          }
        : null
    );
    setRemoveExistingGpx(false);
    setGpxError(null);
    setWalkError(null);
    setShowWalkForm(true);
  };

  const handleGpxFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setGpxError(null);

    const reader = new FileReader();
    reader.onload = () => {
      try {
        if (typeof reader.result !== 'string') {
          throw new Error('Impossible de lire le fichier .gpx.');
        }
        const parsed = parseAndPrepareGpx(reader.result, file.name);
        setPendingGpx(parsed);
        setRemoveExistingGpx(false);
      } catch (err) {
        setGpxError(err instanceof Error ? err.message : 'Fichier .gpx invalide.');
      }
    };
    reader.onerror = () => {
      setGpxError('Erreur lors de la lecture du fichier .gpx.');
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleSubmitWalk = async (e: React.FormEvent) => {
    e.preventDefault();
    setWalkError(null);

    const title = walkForm.title.trim();
    const village = walkForm.village.trim();
    const meetingPoint = walkForm.meetingPoint.trim();
    const guideName = walkForm.guideName.trim();
    const guidePhone = walkForm.guidePhone.trim();
    const notes = walkForm.notes.trim().slice(0, FIELD_LIMITS.WALK_NOTES_MAX);

    if (title.length < FIELD_LIMITS.WALK_TITLE_MIN || title.length > FIELD_LIMITS.WALK_TITLE_MAX) {
      setWalkError('Le titre doit contenir entre 3 et 120 caractères.');
      return;
    }
    if (!FIELD_LIMITS.WALK_DATE_REGEX.test(walkForm.date)) {
      setWalkError('Format de date invalide (YYYY-MM-DD).');
      return;
    }
    if (!FIELD_LIMITS.WALK_TIME_REGEX.test(walkForm.departureTime)) {
      setWalkError('Format d’heure invalide (HH:MM).');
      return;
    }
    if (
      walkForm.distanceKm < FIELD_LIMITS.WALK_DISTANCE_MIN ||
      walkForm.distanceKm > FIELD_LIMITS.WALK_DISTANCE_MAX
    ) {
      setWalkError('La distance doit être comprise entre 1 et 40 km.');
      return;
    }
    if (
      village.length < FIELD_LIMITS.WALK_VILLAGE_MIN ||
      village.length > FIELD_LIMITS.WALK_VILLAGE_MAX
    ) {
      setWalkError('La localité doit contenir entre 2 et 80 caractères.');
      return;
    }
    if (
      meetingPoint.length < FIELD_LIMITS.WALK_MEETING_MIN ||
      meetingPoint.length > FIELD_LIMITS.WALK_MEETING_MAX
    ) {
      setWalkError('Le lieu de rendez-vous doit contenir entre 3 et 160 caractères.');
      return;
    }
    if (
      guideName.length < FIELD_LIMITS.WALK_GUIDE_MIN ||
      guideName.length > FIELD_LIMITS.WALK_GUIDE_MAX
    ) {
      setWalkError('Le nom du guide doit contenir entre 2 et 80 caractères.');
      return;
    }
    if (
      guidePhone.length > FIELD_LIMITS.WALK_GUIDE_PHONE_MAX ||
      !FIELD_LIMITS.WALK_GUIDE_PHONE_REGEX.test(guidePhone)
    ) {
      setWalkError('Le n° GSM du guide ne doit contenir que des chiffres, espaces, +, -, . ou parenthèses (30 caractères max).');
      return;
    }

    const payload: Record<string, unknown> = {
      title,
      date: walkForm.date,
      departureTime: walkForm.departureTime,
      category: walkForm.category,
      distanceKm: Number(walkForm.distanceKm),
      level: FIELD_LIMITS.WALK_LEVELS.includes(walkForm.level) ? walkForm.level : 'M',
      village,
      meetingPoint,
      guideName,
      guidePhone,
      requiresGuideRegistration: walkForm.requiresGuideRegistration,
      notes,
      status: walkForm.status,
      isPublished: walkForm.isPublished,
      maxParticipants: Math.min(FIELD_LIMITS.WALK_PARTICIPANTS_MAX, Math.max(1, Number(walkForm.maxParticipants) || 40)),
    };

    if (pendingGpx) {
      payload.gpxFileName = pendingGpx.fileName;
      payload.gpxDistanceKm = pendingGpx.distanceKm;
      payload.gpxElevationGainM = pendingGpx.elevationGainM;
      payload.gpxPointCount = pendingGpx.pointCount;
    } else if (editingWalkId && removeExistingGpx) {
      payload.gpxFileName = deleteField();
      payload.gpxDistanceKm = deleteField();
      payload.gpxElevationGainM = deleteField();
      payload.gpxPointCount = deleteField();
    }

    setSavingWalk(true);
    try {
      let targetWalkId = editingWalkId;
      if (editingWalkId) {
        await updateDoc(doc(db, 'walks', editingWalkId), {
          ...payload,
          elevationM: deleteField(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const createdRef = await addDoc(collection(db, 'walks'), {
          ...payload,
          authorUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        targetWalkId = createdRef.id;
      }

      if (targetWalkId && pendingGpx) {
        const gpxRef = doc(db, 'walkGpx', targetWalkId);
        const existingGpxSnap = await getDoc(gpxRef);
        if (existingGpxSnap.exists()) {
          await updateDoc(gpxRef, {
            fileName: pendingGpx.fileName,
            gpxContent: pendingGpx.gpxContent,
            pointCount: pendingGpx.pointCount,
            distanceKm: pendingGpx.distanceKm,
            elevationGainM: pendingGpx.elevationGainM,
            uploadedByUid: user.uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(gpxRef, {
            walkId: targetWalkId,
            fileName: pendingGpx.fileName,
            gpxContent: pendingGpx.gpxContent,
            pointCount: pendingGpx.pointCount,
            distanceKm: pendingGpx.distanceKm,
            elevationGainM: pendingGpx.elevationGainM,
            uploadedByUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } else if (editingWalkId && removeExistingGpx) {
        await deleteDoc(doc(db, 'walkGpx', editingWalkId)).catch(() => undefined);
      }

      setShowWalkForm(false);
      setEditingWalkId(null);
      setPendingGpx(null);
      setExistingGpxMeta(null);
      setRemoveExistingGpx(false);
    } catch (err) {
      handleFirestoreError(
        err,
        editingWalkId ? OperationType.UPDATE : OperationType.CREATE,
        editingWalkId ? `walks/${editingWalkId}` : 'walks'
      );
    } finally {
      setSavingWalk(false);
    }
  };

  const handleDeleteWalk = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'walks', id));
      await deleteDoc(doc(db, 'walkGpx', id)).catch(() => undefined);
      setConfirmDeleteWalkId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `walks/${id}`);
    }
  };

  const importWalkListToFirestore = async (items: ParsedWalkImport[]): Promise<number> => {
    const existingKeys = new Set(walks.map((w) => `${w.date}__${w.title.toLowerCase()}`));
    const fresh = items.filter((w) => !existingKeys.has(`${w.date}__${w.title.toLowerCase()}`));
    if (fresh.length === 0) return 0;

    // Firestore writeBatch supports up to 500 ops; chunk by 400
    for (let i = 0; i < fresh.length; i += 400) {
      const chunk = fresh.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((tpl) => {
        const ref = doc(collection(db, 'walks'));
        batch.set(ref, {
          ...tpl,
          authorUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
    return fresh.length;
  };

  const handleSeedBastogne = async () => {
    setSeeding(true);
    setImportError(null);
    setImportSuccess(null);
    try {
      const templates = buildDefaultBastogneProgram(user.uid);
      const addedCount = await importWalkListToFirestore(templates);

      if (announcements.length === 0) {
        const annRef = doc(collection(db, 'announcements'));
        await addDoc(collection(db, 'announcements'), {
          title: 'Rappel covoiturage : chaussures propres obligatoires',
          body: 'Pour le confort des chauffeurs bénévoles lors des départs depuis le Centre Sportif de Bastogne (Rue Gustave Delperdange 1A), merci de toujours emporter une paire de chaussures propres pour le retour.',
          kind: 'covoiturage',
          isPublished: true,
          authorUid: user.uid,
          authorName: user.displayName || 'Comité Croqkilo',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        void annRef;
      }

      setImportSuccess(
        addedCount > 0
          ? `${addedCount} marches du programme type Bastogne importées dans le calendrier.`
          : 'Toutes les marches du programme type sont déjà présentes dans votre calendrier.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'walks');
    } finally {
      setSeeding(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportSuccess(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
      }
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modele_marches_croqkilo.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCommitImport = async () => {
    setImportError(null);
    setImportSuccess(null);
    if (parsedImport.walks.length === 0) {
      setImportError('Aucune marche valide à importer.');
      return;
    }
    setImporting(true);
    try {
      const added = await importWalkListToFirestore(parsedImport.walks);
      if (added === 0) {
        setImportSuccess('Toutes ces marches existent déjà (même date et même titre).');
      } else {
        setImportSuccess(`${added} marche(s) importée(s) avec succès dans le calendrier.`);
        setImportText('');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'walks');
    } finally {
      setImporting(false);
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnnError(null);
    const title = annTitle.trim();
    const body = annBody.trim();
    if (
      title.length < FIELD_LIMITS.ANNOUNCEMENT_TITLE_MIN ||
      title.length > FIELD_LIMITS.ANNOUNCEMENT_TITLE_MAX
    ) {
      setAnnError('Le titre doit contenir entre 3 et 140 caractères.');
      return;
    }
    if (
      body.length < FIELD_LIMITS.ANNOUNCEMENT_BODY_MIN ||
      body.length > FIELD_LIMITS.ANNOUNCEMENT_BODY_MAX
    ) {
      setAnnError('Le message doit contenir entre 5 et 1500 caractères.');
      return;
    }

    setSavingAnn(true);
    try {
      await addDoc(collection(db, 'announcements'), {
        title,
        body,
        kind: annKind,
        isPublished: true,
        authorUid: user.uid,
        authorName: (user.displayName || 'Comité Croqkilo').slice(0, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setAnnTitle('');
      setAnnBody('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'announcements');
    } finally {
      setSavingAnn(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'announcements', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `announcements/${id}`);
    }
  };

  const handleAddOrganizer = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrgError(null);
    setOrgSuccess(null);

    const displayName = orgName.trim();
    const roleLabel = orgRole.trim();
    const email = orgEmail.trim().toLowerCase();

    if (
      displayName.length < FIELD_LIMITS.ORGANIZER_NAME_MIN ||
      displayName.length > FIELD_LIMITS.ORGANIZER_NAME_MAX
    ) {
      setOrgError('Le nom doit contenir entre 2 et 80 caractères.');
      return;
    }
    if (
      roleLabel.length < FIELD_LIMITS.ORGANIZER_ROLE_MIN ||
      roleLabel.length > FIELD_LIMITS.ORGANIZER_ROLE_MAX
    ) {
      setOrgError('La fonction doit contenir entre 2 et 60 caractères.');
      return;
    }
    if (
      email.length < FIELD_LIMITS.ORGANIZER_EMAIL_MIN ||
      email.length > FIELD_LIMITS.ORGANIZER_EMAIL_MAX ||
      !FIELD_LIMITS.ORGANIZER_EMAIL_REGEX.test(email)
    ) {
      setOrgError('Veuillez indiquer une adresse e-mail Google valide.');
      return;
    }
    if (email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
      setOrgError('Ce compte est déjà administrateur principal permanent.');
      return;
    }

    setSavingOrg(true);
    try {
      await setDoc(doc(db, 'organizers', email), {
        email,
        displayName,
        roleLabel,
        addedByUid: user.uid,
        addedByEmail: (user.email || BOOTSTRAP_ADMIN_EMAIL).toLowerCase().slice(0, FIELD_LIMITS.ORGANIZER_EMAIL_MAX),
        createdAt: serverTimestamp(),
      });
      setOrgName('');
      setOrgEmail('');
      setOrgSuccess(`${displayName} (${email}) peut désormais encoder et modifier les marches.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `organizers/${email}`);
    } finally {
      setSavingOrg(false);
    }
  };

  const handleRemoveOrganizer = async (emailId: string) => {
    setOrgError(null);
    setOrgSuccess(null);
    try {
      await deleteDoc(doc(db, 'organizers', emailId));
      setConfirmDeleteOrgId(null);
      setOrgSuccess(`L'accès organisateur pour ${emailId} a été retiré.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `organizers/${emailId}`);
    }
  };

  const handleApproveProposal = async (proposal: WalkProposal, publishNow: boolean) => {
    setProposalFeedback(null);
    setProcessingProposalId(proposal.id);
    try {
      const walkPayload: Record<string, unknown> = {
        title: proposal.title,
        date: proposal.proposedDate,
        departureTime: proposal.departureTime,
        category: proposal.category,
        distanceKm: proposal.distanceKm,
        level: proposal.level,
        village: proposal.village,
        meetingPoint: proposal.meetingPoint,
        guideName: proposal.proposerName,
        guidePhone: proposal.proposerPhone,
        requiresGuideRegistration: proposal.category === 'moderee_matin',
        notes: proposal.notes,
        status: 'scheduled',
        isPublished: publishNow,
        maxParticipants: 45,
        authorUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (proposal.gpxFileName) {
        walkPayload.gpxFileName = proposal.gpxFileName;
        if (proposal.gpxDistanceKm !== undefined) walkPayload.gpxDistanceKm = proposal.gpxDistanceKm;
        if (proposal.gpxElevationGainM !== undefined) {
          walkPayload.gpxElevationGainM = proposal.gpxElevationGainM;
        }
        if (proposal.gpxPointCount !== undefined) walkPayload.gpxPointCount = proposal.gpxPointCount;
      }

      const createdWalkRef = await addDoc(collection(db, 'walks'), walkPayload);

      if (proposal.gpxFileName) {
        const propGpxSnap = await getDoc(doc(db, 'walkProposalGpx', proposal.id));
        if (propGpxSnap.exists()) {
          const gpxData = propGpxSnap.data() as WalkGpx;
          await setDoc(doc(db, 'walkGpx', createdWalkRef.id), {
            walkId: createdWalkRef.id,
            fileName: gpxData.fileName,
            gpxContent: gpxData.gpxContent,
            pointCount: gpxData.pointCount,
            distanceKm: gpxData.distanceKm,
            elevationGainM: gpxData.elevationGainM,
            uploadedByUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const cleanNote = (proposalNotes[proposal.id] || '')
        .trim()
        .slice(0, FIELD_LIMITS.PROPOSAL_ADMIN_NOTE_MAX);

      await updateDoc(doc(db, 'walkProposals', proposal.id), {
        status: 'approved',
        adminNote:
          cleanNote ||
          (publishNow
            ? 'Proposition acceptée et publiée au calendrier.'
            : 'Proposition acceptée en brouillon.'),
        publishedWalkId: createdWalkRef.id,
        updatedAt: serverTimestamp(),
      });

      setProposalFeedback(
        publishNow
          ? `La marche « ${proposal.title} » a été créée et publiée au calendrier.`
          : `La marche « ${proposal.title} » a été ajoutée en brouillon dans l’onglet Marches.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `walkProposals/${proposal.id}`);
    } finally {
      setProcessingProposalId(null);
    }
  };

  const handleRejectProposal = async (proposal: WalkProposal) => {
    setProposalFeedback(null);
    setProcessingProposalId(proposal.id);
    try {
      const cleanNote = (proposalNotes[proposal.id] || '')
        .trim()
        .slice(0, FIELD_LIMITS.PROPOSAL_ADMIN_NOTE_MAX);
      await updateDoc(doc(db, 'walkProposals', proposal.id), {
        status: 'rejected',
        adminNote: cleanNote,
        updatedAt: serverTimestamp(),
      });
      setProposalFeedback(`La proposition « ${proposal.title} » a été marquée comme non retenue.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `walkProposals/${proposal.id}`);
    } finally {
      setProcessingProposalId(null);
    }
  };

  const handleDeleteProposal = async (proposal: WalkProposal) => {
    setProposalFeedback(null);
    setProcessingProposalId(proposal.id);
    try {
      if (proposal.gpxFileName) {
        await deleteDoc(doc(db, 'walkProposalGpx', proposal.id)).catch(() => undefined);
      }
      await deleteDoc(doc(db, 'walkProposals', proposal.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `walkProposals/${proposal.id}`);
    } finally {
      setProcessingProposalId(null);
    }
  };

  const handleDownloadProposalGpx = async (proposal: WalkProposal) => {
    try {
      const snap = await getDoc(doc(db, 'walkProposalGpx', proposal.id));
      if (snap.exists()) {
        const gpx = snap.data() as WalkGpx;
        downloadGpxFile(gpx.gpxContent, gpx.fileName);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `walkProposalGpx/${proposal.id}`);
    }
  };

  const filteredRegistrations =
    regWalkFilter === 'all'
      ? registrations
      : registrations.filter((r) => r.walkId === regWalkFilter);

  const walkTitleMap = walks.reduce<Record<string, string>>((acc, w) => {
    acc[w.id] = `${w.date} · ${w.title}`;
    return acc;
  }, {});

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-console-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2 id="admin-console-title" className="font-display text-xl font-semibold text-slate-900">
              Gestion des marches &amp; du club
            </h2>
            <p className="text-xs text-slate-500">
              Administration Croqkilo Bastogne · {walks.length} marches · {registrations.length} inscriptions
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la gestion"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('walks')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                tab === 'walks' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Marches ({walks.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('proposals')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                tab === 'proposals' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Inbox className="w-3.5 h-3.5" aria-hidden="true" />
              Propositions
              {pendingProposalsCount > 0 ? (
                <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                  {pendingProposalsCount}
                </span>
              ) : (
                <span>({proposals.length})</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('import')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                tab === 'import' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Importer
            </button>
            <button
              type="button"
              onClick={() => setTab('registrations')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                tab === 'registrations' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
              Inscriptions ({registrations.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('announcements')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                tab === 'announcements' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
              Annonces ({announcements.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('organizers')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                tab === 'organizers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Organisateurs ({organizers.length + 1})
            </button>
          </div>

          {tab === 'walks' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab('import')}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Importer CSV / Excel
              </button>
              <button
                type="button"
                onClick={openNewWalk}
                className="px-3 py-1.5 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Nouvelle marche
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {tab === 'walks' && (
            <>
              {showWalkForm && (
                <form
                  onSubmit={handleSubmitWalk}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      {editingWalkId ? 'Modifier la marche' : 'Planifier une nouvelle marche'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowWalkForm(false)}
                      className="text-xs text-slate-500 hover:text-slate-900"
                    >
                      Fermer le formulaire
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Intitulé du parcours
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.WALK_TITLE_MAX}
                        placeholder="ex. Crêtes de Foy et Bois Jacques"
                        value={walkForm.title}
                        onChange={(e) => setWalkForm({ ...walkForm, title: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Catégorie Croqkilo
                      </label>
                      <select
                        value={walkForm.category}
                        onChange={(e) => handleCategoryChange(e.target.value as WalkCategory)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {WALK_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Date (YYYY-MM-DD)
                      </label>
                      <input
                        type="date"
                        required
                        value={walkForm.date}
                        onChange={(e) => setWalkForm({ ...walkForm, date: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Heure départ
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="09:00"
                        value={walkForm.departureTime}
                        onChange={(e) => setWalkForm({ ...walkForm, departureTime: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Distance (km)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min={FIELD_LIMITS.WALK_DISTANCE_MIN}
                        max={FIELD_LIMITS.WALK_DISTANCE_MAX}
                        value={walkForm.distanceKm}
                        onChange={(e) => setWalkForm({ ...walkForm, distanceKm: Number(e.target.value) })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Niveau
                      </label>
                      <select
                        value={walkForm.level}
                        onChange={(e) => setWalkForm({ ...walkForm, level: e.target.value as WalkLevel })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                      >
                        {WALK_LEVELS.map((lvl) => (
                          <option key={lvl.value} value={lvl.value}>
                            {lvl.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Village / Localité
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.WALK_VILLAGE_MAX}
                        value={walkForm.village}
                        onChange={(e) => setWalkForm({ ...walkForm, village: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Point de rendez-vous
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.WALK_MEETING_MAX}
                        value={walkForm.meetingPoint}
                        onChange={(e) => setWalkForm({ ...walkForm, meetingPoint: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Guide responsable
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.WALK_GUIDE_MAX}
                        value={walkForm.guideName}
                        onChange={(e) => setWalkForm({ ...walkForm, guideName: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        N° GSM du guide
                      </label>
                      <input
                        type="tel"
                        placeholder="ex. 0496 78 47 21"
                        maxLength={FIELD_LIMITS.WALK_GUIDE_PHONE_MAX}
                        value={walkForm.guidePhone}
                        onChange={(e) => setWalkForm({ ...walkForm, guidePhone: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Consignes &amp; notes pratiques
                    </label>
                    <textarea
                      rows={2}
                      maxLength={FIELD_LIMITS.WALK_NOTES_MAX}
                      value={walkForm.notes}
                      onChange={(e) => setWalkForm({ ...walkForm, notes: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>

                  {/* Optional GPX Track Attachment */}
                  <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-slate-800 flex items-center gap-1.5">
                          <Route className="w-3.5 h-3.5 text-green-800" aria-hidden="true" />
                          Tracé GPS (.gpx) — optionnel
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Permet aux marcheurs de visualiser le parcours et télécharger le fichier .gpx pour leur GPS ou téléphone.
                        </p>
                      </div>
                      <label className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5">
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        {pendingGpx || (existingGpxMeta && !removeExistingGpx)
                          ? 'Remplacer le .gpx'
                          : 'Joindre un .gpx'}
                        <input
                          type="file"
                          accept=".gpx,application/gpx+xml,application/xml,text/xml"
                          onChange={handleGpxFileSelect}
                          className="sr-only"
                        />
                      </label>
                    </div>

                    {pendingGpx && (
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-xs">
                        <div className="text-green-900">
                          <span className="font-medium font-mono">{pendingGpx.fileName}</span>
                          <span className="text-green-800/80 ml-2 font-mono tabular-nums">
                            {pendingGpx.distanceKm} km · D+ {pendingGpx.elevationGainM} m · {pendingGpx.pointCount} pts
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {pendingGpx.distanceKm >= FIELD_LIMITS.WALK_DISTANCE_MIN &&
                            pendingGpx.distanceKm <= FIELD_LIMITS.WALK_DISTANCE_MAX && (
                              <button
                                type="button"
                                onClick={() =>
                                  setWalkForm((prev) => ({
                                    ...prev,
                                    distanceKm: Math.round(pendingGpx.distanceKm * 2) / 2,
                                  }))
                                }
                                className="px-2 py-1 text-[11px] font-medium text-green-800 bg-white border border-green-300 rounded hover:bg-green-100 whitespace-nowrap"
                              >
                                Appliquer distance ({pendingGpx.distanceKm} km)
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => {
                              setPendingGpx(null);
                              if (existingGpxMeta) setRemoveExistingGpx(true);
                            }}
                            className="text-[11px] font-medium text-red-700 hover:underline whitespace-nowrap"
                          >
                            Retirer
                          </button>
                        </div>
                      </div>
                    )}

                    {!pendingGpx && existingGpxMeta && !removeExistingGpx && (
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs">
                        <div className="text-slate-800">
                          <span className="font-medium font-mono">{existingGpxMeta.fileName}</span>
                          <span className="text-slate-500 ml-2 font-mono tabular-nums">
                            {existingGpxMeta.distanceKm} km
                            {existingGpxMeta.elevationGainM > 0 ? ` · D+ ${existingGpxMeta.elevationGainM} m` : ''}
                            {existingGpxMeta.pointCount > 0 ? ` · ${existingGpxMeta.pointCount} pts` : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setRemoveExistingGpx(true)}
                          className="text-[11px] font-medium text-red-700 hover:underline whitespace-nowrap"
                        >
                          Retirer le .gpx
                        </button>
                      </div>
                    )}

                    {!pendingGpx && removeExistingGpx && (
                      <div className="flex items-center justify-between gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                        <span>Le fichier .gpx sera supprimé à l&apos;enregistrement.</span>
                        <button
                          type="button"
                          onClick={() => setRemoveExistingGpx(false)}
                          className="text-[11px] font-medium underline"
                        >
                          Annuler
                        </button>
                      </div>
                    )}

                    {gpxError && (
                      <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                        {gpxError}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-6">
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={walkForm.requiresGuideRegistration}
                        onChange={(e) =>
                          setWalkForm({ ...walkForm, requiresGuideRegistration: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-slate-300 text-green-800"
                      />
                      Inscription obligatoire auprès du guide (3e/5e mardi)
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={walkForm.isPublished}
                        onChange={(e) => setWalkForm({ ...walkForm, isPublished: e.target.checked })}
                        className="h-4 w-4 rounded border-slate-300 text-green-800"
                      />
                      Publier sur le calendrier public
                    </label>
                    <select
                      value={walkForm.status}
                      onChange={(e) => setWalkForm({ ...walkForm, status: e.target.value as WalkStatus })}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="scheduled">Statut : Planifiée</option>
                      <option value="completed">Statut : Terminée</option>
                      <option value="cancelled">Statut : Annulée</option>
                    </select>
                  </div>

                  {walkError && (
                    <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {walkError}
                    </p>
                  )}

                  <div className="flex justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setShowWalkForm(false)}
                      className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg bg-white"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={savingWalk}
                      className="px-4 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg whitespace-nowrap shrink-0"
                    >
                      {savingWalk ? 'Enregistrement...' : editingWalkId ? 'Enregistrer' : 'Créer la marche'}
                    </button>
                  </div>
                </form>
              )}

              {walks.length === 0 ? (
                <div className="text-center py-10 border border-dashed border-slate-300 rounded-xl">
                  <p className="text-sm text-slate-600 mb-3">
                    Aucune marche n&apos;est encore enregistrée dans la base.
                  </p>
                  <button
                    type="button"
                    onClick={handleSeedBastogne}
                    disabled={seeding}
                    className="px-4 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg"
                  >
                    Importer le programme type Bastogne (14 marches)
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                        <th className="py-2.5 px-4">Date &amp; Heure</th>
                        <th className="py-2.5 px-4">Marche</th>
                        <th className="py-2.5 px-4 text-right">Distance</th>
                        <th className="py-2.5 px-4">Guide</th>
                        <th className="py-2.5 px-4">État</th>
                        <th className="py-2.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {walks.map((w) => (
                        <tr key={w.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                            {w.date} · {w.departureTime}
                          </td>
                          <td className="py-2.5 px-4">
                            <p className="font-medium text-slate-900">{w.title}</p>
                            <p className="text-xs text-slate-500">
                              {CATEGORY_MAP[w.category]?.label} · {w.village}
                              {w.gpxFileName && (
                                <span className="ml-2 inline-flex items-center gap-1 font-mono text-[11px] text-green-800 font-medium">
                                  · GPX
                                </span>
                              )}
                            </p>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                            <p>{w.distanceKm} km</p>
                            <p className="text-[11px] text-slate-500">
                              Niv. {w.level || CATEGORY_MAP[w.category]?.defaultLevel || 'M'}
                            </p>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-700">
                            <p>{w.guideName}</p>
                            {w.guidePhone && (
                              <p className="font-mono text-slate-500 tabular-nums mt-0.5">
                                {w.guidePhone}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-xs">
                            <span
                              className={
                                w.status === 'cancelled'
                                  ? 'text-red-700 font-medium'
                                  : w.isPublished
                                    ? 'text-green-800 font-medium'
                                    : 'text-slate-500'
                              }
                            >
                              {w.status === 'cancelled'
                                ? 'Annulée'
                                : w.status === 'completed'
                                  ? 'Terminée'
                                  : w.isPublished
                                    ? 'Publiée'
                                    : 'Brouillon'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditWalk(w)}
                                aria-label={`Modifier ${w.title}`}
                                className="p-1.5 text-slate-600 hover:text-slate-900 rounded hover:bg-slate-100"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              {confirmDeleteWalkId === w.id ? (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteWalk(w.id)}
                                  className="px-2 py-1 text-xs font-medium text-white bg-red-700 rounded"
                                >
                                  Confirmer
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteWalkId(w.id)}
                                  aria-label={`Supprimer ${w.title}`}
                                  className="p-1.5 text-slate-500 hover:text-red-700 rounded hover:bg-red-50"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {tab === 'import' && (
            <div className="space-y-6">
              {/* Quick 1-click preset Bastogne import */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Programme type Croqkilo Bastogne (14 marches)
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    Importe en 1 clic les 4 prochains mardis (Foy, Marvie, Bras, Noville, Wardin, Bizory, Sibret, Lavacherie, Martelange, Bertogne, Vaux-sur-Sûre) sans créer de doublons.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSeedBastogne}
                  disabled={seeding}
                  className="px-4 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {seeding ? 'Importation...' : 'Importer le programme Bastogne'}
                </button>
              </div>

              {/* CSV / Excel / JSON custom import */}
              <div className="border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                      <FileSpreadsheet className="w-4 h-4 text-green-800" aria-hidden="true" />
                      Importer depuis Excel, CSV ou un tableau
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Colonnes reconnues : date ; heure ; titre ; village ; distance_km ; niveau (F, M, M+, D, D+) ; guide ; gsm_guide ; lieu_rdv ; notes
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadTemplate}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      Modèle CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImportText(SAMPLE_CSV_TEMPLATE);
                        setImportError(null);
                        setImportSuccess(null);
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-green-800 bg-green-50 border border-green-200 hover:bg-green-100 rounded-lg whitespace-nowrap shrink-0"
                    >
                      Charger un exemple
                    </button>
                    <label className="px-3 py-1.5 text-xs font-medium text-white bg-slate-800 hover:bg-slate-900 rounded-lg cursor-pointer whitespace-nowrap shrink-0">
                      Choisir un fichier
                      <input
                        type="file"
                        accept=".csv,.tsv,.txt,.json"
                        onChange={handleFileUpload}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>

                <textarea
                  rows={6}
                  placeholder="Collez ici vos lignes depuis Excel, un fichier CSV (séparateur ; ou ,) ou un tableau JSON..."
                  value={importText}
                  onChange={(e) => {
                    setImportText(e.target.value);
                    setImportError(null);
                    setImportSuccess(null);
                  }}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-green-800"
                />

                {parsedImport.warnings.length > 0 && (
                  <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                    {parsedImport.warnings.map((w, idx) => (
                      <p key={idx}>{w}</p>
                    ))}
                  </div>
                )}

                {importError && (
                  <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {importError}
                  </p>
                )}

                {importSuccess && (
                  <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                    {importSuccess}
                  </p>
                )}

                {parsedImport.walks.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-slate-700">
                        Aperçu avant import ({parsedImport.walks.length} marche{parsedImport.walks.length > 1 ? 's' : ''} prête{parsedImport.walks.length > 1 ? 's' : ''})
                      </p>
                      <button
                        type="button"
                        onClick={handleCommitImport}
                        disabled={importing}
                        className="px-4 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg whitespace-nowrap shrink-0"
                      >
                        {importing
                          ? 'Import en cours...'
                          : `Valider l'import (${parsedImport.walks.length})`}
                      </button>
                    </div>

                    <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-60 overflow-y-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                            <th className="py-2 px-3">Date · Heure</th>
                            <th className="py-2 px-3">Titre</th>
                            <th className="py-2 px-3">Village</th>
                            <th className="py-2 px-3 text-right">Distance</th>
                            <th className="py-2 px-3">Allure déduite</th>
                            <th className="py-2 px-3">Guide</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {parsedImport.walks.map((pw, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                                {pw.date} · {pw.departureTime}
                              </td>
                              <td className="py-2 px-3 font-medium text-slate-900">{pw.title}</td>
                              <td className="py-2 px-3 text-slate-600">{pw.village}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                <span>{pw.distanceKm} km</span>
                                <span className="block text-[11px] text-slate-500">Niv. {pw.level}</span>
                              </td>
                              <td className="py-2 px-3 text-slate-600">
                                {CATEGORY_MAP[pw.category]?.label}
                              </td>
                              <td className="py-2 px-3 text-slate-600">
                                <span>{pw.guideName}</span>
                                {pw.guidePhone && (
                                  <span className="block font-mono text-[11px] text-slate-500 tabular-nums">
                                    {pw.guidePhone}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'registrations' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600">
                  Suivi des participants inscrits et besoins en covoiturage.
                </p>
                <select
                  value={regWalkFilter}
                  onChange={(e) => setRegWalkFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="all">Toutes les marches</option>
                  {walks.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.date} · {w.title}
                    </option>
                  ))}
                </select>
              </div>

              {filteredRegistrations.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center border border-slate-200 rounded-xl">
                  Aucune inscription enregistrée pour cette sélection.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                        <th className="py-2.5 px-4">Marcheur</th>
                        <th className="py-2.5 px-4">Sortie</th>
                        <th className="py-2.5 px-4">Transport</th>
                        <th className="py-2.5 px-4">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {filteredRegistrations.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2.5 px-4 font-medium text-slate-900">{r.participantName}</td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            {walkTitleMap[r.walkId] || r.walkId}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-700">
                            {r.carpoolMode === 'driver'
                              ? `Chauffeur (${r.seatsOffered} pl. · ${r.carpoolHub})`
                              : r.carpoolMode === 'passenger'
                                ? `Passager (${r.carpoolHub})`
                                : 'Sur place'}
                          </td>
                          <td className="py-2.5 px-4 text-xs">
                            <span className={r.status === 'confirmed' ? 'text-green-800 font-medium' : 'text-red-700'}>
                              {r.status === 'confirmed' ? 'Confirmée' : 'Annulée'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'announcements' && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateAnnouncement}
                className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Publier une annonce aux membres
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Titre</label>
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.ANNOUNCEMENT_TITLE_MAX}
                      placeholder="ex. Modification du point de départ de mardi"
                      value={annTitle}
                      onChange={(e) => setAnnTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Thème</label>
                    <select
                      value={annKind}
                      onChange={(e) => setAnnKind(e.target.value as AnnouncementKind)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="info">Information club</option>
                      <option value="programme">Programme</option>
                      <option value="covoiturage">Covoiturage</option>
                      <option value="meteo">Météo &amp; terrain</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Message</label>
                  <textarea
                    rows={3}
                    required
                    maxLength={FIELD_LIMITS.ANNOUNCEMENT_BODY_MAX}
                    value={annBody}
                    onChange={(e) => setAnnBody(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                {annError && (
                  <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {annError}
                  </p>
                )}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingAnn}
                    className="px-4 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg whitespace-nowrap shrink-0"
                  >
                    {savingAnn ? 'Publication...' : 'Publier l’annonce'}
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                {announcements.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500 text-center">
                    Aucune annonce publiée pour le moment.
                  </p>
                ) : (
                  announcements.map((a) => (
                    <div key={a.id} className="p-4 flex items-start justify-between gap-4">
                      <div>
                        <p className="text-xs text-slate-500 mb-0.5">
                          {a.kind.toUpperCase()} · {a.authorName}
                        </p>
                        <h4 className="text-sm font-semibold text-slate-900">{a.title}</h4>
                        <p className="text-sm text-slate-600 mt-1">{a.body}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteAnnouncement(a.id)}
                        aria-label={`Supprimer ${a.title}`}
                        className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'organizers' && (
            <div className="space-y-6">
              <form
                onSubmit={handleAddOrganizer}
                className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-green-800" aria-hidden="true" />
                    Autoriser un nouvel organisateur
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    Indiquez l&apos;adresse e-mail du compte Google utilisé par la personne. Dès sa connexion, elle pourra ajouter, modifier, importer ou supprimer des marches.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nom &amp; prénom
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.ORGANIZER_NAME_MAX}
                      placeholder="ex. Laura Hay"
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Fonction au club
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.ORGANIZER_ROLE_MAX}
                      placeholder="ex. Présidente / Guide"
                      value={orgRole}
                      onChange={(e) => setOrgRole(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      E-mail Google
                    </label>
                    <input
                      type="email"
                      required
                      maxLength={FIELD_LIMITS.ORGANIZER_EMAIL_MAX}
                      placeholder="prenom.nom@gmail.com"
                      value={orgEmail}
                      onChange={(e) => setOrgEmail(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                </div>

                {orgError && (
                  <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {orgError}
                  </p>
                )}
                {orgSuccess && (
                  <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                    {orgSuccess}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingOrg}
                    className="px-4 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg whitespace-nowrap shrink-0"
                  >
                    {savingOrg ? 'Enregistrement...' : 'Autoriser cet organisateur'}
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-4">Responsable</th>
                      <th className="py-2.5 px-4">Adresse e-mail Google</th>
                      <th className="py-2.5 px-4">Fonction</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    <tr className="bg-green-50/40">
                      <td className="py-3 px-4 font-medium text-slate-900">
                        Administrateur principal
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">
                        {BOOTSTRAP_ADMIN_EMAIL}
                      </td>
                      <td className="py-3 px-4 text-xs text-green-800 font-medium">
                        Accès permanent
                      </td>
                      <td className="py-3 px-4 text-right text-xs text-slate-400">
                        Protégé
                      </td>
                    </tr>
                    {organizers.map((org) => (
                      <tr key={org.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-medium text-slate-900">
                          {org.displayName}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700">
                          {org.email}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <p>{org.roleLabel}</p>
                          <p className="text-[11px] text-slate-400">
                            Ajouté par {org.addedByEmail}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {confirmDeleteOrgId === org.id ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOrgId(null)}
                                className="text-xs text-slate-500 hover:text-slate-900"
                              >
                                Annuler
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveOrganizer(org.id)}
                                className="px-2.5 py-1 text-xs font-medium text-white bg-red-700 rounded"
                              >
                                Confirmer le retrait
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOrgId(org.id)}
                              className="px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-lg"
                            >
                              Retirer
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {organizers.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-6 px-4 text-center text-xs text-slate-500">
                          Aucun autre organisateur autorisé pour le moment.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'proposals' && (
            <div className="space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Propositions de marches envoyées par les membres
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Examinez les parcours soumis par les marcheurs. En un clic, acceptez une proposition pour la publier directement au calendrier ou l’enregistrer en brouillon.
                </p>
              </div>

              {proposalFeedback && (
                <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-4 py-3">
                  {proposalFeedback}
                </p>
              )}

              {proposals.length === 0 ? (
                <div className="border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                  Aucune proposition reçue pour le moment.
                </div>
              ) : (
                <div className="space-y-4">
                  {proposals.map((p) => {
                    const cat = CATEGORY_MAP[p.category];
                    const isBusy = processingProposalId === p.id;
                    return (
                      <article
                        key={p.id}
                        className="border border-slate-200 rounded-xl p-5 bg-white space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="font-mono font-semibold text-slate-800 tabular-nums">
                                {p.proposedDate}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-semibold text-green-900 bg-green-50 border border-green-200 rounded px-1.5 py-0.5 tabular-nums">
                                {p.departureTime}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{cat?.label}</span>
                            </div>
                            <h4 className="font-display text-lg font-semibold text-slate-900 mt-1.5">
                              {p.title}
                            </h4>
                            <p className="text-xs text-slate-600 mt-1">
                              {p.village} — {p.meetingPoint} ·{' '}
                              <span className="font-mono font-medium text-slate-900">
                                {p.distanceKm} km (Niv. {p.level})
                              </span>
                            </p>
                            <p className="text-xs text-slate-600 mt-1">
                              Proposé par <span className="font-medium text-slate-900">{p.proposerName}</span> ({p.proposerEmail}
                              {p.proposerPhone ? ` · ${p.proposerPhone}` : ''})
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-xs font-medium rounded-md px-2.5 py-1 border ${
                                p.status === 'pending'
                                  ? 'text-amber-900 bg-amber-50 border-amber-200'
                                  : p.status === 'approved'
                                    ? 'text-green-800 bg-green-50 border-green-200'
                                    : 'text-slate-700 bg-slate-100 border-slate-200'
                              }`}
                            >
                              {PROPOSAL_STATUS_LABELS[p.status]}
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteProposal(p)}
                              title="Supprimer cette proposition"
                              className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {p.notes && (
                          <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 leading-relaxed">
                            {p.notes}
                          </p>
                        )}

                        {p.gpxFileName && (
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-green-50/70 border border-green-200 rounded-lg px-3.5 py-2">
                            <span className="text-xs font-mono text-green-900 flex items-center gap-1.5">
                              <Route className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              {p.gpxFileName}
                              {p.gpxDistanceKm !== undefined ? ` · ${p.gpxDistanceKm} km` : ''}
                              {p.gpxElevationGainM !== undefined ? ` · D+ ${p.gpxElevationGainM} m` : ''}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDownloadProposalGpx(p)}
                              className="text-xs font-medium text-green-800 hover:underline inline-flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              Télécharger (.gpx)
                            </button>
                          </div>
                        )}

                        {p.status === 'pending' ? (
                          <div className="pt-3 border-t border-slate-200 space-y-3">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                Mot / remarque pour le proposant (optionnel)
                              </label>
                              <input
                                type="text"
                                maxLength={FIELD_LIMITS.PROPOSAL_ADMIN_NOTE_MAX}
                                placeholder="ex. Merci ! Inscrite au programme de décembre."
                                value={proposalNotes[p.id] || ''}
                                onChange={(e) =>
                                  setProposalNotes((prev) => ({
                                    ...prev,
                                    [p.id]: e.target.value,
                                  }))
                                }
                                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                              />
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleApproveProposal(p, true)}
                                className="px-3.5 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Accepter et publier au calendrier
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleApproveProposal(p, false)}
                                className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg whitespace-nowrap"
                              >
                                Accepter en brouillon
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRejectProposal(p)}
                                className="px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                Ne pas retenir
                              </button>
                            </div>
                          </div>
                        ) : (
                          p.adminNote && (
                            <p className="text-xs text-slate-600 pt-2 border-t border-slate-100">
                              <span className="font-medium text-slate-800">Note du secrétariat : </span>
                              {p.adminNote}
                            </p>
                          )
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
