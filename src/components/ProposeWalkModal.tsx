import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Mail,
  Route,
  Send,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CATEGORY_MAP,
  FIELD_LIMITS,
  PROPOSAL_STATUS_LABELS,
  WALK_CATEGORIES,
  WALK_LEVELS,
  type WalkCategory,
  type WalkLevel,
  type WalkProposal,
} from '../types/club';
import { parseAndPrepareGpx, type ParsedGpxPayload } from '../utils/gpx';

interface ProposeWalkModalProps {
  user: User | null;
  myProposals: WalkProposal[];
  onClose: () => void;
  onRequireSignIn: () => void;
}

function getNextTuesdayDate(): string {
  const now = new Date();
  const day = now.getDay(); // 0 = Sun, 2 = Tue
  const daysUntilTue = (2 - day + 7) % 7 || 7;
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysUntilTue);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function ProposeWalkModal({
  user,
  myProposals,
  onClose,
  onRequireSignIn,
}: ProposeWalkModalProps) {
  const [view, setView] = useState<'form' | 'list'>('form');

  const [proposerName, setProposerName] = useState(user?.displayName || '');
  const [proposerPhone, setProposerPhone] = useState('');

  useEffect(() => {
    if (user?.displayName && !proposerName) {
      setProposerName(user.displayName);
    }
  }, [user?.displayName, proposerName]);
  const [title, setTitle] = useState('');
  const [proposedDate, setProposedDate] = useState(getNextTuesdayDate());
  const [category, setCategory] = useState<WalkCategory>('moderee_aprem');
  const [departureTime, setDepartureTime] = useState('13:30');
  const [distanceKm, setDistanceKm] = useState<number>(9);
  const [level, setLevel] = useState<WalkLevel>('M');
  const [village, setVillage] = useState('');
  const [meetingPoint, setMeetingPoint] = useState('');
  const [notes, setNotes] = useState('');

  const [pendingGpx, setPendingGpx] = useState<ParsedGpxPayload | null>(null);
  const [gpxError, setGpxError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleCategoryChange = (nextCat: WalkCategory) => {
    setCategory(nextCat);
    const meta = CATEGORY_MAP[nextCat];
    if (meta) {
      setDepartureTime(meta.defaultTime);
      setDistanceKm(meta.defaultDistanceKm);
      setLevel(meta.defaultLevel);
    }
  };

  const handleGpxFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setGpxError(null);
    if (!file) return;
    try {
      const rawXml = await file.text();
      const payload = parseAndPrepareGpx(rawXml, file.name);
      setPendingGpx(payload);
      if (payload.distanceKm >= 1 && payload.distanceKm <= 40) {
        setDistanceKm(payload.distanceKm);
      }
    } catch (err) {
      setGpxError(
        err instanceof Error ? err.message : 'Impossible de lire ce fichier .gpx.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!user) {
      onRequireSignIn();
      return;
    }

    const cleanName = proposerName.trim();
    const cleanPhone = proposerPhone.trim();
    const cleanTitle = title.trim();
    const cleanVillage = village.trim();
    const cleanMeeting = meetingPoint.trim();
    const cleanNotes = notes.trim().slice(0, FIELD_LIMITS.WALK_NOTES_MAX);
    const cleanEmail = (user.email || 'membre@croqkilo.be')
      .trim()
      .slice(0, FIELD_LIMITS.ORGANIZER_EMAIL_MAX);

    if (
      cleanName.length < FIELD_LIMITS.PARTICIPANT_NAME_MIN ||
      cleanName.length > FIELD_LIMITS.PARTICIPANT_NAME_MAX
    ) {
      setFormError('Votre nom doit contenir entre 2 et 80 caractères.');
      return;
    }
    if (
      cleanPhone.length > FIELD_LIMITS.WALK_GUIDE_PHONE_MAX ||
      !FIELD_LIMITS.WALK_GUIDE_PHONE_REGEX.test(cleanPhone)
    ) {
      setFormError(
        'Le n° GSM ne doit contenir que des chiffres, espaces, +, -, . ou parenthèses (30 caractères max).'
      );
      return;
    }
    if (
      cleanTitle.length < FIELD_LIMITS.WALK_TITLE_MIN ||
      cleanTitle.length > FIELD_LIMITS.WALK_TITLE_MAX
    ) {
      setFormError('Le titre de la marche doit contenir entre 3 et 120 caractères.');
      return;
    }
    if (!FIELD_LIMITS.WALK_DATE_REGEX.test(proposedDate)) {
      setFormError('La date souhaitée doit être au format AAAA-MM-JJ.');
      return;
    }
    if (!FIELD_LIMITS.WALK_TIME_REGEX.test(departureTime)) {
      setFormError('L’heure de départ doit être au format HH:MM (ex. 09:00 ou 13:30).');
      return;
    }
    const numDist = Number(distanceKm);
    if (
      Number.isNaN(numDist) ||
      numDist < FIELD_LIMITS.WALK_DISTANCE_MIN ||
      numDist > FIELD_LIMITS.WALK_DISTANCE_MAX
    ) {
      setFormError('La distance doit être comprise entre 1 et 40 km.');
      return;
    }
    if (
      cleanVillage.length < FIELD_LIMITS.WALK_VILLAGE_MIN ||
      cleanVillage.length > FIELD_LIMITS.WALK_VILLAGE_MAX
    ) {
      setFormError('La localité doit contenir entre 2 et 80 caractères.');
      return;
    }
    if (
      cleanMeeting.length < FIELD_LIMITS.WALK_MEETING_MIN ||
      cleanMeeting.length > FIELD_LIMITS.WALK_MEETING_MAX
    ) {
      setFormError('Le lieu de rendez-vous doit contenir entre 3 et 160 caractères.');
      return;
    }

    const payload: Record<string, unknown> = {
      title: cleanTitle,
      proposedDate,
      departureTime,
      category,
      distanceKm: numDist,
      level: FIELD_LIMITS.WALK_LEVELS.includes(level) ? level : 'M',
      village: cleanVillage,
      meetingPoint: cleanMeeting,
      notes: cleanNotes,
      proposerUid: user.uid,
      proposerName: cleanName,
      proposerEmail: cleanEmail,
      proposerPhone: cleanPhone,
      status: 'pending',
      adminNote: '',
      publishedWalkId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (pendingGpx) {
      payload.gpxFileName = pendingGpx.fileName;
      payload.gpxDistanceKm = pendingGpx.distanceKm;
      payload.gpxElevationGainM = pendingGpx.elevationGainM;
      payload.gpxPointCount = pendingGpx.pointCount;
    }

    setSubmitting(true);
    try {
      const createdRef = await addDoc(collection(db, 'walkProposals'), payload);
      if (pendingGpx) {
        await setDoc(doc(db, 'walkProposalGpx', createdRef.id), {
          walkId: createdRef.id,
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

      setTitle('');
      setVillage('');
      setMeetingPoint('');
      setNotes('');
      setPendingGpx(null);
      setGpxError(null);
      setFormSuccess(
        'Votre proposition de marche a bien été transmise à la secrétaire (Denise Gaspard) pour validation.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'walkProposals');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdrawProposal = async (proposal: WalkProposal) => {
    if (!user || proposal.status !== 'pending') return;
    setDeletingId(proposal.id);
    try {
      if (proposal.gpxFileName) {
        await deleteDoc(doc(db, 'walkProposalGpx', proposal.id)).catch(() => undefined);
      }
      await deleteDoc(doc(db, 'walkProposals', proposal.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `walkProposals/${proposal.id}`);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="propose-walk-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2
              id="propose-walk-modal-title"
              className="font-display text-xl font-semibold text-slate-900"
            >
              Proposer une marche à la secrétaire
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Soumettez une idée de parcours à Denise Gaspard pour examen et mise au calendrier du mardi.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le formulaire de proposition"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {!user ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 space-y-4">
              <p className="text-sm text-slate-700 leading-relaxed">
                Connectez-vous avec votre compte Google membre pour envoyer votre proposition directement dans l’espace de la secrétaire (avec fichier <span className="font-mono text-xs">.gpx</span> optionnel) et suivre son statut de validation.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onRequireSignIn}
                  className="px-4 py-2 text-sm font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Connexion membre (Google)
                </button>
                <a
                  href="mailto:dengaspard@gmail.com?subject=Proposition%20de%20marche%20Croqkilo%20Bastogne"
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <Mail className="w-4 h-4 text-green-800" aria-hidden="true" />
                  Écrire par e-mail à Denise Gaspard
                </a>
              </div>
            </div>
          ) : (
            <>
              {myProposals.length > 0 && (
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                  <button
                    type="button"
                    onClick={() => setView('form')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      view === 'form'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Nouvelle proposition
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('list')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      view === 'list'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Mes propositions ({myProposals.length})
                  </button>
                </div>
              )}

              {view === 'list' ? (
                <div className="space-y-3">
                  {myProposals.map((p) => {
                    const cat = CATEGORY_MAP[p.category];
                    return (
                      <div
                        key={p.id}
                        className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="font-mono tabular-nums">{p.proposedDate}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums font-semibold text-slate-700">
                                {p.departureTime}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{cat?.label}</span>
                            </div>
                            <h3 className="font-display text-base font-semibold text-slate-900 mt-1">
                              {p.title}
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              {p.village} — {p.meetingPoint} · {p.distanceKm} km (Niv. {p.level})
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {p.status === 'pending' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1">
                                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                {PROPOSAL_STATUS_LABELS[p.status]}
                              </span>
                            ) : p.status === 'approved' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-green-800 bg-green-50 border border-green-200 rounded-md px-2.5 py-1">
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                {PROPOSAL_STATUS_LABELS[p.status]}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 bg-slate-200/70 border border-slate-300 rounded-md px-2.5 py-1">
                                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                {PROPOSAL_STATUS_LABELS[p.status]}
                              </span>
                            )}

                            {p.status === 'pending' && (
                              <button
                                type="button"
                                disabled={deletingId === p.id}
                                onClick={() => handleWithdrawProposal(p)}
                                title="Retirer ma proposition"
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        {p.gpxFileName && (
                          <p className="text-xs font-mono text-green-800 flex items-center gap-1.5">
                            <Route className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            Tracé GPX joint : {p.gpxFileName}
                          </p>
                        )}

                        {p.adminNote && (
                          <p className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2">
                            <span className="font-medium text-slate-900">Réponse du secrétariat : </span>
                            {p.adminNote}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
                    <div>
                      <label htmlFor="prop-name" className="block text-xs font-medium text-slate-700 mb-1">
                        Votre nom (guide ou proposant) *
                      </label>
                      <input
                        id="prop-name"
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.PARTICIPANT_NAME_MAX}
                        value={proposerName}
                        onChange={(e) => setProposerName(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="prop-phone" className="block text-xs font-medium text-slate-700 mb-1">
                        Votre n° GSM (pour vous joindre)
                      </label>
                      <input
                        id="prop-phone"
                        type="tel"
                        placeholder="0496 ..."
                        maxLength={FIELD_LIMITS.WALK_GUIDE_PHONE_MAX}
                        value={proposerPhone}
                        onChange={(e) => setProposerPhone(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label htmlFor="prop-title" className="block text-xs font-medium text-slate-700 mb-1">
                        Titre / nom du parcours proposé *
                      </label>
                      <input
                        id="prop-title"
                        type="text"
                        required
                        placeholder="ex. Boucle de la vallée de la Sûre à Martelange"
                        maxLength={FIELD_LIMITS.WALK_TITLE_MAX}
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>

                    <div>
                      <label htmlFor="prop-cat" className="block text-xs font-medium text-slate-700 mb-1">
                        Catégorie Croqkilo *
                      </label>
                      <select
                        id="prop-cat"
                        value={category}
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

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="prop-date" className="block text-xs font-medium text-slate-700 mb-1">
                          Mardi souhaité *
                        </label>
                        <input
                          id="prop-date"
                          type="date"
                          required
                          value={proposedDate}
                          onChange={(e) => setProposedDate(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="prop-time" className="block text-xs font-medium text-slate-700 mb-1">
                          Heure départ *
                        </label>
                        <input
                          id="prop-time"
                          type="text"
                          required
                          placeholder="09:00"
                          value={departureTime}
                          onChange={(e) => setDepartureTime(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="prop-dist" className="block text-xs font-medium text-slate-700 mb-1">
                          Distance (km) *
                        </label>
                        <input
                          id="prop-dist"
                          type="number"
                          step="0.5"
                          min={FIELD_LIMITS.WALK_DISTANCE_MIN}
                          max={FIELD_LIMITS.WALK_DISTANCE_MAX}
                          required
                          value={distanceKm}
                          onChange={(e) => setDistanceKm(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="prop-level" className="block text-xs font-medium text-slate-700 mb-1">
                          Niveau *
                        </label>
                        <select
                          id="prop-level"
                          value={level}
                          onChange={(e) => setLevel(e.target.value as WalkLevel)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          {WALK_LEVELS.map((lvl) => (
                            <option key={lvl.value} value={lvl.value}>
                              {lvl.shortLabel}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="prop-village" className="block text-xs font-medium text-slate-700 mb-1">
                        Localité / Village *
                      </label>
                      <input
                        id="prop-village"
                        type="text"
                        required
                        placeholder="ex. Wardin, Sibret, Noville..."
                        maxLength={FIELD_LIMITS.WALK_VILLAGE_MAX}
                        value={village}
                        onChange={(e) => setVillage(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="prop-meeting" className="block text-xs font-medium text-slate-700 mb-1">
                        Lieu de rendez-vous / parking proposé *
                      </label>
                      <input
                        id="prop-meeting"
                        type="text"
                        required
                        placeholder="ex. Parking de l'église de Wardin (covoiturage Bastogne 08h45)"
                        maxLength={FIELD_LIMITS.WALK_MEETING_MAX}
                        value={meetingPoint}
                        onChange={(e) => setMeetingPoint(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>

                    {/* Optional GPX upload */}
                    <div className="sm:col-span-2 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium text-slate-800 flex items-center gap-1.5">
                            <Route className="w-3.5 h-3.5 text-green-800" aria-hidden="true" />
                            Joindre un tracé GPS (.gpx) — optionnel
                          </p>
                          <p className="text-[11px] text-slate-500">
                            La distance est recalculée automatiquement si un fichier GPX est joint.
                          </p>
                        </div>
                        <label className="cursor-pointer px-3 py-1.5 text-xs font-medium text-green-800 bg-white border border-green-300 hover:bg-green-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap">
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{pendingGpx ? 'Remplacer .gpx' : 'Choisir un .gpx'}</span>
                          <input
                            type="file"
                            accept=".gpx,application/gpx+xml,text/xml"
                            onChange={handleGpxFileChange}
                            className="sr-only"
                          />
                        </label>
                      </div>

                      {pendingGpx && (
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-green-200 rounded-md px-3 py-2 text-xs">
                          <span className="font-mono text-green-900">
                            {pendingGpx.fileName} · {pendingGpx.distanceKm} km · D+ {pendingGpx.elevationGainM} m ({pendingGpx.pointCount} pts)
                          </span>
                          <button
                            type="button"
                            onClick={() => setPendingGpx(null)}
                            className="text-red-700 hover:underline font-medium"
                          >
                            Retirer
                          </button>
                        </div>
                      )}

                      {gpxError && <p className="text-xs text-red-700">{gpxError}</p>}
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="prop-notes" className="block text-xs font-medium text-slate-700 mb-1">
                        Précisions pour la secrétaire (état des chemins, reconnaissance, remarques)
                      </label>
                      <textarea
                        id="prop-notes"
                        rows={3}
                        maxLength={FIELD_LIMITS.WALK_NOTES_MAX}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="ex. Parcours déjà reconnu, sentiers forestiers secs, parking pour 15 voitures..."
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>

                  {formError && (
                    <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {formError}
                    </p>
                  )}

                  {formSuccess && (
                    <div className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                      <span>{formSuccess}</span>
                      {myProposals.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setView('list')}
                          className="text-xs font-semibold underline hover:no-underline"
                        >
                          Voir mes propositions
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                    >
                      Fermer
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 text-sm font-medium text-white bg-green-800 hover:bg-green-900 disabled:opacity-50 rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                      {submitting ? 'Envoi en cours...' : 'Envoyer à la secrétaire'}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
