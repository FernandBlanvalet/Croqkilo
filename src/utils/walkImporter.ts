import {
  CATEGORY_MAP,
  FIELD_LIMITS,
  type WalkCategory,
  type WalkLevel,
  type WalkStatus,
} from '../types/club';

export interface ParsedWalkImport {
  title: string;
  date: string;
  departureTime: string;
  category: WalkCategory;
  distanceKm: number;
  level: WalkLevel;
  village: string;
  meetingPoint: string;
  guideName: string;
  guidePhone: string;
  requiresGuideRegistration: boolean;
  notes: string;
  status: WalkStatus;
  isPublished: boolean;
  maxParticipants: number;
}

export interface ImportParseResult {
  walks: ParsedWalkImport[];
  warnings: string[];
}

function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const frMatch = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  if (frMatch) {
    const [, d, m, y] = frMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  return null;
}

function normalizeTime(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  const hMatch = s.match(/^(\d{1,2})\s*[h:]\s*(\d{0,2})$/);
  if (hMatch) {
    const hh = Number(hMatch[1]);
    const mm = hMatch[2] ? Number(hMatch[2]) : 0;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
  }
  return null;
}

function normalizeNumber(raw: string, fallback: number): number {
  const cleaned = raw.replace(',', '.').replace(/[^\d.]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function sanitizePhone(raw: unknown): string {
  const s = String(raw || '')
    .replace(/[^0-9 +./()-]/g, '')
    .trim()
    .slice(0, FIELD_LIMITS.WALK_GUIDE_PHONE_MAX);
  return s;
}

function normalizeLevel(raw: unknown, fallbackCategory: WalkCategory): WalkLevel {
  const s = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (s === 'F' || s.startsWith('FACILE')) return 'F';
  if (s === 'M+' || s === 'MODERE+' || s === 'MODÉRÉ+' || s === 'MOYEN+') return 'M+';
  if (s === 'M' || s === 'MODERE' || s === 'MODÉRÉ' || s === 'MOYEN') return 'M';
  if (s === 'D+' || s === 'DIFFICILE+' || s === 'TRESDIFFICILE' || s === 'TRÈSDIFFICILE') return 'D+';
  if (s === 'D' || s === 'DIFFICILE') return 'D';
  return CATEGORY_MAP[fallbackCategory]?.defaultLevel || 'M';
}

function inferCategory(rawCat: string | undefined, time: string, distanceKm: number): WalkCategory {
  const c = (rawCat || '').toLowerCase().trim();
  const validCategories: WalkCategory[] = [
    'soutenue_matin',
    'moderee_matin',
    'soutenue_aprem',
    'moderee_aprem',
    'godasses_joyeuses',
    'balade_gens_heureux',
  ];
  if (validCategories.includes(c as WalkCategory)) {
    return c as WalkCategory;
  }
  if (c.includes('godasse')) return 'godasses_joyeuses';
  if (c.includes('heureux') || c.includes('petits pas')) return 'balade_gens_heureux';
  if (c.includes('soutenue') && (c.includes('matin') || time.startsWith('09'))) return 'soutenue_matin';
  if (c.includes('mod') && (c.includes('matin') || time.startsWith('09'))) return 'moderee_matin';
  if (c.includes('soutenue')) return 'soutenue_aprem';
  if (c.includes('mod')) return 'moderee_aprem';

  const hour = Number(time.split(':')[0] || 13);
  if (hour < 12) {
    return distanceKm >= 17 ? 'soutenue_matin' : 'moderee_matin';
  }
  if (hour >= 14) {
    return distanceKm <= 4 ? 'balade_gens_heureux' : 'godasses_joyeuses';
  }
  return distanceKm >= 10 ? 'soutenue_aprem' : 'moderee_aprem';
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function clampWalk(w: Partial<ParsedWalkImport>): ParsedWalkImport | null {
  const date = w.date && FIELD_LIMITS.WALK_DATE_REGEX.test(w.date) ? w.date : null;
  const departureTime =
    w.departureTime && FIELD_LIMITS.WALK_TIME_REGEX.test(w.departureTime)
      ? w.departureTime
      : '13:30';
  if (!date) return null;

  const village = (w.village || 'Bastogne')
    .trim()
    .slice(0, FIELD_LIMITS.WALK_VILLAGE_MAX);
  const title = (w.title || `Marche à ${village}`)
    .trim()
    .slice(0, FIELD_LIMITS.WALK_TITLE_MAX);
  const guideName = (w.guideName || 'Comité Croqkilo')
    .trim()
    .slice(0, FIELD_LIMITS.WALK_GUIDE_MAX);
  const guidePhone = sanitizePhone(w.guidePhone);
  const meetingPoint = (
    w.meetingPoint || 'Centre Sportif de Bastogne — Rue Gustave Delperdange 1A'
  )
    .trim()
    .slice(0, FIELD_LIMITS.WALK_MEETING_MAX);

  if (
    title.length < FIELD_LIMITS.WALK_TITLE_MIN ||
    village.length < FIELD_LIMITS.WALK_VILLAGE_MIN ||
    meetingPoint.length < FIELD_LIMITS.WALK_MEETING_MIN ||
    guideName.length < FIELD_LIMITS.WALK_GUIDE_MIN
  ) {
    return null;
  }

  const distanceKm = Math.min(
    FIELD_LIMITS.WALK_DISTANCE_MAX,
    Math.max(FIELD_LIMITS.WALK_DISTANCE_MIN, Number(w.distanceKm) || 10)
  );
  const category = w.category || inferCategory(undefined, departureTime, distanceKm);
  const level = normalizeLevel(w.level, category);

  return {
    title,
    date,
    departureTime,
    category,
    distanceKm,
    level,
    village,
    meetingPoint,
    guideName,
    guidePhone,
    requiresGuideRegistration: Boolean(w.requiresGuideRegistration),
    notes: (w.notes || '').trim().slice(0, FIELD_LIMITS.WALK_NOTES_MAX),
    status: w.status || 'scheduled',
    isPublished: w.isPublished !== false,
    maxParticipants: Math.min(
      FIELD_LIMITS.WALK_PARTICIPANTS_MAX,
      Math.max(1, Number(w.maxParticipants) || 45)
    ),
  };
}

export function parseWalksImportText(rawText: string): ImportParseResult {
  const trimmed = rawText.trim();
  const warnings: string[] = [];
  if (!trimmed) {
    return { walks: [], warnings: ['Le texte ou fichier est vide.'] };
  }

  // 1. Try JSON array
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const walks: ParsedWalkImport[] = [];
      arr.forEach((item, idx) => {
        const normalizedDate = normalizeDate(String(item.date || ''));
        const normalizedTime = normalizeTime(String(item.departureTime || item.heure || '13:30')) || '13:30';
        const dist = Number(item.distanceKm ?? item.distance ?? 10);
        const cat = inferCategory(item.category || item.allure, normalizedTime, dist);
        const walk = clampWalk({
          title: item.title || item.titre || item.parcours,
          date: normalizedDate || undefined,
          departureTime: normalizedTime,
          category: cat,
          distanceKm: dist,
          level: normalizeLevel(item.level ?? item.niveau ?? item.difficulte, cat),
          village: item.village || item.localite || item.lieu,
          meetingPoint: item.meetingPoint || item.rdv || item.depart,
          guideName: item.guideName || item.guide,
          guidePhone: item.guidePhone || item.gsm || item.tel || item.telephone,
          requiresGuideRegistration:
            Boolean(item.requiresGuideRegistration ?? item.inscription) || cat === 'moderee_matin',
          notes: item.notes || item.remarques || '',
          isPublished: item.isPublished !== false,
        });
        if (walk) {
          walks.push(walk);
        } else {
          warnings.push(`Élément JSON #${idx + 1} ignoré : date ou champs requis invalides.`);
        }
      });
      return { walks, warnings };
    } catch {
      warnings.push('Format JSON invalide, tentative en mode tableau CSV/TSV.');
    }
  }

  // 2. CSV / TSV / semicolon table
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { walks: [], warnings: ['Aucune ligne détectée.'] };
  }

  const firstLine = lines[0];
  const delimiter = firstLine.includes('\t')
    ? '\t'
    : firstLine.includes(';')
      ? ';'
      : ',';

  const firstCells = splitDelimitedLine(firstLine, delimiter).map((c) => c.toLowerCase());
  const hasHeader = firstCells.some((c) =>
    ['date', 'titre', 'title', 'village', 'guide', 'distance', 'heure', 'rdv', 'gsm', 'tel', 'niveau'].some((k) =>
      c.includes(k)
    )
  );

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const colIndex = (keywords: string[], fallbackIdx: number): number => {
    if (!hasHeader) return fallbackIdx;
    const found = firstCells.findIndex((h) => keywords.some((k) => h.includes(k)));
    return found >= 0 ? found : -1;
  };

  const idxDate = colIndex(['date'], 0);
  const idxTime = colIndex(['heure', 'time', 'départ', 'depart'], 1);
  const idxTitle = colIndex(['titre', 'title', 'parcours', 'marche', 'intitul'], 2);
  const idxVillage = colIndex(['village', 'localit', 'commune'], 3);
  const idxDistance = colIndex(['dist', 'km'], 4);
  const idxLevel = colIndex(['niveau', 'niv', 'level', 'difficult'], -1);
  const idxGuide = colIndex(['guide', 'responsable', 'référent'], 5);
  const idxGsm = colIndex(['gsm', 'tel', 'tél', 'phone', 'mobile'], -1);
  const idxMeeting = colIndex(['rdv', 'rendez', 'lieu', 'adresse', 'meeting'], 6);
  const idxNotes = colIndex(['note', 'remarque', 'info', 'consigne'], 7);
  const idxCat = colIndex(['cat', 'allure', 'groupe'], -1);

  const walks: ParsedWalkImport[] = [];

  dataLines.forEach((line, i) => {
    const cells = splitDelimitedLine(line, delimiter);
    if (cells.length < 3) {
      warnings.push(`Ligne ${i + (hasHeader ? 2 : 1)} ignorée : trop peu de colonnes.`);
      return;
    }

    const rawDate = idxDate >= 0 ? cells[idxDate] || '' : '';
    const date = normalizeDate(rawDate);
    if (!date) {
      warnings.push(
        `Ligne ${i + (hasHeader ? 2 : 1)} ignorée : date invalide (« ${rawDate} », format attendu JJ/MM/AAAA ou AAAA-MM-JJ).`
      );
      return;
    }

    const rawTime = idxTime >= 0 ? cells[idxTime] || '13:30' : '13:30';
    const time = normalizeTime(rawTime) || '13:30';
    const dist = idxDistance >= 0 ? normalizeNumber(cells[idxDistance] || '10', 10) : 10;
    const rawCat = idxCat >= 0 ? cells[idxCat] : undefined;
    const inferredCat = inferCategory(rawCat, time, dist);
    const level = normalizeLevel(idxLevel >= 0 ? cells[idxLevel] : undefined, inferredCat);
    const notes = idxNotes >= 0 ? cells[idxNotes] || '' : '';
    const requiresGuide =
      inferredCat === 'moderee_matin' ||
      notes.toLowerCase().includes('obligatoire') ||
      notes.toLowerCase().includes('3e mardi') ||
      notes.toLowerCase().includes('5e mardi');

    const walk = clampWalk({
      date,
      departureTime: time,
      title: idxTitle >= 0 ? cells[idxTitle] : undefined,
      village: idxVillage >= 0 ? cells[idxVillage] : undefined,
      distanceKm: dist,
      level,
      guideName: idxGuide >= 0 ? cells[idxGuide] : undefined,
      guidePhone: idxGsm >= 0 ? cells[idxGsm] : '',
      meetingPoint: idxMeeting >= 0 ? cells[idxMeeting] : undefined,
      category: inferredCat,
      requiresGuideRegistration: requiresGuide,
      notes,
      isPublished: true,
    });

    if (walk) {
      walks.push(walk);
    } else {
      warnings.push(`Ligne ${i + (hasHeader ? 2 : 1)} ignorée : champs texte trop courts.`);
    }
  });

  return { walks, warnings };
}

export const SAMPLE_CSV_TEMPLATE = `date;heure;titre;village;distance_km;niveau;guide;gsm_guide;lieu_rdv;notes
08/12/2026;09:00;Boucle de la Haute-Wiltz;Winseler;18;D;Jacques Pasau;0495 12 34 56;Centre Sportif Bastogne - Rue Gustave Delperdange 1A;Covoiturage à 08h45
08/12/2026;09:00;Sentiers du Bois de Herbaimont;Sainte-Ode;15;M+;Vivianne Toussaint;;Centre Sportif Bastogne - Rue Gustave Delperdange 1A;Allure modérée
08/12/2026;13:30;Chemins de Wardin et Mageret;Wardin;11;M;Denise Gaspard;0472 96 13 56;Place de Wardin;Chaussures propres pour le covoiturage
08/12/2026;14:00;Les Godasses Joyeuses - Vallon de Bizory;Bizory;6;F;Laura Hay;0496 78 47 21;Parking de Bizory;Parcours doux et plat`;
