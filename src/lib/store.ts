import { diag } from './diagnostics'
// src/lib/store.ts
import { create } from 'zustand'
import { User, Incident, Group, Alert, EmergencyContacts } from '@/types'

/** Leitura completa do GPS (a navegação usa precisão, direção e velocidade). */
export interface GpsFix {
  lat: number
  lng: number
  accuracy: number | null  // metros
  heading: number | null   // graus
  speed: number | null     // m/s
  time: number             // ms
}

interface AppState {
  user: User | null
  incidents: Incident[]
  groups: Group[]
  activeGroup: Group | null
  alerts: Alert[]
  isSharingLocation: boolean
  currentLocation: { lat: number; lng: number } | null
  currentFix: GpsFix | null
  /** último rumo com o rider a andar (para guardar o sentido de um report feito parado no semáforo) */
  lastMoveHeading: { deg: number; time: number } | null
  emergencyContacts: EmergencyContacts | null
  activeGroupId: string | null
  /** 08/12: navegação simulada (partida escolhida no mapa). O GPS real não mexe na posição,
   *  e nada é publicado nem aprendido enquanto isto estiver ligado. */
  simulando: boolean
  setSimulando: (v: boolean) => void

  setUser: (user: User | null) => void
  setIncidents: (incidents: Incident[]) => void
  setGroups: (groups: Group[]) => void
  addGroup: (group: Group) => void
  setActiveGroup: (group: Group | null) => void
  addAlert: (alert: Alert) => void
  setAlerts: (alerts: Alert[]) => void
  toggleLocationSharing: () => void
  setIsSharingLocation: (v: boolean) => void
  setCurrentLocation: (loc: { lat: number; lng: number } | null) => void
  setCurrentFix: (fix: GpsFix | null) => void
  setEmergencyContacts: (c: EmergencyContacts | null) => void
  setActiveGroupId: (id: string | null) => void
}

export const useStore = create<AppState>((set) => ({
  user: null,
  incidents: [],
  groups: [],
  activeGroup: null,
  alerts: [],
  isSharingLocation: false,
  currentLocation: null,
  currentFix: null,
  lastMoveHeading: null,
  emergencyContacts: null,
  activeGroupId: null,
  simulando: false,
  setSimulando: (simulando) => set({ simulando }),

  setUser: (user) => set({ user, ...(user === null ? { emergencyContacts: null } : {}) }),
  setIncidents: (incidents) => set({ incidents }),
  setGroups: (groups) => set({ groups }),
  addGroup: (group) =>
    set((state) => ({ groups: [group, ...state.groups] })),
  setActiveGroup: (activeGroup) => set({ activeGroup }),
  addAlert: (alert) =>
    set((state) => ({ alerts: [alert, ...state.alerts] })),
  setAlerts: (alerts) => set({ alerts }),
  toggleLocationSharing: () =>
    set((state) => ({ isSharingLocation: !state.isSharingLocation })),
  setIsSharingLocation: (isSharingLocation: boolean) => set({ isSharingLocation }),
  setCurrentLocation: (currentLocation) => set({ currentLocation }),
  setCurrentFix: (currentFix) => {
    if (currentFix) diag('gps', { lat: +currentFix.lat.toFixed(6), lng: +currentFix.lng.toFixed(6), acc: currentFix.accuracy, vel: currentFix.speed, rumo: currentFix.heading })
    const h = currentFix?.heading
    const moving = (currentFix?.speed ?? 0) > 2 && h != null && isFinite(h)
    set(moving
      ? { currentFix, currentLocation: { lat: currentFix!.lat, lng: currentFix!.lng }, lastMoveHeading: { deg: h as number, time: Date.now() } }
      : { currentFix, currentLocation: currentFix ? { lat: currentFix.lat, lng: currentFix.lng } : null })
  },
  setEmergencyContacts: (emergencyContacts) => set({ emergencyContacts }),
  setActiveGroupId: (activeGroupId) => set({ activeGroupId }),
}))
