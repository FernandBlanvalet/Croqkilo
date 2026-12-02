import React, { useEffect, useState } from 'react';
import { Car, Check, Clock, Download, MapPin, Mountain, Navigation, Phone, Route, UserCheck, Users, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CATEGORY_MAP,
  FIELD_LIMITS,
  WALK_LEVEL_LABELS,
  walkRequiresGuideRegistration,
  walkSupportsRegistrationAndCarpool,
  type Carpool,
  type CarpoolMode,
  type CarpoolPassenger,
  type Registration,
  type Walk,
  type WalkGpx,
} from '../types/club';
import {
  buildDetailedGpxAnalysis,
  downloadGpxFile,
  type GpxDetailedAnalysis,
} from '../utils/gpx';
import { GpxDetailedPreview } from './GpxDetailedPreview';

interface WalkDetailModalProps {
  walk: Walk;
  user: User | null;
  existingRegistration: Registration | null;
  carpools: Carpool[];
  onClose: () => void;
  onRequireSignIn: () => void;
}

function formatFrenchDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('fr-BE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function WalkDetailModal({
  walk,
  user,
  existingRegistration,
  carpools,
  onClose,
  onRequireSignIn,
}: WalkDetailModalProps) {
  const category = CATEGORY_MAP[walk.category];
  const allowsRegistrationAndCarpool = walkSupportsRegistrationAndCarpool(walk);
  const [participantName, setParticipantName] = useState(
    existingRegistration?.participantName || user?.displayName || ''
  );
  const [carpoolMode, setCarpoolMode] = useState<CarpoolMode>(
    existingRegistration?.carpoolMode || 'direct'
  );
  const [carpoolHub, setCarpoolHub] = useState(
    existingRegistration?.carpoolHub || 'Centre Sportif de Bastogne'
  );
  const [seatsOffered, setSeatsOffered] = useState<number>(
    existingRegistration?.seatsOffered ?? 3
  );
  const [savingReg, setSavingReg] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);

  // Carpool creation state
  const [showOfferForm, setShowOfferForm] = useState(false);
  const [offerHub, setOfferHub] = useState('Centre Sportif de Bastogne (Porte de Trèves)');
  const [offerTime, setOfferTime] = useState(walk.departureTime);
  const [offerSeats, setOfferSeats] = useState(3);
  const [savingCarpool, setSavingCarpool] = useState(false);
  const [carpoolError, setCarpoolError] = useState<string | null>(null);

  // Passengers per carpool (for user's own reservations or carpools they drive)
  const [passengersByCarpool, setPassengersByCarpool] = useState<Record<string, CarpoolPassenger[]>>({});

  // GPX track state
  const [gpxData, setGpxData] = useState<WalkGpx | null>(null);
  const [gpxPreview, setGpxPreview] = useState<GpxDetailedAnalysis | null>(null);
  const [gpxLoading, setGpxLoading] = useState(false);

  useEffect(() => {
    let active = true;
    if (!walk.gpxFileName) {
      setGpxData(null);
      setGpxPreview(null);
      setGpxLoading(false);
      return;
    }

    setGpxLoading(true);
    getDoc(doc(db, 'walkGpx', walk.id))
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          const data = snap.data() as WalkGpx;
          setGpxData(data);
          setGpxPreview(buildDetailedGpxAnalysis(data.gpxContent));
        } else {
          setGpxData(null);
          setGpxPreview(null);
        }
      })
      .catch((err) => {
        if (!active) return;
        handleFirestoreError(err, OperationType.GET, `walkGpx/${walk.id}`);
      })
      .finally(() => {
        if (active) setGpxLoading(false);
      });

    return () => {
      active = false;
    };
  }, [walk.id, walk.gpxFileName]);

  useEffect(() => {
    if (existingRegistration) {
      setParticipantName(existingRegistration.participantName);
      setCarpoolMode(existingRegistration.carpoolMode);
      setCarpoolHub(existingRegistration.carpoolHub);
      setSeatsOffered(existingRegistration.seatsOffered);
    } else if (user?.displayName && !participantName) {
      setParticipantName(user.displayName);
    }
  }, [existingRegistration, user]);

  useEffect(() => {
    if (!allowsRegistrationAndCarpool || !user || carpools.length === 0) {
      setPassengersByCarpool({});
      return;
    }

    const unsubs: (() => void)[] = [];
    for (const cp of carpools) {
      const pPath = `carpools/${cp.id}/passengers`;
      const q =
        cp.driverUid === user.uid
          ? query(collection(db, pPath), where('driverUid', '==', user.uid))
          : query(collection(db, pPath), where('userId', '==', user.uid));

      const unsub = onSnapshot(
        q,
        (snap) => {
          const items = snap.docs.map((d) => ({ id: d.id, ...d.data() } as CarpoolPassenger));
          setPassengersByCarpool((prev) => ({ ...prev, [cp.id]: items }));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, pPath);
        }
      );
      unsubs.push(unsub);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [allowsRegistrationAndCarpool, user, carpools]);

  const handleSaveRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    setRegSuccess(null);

    if (!user) {
      onRequireSignIn();
      return;
    }

    const trimmedName = participantName.trim();
    if (
      trimmedName.length < FIELD_LIMITS.PARTICIPANT_NAME_MIN ||
      trimmedName.length > FIELD_LIMITS.PARTICIPANT_NAME_MAX
    ) {
      setRegError('Veuillez indiquer un nom valide (2 à 80 caractères).');
      return;
    }

    const sanitizedHub = carpoolHub.trim().slice(0, FIELD_LIMITS.CARPOOL_HUB_MAX);
    const sanitizedSeats =
      carpoolMode === 'driver'
        ? Math.min(FIELD_LIMITS.CARPOOL_SEATS_MAX, Math.max(1, Number(seatsOffered) || 1))
        : 0;

    const regId = `${walk.id}_${user.uid}`;
    const regPath = `registrations/${regId}`;

    setSavingReg(true);
    try {
      if (existingRegistration && existingRegistration.status !== 'cancelled') {
        await updateDoc(doc(db, 'registrations', regId), {
          participantName: trimmedName,
          carpoolMode,
          carpoolHub: sanitizedHub,
          seatsOffered: sanitizedSeats,
          cleanShoesConfirmed: existingRegistration.cleanShoesConfirmed ?? true,
          status: 'confirmed',
          updatedAt: serverTimestamp(),
        });
        setRegSuccess('Votre inscription a été mise à jour.');
      } else {
        await setDoc(doc(db, 'registrations', regId), {
          walkId: walk.id,
          userId: user.uid,
          participantName: trimmedName,
          carpoolMode,
          carpoolHub: sanitizedHub,
          seatsOffered: sanitizedSeats,
          cleanShoesConfirmed: true,
          status: 'confirmed',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setRegSuccess('Inscription confirmée pour cette marche.');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, regPath);
    } finally {
      setSavingReg(false);
    }
  };

  const handleCancelRegistration = async () => {
    if (!user || !existingRegistration) return;
    const regId = `${walk.id}_${user.uid}`;
    setSavingReg(true);
    setRegError(null);
    setRegSuccess(null);
    try {
      await deleteDoc(doc(db, 'registrations', regId));
      setRegSuccess('Votre inscription a été annulée.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `registrations/${regId}`);
    } finally {
      setSavingReg(false);
    }
  };

  const handleCreateCarpool = async (e: React.FormEvent) => {
    e.preventDefault();
    setCarpoolError(null);
    if (!user) {
      onRequireSignIn();
      return;
    }

    const trimmedHub = offerHub.trim();
    if (
      trimmedHub.length < FIELD_LIMITS.CARPOOL_HUB_MIN ||
      trimmedHub.length > FIELD_LIMITS.CARPOOL_HUB_MAX
    ) {
      setCarpoolError('Indiquez un point de rendez-vous valide.');
      return;
    }
    if (!FIELD_LIMITS.WALK_TIME_REGEX.test(offerTime)) {
      setCarpoolError('Format d’heure attendu : HH:MM (ex. 08:40).');
      return;
    }

    const seats = Math.min(FIELD_LIMITS.CARPOOL_SEATS_MAX, Math.max(1, Number(offerSeats) || 1));
    const carpoolId = `${walk.id}_drv_${user.uid}`;
    const driverName = (user.displayName || participantName || 'Chauffeur Croqkilo')
      .trim()
      .slice(0, FIELD_LIMITS.PARTICIPANT_NAME_MAX);

    setSavingCarpool(true);
    try {
      await setDoc(doc(db, 'carpools', carpoolId), {
        walkId: walk.id,
        driverUid: user.uid,
        driverName: driverName.length >= 2 ? driverName : 'Chauffeur',
        departureHub: trimmedHub,
        departureTime: offerTime,
        seatsTotal: seats,
        isOpen: true,
        cleanShoesRequired: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setShowOfferForm(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `carpools/${carpoolId}`);
    } finally {
      setSavingCarpool(false);
    }
  };

  const handleJoinCarpool = async (cp: Carpool) => {
    if (!user) {
      onRequireSignIn();
      return;
    }
    setCarpoolError(null);
    const passengerPath = `carpools/${cp.id}/passengers/${user.uid}`;
    const pName = (user.displayName || participantName || 'Marcheur')
      .trim()
      .slice(0, FIELD_LIMITS.PARTICIPANT_NAME_MAX);

    try {
      await setDoc(doc(db, 'carpools', cp.id, 'passengers', user.uid), {
        carpoolId: cp.id,
        walkId: walk.id,
        driverUid: cp.driverUid,
        userId: user.uid,
        passengerName: pName.length >= 2 ? pName : 'Marcheur',
        cleanShoesConfirmed: true,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, passengerPath);
    }
  };

  const handleLeaveCarpool = async (cpId: string) => {
    if (!user) return;
    const passengerPath = `carpools/${cpId}/passengers/${user.uid}`;
    try {
      await deleteDoc(doc(db, 'carpools', cpId, 'passengers', user.uid));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, passengerPath);
    }
  };

  const handleDeleteCarpool = async (cpId: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'carpools', cpId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `carpools/${cpId}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="walk-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 p-6 border-b border-slate-200 sticky top-0 bg-white z-10">
          <div>
            <div className="text-xs font-medium text-slate-500 flex flex-wrap items-center gap-2 mb-1.5">
              <span>{category.label}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{formatFrenchDate(walk.date)}</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-green-900 bg-green-50 border border-green-200 rounded-md px-2 py-0.5 tabular-nums">
                <Clock className="w-3.5 h-3.5 text-green-700 shrink-0" aria-hidden="true" />
                <span>Départ {walk.departureTime}</span>
              </span>
            </div>
            <h2
              id="walk-modal-title"
              className="font-display text-2xl font-semibold text-slate-900 text-balance"
            >
              {walk.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les détails de la marche"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-8">
          {/* Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-6 border-b border-slate-200">
            <div>
              <p className="text-xs text-slate-500 mb-1">Distance</p>
              <p className="font-mono text-lg font-medium text-slate-900 tabular-nums">
                {walk.distanceKm} km
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Niveau</p>
              <p className="font-mono text-base font-medium text-slate-900 tabular-nums flex items-center gap-1.5">
                <Mountain className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                {WALK_LEVEL_LABELS[walk.level || category?.defaultLevel || 'M']}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Localité</p>
              <p className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-green-800 shrink-0" aria-hidden="true" />
                {walk.village}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Guide référent</p>
              <p className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                {walk.guideName}
              </p>
              {walk.guidePhone && (
                <a
                  href={`tel:${walk.guidePhone.replace(/\s+/g, '')}`}
                  className="text-xs font-mono tabular-nums text-green-800 hover:underline inline-flex items-center gap-1 mt-1"
                >
                  <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{walk.guidePhone}</span>
                </a>
              )}
            </div>
          </div>

          {/* Meeting Point & Notes */}
          <div className="space-y-3">
            <div className="flex items-start gap-3">
              <Navigation className="w-4 h-4 text-green-800 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <p className="text-xs font-medium text-slate-500">
                  Lieu de rendez-vous ·{' '}
                  <span className="font-mono font-semibold text-green-900 tabular-nums">
                    Départ à {walk.departureTime}
                  </span>
                </p>
                <p className="text-sm text-slate-900 font-medium">{walk.meetingPoint}</p>
              </div>
            </div>
            {walkRequiresGuideRegistration(walk) && (
              <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-4 py-3 font-medium">
                Inscription guide requise : l’inscription préalable auprès du guide ({walk.guideName}
                {walk.guidePhone ? ` · ${walk.guidePhone}` : ''}) est obligatoire.
              </p>
            )}
            {walk.status === 'cancelled' && (
              <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
                Marche annulée : vérifiez les annonces du club ou contactez le guide.
              </p>
            )}
            {walk.notes && (
              <p className="text-sm text-slate-600 leading-relaxed">{walk.notes}</p>
            )}
          </div>

          {/* Optional GPX Track Preview & Download */}
          {walk.gpxFileName && (
            <section aria-labelledby="walk-gpx-heading" className="pt-6 border-t border-slate-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3
                    id="walk-gpx-heading"
                    className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2"
                  >
                    <Route className="w-5 h-5 text-green-800" aria-hidden="true" />
                    Tracé GPS (.gpx)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                    {walk.gpxFileName}
                    {(gpxData?.distanceKm ?? walk.gpxDistanceKm) !== undefined
                      ? ` · ${gpxData?.distanceKm ?? walk.gpxDistanceKm} km`
                      : ''}
                    {(gpxData?.elevationGainM ?? walk.gpxElevationGainM ?? 0) > 0
                      ? ` · D+ ${gpxData?.elevationGainM ?? walk.gpxElevationGainM} m`
                      : ''}
                    {(gpxData?.pointCount ?? walk.gpxPointCount ?? 0) > 0
                      ? ` · ${gpxData?.pointCount ?? walk.gpxPointCount} pts`
                      : ''}
                  </p>
                </div>

                {gpxData && (
                  <button
                    type="button"
                    onClick={() => downloadGpxFile(gpxData.gpxContent, gpxData.fileName)}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Télécharger (.gpx)
                  </button>
                )}
              </div>

              {gpxLoading ? (
                <div className="h-72 bg-slate-100 rounded-lg animate-pulse" />
              ) : gpxPreview ? (
                <GpxDetailedPreview
                  analysis={gpxPreview}
                  walkTitle={walk.title}
                  walkCategory={walk.category}
                />
              ) : gpxData ? (
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-4">
                  Fichier prêt pour votre application GPS (Garmin, Komoot, OsmAnd, Visorando, AllTrails).
                </p>
              ) : null}
            </section>
          )}

          {/* Registration & Carpool only required for categories 01 and 02 */}
          {!allowsRegistrationAndCarpool ? (
            <section className="pt-6 border-t border-slate-200">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-5">
                <p className="text-sm font-medium text-slate-900">
                  Départ libre sur place à {walk.departureTime}
                </p>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  Aucune inscription ni covoiturage n&apos;est requis pour cette catégorie de marche (réservés aux groupes 01 et 02). Présentez-vous directement au point de rendez-vous indiqué ci-dessus.
                </p>
              </div>
            </section>
          ) : (
            <>
              {/* Registration Section */}
              <section aria-labelledby="registration-heading" className="pt-6 border-t border-slate-200">
            <div className="flex items-center justify-between gap-4 mb-4">
              <h3 id="registration-heading" className="font-display text-lg font-semibold text-slate-900">
                Participation à la marche
              </h3>
              {existingRegistration && existingRegistration.status === 'confirmed' && (
                <span className="text-xs font-medium text-green-800 flex items-center gap-1">
                  <Check className="w-4 h-4" aria-hidden="true" />
                  Inscrit(e)
                </span>
              )}
            </div>

            {!user ? (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-sm text-slate-600">
                  Connectez-vous avec votre compte Google pour confirmer votre présence et organiser le covoiturage.
                </p>
                <button
                  type="button"
                  onClick={onRequireSignIn}
                  className="px-4 py-2 text-sm font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Connexion membre
                </button>
              </div>
            ) : (
              <form onSubmit={handleSaveRegistration} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 mb-1">
                      Nom du participant
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.PARTICIPANT_NAME_MAX}
                      value={participantName}
                      onChange={(e) => setParticipantName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-800"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-mode" className="block text-xs font-medium text-slate-700 mb-1">
                      Mode de déplacement
                    </label>
                    <select
                      id="reg-mode"
                      value={carpoolMode}
                      onChange={(e) => setCarpoolMode(e.target.value as CarpoolMode)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-green-800"
                    >
                      <option value="direct">Sur place directement</option>
                      <option value="driver">Je conduis (covoiturage)</option>
                      <option value="passenger">Je cherche une place (covoiturage)</option>
                    </select>
                  </div>
                </div>

                {carpoolMode !== 'direct' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="reg-hub" className="block text-xs font-medium text-slate-700 mb-1">
                        Point de rassemblement covoiturage
                      </label>
                      <input
                        id="reg-hub"
                        type="text"
                        maxLength={FIELD_LIMITS.CARPOOL_HUB_MAX}
                        value={carpoolHub}
                        onChange={(e) => setCarpoolHub(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-800"
                      />
                    </div>
                    {carpoolMode === 'driver' && (
                      <div>
                        <label htmlFor="reg-seats" className="block text-xs font-medium text-slate-700 mb-1">
                          Places disponibles dans le véhicule
                        </label>
                        <input
                          id="reg-seats"
                          type="number"
                          min={1}
                          max={FIELD_LIMITS.CARPOOL_SEATS_MAX}
                          value={seatsOffered}
                          onChange={(e) => setSeatsOffered(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-green-800"
                        />
                      </div>
                    )}
                  </div>
                )}

                {regError && (
                  <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {regError}
                  </p>
                )}
                {regSuccess && (
                  <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                    {regSuccess}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={savingReg || walk.status === 'cancelled'}
                    className="px-4 py-2 text-sm font-medium text-white bg-green-800 hover:bg-green-900 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {savingReg
                      ? 'Enregistrement...'
                      : existingRegistration
                        ? 'Mettre à jour mon inscription'
                        : 'Confirmer ma participation'}
                  </button>

                  {existingRegistration && (
                    <button
                      type="button"
                      onClick={handleCancelRegistration}
                      disabled={savingReg}
                      className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Annuler mon inscription
                    </button>
                  )}
                </div>
              </form>
            )}
          </section>

          {/* Carpool Board for this Walk */}
          <section aria-labelledby="walk-carpool-heading" className="pt-6 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 id="walk-carpool-heading" className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
                  <Car className="w-5 h-5 text-green-800" aria-hidden="true" />
                  Covoiturage pour cette marche
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Proposez votre véhicule ou réservez une place au départ de Bastogne.
                </p>
              </div>
              {user && !showOfferForm && (
                <button
                  type="button"
                  onClick={() => setShowOfferForm(true)}
                  className="px-3 py-1.5 text-xs font-medium text-green-800 bg-green-50 border border-green-200 hover:bg-green-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  + Proposer une voiture
                </button>
              )}
            </div>

            {showOfferForm && user && (
              <form
                onSubmit={handleCreateCarpool}
                className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Lieu de départ du covoiturage
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.CARPOOL_HUB_MAX}
                      value={offerHub}
                      onChange={(e) => setOfferHub(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Heure départ voiture
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="08:40"
                      value={offerTime}
                      onChange={(e) => setOfferTime(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-slate-700">Places :</label>
                    <input
                      type="number"
                      min={1}
                      max={FIELD_LIMITS.CARPOOL_SEATS_MAX}
                      value={offerSeats}
                      onChange={(e) => setOfferSeats(Number(e.target.value))}
                      className="w-20 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowOfferForm(false)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={savingCarpool}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg whitespace-nowrap shrink-0"
                    >
                      Publier l&apos;offre
                    </button>
                  </div>
                </div>
              </form>
            )}

            {carpoolError && (
              <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {carpoolError}
              </p>
            )}

            {!user ? (
              <p className="text-sm text-slate-500">
                Connectez-vous pour consulter les véhicules disponibles et réserver une place.
              </p>
            ) : carpools.length === 0 ? (
              <p className="text-sm text-slate-500 py-2">
                Aucun covoiturage publié pour le moment sur cette sortie.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {carpools.map((cp) => {
                    const isDriver = cp.driverUid === user.uid;
                    const cpPassengers = passengersByCarpool[cp.id] || [];
                    const hasBooked = cpPassengers.some((p) => p.userId === user.uid);

                    return (
                      <div key={cp.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <div className="text-sm font-medium text-slate-900 flex flex-wrap items-center gap-2">
                            <span>{cp.driverName}</span>
                            <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-green-900 bg-green-50 border border-green-200 rounded px-1.5 py-0.5 tabular-nums">
                              <Clock className="w-3 h-3 text-green-700 shrink-0" aria-hidden="true" />
                              {cp.departureTime}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                            <span>{cp.departureHub}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums flex items-center gap-1">
                              <Users className="w-3.5 h-3.5" aria-hidden="true" />
                              {cp.seatsTotal} places proposées
                            </span>
                          </div>
                          {isDriver && cpPassengers.length > 0 && (
                            <p className="text-xs text-green-800 mt-1.5">
                              Passagers inscrits : {cpPassengers.map((p) => p.passengerName).join(', ')}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isDriver ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteCarpool(cp.id)}
                              className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg whitespace-nowrap shrink-0"
                            >
                              Retirer mon trajet
                            </button>
                          ) : hasBooked ? (
                            <button
                              type="button"
                              onClick={() => handleLeaveCarpool(cp.id)}
                              className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
                            >
                              Annuler ma place
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleJoinCarpool(cp)}
                              className="px-3 py-1.5 text-xs font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg whitespace-nowrap shrink-0"
                            >
                              Réserver une place
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
