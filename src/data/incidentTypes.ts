// Tipos de report — segurança (o diferencial do ZIVO) + estrada (estilo Google Maps).
// Os tipos antigos continuam aqui com `hidden: true` para os reports já gravados aparecerem bem.
// label / description / subcategories[].label são getters: saem traduzidos no idioma atual (textos em src/lib/textos/report.ts).
// Não fazer spread/JSON destes objetos (perde-se o getter). Os `id` (gravados no Firestore) não mudam.
import { tx } from '@/lib/idioma'

export interface SubCategory {
  id: string
  label: string
}

export type ReportGroup = 'seguranca' | 'estrada'

export interface IncidentTypeDef {
  id: string
  label: string
  emoji: string          // reserva para textos (toast/voz); a interface usa o ícone desenhado
  color: string
  group: ReportGroup
  priority: number       // 1 = maior risco
  initialScore: number   // 0–100 peso base de confiança
  affectsMap: boolean
  mapWeight: number      // 1–3 (impacto na zona); -1 para confirmed_safe
  description: string
  subcategories: SubCategory[]
  isUnique?: boolean
  hidden?: boolean       // não aparece no menu de report (tipo antigo)
}

export const INCIDENT_TYPES: IncidentTypeDef[] = [
  // ── Segurança ─────────────────────────────────────────────────────────────
  {
    id: 'assault_robbery', get label() { return tx('report.tipo_assault_robbery') }, emoji: '🦹', color: '#dc2626', group: 'seguranca',
    priority: 1, initialScore: 90, affectsMap: true, mapWeight: 3,
    get description() { return tx('report.tipoDesc_assault_robbery') },
    subcategories: [
      { id: 'attempt', get label() { return tx('report.sub_attempt') } },
      { id: 'knife', get label() { return tx('report.sub_knife') } },
      { id: 'group_attack', get label() { return tx('report.sub_group_attack') } },
      { id: 'snatching', get label() { return tx('report.sub_snatching') } },
    ],
  },
  {
    id: 'bike_theft', get label() { return tx('report.tipo_bike_theft') }, emoji: '🚲', color: '#ea580c', group: 'seguranca',
    priority: 2, initialScore: 80, affectsMap: true, mapWeight: 2,
    get description() { return tx('report.tipoDesc_bike_theft') },
    subcategories: [
      { id: 'locked_theft', get label() { return tx('report.sub_locked_theft') } },
      { id: 'ride_by_theft', get label() { return tx('report.sub_ride_by_theft') } },
      { id: 'scooter', get label() { return tx('report.sub_scooter') } },
    ],
  },
  {
    id: 'physical_assault', get label() { return tx('report.tipo_physical_assault') }, emoji: '👊', color: '#b91c1c', group: 'seguranca',
    priority: 1, initialScore: 85, affectsMap: true, mapWeight: 3,
    get description() { return tx('report.tipoDesc_physical_assault') },
    subcategories: [
      { id: 'unprovoked', get label() { return tx('report.sub_unprovoked') } },
      { id: 'road_rage', get label() { return tx('report.sub_road_rage') } },
      { id: 'group_attack', get label() { return tx('report.sub_group_attack') } },
    ],
  },
  {
    id: 'suspicious_activity', get label() { return tx('report.tipo_suspicious_activity') }, emoji: '👀', color: '#7c3aed', group: 'seguranca',
    priority: 4, initialScore: 50, affectsMap: true, mapWeight: 1,
    get description() { return tx('report.tipoDesc_suspicious_activity') },
    subcategories: [
      { id: 'loitering', get label() { return tx('report.sub_loitering') } },
      { id: 'vehicle_following', get label() { return tx('report.sub_vehicle_following') } },
      { id: 'unusual_behavior', get label() { return tx('report.sub_unusual_behavior') } },
    ],
  },
  // ── Estrada ───────────────────────────────────────────────────────────────
  {
    id: 'police', get label() { return tx('report.tipo_police') }, emoji: '👮', color: '#1d4ed8', group: 'estrada',
    priority: 5, initialScore: 60, affectsMap: false, mapWeight: 0,
    get description() { return tx('report.tipoDesc_police') }, subcategories: [],
  },
  {
    id: 'accident', get label() { return tx('report.tipo_accident') }, emoji: '💥', color: '#c2410c', group: 'estrada',
    priority: 3, initialScore: 70, affectsMap: false, mapWeight: 0,
    get description() { return tx('report.tipoDesc_accident') }, subcategories: [],
  },
  {
    id: 'traffic_jam', get label() { return tx('report.tipo_traffic_jam') }, emoji: '🚗', color: '#b45309', group: 'estrada',
    priority: 6, initialScore: 50, affectsMap: false, mapWeight: 0,
    get description() { return tx('report.tipoDesc_traffic_jam') }, subcategories: [],
  },
  {
    id: 'construction', get label() { return tx('report.tipo_construction') }, emoji: '🚧', color: '#d97706', group: 'estrada',
    priority: 6, initialScore: 60, affectsMap: false, mapWeight: 0,
    get description() { return tx('report.tipoDesc_construction') }, subcategories: [],
  },
  {
    id: 'road_closed', get label() { return tx('report.tipo_road_closed') }, emoji: '⛔', color: '#991b1b', group: 'estrada',
    priority: 3, initialScore: 70, affectsMap: false, mapWeight: 0,
    get description() { return tx('report.tipoDesc_road_closed') }, subcategories: [],
  },
  {
    id: 'pothole', get label() { return tx('report.tipo_pothole') }, emoji: '🕳️', color: '#57534e', group: 'estrada',
    priority: 5, initialScore: 60, affectsMap: false, mapWeight: 0,
    get description() { return tx('report.tipoDesc_pothole') }, subcategories: [],
  },
  {
    id: 'road_hazard', get label() { return tx('report.tipo_road_hazard') }, emoji: '📦', color: '#78716c', group: 'estrada',
    priority: 5, initialScore: 55, affectsMap: false, mapWeight: 0,
    get description() { return tx('report.tipoDesc_road_hazard') },
    subcategories: [
      { id: 'glass_debris', get label() { return tx('report.sub_glass_debris') } },
      { id: 'obstacle', get label() { return tx('report.sub_obstacle') } },
    ],
  },
  {
    id: 'flooding', get label() { return tx('report.tipo_flooding') }, emoji: '🌊', color: '#0369a1', group: 'estrada',
    priority: 5, initialScore: 60, affectsMap: false, mapWeight: 0,
    get description() { return tx('report.tipoDesc_flooding') }, subcategories: [],
  },
  // ── Tipos antigos (só para mostrar reports já gravados) ───────────────────
  {
    id: 'attempted_robbery', get label() { return tx('report.tipo_attempted_robbery') }, emoji: '🦹', color: '#dc2626', group: 'seguranca',
    priority: 2, initialScore: 75, affectsMap: true, mapWeight: 2,
    get description() { return tx('report.tipoDesc_attempted_robbery') }, subcategories: [], hidden: true,
  },
  {
    id: 'no_entry_zone', get label() { return tx('report.tipo_no_entry_zone') }, emoji: '⛔', color: '#991b1b', group: 'seguranca',
    priority: 2, initialScore: 70, affectsMap: true, mapWeight: 2,
    get description() { return tx('report.tipoDesc_no_entry_zone') }, subcategories: [], hidden: true,
  },
  {
    id: 'confirmed_safe', get label() { return tx('report.tipo_confirmed_safe') }, emoji: '✅', color: '#16a34a', group: 'seguranca',
    priority: 7, initialScore: 30, affectsMap: false, mapWeight: -1,
    get description() { return tx('report.tipoDesc_confirmed_safe') }, subcategories: [], isUnique: true, hidden: true,
  },
]

/** Só os que aparecem no menu de report. */
export const REPORT_MENU_TYPES = INCIDENT_TYPES.filter(t => !t.hidden)

export function getIncidentType(id: string): IncidentTypeDef | undefined {
  return INCIDENT_TYPES.find(t => t.id === id)
}
