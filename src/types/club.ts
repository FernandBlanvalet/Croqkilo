export type WalkCategory =
  | 'soutenue_matin'
  | 'moderee_matin'
  | 'soutenue_aprem'
  | 'moderee_aprem'
  | 'godasses_joyeuses'
  | 'balade_gens_heureux';

export type WalkLevel = 'F' | 'M' | 'M+' | 'D' | 'D+';
export type WalkStatus = 'scheduled' | 'completed' | 'cancelled';
export type CarpoolMode = 'direct' | 'driver' | 'passenger';
export type RegistrationStatus = 'confirmed' | 'cancelled';
export type AnnouncementKind = 'info' | 'covoiturage' | 'programme' | 'meteo';
export type WalkProposalStatus = 'pending' | 'approved' | 'rejected';

export const PROPOSAL_STATUS_LABELS: Record<WalkProposalStatus, string> = {
  pending: 'En attente de validation',
  approved: 'Acceptée',
  rejected: 'Non retenue',
};

export const REGISTRATION_CARPOOL_CATEGORIES: WalkCategory[] = [
  'soutenue_matin',
  'moderee_matin',
];

export function walkSupportsRegistrationAndCarpool(walk: Pick<Walk, 'category'>): boolean {
  return REGISTRATION_CARPOOL_CATEGORIES.includes(walk.category);
}

export function walkRequiresGuideRegistration(
  walk: Pick<Walk, 'category' | 'requiresGuideRegistration'>
): boolean {
  return Boolean(walk.requiresGuideRegistration || walk.category === 'moderee_matin');
}

export const WALK_LEVELS: { value: WalkLevel; label: string; shortLabel: string }[] = [
  { value: 'F', label: 'F (Facile)', shortLabel: 'F · Facile' },
  { value: 'M', label: 'M (Modéré)', shortLabel: 'M · Modéré' },
  { value: 'M+', label: 'M+ (Modéré +)', shortLabel: 'M+ · Modéré +' },
  { value: 'D', label: 'D (Difficile)', shortLabel: 'D · Difficile' },
  { value: 'D+', label: 'D+ (Difficile +)', shortLabel: 'D+ · Difficile +' },
];

export const WALK_LEVEL_LABELS: Record<WalkLevel, string> = {
  F: 'F (Facile)',
  M: 'M (Modéré)',
  'M+': 'M+ (Modéré +)',
  D: 'D (Difficile)',
  'D+': 'D+ (Difficile +)',
};

export interface Walk {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  departureTime: string; // HH:MM
  category: WalkCategory;
  distanceKm: number;
  level?: WalkLevel;
  village: string;
  meetingPoint: string;
  guideName: string;
  guidePhone?: string;
  requiresGuideRegistration: boolean;
  notes: string;
  status: WalkStatus;
  isPublished: boolean;
  maxParticipants: number;
  authorUid: string;
  gpxFileName?: string;
  gpxDistanceKm?: number;
  gpxElevationGainM?: number;
  gpxPointCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WalkGpx {
  walkId: string;
  fileName: string;
  gpxContent: string;
  pointCount: number;
  distanceKm: number;
  elevationGainM: number;
  uploadedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WalkProposal {
  id: string;
  title: string;
  proposedDate: string; // YYYY-MM-DD
  departureTime: string; // HH:MM
  category: WalkCategory;
  distanceKm: number;
  level: WalkLevel;
  village: string;
  meetingPoint: string;
  notes: string;
  proposerUid: string;
  proposerName: string;
  proposerEmail: string;
  proposerPhone: string;
  status: WalkProposalStatus;
  adminNote: string;
  publishedWalkId: string;
  gpxFileName?: string;
  gpxDistanceKm?: number;
  gpxElevationGainM?: number;
  gpxPointCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Registration {
  id: string;
  walkId: string;
  userId: string;
  participantName: string;
  carpoolMode: CarpoolMode;
  carpoolHub: string;
  seatsOffered: number;
  cleanShoesConfirmed: boolean;
  status: RegistrationStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Carpool {
  id: string;
  walkId: string;
  driverUid: string;
  driverName: string;
  departureHub: string;
  departureTime: string;
  seatsTotal: number;
  isOpen: boolean;
  cleanShoesRequired: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CarpoolPassenger {
  id: string;
  carpoolId: string;
  walkId: string;
  driverUid: string;
  userId: string;
  passengerName: string;
  cleanShoesConfirmed: boolean;
  createdAt?: unknown;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  kind: AnnouncementKind;
  isPublished: boolean;
  authorUid: string;
  authorName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPublicProfile {
  userId: string;
  displayName: string;
  preferredCategory: WalkCategory;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivateInfo {
  userId: string;
  email: string;
  phone: string;
  emergencyContact: string;
  updatedAt?: unknown;
}

export interface Organizer {
  id: string;
  email: string;
  displayName: string;
  roleLabel: string;
  addedByUid: string;
  addedByEmail: string;
  createdAt?: unknown;
}

export interface CategoryMeta {
  id: WalkCategory;
  index: string;
  label: string;
  slot: 'Matin' | 'Après-midi';
  defaultTime: string;
  distanceRange: string;
  defaultDistanceKm: number;
  defaultLevel: WalkLevel;
  defaultGuide: string;
  defaultGuidePhone: string;
  description: string;
}

export const WALK_CATEGORIES: CategoryMeta[] = [
  {
    id: 'soutenue_matin',
    index: '01',
    label: '01. Marche soutenue (18 à 20 km)',
    slot: 'Matin',
    defaultTime: '09:00',
    distanceRange: '18 à 20 km',
    defaultDistanceKm: 19,
    defaultLevel: 'D',
    defaultGuide: 'Laura Hay',
    defaultGuidePhone: '0496 78 47 21',
    description:
      'Rythme soutenu sur les crêtes et vallées ardennaises. Inscription auprès du guide obligatoire.',
  },
  {
    id: 'moderee_matin',
    index: '02',
    label: '02. Marche modérée (14 à 16 km)',
    slot: 'Matin',
    defaultTime: '09:00',
    distanceRange: '14 à 16 km',
    defaultDistanceKm: 15,
    defaultLevel: 'M+',
    defaultGuide: 'Guy Winand',
    defaultGuidePhone: '0495 93 39 12',
    description:
      'Allure régulière et conviviale sur sentiers forestiers et chemins ruraux autour de Bastogne. Inscription auprès du guide obligatoire.',
  },
  {
    id: 'soutenue_aprem',
    index: '03',
    label: '03. Marche soutenue (10 à 12 km)',
    slot: 'Après-midi',
    defaultTime: '13:30',
    distanceRange: '10 à 12 km',
    defaultDistanceKm: 11,
    defaultLevel: 'M',
    defaultGuide: 'Jacques Pasau',
    defaultGuidePhone: '0497 61 07 45',
    description:
      'Rythme soutenu sur les crêtes et vallées ardennaises.',
  },
  {
    id: 'moderee_aprem',
    index: '04',
    label: '04. Marche modérée (8 à 10 km)',
    slot: 'Après-midi',
    defaultTime: '13:30',
    distanceRange: '8 à 10 km',
    defaultDistanceKm: 9,
    defaultLevel: 'M',
    defaultGuide: 'Vivianne Toussaint',
    defaultGuidePhone: '0472 25 57 28',
    description:
      'Allure régulière et conviviale sur sentiers forestiers et chemins ruraux autour de Bastogne.',
  },
  {
    id: 'godasses_joyeuses',
    index: '05',
    label: '05. Les Godasses Joyeuses (5 à 7 km)',
    slot: 'Après-midi',
    defaultTime: '14:00',
    distanceRange: '5 à 7 km',
    defaultDistanceKm: 6,
    defaultLevel: 'F',
    defaultGuide: 'Denise Gaspard',
    defaultGuidePhone: '0472 96 13 56',
    description:
      'Parcours doux à 14h00 privilégiant les chemins plats et la découverte du patrimoine local.',
  },
  {
    id: 'balade_gens_heureux',
    index: '06',
    label: '06. La Balade des Gens Heureux (2 à 3 km)',
    slot: 'Après-midi',
    defaultTime: '14:00',
    distanceRange: '2 à 3 km',
    defaultDistanceKm: 2.5,
    defaultLevel: 'F',
    defaultGuide: 'Denise Gaspard',
    defaultGuidePhone: '0472 96 13 56',
    description:
      'Marche petits pas ouverte à tous, à allure très calme et sans dénivelé exigeant.',
  },
];

export const CATEGORY_MAP: Record<WalkCategory, CategoryMeta> = WALK_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<WalkCategory, CategoryMeta>
);

export interface CommitteeContact {
  role: string;
  name: string;
  locality: string;
  phones: string[];
  email?: string;
}

export const COMMITTEE_CONTACTS: CommitteeContact[] = [
  {
    role: 'Présidente',
    name: 'Laura Hay',
    locality: 'Lavacherie',
    phones: ['0496 78 47 21'],
    email: 'haylauraflora@gmail.com',
  },
  {
    role: 'Secrétaire',
    name: 'Denise Gaspard',
    locality: 'Bastogne',
    phones: ['061 31 31 64', '0472 96 13 56'],
    email: 'dengaspard@gmail.com',
  },
  {
    role: 'Trésorier',
    name: 'Guy Winand',
    locality: 'Bastogne',
    phones: ['0495 93 39 12'],
    email: 'guywinand1@gmail.com',
  },
];

export interface ReferentContact {
  role: string;
  name: string;
  address: string;
  phones: string[];
  email?: string;
}

export const REFERENTS_CONTACTS: ReferentContact[] = [
  {
    role: 'Référent marche soutenue',
    name: 'Jacques Pasau',
    address: 'Chemin de Renval 28 · 6600 Bastogne',
    phones: ['0497 61 07 45'],
    email: 'jacques.pasau@gmail.com',
  },
  {
    role: 'Référente marche modérée',
    name: 'Vivianne Toussaint',
    address: 'Longvilly 25 · 6600 Bastogne',
    phones: ['0472 25 57 28'],
    email: 'viviannetoussaint@gmail.com',
  },
];

export interface ClubRegulationArticle {
  number: string;
  title: string;
  body: string;
}

export const WALK_REGULATIONS: ClubRegulationArticle[] = [
  {
    number: '01',
    title: 'Affiliation & assurance ÉnéoSport',
    body: 'Les sorties sont organisées au sein d’ÉnéoSport Haute-Ardenne. Après deux marches d’essai, l’affiliation annuelle (incluant l’assurance accidents corporels et responsabilité civile) est requise pour participer régulièrement.',
  },
  {
    number: '02',
    title: 'Ponctualité & rendez-vous central',
    body: 'Le rassemblement pour le covoiturage s’effectue au Centre Sportif de Bastogne (Rue Gustave Delperdange 1A). Merci d’arriver 10 à 15 minutes avant l’heure fixée afin de répartir les voitures et partir à l’heure pile.',
  },
  {
    number: '03',
    title: 'Chaussures propres en covoiturage',
    body: 'Règle d’or du club : chaque passager doit prévoir une paire de chaussures propres de rechange (et un sac pour les chaussures boueuses) avant de monter dans le véhicule d’un chauffeur bénévole au retour.',
  },
  {
    number: '04',
    title: 'Choix du niveau & respect du rythme',
    body: 'Chaque marche indique son niveau (F, M, M+, D, D+) et sa distance. Chacun veille à choisir un groupe adapté à sa forme du jour, à suivre le rythme du guide de tête sans le devancer et à respecter le serre-file.',
  },
  {
    number: '05',
    title: 'Règle des 3e et 5e mardis du mois',
    body: 'Les 3e et 5e mardis du mois, l’inscription préalable auprès du guide (par GSM ou via le calendrier) est obligatoire pour les marches du matin. Une seule marche est organisée l’après-midi.',
  },
  {
    number: '06',
    title: 'Sécurité routière & équipement',
    body: 'Sur les routes sans trottoir, marchez en file sur le bord gauche face à la circulation et privilégiez un gilet haute visibilité par temps sombre. Des chaussures de randonnée adaptées, de l’eau et des vêtements de pluie sont recommandés.',
  },
  {
    number: '07',
    title: 'Encadrement & cohésion du groupe',
    body: 'Aucun participant ne quitte le parcours en cours de route sans en avertir explicitement le guide référent ou le serre-file, afin d’éviter toute recherche inutile en fin de sortie.',
  },
  {
    number: '08',
    title: 'Nature, animaux & intempéries',
    body: 'Respectez les propriétés traversées, refermez les barrières et ne laissez aucun déchet. Les chiens ne sont pas admis. En cas de verglas ou d’alerte météo, consultez les annonces du club avant le départ.',
  },
];

// Validation limits synchronized verbatim with firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  WALK_TITLE_MIN: 3,
  WALK_TITLE_MAX: 120,
  WALK_DATE_REGEX: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  WALK_TIME_REGEX: /^[0-2][0-9]:[0-5][0-9]$/,
  WALK_DISTANCE_MIN: 1,
  WALK_DISTANCE_MAX: 40,
  WALK_LEVELS: ['F', 'M', 'M+', 'D', 'D+'] as WalkLevel[],
  WALK_VILLAGE_MIN: 2,
  WALK_VILLAGE_MAX: 80,
  WALK_MEETING_MIN: 3,
  WALK_MEETING_MAX: 160,
  WALK_GUIDE_MIN: 2,
  WALK_GUIDE_MAX: 80,
  WALK_GUIDE_PHONE_MAX: 30,
  WALK_GUIDE_PHONE_REGEX: /^[0-9 +./()-]*$/,
  WALK_NOTES_MAX: 500,
  WALK_PARTICIPANTS_MIN: 1,
  WALK_PARTICIPANTS_MAX: 200,
  PARTICIPANT_NAME_MIN: 2,
  PARTICIPANT_NAME_MAX: 80,
  CARPOOL_HUB_MIN: 2,
  CARPOOL_HUB_MAX: 120,
  CARPOOL_SEATS_MIN: 1,
  CARPOOL_SEATS_MAX: 8,
  ANNOUNCEMENT_TITLE_MIN: 3,
  ANNOUNCEMENT_TITLE_MAX: 140,
  ANNOUNCEMENT_BODY_MIN: 5,
  ANNOUNCEMENT_BODY_MAX: 1500,
  PHONE_MAX: 30,
  EMERGENCY_MAX: 120,
  ORGANIZER_EMAIL_REGEX: /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/,
  ORGANIZER_EMAIL_MIN: 5,
  ORGANIZER_EMAIL_MAX: 160,
  ORGANIZER_NAME_MIN: 2,
  ORGANIZER_NAME_MAX: 80,
  ORGANIZER_ROLE_MIN: 2,
  ORGANIZER_ROLE_MAX: 60,
  GPX_FILE_NAME_MIN: 5,
  GPX_FILE_NAME_MAX: 120,
  GPX_CONTENT_MIN: 50,
  GPX_CONTENT_MAX: 800000,
  GPX_POINTS_MAX: 50000,
  GPX_DISTANCE_MAX: 100,
  GPX_ELEVATION_MAX: 10000,
  PROPOSAL_ADMIN_NOTE_MAX: 300,
};

export const BOOTSTRAP_ADMIN_EMAIL = 'blanvalet.fernand@gmail.com';

export function buildDefaultBastogneProgram(authorUid: string) {
  return [
    {
      title: 'Crêtes de Foy et Bois Jacques',
      date: '2026-12-01',
      departureTime: '09:00',
      category: 'soutenue_matin' as WalkCategory,
      distanceKm: 19,
      level: 'D' as WalkLevel,
      village: 'Foy (Bastogne)',
      meetingPoint: 'Centre Sportif de Bastogne — Rue Gustave Delperdange 1A',
      guideName: 'Jacques Pasau',
      guidePhone: '0497 61 07 45',
      requiresGuideRegistration: false,
      notes: 'Chaussures de randonnée étanches conseillées. Covoiturage à 08h45 devant le Centre Sportif.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 45,
      authorUid,
    },
    {
      title: 'Vallée de la Wiltz et sentiers de Marvie',
      date: '2026-12-01',
      departureTime: '09:00',
      category: 'moderee_matin' as WalkCategory,
      distanceKm: 15,
      level: 'M+' as WalkLevel,
      village: 'Marvie',
      meetingPoint: 'Église de Marvie (covoiturage Rue Gustave Delperdange 1A à 08h45)',
      guideName: 'Vivianne Toussaint',
      guidePhone: '0472 25 57 28',
      requiresGuideRegistration: true,
      notes: 'Beau parcours forestier sans difficulté technique majeure.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 45,
      authorUid,
    },
    {
      title: 'Boucle du RAVeL et campagne de Bras',
      date: '2026-12-01',
      departureTime: '13:30',
      category: 'soutenue_aprem' as WalkCategory,
      distanceKm: 11.5,
      level: 'M' as WalkLevel,
      village: 'Bras',
      meetingPoint: 'Place de Bras (covoiturage Centre Sportif à 13h10)',
      guideName: 'Jacques Pasau',
      guidePhone: '0497 61 07 45',
      requiresGuideRegistration: false,
      notes: 'Prévoir une paire de chaussures propres pour le retour en covoiturage.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 50,
      authorUid,
    },
    {
      title: 'Chemins creux autour de Noville',
      date: '2026-12-01',
      departureTime: '13:30',
      category: 'moderee_aprem' as WalkCategory,
      distanceKm: 9,
      level: 'M' as WalkLevel,
      village: 'Noville',
      meetingPoint: 'Parking communal de Noville',
      guideName: 'Denise Gaspard',
      guidePhone: '0472 96 13 56',
      requiresGuideRegistration: false,
      notes: 'Allure modérée, halte conviviale en fin de boucle.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 50,
      authorUid,
    },
    {
      title: 'Les Godasses Joyeuses — Parc Élisabeth et Mémorial',
      date: '2026-12-01',
      departureTime: '14:00',
      category: 'godasses_joyeuses' as WalkCategory,
      distanceKm: 6,
      level: 'F' as WalkLevel,
      village: 'Bastogne',
      meetingPoint: 'Centre Sportif de Bastogne — Rue Gustave Delperdange 1A',
      guideName: 'Laura Hay',
      guidePhone: '0496 78 47 21',
      requiresGuideRegistration: false,
      notes: 'Sentiers carrossables, rythme convivial accessible à tous.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 60,
      authorUid,
    },
    {
      title: 'La Balade des Gens Heureux — Promenade du Mardasson',
      date: '2026-12-01',
      departureTime: '14:00',
      category: 'balade_gens_heureux' as WalkCategory,
      distanceKm: 2.5,
      level: 'F' as WalkLevel,
      village: 'Bastogne',
      meetingPoint: 'Esplanade du Mardasson — Parking principal',
      guideName: 'Guy Winand',
      guidePhone: '0495 93 39 12',
      requiresGuideRegistration: false,
      notes: 'Marche petits pas sur allées stables et plates.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 40,
      authorUid,
    },
    {
      title: 'Plateau de Wardin et ruisseau de Mageret',
      date: '2026-12-08',
      departureTime: '09:00',
      category: 'soutenue_matin' as WalkCategory,
      distanceKm: 18.5,
      level: 'D' as WalkLevel,
      village: 'Wardin',
      meetingPoint: 'Centre Sportif de Bastogne — Rue Gustave Delperdange 1A',
      guideName: 'Jacques Pasau',
      guidePhone: '0497 61 07 45',
      requiresGuideRegistration: false,
      notes: 'Départ groupé en covoiturage à 08h45. Prévoir chaussures de rechange.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 45,
      authorUid,
    },
    {
      title: 'Bois de la Paix et sentiers de Bizory',
      date: '2026-12-08',
      departureTime: '09:00',
      category: 'moderee_matin' as WalkCategory,
      distanceKm: 14.5,
      level: 'M+' as WalkLevel,
      village: 'Bizory',
      meetingPoint: 'Centre Sportif de Bastogne — Rue Gustave Delperdange 1A',
      guideName: 'Vivianne Toussaint',
      guidePhone: '0472 25 57 28',
      requiresGuideRegistration: true,
      notes: 'Passage par le Bois de la Paix et retour par les chemins agricoles.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 45,
      authorUid,
    },
    {
      title: 'Vallon de Sibret et hameau de Chenogne',
      date: '2026-12-08',
      departureTime: '13:30',
      category: 'soutenue_aprem' as WalkCategory,
      distanceKm: 11,
      level: 'M+' as WalkLevel,
      village: 'Sibret',
      meetingPoint: 'Église de Sibret (covoiturage Bastogne 13h10)',
      guideName: 'Jacques Pasau',
      guidePhone: '0497 61 07 45',
      requiresGuideRegistration: false,
      notes: 'Parcours vallonné sur chemins de terre et sous-bois.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 50,
      authorUid,
    },
    {
      title: 'Rives de l’Ourthe occidentale à Lavacherie',
      date: '2026-12-08',
      departureTime: '13:30',
      category: 'moderee_aprem' as WalkCategory,
      distanceKm: 8.5,
      level: 'M' as WalkLevel,
      village: 'Lavacherie',
      meetingPoint: 'Pont de Lavacherie (covoiturage Bastogne 13h05)',
      guideName: 'Laura Hay',
      guidePhone: '0496 78 47 21',
      requiresGuideRegistration: false,
      notes: 'Boucle pittoresque au bord de l’eau.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 50,
      authorUid,
    },
    {
      title: 'Grande traversée de la Haute-Sûre (3e mardi)',
      date: '2026-12-15',
      departureTime: '09:00',
      category: 'soutenue_matin' as WalkCategory,
      distanceKm: 20,
      level: 'D+' as WalkLevel,
      village: 'Martelange',
      meetingPoint: 'Ancienne gare de Martelange (covoiturage Bastogne 08h30)',
      guideName: 'Jacques Pasau',
      guidePhone: '0497 61 07 45',
      requiresGuideRegistration: true,
      notes: '3e mardi du mois : inscription obligatoire auprès du guide avant le dimanche soir.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 35,
      authorUid,
    },
    {
      title: 'Boucle forestière de Bertogne (3e mardi)',
      date: '2026-12-15',
      departureTime: '09:00',
      category: 'moderee_matin' as WalkCategory,
      distanceKm: 15.5,
      level: 'D' as WalkLevel,
      village: 'Bertogne',
      meetingPoint: 'Place de Bertogne (covoiturage Bastogne 08h35)',
      guideName: 'Vivianne Toussaint',
      guidePhone: '0472 25 57 28',
      requiresGuideRegistration: true,
      notes: '3e mardi du mois : inscription obligatoire auprès de la guide.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 35,
      authorUid,
    },
    {
      title: 'Marche unique d’après-midi à Vaux-sur-Sûre (3e mardi)',
      date: '2026-12-15',
      departureTime: '13:30',
      category: 'moderee_aprem' as WalkCategory,
      distanceKm: 9.5,
      level: 'M' as WalkLevel,
      village: 'Vaux-sur-Sûre',
      meetingPoint: 'Centre culturel de Vaux-sur-Sûre',
      guideName: 'Denise Gaspard',
      guidePhone: '0472 96 13 56',
      requiresGuideRegistration: false,
      notes: '3e mardi du mois : une seule marche est organisée à 13h30.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 55,
      authorUid,
    },
    {
      title: 'Les Godasses Joyeuses — Pré-RAVeL de Magerotte',
      date: '2026-12-22',
      departureTime: '14:00',
      category: 'godasses_joyeuses' as WalkCategory,
      distanceKm: 6.5,
      level: 'F' as WalkLevel,
      village: 'Bastogne',
      meetingPoint: 'Centre Sportif de Bastogne — Rue Gustave Delperdange 1A',
      guideName: 'Laura Hay',
      guidePhone: '0496 78 47 21',
      requiresGuideRegistration: false,
      notes: 'Dernière sortie avant les fêtes, rythme doux et convivial.',
      status: 'scheduled' as WalkStatus,
      isPublished: true,
      maxParticipants: 60,
      authorUid,
    },
  ];
}
