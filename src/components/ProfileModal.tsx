import React, { useEffect, useState } from 'react';
import { Shield, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  FIELD_LIMITS,
  WALK_CATEGORIES,
  type UserPrivateInfo,
  type UserPublicProfile,
  type WalkCategory,
} from '../types/club';

interface ProfileModalProps {
  user: User;
  isAdmin: boolean;
  onClose: () => void;
  onSignOut: () => void;
}

export function ProfileModal({ user, isAdmin, onClose, onSignOut }: ProfileModalProps) {
  const [displayName, setDisplayName] = useState(user.displayName || 'Marcheur');
  const [preferredCategory, setPreferredCategory] = useState<WalkCategory>('moderee_matin');
  const [phone, setPhone] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [hasPublicDoc, setHasPublicDoc] = useState(false);
  const [hasPrivateDoc, setHasPrivateDoc] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const pubRef = doc(db, 'users', user.uid);
        const privRef = doc(db, 'users', user.uid, 'private', 'info');
        const [pubSnap, privSnap] = await Promise.all([getDoc(pubRef), getDoc(privRef)]);
        if (!active) return;

        if (pubSnap.exists()) {
          const pubData = pubSnap.data() as UserPublicProfile;
          setDisplayName(pubData.displayName);
          setPreferredCategory(pubData.preferredCategory);
          setHasPublicDoc(true);
        }
        if (privSnap.exists()) {
          const privData = privSnap.data() as UserPrivateInfo;
          setPhone(privData.phone || '');
          setEmergencyContact(privData.emergencyContact || '');
          setHasPrivateDoc(true);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user.uid]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    setErrorMsg(null);

    const trimmedName = displayName.trim();
    if (trimmedName.length < 2 || trimmedName.length > FIELD_LIMITS.PARTICIPANT_NAME_MAX) {
      setErrorMsg('Le nom affiché doit comporter entre 2 et 80 caractères.');
      return;
    }

    const cleanPhone = phone.trim().slice(0, FIELD_LIMITS.PHONE_MAX);
    const cleanEmergency = emergencyContact.trim().slice(0, FIELD_LIMITS.EMERGENCY_MAX);
    const email = (user.email || 'membre@croqkilo.be').slice(0, 160);

    setSaving(true);
    try {
      const pubRef = doc(db, 'users', user.uid);
      if (hasPublicDoc) {
        await updateDoc(pubRef, {
          displayName: trimmedName,
          preferredCategory,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(pubRef, {
          userId: user.uid,
          displayName: trimmedName,
          preferredCategory,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setHasPublicDoc(true);
      }

      const privRef = doc(db, 'users', user.uid, 'private', 'info');
      if (hasPrivateDoc) {
        await updateDoc(privRef, {
          email,
          phone: cleanPhone,
          emergencyContact: cleanEmergency,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(privRef, {
          userId: user.uid,
          email,
          phone: cleanPhone,
          emergencyContact: cleanEmergency,
          updatedAt: serverTimestamp(),
        });
        setHasPrivateDoc(true);
      }

      setSavedMsg('Profil enregistré avec succès.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden">
        <div className="flex items-center justify-between p-6 border-b border-slate-200">
          <div>
            <h2 id="profile-modal-title" className="font-display text-xl font-semibold text-slate-900">
              Mon profil marcheur
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le profil"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6">
          {loading ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-10 bg-slate-100 rounded-lg" />
              <div className="h-10 bg-slate-100 rounded-lg" />
              <div className="h-10 bg-slate-100 rounded-lg" />
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              {isAdmin && (
                <div className="flex items-center gap-2 text-xs font-medium text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                  <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Compte organisateur Croqkilo Bastogne (accès gestion activé)</span>
                </div>
              )}

              <div>
                <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Nom complet
                </label>
                <input
                  id="prof-name"
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.PARTICIPANT_NAME_MAX}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="prof-cat" className="block text-xs font-medium text-slate-700 mb-1">
                  Groupe d&apos;allure habituel
                </label>
                <select
                  id="prof-cat"
                  value={preferredCategory}
                  onChange={(e) => setPreferredCategory(e.target.value as WalkCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {WALK_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} · {c.defaultTime}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 border-t border-slate-200">
                <p className="text-xs font-medium text-slate-500 mb-3">
                  Données confidentielles (visibles uniquement par vous et les responsables)
                </p>
                <div className="space-y-3">
                  <div>
                    <label htmlFor="prof-phone" className="block text-xs font-medium text-slate-700 mb-1">
                      Téléphone mobile
                    </label>
                    <input
                      id="prof-phone"
                      type="tel"
                      placeholder="0496 ..."
                      maxLength={FIELD_LIMITS.PHONE_MAX}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-emerg" className="block text-xs font-medium text-slate-700 mb-1">
                      Personne à prévenir en cas d&apos;urgence
                    </label>
                    <input
                      id="prof-emerg"
                      type="text"
                      placeholder="Nom et téléphone"
                      maxLength={FIELD_LIMITS.EMERGENCY_MAX}
                      value={emergencyContact}
                      onChange={(e) => setEmergencyContact(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {errorMsg && (
                <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {errorMsg}
                </p>
              )}
              {savedMsg && (
                <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                  {savedMsg}
                </p>
              )}

              <div className="flex items-center justify-between pt-3">
                <button
                  type="button"
                  onClick={onSignOut}
                  className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-red-700 transition-colors whitespace-nowrap shrink-0"
                >
                  Se déconnecter
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
